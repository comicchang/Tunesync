import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  ArrowUpDown,
  CalendarClock,
  CalendarDays,
  Check,
  CheckCircle2,
  Clock,
  Disc3,
  EyeOff,
  FolderSearch,
  History,
  Layers,
  ListMusic,
  Loader2,
  Minus,
  Music2,
  Pause,
  Play,
  Radar,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type {
  CanonicalTrack,
  DeadTrackAlternativesDto,
  DeadTrackFindingDto,
  DeadTrackMonitorSettings,
  DeadTrackMonitorStatusDto,
  DeadTrackReason,
  DeadTrackScanRecord,
  DeadTrackScanScope,
  DeadTrackStatus,
  LibraryFiltersDto,
  LibraryTrackDto,
  Platform,
  PlatformAccountDto,
  PlaylistSummary,
  SyncRuleDto,
} from '@tunesync/shared';
import { api } from '../api';
import {
  formatDuration,
  getPlatformLabel,
  PlatformBadge,
  VersionBadge,
} from '../components/Badges';
import {
  localizeAlertMessage,
  localizeDeadDetail,
  localizeMatchReason,
  useI18n,
  type TranslationKey,
} from '../lib/i18n';
import { PlatformLogo } from '../components/PlatformLogos';
import {
  HealthyLibraryEmblem,
  RadarScanEmblem,
  SearchEmptyEmblem,
} from '../components/EmptyIllustrations';
import { PlaylistPolishPanel } from '../components/PlaylistPolishPanel';
import { LibraryAuditPanel } from '../components/LibraryAuditPanel';
import { MusicPurifierPanel } from '../components/MusicPurifierPanel';
import { TrackOpenLinks } from '../components/TrackOpenLinks';
import {
  AlertBanner,
  AudioEqualizer,
  Button,
  EmptyState,
  FormField,
  Input,
  Modal,
  PageHeader,
  PageTabs,
  Pill,
  SegmentedControl,
  Select,
  Switch,
  cn,
  type SelectOption,
  type SemanticTone,
} from '../components/ui';

export type DeadTracksSubTab = 'findings' | 'polish' | 'upgrade' | 'purifier';

interface DeadTracksPageProps {
  accounts: PlatformAccountDto[];
  rules?: SyncRuleDto[];
  initialStatus?: DeadTrackMonitorStatusDto | null;
  onNotify: (msg: string, isError?: boolean) => void;
  onRefreshBadge: (nextStatus?: DeadTrackMonitorStatusDto) => Promise<void> | void;
  onRefreshGlobal?: () => Promise<void>;
  onNavigateAccounts?: () => void;
  initialTab?: DeadTracksSubTab;
  initialTabNonce?: number;
  openScheduleNonce?: number;
}

type MonitorTab = DeadTracksSubTab;
type StatusFilter = 'ALL' | DeadTrackStatus;
type ScheduleModalTab = 'settings' | 'history';

const ALL_PLATFORMS: Platform[] = [
  'qqmusic',
  'netease',
  'spotify',
  'apple_music',
  'youtube_music',
  'tidal',
  'deezer',
  'qobuz',
  'bilibili',
  'youtube',
  'navidrome',
  'jellyfin',
  'plex',
];

function isPublicOnlyAccount(acc: PlatformAccountDto | null | undefined): boolean {
  return Boolean(
    acc &&
      (acc.platform === 'qqmusic' ||
        acc.platform === 'netease' ||
        acc.platform === 'youtube_music' ||
        acc.platform === 'deezer' ||
        acc.platform === 'bilibili' ||
        acc.platform === 'youtube') &&
      acc.authMode === 'public_only',
  );
}

const DEFAULT_SETTINGS: DeadTrackMonitorSettings = {
  enabled: false,
  frequency: 'weekly',
  timeOfDay: '04:00',
  dayOfWeek: 0,
  scanScope: 'RULE_PLAYLISTS',
  notifyOnNewDeadTracks: true,
  enableDeadTrackScan: true,
  enableDuplicateScan: false,
  enableVersionUpgradeScan: false,
};

const BASE_MINUTE_VALUES = ['00', '15', '30', '45'];

const DAY_OF_WEEK_LABELS: Array<{ value: string; key: TranslationKey }> = [
  { value: '0', key: 'deadTracks.dayOfWeek.0' },
  { value: '1', key: 'deadTracks.dayOfWeek.1' },
  { value: '2', key: 'deadTracks.dayOfWeek.2' },
  { value: '3', key: 'deadTracks.dayOfWeek.3' },
  { value: '4', key: 'deadTracks.dayOfWeek.4' },
  { value: '5', key: 'deadTracks.dayOfWeek.5' },
  { value: '6', key: 'deadTracks.dayOfWeek.6' },
];

const REASON_META: Record<DeadTrackReason, { key: TranslationKey; severity: 'critical' | 'caution' }> = {
  COPYRIGHT_REMOVED: { key: 'deadTracks.reason.COPYRIGHT_REMOVED', severity: 'critical' },
  REGION_RESTRICTED: { key: 'deadTracks.reason.REGION_RESTRICTED', severity: 'caution' },
  DELETED_OR_PRIVATE: { key: 'deadTracks.reason.DELETED_OR_PRIVATE', severity: 'critical' },
  NO_CATALOG_MATCH: { key: 'deadTracks.reason.NO_CATALOG_MATCH', severity: 'caution' },
  UNPLAYABLE: { key: 'deadTracks.reason.UNPLAYABLE', severity: 'caution' },
};

const STATUS_META: Record<DeadTrackStatus, { key: TranslationKey; tone: SemanticTone }> = {
  OPEN: { key: 'deadTracks.status.OPEN', tone: 'warning' },
  REPLACED: { key: 'deadTracks.status.REPLACED', tone: 'success' },
  RECOVERED: { key: 'deadTracks.status.RECOVERED', tone: 'success' },
  IGNORED: { key: 'deadTracks.status.IGNORED', tone: 'neutral' },
};

const STATUS_FILTERS: Array<{ value: StatusFilter; key: TranslationKey }> = [
  { value: 'OPEN', key: 'deadTracks.status.OPEN' },
  { value: 'ALL', key: 'deadTracks.status.ALL' },
  { value: 'REPLACED', key: 'deadTracks.status.REPLACED' },
  { value: 'RECOVERED', key: 'deadTracks.status.RECOVERED' },
  { value: 'IGNORED', key: 'deadTracks.status.IGNORED' },
];

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function formatShortDateTime(ts: number): string {
  const d = new Date(ts);
  return `${d.getFullYear()}/${pad2(d.getMonth() + 1)}/${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

function formatDurationMs(
  startedAt: number,
  finishedAt: number,
  t: (key: TranslationKey, params?: Record<string, string | number>) => string,
): string {
  const sec = Math.max(0, Math.round((finishedAt - startedAt) / 1000));
  if (sec < 60) return t('deadTracks.durationSec', { sec });
  const min = Math.floor(sec / 60);
  const rem = sec % 60;
  return t('deadTracks.durationMinSec', { min, sec: rem });
}

function parseTimeOfDay(timeOfDay: string): { hour: string; minute: string } {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(timeOfDay);
  if (!match) return { hour: '04', minute: '00' };
  return { hour: match[1]!, minute: match[2]! };
}

function getDefaultAltQuery(finding: DeadTrackFindingDto): string {
  return `${finding.track.title} ${finding.track.artists.join(' ')}`.trim();
}

function getDurationDeltaSec(originalMs?: number, candidateMs?: number): number | null {
  if (!originalMs || !candidateMs || originalMs <= 0 || candidateMs <= 0) return null;
  return Math.round((candidateMs - originalMs) / 1000);
}

function ClinicCheckbox({
  checked,
  indeterminate = false,
  disabled = false,
  onChange,
  ariaLabel,
  className,
}: {
  checked: boolean;
  indeterminate?: boolean;
  disabled?: boolean;
  onChange: () => void;
  ariaLabel: string;
  className?: string;
}) {
  const active = checked || indeterminate;
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={indeterminate ? 'mixed' : checked}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={onChange}
      className={cn(
        'size-[18px] rounded-[5px] border grid place-items-center shrink-0 transition-colors duration-150 cursor-pointer',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d85a2b]/35',
        'disabled:opacity-50 disabled:cursor-not-allowed',
        active
          ? 'bg-stone-900 border-stone-900 text-white dark:bg-zinc-100 dark:border-zinc-100 dark:text-zinc-900'
          : 'bg-white dark:bg-zinc-900 border-stone-300 dark:border-zinc-600 text-transparent hover:border-stone-500 dark:hover:border-zinc-400',
        className,
      )}
    >
      {indeterminate ? (
        <Minus className="size-3 stroke-[2.75]" aria-hidden="true" />
      ) : (
        <Check className="size-3 stroke-[2.75]" aria-hidden="true" />
      )}
    </button>
  );
}

function ToggleRow({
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

function ClinicCover({
  coverUrl,
  title,
  size = 'md',
  status,
}: {
  coverUrl?: string;
  title: string;
  size?: 'sm' | 'md';
  status?: DeadTrackStatus;
}) {
  const [imgFailed, setImgFailed] = useState(false);
  useEffect(() => {
    setImgFailed(false);
  }, [coverUrl]);

  const dim = size === 'sm' ? 'size-11 rounded-xl' : 'size-[52px] rounded-xl';
  const isDamaged = status === 'OPEN';
  const isRepaired = status === 'REPLACED' || status === 'RECOVERED';
  const isIgnored = status === 'IGNORED';

  return (
    <div className={cn('relative shrink-0 select-none', dim)}>
      <div
        className={cn(
          'size-full rounded-xl overflow-hidden border border-stone-200/85 dark:border-zinc-800 bg-stone-100 dark:bg-zinc-800/90 grid place-items-center',
          isDamaged && 'ring-1 ring-[#d85a2b]/20 dark:ring-[#ee8358]/25',
          isRepaired && 'ring-1 ring-[#26664c]/25 dark:ring-emerald-500/30',
        )}
      >
        {coverUrl && !imgFailed ? (
          <img
            src={coverUrl}
            alt={title}
            loading="lazy"
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className={cn(
              'size-full object-cover transition-all duration-200',
              isDamaged && 'grayscale-[60%] contrast-[0.95] opacity-85 group-hover/row:grayscale-[15%] group-hover/row:opacity-100',
              isIgnored && 'grayscale opacity-60',
            )}
          />
        ) : (
          <div className="size-full grid place-items-center bg-gradient-to-br from-stone-100 to-stone-200/80 dark:from-zinc-800 dark:to-zinc-900 text-stone-400 dark:text-zinc-500">
            {isDamaged ? (
              <Disc3 className={size === 'sm' ? 'size-4' : 'size-5'} aria-hidden="true" />
            ) : (
              <Music2 className={size === 'sm' ? 'size-4' : 'size-5'} aria-hidden="true" />
            )}
          </div>
        )}
      </div>

      {/* Subtle tactile clinic diagnosis stamp at bottom-right corner */}
      {isDamaged && (
        <span
          aria-hidden="true"
          className="absolute -right-1 -bottom-1 size-[18px] rounded-full bg-[#d85a2b] text-white ring-2 ring-white dark:ring-zinc-900 grid place-items-center shadow-2xs"
        >
          <AlertTriangle className="size-2.5 stroke-[2.5]" />
        </span>
      )}
      {isRepaired && (
        <span
          aria-hidden="true"
          className="absolute -right-1 -bottom-1 size-[18px] rounded-full bg-[#26664c] dark:bg-emerald-500 text-white ring-2 ring-white dark:ring-zinc-900 grid place-items-center shadow-2xs"
        >
          <Check className="size-2.5 stroke-[2.75]" />
        </span>
      )}
      {isIgnored && (
        <span
          aria-hidden="true"
          className="absolute -right-1 -bottom-1 size-[18px] rounded-full bg-stone-500 dark:bg-zinc-600 text-white ring-2 ring-white dark:ring-zinc-900 grid place-items-center shadow-2xs"
        >
          <EyeOff className="size-2.5 stroke-[2.25]" />
        </span>
      )}
    </div>
  );
}

function FindingsSkeleton() {
  return (
    <div className="rounded-2xl bg-white dark:bg-zinc-900 border border-stone-200/90 dark:border-zinc-800 divide-y divide-stone-100 dark:divide-zinc-800/80 overflow-hidden animate-pulse">
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="px-5 py-4 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0 flex-1">
            <div className="size-[18px] rounded-[5px] bg-stone-200/80 dark:bg-zinc-800 shrink-0" />
            <div className="size-[52px] rounded-xl bg-stone-200/80 dark:bg-zinc-800 shrink-0" />
            <div className="space-y-2 flex-1 max-w-md">
              <div className="h-3.5 w-2/3 rounded bg-stone-200/80 dark:bg-zinc-800" />
              <div className="h-3 w-1/2 rounded bg-stone-100 dark:bg-zinc-800/70" />
              <div className="h-3 w-3/4 rounded bg-stone-100 dark:bg-zinc-800/60" />
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <div className="h-8 w-24 rounded-lg bg-stone-100 dark:bg-zinc-800" />
            <div className="h-8 w-16 rounded-lg bg-stone-100 dark:bg-zinc-800" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function DeadTracksPage({
  accounts,
  rules = [],
  initialStatus = null,
  onNotify,
  onRefreshBadge,
  onRefreshGlobal,
  onNavigateAccounts,
  initialTab,
  initialTabNonce,
  openScheduleNonce,
}: DeadTracksPageProps) {
  const { t, isEn } = useI18n();
  const [activeTab, setActiveTab] = useState<MonitorTab>(() => initialTab ?? 'findings');
  const [cleanupMode, setCleanupMode] = useState<'library' | 'single'>('library');
  const [scheduleModalOpen, setScheduleModalOpen] = useState(false);
  const [scheduleModalTab, setScheduleModalTab] = useState<ScheduleModalTab>('settings');
  const [libraryFiltersMeta, setLibraryFiltersMeta] = useState<LibraryFiltersDto | null>(null);
  const [auditPreviewKey, setAuditPreviewKey] = useState<string | null>(null);
  const [auditPreviewLoadingKey, setAuditPreviewLoadingKey] = useState<string | null>(null);
  const [status, setStatus] = useState<DeadTrackMonitorStatusDto | null>(initialStatus);

  useEffect(() => {
    if (initialTab) {
      setActiveTab(initialTab);
    }
  }, [initialTab, initialTabNonce]);

  useEffect(() => {
    if (openScheduleNonce && openScheduleNonce > 0) {
      setScheduleModalTab('settings');
      setScheduleModalOpen(true);
    }
  }, [openScheduleNonce]);

  useEffect(() => {
    if (activeTab === 'polish' && cleanupMode === 'library' && !libraryFiltersMeta) {
      api
        .getLibraryFilters()
        .then((res) => setLibraryFiltersMeta(res))
        .catch(() => {
          // non-fatal
        });
    }
  }, [activeTab, cleanupMode, libraryFiltersMeta]);

  const [findings, setFindings] = useState<DeadTrackFindingDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Filters
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('OPEN');
  const [platformFilter, setPlatformFilter] = useState<Platform | 'ALL'>('ALL');
  const [searchText, setSearchText] = useState('');

  // Batch selection
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [batchBusy, setBatchBusy] = useState(false);
  const [busyFindingId, setBusyFindingId] = useState<string | null>(null);

  // Scan state
  const [scanningAll, setScanningAll] = useState(false);

  // Targeted playlist scan modal state
  const [targetScanOpen, setTargetScanOpen] = useState(false);
  const [targetScanAccountId, setTargetScanAccountId] = useState('');
  const [targetScanPlaylists, setTargetScanPlaylists] = useState<PlaylistSummary[]>([]);
  const [targetScanLoadingPl, setTargetScanLoadingPl] = useState(false);
  const [targetScanPlaylistId, setTargetScanPlaylistId] = useState('');
  const [targetScanRunning, setTargetScanRunning] = useState(false);

  // Schedule settings form state
  const [settingsForm, setSettingsForm] = useState<DeadTrackMonitorSettings>(
    initialStatus?.settings ?? DEFAULT_SETTINGS,
  );
  const [settingsDirty, setSettingsDirty] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [togglingQuickSchedule, setTogglingQuickSchedule] = useState(false);

  // Replacement modal state
  const [replaceModalFinding, setReplaceModalFinding] = useState<DeadTrackFindingDto | null>(null);
  const [altTargetAccountId, setAltTargetAccountId] = useState('');
  const [altTargetPlaylists, setAltTargetPlaylists] = useState<PlaylistSummary[]>([]);
  const [altLoadingPlaylists, setAltLoadingPlaylists] = useState(false);
  const [altTargetPlaylistId, setAltTargetPlaylistId] = useState('');
  const [altQuery, setAltQuery] = useState('');
  const [altRemoveOriginal, setAltRemoveOriginal] = useState(true);
  const [altSearching, setAltSearching] = useState(false);
  const [altError, setAltError] = useState<string | null>(null);
  const [altResult, setAltResult] = useState<DeadTrackAlternativesDto | null>(null);
  const [replacingTrackId, setReplacingTrackId] = useState<string | null>(null);
  const altQueryRef = useRef('');
  const altSearchSeqRef = useRef(0);

  useEffect(() => {
    altQueryRef.current = altQuery;
  }, [altQuery]);

  // Audio preview state inside replacement modal & audit panel
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playingPreviewUrl, setPlayingPreviewUrl] = useState<string | null>(null);

  const stopPreviewAudio = useCallback(() => {
    const audio = audioRef.current;
    if (audio) {
      audio.onended = null;
      audio.onerror = null;
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
      audioRef.current = null;
    }
    setPlayingPreviewUrl(null);
  }, []);

  useEffect(() => {
    return () => {
      stopPreviewAudio();
    };
  }, [stopPreviewAudio]);

  const togglePreviewAudio = useCallback(
    (previewUrl: string) => {
      if (playingPreviewUrl === previewUrl) {
        stopPreviewAudio();
        return;
      }
      stopPreviewAudio();
      const audio = new Audio(previewUrl);
      audioRef.current = audio;
      setPlayingPreviewUrl(previewUrl);
      audio.onended = () => {
        setPlayingPreviewUrl((cur) => (cur === previewUrl ? null : cur));
      };
      audio.onerror = () => {
        setPlayingPreviewUrl((cur) => (cur === previewUrl ? null : cur));
        onNotify(t('common.audioPreviewIsCurrently'), true);
      };
      void audio.play().catch(() => {
        setPlayingPreviewUrl((cur) => (cur === previewUrl ? null : cur));
        onNotify(t('common.browserBlockedOrFailed'), true);
      });
    },
    [playingPreviewUrl, stopPreviewAudio, onNotify, t],
  );

  const loadAll = useCallback(
    async (opts: { syncForm?: boolean; propagateBadge?: boolean } = {}) => {
      try {
        const [nextStatus, nextFindings] = await Promise.all([
          api.getDeadTrackStatus(),
          api.listDeadTracks(),
        ]);
        setStatus(nextStatus);
        setFindings(nextFindings);
        setLoadError(null);
        if (opts.syncForm || !settingsDirty) {
          setSettingsForm({ ...DEFAULT_SETTINGS, ...nextStatus.settings });
          if (opts.syncForm) setSettingsDirty(false);
        }
        if (opts.propagateBadge !== false) {
          await onRefreshBadge(nextStatus);
        }
        return { nextStatus, nextFindings };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        setLoadError(msg);
        throw err;
      } finally {
        setLoading(false);
      }
    },
    [onRefreshBadge, settingsDirty],
  );

  useEffect(() => {
    void loadAll({ syncForm: true, propagateBadge: false }).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keep selections valid when findings change
  useEffect(() => {
    const validIds = new Set(findings.map((f) => f.id));
    setSelectedIds((prev) => {
      const next = prev.filter((id) => validIds.has(id));
      return next.length === prev.length ? prev : next;
    });
  }, [findings]);

  // Derived filtered findings
  const queryLower = searchText.trim().toLowerCase();
  const filteredFindings = useMemo(() => {
    return findings.filter((item) => {
      if (statusFilter !== 'ALL' && item.status !== statusFilter) return false;
      if (platformFilter !== 'ALL' && item.platform !== platformFilter) return false;
      if (queryLower) {
        const hay = [
          item.track.title,
          ...item.track.artists,
          item.track.album ?? '',
          item.playlistName,
          item.accountName,
          item.detail ?? '',
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(queryLower)) return false;
      }
      return true;
    });
  }, [findings, statusFilter, platformFilter, queryLower]);

  const statusCounts = useMemo(() => {
    const counts = { ALL: findings.length, OPEN: 0, REPLACED: 0, RECOVERED: 0, IGNORED: 0 };
    for (const f of findings) {
      counts[f.status] += 1;
    }
    return counts;
  }, [findings]);

  const summary = status?.summary ?? {
    open: statusCounts.OPEN,
    replaced: statusCounts.REPLACED,
    ignored: statusCounts.IGNORED,
    recovered: statusCounts.RECOVERED,
    total: statusCounts.ALL,
    byPlatform: {},
  };

  // Only show relevant platforms in the filter bar (connected accounts + platforms present in findings)
  const visiblePlatforms = useMemo(() => {
    const present = new Set<Platform>();
    for (const acc of accounts) present.add(acc.platform);
    for (const f of findings) present.add(f.platform);
    for (const [p, cnt] of Object.entries(summary.byPlatform ?? {})) {
      if ((cnt ?? 0) > 0) present.add(p as Platform);
    }
    if (platformFilter !== 'ALL') present.add(platformFilter);

    const list = ALL_PLATFORMS.filter((p) => present.has(p));
    list.sort((a, b) => {
      const openA = summary.byPlatform?.[a] ?? 0;
      const openB = summary.byPlatform?.[b] ?? 0;
      if (openA !== openB) return openB - openA;
      return ALL_PLATFORMS.indexOf(a) - ALL_PLATFORMS.indexOf(b);
    });
    return list;
  }, [accounts, findings, summary.byPlatform, platformFilter]);

  // Batch selection derived state
  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const filteredIds = useMemo(() => filteredFindings.map((f) => f.id), [filteredFindings]);
  const selectedInFiltered = useMemo(
    () => filteredFindings.filter((f) => selectedSet.has(f.id)),
    [filteredFindings, selectedSet],
  );
  const selectedOpenIds = useMemo(
    () => selectedInFiltered.filter((f) => f.status === 'OPEN').map((f) => f.id),
    [selectedInFiltered],
  );
  const selectedIgnoredIds = useMemo(
    () => selectedInFiltered.filter((f) => f.status === 'IGNORED').map((f) => f.id),
    [selectedInFiltered],
  );
  const allFilteredSelected =
    filteredIds.length > 0 && selectedInFiltered.length === filteredIds.length;
  const someFilteredSelected =
    selectedInFiltered.length > 0 && selectedInFiltered.length < filteredIds.length;

  const toggleSelectAllFiltered = () => {
    if (allFilteredSelected) {
      const fSet = new Set(filteredIds);
      setSelectedIds((prev) => prev.filter((id) => !fSet.has(id)));
    } else {
      setSelectedIds((prev) => [...new Set([...prev, ...filteredIds])]);
    }
  };

  const toggleSelectOne = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const openScheduleModal = (tab: ScheduleModalTab = 'settings') => {
    setScheduleModalTab(tab);
    setScheduleModalOpen(true);
  };

  // Run full / default scope scan
  const handleRunScanNow = async () => {
    setScanningAll(true);
    try {
      const res = await api.runDeadTrackScan();
      await loadAll({ syncForm: false, propagateBadge: true });
      const { scan } = res;
      if (scan.status === 'FAILED') {
        onNotify(scan.errorMessage || t('deadTracks.libraryScanFailed'), true);
      } else {
        const parts = [
          t('deadTracks.scannedPlaylistsTracks', {
            scanPlaylistsScanned: scan.playlistsScanned,
            scanTracksScanned: scan.tracksScanned,
          }),
          t('deadTracks.foundUnavailable', { scanDeadFoundCount: scan.deadFoundCount }),
        ];
        if (scan.newDeadCount > 0) {
          parts.push(t('deadTracks.new', { scanNewDeadCount: scan.newDeadCount }));
        }
        if (scan.recoveredCount > 0) {
          parts.push(t('deadTracks.recovered', { scanRecoveredCount: scan.recoveredCount }));
        }
        onNotify(parts.join(isEn ? ', ' : ' / '), scan.status === 'PARTIAL');
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setScanningAll(false);
    }
  };

  // Quick toggle scheduled scan directly from the inspection console
  const handleQuickToggleSchedule = async (nextEnabled: boolean) => {
    setTogglingQuickSchedule(true);
    try {
      const base = { ...DEFAULT_SETTINGS, ...(status?.settings ?? settingsForm) };
      const nextStatus = await api.saveDeadTrackSettings({ ...base, enabled: nextEnabled });
      setStatus(nextStatus);
      setSettingsForm({ ...DEFAULT_SETTINGS, ...nextStatus.settings });
      setSettingsDirty(false);
      await onRefreshBadge(nextStatus);
      onNotify(
        nextStatus.settings.enabled && nextStatus.nextRunAt
          ? t('deadTracks.scanSettingsSavedNext', {
              nextStatusNextRunAt: formatShortDateTime(nextStatus.nextRunAt),
            })
          : t('deadTracks.scanSettingsSaved'),
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setTogglingQuickSchedule(false);
    }
  };

  // Targeted playlist scan modal handlers
  const selectedTargetScanAccount = useMemo(
    () => accounts.find((a) => a.id === targetScanAccountId) ?? null,
    [accounts, targetScanAccountId],
  );
  const isTargetScanPublicOnly = isPublicOnlyAccount(selectedTargetScanAccount);

  const openTargetScanModal = () => {
    const firstAcc = accounts[0]?.id ?? '';
    setTargetScanAccountId(firstAcc);
    setTargetScanPlaylistId('');
    setTargetScanPlaylists([]);
    setTargetScanOpen(true);
  };

  useEffect(() => {
    if (!targetScanOpen || !targetScanAccountId) {
      setTargetScanPlaylists([]);
      setTargetScanPlaylistId('');
      setTargetScanLoadingPl(false);
      return;
    }
    if (isTargetScanPublicOnly) {
      setTargetScanPlaylists([]);
      setTargetScanPlaylistId('');
      setTargetScanLoadingPl(false);
      return;
    }
    let active = true;
    setTargetScanLoadingPl(true);
    setTargetScanPlaylistId('');
    api
      .getPlaylists(targetScanAccountId)
      .then((pls) => {
        if (!active) return;
        setTargetScanPlaylists(pls);
        if (pls.length > 0) setTargetScanPlaylistId(pls[0]!.id);
      })
      .catch((err) => {
        if (!active) return;
        setTargetScanPlaylists([]);
        onNotify(
          err instanceof Error ? err.message : t('deadTracks.failedToLoadPlaylists'),
          true,
        );
      })
      .finally(() => {
        if (active) setTargetScanLoadingPl(false);
      });
    return () => {
      active = false;
    };
  }, [targetScanOpen, targetScanAccountId, isTargetScanPublicOnly, onNotify, t]);

  const handleRunTargetedScan = async () => {
    const trimmedPlaylistId = targetScanPlaylistId.trim();
    if (!targetScanAccountId || !trimmedPlaylistId) {
      onNotify(
        isTargetScanPublicOnly
          ? t('deadTracks.pleaseEnterAPublic')
          : t('deadTracks.pleaseSelectAnAccount'),
        true,
      );
      return;
    }
    const chosenPl = targetScanPlaylists.find((p) => p.id === trimmedPlaylistId);
    setTargetScanRunning(true);
    try {
      const res = await api.runDeadTrackScan({
        accountId: targetScanAccountId,
        playlistId: trimmedPlaylistId,
        playlistName: chosenPl?.name,
      });
      await loadAll({ syncForm: false, propagateBadge: true });
      setTargetScanOpen(false);
      const { scan } = res;
      if (scan.status === 'FAILED') {
        onNotify(scan.errorMessage || t('deadTracks.targetedScanFailed'), true);
      } else {
        const targetLabel = chosenPl?.name ?? trimmedPlaylistId;
        onNotify(
          t('deadTracks.targetedScanCompleted', {
            target: targetLabel,
            scanned: scan.tracksScanned,
            dead: scan.deadFoundCount,
            newPart:
              scan.newDeadCount > 0
                ? t('deadTracks.targetedScanNewPart', { count: scan.newDeadCount })
                : '',
            recoveredPart:
              scan.recoveredCount > 0
                ? t('deadTracks.targetedScanRecoveredPart', { count: scan.recoveredCount })
                : '',
          }),
        );
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setTargetScanRunning(false);
    }
  };

  // Single finding status / delete mutations
  const handleToggleStatus = async (finding: DeadTrackFindingDto, nextStatus: 'OPEN' | 'IGNORED') => {
    setBusyFindingId(finding.id);
    try {
      await api.updateDeadTrackStatus(finding.id, nextStatus);
      await loadAll({ syncForm: false, propagateBadge: true });
      onNotify(
        nextStatus === 'IGNORED'
          ? t('deadTracks.ignored', { trackTitle: finding.track.title })
          : t('deadTracks.reopened', { trackTitle: finding.track.title }),
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusyFindingId(null);
    }
  };

  const handleDeleteFinding = async (finding: DeadTrackFindingDto) => {
    if (!confirm(t('deadTracks.deleteTheDeadTrack', { trackTitle: finding.track.title }))) return;
    setBusyFindingId(finding.id);
    try {
      await api.deleteDeadTrack(finding.id);
      await loadAll({ syncForm: false, propagateBadge: true });
      onNotify(t('deadTracks.deletedRecordFor', { trackTitle: finding.track.title }));
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusyFindingId(null);
    }
  };

  const handleBatchStatus = async (ids: string[], nextStatus: 'OPEN' | 'IGNORED') => {
    if (ids.length === 0) return;
    if (
      nextStatus === 'IGNORED' &&
      !confirm(t('deadTracks.ignoreSelectedDeadTrack', { idsLength: ids.length }))
    ) {
      return;
    }
    setBatchBusy(true);
    try {
      let totalUpdated = 0;
      for (let i = 0; i < ids.length; i += 200) {
        const res = await api.batchUpdateDeadTrackStatus(ids.slice(i, i + 200), nextStatus);
        totalUpdated += res.updated;
      }
      setSelectedIds((prev) => prev.filter((id) => !ids.includes(id)));
      await loadAll({ syncForm: false, propagateBadge: true });
      onNotify(
        nextStatus === 'IGNORED'
          ? t('deadTracks.ignoredRecords', { totalUpdated })
          : t('deadTracks.reopenedRecords', { totalUpdated }),
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBatchBusy(false);
    }
  };

  // Schedule settings save
  const { hour, minute } = useMemo(
    () => parseTimeOfDay(settingsForm.timeOfDay),
    [settingsForm.timeOfDay],
  );

  const hourOptions = useMemo<SelectOption[]>(
    () =>
      Array.from({ length: 24 }, (_, idx) => {
        const val = String(idx).padStart(2, '0');
        return { value: val, label: t('deadTracks.hourOption', { val }) };
      }),
    [t],
  );

  const dayOfWeekOptions = useMemo<SelectOption[]>(
    () => DAY_OF_WEEK_LABELS.map((item) => ({ value: item.value, label: t(item.key) })),
    [t],
  );

  const minuteOptions = useMemo<SelectOption[]>(() => {
    const set = new Set(BASE_MINUTE_VALUES);
    set.add(minute);
    return Array.from(set)
      .sort()
      .map((val) => ({ value: val, label: t('deadTracks.minuteOption', { val }) }));
  }, [minute, t]);

  const updateSettings = (patch: Partial<DeadTrackMonitorSettings>) => {
    setSettingsDirty(true);
    setSettingsForm((prev) => ({ ...prev, ...patch }));
  };

  const handleSaveSettings = async (e: FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    try {
      const nextStatus = await api.saveDeadTrackSettings(settingsForm);
      setStatus(nextStatus);
      setSettingsForm({ ...DEFAULT_SETTINGS, ...nextStatus.settings });
      setSettingsDirty(false);
      await onRefreshBadge(nextStatus);
      onNotify(
        nextStatus.settings.enabled && nextStatus.nextRunAt
          ? t('deadTracks.scanSettingsSavedNext', {
              nextStatusNextRunAt: formatShortDateTime(nextStatus.nextRunAt),
            })
          : t('deadTracks.scanSettingsSaved'),
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setSavingSettings(false);
    }
  };

  // Alternative search & replacement modal handlers
  const runAlternativeSearch = useCallback(
    async (
      finding: DeadTrackFindingDto,
      targetAccountId: string,
      queryText: string,
      targetPlaylistId?: string,
    ) => {
      const resolvedAccountId = targetAccountId || finding.accountId;
      const resolvedPlaylistId =
        resolvedAccountId === finding.accountId
          ? finding.playlistId
          : targetPlaylistId || undefined;
      const defaultQuery = getDefaultAltQuery(finding);
      const trimmedQuery = queryText.trim();
      const customQuery =
        trimmedQuery && trimmedQuery.toLowerCase() !== defaultQuery.toLowerCase()
          ? trimmedQuery
          : undefined;

      const seq = ++altSearchSeqRef.current;
      setAltSearching(true);
      setAltError(null);
      stopPreviewAudio();
      try {
        const res = await api.searchDeadTrackAlternatives(finding.id, {
          targetAccountId: resolvedAccountId,
          targetPlaylistId: resolvedPlaylistId,
          query: customQuery,
          limit: 15,
        });
        if (seq !== altSearchSeqRef.current) return;
        setAltResult(res);
      } catch (err) {
        if (seq !== altSearchSeqRef.current) return;
        const msg = err instanceof Error ? err.message : String(err);
        setAltError(msg);
        setAltResult(null);
      } finally {
        if (seq === altSearchSeqRef.current) {
          setAltSearching(false);
        }
      }
    },
    [stopPreviewAudio],
  );

  const openReplaceModal = (finding: DeadTrackFindingDto) => {
    stopPreviewAudio();
    const defaultQuery = getDefaultAltQuery(finding);
    altQueryRef.current = defaultQuery;
    setReplaceModalFinding(finding);
    setAltTargetAccountId(finding.accountId);
    setAltTargetPlaylists([]);
    setAltTargetPlaylistId('');
    setAltQuery(defaultQuery);
    setAltRemoveOriginal(true);
    setAltError(null);
    setAltResult(null);
    void runAlternativeSearch(finding, finding.accountId, defaultQuery, finding.playlistId);
  };

  const closeReplaceModal = useCallback(() => {
    altSearchSeqRef.current += 1;
    stopPreviewAudio();
    setReplaceModalFinding(null);
    setReplacingTrackId(null);
  }, [stopPreviewAudio]);

  const isCrossPlatformTarget =
    Boolean(replaceModalFinding) &&
    Boolean(altTargetAccountId) &&
    altTargetAccountId !== replaceModalFinding?.accountId;

  // Load target account playlists when cross-platform account selected, then search with dedup check
  useEffect(() => {
    if (!replaceModalFinding || !isCrossPlatformTarget || !altTargetAccountId) {
      setAltTargetPlaylists([]);
      setAltTargetPlaylistId('');
      return;
    }
    let active = true;
    setAltLoadingPlaylists(true);
    setAltTargetPlaylistId('');
    api
      .getPlaylists(altTargetAccountId)
      .then((pls) => {
        if (!active) return;
        setAltTargetPlaylists(pls);
        const firstId = pls.length > 0 ? pls[0]!.id : '';
        setAltTargetPlaylistId(firstId);
        void runAlternativeSearch(
          replaceModalFinding,
          altTargetAccountId,
          altQueryRef.current,
          firstId || undefined,
        );
      })
      .catch((err) => {
        if (!active) return;
        setAltTargetPlaylists([]);
        onNotify(err instanceof Error ? err.message : t('common.failedToLoadTarget'), true);
        void runAlternativeSearch(
          replaceModalFinding,
          altTargetAccountId,
          altQueryRef.current,
          undefined,
        );
      })
      .finally(() => {
        if (active) setAltLoadingPlaylists(false);
      });
    return () => {
      active = false;
    };
  }, [
    replaceModalFinding,
    isCrossPlatformTarget,
    altTargetAccountId,
    onNotify,
    runAlternativeSearch,
    t,
  ]);

  const handleSwitchTargetAccount = (nextAccountId: string) => {
    setAltTargetAccountId(nextAccountId);
    if (!replaceModalFinding) return;
    if (nextAccountId === replaceModalFinding.accountId) {
      void runAlternativeSearch(
        replaceModalFinding,
        nextAccountId,
        altQuery,
        replaceModalFinding.playlistId,
      );
    } else {
      altSearchSeqRef.current += 1;
      setAltResult(null);
      setAltError(null);
      setAltSearching(true);
    }
  };

  const handleSwitchTargetPlaylist = (nextPlaylistId: string) => {
    setAltTargetPlaylistId(nextPlaylistId);
    if (replaceModalFinding) {
      void runAlternativeSearch(
        replaceModalFinding,
        altTargetAccountId,
        altQuery,
        nextPlaylistId || undefined,
      );
    }
  };

  const handleConfirmReplace = async (candidateTrack: CanonicalTrack) => {
    if (!replaceModalFinding) return;
    if (isCrossPlatformTarget && !altTargetPlaylistId) {
      onNotify(t('deadTracks.pleaseSelectATarget'), true);
      return;
    }
    const chosenPlaylist = isCrossPlatformTarget
      ? altTargetPlaylists.find((p) => p.id === altTargetPlaylistId)
      : undefined;

    stopPreviewAudio();
    setReplacingTrackId(candidateTrack.trackId);
    try {
      const res = await api.replaceDeadTrack(replaceModalFinding.id, {
        targetAccountId: altTargetAccountId || replaceModalFinding.accountId,
        targetPlaylistId: isCrossPlatformTarget ? altTargetPlaylistId : undefined,
        targetPlaylistName: isCrossPlatformTarget ? chosenPlaylist?.name : undefined,
        replacementTrack: candidateTrack,
        removeDeadTrack: isCrossPlatformTarget ? false : altRemoveOriginal,
      });
      await loadAll({ syncForm: false, propagateBadge: true });
      closeReplaceModal();
      const notice = res.warning
        ? t('deadTracks.note', { resMessage: res.message, resWarning: res.warning })
        : res.message;
      onNotify(notice, false);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setReplacingTrackId(null);
    }
  };

  // Select options for accounts & playlists
  const targetedAccountOptions = useMemo<SelectOption[]>(
    () =>
      accounts.map((acc) => ({
        value: acc.id,
        label: `${getPlatformLabel(acc.platform, isEn)} · ${acc.displayName}`,
        icon: <PlatformLogo platform={acc.platform} className="size-3.5" />,
        badge: isPublicOnlyAccount(acc)
          ? t('common.readOnly')
          : acc.healthStatus !== 'ACTIVE'
            ? t('common.error')
            : undefined,
      })),
    [accounts, isEn, t],
  );

  const targetedPlaylistOptions = useMemo<SelectOption[]>(
    () =>
      targetScanPlaylists.map((pl) => ({
        value: pl.id,
        label: pl.name,
        badge:
          pl.trackCount !== undefined
            ? t('common.tracks', { plTrackCount: pl.trackCount })
            : undefined,
      })),
    [targetScanPlaylists, t],
  );

  const modalAccountOptions = useMemo<SelectOption[]>(() => {
    if (!replaceModalFinding) return [];
    const ownAcc = accounts.find((a) => a.id === replaceModalFinding.accountId);
    const ownLabel = `${getPlatformLabel(replaceModalFinding.platform, isEn)} ${ownAcc?.displayName ?? replaceModalFinding.accountName}`;
    const list: SelectOption[] = [
      {
        value: replaceModalFinding.accountId,
        label: t('deadTracks.currentAccountInPlace', { ownLabel }),
        icon: <PlatformLogo platform={replaceModalFinding.platform} className="size-3.5" />,
      },
    ];
    for (const acc of accounts) {
      if (acc.id === replaceModalFinding.accountId) continue;
      if (isPublicOnlyAccount(acc)) continue;
      const accLabel = `${getPlatformLabel(acc.platform, isEn)} ${acc.displayName}`;
      list.push({
        value: acc.id,
        label: t('deadTracks.crossPlatformRescue', { accLabel }),
        icon: <PlatformLogo platform={acc.platform} className="size-3.5" />,
      });
    }
    return list;
  }, [accounts, replaceModalFinding, isEn, t]);

  const modalTargetPlaylistOptions = useMemo<SelectOption[]>(
    () =>
      altTargetPlaylists.map((pl) => ({
        value: pl.id,
        label: pl.name,
        badge:
          pl.trackCount !== undefined
            ? t('common.tracks', { plTrackCount: pl.trackCount })
            : undefined,
      })),
    [altTargetPlaylists, t],
  );

  const renderScanStatusPill = (scanStatus: DeadTrackScanRecord['status']) => {
    if (scanStatus === 'SUCCESS') return <Pill tone="success">{t('common.success')}</Pill>;
    if (scanStatus === 'PARTIAL') return <Pill tone="warning">{t('deadTracks.partial')}</Pill>;
    return <Pill tone="error">{t('common.failed')}</Pill>;
  };

  const hasNeverScanned = !loading && !status?.lastScan && findings.length === 0;
  const isScanning = scanningAll || Boolean(status?.running);
  const repairedTotal = summary.replaced + summary.recovered;
  const openRatioPct =
    summary.total > 0
      ? Math.max(summary.open > 0 ? 8 : 0, Math.round((summary.open / summary.total) * 100))
      : 0;
  const repairedRatioPct =
    summary.total > 0 ? Math.round((repairedTotal / summary.total) * 100) : 0;
  const historyCount = status?.history?.length ?? 0;

  const handleAuditPreview = useCallback(
    async (tr: LibraryTrackDto) => {
      if (auditPreviewKey === tr.cacheKey && playingPreviewUrl) {
        stopPreviewAudio();
        setAuditPreviewKey(null);
        return;
      }
      if (tr.previewUrl) {
        setAuditPreviewKey(tr.cacheKey);
        togglePreviewAudio(tr.previewUrl);
        return;
      }
      setAuditPreviewLoadingKey(tr.cacheKey);
      try {
        const res = await api.getLibraryPreview({
          title: tr.title,
          artist: tr.artists[0],
          isrc: tr.isrc,
          cacheKey: tr.cacheKey,
        });
        if (res.previewUrl) {
          setAuditPreviewKey(tr.cacheKey);
          togglePreviewAudio(res.previewUrl);
        } else {
          onNotify(t('library.no30sAudioPreview'), true);
        }
      } catch (err) {
        onNotify(err instanceof Error ? err.message : String(err), true);
      } finally {
        setAuditPreviewLoadingKey(null);
      }
    },
    [auditPreviewKey, playingPreviewUrl, stopPreviewAudio, togglePreviewAudio, onNotify, t],
  );

  const findingsTabBadge =
    summary.open > 0 ? (
      <span
        className={cn(
          'inline-flex items-center justify-center min-w-[18px] h-[18px] px-1.5 rounded-full text-[11px] font-mono font-semibold tabular-nums leading-none transition-colors',
          activeTab === 'findings'
            ? 'bg-[#d85a2b] text-white'
            : 'bg-[#d85a2b]/12 text-[#b9481d] dark:bg-[#d85a2b]/20 dark:text-[#f09a75]',
        )}
      >
        {summary.open}
      </span>
    ) : summary.total > 0 ? (
      summary.total
    ) : undefined;

  return (
    <div className="space-y-5 animate-ts-page">
      <PageHeader
        title={t('deadTracks.deadGrayedOutTrack')}
        description={t('deadTracks.periodicallyScanPlaylistsFor')}
        actions={
          activeTab !== 'findings' ? (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => openScheduleModal('settings')}
            >
              <CalendarClock className="size-3.5" aria-hidden="true" />
              {t('deadTracks.scheduleSettingsBtn')}
            </Button>
          ) : undefined
        }
      />

      {/* Primary Sub-Section Segmented Bar */}
      <PageTabs<MonitorTab>
        value={activeTab}
        onChange={setActiveTab}
        ariaLabel={t('deadTracks.deadTrackMonitorViews')}
        options={[
          {
            value: 'findings',
            label: t('deadTracks.deadTracks'),
            icon: ShieldAlert,
            badge: findingsTabBadge,
          },
          {
            value: 'polish',
            label: t('deadTracks.tabCleanup'),
            icon: ArrowUpDown,
          },
          {
            value: 'upgrade',
            label: t('playlistPolish.tabUpgrade'),
            icon: Sparkles,
          },
          {
            value: 'purifier',
            label: t('deadTracks.tabPurifier'),
            icon: Layers,
          },
        ]}
        right={
          activeTab === 'polish' ? (
            <SegmentedControl<'library' | 'single'>
              value={cleanupMode}
              onChange={setCleanupMode}
              options={[
                { value: 'library', label: t('deadTracks.cleanupModeLibrary') },
                { value: 'single', label: t('deadTracks.cleanupModeSingle') },
              ]}
            />
          ) : undefined
        }
      />

      {loadError && (
        <AlertBanner
          tone="error"
          title={t('deadTracks.failedToLoadDead')}
          description={loadError}
          action={
            <Button
              variant="secondary"
              size="xs"
              onClick={() => void loadAll({ syncForm: false }).catch(() => {})}
            >
              {t('common.retry')}
            </Button>
          }
        />
      )}

      {/* Sub-tab: Dedupe & Sort (100% compatible child panel props) */}
      {activeTab === 'polish' && (
        <div className="animate-ts-page">
          {cleanupMode === 'library' ? (
            <LibraryAuditPanel
              accounts={accounts}
              rules={rules}
              filtersMeta={libraryFiltersMeta}
              activePreviewKey={playingPreviewUrl ? auditPreviewKey : null}
              previewLoadingKey={auditPreviewLoadingKey}
              isPlaying={Boolean(playingPreviewUrl)}
              onPlayPreview={(tr) => void handleAuditPreview(tr)}
              onNotify={onNotify}
              onLibraryChanged={onRefreshGlobal}
            />
          ) : (
            <PlaylistPolishPanel mode="polish" accounts={accounts} onNotify={onNotify} />
          )}
        </div>
      )}

      {/* Sub-tab: Version Upgrade (100% compatible child panel props) */}
      {activeTab === 'upgrade' && (
        <PlaylistPolishPanel mode="upgrade" accounts={accounts} onNotify={onNotify} />
      )}

      {/* Sub-tab: AI Music Purifier (100% compatible child panel props) */}
      {activeTab === 'purifier' && (
        <MusicPurifierPanel
          accounts={accounts}
          onNotify={onNotify}
          onRefreshGlobal={onRefreshGlobal}
          onNavigateAccounts={onNavigateAccounts}
        />
      )}

      {/* Sub-tab 1: Record Clinic & Dead Tracks Monitor */}
      {activeTab === 'findings' && (
        <div className="space-y-4 animate-ts-page">
          {/* 1. Architectural 4-Metric Health Baseline Strip (Strict 3-Row Baseline) */}
          <section className="rounded-2xl bg-white dark:bg-zinc-900 border border-stone-200/90 dark:border-zinc-800 shadow-[0_2px_12px_rgba(28,25,23,0.03)] grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 overflow-hidden">
            {/* Metric 1: Open Issues */}
            <button
              type="button"
              onClick={() => setStatusFilter('OPEN')}
              className="relative p-5 text-left border-b sm:border-r xl:border-b-0 border-stone-100 dark:border-zinc-800 flex flex-col justify-between gap-2 hover:bg-stone-50/70 dark:hover:bg-zinc-800/30 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#d85a2b]/35"
            >
              <div className="text-[11.5px] font-medium text-stone-400 dark:text-zinc-500 truncate">
                {t('deadTracks.openIssues')}
              </div>
              <div
                className={cn(
                  'text-[28px] font-bold font-mono tabular-nums tracking-tight leading-none',
                  summary.open > 0
                    ? 'text-[#d85a2b] dark:text-[#ee8358]'
                    : 'text-stone-900 dark:text-zinc-100',
                )}
              >
                {summary.open.toLocaleString()}
              </div>
              <div className="text-[11.5px] text-stone-500 dark:text-zinc-400 truncate">
                {summary.open > 0
                  ? t('deadTracks.findPlayableReplacementsSoon')
                  : status?.lastScan
                    ? t('deadTracks.lastScan', {
                        lastScanFinishedAt: formatShortDateTime(status.lastScan.finishedAt),
                      })
                    : t('deadTracks.neverScanned')}
              </div>
              <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[2px] bg-stone-100 dark:bg-zinc-800">
                <div
                  className={cn(
                    'h-full transition-all duration-500',
                    summary.open > 0
                      ? 'bg-[#d85a2b]'
                      : status?.lastScan
                        ? 'bg-[#26664c] dark:bg-emerald-500'
                        : 'bg-transparent',
                  )}
                  style={{
                    width:
                      summary.open > 0
                        ? `${openRatioPct}%`
                        : status?.lastScan
                          ? '100%'
                          : '0%',
                  }}
                />
              </div>
            </button>

            {/* Metric 2: Repaired & Restored */}
            <button
              type="button"
              onClick={() => setStatusFilter(summary.replaced > 0 ? 'REPLACED' : 'RECOVERED')}
              className="relative p-5 text-left border-b xl:border-b-0 xl:border-r border-stone-100 dark:border-zinc-800 flex flex-col justify-between gap-2 hover:bg-stone-50/70 dark:hover:bg-zinc-800/30 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#d85a2b]/35"
            >
              <div className="text-[11.5px] font-medium text-stone-400 dark:text-zinc-500 truncate">
                {t('deadTracks.metricRepaired')}
              </div>
              <div
                className={cn(
                  'text-[28px] font-bold font-mono tabular-nums tracking-tight leading-none',
                  repairedTotal > 0
                    ? 'text-[#26664c] dark:text-emerald-400'
                    : 'text-stone-900 dark:text-zinc-100',
                )}
              >
                {repairedTotal.toLocaleString()}
              </div>
              <div className="text-[11.5px] font-mono text-stone-500 dark:text-zinc-400 truncate">
                {t('deadTracks.metricRepairedMeta', {
                  replaced: summary.replaced,
                  recovered: summary.recovered,
                  ignored: summary.ignored,
                })}
              </div>
              <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[2px] bg-stone-100 dark:bg-zinc-800">
                <div
                  className="h-full bg-[#26664c] dark:bg-emerald-500 transition-all duration-500"
                  style={{ width: `${repairedRatioPct}%` }}
                />
              </div>
            </button>

            {/* Metric 3: Last Scan Coverage */}
            <button
              type="button"
              onClick={() => openScheduleModal('history')}
              className="relative p-5 text-left border-b sm:border-b-0 sm:border-r border-stone-100 dark:border-zinc-800 flex flex-col justify-between gap-2 hover:bg-stone-50/70 dark:hover:bg-zinc-800/30 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#d85a2b]/35"
            >
              <div className="text-[11.5px] font-medium text-stone-400 dark:text-zinc-500 truncate">
                {t('deadTracks.metricScanCoverage')}
              </div>
              <div className="text-[28px] font-bold font-mono tabular-nums tracking-tight text-stone-900 dark:text-zinc-100 leading-none">
                {status?.lastScan ? status.lastScan.tracksScanned.toLocaleString() : '—'}
              </div>
              <div className="text-[11.5px] text-stone-500 dark:text-zinc-400 truncate">
                {status?.lastScan
                  ? t('deadTracks.metricCoverageMeta', {
                      playlists: status.lastScan.playlistsScanned,
                      accounts: accounts.length,
                    })
                  : t('deadTracks.neverScanned')}
              </div>
              <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[2px] bg-stone-100 dark:bg-zinc-800">
                <div
                  className={cn(
                    'h-full transition-all duration-500',
                    status?.lastScan?.status === 'FAILED'
                      ? 'bg-[#d85a2b]'
                      : status?.lastScan?.status === 'PARTIAL'
                        ? 'bg-[#c2842a]'
                        : status?.lastScan
                          ? 'bg-stone-900 dark:bg-zinc-200'
                          : 'bg-transparent',
                  )}
                  style={{ width: status?.lastScan ? '100%' : '0%' }}
                />
              </div>
            </button>

            {/* Metric 4: Scheduled Audit Status */}
            <button
              type="button"
              onClick={() => openScheduleModal('settings')}
              className="relative p-5 text-left flex flex-col justify-between gap-2 hover:bg-stone-50/70 dark:hover:bg-zinc-800/30 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#d85a2b]/35"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11.5px] font-medium text-stone-400 dark:text-zinc-500 truncate">
                  {t('deadTracks.consoleAutoScan')}
                </span>
                <span
                  className={cn(
                    'text-[11px] font-medium shrink-0',
                    status?.settings.enabled
                      ? 'text-[#26664c] dark:text-emerald-400'
                      : 'text-stone-400 dark:text-zinc-500',
                  )}
                >
                  {status?.settings.enabled ? t('common.enabled') : t('common.disabled')}
                </span>
              </div>
              <div
                className={cn(
                  'text-[28px] font-bold font-mono tabular-nums tracking-tight leading-none',
                  status?.settings.enabled
                    ? 'text-stone-900 dark:text-zinc-100'
                    : 'text-stone-300 dark:text-zinc-600',
                )}
              >
                {status?.settings.enabled ? status.settings.timeOfDay : 'OFF'}
              </div>
              <div className="text-[11.5px] font-mono text-stone-500 dark:text-zinc-400 truncate">
                {status?.settings.enabled
                  ? status.nextRunAt
                    ? t('common.enabledNext', {
                        statusNextRunAt: formatShortDateTime(status.nextRunAt),
                      })
                    : status.settings.frequency === 'daily'
                      ? t('deadTracks.daily')
                      : t('deadTracks.weekly')
                  : t('deadTracks.scheduleConfigureHint')}
              </div>
              <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[2px] bg-stone-100 dark:bg-zinc-800">
                <div
                  className="h-full bg-[#26664c] dark:bg-emerald-500 transition-all duration-500"
                  style={{ width: status?.settings.enabled ? '100%' : '0%' }}
                />
              </div>
            </button>
          </section>

          {/* 2. Compact Inspection Task Console */}
          <section className="rounded-2xl bg-white dark:bg-zinc-900 border border-stone-200/90 dark:border-zinc-800 shadow-[0_2px_12px_rgba(28,25,23,0.03)] overflow-hidden">
            {/* Band A: Task Execution & Schedule Control Strip */}
            <div className="px-4 py-3 sm:px-5 bg-stone-50/70 dark:bg-zinc-950/50 border-b border-stone-200/75 dark:border-zinc-800 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              {/* Left: Last scan status + history entry */}
              <div className="flex items-center gap-2.5 flex-wrap min-w-0 text-xs">
                {isScanning ? (
                  <span className="inline-flex items-center gap-2 font-medium text-[#b9481d] dark:text-[#ee8358]">
                    <Loader2 className="size-3.5 animate-spin shrink-0" aria-hidden="true" />
                    <span>{t('deadTracks.scanning')}</span>
                  </span>
                ) : status?.lastScan ? (
                  <>
                    {renderScanStatusPill(status.lastScan.status)}
                    <span className="font-mono text-[11.5px] text-stone-600 dark:text-zinc-300 tabular-nums">
                      {t('deadTracks.lastScan', {
                        lastScanFinishedAt: formatShortDateTime(status.lastScan.finishedAt),
                      })}
                    </span>
                    <button
                      type="button"
                      onClick={() => openScheduleModal('history')}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11.5px] font-medium text-stone-500 dark:text-zinc-400 hover:text-stone-900 dark:hover:text-zinc-100 hover:bg-stone-200/60 dark:hover:bg-zinc-800 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d85a2b]/30"
                    >
                      <History className="size-3 shrink-0" aria-hidden="true" />
                      <span>{t('deadTracks.recentScanHistory')}</span>
                      {historyCount > 0 && (
                        <span className="font-mono text-[10.5px] text-stone-400 dark:text-zinc-500">
                          ({historyCount})
                        </span>
                      )}
                    </button>
                  </>
                ) : (
                  <span className="inline-flex items-center gap-1.5 text-stone-500 dark:text-zinc-400">
                    <Clock className="size-3.5 text-stone-400 dark:text-zinc-500 shrink-0" aria-hidden="true" />
                    <span>{t('deadTracks.neverScanned')}</span>
                  </span>
                )}
              </div>

              {/* Right: Schedule Toggle + Config Entry + Targeted Scan + One-Click Scan */}
              <div className="flex items-center gap-2 flex-wrap shrink-0">
                <div className="inline-flex items-center gap-2 h-8 pl-2.5 pr-1 rounded-lg bg-white dark:bg-zinc-900 border border-stone-200/90 dark:border-zinc-700/80 shadow-2xs">
                  <Switch
                    checked={Boolean(status?.settings.enabled)}
                    onChange={(next) => void handleQuickToggleSchedule(next)}
                    disabled={togglingQuickSchedule || loading}
                    ariaLabel={t('deadTracks.enableScheduledScans')}
                  />
                  <button
                    type="button"
                    onClick={() => openScheduleModal('settings')}
                    className="inline-flex items-center gap-1.5 h-6 px-2 rounded-md text-xs font-medium text-stone-700 dark:text-zinc-200 hover:bg-stone-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d85a2b]/30"
                  >
                    <CalendarClock className="size-3.5 text-stone-500 dark:text-zinc-400" aria-hidden="true" />
                    <span>{t('deadTracks.scheduleSettingsBtn')}</span>
                  </button>
                </div>

                <Button
                  variant="secondary"
                  size="sm"
                  disabled={accounts.length === 0 || isScanning}
                  onClick={openTargetScanModal}
                >
                  <FolderSearch className="size-3.5" aria-hidden="true" />
                  {t('deadTracks.scanSinglePlaylist')}
                </Button>

                <Button
                  variant="primary"
                  size="sm"
                  loading={isScanning}
                  disabled={accounts.length === 0}
                  onClick={() => void handleRunScanNow()}
                >
                  {!isScanning && <Radar className="size-3.5" aria-hidden="true" />}
                  {isScanning ? t('deadTracks.scanning') : t('deadTracks.scanNow')}
                </Button>
              </div>
            </div>

            {/* Band B: Status Filter, Search & Smart Platform Filter Bar */}
            <div className="px-4 py-3 sm:px-5 space-y-2.5">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
                {/* Status Filter Segmented Track */}
                <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl bg-stone-100/85 dark:bg-zinc-950/75 border border-stone-200/75 dark:border-zinc-800 max-w-full">
                  {STATUS_FILTERS.map((sf) => {
                    const active = statusFilter === sf.value;
                    const count = statusCounts[sf.value];
                    const isAlertOpen = sf.value === 'OPEN' && count > 0;
                    return (
                      <button
                        key={sf.value}
                        type="button"
                        onClick={() => setStatusFilter(sf.value)}
                        className={cn(
                          'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d85a2b]/30',
                          active
                            ? 'bg-white dark:bg-zinc-800 text-stone-900 dark:text-zinc-100 shadow-2xs ring-1 ring-stone-200/85 dark:ring-zinc-700'
                            : 'text-stone-600 dark:text-zinc-400 hover:text-stone-900 dark:hover:text-zinc-200 hover:bg-white/60 dark:hover:bg-zinc-800/50',
                        )}
                      >
                        <span>{t(sf.key)}</span>
                        <span
                          className={cn(
                            'text-[10.5px] font-mono tabular-nums leading-none',
                            active
                              ? isAlertOpen
                                ? 'text-[#d85a2b] dark:text-[#ee8358] font-semibold'
                                : 'text-stone-500 dark:text-zinc-400'
                              : isAlertOpen
                                ? 'text-[#d85a2b] dark:text-[#ee8358]'
                                : 'text-stone-400 dark:text-zinc-500',
                          )}
                        >
                          {count}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {/* Search Input */}
                <div className="relative w-full lg:w-72 shrink-0">
                  <Search
                    className="size-3.5 text-stone-400 dark:text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <Input
                    size="sm"
                    value={searchText}
                    onChange={(e) => setSearchText(e.target.value)}
                    placeholder={t('deadTracks.searchTitleArtistAlbum')}
                    className={cn('pl-8', searchText && 'pr-7')}
                  />
                  {searchText && (
                    <button
                      type="button"
                      onClick={() => setSearchText('')}
                      aria-label={t('common.clear')}
                      className="absolute right-2 top-1/2 -translate-y-1/2 size-4 rounded grid place-items-center text-stone-400 hover:text-stone-700 dark:text-zinc-500 dark:hover:text-zinc-200 cursor-pointer"
                    >
                      <X className="size-3" />
                    </button>
                  )}
                </div>
              </div>

              {/* Relevant Platform Filter Strip */}
              {visiblePlatforms.length > 0 && (
                <div className="flex items-center gap-1.5 flex-wrap pt-2.5 border-t border-stone-100 dark:border-zinc-800/80">
                  <button
                    type="button"
                    onClick={() => setPlatformFilter('ALL')}
                    className={cn(
                      'inline-flex items-center gap-1.5 h-7 px-2.5 rounded-lg text-xs font-medium border cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d85a2b]/30',
                      platformFilter === 'ALL'
                        ? 'border-stone-900 dark:border-zinc-100 bg-stone-900 dark:bg-zinc-100 text-white dark:text-zinc-900'
                        : 'border-stone-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-stone-600 dark:text-zinc-400 hover:border-stone-300 dark:hover:border-zinc-700 hover:text-stone-900 dark:hover:text-zinc-200',
                    )}
                  >
                    {t('common.allPlatforms')}
                  </button>
                  {visiblePlatforms.map((p) => {
                    const active = platformFilter === p;
                    const openCount = summary.byPlatform?.[p] ?? 0;
                    return (
                      <button
                        key={p}
                        type="button"
                        onClick={() => setPlatformFilter(p)}
                        className={cn(
                          'inline-flex items-center gap-1.5 h-7 px-2.5 rounded-lg text-xs font-medium border cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d85a2b]/30',
                          active
                            ? 'border-stone-900 dark:border-zinc-100 bg-stone-900 dark:bg-zinc-100 text-white dark:text-zinc-900'
                            : 'border-stone-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-stone-600 dark:text-zinc-400 hover:border-stone-300 dark:hover:border-zinc-700 hover:text-stone-900 dark:hover:text-zinc-200',
                        )}
                      >
                        <PlatformLogo platform={p} className="size-3.5 shrink-0" />
                        <span>{getPlatformLabel(p, isEn)}</span>
                        {openCount > 0 && (
                          <span
                            className={cn(
                              'text-[10.5px] font-mono tabular-nums px-1 rounded leading-tight',
                              active
                                ? 'bg-[#d85a2b] text-white'
                                : 'bg-[#d85a2b]/12 text-[#b9481d] dark:bg-[#d85a2b]/20 dark:text-[#f09a75]',
                            )}
                          >
                            {openCount}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Batch Selection & Bulk Action Strip */}
              {filteredFindings.length > 0 && (
                <div className="pt-2.5 border-t border-stone-100 dark:border-zinc-800/80 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <div className="inline-flex items-center gap-2">
                      <ClinicCheckbox
                        checked={allFilteredSelected}
                        indeterminate={someFilteredSelected}
                        disabled={batchBusy}
                        onChange={toggleSelectAllFiltered}
                        ariaLabel={t('deadTracks.selectAllInList', {
                          filteredFindingsLength: filteredFindings.length,
                        })}
                      />
                      <button
                        type="button"
                        disabled={batchBusy}
                        onClick={toggleSelectAllFiltered}
                        className="text-xs font-medium text-stone-700 dark:text-zinc-300 cursor-pointer select-none"
                      >
                        {t('deadTracks.selectAllInList', {
                          filteredFindingsLength: filteredFindings.length,
                        })}
                      </button>
                    </div>
                    {selectedInFiltered.length > 0 && (
                      <button
                        type="button"
                        disabled={batchBusy}
                        onClick={() => setSelectedIds([])}
                        className="text-xs text-stone-400 dark:text-zinc-500 hover:text-stone-700 dark:hover:text-zinc-300 cursor-pointer"
                      >
                        {t('common.clearSelection')}
                      </button>
                    )}
                  </div>

                  {selectedInFiltered.length > 0 && (
                    <div className="flex items-center gap-2 flex-wrap">
                      <Pill tone="neutral" mono>
                        {t('common.selected', {
                          selectedInFilteredLength: selectedInFiltered.length,
                        })}
                      </Pill>
                      {selectedOpenIds.length > 0 && (
                        <Button
                          variant="danger-soft"
                          size="xs"
                          loading={batchBusy}
                          onClick={() => void handleBatchStatus(selectedOpenIds, 'IGNORED')}
                        >
                          {!batchBusy && <EyeOff className="size-3.5" aria-hidden="true" />}
                          {t('deadTracks.ignoreSelected', {
                            selectedOpenIdsLength: selectedOpenIds.length,
                          })}
                        </Button>
                      )}
                      {selectedIgnoredIds.length > 0 && (
                        <Button
                          variant="secondary"
                          size="xs"
                          loading={batchBusy}
                          onClick={() => void handleBatchStatus(selectedIgnoredIds, 'OPEN')}
                        >
                          {!batchBusy && <RotateCcw className="size-3.5" aria-hidden="true" />}
                          {t('deadTracks.reopenSelected', {
                            selectedIgnoredIdsLength: selectedIgnoredIds.length,
                          })}
                        </Button>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          </section>

          {/* 3. Record Clinic Diagnosis Ledger */}
          {loading ? (
            <FindingsSkeleton />
          ) : hasNeverScanned ? (
            <EmptyState
              illustration={<RadarScanEmblem />}
              title={t('deadTracks.noLibraryScansYet')}
              description={t('deadTracks.scanYourPlaylistsTo')}
              action={
                <Button
                  variant="primary"
                  size="md"
                  loading={isScanning}
                  disabled={accounts.length === 0}
                  onClick={() => void handleRunScanNow()}
                >
                  {!isScanning && <Radar className="size-4" aria-hidden="true" />}
                  {t('deadTracks.runFirstScan')}
                </Button>
              }
            />
          ) : filteredFindings.length === 0 ? (
            <EmptyState
              compact={findings.length > 0}
              illustration={
                findings.length === 0 ? (
                  <HealthyLibraryEmblem />
                ) : (
                  <SearchEmptyEmblem className="size-12" />
                )
              }
              title={
                findings.length === 0
                  ? t('deadTracks.libraryIsHealthyNo')
                  : statusFilter === 'OPEN' && platformFilter === 'ALL' && !queryLower
                    ? t('deadTracks.noOpenDeadTracks')
                    : t('deadTracks.noDeadTracksMatch')
              }
              description={
                findings.length === 0
                  ? t('deadTracks.allTracksInScanned')
                  : t('deadTracks.switchStatusOrPlatform')
              }
              action={
                findings.length > 0 ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setStatusFilter('ALL');
                      setPlatformFilter('ALL');
                      setSearchText('');
                    }}
                  >
                    {t('deadTracks.viewAllRecords')}
                  </Button>
                ) : (
                  <Button
                    variant="secondary"
                    size="sm"
                    loading={isScanning}
                    disabled={accounts.length === 0}
                    onClick={() => void handleRunScanNow()}
                  >
                    {!isScanning && <RefreshCw className="size-3.5" aria-hidden="true" />}
                    {t('deadTracks.scanAgain')}
                  </Button>
                )
              }
            />
          ) : (
            <section className="rounded-2xl bg-white dark:bg-zinc-900 border border-stone-200/90 dark:border-zinc-800 shadow-[0_2px_12px_rgba(28,25,23,0.03)] divide-y divide-stone-100 dark:divide-zinc-800/80 overflow-hidden">
              {filteredFindings.map((finding) => {
                const reasonEntry = REASON_META[finding.reason];
                const reasonLabel = reasonEntry ? t(reasonEntry.key) : finding.reason;
                const reasonSeverity = reasonEntry?.severity ?? 'caution';
                const statusEntry = STATUS_META[finding.status];
                const statusMeta = statusEntry
                  ? { label: t(statusEntry.key), tone: statusEntry.tone }
                  : { label: finding.status, tone: 'neutral' as SemanticTone };
                const isSelected = selectedSet.has(finding.id);
                const isBusy = busyFindingId === finding.id || batchBusy;
                const isOpen = finding.status === 'OPEN';
                const isRepaired =
                  finding.status === 'REPLACED' || finding.status === 'RECOVERED';

                return (
                  <article
                    key={finding.id}
                    className={cn(
                      'group/row relative px-4 py-4 sm:px-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 transition-colors',
                      isSelected
                        ? 'bg-stone-100/70 dark:bg-zinc-800/40'
                        : 'hover:bg-stone-50/75 dark:hover:bg-zinc-800/25',
                    )}
                  >
                    {/* Left status edge hairline */}
                    <span
                      aria-hidden="true"
                      className={cn(
                        'absolute left-0 top-3 bottom-3 w-[2.5px] rounded-r-full transition-opacity',
                        isOpen
                          ? 'bg-[#d85a2b]/80'
                          : isRepaired
                            ? 'bg-[#26664c]/75 dark:bg-emerald-500/75'
                            : 'bg-stone-300 dark:bg-zinc-700 opacity-60',
                      )}
                    />

                    {/* Left + Center: Checkbox + Sleeve Cover + Diagnosis Metadata */}
                    <div className="flex items-start gap-3.5 min-w-0 flex-1 pl-1">
                      <ClinicCheckbox
                        checked={isSelected}
                        disabled={batchBusy}
                        onChange={() => toggleSelectOne(finding.id)}
                        ariaLabel={t('common.select', { trackTitle: finding.track.title })}
                        className="mt-4"
                      />

                      <ClinicCover
                        coverUrl={finding.track.coverUrl}
                        title={finding.track.title}
                        status={finding.status}
                      />

                      <div className="min-w-0 flex-1 space-y-1.5">
                        {/* Line 1: Track Title + Reason Stamp + Status + Duration */}
                        <div className="flex items-center gap-2 flex-wrap">
                          <span
                            className={cn(
                              'text-[14px] font-semibold tracking-tight break-words leading-snug',
                              finding.status === 'IGNORED'
                                ? 'text-stone-500 dark:text-zinc-400 line-through decoration-stone-300 dark:decoration-zinc-600'
                                : 'text-stone-900 dark:text-zinc-100',
                            )}
                          >
                            {finding.track.title}
                          </span>

                          {/* Warm restrained diagnosis reason pill */}
                          <span
                            className={cn(
                              'inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium border whitespace-nowrap shrink-0',
                              reasonSeverity === 'critical'
                                ? 'bg-[#d85a2b]/[0.08] text-[#b9481d] border-[#d85a2b]/20 dark:bg-[#d85a2b]/15 dark:text-[#f09a75] dark:border-[#d85a2b]/30'
                                : 'bg-[#c2842a]/[0.09] text-[#96631a] border-[#c2842a]/25 dark:bg-[#c2842a]/15 dark:text-[#e6b35a] dark:border-[#c2842a]/30',
                            )}
                          >
                            {reasonLabel}
                          </span>

                          {(statusFilter === 'ALL' || !isOpen) && (
                            <Pill tone={statusMeta.tone}>{statusMeta.label}</Pill>
                          )}

                          {finding.track.durationMs ? (
                            <span className="text-[11.5px] font-mono tabular-nums text-stone-400 dark:text-zinc-500">
                              {formatDuration(finding.track.durationMs)}
                            </span>
                          ) : null}

                          <TrackOpenLinks track={finding.track} compact />
                        </div>

                        {/* Line 2: Artists & Album */}
                        <div className="text-xs text-stone-600 dark:text-zinc-300 truncate">
                          <span>{finding.track.artists.join(' / ') || t('common.unknownArtist')}</span>
                          {finding.track.album ? (
                            <span className="text-stone-400 dark:text-zinc-500">
                              {' · '}
                              {finding.track.album}
                            </span>
                          ) : null}
                        </div>

                        {/* Line 3: Platform + Playlist + Account + Detection Timestamp */}
                        <div className="flex items-center gap-2 flex-wrap text-xs text-stone-500 dark:text-zinc-400">
                          <PlatformBadge platform={finding.platform} />
                          <span className="inline-flex items-center gap-1 min-w-0 truncate max-w-[260px]">
                            <ListMusic
                              className="size-3 shrink-0 text-stone-400 dark:text-zinc-500"
                              aria-hidden="true"
                            />
                            <span className="truncate font-medium text-stone-700 dark:text-zinc-300">
                              {finding.playlistName}
                            </span>
                          </span>
                          <span className="text-stone-300 dark:text-zinc-700">·</span>
                          <span className="truncate max-w-[160px]">{finding.accountName}</span>
                          <span className="text-stone-300 dark:text-zinc-700">·</span>
                          <span className="font-mono text-[11px] tabular-nums text-stone-400 dark:text-zinc-500">
                            {t('deadTracks.detected', {
                              findingLastDetectedAt: formatShortDateTime(finding.lastDetectedAt),
                            })}
                          </span>
                        </div>

                        {/* Diagnostic Detail */}
                        {finding.detail && (
                          <p className="text-[11.5px] text-stone-400 dark:text-zinc-500 leading-relaxed">
                            {t('deadTracks.details')}
                            {localizeDeadDetail(finding.detail, isEn)}
                          </p>
                        )}

                        {/* Replacement Stamp */}
                        {finding.status === 'REPLACED' && finding.replacementTrack && (
                          <div className="mt-2 inline-flex items-center gap-2 flex-wrap rounded-xl bg-[#26664c]/[0.06] dark:bg-emerald-950/30 border border-[#26664c]/20 dark:border-emerald-900/55 px-3 py-1.5 text-xs">
                            <CheckCircle2
                              className="size-3.5 text-[#26664c] dark:text-emerald-400 shrink-0"
                              aria-hidden="true"
                            />
                            <span className="font-medium text-[#26664c] dark:text-emerald-300">
                              {t('deadTracks.replacedWith')}
                            </span>
                            <span className="text-stone-900 dark:text-zinc-100 font-medium">
                              {finding.replacementTrack.title}
                            </span>
                            <span className="text-stone-500 dark:text-zinc-400">
                              ({finding.replacementTrack.artists.join(' / ')})
                            </span>
                            <ArrowRight
                              className="size-3 text-stone-400 shrink-0"
                              aria-hidden="true"
                            />
                            <PlatformBadge platform={finding.replacementTrack.platform} />
                            {finding.replacementPlaylistName && (
                              <span className="text-stone-600 dark:text-zinc-300">
                                {finding.replacementPlaylistName}
                              </span>
                            )}
                            {finding.resolvedAt && (
                              <span className="font-mono text-[11px] tabular-nums text-stone-400 dark:text-zinc-500">
                                · {formatShortDateTime(finding.resolvedAt)}
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Right: Focused Action Cluster */}
                    <div className="flex items-center gap-2 shrink-0 pl-8 lg:pl-0 flex-wrap">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => openReplaceModal(finding)}
                        className={cn(
                          'inline-flex items-center justify-center gap-1.5 h-8 px-3 rounded-lg text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap',
                          'disabled:opacity-50 disabled:cursor-not-allowed',
                          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d85a2b]/35',
                          isOpen
                            ? 'bg-[#d85a2b]/[0.09] text-[#b9481d] border-[#d85a2b]/25 hover:bg-[#d85a2b] hover:text-white hover:border-[#d85a2b] dark:bg-[#d85a2b]/15 dark:text-[#f09a75] dark:border-[#d85a2b]/30 dark:hover:bg-[#d85a2b] dark:hover:text-white'
                            : 'bg-white dark:bg-zinc-900 text-stone-700 dark:text-zinc-200 border-stone-200/90 dark:border-zinc-700 hover:bg-stone-50 dark:hover:bg-zinc-800',
                        )}
                      >
                        <Search className="size-3.5" aria-hidden="true" />
                        {t('deadTracks.findAlternatives')}
                      </button>

                      {finding.status === 'OPEN' && (
                        <Button
                          variant="secondary"
                          size="sm"
                          disabled={isBusy}
                          onClick={() => void handleToggleStatus(finding, 'IGNORED')}
                        >
                          <EyeOff className="size-3.5" aria-hidden="true" />
                          {t('deadTracks.ignore')}
                        </Button>
                      )}

                      {finding.status === 'IGNORED' && (
                        <Button
                          variant="secondary"
                          size="sm"
                          disabled={isBusy}
                          onClick={() => void handleToggleStatus(finding, 'OPEN')}
                        >
                          <RotateCcw className="size-3.5" aria-hidden="true" />
                          {t('deadTracks.reopen')}
                        </Button>
                      )}

                      <Button
                        variant="ghost"
                        size="sm"
                        iconOnly
                        disabled={isBusy}
                        onClick={() => void handleDeleteFinding(finding)}
                        title={t('deadTracks.deleteRecord')}
                        aria-label={t('deadTracks.deleteRecord')}
                        className="text-stone-400 dark:text-zinc-500 hover:text-[#b9481d] dark:hover:text-[#f09a75] hover:bg-[#d85a2b]/10 dark:hover:bg-[#d85a2b]/15"
                      >
                        <Trash2 className="size-3.5" aria-hidden="true" />
                      </Button>
                    </div>
                  </article>
                );
              })}
            </section>
          )}
        </div>
      )}

      {/* Schedule Settings & Scan History Modal */}
      <Modal
        open={scheduleModalOpen}
        onClose={() => setScheduleModalOpen(false)}
        title={t('deadTracks.scheduleHistory')}
        description={t('deadTracks.automaticallyCheckTrackAvailability')}
        size="lg"
      >
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <SegmentedControl<ScheduleModalTab>
              value={scheduleModalTab}
              onChange={setScheduleModalTab}
              options={[
                { value: 'settings', label: t('deadTracks.scheduledScanSettings') },
                {
                  value: 'history',
                  label:
                    historyCount > 0
                      ? `${t('deadTracks.recentScanHistory')} (${historyCount})`
                      : t('deadTracks.recentScanHistory'),
                },
              ]}
            />
            {status?.settings.enabled ? (
              <Pill tone="success" mono>
                <CalendarClock className="size-3" aria-hidden="true" />
                {status.nextRunAt
                  ? t('common.enabledNext', {
                      statusNextRunAt: formatShortDateTime(status.nextRunAt),
                    })
                  : t('common.enabled')}
              </Pill>
            ) : (
              <Pill tone="neutral">{t('common.disabled')}</Pill>
            )}
          </div>

          {scheduleModalTab === 'settings' ? (
            <form onSubmit={handleSaveSettings} className="space-y-5">
              {/* Primary Toggles */}
              <div className="rounded-2xl border border-stone-200/90 dark:border-zinc-800 bg-stone-50/75 dark:bg-zinc-950/50 p-4 space-y-4">
                <ToggleRow
                  checked={settingsForm.enabled}
                  onChange={(enabled) => updateSettings({ enabled })}
                  label={t('deadTracks.enableScheduledScans')}
                  description={t('deadTracks.automaticallyCheckPlaylistsIn')}
                />

                <div className="pt-3 border-t border-stone-200/75 dark:border-zinc-800">
                  <ToggleRow
                    checked={settingsForm.notifyOnNewDeadTracks}
                    onChange={(notifyOnNewDeadTracks) =>
                      updateSettings({ notifyOnNewDeadTracks })
                    }
                    label={t('deadTracks.notifyOnNewDead')}
                    description={t('deadTracks.usesEnabledChannelsIn')}
                  />
                </div>
              </div>

              {/* Scheduled Audit Modules */}
              <section className="space-y-2.5">
                <div className="flex items-center gap-2 text-xs font-semibold tracking-wide text-stone-700 dark:text-zinc-300">
                  <ShieldAlert className="size-3.5 text-[#d85a2b] dark:text-[#ee8358]" aria-hidden="true" />
                  {t('deadTracks.auditModulesTitle')}
                </div>
                <div className="rounded-2xl border border-stone-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4 space-y-3.5">
                  <ToggleRow
                    checked={settingsForm.enableDeadTrackScan !== false}
                    onChange={(enableDeadTrackScan) =>
                      updateSettings({ enableDeadTrackScan })
                    }
                    label={t('deadTracks.moduleDeadTrackLabel')}
                    description={t('deadTracks.moduleDeadTrackDesc')}
                  />
                  <div className="pt-3 border-t border-stone-100 dark:border-zinc-800">
                    <ToggleRow
                      checked={Boolean(settingsForm.enableDuplicateScan)}
                      onChange={(enableDuplicateScan) =>
                        updateSettings({ enableDuplicateScan })
                      }
                      label={t('deadTracks.moduleDuplicateLabel')}
                      description={t('deadTracks.moduleDuplicateDesc')}
                    />
                  </div>
                  <div className="pt-3 border-t border-stone-100 dark:border-zinc-800">
                    <ToggleRow
                      checked={Boolean(settingsForm.enableVersionUpgradeScan)}
                      onChange={(enableVersionUpgradeScan) =>
                        updateSettings({ enableVersionUpgradeScan })
                      }
                      label={t('deadTracks.moduleUpgradeLabel')}
                      description={t('deadTracks.moduleUpgradeDesc')}
                    />
                  </div>
                </div>
              </section>

              {/* Frequency & Execution Time */}
              <section className="space-y-3">
                <div className="flex items-center gap-2 text-xs font-semibold tracking-wide text-stone-700 dark:text-zinc-300">
                  <CalendarClock className="size-3.5 text-[#d85a2b] dark:text-[#ee8358]" aria-hidden="true" />
                  {t('deadTracks.frequencyExecutionTime')}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {(
                    [
                      {
                        value: 'daily' as const,
                        title: t('deadTracks.daily'),
                        desc: t('deadTracks.runOnceEveryDay'),
                        icon: CalendarClock,
                      },
                      {
                        value: 'weekly' as const,
                        title: t('deadTracks.weekly'),
                        desc: t('deadTracks.runOnceAWeek'),
                        icon: CalendarDays,
                      },
                    ] as const
                  ).map((opt) => {
                    const Icon = opt.icon;
                    const active = settingsForm.frequency === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        aria-pressed={active}
                        onClick={() => updateSettings({ frequency: opt.value })}
                        className={cn(
                          'p-3.5 rounded-xl border text-left flex flex-col gap-2 cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d85a2b]/35',
                          active
                            ? 'border-[#d85a2b] dark:border-[#ee8358] bg-[#d85a2b]/[0.04] dark:bg-[#d85a2b]/10'
                            : 'border-stone-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-900 hover:border-stone-300 dark:hover:border-zinc-700',
                        )}
                      >
                        <div className="flex items-center justify-between gap-2 w-full">
                          <span className="inline-flex items-center gap-2 text-xs font-medium text-stone-900 dark:text-zinc-100">
                            <span
                              className={cn(
                                'size-7 rounded-lg inline-grid place-items-center shrink-0',
                                active
                                  ? 'bg-[#d85a2b]/12 text-[#b9481d] dark:bg-[#d85a2b]/20 dark:text-[#f09a75]'
                                  : 'bg-stone-100 dark:bg-zinc-800 text-stone-500 dark:text-zinc-400',
                              )}
                            >
                              <Icon className="size-3.5" aria-hidden="true" />
                            </span>
                            {opt.title}
                          </span>
                          <span
                            className={cn(
                              'size-4 rounded-full border inline-grid place-items-center shrink-0',
                              active
                                ? 'border-stone-900 dark:border-[#ee8358] bg-stone-900 dark:bg-[#d85a2b] text-white'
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

                <div
                  className={cn(
                    'grid grid-cols-1 gap-3 pt-1',
                    settingsForm.frequency === 'weekly' ? 'sm:grid-cols-3' : 'sm:grid-cols-2',
                  )}
                >
                  {settingsForm.frequency === 'weekly' && (
                    <FormField label={t('common.dayOfWeek')} htmlFor="deadtrack-dow">
                      <Select
                        id="deadtrack-dow"
                        value={String(settingsForm.dayOfWeek)}
                        options={dayOfWeekOptions}
                        onValueChange={(val) => updateSettings({ dayOfWeek: Number(val) })}
                      />
                    </FormField>
                  )}

                  <FormField label={t('common.hour')} htmlFor="deadtrack-hour">
                    <Select
                      id="deadtrack-hour"
                      mono
                      value={hour}
                      options={hourOptions}
                      onValueChange={(nextHour) =>
                        updateSettings({ timeOfDay: `${nextHour}:${minute}` })
                      }
                    />
                  </FormField>

                  <FormField label={t('common.minute')} htmlFor="deadtrack-minute">
                    <Select
                      id="deadtrack-minute"
                      mono
                      value={minute}
                      options={minuteOptions}
                      onValueChange={(nextMin) =>
                        updateSettings({ timeOfDay: `${hour}:${nextMin}` })
                      }
                    />
                  </FormField>
                </div>
              </section>

              {/* Default Scan Scope */}
              <section className="space-y-3">
                <div className="flex items-center gap-2 text-xs font-semibold tracking-wide text-stone-700 dark:text-zinc-300">
                  <Layers className="size-3.5 text-[#d85a2b] dark:text-[#ee8358]" aria-hidden="true" />
                  {t('deadTracks.defaultScanScope')}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {(
                    [
                      {
                        value: 'RULE_PLAYLISTS' as DeadTrackScanScope,
                        title: t('deadTracks.syncRulePlaylistsOnly'),
                        desc: t('deadTracks.deduplicatesAllSourceAnd'),
                      },
                      {
                        value: 'ALL_PLAYLISTS' as DeadTrackScanScope,
                        title: t('deadTracks.allPlaylistsAcrossConnected'),
                        desc: t('deadTracks.fetchesEveryPlaylistFrom'),
                      },
                    ] as const
                  ).map((opt) => {
                    const active = settingsForm.scanScope === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        aria-pressed={active}
                        onClick={() => updateSettings({ scanScope: opt.value })}
                        className={cn(
                          'p-3.5 rounded-xl border text-left flex flex-col gap-2 cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d85a2b]/35',
                          active
                            ? 'border-[#d85a2b] dark:border-[#ee8358] bg-[#d85a2b]/[0.04] dark:bg-[#d85a2b]/10'
                            : 'border-stone-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-900 hover:border-stone-300 dark:hover:border-zinc-700',
                        )}
                      >
                        <div className="flex items-center justify-between gap-2 w-full">
                          <span className="text-xs font-medium text-stone-900 dark:text-zinc-100 leading-snug">
                            {opt.title}
                          </span>
                          <span
                            className={cn(
                              'size-4 rounded-full border inline-grid place-items-center shrink-0',
                              active
                                ? 'border-stone-900 dark:border-[#ee8358] bg-stone-900 dark:bg-[#d85a2b] text-white'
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
              </section>

              <div className="pt-4 border-t border-stone-200/75 dark:border-zinc-800 flex items-center justify-between gap-3 flex-wrap">
                <span className="text-xs text-stone-400 dark:text-zinc-500">
                  {settingsDirty
                    ? t('deadTracks.unsavedChanges')
                    : t('deadTracks.settingsSyncedWithBackground')}
                </span>
                <Button type="submit" variant="primary" size="md" loading={savingSettings}>
                  {savingSettings ? t('common.saving') : t('deadTracks.saveScanSettings')}
                </Button>
              </div>
            </form>
          ) : (
            <div className="rounded-2xl border border-stone-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-hidden">
              <div className="px-4 py-3 border-b border-stone-100 dark:border-zinc-800 flex items-center justify-between gap-3">
                <p className="text-xs text-stone-500 dark:text-zinc-400">
                  {t('deadTracks.keepsSummaryStatsFor')}
                </p>
                {historyCount > 0 && (
                  <Pill tone="neutral" mono>
                    {t('deadTracks.runs', { historyLength: historyCount })}
                  </Pill>
                )}
              </div>

              {!status?.history || status.history.length === 0 ? (
                <div className="py-10 px-4 text-center text-xs text-stone-400 dark:text-zinc-500">
                  {t('deadTracks.noScanHistoryYet')}
                </div>
              ) : (
                <div className="divide-y divide-stone-100 dark:divide-zinc-800">
                  {status.history.map((rec) => (
                    <div
                      key={rec.id}
                      className="px-4 py-3.5 space-y-2 hover:bg-stone-50/75 dark:hover:bg-zinc-800/30 transition-colors"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-xs font-mono font-medium tabular-nums text-stone-800 dark:text-zinc-200">
                            {formatShortDateTime(rec.startedAt)}
                          </span>
                          <Pill tone="neutral">
                            {rec.trigger === 'SCHEDULED'
                              ? t('common.scheduled')
                              : t('common.manual')}
                          </Pill>
                          {renderScanStatusPill(rec.status)}
                          <span className="text-[11.5px] font-mono tabular-nums text-stone-400 dark:text-zinc-500">
                            {t('deadTracks.duration', {
                              finishedAtIsEn: formatDurationMs(rec.startedAt, rec.finishedAt, t),
                            })}
                          </span>
                        </div>

                        <div className="flex items-center gap-1.5 flex-wrap">
                          <Pill tone="neutral" mono>
                            {t('deadTracks.playlistsTracks', {
                              recPlaylistsScanned: rec.playlistsScanned,
                              recTracksScanned: rec.tracksScanned,
                            })}
                          </Pill>
                          <Pill tone={rec.deadFoundCount > 0 ? 'warning' : 'neutral'} mono>
                            {t('deadTracks.dead', { recDeadFoundCount: rec.deadFoundCount })}
                          </Pill>
                          {rec.newDeadCount > 0 && (
                            <Pill tone="error" mono>
                              {t('deadTracks.new2', { recNewDeadCount: rec.newDeadCount })}
                            </Pill>
                          )}
                          {rec.recoveredCount > 0 && (
                            <Pill tone="success" mono>
                              {t('deadTracks.recovered2', {
                                recRecoveredCount: rec.recoveredCount,
                              })}
                            </Pill>
                          )}
                          {(rec.duplicateTracksFound ?? 0) > 0 && (
                            <Pill tone="warning" mono>
                              {t('deadTracks.historyDupes', {
                                count: rec.duplicateTracksFound ?? 0,
                              })}
                            </Pill>
                          )}
                          {(rec.upgradeFindingsCount ?? 0) > 0 && (
                            <Pill tone="success" mono>
                              {t('deadTracks.historyUpgrades', {
                                count: rec.upgradeFindingsCount ?? 0,
                              })}
                            </Pill>
                          )}
                        </div>
                      </div>

                      {rec.errorMessage && (
                        <div className="rounded-xl bg-[#d85a2b]/[0.06] dark:bg-rose-950/30 border border-[#d85a2b]/20 dark:border-rose-900/50 px-3 py-2 text-xs text-[#b9481d] dark:text-rose-300 leading-relaxed break-words">
                          {localizeAlertMessage(rec.errorMessage, isEn)}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </Modal>

      {/* Targeted Playlist Scan Modal */}
      <Modal
        open={targetScanOpen}
        onClose={() => {
          if (!targetScanRunning) setTargetScanOpen(false);
        }}
        title={t('deadTracks.scanSinglePlaylist2')}
        description={t('deadTracks.selectAnyConnectedAccount')}
        size="sm"
        footer={
          <>
            <Button
              variant="secondary"
              size="sm"
              disabled={targetScanRunning}
              onClick={() => setTargetScanOpen(false)}
            >
              {t('common.cancel')}
            </Button>
            <Button
              variant="primary"
              size="sm"
              loading={targetScanRunning}
              disabled={!targetScanAccountId || !targetScanPlaylistId.trim() || targetScanLoadingPl}
              onClick={() => void handleRunTargetedScan()}
            >
              {!targetScanRunning && <Radar className="size-3.5" aria-hidden="true" />}
              {targetScanRunning ? t('deadTracks.scanning2') : t('deadTracks.startScan')}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <FormField label={t('deadTracks.selectAccount')} htmlFor="target-scan-account">
            <Select
              id="target-scan-account"
              value={targetScanAccountId}
              options={targetedAccountOptions}
              placeholder={t('deadTracks.selectAConnectedAccount')}
              onValueChange={setTargetScanAccountId}
              disabled={targetScanRunning}
            />
          </FormField>

          {isTargetScanPublicOnly ? (
            <FormField
              label={t('common.publicPlaylistIdOr')}
              htmlFor="target-scan-playlist-input"
              help={t('deadTracks.readOnlyAccountsCannot')}
            >
              <Input
                id="target-scan-playlist-input"
                mono
                value={targetScanPlaylistId}
                onChange={(e) => setTargetScanPlaylistId(e.target.value)}
                placeholder={t('common.pastePublicPlaylistId')}
                disabled={targetScanRunning}
              />
            </FormField>
          ) : (
            <FormField
              label={t('deadTracks.selectPlaylist')}
              htmlFor="target-scan-playlist"
              help={
                targetScanLoadingPl
                  ? t('deadTracks.loadingPlaylistsForThis')
                  : targetScanAccountId && targetScanPlaylists.length === 0
                    ? t('deadTracks.noReadablePlaylistsFound')
                    : undefined
              }
            >
              <Select
                id="target-scan-playlist"
                value={targetScanPlaylistId}
                options={targetedPlaylistOptions}
                placeholder={
                  targetScanLoadingPl
                    ? t('common.loadingPlaylists')
                    : t('deadTracks.selectAPlaylistTo')
                }
                onValueChange={setTargetScanPlaylistId}
                disabled={
                  targetScanRunning || targetScanLoadingPl || targetScanPlaylists.length === 0
                }
              />
            </FormField>
          )}
        </div>
      </Modal>

      {/* Alternative Source Comparison & One-Click Replacement Modal */}
      <Modal
        open={Boolean(replaceModalFinding)}
        onClose={() => {
          if (!replacingTrackId) closeReplaceModal();
        }}
        title={t('deadTracks.findPlayableAlternativesReplace')}
        description={t('deadTracks.matchPlayableTracksOn')}
        size="lg"
        footer={
          <Button
            variant="secondary"
            size="sm"
            disabled={Boolean(replacingTrackId)}
            onClick={() => {
              if (!replacingTrackId) closeReplaceModal();
            }}
          >
            {t('common.close')}
          </Button>
        }
      >
        {replaceModalFinding && (
          <div className="space-y-4">
            {/* Original Damaged Track Diagnosis Reference */}
            <div className="rounded-2xl bg-stone-50/90 dark:bg-zinc-950/75 border border-stone-200/90 dark:border-zinc-800 p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-400 dark:text-zinc-500">
                  {t('deadTracks.originalTrackLabel')}
                </span>
                {replaceModalFinding.track.durationMs ? (
                  <span className="text-xs font-mono tabular-nums text-stone-500 dark:text-zinc-400">
                    {formatDuration(replaceModalFinding.track.durationMs)}
                  </span>
                ) : null}
              </div>

              <div className="flex items-start gap-3.5">
                <ClinicCover
                  coverUrl={replaceModalFinding.track.coverUrl}
                  title={replaceModalFinding.track.title}
                  status={replaceModalFinding.status}
                />
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-semibold text-stone-900 dark:text-zinc-100 break-words">
                      {replaceModalFinding.track.title}
                    </span>
                    <span
                      className={cn(
                        'inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium border whitespace-nowrap shrink-0',
                        REASON_META[replaceModalFinding.reason]?.severity === 'critical'
                          ? 'bg-[#d85a2b]/[0.08] text-[#b9481d] border-[#d85a2b]/20 dark:bg-[#d85a2b]/15 dark:text-[#f09a75] dark:border-[#d85a2b]/30'
                          : 'bg-[#c2842a]/[0.09] text-[#96631a] border-[#c2842a]/25 dark:bg-[#c2842a]/15 dark:text-[#e6b35a] dark:border-[#c2842a]/30',
                      )}
                    >
                      {REASON_META[replaceModalFinding.reason]
                        ? t(REASON_META[replaceModalFinding.reason]!.key)
                        : replaceModalFinding.reason}
                    </span>
                  </div>
                  <div className="text-xs text-stone-600 dark:text-zinc-300 truncate">
                    {replaceModalFinding.track.artists.join(' / ') || t('common.unknownArtist')}
                    {replaceModalFinding.track.album ? ` · ${replaceModalFinding.track.album}` : ''}
                  </div>
                  <div className="flex items-center gap-2 flex-wrap text-xs text-stone-500 dark:text-zinc-400 pt-0.5">
                    <PlatformBadge platform={replaceModalFinding.platform} />
                    <span className="truncate font-medium text-stone-700 dark:text-zinc-300">
                      {replaceModalFinding.playlistName}
                    </span>
                    {replaceModalFinding.detail && (
                      <>
                        <span className="text-stone-300 dark:text-zinc-700">·</span>
                        <span className="text-[11.5px] text-stone-400 dark:text-zinc-500">
                          {localizeDeadDetail(replaceModalFinding.detail, isEn)}
                        </span>
                      </>
                    )}
                  </div>
                </div>
              </div>
            </div>

            {/* Target Account + Target Playlist + Search Controls */}
            <div className="rounded-2xl border border-stone-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4 space-y-3">
              <div
                className={cn(
                  'grid grid-cols-1 gap-3',
                  isCrossPlatformTarget ? 'sm:grid-cols-2' : 'sm:grid-cols-1',
                )}
              >
                <FormField label={t('deadTracks.searchTargetAccount')} htmlFor="alt-target-account">
                  <Select
                    id="alt-target-account"
                    value={altTargetAccountId}
                    options={modalAccountOptions}
                    onValueChange={handleSwitchTargetAccount}
                    disabled={replacingTrackId !== null}
                  />
                </FormField>

                {isCrossPlatformTarget && (
                  <FormField
                    label={t('deadTracks.targetPlaylist')}
                    htmlFor="alt-target-playlist"
                    help={
                      altLoadingPlaylists
                        ? t('deadTracks.loadingTargetAccountPlaylists')
                        : altTargetPlaylists.length === 0
                          ? t('deadTracks.noWritablePlaylistsIn')
                          : undefined
                    }
                  >
                    <Select
                      id="alt-target-playlist"
                      value={altTargetPlaylistId}
                      options={modalTargetPlaylistOptions}
                      placeholder={
                        altLoadingPlaylists
                          ? t('common.loadingPlaylists')
                          : t('deadTracks.selectTargetPlaylist')
                      }
                      onValueChange={handleSwitchTargetPlaylist}
                      disabled={
                        replacingTrackId !== null ||
                        altLoadingPlaylists ||
                        altTargetPlaylists.length === 0
                      }
                    />
                  </FormField>
                )}
              </div>

              <form
                className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  void runAlternativeSearch(
                    replaceModalFinding,
                    altTargetAccountId,
                    altQuery,
                    isCrossPlatformTarget
                      ? altTargetPlaylistId || undefined
                      : replaceModalFinding.playlistId,
                  );
                }}
              >
                <div className="relative flex-1 min-w-0">
                  <Search
                    className="size-3.5 text-stone-400 dark:text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <Input
                    value={altQuery}
                    onChange={(e) => setAltQuery(e.target.value)}
                    placeholder={t('deadTracks.enterTitleArtistOr')}
                    className="pl-8"
                    disabled={altSearching || replacingTrackId !== null}
                  />
                </div>
                <Button
                  type="submit"
                  variant="secondary"
                  size="md"
                  loading={altSearching}
                  disabled={replacingTrackId !== null}
                >
                  {!altSearching && <RefreshCw className="size-3.5" aria-hidden="true" />}
                  {t('deadTracks.searchAgain')}
                </Button>
              </form>

              {!isCrossPlatformTarget && (
                <div className="pt-2.5 border-t border-stone-100 dark:border-zinc-800 flex items-center justify-between gap-3">
                  <span className="text-xs text-stone-600 dark:text-zinc-300">
                    {t('deadTracks.automaticallyRemoveTheDead')}
                  </span>
                  <Switch
                    checked={altRemoveOriginal}
                    onChange={setAltRemoveOriginal}
                    ariaLabel={t('deadTracks.automaticallyRemoveTheDead')}
                    disabled={replacingTrackId !== null}
                  />
                </div>
              )}
            </div>

            {/* Candidate Results Comparison */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2 flex-wrap px-0.5">
                <div className="flex items-center gap-2 text-xs text-stone-500 dark:text-zinc-400">
                  <span className="font-semibold text-stone-800 dark:text-zinc-200">
                    {t('deadTracks.playableAlternatives')}
                  </span>
                  {altResult && (
                    <>
                      <PlatformBadge platform={altResult.targetPlatform} />
                      <span className="font-mono text-[11.5px] tabular-nums">
                        {t('deadTracks.found', { candidatesLength: altResult.candidates.length })}
                      </span>
                    </>
                  )}
                </div>
                {altResult?.queryUsed && (
                  <span className="text-[11.5px] text-stone-400 dark:text-zinc-500 truncate max-w-xs">
                    {t('deadTracks.query')}
                    {altResult.queryUsed}
                  </span>
                )}
              </div>

              {!altSearching && !altError && altResult?.alreadyInTargetPlaylist && (
                <AlertBanner tone="info" description={t('deadTracks.thisTrackAppearsTo')} />
              )}

              {altSearching ? (
                <div className="rounded-2xl border border-stone-200/90 dark:border-zinc-800 py-10 flex flex-col items-center justify-center gap-2 text-xs text-stone-500 dark:text-zinc-400">
                  <Loader2 className="size-5 animate-spin text-[#d85a2b] dark:text-[#ee8358]" />
                  <span>{t('deadTracks.searchingPlayableAlternativesAnd')}</span>
                </div>
              ) : altError ? (
                <AlertBanner
                  tone="error"
                  title={t('deadTracks.failedToSearchAlternatives')}
                  description={altError}
                  action={
                    <Button
                      variant="secondary"
                      size="xs"
                      onClick={() =>
                        void runAlternativeSearch(
                          replaceModalFinding,
                          altTargetAccountId,
                          altQuery,
                          isCrossPlatformTarget
                            ? altTargetPlaylistId || undefined
                            : replaceModalFinding.playlistId,
                        )
                      }
                    >
                      {t('common.retry')}
                    </Button>
                  }
                />
              ) : !altResult || altResult.candidates.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-stone-300 dark:border-zinc-700 bg-stone-50/70 dark:bg-zinc-950/60 px-4 py-8 text-center space-y-1.5">
                  <p className="text-xs font-medium text-stone-700 dark:text-zinc-300">
                    {t('deadTracks.noPlayableAlternativesFound')}
                  </p>
                  <p className="text-xs text-stone-500 dark:text-zinc-400">
                    {t('deadTracks.trySimplifyingYourSearch')}
                  </p>
                </div>
              ) : (
                <div className="rounded-2xl border border-stone-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-900 divide-y divide-stone-100 dark:divide-zinc-800 overflow-hidden">
                  {altResult.candidates.map((cand, idx) => {
                    const isPlaying =
                      Boolean(cand.track.previewUrl) &&
                      playingPreviewUrl === cand.track.previewUrl;
                    const isThisReplacing = replacingTrackId === cand.track.trackId;
                    const scorePct = Math.round(cand.score * 100);
                    const isAlreadyInTarget = Boolean(cand.alreadyInTargetPlaylist);
                    const deltaSec = getDurationDeltaSec(
                      replaceModalFinding.track.durationMs,
                      cand.track.durationMs,
                    );

                    return (
                      <div
                        key={`${cand.track.trackId}-${idx}`}
                        className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-stone-50/80 dark:hover:bg-zinc-800/35 transition-colors"
                      >
                        <div className="flex items-start gap-3 min-w-0 flex-1">
                          <ClinicCover
                            coverUrl={cand.track.coverUrl}
                            title={cand.track.title}
                            size="sm"
                          />
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="text-[13px] font-semibold text-stone-900 dark:text-zinc-100 break-words">
                                {cand.track.title}
                              </span>
                              <VersionBadge version={cand.versionType} />
                              <span
                                className={cn(
                                  'inline-flex items-center px-1.5 py-0.5 rounded-full text-[11px] font-mono font-semibold tabular-nums leading-none',
                                  cand.score >= 0.8
                                    ? 'bg-[#26664c]/12 text-[#26664c] dark:bg-emerald-950/60 dark:text-emerald-300'
                                    : cand.score >= 0.6
                                      ? 'bg-[#c2842a]/12 text-[#96631a] dark:bg-amber-950/60 dark:text-amber-300'
                                      : 'bg-stone-100 text-stone-600 dark:bg-zinc-800 dark:text-zinc-400',
                                )}
                              >
                                {scorePct}%
                              </span>
                              {isAlreadyInTarget && (
                                <Pill tone="success">
                                  {t('deadTracks.alreadyInTargetPlaylist')}
                                </Pill>
                              )}
                              <span className="inline-flex items-center gap-1 text-[11.5px] font-mono tabular-nums text-stone-500 dark:text-zinc-400">
                                <span>{formatDuration(cand.track.durationMs)}</span>
                                {deltaSec !== null && Math.abs(deltaSec) >= 2 && (
                                  <span
                                    className={cn(
                                      'text-[10.5px]',
                                      Math.abs(deltaSec) <= 5
                                        ? 'text-[#26664c] dark:text-emerald-400'
                                        : 'text-[#c2842a] dark:text-[#e6b35a]',
                                    )}
                                  >
                                    ({deltaSec > 0 ? `+${deltaSec}s` : `${deltaSec}s`})
                                  </span>
                                )}
                              </span>
                              <TrackOpenLinks track={cand.track} compact />
                            </div>
                            <div className="text-xs text-stone-500 dark:text-zinc-400 truncate">
                              {cand.track.artists.join(' / ') || t('common.unknownArtist')}
                              {cand.track.album ? ` · ${cand.track.album}` : ''}
                            </div>
                            {cand.reason && (
                              <div className="text-[11.5px] text-stone-400 dark:text-zinc-500 leading-relaxed">
                                {localizeMatchReason(cand.reason, isEn)}
                              </div>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0 pl-14 sm:pl-0">
                          {cand.track.previewUrl && (
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => togglePreviewAudio(cand.track.previewUrl!)}
                              title={
                                isPlaying
                                  ? t('common.pausePreview')
                                  : t('common.play30sPreview')
                              }
                              aria-label={
                                isPlaying
                                  ? t('common.pausePreview')
                                  : t('common.play30sPreview')
                              }
                              className={cn(
                                isPlaying &&
                                  'border-[#d85a2b]/40 text-[#b9481d] dark:text-[#ee8358] bg-[#d85a2b]/[0.06]',
                              )}
                            >
                              {isPlaying ? (
                                <>
                                  <Pause className="size-3.5" aria-hidden="true" />
                                  <AudioEqualizer playing />
                                </>
                              ) : (
                                <>
                                  <Play className="size-3.5" aria-hidden="true" />
                                  {t('common.preview')}
                                </>
                              )}
                            </Button>
                          )}

                          <Button
                            variant={isAlreadyInTarget ? 'secondary' : 'primary'}
                            size="sm"
                            loading={isThisReplacing}
                            disabled={
                              (replacingTrackId !== null && !isThisReplacing) ||
                              (isCrossPlatformTarget && !altTargetPlaylistId)
                            }
                            onClick={() => void handleConfirmReplace(cand.track)}
                          >
                            {!isThisReplacing && <Check className="size-3.5" aria-hidden="true" />}
                            {isAlreadyInTarget
                              ? t('deadTracks.existsMarkResolved')
                              : isCrossPlatformTarget
                                ? t('deadTracks.rescueToPlaylist')
                                : t('deadTracks.replaceNow')}
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
