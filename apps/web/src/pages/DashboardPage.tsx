import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { toSafeHttpUrl } from '../lib/safe-url';
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  CalendarDays,
  Dices,
  Disc3,
  ExternalLink,
  Loader2,
  Music2,
  Pause,
  Play,
  RefreshCw,
  Volume1,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type {
  DashboardHomeDto,
  DashboardLinerNoteCategory,
  DashboardLinerNoteDto,
  DashboardLyricQuoteDto,
  DashboardTimeCapsuleTrackDto,
  DeadTrackMonitorStatusDto,
  Platform,
  PlatformAccountDto,
  SyncRuleDto,
  SyncRunDto,
} from '@tunesync/shared';
import { api } from '../api';
import { useLatestSseEvent } from '../sse-store';
import { getPlatformLabel } from '../components/Badges';
import { DailyIntroQuizCard } from '../components/DailyIntroQuizCard';
import { DailyLyricCard } from '../components/DailyLyricCard';
import { DailyMixOverlapEmblem } from '../components/EmptyIllustrations';
import { MusicPassportCard } from '../components/MusicPassportCard';
import { PlatformLogo } from '../components/PlatformLogos';
import {
  getSleeveFallbackGradient,
  getVinylLabelBackground,
} from '../components/TactileRecordPrimitives';
import { AudioEqualizer, Button, EmptyState, cn } from '../components/ui';
import {
  clearDashboardHomeCache,
  dashboardHomeCache,
  enrichedLinerKeys,
} from '../lib/dashboard-cache';
import { localizeEventMessage, useI18n } from '../lib/i18n';

export { clearDashboardHomeCache };

interface Props {
  currentUserId: string;
  accounts: PlatformAccountDto[];
  rules: SyncRuleDto[];
  runs: SyncRunDto[];
  actionableReviewCount: number;
  deadTrackStatus?: DeadTrackMonitorStatusDto | null;
  onSyncRule: (ruleId: string) => void;
  onCancelSyncRule: (ruleId: string) => void;
  onSyncAllRules: () => void;
  syncingAll: boolean;
  onNavigate: (
    tab:
      | 'dashboard'
      | 'daily-discovery'
      | 'library'
      | 'accounts'
      | 'rules'
      | 'reviews'
      | 'dead-tracks'
      | 'transfer'
      | 'settings',
    options?: {
      rulesSubTab?: 'standard' | 'ephemeral' | 'creators' | 'history';
      dailyDiscoverySubTab?: 'today' | 'radar' | 'curator' | 'settings';
      dailyDiscoveryTodayView?: 'ai' | 'official';
      openDeadTrackSchedule?: boolean;
    },
  ) => void;
  onNotify?: (msg: string, isError?: boolean) => void;
  busyRuleIds: ReadonlySet<string>;
}

interface PersistedDailyViewState {
  dateKey: string;
  lensOffset: number;
  lensExclude?: string;
  shuffleSeed: number;
}

const DASHBOARD_CACHE_TTL_MS = 5 * 60 * 1000;
const DAILY_VIEW_STATE_PREFIX = 'tunesync:dashboard-daily-view:';
const activeLinerTrackByUser = new Map<string, string>();

function getLocalTodayKey(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function readPersistedDailyView(userId: string): PersistedDailyViewState | null {
  try {
    const raw = window.localStorage.getItem(`${DAILY_VIEW_STATE_PREFIX}${userId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PersistedDailyViewState>;
    if (!parsed || parsed.dateKey !== getLocalTodayKey()) return null;
    return {
      dateKey: parsed.dateKey,
      lensOffset: Number.isFinite(parsed.lensOffset) ? Number(parsed.lensOffset) : 0,
      ...(typeof parsed.lensExclude === 'string' && parsed.lensExclude
        ? { lensExclude: parsed.lensExclude }
        : {}),
      shuffleSeed: Number.isFinite(parsed.shuffleSeed) ? Number(parsed.shuffleSeed) : 0,
    };
  } catch {
    return null;
  }
}

function writePersistedDailyView(userId: string, state: PersistedDailyViewState): void {
  try {
    window.localStorage.setItem(`${DAILY_VIEW_STATE_PREFIX}${userId}`, JSON.stringify(state));
  } catch {
    // ignore storage errors
  }
}

interface PlayableHomeTrack {
  key: string;
  title: string;
  artists: string[];
  album?: string;
  coverUrl?: string;
  previewUrl?: string;
  isrc?: string;
}

function formatMiniTime(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

type DashboardSleeveSize = 'compact' | 'row' | 'hero' | 'player';

function DashboardVinylSleeve({
  src,
  alt,
  seed,
  size,
  active = false,
  isPlaying = false,
  busy = false,
  className,
}: {
  src?: string;
  alt: string;
  seed?: string;
  size: DashboardSleeveSize;
  active?: boolean;
  isPlaying?: boolean;
  busy?: boolean;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setFailed(false);
  }, [src]);

  const showImg = Boolean(src && !failed);
  const labelKey = seed ?? alt;
  const labelBg = getVinylLabelBackground(labelKey);
  const fallbackBg = getSleeveFallbackGradient(labelKey);
  const interactiveHover = size !== 'player';

  const config =
    size === 'hero'
      ? {
          wrap: 'w-[118px] h-24 sm:w-[138px] sm:h-28',
          discWrap: 'right-[4px] top-1/2 -translate-y-1/2 size-[88px] sm:size-[104px]',
          discSlidePlaying: 'translate-x-[6px]',
          discSlideHover: 'group-hover/vinyl:translate-x-[6px]',
          label: 'w-[32%] h-[32%] shadow-[0_0_0_1.5px_#111,inset_0_0_0_1px_rgba(255,255,255,0.12)]',
          spindle: true,
          sleeve: 'size-24 sm:size-28',
          icon: 'size-8',
          ctrlIcon: 'size-4',
        }
      : size === 'compact'
        ? {
            wrap: 'w-[44px] h-9',
            discWrap: 'right-[1px] top-[2px] size-8',
            discSlidePlaying: 'translate-x-[3px]',
            discSlideHover: 'group-hover/vinyl:translate-x-[3px]',
            label: 'size-[11px] shadow-[0_0_0_1px_#111]',
            spindle: false,
            sleeve: 'size-9',
            icon: 'size-3.5',
            ctrlIcon: 'size-3.5',
          }
        : size === 'player'
          ? {
              wrap: 'w-[56px] h-11',
              discWrap: 'right-[3px] top-[2px] size-10',
              discSlidePlaying: 'translate-x-[3px]',
              discSlideHover: '',
              label: 'size-[14px] shadow-[0_0_0_1px_#111]',
              spindle: false,
              sleeve: 'size-11',
              icon: 'size-5',
              ctrlIcon: 'size-4',
            }
          : {
              wrap: 'w-[54px] h-11',
              discWrap: 'right-[2px] top-[2px] size-10',
              discSlidePlaying: 'translate-x-[4px]',
              discSlideHover: 'group-hover/vinyl:translate-x-[4px]',
              label: 'size-[14px] shadow-[0_0_0_1px_#111]',
              spindle: false,
              sleeve: 'size-11',
              icon: 'size-4',
              ctrlIcon: 'size-4',
            };

  return (
    <div className={cn('relative shrink-0 select-none', config.wrap, className)}>
      {/* Matte black grooved vinyl disc peeking from the right jacket opening */}
      <div
        aria-hidden="true"
        className={cn(
          'pointer-events-none absolute z-[1] transition-transform duration-300 ease-out',
          config.discWrap,
          isPlaying ? config.discSlidePlaying : interactiveHover ? config.discSlideHover : '',
        )}
      >
        <div
          className={cn(
            'ts-vinyl-disc ts-vinyl-rotor size-full grid place-items-center',
            isPlaying && 'ts-vinyl-playing',
          )}
        >
          <div
            className={cn('rounded-full grid place-items-center', config.label)}
            style={{ background: labelBg }}
          >
            {config.spindle && (
              <span className="w-[18%] h-[18%] rounded-full bg-[#141312] ring-1 ring-black/45" />
            )}
          </div>
        </div>
      </div>

      {/* Tactile paper record sleeve with fine spine crease & warm paper shadow */}
      <div
        className={cn(
          'ts-sleeve relative z-10 flex items-center justify-center text-white/80 transition-transform duration-300 ease-out',
          config.sleeve,
          isPlaying
            ? 'outline outline-[1.5px] -outline-offset-1 outline-[#d85a2b]/80 dark:outline-[#e26d3f]/85'
            : active
              ? 'outline outline-1 -outline-offset-1 outline-[#d85a2b]/45 dark:outline-[#e26d3f]/50'
              : 'outline outline-1 -outline-offset-1 outline-stone-900/10 dark:outline-white/12',
          size === 'hero' && isPlaying && '-translate-y-[1px]',
        )}
        style={showImg ? undefined : { background: fallbackBg }}
      >
        {showImg ? (
          <img
            src={src}
            alt={alt}
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            onError={() => setFailed(true)}
            className="size-full object-cover"
          />
        ) : (
          <Music2 className={cn(config.icon, 'opacity-80')} aria-hidden="true" />
        )}

        {/* Crisp left jacket spine fold crease highlight */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 left-0 w-[3px] z-[3] bg-gradient-to-r from-white/30 via-black/15 to-transparent"
        />

        {/* Playback state & hover controls (hero keeps artwork unobstructed) */}
        {size === 'hero' ? (
          <>
            {isPlaying && !busy && (
              <span
                aria-hidden="true"
                className="pointer-events-none absolute bottom-2 right-2 z-10 size-6 rounded-full bg-[#d85a2b] text-white shadow-[0_2px_8px_rgba(216,90,43,0.45)] ring-1 ring-white/30 grid place-items-center transition-opacity duration-200 group-hover/vinyl:opacity-0"
              >
                <AudioEqualizer playing className="h-2.5 w-2.5" />
              </span>
            )}
            <span
              className={cn(
                'absolute inset-0 z-10 grid place-items-center transition-all duration-200',
                busy
                  ? 'opacity-100 bg-stone-950/20'
                  : isPlaying
                    ? 'opacity-0 group-hover/vinyl:opacity-100 group-hover/vinyl:bg-stone-950/15'
                    : active
                      ? 'opacity-100 bg-transparent group-hover/vinyl:bg-stone-950/15'
                      : 'opacity-0 group-hover/vinyl:opacity-100 group-hover/vinyl:bg-stone-950/15',
              )}
            >
              <span
                className={cn(
                  'size-9 rounded-full grid place-items-center shadow-md ring-1 transition-transform duration-200 group-hover/vinyl:scale-105',
                  isPlaying
                    ? 'bg-[#d85a2b]/95 text-white ring-white/25'
                    : 'bg-stone-950/70 backdrop-blur-[2px] text-white ring-white/20',
                )}
              >
                {busy ? (
                  <Loader2 className={cn(config.ctrlIcon, 'animate-spin')} />
                ) : isPlaying ? (
                  <Pause className={config.ctrlIcon} />
                ) : (
                  <Play className={cn(config.ctrlIcon, 'translate-x-[1px]')} />
                )}
              </span>
            </span>
          </>
        ) : size !== 'player' ? (
          <>
            {isPlaying && !busy && (
              <span
                aria-hidden="true"
                className={cn(
                  'pointer-events-none absolute bottom-[3px] right-[3px] z-10 rounded-full bg-[#d85a2b] text-white shadow-xs ring-1 ring-white/35 grid place-items-center transition-opacity duration-150 group-hover/vinyl:opacity-0',
                  size === 'compact' ? 'size-4' : 'size-[17px]',
                )}
              >
                <AudioEqualizer
                  playing
                  className={size === 'compact' ? 'h-2 w-2' : 'h-2.5 w-2.5'}
                />
              </span>
            )}
            <span
              className={cn(
                'absolute inset-0 z-10 text-white grid place-items-center transition-opacity duration-150',
                busy
                  ? 'opacity-100 bg-stone-950/45'
                  : isPlaying
                    ? 'opacity-0 group-hover/vinyl:opacity-100 bg-stone-950/45'
                    : active
                      ? 'opacity-100 bg-stone-950/35'
                      : 'opacity-0 group-hover/vinyl:opacity-100 bg-stone-950/40',
              )}
            >
              {busy ? (
                <Loader2 className={cn(config.ctrlIcon, 'animate-spin')} />
              ) : isPlaying ? (
                <Pause className={config.ctrlIcon} />
              ) : (
                <Play className={cn(config.ctrlIcon, 'translate-x-[0.5px]')} />
              )}
            </span>
          </>
        ) : null}
      </div>
    </div>
  );
}

function getTimeGreetingKey():
  | 'home.greetingMorning'
  | 'home.greetingAfternoon'
  | 'home.greetingEvening'
  | 'home.greetingLateNight' {
  const hour = new Date().getHours();
  if (hour >= 5 && hour < 12) return 'home.greetingMorning';
  if (hour >= 12 && hour < 18) return 'home.greetingAfternoon';
  if (hour >= 18 && hour < 23) return 'home.greetingEvening';
  return 'home.greetingLateNight';
}

function getLinerCategoryLabel(
  cat: DashboardLinerNoteCategory,
  t: ReturnType<typeof useI18n>['t'],
): string {
  switch (cat) {
    case 'inspiration':
      return t('home.linerCatInspiration');
    case 'awards':
      return t('home.linerCatAwards');
    case 'artist_trivia':
      return t('home.linerCatTrivia');
    case 'album_story':
      return t('home.linerCatAlbum');
    default:
      return t('home.linerCatLibrary');
  }
}

function getCapsuleTagLabel(
  item: DashboardTimeCapsuleTrackDto,
  t: ReturnType<typeof useI18n>['t'],
): string {
  switch (item.tagKind) {
    case 'album_gem':
      return t('home.capsuleTagAlbum', { count: item.tagMeta || '3' });
    case 'top_artist':
      return t('home.capsuleTagTopArtist');
    case 'vintage':
      return t('home.capsuleTagVintage', { year: item.tagMeta || String(item.releaseYear ?? '') });
    case 'live_gem':
      return t('home.capsuleTagLive');
    case 'artist_favorite':
      return t('home.capsuleTagStarred');
    default:
      return t('home.capsuleTagDeepCut');
  }
}

function ActiveSyncBanner({
  busyRuleCount,
  onOpenRules,
}: {
  busyRuleCount: number;
  onOpenRules: () => void;
}) {
  const { isEn, t } = useI18n();
  const latestEvent = useLatestSseEvent();
  return (
    <div className="rounded-xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-4 py-2.5 flex items-center justify-between gap-3 shadow-2xs">
      <div className="flex items-center gap-2.5 min-w-0 text-xs">
        <Loader2 className="size-3.5 animate-spin text-stone-700 dark:text-zinc-300 shrink-0" />
        <span className="font-medium text-stone-800 dark:text-zinc-200 shrink-0">
          {t('home.syncingNow', { count: Math.max(1, busyRuleCount) })}
        </span>
        {latestEvent && (
          <span className="text-stone-500 dark:text-zinc-400 truncate font-mono">
            {localizeEventMessage(latestEvent.message, isEn)}
          </span>
        )}
      </div>
      <Button variant="ghost" size="xs" onClick={onOpenRules}>
        {t('dashboard.allRules')}
        <ArrowRight className="size-3" />
      </Button>
    </div>
  );
}

export function DashboardPage({
  currentUserId,
  accounts,
  rules,
  runs,
  actionableReviewCount,
  onSyncAllRules,
  syncingAll,
  onNavigate,
  onNotify,
  busyRuleIds,
}: Props) {
  const { locale, isEn, t } = useI18n();
  const langParam: 'zh' | 'en' = isEn ? 'en' : 'zh';
  const cacheKey = `${currentUserId}:${langParam}`;
  const runsSignature = `${runs.length}:${runs[0]?.id ?? ''}:${runs[0]?.status ?? ''}:${accounts.length}`;
  const isHydratedRunsSignature = runs.length > 0 || accounts.length > 0;
  const runsSignatureRef = useRef<string>(runsSignature);
  runsSignatureRef.current = runsSignature;
  const prevHydratedRunsSigRef = useRef<string | null>(
    isHydratedRunsSignature ? runsSignature : null,
  );
  const initialCached = dashboardHomeCache.get(cacheKey);
  const initialPersisted = initialCached ? null : readPersistedDailyView(currentUserId);

  const notify = useCallback(
    (msg: string, isError = false) => {
      onNotify?.(msg, isError);
    },
    [onNotify],
  );

  const [home, setHome] = useState<DashboardHomeDto | null>(() => initialCached?.home ?? null);
  const [loading, setLoading] = useState<boolean>(() => !initialCached);
  const [shuffleSeed, setShuffleSeed] = useState<number>(
    () => initialCached?.shuffleSeed ?? initialPersisted?.shuffleSeed ?? 0,
  );
  const [shuffling, setShuffling] = useState(false);
  const [lensOffset, setLensOffset] = useState<number>(
    () => initialCached?.lensOffset ?? initialPersisted?.lensOffset ?? 0,
  );
  const [lensExclude, setLensExclude] = useState<string | undefined>(
    () => initialCached?.lensExclude ?? initialPersisted?.lensExclude,
  );
  const [cyclingLens, setCyclingLens] = useState(false);

  // Daily Liner Note state
  const [linerNote, setLinerNote] = useState<DashboardLinerNoteDto | null>(
    () => initialCached?.linerNote ?? null,
  );
  const [enrichingNote, setEnrichingNote] = useState(false);
  const [flippingNote, setFlippingNote] = useState(false);
  const activeCacheKeyRef = useRef<string>(cacheKey);
  activeCacheKeyRef.current = cacheKey;
  const activeUserRef = useRef<string>(currentUserId);
  activeUserRef.current = currentUserId;

  // Daily Lyric Bookmark state (non-blocking background load, cached in SWR map)
  const [lyricQuote, setLyricQuote] = useState<DashboardLyricQuoteDto | null>(
    () => initialCached?.lyricQuote ?? null,
  );
  const [lyricSeed, setLyricSeed] = useState<number>(() => initialCached?.lyricSeed ?? 0);
  const [loadingLyric, setLoadingLyric] = useState<boolean>(
    () => initialCached?.lyricQuote === undefined,
  );
  const lyricLoadedForRef = useRef<string | null>(
    initialCached?.lyricQuote !== undefined ? `${currentUserId}:${initialCached.home.dateKey}` : null,
  );

  // Audio preview player state
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const progressBarRef = useRef<HTMLDivElement | null>(null);
  const volumeBarRef = useRef<HTMLDivElement | null>(null);
  const scrubTimeRef = useRef<number | null>(null);
  const draggingVolumeRef = useRef(false);
  const previewCacheRef = useRef<Map<string, { url: string; source: string }>>(new Map());
  const [playerTrack, setPlayerTrack] = useState<PlayableHomeTrack | null>(null);
  const [playerSource, setPlayerSource] = useState<string | null>(null);
  const [loadingPreviewKey, setLoadingPreviewKey] = useState<string | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [audioTimeMs, setAudioTimeMs] = useState(0);
  const [audioDurationMs, setAudioDurationMs] = useState(30_000);
  const [scrubTimeMs, setScrubTimeMs] = useState<number | null>(null);
  const [volume, setVolume] = useState(0.85);
  const [muted, setMuted] = useState(false);
  const [draggingVolume, setDraggingVolume] = useState(false);

  const saveToCache = useCallback(
    (
      nextHome: DashboardHomeDto,
      nextLinerNote: DashboardLinerNoteDto | null,
      nextShuffle: number,
      nextLens: number,
      nextLensExclude?: string,
    ) => {
      const prevEntry = dashboardHomeCache.get(cacheKey);
      dashboardHomeCache.set(cacheKey, {
        home: nextHome,
        linerNote: nextLinerNote,
        lyricQuote: prevEntry?.lyricQuote,
        lyricSeed: prevEntry?.lyricSeed,
        shuffleSeed: nextShuffle,
        lensOffset: nextLens,
        ...(nextLensExclude ? { lensExclude: nextLensExclude } : {}),
        fetchedAt: Date.now(),
        runsSignature: runsSignatureRef.current,
      });
      writePersistedDailyView(currentUserId, {
        dateKey: getLocalTodayKey(),
        lensOffset: nextLens,
        ...(nextLensExclude ? { lensExclude: nextLensExclude } : {}),
        shuffleSeed: nextShuffle,
      });
    },
    [cacheKey, currentUserId],
  );

  const loadHome = useCallback(
    async (
      nextShuffle: number,
      nextLens: number,
      nextLensExclude?: string,
      silent = false,
    ) => {
      const reqCacheKey = cacheKey;
      const reqLocale = langParam;
      const reqUserId = currentUserId;
      if (!silent) setLoading(true);
      try {
        // Kick off lyric bookmark fetch concurrently with dashboard home on first load of the day
        const localDayKey = `${reqUserId}:${getLocalTodayKey()}`;
        const shouldPrefetchLyric = lyricLoadedForRef.current !== localDayKey;
        let prefetchedLyricPromise: Promise<{ lyricQuote: DashboardLyricQuoteDto | null } | null> | null =
          null;
        if (shouldPrefetchLyric) {
          lyricLoadedForRef.current = localDayKey;
          setLoadingLyric(true);
          prefetchedLyricPromise = api.getDashboardLyricQuote({ seed: 0 }).catch(() => null);
        }

        const data = await api.getDashboardHome({
          shuffle: nextShuffle,
          lens: nextLens,
          excludeLens: nextLensExclude,
          locale: reqLocale,
        });
        // Guard against stale response after user switched language or account mid-flight
        if (activeCacheKeyRef.current !== reqCacheKey) return;

        setHome(data);
        setLinerNote(data.linerNote);
        if (data.linerNote) {
          activeLinerTrackByUser.set(reqUserId, data.linerNote.track.key);
        }
        saveToCache(data, data.linerNote, nextShuffle, nextLens, nextLensExclude);

        // Settle the parallel lyric bookmark promise (or fetch if dateKey differed from local day)
        const lyricLoadKey = `${reqUserId}:${data.dateKey}`;
        if (prefetchedLyricPromise) {
          if (data.passport.totalTracks > 0) {
            lyricLoadedForRef.current = lyricLoadKey;
            prefetchedLyricPromise
              .then((res) => {
                if (activeUserRef.current !== reqUserId) return;
                const quote = res?.lyricQuote ?? null;
                setLyricQuote(quote);
                const latest = dashboardHomeCache.get(activeCacheKeyRef.current);
                if (latest) {
                  dashboardHomeCache.set(activeCacheKeyRef.current, {
                    ...latest,
                    lyricQuote: quote,
                    lyricSeed: 0,
                  });
                }
              })
              .finally(() => {
                if (activeUserRef.current === reqUserId) setLoadingLyric(false);
              });
          } else {
            lyricLoadedForRef.current = null;
            setLoadingLyric(false);
          }
        } else if (data.passport.totalTracks > 0 && lyricLoadedForRef.current !== lyricLoadKey) {
          lyricLoadedForRef.current = lyricLoadKey;
          setLoadingLyric(true);
          api
            .getDashboardLyricQuote({ seed: 0 })
            .then((res) => {
              if (activeUserRef.current !== reqUserId) return;
              setLyricQuote(res.lyricQuote);
              const latest = dashboardHomeCache.get(activeCacheKeyRef.current);
              if (latest) {
                dashboardHomeCache.set(activeCacheKeyRef.current, {
                  ...latest,
                  lyricQuote: res.lyricQuote,
                  lyricSeed: 0,
                });
              }
            })
            .catch(() => {
              if (activeUserRef.current === reqUserId) setLyricQuote(null);
            })
            .finally(() => {
              if (activeUserRef.current === reqUserId) setLoadingLyric(false);
            });
        }

        // Kick off non-blocking background online/AI liner-note enrichment per user/day/track/locale
        const trackKey = data.linerNote?.track.key ?? '';
        const enrichKey = `${reqUserId}:${data.dateKey}:${trackKey}:${reqLocale}`;
        if (data.linerNote?.needsAiEnrich && !enrichedLinerKeys.has(enrichKey)) {
          enrichedLinerKeys.add(enrichKey);
          setEnrichingNote(true);
          api
            .generateDashboardLinerNote({ forceNext: false, locale: reqLocale })
            .then((res) => {
              if (!res.linerNote) return;
              const latestForLocale = dashboardHomeCache.get(reqCacheKey);
              if (latestForLocale) {
                dashboardHomeCache.set(reqCacheKey, {
                  ...latestForLocale,
                  linerNote: res.linerNote,
                });
              }
              // Only update visible state if user is still on the same user + locale
              if (activeCacheKeyRef.current !== reqCacheKey) return;
              setLinerNote(res.linerNote);
              activeLinerTrackByUser.set(reqUserId, res.linerNote.track.key);
            })
            .catch(() => {
              // Allow retry on next visit if enrichment transiently failed
              enrichedLinerKeys.delete(enrichKey);
            })
            .finally(() => {
              if (activeCacheKeyRef.current === reqCacheKey) {
                setEnrichingNote(false);
              }
            });
        } else if (activeCacheKeyRef.current === reqCacheKey) {
          setEnrichingNote(false);
        }
      } catch (err) {
        if (!silent && activeCacheKeyRef.current === reqCacheKey) {
          notify(err instanceof Error ? err.message : String(err), true);
        }
      } finally {
        if (!silent && activeCacheKeyRef.current === reqCacheKey) setLoading(false);
      }
    },
    [cacheKey, currentUserId, langParam, notify, saveToCache],
  );

  useEffect(() => {
    setEnrichingNote(false);
    const cached = dashboardHomeCache.get(cacheKey);
    const activeTrackForUser = activeLinerTrackByUser.get(currentUserId);
    if (cached) {
      setHome(cached.home);
      setLinerNote(cached.linerNote);
      setShuffleSeed(cached.shuffleSeed);
      setLensOffset(cached.lensOffset);
      setLensExclude(cached.lensExclude);
      setLoading(false);
      const isStale = Date.now() - cached.fetchedAt > DASHBOARD_CACHE_TTL_MS;
      const runsChanged =
        isHydratedRunsSignature &&
        cached.runsSignature !== '0:::0' &&
        cached.runsSignature !== runsSignature;
      const linerTrackOutdated = Boolean(
        activeTrackForUser &&
          cached.linerNote &&
          cached.linerNote.track.key !== activeTrackForUser,
      );
      const needsEnrich = Boolean(cached.linerNote?.needsAiEnrich);
      if (isStale || runsChanged || linerTrackOutdated || needsEnrich) {
        void loadHome(cached.shuffleSeed, cached.lensOffset, cached.lensExclude, true);
      }
      return;
    }
    const persisted = readPersistedDailyView(currentUserId);
    const seedShuffle = persisted?.shuffleSeed ?? 0;
    const seedLens = persisted?.lensOffset ?? 0;
    const seedExclude = persisted?.lensExclude;
    setShuffleSeed(seedShuffle);
    setLensOffset(seedLens);
    setLensExclude(seedExclude);
    // If the user only toggled language while data for this account is already on screen,
    // revalidate silently so the page doesn't flash a blank loader
    const otherLocaleCache = dashboardHomeCache.get(
      `${currentUserId}:${langParam === 'en' ? 'zh' : 'en'}`,
    );
    const canSilentSwitch = Boolean(otherLocaleCache);
    if (otherLocaleCache) {
      setHome(otherLocaleCache.home);
      setLoading(false);
    }
    void loadHome(seedShuffle, seedLens, seedExclude, canSilentSwitch);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cacheKey, currentUserId, langParam, loadHome]);

  // Silently revalidate ONLY when an already-hydrated runsSignature changes (never on initial 0:::0 -> hydrated transition)
  useEffect(() => {
    if (!isHydratedRunsSignature) return;
    if (prevHydratedRunsSigRef.current === null) {
      prevHydratedRunsSigRef.current = runsSignature;
      const cached = dashboardHomeCache.get(cacheKey);
      if (cached && cached.runsSignature === '0:::0') {
        dashboardHomeCache.set(cacheKey, { ...cached, runsSignature });
      }
      return;
    }
    if (prevHydratedRunsSigRef.current === runsSignature) return;
    prevHydratedRunsSigRef.current = runsSignature;
    const cached = dashboardHomeCache.get(cacheKey);
    if (cached) {
      void loadHome(cached.shuffleSeed, cached.lensOffset, cached.lensExclude, true);
    }
  }, [cacheKey, isHydratedRunsSignature, loadHome, runsSignature]);

  const handleShuffleCapsule = async () => {
    const next = shuffleSeed + 1;
    setShuffleSeed(next);
    setShuffling(true);
    try {
      const data = await api.getDashboardHome({
        shuffle: next,
        lens: lensOffset,
        excludeLens: lensExclude,
        locale: langParam,
      });
      setHome((prev) => {
        const merged = prev ? { ...prev, timeCapsule: data.timeCapsule } : data;
        saveToCache(merged, linerNote ?? data.linerNote, next, lensOffset, lensExclude);
        return merged;
      });
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setShuffling(false);
    }
  };

  const handleCyclePassportLens = async () => {
    // True random seed jump (non-sequential), excluding current category so every click feels fresh
    const next = Math.floor(Math.random() * 900_000) + 100_000;
    const currentKind = home?.passport.dailySpotlight?.kind;
    setLensOffset(next);
    setLensExclude(currentKind);
    setCyclingLens(true);
    try {
      const data = await api.getDashboardHome({
        shuffle: shuffleSeed,
        lens: next,
        excludeLens: currentKind,
        locale: langParam,
      });
      setHome((prev) => {
        const merged = prev ? { ...prev, passport: data.passport } : data;
        saveToCache(merged, linerNote ?? data.linerNote, shuffleSeed, next, currentKind);
        return merged;
      });
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setCyclingLens(false);
    }
  };

  const handleNextLyricSong = async () => {
    const nextSeed = lyricSeed + 1;
    setLyricSeed(nextSeed);
    setLoadingLyric(true);
    try {
      const res = await api.getDashboardLyricQuote({
        seed: nextSeed,
        excludeKey: lyricQuote?.track.key,
      });
      setLyricQuote(res.lyricQuote);
      const latest = dashboardHomeCache.get(cacheKey);
      if (latest) {
        dashboardHomeCache.set(cacheKey, {
          ...latest,
          lyricQuote: res.lyricQuote,
          lyricSeed: nextSeed,
        });
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setLoadingLyric(false);
    }
  };

  const handleFlipLinerNote = async () => {
    const reqCacheKey = cacheKey;
    const reqLocale = langParam;
    const reqUserId = currentUserId;
    setFlippingNote(true);
    try {
      const res = await api.generateDashboardLinerNote({ forceNext: true, locale: reqLocale });
      if (res.linerNote) {
        activeLinerTrackByUser.set(reqUserId, res.linerNote.track.key);
        const latest = dashboardHomeCache.get(reqCacheKey);
        if (latest) {
          dashboardHomeCache.set(reqCacheKey, {
            ...latest,
            linerNote: res.linerNote,
          });
        }
        // Invalidate opposite locale's cached linerNote so switching languages syncs to this song
        const otherCacheKey = `${reqUserId}:${reqLocale === 'en' ? 'zh' : 'en'}`;
        dashboardHomeCache.delete(otherCacheKey);
        if (activeCacheKeyRef.current === reqCacheKey) {
          setLinerNote(res.linerNote);
        }
      }
    } catch (err) {
      if (activeCacheKeyRef.current === reqCacheKey) {
        notify(err instanceof Error ? err.message : String(err), true);
      }
    } finally {
      if (activeCacheKeyRef.current === reqCacheKey) {
        setFlippingNote(false);
      }
    }
  };

  // Audio playback controls
  const stopAudio = useCallback(() => {
    const audio = audioRef.current;
    if (audio) {
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
    }
    setPlayerTrack(null);
    setPlayerSource(null);
    setIsPlaying(false);
    setAudioTimeMs(0);
  }, []);

  const playPreviewSeqRef = useRef(0);
  const dashboardMountedRef = useRef(true);
  useEffect(() => {
    dashboardMountedRef.current = true;
    return () => {
      dashboardMountedRef.current = false;
      playPreviewSeqRef.current += 1;
    };
  }, []);

  const handlePlayTrack = useCallback(
    async (tr: PlayableHomeTrack) => {
      const audio = audioRef.current;
      if (!audio) return;

      if (playerTrack?.key === tr.key) {
        if (isPlaying) {
          audio.pause();
          setIsPlaying(false);
        } else {
          try {
            await audio.play();
            setIsPlaying(true);
          } catch {
            notify(t('common.browserBlockedOrFailed'), true);
          }
        }
        return;
      }

      const seq = ++playPreviewSeqRef.current;
      setLoadingPreviewKey(tr.key);
      try {
        let previewUrl = tr.previewUrl;
        let source = 'CACHE';
        const cached = previewCacheRef.current.get(tr.key);
        if (cached) {
          previewUrl = cached.url;
          source = cached.source;
        } else if (!previewUrl) {
          const res = await api.getLibraryPreview({
            title: tr.title,
            artist: tr.artists[0],
            isrc: tr.isrc,
          });
          if (res.previewUrl) {
            previewUrl = res.previewUrl;
            source = res.source ?? 'DEEZER';
            previewCacheRef.current.set(tr.key, { url: previewUrl, source });
          }
        }

        if (!dashboardMountedRef.current || seq !== playPreviewSeqRef.current) return;

        if (!previewUrl) {
          notify(t('library.no30sAudioPreview'), true);
          return;
        }

        const playableUrl = /dzcdn\.net/i.test(previewUrl)
          ? api.getLibraryPreviewStreamUrl(previewUrl)
          : previewUrl;
        audio.src = playableUrl;
        audio.volume = muted ? 0 : volume;
        setPlayerTrack(tr);
        setPlayerSource(source);
        setAudioTimeMs(0);
        setAudioDurationMs(30_000);
        await audio.play();
        if (!dashboardMountedRef.current || seq !== playPreviewSeqRef.current) return;
        setIsPlaying(true);
      } catch {
        if (!dashboardMountedRef.current || seq !== playPreviewSeqRef.current) return;
        setIsPlaying(false);
        notify(t('common.browserBlockedOrFailed'), true);
      } finally {
        if (dashboardMountedRef.current && seq === playPreviewSeqRef.current) {
          setLoadingPreviewKey(null);
        }
      }
    },
    [isPlaying, muted, notify, playerTrack, t, volume],
  );

  const togglePlayerPlayPause = async () => {
    const audio = audioRef.current;
    if (!audio || !playerTrack) return;
    if (isPlaying) {
      audio.pause();
      setIsPlaying(false);
    } else {
      try {
        await audio.play();
        setIsPlaying(true);
      } catch {
        notify(t('common.browserBlockedOrFailed'), true);
      }
    }
  };

  const computeScrubMsFromClientX = (clientX: number): number => {
    const el = progressBarRef.current;
    if (!el || audioDurationMs <= 0) return 0;
    const rect = el.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    return Math.round(ratio * audioDurationMs);
  };

  const seekAudioMs = (ms: number) => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.currentTime = Math.max(0, ms / 1000);
    setAudioTimeMs(ms);
  };

  const computeVolumeFromClientX = (clientX: number): number => {
    const el = volumeBarRef.current;
    if (!el) return volume;
    const rect = el.getBoundingClientRect();
    return Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
  };

  const applyVolumeLevel = (nextVol: number) => {
    const clamped = Math.max(0, Math.min(1, nextVol));
    setVolume(clamped);
    setMuted(clamped === 0);
    if (audioRef.current) audioRef.current.volume = clamped;
  };

  const toggleMute = () => {
    const nextMuted = !muted;
    setMuted(nextMuted);
    if (audioRef.current) audioRef.current.volume = nextMuted ? 0 : volume;
  };

  const activeAccountsCount = accounts.filter((a) => a.healthStatus === 'ACTIVE').length;
  const expiredAccounts = accounts.filter((a) => a.healthStatus !== 'ACTIVE');
  const isActivelySyncing = syncingAll || busyRuleIds.size > 0;

  const formattedToday = useMemo(() => {
    return new Date().toLocaleDateString(locale, {
      month: 'long',
      day: 'numeric',
      weekday: 'short',
    });
  }, [locale]);

  const scheduleSummaryParts = useMemo(() => {
    const st = home?.lightStatus;
    if (!st) return [];
    const parts: string[] = [];
    if (st.scheduledRulesCount > 0) {
      parts.push(t('home.utilityScheduleRules', { count: st.scheduledRulesCount }));
    }
    if (st.dailyDiscoveryEnabled && st.dailyDiscoveryTime) {
      parts.push(t('home.utilityScheduleDiscovery', { time: st.dailyDiscoveryTime }));
    }
    if (st.dailyMixEnabled && st.dailyMixTime) {
      parts.push(t('home.utilityScheduleMix', { time: st.dailyMixTime }));
    }
    if (st.deadTrackEnabled && st.deadTrackTime) {
      parts.push(t('home.utilityScheduleDead', { time: st.deadTrackTime }));
    }
    return parts;
  }, [home?.lightStatus, t]);

  const displayedAudioTimeMs = scrubTimeMs ?? audioTimeMs;
  const progressPct =
    audioDurationMs > 0
      ? Math.max(0, Math.min(100, (displayedAudioTimeMs / audioDurationMs) * 100))
      : 0;
  const effectiveVolume = muted ? 0 : volume;
  const volumePct = Math.round(effectiveVolume * 100);

  const renderSavedStack = (platforms: Platform[]) => {
    const unique = [...new Set(platforms)];
    if (unique.length === 0) return null;
    return (
      <span
        className="inline-flex items-center -space-x-1.5 shrink-0"
        title={unique.map((p) => getPlatformLabel(p, isEn)).join(' / ')}
      >
        {unique.slice(0, 4).map((plat) => (
          <span
            key={plat}
            className="size-5 rounded-full bg-white dark:bg-zinc-900 ring-1 ring-stone-200 dark:ring-zinc-700 grid place-items-center"
          >
            <PlatformLogo platform={plat} className="size-3.5" />
          </span>
        ))}
        {unique.length > 4 && (
          <span className="size-5 rounded-full bg-stone-100 dark:bg-zinc-800 ring-1 ring-stone-200 dark:ring-zinc-700 grid place-items-center text-[9.5px] font-mono text-stone-600 dark:text-zinc-300">
            +{unique.length - 4}
          </span>
        )}
      </span>
    );
  };

  return (
    <div className={cn('space-y-6', playerTrack && 'pb-24')}>
      {/* 1. Editorial Masthead Strip */}
      <header className="flex flex-col gap-2.5 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0 space-y-1.5">
          <div className="flex items-baseline gap-2.5 flex-wrap">
            <h1 className="text-[22px] font-semibold tracking-tight text-stone-900 dark:text-zinc-100 leading-none">
              {t(getTimeGreetingKey())}
            </h1>
            <span className="text-xs font-mono text-stone-400 dark:text-zinc-500 leading-none">
              {formattedToday}
            </span>
          </div>

          {(accounts.length > 0 || expiredAccounts.length > 0 || actionableReviewCount > 0) && (
            <div className="flex items-center gap-x-2.5 gap-y-1 flex-wrap text-xs text-stone-500 dark:text-zinc-400">
              {accounts.length > 0 && (
                <button
                  type="button"
                  onClick={() => onNavigate('accounts')}
                  className="hover:text-stone-900 dark:hover:text-zinc-100 hover:underline underline-offset-4 decoration-stone-300 dark:decoration-zinc-600 transition-colors cursor-pointer"
                >
                  {t('home.platformsOnline', { count: activeAccountsCount })}
                </button>
              )}

              {expiredAccounts.length > 0 && (
                <>
                  {accounts.length > 0 && (
                    <span className="text-stone-300 dark:text-zinc-700 select-none">/</span>
                  )}
                  <button
                    type="button"
                    onClick={() => onNavigate('accounts')}
                    className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-400 hover:underline underline-offset-4 font-medium transition-colors cursor-pointer"
                  >
                    <AlertTriangle className="size-3 shrink-0" />
                    <span>{t('home.expiredAlertChip', { count: expiredAccounts.length })}</span>
                  </button>
                </>
              )}

              {actionableReviewCount > 0 && (
                <>
                  {(accounts.length > 0 || expiredAccounts.length > 0) && (
                    <span className="text-stone-300 dark:text-zinc-700 select-none">/</span>
                  )}
                  <button
                    type="button"
                    onClick={() => onNavigate('reviews')}
                    className="inline-flex items-center gap-1 text-stone-700 dark:text-zinc-200 hover:text-stone-950 dark:hover:text-white font-medium hover:underline underline-offset-4 decoration-stone-400 transition-colors cursor-pointer"
                  >
                    <span>{t('home.pendingReviewsChip', { count: actionableReviewCount })}</span>
                    <ArrowRight className="size-3 text-stone-400 dark:text-zinc-500" />
                  </button>
                </>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {rules.length > 0 && (
            <Button
              variant="secondary"
              size="sm"
              loading={syncingAll}
              onClick={onSyncAllRules}
            >
              {!syncingAll && <RefreshCw className="size-3.5" />}
              {syncingAll ? t('common.syncingAll') : t('home.syncAllShort')}
            </Button>
          )}
        </div>
      </header>

      {/* Conditional Active Sync Bar (only visible while actively syncing; isolated SSE subscriber) */}
      {isActivelySyncing && (
        <ActiveSyncBanner
          busyRuleCount={busyRuleIds.size}
          onOpenRules={() => onNavigate('rules', { rulesSubTab: 'standard' })}
        />
      )}

      {/* Main Content */}
      {loading && !home ? (
        <div className="rounded-2xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 py-20 flex items-center justify-center gap-2 text-xs text-slate-500 dark:text-zinc-400">
          <Loader2 className="size-4 animate-spin" />
          <span>{t('common.loading')}</span>
        </div>
      ) : !home || home.passport.totalTracks === 0 ? (
        <EmptyState
          illustration={<DailyMixOverlapEmblem />}
          title={t('home.emptyLibraryTitle')}
          description={t('home.emptyLibraryDesc')}
          action={
            <div className="flex items-center gap-2">
              <Button variant="primary" size="sm" onClick={() => onNavigate('accounts')}>
                {t('home.connectFirstAccount')}
              </Button>
              <Button variant="secondary" size="sm" onClick={() => onNavigate('rules')}>
                {t('dashboard.manageRules')}
              </Button>
            </div>
          }
        />
      ) : (
        <>
          {/* 2. Hero: Shareable Cross-Platform Music Passport */}
          <MusicPassportCard
            passport={home.passport}
            dateKey={home.dateKey}
            activeTrackKey={playerTrack?.key ?? null}
            loadingTrackKey={loadingPreviewKey}
            isPlaying={isPlaying}
            onPlayCover={(cover) =>
              void handlePlayTrack({
                key: cover.key,
                title: cover.title,
                artists: cover.artists,
                album: cover.album,
                coverUrl: cover.coverUrl,
                previewUrl: cover.previewUrl,
                isrc: cover.isrc,
              })
            }
            onCycleLens={() => void handleCyclePassportLens()}
            cyclingLens={cyclingLens}
            onNotify={notify}
          />

          {/* 2.5 Slim Editorial Ribbon: On This Day in Your Library */}
          {home.onThisDay && home.onThisDay.items.length > 0 && (
            <section className="rounded-2xl border border-stone-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-900/90 px-5 py-3.5 shadow-2xs">
              <div className="flex flex-col lg:flex-row lg:items-center gap-3 lg:gap-5">
                <div className="flex items-center gap-2 shrink-0">
                  <CalendarDays className="size-4 text-stone-500 dark:text-zinc-400 shrink-0" />
                  <span className="text-[13px] font-semibold text-stone-900 dark:text-zinc-100">
                    {home.onThisDay.mode === 'exact_day'
                      ? t('home.onThisDayTitle')
                      : t('home.onThisWeekTitle')}
                  </span>
                  <span className="text-[11px] font-mono px-1.5 py-0.5 rounded bg-stone-100 dark:bg-zinc-800 text-stone-500 dark:text-zinc-400">
                    {home.onThisDay.monthDay}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 flex-1 min-w-0">
                  {home.onThisDay.items.map((item) => {
                    const active = playerTrack?.key === item.key;
                    const busy = loadingPreviewKey === item.key;
                    const playingNow = active && isPlaying;
                    return (
                      <button
                        key={item.key}
                        type="button"
                        onClick={() =>
                          void handlePlayTrack({
                            key: item.key,
                            title: item.title,
                            artists: item.artists,
                            album: item.album,
                            coverUrl: item.coverUrl,
                            previewUrl: item.previewUrl,
                            isrc: item.isrc,
                          })
                        }
                        className={cn(
                          'group/vinyl rounded-xl border px-2.5 py-2 flex items-center gap-2.5 text-left min-w-0 transition-colors cursor-pointer',
                          active
                            ? 'border-[#d85a2b]/35 dark:border-[#e26d3f]/35 bg-[#d85a2b]/[0.04] dark:bg-[#e26d3f]/[0.06]'
                            : 'border-stone-200/75 dark:border-zinc-800 bg-stone-50/50 dark:bg-zinc-950/40 hover:bg-stone-100/70 dark:hover:bg-zinc-800/60',
                        )}
                      >
                        <DashboardVinylSleeve
                          size="compact"
                          src={item.coverUrl}
                          alt={item.title}
                          seed={`${item.title}:${item.artists[0] ?? ''}`}
                          active={active}
                          isPlaying={playingNow}
                          busy={busy}
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="text-[10.5px] font-mono font-semibold px-1.5 py-0.5 rounded bg-stone-200/80 dark:bg-zinc-800 text-stone-700 dark:text-zinc-200 shrink-0">
                              {t('home.onThisDayYearsAgo', { years: item.yearsAgo })}
                            </span>
                            <span
                              className={cn(
                                'text-xs font-medium truncate',
                                playingNow
                                  ? 'text-[#b9481d] dark:text-[#ee8358]'
                                  : 'text-stone-900 dark:text-zinc-100',
                              )}
                            >
                              {item.title}
                            </span>
                          </div>
                          <div className="text-[11px] text-stone-500 dark:text-zinc-400 truncate mt-0.5">
                            {item.artists.join(' / ')} · {item.releaseDate}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </section>
          )}

          {/* 3. Editorial Feature: Daily Liner Notes (Songs, Awards, Inspiration & Artist Trivia) */}
          {linerNote && (
            <section className="rounded-2xl border border-stone-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-900/90 overflow-hidden shadow-2xs">
              <div className="p-5 sm:p-6 flex flex-col sm:flex-row gap-5 items-start">
                {/* Album Cover + One-Click Preview (Tactile Vinyl Jacket) */}
                <button
                  type="button"
                  onClick={() =>
                    void handlePlayTrack({
                      key: linerNote.track.key,
                      title: linerNote.track.title,
                      artists: linerNote.track.artists,
                      album: linerNote.track.album,
                      coverUrl: linerNote.track.coverUrl,
                      previewUrl: linerNote.track.previewUrl,
                      isrc: linerNote.track.isrc,
                    })
                  }
                  aria-label={
                    playerTrack?.key === linerNote.track.key && isPlaying
                      ? t('library.pause')
                      : t('library.play')
                  }
                  className="group/vinyl relative shrink-0 rounded-lg cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d85a2b]/50 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-zinc-900"
                >
                  <DashboardVinylSleeve
                    size="hero"
                    src={linerNote.track.coverUrl}
                    alt={linerNote.track.title}
                    seed={`${linerNote.track.title}:${linerNote.track.artists[0] ?? ''}`}
                    active={playerTrack?.key === linerNote.track.key}
                    isPlaying={playerTrack?.key === linerNote.track.key && isPlaying}
                    busy={loadingPreviewKey === linerNote.track.key}
                  />
                </button>

                {/* Editorial Story Body */}
                <div className="min-w-0 flex-1 space-y-2.5 w-full">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="inline-flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-wider text-stone-500 dark:text-zinc-400">
                        <BookOpen className="size-3.5" />
                        {t('home.linerNoteEyebrow')}
                      </span>
                      <span className="text-stone-300 dark:text-zinc-700">·</span>
                      <span className="text-[11.5px] font-medium px-2 py-0.5 rounded-md bg-stone-100 dark:bg-zinc-800 text-stone-700 dark:text-zinc-300">
                        {getLinerCategoryLabel(linerNote.category, t)}
                      </span>
                      {enrichingNote && (
                        <span className="inline-flex items-center gap-1 text-[11px] text-stone-400 dark:text-zinc-500">
                          <Loader2 className="size-3 animate-spin" />
                          {t('home.linerEnriching')}
                        </span>
                      )}
                    </div>

                    <button
                      type="button"
                      disabled={flippingNote || enrichingNote}
                      onClick={() => void handleFlipLinerNote()}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium text-stone-600 dark:text-zinc-300 hover:text-stone-900 dark:hover:text-zinc-100 bg-stone-100/80 dark:bg-zinc-800/80 hover:bg-stone-200/70 dark:hover:bg-zinc-700/80 transition-colors cursor-pointer disabled:opacity-50"
                    >
                      {flippingNote ? (
                        <Loader2 className="size-3.5 animate-spin" />
                      ) : (
                        <RefreshCw className="size-3.5" />
                      )}
                      <span>{t('home.linerNextBtn')}</span>
                    </button>
                  </div>

                  <h3 className="text-base sm:text-[17px] font-semibold text-stone-900 dark:text-zinc-100 leading-snug">
                    {linerNote.headline}
                  </h3>

                  <p className="text-[13px] leading-relaxed text-stone-600 dark:text-zinc-300">
                    {linerNote.story}
                  </p>

                  {linerNote.funFact && (
                    <div className="pl-3 border-l-2 border-stone-300 dark:border-zinc-700 text-xs text-stone-500 dark:text-zinc-400 leading-relaxed flex items-center justify-between gap-3 flex-wrap">
                      <span>
                        <strong className="font-medium text-stone-700 dark:text-zinc-300 mr-1.5">
                          {t('home.linerFunFactLabel')}:
                        </strong>
                        {linerNote.funFact}
                      </span>
                      {!linerNote.aiAvailable && (
                        <button
                          type="button"
                          onClick={() => onNavigate('settings')}
                          className="text-xs font-medium text-slate-700 dark:text-zinc-200 underline underline-offset-2 hover:text-[#b9481d] dark:hover:text-[#ee8358] cursor-pointer shrink-0"
                        >
                          {t('home.linerSetupAiLink')}
                        </button>
                      )}
                    </div>
                  )}

                  {/* Footer Track Metadata */}
                  <div className="pt-2 flex items-center justify-between gap-3 flex-wrap border-t border-stone-100 dark:border-zinc-800/80 text-xs">
                    <div className="flex items-center gap-2 flex-wrap text-stone-500 dark:text-zinc-400 min-w-0">
                      <span className="font-medium text-stone-800 dark:text-zinc-200 truncate">
                        {linerNote.track.title}
                      </span>
                      <span>·</span>
                      <span className="truncate">{linerNote.track.artists.join(' / ')}</span>
                      {linerNote.track.album && (
                        <>
                          <span>·</span>
                          <span className="truncate">{linerNote.track.album}</span>
                        </>
                      )}
                      {linerNote.track.releaseYear && (
                        <span className="font-mono text-[11px] px-1.5 py-0.5 rounded bg-stone-100 dark:bg-zinc-800 text-stone-600 dark:text-zinc-300">
                          {linerNote.track.releaseYear}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-2.5 shrink-0">
                      {toSafeHttpUrl(linerNote.sourceUrl) && linerNote.sourceName && (
                        <a
                          href={toSafeHttpUrl(linerNote.sourceUrl)}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-[11px] text-stone-400 dark:text-zinc-500 hover:text-stone-700 dark:hover:text-zinc-300 transition-colors"
                        >
                          <span>
                            {t('home.linerSourcePrefix')}: {linerNote.sourceName}
                          </span>
                          <ExternalLink className="size-3" />
                        </a>
                      )}
                      {linerNote.track.artistTrackCount >= 2 && (
                        <span className="text-[11px] text-stone-400 dark:text-zinc-500 hidden md:inline">
                          {t('home.linerArtistCount', {
                            count: linerNote.track.artistTrackCount,
                          })}
                        </span>
                      )}
                      {renderSavedStack(linerNote.track.platforms)}
                    </div>
                  </div>
                </div>
              </div>
            </section>
          )}

          {/* 3.5 Two-Column Playful Editorial Row: Daily Lyric Bookmark + Daily Intro Quiz */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-stretch">
            <DailyLyricCard
              lyricQuote={lyricQuote}
              loading={loadingLyric}
              dateKey={home.dateKey}
              activeTrackKey={playerTrack?.key ?? null}
              loadingTrackKey={loadingPreviewKey}
              isPlaying={isPlaying}
              onPlayTrack={(tr) => void handlePlayTrack(tr)}
              onNextSong={() => void handleNextLyricSong()}
              onNotify={notify}
            />

            {home.introQuiz ? (
              <DailyIntroQuizCard
                currentUserId={currentUserId}
                initialQuiz={home.introQuiz}
                onNotify={notify}
              />
            ) : null}
          </div>

          {/* 4. Two-Column Today's Music Pulse */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-stretch">
            {/* Left: Today's Overlaps / Daily Mix / Smart Discovery */}
            <section className="rounded-2xl border border-stone-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-900/90 flex flex-col overflow-hidden shadow-2xs">
              <div className="px-5 py-4 border-b border-stone-100 dark:border-zinc-800/80 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <Disc3 className="size-4 text-stone-500 dark:text-zinc-400 shrink-0" />
                    <h3 className="text-[14px] font-semibold text-stone-900 dark:text-zinc-100 truncate">
                      {home.todayPulse.mode === 'daily_mix_overlap'
                        ? t('home.todayPulseOverlapTitle')
                        : home.todayPulse.mode === 'daily_mix'
                          ? t('home.todayPulseMixTitle')
                          : t('home.todayPulseDiscoveryTitle')}
                    </h3>
                  </div>
                  {home.todayPulse.mode !== 'empty' && (
                    <p className="text-xs text-stone-500 dark:text-zinc-400 mt-0.5">
                      {home.todayPulse.mode === 'daily_mix_overlap'
                        ? t('home.todayPulseOverlapSummary', {
                            count: home.todayPulse.overlapCount,
                          })
                        : t('home.todayPulseTotalSummary', {
                            count: home.todayPulse.totalCount,
                          })}
                      {home.todayPulse.dateKey ? ` · ${home.todayPulse.dateKey}` : ''}
                    </p>
                  )}
                </div>

                <Button
                  variant="ghost"
                  size="xs"
                  onClick={() =>
                    onNavigate('daily-discovery', {
                      dailyDiscoverySubTab: 'today',
                      dailyDiscoveryTodayView:
                        home.todayPulse.mode === 'daily_discovery' ? 'ai' : 'official',
                    })
                  }
                >
                  {t('dashboard.viewAll')}
                  <ArrowRight className="size-3" />
                </Button>
              </div>

              {home.todayPulse.tracks.length === 0 ? (
                <div className="flex-1 px-5 py-10 flex flex-col items-center justify-center text-center gap-2.5">
                  <p className="text-sm font-medium text-stone-800 dark:text-zinc-200">
                    {t('home.todayPulseEmptyTitle')}
                  </p>
                  <p className="text-xs text-stone-500 dark:text-zinc-400 max-w-xs leading-relaxed">
                    {t('home.todayPulseEmptyDesc')}
                  </p>
                  <div className="flex items-center gap-2 pt-1 flex-wrap justify-center">
                    <Button
                      variant="primary"
                      size="xs"
                      onClick={() =>
                        onNavigate('daily-discovery', {
                          dailyDiscoverySubTab: 'today',
                          dailyDiscoveryTodayView: 'official',
                        })
                      }
                    >
                      {t('home.todayPulseGoMix')}
                    </Button>
                    <Button
                      variant="secondary"
                      size="xs"
                      onClick={() =>
                        onNavigate('daily-discovery', {
                          dailyDiscoverySubTab: 'today',
                          dailyDiscoveryTodayView: 'ai',
                        })
                      }
                    >
                      {t('home.todayPulseGoDiscovery')}
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="divide-y divide-stone-100 dark:divide-zinc-800/80 flex-1">
                  {home.todayPulse.tracks.map((tr) => {
                    const active = playerTrack?.key === tr.key;
                    const busy = loadingPreviewKey === tr.key;
                    const playingNow = active && isPlaying;
                    return (
                      <div
                        key={tr.key}
                        className={cn(
                          'group/vinyl px-5 py-3 flex items-center gap-3 transition-colors',
                          active
                            ? 'bg-[#d85a2b]/[0.035] dark:bg-[#e26d3f]/[0.05]'
                            : 'hover:bg-stone-50/80 dark:hover:bg-zinc-800/40',
                        )}
                      >
                        <button
                          type="button"
                          onClick={() =>
                            void handlePlayTrack({
                              key: tr.key,
                              title: tr.title,
                              artists: tr.artists,
                              album: tr.album,
                              coverUrl: tr.coverUrl,
                              previewUrl: tr.previewUrl,
                              isrc: tr.isrc,
                            })
                          }
                          aria-label={playingNow ? t('library.pause') : t('library.play')}
                          className="relative shrink-0 rounded-md cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d85a2b]/50"
                        >
                          <DashboardVinylSleeve
                            size="row"
                            src={tr.coverUrl}
                            alt={tr.title}
                            seed={`${tr.title}:${tr.artists[0] ?? ''}`}
                            active={active}
                            isPlaying={playingNow}
                            busy={busy}
                          />
                        </button>

                        <div className="min-w-0 flex-1">
                          <div
                            className={cn(
                              'text-[13.5px] font-medium truncate',
                              playingNow
                                ? 'text-[#b9481d] dark:text-[#ee8358]'
                                : 'text-stone-900 dark:text-zinc-100',
                            )}
                          >
                            {tr.title}
                          </div>
                          <div className="text-xs text-stone-500 dark:text-zinc-400 truncate mt-0.5">
                            {tr.artists.join(' / ')}
                            {tr.badgeText && !tr.ranks?.length ? ` · ${tr.badgeText}` : ''}
                          </div>
                        </div>

                        {tr.ranks && tr.ranks.length > 0 && (
                          <div className="flex items-center gap-1 shrink-0">
                            {tr.ranks.map((rk) => (
                              <span
                                key={`${rk.platform}:${rk.rank}`}
                                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-stone-100 dark:bg-zinc-800 text-[11px] font-mono text-stone-700 dark:text-zinc-300"
                              >
                                <PlatformLogo platform={rk.platform} className="size-3" />
                                #{rk.rank}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Right: Library Time Capsule (Random 4 Tracks Blind Box, height-matched to left card) */}
            <section className="rounded-2xl border border-stone-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-900/90 flex flex-col overflow-hidden shadow-2xs">
              <div className="px-5 py-4 border-b border-stone-100 dark:border-zinc-800/80 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <Dices className="size-4 text-stone-500 dark:text-zinc-400 shrink-0" />
                    <h3 className="text-[14px] font-semibold text-stone-900 dark:text-zinc-100 truncate">
                      {t('home.capsuleTitle')}
                    </h3>
                  </div>
                  <p className="text-xs text-stone-500 dark:text-zinc-400 mt-0.5">
                    {t('home.capsuleSubtitle')}
                  </p>
                </div>

                <Button
                  variant="secondary"
                  size="xs"
                  loading={shuffling}
                  onClick={() => void handleShuffleCapsule()}
                >
                  {!shuffling && <Dices className="size-3.5" />}
                  {t('home.capsuleShuffleBtn')}
                </Button>
              </div>

              {home.timeCapsule.length === 0 ? (
                <div className="flex-1 px-5 py-10 flex items-center justify-center text-xs text-stone-500 dark:text-zinc-400">
                  {t('home.capsuleEmpty')}
                </div>
              ) : (
                <div className="divide-y divide-stone-100 dark:divide-zinc-800/80 flex-1">
                  {home.timeCapsule.map((item) => {
                    const active = playerTrack?.key === item.key;
                    const busy = loadingPreviewKey === item.key;
                    const playingNow = active && isPlaying;
                    return (
                      <div
                        key={item.key}
                        className={cn(
                          'group/vinyl px-5 py-3 flex items-center gap-3 transition-colors',
                          active
                            ? 'bg-[#d85a2b]/[0.035] dark:bg-[#e26d3f]/[0.05]'
                            : 'hover:bg-stone-50/80 dark:hover:bg-zinc-800/40',
                        )}
                      >
                        <button
                          type="button"
                          onClick={() =>
                            void handlePlayTrack({
                              key: item.key,
                              title: item.title,
                              artists: item.artists,
                              album: item.album,
                              coverUrl: item.coverUrl,
                              previewUrl: item.previewUrl,
                              isrc: item.isrc,
                            })
                          }
                          aria-label={playingNow ? t('library.pause') : t('library.play')}
                          className="relative shrink-0 rounded-md cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d85a2b]/50"
                        >
                          <DashboardVinylSleeve
                            size="row"
                            src={item.coverUrl}
                            alt={item.title}
                            seed={`${item.title}:${item.artists[0] ?? ''}`}
                            active={active}
                            isPlaying={playingNow}
                            busy={busy}
                          />
                        </button>

                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className={cn(
                                'text-[13.5px] font-medium truncate',
                                playingNow
                                  ? 'text-[#b9481d] dark:text-[#ee8358]'
                                  : 'text-stone-900 dark:text-zinc-100',
                              )}
                            >
                              {item.title}
                            </span>
                            <span className="shrink-0 text-[10.5px] font-medium px-1.5 py-0.5 rounded bg-stone-100 dark:bg-zinc-800 text-stone-600 dark:text-zinc-300">
                              {getCapsuleTagLabel(item, t)}
                            </span>
                          </div>
                          <div className="text-xs text-stone-500 dark:text-zinc-400 truncate mt-0.5">
                            {[item.artists.join(' / '), item.album].filter(Boolean).join(' · ')}
                          </div>
                        </div>

                        {renderSavedStack(item.platforms)}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>

          {/* 5. Minimal Monochrome Utility Strip (Zero Rainbow Pastel Boxes, Aligned 3-Line Rhythm) */}
          <section className="rounded-2xl border border-stone-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-900/90 overflow-hidden shadow-2xs">
            <div className="grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-stone-100 dark:divide-zinc-800">
              {/* Music Inbox */}
              <button
                type="button"
                onClick={() => onNavigate('transfer')}
                className="px-5 py-4 text-left flex items-start justify-between gap-3 hover:bg-stone-50/70 dark:hover:bg-zinc-800/40 transition-colors cursor-pointer group"
              >
                <div className="min-w-0 space-y-1">
                  <div className="text-[11px] font-mono uppercase tracking-wider text-stone-400 dark:text-zinc-500 leading-none">
                    {t('home.utilityInboxTitle')}
                  </div>
                  <div className="text-[13.5px] font-medium text-stone-900 dark:text-zinc-100 truncate">
                    {home.lightStatus.pendingInboxItems > 0
                      ? t('home.utilityInboxCount', {
                          count: home.lightStatus.pendingInboxItems,
                        })
                      : t('home.utilityInboxEmpty')}
                  </div>
                  <div className="text-xs text-stone-500 dark:text-zinc-400 truncate">
                    {home.lightStatus.latestInboxTitle || t('home.utilityInboxEmptyHint')}
                  </div>
                </div>
                <ArrowRight className="size-4 self-center text-stone-300 dark:text-zinc-600 group-hover:text-stone-600 dark:group-hover:text-zinc-300 group-hover:translate-x-0.5 transition-all shrink-0" />
              </button>

              {/* Release Radar & Health */}
              <button
                type="button"
                onClick={() =>
                  home.lightStatus.openDeadTracks > 0
                    ? onNavigate('dead-tracks')
                    : onNavigate('daily-discovery', { dailyDiscoverySubTab: 'radar' })
                }
                className="px-5 py-4 text-left flex items-start justify-between gap-3 hover:bg-stone-50/70 dark:hover:bg-zinc-800/40 transition-colors cursor-pointer group"
              >
                <div className="min-w-0 space-y-1">
                  <div className="text-[11px] font-mono uppercase tracking-wider text-stone-400 dark:text-zinc-500 leading-none">
                    {t('home.utilityRadarTitle')}
                  </div>
                  <div className="text-[13.5px] font-medium text-stone-900 dark:text-zinc-100 truncate">
                    {home.lightStatus.openDeadTracks > 0
                      ? t('home.utilityDeadAlert', {
                          count: home.lightStatus.openDeadTracks,
                        })
                      : home.lightStatus.latestRadarTracks > 0
                        ? t('home.utilityRadarNew', {
                            count: home.lightStatus.latestRadarTracks,
                          })
                        : t('home.utilityLibraryHealthy')}
                  </div>
                  <div className="text-xs text-stone-500 dark:text-zinc-400 truncate font-mono">
                    {home.lightStatus.latestRadarDate || t('home.utilityLibraryHealthyHint')}
                  </div>
                </div>
                <ArrowRight className="size-4 self-center text-stone-300 dark:text-zinc-600 group-hover:text-stone-600 dark:group-hover:text-zinc-300 group-hover:translate-x-0.5 transition-all shrink-0" />
              </button>

              {/* Background Automation Quiet Summary */}
              <button
                type="button"
                onClick={() => onNavigate('rules', { rulesSubTab: 'standard' })}
                className="px-5 py-4 text-left flex items-start justify-between gap-3 hover:bg-stone-50/70 dark:hover:bg-zinc-800/40 transition-colors cursor-pointer group"
              >
                <div className="min-w-0 space-y-1">
                  <div className="text-[11px] font-mono uppercase tracking-wider text-stone-400 dark:text-zinc-500 leading-none">
                    {t('home.utilityScheduleTitle')}
                  </div>
                  <div className="text-[13.5px] font-medium text-stone-900 dark:text-zinc-100 truncate">
                    {scheduleSummaryParts.length > 0
                      ? t('home.utilityScheduleActiveCount', {
                          count: scheduleSummaryParts.length,
                        })
                      : t('home.utilityScheduleIdle')}
                  </div>
                  <div className="text-xs text-stone-500 dark:text-zinc-400 truncate">
                    {scheduleSummaryParts.length > 0
                      ? scheduleSummaryParts.join(' · ')
                      : t('home.utilityScheduleIdleHint')}
                  </div>
                </div>
                <ArrowRight className="size-4 self-center text-stone-300 dark:text-zinc-600 group-hover:text-stone-600 dark:group-hover:text-zinc-300 group-hover:translate-x-0.5 transition-all shrink-0" />
              </button>
            </div>
          </section>
        </>
      )}

      {/* Hidden Persistent Audio Element */}
      <audio
        ref={audioRef}
        preload="auto"
        playsInline
        className="hidden"
        onLoadedMetadata={() => {
          const audio = audioRef.current;
          if (audio && Number.isFinite(audio.duration) && audio.duration > 0) {
            setAudioDurationMs(Math.round(audio.duration * 1000));
          }
        }}
        onTimeUpdate={() => {
          const audio = audioRef.current;
          if (audio && scrubTimeRef.current === null) {
            const nextSecMs = Math.floor(audio.currentTime) * 1000;
            setAudioTimeMs((prev) => (Math.floor(prev / 1000) * 1000 === nextSecMs ? prev : nextSecMs));
          }
        }}
        onEnded={() => {
          setIsPlaying(false);
          setAudioTimeMs(0);
        }}
        onError={() => {
          setIsPlaying(false);
          notify(t('common.browserBlockedOrFailed'), true);
        }}
      />

      {/* Portaled Bottom 30s Audio Preview Mini-Player */}
      {playerTrack &&
        createPortal(
          <div className="fixed bottom-4 left-4 right-4 lg:left-[268px] z-40 pointer-events-none flex justify-center">
            <div className="pointer-events-auto w-full max-w-4xl bg-white/95 dark:bg-zinc-900/95 backdrop-blur-md border border-slate-200 dark:border-zinc-700 rounded-2xl shadow-xl px-3.5 py-2.5 flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-4 animate-ts-player">
              <div
                key={playerTrack.key}
                className="flex items-center gap-3 min-w-0 sm:w-64 shrink-0 animate-ts-page"
              >
                <DashboardVinylSleeve
                  size="player"
                  src={playerTrack.coverUrl}
                  alt={playerTrack.title}
                  seed={`${playerTrack.title}:${playerTrack.artists[0] ?? ''}`}
                  active
                  isPlaying={isPlaying}
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="text-xs font-semibold text-slate-900 dark:text-zinc-100 truncate">
                      {playerTrack.title}
                    </span>
                    {playerSource && (
                      <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded bg-slate-100 dark:bg-zinc-800 text-slate-500 dark:text-zinc-400 shrink-0">
                        {playerSource === 'CACHE' ? t('library.cache') : playerSource} ·{' '}
                        {t('library.previewClipTag')}
                      </span>
                    )}
                  </div>
                  <p className="text-[11.5px] text-slate-500 dark:text-zinc-400 truncate">
                    {playerTrack.artists.join(' / ') || t('common.unknownArtist')}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-3 flex-1 min-w-0">
                <Button
                  variant="primary"
                  size="sm"
                  iconOnly
                  onClick={() => void togglePlayerPlayPause()}
                  aria-label={isPlaying ? t('library.pause') : t('library.play')}
                  className="rounded-full"
                >
                  {isPlaying ? (
                    <Pause className="size-4" />
                  ) : (
                    <Play className="size-4 translate-x-[1px]" />
                  )}
                </Button>

                <div className="flex items-center gap-2.5 flex-1 min-w-0">
                  <span className="text-[11px] font-mono text-slate-500 dark:text-zinc-400 tabular-nums w-9 text-right shrink-0">
                    {formatMiniTime(displayedAudioTimeMs)}
                  </span>

                  <div
                    ref={progressBarRef}
                    role="slider"
                    tabIndex={0}
                    aria-label={t('library.previewProgress')}
                    aria-valuemin={0}
                    aria-valuemax={audioDurationMs}
                    aria-valuenow={displayedAudioTimeMs}
                    onPointerDown={(e) => {
                      e.preventDefault();
                      e.currentTarget.setPointerCapture(e.pointerId);
                      const nextMs = computeScrubMsFromClientX(e.clientX);
                      scrubTimeRef.current = nextMs;
                      setScrubTimeMs(nextMs);
                    }}
                    onPointerMove={(e) => {
                      if (scrubTimeRef.current === null) return;
                      const nextMs = computeScrubMsFromClientX(e.clientX);
                      scrubTimeRef.current = nextMs;
                      setScrubTimeMs(nextMs);
                    }}
                    onPointerUp={(e) => {
                      if (scrubTimeRef.current === null) return;
                      const finalMs = computeScrubMsFromClientX(e.clientX);
                      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                        e.currentTarget.releasePointerCapture(e.pointerId);
                      }
                      scrubTimeRef.current = null;
                      setScrubTimeMs(null);
                      seekAudioMs(finalMs);
                    }}
                    onPointerCancel={(e) => {
                      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                        e.currentTarget.releasePointerCapture(e.pointerId);
                      }
                      scrubTimeRef.current = null;
                      setScrubTimeMs(null);
                    }}
                    className="relative py-2.5 flex-1 flex items-center cursor-pointer touch-none select-none group/bar focus-visible:outline-none"
                  >
                    <div className="relative h-1.5 group-hover/bar:h-2 w-full rounded-full bg-slate-200 dark:bg-zinc-800 transition-[height] duration-150">
                      <div
                        className="h-full rounded-full bg-stone-900 dark:bg-[#d85a2b]"
                        style={{ width: `${progressPct}%` }}
                      />
                      <span
                        className={cn(
                          'pointer-events-none absolute top-1/2 -translate-y-1/2 -translate-x-1/2 size-3.5 rounded-full bg-stone-900 dark:bg-[#e26d3f] ring-2 ring-white dark:ring-zinc-900 shadow-sm transition-transform duration-100',
                          scrubTimeMs !== null
                            ? 'scale-115 opacity-100'
                            : 'scale-0 opacity-0 group-hover/bar:scale-100 group-hover/bar:opacity-100',
                        )}
                        style={{ left: `${progressPct}%` }}
                      />
                    </div>
                  </div>

                  <span className="text-[11px] font-mono text-slate-500 dark:text-zinc-400 tabular-nums w-9 shrink-0">
                    {formatMiniTime(audioDurationMs)}
                  </span>
                </div>
              </div>

              <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0">
                <div className="flex items-center gap-1.5 pr-1 sm:border-r sm:border-slate-200/80 dark:sm:border-zinc-800 sm:pr-2.5">
                  <Button
                    variant="ghost"
                    size="xs"
                    iconOnly
                    onClick={toggleMute}
                    aria-label={effectiveVolume === 0 ? t('library.unmute') : t('library.mute')}
                  >
                    {effectiveVolume === 0 ? (
                      <VolumeX className="size-4 text-slate-400 dark:text-zinc-500" />
                    ) : effectiveVolume <= 0.5 ? (
                      <Volume1 className="size-4" />
                    ) : (
                      <Volume2 className="size-4" />
                    )}
                  </Button>
                  <div
                    ref={volumeBarRef}
                    role="slider"
                    tabIndex={0}
                    aria-label={t('library.volume')}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={volumePct}
                    onPointerDown={(e) => {
                      e.preventDefault();
                      e.currentTarget.setPointerCapture(e.pointerId);
                      draggingVolumeRef.current = true;
                      setDraggingVolume(true);
                      applyVolumeLevel(computeVolumeFromClientX(e.clientX));
                    }}
                    onPointerMove={(e) => {
                      if (!draggingVolumeRef.current) return;
                      applyVolumeLevel(computeVolumeFromClientX(e.clientX));
                    }}
                    onPointerUp={(e) => {
                      if (!draggingVolumeRef.current) return;
                      applyVolumeLevel(computeVolumeFromClientX(e.clientX));
                      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                        e.currentTarget.releasePointerCapture(e.pointerId);
                      }
                      draggingVolumeRef.current = false;
                      setDraggingVolume(false);
                    }}
                    className="relative py-2 w-16 flex items-center cursor-pointer touch-none select-none group/vol"
                  >
                    <div className="relative h-1.5 w-full rounded-full bg-slate-200 dark:bg-zinc-800">
                      <div
                        className="h-full rounded-full bg-slate-600 dark:bg-zinc-300"
                        style={{ width: `${volumePct}%` }}
                      />
                      <span
                        className={cn(
                          'pointer-events-none absolute top-1/2 -translate-y-1/2 -translate-x-1/2 size-3 rounded-full bg-slate-700 dark:bg-zinc-200 ring-2 ring-white dark:ring-zinc-900 shadow-xs transition-opacity',
                          draggingVolume ? 'opacity-100' : 'opacity-0 group-hover/vol:opacity-100',
                        )}
                        style={{ left: `${volumePct}%` }}
                      />
                    </div>
                  </div>
                </div>

                <Button
                  variant="ghost"
                  size="xs"
                  iconOnly
                  onClick={stopAudio}
                  aria-label={t('common.close')}
                >
                  <X className="size-4" />
                </Button>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
