import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Disc3,
  Loader2,
  Pause,
  Play,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import type {
  CanonicalTrack,
  PlatformAccountDto,
  PlaylistPolishPreviewDto,
  PlaylistPolishSortBy,
  PlaylistSummary,
  TrackVersionType,
  VersionUpgradeFindingDto,
  VersionUpgradeKind,
  VersionUpgradeScanResultDto,
} from '@tunesync/shared';
import { api } from '../api';
import { formatDuration, getPlatformLabel } from './Badges';
import { SyncRulesEmblem } from './EmptyIllustrations';
import { PlatformLogo } from './PlatformLogos';
import { TrackOpenLinks } from './TrackOpenLinks';
import { Button, EmptyState, Select, cn, type SelectOption } from './ui';
import { useI18n, type TranslationKey } from '../lib/i18n';

interface PlaylistPolishPanelProps {
  mode: 'polish' | 'upgrade';
  accounts: PlatformAccountDto[];
  onNotify: (msg: string, isError?: boolean) => void;
}

function isWritableAccount(acc: PlatformAccountDto): boolean {
  if (acc.platform === 'bilibili' || acc.platform === 'youtube') return false;
  if (acc.authMode === 'public_only') return false;
  return true;
}

const SORT_OPTIONS: Array<{
  value: PlaylistPolishSortBy;
  labelKey: TranslationKey;
  code: string;
  stampCode: string;
}> = [
  { value: 'artist_asc', labelKey: 'playlistPolish.sortArtistAsc', code: '01', stampCode: 'ARTIST A-Z' },
  { value: 'title_asc', labelKey: 'playlistPolish.sortTitleAsc', code: '02', stampCode: 'TITLE A-Z' },
  { value: 'release_date_desc', labelKey: 'playlistPolish.sortDateDesc', code: '03', stampCode: 'RELEASE NEWEST' },
  { value: 'release_date_asc', labelKey: 'playlistPolish.sortDateAsc', code: '04', stampCode: 'RELEASE OLDEST' },
  { value: 'duration_asc', labelKey: 'playlistPolish.sortDurationAsc', code: '05', stampCode: 'DURATION SHORTEST' },
];

const SIDE_PAGE_SIZE = 30;

function getVinylSideCode(pageIdx: number): string {
  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  if (pageIdx < 26) return letters[pageIdx]!;
  const first = letters[Math.floor(pageIdx / 26) - 1] ?? 'A';
  const second = letters[pageIdx % 26] ?? 'A';
  return `${first}${second}`;
}

function formatTotalRuntime(totalMs: number): string {
  if (!totalMs || totalMs <= 0) return '0m';
  const totalMin = Math.round(totalMs / 60000);
  if (totalMin < 60) {
    return `${totalMin}m`;
  }
  const hours = totalMin / 60;
  if (hours >= 10) {
    return `${hours.toFixed(1)}h`;
  }
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return `${h}h ${m}m`;
}

/** Deterministic Swiss studio 1D barcode SVG for album back-cover imprint */
function MasteringBarcode({ seed }: { seed: string }) {
  const bars = useMemo(() => {
    let hash = 2166136261;
    for (let i = 0; i < seed.length; i += 1) {
      hash ^= seed.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    const widths: number[] = [2, 1, 2]; // start guard
    for (let i = 0; i < 24; i += 1) {
      hash = Math.imul(hash ^ (i * 2654435761), 16777619) >>> 0;
      widths.push((hash % 3) + 1);
    }
    widths.push(2, 1, 2); // end guard
    const rects: Array<{ x: number; w: number }> = [];
    let x = 0;
    for (let i = 0; i < widths.length; i += 1) {
      const w = widths[i]!;
      if (i % 2 === 0) {
        rects.push({ x, w });
      }
      x += w;
    }
    return { rects, totalWidth: x };
  }, [seed]);

  return (
    <svg
      viewBox={`0 0 ${bars.totalWidth} 22`}
      className="h-[22px] w-[96px] text-[#141413] dark:text-zinc-300 opacity-80 shrink-0"
      aria-hidden="true"
    >
      {bars.rects.map((r, i) => (
        <rect key={i} x={r.x} y={0} width={r.w} height={22} fill="currentColor" />
      ))}
    </svg>
  );
}

const UPGRADE_KIND_OPTIONS: Array<{
  value: VersionUpgradeKind;
  labelKey: TranslationKey;
  shortKey: TranslationKey;
  stampEn: string;
  code: string;
}> = [
  {
    value: 'COMPILATION_TO_ALBUM',
    labelKey: 'playlistPolish.kindCompilation',
    shortKey: 'playlistPolish.upgradeKindShortCompilation',
    stampEn: 'ORIGINAL ALBUM',
    code: '01',
  },
  {
    value: 'LIVE_TO_STUDIO',
    labelKey: 'playlistPolish.kindLiveToStudio',
    shortKey: 'playlistPolish.upgradeKindShortLive',
    stampEn: 'STUDIO MASTER',
    code: '02',
  },
  {
    value: 'REMASTER_OR_HIRES',
    labelKey: 'playlistPolish.kindRemaster',
    shortKey: 'playlistPolish.upgradeKindShortRemaster',
    stampEn: 'REMASTER',
    code: '03',
  },
];

function extractReleaseYear(dateStr?: string): string | null {
  if (!dateStr) return null;
  const m = /\b(19\d{2}|20\d{2})\b/.exec(dateStr);
  return m ? m[1]! : null;
}

/** Authentic clear-polystyrene CD Jewel Case (142 × 125 mm) with translucent cover & gleaming optical CD underneath */
function CdJewelCase({
  coverUrl,
  alt,
  muted = false,
  elevated = false,
  isPlaying = false,
  isLoadingPreview = false,
  onTogglePlay,
  playLabel,
}: {
  coverUrl?: string;
  alt: string;
  muted?: boolean;
  elevated?: boolean;
  isPlaying?: boolean;
  isLoadingPreview?: boolean;
  onTogglePlay?: () => void;
  playLabel?: string;
}) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [coverUrl]);

  return (
    <div
      className={cn(
        'group/jewel relative w-[184px] sm:w-[196px] h-[162px] sm:h-[172px] rounded-[3px] p-[5px] select-none transition-all duration-300',
        // Outer crystal clear double-walled polystyrene shell with bright refractive rim
        'bg-gradient-to-br from-white/95 via-[#e9ecf0]/90 to-[#cfd4dc]/92 dark:from-zinc-500/45 dark:via-zinc-700/55 dark:to-zinc-900/80 border',
        elevated
          ? 'border-[#b9c0ca] dark:border-zinc-500/75 shadow-[0_18px_36px_rgba(20,20,19,0.16),0_4px_10px_rgba(20,20,19,0.08),inset_0_1px_0_rgba(255,255,255,0.98),inset_0_-1px_0_rgba(255,255,255,0.65)]'
          : 'border-[#c8ced7] dark:border-zinc-600/70 shadow-[0_8px_20px_rgba(20,20,19,0.09),0_2px_4px_rgba(20,20,19,0.05),inset_0_1px_0_rgba(255,255,255,0.9)]',
      )}
    >
      {/* Left Spine Upper & Lower Molded Clear Hinge Notches (signature jewel-case silhouette) */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute -top-[1.5px] left-[19px] w-[9px] h-[4px] rounded-t-[1.5px] bg-white/90 dark:bg-zinc-400/70 border border-b-0 border-black/20"
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-[1.5px] left-[19px] w-[9px] h-[4px] rounded-b-[1.5px] bg-white/90 dark:bg-zinc-400/70 border border-t-0 border-black/20"
      />
      {/* Right Edge Molded Thumb-Open Grip Lip */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute right-[1px] top-1/2 -translate-y-1/2 w-[2px] h-[34px] rounded-full bg-white/85 dark:bg-white/35 shadow-[0_0_2px_rgba(0,0,0,0.3)]"
      />

      {/* Inner Clear Polystyrene Case Assembly */}
      <div className="relative size-full rounded-[1.5px] overflow-hidden flex border border-black/22 dark:border-white/15 bg-[#dfe3e8] dark:bg-zinc-900 shadow-[inset_0_1px_3px_rgba(0,0,0,0.22)]">
        {/* LEFT: Authentic Translucent Frosted Ribbed Plastic Tray Spine */}
        <div
          aria-hidden="true"
          className="relative w-[22px] h-full shrink-0 border-r border-black/22 dark:border-white/15 bg-gradient-to-b from-[#d8dde4] via-[#c7cdd6] to-[#b5bcc7] dark:from-zinc-700 dark:via-zinc-800 dark:to-zinc-900"
          style={{
            backgroundImage:
              'repeating-linear-gradient(90deg, rgba(255,255,255,0.62) 0px, rgba(255,255,255,0.62) 1.2px, rgba(20,24,32,0.18) 1.2px, rgba(20,24,32,0.18) 2.8px)',
          }}
        >
          {/* Molded Upper & Lower Transparent Hinge Pins */}
          <span className="absolute top-[7px] left-1/2 -translate-x-1/2 w-[12px] h-[9px] rounded-[1.5px] bg-white/60 dark:bg-white/15 border border-black/20 shadow-[inset_0_1px_1px_rgba(255,255,255,0.9)]" />
          <span className="absolute bottom-[7px] left-1/2 -translate-x-1/2 w-[12px] h-[9px] rounded-[1.5px] bg-white/60 dark:bg-white/15 border border-black/20 shadow-[inset_0_1px_1px_rgba(255,255,255,0.9)]" />
          {/* Vertical crystal light streak along hinge crease */}
          <span className="absolute inset-y-0 right-0 w-[2px] bg-gradient-to-b from-white/75 via-white/30 to-white/70" />
        </div>

        {/* RIGHT: Square Recessed CD Tray + Gleaming Optical Silver Disc + Translucent Album Cover Film */}
        <div className="relative flex-1 h-full overflow-hidden bg-gradient-to-br from-[#e7eaef] via-[#d8dde4] to-[#c9cfd8] dark:from-zinc-800 dark:via-zinc-850 dark:to-zinc-950 grid place-items-center">
          {/* Molded Circular CD Tray Well Shadow */}
          <span
            aria-hidden="true"
            className="pointer-events-none absolute size-[144px] sm:size-[152px] rounded-full border border-black/12 dark:border-white/10 shadow-[inset_0_2px_8px_rgba(0,0,0,0.2)]"
          />

          {/* LAYER 1: Real Full-Scale Iridescent Optical Compact Disc Underneath */}
          <div
            aria-hidden="true"
            className="pointer-events-none relative size-[138px] sm:size-[146px] rounded-full ring-1 ring-black/25 shadow-[0_3px_10px_rgba(0,0,0,0.25)] grid place-items-center"
            style={{
              background:
                'conic-gradient(from 18deg, #eceff3 0deg, #cfd8e8 32deg, #f3d7e4 56deg, #d7f0e6 84deg, #f7f4d6 112deg, #c6cedb 148deg, #f1f3f6 184deg, #cbd8eb 216deg, #efd3e2 246deg, #d2eee4 276deg, #f4f1d2 308deg, #cfd6e0 338deg, #eceff3 360deg)',
              animation: 'ts-vinyl-spin 6.5s linear infinite',
              animationPlayState: isPlaying ? 'running' : 'paused',
              willChange: isPlaying ? 'transform' : undefined,
            }}
          >
            {/* Subtle metallic concentric optical data tracks */}
            <span
              className="absolute inset-[3px] rounded-full opacity-55"
              style={{
                background:
                  'repeating-radial-gradient(circle, transparent 0px, transparent 2px, rgba(255,255,255,0.32) 2px, rgba(255,255,255,0.32) 3px)',
              }}
            />
            {/* Inner translucent polycarbonate clamping ring */}
            <span className="relative size-[44px] rounded-full bg-white/55 dark:bg-zinc-200/40 border border-black/20 shadow-[inset_0_1px_3px_rgba(0,0,0,0.25)] grid place-items-center">
              {/* Outer mirror stacking ring */}
              <span className="size-[34px] rounded-full border border-white/75 grid place-items-center bg-[#d7dce3]/75">
                {/* Molded multi-tooth rosette center spindle button */}
                <span className="size-[20px] rounded-full bg-gradient-to-b from-[#f4f5f7] to-[#bcc2cc] border border-black/35 shadow-[inset_0_1px_2px_rgba(255,255,255,0.9),0_1px_2px_rgba(0,0,0,0.3)] grid place-items-center">
                  <span className="size-[7px] rounded-full bg-[#3f434a]/75 shadow-[inset_0_1px_2px_rgba(0,0,0,0.65)]" />
                </span>
              </span>
            </span>
          </div>

          {/* LAYER 2: Crisp Translucent Album Cover Film (high clarity + delicate optical CD bleed-through) */}
          {coverUrl && !failed ? (
            <img
              src={coverUrl}
              alt={alt}
              loading="lazy"
              referrerPolicy="no-referrer"
              onError={() => setFailed(true)}
              className={cn(
                'pointer-events-none absolute inset-0 size-full object-cover transition-all duration-300',
                muted
                  ? 'opacity-[0.82] contrast-[1.04] saturate-[0.88] group-hover/jewel:opacity-[0.72]'
                  : 'opacity-[0.88] contrast-[1.06] saturate-[1.06] group-hover/jewel:opacity-[0.78]',
              )}
              style={{
                // Gentle radial translucency around center spindle & disc rim without washing out artwork
                WebkitMaskImage:
                  'radial-gradient(circle at 50% 50%, rgba(0,0,0,0.82) 0%, rgba(0,0,0,0.88) 26%, rgba(0,0,0,0.96) 62%, rgba(0,0,0,1) 100%)',
                maskImage:
                  'radial-gradient(circle at 50% 50%, rgba(0,0,0,0.82) 0%, rgba(0,0,0,0.88) 26%, rgba(0,0,0,0.96) 62%, rgba(0,0,0,1) 100%)',
              }} decoding="async"
            />
          ) : null}

          {/* LAYER 3: Subtle Disc Rim & Iridescent Sheen (soft-light preserves deep blacks) */}
          <span
            aria-hidden="true"
            className="pointer-events-none absolute size-[138px] sm:size-[146px] rounded-full mix-blend-soft-light opacity-45 ring-1 ring-white/25"
            style={{
              background:
                'conic-gradient(from 42deg, rgba(255,255,255,0.55) 0deg, transparent 42deg, rgba(160,210,255,0.35) 95deg, transparent 150deg, rgba(255,255,255,0.45) 210deg, transparent 260deg, rgba(255,210,235,0.3) 310deg, rgba(255,255,255,0.55) 360deg)',
            }}
          />

          {/* LAYER 4: Authentic 4 Molded Clear-Acrylic Booklet Retaining Tabs (2 Top, 2 Bottom) */}
          <span
            aria-hidden="true"
            className="pointer-events-none absolute top-0 left-[18%] w-[15px] h-[4.5px] rounded-b-[3px] bg-white/75 border-x border-b border-black/25 shadow-[0_1px_2px_rgba(0,0,0,0.2)]"
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute top-0 right-[18%] w-[15px] h-[4.5px] rounded-b-[3px] bg-white/75 border-x border-b border-black/25 shadow-[0_1px_2px_rgba(0,0,0,0.2)]"
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute bottom-0 left-[18%] w-[15px] h-[4.5px] rounded-t-[3px] bg-white/75 border-x border-t border-black/25 shadow-[0_-1px_2px_rgba(0,0,0,0.2)]"
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute bottom-0 right-[18%] w-[15px] h-[4.5px] rounded-t-[3px] bg-white/75 border-x border-t border-black/25 shadow-[0_-1px_2px_rgba(0,0,0,0.2)]"
          />

          {/* LAYER 5: Crisp Clear-Acrylic Lid Reflection (clean specular glint, zero milky haze) */}
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 shadow-[inset_0_1px_0_rgba(255,255,255,0.65),inset_0_-1px_0_rgba(255,255,255,0.25),inset_-1px_0_0_rgba(255,255,255,0.4)]"
            style={{
              background:
                'linear-gradient(126deg, rgba(255,255,255,0.22) 0%, rgba(255,255,255,0.04) 20%, transparent 21%, transparent 64%, rgba(255,255,255,0.11) 65%, rgba(255,255,255,0.02) 76%, transparent 77%)',
            }}
          />

          {/* Sleek Translucent Frosted Glass Play Button in Bottom-Right Corner */}
          {onTogglePlay && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onTogglePlay();
              }}
              title={playLabel}
              aria-label={playLabel}
              className={cn(
                'absolute bottom-2 right-2 z-20 size-7 rounded-full grid place-items-center transition-all duration-150 cursor-pointer backdrop-blur-md shadow-[0_2px_8px_rgba(0,0,0,0.32)]',
                isPlaying
                  ? 'bg-[#c94a22] text-white ring-1 ring-white/40 scale-105'
                  : 'bg-black/48 hover:bg-black/72 text-white ring-1 ring-white/35 opacity-85 group-hover/jewel:opacity-100 group-hover/jewel:scale-105',
              )}
            >
              {isLoadingPreview ? (
                <Loader2 className="size-3 animate-spin" />
              ) : isPlaying ? (
                <Pause className="size-3 fill-current" />
              ) : (
                <Play className="size-3 fill-current ml-0.5" />
              )}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function TrackSleeveThumb({
  coverUrl,
  alt,
  muted = false,
}: {
  coverUrl?: string;
  alt: string;
  muted?: boolean;
}) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [coverUrl]);

  return (
    <span className="size-9 rounded-[7px] overflow-hidden bg-stone-100 dark:bg-zinc-800 ring-1 ring-black/8 dark:ring-white/10 shrink-0 grid place-items-center shadow-[0_1px_3px_rgba(20,20,19,0.06)]">
      {coverUrl && !failed ? (
        <img
          src={coverUrl}
          alt={alt}
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className={cn('size-full object-cover', muted && 'grayscale-[30%] opacity-90')} decoding="async"
        />
      ) : (
        <Disc3 className="size-4 text-stone-400 dark:text-zinc-500" aria-hidden="true" />
      )}
    </span>
  );
}

export function PlaylistPolishPanel({ mode, accounts, onNotify }: PlaylistPolishPanelProps) {
  const { t, isEn } = useI18n();
  const writableAccounts = useMemo(() => accounts.filter(isWritableAccount), [accounts]);

  const [accountId, setAccountId] = useState('');
  const [playlists, setPlaylists] = useState<PlaylistSummary[]>([]);
  const [loadingPlaylists, setLoadingPlaylists] = useState(false);
  const [playlistId, setPlaylistId] = useState('');

  // Polish (Sort) state
  const [sortBy, setSortBy] = useState<PlaylistPolishSortBy>('artist_asc');
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [preview, setPreview] = useState<PlaylistPolishPreviewDto | null>(null);
  const [sorting, setSorting] = useState(false);
  const [sidePage, setSidePage] = useState(0);
  const previewSeqRef = useRef(0);

  // Upgrade state (persisted background runs + Scheme B archival inspector)
  const [selectedKinds, setSelectedKinds] = useState<VersionUpgradeKind[]>([
    'COMPILATION_TO_ALBUM',
    'LIVE_TO_STUDIO',
    'REMASTER_OR_HIRES',
  ]);
  const [maxTracks, setMaxTracks] = useState(100);
  const [startingScan, setStartingScan] = useState(false);
  const [upgradeRuns, setUpgradeRuns] = useState<VersionUpgradeScanResultDto[]>([]);
  const [selectedUpgradeRunId, setSelectedUpgradeRunId] = useState<string | null>(null);
  const [selectedFindingIds, setSelectedFindingIds] = useState<Set<string>>(new Set());
  const [activeUpgradeFindingId, setActiveUpgradeFindingId] = useState<string | null>(null);
  const [applyingUpgrades, setApplyingUpgrades] = useState(false);
  const [applyingSingleId, setApplyingSingleId] = useState<string | null>(null);
  const [cdSwapPhase, setCdSwapPhase] = useState<'idle' | 'replacing' | 'exiting'>('idle');
  const cdSwapTimersRef = useRef<number[]>([]);

  const clearCdSwapTimers = useCallback(() => {
    for (const id of cdSwapTimersRef.current) {
      window.clearTimeout(id);
    }
    cdSwapTimersRef.current = [];
  }, []);

  useEffect(() => {
    return () => {
      clearCdSwapTimers();
    };
  }, [clearCdSwapTimers]);

  // Built-in 30s audio preview for CD Jewel Case A/B auditioning
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);
  const [playingTrackKey, setPlayingTrackKey] = useState<string | null>(null);
  const [loadingPreviewKey, setLoadingPreviewKey] = useState<string | null>(null);

  const stopUpgradePreview = useCallback(() => {
    const audio = previewAudioRef.current;
    if (audio) {
      audio.onended = null;
      audio.onerror = null;
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
      previewAudioRef.current = null;
    }
    setPlayingTrackKey(null);
  }, []);

  useEffect(() => {
    return () => {
      stopUpgradePreview();
    };
  }, [stopUpgradePreview]);

  const upgradePreviewSeqRef = useRef(0);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      upgradePreviewSeqRef.current += 1;
    };
  }, []);

  const handleToggleTrackPreview = useCallback(
    async (trackKey: string, track: CanonicalTrack) => {
      const seq = ++upgradePreviewSeqRef.current;
      if (playingTrackKey === trackKey) {
        stopUpgradePreview();
        return;
      }
      stopUpgradePreview();

      let url = track.previewUrl;
      if (!url) {
        setLoadingPreviewKey(trackKey);
        try {
          const res = await api.getLibraryPreview({
            title: track.title,
            artist: track.artists[0],
            isrc: track.isrc,
            cacheKey: `${track.platform}:${track.trackId}`,
          });
          url = res.previewUrl ?? undefined;
        } catch {
          url = undefined;
        } finally {
          if (mountedRef.current) {
            setLoadingPreviewKey((cur) => (cur === trackKey ? null : cur));
          }
        }
      }

      if (!mountedRef.current || seq !== upgradePreviewSeqRef.current) return;

      if (!url) {
        onNotify(t('library.no30sAudioPreview'), true);
        return;
      }

      const audio = new Audio(url);
      previewAudioRef.current = audio;
      setPlayingTrackKey(trackKey);
      audio.onended = () => setPlayingTrackKey((cur) => (cur === trackKey ? null : cur));
      audio.onerror = () => {
        setPlayingTrackKey((cur) => (cur === trackKey ? null : cur));
        onNotify(t('common.audioPreviewIsCurrently'), true);
      };
      void audio.play().catch(() => {
        if (!mountedRef.current || seq !== upgradePreviewSeqRef.current) return;
        setPlayingTrackKey((cur) => (cur === trackKey ? null : cur));
        onNotify(t('common.browserBlockedOrFailed'), true);
      });
    },
    [playingTrackKey, stopUpgradePreview, onNotify, t],
  );

  const upgradeResult = useMemo(
    () => upgradeRuns.find((r) => r.id === selectedUpgradeRunId) ?? upgradeRuns[0] ?? null,
    [upgradeRuns, selectedUpgradeRunId],
  );
  const hasRunningUpgrade = useMemo(
    () => upgradeRuns.some((r) => r.status === 'RUNNING'),
    [upgradeRuns],
  );

  const loadUpgradeRuns = useCallback(async () => {
    try {
      const res = await api.listPlaylistUpgradeRuns(20);
      setUpgradeRuns(res.runs);
      setSelectedUpgradeRunId((prev) => {
        if (prev && res.runs.some((r) => r.id === prev)) return prev;
        return res.runs[0]?.id ?? null;
      });
    } catch {
      // ignore background poll error
    }
  }, []);

  useEffect(() => {
    if (mode === 'upgrade') {
      void loadUpgradeRuns();
    }
  }, [mode, loadUpgradeRuns]);

  useEffect(() => {
    if (mode !== 'upgrade' || !hasRunningUpgrade) return;
    let cancelled = false;
    let timerId: number | null = null;
    const schedule = () => {
      if (cancelled) return;
      timerId = window.setTimeout(async () => {
        if (cancelled) return;
        try {
          if (!document.hidden) {
            await loadUpgradeRuns();
          }
        } finally {
          schedule();
        }
      }, 2500);
    };
    schedule();
    return () => {
      cancelled = true;
      if (timerId !== null) window.clearTimeout(timerId);
    };
  }, [mode, hasRunningUpgrade, loadUpgradeRuns]);

  useEffect(() => {
    if (upgradeResult?.status === 'COMPLETED') {
      setSelectedFindingIds(new Set(upgradeResult.findings.map((f) => f.id)));
    }
  }, [upgradeResult?.id, upgradeResult?.status]);

  useEffect(() => {
    if (writableAccounts.length > 0 && !accountId) {
      setAccountId(writableAccounts[0]!.id);
    }
  }, [writableAccounts, accountId]);

  useEffect(() => {
    if (!accountId) {
      setPlaylists([]);
      setPlaylistId('');
      return;
    }
    let cancelled = false;
    setLoadingPlaylists(true);
    api
      .getPlaylists(accountId)
      .then((list) => {
        if (cancelled) return;
        const editable = list.filter((p) => p.editable !== false);
        setPlaylists(editable);
        setPlaylistId(editable[0]?.id ?? '');
      })
      .catch(() => {
        if (!cancelled) {
          setPlaylists([]);
          setPlaylistId('');
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingPlaylists(false);
      });
    return () => {
      cancelled = true;
    };
  }, [accountId]);

  const currentPlaylist = useMemo(
    () => playlists.find((p) => p.id === playlistId) ?? null,
    [playlists, playlistId],
  );

  const accountSelectOptions: SelectOption[] = useMemo(
    () =>
      writableAccounts.map((acc) => ({
        value: acc.id,
        label: acc.displayName,
        badge: getPlatformLabel(acc.platform, isEn),
        icon: <PlatformLogo platform={acc.platform} className="size-4 shrink-0" />,
      })),
    [writableAccounts, isEn],
  );

  const playlistSelectOptions: SelectOption[] = useMemo(
    () =>
      playlists.map((pl) => ({
        value: pl.id,
        label: pl.name,
        badge: pl.trackCount != null ? String(pl.trackCount) : undefined,
      })),
    [playlists],
  );

  const scanLimitOptions: SelectOption[] = useMemo(
    () => [
      { value: '50', label: t('playlistPolish.scanLimitOption', { count: 50 }) },
      { value: '100', label: t('playlistPolish.scanLimitOption', { count: 100 }) },
      { value: '200', label: t('playlistPolish.scanLimitOption', { count: 200 }) },
      { value: '0', label: t('playlistPolish.scanLimitAll') },
    ],
    [t],
  );

  const handleLoadPreview = useCallback(
    async (overrideSortBy?: PlaylistPolishSortBy) => {
      if (!accountId || !playlistId) return;
      const reqSeq = ++previewSeqRef.current;
      setLoadingPreview(true);
      try {
        const res = await api.previewPlaylistPolish({
          accountId,
          playlistId,
          playlistName: currentPlaylist?.name,
          sortBy: overrideSortBy ?? sortBy,
        });
        if (previewSeqRef.current === reqSeq) {
          setPreview(res);
          setSidePage(0);
        }
      } catch (err) {
        if (previewSeqRef.current === reqSeq) {
          onNotify(err instanceof Error ? err.message : String(err), true);
        }
      } finally {
        if (previewSeqRef.current === reqSeq) {
          setLoadingPreview(false);
        }
      }
    },
    [accountId, playlistId, currentPlaylist?.name, sortBy, onNotify],
  );

  // Auto-load cue sheet preview in polish mode whenever playlist or sort rule changes
  useEffect(() => {
    if (mode !== 'polish' || !accountId || !playlistId) return;
    void handleLoadPreview(sortBy);
  }, [mode, accountId, playlistId, sortBy, handleLoadPreview]);

  const handleApplySort = async () => {
    if (!preview || !preview.orderChanged) return;
    setSorting(true);
    try {
      const res = await api.applyPlaylistSort({
        accountId: preview.accountId,
        playlistId: preview.playlistId,
        orderedTrackIds: preview.proposedOrder.map((t) => t.trackId),
      });
      onNotify(t('playlistPolish.sortSuccess', { count: res.reorderedCount }));
      await handleLoadPreview();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setSorting(false);
    }
  };

  const toggleKind = (kind: VersionUpgradeKind) => {
    setSelectedKinds((prev) => {
      if (prev.includes(kind)) {
        return prev.length > 1 ? prev.filter((k) => k !== kind) : prev;
      }
      return [...prev, kind];
    });
  };

  const handleScanUpgrades = async () => {
    if (!accountId || !playlistId) return;
    setStartingScan(true);
    try {
      const started = await api.startPlaylistVersionUpgradeScan({
        accountId,
        playlistId,
        playlistName: currentPlaylist?.name,
        kinds: selectedKinds,
        maxTracks,
      });
      setUpgradeRuns((prev) => [started, ...prev.filter((r) => r.id !== started.id)]);
      setSelectedUpgradeRunId(started.id ?? null);
      onNotify(t('playlistPolish.upgradeScanStarted'));
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setStartingScan(false);
    }
  };

  const handleDeleteUpgradeRun = async (runId: string) => {
    try {
      await api.deletePlaylistUpgradeRun(runId);
      setUpgradeRuns((prev) => prev.filter((r) => r.id !== runId));
      if (selectedUpgradeRunId === runId) setSelectedUpgradeRunId(null);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    }
  };

  const handleApplyUpgrades = async () => {
    if (!upgradeResult) return;
    const picked = upgradeResult.findings.filter((f) => selectedFindingIds.has(f.id));
    if (picked.length === 0) return;
    stopUpgradePreview();
    setApplyingUpgrades(true);
    try {
      const res = await api.applyPlaylistVersionUpgrades({
        accountId: upgradeResult.accountId,
        playlistId: upgradeResult.playlistId,
        runId: upgradeResult.id,
        replacements: picked.map((f) => ({
          oldTrackId: f.currentTrack.trackId,
          newTrackId: f.candidateTrack.trackId,
        })),
      });
      onNotify(t('playlistPolish.upgradeApplySuccess', { count: res.replacedCount }));
      const removedIds = new Set(picked.map((f) => f.id));
      setUpgradeRuns((prev) =>
        prev.map((r) =>
          r.id === upgradeResult.id
            ? { ...r, findings: r.findings.filter((f) => !removedIds.has(f.id)) }
            : r,
        ),
      );
      setSelectedFindingIds(new Set());
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setApplyingUpgrades(false);
    }
  };

  const handleApplySingleUpgrade = async (finding: VersionUpgradeFindingDto) => {
    if (!upgradeResult || cdSwapPhase !== 'idle') return;
    stopUpgradePreview();
    setApplyingSingleId(finding.id);
    try {
      const res = await api.applyPlaylistVersionUpgrades({
        accountId: upgradeResult.accountId,
        playlistId: upgradeResult.playlistId,
        runId: upgradeResult.id,
        replacements: [
          {
            oldTrackId: finding.currentTrack.trackId,
            newTrackId: finding.candidateTrack.trackId,
          },
        ],
      });
      onNotify(t('playlistPolish.upgradeApplySuccess', { count: res.replacedCount }));
      setApplyingSingleId(null);

      // Phase 1: Old CD glides out left, New Master CD slides to exact dead-center showcase
      clearCdSwapTimers();
      setCdSwapPhase('replacing');

      const t1 = window.setTimeout(() => {
        // Phase 2: Centered upgraded CD gracefully rises out before next pair loads in
        setCdSwapPhase('exiting');
      }, 860);

      const t2 = window.setTimeout(() => {
        // Phase 3: Remove upgraded finding so next pair mounts with smooth rise-up entrance
        setUpgradeRuns((prev) =>
          prev.map((r) =>
            r.id === upgradeResult.id
              ? { ...r, findings: r.findings.filter((f) => f.id !== finding.id) }
              : r,
          ),
        );
        setSelectedFindingIds((prev) => {
          if (!prev.has(finding.id)) return prev;
          const next = new Set(prev);
          next.delete(finding.id);
          return next;
        });
        setCdSwapPhase('idle');
      }, 1120);

      cdSwapTimersRef.current = [t1, t2];
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
      setApplyingSingleId(null);
      setCdSwapPhase('idle');
    }
  };

  const upgradeFindings = upgradeResult?.findings ?? [];

  const activeUpgradeFindingIndex = useMemo(() => {
    if (upgradeFindings.length === 0) return -1;
    if (activeUpgradeFindingId) {
      const idx = upgradeFindings.findIndex((f) => f.id === activeUpgradeFindingId);
      if (idx >= 0) return idx;
    }
    return 0;
  }, [upgradeFindings, activeUpgradeFindingId]);

  const activeUpgradeFinding =
    activeUpgradeFindingIndex >= 0 ? upgradeFindings[activeUpgradeFindingIndex]! : null;

  // Stop audio preview when switching findings or runs
  useEffect(() => {
    stopUpgradePreview();
  }, [activeUpgradeFinding?.id, upgradeResult?.id, stopUpgradePreview]);

  // Keyboard ↑ / ↓ navigation across upgradable tracks in Scheme B
  useEffect(() => {
    if (mode !== 'upgrade' || upgradeFindings.length <= 1) return;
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
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        const prevIdx =
          (activeUpgradeFindingIndex - 1 + upgradeFindings.length) % upgradeFindings.length;
        setActiveUpgradeFindingId(upgradeFindings[prevIdx]!.id);
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        const nextIdx = (activeUpgradeFindingIndex + 1) % upgradeFindings.length;
        setActiveUpgradeFindingId(upgradeFindings[nextIdx]!.id);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mode, upgradeFindings, activeUpgradeFindingIndex]);

  const getVersionLabel = (version?: TrackVersionType): string => {
    if (!version || version === 'UNKNOWN') return '—';
    return t(`badges.version.${version}` as TranslationKey);
  };

  const getUpgradeKindMeta = (kind: VersionUpgradeKind) => {
    const found = UPGRADE_KIND_OPTIONS.find((o) => o.value === kind) ?? UPGRADE_KIND_OPTIONS[0]!;
    return {
      fullLabel: t(found.labelKey),
      shortLabel: t(found.shortKey),
      stampEn: found.stampEn,
      dotClass:
        kind === 'LIVE_TO_STUDIO'
          ? 'bg-[#c94a22]'
          : kind === 'COMPILATION_TO_ALBUM'
            ? 'bg-[#141413] dark:bg-zinc-200'
            : 'bg-stone-500 dark:bg-zinc-400',
    };
  };

  const changedTrackCount = useMemo(() => {
    if (!preview) return 0;
    return preview.proposedOrder.reduce(
      (sum, item, idx) => sum + (item.index !== idx ? 1 : 0),
      0,
    );
  }, [preview]);

  const totalPreviewDurationMs = useMemo(() => {
    if (!preview) return 0;
    return preview.proposedOrder.reduce((sum, item) => sum + (item.durationMs ?? 0), 0);
  }, [preview]);

  const totalSides = useMemo(() => {
    if (!preview || preview.proposedOrder.length === 0) return 1;
    return Math.max(1, Math.ceil(preview.proposedOrder.length / SIDE_PAGE_SIZE));
  }, [preview]);

  const safeSidePage = Math.min(sidePage, totalSides - 1);
  const currentSortMeta = SORT_OPTIONS.find((o) => o.value === sortBy) ?? SORT_OPTIONS[0]!;
  const currentAccount = useMemo(
    () => writableAccounts.find((a) => a.id === accountId) ?? null,
    [writableAccounts, accountId],
  );

  if (writableAccounts.length === 0) {
    return (
      <section className="rounded-2xl bg-white dark:bg-zinc-900 border border-stone-200/85 dark:border-zinc-800 p-8 shadow-[0_1px_4px_rgba(20,20,19,0.03)]">
        <EmptyState
          illustration={<SyncRulesEmblem />}
          title={t('playlistPolish.noWritableTitle')}
          description={t('playlistPolish.noWritableDesc')}
        />
      </section>
    );
  }

  /* =========================================================================
     MODE 1 (Scheme C): Album Back-Cover Mastering Cue Sheet + Toggle Control Deck
     ========================================================================= */
  if (mode === 'polish') {
    const sideStart = safeSidePage * SIDE_PAGE_SIZE;
    const sideTracks = preview
      ? preview.proposedOrder.slice(sideStart, sideStart + SIDE_PAGE_SIZE)
      : [];
    const currentSideCode = getVinylSideCode(safeSidePage);
    const showReleaseYear = sortBy === 'release_date_desc' || sortBy === 'release_date_asc';

    // Show a compact sliding window of up to 4 side tabs so they always fit with zero scrollbar
    const visibleSideIndices: number[] = [];
    const maxVisibleTabs = 4;
    let startTab = Math.max(0, safeSidePage - 1);
    const endTab = Math.min(totalSides - 1, startTab + maxVisibleTabs - 1);
    startTab = Math.max(0, endTab - maxVisibleTabs + 1);
    for (let i = startTab; i <= endTab; i += 1) {
      visibleSideIndices.push(i);
    }

    return (
      <div className="grid grid-cols-1 lg:grid-cols-[336px_minmax(0,1fr)] xl:grid-cols-[364px_minmax(0,1fr)] gap-4 items-stretch">
        {/* LEFT COLUMN: Tactile Mastering Control Deck */}
        <section className="rounded-[24px] bg-white dark:bg-zinc-900 border border-stone-200/85 dark:border-zinc-800 shadow-[0_4px_20px_rgba(20,20,19,0.03)] p-5 flex flex-col justify-between gap-5">
          <div className="space-y-5">
            {/* 1. Playlist Selection */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10.5px] font-mono uppercase tracking-[0.09em] text-stone-400 dark:text-zinc-500">
                  {t('playlistPolish.cueSelectionHeader')}
                </span>
                <button
                  type="button"
                  disabled={!accountId || !playlistId || loadingPreview}
                  onClick={() => void handleLoadPreview()}
                  title={t('playlistPolish.analyzeBtn')}
                  aria-label={t('playlistPolish.analyzeBtn')}
                  className="size-6 rounded-md grid place-items-center text-stone-400 hover:text-[#141413] hover:bg-stone-100 dark:hover:bg-zinc-800 dark:hover:text-zinc-100 transition-colors cursor-pointer disabled:opacity-40"
                >
                  <RefreshCw className={cn('size-3.5', loadingPreview && 'animate-spin')} />
                </button>
              </div>

              <div className="space-y-2">
                <Select
                  size="sm"
                  value={accountId}
                  options={accountSelectOptions}
                  onValueChange={(val) => {
                    setAccountId(val);
                    setPreview(null);
                  }}
                  aria-label={t('playlistPolish.accountLabel')}
                />
                <Select
                  size="sm"
                  value={playlistId}
                  disabled={loadingPlaylists || playlists.length === 0}
                  options={playlistSelectOptions}
                  placeholder={
                    loadingPlaylists ? t('common.loading') : t('common.selectAPlaylist')
                  }
                  onValueChange={(val) => {
                    setPlaylistId(val);
                    setPreview(null);
                  }}
                  aria-label={t('playlistPolish.playlistLabel')}
                />
              </div>
            </div>

            {/* 2. Tactile Rocker Switches for Sorting Criteria */}
            <div className="space-y-2">
              <div className="text-[10.5px] font-mono uppercase tracking-[0.09em] text-stone-400 dark:text-zinc-500">
                {t('playlistPolish.cueCriteriaHeader')}
              </div>

              <div className="space-y-2">
                {SORT_OPTIONS.map((opt) => {
                  const active = sortBy === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      disabled={sorting}
                      onClick={() => setSortBy(opt.value)}
                      className={cn(
                        'w-full rounded-xl px-3.5 py-2.5 border flex items-center justify-between gap-3 text-left transition-all cursor-pointer disabled:opacity-50',
                        active
                          ? 'bg-white dark:bg-zinc-800/80 border-stone-300/95 dark:border-zinc-600 shadow-[0_2px_10px_rgba(20,20,19,0.05)]'
                          : 'bg-stone-50/55 dark:bg-zinc-950/30 border-stone-200/70 dark:border-zinc-800/80 hover:border-stone-300 dark:hover:border-zinc-700',
                      )}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        {active ? (
                          <span className="size-1.5 rounded-full bg-[#c94a22] shrink-0" />
                        ) : null}
                        <span
                          className={cn(
                            'font-mono text-[11px] tabular-nums shrink-0',
                            active
                              ? 'text-[#141413] dark:text-zinc-100 font-semibold'
                              : 'text-stone-400 dark:text-zinc-500',
                          )}
                        >
                          {opt.code}
                        </span>
                        <span
                          className={cn(
                            'text-[13px] truncate',
                            active
                              ? 'font-semibold text-[#141413] dark:text-zinc-100'
                              : 'font-medium text-stone-600 dark:text-zinc-400',
                          )}
                        >
                          {t(opt.labelKey)}
                        </span>
                      </div>

                      {/* Physical Rocker Toggle Pill */}
                      <span
                        aria-hidden="true"
                        className={cn(
                          'relative inline-flex h-[20px] w-[36px] shrink-0 items-center rounded-full p-[2px] transition-colors duration-200',
                          active
                            ? 'bg-[#c94a22] shadow-[inset_0_1px_2px_rgba(0,0,0,0.2)]'
                            : 'bg-stone-200/90 dark:bg-zinc-800 shadow-[inset_0_1px_2px_rgba(0,0,0,0.1)]',
                        )}
                      >
                        <span
                          className={cn(
                            'size-[16px] rounded-full bg-white shadow-[0_1px_3px_rgba(0,0,0,0.25)] transition-transform duration-200',
                            active ? 'translate-x-[16px]' : 'translate-x-0',
                          )}
                        />
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* 3. Graph-Paper Summary Counter + Primary Action */}
          <div className="space-y-3 pt-2 border-t border-stone-100 dark:border-zinc-800/80">
            <div
              className="rounded-xl border border-stone-200/85 dark:border-zinc-800 bg-[#fcfcfb] dark:bg-zinc-950/60 px-4 py-3.5 space-y-1.5"
              style={{
                backgroundImage:
                  'linear-gradient(to right, rgba(20,20,19,0.032) 1px, transparent 1px), linear-gradient(to bottom, rgba(20,20,19,0.032) 1px, transparent 1px)',
                backgroundSize: '16px 16px',
              }}
            >
              {preview ? (
                <>
                  <div className="flex items-baseline gap-1.5 flex-wrap">
                    <span
                      className={cn(
                        'font-mono font-bold text-[22px] leading-none tabular-nums',
                        preview.orderChanged
                          ? 'text-[#141413] dark:text-zinc-100'
                          : 'text-[#26664c] dark:text-emerald-400',
                      )}
                    >
                      {changedTrackCount}
                    </span>
                    <span className="font-mono text-sm text-stone-400 dark:text-zinc-500 tabular-nums">
                      / {preview.totalTracks}
                    </span>
                    <span className="text-xs text-stone-600 dark:text-zinc-400 ml-0.5">
                      {preview.orderChanged
                        ? t('playlistPolish.cueOrderMovedLabel')
                        : t('playlistPolish.sortUnchangedHint')}
                    </span>
                  </div>
                  <div className="text-[11px] font-mono text-stone-400 dark:text-zinc-500 flex items-center gap-2 flex-wrap">
                    <span>
                      {t('playlistPolish.cueTotalDuration', {
                        duration: formatTotalRuntime(totalPreviewDurationMs),
                      })}
                    </span>
                    <span>·</span>
                    <span>{currentSortMeta.stampCode}</span>
                  </div>
                </>
              ) : (
                <div className="text-xs text-stone-400 dark:text-zinc-500 font-mono">
                  {loadingPreview ? t('common.loading') : '— / —'}
                </div>
              )}
            </div>

            {preview && !preview.canModify && (
              <p className="text-[11px] text-[#c94a22] px-1">
                {t('playlistPolish.cueReadOnlyHint')}
              </p>
            )}

            <button
              type="button"
              disabled={sorting || loadingPreview || !preview?.orderChanged || !preview.canModify}
              onClick={() => void handleApplySort()}
              className="w-full h-11 px-4 rounded-xl bg-[#141413] hover:bg-[#c94a22] text-white dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-[#e86b3c] dark:hover:text-white text-[13.5px] font-semibold flex items-center justify-between transition-all cursor-pointer disabled:opacity-40 disabled:hover:bg-[#141413] shadow-[0_2px_10px_rgba(20,20,19,0.12)]"
            >
              <span className="inline-flex items-center gap-2">
                {sorting && <Loader2 className="size-4 animate-spin" />}
                <span>{t('playlistPolish.cueWriteSortBtn')}</span>
              </span>
              <ArrowRight className="size-4" aria-hidden="true" />
            </button>
          </div>
        </section>

        {/* RIGHT COLUMN: Album Back-Cover Mastering Cue Sheet */}
        <section className="rounded-[24px] bg-white dark:bg-zinc-900 border border-stone-200/85 dark:border-zinc-800 shadow-[0_4px_20px_rgba(20,20,19,0.03)] flex flex-col justify-between overflow-hidden min-h-[580px]">
          {loadingPreview && !preview ? (
            <div className="flex-1 grid place-items-center p-12 text-center">
              <div className="space-y-2.5">
                <Loader2 className="size-5 animate-spin text-[#c94a22] mx-auto" />
                <div className="text-xs font-mono text-stone-400 dark:text-zinc-500">
                  {t('common.loading')}
                </div>
              </div>
            </div>
          ) : !preview ? (
            <div className="flex-1 grid place-items-center p-10">
              <EmptyState
                illustration={<SyncRulesEmblem />}
                title={t('playlistPolish.emptySortHintTitle')}
                description={t('playlistPolish.emptySortHintDesc')}
              />
            </div>
          ) : (
            <>
              <div className="flex-1 flex flex-col">
                {/* Cue Sheet Top Archival Stamp & Title Block */}
                <div className="px-6 pt-5 pb-0 space-y-4">
                  <div className="flex items-center justify-between gap-3 text-[10.5px] font-mono uppercase tracking-[0.09em] text-stone-400 dark:text-zinc-500">
                    <span className="truncate">
                      PL-{preview.totalTracks} · {currentSortMeta.stampCode}
                    </span>
                    <span className="hidden sm:inline shrink-0">
                      TUNESYNC · {t('playlistPolish.cueSheetStamp')}
                    </span>
                  </div>

                  <div className="space-y-1.5">
                    <h3 className="text-[24px] sm:text-[26px] font-bold tracking-tight text-[#141413] dark:text-zinc-100 leading-tight truncate">
                      {preview.playlistName || currentPlaylist?.name || t('playlistPolish.sortTitle')}
                    </h3>
                    <div className="flex items-center gap-2 flex-wrap text-[11.5px] font-mono text-stone-500 dark:text-zinc-400">
                      <span className="inline-flex items-center gap-1.5">
                        <PlatformLogo
                          platform={preview.platform ?? currentAccount?.platform ?? 'spotify'}
                          className="size-3.5"
                        />
                        <span>{getPlatformLabel(preview.platform, isEn)}</span>
                      </span>
                      <span className="text-stone-300 dark:text-zinc-700">·</span>
                      <span>
                        {t('playlistPolish.cueTracksCount', { count: preview.totalTracks })}
                      </span>
                      {totalPreviewDurationMs > 0 && (
                        <>
                          <span className="text-stone-300 dark:text-zinc-700">·</span>
                          <span>{formatTotalRuntime(totalPreviewDurationMs)}</span>
                        </>
                      )}
                      {loadingPreview && (
                        <Loader2 className="size-3 animate-spin text-[#c94a22] ml-1" />
                      )}
                    </div>
                  </div>

                  {/* Side A / Side B / Side C... Pagination Strip (strictly zero scrollbar) */}
                  <div className="border-b border-stone-200/80 dark:border-zinc-800 flex items-center justify-between gap-2 pt-1">
                    <div className="flex items-center gap-1 min-w-0 overflow-x-auto no-scrollbar">
                      {visibleSideIndices.map((idx) => {
                        const active = idx === safeSidePage;
                        const sCode = getVinylSideCode(idx);
                        const fromNum = idx * SIDE_PAGE_SIZE + 1;
                        const toNum = Math.min(preview.totalTracks, (idx + 1) * SIDE_PAGE_SIZE);
                        return (
                          <button
                            key={idx}
                            type="button"
                            onClick={() => setSidePage(idx)}
                            className={cn(
                              'relative pb-2.5 px-2 text-[11px] font-mono whitespace-nowrap transition-colors cursor-pointer shrink-0',
                              active
                                ? 'font-bold text-[#141413] dark:text-zinc-100'
                                : 'text-stone-400 hover:text-stone-700 dark:text-zinc-500 dark:hover:text-zinc-300',
                            )}
                          >
                            <span>
                              {t('playlistPolish.cueSideLabel', { side: sCode })} (
                              {String(fromNum).padStart(2, '0')}–{String(toNum).padStart(2, '0')})
                            </span>
                            {active && (
                              <span className="absolute bottom-0 inset-x-1 h-[2px] rounded-full bg-[#c94a22]" />
                            )}
                          </button>
                        );
                      })}
                    </div>

                    {totalSides > 1 && (
                      <div className="flex items-center gap-1 pb-2 shrink-0">
                        <button
                          type="button"
                          disabled={safeSidePage <= 0}
                          onClick={() => setSidePage((p) => Math.max(0, p - 1))}
                          aria-label={t('common.prevPage')}
                          className="size-6 rounded-md border border-stone-200/80 dark:border-zinc-800 grid place-items-center text-stone-500 hover:text-[#141413] hover:border-stone-400 disabled:opacity-30 cursor-pointer transition-colors"
                        >
                          <ChevronLeft className="size-3.5" />
                        </button>
                        <span className="text-[10.5px] font-mono tabular-nums text-stone-400 px-1">
                          {safeSidePage + 1}/{totalSides}
                        </span>
                        <button
                          type="button"
                          disabled={safeSidePage >= totalSides - 1}
                          onClick={() => setSidePage((p) => Math.min(totalSides - 1, p + 1))}
                          aria-label={t('common.nextPage')}
                          className="size-6 rounded-md border border-stone-200/80 dark:border-zinc-800 grid place-items-center text-stone-500 hover:text-[#141413] hover:border-stone-400 disabled:opacity-30 cursor-pointer transition-colors"
                        >
                          <ChevronRight className="size-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                {/* Swiss Dot-Leader Mastering Tracklist */}
                <div className="flex-1 px-6 py-2 overflow-y-auto max-h-[430px] divide-y divide-stone-100/90 dark:divide-zinc-800/60">
                  {sideTracks.map((item, localIdx) => {
                    const globalIdx = sideStart + localIdx;
                    const delta = item.index - globalIdx; // positive => moved up
                    const showSpecialVersion =
                      item.versionType &&
                      item.versionType !== 'UNKNOWN' &&
                      item.versionType !== 'STUDIO';

                    return (
                      <div
                        key={`${item.trackId}-${item.index}`}
                        className="py-2.5 flex items-baseline gap-2.5 text-[13px] group/row"
                      >
                        {/* Monospace Track Number */}
                        <span className="w-7 text-right font-mono text-[11.5px] tabular-nums text-stone-400 dark:text-zinc-500 shrink-0">
                          {String(globalIdx + 1).padStart(2, '0')}
                        </span>

                        {/* Title + Artist + Optional Non-Studio Version Tag */}
                        <div className="min-w-0 max-w-[68%] flex items-baseline gap-1.5 truncate">
                          <span className="font-medium text-[#141413] dark:text-zinc-100 truncate">
                            {item.title}
                          </span>
                          <span className="text-stone-400 dark:text-zinc-500 text-[12px] truncate">
                            · {item.artists.join(' / ')}
                          </span>
                          {showSpecialVersion && (
                            <span className="text-[10px] font-mono uppercase text-stone-400 dark:text-zinc-500 shrink-0">
                              [{item.versionType}]
                            </span>
                          )}
                        </div>

                        {/* Authentic Swiss Dotted Leader Line */}
                        <span
                          aria-hidden="true"
                          className="flex-1 min-w-[20px] border-b border-dotted border-stone-300/90 dark:border-zinc-700/80 mb-[3px]"
                        />

                        {/* Right Tabular Telemetry: Year (optional) + Duration + Rank Delta */}
                        <div className="flex items-baseline gap-3 shrink-0 font-mono text-[11.5px] tabular-nums">
                          {showReleaseYear && item.releaseDate && (
                            <span className="hidden sm:inline text-stone-400 dark:text-zinc-500">
                              {item.releaseDate.slice(0, 10)}
                            </span>
                          )}
                          <span className="text-stone-500 dark:text-zinc-400 w-[38px] text-right">
                            {item.durationMs ? formatDuration(item.durationMs) : '--:--'}
                          </span>
                          <span
                            className={cn(
                              'w-[44px] text-right',
                              delta > 0
                                ? 'text-[#141413] dark:text-zinc-200 font-semibold'
                                : delta < 0
                                  ? 'text-stone-400 dark:text-zinc-500 font-normal'
                                  : 'text-stone-300 dark:text-zinc-700 font-normal',
                            )}
                          >
                            {delta > 0 ? `↑${delta}` : delta < 0 ? `↓${Math.abs(delta)}` : '·'}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Bottom Album Back-Cover Archive Imprint + Crisp Barcode */}
              <div className="px-6 py-3.5 border-t border-stone-100 dark:border-zinc-800/80 bg-stone-50/40 dark:bg-zinc-950/30 flex items-center justify-between gap-4">
                <div className="text-[9.5px] font-mono uppercase tracking-[0.1em] text-stone-400 dark:text-zinc-500 truncate">
                  TUNESYNC AUDIO MASTERING ARCHIVE · PL-{preview.totalTracks} · SIDE{' '}
                  {currentSideCode}
                </div>
                <MasteringBarcode seed={`${preview.playlistId}-${preview.totalTracks}-${sortBy}`} />
              </div>
            </>
          )}
        </section>
      </div>
    );
  }

  /* =========================================================================
     MODE 2 (Scheme B): Archival First-Pressing CD Jewel-Case Comparison Desk
     ========================================================================= */
  const allUpgradeSelected =
    upgradeFindings.length > 0 && selectedFindingIds.size === upgradeFindings.length;

  const toggleFindingSelected = (findingId: string) => {
    setSelectedFindingIds((prev) => {
      const next = new Set(prev);
      if (next.has(findingId)) next.delete(findingId);
      else next.add(findingId);
      return next;
    });
  };

  return (
    <div className="space-y-4">
      {/* 1. Compact Single-Row Top Scan Launcher & Rule Filter Strip */}
      <section className="rounded-2xl bg-white dark:bg-zinc-900 border border-stone-200/85 dark:border-zinc-800 shadow-[0_1px_4px_rgba(20,20,19,0.03)] overflow-hidden">
        <div className="px-4 py-3 flex flex-wrap items-center justify-between gap-2.5">
          {/* Left: Account + Playlist + 3 Upgrade Strategy Pills */}
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <div className="w-[164px] shrink-0">
              <Select
                size="sm"
                value={accountId}
                options={accountSelectOptions}
                onValueChange={(val) => {
                  setAccountId(val);
                  setPreview(null);
                }}
                aria-label={t('playlistPolish.accountLabel')}
              />
            </div>

            <div className="w-[186px] shrink-0">
              <Select
                size="sm"
                value={playlistId}
                disabled={loadingPlaylists || playlists.length === 0}
                options={playlistSelectOptions}
                placeholder={
                  loadingPlaylists ? t('common.loading') : t('common.selectAPlaylist')
                }
                onValueChange={(val) => {
                  setPlaylistId(val);
                  setPreview(null);
                }}
                aria-label={t('playlistPolish.playlistLabel')}
              />
            </div>

            <span
              aria-hidden="true"
              className="hidden xl:block h-4 w-px bg-stone-200 dark:bg-zinc-800 mx-0.5"
            />

            <div className="flex flex-wrap items-center gap-1.5">
              {UPGRADE_KIND_OPTIONS.map((opt) => {
                const active = selectedKinds.includes(opt.value);
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => toggleKind(opt.value)}
                    className={cn(
                      'inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-medium border transition-all cursor-pointer',
                      active
                        ? 'bg-[#141413] text-white border-[#141413] dark:bg-zinc-100 dark:text-zinc-900 dark:border-zinc-100 shadow-2xs'
                        : 'bg-white dark:bg-zinc-900 text-stone-600 dark:text-zinc-400 border-stone-200/90 dark:border-zinc-800 hover:border-stone-400 dark:hover:border-zinc-600',
                    )}
                  >
                    <span>{t(opt.shortKey)}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right: Scan Depth Select + Obsidian Scan Action */}
          <div className="flex items-center gap-2 shrink-0 ml-auto">
            <div className="w-[116px]">
              <Select
                size="sm"
                value={String(maxTracks)}
                options={scanLimitOptions}
                onValueChange={(val) => setMaxTracks(Number(val))}
              />
            </div>
            <Button
              variant="primary"
              size="sm"
              disabled={!accountId || !playlistId || startingScan}
              onClick={() => void handleScanUpgrades()}
            >
              {startingScan ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <Disc3 className="size-3.5" />
              )}
              {startingScan
                ? t('playlistPolish.scanningBtn')
                : t('playlistPolish.scanUpgradeBtn')}
            </Button>
          </div>
        </div>

        {/* Integrated Compact Scan Run History Strip (when persisted runs exist) */}
        {upgradeRuns.length > 0 && (
          <div className="px-4 py-2 border-t border-stone-100 dark:border-zinc-800/80 bg-stone-50/45 dark:bg-zinc-950/30 flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar min-w-0">
              <span className="text-[11px] font-medium text-stone-400 dark:text-zinc-500 shrink-0 pr-1">
                {t('playlistPolish.upgradeHistoryLabel')}
              </span>
              {upgradeRuns.map((run) => {
                const active = upgradeResult?.id === run.id;
                return (
                  <button
                    key={run.id}
                    type="button"
                    onClick={() => setSelectedUpgradeRunId(run.id ?? null)}
                    className={cn(
                      'inline-flex items-center gap-1.5 h-6.5 px-2.5 rounded-full text-[11.5px] font-medium border transition-all shrink-0 cursor-pointer',
                      active
                        ? 'bg-[#141413] text-white border-[#141413] dark:bg-zinc-100 dark:text-zinc-900 dark:border-zinc-100'
                        : 'bg-white dark:bg-zinc-900 text-stone-600 dark:text-zinc-300 border-stone-200/85 dark:border-zinc-800 hover:border-stone-400 dark:hover:border-zinc-600',
                    )}
                  >
                    {run.status === 'RUNNING' ? (
                      <Loader2 className="size-3 animate-spin text-[#c94a22]" />
                    ) : (
                      <PlatformLogo platform={run.platform} className="size-3 shrink-0" />
                    )}
                    <span className="max-w-[136px] truncate">{run.playlistName}</span>
                    <span
                      className={cn(
                        'font-mono text-[10.5px] tabular-nums',
                        active
                          ? 'text-stone-300 dark:text-zinc-600'
                          : 'text-stone-400 dark:text-zinc-500',
                      )}
                    >
                      {run.status === 'RUNNING'
                        ? t('playlistPolish.runningTag')
                        : run.status === 'FAILED'
                          ? t('common.failed')
                          : run.findings.length}
                    </span>
                  </button>
                );
              })}
            </div>

            {upgradeResult?.id && (
              <button
                type="button"
                onClick={() => void handleDeleteUpgradeRun(upgradeResult.id!)}
                title={t('common.delete')}
                aria-label={t('common.delete')}
                className="inline-grid place-items-center size-7 rounded-lg text-stone-400 hover:text-[#c94a22] hover:bg-stone-100 dark:text-zinc-500 dark:hover:text-[#f9734c] dark:hover:bg-zinc-800 transition-colors cursor-pointer shrink-0"
              >
                <Trash2 className="size-3.5" />
              </button>
            )}
          </div>
        )}
      </section>

      {/* 2. Main Archival Workbench (2-Column CD Jewel Case Inspector) */}
      {!upgradeResult ? (
        <section className="rounded-[24px] bg-white dark:bg-zinc-900 border border-stone-200/85 dark:border-zinc-800 p-10 shadow-[0_2px_12px_rgba(20,20,19,0.03)]">
          <EmptyState
            illustration={<SyncRulesEmblem />}
            title={t('playlistPolish.upgradeEmptyScanTitle')}
            description={t('playlistPolish.upgradeEmptyScanDesc')}
          />
        </section>
      ) : upgradeResult.status === 'RUNNING' ? (
        <section className="rounded-[24px] bg-white dark:bg-zinc-900 border border-stone-200/85 dark:border-zinc-800 py-14 px-6 text-center space-y-2.5 shadow-[0_2px_12px_rgba(20,20,19,0.03)]">
          <Loader2 className="size-6 animate-spin text-[#c94a22] mx-auto" />
          <div className="text-sm font-semibold text-[#141413] dark:text-zinc-100">
            {upgradeResult.progressMessage || t('playlistPolish.scanningBtn')}
          </div>
          <div className="text-xs font-mono text-stone-400 dark:text-zinc-500 tabular-nums">
            {t('playlistPolish.upgradeResultStats', {
              scanned: upgradeResult.scannedCount,
              total: upgradeResult.totalTracks,
              found: upgradeResult.findings.length,
            })}
          </div>
          <div className="text-xs text-stone-500 dark:text-zinc-400">
            {t('playlistPolish.backgroundRunningHint')}
          </div>
        </section>
      ) : upgradeResult.status === 'FAILED' ? (
        <section className="rounded-[24px] bg-white dark:bg-zinc-900 border border-stone-200/85 dark:border-zinc-800 py-10 px-6 text-center text-sm text-[#c94a22] shadow-[0_2px_12px_rgba(20,20,19,0.03)]">
          {upgradeResult.errorMessage || t('common.failed')}
        </section>
      ) : upgradeFindings.length === 0 || !activeUpgradeFinding ? (
        <section className="rounded-[24px] bg-white dark:bg-zinc-900 border border-stone-200/85 dark:border-zinc-800 py-12 px-6 text-center space-y-2 shadow-[0_2px_12px_rgba(20,20,19,0.03)]">
          <div className="inline-flex items-center gap-2 text-sm font-semibold text-[#141413] dark:text-zinc-100">
            <CheckCircle2 className="size-4 text-stone-500 dark:text-zinc-400" />
            <span>{t('playlistPolish.noUpgradeFindings')}</span>
          </div>
          <p className="text-xs font-mono text-stone-400 dark:text-zinc-500 tabular-nums">
            {upgradeResult.playlistName} ·{' '}
            {t('playlistPolish.upgradeResultStats', {
              scanned: upgradeResult.scannedCount,
              total: upgradeResult.totalTracks,
              found: 0,
            })}
          </p>
        </section>
      ) : (() => {
        const activeMeta = getUpgradeKindMeta(activeUpgradeFinding.kind);
        const isActiveIncluded = selectedFindingIds.has(activeUpgradeFinding.id);
        const beforeYear = extractReleaseYear(activeUpgradeFinding.currentTrack.releaseDate);
        const afterYear = extractReleaseYear(activeUpgradeFinding.candidateTrack.releaseDate);
        const beforePlayKey = `before:${activeUpgradeFinding.id}`;
        const afterPlayKey = `after:${activeUpgradeFinding.id}`;
        const isSingleBusy = applyingSingleId === activeUpgradeFinding.id;

        return (
          <div className="grid grid-cols-1 lg:grid-cols-[324px_minmax(0,1fr)] xl:grid-cols-[348px_minmax(0,1fr)] gap-4 items-stretch">
            {/* LEFT COLUMN: Spine-Index Candidate List */}
            <section className="rounded-[24px] bg-white dark:bg-zinc-900 border border-stone-200/85 dark:border-zinc-800 shadow-[0_4px_20px_rgba(20,20,19,0.03)] flex flex-col overflow-hidden">
              {/* List Header */}
              <div className="px-4 py-3.5 border-b border-stone-100 dark:border-zinc-800/80 flex items-center justify-between gap-2">
                <div className="flex items-baseline gap-1.5 min-w-0">
                  <h2 className="text-[13.5px] font-bold text-[#141413] dark:text-zinc-100 truncate">
                    {t('playlistPolish.upgradeQueueTitle')}
                  </h2>
                  <span className="text-xs font-mono text-stone-400 dark:text-zinc-500 shrink-0">
                    · {t('playlistPolish.upgradeQueueCount', { count: upgradeFindings.length })}
                  </span>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedFindingIds(
                        allUpgradeSelected ? new Set() : new Set(upgradeFindings.map((f) => f.id)),
                      )
                    }
                    className="text-[11.5px] font-medium text-stone-500 hover:text-[#141413] dark:text-zinc-400 dark:hover:text-zinc-100 transition-colors cursor-pointer"
                  >
                    {allUpgradeSelected
                      ? t('common.clearSelection')
                      : t('playlistPolish.upgradeSelectAll')}
                  </button>
                  {selectedFindingIds.size > 0 && (
                    <button
                      type="button"
                      disabled={applyingUpgrades || applyingSingleId !== null}
                      onClick={() => void handleApplyUpgrades()}
                      className="text-[11.5px] font-semibold text-[#c94a22] hover:text-[#a93815] transition-colors cursor-pointer disabled:opacity-45"
                    >
                      {t('playlistPolish.upgradeBatchAction', { count: selectedFindingIds.size })}
                    </button>
                  )}
                </div>
              </div>

              {/* Scrollable Spine Items */}
              <div className="flex-1 p-2 space-y-1 overflow-y-auto max-h-[540px]">
                {upgradeFindings.map((f) => {
                  const isFocused = f.id === activeUpgradeFinding.id;
                  const isIncluded = selectedFindingIds.has(f.id);
                  const kMeta = getUpgradeKindMeta(f.kind);

                  return (
                    <div
                      key={f.id}
                      role="button"
                      tabIndex={0}
                      onClick={() => {
                        if (cdSwapPhase === 'idle') setActiveUpgradeFindingId(f.id);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          if (cdSwapPhase === 'idle') setActiveUpgradeFindingId(f.id);
                        }
                      }}
                      className={cn(
                        'px-2.5 py-2.5 rounded-xl flex items-center gap-3 text-left transition-colors cursor-pointer select-none',
                        isFocused
                          ? 'bg-stone-100/95 dark:bg-zinc-800/85 ring-1 ring-stone-200/85 dark:ring-zinc-700/80'
                          : 'bg-transparent hover:bg-stone-100/55 dark:hover:bg-zinc-800/40',
                      )}
                    >
                      <TrackSleeveThumb
                        coverUrl={f.candidateTrack.coverUrl || f.currentTrack.coverUrl}
                        alt={f.currentTrack.title}
                        muted={!isIncluded}
                      />

                      <div className="min-w-0 flex-1">
                        <div
                          className={cn(
                            'text-[13px] font-semibold truncate',
                            isIncluded
                              ? 'text-[#141413] dark:text-zinc-100'
                              : 'text-stone-400 dark:text-zinc-500',
                          )}
                        >
                          {f.currentTrack.title}
                        </div>
                        <div className="text-[11px] text-stone-500 dark:text-zinc-400 truncate mt-0.5">
                          {f.currentTrack.artists.join(' / ')}
                        </div>
                      </div>

                      {/* Subtle Monochrome Kind Tag */}
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full border border-stone-200/85 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-[10.5px] font-medium text-stone-600 dark:text-zinc-300 shrink-0 whitespace-nowrap">
                        <span className={cn('size-1.5 rounded-full shrink-0', kMeta.dotClass)} />
                        <span>{kMeta.shortLabel}</span>
                      </span>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* RIGHT COLUMN: Dark Museum Archival CD Jewel-Case Showcase Stage */}
            <section className="relative rounded-[28px] bg-gradient-to-b from-[#1f2026] via-[#15161b] to-[#0f1014] border border-white/[0.08] ring-1 ring-black/50 shadow-[0_22px_54px_rgba(14,14,18,0.24),inset_0_1px_0_rgba(255,255,255,0.09)] flex flex-col justify-between overflow-hidden min-h-[540px] text-zinc-100">
              {/* Soft Overhead Gallery Spotlight */}
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 top-0 h-[260px]"
                style={{
                  background:
                    'radial-gradient(ellipse 68% 55% at 50% 0%, rgba(255,255,255,0.075), transparent 72%)',
                }}
              />
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-10 top-0 h-px bg-gradient-to-r from-transparent via-white/20 to-transparent"
              />

              {/* Top Stage Header: Index + Upgrade Type + Include Switch + Single Replace Key */}
              <div className="relative z-10 px-5 sm:px-6 py-4 border-b border-white/[0.07] flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-xs min-w-0">
                  <span className="font-mono font-semibold tabular-nums text-zinc-400">
                    {String(activeUpgradeFindingIndex + 1).padStart(2, '0')} /{' '}
                    {String(upgradeFindings.length).padStart(2, '0')}
                  </span>
                  <span className="text-zinc-600">·</span>
                  <span className="text-[13.5px] font-bold text-white truncate">
                    {activeMeta.fullLabel}
                  </span>
                </div>

                <div className="flex items-center gap-3 shrink-0">
                  {/* Tactile Vermilion Batch-Include Switch */}
                  <button
                    type="button"
                    role="switch"
                    aria-checked={isActiveIncluded}
                    disabled={cdSwapPhase !== 'idle'}
                    onClick={() => toggleFindingSelected(activeUpgradeFinding.id)}
                    className="inline-flex items-center gap-2 text-xs text-zinc-400 hover:text-zinc-100 transition-colors cursor-pointer disabled:opacity-45"
                  >
                    <span>{t('playlistPolish.upgradeIncludeToggle')}</span>
                    <span
                      className={cn(
                        'relative inline-flex h-[20px] w-[36px] shrink-0 items-center rounded-full p-[2px] transition-colors duration-200',
                        isActiveIncluded
                          ? 'bg-[#d95326] shadow-[inset_0_1px_2px_rgba(0,0,0,0.3)]'
                          : 'bg-zinc-700/80',
                      )}
                    >
                      <span
                        className={cn(
                          'size-[16px] rounded-full bg-white shadow-[0_1px_3px_rgba(0,0,0,0.35)] transition-transform duration-200',
                          isActiveIncluded ? 'translate-x-[16px]' : 'translate-x-0',
                        )}
                      />
                    </span>
                  </button>

                  {/* Machined Dark Hardware Replace Key with Vermilion LED */}
                  <button
                    type="button"
                    disabled={
                      applyingUpgrades || applyingSingleId !== null || cdSwapPhase !== 'idle'
                    }
                    onClick={() => void handleApplySingleUpgrade(activeUpgradeFinding)}
                    className="h-8 px-3.5 rounded-[8px] bg-gradient-to-b from-[#2f3038] to-[#212228] hover:from-[#383942] hover:to-[#272830] text-zinc-100 border border-white/[0.12] hover:border-[#f9734c]/45 text-xs font-semibold inline-flex items-center gap-2 transition-all cursor-pointer disabled:opacity-45 shadow-[0_2px_0_#09090b,0_6px_14px_rgba(0,0,0,0.4),inset_0_1px_0_rgba(255,255,255,0.12)] active:translate-y-[1px]"
                  >
                    {isSingleBusy ? (
                      <Loader2 className="size-3.5 animate-spin text-[#f9734c]" />
                    ) : (
                      <span
                        aria-hidden="true"
                        className="w-1.5 h-3 rounded-[2px] bg-[#f9734c] shadow-[0_0_8px_rgba(249,115,76,0.9)]"
                      />
                    )}
                    <span>{t('playlistPolish.upgradeReplaceOneBtn')}</span>
                  </button>
                </div>
              </div>

              {/* Center Open Dark Gallery Stage: Floating Physical CD Jewel Cases + 3-Phase Swap Choreography */}
              <div
                key={activeUpgradeFinding.id}
                className="relative z-10 flex-1 px-4 sm:px-6 py-7 grid grid-cols-1 md:grid-cols-2 items-center gap-y-8 md:gap-y-0 overflow-hidden"
              >
                {/* Centered Subtle Transition Arrow (fades out cleanly when replacing) */}
                <div
                  aria-hidden="true"
                  className={cn(
                    'hidden md:flex pointer-events-none absolute left-1/2 top-[44%] -translate-x-1/2 -translate-y-1/2 z-10 items-center justify-center transition-all duration-300',
                    cdSwapPhase !== 'idle' ? 'opacity-0 scale-75' : 'opacity-100 scale-100',
                  )}
                >
                  <span className="size-8 rounded-full bg-white/[0.04] border border-white/[0.09] grid place-items-center text-zinc-400">
                    <ArrowRight className="size-4" />
                  </span>
                </div>

                {/* LEFT PEDESTAL: Current Edition (exits smoothly to the left when replaced) */}
                <div
                  className={cn(
                    'px-4 transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]',
                    cdSwapPhase === 'idle'
                      ? 'opacity-100 translate-x-0 translate-y-0 rotate-0 scale-100'
                      : '-translate-x-[120px] translate-y-4 -rotate-[9deg] scale-[0.84] opacity-0 pointer-events-none',
                  )}
                >
                  <div className="animate-ts-cd-rise-left flex flex-col items-center text-center">
                  <div className="mb-4 flex items-center justify-center gap-2">
                    <span className="text-[11px] font-mono uppercase tracking-[0.08em] text-zinc-500">
                      {t('playlistPolish.beforeTrackLabel')}
                    </span>
                    <div className="[&_a]:text-zinc-500 [&_a:hover]:text-zinc-200 [&_a:hover]:bg-white/[0.08]">
                      <TrackOpenLinks track={activeUpgradeFinding.currentTrack} compact />
                    </div>
                  </div>

                  {/* Floating Crystal CD Jewel Case + Ambient Contact Shadow */}
                  <div className="relative">
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute -bottom-3.5 inset-x-4 h-5 rounded-full bg-black/70 blur-md"
                    />
                    <CdJewelCase
                      coverUrl={activeUpgradeFinding.currentTrack.coverUrl}
                      alt={activeUpgradeFinding.currentTrack.title}
                      muted
                      isPlaying={playingTrackKey === beforePlayKey}
                      isLoadingPreview={loadingPreviewKey === beforePlayKey}
                      onTogglePlay={() =>
                        void handleToggleTrackPreview(
                          beforePlayKey,
                          activeUpgradeFinding.currentTrack,
                        )
                      }
                      playLabel={t('library.play')}
                    />
                  </div>

                  <div className="mt-5 w-full max-w-[230px] space-y-1">
                    <div className="text-[15px] font-bold text-zinc-200 truncate">
                      {activeUpgradeFinding.currentTrack.title}
                    </div>
                    <div className="text-xs text-zinc-400 truncate">
                      {activeUpgradeFinding.currentTrack.album ||
                        activeUpgradeFinding.currentTrack.artists.join(' / ')}
                    </div>
                    <div className="text-[11px] font-mono tabular-nums text-zinc-500">
                      {activeUpgradeFinding.currentTrack.durationMs
                        ? formatDuration(activeUpgradeFinding.currentTrack.durationMs)
                        : '--:--'}
                      {' · '}
                      {getVersionLabel(activeUpgradeFinding.currentVersionType)}
                    </div>
                  </div>
                  </div>
                </div>

                {/* RIGHT PEDESTAL: Master Target Edition (glides to exact dead-center when replaced, then rises out) */}
                <div
                  className={cn(
                    'relative z-20 px-4 transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]',
                    cdSwapPhase === 'idle' && 'translate-x-0 translate-y-0 scale-100 opacity-100',
                    cdSwapPhase === 'replacing' &&
                      'md:-translate-x-1/2 -translate-y-1 scale-[1.08] opacity-100',
                    cdSwapPhase === 'exiting' &&
                      'md:-translate-x-1/2 -translate-y-10 scale-[0.94] opacity-0',
                  )}
                >
                  <div className="animate-ts-cd-rise-right flex flex-col items-center text-center">
                  <div className="mb-4 flex items-center justify-center gap-2">
                    {cdSwapPhase === 'replacing' ? (
                      <span className="inline-flex items-center gap-1.5 text-[11px] font-mono font-semibold tracking-[0.06em] text-white">
                        <Check className="size-3.5 stroke-[2.5] text-[#f9734c]" />
                        <span>{t('playlistPolish.upgradeSwappedBadge')}</span>
                      </span>
                    ) : (
                      <>
                        <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#f9734c]">
                          <span className="size-1.5 rounded-full bg-[#f9734c] shadow-[0_0_6px_rgba(249,115,76,0.85)] shrink-0" />
                          <span>{t('playlistPolish.upgradeTargetHeader')}</span>
                        </span>
                        <span className="px-1.5 py-0.5 rounded bg-white/[0.06] border border-white/[0.11] text-[9.5px] font-mono tracking-wider text-zinc-300">
                          {activeMeta.stampEn}
                        </span>
                      </>
                    )}
                  </div>

                  {/* Floating Master CD Jewel Case + Overhead Gallery Spotlight Halo */}
                  <div className="relative">
                    <span
                      aria-hidden="true"
                      className={cn(
                        'pointer-events-none absolute -inset-6 rounded-full blur-2xl transition-opacity duration-500',
                        cdSwapPhase === 'replacing'
                          ? 'bg-white/[0.14] opacity-100'
                          : 'bg-[#f9734c]/10 opacity-70',
                      )}
                    />
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute -bottom-4 inset-x-3 h-6 rounded-full bg-black/80 blur-md"
                    />
                    <CdJewelCase
                      coverUrl={activeUpgradeFinding.candidateTrack.coverUrl}
                      alt={activeUpgradeFinding.candidateTrack.title}
                      elevated
                      isPlaying={playingTrackKey === afterPlayKey || cdSwapPhase === 'replacing'}
                      isLoadingPreview={loadingPreviewKey === afterPlayKey}
                      onTogglePlay={() =>
                        void handleToggleTrackPreview(
                          afterPlayKey,
                          activeUpgradeFinding.candidateTrack,
                        )
                      }
                      playLabel={t('library.play')}
                    />
                  </div>

                  <div className="mt-5 w-full max-w-[240px] space-y-1">
                    <div className="text-[15.5px] font-bold text-white truncate">
                      {activeUpgradeFinding.candidateTrack.title}
                    </div>
                    <div className="text-xs text-zinc-300 truncate">
                      <span>
                        {activeUpgradeFinding.candidateTrack.album ||
                          activeUpgradeFinding.candidateTrack.artists.join(' / ')}
                      </span>
                      {afterYear && (
                        <span className="font-mono text-zinc-500"> · {afterYear}</span>
                      )}
                    </div>
                    <div className="text-[11px] font-mono tabular-nums text-zinc-400">
                      {activeUpgradeFinding.candidateTrack.durationMs
                        ? formatDuration(activeUpgradeFinding.candidateTrack.durationMs)
                        : '--:--'}
                      {' · '}
                      {getVersionLabel(activeUpgradeFinding.candidateVersionType)}
                    </div>
                  </div>
                  </div>
                </div>
              </div>

              {/* Bottom 4-Column Dark Glass Archival Diff Spec Strip */}
              <div className="relative z-10 px-5 sm:px-6 pb-4 space-y-3">
                <div className="rounded-xl bg-white/[0.035] border border-white/[0.075] grid grid-cols-2 sm:grid-cols-[1.65fr_0.9fr_0.95fr_0.7fr] divide-y sm:divide-y-0 sm:divide-x divide-white/[0.07]">
                  <div className="px-3.5 py-2.5 min-w-0">
                    <div className="text-[10.5px] text-zinc-500">
                      {t('playlistPolish.upgradeSpecAlbum')}
                    </div>
                    <div
                      className="mt-1 text-xs font-medium text-zinc-100 truncate"
                      title={`${activeUpgradeFinding.currentTrack.album || '—'} → ${activeUpgradeFinding.candidateTrack.album || '—'}`}
                    >
                      {activeUpgradeFinding.currentTrack.album || '—'} →{' '}
                      {activeUpgradeFinding.candidateTrack.album || '—'}
                    </div>
                  </div>

                  <div className="px-3.5 py-2.5 min-w-0">
                    <div className="text-[10.5px] text-zinc-500">
                      {t('playlistPolish.upgradeSpecYear')}
                    </div>
                    <div className="mt-1 text-xs font-mono tabular-nums text-zinc-100 truncate">
                      {beforeYear || afterYear
                        ? `${beforeYear ?? '—'} → ${afterYear ?? '—'}`
                        : `${getVersionLabel(activeUpgradeFinding.currentVersionType)} → ${getVersionLabel(activeUpgradeFinding.candidateVersionType)}`}
                    </div>
                  </div>

                  <div className="px-3.5 py-2.5 min-w-0">
                    <div className="text-[10.5px] text-zinc-500">
                      {t('playlistPolish.upgradeSpecDuration')}
                    </div>
                    <div className="mt-1 text-xs font-mono tabular-nums text-zinc-100">
                      {activeUpgradeFinding.currentTrack.durationMs
                        ? formatDuration(activeUpgradeFinding.currentTrack.durationMs)
                        : '--:--'}{' '}
                      →{' '}
                      {activeUpgradeFinding.candidateTrack.durationMs
                        ? formatDuration(activeUpgradeFinding.candidateTrack.durationMs)
                        : '--:--'}
                    </div>
                  </div>

                  <div className="px-3.5 py-2.5 min-w-0">
                    <div className="text-[10.5px] text-zinc-500">
                      {t('playlistPolish.upgradeSpecScore')}
                    </div>
                    <div className="mt-1 text-xs font-mono font-bold tabular-nums text-[#f9734c]">
                      {Math.round(activeUpgradeFinding.score * 100)}%
                    </div>
                  </div>
                </div>

                {/* Subtle Bottom Summary & Batch Commit Row */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
                  <div className="text-[11.5px] text-zinc-500 truncate min-w-0">
                    {activeUpgradeFinding.reason ||
                      t('playlistPolish.upgradeSelectedSummary', {
                        selected: selectedFindingIds.size,
                        total: upgradeFindings.length,
                      })}
                  </div>

                  {upgradeFindings.length > 1 && (
                    <button
                      type="button"
                      disabled={
                        applyingUpgrades ||
                        applyingSingleId !== null ||
                        cdSwapPhase !== 'idle' ||
                        selectedFindingIds.size === 0
                      }
                      onClick={() => void handleApplyUpgrades()}
                      className="h-7 px-3 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.1] text-[11.5px] font-medium text-zinc-200 inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-40"
                    >
                      {applyingUpgrades ? (
                        <Loader2 className="size-3 animate-spin" />
                      ) : (
                        <Check className="size-3" />
                      )}
                      <span>
                        {t('playlistPolish.applyUpgradeBtn', { count: selectedFindingIds.size })}
                      </span>
                    </button>
                  )}
                </div>
              </div>
            </section>
          </div>
        );
      })()}
    </div>
  );
}
