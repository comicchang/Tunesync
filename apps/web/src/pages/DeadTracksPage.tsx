import { lazy, memo, Suspense, useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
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
const PlaylistPolishPanel = lazy(() =>
  import('../components/PlaylistPolishPanel').then((m) => ({ default: m.PlaylistPolishPanel })),
);
const LibraryAuditPanel = lazy(() =>
  import('../components/LibraryAuditPanel').then((m) => ({ default: m.LibraryAuditPanel })),
);
const MusicPurifierPanel = lazy(() =>
  import('../components/MusicPurifierPanel').then((m) => ({ default: m.MusicPurifierPanel })),
);
import { TrackOpenLinks } from '../components/TrackOpenLinks';
import {
  AlertBanner,
  AudioEqualizer,
  Button,
  EmptyState,
  FormField,
  Input,
  Modal,
  PageSuspenseFallback,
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

/** Miniature Phillips-head cassette shell screw */
function CassetteScrew({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 12 12"
      aria-hidden="true"
      className={cn('pointer-events-none size-[8px]', className)}
    >
      <circle cx="6" cy="6" r="5" fill="#111216" stroke="rgba(255,255,255,0.16)" strokeWidth="0.9" />
      <circle cx="6" cy="6" r="3.4" fill="#2c2f36" />
      <path d="M4.1 6h3.8M6 4.1v3.8" stroke="#0c0d10" strokeWidth="1.1" strokeLinecap="round" />
    </svg>
  );
}

/** Dark smoked polycarbonate compact cassette (exact 100.4 x 63.8 mm = 1.57:1 proportions) */
const CassetteTapeCard = memo(function CassetteTapeCard({
  finding,
  indexNumber,
  reasonLabel,
  platformLabel,
  playingLabel,
  isActive,
  isPlaying,
  isSelected,
  batchActive,
  batchBusy,
  onSelectCard,
  onToggleBatch,
  selectAriaLabel,
}: {
  finding: DeadTrackFindingDto;
  indexNumber: number;
  reasonLabel: string;
  platformLabel: string;
  playingLabel: string;
  isActive: boolean;
  isPlaying: boolean;
  isSelected: boolean;
  batchActive: boolean;
  batchBusy: boolean;
  onSelectCard: (id: string) => void;
  onToggleBatch: (id: string) => void;
  selectAriaLabel: string;
}) {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [finding.track.coverUrl]);

  const isOpen = finding.status === 'OPEN';
  const isResolved = finding.status === 'REPLACED' || finding.status === 'RECOVERED';
  const isIgnored = finding.status === 'IGNORED';
  const isJammed = isActive && isOpen && !isPlaying;

  const accentBarClass = isOpen
    ? 'bg-[#d95326]'
    : isResolved
      ? 'bg-[#2f8562]'
      : 'bg-zinc-600';

  const spoolHubSvg = (
    <svg viewBox="0 0 40 40" className="size-[34px] relative z-10" aria-hidden="true">
      <circle cx="20" cy="20" r="16.5" fill="#e4e4e7" stroke="#52525b" strokeWidth="1.1" />
      <circle cx="20" cy="20" r="12.2" fill="#d4d4d8" stroke="#71717a" strokeWidth="0.7" />
      <circle cx="20" cy="20" r="6.6" fill="#111215" />
      {[0, 60, 120, 180, 240, 300].map((deg) => (
        <rect
          key={deg}
          x="18.6"
          y="7.8"
          width="2.8"
          height="5.2"
          rx="0.7"
          fill="#27272a"
          transform={`rotate(${deg} 20 20)`}
        />
      ))}
    </svg>
  );

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => onSelectCard(finding.id)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onSelectCard(finding.id);
        }
      }}
      className={cn(
        'group/cassette relative w-full aspect-[100/64] rounded-[13px] p-[10px] pb-0 text-left transition-all duration-200 cursor-pointer select-none focus:outline-none flex flex-col justify-between overflow-hidden',
        // Smoked dark polycarbonate cassette shell (TDK SA / Sony UX-Pro)
        'bg-gradient-to-b from-[#2a2c32] via-[#1c1e23] to-[#121317]',
        isActive
          ? isOpen
            ? 'ring-2 ring-[#d95326]/90 border border-white/15 shadow-[0_14px_30px_rgba(15,15,18,0.28),inset_0_1px_0_rgba(255,255,255,0.2)] -translate-y-0.5'
            : 'ring-2 ring-[#2f8562]/85 border border-white/15 shadow-[0_14px_30px_rgba(15,15,18,0.26),inset_0_1px_0_rgba(255,255,255,0.2)] -translate-y-0.5'
          : 'border border-white/[0.1] shadow-[0_6px_16px_rgba(15,15,18,0.18),inset_0_1px_0_rgba(255,255,255,0.12)] opacity-88 hover:opacity-100 hover:border-white/20 hover:-translate-y-0.5',
        isIgnored && !isActive && 'opacity-60 grayscale-[35%]',
      )}
    >
      {/* Subtle diagonal smoked acrylic sheen */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[linear-gradient(128deg,rgba(255,255,255,0.09)_0%,rgba(255,255,255,0.015)_36%,transparent_54%,rgba(255,255,255,0.03)_100%)]"
      />

      {/* Molded side grip ribs */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute left-[3px] top-1/2 -translate-y-1/2 flex flex-col gap-[3px] opacity-35"
      >
        {[0, 1, 2, 3, 4].map((r) => (
          <span key={r} className="w-[2.5px] h-[5px] rounded-full bg-white/30" />
        ))}
      </span>
      <span
        aria-hidden="true"
        className="pointer-events-none absolute right-[3px] top-1/2 -translate-y-1/2 flex flex-col gap-[3px] opacity-35"
      >
        {[0, 1, 2, 3, 4].map((r) => (
          <span key={r} className="w-[2.5px] h-[5px] rounded-full bg-white/30" />
        ))}
      </span>

      {/* 4 Corner Phillips Screws */}
      <CassetteScrew className="absolute top-[5px] left-[5px]" />
      <CassetteScrew className="absolute top-[5px] right-[5px]" />
      <CassetteScrew className="absolute bottom-[5px] left-[5px]" />
      <CassetteScrew className="absolute bottom-[5px] right-[5px]" />

      {/* Subtle Hover / Active Batch Selection Checkbox */}
      <span
        onClick={(e) => {
          e.stopPropagation();
          onToggleBatch(finding.id);
        }}
        className={cn(
          'absolute top-2 left-2 z-20 transition-opacity',
          isSelected || batchActive
            ? 'opacity-100'
            : 'opacity-0 group-hover/cassette:opacity-100',
        )}
      >
        <ClinicCheckbox
          checked={isSelected}
          disabled={batchBusy}
          onChange={() => {}}
          ariaLabel={selectAriaLabel}
        />
      </span>

      {/* Upper Recessed Full-Bleed Cover Art J-Card Label (~58% height) */}
      <div className="relative z-10 mx-[5px] mt-[3px] flex-1 min-h-[82px] rounded-[7px] bg-[#14151a] border border-white/[0.14] shadow-[inset_0_1px_0_rgba(255,255,255,0.12)] overflow-hidden flex flex-col justify-between">
        {/* Full-Bleed Album Cover Art Background OR Bespoke Studio Pattern */}
        {finding.track.coverUrl && !imgFailed ? (
          <>
            <img
              src={finding.track.coverUrl}
              alt={finding.track.title}
              loading="lazy"
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              className={cn(
                'pointer-events-none absolute inset-0 size-full object-cover object-center transition-all duration-500',
                isActive ? 'scale-[1.03] brightness-95' : 'scale-100 brightness-75 grayscale-[35%]',
                isIgnored && 'grayscale opacity-45',
              )} decoding="async"
            />
            {/* Editorial Dark Gradient Scrim for Crisp Typography Over Any Cover */}
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 bg-[linear-gradient(180deg,rgba(12,13,16,0.68)_0%,rgba(12,13,16,0.28)_40%,rgba(10,11,14,0.88)_100%)]"
            />
          </>
        ) : (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 opacity-60"
            style={{
              backgroundImage:
                'repeating-linear-gradient(0deg, rgba(255,255,255,0.045) 0px, rgba(255,255,255,0.045) 1px, transparent 1px, transparent 14px)',
            }}
          />
        )}

        {/* Left Vertical Color Coding Index Stripe */}
        <span aria-hidden="true" className={cn('absolute inset-y-0 left-0 z-20 w-[4px]', accentBarClass)} />

        {/* Micro Index Strip Over Cover Top Edge */}
        <div className="relative z-10 pl-3 pr-2.5 pt-1.5 pb-1 border-b border-white/[0.12] bg-black/75 flex items-center justify-between gap-2 text-[9.5px] font-mono tracking-[0.06em] uppercase">
          <span className="text-white/80 drop-shadow-[0_1px_2px_rgba(0,0,0,0.6)]">
            SIDE A · {String(indexNumber).padStart(2, '0')}
          </span>
          <span className="inline-flex items-center gap-1.5 min-w-0 drop-shadow-[0_1px_2px_rgba(0,0,0,0.75)]">
            {isPlaying ? (
              <>
                <span className="size-[6px] rounded-full bg-emerald-400 shadow-[0_0_8px_#34d399]" />
                <span className="text-emerald-300 font-semibold truncate">{playingLabel}</span>
              </>
            ) : (
              <span
                className={cn(
                  'truncate font-medium',
                  isOpen
                    ? 'text-[#ff9b7a]'
                    : isResolved
                      ? 'text-emerald-300'
                      : 'text-zinc-300',
                )}
              >
                {reasonLabel}
              </span>
            )}
          </span>
        </div>

        {/* Full-Bleed Editorial Track Credits (Title + Artist / Album + Duration / Platform) */}
        <div className="relative z-10 pl-3 pr-2.5 pb-2 pt-3 flex items-end justify-between gap-2">
          <div className="min-w-0 flex-1 space-y-0.5">
            <div
              className={cn(
                'text-[14.5px] font-bold leading-tight truncate drop-shadow-[0_1px_3px_rgba(0,0,0,0.85)]',
                isIgnored ? 'text-zinc-300/70 line-through' : 'text-white',
              )}
            >
              {finding.track.title}
            </div>
            <div className="text-[11px] text-white/80 truncate drop-shadow-[0_1px_2px_rgba(0,0,0,0.85)]">
              <span>{finding.track.artists.join(' / ')}</span>
              {finding.track.album && (
                <span className="text-white/65"> · {finding.track.album}</span>
              )}
            </div>
          </div>

          <div className="shrink-0 flex flex-col items-end gap-0.5 text-[10px] font-mono tabular-nums text-white/75 drop-shadow-[0_1px_2px_rgba(0,0,0,0.85)]">
            {finding.track.durationMs ? (
              <span>{formatDuration(finding.track.durationMs)}</span>
            ) : null}
            <span className="text-[9.5px] text-white/65">{platformLabel}</span>
          </div>
        </div>
      </div>

      {/* Center Translucent Smoked-Acrylic Viewing Window with Full-Scale Magnetic Tape Reels */}
      <div className="relative z-10 mx-[12px] my-[6px] h-[52px] rounded-[26px] bg-gradient-to-b from-[#17191e] via-[#1d2027] to-[#121318] border border-white/[0.15] shadow-[inset_0_3px_10px_rgba(0,0,0,0.75),0_1px_0_rgba(255,255,255,0.09)] overflow-hidden">
        {/* Translucent Smoked-Glass Window Cavity (lets diffused light pass through between the two tape coils) */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-[5px] left-[72px] right-[72px] rounded-[5px] bg-gradient-to-b from-[#d8dde6]/28 via-[#f1f3f6]/22 to-[#aeb6c2]/24 dark:from-zinc-500/22 dark:via-zinc-400/14 dark:to-zinc-700/24 shadow-[inset_0_2px_7px_rgba(0,0,0,0.55)]"
        />

        {/* Subtle Internal Cassette Deck Guide Pins visible through transparent window */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute top-[11px] left-1/2 -translate-x-1/2 w-[54%] h-[2px] rounded-full bg-black/25"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute bottom-[11px] left-1/2 -translate-x-1/2 w-[54%] h-[2px] rounded-full bg-black/25"
        />

        {/* LEFT FULL-SCALE FERRIC TAPE SPOOL (large supply reel extending behind window edges) */}
        <div
          className={cn(
            'pointer-events-none absolute top-1/2 left-[42px] -translate-x-1/2 -translate-y-1/2 size-[116px] rounded-full z-10',
          )}
        >
          <div
            className={cn(
              'size-full rounded-full border border-[#4a3226]/75 shadow-[0_0_12px_rgba(0,0,0,0.75)]',
              isJammed && 'animate-ts-cassette-jam-spool',
            )}
            style={{
              background:
                'conic-gradient(from 25deg, rgba(255,255,255,0.09) 0deg, transparent 55deg, rgba(0,0,0,0.22) 140deg, rgba(255,255,255,0.07) 210deg, transparent 275deg, rgba(255,255,255,0.09) 360deg), repeating-radial-gradient(circle, #2f1f18 0px, #2f1f18 1.6px, #1d130f 1.6px, #1d130f 3.2px)',
              ...(isPlaying
                ? { animation: 'ts-vinyl-spin 4s linear infinite', willChange: 'transform' }
                : {}),
            }}
          />
        </div>

        {/* RIGHT FULL-SCALE FERRIC TAPE SPOOL (medium take-up reel extending behind window edges) */}
        <div className="pointer-events-none absolute top-1/2 right-[42px] translate-x-1/2 -translate-y-1/2 size-[84px] rounded-full z-10">
          <div
            className={cn(
              'size-full rounded-full border border-[#4a3226]/75 shadow-[0_0_12px_rgba(0,0,0,0.75)]',
              isJammed && 'animate-ts-cassette-jam-spool',
            )}
            style={{
              background:
                'conic-gradient(from 110deg, rgba(255,255,255,0.09) 0deg, transparent 55deg, rgba(0,0,0,0.22) 140deg, rgba(255,255,255,0.07) 210deg, transparent 275deg, rgba(255,255,255,0.09) 360deg), repeating-radial-gradient(circle, #2f1f18 0px, #2f1f18 1.6px, #1d130f 1.6px, #1d130f 3.2px)',
              ...(isPlaying
                ? { animation: 'ts-vinyl-spin 4s linear infinite', willChange: 'transform' }
                : {}),
            }}
          />
        </div>

        {/* LEFT 6-TOOTH SPINDLE HUB (inside molded hub ring) */}
        <div className="absolute top-1/2 left-[42px] -translate-x-1/2 -translate-y-1/2 z-20 size-[38px] rounded-full bg-[#0c0d10]/85 ring-1 ring-white/15 grid place-items-center shadow-[0_2px_6px_rgba(0,0,0,0.65)]">
          <div
            className={cn('size-[34px] grid place-items-center', isJammed && 'animate-ts-cassette-jam-spool')}
            style={
              isPlaying
                ? { animation: 'ts-vinyl-spin 4s linear infinite', willChange: 'transform' }
                : undefined
            }
          >
            {spoolHubSvg}
          </div>
        </div>

        {/* RIGHT 6-TOOTH SPINDLE HUB (inside molded hub ring) */}
        <div className="absolute top-1/2 right-[42px] translate-x-1/2 -translate-y-1/2 z-20 size-[38px] rounded-full bg-[#0c0d10]/85 ring-1 ring-white/15 grid place-items-center shadow-[0_2px_6px_rgba(0,0,0,0.65)]">
          <div
            className={cn('size-[34px] grid place-items-center', isJammed && 'animate-ts-cassette-jam-spool')}
            style={
              isPlaying
                ? { animation: 'ts-vinyl-spin 4s linear infinite', willChange: 'transform' }
                : undefined
            }
          >
            {spoolHubSvg}
          </div>
        </div>

        {/* CLEAR ACRYLIC WINDOWPANE OVERLAY (Silk-screened scale markings + glass thickness + diagonal specular reflection) */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-[5px] left-[72px] right-[72px] z-30 rounded-[5px] border border-white/25 shadow-[inset_0_1px_0_rgba(255,255,255,0.28),inset_0_-1px_2px_rgba(0,0,0,0.45)] flex flex-col justify-between px-2.5 py-1 overflow-hidden"
        >
          {/* Top silk-screened cassette tape gauge markings */}
          <div className="flex items-center justify-between text-[7.5px] font-mono tracking-wider text-white/65 drop-shadow-[0_1px_1px_rgba(0,0,0,0.7)]">
            <span>100</span>
            <span>50</span>
            <span>0</span>
          </div>

          {/* Bottom silk-screened scale ticks */}
          <div className="flex items-end justify-between px-0.5">
            {[0, 1, 2, 3, 4, 5, 6, 7, 8].map((tick) => (
              <span
                key={tick}
                className={cn(
                  'w-px bg-white/50 shadow-[0_1px_1px_rgba(0,0,0,0.6)]',
                  tick === 0 || tick === 4 || tick === 8 ? 'h-[7px] bg-white/75' : 'h-[4px]',
                )}
              />
            ))}
          </div>

          {/* Crisp diagonal glossy acrylic glass glare */}
          <span className="absolute inset-0 bg-[linear-gradient(124deg,rgba(255,255,255,0.22)_0%,rgba(255,255,255,0.06)_26%,transparent_27%,transparent_58%,rgba(255,255,255,0.1)_59%,transparent_72%)]" />
        </div>
      </div>

      {/* Bottom Protruding Trapezoidal Head / Capstan Bridge */}
      <div className="relative z-10 mx-auto w-[72%] h-[23px] rounded-t-[8px] bg-gradient-to-b from-[#23252b] to-[#16171c] border-x border-t border-white/[0.12] shadow-[inset_0_1px_0_rgba(255,255,255,0.12),0_-2px_6px_rgba(0,0,0,0.35)] flex items-center justify-between px-5">
        <span className="size-[7px] rounded-full bg-[#090a0d] border border-white/15 shadow-[inset_0_1px_2px_rgba(0,0,0,0.9)]" />
        <span className="w-[14px] h-[6px] rounded-[1.5px] bg-[#090a0d] border border-white/10" />
        <CassetteScrew className="size-[7px] opacity-80" />
        <span className="w-[14px] h-[6px] rounded-[1.5px] bg-[#090a0d] border border-white/10" />
        <span className="size-[7px] rounded-full bg-[#090a0d] border border-white/15 shadow-[inset_0_1px_2px_rgba(0,0,0,0.9)]" />
        {/* Tiny exposed ferric magnetic tape along bottom head slot */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute bottom-0 inset-x-10 h-[2px] bg-[#4a2e22]/85"
        />
      </div>
    </div>
  );
});

function FindingsSkeleton() {
  return (
    <div className="grid grid-cols-1 lg:grid-cols-[356px_minmax(0,1fr)] xl:grid-cols-[380px_minmax(0,1fr)] gap-4 animate-pulse">
      <div className="rounded-[24px] bg-white dark:bg-zinc-900 border border-stone-200/85 dark:border-zinc-800 p-4 space-y-4">
        <div className="h-4 w-28 rounded bg-stone-200/80 dark:bg-zinc-800" />
        <div className="aspect-[100/64] rounded-[13px] bg-stone-200/75 dark:bg-zinc-800/70" />
        <div className="aspect-[100/64] rounded-[13px] bg-stone-200/75 dark:bg-zinc-800/70" />
      </div>
      <div className="rounded-[24px] bg-white dark:bg-zinc-900 border border-stone-200/85 dark:border-zinc-800 p-6 space-y-4">
        <div className="space-y-2">
          <div className="h-6 w-44 rounded bg-stone-200/80 dark:bg-zinc-800" />
          <div className="h-3.5 w-60 rounded bg-stone-100 dark:bg-zinc-800/70" />
        </div>
        <div className="flex gap-2">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-8 w-24 rounded-full bg-stone-100 dark:bg-zinc-800/70" />
          ))}
        </div>
        <div className="space-y-2 pt-2">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-14 rounded-xl bg-stone-100/90 dark:bg-zinc-800/50" />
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
    async (opts: { syncForm?: boolean; propagateBadge?: boolean; skipStatus?: boolean } = {}) => {
      try {
        const [nextStatus, nextFindings] = await Promise.all([
          opts.skipStatus && initialStatus
            ? Promise.resolve(initialStatus)
            : api.getDeadTrackStatus(),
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
    [initialStatus, onRefreshBadge, settingsDirty],
  );

  useEffect(() => {
    void loadAll({
      syncForm: true,
      propagateBadge: false,
      skipStatus: Boolean(initialStatus),
    }).catch(() => {});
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

  const [cassetteRenderLimit, setCassetteRenderLimit] = useState(48);
  const cassetteRackScrollRef = useRef<HTMLDivElement | null>(null);
  const cassetteLoadMoreRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setCassetteRenderLimit(48);
  }, [statusFilter, platformFilter, queryLower]);

  const hasMoreCassettes = filteredFindings.length > cassetteRenderLimit;

  useEffect(() => {
    if (!hasMoreCassettes) return;
    const sentinel = cassetteLoadMoreRef.current;
    if (!sentinel || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setCassetteRenderLimit((n) => n + 48);
        }
      },
      { root: cassetteRackScrollRef.current, rootMargin: '240px' },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [hasMoreCassettes, cassetteRenderLimit]);

  const toggleSelectOne = useCallback((id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  }, []);

  const handleSelectFindingCard = useCallback((id: string) => {
    setActiveFindingId(id);
  }, []);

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
        <Suspense fallback={<PageSuspenseFallback compact />}>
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
        </Suspense>
      )}

      {/* Sub-tab: Version Upgrade (100% compatible child panel props) */}
      {activeTab === 'upgrade' && (
        <Suspense fallback={<PageSuspenseFallback compact />}>
          <PlaylistPolishPanel mode="upgrade" accounts={accounts} onNotify={onNotify} />
        </Suspense>
      )}

      {/* Sub-tab: AI Music Purifier (100% compatible child panel props) */}
      {activeTab === 'purifier' && (
        <Suspense fallback={<PageSuspenseFallback compact />}>
          <MusicPurifierPanel
            accounts={accounts}
            onNotify={onNotify}
            onRefreshGlobal={onRefreshGlobal}
            onNavigateAccounts={onNavigateAccounts}
          />
        </Suspense>
      )}

      {/* Sub-tab 1: Scheme A — Frosted Translucent Cassette Rack + Brushed-Silver Rescue Bay */}
      {activeTab === 'findings' && (() => {
        // Build 1-click rescue platform accounts list (original account first, then all writable connected accounts)
        const rescuePlatformAccounts: Array<{
          id: string;
          platform: Platform;
          label: string;
          isOriginal: boolean;
        }> = [];

        if (activeFinding) {
          const platformCounts = new Map<Platform, number>();
          for (const a of accounts) {
            if (!isPublicOnlyAccount(a) || a.id === activeFinding.accountId) {
              platformCounts.set(a.platform, (platformCounts.get(a.platform) ?? 0) + 1);
            }
          }
          const ownAcc = accounts.find((a) => a.id === activeFinding.accountId);
          const ownBase = getPlatformLabel(activeFinding.platform, isEn);
          rescuePlatformAccounts.push({
            id: activeFinding.accountId,
            platform: activeFinding.platform,
            label:
              (platformCounts.get(activeFinding.platform) ?? 0) > 1 && ownAcc?.displayName
                ? `${ownBase} · ${ownAcc.displayName}`
                : ownBase,
            isOriginal: true,
          });
          for (const acc of accounts) {
            if (acc.id === activeFinding.accountId) continue;
            if (isPublicOnlyAccount(acc)) continue;
            const base = getPlatformLabel(acc.platform, isEn);
            rescuePlatformAccounts.push({
              id: acc.id,
              platform: acc.platform,
              label: (platformCounts.get(acc.platform) ?? 0) > 1 ? `${base} · ${acc.displayName}` : base,
              isOriginal: false,
            });
          }
        }

        const otherRescueAccounts = rescuePlatformAccounts.filter((a) => a.id !== altTargetAccountId);

        return (
          <div className="space-y-4 animate-ts-page">
            {/* 1. Clean Two-Tier Status Summary & Filter Strip */}
            <section className="rounded-2xl bg-white dark:bg-zinc-900 border border-stone-200/85 dark:border-zinc-800 shadow-[0_1px_4px_rgba(20,20,19,0.03)] overflow-hidden">
              {/* Row 1: Structured Health Metrics + Auto-Scan Control (zero middot clutter) */}
              <div className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-4 text-xs">
                  <div className="inline-flex items-baseline gap-2">
                    <span className="font-mono font-bold text-[15px] tabular-nums text-[#141413] dark:text-zinc-100">
                      {healthRateFormatted}
                    </span>
                    <span className="text-stone-500 dark:text-zinc-400">
                      {t('deadTracks.healthShortLabel')}
                    </span>
                    {tracksScanned > 0 && (
                      <span className="font-mono text-[11px] tabular-nums text-stone-400 dark:text-zinc-500">
                        ({t('deadTracks.scannedCountShort', { scanned: tracksScanned.toLocaleString() })})
                      </span>
                    )}
                  </div>

                  <span className="hidden sm:block h-3.5 w-px bg-stone-200 dark:bg-zinc-800" aria-hidden="true" />

                  <button
                    type="button"
                    onClick={() => setStatusFilter('OPEN')}
                    className="inline-flex items-baseline gap-1.5 text-stone-500 hover:text-[#141413] dark:text-zinc-400 dark:hover:text-zinc-100 transition-colors cursor-pointer"
                  >
                    <span>{t('deadTracks.gaugePending')}</span>
                    <span
                      className={cn(
                        'font-mono font-bold text-[13px] tabular-nums',
                        summary.open > 0 ? 'text-[#c94a22]' : 'text-[#141413] dark:text-zinc-200',
                      )}
                    >
                      {summary.open}
                    </span>
                  </button>

                  <span className="hidden sm:block h-3.5 w-px bg-stone-200 dark:bg-zinc-800" aria-hidden="true" />

                  <button
                    type="button"
                    onClick={() => setStatusFilter(summary.replaced > 0 ? 'REPLACED' : 'RECOVERED')}
                    className="inline-flex items-baseline gap-1.5 text-stone-500 hover:text-[#141413] dark:text-zinc-400 dark:hover:text-zinc-100 transition-colors cursor-pointer"
                  >
                    <span>{t('deadTracks.gaugeRepaired')}</span>
                    <span className="font-mono font-bold text-[13px] tabular-nums text-[#141413] dark:text-zinc-200">
                      {repairedTotal}
                    </span>
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-4 text-xs text-stone-500 dark:text-zinc-400">
                  <button
                    type="button"
                    onClick={() => openScheduleModal('history')}
                    className="inline-flex items-center gap-1.5 hover:text-[#141413] dark:hover:text-zinc-200 transition-colors cursor-pointer"
                    title={t('deadTracks.recentScanHistory')}
                  >
                    <History className="size-3.5 text-stone-400" aria-hidden="true" />
                    <span>{t('deadTracks.gaugeLastScan')}</span>
                    <span className="font-mono tabular-nums text-stone-700 dark:text-zinc-300">
                      {isScanning
                        ? t('deadTracks.scanning')
                        : status?.lastScan
                          ? formatCompactTime(status.lastScan.finishedAt)
                          : '—'}
                    </span>
                  </button>

                  <span className="hidden sm:block h-3.5 w-px bg-stone-200 dark:bg-zinc-800" aria-hidden="true" />

                  <div className="inline-flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => openScheduleModal('settings')}
                      className="hover:text-[#141413] dark:hover:text-zinc-200 transition-colors cursor-pointer"
                    >
                      {t('deadTracks.gaugeAutoScan')}
                    </button>
                    <Switch
                      checked={Boolean(status?.settings.enabled)}
                      onChange={(next) => void handleQuickToggleSchedule(next)}
                      disabled={togglingQuickSchedule || loading}
                      ariaLabel={t('deadTracks.enableScheduledScans')}
                    />
                    {status?.settings.enabled && (
                      <button
                        type="button"
                        onClick={() => openScheduleModal('settings')}
                        className="font-mono text-[11px] text-stone-600 dark:text-zinc-300 cursor-pointer"
                      >
                        {status.settings.timeOfDay}
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* Row 2: Status Filter Tabs + Platform Select + Search */}
              <div className="px-4 py-2 border-t border-stone-100 dark:border-zinc-800/80 bg-stone-50/45 dark:bg-zinc-950/30 flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="inline-flex flex-wrap items-center gap-0.5 p-0.5 rounded-full bg-stone-100/90 dark:bg-zinc-900 border border-stone-200/75 dark:border-zinc-800">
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
                            'inline-flex items-center gap-1.5 h-7 px-2.5 rounded-full text-xs font-medium cursor-pointer transition-all',
                            active
                              ? 'bg-white dark:bg-zinc-800 text-[#141413] dark:text-zinc-100 shadow-2xs font-semibold'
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
                                  : 'bg-stone-200/80 dark:bg-zinc-700 text-stone-600 dark:text-zinc-300',
                              )}
                            >
                              {count}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>

                  {visiblePlatforms.length > 1 && (
                    <div className="w-[144px]">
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
                </div>

                <div className="relative w-full sm:w-60">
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
                      'pl-8 rounded-full bg-white dark:bg-zinc-900 border-stone-200/85 dark:border-zinc-800',
                      searchText && 'pr-7',
                    )}
                  />
                  {searchText && (
                    <button
                      type="button"
                      onClick={() => setSearchText('')}
                      aria-label={t('common.clear')}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 size-4 rounded-full grid place-items-center text-stone-400 hover:text-stone-700 cursor-pointer"
                    >
                      <X className="size-3" />
                    </button>
                  )}
                </div>
              </div>
            </section>

            {/* Contextual Batch Action Bar (appears only when user ticks checkboxes) */}
            {selectedInFiltered.length > 0 && (
              <div className="rounded-xl bg-white dark:bg-zinc-900 border border-stone-200/85 dark:border-zinc-800 px-4 py-2 flex items-center justify-between gap-2 flex-wrap shadow-2xs">
                <span className="text-xs font-mono text-stone-600 dark:text-zinc-300">
                  {t('common.selected', {
                    selectedInFilteredLength: selectedInFiltered.length,
                  })}
                </span>
                <div className="flex items-center gap-2 flex-wrap">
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
                    className="text-xs text-stone-400 hover:text-[#141413] dark:hover:text-zinc-200 cursor-pointer px-1"
                  >
                    {t('common.clearSelection')}
                  </button>
                </div>
              </div>
            )}

            {/* 2. Main 2-Column Silver-White Cassette Rescue Workbench */}
            {loading ? (
              <FindingsSkeleton />
            ) : hasNeverScanned ? (
              <section className="rounded-[24px] bg-white dark:bg-zinc-900 border border-stone-200/85 dark:border-zinc-800 p-10 shadow-[0_2px_12px_rgba(20,20,19,0.03)]">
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
            ) : filteredFindings.length === 0 || !activeFinding ? (
              <section className="rounded-[24px] bg-white dark:bg-zinc-900 border border-stone-200/85 dark:border-zinc-800 p-10 shadow-[0_2px_12px_rgba(20,20,19,0.03)]">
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
              <div className="grid grid-cols-1 lg:grid-cols-[356px_minmax(0,1fr)] xl:grid-cols-[380px_minmax(0,1fr)] gap-4 items-stretch">
                {/* LEFT COLUMN: Smoked Dark Cassette Rack */}
                <section className="rounded-[24px] bg-white dark:bg-zinc-900 border border-stone-200/85 dark:border-zinc-800 shadow-[0_4px_20px_rgba(20,20,19,0.035)] flex flex-col overflow-hidden">
                  <div className="px-4 py-3.5 border-b border-stone-100 dark:border-zinc-800/80 flex items-center justify-between gap-2">
                    <h2 className="text-[13.5px] font-bold text-[#141413] dark:text-zinc-100">
                      {t('deadTracks.cassetteRackTitle')}
                    </h2>
                    <span className="text-xs font-mono tabular-nums text-stone-400 dark:text-zinc-500">
                      {statusFilter === 'OPEN'
                        ? t('deadTracks.cassettePendingCount', { count: filteredFindings.length })
                        : t('deadTracks.cassetteTotalCount', { count: filteredFindings.length })}
                    </span>
                  </div>

                  <div
                    ref={cassetteRackScrollRef}
                    className="p-4 space-y-4 overflow-y-auto max-h-[680px]"
                  >
                    {filteredFindings.slice(0, cassetteRenderLimit).map((finding, fIdx) => {
                      const reasonEntry = REASON_META[finding.reason];
                      const reasonLabel = reasonEntry ? t(reasonEntry.key) : finding.reason;
                      const isActiveCard = activeFinding.id === finding.id;
                      const isCardSelected = selectedSet.has(finding.id);

                      return (
                        <div
                          key={finding.id}
                          ref={(el) => {
                            if (el) rescueQueueRefs.current.set(finding.id, el as unknown as HTMLButtonElement);
                            else rescueQueueRefs.current.delete(finding.id);
                          }}
                        >
                          <CassetteTapeCard
                            finding={finding}
                            indexNumber={fIdx + 1}
                            reasonLabel={reasonLabel}
                            platformLabel={getPlatformLabel(finding.platform, isEn)}
                            playingLabel={t('deadTracks.cassettePlaying')}
                            isActive={isActiveCard}
                            isPlaying={isActiveCard && Boolean(playingPreviewUrl)}
                            isSelected={isCardSelected}
                            batchActive={selectedInFiltered.length > 0}
                            batchBusy={batchBusy}
                            onSelectCard={handleSelectFindingCard}
                            onToggleBatch={toggleSelectOne}
                            selectAriaLabel={t('common.select', {
                              trackTitle: finding.track.title,
                            })}
                          />
                        </div>
                      );
                    })}
                    {hasMoreCassettes && (
                      <div ref={cassetteLoadMoreRef} className="pt-1 flex justify-center">
                        <Button
                          variant="secondary"
                          size="xs"
                          onClick={() => setCassetteRenderLimit((n) => n + 48)}
                        >
                          {t('common.loadMoreTracks', { count: filteredFindings.length - cassetteRenderLimit })}
                        </Button>
                      </div>
                    )}
                  </div>
                </section>

                {/* RIGHT COLUMN: Pure-White Cross-Platform Rescue Catalog */}
                <section className="rounded-[24px] bg-white dark:bg-zinc-900 border border-stone-200/90 dark:border-zinc-800 shadow-[0_4px_20px_rgba(20,20,19,0.035)] flex flex-col overflow-hidden min-h-[540px]">
                  {/* Rescue Bay Header: Clean Track Identity + Contextual Track Actions */}
                  <div className="px-5 sm:px-6 pt-5 pb-4 border-b border-stone-100 dark:border-zinc-800/80 flex items-start justify-between gap-4 flex-wrap">
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2.5 flex-wrap">
                        <h3 className="text-[19px] font-bold tracking-tight text-[#141413] dark:text-zinc-100 leading-tight truncate">
                          {activeFinding.track.title}
                        </h3>
                        <span className="inline-flex items-center gap-1 text-xs text-stone-500 dark:text-zinc-400">
                          <PlatformLogo platform={activeFinding.platform} className="size-3.5" />
                          <span>「{activeFinding.playlistName}」</span>
                        </span>
                      </div>
                      <p className="text-xs text-stone-500 dark:text-zinc-400 truncate">
                        <span>
                          {activeFinding.track.artists.join(' / ') || t('common.unknownArtist')}
                        </span>
                        {activeFinding.track.album && (
                          <span> · {activeFinding.track.album}</span>
                        )}
                        {activeFinding.track.durationMs ? (
                          <span className="font-mono tabular-nums">
                            {' '}
                            · {formatDuration(activeFinding.track.durationMs)}
                          </span>
                        ) : null}
                      </p>
                      {activeFinding.detail && (
                        <p className="text-[11px] font-mono text-stone-400 dark:text-zinc-500 truncate pt-0.5">
                          {localizeDeadDetail(activeFinding.detail, isEn)}
                        </p>
                      )}
                    </div>

                    {/* Clean Contextual Track Controls (replaces decorative emblem & bottom footer clutter) */}
                    <div className="flex items-center gap-2 shrink-0 pt-0.5">
                      <TrackOpenLinks track={activeFinding.track} compact />
                      {activeFinding.status === 'OPEN' && (
                        <button
                          type="button"
                          disabled={busyFindingId === activeFinding.id || batchBusy}
                          onClick={() => void handleToggleStatus(activeFinding, 'IGNORED')}
                          className="h-7 px-2.5 rounded-lg border border-stone-200/90 dark:border-zinc-700 text-xs font-medium text-stone-600 hover:text-[#141413] hover:border-stone-400 dark:text-zinc-300 dark:hover:text-zinc-100 transition-colors cursor-pointer disabled:opacity-45"
                        >
                          {t('deadTracks.ignore')}
                        </button>
                      )}
                      {activeFinding.status === 'IGNORED' && (
                        <button
                          type="button"
                          disabled={busyFindingId === activeFinding.id || batchBusy}
                          onClick={() => void handleToggleStatus(activeFinding, 'OPEN')}
                          className="inline-flex items-center gap-1 h-7 px-2.5 rounded-lg border border-stone-200/90 dark:border-zinc-700 text-xs font-medium text-stone-600 hover:text-[#141413] dark:text-zinc-300 transition-colors cursor-pointer disabled:opacity-45"
                        >
                          <RotateCcw className="size-3" aria-hidden="true" />
                          <span>{t('deadTracks.reopen')}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={busyFindingId === activeFinding.id || batchBusy}
                        onClick={() => void handleDeleteFinding(activeFinding)}
                        title={t('deadTracks.deleteRecord')}
                        aria-label={t('deadTracks.deleteRecord')}
                        className="size-7 rounded-lg border border-stone-200/90 dark:border-zinc-700 grid place-items-center text-stone-400 hover:text-[#c94a22] hover:border-[#c94a22]/40 dark:text-zinc-500 dark:hover:text-[#f9734c] transition-colors cursor-pointer disabled:opacity-45"
                      >
                        <Trash2 className="size-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>

                  {/* 1-Click Cross-Platform Rescue Switcher Row + Inline Search */}
                  <div className="px-5 sm:px-6 py-3.5 border-b border-stone-200/60 dark:border-zinc-800/80 space-y-2.5 bg-white/55 dark:bg-zinc-900/40">
                    <div className="flex flex-wrap items-center justify-between gap-2.5">
                      {/* 1-Click Platform Pills */}
                      <div className="flex flex-wrap items-center gap-1.5">
                        {rescuePlatformAccounts.map((acc) => {
                          const isSelectedPlatform = altTargetAccountId === acc.id;
                          const showZeroBadge =
                            isSelectedPlatform &&
                            !altSearching &&
                            altResult !== null &&
                            altResult.candidates.length === 0;
                          const showCountBadge =
                            isSelectedPlatform &&
                            !altSearching &&
                            altResult !== null &&
                            altResult.candidates.length > 0;

                          return (
                            <button
                              key={acc.id}
                              type="button"
                              disabled={replacingTrackId !== null}
                              onClick={() => handleSwitchTargetAccount(acc.id)}
                              className={cn(
                                'inline-flex items-center gap-1.5 h-8 px-3 rounded-full text-xs font-medium border transition-all cursor-pointer disabled:opacity-50',
                                isSelectedPlatform
                                  ? 'bg-[#141413] text-white border-[#141413] dark:bg-zinc-100 dark:text-zinc-900 dark:border-zinc-100 shadow-[0_2px_8px_rgba(20,20,19,0.14)]'
                                  : 'bg-white dark:bg-zinc-900 text-stone-700 dark:text-zinc-300 border-stone-200/90 dark:border-zinc-700 hover:border-stone-400 dark:hover:border-zinc-500',
                              )}
                            >
                              <PlatformLogo platform={acc.platform} className="size-3.5 shrink-0" />
                              <span className="truncate max-w-[130px]">{acc.label}</span>
                              {showCountBadge && (
                                <span className="font-mono text-[10.5px] px-1.5 rounded-full bg-white/20 text-white dark:bg-zinc-900/15 dark:text-zinc-900">
                                  {altResult.candidates.length}
                                </span>
                              )}
                              {showZeroBadge && (
                                <span className="font-mono text-[10.5px] px-1.5 rounded-full bg-white/15 text-stone-300 dark:bg-zinc-900/15 dark:text-zinc-600">
                                  0
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </div>

                      {/* Compact Keyword Re-search Box */}
                      <form
                        className="flex items-center gap-1.5 w-full sm:w-auto sm:min-w-[210px]"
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
                        <div className="relative flex-1">
                          <Search
                            className="size-3.5 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                            aria-hidden="true"
                          />
                          <Input
                            size="sm"
                            value={altQuery}
                            onChange={(e) => setAltQuery(e.target.value)}
                            placeholder={t('deadTracks.enterTitleArtistOr')}
                            disabled={altSearching || replacingTrackId !== null}
                            className="pl-8 rounded-full bg-white dark:bg-zinc-900 border-stone-200/90 dark:border-zinc-700"
                          />
                        </div>
                        <Button
                          type="submit"
                          variant="secondary"
                          size="sm"
                          iconOnly
                          loading={altSearching}
                          disabled={replacingTrackId !== null}
                          aria-label={t('deadTracks.findAlternatives')}
                        >
                          {!altSearching && <Search className="size-3.5" aria-hidden="true" />}
                        </Button>
                      </form>
                    </div>

                    {/* Secondary Contextual Row: Cross-Platform Target Playlist OR Same-Platform Auto-Remove */}
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      {isCrossPlatformTarget ? (
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-[11.5px] font-medium text-stone-500 dark:text-zinc-400">
                            {t('deadTracks.targetPlaylist')}
                          </span>
                          <div className="w-[220px]">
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
                              className="bg-white dark:bg-zinc-900 border-stone-200/90"
                            />
                          </div>
                        </div>
                      ) : activeFinding.status === 'OPEN' ? (
                        <label className="inline-flex items-center gap-2 text-[11.5px] text-stone-500 dark:text-zinc-400 cursor-pointer select-none">
                          <Switch
                            checked={altRemoveOriginal}
                            onChange={setAltRemoveOriginal}
                            ariaLabel={t('deadTracks.automaticallyRemoveTheDead')}
                            disabled={replacingTrackId !== null}
                          />
                          <span>{t('deadTracks.automaticallyRemoveTheDead')}</span>
                        </label>
                      ) : (
                        <span />
                      )}

                      {!altSearching && altResult && altResult.candidates.length > 0 && (
                        <span className="text-[11.5px] font-mono text-stone-400 dark:text-zinc-500">
                          {t('deadTracks.inlineCandidatesHeader', {
                            count: altResult.candidates.length,
                          })}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Rescue Bay Body: Clean Swiss Studio Candidate Catalog */}
                  <div className="flex-1 px-5 sm:px-6 py-4 overflow-y-auto max-h-[500px] space-y-3">
                    {/* Resolved Replacement Banner (when already REPLACED) */}
                    {activeFinding.status === 'REPLACED' && activeFinding.replacementTrack && (
                      <div className="rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-[#26664c]/20 px-4 py-2.5 flex items-center gap-2 flex-wrap text-xs text-[#26664c] dark:text-emerald-300">
                        <CheckCircle2 className="size-4 shrink-0" aria-hidden="true" />
                        <span className="font-medium">{t('deadTracks.replacedWith')}</span>
                        <span className="text-[#141413] dark:text-zinc-100 font-semibold">
                          {activeFinding.replacementTrack.title}
                        </span>
                        <span className="text-stone-500 dark:text-zinc-400">
                          ({activeFinding.replacementTrack.artists.join(' / ')})
                        </span>
                        <ArrowRight className="size-3 text-stone-400 shrink-0" aria-hidden="true" />
                        <PlatformLogo
                          platform={activeFinding.replacementTrack.platform}
                          className="size-3.5 shrink-0"
                        />
                        {activeFinding.replacementPlaylistName && (
                          <span className="text-stone-600 dark:text-zinc-300">
                            {activeFinding.replacementPlaylistName}
                          </span>
                        )}
                      </div>
                    )}

                    {altError ? (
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
                                activeFinding,
                                altTargetAccountId,
                                altQuery,
                                isCrossPlatformTarget
                                  ? altTargetPlaylistId || undefined
                                  : activeFinding.playlistId,
                              )
                            }
                          >
                            {t('common.retry')}
                          </Button>
                        }
                      />
                    ) : altSearching ? (
                      <div className="py-14 flex flex-col items-center justify-center gap-2.5 text-xs text-stone-500 dark:text-zinc-400">
                        <Loader2 className="size-5 animate-spin text-[#c94a22]" />
                        <span>{t('deadTracks.searchingPlayableAlternativesAnd')}</span>
                      </div>
                    ) : !altResult ? (
                      <div className="py-12 text-center space-y-3">
                        <p className="text-xs text-stone-500 dark:text-zinc-400">
                          {t('deadTracks.playableAlternatives')}
                        </p>
                        <Button
                          variant="secondary"
                          size="sm"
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
                        >
                          <Search className="size-3.5" aria-hidden="true" />
                          {t('deadTracks.findAlternatives')}
                        </Button>
                      </div>
                    ) : altResult.candidates.length === 0 ? (
                      <div className="rounded-xl bg-stone-50/70 dark:bg-zinc-950/40 border border-dashed border-stone-200 dark:border-zinc-800 px-5 py-8 text-center space-y-3.5">
                        <div className="space-y-1">
                          <div className="text-xs font-semibold text-[#141413] dark:text-zinc-200">
                            {t('deadTracks.noPlayableAlternativesFound')}
                          </div>
                          <p className="text-xs text-stone-500 dark:text-zinc-400">
                            {otherRescueAccounts.length > 0
                              ? t('deadTracks.tryOtherPlatformsHint')
                              : t('deadTracks.trySimplifyingYourSearch')}
                          </p>
                        </div>

                        {otherRescueAccounts.length > 0 && (
                          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                            {otherRescueAccounts.map((acc) => (
                              <button
                                key={acc.id}
                                type="button"
                                onClick={() => handleSwitchTargetAccount(acc.id)}
                                className="inline-flex items-center gap-1.5 h-8 px-3.5 rounded-full bg-white dark:bg-zinc-900 border border-stone-200/90 dark:border-zinc-700 hover:border-[#141413] dark:hover:border-zinc-400 text-xs font-medium text-[#141413] dark:text-zinc-100 shadow-2xs transition-all cursor-pointer"
                              >
                                <PlatformLogo platform={acc.platform} className="size-3.5" />
                                <span>{acc.label}</span>
                                <ArrowRight className="size-3 text-stone-400" />
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="rounded-xl border border-stone-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900/60 overflow-hidden">
                        {/* Crisp Swiss Column Header */}
                        <div className="hidden sm:grid sm:grid-cols-[24px_minmax(0,1fr)_88px_48px_108px] items-center gap-3 px-3.5 py-2 border-b border-stone-100 dark:border-zinc-800/80 bg-stone-50/70 dark:bg-zinc-950/40 text-[11px] font-medium text-stone-400 dark:text-zinc-500">
                          <span className="font-mono text-right">#</span>
                          <span>{t('deadTracks.colTrack')}</span>
                          <span className="text-right">{t('deadTracks.colDuration')}</span>
                          <span className="text-right">{t('deadTracks.colMatch')}</span>
                          <span />
                        </div>

                        <div className="divide-y divide-stone-100 dark:divide-zinc-800/70">
                          {altResult.candidates.slice(0, 12).map((cand, idx) => {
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
                                  'group/cand px-3.5 py-2.5 flex flex-wrap sm:grid sm:grid-cols-[24px_minmax(0,1fr)_88px_48px_108px] items-center gap-3 transition-colors',
                                  isCandPlaying
                                    ? 'bg-emerald-50/45 dark:bg-emerald-950/25'
                                    : 'hover:bg-stone-50/85 dark:hover:bg-zinc-800/35',
                                )}
                              >
                                {/* Index / Active Equalizer */}
                                <div className="hidden sm:flex items-center justify-end text-[11px] font-mono tabular-nums text-stone-400 dark:text-zinc-500">
                                  {isCandPlaying ? (
                                    <AudioEqualizer className="text-[#26664c] dark:text-emerald-400" />
                                  ) : (
                                    String(idx + 1).padStart(2, '0')
                                  )}
                                </div>

                                {/* Cover + 2-Line Editorial Track Meta (ZERO Pills) */}
                                <div className="flex items-center gap-3 min-w-0 flex-1">
                                  <button
                                    type="button"
                                    disabled={!cand.track.previewUrl}
                                    onClick={() =>
                                      cand.track.previewUrl &&
                                      togglePreviewAudio(cand.track.previewUrl)
                                    }
                                    title={
                                      cand.track.previewUrl
                                        ? isCandPlaying
                                          ? t('common.pausePreview')
                                          : t('common.play30sPreview')
                                        : undefined
                                    }
                                    className={cn(
                                      'relative size-[42px] rounded-full shrink-0 grid place-items-center ring-1 ring-black/25 dark:ring-white/15 shadow-[0_2px_7px_rgba(20,20,19,0.18)] overflow-hidden transition-transform duration-200',
                                      cand.track.previewUrl
                                        ? 'cursor-pointer group-hover/cand:scale-[1.04]'
                                        : 'cursor-default',
                                    )}
                                  >
                                    {/* Realistic Spinning 12" Vinyl Disc with Concentric Grooves & Specular Sheen */}
                                    <span
                                      className="size-full rounded-full grid place-items-center"
                                      style={{
                                        background:
                                          'conic-gradient(from 38deg, rgba(255,255,255,0.18) 0deg, transparent 46deg, rgba(255,255,255,0.03) 140deg, rgba(255,255,255,0.15) 216deg, transparent 268deg, rgba(255,255,255,0.18) 360deg), repeating-radial-gradient(circle, #0e0f12 0px, #0e0f12 1.3px, #21232a 1.3px, #21232a 2.5px)',
                                        animation: isCandPlaying
                                          ? 'ts-vinyl-spin 4.5s linear infinite'
                                          : undefined,
                                        willChange: isCandPlaying ? 'transform' : undefined,
                                      }}
                                    >
                                      {/* Vinyl Center Label (Album Cover or White-Label Promo Pressing) */}
                                      <span className="relative size-[21px] rounded-full overflow-hidden ring-1 ring-black/45 grid place-items-center bg-gradient-to-br from-[#e7e8ec] to-[#cfd2d9] dark:from-zinc-300 dark:to-zinc-400">
                                        {cand.track.coverUrl ? (
                                          <img
                                            src={cand.track.coverUrl}
                                            alt={cand.track.title}
                                            loading="lazy"
                                            referrerPolicy="no-referrer"
                                            className="size-full object-cover" decoding="async"
                                          />
                                        ) : (
                                          <span
                                            aria-hidden="true"
                                            className="w-3.5 h-[1.5px] rounded-full bg-[#c94a22]/80 -translate-y-[4px]"
                                          />
                                        )}
                                        {/* Center Spindle Pinhole */}
                                        <span
                                          aria-hidden="true"
                                          className="pointer-events-none absolute size-[4.5px] rounded-full bg-[#f4f4f3] dark:bg-zinc-900 ring-1 ring-black/50"
                                        />
                                      </span>
                                    </span>

                                    {cand.track.previewUrl && (
                                      <span
                                        className={cn(
                                          'absolute inset-0 rounded-full bg-black/45 text-white grid place-items-center transition-opacity',
                                          isCandPlaying
                                            ? 'opacity-100'
                                            : 'opacity-0 group-hover/cand:opacity-100',
                                        )}
                                      >
                                        {isCandPlaying ? (
                                          <Pause className="size-3.5 fill-current" />
                                        ) : (
                                          <Play className="size-3.5 fill-current ml-0.5" />
                                        )}
                                      </span>
                                    )}
                                  </button>

                                  <div className="min-w-0 flex-1">
                                    <div className="flex items-baseline gap-2 min-w-0">
                                      <span className="text-[13.5px] font-semibold text-[#141413] dark:text-zinc-100 truncate">
                                        {cand.track.title}
                                      </span>
                                      {isAlreadyInTarget && (
                                        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-stone-500 dark:text-zinc-400 whitespace-nowrap shrink-0">
                                          <span className="size-1.5 rounded-full bg-stone-400 dark:bg-zinc-500" />
                                          {t('deadTracks.inPlaylistShort')}
                                        </span>
                                      )}
                                    </div>
                                    <div className="text-[11.5px] text-stone-500 dark:text-zinc-400 truncate mt-0.5">
                                      <span>{cand.track.artists.join(' / ')}</span>
                                      {cand.track.album && (
                                        <span className="text-stone-400 dark:text-zinc-500">
                                          {' '}
                                          · {cand.track.album}
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                </div>

                                {/* Tabular Duration & Delta */}
                                <div className="text-right font-mono text-[11.5px] tabular-nums text-stone-500 dark:text-zinc-400 whitespace-nowrap">
                                  <span>{formatDuration(cand.track.durationMs)}</span>
                                  {deltaSec !== null && Math.abs(deltaSec) >= 2 && (
                                    <span className="text-[10.5px] text-stone-400 dark:text-zinc-500 ml-1">
                                      {deltaSec > 0 ? `+${deltaSec}s` : `${deltaSec}s`}
                                    </span>
                                  )}
                                </div>

                                {/* Clean Tabular Match Score (Editorial Ink, ZERO Green Badges) */}
                                <div
                                  className={cn(
                                    'text-right font-mono text-[11.5px] tabular-nums font-semibold',
                                    scorePct >= 90
                                      ? 'text-[#141413] dark:text-zinc-100'
                                      : 'text-stone-400 dark:text-zinc-500 font-normal',
                                  )}
                                >
                                  {scorePct}%
                                </div>

                                {/* Compact Action Button */}
                                <div className="flex items-center justify-end gap-1.5 ml-auto sm:ml-0">
                                  <button
                                    type="button"
                                    disabled={
                                      (replacingTrackId !== null && !isThisReplacing) ||
                                      (isCrossPlatformTarget && !altTargetPlaylistId)
                                    }
                                    onClick={() => void handleConfirmReplace(cand.track)}
                                    className={cn(
                                      'h-7 px-2.5 rounded-lg text-[11.5px] font-medium transition-all inline-flex items-center gap-1 cursor-pointer disabled:opacity-45 whitespace-nowrap',
                                      isAlreadyInTarget
                                        ? 'border border-stone-200/90 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-stone-600 dark:text-zinc-300 hover:border-[#141413] hover:text-[#141413] dark:hover:border-zinc-400 dark:hover:text-zinc-100'
                                        : idx === 0
                                          ? 'bg-[#141413] hover:bg-[#c94a22] text-white dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-[#e86b3c] dark:hover:text-white font-semibold'
                                          : 'border border-stone-200/90 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-[#141413] dark:text-zinc-200 hover:bg-[#141413] hover:text-white hover:border-[#141413] dark:hover:bg-zinc-100 dark:hover:text-zinc-900',
                                    )}
                                  >
                                    {isThisReplacing && (
                                      <Loader2 className="size-3 animate-spin" />
                                    )}
                                    <span>
                                      {isAlreadyInTarget
                                        ? t('deadTracks.markResolvedShort')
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
                      </div>
                    )}
                  </div>
                </section>
              </div>
            )}
          </div>
        );
      })()}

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
