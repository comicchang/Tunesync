import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useState,
} from 'react';
import {
  Archive,
  ArrowRight,
  Link2,
  Loader2,
  Moon,
  Pencil,
  Plus,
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
import { PlatformLogo } from './PlatformLogos';
import {
  DEFAULT_VIDEO_MATCH_OPTIONS,
  VideoMatchOptionsPanel,
} from './VideoMatchOptionsPanel';
import {
  AlertBanner,
  Button,
  FormField,
  Input,
  Modal,
  Select,
  Switch,
  TimePicker,
  cn,
  type SelectOption,
} from './ui';

export interface EphemeralArchivePanelHandle {
  openManualModal: () => void;
  scanNow: () => void;
}

interface EphemeralArchivePanelProps {
  accounts: PlatformAccountDto[];
  onNotify: (msg: string, isError?: boolean) => void;
  onSyncRule: (ruleId: string) => void;
  onRefreshParent: () => Promise<void>;
  busyRuleIds: ReadonlySet<string>;
  hideInlineActions?: boolean;
  onScanningChange?: (scanning: boolean) => void;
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

function formatCompactInterval(minutes: number): string {
  if (minutes >= 10080 && minutes % 10080 === 0) {
    return `${minutes / 1440}d`;
  }
  if (minutes >= 1440 && minutes % 1440 === 0) {
    const days = minutes / 1440;
    return days === 1 ? '24h' : `${days}d`;
  }
  if (minutes >= 60 && minutes % 60 === 0) {
    return `${minutes / 60}h`;
  }
  return `${minutes}m`;
}

/**
 * Compute real local time remaining until the next daily (00:00) or weekly
 * (Friday 00:00 for Release Radar, Monday 00:00 for Discover Weekly / others) overwrite.
 */
function computeRefreshCountdown(
  cadence: 'daily' | 'weekly',
  kind: EphemeralPlaylistKind,
  nowMs: number,
): { valueLabel: string; progressRatio: number; isUrgent: boolean } {
  const now = new Date(nowMs);
  if (cadence === 'daily') {
    const nextMidnight = new Date(now);
    nextMidnight.setHours(24, 0, 0, 0);
    const totalMs = 24 * 60 * 60 * 1000;
    const remMs = Math.max(60 * 1000, nextMidnight.getTime() - nowMs);
    const remHours = Math.floor(remMs / (60 * 60 * 1000));
    const remMins = Math.max(1, Math.ceil(remMs / (60 * 1000)));
    const valueLabel = remHours >= 1 ? `${String(remHours).padStart(2, '0')}h` : `${remMins}m`;
    // Arc shows elapsed urgency (closer to refresh -> fuller ring, min 14% visible)
    const elapsedRatio = Math.min(0.95, Math.max(0.14, 1 - remMs / totalMs));
    return { valueLabel, progressRatio: elapsedRatio, isUrgent: true };
  }

  // Weekly refresh: Release Radar refreshes Friday (5), Discover Weekly / others Monday (1)
  const targetDow = kind === 'RELEASE_RADAR' ? 5 : 1;
  const currentDow = now.getDay();
  let daysAhead = (targetDow - currentDow + 7) % 7;
  if (daysAhead === 0) daysAhead = 7;
  const nextReset = new Date(now);
  nextReset.setHours(0, 0, 0, 0);
  nextReset.setDate(nextReset.getDate() + daysAhead);

  const totalMs = 7 * 24 * 60 * 60 * 1000;
  const remMs = Math.max(60 * 60 * 1000, nextReset.getTime() - nowMs);
  const remHours = Math.floor(remMs / (60 * 60 * 1000));
  const remDays = Math.ceil(remMs / (24 * 60 * 60 * 1000));
  const valueLabel = remHours < 24 ? `${String(Math.max(1, remHours)).padStart(2, '0')}h` : `${remDays}d`;
  const elapsedRatio = Math.min(0.94, Math.max(0.16, 1 - remMs / totalMs));
  return { valueLabel, progressRatio: elapsedRatio, isUrgent: remHours < 24 };
}

/** Miniature machined recessed rivet dot for the brushed-steel archival cabinet */
function SteelRivet({ className }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'pointer-events-none size-[5px] rounded-full bg-gradient-to-br from-[#9DA3AD] to-[#E9ECEF] dark:from-zinc-700 dark:to-zinc-900 shadow-[inset_0_1px_1px_rgba(0,0,0,0.45),0_0.5px_0_rgba(255,255,255,0.65)] dark:shadow-[inset_0_1px_1px_rgba(0,0,0,0.75)]',
        className,
      )}
    />
  );
}

/** Minimalist crisp decorative barcode bars for archived ticket stubs */
function TicketBarcode({ seed }: { seed: string }) {
  const widths = useMemo(() => {
    let h = 2166136261;
    for (let i = 0; i < seed.length; i++) {
      h ^= seed.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return Array.from({ length: 12 }, (_, idx) => {
      const bit = (h >>> ((idx * 2) % 28)) & 3;
      return bit === 0 ? 1 : bit === 3 ? 2.6 : 1.7;
    });
  }, [seed]);

  let x = 0;
  return (
    <svg
      viewBox="0 0 38 16"
      className="w-[38px] h-[16px] text-stone-400/75 dark:text-zinc-500/80 shrink-0"
      aria-hidden="true"
    >
      {widths.map((w, i) => {
        const rectX = x;
        x += w + 1.3;
        return <rect key={i} x={rectX} y="1" width={w} height="14" rx="0.3" fill="currentColor" />;
      })}
    </svg>
  );
}

/** Authentic double-frame vermilion archival ink stamp (with subtle hand-pressed dry-ink grain) */
function SealedArchivalStamp({
  label,
  isEn,
  maskSeed,
  animateSlam,
}: {
  label: string;
  isEn: boolean;
  maskSeed: string;
  animateSlam: boolean;
}) {
  const safeId = useMemo(
    () => `ts-seal-grain-${maskSeed.replace(/[^a-zA-Z0-9_-]/g, '').slice(-16)}`,
    [maskSeed],
  );

  return (
    <span
      className={cn(
        'inline-flex items-center justify-center select-none -rotate-[6deg] text-[#B8391B] dark:text-[#EE7C52] mix-blend-multiply dark:mix-blend-normal opacity-90',
        animateSlam && 'animate-ts-stamp-slam',
      )}
    >
      <svg
        viewBox="0 0 116 38"
        className="w-[104px] h-[34px] overflow-visible"
        role="img"
        aria-label={label}
      >
        <defs>
          <mask id={safeId}>
            <rect x="0" y="0" width="116" height="38" fill="white" />
            {/* Subtle deterministic dry-ink paper fiber flecks */}
            <circle cx="9" cy="4.5" r="0.95" fill="black" opacity="0.65" />
            <ellipse cx="26" cy="2.6" rx="2.1" ry="0.65" fill="black" opacity="0.55" />
            <circle cx="48" cy="35.2" r="1.05" fill="black" opacity="0.6" />
            <ellipse cx="78" cy="2.8" rx="1.8" ry="0.7" fill="black" opacity="0.5" />
            <circle cx="106" cy="8" r="0.85" fill="black" opacity="0.65" />
            <circle cx="111.5" cy="24" r="1.1" fill="black" opacity="0.58" />
            <ellipse cx="94" cy="35.4" rx="2.4" ry="0.75" fill="black" opacity="0.58" />
            <circle cx="4.5" cy="22" r="0.9" fill="black" opacity="0.55" />
            <circle cx="16" cy="34.8" r="0.85" fill="black" opacity="0.52" />
            <circle cx="34" cy="18.5" r="0.75" fill="black" opacity="0.45" />
            <circle cx="58" cy="14" r="0.7" fill="black" opacity="0.42" />
            <circle cx="67" cy="23.5" r="0.8" fill="black" opacity="0.46" />
            <circle cx="84" cy="17.5" r="0.75" fill="black" opacity="0.44" />
            <ellipse cx="42" cy="11" rx="1.4" ry="0.55" fill="black" opacity="0.35" />
            <ellipse cx="74" cy="27.5" rx="1.6" ry="0.55" fill="black" opacity="0.38" />
          </mask>
        </defs>

        <g mask={`url(#${safeId})`}>
          {/* Soft paper-absorbed vermilion tint */}
          <rect
            x="3"
            y="3"
            width="110"
            height="32"
            rx="3.5"
            fill="currentColor"
            fillOpacity="0.045"
          />
          {/* Outer carved stamp border */}
          <rect
            x="2.5"
            y="2.5"
            width="111"
            height="33"
            rx="4"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.1"
          />
          {/* Inner hairline archival register frame */}
          <rect
            x="6.2"
            y="6.2"
            width="103.6"
            height="25.6"
            rx="2"
            fill="none"
            stroke="currentColor"
            strokeWidth="0.75"
            opacity="0.85"
          />
          {/* Flanking carved diamond registration ticks */}
          <polygon points="15.5,19 17.5,17 19.5,19 17.5,21" fill="currentColor" opacity="0.8" />
          <polygon points="96.5,19 98.5,17 100.5,19 98.5,21" fill="currentColor" opacity="0.8" />
          {/* Heavy serif hand-stamped lettering */}
          <text
            x="58"
            dx={isEn ? '0.8' : '2.1'}
            y={isEn ? '22.8' : '24.2'}
            textAnchor="middle"
            fill="currentColor"
            fontSize={isEn ? '11' : '15'}
            fontWeight="800"
            letterSpacing={isEn ? '1.6' : '4.2'}
            fontFamily="'Songti SC', 'Noto Serif SC', 'STSong', Georgia, serif"
          >
            {label}
          </text>
        </g>
      </svg>
    </span>
  );
}

export const EphemeralArchivePanel = forwardRef<
  EphemeralArchivePanelHandle,
  EphemeralArchivePanelProps
>(function EphemeralArchivePanel(
  {
    accounts,
    onNotify,
    onSyncRule,
    onRefreshParent,
    busyRuleIds,
    hideInlineActions = false,
    onScanningChange,
  },
  ref,
) {
  const { t, isEn } = useI18n();
  const [overview, setOverview] = useState<EphemeralArchiveOverviewDto | null>(null);
  const [scanning, setScanning] = useState(false);
  const [cadenceFilter, setCadenceFilter] = useState<'all' | 'daily' | 'weekly'>('all');
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [latchedRuleId, setLatchedRuleId] = useState<string | null>(null);
  const [freshSealedKey, setFreshSealedKey] = useState<string | null>(null);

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

  // Keep expiration countdown rings live every 60 seconds
  useEffect(() => {
    const id = window.setInterval(() => {
      if (!document.hidden) setNowMs(Date.now());
    }, 60_000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    onScanningChange?.(scanning);
  }, [scanning, onScanningChange]);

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

  const openManualArchiveModal = useCallback(() => {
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
  }, [accounts, writableAccounts]);

  useImperativeHandle(
    ref,
    () => ({
      openManualModal: openManualArchiveModal,
      scanNow: () => void loadOverview(true),
    }),
    [openManualArchiveModal, loadOverview],
  );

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
    const candidateKey = selectedCandidate
      ? `${selectedCandidate.accountId}:${selectedCandidate.playlistId}`
      : null;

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
      if (candidateKey) {
        setFreshSealedKey(candidateKey);
        window.setTimeout(() => {
          setFreshSealedKey((cur) => (cur === candidateKey ? null : cur));
        }, 900);
      }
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

  const handleArchiveNow = (ruleId: string) => {
    setLatchedRuleId(ruleId);
    window.setTimeout(() => {
      setLatchedRuleId((cur) => (cur === ruleId ? null : cur));
    }, 380);
    onSyncRule(ruleId);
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

  const activeArchiveCount = useMemo(
    () => archives.filter((a) => a.enabled).length,
    [archives],
  );
  const totalArchivedTracks = useMemo(
    () => archives.reduce((sum, a) => sum + (a.archivedTracksCount ?? 0), 0),
    [archives],
  );

  const hasBothCadences = useMemo(() => {
    const hasDaily = candidates.some((c) => c.refreshCadence === 'daily');
    const hasWeekly = candidates.some((c) => c.refreshCadence === 'weekly');
    return hasDaily && hasWeekly;
  }, [candidates]);

  const filteredCandidates = useMemo(() => {
    if (cadenceFilter === 'all') return candidates;
    return candidates.filter((c) => c.refreshCadence === cadenceFilter);
  }, [candidates, cadenceFilter]);

  return (
    <div className="space-y-7">
      {!hideInlineActions && (
        <div className="flex items-center justify-end gap-2 flex-wrap">
          <Button
            variant="secondary"
            size="sm"
            disabled={accounts.length === 0 || writableAccounts.length === 0}
            onClick={openManualArchiveModal}
          >
            <Link2 className="size-3.5" />
            {t('ephemeral.manualAddBtnShort')}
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
      )}

      {overview && overview.warnings.length > 0 && (
        <AlertBanner
          tone="warning"
          title={t('ephemeral.candidatesTitle')}
          description={overview.warnings.join(' | ')}
        />
      )}

      {/* =====================================================================
          SECTION 01 · Brushed-Steel Archival Drawer Cabinet (Active Archives)
          ===================================================================== */}
      <section className="space-y-3">
        <div className="flex items-end justify-between gap-3 flex-wrap">
          <div className="flex items-baseline gap-2.5 flex-wrap">
            <h2 className="text-[16px] font-semibold tracking-tight text-stone-900 dark:text-zinc-100">
              {t('ephemeral.activeArchivesTitle')}
            </h2>
            <span className="text-[11.5px] font-mono text-stone-500 dark:text-zinc-400 tabular-nums">
              {t('ephemeral.vaultActiveCount', { count: activeArchiveCount })}
            </span>
          </div>
          {archives.length > 0 && (
            <span className="text-[12px] font-mono text-stone-500 dark:text-zinc-400 tabular-nums">
              {t('ephemeral.vaultTotalTracks', { count: totalArchivedTracks })}
            </span>
          )}
        </div>

        {/* Anodized Brushed-Steel Cabinet Outer Housing */}
        <div className="relative ts-steel-cabinet rounded-2xl border border-[#C3C7CE] dark:border-zinc-700/80 p-3 sm:p-4 shadow-[inset_0_1px_0_rgba(255,255,255,0.82),0_4px_18px_-8px_rgba(15,23,42,0.18)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.06),0_6px_22px_-8px_rgba(0,0,0,0.65)]">
          {/* Four machined recessed cabinet corner rivets */}
          <SteelRivet className="absolute top-2 left-2" />
          <SteelRivet className="absolute top-2 right-2" />
          <SteelRivet className="absolute bottom-2 left-2" />
          <SteelRivet className="absolute bottom-2 right-2" />

          {archives.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#B5BAC2] dark:border-zinc-700 bg-white/55 dark:bg-zinc-900/45 px-5 py-8 text-center">
              <p className="text-[13px] text-stone-600 dark:text-zinc-400">
                {t('ephemeral.vaultEmpty')}
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {archives.map((arch) => {
                const isRunning = busyRuleIds.has(arch.ruleId);
                const isLatched = latchedRuleId === arch.ruleId;
                const scheduleLabel = t('ephemeral.drawerScheduleShort', {
                  interval: formatCompactInterval(arch.pollIntervalMinutes),
                });

                return (
                  <div
                    key={arch.ruleId}
                    className={cn(
                      'group relative ts-steel-drawer rounded-xl border border-[#BFC4CC] dark:border-zinc-700/85 px-4 py-3 shadow-[inset_0_1px_0_rgba(255,255,255,0.92),0_2px_6px_-2px_rgba(15,23,42,0.14)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.06),0_2px_8px_-2px_rgba(0,0,0,0.55)] transition-all duration-150 hover:border-[#A7AEB8] dark:hover:border-zinc-600 hover:shadow-[inset_0_1px_0_rgba(255,255,255,0.96),0_4px_12px_-3px_rgba(15,23,42,0.18)]',
                      !arch.enabled && 'opacity-75',
                      isLatched && 'animate-ts-drawer-latch',
                    )}
                  >
                    {/* Miniature drawer faceplate corner rivets */}
                    <SteelRivet className="absolute top-1.5 left-1.5 size-[4px] opacity-80" />
                    <SteelRivet className="absolute top-1.5 right-1.5 size-[4px] opacity-80" />
                    <SteelRivet className="absolute bottom-1.5 left-1.5 size-[4px] opacity-80" />
                    <SteelRivet className="absolute bottom-1.5 right-1.5 size-[4px] opacity-80" />

                    <div className="flex flex-col xl:flex-row xl:items-center gap-3 xl:gap-4">
                      {/* 1. Engraved Dark Metal Nameplate Slot + Tilted Status Seal */}
                      <div className="relative flex items-center gap-3 min-w-0 xl:w-[250px] shrink-0">
                        <div className="relative w-full p-[3px] rounded-[9px] bg-gradient-to-b from-[#B4B9C2] via-[#D6D9DF] to-[#EEF0F3] dark:from-zinc-900 dark:via-zinc-800 dark:to-zinc-700 shadow-[inset_0_1px_2px_rgba(0,0,0,0.28)]">
                          <div className="rounded-[6px] bg-gradient-to-b from-[#2E3138] to-[#1D1F24] px-3 py-1.5 flex items-center justify-between gap-2 shadow-[inset_0_1px_3px_rgba(0,0,0,0.65)]">
                            <span
                              className="text-[13px] font-semibold text-stone-100 truncate"
                              title={arch.name}
                            >
                              {arch.name}
                            </span>
                            <span
                              className={cn(
                                'size-1.5 rounded-full shrink-0',
                                isRunning
                                  ? 'bg-[#F06839] animate-pulse shadow-[0_0_6px_rgba(240,104,57,0.95)]'
                                  : arch.enabled
                                    ? 'bg-[#D8572A]'
                                    : 'bg-zinc-500',
                              )}
                            />
                          </div>

                          {/* Crisp tilted terracotta archival tab seal when running/active */}
                          {(isRunning || !arch.enabled) && (
                            <span
                              className={cn(
                                'pointer-events-none absolute -top-2 -right-1.5 px-1.5 py-[1px] rounded-[3px] text-[9.5px] font-semibold tracking-wide shadow-xs rotate-[4deg]',
                                isRunning
                                  ? 'bg-[#D65427] text-white'
                                  : 'bg-stone-500 text-stone-100',
                              )}
                            >
                              {isRunning
                                ? t('ephemeral.drawerStatusSyncing')
                                : t('ephemeral.drawerStatusPaused')}
                            </span>
                          )}
                        </div>
                      </div>

                      {/* 2. Bold Monospace Bracketed Track Counter */}
                      <div
                        className="font-mono font-bold text-[14.5px] tracking-tight text-stone-900 dark:text-zinc-100 tabular-nums shrink-0 xl:w-[104px]"
                        title={t('ephemeral.archivedTracks', { count: arch.archivedTracksCount })}
                      >
                        <span className="text-stone-400 dark:text-zinc-500 font-normal">[ </span>
                        {t('recordRoom.trackCountUnit', { count: arch.archivedTracksCount })}
                        <span className="text-stone-400 dark:text-zinc-500 font-normal"> ]</span>
                      </div>

                      {/* 3. Source -> Target Recessed Capsule Route */}
                      <div className="flex flex-wrap items-center gap-1.5 min-w-0 flex-1">
                        <span
                          className="inline-flex items-center gap-1.5 max-w-[190px] rounded-lg bg-white/90 dark:bg-zinc-900/85 border border-stone-300/80 dark:border-zinc-700/80 px-2.5 py-1 text-[12px] font-medium text-stone-700 dark:text-zinc-200 shadow-[inset_0_1px_1px_rgba(0,0,0,0.03)]"
                          title={`${arch.sourceAccountName}: ${arch.sourcePlaylistName || arch.sourcePlaylistId}`}
                        >
                          <PlatformLogo platform={arch.sourcePlatform} className="size-3.5 shrink-0" />
                          <span className="truncate">
                            {arch.sourcePlaylistName || arch.sourcePlaylistId}
                          </span>
                        </span>

                        <span
                          aria-hidden="true"
                          className="inline-flex items-center text-stone-400 dark:text-zinc-500 shrink-0"
                        >
                          <span className="w-4 border-t border-dashed border-stone-400/90 dark:border-zinc-500" />
                          <ArrowRight className="size-3 -ml-1" />
                        </span>

                        <span
                          className="inline-flex items-center gap-1.5 max-w-[210px] rounded-lg bg-white/90 dark:bg-zinc-900/85 border border-stone-300/80 dark:border-zinc-700/80 px-2.5 py-1 text-[12px] font-medium text-stone-900 dark:text-zinc-100 shadow-[inset_0_1px_1px_rgba(0,0,0,0.03)]"
                          title={`${arch.targetAccountName}: ${arch.targetPlaylistName || arch.targetPlaylistId}`}
                        >
                          <PlatformLogo platform={arch.targetPlatform} className="size-3.5 shrink-0" />
                          <span className="truncate">
                            {arch.targetPlaylistName || arch.targetPlaylistId}
                          </span>
                        </span>

                        {(arch.skipInstrumental || arch.skipRemix) && (
                          <div className="flex items-center gap-1">
                            {arch.skipInstrumental && (
                              <span className="px-1.5 py-0.5 rounded bg-stone-200/80 dark:bg-zinc-800 text-[10.5px] text-stone-600 dark:text-zinc-400">
                                {t('rules.skipInstrumental')}
                              </span>
                            )}
                            {arch.skipRemix && (
                              <span className="px-1.5 py-0.5 rounded bg-stone-200/80 dark:bg-zinc-800 text-[10.5px] text-stone-600 dark:text-zinc-400">
                                {t('rules.skipRemix')}
                              </span>
                            )}
                          </div>
                        )}
                      </div>

                      {/* 4. Schedule Plate + Toggle + Direct Hardware Actions */}
                      <div className="flex items-center justify-between xl:justify-end gap-2.5 shrink-0 pt-2 xl:pt-0 border-t xl:border-t-0 border-stone-300/60 dark:border-zinc-700/60">
                        <span className="inline-flex items-center gap-1.5 h-7 rounded-md bg-stone-200/75 dark:bg-zinc-800/90 border border-stone-300/70 dark:border-zinc-700 px-2 text-[11.5px] font-mono text-stone-600 dark:text-zinc-300 tabular-nums leading-none">
                          <span>{scheduleLabel}</span>
                          {arch.idleSyncOnly && (
                            <>
                              <span className="text-stone-400 dark:text-zinc-600">·</span>
                              <Moon className="size-3 text-[#C94A22] dark:text-[#EE7C52]" />
                              <span>
                                {arch.idleStartTime || '00:00'}–{arch.idleEndTime || '07:00'}
                              </span>
                            </>
                          )}
                        </span>

                        <div className="flex items-center gap-2">
                          <div
                            className="inline-flex items-center h-8"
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

                          <button
                            type="button"
                            disabled={isRunning}
                            onClick={() => handleArchiveNow(arch.ruleId)}
                            className={cn(
                              'h-8 px-3 rounded-lg inline-flex items-center gap-1.5 text-[12px] font-medium border transition-all cursor-pointer select-none',
                              'bg-white/95 hover:bg-white text-stone-800 border-stone-300/95 hover:border-stone-400 shadow-[0_1px_0_rgba(0,0,0,0.08),inset_0_1px_0_rgba(255,255,255,0.95)] active:translate-y-[1px]',
                              'dark:bg-zinc-800 dark:hover:bg-zinc-700 dark:text-zinc-100 dark:border-zinc-600/90 dark:shadow-none',
                              isRunning && 'opacity-70 cursor-wait',
                            )}
                          >
                            {isRunning && (
                              <Loader2 className="size-3.5 animate-spin text-[#D65427]" />
                            )}
                            <span>{t('ephemeral.drawerArchiveNow')}</span>
                          </button>

                          <div className="h-4 w-px bg-stone-300/90 dark:bg-zinc-700 mx-0.5" />

                          <button
                            type="button"
                            onClick={() => openEditArchiveModal(arch)}
                            aria-label={t('rules.editRule', { ruleName: arch.name })}
                            title={t('rules.editRule2')}
                            className="size-8 rounded-lg grid place-items-center bg-white/80 hover:bg-white dark:bg-zinc-800/80 dark:hover:bg-zinc-700 border border-stone-300/80 dark:border-zinc-700 text-stone-600 dark:text-zinc-300 hover:text-stone-900 dark:hover:text-white transition-colors cursor-pointer"
                          >
                            <Pencil className="size-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteArchive(arch)}
                            aria-label={t('rules.deleteRule', { ruleName: arch.name })}
                            title={t('rules.deleteRule2')}
                            className="size-8 rounded-lg grid place-items-center bg-white/80 hover:bg-rose-50 dark:bg-zinc-800/80 dark:hover:bg-rose-950/60 border border-stone-300/80 dark:border-zinc-700 text-stone-500 dark:text-zinc-400 hover:text-rose-600 dark:hover:text-rose-400 hover:border-rose-200 dark:hover:border-rose-800/70 transition-colors cursor-pointer"
                          >
                            <Trash2 className="size-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* =====================================================================
          SECTION 02 · Perforated Expiring Ticket Slips (Discovered Candidates)
          ===================================================================== */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-baseline gap-2.5 flex-wrap">
            <h2 className="text-[16px] font-semibold tracking-tight text-stone-900 dark:text-zinc-100">
              {t('ephemeral.candidatesTitle')}
            </h2>
            <span className="text-[11.5px] font-mono text-stone-500 dark:text-zinc-400 tabular-nums">
              {t('ephemeral.slipsCount', { count: candidates.length })}
            </span>
          </div>

          {hasBothCadences && (
            <div className="inline-flex items-center p-0.5 rounded-lg bg-stone-100 dark:bg-zinc-800/90 border border-stone-200/80 dark:border-zinc-700/70">
              {(
                [
                  { id: 'all', label: t('ephemeral.filterAll') },
                  { id: 'daily', label: t('ephemeral.cadenceDaily') },
                  { id: 'weekly', label: t('ephemeral.cadenceWeekly') },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setCadenceFilter(opt.id)}
                  className={cn(
                    'px-2.5 py-1 rounded-md text-[11.5px] font-medium transition-colors cursor-pointer',
                    cadenceFilter === opt.id
                      ? 'bg-white dark:bg-zinc-900 text-stone-900 dark:text-zinc-100 shadow-xs'
                      : 'text-stone-500 dark:text-zinc-400 hover:text-stone-800 dark:hover:text-zinc-200',
                  )}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          )}
        </div>

        {filteredCandidates.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-stone-200/95 dark:border-zinc-800 bg-white/70 dark:bg-zinc-900/40 px-6 py-10 text-center">
            <p className="text-[13px] text-stone-500 dark:text-zinc-400">
              {t('ephemeral.candidatesEmptyShort')}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {filteredCandidates.map((cand) => {
              const candKey = `${cand.accountId}:${cand.playlistId}`;
              const isSealed = Boolean(cand.alreadyArchivedRuleId);
              const isJustSealed = freshSealedKey === candKey;
              const countdown = computeRefreshCountdown(
                cand.refreshCadence,
                cand.ephemeralKind,
                nowMs,
              );
              const ringR = 29;
              const ringCirc = 2 * Math.PI * ringR;
              const dashOffset = ringCirc * (1 - countdown.progressRatio);

              return (
                <article
                  key={candKey}
                  className="relative flex flex-col justify-between rounded-2xl border border-stone-200/95 dark:border-zinc-800 bg-white dark:bg-zinc-900/85 shadow-[0_2px_10px_-4px_rgba(24,24,27,0.08)] hover:shadow-[0_6px_18px_-6px_rgba(24,24,27,0.13)] transition-shadow"
                >
                  {/* Upper Ticket Main Body */}
                  <div className="p-4 pb-3.5 flex items-start gap-3.5">
                    {/* Live Circular Expiration Countdown Gauge */}
                    <div
                      className="relative size-[70px] shrink-0 grid place-items-center"
                      title={
                        cand.refreshCadence === 'daily'
                          ? t('ephemeral.cadenceDaily')
                          : t('ephemeral.cadenceWeekly')
                      }
                    >
                      <svg viewBox="0 0 70 70" className="size-[70px] -rotate-90" aria-hidden="true">
                        <circle
                          cx="35"
                          cy="35"
                          r={ringR}
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="4.5"
                          className="text-stone-200/85 dark:text-zinc-800"
                        />
                        <circle
                          cx="35"
                          cy="35"
                          r={ringR}
                          fill="none"
                          stroke={countdown.isUrgent ? '#D8572A' : '#5E768E'}
                          strokeWidth="4.5"
                          strokeLinecap="round"
                          strokeDasharray={ringCirc}
                          strokeDashoffset={dashOffset}
                        />
                      </svg>
                      <div className="absolute inset-0 flex flex-col items-center justify-center leading-none">
                        <span
                          className={cn(
                            'font-mono font-bold text-[15px] tabular-nums tracking-tight',
                            countdown.isUrgent
                              ? 'text-[#C94A22] dark:text-[#EE7C52]'
                              : 'text-[#4C647B] dark:text-slate-300',
                          )}
                        >
                          {countdown.valueLabel}
                        </span>
                        <span className="text-[9.5px] text-stone-400 dark:text-zinc-500 mt-1">
                          {t('ephemeral.refreshIn')}
                        </span>
                      </div>
                    </div>

                    {/* Signal Metadata */}
                    <div className="min-w-0 flex-1 space-y-2">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <PlatformLogo platform={cand.platform} className="size-[17px] shrink-0" />
                        <span className="text-[11px] font-medium text-stone-500 dark:text-zinc-400">
                          {t(kindLabelKey(cand.ephemeralKind))}
                        </span>
                        {cand.isVirtual && (
                          <span className="px-1.5 py-[1px] rounded bg-stone-100 dark:bg-zinc-800 text-[10px] text-stone-500 dark:text-zinc-400">
                            {t('ephemeral.virtualTag')}
                          </span>
                        )}
                      </div>

                      <div className="min-w-0">
                        <h3
                          className="text-[15px] font-semibold text-stone-900 dark:text-zinc-100 truncate leading-snug"
                          title={cand.playlistName}
                        >
                          {cand.playlistName}
                        </h3>
                        <p className="text-[12px] text-stone-500 dark:text-zinc-400 truncate mt-0.5">
                          {cand.accountName}
                        </p>
                      </div>

                      <div className="pt-2 border-t border-stone-100 dark:border-zinc-800/80 flex items-center justify-between gap-2 text-[12px]">
                        <span className="text-stone-400 dark:text-zinc-500">
                          {t('ephemeral.trackCountLabel')}
                        </span>
                        <span className="font-mono font-semibold text-stone-800 dark:text-zinc-200 tabular-nums">
                          {cand.trackCount !== undefined
                            ? t('recordRoom.trackCountUnit', { count: cand.trackCount })
                            : cand.refreshCadence === 'daily'
                              ? t('ephemeral.cadenceDaily')
                              : t('ephemeral.cadenceWeekly')}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Perforated Tear Line with Concave Left/Right Ticket Punch Notches */}
                  <div className="relative flex items-center" aria-hidden="true">
                    <span className="absolute -left-[9px] size-[18px] rounded-full bg-[#FAFAFA] dark:bg-[#111113] shadow-[inset_-1px_0_0_rgba(214,211,209,0.95)] dark:shadow-[inset_-1px_0_0_rgba(39,39,42,0.95)]" />
                    <div className="w-full mx-3 border-t border-dashed border-stone-200 dark:border-zinc-700/85" />
                    <span className="absolute -right-[9px] size-[18px] rounded-full bg-[#FAFAFA] dark:bg-[#111113] shadow-[inset_1px_0_0_rgba(214,211,209,0.95)] dark:shadow-[inset_1px_0_0_rgba(39,39,42,0.95)]" />
                  </div>

                  {/* Bottom Ticket Stub */}
                  <div className="px-4 py-3.5">
                    {isSealed ? (
                      <div className="h-10 flex items-center justify-between gap-2">
                        <div className="flex flex-col gap-0.5">
                          <TicketBarcode seed={candKey} />
                          <span className="text-[9px] font-mono tracking-wider text-stone-400 dark:text-zinc-500 uppercase">
                            {cand.refreshCadence === 'daily' ? '24H CYCLE' : '7D CYCLE'}
                          </span>
                        </div>

                        <SealedArchivalStamp
                          label={t('ephemeral.sealedStamp')}
                          isEn={isEn}
                          maskSeed={candKey}
                          animateSlam={isJustSealed}
                        />

                        <button
                          type="button"
                          disabled={writableAccounts.length === 0}
                          onClick={() => openArchiveModal(cand)}
                          title={t('ephemeral.startArchiveBtn')}
                          className="h-8 px-2.5 rounded-lg inline-flex items-center gap-1 text-[11.5px] font-medium text-stone-500 dark:text-zinc-400 hover:text-stone-900 dark:hover:text-zinc-100 hover:bg-stone-100 dark:hover:bg-zinc-800 border border-transparent hover:border-stone-200 dark:hover:border-zinc-700 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                        >
                          <Plus className="size-3.5" />
                          <span>{t('ephemeral.archiveAnother')}</span>
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={writableAccounts.length === 0}
                        onClick={() => openArchiveModal(cand)}
                        className="w-full h-10 rounded-xl bg-[#1A1C20] hover:bg-[#2A2D34] active:translate-y-[1px] dark:bg-zinc-100 dark:hover:bg-white text-white dark:text-zinc-950 text-[13px] font-medium inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed shadow-[0_1px_2px_rgba(0,0,0,0.12)]"
                      >
                        <span>{t('ephemeral.startArchiveBtn')}</span>
                        <ArrowRight className="size-3.5" />
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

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
});
