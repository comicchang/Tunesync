import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  ArrowUpDown,
  CalendarClock,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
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

/** Dark anodized diagnostic vinyl platter for the Signal Rescue Mastering Console */
function RescueVinylPlatter({
  finding,
  isSwapping,
  isAuditioningCandidate,
}: {
  finding: DeadTrackFindingDto;
  isSwapping: boolean;
  isAuditioningCandidate: boolean;
}) {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [finding.track.coverUrl]);

  const isHealthyResolved = finding.status === 'REPLACED' || finding.status === 'RECOVERED';
  const isIgnored = finding.status === 'IGNORED';
  // Calibrated platter geometry: parked outside rim (-21deg), wide clear while swapping (-28deg)
  const armAngle = isSwapping ? -28 : isAuditioningCandidate ? -12 : -21;

  return (
    <div className="relative mx-auto w-[216px] sm:w-[232px] h-[204px] sm:h-[220px] flex items-center justify-center select-none">
      {/* Stationary Recessed Dark Anodized Platter Bed */}
      <div
        className={cn(
          'relative size-[188px] sm:size-[204px] rounded-full p-[8px] transition-all duration-300',
          'bg-gradient-to-b from-[#34343a] via-[#222227] to-[#17171a] border border-white/[0.1]',
          isHealthyResolved
            ? 'shadow-[0_0_0_1px_rgba(52,211,153,0.28),0_14px_32px_rgba(0,0,0,0.55)]'
            : isIgnored
              ? 'opacity-60 grayscale-[55%] shadow-[0_10px_24px_rgba(0,0,0,0.45)]'
              : 'shadow-[0_0_0_1px_rgba(249,115,76,0.22),0_14px_32px_rgba(0,0,0,0.55)]',
        )}
      >
        {/* Technics-style Machined Strobe Pitch Ring */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-[2px] rounded-full opacity-55"
          style={{
            background:
              'repeating-conic-gradient(from 0deg, rgba(255,255,255,0.28) 0deg 1.5deg, transparent 1.5deg 6deg)',
            WebkitMaskImage: 'radial-gradient(circle, transparent 92%, black 93%, black 100%)',
            maskImage: 'radial-gradient(circle, transparent 92%, black 93%, black 100%)',
          }}
        />

        {/* Swappable Vinyl Disc Wrapper (re-mounts cleanly on finding.id for disc-drop animation) */}
        <div key={finding.id} className="size-full rounded-full animate-ts-deck-load-a">
          <div
            className="relative size-full rounded-full overflow-hidden shadow-[inset_0_2px_12px_rgba(0,0,0,0.85)]"
            style={{
              background:
                'repeating-radial-gradient(circle at 50% 50%, #111113 0px, #111113 2.1px, #1e1e21 2.9px, #0b0b0c 4.1px)',
              animation: 'ts-vinyl-spin 7.2s linear infinite',
              animationPlayState: isAuditioningCandidate ? 'running' : 'paused',
              willChange: 'transform',
            }}
          >
            {/* Specular sheen across vinyl grooves */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 rounded-full"
              style={{
                background:
                  'conic-gradient(from 25deg, rgba(255,255,255,0.15) 0deg, transparent 48deg, transparent 168deg, rgba(255,255,255,0.11) 208deg, transparent 262deg, rgba(255,255,255,0.15) 360deg)',
              }}
            />

            {/* Center Circular Album Artwork (desaturated when OPEN fault, vivid when repaired) */}
            <div className="absolute inset-0 m-auto size-[80px] sm:size-[88px] rounded-full overflow-hidden ring-[3px] ring-[#0c0c0e] bg-[#242429] shadow-[0_3px_14px_rgba(0,0,0,0.65)] grid place-items-center">
              {finding.track.coverUrl && !imgFailed ? (
                <img
                  src={finding.track.coverUrl}
                  alt={finding.track.title}
                  referrerPolicy="no-referrer"
                  onError={() => setImgFailed(true)}
                  className={cn(
                    'size-full object-cover transition-all duration-300',
                    finding.status === 'OPEN' && 'grayscale-[72%] contrast-[1.06] opacity-90',
                    isIgnored && 'grayscale opacity-55',
                  )}
                />
              ) : (
                <div className="size-full flex flex-col items-center justify-center gap-1 bg-gradient-to-br from-zinc-100 to-zinc-300 text-zinc-800 px-2">
                  <PlatformLogo platform={finding.platform} className="size-6" />
                  <span className="text-[8px] font-mono uppercase tracking-wider text-zinc-500">
                    33⅓ RPM
                  </span>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Articulated Brushed-Silver S-Tonearm */}
      <svg
        aria-hidden="true"
        viewBox="0 0 92 178"
        className="pointer-events-none absolute -top-1 -right-2 sm:-right-3 w-[80px] sm:w-[86px] h-[156px] sm:h-[168px] z-[4] overflow-visible drop-shadow-[0_6px_12px_rgba(0,0,0,0.55)]"
      >
        <defs>
          <linearGradient id="rescue-arm-metal" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#a1a1aa" />
            <stop offset="45%" stopColor="#f4f4f5" />
            <stop offset="100%" stopColor="#71717a" />
          </linearGradient>
          <radialGradient id="rescue-pivot-base" cx="38%" cy="32%" r="68%">
            <stop offset="0%" stopColor="#52525b" />
            <stop offset="55%" stopColor="#27272a" />
            <stop offset="100%" stopColor="#141417" />
          </radialGradient>
        </defs>

        <circle
          cx="58"
          cy="30"
          r="20"
          fill="url(#rescue-pivot-base)"
          stroke="rgba(255,255,255,0.14)"
          strokeWidth="1.2"
        />
        <circle
          cx="58"
          cy="30"
          r="13"
          fill="#18181b"
          stroke="rgba(255,255,255,0.12)"
          strokeWidth="1"
        />

        <g
          style={{
            transformOrigin: '58px 30px',
            transform: `rotate(${armAngle}deg)`,
            transition: 'transform 520ms cubic-bezier(0.22, 1, 0.36, 1)',
          }}
        >
          <rect
            x="52.5"
            y="7.5"
            width="11"
            height="13"
            rx="2.5"
            fill="#52525b"
            stroke="#a1a1aa"
            strokeWidth="0.7"
          />
          <circle cx="58" cy="30" r="5.5" fill="#d4d4d8" stroke="#3f3f46" strokeWidth="1" />
          <path
            d="M 58 34 L 58 84 C 58 104 49 116 34 128 L 24 136"
            fill="none"
            stroke="url(#rescue-arm-metal)"
            strokeWidth="4.2"
            strokeLinecap="round"
          />
          <g transform="translate(17 132) rotate(38)">
            <rect
              x="-4"
              y="-3"
              width="12"
              height="20"
              rx="2.5"
              fill="#09090b"
              stroke="#71717a"
              strokeWidth="0.9"
            />
            <rect x="6" y="1" width="6" height="2" rx="1" fill="#d4d4d8" />
            <circle
              cx="2"
              cy="14"
              r="1.6"
              fill={
                isHealthyResolved || isAuditioningCandidate
                  ? '#34d399'
                  : finding.status === 'OPEN'
                    ? '#f9734c'
                    : '#52525b'
              }
            />
          </g>
        </g>
      </svg>
    </div>
  );
}

function FindingsSkeleton() {
  return (
    <div className="rounded-[28px] bg-[#18181c] border border-white/[0.08] p-6 sm:p-8 space-y-6 animate-pulse">
      <div className="flex items-center justify-between gap-4 pb-5 border-b border-white/[0.06]">
        <div className="space-y-2.5 flex-1 max-w-md">
          <div className="h-7 w-40 rounded bg-white/[0.08]" />
          <div className="h-2 w-full rounded-full bg-white/[0.06]" />
        </div>
        <div className="flex items-center gap-4">
          <div className="h-9 w-16 rounded-lg bg-white/[0.06]" />
          <div className="h-9 w-24 rounded-lg bg-white/[0.06]" />
        </div>
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-[0.85fr_1.15fr] gap-6 items-center">
        <div className="flex flex-col items-center gap-4">
          <div className="size-[196px] rounded-full bg-white/[0.06]" />
          <div className="h-14 w-64 rounded-xl bg-white/[0.05]" />
        </div>
        <div className="space-y-2.5">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-14 rounded-xl bg-white/[0.05]" />
          ))}
        </div>
      </div>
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

  // Active finding mounted on the dark Signal Rescue Console + replacement patch bay state
  const [activeFindingId, setActiveFindingId] = useState<string | null>(null);
  const [isSwappingRescueDisc, setIsSwappingRescueDisc] = useState(false);
  const rescueSwapTimerRef = useRef<number | null>(null);
  const prevRescueFindingIdRef = useRef<string | null>(null);
  const rescueQueueRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const altCacheRef = useRef<Map<string, DeadTrackAlternativesDto>>(new Map());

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

  useEffect(() => {
    return () => {
      if (rescueSwapTimerRef.current !== null) {
        window.clearTimeout(rescueSwapTimerRef.current);
      }
    };
  }, []);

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
    (previewUrl: string, forcePlay = false) => {
      if (!forcePlay && playingPreviewUrl === previewUrl) {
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

      const cacheKey = `${finding.id}|${resolvedAccountId}|${resolvedPlaylistId ?? ''}|${customQuery ?? ''}`;
      const cached = altCacheRef.current.get(cacheKey);
      if (cached) {
        setAltError(null);
        setAltSearching(false);
        setAltResult(cached);
        return;
      }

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
        altCacheRef.current.set(cacheKey, res);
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
        togglePreviewAudio(tr.previewUrl, true);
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
          togglePreviewAudio(res.previewUrl, true);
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

  const activeFindingIndex = useMemo(() => {
    if (filteredFindings.length === 0) return -1;
    if (activeFindingId) {
      const idx = filteredFindings.findIndex((f) => f.id === activeFindingId);
      if (idx >= 0) return idx;
    }
    return 0;
  }, [filteredFindings, activeFindingId]);

  const activeFinding = activeFindingIndex >= 0 ? filteredFindings[activeFindingIndex]! : null;

  // Stop audio whenever switching top-level tabs
  useEffect(() => {
    stopPreviewAudio();
    setAuditPreviewKey(null);
  }, [activeTab, stopPreviewAudio]);

  // Mount active finding onto the dark Signal Rescue Console & auto-load alternatives into the Patch Bay
  useEffect(() => {
    if (activeTab !== 'findings') return;
    if (!activeFinding) {
      prevRescueFindingIdRef.current = null;
      setReplaceModalFinding(null);
      setAltResult(null);
      setAltError(null);
      setAltSearching(false);
      return;
    }

    const prevId = prevRescueFindingIdRef.current;
    if (prevId === activeFinding.id) {
      setReplaceModalFinding(activeFinding);
      return;
    }

    if (prevId) {
      stopPreviewAudio();
      setIsSwappingRescueDisc(true);
      if (rescueSwapTimerRef.current !== null) {
        window.clearTimeout(rescueSwapTimerRef.current);
      }
      rescueSwapTimerRef.current = window.setTimeout(() => {
        setIsSwappingRescueDisc(false);
      }, 320);
    }
    prevRescueFindingIdRef.current = activeFinding.id;

    const defaultQuery = getDefaultAltQuery(activeFinding);
    altQueryRef.current = defaultQuery;
    setReplaceModalFinding(activeFinding);
    setAltTargetAccountId(activeFinding.accountId);
    setAltTargetPlaylists([]);
    setAltTargetPlaylistId('');
    setAltQuery(defaultQuery);
    setAltRemoveOriginal(true);
    setAltError(null);
    setAltResult(null);

    const queueBtn = rescueQueueRefs.current.get(activeFinding.id);
    if (queueBtn) {
      queueBtn.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
    }

    if (activeFinding.status === 'OPEN') {
      void runAlternativeSearch(
        activeFinding,
        activeFinding.accountId,
        defaultQuery,
        activeFinding.playlistId,
      );
    } else {
      setAltSearching(false);
    }
  }, [activeTab, activeFinding, runAlternativeSearch, stopPreviewAudio]);

  const navigateFinding = useCallback(
    (delta: number) => {
      if (filteredFindings.length <= 1) return;
      const nextIdx =
        (activeFindingIndex + delta + filteredFindings.length) % filteredFindings.length;
      setActiveFindingId(filteredFindings[nextIdx]!.id);
    },
    [filteredFindings, activeFindingIndex],
  );

  // Keyboard navigation Left / Right between faulty records on the Rescue Console
  useEffect(() => {
    if (
      activeTab !== 'findings' ||
      filteredFindings.length <= 1 ||
      scheduleModalOpen ||
      targetScanOpen
    ) {
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        navigateFinding(-1);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        navigateFinding(1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeTab, filteredFindings.length, scheduleModalOpen, targetScanOpen, navigateFinding]);

  return (
    <div className="space-y-5 animate-ts-page">
      <PageTabs<MonitorTab>
        value={activeTab}
        onChange={setActiveTab}
        ariaLabel={t('deadTracks.deadTrackMonitorViews')}
        options={[
          {
            value: 'findings',
            label: t('deadTracks.deadTracks'),
            icon: ShieldAlert,
            badge: summary.open > 0 ? summary.open : undefined,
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
          <>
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
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={accounts.length === 0 || isScanning}
                  onClick={openTargetScanModal}
                >
                  {t('deadTracks.scanSinglePlaylist')}
                </Button>
                <Button
                  variant="primary"
                  size="sm"
                  loading={isScanning}
                  disabled={accounts.length === 0 || isScanning}
                  onClick={() => void handleRunScanNow()}
                >
                  {isScanning ? t('deadTracks.scanning') : t('deadTracks.scanNow')}
                </Button>
              </>
            ) : (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => openScheduleModal('settings')}
              >
                <CalendarClock className="size-3.5" aria-hidden="true" />
                {t('deadTracks.scheduleSettingsBtn')}
              </Button>
            )}
          </>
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
              onStopPreview={() => {
                stopPreviewAudio();
                setAuditPreviewKey(null);
              }}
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

      {/* Sub-tab 1: Dark Anodized Hi-Fi Signal Rescue Mastering Console */}
      {activeTab === 'findings' && (
        <div className="space-y-4 animate-ts-page">
          {/* 1. Compact Pure-White Filter & Batch Strip */}
          <div className="rounded-2xl bg-white dark:bg-zinc-900 border border-stone-200/85 dark:border-zinc-800 shadow-[0_1px_4px_rgba(20,20,19,0.03)] px-3.5 sm:px-4 py-2.5 flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
            <div className="flex items-center gap-2 flex-wrap">
              <div className="inline-flex flex-wrap items-center gap-0.5 p-0.5 rounded-full bg-stone-100/90 dark:bg-zinc-950 border border-stone-200/70 dark:border-zinc-800">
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
                          ? 'bg-[#141413] text-white dark:bg-zinc-100 dark:text-zinc-900 font-semibold'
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
                              : active
                                ? 'bg-white/20 text-white dark:bg-zinc-900/15 dark:text-zinc-900'
                                : 'bg-stone-200/80 dark:bg-zinc-800 text-stone-600 dark:text-zinc-300',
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
                <div className="w-[158px]">
                  <Select
                    size="sm"
                    value={platformFilter}
                    options={platformSelectOptions}
                    onValueChange={(val) => setPlatformFilter(val as Platform | 'ALL')}
                    aria-label={t('common.allPlatforms')}
                    className="rounded-full bg-white dark:bg-zinc-900 border-stone-200/85 dark:border-zinc-800"
                  />
                </div>
              )}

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

          {/* 2. HERO: Matte Anodized Dark Aluminum Signal Rescue Mastering Console */}
          {loading ? (
            <FindingsSkeleton />
          ) : (
            <section className="relative rounded-[28px] bg-gradient-to-b from-[#202024] via-[#18181c] to-[#121215] border border-white/[0.08] ring-1 ring-black/50 shadow-[0_22px_54px_rgba(14,14,18,0.24),inset_0_1px_0_rgba(255,255,255,0.09)] px-5 sm:px-8 pt-5 pb-6 overflow-hidden text-zinc-100">
              {/* Top brushed-metal specular rim & 4 titanium corner screws */}
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-10 top-0 h-px bg-gradient-to-r from-transparent via-white/20 to-transparent"
              />
              <span
                aria-hidden="true"
                className="pointer-events-none absolute top-3.5 left-3.5 size-[7px] rounded-full bg-[#2a2a30] border border-black/60 shadow-[inset_0_1px_2px_rgba(255,255,255,0.16)]"
              />
              <span
                aria-hidden="true"
                className="pointer-events-none absolute top-3.5 right-3.5 size-[7px] rounded-full bg-[#2a2a30] border border-black/60 shadow-[inset_0_1px_2px_rgba(255,255,255,0.16)]"
              />
              <span
                aria-hidden="true"
                className="pointer-events-none absolute bottom-3.5 left-3.5 size-[7px] rounded-full bg-[#2a2a30] border border-black/60 shadow-[inset_0_1px_2px_rgba(255,255,255,0.16)]"
              />
              <span
                aria-hidden="true"
                className="pointer-events-none absolute bottom-3.5 right-3.5 size-[7px] rounded-full bg-[#2a2a30] border border-black/60 shadow-[inset_0_1px_2px_rgba(255,255,255,0.16)]"
              />

              {/* Integrated Top Hardware Meter Bridge (99.95% Precision LED Gauge + Telemetry) */}
              <div className="pb-5 border-b border-white/[0.07] flex flex-col xl:flex-row xl:items-center justify-between gap-5">
                {/* Left: LED Health Readout + Precision Meter Scale */}
                <div className="flex-1 min-w-0 space-y-2.5">
                  <div className="flex items-baseline gap-3 flex-wrap">
                    <div className="inline-flex items-center gap-2.5">
                      <span
                        aria-hidden="true"
                        className={cn(
                          'size-2 rounded-full shrink-0',
                          summary.open > 0
                            ? 'bg-[#f9734c] shadow-[0_0_8px_rgba(249,115,76,0.85)]'
                            : 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.85)]',
                        )}
                      />
                      <span className="text-[26px] sm:text-[28px] font-bold font-mono tabular-nums tracking-[-0.03em] text-white leading-none">
                        {healthRateFormatted}
                      </span>
                    </div>
                    <span className="text-xs text-zinc-400">
                      {tracksScanned > 0
                        ? t('deadTracks.healthRateLabel', {
                            scanned: tracksScanned.toLocaleString(),
                          })
                        : t('deadTracks.healthRateUnscanned')}
                    </span>
                  </div>

                  {/* Recessed Precision LED Bar + Silkscreen Ticks */}
                  <div className="space-y-1.5">
                    <div className="h-[7px] w-full rounded-full bg-[#0b0b0e] border border-white/[0.06] p-[1px] overflow-hidden flex items-center gap-[3px] shadow-[inset_0_1px_3px_rgba(0,0,0,0.8)]">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-emerald-500/80 to-emerald-400 shadow-[0_0_10px_rgba(52,211,153,0.45)] transition-all duration-500"
                        style={{
                          width:
                            healthRatePct === null
                              ? '0%'
                              : summary.open > 0
                                ? `calc(${Math.max(4, Math.min(97.5, healthRatePct))}% - 7px)`
                                : '100%',
                        }}
                      />
                      {summary.open > 0 && (
                        <div
                          className="h-full rounded-full bg-[#f9734c] shadow-[0_0_10px_rgba(249,115,76,0.75)] transition-all duration-500 shrink-0"
                          style={{
                            width:
                              healthRatePct === null
                                ? '7px'
                                : `${Math.max(1.8, Math.min(96, 100 - healthRatePct))}%`,
                            minWidth: '7px',
                          }}
                        />
                      )}
                    </div>

                    <div aria-hidden="true" className="flex items-start justify-between px-[1px]">
                      {Array.from({ length: 37 }).map((_, idx) => (
                        <span
                          key={idx}
                          className={cn(
                            'w-px',
                            idx % 9 === 0
                              ? 'h-2 bg-zinc-500/80'
                              : idx % 3 === 0
                                ? 'h-1.5 bg-zinc-600/70'
                                : 'h-1 bg-zinc-700/60',
                          )}
                        />
                      ))}
                    </div>
                  </div>
                </div>

                {/* Right: Compact Hardware Telemetry + Schedule Switch */}
                <div className="flex flex-wrap sm:flex-nowrap items-center gap-4 sm:gap-5 xl:pl-6 xl:border-l border-white/[0.07] shrink-0">
                  <button
                    type="button"
                    onClick={() => setStatusFilter('OPEN')}
                    className="text-left group cursor-pointer focus:outline-none"
                  >
                    <div className="text-[10.5px] text-zinc-500 group-hover:text-zinc-300 transition-colors">
                      {t('deadTracks.gaugePending')}
                    </div>
                    <div
                      className={cn(
                        'mt-0.5 text-[18px] font-bold font-mono tabular-nums leading-none',
                        summary.open > 0 ? 'text-[#f9734c]' : 'text-zinc-200',
                      )}
                    >
                      {summary.open.toLocaleString()}
                    </div>
                  </button>

                  <span className="hidden sm:inline-block h-7 w-px bg-white/[0.07]" aria-hidden="true" />

                  <button
                    type="button"
                    onClick={() => setStatusFilter(summary.replaced > 0 ? 'REPLACED' : 'RECOVERED')}
                    className="text-left group cursor-pointer focus:outline-none"
                  >
                    <div className="text-[10.5px] text-zinc-500 group-hover:text-zinc-300 transition-colors">
                      {t('deadTracks.gaugeRepaired')}
                    </div>
                    <div className="mt-0.5 text-[18px] font-bold font-mono tabular-nums leading-none text-emerald-400">
                      {repairedTotal.toLocaleString()}
                    </div>
                  </button>

                  <span className="hidden sm:inline-block h-7 w-px bg-white/[0.07]" aria-hidden="true" />

                  <button
                    type="button"
                    onClick={() => openScheduleModal('history')}
                    title={t('deadTracks.recentScanHistory')}
                    className="text-left rounded-[8px] bg-[#121215] hover:bg-[#19191f] border border-white/[0.08] px-2.5 py-1.5 transition-colors cursor-pointer"
                  >
                    <div className="text-[10px] text-zinc-500 flex items-center gap-1">
                      <span>{t('deadTracks.gaugeLastScan')}</span>
                      {historyCount > 0 && <span className="font-mono text-zinc-600">({historyCount})</span>}
                    </div>
                    <div className="mt-0.5 text-[13px] font-semibold font-mono tabular-nums text-zinc-200 leading-none">
                      {isScanning
                        ? t('deadTracks.scanning')
                        : status?.lastScan
                          ? formatCompactTime(status.lastScan.finishedAt)
                          : '—'}
                    </div>
                  </button>

                  <span className="hidden sm:inline-block h-7 w-px bg-white/[0.07]" aria-hidden="true" />

                  <div className="flex flex-col gap-1">
                    <button
                      type="button"
                      onClick={() => openScheduleModal('settings')}
                      className="text-left text-[10.5px] text-zinc-500 hover:text-zinc-200 transition-colors cursor-pointer"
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
                        className="font-mono text-[11px] font-medium text-zinc-400 hover:text-white cursor-pointer"
                      >
                        {status?.settings.enabled ? status.settings.timeOfDay : 'OFF'}
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              {/* Console Body: Never Scanned / Healthy All-Clear / Active Signal Rescue Bench */}
              {hasNeverScanned ? (
                <div className="py-12 px-4 text-center flex flex-col items-center justify-center gap-3">
                  <div className="size-12 rounded-2xl bg-[#121215] border border-white/[0.08] grid place-items-center text-zinc-400">
                    <Radar className="size-5" aria-hidden="true" />
                  </div>
                  <div className="space-y-1">
                    <div className="text-sm font-semibold text-white">
                      {t('deadTracks.noLibraryScansYet')}
                    </div>
                    <p className="text-xs text-zinc-400 max-w-md">
                      {t('deadTracks.scanYourPlaylistsTo')}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={accounts.length === 0 || isScanning}
                    onClick={() => void handleRunScanNow()}
                    className="mt-1 inline-flex items-center gap-2 h-9 px-4 rounded-[8px] text-xs font-medium text-zinc-100 bg-gradient-to-b from-[#2c2c33] to-[#1f1f25] hover:from-[#34343c] hover:to-[#25252c] border border-white/[0.11] shadow-[0_3px_0_#0a0a0c,inset_0_1px_0_rgba(255,255,255,0.12)] active:translate-y-[1px] transition-all cursor-pointer disabled:opacity-45"
                  >
                    <span className="w-1.5 h-3.5 rounded-[2px] bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.85)]" />
                    <span>{t('deadTracks.runFirstScan')}</span>
                  </button>
                </div>
              ) : !activeFinding ? (
                <div className="py-12 px-4 text-center flex flex-col items-center justify-center gap-3">
                  {/* Steady Healthy Emerald Sine-Wave OLED */}
                  <div className="rounded-xl bg-[#0d0d10] border border-white/[0.07] px-5 py-2.5 shadow-[inset_0_2px_6px_rgba(0,0,0,0.75)] flex items-center gap-3">
                    <span className="size-2 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.9)]" />
                    <svg viewBox="0 0 88 20" className="w-20 h-4 text-emerald-400" fill="none" aria-hidden="true">
                      <path
                        d="M2 10 Q10 2 18 10 T34 10 T50 10 T66 10 T86 10"
                        stroke="currentColor"
                        strokeWidth="1.6"
                        strokeLinecap="round"
                      />
                    </svg>
                    <span className="text-[11px] font-mono text-emerald-300 tracking-wider">
                      SIGNAL CLEAR
                    </span>
                  </div>
                  <div className="space-y-1">
                    <div className="text-sm font-semibold text-white">
                      {findings.length === 0
                        ? t('deadTracks.libraryIsHealthyNo')
                        : statusFilter === 'OPEN' && platformFilter === 'ALL' && !queryLower
                          ? t('deadTracks.noOpenDeadTracks')
                          : t('deadTracks.noDeadTracksMatch')}
                    </div>
                    <p className="text-xs text-zinc-400">
                      {findings.length === 0
                        ? t('deadTracks.allTracksInScanned')
                        : t('deadTracks.switchStatusOrPlatform')}
                    </p>
                  </div>
                  {findings.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setStatusFilter('ALL');
                        setPlatformFilter('ALL');
                        setSearchText('');
                      }}
                      className="mt-1 inline-flex items-center gap-2 h-8 px-3.5 rounded-[7px] text-xs font-medium text-zinc-200 bg-[#26262c] hover:bg-[#303038] border border-white/[0.1] transition-colors cursor-pointer"
                    >
                      {t('deadTracks.viewAllRecords')}
                    </button>
                  )}
                </div>
              ) : (() => {
                const reasonEntry = REASON_META[activeFinding.reason];
                const reasonLabel = reasonEntry ? t(reasonEntry.key) : activeFinding.reason;
                const isBusy = busyFindingId === activeFinding.id || batchBusy;
                const isOpen = activeFinding.status === 'OPEN';
                const isAuditioning = Boolean(playingPreviewUrl);

                return (
                  <div className="pt-6 grid grid-cols-1 lg:grid-cols-[0.86fr_1.14fr] gap-7 lg:gap-0 items-start">
                    {/* LEFT STAGE: Faulty Vinyl Diagnostic Deck */}
                    <div className="flex flex-col items-center text-center space-y-4 lg:pr-7 min-w-0">
                      {/* Channel Index + Fault Status + Platform */}
                      <div className="w-full flex items-center justify-between gap-2 text-xs">
                        <div className="inline-flex items-center gap-2 min-w-0">
                          <span className="font-mono font-semibold tabular-nums text-zinc-200">
                            {String(activeFindingIndex + 1).padStart(2, '0')} /{' '}
                            {String(filteredFindings.length).padStart(2, '0')}
                          </span>
                          <span className="text-zinc-600">·</span>
                          <span
                            className={cn(
                              'font-semibold truncate',
                              isOpen
                                ? 'text-[#f9734c]'
                                : activeFinding.status === 'IGNORED'
                                  ? 'text-zinc-400'
                                  : 'text-emerald-400',
                            )}
                          >
                            {reasonLabel}
                          </span>
                        </div>
                        <span className="inline-flex items-center gap-1.5 text-zinc-400 shrink-0 max-w-[170px]">
                          <PlatformLogo platform={activeFinding.platform} className="size-3.5 shrink-0" />
                          <span className="truncate">{activeFinding.playlistName}</span>
                        </span>
                      </div>

                      <RescueVinylPlatter
                        finding={activeFinding}
                        isSwapping={isSwappingRescueDisc}
                        isAuditioningCandidate={isAuditioning}
                      />

                      {/* Recessed OLED Track & Signal-Break Readout */}
                      <div className="w-full max-w-[330px] rounded-xl bg-[#0d0d10] border border-white/[0.07] px-4 py-3 shadow-[inset_0_2px_8px_rgba(0,0,0,0.75)] space-y-2 text-left">
                        <div className="flex items-center justify-between gap-2">
                          <h3
                            className={cn(
                              'text-[15px] font-bold truncate',
                              activeFinding.status === 'IGNORED'
                                ? 'text-zinc-500 line-through'
                                : 'text-white',
                            )}
                          >
                            {activeFinding.track.title}
                          </h3>
                          <SignalBreakGlyph active={isOpen} />
                        </div>

                        <div className="text-xs text-zinc-400 truncate">
                          <span>
                            {activeFinding.track.artists.join(' / ') || t('common.unknownArtist')}
                          </span>
                          {activeFinding.track.album && (
                            <>
                              <span className="mx-1 text-zinc-600">·</span>
                              <span className="text-zinc-300">{activeFinding.track.album}</span>
                            </>
                          )}
                          {activeFinding.track.durationMs ? (
                            <span className="font-mono tabular-nums text-zinc-500">
                              {' '}
                              · {formatDuration(activeFinding.track.durationMs)}
                            </span>
                          ) : null}
                        </div>

                        {activeFinding.detail && (
                          <div className="pt-1 border-t border-white/[0.06] text-[11px] font-mono text-zinc-500 truncate">
                            {localizeDeadDetail(activeFinding.detail, isEn)}
                          </div>
                        )}
                      </div>

                      {/* Machined Hardware Push-Keys (Matching DJ Deck Language) */}
                      <div className="flex items-center justify-center gap-2 flex-wrap">
                        {isOpen ? (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleToggleStatus(activeFinding, 'IGNORED')}
                            className="inline-flex items-center gap-2 h-8.5 px-3.5 rounded-[8px] text-xs font-medium text-zinc-200 hover:text-white bg-gradient-to-b from-[#2b2b32] to-[#1e1e24] hover:from-[#33333b] hover:to-[#24242b] border border-white/[0.1] shadow-[0_3px_0_#0a0a0c,inset_0_1px_0_rgba(255,255,255,0.11)] active:translate-y-[1.5px] active:shadow-[0_1px_0_#0a0a0c] transition-all cursor-pointer disabled:opacity-45"
                          >
                            <span aria-hidden="true" className="w-1.5 h-3 rounded-[2px] bg-zinc-400" />
                            <span>{t('deadTracks.ignore')}</span>
                          </button>
                        ) : activeFinding.status === 'IGNORED' ? (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleToggleStatus(activeFinding, 'OPEN')}
                            className="inline-flex items-center gap-2 h-8.5 px-3.5 rounded-[8px] text-xs font-medium text-zinc-100 bg-gradient-to-b from-[#2b2b32] to-[#1e1e24] hover:from-[#33333b] hover:to-[#24242b] border border-white/[0.1] shadow-[0_3px_0_#0a0a0c,inset_0_1px_0_rgba(255,255,255,0.11)] active:translate-y-[1.5px] transition-all cursor-pointer disabled:opacity-45"
                          >
                            <span
                              aria-hidden="true"
                              className="w-1.5 h-3 rounded-[2px] bg-amber-400 shadow-[0_0_6px_rgba(251,191,36,0.8)]"
                            />
                            <span>{t('deadTracks.reopen')}</span>
                          </button>
                        ) : null}

                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleDeleteFinding(activeFinding)}
                          title={t('deadTracks.deleteRecord')}
                          aria-label={t('deadTracks.deleteRecord')}
                          className="size-8.5 rounded-[8px] grid place-items-center text-zinc-400 hover:text-[#f9734c] bg-gradient-to-b from-[#292930] to-[#1d1d22] border border-white/[0.09] shadow-[0_2px_0_#0a0a0c,inset_0_1px_0_rgba(255,255,255,0.09)] active:translate-y-[1px] transition-all cursor-pointer disabled:opacity-45"
                        >
                          <Trash2 className="size-3.5" aria-hidden="true" />
                        </button>

                        <div className="[&_a]:text-zinc-500 [&_a:hover]:text-zinc-200 [&_a:hover]:bg-white/[0.08]">
                          <TrackOpenLinks track={activeFinding.track} compact />
                        </div>
                      </div>
                    </div>

                    {/* RIGHT STAGE: Live Replacement Master Patch Bay */}
                    <div className="lg:pl-7 lg:border-l lg:border-white/[0.07] space-y-3.5 min-w-0">
                      {/* Patch Bay Header + Target Account + Inline Search */}
                      <div className="space-y-2.5">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <div className="inline-flex items-center gap-2 text-xs font-semibold text-zinc-200">
                            <span
                              aria-hidden="true"
                              className={cn(
                                'size-1.5 rounded-full',
                                altSearching
                                  ? 'bg-amber-400 animate-pulse'
                                  : altResult && altResult.candidates.length > 0
                                    ? 'bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.85)]'
                                    : 'bg-zinc-600',
                              )}
                            />
                            <span>
                              {altSearching
                                ? t('deadTracks.searchingPlayableAlternativesAnd')
                                : altResult
                                  ? t('deadTracks.inlineCandidatesHeader', {
                                      count: altResult.candidates.length,
                                    })
                                  : t('deadTracks.playableAlternatives')}
                            </span>
                          </div>

                          {!isCrossPlatformTarget && isOpen && (
                            <label className="inline-flex items-center gap-2 text-[11px] text-zinc-400 cursor-pointer select-none">
                              <Switch
                                checked={altRemoveOriginal}
                                onChange={setAltRemoveOriginal}
                                ariaLabel={t('deadTracks.automaticallyRemoveTheDead')}
                                disabled={replacingTrackId !== null}
                              />
                              <span>{t('deadTracks.automaticallyRemoveTheDead')}</span>
                            </label>
                          )}
                        </div>

                        {/* Dark Hardware Patch Controls (Target Account + Playlist + Search) */}
                        <div className="flex flex-wrap items-center gap-2">
                          <div className="flex-1 min-w-[170px] max-w-[240px]">
                            <Select
                              size="sm"
                              value={altTargetAccountId}
                              options={modalAccountOptions}
                              onValueChange={handleSwitchTargetAccount}
                              disabled={replacingTrackId !== null}
                              aria-label={t('deadTracks.searchTargetAccount')}
                              className="!bg-[#111114] !border-white/[0.1] !text-zinc-200 hover:!border-white/20"
                            />
                          </div>

                          {isCrossPlatformTarget && (
                            <div className="flex-1 min-w-[160px] max-w-[220px]">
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
                                className="!bg-[#111114] !border-white/[0.1] !text-zinc-200 hover:!border-white/20"
                              />
                            </div>
                          )}

                          <form
                            className="flex items-center gap-1.5 flex-1 min-w-[180px]"
                            onSubmit={(e) => {
                              e.preventDefault();
                              altCacheRef.current.clear();
                              void runAlternativeSearch(
                                activeFinding,
                                altTargetAccountId,
                                altQuery,
                                isCrossPlatformTarget
                                  ? altTargetPlaylistId || undefined
                                  : activeFinding.playlistId,
                              );
                            }}
                          >
                            <input
                              type="text"
                              value={altQuery}
                              onChange={(e) => setAltQuery(e.target.value)}
                              placeholder={t('deadTracks.enterTitleArtistOr')}
                              disabled={altSearching || replacingTrackId !== null}
                              className="h-8 flex-1 min-w-0 rounded-[8px] bg-[#0d0d10] border border-white/[0.09] focus:border-white/25 focus:outline-none px-3 text-xs text-zinc-100 placeholder:text-zinc-600 shadow-[inset_0_1px_4px_rgba(0,0,0,0.65)]"
                            />
                            <button
                              type="submit"
                              disabled={altSearching || replacingTrackId !== null}
                              aria-label={t('deadTracks.findAlternatives')}
                              className="size-8 rounded-[8px] shrink-0 grid place-items-center text-zinc-200 hover:text-white bg-gradient-to-b from-[#2b2b32] to-[#1e1e24] border border-white/[0.1] shadow-[0_2px_0_#0a0a0c,inset_0_1px_0_rgba(255,255,255,0.1)] active:translate-y-[1px] transition-all cursor-pointer disabled:opacity-45"
                            >
                              {altSearching ? (
                                <Loader2 className="size-3.5 animate-spin text-[#f9734c]" />
                              ) : (
                                <Search className="size-3.5" />
                              )}
                            </button>
                          </form>
                        </div>
                      </div>

                      {/* Resolved Replacement Banner (if already REPLACED) */}
                      {activeFinding.status === 'REPLACED' && activeFinding.replacementTrack && (
                        <div className="rounded-xl bg-emerald-500/[0.08] border border-emerald-400/25 px-3.5 py-2.5 flex items-center gap-2 flex-wrap text-xs text-emerald-300">
                          <CheckCircle2 className="size-4 shrink-0" aria-hidden="true" />
                          <span className="font-medium">{t('deadTracks.replacedWith')}</span>
                          <span className="text-white font-semibold">
                            {activeFinding.replacementTrack.title}
                          </span>
                          <span className="text-zinc-400">
                            ({activeFinding.replacementTrack.artists.join(' / ')})
                          </span>
                          <ArrowRight className="size-3 text-zinc-500 shrink-0" aria-hidden="true" />
                          <PlatformLogo
                            platform={activeFinding.replacementTrack.platform}
                            className="size-3.5 shrink-0"
                          />
                          {activeFinding.replacementPlaylistName && (
                            <span className="text-zinc-300">
                              {activeFinding.replacementPlaylistName}
                            </span>
                          )}
                        </div>
                      )}

                      {/* Patch Bay Candidate Cartridge Slots */}
                      <div className="rounded-2xl bg-[#101013] border border-white/[0.07] shadow-[inset_0_2px_10px_rgba(0,0,0,0.65)] overflow-hidden">
                        {altError ? (
                          <div className="p-5 text-center space-y-2.5">
                            <div className="text-xs text-[#f9734c]">{altError}</div>
                            <button
                              type="button"
                              onClick={() =>
                                void runAlternativeSearch(
                                  activeFinding,
                                  altTargetAccountId,
                                  altQuery,
                                  isCrossPlatformTarget
                                    ? altTargetPlaylistId || undefined
                                    : activeFinding.playlistId,
                                )
                              }
                              className="inline-flex items-center gap-1.5 h-7.5 px-3 rounded-[7px] text-xs font-medium text-zinc-200 bg-[#25252b] hover:bg-[#2f2f37] border border-white/[0.1] cursor-pointer"
                            >
                              {t('common.retry')}
                            </button>
                          </div>
                        ) : altSearching ? (
                          <div className="py-12 flex flex-col items-center justify-center gap-2.5 text-xs text-zinc-400">
                            <Loader2 className="size-5 animate-spin text-[#f9734c]" />
                            <span>{t('deadTracks.searchingPlayableAlternativesAnd')}</span>
                          </div>
                        ) : !altResult ? (
                          <div className="py-10 px-4 text-center space-y-2.5">
                            <p className="text-xs text-zinc-400">
                              {t('deadTracks.playableAlternatives')}
                            </p>
                            <button
                              type="button"
                              onClick={() =>
                                void runAlternativeSearch(
                                  activeFinding,
                                  altTargetAccountId,
                                  altQuery,
                                  isCrossPlatformTarget
                                    ? altTargetPlaylistId || undefined
                                    : activeFinding.playlistId,
                                )
                              }
                              className="inline-flex items-center gap-2 h-8 px-3.5 rounded-[8px] text-xs font-medium text-zinc-100 bg-gradient-to-b from-[#2b2b32] to-[#1e1e24] border border-white/[0.1] shadow-[0_2px_0_#0a0a0c] cursor-pointer"
                            >
                              <Search className="size-3.5 text-emerald-400" />
                              <span>{t('deadTracks.findAlternatives')}</span>
                            </button>
                          </div>
                        ) : altResult.candidates.length === 0 ? (
                          <div className="py-10 px-4 text-center text-xs text-zinc-500">
                            {t('deadTracks.noPlayableAlternativesFound')} ·{' '}
                            {t('deadTracks.trySimplifyingYourSearch')}
                          </div>
                        ) : (
                          <div className="divide-y divide-white/[0.06] max-h-[326px] overflow-y-auto">
                            {altResult.candidates.slice(0, 10).map((cand, idx) => {
                              const isCandPlaying =
                                Boolean(cand.track.previewUrl) &&
                                playingPreviewUrl === cand.track.previewUrl;
                              const isThisReplacing = replacingTrackId === cand.track.trackId;
                              const scorePct = Math.round(cand.score * 100);
                              const isAlreadyInTarget = Boolean(cand.alreadyInTargetPlaylist);
                              const deltaSec = getDurationDeltaSec(
                                activeFinding.track.durationMs,
                                cand.track.durationMs,
                              );

                              return (
                                <div
                                  key={`${cand.track.trackId}-${idx}`}
                                  className={cn(
                                    'px-3.5 py-2.5 flex items-center justify-between gap-3 transition-colors',
                                    isCandPlaying
                                      ? 'bg-emerald-500/[0.07]'
                                      : 'hover:bg-white/[0.035]',
                                  )}
                                >
                                  <div className="flex items-center gap-3 min-w-0 flex-1">
                                    {/* Mini Play / Cover Slot */}
                                    {cand.track.previewUrl ? (
                                      <button
                                        type="button"
                                        onClick={() => togglePreviewAudio(cand.track.previewUrl!)}
                                        title={
                                          isCandPlaying
                                            ? t('common.pausePreview')
                                            : t('common.play30sPreview')
                                        }
                                        className={cn(
                                          'relative size-9 rounded-full shrink-0 grid place-items-center border transition-all cursor-pointer overflow-hidden',
                                          isCandPlaying
                                            ? 'border-emerald-400/60 bg-emerald-500/15 text-emerald-300 shadow-[0_0_12px_rgba(52,211,153,0.3)]'
                                            : 'border-white/[0.12] bg-[#1a1a1f] text-zinc-300 hover:border-white/25 hover:text-white',
                                        )}
                                      >
                                        {cand.track.coverUrl && (
                                          <img
                                            src={cand.track.coverUrl}
                                            alt=""
                                            referrerPolicy="no-referrer"
                                            className="absolute inset-0 size-full object-cover opacity-40"
                                          />
                                        )}
                                        <span className="relative z-[1]">
                                          {isCandPlaying ? (
                                            <Pause className="size-3.5 fill-current" />
                                          ) : (
                                            <Play className="size-3.5 fill-current ml-0.5" />
                                          )}
                                        </span>
                                      </button>
                                    ) : (
                                      <div className="size-9 rounded-full shrink-0 bg-[#1a1a1f] border border-white/[0.08] overflow-hidden grid place-items-center">
                                        {cand.track.coverUrl ? (
                                          <img
                                            src={cand.track.coverUrl}
                                            alt=""
                                            referrerPolicy="no-referrer"
                                            className="size-full object-cover"
                                          />
                                        ) : (
                                          <PlatformLogo
                                            platform={cand.track.platform}
                                            className="size-4"
                                          />
                                        )}
                                      </div>
                                    )}

                                    <div className="min-w-0 flex-1 space-y-0.5">
                                      <div className="flex items-center gap-1.5 min-w-0">
                                        <PlatformLogo
                                          platform={cand.track.platform}
                                          className="size-3 shrink-0"
                                        />
                                        <span className="text-[13px] font-semibold text-zinc-100 truncate">
                                          {cand.track.title}
                                        </span>
                                        {isAlreadyInTarget && (
                                          <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 text-[10px] font-medium shrink-0">
                                            {t('deadTracks.alreadyInTargetPlaylist')}
                                          </span>
                                        )}
                                      </div>

                                      <div className="flex items-center gap-1.5 text-[11.5px] text-zinc-400 truncate">
                                        <span className="truncate">
                                          {cand.track.artists.join(' / ')}
                                          {cand.track.album ? ` · ${cand.track.album}` : ''}
                                        </span>
                                        <span className="font-mono text-[11px] tabular-nums text-zinc-500 shrink-0">
                                          · {formatDuration(cand.track.durationMs)}
                                          {deltaSec !== null && Math.abs(deltaSec) >= 2
                                            ? ` (${deltaSec > 0 ? `+${deltaSec}s` : `${deltaSec}s`})`
                                            : ''}
                                        </span>
                                      </div>
                                    </div>
                                  </div>

                                  <div className="flex items-center gap-2.5 shrink-0">
                                    <span
                                      className={cn(
                                        'font-mono text-[11px] font-semibold tabular-nums',
                                        cand.score >= 0.8 ? 'text-emerald-400' : 'text-zinc-500',
                                      )}
                                    >
                                      {scorePct}%
                                    </span>

                                    {/* Machined Hardware Swap Keycap */}
                                    <button
                                      type="button"
                                      disabled={
                                        (replacingTrackId !== null && !isThisReplacing) ||
                                        (isCrossPlatformTarget && !altTargetPlaylistId)
                                      }
                                      onClick={() => void handleConfirmReplace(cand.track)}
                                      className={cn(
                                        'inline-flex items-center gap-2 h-8 px-3 rounded-[7px] text-xs font-medium border transition-all cursor-pointer disabled:opacity-45 whitespace-nowrap',
                                        idx === 0 && !isAlreadyInTarget
                                          ? 'bg-gradient-to-b from-[#2e2e36] to-[#202026] hover:from-[#363640] hover:to-[#26262d] text-white border-white/[0.13] hover:border-emerald-400/45 shadow-[0_2px_0_#0a0a0c,inset_0_1px_0_rgba(255,255,255,0.12)] active:translate-y-[1px]'
                                          : 'bg-[#1a1a20] hover:bg-[#23232b] text-zinc-300 hover:text-white border-white/[0.08] active:translate-y-[1px]',
                                      )}
                                    >
                                      {isThisReplacing ? (
                                        <Loader2 className="size-3 animate-spin text-emerald-400" />
                                      ) : (
                                        <span
                                          aria-hidden="true"
                                          className={cn(
                                            'w-1 h-3 rounded-[2px]',
                                            idx === 0 && !isAlreadyInTarget
                                              ? 'bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.85)]'
                                              : 'bg-zinc-500',
                                          )}
                                        />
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
                  </div>
                );
              })()}
            </section>
          )}

          {/* 3. Bottom Horizontal Faulty Vinyl Queue Strip (Matches DJ Deck Queue!) */}
          {!loading && filteredFindings.length > 0 && (
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                disabled={filteredFindings.length <= 1}
                onClick={() => navigateFinding(-1)}
                aria-label="Previous"
                className="size-8 rounded-full bg-white dark:bg-zinc-900 border border-stone-200/90 dark:border-zinc-800 text-stone-500 hover:text-[#141413] hover:border-stone-400 dark:text-zinc-400 dark:hover:text-zinc-100 grid place-items-center shrink-0 transition-colors cursor-pointer disabled:opacity-35 shadow-[0_1px_3px_rgba(20,20,19,0.04)]"
              >
                <ChevronLeft className="size-4" />
              </button>

              <div className="flex-1 flex items-center gap-2 overflow-x-auto py-2 px-1 ts-scrollbar-none">
                {filteredFindings.map((finding) => {
                  const isActive = activeFinding?.id === finding.id;
                  const isSelected = selectedSet.has(finding.id);
                  const isOpenItem = finding.status === 'OPEN';
                  const isResolvedItem =
                    finding.status === 'REPLACED' || finding.status === 'RECOVERED';

                  return (
                    <button
                      key={finding.id}
                      ref={(el) => {
                        if (el) rescueQueueRefs.current.set(finding.id, el);
                        else rescueQueueRefs.current.delete(finding.id);
                      }}
                      type="button"
                      onClick={() => setActiveFindingId(finding.id)}
                      className={cn(
                        'group/disc relative w-[112px] shrink-0 rounded-2xl px-2 pt-2.5 pb-2 text-center transition-all duration-200 cursor-pointer flex flex-col items-center',
                        isActive
                          ? 'bg-stone-200/65 dark:bg-zinc-800/80'
                          : 'bg-transparent hover:bg-stone-100/80 dark:hover:bg-zinc-900/70',
                      )}
                    >
                      {/* Subtle hover / active batch checkbox at top-left */}
                      <span
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleSelectOne(finding.id);
                        }}
                        className={cn(
                          'absolute top-1.5 left-1.5 z-10 transition-opacity',
                          isSelected || selectedInFiltered.length > 0
                            ? 'opacity-100'
                            : 'opacity-0 group-hover/disc:opacity-100',
                        )}
                      >
                        <ClinicCheckbox
                          checked={isSelected}
                          disabled={batchBusy}
                          onChange={() => {}}
                          ariaLabel={t('common.select', { trackTitle: finding.track.title })}
                        />
                      </span>

                      {/* Single Matte-Black 12" Vinyl Disc */}
                      <div
                        className={cn(
                          'relative size-[64px] mb-2 rounded-full shadow-[0_5px_14px_rgba(20,20,19,0.28)] ring-1 ring-black/60 grid place-items-center transition-transform duration-250 ease-out',
                          isActive
                            ? '-translate-y-1 scale-[1.03]'
                            : 'group-hover/disc:-translate-y-0.5',
                          finding.status === 'IGNORED' && 'opacity-50 grayscale',
                        )}
                        style={{
                          background:
                            'repeating-radial-gradient(circle at 50% 50%, #121214 0px, #121214 1.8px, #212125 2.5px, #0c0c0e 3.4px)',
                        }}
                      >
                        <div className="size-[30px] rounded-full overflow-hidden ring-2 ring-[#0c0c0e] bg-zinc-100 dark:bg-zinc-800 grid place-items-center">
                          {finding.track.coverUrl ? (
                            <img
                              src={finding.track.coverUrl}
                              alt=""
                              loading="lazy"
                              referrerPolicy="no-referrer"
                              className={cn(
                                'size-full object-cover',
                                isOpenItem && 'grayscale-[70%]',
                              )}
                            />
                          ) : (
                            <PlatformLogo platform={finding.platform} className="size-3.5" />
                          )}
                        </div>

                        {/* Status LED dot on vinyl rim */}
                        <span
                          aria-hidden="true"
                          className={cn(
                            'absolute -top-0.5 -right-0.5 size-3.5 rounded-full ring-2 ring-[#f7f7f5] dark:ring-zinc-950 grid place-items-center',
                            isOpenItem
                              ? 'bg-[#c94a22]'
                              : isResolvedItem
                                ? 'bg-[#26664c]'
                                : 'bg-stone-400',
                          )}
                        >
                          {isResolvedItem && <Check className="size-2 text-white stroke-[3]" />}
                        </span>
                      </div>

                      <div
                        className={cn(
                          'w-full text-[12px] truncate transition-colors',
                          isActive
                            ? 'font-bold text-[#141413] dark:text-zinc-100'
                            : 'font-medium text-stone-700 dark:text-zinc-300',
                        )}
                      >
                        {finding.track.title}
                      </div>
                      <div className="w-full text-[10.5px] text-stone-400 dark:text-zinc-500 truncate mt-0.5">
                        {finding.track.artists[0] || finding.playlistName}
                      </div>

                      <span
                        aria-hidden="true"
                        className={cn(
                          'mt-1.5 h-[3px] rounded-full transition-all duration-200',
                          isActive
                            ? 'w-5 bg-[#141413] dark:bg-zinc-100 opacity-100'
                            : 'w-1.5 bg-transparent opacity-0',
                        )}
                      />
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                disabled={filteredFindings.length <= 1}
                onClick={() => navigateFinding(1)}
                aria-label="Next"
                className="size-8 rounded-full bg-white dark:bg-zinc-900 border border-stone-200/90 dark:border-zinc-800 text-stone-500 hover:text-[#141413] hover:border-stone-400 dark:text-zinc-400 dark:hover:text-zinc-100 grid place-items-center shrink-0 transition-colors cursor-pointer disabled:opacity-35 shadow-[0_1px_3px_rgba(20,20,19,0.04)]"
              >
                <ChevronRight className="size-4" />
              </button>
            </div>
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
