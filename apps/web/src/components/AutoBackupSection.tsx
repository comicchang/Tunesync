import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Archive,
  CalendarClock,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronUp,
  Cloud,
  Download,
  Eye,
  EyeOff,
  FolderArchive,
  HardDrive,
  History,
  KeyRound,
  Lock,
  Play,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Wifi,
} from 'lucide-react';
import type {
  AutoBackupFrequency,
  AutoBackupRunRecord,
  AutoBackupSettings,
  AutoBackupStatusDto,
  LocalBackupFileDto,
} from '@tunesync/shared';
import { api } from '../api';
import { localizeAlertMessage, useI18n, type TranslationKey } from '../lib/i18n';
import {
  AlertBanner,
  Button,
  Card,
  CardBody,
  CardFooter,
  CardHeader,
  FormField,
  Input,
  Modal,
  Pill,
  Select,
  Switch,
  type SelectOption,
  cn,
} from './ui';

interface AutoBackupSectionProps {
  onRefreshAll: () => Promise<void>;
  onNotify: (msg: string, isError?: boolean) => void;
}

const DEFAULT_SETTINGS: AutoBackupSettings = {
  enabled: false,
  frequency: 'daily',
  timeOfDay: '03:00',
  dayOfWeek: 0,
  includeCredentials: false,
  includeHistory: false,
  localEnabled: true,
  localDir: '',
  localRetentionCount: 7,
  webdavEnabled: false,
  webdavUrl: '',
  webdavUsername: '',
  webdavPassword: '',
  clearWebdavPassword: false,
  hasWebdavPassword: false,
  webdavRemoteDir: '',
  webdavRetentionCount: 14,
  encryptionEnabled: false,
  encryptionPassphrase: '',
  clearEncryptionPassphrase: false,
  hasEncryptionPassphrase: false,
  notifyOnFailure: true,
  notifyOnSuccess: false,
};

const BASE_MINUTE_VALUES = ['00', '15', '30', '45'];

interface WebdavPreset {
  id: string;
  labelKey: TranslationKey;
  urlPlaceholder: string;
  sampleUrl: string;
  defaultSubfolder: string;
  hintKey: TranslationKey;
}

const WEBDAV_PRESETS: WebdavPreset[] = [
  {
    id: 'jianguoyun',
    labelKey: 'autoBackup.preset.jianguoyun.label',
    urlPlaceholder: 'https://dav.jianguoyun.com/dav/',
    sampleUrl: 'https://dav.jianguoyun.com/dav/',
    defaultSubfolder: 'TunesyncBackups',
    hintKey: 'autoBackup.preset.jianguoyun.hint',
  },
  {
    id: 'alist',
    labelKey: 'autoBackup.preset.alist.label',
    urlPlaceholder: 'http://127.0.0.1:5244/dav/',
    sampleUrl: 'http://127.0.0.1:5244/dav/',
    defaultSubfolder: 'tunesync-backups',
    hintKey: 'autoBackup.preset.alist.hint',
  },
  {
    id: 'synology',
    labelKey: 'autoBackup.preset.synology.label',
    urlPlaceholder: 'https://your-nas.local:5006/',
    sampleUrl: 'https://your-nas.local:5006/',
    defaultSubfolder: 'backups/tunesync',
    hintKey: 'autoBackup.preset.synology.hint',
  },
  {
    id: 'fnos',
    labelKey: 'autoBackup.preset.fnos.label',
    urlPlaceholder: 'http://fnos.local:5005/',
    sampleUrl: 'http://fnos.local:5005/',
    defaultSubfolder: 'tunesync-backups',
    hintKey: 'autoBackup.preset.fnos.hint',
  },
];

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function formatShortDateTime(ts: number): string {
  const d = new Date(ts);
  return `${d.getFullYear()}/${pad2(d.getMonth() + 1)}/${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

function formatFullDateTime(ts: number): string {
  const d = new Date(ts);
  return `${d.getFullYear()}/${pad2(d.getMonth() + 1)}/${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) {
    const kb = bytes / 1024;
    return `${kb >= 100 ? Math.round(kb) : kb.toFixed(1)} KB`;
  }
  const mb = bytes / (1024 * 1024);
  return `${mb.toFixed(2)} MB`;
}

function parseTimeOfDay(timeOfDay: string): { hour: string; minute: string } {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(timeOfDay);
  if (!match) return { hour: '03', minute: '00' };
  return { hour: match[1]!, minute: match[2]! };
}

function ToggleSwitch({
  checked,
  onChange,
  label,
  description,
  disabled = false,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  description?: string;
  disabled?: boolean;
}) {
  return (
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0 space-y-0.5">
        <div className="text-[13px] font-medium text-stone-900 dark:text-zinc-100">{label}</div>
        {description && (
          <p className="text-xs text-stone-500 dark:text-zinc-400 leading-relaxed">{description}</p>
        )}
      </div>
      <Switch
        checked={checked}
        onChange={onChange}
        ariaLabel={label}
        disabled={disabled}
        className="mt-0.5"
      />
    </div>
  );
}

export function AutoBackupSection({ onRefreshAll, onNotify }: AutoBackupSectionProps) {
  const { t, isEn } = useI18n();
  const [status, setStatus] = useState<AutoBackupStatusDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);

  const [form, setForm] = useState<AutoBackupSettings>(DEFAULT_SETTINGS);
  const [showEncPassphrase, setShowEncPassphrase] = useState(false);
  const [showWebdavPassword, setShowWebdavPassword] = useState(false);
  const [activePresetId, setActivePresetId] = useState<string | null>(null);

  const [saving, setSaving] = useState(false);
  const [runningNow, setRunningNow] = useState(false);
  const [testingWebdav, setTestingWebdav] = useState(false);
  const [webdavTestResult, setWebdavTestResult] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  // Local archive actions state
  const [refreshingFiles, setRefreshingFiles] = useState(false);
  const [deletingFileName, setDeletingFileName] = useState<string | null>(null);
  const [restoreTarget, setRestoreTarget] = useState<LocalBackupFileDto | null>(null);
  const [restoreMode, setRestoreMode] = useState<'merge' | 'replace'>('merge');
  const [restorePassphrase, setRestorePassphrase] = useState('');
  const [showRestorePassphrase, setShowRestorePassphrase] = useState(false);
  const [restoring, setRestoring] = useState(false);

  // History expand state
  const [historyExpanded, setHistoryExpanded] = useState(false);

  const applyServerStatus = useCallback((next: AutoBackupStatusDto, syncForm: boolean) => {
    setStatus(next);
    setLoadError(null);
    if (syncForm) {
      setForm({
        ...DEFAULT_SETTINGS,
        ...next.settings,
        webdavPassword: '',
        clearWebdavPassword: false,
        encryptionPassphrase: '',
        clearEncryptionPassphrase: false,
      });
      setDirty(false);
    }
  }, []);

  const loadStatus = useCallback(
    async (syncForm = true) => {
      try {
        const res = await api.getAutoBackupStatus();
        applyServerStatus(res, syncForm);
        return res;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        setLoadError(msg);
        throw err;
      } finally {
        setLoading(false);
      }
    },
    [applyServerStatus],
  );

  useEffect(() => {
    void loadStatus(true).catch(() => {});
  }, [loadStatus]);

  const updateForm = (patch: Partial<AutoBackupSettings>) => {
    setDirty(true);
    setForm((prev) => ({ ...prev, ...patch }));
  };

  const { hour, minute } = useMemo(() => parseTimeOfDay(form.timeOfDay), [form.timeOfDay]);

  const hourOptions = useMemo<SelectOption[]>(
    () =>
      Array.from({ length: 24 }, (_, idx) => {
        const val = String(idx).padStart(2, '0');
        return { value: val, label: t('autoBackup.h', { val }) };
      }),
    [t],
  );

  const dayOfWeekOptions = useMemo<SelectOption[]>(
    () => [
      { value: '0', label: t('autoBackup.everySunday') },
      { value: '1', label: t('autoBackup.everyMonday') },
      { value: '2', label: t('autoBackup.everyTuesday') },
      { value: '3', label: t('autoBackup.everyWednesday') },
      { value: '4', label: t('autoBackup.everyThursday') },
      { value: '5', label: t('autoBackup.everyFriday') },
      { value: '6', label: t('autoBackup.everySaturday') },
    ],
    [t],
  );

  const minuteOptions = useMemo<SelectOption[]>(() => {
    const set = new Set(BASE_MINUTE_VALUES);
    set.add(minute);
    return Array.from(set)
      .sort()
      .map((val) => ({ value: val, label: t('autoBackup.m', { val }) }));
  }, [minute, t]);

  const activePreset = useMemo(
    () => WEBDAV_PRESETS.find((p) => p.id === activePresetId) ?? null,
    [activePresetId],
  );

  const handleSelectPreset = (preset: WebdavPreset) => {
    setActivePresetId(preset.id);
    setWebdavTestResult(null);
    const currentUrl = form.webdavUrl.trim();
    const isPresetSample = WEBDAV_PRESETS.some((p) => p.sampleUrl === currentUrl);
    const patch: Partial<AutoBackupSettings> = {};
    if (!currentUrl || isPresetSample) {
      patch.webdavUrl = preset.sampleUrl;
    }
    if (!form.webdavRemoteDir.trim()) {
      patch.webdavRemoteDir = preset.defaultSubfolder;
    }
    if (Object.keys(patch).length > 0) {
      updateForm(patch);
    }
  };

  const buildSubmitPayload = (): AutoBackupSettings => {
    const rawEncPass = form.encryptionPassphrase ?? '';
    const rawWebdavPass = form.webdavPassword ?? '';
    return {
      ...form,
      localDir: form.localDir.trim(),
      localRetentionCount: Math.max(1, Math.min(100, Number(form.localRetentionCount) || 7)),
      webdavUrl: form.webdavUrl.trim(),
      webdavUsername: form.webdavUsername.trim(),
      webdavRemoteDir: form.webdavRemoteDir.trim(),
      webdavRetentionCount: Math.max(1, Math.min(100, Number(form.webdavRetentionCount) || 14)),
      webdavPassword: rawWebdavPass || undefined,
      clearWebdavPassword: form.clearWebdavPassword || undefined,
      encryptionPassphrase: rawEncPass || undefined,
      clearEncryptionPassphrase: form.clearEncryptionPassphrase || undefined,
    };
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    const rawPass = form.encryptionPassphrase ?? '';
    if (rawPass.length > 0 && rawPass.length < 6) {
      onNotify(
        t('autoBackup.encryptionPassphraseMustBe'),
        true,
      );
      return;
    }
    const willHavePassphrase =
      rawPass.length >= 6 ||
      (Boolean(form.hasEncryptionPassphrase) && !form.clearEncryptionPassphrase);
    if (form.encryptionEnabled && !willHavePassphrase) {
      onNotify(
        t('autoBackup.setAnEncryptionPassphrase'),
        true,
      );
      return;
    }
    if (form.enabled && !form.localEnabled && !form.webdavEnabled) {
      onNotify(
        t('autoBackup.enableAtLeastOne'),
        true,
      );
      return;
    }

    setSaving(true);
    try {
      const savedStatus = await api.saveAutoBackupSettings(buildSubmitPayload());
      applyServerStatus(savedStatus, true);
      setWebdavTestResult(null);
      onNotify(t('autoBackup.scheduledAutoBackupSettings'));
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setSaving(false);
    }
  };

  const handleTestWebdav = async () => {
    if (!form.webdavUrl.trim()) {
      setWebdavTestResult({
        ok: false,
        message: t('autoBackup.pleaseEnterAWebdav'),
      });
      return;
    }
    setTestingWebdav(true);
    setWebdavTestResult(null);
    try {
      const res = await api.testWebdavConnection(buildSubmitPayload());
      setWebdavTestResult(res);
    } catch (err) {
      setWebdavTestResult({
        ok: false,
        message: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setTestingWebdav(false);
    }
  };

  const handleRunNow = async () => {
    setRunningNow(true);
    try {
      const res = await api.runAutoBackupNow();
      applyServerStatus(res.status, !dirty);
      if (res.run.status === 'SUCCESS') {
        const parts: string[] = [];
        if (res.run.localPath) parts.push(t('autoBackup.savedLocally'));
        if (res.run.webdavUploaded) parts.push(t('autoBackup.uploadedToWebdav'));
        const sep = isEn ? ', ' : '，';
        onNotify(
          t('autoBackup.manualBackupCompleted', {
            fileName: res.run.fileName,
            size: formatBytes(res.run.sizeBytes),
            parts: parts.length ? `${sep}${parts.join(sep)}` : '',
          }),
        );
      } else if (res.run.status === 'PARTIAL') {
        onNotify(
          t('autoBackup.manualBackupPartial', {
            detail: res.run.errorMessage ?? t('autoBackup.manualBackupPartialDefault'),
          }),
          true,
        );
      } else {
        onNotify(
          t('autoBackup.manualBackupFailed', {
            detail: res.run.errorMessage ?? t('autoBackup.manualBackupFailedDefault'),
          }),
          true,
        );
      }
    } catch (err) {
      await loadStatus(!dirty).catch(() => {});
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setRunningNow(false);
    }
  };

  const handleRefreshFiles = async () => {
    setRefreshingFiles(true);
    try {
      await loadStatus(!dirty);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setRefreshingFiles(false);
    }
  };

  const handleDeleteLocalFile = async (file: LocalBackupFileDto) => {
    if (
      !confirm(
        t('autoBackup.deleteLocalBackupArchive', { fileFileName: file.fileName }),
      )
    ) {
      return;
    }
    setDeletingFileName(file.fileName);
    try {
      const res = await api.deleteLocalBackup(file.fileName);
      setStatus((prev) => (prev ? { ...prev, localFiles: res.localFiles } : prev));
      onNotify(
        t('autoBackup.deletedLocalArchive', { fileFileName: file.fileName }),
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setDeletingFileName(null);
    }
  };

  const openRestoreModal = (file: LocalBackupFileDto) => {
    setRestoreTarget(file);
    setRestoreMode('merge');
    setRestorePassphrase('');
    setShowRestorePassphrase(false);
  };

  const handleConfirmRestore = async () => {
    if (!restoreTarget) return;
    if (restoreTarget.encrypted && !restorePassphrase.trim()) {
      onNotify(
        t('autoBackup.thisArchiveIsEncrypted'),
        true,
      );
      return;
    }
    if (
      restoreMode === 'replace' &&
      !confirm(
        t('autoBackup.restoreInReplaceMode', { restoreTargetFileName: restoreTarget.fileName }),
      )
    ) {
      return;
    }

    setRestoring(true);
    try {
      const res = await api.restoreLocalBackup(restoreTarget.fileName, {
        mode: restoreMode,
        passphrase: restoreTarget.encrypted ? restorePassphrase : undefined,
      });
      setRestoreTarget(null);
      setRestorePassphrase('');
      await onRefreshAll();
      await loadStatus(true).catch(() => {});
      onNotify(res.message);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setRestoring(false);
    }
  };

  const localFiles = status?.localFiles ?? [];
  const history = status?.history ?? [];
  const visibleHistory = historyExpanded ? history : history.slice(0, 10);

  const renderRunStatusPill = (runStatus: AutoBackupRunRecord['status']) => {
    if (runStatus === 'SUCCESS') return <Pill tone="success">{t('common.success')}</Pill>;
    if (runStatus === 'PARTIAL') return <Pill tone="warning">{t('autoBackup.partial')}</Pill>;
    return <Pill tone="error">{t('common.failed')}</Pill>;
  };

  return (
    <>
      <Card>
        <CardHeader
          title={
            <span className="inline-flex items-center gap-2.5 flex-wrap">
              <span>{t('autoBackup.scheduledAutoBackupRemote')}</span>
              {!loading && (
                <span className="inline-flex items-center gap-1.5 text-xs font-normal text-stone-500 dark:text-zinc-400">
                  <span
                    className={cn(
                      'size-1.5 rounded-full shrink-0',
                      status?.settings.enabled
                        ? 'bg-emerald-500'
                        : 'bg-neutral-300 dark:bg-zinc-600',
                    )}
                    aria-hidden="true"
                  />
                  <span className="font-mono text-[11.5px]">
                    {status?.settings.enabled
                      ? status.nextRunAt
                        ? t('common.enabledNext', {
                            statusNextRunAt: formatShortDateTime(status.nextRunAt),
                          })
                        : t('common.enabled')
                      : t('common.disabled')}
                  </span>
                </span>
              )}
            </span>
          }
          description={t('autoBackup.automaticallyBackUpDaily')}
          action={
            <Button
              type="button"
              variant="secondary"
              size="sm"
              loading={runningNow || Boolean(status?.running)}
              disabled={loading}
              onClick={handleRunNow}
              className="shrink-0"
            >
              {!runningNow && !status?.running && <Play className="size-3.5" />}
              {runningNow || status?.running
                ? t('autoBackup.backingUp')
                : t('autoBackup.backUpNow')}
            </Button>
          }
        />

        <form onSubmit={handleSave}>
          <CardBody className="space-y-6">
            {loadError && (
              <AlertBanner
                tone="error"
                title={t('autoBackup.failedToLoadAuto')}
                description={loadError}
                action={
                  <Button
                    type="button"
                    variant="secondary"
                    size="xs"
                    onClick={() => void loadStatus(true).catch(() => {})}
                  >
                    {t('common.retry')}
                  </Button>
                }
              />
            )}

            {/* Section A: Scheduled Plan */}
            <section className="space-y-4">
              <div className="flex items-center gap-2 text-xs font-semibold tracking-wide text-stone-700 dark:text-zinc-300">
                <CalendarClock className="size-3.5 text-[#b9481d] dark:text-[#ee8358]" />
                {t('autoBackup.schedule')}
              </div>

              <div className="rounded-xl border border-stone-200 dark:border-zinc-800 bg-neutral-50/70 dark:bg-zinc-950/50 p-4 space-y-4">
                <ToggleSwitch
                  checked={form.enabled}
                  onChange={(enabled) => updateForm({ enabled })}
                  label={t('autoBackup.enableScheduledAutoBackup')}
                  description={t('autoBackup.automaticallyExportSnapshotsIn')}
                />

                {/* Frequency Selector Cards */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-stone-200/80 dark:border-zinc-800">
                  {(
                    [
                      {
                        value: 'daily' as AutoBackupFrequency,
                        title: t('autoBackup.dailyBackup'),
                        desc: t('autoBackup.runAFullConfiguration'),
                        icon: CalendarClock,
                      },
                      {
                        value: 'weekly' as AutoBackupFrequency,
                        title: t('autoBackup.weeklyBackup'),
                        desc: t('autoBackup.archiveOnAFixed'),
                        icon: CalendarDays,
                      },
                    ] as const
                  ).map((opt) => {
                    const Icon = opt.icon;
                    const active = form.frequency === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        aria-pressed={active}
                        onClick={() => updateForm({ frequency: opt.value })}
                        className={cn(
                          'p-3.5 rounded-xl border text-left flex flex-col gap-2 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d85a2b]/40',
                          active
                            ? 'border-[#c84d20] dark:border-zinc-600 bg-stone-100/50 dark:bg-zinc-800/30 ring-1 ring-[#d85a2b]/25'
                            : 'border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 hover:border-stone-300 dark:hover:border-zinc-700',
                        )}
                      >
                        <div className="flex items-center justify-between gap-2 w-full">
                          <span className="inline-flex items-center gap-2 text-xs font-medium text-stone-900 dark:text-zinc-100">
                            <span
                              className={cn(
                                'size-7 rounded-lg inline-grid place-items-center shrink-0',
                                active
                                  ? 'bg-stone-200/80 dark:bg-zinc-800/70 text-[#b9481d] dark:text-[#ee8358]'
                                  : 'bg-neutral-100 dark:bg-zinc-800 text-stone-500 dark:text-zinc-400',
                              )}
                            >
                              <Icon className="size-3.5" />
                            </span>
                            {opt.title}
                          </span>
                          <span
                            className={cn(
                              'size-4 rounded-full border inline-grid place-items-center shrink-0',
                              active
                                ? 'border-stone-900 dark:border-[#e26d3f] bg-stone-900 dark:bg-[#d85a2b] text-white'
                                : 'border-stone-300 dark:border-zinc-600 bg-white dark:bg-zinc-900',
                            )}
                            aria-hidden="true"
                          >
                            {active && <Check className="size-2.5" />}
                          </span>
                        </div>
                        <p className="text-[11.5px] leading-relaxed text-stone-500 dark:text-zinc-400">
                          {opt.desc}
                        </p>
                      </button>
                    );
                  })}
                </div>

                {/* Schedule Time & Day of Week */}
                <div
                  className={cn(
                    'grid grid-cols-1 gap-3',
                    form.frequency === 'weekly' ? 'sm:grid-cols-3' : 'sm:grid-cols-2',
                  )}
                >
                  {form.frequency === 'weekly' && (
                    <FormField label={t('common.dayOfWeek')} htmlFor="autobackup-dow">
                      <Select
                        id="autobackup-dow"
                        value={String(form.dayOfWeek)}
                        options={dayOfWeekOptions}
                        onValueChange={(val) => updateForm({ dayOfWeek: Number(val) })}
                      />
                    </FormField>
                  )}

                  <FormField label={t('common.hour')} htmlFor="autobackup-hour">
                    <Select
                      id="autobackup-hour"
                      mono
                      value={hour}
                      options={hourOptions}
                      onValueChange={(nextHour) =>
                        updateForm({ timeOfDay: `${nextHour}:${minute}` })
                      }
                    />
                  </FormField>

                  <FormField label={t('common.minute')} htmlFor="autobackup-minute">
                    <Select
                      id="autobackup-minute"
                      mono
                      value={minute}
                      options={minuteOptions}
                      onValueChange={(nextMin) =>
                        updateForm({ timeOfDay: `${hour}:${nextMin}` })
                      }
                    />
                  </FormField>
                </div>

                {/* Content & Notification Checkboxes */}
                <div className="pt-2 border-t border-stone-200/80 dark:border-zinc-800 space-y-2">
                  <div className="text-xs font-medium text-stone-700 dark:text-zinc-300">
                    {t('autoBackup.backupContentsNotifications')}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs text-stone-600 dark:text-zinc-300">
                    <label className="flex items-center gap-2 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={form.includeCredentials}
                        onChange={(e) => updateForm({ includeCredentials: e.target.checked })}
                        className="rounded border-stone-300 dark:border-zinc-600 text-[#b9481d] focus:ring-[#d85a2b]/30"
                      />
                      {t('common.includeAccountCredentialsApi')}
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={form.includeHistory}
                        onChange={(e) => updateForm({ includeHistory: e.target.checked })}
                        className="rounded border-stone-300 dark:border-zinc-600 text-[#b9481d] focus:ring-[#d85a2b]/30"
                      />
                      {t('common.includeSyncRunHistory')}
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={form.notifyOnFailure}
                        onChange={(e) => updateForm({ notifyOnFailure: e.target.checked })}
                        className="rounded border-stone-300 dark:border-zinc-600 text-[#b9481d] focus:ring-[#d85a2b]/30"
                      />
                      {t('autoBackup.notifyOnBackupFailure')}
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={form.notifyOnSuccess}
                        onChange={(e) => updateForm({ notifyOnSuccess: e.target.checked })}
                        className="rounded border-stone-300 dark:border-zinc-600 text-[#b9481d] focus:ring-[#d85a2b]/30"
                      />
                      {t('autoBackup.alsoNotifyOnBackup')}
                    </label>
                  </div>
                </div>

                {form.includeCredentials && !form.encryptionEnabled && (
                  <AlertBanner
                    tone="warning"
                    title={t('autoBackup.passphraseEncryptionRecommended')}
                    description={t('autoBackup.credentialsAndApiKeys')}
                  />
                )}
              </div>
            </section>

            {/* Section B: Passphrase Encryption */}
            <section className="space-y-4 pt-5 border-t border-stone-200 dark:border-zinc-800">
              <div className="flex items-center gap-2 text-xs font-semibold tracking-wide text-stone-700 dark:text-zinc-300">
                <KeyRound className="size-3.5 text-[#b9481d] dark:text-[#ee8358]" />
                {t('autoBackup.passphraseEncryptionScryptAes')}
              </div>

              <div className="rounded-xl border border-stone-200 dark:border-zinc-800 bg-neutral-50/70 dark:bg-zinc-950/50 p-4 space-y-4">
                <ToggleSwitch
                  checked={form.encryptionEnabled}
                  onChange={(encryptionEnabled) => updateForm({ encryptionEnabled })}
                  label={t('autoBackup.encryptBackupFiles')}
                  description={t('autoBackup.deriveAKeyFrom')}
                />

                {form.encryptionEnabled && (
                  <div className="space-y-3 pt-2 border-t border-stone-200/80 dark:border-zinc-800">
                    <FormField
                      label={t('autoBackup.encryptionPassphrase')}
                      htmlFor="autobackup-enc-passphrase"
                      action={
                        form.hasEncryptionPassphrase && !form.clearEncryptionPassphrase ? (
                          <Button
                            type="button"
                            variant="ghost"
                            size="xs"
                            className="text-rose-600 dark:text-rose-400 hover:text-rose-700 dark:hover:text-rose-300"
                            onClick={() =>
                              updateForm({
                                clearEncryptionPassphrase: true,
                                encryptionPassphrase: '',
                              })
                            }
                          >
                            {t('autoBackup.clear')}
                          </Button>
                        ) : form.clearEncryptionPassphrase ? (
                          <Button
                            type="button"
                            variant="ghost"
                            size="xs"
                            onClick={() => updateForm({ clearEncryptionPassphrase: false })}
                          >
                            {t('autoBackup.undoClear')}
                          </Button>
                        ) : undefined
                      }
                      help={
                        form.clearEncryptionPassphrase
                          ? t('autoBackup.markedToClearThe')
                          : form.hasEncryptionPassphrase
                            ? t('autoBackup.passphraseIsSavedEncrypted')
                            : t('autoBackup.atLeast6Characters')
                      }
                    >
                      <div className="relative">
                        <Input
                          id="autobackup-enc-passphrase"
                          type={showEncPassphrase ? 'text' : 'password'}
                          autoComplete="new-password"
                          mono
                          value={form.encryptionPassphrase ?? ''}
                          onChange={(e) =>
                            updateForm({
                              encryptionPassphrase: e.target.value,
                              clearEncryptionPassphrase: false,
                            })
                          }
                          placeholder={
                            form.hasEncryptionPassphrase && !form.clearEncryptionPassphrase
                              ? t('autoBackup.passphraseConfiguredLeaveBlank')
                              : t('autoBackup.enterACustomPassphrase')
                          }
                          className="pr-9"
                        />
                        <button
                          type="button"
                          onClick={() => setShowEncPassphrase((v) => !v)}
                          aria-label={
                            showEncPassphrase
                              ? t('common.hidePassphrase')
                              : t('common.showPassphrase')
                          }
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-stone-400 hover:text-stone-700 dark:text-zinc-500 dark:hover:text-zinc-200 cursor-pointer"
                        >
                          {showEncPassphrase ? (
                            <EyeOff className="size-4" />
                          ) : (
                            <Eye className="size-4" />
                          )}
                        </button>
                      </div>
                    </FormField>

                    <AlertBanner
                      tone="info"
                      icon={<ShieldCheck className="size-5" />}
                      title={t('autoBackup.safeForCloudDrives')}
                      description={t('autoBackup.encryptedEncJsonArchives')}
                    />
                  </div>
                )}
              </div>
            </section>

            {/* Section C: Local Rolling Archive */}
            <section className="space-y-4 pt-5 border-t border-stone-200 dark:border-zinc-800">
              <div className="flex items-center gap-2 text-xs font-semibold tracking-wide text-stone-700 dark:text-zinc-300">
                <HardDrive className="size-3.5 text-[#b9481d] dark:text-[#ee8358]" />
                {t('autoBackup.localRollingArchive')}
              </div>

              <div className="rounded-xl border border-stone-200 dark:border-zinc-800 bg-neutral-50/70 dark:bg-zinc-950/50 p-4 space-y-4">
                <ToggleSwitch
                  checked={form.localEnabled}
                  onChange={(localEnabled) => updateForm({ localEnabled })}
                  label={t('autoBackup.enableLocalRollingBackup')}
                  description={t('autoBackup.automaticallyWriteBackupsTo')}
                />

                {form.localEnabled && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2 border-t border-stone-200/80 dark:border-zinc-800">
                    <FormField
                      label={t('autoBackup.localBackupDirectory')}
                      htmlFor="autobackup-local-dir"
                      className="sm:col-span-2"
                      help={
                        status?.resolvedLocalDir
                          ? t('autoBackup.leaveBlankForDefault', { statusResolvedLocalDir: status.resolvedLocalDir })
                          : t('autoBackup.leaveBlankToUse')
                      }
                    >
                      <Input
                        id="autobackup-local-dir"
                        mono
                        value={form.localDir}
                        onChange={(e) => updateForm({ localDir: e.target.value })}
                        placeholder={
                          status?.resolvedLocalDir
                            ? t('autoBackup.default', { statusResolvedLocalDir: status.resolvedLocalDir })
                            : t('autoBackup.defaultDataBackups')
                        }
                      />
                    </FormField>

                    <FormField
                      label={t('autoBackup.retentionCount')}
                      htmlFor="autobackup-local-retention"
                      help={t('autoBackup.range1To100')}
                    >
                      <Input
                        id="autobackup-local-retention"
                        type="number"
                        mono
                        min={1}
                        max={100}
                        value={form.localRetentionCount}
                        onChange={(e) =>
                          updateForm({
                            localRetentionCount: Math.max(
                              1,
                              Math.min(100, Number.parseInt(e.target.value || '1', 10) || 1),
                            ),
                          })
                        }
                      />
                    </FormField>
                  </div>
                )}
              </div>
            </section>

            {/* Section D: WebDAV Remote Sync */}
            <section className="space-y-4 pt-5 border-t border-stone-200 dark:border-zinc-800">
              <div className="flex items-center gap-2 text-xs font-semibold tracking-wide text-stone-700 dark:text-zinc-300">
                <Cloud className="size-3.5 text-[#b9481d] dark:text-[#ee8358]" />
                {t('autoBackup.webdavRemoteSync')}
              </div>

              <div className="rounded-xl border border-stone-200 dark:border-zinc-800 bg-neutral-50/70 dark:bg-zinc-950/50 p-4 space-y-4">
                <ToggleSwitch
                  checked={form.webdavEnabled}
                  onChange={(webdavEnabled) => updateForm({ webdavEnabled })}
                  label={t('autoBackup.enableWebdavAutoUpload')}
                  description={t('autoBackup.uploadEveryScheduledOr')}
                />

                {form.webdavEnabled && (
                  <div className="space-y-4 pt-2 border-t border-stone-200/80 dark:border-zinc-800">
                    {/* Quick Preset Chips */}
                    <div className="space-y-2">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-medium text-stone-600 dark:text-zinc-400">
                          {t('autoBackup.serverPresets')}
                        </span>
                        {WEBDAV_PRESETS.map((preset) => {
                          const selected = activePresetId === preset.id;
                          return (
                            <button
                              key={preset.id}
                              type="button"
                              onClick={() => handleSelectPreset(preset)}
                              className={cn(
                                'px-2.5 py-1 rounded-full text-xs font-medium border transition-colors cursor-pointer',
                                selected
                                  ? 'border-[#c84d20] bg-stone-100 text-[#b9481d] dark:border-zinc-600 dark:bg-zinc-800/50 dark:text-[#f09a75]'
                                  : 'border-stone-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-stone-600 dark:text-zinc-300 hover:border-stone-300 dark:hover:border-zinc-600',
                              )}
                            >
                              {t(preset.labelKey)}
                            </button>
                          );
                        })}
                      </div>
                      {activePreset && (
                        <p className="text-[11.5px] leading-relaxed text-stone-500 dark:text-zinc-400">
                          {t(activePreset.hintKey)}
                        </p>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                      <FormField
                        label={t('autoBackup.webdavUrl')}
                        htmlFor="autobackup-webdav-url"
                        className="sm:col-span-2"
                        help={t('autoBackup.enterTheWebdavRoot')}
                      >
                        <Input
                          id="autobackup-webdav-url"
                          mono
                          value={form.webdavUrl}
                          onChange={(e) => {
                            setWebdavTestResult(null);
                            updateForm({ webdavUrl: e.target.value });
                          }}
                          placeholder={
                            activePreset?.urlPlaceholder ?? 'https://dav.jianguoyun.com/dav/'
                          }
                        />
                      </FormField>

                      <FormField
                        label={t('autoBackup.remoteSubfolderOptional')}
                        htmlFor="autobackup-webdav-dir"
                        help={t('autoBackup.createdAutomaticallyOnRemote')}
                      >
                        <Input
                          id="autobackup-webdav-dir"
                          mono
                          value={form.webdavRemoteDir}
                          onChange={(e) => {
                            setWebdavTestResult(null);
                            updateForm({ webdavRemoteDir: e.target.value });
                          }}
                          placeholder={activePreset?.defaultSubfolder ?? 'TunesyncBackups'}
                        />
                      </FormField>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                      <FormField label={t('common.username')} htmlFor="autobackup-webdav-user">
                        <Input
                          id="autobackup-webdav-user"
                          mono
                          autoComplete="username"
                          value={form.webdavUsername}
                          onChange={(e) => {
                            setWebdavTestResult(null);
                            updateForm({ webdavUsername: e.target.value });
                          }}
                          placeholder="user@example.com"
                        />
                      </FormField>

                      <FormField
                        label={t('autoBackup.passwordAppPassword')}
                        htmlFor="autobackup-webdav-pass"
                        action={
                          form.hasWebdavPassword && !form.clearWebdavPassword ? (
                            <Button
                              type="button"
                              variant="ghost"
                              size="xs"
                              className="text-rose-600 dark:text-rose-400 hover:text-rose-700 dark:hover:text-rose-300"
                              onClick={() =>
                                updateForm({
                                  clearWebdavPassword: true,
                                  webdavPassword: '',
                                })
                              }
                            >
                              {t('autoBackup.clear2')}
                            </Button>
                          ) : form.clearWebdavPassword ? (
                            <Button
                              type="button"
                              variant="ghost"
                              size="xs"
                              onClick={() => updateForm({ clearWebdavPassword: false })}
                            >
                              {t('autoBackup.undoClear')}
                            </Button>
                          ) : undefined
                        }
                      >
                        <div className="relative">
                          <Input
                            id="autobackup-webdav-pass"
                            type={showWebdavPassword ? 'text' : 'password'}
                            autoComplete="new-password"
                            mono
                            value={form.webdavPassword ?? ''}
                            onChange={(e) => {
                              setWebdavTestResult(null);
                              updateForm({
                                webdavPassword: e.target.value,
                                clearWebdavPassword: false,
                              });
                            }}
                            placeholder={
                              form.hasWebdavPassword && !form.clearWebdavPassword
                                ? t('autoBackup.passwordSavedLeaveBlank')
                                : t('autoBackup.enterWebdavPassword')
                            }
                            className="pr-9"
                          />
                          <button
                            type="button"
                            onClick={() => setShowWebdavPassword((v) => !v)}
                            aria-label={
                              showWebdavPassword
                                ? t('common.hidePassword')
                                : t('common.showPassword')
                            }
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-stone-400 hover:text-stone-700 dark:text-zinc-500 dark:hover:text-zinc-200 cursor-pointer"
                          >
                            {showWebdavPassword ? (
                              <EyeOff className="size-4" />
                            ) : (
                              <Eye className="size-4" />
                            )}
                          </button>
                        </div>
                      </FormField>

                      <FormField
                        label={t('autoBackup.remoteRetention')}
                        htmlFor="autobackup-webdav-retention"
                        help={t('autoBackup.range1To1002')}
                      >
                        <Input
                          id="autobackup-webdav-retention"
                          type="number"
                          mono
                          min={1}
                          max={100}
                          value={form.webdavRetentionCount}
                          onChange={(e) =>
                            updateForm({
                              webdavRetentionCount: Math.max(
                                1,
                                Math.min(100, Number.parseInt(e.target.value || '1', 10) || 1),
                              ),
                            })
                          }
                        />
                      </FormField>
                    </div>

                    <div className="flex items-center justify-between gap-3 flex-wrap pt-1">
                      <span className="text-[11.5px] text-stone-500 dark:text-zinc-400">
                        {t('autoBackup.passwordsAreEncryptedOn')}
                      </span>
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        loading={testingWebdav}
                        onClick={handleTestWebdav}
                      >
                        {!testingWebdav && <Wifi className="size-3.5" />}
                        {testingWebdav
                          ? t('autoBackup.testing')
                          : t('autoBackup.testWebdavConnection')}
                      </Button>
                    </div>

                    {webdavTestResult && (
                      <AlertBanner
                        tone={webdavTestResult.ok ? 'success' : 'error'}
                        title={
                          webdavTestResult.ok
                            ? t('autoBackup.webdavConnectionSucceeded')
                            : t('autoBackup.webdavConnectionFailed')
                        }
                        description={localizeAlertMessage(webdavTestResult.message, isEn)}
                      />
                    )}
                  </div>
                )}
              </div>
            </section>
          </CardBody>

          <CardFooter className="justify-between flex-wrap">
            <span className="text-xs text-stone-500 dark:text-zinc-400">
              {dirty
                ? t('autoBackup.unsavedAutoBackupChanges')
                : t('autoBackup.scheduleTakesEffectImmediately')}
            </span>
            <Button type="submit" variant="primary" loading={saving} disabled={loading}>
              {saving
                ? t('common.saving')
                : t('autoBackup.saveAutoBackupSettings')}
            </Button>
          </CardFooter>
        </form>

        {/* Section E: Local Rolling Archive List */}
        <div className="border-t border-stone-200 dark:border-zinc-800 p-4 sm:p-5 space-y-3.5">
          <div className="flex items-start justify-between gap-3 flex-wrap">
            <div className="space-y-0.5 min-w-0">
              <div className="text-[13.5px] font-medium text-stone-900 dark:text-zinc-100 flex items-center gap-2">
                <FolderArchive className="size-4 text-[#b9481d] dark:text-[#ee8358] shrink-0" />
                {t('autoBackup.localBackupArchivesRolling')}
                <Pill tone="neutral" mono>
                  {t('autoBackup.label', { localFilesLength: localFiles.length })}
                </Pill>
              </div>
              {status?.resolvedLocalDir && (
                <p className="text-[11.5px] font-mono text-stone-500 dark:text-zinc-400 truncate">
                  {status.resolvedLocalDir}
                </p>
              )}
            </div>
            <Button
              type="button"
              variant="ghost"
              size="xs"
              loading={refreshingFiles}
              onClick={handleRefreshFiles}
            >
              {!refreshingFiles && <RefreshCw className="size-3" />}
              {t('autoBackup.refresh')}
            </Button>
          </div>

          {localFiles.length === 0 ? (
            <div className="rounded-xl border border-dashed border-stone-200 dark:border-zinc-800 bg-neutral-50/50 dark:bg-zinc-950/40 px-4 py-6 text-center space-y-1">
              <Archive className="size-5 mx-auto text-stone-400 dark:text-zinc-500" />
              <div className="text-xs font-medium text-stone-600 dark:text-zinc-300">
                {t('autoBackup.noLocalBackupArchives')}
              </div>
              <p className="text-[11.5px] text-stone-400 dark:text-zinc-500">
                {t('autoBackup.clickBackUpNow')}
              </p>
            </div>
          ) : (
            <div className="divide-y divide-stone-200/80 dark:divide-zinc-800 rounded-xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-950/40 overflow-hidden">
              {localFiles.map((file) => (
                <div
                  key={file.fileName}
                  className="px-3.5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-neutral-50/70 dark:hover:bg-zinc-900/60"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="text-xs font-medium font-mono text-stone-900 dark:text-zinc-100 break-all">
                      {file.fileName}
                    </div>
                    <div className="flex items-center gap-x-2 gap-y-1 flex-wrap text-[11.5px] text-stone-500 dark:text-zinc-400">
                      <span className="font-mono tabular-nums">{formatBytes(file.sizeBytes)}</span>
                      <span className="text-stone-300 dark:text-zinc-700" aria-hidden="true">
                        ·
                      </span>
                      <span className="font-mono tabular-nums">
                        {formatFullDateTime(file.modifiedAt)}
                      </span>
                      {file.encrypted && (
                        <>
                          <span className="text-stone-300 dark:text-zinc-700" aria-hidden="true">
                            ·
                          </span>
                          <span className="inline-flex items-center gap-1 text-[#b9481d] dark:text-[#ee8358] font-medium">
                            <Lock className="size-3 shrink-0" />
                            {t('autoBackup.encrypted')}
                          </span>
                        </>
                      )}
                      {file.includeCredentials && (
                        <>
                          <span className="text-stone-300 dark:text-zinc-700" aria-hidden="true">
                            ·
                          </span>
                          <span className="inline-flex items-center text-amber-600 dark:text-amber-400 font-medium">
                            {t('autoBackup.withCredentials')}
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <a
                      href={api.getLocalBackupDownloadUrl(file.fileName)}
                      download={file.fileName}
                      className="inline-flex items-center justify-center h-7 px-2 text-[11.5px] gap-1 rounded-md font-medium whitespace-nowrap bg-white dark:bg-zinc-900 border border-stone-200 dark:border-zinc-700 text-stone-700 dark:text-zinc-200 hover:bg-neutral-50 dark:hover:bg-zinc-800 hover:border-stone-300 dark:hover:border-zinc-600 shadow-xs"
                    >
                      <Download className="size-3" />
                      {t('autoBackup.download')}
                    </a>
                    <Button
                      type="button"
                      variant="secondary"
                      size="xs"
                      onClick={() => openRestoreModal(file)}
                    >
                      <RotateCcw className="size-3" />
                      {t('autoBackup.restore')}
                    </Button>
                    <Button
                      type="button"
                      variant="danger-soft"
                      size="xs"
                      loading={deletingFileName === file.fileName}
                      onClick={() => handleDeleteLocalFile(file)}
                    >
                      {deletingFileName !== file.fileName && <Trash2 className="size-3" />}
                      {t('common.delete')}
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Section F: Recent Backup Run History */}
        <div className="border-t border-stone-200 dark:border-zinc-800 p-4 sm:p-5 space-y-3.5">
          <div className="flex items-center justify-between gap-2">
            <div className="text-[13.5px] font-medium text-stone-900 dark:text-zinc-100 flex items-center gap-2">
              <History className="size-4 text-[#b9481d] dark:text-[#ee8358] shrink-0" />
              {t('autoBackup.recentBackupRuns')}
              {history.length > 0 && (
                <Pill tone="neutral" mono>
                  {t('autoBackup.label2', { historyLength: history.length })}
                </Pill>
              )}
            </div>
            {history.length > 10 && (
              <Button
                type="button"
                variant="ghost"
                size="xs"
                onClick={() => setHistoryExpanded((v) => !v)}
              >
                {historyExpanded ? (
                  <>
                    <ChevronUp className="size-3" />
                    {t('autoBackup.collapse')}
                  </>
                ) : (
                  <>
                    <ChevronDown className="size-3" />
                    {t('autoBackup.showAll', { historyLength: history.length })}
                  </>
                )}
              </Button>
            )}
          </div>

          {history.length === 0 ? (
            <div className="rounded-xl border border-dashed border-stone-200 dark:border-zinc-800 bg-neutral-50/50 dark:bg-zinc-950/40 px-4 py-5 text-center text-xs text-stone-400 dark:text-zinc-500">
              {t('autoBackup.noScheduledOrManual')}
            </div>
          ) : (
            <div className="divide-y divide-stone-200/80 dark:divide-zinc-800 rounded-xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-950/40 overflow-hidden">
              {visibleHistory.map((run) => (
                <div key={run.id} className="px-3.5 py-2.5 space-y-1.5">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-xs font-mono text-stone-700 dark:text-zinc-200">
                        {formatFullDateTime(run.startedAt)}
                      </span>
                      <Pill tone="neutral">
                        {run.trigger === 'SCHEDULED'
                          ? t('common.scheduled')
                          : t('common.manual')}
                      </Pill>
                      {renderRunStatusPill(run.status)}
                      {run.encrypted && (
                        <Pill tone="info">
                          <Lock className="size-2.5" />
                          {t('autoBackup.encrypted')}
                        </Pill>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5 flex-wrap text-[11px]">
                      {run.localPath ? (
                        <Pill tone="success">
                          <HardDrive className="size-2.5" />
                          {t('autoBackup.savedLocally2')}
                          {run.localPrunedCount > 0
                            ? t('autoBackup.pruned', { runLocalPrunedCount: run.localPrunedCount })
                            : ''}
                        </Pill>
                      ) : (
                        <Pill tone="neutral">{t('autoBackup.localSkipped')}</Pill>
                      )}

                      {run.webdavUploaded ? (
                        <Pill tone="success">
                          <Cloud className="size-2.5" />
                          {t('autoBackup.webdavUploaded')}
                          {run.webdavPrunedCount > 0
                            ? t('autoBackup.pruned2', { runWebdavPrunedCount: run.webdavPrunedCount })
                            : ''}
                        </Pill>
                      ) : run.webdavRemoteUrl ? (
                        <Pill tone="error">
                          <Cloud className="size-2.5" />
                          {t('autoBackup.webdavFailed')}
                        </Pill>
                      ) : null}

                      {run.sizeBytes > 0 && (
                        <span className="font-mono text-stone-500 dark:text-zinc-400 pl-1">
                          {formatBytes(run.sizeBytes)}
                        </span>
                      )}
                    </div>
                  </div>

                  {run.fileName && (
                    <div className="text-[11px] font-mono text-stone-500 dark:text-zinc-400 truncate">
                      {run.fileName}
                    </div>
                  )}

                  {run.errorMessage && (
                    <div className="text-xs text-rose-600 dark:text-rose-400 leading-relaxed break-words">
                      {localizeAlertMessage(run.errorMessage, isEn)}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </Card>

      {/* One-click Local Archive Restore Modal */}
      <Modal
        open={Boolean(restoreTarget)}
        onClose={() => {
          if (!restoring) {
            setRestoreTarget(null);
            setRestorePassphrase('');
          }
        }}
        title={t('autoBackup.restoreFromLocalArchive')}
        description={t('autoBackup.chooseARestoreMode')}
        size="md"
        footer={
          <>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={restoring}
              onClick={() => {
                setRestoreTarget(null);
                setRestorePassphrase('');
              }}
            >
              {t('common.cancel')}
            </Button>
            <Button
              type="button"
              variant={restoreMode === 'replace' ? 'danger-soft' : 'primary'}
              size="sm"
              loading={restoring}
              disabled={Boolean(restoreTarget?.encrypted && !restorePassphrase.trim())}
              onClick={handleConfirmRestore}
            >
              {!restoring && <RotateCcw className="size-3.5" />}
              {restoring
                ? t('autoBackup.restoring')
                : restoreMode === 'replace'
                  ? t('common.confirmReplaceRestore')
                  : t('autoBackup.confirmMergeRestore')}
            </Button>
          </>
        }
      >
        {restoreTarget && (
          <div className="space-y-4">
            <div className="rounded-xl border border-stone-200 dark:border-zinc-800 bg-neutral-50 dark:bg-zinc-950 p-3.5 space-y-1.5">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs font-medium font-mono text-stone-900 dark:text-zinc-100 break-all">
                  {restoreTarget.fileName}
                </span>
                {restoreTarget.encrypted && (
                  <Pill tone="info">
                    <Lock className="size-2.5" />
                    {t('autoBackup.aes256GcmEncrypted')}
                  </Pill>
                )}
                {restoreTarget.includeCredentials && (
                  <Pill tone="warning">{t('common.includesCredentials')}</Pill>
                )}
              </div>
              <div className="text-[11.5px] font-mono text-stone-500 dark:text-zinc-400">
                {t('autoBackup.sizeCreated', { restoreTargetSizeBytes: formatBytes(restoreTarget.sizeBytes), restoreTargetModifiedAt: formatFullDateTime(restoreTarget.modifiedAt) })}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setRestoreMode('merge')}
                className={cn(
                  'rounded-xl border p-3 text-left transition-all cursor-pointer',
                  restoreMode === 'merge'
                    ? 'border-[#c84d20] bg-stone-100/40 dark:bg-zinc-800/20 ring-1 ring-[#d85a2b]/20'
                    : 'border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 hover:border-stone-300 dark:hover:border-zinc-700',
                )}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-stone-900 dark:text-zinc-100">
                    {t('autoBackup.mergeRestoreRecommended')}
                  </span>
                  <Pill tone="success">{t('common.keepsExistingData')}</Pill>
                </div>
                <p className="text-[11px] text-stone-500 dark:text-zinc-400 mt-1 leading-relaxed">
                  {t('autoBackup.mergesAccountsRulesMappings')}
                </p>
              </button>

              <button
                type="button"
                onClick={() => setRestoreMode('replace')}
                className={cn(
                  'rounded-xl border p-3 text-left transition-all cursor-pointer',
                  restoreMode === 'replace'
                    ? 'border-rose-500 bg-rose-50/40 dark:bg-rose-950/20 ring-1 ring-rose-500/20'
                    : 'border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 hover:border-stone-300 dark:hover:border-zinc-700',
                )}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-stone-900 dark:text-zinc-100 flex items-center gap-1">
                    <ShieldAlert className="size-3.5 text-rose-500" />
                    {t('common.replaceRestore')}
                  </span>
                  <Pill tone="error">{t('common.clearsExistingData')}</Pill>
                </div>
                <p className="text-[11px] text-stone-500 dark:text-zinc-400 mt-1 leading-relaxed">
                  {t('autoBackup.clearsAllLocalAccounts')}
                </p>
              </button>
            </div>

            {restoreTarget.encrypted && (
              <FormField
                label={t('autoBackup.decryptionPassphrase')}
                htmlFor="restore-local-passphrase"
                help={t('autoBackup.thisArchiveIsEncrypted2')}
              >
                <div className="relative">
                  <Input
                    id="restore-local-passphrase"
                    type={showRestorePassphrase ? 'text' : 'password'}
                    autoComplete="current-password"
                    mono
                    value={restorePassphrase}
                    onChange={(e) => setRestorePassphrase(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && restorePassphrase.trim() && !restoring) {
                        e.preventDefault();
                        void handleConfirmRestore();
                      }
                    }}
                    placeholder={t('autoBackup.enterEncryptionPassphrase')}
                    className="pr-9"
                  />
                  <button
                    type="button"
                    onClick={() => setShowRestorePassphrase((v) => !v)}
                    aria-label={
                      showRestorePassphrase
                        ? t('common.hidePassphrase')
                        : t('common.showPassphrase')
                    }
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-stone-400 hover:text-stone-700 dark:text-zinc-500 dark:hover:text-zinc-200 cursor-pointer"
                  >
                    {showRestorePassphrase ? (
                      <EyeOff className="size-4" />
                    ) : (
                      <Eye className="size-4" />
                    )}
                  </button>
                </div>
              </FormField>
            )}
          </div>
        )}
      </Modal>
    </>
  );
}
