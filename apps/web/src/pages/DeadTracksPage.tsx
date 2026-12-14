import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  CalendarDays,
  Check,
  CheckCircle2,
  Disc3,
  EyeOff,
  History,
  Layers,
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

function formatCompactTime(ts: number): string {
  const d = new Date(ts);
  return `${pad2(d.getMonth() + 1)}/${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

function SignalBreakGlyph({ active = false }: { active?: boolean }) {
  return (
    <svg
      viewBox="0 0 28 18"
      className={cn(
        'w-7 h-[18px] shrink-0 hidden sm:block',
        active ? 'text-[#c94a22] dark:text-[#e86b3c]' : 'text-[#141413]/75 dark:text-zinc-400',
      )}
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M1.5 9h5.5l2.5-6.5 3.5 13 2.5-6.5h2.5"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M21.5 9h5"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeOpacity="0.45"
      />
    </svg>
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

  const isDamaged = status === 'OPEN';
  const isIgnored = status === 'IGNORED';
  const showDiscPeek = size === 'md';

  return (
    <div
      className={cn(
        'relative shrink-0 select-none',
        showDiscPeek ? 'w-[58px] h-[48px]' : 'size-10',
      )}
    >
      {/* Subtle 2D peeking grooved matte-black vinyl disc behind sleeve */}
      {showDiscPeek && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute right-0 top-[3px] bottom-[3px] aspect-square rounded-full z-[1] transition-transform duration-300 ease-out group-hover/row:translate-x-[3px] shadow-[0_3px_8px_rgba(20,20,19,0.22)]"
          style={{
            background:
              'radial-gradient(circle at 50% 50%, #27272a 0 22%, #111111 23% 44%, #202022 47%, #121213 51%, #1d1d1f 74%, #101011 100%)',
          }}
        />
      )}

      <div
        className={cn(
          'relative z-[2] overflow-hidden border border-stone-200/85 dark:border-zinc-800 bg-stone-100 dark:bg-zinc-800/90 grid place-items-center shadow-[0_2px_8px_rgba(20,20,19,0.08)]',
          showDiscPeek ? 'size-[48px] rounded-[8px]' : 'size-full rounded-[7px]',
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
              'size-full object-cover transition-all duration-300',
              isDamaged &&
                'grayscale-[82%] contrast-[1.04] opacity-90 group-hover/row:grayscale-[25%] group-hover/row:opacity-100',
              isIgnored && 'grayscale opacity-55',
            )}
          />
        ) : (
          <div className="size-full grid place-items-center bg-stone-100 dark:bg-zinc-800 text-stone-400 dark:text-zinc-500">
            {isDamaged ? (
              <Disc3 className={size === 'sm' ? 'size-4' : 'size-4.5'} aria-hidden="true" />
            ) : (
              <Music2 className={size === 'sm' ? 'size-4' : 'size-4.5'} aria-hidden="true" />
            )}
          </div>
        )}
      </div>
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
    if (replaceModalFinding?.id === finding.id) {
      closeReplaceModal();
      return;
    }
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
  const historyCount = status?.history?.length ?? 0;

  // Library health precision ratio for Braun-style acoustic gauge bar
  const tracksScanned = status?.lastScan?.tracksScanned ?? 0;
  const healthRatePct =
    tracksScanned > 0
      ? Math.max(0, Math.min(100, ((tracksScanned - summary.open) / tracksScanned) * 100))
      : status?.lastScan
        ? summary.open === 0
          ? 100
          : 0
        : null;
  const healthRateFormatted =
    healthRatePct === null
      ? '—'
      : healthRatePct === 100
        ? '100%'
        : `${healthRatePct.toFixed(2)}%`;

  const platformSelectOptions = useMemo<SelectOption[]>(() => {
    const opts: SelectOption[] = [
      {
        value: 'ALL',
        label: t('common.allPlatforms'),
        badge: summary.open > 0 ? String(summary.open) : undefined,
      },
    ];
    for (const p of visiblePlatforms) {
      const cnt = summary.byPlatform?.[p] ?? 0;
      opts.push({
        value: p,
        label: getPlatformLabel(p, isEn),
        badge: cnt > 0 ? String(cnt) : undefined,
        icon: <PlatformLogo platform={p} className="size-3.5 shrink-0" />,
      });
    }
    return opts;
  }, [visiblePlatforms, summary.byPlatform, summary.open, isEn, t]);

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

  return (
    <div className="space-y-5 animate-ts-page">
      {/* Minimal Single-Row Editorial Tab Bar (Dieter Rams / Braun Precision Header) */}
      <div className="border-b border-stone-200/80 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-3 pb-3">
        <div
          role="tablist"
          aria-label={t('deadTracks.deadTrackMonitorViews')}
          className="flex items-center gap-6 overflow-x-auto ts-scrollbar-none"
        >
          {(
            [
              { value: 'findings' as const, label: t('deadTracks.deadTracks'), badge: summary.open > 0 ? summary.open : undefined },
              { value: 'polish' as const, label: t('deadTracks.tabCleanup') },
              { value: 'upgrade' as const, label: t('playlistPolish.tabUpgrade') },
              { value: 'purifier' as const, label: t('deadTracks.tabPurifier') },
            ] as Array<{ value: MonitorTab; label: string; badge?: number }>
          ).map((tab) => {
            const active = activeTab === tab.value;
            return (
              <button
                key={tab.value}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveTab(tab.value)}
                className={cn(
                  'relative pb-3 -mb-3 inline-flex items-center gap-1.5 text-[14px] transition-colors cursor-pointer whitespace-nowrap focus:outline-none',
                  active
                    ? 'font-bold text-[#141413] dark:text-zinc-100 border-b-2 border-[#141413] dark:border-zinc-100'
                    : 'font-medium text-stone-400 dark:text-zinc-500 hover:text-[#141413] dark:hover:text-zinc-200 border-b-2 border-transparent',
                )}
              >
                <span>{tab.label}</span>
                {tab.badge !== undefined && (
                  <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1.5 rounded-full text-[10.5px] font-mono font-semibold tabular-nums leading-none bg-[#c94a22] text-white">
                    {tab.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2 shrink-0 flex-wrap">
          {activeTab === 'polish' && (
            <SegmentedControl<'library' | 'single'>
              value={cleanupMode}
              onChange={setCleanupMode}
              options={[
                { value: 'library', label: t('deadTracks.cleanupModeLibrary') },
                { value: 'single', label: t('deadTracks.cleanupModeSingle') },
              ]}
            />
          )}

          {activeTab === 'findings' ? (
            <>
              <button
                type="button"
                disabled={accounts.length === 0 || isScanning}
                onClick={openTargetScanModal}
                className="h-8 px-3.5 rounded-full bg-white dark:bg-zinc-900 border border-stone-200/85 dark:border-zinc-700 hover:bg-stone-50 dark:hover:bg-zinc-800 text-[12.5px] font-medium text-stone-700 dark:text-zinc-200 transition-colors cursor-pointer disabled:opacity-45 whitespace-nowrap"
              >
                {t('deadTracks.scanSinglePlaylist')}
              </button>
              <button
                type="button"
                disabled={accounts.length === 0 || isScanning}
                onClick={() => void handleRunScanNow()}
                className="h-8 px-4 rounded-full bg-[#141413] hover:bg-[#c94a22] dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-[#e86b3c] dark:hover:text-white text-white text-[12.5px] font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-45 whitespace-nowrap"
              >
                {isScanning && <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />}
                <span>{isScanning ? t('deadTracks.scanning') : t('deadTracks.scanNow')}</span>
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => openScheduleModal('settings')}
              className="h-8 px-3.5 rounded-full bg-white dark:bg-zinc-900 border border-stone-200/85 dark:border-zinc-700 hover:bg-stone-50 dark:hover:bg-zinc-800 text-[12px] font-medium text-stone-600 dark:text-zinc-300 inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
            >
              <CalendarClock className="size-3.5 text-stone-400" aria-hidden="true" />
              <span>{t('deadTracks.scheduleSettingsBtn')}</span>
            </button>
          )}
        </div>
      </div>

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

      {/* Sub-tab 1: Style B — Minimalist Pure-White Acoustic Precision Instrument */}
      {activeTab === 'findings' && (
        <div className="space-y-4 animate-ts-page">
          {/* 1. Signature Pure-White Library Health Precision Gauge Bar */}
          <section className="rounded-2xl bg-white dark:bg-zinc-900 border border-stone-200/85 dark:border-zinc-800 shadow-[0_2px_12px_rgba(20,20,19,0.03)] px-5 sm:px-6 py-4 sm:py-5 flex flex-col xl:flex-row xl:items-center justify-between gap-5">
            {/* Left: Big Monospace Health Rate + Precision Ruler Scale */}
            <div className="flex-1 min-w-0 space-y-2.5">
              <div className="flex items-baseline gap-3 flex-wrap">
                <span className="text-[30px] sm:text-[32px] font-bold font-mono tabular-nums tracking-[-0.03em] text-[#141413] dark:text-zinc-100 leading-none">
                  {healthRateFormatted}
                </span>
                <span className="inline-flex items-center gap-1.5 text-xs text-stone-500 dark:text-zinc-400">
                  <span>
                    {tracksScanned > 0
                      ? t('deadTracks.healthRateLabel', {
                          scanned: tracksScanned.toLocaleString(),
                        })
                      : t('deadTracks.healthRateUnscanned')}
                  </span>
                  {status?.lastScan && (
                    <span
                      className={cn(
                        'size-2 rounded-full shrink-0',
                        summary.open === 0
                          ? 'bg-[#26664c] dark:bg-emerald-400'
                          : 'bg-[#26664c] dark:bg-emerald-400',
                      )}
                      aria-hidden="true"
                    />
                  )}
                </span>
              </div>

              {/* Precision Horizontal Bar + Fine Acoustic Ruler Ticks */}
              <div className="space-y-1.5">
                <div className="h-[6px] w-full rounded-full bg-stone-100 dark:bg-zinc-800 overflow-hidden flex items-center gap-[3px]">
                  <div
                    className="h-full rounded-full bg-[#141413] dark:bg-zinc-200 transition-all duration-500"
                    style={{
                      width:
                        healthRatePct === null
                          ? '0%'
                          : summary.open > 0
                            ? `calc(${Math.max(4, Math.min(97.5, healthRatePct))}% - 6px)`
                            : '100%',
                    }}
                  />
                  {summary.open > 0 && (
                    <div
                      className="h-full rounded-full bg-[#c94a22] transition-all duration-500 shrink-0"
                      style={{
                        width:
                          healthRatePct === null
                            ? '6px'
                            : `${Math.max(1.8, Math.min(96, 100 - healthRatePct))}%`,
                        minWidth: '6px',
                      }}
                    />
                  )}
                </div>

                {/* Fine Precision Tick Marks */}
                <div
                  aria-hidden="true"
                  className="flex items-start justify-between px-[1px]"
                >
                  {Array.from({ length: 41 }).map((_, idx) => (
                    <span
                      key={idx}
                      className={cn(
                        'w-px bg-stone-300/80 dark:bg-zinc-700',
                        idx % 10 === 0 ? 'h-2.5 bg-stone-400/90 dark:bg-zinc-600' : idx % 5 === 0 ? 'h-2' : 'h-1.5',
                      )}
                    />
                  ))}
                </div>
              </div>
            </div>

            {/* Right: Inline Telemetry Counters Separated by Hairlines */}
            <div className="flex flex-wrap sm:flex-nowrap items-center gap-5 sm:gap-6 xl:pl-6 xl:border-l border-stone-100 dark:border-zinc-800 shrink-0">
              <button
                type="button"
                onClick={() => setStatusFilter('OPEN')}
                className="text-left group cursor-pointer focus:outline-none"
              >
                <div className="text-[11px] text-stone-400 dark:text-zinc-500 group-hover:text-stone-600 dark:group-hover:text-zinc-300 transition-colors">
                  {t('deadTracks.gaugePending')}
                </div>
                <div
                  className={cn(
                    'mt-1 text-[20px] font-bold font-mono tabular-nums leading-none',
                    summary.open > 0
                      ? 'text-[#c94a22]'
                      : 'text-[#141413] dark:text-zinc-100',
                  )}
                >
                  {summary.open.toLocaleString()}
                </div>
              </button>

              <span className="hidden sm:inline-block h-8 w-px bg-stone-100 dark:bg-zinc-800" aria-hidden="true" />

              <button
                type="button"
                onClick={() => setStatusFilter(summary.replaced > 0 ? 'REPLACED' : 'RECOVERED')}
                className="text-left group cursor-pointer focus:outline-none"
              >
                <div className="text-[11px] text-stone-400 dark:text-zinc-500 group-hover:text-stone-600 dark:group-hover:text-zinc-300 transition-colors">
                  {t('deadTracks.gaugeRepaired')}
                </div>
                <div className="mt-1 text-[20px] font-bold font-mono tabular-nums leading-none text-[#141413] dark:text-zinc-100">
                  {repairedTotal.toLocaleString()}
                </div>
              </button>

              <span className="hidden sm:inline-block h-8 w-px bg-stone-100 dark:bg-zinc-800" aria-hidden="true" />

              <button
                type="button"
                onClick={() => openScheduleModal('history')}
                className="text-left group cursor-pointer focus:outline-none"
                title={t('deadTracks.recentScanHistory')}
              >
                <div className="text-[11px] text-stone-400 dark:text-zinc-500 group-hover:text-stone-600 dark:group-hover:text-zinc-300 transition-colors flex items-center gap-1">
                  <span>{t('deadTracks.gaugeLastScan')}</span>
                  {historyCount > 0 && (
                    <span className="font-mono text-[10px] text-stone-300 dark:text-zinc-600">
                      ({historyCount})
                    </span>
                  )}
                </div>
                <div className="mt-1 text-[16px] font-bold font-mono tabular-nums leading-tight text-[#141413] dark:text-zinc-100">
                  {isScanning
                    ? t('deadTracks.scanning')
                    : status?.lastScan
                      ? formatCompactTime(status.lastScan.finishedAt)
                      : '—'}
                </div>
              </button>

              <span className="hidden sm:inline-block h-8 w-px bg-stone-100 dark:bg-zinc-800" aria-hidden="true" />

              <div className="flex flex-col gap-1.5">
                <button
                  type="button"
                  onClick={() => openScheduleModal('settings')}
                  className="text-left text-[11px] text-stone-400 dark:text-zinc-500 hover:text-[#141413] dark:hover:text-zinc-200 transition-colors cursor-pointer"
                >
                  {t('deadTracks.gaugeAutoScan')}
                </button>
                <div className="flex items-center gap-2">
                  <Switch
                    checked={Boolean(status?.settings.enabled)}
                    onChange={(next) => void handleQuickToggleSchedule(next)}
                    disabled={togglingQuickSchedule || loading}
                    ariaLabel={t('deadTracks.enableScheduledScans')}
                  />
                  <button
                    type="button"
                    onClick={() => openScheduleModal('settings')}
                    className="font-mono text-[11px] font-medium text-stone-500 dark:text-zinc-400 hover:text-[#141413] dark:hover:text-zinc-200 cursor-pointer"
                  >
                    {status?.settings.enabled ? status.settings.timeOfDay : 'OFF'}
                  </button>
                </div>
              </div>
            </div>
          </section>

          {/* 2. Clean Single-Line Filter Strip (No 11-pill 2-row clutter!) */}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
            <div className="flex items-center gap-2.5 flex-wrap">
              {/* Soft Segmented Status Track */}
              <div className="inline-flex flex-wrap items-center gap-0.5 p-1 rounded-full bg-stone-100/85 dark:bg-zinc-900 border border-stone-200/70 dark:border-zinc-800">
                {STATUS_FILTERS.map((sf) => {
                  const active = statusFilter === sf.value;
                  const count = statusCounts[sf.value];
                  const showCount = sf.value === 'OPEN' ? count > 0 : count > 0 && active;
                  return (
                    <button
                      key={sf.value}
                      type="button"
                      onClick={() => setStatusFilter(sf.value)}
                      className={cn(
                        'inline-flex items-center gap-1.5 h-7 px-3 rounded-full text-xs font-medium cursor-pointer transition-all',
                        active
                          ? 'bg-white dark:bg-zinc-800 text-[#141413] dark:text-zinc-100 shadow-[0_1px_3px_rgba(20,20,19,0.06)] font-semibold'
                          : 'text-stone-500 dark:text-zinc-400 hover:text-[#141413] dark:hover:text-zinc-200',
                      )}
                    >
                      <span>{t(sf.key)}</span>
                      {showCount && (
                        <span
                          className={cn(
                            'inline-flex items-center justify-center min-w-[16px] h-[16px] px-1 rounded-full text-[10px] font-mono font-semibold tabular-nums leading-none',
                            sf.value === 'OPEN'
                              ? 'bg-[#c94a22] text-white'
                              : 'bg-stone-100 dark:bg-zinc-700 text-stone-600 dark:text-zinc-300',
                          )}
                        >
                          {count}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              {visiblePlatforms.length > 0 && (
                <>
                  <span className="hidden sm:inline-block h-4 w-px bg-stone-200 dark:bg-zinc-800" aria-hidden="true" />
                  <div className="w-[168px]">
                    <Select
                      size="sm"
                      value={platformFilter}
                      options={platformSelectOptions}
                      onValueChange={(val) => setPlatformFilter(val as Platform | 'ALL')}
                      aria-label={t('common.allPlatforms')}
                      className="rounded-full bg-white dark:bg-zinc-900 border-stone-200/85 dark:border-zinc-800"
                    />
                  </div>
                </>
              )}

              {/* Contextual Batch Selection Controls (appear unobtrusively when selecting) */}
              {selectedInFiltered.length > 0 && (
                <div className="flex items-center gap-2 flex-wrap pl-1">
                  <span className="text-xs font-mono text-stone-500 dark:text-zinc-400">
                    {t('common.selected', {
                      selectedInFilteredLength: selectedInFiltered.length,
                    })}
                  </span>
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
                  <button
                    type="button"
                    disabled={batchBusy}
                    onClick={() => setSelectedIds([])}
                    className="text-xs text-stone-400 hover:text-stone-700 dark:hover:text-zinc-200 cursor-pointer"
                  >
                    {t('common.clearSelection')}
                  </button>
                </div>
              )}
            </div>

            {/* Minimal Search Input */}
            <div className="relative w-full lg:w-64 shrink-0">
              <Search
                className="size-3.5 text-stone-400 dark:text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <Input
                size="sm"
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                placeholder={t('deadTracks.searchTitleArtistAlbum')}
                className={cn(
                  'pl-8.5 rounded-full bg-white dark:bg-zinc-900 border-stone-200/85 dark:border-zinc-800',
                  searchText && 'pr-7',
                )}
              />
              {searchText && (
                <button
                  type="button"
                  onClick={() => setSearchText('')}
                  aria-label={t('common.clear')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 size-4 rounded-full grid place-items-center text-stone-400 hover:text-stone-700 dark:text-zinc-500 dark:hover:text-zinc-200 cursor-pointer"
                >
                  <X className="size-3" />
                </button>
              )}
            </div>
          </div>

          {/* 3. Precision Track Inspection Cards + Smooth Inline Accordion Replacement */}
          {loading ? (
            <FindingsSkeleton />
          ) : hasNeverScanned ? (
            <section className="rounded-2xl bg-white dark:bg-zinc-900 border border-stone-200/85 dark:border-zinc-800 p-8 shadow-[0_2px_12px_rgba(20,20,19,0.03)]">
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
            </section>
          ) : filteredFindings.length === 0 ? (
            <section className="rounded-2xl bg-white dark:bg-zinc-900 border border-stone-200/85 dark:border-zinc-800 p-8 shadow-[0_2px_12px_rgba(20,20,19,0.03)]">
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
            </section>
          ) : (
            <section className="rounded-2xl bg-white dark:bg-zinc-900 border border-stone-200/85 dark:border-zinc-800 shadow-[0_2px_12px_rgba(20,20,19,0.03)] divide-y divide-stone-100 dark:divide-zinc-800/80 overflow-hidden">
              {filteredFindings.length > 2 && (
                <div className="px-5 py-2.5 bg-stone-50/55 dark:bg-zinc-950/40 flex items-center justify-between gap-3">
                  <div className="inline-flex items-center gap-2.5">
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
                      className="text-xs text-stone-500 dark:text-zinc-400 hover:text-[#141413] dark:hover:text-zinc-200 cursor-pointer select-none"
                    >
                      {t('deadTracks.selectAllInList', {
                        filteredFindingsLength: filteredFindings.length,
                      })}
                    </button>
                  </div>
                </div>
              )}

              {filteredFindings.map((finding) => {
                const reasonEntry = REASON_META[finding.reason];
                const reasonLabel = reasonEntry ? t(reasonEntry.key) : finding.reason;
                const statusEntry = STATUS_META[finding.status];
                const statusMeta = statusEntry
                  ? { label: t(statusEntry.key), tone: statusEntry.tone }
                  : { label: finding.status, tone: 'neutral' as SemanticTone };
                const isSelected = selectedSet.has(finding.id);
                const isBusy = busyFindingId === finding.id || batchBusy;
                const isOpen = finding.status === 'OPEN';
                const isDrawerOpen = replaceModalFinding?.id === finding.id;
                const diagnosticTooltip = finding.detail
                  ? `${localizeDeadDetail(finding.detail, isEn)} · ${formatShortDateTime(finding.lastDetectedAt)}`
                  : formatShortDateTime(finding.lastDetectedAt);

                return (
                  <article
                    key={finding.id}
                    className={cn(
                      'group/row transition-colors',
                      isSelected
                        ? 'bg-stone-50/90 dark:bg-zinc-800/40'
                        : isDrawerOpen
                          ? 'bg-white dark:bg-zinc-900'
                          : 'hover:bg-stone-50/55 dark:hover:bg-zinc-800/20',
                    )}
                  >
                    {/* Main Precision Row */}
                    <div className="px-4 py-4 sm:px-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                      {/* Left: Checkbox (subtle reveal) + Vinyl Sleeve + Swiss 2-Line Metadata */}
                      <div className="flex items-center gap-3.5 min-w-0 flex-1">
                        <ClinicCheckbox
                          checked={isSelected}
                          disabled={batchBusy}
                          onChange={() => toggleSelectOne(finding.id)}
                          ariaLabel={t('common.select', { trackTitle: finding.track.title })}
                          className={cn(
                            'transition-opacity',
                            isSelected || selectedInFiltered.length > 0
                              ? 'opacity-100'
                              : 'opacity-40 group-hover/row:opacity-100',
                          )}
                        />

                        <ClinicCover
                          coverUrl={finding.track.coverUrl}
                          title={finding.track.title}
                          status={finding.status}
                        />

                        <div className="min-w-0 flex-1 space-y-1">
                          {/* Line 1: Title + Hairline Reason Tag + Duration */}
                          <div className="flex items-center gap-2 flex-wrap">
                            <span
                              className={cn(
                                'text-[14.5px] font-semibold tracking-tight leading-snug truncate',
                                finding.status === 'IGNORED'
                                  ? 'text-stone-400 dark:text-zinc-500 line-through'
                                  : 'text-[#141413] dark:text-zinc-100',
                              )}
                            >
                              {finding.track.title}
                            </span>

                            <span
                              title={diagnosticTooltip}
                              className="inline-flex items-center px-1.5 py-[1px] rounded text-[11px] font-medium border border-[#c94a22]/30 text-[#c94a22] dark:border-[#e86b3c]/35 dark:text-[#f09a75] whitespace-nowrap shrink-0"
                            >
                              {reasonLabel}
                            </span>

                            {(statusFilter === 'ALL' || !isOpen) && (
                              <Pill tone={statusMeta.tone}>{statusMeta.label}</Pill>
                            )}

                            {finding.track.durationMs ? (
                              <span className="text-[12px] font-mono tabular-nums text-stone-400 dark:text-zinc-500">
                                {formatDuration(finding.track.durationMs)}
                              </span>
                            ) : null}

                            <TrackOpenLinks track={finding.track} compact />
                          </div>

                          {/* Line 2: Clean Single-Line Artists · Album · Platform「Playlist」 */}
                          <div
                            title={diagnosticTooltip}
                            className="flex items-center gap-1.5 text-[12.5px] text-stone-500 dark:text-zinc-400 truncate"
                          >
                            <span className="truncate">
                              {finding.track.artists.join(' / ') || t('common.unknownArtist')}
                              {finding.track.album ? ` · ${finding.track.album}` : ''}
                            </span>
                            <span className="text-stone-300 dark:text-zinc-700 shrink-0">·</span>
                            <span className="inline-flex items-center gap-1 shrink-0 text-stone-600 dark:text-zinc-300">
                              <PlatformLogo platform={finding.platform} className="size-3.5 shrink-0" />
                              <span>{getPlatformLabel(finding.platform, isEn)}</span>
                              <span className="truncate max-w-[180px] text-stone-500 dark:text-zinc-400">
                                「{finding.playlistName}」
                              </span>
                            </span>
                          </div>

                          {/* Replacement Stamp (when resolved) */}
                          {finding.status === 'REPLACED' && finding.replacementTrack && (
                            <div className="pt-1 inline-flex items-center gap-1.5 flex-wrap text-xs text-[#26664c] dark:text-emerald-400">
                              <CheckCircle2 className="size-3.5 shrink-0" aria-hidden="true" />
                              <span className="font-medium">{t('deadTracks.replacedWith')}</span>
                              <span className="text-[#141413] dark:text-zinc-100 font-medium">
                                {finding.replacementTrack.title}
                              </span>
                              <span className="text-stone-400">
                                ({finding.replacementTrack.artists.join(' / ')})
                              </span>
                              <ArrowRight className="size-3 text-stone-400 shrink-0" aria-hidden="true" />
                              <PlatformLogo
                                platform={finding.replacementTrack.platform}
                                className="size-3.5 shrink-0"
                              />
                              {finding.replacementPlaylistName && (
                                <span className="text-stone-500 dark:text-zinc-400">
                                  {finding.replacementPlaylistName}
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Right: Signal-Break Waveform + Crisp Pill Actions */}
                      <div className="flex items-center gap-2.5 shrink-0 pl-8 lg:pl-0 flex-wrap">
                        <SignalBreakGlyph active={isDrawerOpen} />

                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => openReplaceModal(finding)}
                          className={cn(
                            'inline-flex items-center justify-center gap-1.5 h-8 px-4 rounded-full text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50',
                            isDrawerOpen
                              ? 'bg-[#c94a22] text-white hover:bg-[#b5401b]'
                              : isOpen
                                ? 'bg-[#141413] text-white hover:bg-[#c94a22] dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-[#e86b3c] dark:hover:text-white'
                                : 'bg-white dark:bg-zinc-900 text-stone-700 dark:text-zinc-200 border border-stone-200 dark:border-zinc-700 hover:bg-stone-50 dark:hover:bg-zinc-800',
                          )}
                        >
                          <span>{t('deadTracks.findAlternatives')}</span>
                        </button>

                        {finding.status === 'OPEN' && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleToggleStatus(finding, 'IGNORED')}
                            className="h-8 px-3.5 rounded-full border border-stone-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:bg-stone-50 dark:hover:bg-zinc-800 text-xs font-medium text-stone-600 dark:text-zinc-300 transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
                          >
                            {t('deadTracks.ignore')}
                          </button>
                        )}

                        {finding.status === 'IGNORED' && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleToggleStatus(finding, 'OPEN')}
                            className="h-8 px-3.5 rounded-full border border-stone-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:bg-stone-50 dark:hover:bg-zinc-800 text-xs font-medium text-stone-600 dark:text-zinc-300 inline-flex items-center gap-1 transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
                          >
                            <RotateCcw className="size-3" aria-hidden="true" />
                            {t('deadTracks.reopen')}
                          </button>
                        )}

                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleDeleteFinding(finding)}
                          title={t('deadTracks.deleteRecord')}
                          aria-label={t('deadTracks.deleteRecord')}
                          className="size-8 rounded-full inline-grid place-items-center text-stone-300 dark:text-zinc-600 hover:text-[#c94a22] hover:bg-stone-100 dark:hover:bg-zinc-800 opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100 transition-all cursor-pointer disabled:opacity-40"
                        >
                          <Trash2 className="size-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>

                    {/* Smooth Inline Accordion Replacement Drawer (Mock B Signature) */}
                    {isDrawerOpen && (
                      <div className="px-4 sm:px-5 pb-4 pt-0.5 animate-ts-panel">
                        <div className="rounded-xl border border-stone-200/80 dark:border-zinc-800 bg-stone-50/70 dark:bg-zinc-950/60 overflow-hidden">
                          {/* Drawer Header: Match Count + Target Picker + Inline Search + Close */}
                          <div className="px-4 py-2.5 border-b border-stone-200/70 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-2.5">
                            <div className="flex items-center gap-2 text-xs text-stone-500 dark:text-zinc-400">
                              {altSearching ? (
                                <span className="inline-flex items-center gap-1.5 text-stone-600 dark:text-zinc-300">
                                  <Loader2 className="size-3.5 animate-spin text-[#c94a22]" />
                                  <span>{t('deadTracks.searchingPlayableAlternativesAnd')}</span>
                                </span>
                              ) : altResult ? (
                                <span className="font-medium text-stone-600 dark:text-zinc-300">
                                  {t('deadTracks.inlineCandidatesHeader', {
                                    count: altResult.candidates.length,
                                  })}
                                </span>
                              ) : (
                                <span>{t('deadTracks.playableAlternatives')}</span>
                              )}
                            </div>

                            <div className="flex items-center gap-2 flex-wrap">
                              <div className="w-[180px]">
                                <Select
                                  size="sm"
                                  value={altTargetAccountId}
                                  options={modalAccountOptions}
                                  onValueChange={handleSwitchTargetAccount}
                                  disabled={replacingTrackId !== null}
                                  aria-label={t('deadTracks.searchTargetAccount')}
                                  className="bg-white dark:bg-zinc-900 border-stone-200/85"
                                />
                              </div>

                              {isCrossPlatformTarget && (
                                <div className="w-[180px]">
                                  <Select
                                    size="sm"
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
                                    aria-label={t('deadTracks.targetPlaylist')}
                                    className="bg-white dark:bg-zinc-900 border-stone-200/85"
                                  />
                                </div>
                              )}

                              <form
                                className="flex items-center gap-1.5"
                                onSubmit={(e) => {
                                  e.preventDefault();
                                  void runAlternativeSearch(
                                    finding,
                                    altTargetAccountId,
                                    altQuery,
                                    isCrossPlatformTarget
                                      ? altTargetPlaylistId || undefined
                                      : finding.playlistId,
                                  );
                                }}
                              >
                                <Input
                                  size="sm"
                                  value={altQuery}
                                  onChange={(e) => setAltQuery(e.target.value)}
                                  placeholder={t('deadTracks.enterTitleArtistOr')}
                                  className="w-44 bg-white dark:bg-zinc-900 border-stone-200/85"
                                  disabled={altSearching || replacingTrackId !== null}
                                />
                                <Button
                                  type="submit"
                                  variant="secondary"
                                  size="xs"
                                  loading={altSearching}
                                  disabled={replacingTrackId !== null}
                                >
                                  {!altSearching && <Search className="size-3" aria-hidden="true" />}
                                </Button>
                              </form>

                              {!isCrossPlatformTarget && (
                                <label className="inline-flex items-center gap-1.5 text-[11px] text-stone-500 dark:text-zinc-400 cursor-pointer select-none pl-1">
                                  <Switch
                                    checked={altRemoveOriginal}
                                    onChange={setAltRemoveOriginal}
                                    ariaLabel={t('deadTracks.automaticallyRemoveTheDead')}
                                    disabled={replacingTrackId !== null}
                                  />
                                  <span className="hidden xl:inline">
                                    {t('deadTracks.automaticallyRemoveTheDead')}
                                  </span>
                                </label>
                              )}

                              <button
                                type="button"
                                disabled={Boolean(replacingTrackId)}
                                onClick={closeReplaceModal}
                                aria-label={t('common.close')}
                                className="size-7 rounded-full inline-grid place-items-center text-stone-400 hover:text-[#141413] hover:bg-stone-200/60 dark:hover:text-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                              >
                                <X className="size-3.5" />
                              </button>
                            </div>
                          </div>

                          {/* Drawer Body: Precision Candidate Rows */}
                          {altError ? (
                            <div className="p-4">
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
                                        finding,
                                        altTargetAccountId,
                                        altQuery,
                                        isCrossPlatformTarget
                                          ? altTargetPlaylistId || undefined
                                          : finding.playlistId,
                                      )
                                    }
                                  >
                                    {t('common.retry')}
                                  </Button>
                                }
                              />
                            </div>
                          ) : altSearching ? (
                            <div className="py-7 flex items-center justify-center gap-2 text-xs text-stone-400 dark:text-zinc-500">
                              <Loader2 className="size-4 animate-spin text-[#c94a22]" />
                              <span>{t('deadTracks.searchingPlayableAlternativesAnd')}</span>
                            </div>
                          ) : !altResult || altResult.candidates.length === 0 ? (
                            <div className="px-4 py-6 text-center text-xs text-stone-500 dark:text-zinc-400">
                              {t('deadTracks.noPlayableAlternativesFound')} ·{' '}
                              {t('deadTracks.trySimplifyingYourSearch')}
                            </div>
                          ) : (
                            <div className="divide-y divide-stone-200/60 dark:divide-zinc-800/80 max-h-[300px] overflow-y-auto">
                              {altResult.candidates.slice(0, 8).map((cand, idx) => {
                                const isPlaying =
                                  Boolean(cand.track.previewUrl) &&
                                  playingPreviewUrl === cand.track.previewUrl;
                                const isThisReplacing = replacingTrackId === cand.track.trackId;
                                const scorePct = Math.round(cand.score * 100);
                                const isAlreadyInTarget = Boolean(cand.alreadyInTargetPlaylist);
                                const deltaSec = getDurationDeltaSec(
                                  finding.track.durationMs,
                                  cand.track.durationMs,
                                );

                                return (
                                  <div
                                    key={`${cand.track.trackId}-${idx}`}
                                    className="px-4 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 bg-white/80 dark:bg-zinc-900/70 hover:bg-white dark:hover:bg-zinc-900 transition-colors"
                                  >
                                    <div className="flex items-center gap-2.5 min-w-0 flex-1 text-[13px]">
                                      <PlatformLogo
                                        platform={cand.track.platform}
                                        className="size-3.5 shrink-0"
                                      />
                                      <span className="font-medium text-[#141413] dark:text-zinc-100 truncate">
                                        {cand.track.title}
                                      </span>
                                      <span className="text-stone-400 dark:text-zinc-500 truncate text-xs">
                                        · {cand.track.artists.join(' / ')}
                                      </span>
                                      <span className="hidden md:inline text-xs text-stone-400 dark:text-zinc-500 shrink-0">
                                        · {getPlatformLabel(cand.track.platform, isEn)}
                                      </span>
                                      <VersionBadge version={cand.versionType} />
                                      <span className="font-mono text-[11.5px] tabular-nums text-stone-400 dark:text-zinc-500 shrink-0">
                                        {formatDuration(cand.track.durationMs)}
                                        {deltaSec !== null && Math.abs(deltaSec) >= 2
                                          ? ` (${deltaSec > 0 ? `+${deltaSec}s` : `${deltaSec}s`})`
                                          : ''}
                                      </span>
                                      <span
                                        className={cn(
                                          'font-mono text-[11px] font-semibold tabular-nums shrink-0',
                                          cand.score >= 0.8
                                            ? 'text-[#26664c] dark:text-emerald-400'
                                            : 'text-stone-400',
                                        )}
                                      >
                                        {scorePct}%
                                      </span>
                                      {isAlreadyInTarget && (
                                        <Pill tone="success">
                                          {t('deadTracks.alreadyInTargetPlaylist')}
                                        </Pill>
                                      )}
                                    </div>

                                    <div className="flex items-center gap-2 shrink-0">
                                      {cand.track.previewUrl && (
                                        <button
                                          type="button"
                                          onClick={() => togglePreviewAudio(cand.track.previewUrl!)}
                                          title={
                                            isPlaying
                                              ? t('common.pausePreview')
                                              : t('common.play30sPreview')
                                          }
                                          className={cn(
                                            'size-7 rounded-full border inline-grid place-items-center transition-colors cursor-pointer',
                                            isPlaying
                                              ? 'border-[#c94a22]/40 text-[#c94a22] bg-[#c94a22]/8'
                                              : 'border-stone-200 dark:border-zinc-700 text-stone-500 hover:text-[#141413] dark:hover:text-zinc-100 bg-white dark:bg-zinc-900',
                                          )}
                                        >
                                          {isPlaying ? (
                                            <Pause className="size-3" />
                                          ) : (
                                            <Play className="size-3 translate-x-[0.5px]" />
                                          )}
                                        </button>
                                      )}

                                      <button
                                        type="button"
                                        disabled={
                                          (replacingTrackId !== null && !isThisReplacing) ||
                                          (isCrossPlatformTarget && !altTargetPlaylistId)
                                        }
                                        onClick={() => void handleConfirmReplace(cand.track)}
                                        className={cn(
                                          'h-7 px-3.5 rounded-full text-xs font-medium border transition-colors inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45 whitespace-nowrap',
                                          idx === 0 && !isAlreadyInTarget
                                            ? 'bg-[#141413] text-white border-[#141413] hover:bg-[#c94a22] hover:border-[#c94a22] dark:bg-zinc-100 dark:text-zinc-900 dark:border-zinc-100'
                                            : 'bg-white dark:bg-zinc-900 text-stone-700 dark:text-zinc-200 border-stone-200 dark:border-zinc-700 hover:border-stone-400',
                                        )}
                                      >
                                        {isThisReplacing && (
                                          <Loader2 className="size-3 animate-spin" />
                                        )}
                                        <span>
                                          {isAlreadyInTarget
                                            ? t('deadTracks.existsMarkResolved')
                                            : isCrossPlatformTarget
                                              ? t('deadTracks.rescueToPlaylist')
                                              : t('deadTracks.inlineSwapOneClick')}
                                        </span>
                                      </button>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      </div>
                    )}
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
                  <Layers className="size-3.5 text-[#c94a22] dark:text-[#ee8358]" aria-hidden="true" />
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
                          'p-3.5 rounded-xl border text-left flex flex-col gap-2 cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c94a22]/35',
                          active
                            ? 'border-[#141413] dark:border-zinc-200 bg-stone-50/70 dark:bg-zinc-800/50'
                            : 'border-stone-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-900 hover:border-stone-300 dark:hover:border-zinc-700',
                        )}
                      >
                        <div className="flex items-center justify-between gap-2 w-full">
                          <span className="text-xs font-medium text-[#141413] dark:text-zinc-100 leading-snug">
                            {opt.title}
                          </span>
                          <span
                            className={cn(
                              'size-4 rounded-full border inline-grid place-items-center shrink-0',
                              active
                                ? 'border-[#141413] dark:border-zinc-100 bg-[#141413] dark:bg-zinc-100 text-white dark:text-zinc-900'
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
    </div>
  );
}
