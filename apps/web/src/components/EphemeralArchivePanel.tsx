import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Archive,
  ArrowRight,
  CheckCircle2,
  Clock,
  Link2,
  Moon,
  Pencil,
  Play,
  Radar,
  RefreshCw,
  Save,
  Trash2,
} from 'lucide-react';
import {
  isVideoPlatform,
  type EphemeralArchiveOverviewDto,
  type EphemeralArchiveRuleDto,
  type EphemeralPlaylistCandidateDto,
  type EphemeralPlaylistKind,
  type PlatformAccountDto,
  type PlaylistSummary,
  type VersionPolicy,
  type VideoMatchOptions,
} from '@tunesync/shared';
import { api } from '../api';
import { useI18n, type TranslationKey } from '../lib/i18n';
import { getPlatformLabel } from './Badges';
import { EphemeralArchiveEmblem } from './EmptyIllustrations';
import { PlatformLogo } from './PlatformLogos';
import {
  DEFAULT_VIDEO_MATCH_OPTIONS,
  VideoMatchOptionsPanel,
} from './VideoMatchOptionsPanel';
import {
  AlertBanner,
  Button,
  Card,
  CardBody,
  CardHeader,
  EmptyState,
  FormField,
  Input,
  Modal,
  Pill,
  Select,
  Switch,
  TimePicker,
  type SelectOption,
} from './ui';

interface EphemeralArchivePanelProps {
  accounts: PlatformAccountDto[];
  onNotify: (msg: string, isError?: boolean) => void;
  onSyncRule: (ruleId: string) => void;
  onRefreshParent: () => Promise<void>;
  busyRuleIds: ReadonlySet<string>;
}

const CREATE_NEW_PLAYLIST_VALUE = '__create_new__';

function kindLabelKey(kind: EphemeralPlaylistKind): TranslationKey {
  switch (kind) {
    case 'DAILY_RECOMMEND':
      return 'ephemeral.kindDaily';
    case 'DISCOVER_WEEKLY':
      return 'ephemeral.kindDiscover';
    case 'RELEASE_RADAR':
      return 'ephemeral.kindRadar';
    case 'MIX_ROTATING':
      return 'ephemeral.kindMix';
    case 'CUSTOM':
    default:
      return 'ephemeral.kindCustom';
  }
}

export function EphemeralArchivePanel({
  accounts,
  onNotify,
  onSyncRule,
  onRefreshParent,
  busyRuleIds,
}: EphemeralArchivePanelProps) {
  const { t, isEn } = useI18n();
  const [overview, setOverview] = useState<EphemeralArchiveOverviewDto | null>(null);
  const [scanning, setScanning] = useState(false);

  const [selectedCandidate, setSelectedCandidate] =
    useState<EphemeralPlaylistCandidateDto | null>(null);
  const [editingArchive, setEditingArchive] = useState<EphemeralArchiveRuleDto | null>(null);
  const [manualMode, setManualMode] = useState(false);
  const [manualSourceAccountId, setManualSourceAccountId] = useState('');
  const [manualSourcePlaylistInput, setManualSourcePlaylistInput] = useState('');
  const [manualSourceName, setManualSourceName] = useState('');
  const [targetAccountId, setTargetAccountId] = useState('');
  const [targetPlaylists, setTargetPlaylists] = useState<PlaylistSummary[]>([]);
  const [loadingPlaylists, setLoadingPlaylists] = useState(false);
  const [targetPlaylistId, setTargetPlaylistId] = useState(CREATE_NEW_PLAYLIST_VALUE);
  const [newPlaylistName, setNewPlaylistName] = useState('');
  const [ruleName, setRuleName] = useState('');
  const [pollIntervalMinutes, setPollIntervalMinutes] = useState(1440);
  const [versionPolicy, setVersionPolicy] = useState<VersionPolicy>('PREFER_STUDIO');
  const [skipInstrumental, setSkipInstrumental] = useState(false);
  const [skipRemix, setSkipRemix] = useState(false);
  const [idleSyncOnly, setIdleSyncOnly] = useState(false);
  const [idleStartTime, setIdleStartTime] = useState('00:00');
  const [idleEndTime, setIdleEndTime] = useState('07:00');
  const [videoOptions, setVideoOptions] = useState<VideoMatchOptions>(DEFAULT_VIDEO_MATCH_OPTIONS);
  const [submitting, setSubmitting] = useState(false);

  const writableAccounts = useMemo(
    () => accounts.filter((a) => a.authMode !== 'public_only'),
    [accounts],
  );

  const selectedTargetAccount = useMemo(
    () => writableAccounts.find((a) => a.id === targetAccountId),
    [writableAccounts, targetAccountId],
  );

  const loadOverview = useCallback(
    async (scan = true) => {
      setScanning(true);
      try {
        const res = await api.getEphemeralArchives({ scan });
        setOverview(res);
      } catch (err) {
        onNotify(err instanceof Error ? err.message : String(err), true);
      } finally {
        setScanning(false);
      }
    },
    [onNotify],
  );

  useEffect(() => {
    void loadOverview(true);
  }, [loadOverview]);

  const isModalOpen = Boolean(selectedCandidate) || manualMode || Boolean(editingArchive);

  useEffect(() => {
    if (!isModalOpen || !targetAccountId) {
      setTargetPlaylists([]);
      return;
    }
    let cancelled = false;
    setLoadingPlaylists(true);
    api
      .getPlaylists(targetAccountId)
      .then((list) => {
        if (!cancelled) setTargetPlaylists(list);
      })
      .catch(() => {
        if (!cancelled) setTargetPlaylists([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingPlaylists(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isModalOpen, targetAccountId]);

  const openArchiveModal = (candidate: EphemeralPlaylistCandidateDto) => {
    setEditingArchive(null);
    setManualMode(false);
    setSelectedCandidate(candidate);
    const sameAccountWritable = writableAccounts.find((a) => a.id === candidate.accountId);
    setTargetAccountId(sameAccountWritable?.id ?? writableAccounts[0]?.id ?? '');
    setTargetPlaylistId(CREATE_NEW_PLAYLIST_VALUE);
    const suffix = t('ephemeral.archiveNameSuffix');
    setNewPlaylistName(`${candidate.playlistName}${suffix}`);
    setRuleName(`${candidate.playlistName}${suffix}`);
    setPollIntervalMinutes(candidate.recommendedPollMinutes);
    setVersionPolicy('PREFER_STUDIO');
    setSkipInstrumental(false);
    setSkipRemix(false);
    setIdleSyncOnly(false);
    setIdleStartTime('00:00');
    setIdleEndTime('07:00');
    setVideoOptions(DEFAULT_VIDEO_MATCH_OPTIONS);
  };

  const openManualArchiveModal = () => {
    setEditingArchive(null);
    setSelectedCandidate(null);
    setManualMode(true);
    const firstSource = accounts[0];
    setManualSourceAccountId(firstSource?.id ?? '');
    setManualSourcePlaylistInput('');
    setManualSourceName('');
    const sameWritable = writableAccounts.find((a) => a.id === firstSource?.id);
    setTargetAccountId(sameWritable?.id ?? writableAccounts[0]?.id ?? '');
    setTargetPlaylistId(CREATE_NEW_PLAYLIST_VALUE);
    setNewPlaylistName('');
    setRuleName('');
    setPollIntervalMinutes(1440);
    setVersionPolicy('PREFER_STUDIO');
    setSkipInstrumental(false);
    setSkipRemix(false);
    setIdleSyncOnly(false);
    setIdleStartTime('00:00');
    setIdleEndTime('07:00');
    setVideoOptions(DEFAULT_VIDEO_MATCH_OPTIONS);
  };

  const openEditArchiveModal = (archive: EphemeralArchiveRuleDto) => {
    setSelectedCandidate(null);
    setManualMode(false);
    setEditingArchive(archive);
    setManualSourceAccountId(archive.sourceAccountId);
    setManualSourcePlaylistInput(archive.sourcePlaylistId);
    setManualSourceName(archive.sourcePlaylistName ?? '');
    setRuleName(archive.name);
    setTargetAccountId(archive.targetAccountId);
    setTargetPlaylistId(archive.targetPlaylistId);
    setNewPlaylistName(`${archive.name}`);
    setPollIntervalMinutes(archive.pollIntervalMinutes);
    setVersionPolicy(archive.versionPolicy ?? 'PREFER_STUDIO');
    setSkipInstrumental(Boolean(archive.skipInstrumental));
    setSkipRemix(Boolean(archive.skipRemix));
    setIdleSyncOnly(Boolean(archive.idleSyncOnly));
    setIdleStartTime(archive.idleStartTime || '00:00');
    setIdleEndTime(archive.idleEndTime || '07:00');
    setVideoOptions(archive.videoOptions ?? DEFAULT_VIDEO_MATCH_OPTIONS);
  };

  const closeArchiveModal = () => {
    setSelectedCandidate(null);
    setEditingArchive(null);
    setManualMode(false);
  };

  const handleSubmitArchive = async (e: React.FormEvent) => {
    e.preventDefault();
    if ((!selectedCandidate && !manualMode && !editingArchive) || !targetAccountId) return;

    const isNew = targetPlaylistId === CREATE_NEW_PLAYLIST_VALUE;
    if (isNew && !newPlaylistName.trim()) return;
    if (!isNew && !targetPlaylistId.trim()) return;

    const chosenPl = targetPlaylists.find((p) => p.id === targetPlaylistId);
    const includeVideo = selectedTargetAccount && isVideoPlatform(selectedTargetAccount.platform);

    if (editingArchive) {
      const isVirtualSource = editingArchive.sourcePlaylistId.startsWith('ephemeral:');
      if (!isVirtualSource && (!manualSourceAccountId || !manualSourcePlaylistInput.trim())) {
        return;
      }
      const fallbackTargetName =
        chosenPl?.name ??
        (targetPlaylistId === editingArchive.targetPlaylistId
          ? editingArchive.targetPlaylistName ?? undefined
          : undefined);

      setSubmitting(true);
      try {
        const updated = await api.updateEphemeralArchive(editingArchive.ruleId, {
          name: ruleName.trim() || editingArchive.name,
          ...(!isVirtualSource
            ? {
                sourceAccountId: manualSourceAccountId,
                sourcePlaylistId: manualSourcePlaylistInput.trim(),
                sourcePlaylistName: manualSourceName.trim() || manualSourcePlaylistInput.trim(),
              }
            : {}),
          targetAccountId,
          ...(isNew
            ? { createTargetPlaylistName: newPlaylistName.trim() }
            : {
                targetPlaylistId: targetPlaylistId.trim(),
                targetPlaylistName: fallbackTargetName,
              }),
          pollIntervalMinutes,
          versionPolicy,
          skipInstrumental,
          skipRemix,
          idleSyncOnly,
          idleStartTime,
          idleEndTime,
          videoOptions: includeVideo ? videoOptions : null,
        });
        await Promise.all([loadOverview(false), onRefreshParent()]);
        closeArchiveModal();
        onNotify(t('ephemeral.updateSuccess', { name: updated.name }));
      } catch (err) {
        onNotify(err instanceof Error ? err.message : String(err), true);
      } finally {
        setSubmitting(false);
      }
      return;
    }

    const effectiveSourceAccountId = manualMode
      ? manualSourceAccountId
      : selectedCandidate!.accountId;
    const effectiveSourcePlaylistId = manualMode
      ? manualSourcePlaylistInput.trim()
      : selectedCandidate!.playlistId;
    const effectiveSourceName = manualMode
      ? manualSourceName.trim() || effectiveSourcePlaylistId
      : selectedCandidate!.playlistName;

    if (!effectiveSourceAccountId || !effectiveSourcePlaylistId) return;

    setSubmitting(true);
    try {
      const created = await api.createEphemeralArchive({
        name: ruleName.trim() || undefined,
        sourceAccountId: effectiveSourceAccountId,
        sourcePlaylistId: effectiveSourcePlaylistId,
        sourcePlaylistName: effectiveSourceName,
        ephemeralKind: manualMode ? 'CUSTOM' : selectedCandidate!.ephemeralKind,
        targetAccountId,
        ...(isNew
          ? { createTargetPlaylistName: newPlaylistName.trim() }
          : {
              targetPlaylistId: targetPlaylistId.trim(),
              targetPlaylistName: chosenPl?.name,
            }),
        pollIntervalMinutes,
        versionPolicy,
        skipInstrumental,
        skipRemix,
        idleSyncOnly,
        idleStartTime,
        idleEndTime,
        videoOptions: includeVideo ? videoOptions : null,
        enabled: true,
      });
      await Promise.all([loadOverview(true), onRefreshParent()]);
      closeArchiveModal();
      onNotify(t('ephemeral.createSuccess', { name: created.name }));
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleArchive = async (archive: EphemeralArchiveRuleDto) => {
    try {
      await api.updateEphemeralArchive(archive.ruleId, { enabled: !archive.enabled });
      await Promise.all([loadOverview(false), onRefreshParent()]);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    }
  };

  const handleDeleteArchive = async (archive: EphemeralArchiveRuleDto) => {
    if (!confirm(t('ephemeral.deleteConfirm', { name: archive.name }))) return;
    try {
      await api.deleteRule(archive.ruleId);
      await Promise.all([loadOverview(true), onRefreshParent()]);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    }
  };

  const allAccountOptions: SelectOption[] = accounts.map((acc) => ({
    value: acc.id,
    label: `${acc.displayName} (${getPlatformLabel(acc.platform, isEn)})`,
  }));

  const accountOptions: SelectOption[] = writableAccounts.map((acc) => ({
    value: acc.id,
    label: `${acc.displayName} (${getPlatformLabel(acc.platform, isEn)})`,
  }));

  const playlistOptions: SelectOption[] = useMemo(() => {
    const base: SelectOption[] = [
      { value: CREATE_NEW_PLAYLIST_VALUE, label: t('ephemeral.modalCreateNew') },
    ];
    if (
      editingArchive &&
      editingArchive.targetAccountId === targetAccountId &&
      editingArchive.targetPlaylistId &&
      !targetPlaylists.some((p) => p.id === editingArchive.targetPlaylistId)
    ) {
      base.push({
        value: editingArchive.targetPlaylistId,
        label: editingArchive.targetPlaylistName || editingArchive.targetPlaylistId,
      });
    }
    for (const p of targetPlaylists) {
      base.push({
        value: p.id,
        label: p.trackCount !== undefined ? `${p.name} (${p.trackCount})` : p.name,
      });
    }
    return base;
  }, [editingArchive, targetAccountId, targetPlaylists, t]);

  const scheduleOptions: SelectOption[] = useMemo(() => {
    const base: SelectOption[] = [
      { value: '720', label: t('ephemeral.schedule12h') },
      { value: '1440', label: t('ephemeral.schedule24h') },
      { value: '10080', label: t('ephemeral.schedule7d') },
    ];
    if (!base.some((o) => o.value === String(pollIntervalMinutes))) {
      base.push({
        value: String(pollIntervalMinutes),
        label: t('ephemeral.scheduleCustom', { minutes: pollIntervalMinutes }),
      });
    }
    return base;
  }, [pollIntervalMinutes, t]);

  const versionPolicyOptions: SelectOption[] = [
    { value: 'PREFER_STUDIO', label: t('badges.versionPolicy.PREFER_STUDIO.label') },
    { value: 'KEEP_ORIGINAL', label: t('badges.versionPolicy.KEEP_ORIGINAL.label') },
    { value: 'PREFER_LIVE', label: t('badges.versionPolicy.PREFER_LIVE.label') },
    { value: 'STRICT_STUDIO', label: t('badges.versionPolicy.STRICT_STUDIO.label') },
    { value: 'STRICT_LIVE', label: t('badges.versionPolicy.STRICT_LIVE.label') },
  ];

  const candidates = overview?.candidates ?? [];
  const archives = overview?.archives ?? [];

  return (
    <div className="space-y-5">
      {/* Discovery Card */}
      <Card>
        <CardHeader
          icon={<Radar className="size-4 text-[#b9481d] dark:text-[#ee8358]" />}
          title={t('ephemeral.title')}
          description={t('ephemeral.desc')}
          action={
            <div className="flex items-center gap-2 flex-wrap">
              <Button
                variant="secondary"
                size="sm"
                disabled={accounts.length === 0 || writableAccounts.length === 0}
                onClick={openManualArchiveModal}
              >
                <Link2 className="size-3.5" />
                {t('ephemeral.manualAddBtn')}
              </Button>
              <Button
                variant="primary"
                size="sm"
                loading={scanning}
                onClick={() => void loadOverview(true)}
              >
                {!scanning && <RefreshCw className="size-3.5" />}
                {scanning ? t('ephemeral.scanning') : t('ephemeral.scanBtn')}
              </Button>
            </div>
          }
        />
        <CardBody className="space-y-4">
          <p className="text-[12px] text-slate-500 dark:text-zinc-400 leading-relaxed">
            {t('ephemeral.discoveryTip')}
          </p>
          {overview && overview.warnings.length > 0 && (
            <AlertBanner
              tone="warning"
              title={t('ephemeral.candidatesTitle')}
              description={overview.warnings.join(' | ')}
            />
          )}

          {candidates.length === 0 ? (
            <EmptyState
              illustration={<EphemeralArchiveEmblem />}
              title={t('ephemeral.candidatesTitle')}
              description={t('ephemeral.candidatesEmpty')}
            />
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
              {candidates.map((cand) => (
                <div
                  key={`${cand.accountId}:${cand.playlistId}`}
                  className="rounded-xl border border-slate-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-900/60 p-3.5 flex flex-col justify-between gap-3"
                >
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <PlatformLogo platform={cand.platform} className="size-[18px]" />
                        <div className="min-w-0">
                          <div className="font-semibold text-[13.5px] text-slate-900 dark:text-zinc-100 truncate">
                            {cand.playlistName}
                          </div>
                          <div className="text-[11.5px] text-slate-500 dark:text-zinc-400 truncate">
                            {cand.accountName}
                          </div>
                        </div>
                      </div>
                      <Pill tone={cand.refreshCadence === 'daily' ? 'warning' : 'info'}>
                        {cand.refreshCadence === 'daily'
                          ? t('ephemeral.cadenceDaily')
                          : t('ephemeral.cadenceWeekly')}
                      </Pill>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <Pill tone="neutral">{t(kindLabelKey(cand.ephemeralKind))}</Pill>
                      {cand.isVirtual && <Pill tone="info">{t('ephemeral.virtualTag')}</Pill>}
                      {cand.trackCount !== undefined && (
                        <Pill tone="neutral" mono>
                          {cand.trackCount}
                        </Pill>
                      )}
                    </div>

                    {cand.description && (
                      <p className="text-[12px] text-slate-500 dark:text-zinc-400 line-clamp-2">
                        {cand.description}
                      </p>
                    )}
                  </div>

                  <div className="pt-2 border-t border-slate-100 dark:border-zinc-800/80 flex items-center justify-between gap-2">
                    {cand.alreadyArchivedRuleId ? (
                      <span className="inline-flex items-center gap-1 text-[12px] font-medium text-emerald-600 dark:text-emerald-400">
                        <CheckCircle2 className="size-3.5" />
                        {t('ephemeral.alreadyArchived')}
                      </span>
                    ) : (
                      <span className="text-[11.5px] text-slate-400 dark:text-zinc-500">
                        APPEND_ONLY
                      </span>
                    )}
                    <Button
                      variant={cand.alreadyArchivedRuleId ? 'secondary' : 'primary'}
                      size="sm"
                      disabled={writableAccounts.length === 0}
                      onClick={() => openArchiveModal(cand)}
                    >
                      <Archive className="size-3.5" />
                      {t('ephemeral.startArchiveBtn')}
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardBody>
      </Card>

      {/* Active Permanent Archives */}
      <Card>
        <CardHeader
          icon={<Archive className="size-4 text-emerald-600 dark:text-emerald-400" />}
          title={t('ephemeral.activeArchivesTitle')}
        />
        <CardBody>
          {archives.length === 0 ? (
            <EmptyState
              illustration={<EphemeralArchiveEmblem />}
              title={t('ephemeral.activeArchivesTitle')}
              description={t('ephemeral.activeArchivesEmpty')}
            />
          ) : (
            <div className="space-y-3">
              {archives.map((arch) => {
                const isRunning = busyRuleIds.has(arch.ruleId);
                return (
                  <div
                    key={arch.ruleId}
                    className="rounded-xl border border-slate-200 dark:border-zinc-800 p-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3"
                  >
                    <div className="min-w-0 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-[14px] text-slate-900 dark:text-zinc-100">
                          {arch.name}
                        </span>
                        <Pill tone="info">{t(kindLabelKey(arch.ephemeralKind))}</Pill>
                        <Pill tone="success" mono>
                          {t('ephemeral.archivedTracks', { count: arch.archivedTracksCount })}
                        </Pill>
                        <Pill tone="neutral" mono>
                          <Clock className="size-3" />
                          {t('rules.everyM', { rulePollIntervalMinutes: arch.pollIntervalMinutes })}
                        </Pill>
                        {arch.idleSyncOnly && (
                          <Pill tone="info" mono>
                            <Moon className="size-3" />
                            {t('rules.idleWindowBadge', {
                              start: arch.idleStartTime || '00:00',
                              end: arch.idleEndTime || '07:00',
                            })}
                          </Pill>
                        )}
                        {arch.skipInstrumental && (
                          <Pill tone="neutral">{t('rules.skipInstrumental')}</Pill>
                        )}
                        {arch.skipRemix && <Pill tone="neutral">{t('rules.skipRemix')}</Pill>}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 text-[12px] text-slate-500 dark:text-zinc-400">
                        <PlatformLogo platform={arch.sourcePlatform} className="size-3.5" />
                        <span>
                          {arch.sourceAccountName}: {arch.sourcePlaylistName || arch.sourcePlaylistId}
                        </span>
                        <ArrowRight className="size-3 text-slate-400 dark:text-zinc-500 shrink-0" />
                        <PlatformLogo platform={arch.targetPlatform} className="size-3.5" />
                        <span className="font-medium text-slate-700 dark:text-zinc-200">
                          {arch.targetAccountName}: {arch.targetPlaylistName || arch.targetPlaylistId}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <div
                        className="inline-flex items-center pr-2.5 mr-0.5 border-r border-slate-200/80 dark:border-zinc-800"
                        title={
                          arch.enabled
                            ? t('rules.clickToPauseScheduled')
                            : t('rules.clickToEnableScheduled')
                        }
                      >
                        <Switch
                          size="sm"
                          checked={arch.enabled}
                          onChange={() => void handleToggleArchive(arch)}
                          aria-label={
                            arch.enabled
                              ? t('rules.clickToPauseScheduled')
                              : t('rules.clickToEnableScheduled')
                          }
                        />
                      </div>
                      <Button
                        variant="secondary"
                        size="sm"
                        loading={isRunning}
                        onClick={() => onSyncRule(arch.ruleId)}
                      >
                        {!isRunning && (
                          <Play className="size-3.5 text-[#b9481d] dark:text-[#ee8358]" />
                        )}
                        {t('ephemeral.syncNow')}
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        iconOnly
                        onClick={() => openEditArchiveModal(arch)}
                        aria-label={t('rules.editRule', { ruleName: arch.name })}
                        title={t('rules.editRule2')}
                      >
                        <Pencil className="size-3.5" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        iconOnly
                        onClick={() => void handleDeleteArchive(arch)}
                        aria-label={t('rules.deleteRule', { ruleName: arch.name })}
                        title={t('rules.deleteRule2')}
                        className="text-slate-400 dark:text-zinc-500 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50"
                      >
                        <Trash2 className="size-4" />
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </CardBody>
      </Card>

      {/* Setup / Edit Permanent Archive Modal */}
      <Modal
        open={isModalOpen}
        onClose={closeArchiveModal}
        title={
          editingArchive
            ? t('ephemeral.editModalTitle')
            : manualMode
              ? t('ephemeral.manualModalTitle')
              : t('ephemeral.modalTitle')
        }
        size="md"
      >
        {isModalOpen && (
          <form onSubmit={handleSubmitArchive} className="space-y-4">
            {selectedCandidate ? (
              <div className="rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 p-3 flex items-center gap-2.5">
                <PlatformLogo platform={selectedCandidate.platform} className="size-5" />
                <div className="min-w-0">
                  <div className="text-[11.5px] text-slate-500 dark:text-zinc-400">
                    {t('ephemeral.modalSourceLabel')}
                  </div>
                  <div className="font-semibold text-[13.5px] text-slate-900 dark:text-zinc-100 truncate">
                    {selectedCandidate.playlistName} ({selectedCandidate.accountName})
                  </div>
                </div>
              </div>
            ) : editingArchive && editingArchive.sourcePlaylistId.startsWith('ephemeral:') ? (
              <div className="rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 p-3 flex items-center gap-2.5">
                <PlatformLogo platform={editingArchive.sourcePlatform} className="size-5" />
                <div className="min-w-0">
                  <div className="text-[11.5px] text-slate-500 dark:text-zinc-400">
                    {t('ephemeral.modalSourceLabel')}
                  </div>
                  <div className="font-semibold text-[13.5px] text-slate-900 dark:text-zinc-100 truncate">
                    {editingArchive.sourcePlaylistName || editingArchive.sourcePlaylistId} (
                    {editingArchive.sourceAccountName})
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-3 rounded-lg bg-slate-50/70 dark:bg-zinc-900/60 border border-slate-200 dark:border-zinc-800 p-3.5">
                <FormField label={t('ephemeral.manualSourceAccount')}>
                  <Select
                    value={manualSourceAccountId}
                    options={allAccountOptions}
                    onChange={(e) => setManualSourceAccountId(e.target.value)}
                  />
                </FormField>
                <FormField label={t('ephemeral.manualSourcePlaylist')}>
                  <Input
                    value={manualSourcePlaylistInput}
                    onChange={(e) => setManualSourcePlaylistInput(e.target.value)}
                    placeholder={t('ephemeral.manualSourcePlaylistPh')}
                    required
                  />
                </FormField>
                <FormField label={t('ephemeral.manualSourceName')}>
                  <Input
                    value={manualSourceName}
                    onChange={(e) => {
                      const v = e.target.value;
                      setManualSourceName(v);
                      if (!editingArchive && v.trim()) {
                        const suffix = t('ephemeral.archiveNameSuffix');
                        setRuleName(`${v.trim()}${suffix}`);
                        if (targetPlaylistId === CREATE_NEW_PLAYLIST_VALUE) {
                          setNewPlaylistName(`${v.trim()}${suffix}`);
                        }
                      }
                    }}
                    placeholder={t('ephemeral.manualSourceNamePh')}
                  />
                </FormField>
              </div>
            )}

            <FormField label={t('ephemeral.modalRuleName')}>
              <Input
                value={ruleName}
                onChange={(e) => setRuleName(e.target.value)}
                required
              />
            </FormField>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              <FormField label={t('ephemeral.modalTargetAccount')}>
                <Select
                  value={targetAccountId}
                  options={accountOptions}
                  onChange={(e) => {
                    const nextAccId = e.target.value;
                    setTargetAccountId(nextAccId);
                    if (editingArchive && nextAccId === editingArchive.targetAccountId) {
                      setTargetPlaylistId(editingArchive.targetPlaylistId);
                    } else {
                      setTargetPlaylistId(CREATE_NEW_PLAYLIST_VALUE);
                    }
                  }}
                />
              </FormField>

              <FormField label={t('ephemeral.modalTargetPlaylist')}>
                <Select
                  value={targetPlaylistId}
                  options={playlistOptions}
                  disabled={loadingPlaylists}
                  onChange={(e) => setTargetPlaylistId(e.target.value)}
                />
              </FormField>
            </div>

            {targetPlaylistId === CREATE_NEW_PLAYLIST_VALUE && (
              <FormField label={t('ephemeral.modalNewPlaylistName')}>
                <Input
                  value={newPlaylistName}
                  onChange={(e) => setNewPlaylistName(e.target.value)}
                  required
                />
              </FormField>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              <FormField label={t('ephemeral.modalSchedule')}>
                <Select
                  value={String(pollIntervalMinutes)}
                  options={scheduleOptions}
                  onChange={(e) => setPollIntervalMinutes(Number(e.target.value) || 1440)}
                />
              </FormField>

              <FormField label={t('ephemeral.modalVersionPolicy')}>
                <Select
                  value={versionPolicy}
                  options={versionPolicyOptions}
                  onChange={(e) => setVersionPolicy(e.target.value as VersionPolicy)}
                />
              </FormField>
            </div>

            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-lg border border-slate-200/80 dark:border-zinc-800 bg-slate-50/50 dark:bg-zinc-900/40 px-3.5 py-2.5">
              <label className="inline-flex items-center gap-2 text-[12.5px] text-slate-700 dark:text-zinc-300 cursor-pointer select-none">
                <Switch
                  size="sm"
                  checked={skipInstrumental}
                  onChange={setSkipInstrumental}
                />
                <span>{t('rules.skipInstrumentalKaraoke')}</span>
              </label>
              <label className="inline-flex items-center gap-2 text-[12.5px] text-slate-700 dark:text-zinc-300 cursor-pointer select-none">
                <Switch size="sm" checked={skipRemix} onChange={setSkipRemix} />
                <span>{t('rules.skipRemixDjEdits')}</span>
              </label>
            </div>

            <div className="rounded-lg border border-slate-200/80 dark:border-zinc-800 bg-slate-50/50 dark:bg-zinc-900/40 p-3.5 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-[13px] font-medium text-slate-800 dark:text-zinc-200">
                    <Moon className="size-3.5 text-[#b9481d] dark:text-[#ee8358]" />
                    {t('rules.idleSyncTitle')}
                  </div>
                  <p className="text-[11.5px] text-slate-500 dark:text-zinc-400 mt-0.5">
                    {t('rules.idleSyncDesc')}
                  </p>
                </div>
                <Switch size="sm" checked={idleSyncOnly} onChange={setIdleSyncOnly} />
              </div>

              {idleSyncOnly && (
                <div className="pt-2.5 border-t border-slate-200/80 dark:border-zinc-800 flex flex-wrap items-end gap-3">
                  <div className="w-32">
                    <FormField label={t('rules.idleStartTime')} htmlFor="eph-idle-start">
                      <TimePicker
                        id="eph-idle-start"
                        value={idleStartTime}
                        onChange={setIdleStartTime}
                      />
                    </FormField>
                  </div>
                  <div className="w-32">
                    <FormField label={t('rules.idleEndTime')} htmlFor="eph-idle-end">
                      <TimePicker
                        id="eph-idle-end"
                        value={idleEndTime}
                        onChange={setIdleEndTime}
                      />
                    </FormField>
                  </div>
                </div>
              )}
            </div>

            {selectedTargetAccount && isVideoPlatform(selectedTargetAccount.platform) && (
              <VideoMatchOptionsPanel
                targetPlatform={selectedTargetAccount.platform}
                value={videoOptions}
                onChange={setVideoOptions}
                targetAccountId={selectedTargetAccount.id}
              />
            )}

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-zinc-800">
              <Button type="button" variant="secondary" onClick={closeArchiveModal}>
                {t('common.cancel')}
              </Button>
              <Button type="submit" variant="primary" loading={submitting}>
                {editingArchive ? (
                  <>
                    <Save className="size-3.5" />
                    {t('rules.saveChanges')}
                  </>
                ) : (
                  <>
                    <Archive className="size-3.5" />
                    {t('ephemeral.startArchiveBtn')}
                  </>
                )}
              </Button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
