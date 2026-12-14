import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Ban,
  Bell,
  BookmarkPlus,
  Check,
  ChevronDown,
  Clock,
  LayoutGrid,
  List,
  Loader2,
  MoreHorizontal,
  Pause,
  Pin,
  Play,
  Plus,
  Radio,
  RefreshCw,
  Save,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import type {
  DailyDiscoveryTargetMode,
  Platform,
  PlatformAccountDto,
  PlaylistSummary,
  ReleaseRadarConfigDto,
  ReleaseRadarRunDto,
  ReleaseRadarTrackDto,
} from '@tunesync/shared';
import { api } from '../api';
import { PlatformBadge, formatDuration, getPlatformLabel } from './Badges';
import { PlatformLogo } from './PlatformLogos';
import { VinylCheckButton, VinylSleeveThumb } from './TactileRecordPrimitives';
import {
  Button,
  Card,
  CardBody,
  CardHeader,
  Input,
  Modal,
  Pill,
  Select,
  TimePicker,
  cn,
} from './ui';
import { useI18n, type TranslationKey } from '../lib/i18n';

interface ReleaseRadarTabProps {
  accounts: PlatformAccountDto[];
  onNotify: (msg: string, isError?: boolean) => void;
}

type RadarViewMode = 'gallery' | 'timeline';

const VIEW_MODE_KEY = 'tunesync_release_radar_view_mode';

function isWritableMusicAccount(acc: PlatformAccountDto): boolean {
  if (acc.platform === 'bilibili' || acc.platform === 'youtube') return false;
  if (acc.authMode === 'public_only') return false;
  return true;
}

function getPlatformExternalUrl(platform: Platform, trackId: string, url?: string): string | null {
  if (url) return url;
  if (platform === 'qqmusic') return `https://y.qq.com/n/ryqq/songDetail/${trackId}`;
  if (platform === 'spotify') return `https://open.spotify.com/track/${trackId}`;
  if (platform === 'deezer') return `https://www.deezer.com/track/${trackId}`;
  if (platform === 'netease') return `https://music.163.com/#/song?id=${trackId}`;
  if (platform === 'tidal') return `https://tidal.com/browse/track/${trackId}`;
  if (platform === 'youtube_music') return `https://music.youtube.com/watch?v=${trackId}`;
  return null;
}

function formatDateTime(ts: number): string {
  return new Date(ts).toLocaleString(undefined, {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function daysSinceRelease(releaseDate: string): number | null {
  const parsed = Date.parse(releaseDate);
  if (!Number.isFinite(parsed)) return null;
  const diffDays = Math.floor((Date.now() - parsed) / 86_400_000);
  return Math.max(0, diffDays);
}

const WEEKDAY_OPTIONS: Array<{ value: number; labelKey: TranslationKey }> = [
  { value: 5, labelKey: 'releaseRadar.weekdayFri' },
  { value: 6, labelKey: 'releaseRadar.weekdaySat' },
  { value: 0, labelKey: 'releaseRadar.weekdaySun' },
  { value: 1, labelKey: 'releaseRadar.weekdayMon' },
  { value: 2, labelKey: 'releaseRadar.weekdayTue' },
  { value: 3, labelKey: 'releaseRadar.weekdayWed' },
  { value: 4, labelKey: 'releaseRadar.weekdayThu' },
];

const WINDOW_OPTIONS = [
  { value: 14, labelKey: 'releaseRadar.window14' as TranslationKey },
  { value: 30, labelKey: 'releaseRadar.window30' as TranslationKey },
  { value: 60, labelKey: 'releaseRadar.window60' as TranslationKey },
];

/**
 * Real-data horizontal studio release signal timeline mapping actual artist drops
 * across the scan window (oldest on left -> today on right).
 */
/**
 * Physical vintage shortwave / FM tuning window with:
 * - Illuminated glass frequency ruler mapping real artist release dates as station markers
 * - Draggable physical vermilion tuning needle riding on a brushed top rail
 * - Interactive rotating machined metal tuning flywheel knob on the right
 * - Instant station readout showing exact date & tracks when tuned onto a release day
 */
function ReleaseSignalTimeline({
  tracks,
  windowDays,
  isSweeping,
  signalPrompt,
  signalEmptyDay,
  formatDropCount,
}: {
  tracks: ReleaseRadarTrackDto[];
  windowDays: number;
  isSweeping: boolean;
  signalPrompt: string;
  signalEmptyDay: string;
  formatDropCount: (count: number) => string;
}) {
  const dialRef = useRef<HTMLDivElement | null>(null);
  const knobRef = useRef<HTMLDivElement | null>(null);
  const draggingDialRef = useRef(false);
  const draggingKnobRef = useRef(false);
  const lastKnobDegRef = useRef(0);

  const buckets = useMemo(() => {
    const slotCount = windowDays <= 14 ? 14 : 30;
    const daysPerSlot = windowDays / slotCount;
    const list: Array<{
      index: number;
      posPct: number;
      tracks: ReleaseRadarTrackDto[];
      isFreshZone: boolean;
      dateHint: string;
    }> = Array.from({ length: slotCount }, (_, i) => {
      const daysAgo = Math.round((slotCount - 1 - i) * daysPerSlot);
      const d = new Date(Date.now() - daysAgo * 86_400_000);
      const mm = String(d.getMonth() + 1).padStart(2, '0');
      const dd = String(d.getDate()).padStart(2, '0');
      const posPct = slotCount > 1 ? (i / (slotCount - 1)) * 100 : 50;
      return {
        index: i,
        posPct,
        tracks: [],
        isFreshZone: daysAgo <= 7,
        dateHint: `${mm}-${dd}`,
      };
    });

    for (const tr of tracks) {
      const age = daysSinceRelease(tr.releaseDate);
      if (age === null || age > windowDays) continue;
      const fromRight = Math.min(slotCount - 1, Math.floor(age / daysPerSlot));
      const idx = slotCount - 1 - fromRight;
      list[idx]?.tracks.push(tr);
    }
    return list;
  }, [tracks, windowDays]);

  // Default needle parked on the most recent release day (or 72% if empty)
  const latestStationPct = useMemo(() => {
    for (let i = buckets.length - 1; i >= 0; i--) {
      if (buckets[i]!.tracks.length > 0) return buckets[i]!.posPct;
    }
    return 72;
  }, [buckets]);

  const [needlePct, setNeedlePct] = useState<number>(latestStationPct);
  const [hasInteracted, setHasInteracted] = useState(false);

  useEffect(() => {
    if (!hasInteracted) {
      setNeedlePct(latestStationPct);
    }
  }, [latestStationPct, hasInteracted]);

  // Smooth auto-sweep of the physical needle while actively scanning
  useEffect(() => {
    if (!isSweeping) return;
    let rafId = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const tSec = (now - start) / 1000;
      // Smooth sine sweep between 6% and 94%
      const pct = 50 + Math.sin(tSec * 2.4) * 44;
      setNeedlePct(pct);
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [isSweeping]);

  // Find nearest day slot to current needle position
  const activeBucket = useMemo(() => {
    if (buckets.length === 0) return null;
    let best = buckets[0]!;
    let bestDist = Math.abs(best.posPct - needlePct);
    for (let i = 1; i < buckets.length; i++) {
      const d = Math.abs(buckets[i]!.posPct - needlePct);
      if (d < bestDist) {
        best = buckets[i]!;
        bestDist = d;
      }
    }
    return best;
  }, [buckets, needlePct]);

  const isLockedOnStation = Boolean(activeBucket && activeBucket.tracks.length > 0);
  // Knob rotates 540deg across the full dial width (1.5 turns like a real geared tuner flywheel)
  const knobAngleDeg = (needlePct / 100) * 540 - 270;

  const updateNeedleFromClientX = (clientX: number) => {
    const rect = dialRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return;
    const rawPct = ((clientX - rect.left) / rect.width) * 100;
    setHasInteracted(true);
    setNeedlePct(Math.max(0, Math.min(100, rawPct)));
  };

  return (
    <div className="mx-5 mb-4 flex items-center gap-3.5 select-none">
      {/* Recessed Illuminated Glass Tuner Window */}
      <div className="flex-1 min-w-0 rounded-xl bg-gradient-to-b from-[#101815] via-[#0c1310] to-[#0a100e] border border-[#2a3933] shadow-[inset_0_3px_12px_rgba(0,0,0,0.82),0_1px_0_rgba(255,255,255,0.06)] overflow-hidden">
        {/* Top Engraved Station Readout Strip */}
        <div className="px-3.5 pt-2 pb-1.5 border-b border-white/[0.05] flex items-center justify-between gap-3 text-[11px] font-mono min-h-[26px]">
          <div className="flex items-center gap-2 min-w-0">
            <span
              className={cn(
                'px-1.5 py-0.5 rounded-[4px] text-[9.5px] font-semibold tracking-wider leading-none shrink-0 border',
                isLockedOnStation
                  ? 'bg-[#e07443]/20 border-[#e07443]/50 text-[#f29b6e]'
                  : 'bg-white/[0.04] border-white/[0.08] text-[#758f83]',
              )}
            >
              {activeBucket ? activeBucket.dateHint : 'FM'}
            </span>
            {activeBucket && activeBucket.tracks.length > 0 ? (
              <span className="text-[#e3ede8] truncate">
                <span className="text-[#f0b464] mr-1.5">
                  {formatDropCount(activeBucket.tracks.length)}
                </span>
                {activeBucket.tracks
                  .slice(0, 3)
                  .map((tr) => `${tr.artists[0] ?? ''} - ${tr.title}`)
                  .join(' / ')}
              </span>
            ) : (
              <span className="text-[#6f887c] truncate">
                {hasInteracted ? signalEmptyDay : signalPrompt}
              </span>
            )}
          </div>
          <span className="text-[9px] text-[#5e776b] tracking-[0.16em] uppercase shrink-0 hidden sm:inline">
            TUNER · {windowDays}D
          </span>
        </div>

        {/* Interactive Glass Scale Track + Sliding Physical Needle */}
        <div
          ref={dialRef}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            draggingDialRef.current = true;
            updateNeedleFromClientX(e.clientX);
          }}
          onPointerMove={(e) => {
            if (!draggingDialRef.current) return;
            updateNeedleFromClientX(e.clientX);
          }}
          onPointerUp={(e) => {
            if (!draggingDialRef.current) return;
            if (e.currentTarget.hasPointerCapture(e.pointerId)) {
              e.currentTarget.releasePointerCapture(e.pointerId);
            }
            draggingDialRef.current = false;
          }}
          onPointerCancel={(e) => {
            if (e.currentTarget.hasPointerCapture(e.pointerId)) {
              e.currentTarget.releasePointerCapture(e.pointerId);
            }
            draggingDialRef.current = false;
          }}
          className="relative px-4 pt-3 pb-2.5 cursor-ew-resize touch-none"
        >
          {/* Warm internal glass backlighting strip */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-8 bg-gradient-to-b from-[#d8c8a0]/[0.06] to-transparent"
          />

          {/* Top Horizontal Guide Rail */}
          <div className="relative h-9">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-0 h-[1px] bg-white/[0.10]"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 bottom-[13px] h-[1px] bg-[#c8b996]/[0.16]"
            />

            {/* Fine Analog Frequency Graduation Ticks + Real Release Station Markers */}
            <div className="absolute inset-x-0 top-0 bottom-[13px] flex items-end justify-between">
              {buckets.map((bucket) => {
                const hasDrop = bucket.tracks.length > 0;
                const isMajor =
                  bucket.index === 0 ||
                  bucket.index === buckets.length - 1 ||
                  bucket.index % 5 === 0;
                const isSelected = activeBucket?.index === bucket.index;

                return (
                  <button
                    key={bucket.index}
                    type="button"
                    tabIndex={-1}
                    onClick={(e) => {
                      e.stopPropagation();
                      setHasInteracted(true);
                      setNeedlePct(bucket.posPct);
                    }}
                    className="relative h-full flex flex-col items-center justify-end px-[2px] cursor-pointer focus:outline-none"
                  >
                    {/* Station peak mark when artists dropped new tracks on this day */}
                    {hasDrop ? (
                      <span
                        className={cn(
                          'w-[2.5px] rounded-full transition-all duration-150',
                          bucket.tracks.length >= 2 ? 'h-4' : 'h-3',
                          bucket.isFreshZone
                            ? isSelected
                              ? 'bg-[#ff9462]'
                              : 'bg-[#e07443]'
                            : isSelected
                              ? 'bg-[#fff7e6]'
                              : 'bg-[#d9cfba]',
                        )}
                      />
                    ) : (
                      <span
                        className={cn(
                          'w-[1px]',
                          isMajor ? 'h-2.5 bg-[#8ca398]/55' : 'h-1.5 bg-[#5c7267]/50',
                        )}
                      />
                    )}
                  </button>
                );
              })}
            </div>

            {/* Scale Numerals Row cleanly below tick line */}
            <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center justify-between text-[9px] font-mono tracking-wider text-[#6e877b] tabular-nums leading-none">
              <span>-{windowDays}D</span>
              <span className="hidden sm:inline">-{Math.round(windowDays * 0.75)}D</span>
              <span>-{Math.round(windowDays / 2)}D</span>
              <span className="text-[#c98b68]">-7D</span>
              <span className="text-[#cfdcd5]">TODAY</span>
            </div>

            {/* Physical Sliding Vermilion Tuning Pointer Needle + Carriage */}
            <div
              aria-hidden="true"
              style={{ left: `${needlePct}%` }}
              className="pointer-events-none absolute -top-1 bottom-[11px] -translate-x-1/2 flex flex-col items-center z-20"
            >
              {/* Top brushed carriage block riding on the guide rail */}
              <span className="w-2.5 h-1.5 rounded-[1.5px] bg-gradient-to-b from-[#f0ebe1] to-[#9b958b] shadow-[0_1px_3px_rgba(0,0,0,0.75)]" />
              {/* Razor-sharp vermilion physical needle */}
              <span
                className={cn(
                  'w-[2px] flex-1 rounded-b-full transition-colors duration-150',
                  isLockedOnStation
                    ? 'bg-[#ff7a45] shadow-[0_0_8px_rgba(255,122,69,0.7)]'
                    : 'bg-[#d96236]',
                )}
              />
            </div>
          </div>
        </div>
      </div>

      {/* Physical Machined Knurled Tuning Flywheel Knob (Drag circularly to tune dial) */}
      <div
        ref={knobRef}
        role="slider"
        tabIndex={0}
        aria-label={signalPrompt}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(needlePct)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
            e.preventDefault();
            setHasInteracted(true);
            setNeedlePct((p) => Math.min(100, p + 3.5));
          } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
            e.preventDefault();
            setHasInteracted(true);
            setNeedlePct((p) => Math.max(0, p - 3.5));
          }
        }}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          draggingKnobRef.current = true;
          const rect = knobRef.current?.getBoundingClientRect();
          if (!rect) return;
          const cx = rect.left + rect.width / 2;
          const cy = rect.top + rect.height / 2;
          lastKnobDegRef.current = (Math.atan2(e.clientY - cy, e.clientX - cx) * 180) / Math.PI;
        }}
        onPointerMove={(e) => {
          if (!draggingKnobRef.current) return;
          const rect = knobRef.current?.getBoundingClientRect();
          if (!rect) return;
          const cx = rect.left + rect.width / 2;
          const cy = rect.top + rect.height / 2;
          const curDeg = (Math.atan2(e.clientY - cy, e.clientX - cx) * 180) / Math.PI;
          let delta = curDeg - lastKnobDegRef.current;
          while (delta > 180) delta -= 360;
          while (delta < -180) delta += 360;
          lastKnobDegRef.current = curDeg;
          setHasInteracted(true);
          setNeedlePct((p) => Math.max(0, Math.min(100, p + delta * 0.25)));
        }}
        onPointerUp={(e) => {
          if (!draggingKnobRef.current) return;
          if (e.currentTarget.hasPointerCapture(e.pointerId)) {
            e.currentTarget.releasePointerCapture(e.pointerId);
          }
          draggingKnobRef.current = false;
        }}
        onPointerCancel={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) {
            e.currentTarget.releasePointerCapture(e.pointerId);
          }
          draggingKnobRef.current = false;
        }}
        className="hidden sm:grid place-items-center size-[58px] rounded-full shrink-0 cursor-grab active:cursor-grabbing touch-none p-[4px] bg-gradient-to-br from-[#3a4842] via-[#222c28] to-[#111715] shadow-[0_5px_14px_rgba(0,0,0,0.45),inset_0_1px_1px_rgba(255,255,255,0.16)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#e07443]/70"
      >
        {/* Rotating brushed aluminum dial cap */}
        <div
          style={{ transform: `rotate(${knobAngleDeg.toFixed(1)}deg)` }}
          className="relative w-full h-full rounded-full bg-gradient-to-br from-[#d9d5cd] via-[#aba69d] to-[#68645d] shadow-[inset_0_1px_2px_rgba(255,255,255,0.65),inset_0_-2px_4px_rgba(0,0,0,0.35)] grid place-items-center"
        >
          {/* Inner recessed machined dish */}
          <div className="size-[34px] rounded-full bg-gradient-to-b from-[#2b3330] to-[#191f1d] border border-white/10 shadow-[inset_0_2px_4px_rgba(0,0,0,0.7)] relative">
            {/* Engraved vermilion position notch */}
            <span className="absolute top-[4px] left-1/2 -translate-x-1/2 w-[2.5px] h-[8px] rounded-full bg-[#e07443]" />
          </div>
        </div>
      </div>
    </div>
  );
}

export function ReleaseRadarTab({ accounts, onNotify }: ReleaseRadarTabProps) {
  const { t, isEn } = useI18n();
  const [loading, setLoading] = useState(true);
  const [scanning, setScanning] = useState(false);
  const [savingConfig, setSavingConfig] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [onlyNewInLibrary, setOnlyNewInLibrary] = useState(false);
  const [viewMode, setViewMode] = useState<RadarViewMode>(() => {
    try {
      const saved = localStorage.getItem(VIEW_MODE_KEY);
      if (saved === 'gallery' || saved === 'timeline') return saved;
    } catch {
      // ignore
    }
    return 'gallery';
  });
  const [openMenuTrackId, setOpenMenuTrackId] = useState<string | null>(null);

  const [config, setConfig] = useState<(ReleaseRadarConfigDto & { nextRunAt: number | null }) | null>(null);
  const [history, setHistory] = useState<ReleaseRadarRunDto[]>([]);
  const [selectedRun, setSelectedRun] = useState<ReleaseRadarRunDto | null>(null);

  // Target creation state
  const [createAccountId, setCreateAccountId] = useState('');
  const [createName, setCreateName] = useState('');
  const [createMode, setCreateMode] = useState<DailyDiscoveryTargetMode>('replace');
  const [creatingTarget, setCreatingTarget] = useState(false);

  // Audio preview
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playingTrackId, setPlayingTrackId] = useState<string | null>(null);

  // Save track modal
  const [saveTrack, setSaveTrack] = useState<ReleaseRadarTrackDto | null>(null);
  const [saveAccountId, setSaveAccountId] = useState('');
  const [savePlaylists, setSavePlaylists] = useState<PlaylistSummary[]>([]);
  const [savePlaylistId, setSavePlaylistId] = useState('');
  const [loadingSavePlaylists, setLoadingSavePlaylists] = useState(false);
  const [savingTrack, setSavingTrack] = useState(false);

  const writableAccounts = useMemo(() => accounts.filter(isWritableMusicAccount), [accounts]);

  useEffect(() => {
    if (!openMenuTrackId) return;
    const handleOutsideClick = () => setOpenMenuTrackId(null);
    window.addEventListener('click', handleOutsideClick);
    return () => window.removeEventListener('click', handleOutsideClick);
  }, [openMenuTrackId]);

  const handleViewModeChange = (next: RadarViewMode) => {
    setViewMode(next);
    try {
      localStorage.setItem(VIEW_MODE_KEY, next);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    if (writableAccounts.length > 0) {
      if (!createAccountId) setCreateAccountId(writableAccounts[0]!.id);
      if (!saveAccountId) setSaveAccountId(writableAccounts[0]!.id);
    }
  }, [writableAccounts, createAccountId, saveAccountId]);

  const stopPreview = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.src = '';
    }
    setPlayingTrackId(null);
  }, []);

  useEffect(() => () => stopPreview(), [stopPreview]);

  const togglePreview = useCallback(
    (track: ReleaseRadarTrackDto) => {
      if (!track.previewUrl) return;
      if (playingTrackId === track.id) {
        stopPreview();
        return;
      }
      if (!audioRef.current) {
        audioRef.current = new Audio();
        audioRef.current.onended = () => setPlayingTrackId(null);
      }
      audioRef.current.src = track.previewUrl;
      void audioRef.current.play().catch(() => setPlayingTrackId(null));
      setPlayingTrackId(track.id);
    },
    [playingTrackId, stopPreview],
  );

  const loadAll = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const [cfgRes, latestRes] = await Promise.all([
        api.getReleaseRadarConfig(),
        api.getReleaseRadarLatest(10),
      ]);
      setConfig(cfgRes);
      setHistory(latestRes.history);
      setSelectedRun((prev) => {
        if (prev) {
          const found = latestRes.history.find((h) => h.id === prev.id);
          if (found) return found;
        }
        return latestRes.latest;
      });
    } catch (err) {
      if (!silent) onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      if (!silent) setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const hasRunningRadar = useMemo(
    () => history.some((h) => h.status === 'RUNNING'),
    [history],
  );

  useEffect(() => {
    if (!hasRunningRadar) return;
    const timer = window.setInterval(() => {
      void loadAll(true);
    }, 2500);
    return () => window.clearInterval(timer);
  }, [hasRunningRadar, loadAll]);

  useEffect(() => {
    if (!saveTrack || !saveAccountId) return;
    let cancelled = false;
    setLoadingSavePlaylists(true);
    api
      .getPlaylists(saveAccountId)
      .then((list) => {
        if (cancelled) return;
        const editable = list.filter((p) => p.editable !== false);
        setSavePlaylists(editable);
        setSavePlaylistId(editable[0]?.id ?? '');
      })
      .catch(() => {
        if (!cancelled) {
          setSavePlaylists([]);
          setSavePlaylistId('');
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingSavePlaylists(false);
      });
    return () => {
      cancelled = true;
    };
  }, [saveTrack, saveAccountId]);

  const handleScan = async (pushToTargets: boolean) => {
    setScanning(true);
    try {
      const started = await api.startReleaseRadarScan({
        windowDays: config?.windowDays,
        artistLimit: config?.artistLimit,
        pushToTargets,
        notify: pushToTargets && Boolean(config?.notifyOnNew),
      });
      setHistory((prev) => [started, ...prev.filter((r) => r.id !== started.id)]);
      setSelectedRun(started);
      onNotify(t('releaseRadar.scanStarted'));
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setScanning(false);
    }
  };

  const handleDeleteRun = async (runId: string) => {
    try {
      await api.deleteReleaseRadarRun(runId);
      setHistory((prev) => {
        const next = prev.filter((r) => r.id !== runId);
        setSelectedRun((cur) => (cur?.id === runId ? (next[0] ?? null) : cur));
        return next;
      });
      onNotify(t('releaseRadar.runDeleted'));
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    }
  };

  const handleDeleteTrack = async (track: ReleaseRadarTrackDto) => {
    if (!selectedRun) return;
    try {
      const updated = await api.deleteReleaseRadarTrack(selectedRun.id, track.id);
      setSelectedRun(updated);
      setHistory((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
      onNotify(t('releaseRadar.trackDeleted', { title: track.title }));
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    }
  };

  const handleBlockSeedArtist = async (track: ReleaseRadarTrackDto) => {
    if (!selectedRun) return;
    const artist = track.seedArtist || track.artists[0];
    if (!artist) return;
    try {
      await api.toggleDailyDiscoveryBlockArtist(artist, true);
      const updated = await api.removeReleaseRadarArtistFromRun(selectedRun.id, artist);
      setSelectedRun(updated);
      setHistory((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
      onNotify(t('releaseRadar.artistBlocked', { artist }));
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    }
  };

  const handleSaveConfig = async (patch?: Partial<ReleaseRadarConfigDto>) => {
    if (!config) return;
    setSavingConfig(true);
    try {
      const payload = patch ?? {
        enabled: config.enabled,
        frequency: config.frequency,
        dayOfWeek: config.dayOfWeek,
        timeOfDay: config.timeOfDay,
        windowDays: config.windowDays,
        artistLimit: config.artistLimit,
        includeSingles: config.includeSingles,
        includeAlbums: config.includeAlbums,
        notifyOnNew: config.notifyOnNew,
        targets: config.targets,
      };
      const updated = await api.updateReleaseRadarConfig(payload);
      setConfig(updated);
      onNotify(t('releaseRadar.configSaved'));
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setSavingConfig(false);
    }
  };

  const handleCreateTarget = async () => {
    if (!createAccountId) return;
    setCreatingTarget(true);
    try {
      const res = await api.createReleaseRadarTarget({
        accountId: createAccountId,
        name: createName.trim() || undefined,
        mode: createMode,
      });
      setConfig((prev) => (prev ? { ...res.config, nextRunAt: prev.nextRunAt } : null));
      setCreateName('');
      onNotify(t('releaseRadar.targetCreated', { name: res.target.playlistName }));
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setCreatingTarget(false);
    }
  };

  const handleRemoveTarget = async (accountId: string, playlistId: string) => {
    if (!config) return;
    await handleSaveConfig({
      targets: config.targets.filter(
        (tg) => !(tg.accountId === accountId && tg.playlistId === playlistId),
      ),
    });
  };

  const handleConfirmSaveTrack = async () => {
    if (!saveTrack || !selectedRun || !saveAccountId || !savePlaylistId) return;
    setSavingTrack(true);
    try {
      const pl = savePlaylists.find((p) => p.id === savePlaylistId);
      const res = await api.saveReleaseRadarTrack(saveTrack.id, {
        runId: selectedRun.id,
        accountId: saveAccountId,
        playlistId: savePlaylistId,
        playlistName: pl?.name,
      });
      setSelectedRun((prev) =>
        prev
          ? {
              ...prev,
              tracks: prev.tracks.map((tr) => (tr.id === saveTrack.id ? res.track : tr)),
            }
          : prev,
      );
      setSaveTrack(null);
      onNotify(t('releaseRadar.savedToPlaylist', { playlist: pl?.name ?? savePlaylistId }));
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setSavingTrack(false);
    }
  };

  const allRunTracks = selectedRun?.tracks ?? [];
  const visibleTracks = useMemo(() => {
    if (!onlyNewInLibrary) return allRunTracks;
    return allRunTracks.filter((tr) => !tr.inLibrary);
  }, [allRunTracks, onlyNewInLibrary]);

  const uncollectedCount = useMemo(
    () => allRunTracks.filter((tr) => !tr.inLibrary).length,
    [allRunTracks],
  );

  const releaseBands = useMemo(() => {
    const thisWeek: ReleaseRadarTrackDto[] = [];
    const earlier: ReleaseRadarTrackDto[] = [];
    for (const tr of visibleTracks) {
      const age = daysSinceRelease(tr.releaseDate);
      if (age !== null && age <= 7) {
        thisWeek.push(tr);
      } else {
        earlier.push(tr);
      }
    }
    return { thisWeek, earlier };
  }, [visibleTracks]);

  const getReleaseTypeLabel = (type: ReleaseRadarTrackDto['releaseType']) => {
    if (type === 'album') return t('releaseRadar.typeAlbum');
    if (type === 'ep') return t('releaseRadar.typeEp');
    return t('releaseRadar.typeSingle');
  };

  const getFreshDateLabel = (releaseDate: string) => {
    const age = daysSinceRelease(releaseDate);
    if (age === 0) return t('releaseRadar.todayDropped');
    if (age !== null && age <= 7) return t('releaseRadar.daysAgo', { days: age });
    return releaseDate.length >= 10 ? releaseDate.slice(5) : releaseDate;
  };

  if (loading && !config) {
    return (
      <Card>
        <CardBody className="py-16 flex items-center justify-center gap-2 text-sm text-stone-500 dark:text-zinc-400">
          <Loader2 className="size-4 animate-spin" />
          {t('common.loading')}
        </CardBody>
      </Card>
    );
  }

  const isRunSweeping = scanning || selectedRun?.status === 'RUNNING';
  const activeWindowDays = selectedRun?.windowDays ?? config?.windowDays ?? 30;

  const renderGalleryCard = (tr: ReleaseRadarTrackDto) => {
    const isPlaying = playingTrackId === tr.id;
    const age = daysSinceRelease(tr.releaseDate);
    const isVeryFresh = age !== null && age <= 7;
    const isSaved = tr.savedToPlaylists.length > 0;
    const isMenuOpen = openMenuTrackId === tr.id;
    const linkEntries = Object.entries(tr.platformLinks ?? {}) as Array<
      [Platform, { trackId: string; url?: string }]
    >;

    return (
      <div key={tr.id} className="group flex flex-col min-w-0">
        <VinylSleeveThumb
          size="lg"
          coverUrl={tr.coverUrl}
          title={tr.album || tr.title}
          seed={`${tr.title}:${tr.artists[0] ?? ''}`}
          isPlaying={isPlaying}
          overlay={
            <div className="absolute inset-0 z-10 flex flex-col justify-between p-2 bg-gradient-to-t from-black/72 via-black/5 to-black/38">
              {/* Top strip: Fresh release stamp + Pinned / In-Library mark */}
              <div className="flex items-start justify-between gap-1">
                <span
                  className={cn(
                    'inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold leading-none backdrop-blur-xs',
                    isVeryFresh
                      ? 'bg-[#d96236] text-white shadow-xs'
                      : 'bg-black/60 text-stone-100',
                  )}
                >
                  <span>{getFreshDateLabel(tr.releaseDate)}</span>
                  <span className="opacity-65">·</span>
                  <span>{getReleaseTypeLabel(tr.releaseType)}</span>
                </span>

                <div className="flex items-center gap-1 shrink-0">
                  {tr.seedArtistPinned && (
                    <span
                      title={t('releaseRadar.pinnedArtistBadge')}
                      className="size-5 rounded bg-black/55 text-[#f0b464] grid place-items-center backdrop-blur-xs"
                    >
                      <Pin className="size-2.5" />
                    </span>
                  )}
                  {tr.inLibrary && (
                    <span
                      title={t('releaseRadar.inLibrary')}
                      className="size-5 rounded bg-black/55 text-stone-200 grid place-items-center backdrop-blur-xs"
                    >
                      <Check className="size-2.5" />
                    </span>
                  )}
                </div>
              </div>

              {/* Bottom strip: duration + preview play */}
              <div className="flex items-end justify-between gap-1">
                {tr.durationMs ? (
                  <span className="px-1.5 py-0.5 rounded bg-black/55 text-white/90 text-[10px] font-mono backdrop-blur-xs leading-none">
                    {formatDuration(tr.durationMs)}
                  </span>
                ) : (
                  <span />
                )}

                {tr.previewUrl && (
                  <button
                    type="button"
                    onClick={() => togglePreview(tr)}
                    aria-label={isPlaying ? t('library.pause') : t('library.play')}
                    className={cn(
                      'size-8 rounded-full shadow-md backdrop-blur-xs grid place-items-center transition-all duration-150 cursor-pointer',
                      isPlaying
                        ? 'bg-[#f4efe4] text-stone-950 opacity-100 scale-100'
                        : 'bg-stone-950/85 hover:bg-stone-900 text-white opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0',
                    )}
                  >
                    {isPlaying ? (
                      <Pause className="size-3.5" />
                    ) : (
                      <Play className="size-3.5 translate-x-[1px]" />
                    )}
                  </button>
                )}
              </div>
            </div>
          }
        />

        {/* Fresh Release Metadata underneath Sleeve */}
        <div className="pt-2.5 pr-5 flex flex-col gap-1.5 flex-1 min-w-0">
          <div className="min-w-0">
            <h3
              className="text-[13px] font-semibold text-stone-900 dark:text-zinc-100 truncate leading-snug"
              title={tr.title}
            >
              {tr.title}
            </h3>
            <p
              className="text-[11.5px] text-stone-500 dark:text-zinc-400 truncate mt-0.5"
              title={[tr.artists.join(' / '), tr.album].filter(Boolean).join(' · ')}
            >
              {tr.artists.join(' / ')}
              {tr.album && tr.album !== tr.title ? ` · ${tr.album}` : ''}
            </p>
          </div>

          {/* Action Row: Platform Logos (left) + Save & Overflow Menu (right) */}
          <div className="mt-auto pt-1.5 border-t border-dashed border-stone-200/90 dark:border-zinc-800 flex items-center justify-between gap-1.5">
            <div className="flex items-center gap-1 min-w-0">
              {linkEntries.slice(0, 3).map(([platform, link]) => {
                const url = getPlatformExternalUrl(platform, link.trackId, link.url);
                if (!url) return null;
                return (
                  <a
                    key={platform}
                    href={url}
                    target="_blank"
                    rel="noreferrer"
                    title={getPlatformLabel(platform, isEn)}
                    className="size-6 rounded-full bg-white dark:bg-zinc-900 border border-stone-200/80 dark:border-zinc-700 grid place-items-center hover:border-stone-400 dark:hover:border-zinc-500 transition-colors shrink-0"
                  >
                    <PlatformLogo platform={platform} className="size-3.5" />
                  </a>
                );
              })}
              {linkEntries.length === 0 && tr.seedArtistTrackCount ? (
                <span className="text-[10.5px] font-mono text-stone-400 dark:text-zinc-500 truncate">
                  {t('releaseRadar.artistDepthBadge', { count: tr.seedArtistTrackCount })}
                </span>
              ) : null}
            </div>

            <div className="flex items-center gap-1 shrink-0">
              {writableAccounts.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSaveTrack(tr)}
                  title={isSaved ? t('releaseRadar.savedBtn') : t('releaseRadar.saveBtn')}
                  className={cn(
                    'h-6 px-2 rounded-md inline-flex items-center gap-1 text-[11px] font-medium border transition-colors cursor-pointer',
                    isSaved
                      ? 'bg-stone-100 dark:bg-zinc-800 border-stone-200 dark:border-zinc-700 text-stone-600 dark:text-zinc-300'
                      : 'bg-white dark:bg-zinc-900 border-stone-200/90 dark:border-zinc-700 text-stone-800 dark:text-zinc-200 hover:bg-stone-900 hover:text-white hover:border-stone-900 dark:hover:bg-zinc-100 dark:hover:text-zinc-900',
                  )}
                >
                  {isSaved ? (
                    <Check className="size-3 text-emerald-600 dark:text-emerald-400" />
                  ) : (
                    <BookmarkPlus className="size-3" />
                  )}
                  <span>{isSaved ? t('releaseRadar.savedBtn') : t('releaseRadar.saveBtn')}</span>
                </button>
              )}

              <div className="relative" onClick={(e) => e.stopPropagation()}>
                <button
                  type="button"
                  onClick={() => setOpenMenuTrackId(isMenuOpen ? null : tr.id)}
                  aria-label={t('recordRoom.moreTrackActions')}
                  aria-expanded={isMenuOpen}
                  className="size-6 rounded-md text-stone-400 hover:text-stone-800 dark:hover:text-zinc-200 hover:bg-stone-200/70 dark:hover:bg-zinc-800 grid place-items-center transition-colors cursor-pointer"
                >
                  <MoreHorizontal className="size-3.5" />
                </button>
                {isMenuOpen && (
                  <div className="absolute right-0 bottom-full mb-1 w-44 rounded-xl bg-white dark:bg-zinc-900 border border-stone-200 dark:border-zinc-700 shadow-lg p-1 z-30 animate-ts-panel">
                    <button
                      type="button"
                      onClick={() => {
                        setOpenMenuTrackId(null);
                        void handleBlockSeedArtist(tr);
                      }}
                      className="w-full px-2.5 py-1.5 rounded-lg text-left text-xs text-stone-700 dark:text-zinc-200 hover:bg-stone-100 dark:hover:bg-zinc-800 flex items-center gap-2 transition-colors cursor-pointer"
                    >
                      <Ban className="size-3.5 text-stone-400 shrink-0" />
                      <span className="truncate">
                        {t('releaseRadar.blockArtistBtn', { artist: tr.seedArtist })}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setOpenMenuTrackId(null);
                        void handleDeleteTrack(tr);
                      }}
                      className="w-full px-2.5 py-1.5 rounded-lg text-left text-xs text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 flex items-center gap-2 transition-colors cursor-pointer"
                    >
                      <Trash2 className="size-3.5 shrink-0" />
                      <span>{t('releaseRadar.deleteTrackBtn')}</span>
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-5">
      {/* Precision Deep-Spruce Studio Release Signal Monitor */}
      <section className="rounded-2xl bg-gradient-to-br from-[#1d2723] via-[#17201c] to-[#121916] text-[#f5f2eb] border border-[#2d3c36] shadow-[0_12px_28px_rgba(16,24,20,0.16),inset_0_1px_0_rgba(255,255,255,0.07)] overflow-hidden">
        <div className="px-5 pt-4 pb-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          {/* Left: Title + Subtitle + Inline Telemetry */}
          <div className="min-w-0 flex-1 space-y-2">
            <div className="flex items-center gap-2 text-[10.5px] font-mono tracking-[0.12em] text-[#a7c4b5] flex-wrap">
              <span>{t('releaseRadar.eyebrow')}</span>
              <span className="text-[#455a51]">/</span>
              <span>{t('releaseRadar.windowBadge', { days: activeWindowDays })}</span>
              {config?.enabled && config.nextRunAt && (
                <>
                  <span className="text-[#455a51]">/</span>
                  <span className="inline-flex items-center gap-1 tracking-normal text-[#c5d6ce]">
                    <Clock className="size-3 text-[#88a898]" />
                    {t('releaseRadar.nextRun', { time: formatDateTime(config.nextRunAt) })}
                  </span>
                </>
              )}
            </div>

            <div className="flex flex-col sm:flex-row sm:items-baseline gap-2 sm:gap-4">
              <h2 className="text-lg sm:text-[20px] font-bold tracking-tight text-white leading-snug">
                {selectedRun && selectedRun.status === 'COMPLETED'
                  ? t('releaseRadar.heroHeadlineCount', {
                      days: selectedRun.windowDays,
                      releases: selectedRun.releaseCount,
                    })
                  : t('releaseRadar.latestTitle')}
              </h2>
              <div className="flex items-center gap-3 text-[11px] font-mono tabular-nums text-[#8da69a]">
                <span>
                  {t('releaseRadar.statArtists')}{' '}
                  <strong className="text-stone-100">
                    {selectedRun ? selectedRun.scannedArtists : (config?.artistLimit ?? 30)}
                  </strong>
                </span>
                <span className="text-[#3e524a]">·</span>
                <span>
                  {t('releaseRadar.statReleases')}{' '}
                  <strong className="text-[#f0b464]">
                    {selectedRun ? selectedRun.releaseCount : 0}
                  </strong>
                </span>
                <span className="text-[#3e524a]">·</span>
                <span>
                  {t('releaseRadar.statUncollected')}{' '}
                  <strong className="text-stone-100">
                    {selectedRun ? uncollectedCount : 0}
                  </strong>
                </span>
              </div>
            </div>

            <p className="text-xs text-[#9cb2a7] leading-relaxed max-w-2xl">
              {selectedRun?.status === 'RUNNING'
                ? selectedRun.progressMessage || t('releaseRadar.scanning')
                : t('releaseRadar.heroSubtitle')}
            </p>
          </div>

          {/* Right: Equal-Height Instrument Action Controls */}
          <div className="flex flex-col lg:items-end gap-2.5 shrink-0">
            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={() => setShowSettings((v) => !v)}
                aria-expanded={showSettings}
                className={cn(
                  'h-9 inline-flex items-center gap-2 px-3 rounded-xl border text-xs font-medium transition-colors duration-150 cursor-pointer focus:outline-none',
                  showSettings
                    ? 'bg-white/[0.15] border-white/25 text-white shadow-[inset_0_1px_3px_rgba(0,0,0,0.45)]'
                    : 'bg-white/[0.06] border-white/[0.11] text-[#dbe6e0] hover:bg-white/[0.12] hover:text-white',
                )}
              >
                <SlidersHorizontal className="size-3.5 text-[#a7c4b5] shrink-0" />
                <span>{t('releaseRadar.scheduleAndTargets')}</span>
                {config?.targets.length ? (
                  <span className="px-1.5 py-0.5 rounded bg-white/12 text-[10px] font-mono text-[#dbe6e0] leading-none">
                    {config.targets.length}
                  </span>
                ) : null}
                <ChevronDown
                  className={cn(
                    'size-3.5 text-[#8ea89b] transition-transform duration-200',
                    showSettings && 'rotate-180',
                  )}
                />
              </button>

              <button
                type="button"
                disabled={scanning}
                onClick={() => void handleScan(false)}
                className="h-9 inline-flex items-center gap-1.5 px-3.5 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] border border-white/[0.12] disabled:opacity-45 text-[#eef4f1] text-xs font-medium transition-colors cursor-pointer"
              >
                {scanning ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  <Radio className="size-3.5 text-[#a7c4b5]" />
                )}
                <span>{scanning ? t('releaseRadar.scanning') : t('releaseRadar.scanOnly')}</span>
              </button>

              <button
                type="button"
                disabled={scanning}
                onClick={() => void handleScan(true)}
                className="h-9 inline-flex items-center gap-1.5 px-4 rounded-xl bg-[#f4efe4] hover:bg-white active:scale-[0.985] disabled:opacity-45 text-stone-950 text-xs font-semibold shadow-[0_2px_10px_rgba(0,0,0,0.3)] transition-all cursor-pointer"
              >
                {scanning ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="size-3.5" />
                )}
                <span>{t('releaseRadar.scanAndPush')}</span>
              </button>
            </div>

            {selectedRun?.pushedTargets.length ? (
              <div className="flex items-center gap-1.5 flex-wrap">
                {selectedRun.pushedTargets.map((pt) => (
                  <span
                    key={`${pt.accountId}:${pt.playlistId}`}
                    className={cn(
                      'px-2 py-0.5 rounded-md text-[10.5px] font-mono border',
                      pt.status === 'FAILED'
                        ? 'bg-rose-500/15 border-rose-400/30 text-rose-300'
                        : 'bg-white/[0.06] border-white/10 text-[#c8dcd2]',
                    )}
                  >
                    {pt.playlistName} +{pt.addedCount}
                  </span>
                ))}
              </div>
            ) : null}
          </div>
        </div>

        {/* Real-Data Release Signal Timeline Window */}
        <ReleaseSignalTimeline
          tracks={visibleTracks}
          windowDays={activeWindowDays}
          isSweeping={isRunSweeping}
          signalPrompt={t('releaseRadar.signalPrompt')}
          signalEmptyDay={t('releaseRadar.signalEmptyDay')}
          formatDropCount={(count) => t('releaseRadar.signalDropCount', { count })}
        />

        {/* Bottom Integrated Radar Range & View Control Rail */}
        <div className="px-5 py-2.5 border-t border-white/[0.07] bg-black/20 flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-3 flex-wrap">
            {/* Window Range Segmented Buttons */}
            <div className="inline-flex items-center gap-0.5 p-0.5 rounded-lg bg-black/30 border border-white/[0.08]">
              {WINDOW_OPTIONS.map((opt) => {
                const active = (config?.windowDays ?? 30) === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    disabled={scanning || savingConfig}
                    onClick={() => {
                      const windowDays = opt.value;
                      setConfig((prev) => (prev ? { ...prev, windowDays } : prev));
                      void handleSaveConfig({ windowDays });
                    }}
                    className={cn(
                      'px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer disabled:opacity-50',
                      active
                        ? 'bg-[#f4efe4] text-stone-950 font-semibold'
                        : 'text-[#a3bab0] hover:text-white',
                    )}
                  >
                    {t(opt.labelKey)}
                  </button>
                );
              })}
            </div>

            {/* Artist Limit Selector */}
            <select
              aria-label={t('releaseRadar.statArtists')}
              value={String(config?.artistLimit ?? 30)}
              disabled={scanning || savingConfig}
              onChange={(e) => {
                const artistLimit = Number(e.target.value);
                setConfig((prev) => (prev ? { ...prev, artistLimit } : prev));
                void handleSaveConfig({ artistLimit });
              }}
              className="h-7 px-2.5 rounded-lg bg-black/30 border border-white/[0.10] text-[11.5px] text-[#dbe6e0] focus:outline-none focus:border-white/25 cursor-pointer"
            >
              <option value="15" className="bg-[#18201d] text-white">
                {t('releaseRadar.artistLimitOption', { count: 15 })}
              </option>
              <option value="30" className="bg-[#18201d] text-white">
                {t('releaseRadar.artistLimitOption', { count: 30 })}
              </option>
              <option value="50" className="bg-[#18201d] text-white">
                {t('releaseRadar.artistLimitOption', { count: 50 })}
              </option>
            </select>

            {/* Uncollected Only Toggle */}
            <button
              type="button"
              onClick={() => setOnlyNewInLibrary((v) => !v)}
              className="inline-flex items-center gap-2 text-xs text-[#c5d7ce] hover:text-white transition-colors cursor-pointer"
            >
              <span
                className={cn(
                  'size-4 rounded-[4px] border grid place-items-center transition-colors',
                  onlyNewInLibrary
                    ? 'bg-[#f4efe4] border-[#f4efe4] text-stone-950'
                    : 'bg-black/25 border-white/25 text-transparent',
                )}
              >
                <Check className="size-2.5 stroke-[3]" />
              </span>
              <span>{t('releaseRadar.onlyUncollected')}</span>
            </button>
          </div>

          {/* Right: Gallery / Timeline View Switcher */}
          <div className="inline-flex items-center gap-0.5 p-0.5 rounded-lg bg-black/30 border border-white/[0.08]">
            <button
              type="button"
              onClick={() => handleViewModeChange('gallery')}
              className={cn(
                'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer',
                viewMode === 'gallery'
                  ? 'bg-white/15 text-white'
                  : 'text-[#9ab1a6] hover:text-white',
              )}
            >
              <LayoutGrid className="size-3" />
              <span>{t('releaseRadar.viewGallery')}</span>
            </button>
            <button
              type="button"
              onClick={() => handleViewModeChange('timeline')}
              className={cn(
                'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer',
                viewMode === 'timeline'
                  ? 'bg-white/15 text-white'
                  : 'text-[#9ab1a6] hover:text-white',
              )}
            >
              <List className="size-3" />
              <span>{t('releaseRadar.viewTimeline')}</span>
            </button>
          </div>
        </div>
      </section>

      {/* Collapsible Schedule & Push Target Settings */}
      {showSettings && config && (
        <Card className="animate-ts-panel">
          <CardHeader
            icon={<SlidersHorizontal className="size-4 text-stone-600 dark:text-zinc-300" />}
            title={t('releaseRadar.scheduleAndTargets')}
            action={
              config.nextRunAt ? (
                <Pill tone="info">
                  <Clock className="size-3" />
                  {t('releaseRadar.nextRun', { time: formatDateTime(config.nextRunAt) })}
                </Pill>
              ) : undefined
            }
          />
          <CardBody className="space-y-5">
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="flex items-center gap-2 text-sm text-stone-700 dark:text-zinc-200">
                <VinylCheckButton
                  variant="inline"
                  checked={config.enabled}
                  onClick={() => setConfig({ ...config, enabled: !config.enabled })}
                  ariaLabel={t('releaseRadar.enableSchedule')}
                />
                <button
                  type="button"
                  onClick={() => setConfig({ ...config, enabled: !config.enabled })}
                  className="cursor-pointer text-left"
                >
                  {t('releaseRadar.enableSchedule')}
                </button>
              </div>

              <div>
                <div className="text-xs text-stone-500 dark:text-zinc-400 mb-1">
                  {t('releaseRadar.frequency')}
                </div>
                <Select
                  size="sm"
                  value={config.frequency}
                  onChange={(e) =>
                    setConfig({ ...config, frequency: e.target.value as 'daily' | 'weekly' })
                  }
                >
                  <option value="weekly">{t('releaseRadar.frequencyWeekly')}</option>
                  <option value="daily">{t('releaseRadar.frequencyDaily')}</option>
                </Select>
              </div>

              {config.frequency === 'weekly' && (
                <div>
                  <div className="text-xs text-stone-500 dark:text-zinc-400 mb-1">
                    {t('releaseRadar.dayOfWeek')}
                  </div>
                  <Select
                    size="sm"
                    value={String(config.dayOfWeek)}
                    onChange={(e) => setConfig({ ...config, dayOfWeek: Number(e.target.value) })}
                  >
                    {WEEKDAY_OPTIONS.map((w) => (
                      <option key={w.value} value={String(w.value)}>
                        {t(w.labelKey)}
                      </option>
                    ))}
                  </Select>
                </div>
              )}

              <div>
                <div className="text-xs text-stone-500 dark:text-zinc-400 mb-1">
                  {t('releaseRadar.timeOfDay')}
                </div>
                <TimePicker
                  value={config.timeOfDay}
                  onChange={(val) => setConfig({ ...config, timeOfDay: val })}
                />
              </div>
            </div>

            <div className="flex items-center gap-4 flex-wrap">
              <div className="inline-flex items-center gap-2 text-xs text-stone-600 dark:text-zinc-300">
                <VinylCheckButton
                  variant="inline"
                  checked={config.includeSingles}
                  onClick={() => setConfig({ ...config, includeSingles: !config.includeSingles })}
                  ariaLabel={t('releaseRadar.includeSingles')}
                />
                <button
                  type="button"
                  onClick={() => setConfig({ ...config, includeSingles: !config.includeSingles })}
                  className="cursor-pointer"
                >
                  {t('releaseRadar.includeSingles')}
                </button>
              </div>
              <div className="inline-flex items-center gap-2 text-xs text-stone-600 dark:text-zinc-300">
                <VinylCheckButton
                  variant="inline"
                  checked={config.includeAlbums}
                  onClick={() => setConfig({ ...config, includeAlbums: !config.includeAlbums })}
                  ariaLabel={t('releaseRadar.includeAlbums')}
                />
                <button
                  type="button"
                  onClick={() => setConfig({ ...config, includeAlbums: !config.includeAlbums })}
                  className="cursor-pointer"
                >
                  {t('releaseRadar.includeAlbums')}
                </button>
              </div>
              <div className="inline-flex items-center gap-2 text-xs text-stone-600 dark:text-zinc-300">
                <VinylCheckButton
                  variant="inline"
                  checked={config.notifyOnNew}
                  onClick={() => setConfig({ ...config, notifyOnNew: !config.notifyOnNew })}
                  ariaLabel={t('releaseRadar.notifyOnNew')}
                />
                <button
                  type="button"
                  onClick={() => setConfig({ ...config, notifyOnNew: !config.notifyOnNew })}
                  className="inline-flex items-center gap-1 cursor-pointer"
                >
                  <Bell className="size-3.5 text-stone-400" />
                  {t('releaseRadar.notifyOnNew')}
                </button>
              </div>
              <div className="ml-auto">
                <Button
                  variant="primary"
                  size="sm"
                  disabled={savingConfig}
                  onClick={() => void handleSaveConfig()}
                >
                  {savingConfig ? <Loader2 className="size-3.5 animate-spin" /> : <Save className="size-3.5" />}
                  {t('dailyDiscovery.saveConfig')}
                </Button>
              </div>
            </div>

            {/* Push targets */}
            <div className="border-t border-stone-200/70 dark:border-zinc-800 pt-4 space-y-3">
              <div className="text-xs font-medium text-stone-700 dark:text-zinc-300">
                {t('releaseRadar.targetsTitle')}
              </div>
              {config.targets.length > 0 && (
                <div className="space-y-2">
                  {config.targets.map((tg) => (
                    <div
                      key={`${tg.accountId}:${tg.playlistId}`}
                      className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-stone-200 dark:border-zinc-800 bg-stone-50/70 dark:bg-zinc-900/50"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <PlatformBadge platform={tg.platform} />
                        <span className="text-sm font-medium text-stone-800 dark:text-zinc-100 truncate">
                          {tg.playlistName}
                        </span>
                        <Pill tone="neutral">
                          {tg.mode === 'append'
                            ? t('dailyDiscovery.modeAppend')
                            : t('dailyDiscovery.modeReplace')}
                        </Pill>
                      </div>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => void handleRemoveTarget(tg.accountId, tg.playlistId)}
                      >
                        <Trash2 className="size-3.5 text-rose-500" />
                      </Button>
                    </div>
                  ))}
                </div>
              )}

              {writableAccounts.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 items-center">
                  <Select
                    size="sm"
                    value={createAccountId}
                    onChange={(e) => setCreateAccountId(e.target.value)}
                  >
                    {writableAccounts.map((acc) => (
                      <option key={acc.id} value={acc.id}>
                        {acc.displayName} · {getPlatformLabel(acc.platform, isEn)}
                      </option>
                    ))}
                  </Select>
                  <Input
                    value={createName}
                    onChange={(e) => setCreateName(e.target.value)}
                    placeholder={t('releaseRadar.defaultPlaylistName')}
                  />
                  <Select
                    size="sm"
                    value={createMode}
                    onChange={(e) => setCreateMode(e.target.value as DailyDiscoveryTargetMode)}
                  >
                    <option value="replace">{t('dailyDiscovery.modeReplace')}</option>
                    <option value="append">{t('dailyDiscovery.modeAppend')}</option>
                  </Select>
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={creatingTarget || !createAccountId}
                    onClick={() => void handleCreateTarget()}
                  >
                    {creatingTarget ? <Loader2 className="size-3.5 animate-spin" /> : <Plus className="size-3.5" />}
                    {t('releaseRadar.createTargetBtn')}
                  </Button>
                </div>
              )}
            </div>
          </CardBody>
        </Card>
      )}

      {/* History selector strip */}
      {history.length > 0 && (
        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
          <span className="text-[11px] text-stone-400 dark:text-zinc-500 shrink-0 mr-1">
            {t('releaseRadar.historyLabel')}
          </span>
          {history.map((run) => {
            const active = selectedRun?.id === run.id;
            return (
              <div
                key={run.id}
                className={cn(
                  'inline-flex items-center h-7 rounded-full text-[11px] font-medium border transition-colors shrink-0 overflow-hidden',
                  active
                    ? 'bg-stone-900 text-white border-stone-900 dark:bg-zinc-100 dark:text-zinc-900 dark:border-zinc-100 shadow-2xs'
                    : 'bg-white dark:bg-zinc-900 text-stone-600 dark:text-zinc-300 border-stone-200 dark:border-zinc-800 hover:border-stone-400 dark:hover:border-zinc-600',
                )}
              >
                <button
                  type="button"
                  onClick={() => setSelectedRun(run)}
                  className="pl-2.5 pr-1.5 h-full inline-flex items-center gap-1 cursor-pointer font-mono tabular-nums"
                >
                  {run.status === 'RUNNING' && <Loader2 className="size-3 animate-spin" />}
                  <span>
                    {formatDateTime(run.scannedAt)} ·{' '}
                    {run.status === 'RUNNING' ? t('playlistPolish.runningTag') : run.trackCount}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleDeleteRun(run.id)}
                  title={t('common.delete')}
                  aria-label={t('common.delete')}
                  className={cn(
                    'pr-2 pl-0.5 h-full inline-flex items-center cursor-pointer transition-colors',
                    active
                      ? 'text-stone-300 hover:text-white dark:text-zinc-500 dark:hover:text-zinc-900'
                      : 'text-stone-400 hover:text-rose-500',
                  )}
                >
                  <X className="size-2.5" />
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* Main Content Area */}
      {!selectedRun ? (
        /* Clean Archival Coordinate Standby Sheet */
        <section className="rounded-2xl bg-[#fdfcf9] dark:bg-zinc-900/85 border border-[#e5e0d6] dark:border-zinc-800 px-6 py-12 text-center shadow-2xs">
          <div className="max-w-md mx-auto space-y-2">
            <h3 className="text-[15px] font-semibold text-stone-900 dark:text-zinc-100">
              {t('releaseRadar.emptyTitle')}
            </h3>
            <p className="text-xs text-stone-500 dark:text-zinc-400 leading-relaxed">
              {t('releaseRadar.emptyDesc')}
            </p>
            <div className="pt-3">
              <Button
                variant="primary"
                size="sm"
                disabled={scanning}
                onClick={() => void handleScan(false)}
                className="rounded-xl px-4"
              >
                {scanning ? <Loader2 className="size-3.5 animate-spin" /> : <Radio className="size-3.5" />}
                {t('releaseRadar.scanOnly')}
              </Button>
            </div>
          </div>
        </section>
      ) : selectedRun.status === 'RUNNING' ? (
        <section className="rounded-2xl bg-[#fdfcf9] dark:bg-zinc-900/85 border border-[#e5e0d6] dark:border-zinc-800 px-6 py-12 text-center space-y-2 shadow-2xs">
          <Loader2 className="size-6 animate-spin text-stone-700 dark:text-zinc-300 mx-auto" />
          <div className="text-sm font-medium text-stone-800 dark:text-zinc-100">
            {selectedRun.progressMessage || t('releaseRadar.scanning')}
          </div>
          <div className="text-xs text-stone-500 dark:text-zinc-400">
            {t('playlistPolish.backgroundRunningHint')}
          </div>
        </section>
      ) : selectedRun.status === 'FAILED' ? (
        <section className="rounded-2xl bg-[#fdfcf9] dark:bg-zinc-900/85 border border-rose-200 dark:border-rose-900/60 px-6 py-8 text-center text-sm text-rose-600 dark:text-rose-400">
          {selectedRun.errorMessage || t('common.failed')}
        </section>
      ) : visibleTracks.length === 0 ? (
        <section className="rounded-2xl bg-[#fdfcf9] dark:bg-zinc-900/85 border border-[#e5e0d6] dark:border-zinc-800 px-6 py-10 text-center space-y-1.5 shadow-2xs">
          <h3 className="text-sm font-semibold text-stone-900 dark:text-zinc-100">
            {t('releaseRadar.noTracksTitle')}
          </h3>
          <p className="text-xs text-stone-500 dark:text-zinc-400">
            {t('releaseRadar.noTracksDesc')}
          </p>
        </section>
      ) : viewMode === 'gallery' ? (
        /* Fresh Pressings Vinyl Wall (Grouped by Freshness when both bands exist) */
        <div className="space-y-6 animate-ts-page">
          {releaseBands.thisWeek.length > 0 && releaseBands.earlier.length > 0 ? (
            <>
              <div className="space-y-3.5">
                <div className="flex items-center gap-2 px-0.5">
                  <span className="ts-kraft-tag px-2 py-0.5 rounded text-[10.5px] font-mono font-semibold">
                    NEW
                  </span>
                  <h3 className="text-xs font-semibold text-stone-800 dark:text-zinc-200">
                    {t('releaseRadar.freshBandThisWeek')}
                  </h3>
                  <span className="text-[11px] font-mono text-stone-400 dark:text-zinc-500">
                    {releaseBands.thisWeek.length}
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 gap-x-5 gap-y-7">
                  {releaseBands.thisWeek.map(renderGalleryCard)}
                </div>
              </div>

              <div className="space-y-3.5 pt-2 border-t border-dashed border-stone-200 dark:border-zinc-800">
                <div className="flex items-center gap-2 px-0.5">
                  <h3 className="text-xs font-semibold text-stone-700 dark:text-zinc-300">
                    {t('releaseRadar.freshBandEarlier')}
                  </h3>
                  <span className="text-[11px] font-mono text-stone-400 dark:text-zinc-500">
                    {releaseBands.earlier.length}
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 gap-x-5 gap-y-7">
                  {releaseBands.earlier.map(renderGalleryCard)}
                </div>
              </div>
            </>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 gap-x-5 gap-y-7">
              {visibleTracks.map(renderGalleryCard)}
            </div>
          )}
        </div>
      ) : (
        /* Archival Chronological Release Timeline */
        <div className="rounded-2xl bg-[#fdfcf9] dark:bg-zinc-900/85 border border-[#e5e0d6] dark:border-zinc-800 divide-y divide-dashed divide-[#e7e2d8] dark:divide-zinc-800 overflow-hidden shadow-2xs animate-ts-page">
          {visibleTracks.map((tr) => {
            const isPlaying = playingTrackId === tr.id;
            const age = daysSinceRelease(tr.releaseDate);
            const isVeryFresh = age !== null && age <= 7;
            const isSaved = tr.savedToPlaylists.length > 0;
            const isMenuOpen = openMenuTrackId === tr.id;
            const linkEntries = Object.entries(tr.platformLinks ?? {}) as Array<
              [Platform, { trackId: string; url?: string }]
            >;

            return (
              <div
                key={tr.id}
                className="group px-4 py-3 flex flex-col sm:flex-row sm:items-center gap-3 hover:bg-stone-50/90 dark:hover:bg-zinc-800/40 transition-colors"
              >
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  {/* Date stamp column */}
                  <div className="w-14 shrink-0 text-right hidden sm:block">
                    <div
                      className={cn(
                        'text-[11px] font-mono font-semibold tabular-nums',
                        isVeryFresh
                          ? 'text-[#c95127] dark:text-[#f0a450]'
                          : 'text-stone-400 dark:text-zinc-500',
                      )}
                    >
                      {tr.releaseDate.length >= 10 ? tr.releaseDate.slice(5) : tr.releaseDate}
                    </div>
                    <div className="text-[10px] text-stone-400 dark:text-zinc-500">
                      {getReleaseTypeLabel(tr.releaseType)}
                    </div>
                  </div>

                  <VinylSleeveThumb
                    size="xs"
                    coverUrl={tr.coverUrl}
                    title={tr.album || tr.title}
                    seed={`${tr.title}:${tr.artists[0] ?? ''}`}
                    isPlaying={isPlaying}
                    overlay={
                      tr.previewUrl ? (
                        <button
                          type="button"
                          onClick={() => togglePreview(tr)}
                          aria-label={isPlaying ? t('library.pause') : t('library.play')}
                          className={cn(
                            'absolute inset-0 z-20 bg-black/45 text-white grid place-items-center transition-opacity cursor-pointer',
                            isPlaying ? 'opacity-100' : 'opacity-0 group-hover/vinyl:opacity-100',
                          )}
                        >
                          {isPlaying ? (
                            <Pause className="size-3.5" />
                          ) : (
                            <Play className="size-3.5 translate-x-[0.5px]" />
                          )}
                        </button>
                      ) : undefined
                    }
                  />

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-[13.5px] font-semibold text-stone-900 dark:text-zinc-100 truncate">
                        {tr.title}
                      </span>
                      <span className="sm:hidden text-[10.5px] font-mono text-stone-400">
                        {getFreshDateLabel(tr.releaseDate)} · {getReleaseTypeLabel(tr.releaseType)}
                      </span>
                      {tr.seedArtistPinned && (
                        <span className="ts-kraft-tag inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-medium">
                          <Pin className="size-2.5" />
                          {t('releaseRadar.pinnedArtistBadge')}
                        </span>
                      )}
                      {tr.inLibrary && (
                        <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-medium bg-stone-100 dark:bg-zinc-800 text-stone-600 dark:text-zinc-300">
                          <Check className="size-2.5 text-emerald-600 dark:text-emerald-400" />
                          {t('releaseRadar.inLibrary')}
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-stone-500 dark:text-zinc-400 truncate mt-0.5">
                      {tr.artists.join(' / ')}
                      {tr.album && tr.album !== tr.title ? ` · ${tr.album}` : ''}
                      {tr.durationMs ? ` · ${formatDuration(tr.durationMs)}` : ''}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0 justify-end">
                  <div className="flex items-center gap-1">
                    {linkEntries.map(([platform, link]) => {
                      const url = getPlatformExternalUrl(platform, link.trackId, link.url);
                      if (!url) return null;
                      return (
                        <a
                          key={platform}
                          href={url}
                          target="_blank"
                          rel="noreferrer"
                          title={getPlatformLabel(platform, isEn)}
                          className="size-7 rounded-full bg-white dark:bg-zinc-900 border border-stone-200/80 dark:border-zinc-700 grid place-items-center hover:border-stone-400 dark:hover:border-zinc-500 transition-colors"
                        >
                          <PlatformLogo platform={platform} className="size-3.5" />
                        </a>
                      );
                    })}
                  </div>

                  {writableAccounts.length > 0 && (
                    <Button
                      variant={isSaved ? 'secondary' : 'secondary'}
                      size="xs"
                      onClick={() => setSaveTrack(tr)}
                    >
                      {isSaved ? (
                        <Check className="size-3.5 text-emerald-600 dark:text-emerald-400" />
                      ) : (
                        <BookmarkPlus className="size-3.5" />
                      )}
                      {isSaved ? t('releaseRadar.savedBtn') : t('releaseRadar.saveBtn')}
                    </Button>
                  )}

                  <div className="relative" onClick={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      onClick={() => setOpenMenuTrackId(isMenuOpen ? null : tr.id)}
                      aria-label={t('recordRoom.moreTrackActions')}
                      aria-expanded={isMenuOpen}
                      className="size-7 rounded-lg text-stone-400 hover:text-stone-800 dark:hover:text-zinc-200 hover:bg-stone-100 dark:hover:bg-zinc-800 grid place-items-center transition-colors cursor-pointer"
                    >
                      <MoreHorizontal className="size-4" />
                    </button>
                    {isMenuOpen && (
                      <div className="absolute right-0 top-full mt-1 w-44 rounded-xl bg-white dark:bg-zinc-900 border border-stone-200 dark:border-zinc-700 shadow-lg p-1 z-30 animate-ts-panel">
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenuTrackId(null);
                            void handleBlockSeedArtist(tr);
                          }}
                          className="w-full px-2.5 py-1.5 rounded-lg text-left text-xs text-stone-700 dark:text-zinc-200 hover:bg-stone-100 dark:hover:bg-zinc-800 flex items-center gap-2 transition-colors cursor-pointer"
                        >
                          <Ban className="size-3.5 text-stone-400 shrink-0" />
                          <span className="truncate">
                            {t('releaseRadar.blockArtistBtn', { artist: tr.seedArtist })}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenuTrackId(null);
                            void handleDeleteTrack(tr);
                          }}
                          className="w-full px-2.5 py-1.5 rounded-lg text-left text-xs text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 flex items-center gap-2 transition-colors cursor-pointer"
                        >
                          <Trash2 className="size-3.5 shrink-0" />
                          <span>{t('releaseRadar.deleteTrackBtn')}</span>
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Save track to playlist modal */}
      <Modal
        open={Boolean(saveTrack)}
        onClose={() => setSaveTrack(null)}
        title={t('releaseRadar.saveModalTitle')}
      >
        {saveTrack && (
          <div className="space-y-4">
            <div className="p-3 rounded-xl bg-stone-50 dark:bg-zinc-800/60 border border-stone-200/70 dark:border-zinc-700/60 text-sm">
              <div className="font-medium text-stone-900 dark:text-zinc-100">{saveTrack.title}</div>
              <div className="text-xs text-stone-500 dark:text-zinc-400 mt-0.5">
                {saveTrack.artists.join(' / ')}
                {saveTrack.album ? ` · ${saveTrack.album}` : ''}
              </div>
            </div>

            <div className="space-y-3">
              <div>
                <div className="text-xs text-stone-500 dark:text-zinc-400 mb-1">
                  {t('releaseRadar.targetAccount')}
                </div>
                <Select
                  size="sm"
                  value={saveAccountId}
                  onChange={(e) => setSaveAccountId(e.target.value)}
                >
                  {writableAccounts.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.displayName} · {getPlatformLabel(acc.platform, isEn)}
                    </option>
                  ))}
                </Select>
              </div>

              <div>
                <div className="text-xs text-stone-500 dark:text-zinc-400 mb-1">
                  {t('releaseRadar.targetPlaylist')}
                </div>
                {loadingSavePlaylists ? (
                  <div className="text-xs text-stone-400 py-2 flex items-center gap-1.5">
                    <Loader2 className="size-3.5 animate-spin" />
                    {t('common.loading')}
                  </div>
                ) : (
                  <Select
                    size="sm"
                    value={savePlaylistId}
                    onChange={(e) => setSavePlaylistId(e.target.value)}
                  >
                    {savePlaylists.map((pl) => (
                      <option key={pl.id} value={pl.id}>
                        {pl.name} ({pl.trackCount})
                      </option>
                    ))}
                  </Select>
                )}
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button variant="secondary" size="sm" onClick={() => setSaveTrack(null)}>
                {t('common.cancel')}
              </Button>
              <Button
                variant="primary"
                size="sm"
                disabled={savingTrack || !saveAccountId || !savePlaylistId}
                onClick={() => void handleConfirmSaveTrack()}
              >
                {savingTrack ? <Loader2 className="size-3.5 animate-spin" /> : <BookmarkPlus className="size-3.5" />}
                {t('releaseRadar.confirmSave')}
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
