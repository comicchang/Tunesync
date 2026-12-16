import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type MouseEvent } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  Archive,
  ArchiveRestore,
  BarChart3,
  CheckSquare,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Disc3,
  FileText,
  Headphones,
  Layers,
  LayoutGrid,
  List,
  ListPlus,
  Loader2,
  Music2,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Sparkles,
  Square,
  Star,
  Tag,
  User,
  Video,
  Volume1,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type {
  CanonicalTrack,
  DurationBucket,
  LibraryAlbumSummaryDto,
  LibraryArtistSummaryDto,
  LibraryCoverageFilter,
  LibraryFiltersDto,
  LibraryOrganizeAction,
  LibraryTrackDto,
  LibraryTrackVariantDto,
  LyricsSource,
  Platform,
  PlatformAccountDto,
  SyncRuleDto,
  TrackDecade,
  TrackLanguage,
  TrackLyricsDto,
  TrackVersionType,
} from '@tunesync/shared';
import { api } from '../api';
import { localizeDeadDetail, useI18n } from '../lib/i18n';
import { getPlatformLabel, PlatformBadge, VersionBadge, formatDuration } from '../components/Badges';
import { LibraryShelfEmblem, SearchEmptyEmblem } from '../components/EmptyIllustrations';
import { LibraryAlbumsGrid, LibraryArtistsGrid } from '../components/LibraryGroupViews';
import { LyricsSheetModal } from '../components/LyricsSheetModal';
import {
  LibraryAddToPlaylistModal,
  LibraryAutoTagModal,
  LibraryTagModal,
} from '../components/LibraryOrganizeModals';
const SmartPlaylistsPanel = lazy(() =>
  import('../components/SmartPlaylistsPanel').then((m) => ({ default: m.SmartPlaylistsPanel })),
);
const ScrobbleInsightsPanel = lazy(() =>
  import('../components/ScrobbleInsightsPanel').then((m) => ({ default: m.ScrobbleInsightsPanel })),
);
const VideoLibraryPage = lazy(() =>
  import('./VideoLibraryPage').then((m) => ({ default: m.VideoLibraryPage })),
);
const InsightsPage = lazy(() =>
  import('./InsightsPage').then((m) => ({ default: m.InsightsPage })),
);
import { PlatformLogo } from '../components/PlatformLogos';
import {
  VinylCheckButton,
  VinylSleeveThumb,
  getVinylLabelBackground,
} from '../components/TactileRecordPrimitives';
import { TrackOpenLinks } from '../components/TrackOpenLinks';
import {
  AudioEqualizer,
  Button,
  Card,
  EmptyState,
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
} from '../components/ui';

type ViewMode = 'grid' | 'list';
export type LibrarySubTab = 'browse' | 'videos' | 'smart' | 'stats' | 'scrobble';
type LibraryDimension = 'tracks' | 'artists' | 'albums';
type SortMode = 'recent' | 'title' | 'artist' | 'duration' | 'starred' | 'platforms';
type GroupSortMode = 'tracks' | 'name' | 'platforms' | 'recent';
type PreviewSource = 'CACHE' | 'DEEZER' | 'ITUNES';

const PAGE_SIZE_GRID = 30;
const PAGE_SIZE_LIST = 30;
const LIBRARY_VIEW_MODE_STORAGE_KEY = 'tunesync:library:viewMode';
const LIBRARY_DIMENSION_STORAGE_KEY = 'tunesync:library:dimension';
const LIBRARY_VOLUME_STORAGE_KEY = 'tunesync:library:volume';
const LIBRARY_MUTED_STORAGE_KEY = 'tunesync:library:muted';

function readStoredVolume(): number {
  try {
    if (typeof window !== 'undefined') {
      const raw = window.localStorage.getItem(LIBRARY_VOLUME_STORAGE_KEY);
      if (raw !== null) {
        const parsed = Number.parseFloat(raw);
        if (Number.isFinite(parsed) && parsed >= 0 && parsed <= 1) {
          return parsed;
        }
      }
    }
  } catch {
    // Ignore storage access errors
  }
  return 1;
}

function readStoredMuted(): boolean {
  try {
    if (typeof window !== 'undefined') {
      return window.localStorage.getItem(LIBRARY_MUTED_STORAGE_KEY) === '1';
    }
  } catch {
    // Ignore storage access errors
  }
  return false;
}
// 1-sample silent PCM WAV (44 bytes) used synchronously inside click handlers
// to unlock the persistent <audio> element before async preview resolution.
const SILENT_AUDIO_DATA_URI =
  'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';

function isDzcdnPreviewUrl(url: string): boolean {
  return /dzcdn\.net|[?&]hdnea=/i.test(url);
}

function canProxyPreviewUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return (
      host === 'audio-ssl.itunes.apple.com' ||
      host === 'p.scdn.co' ||
      host === 'preview.qobuz.com' ||
      host.endsWith('.itunes.apple.com') ||
      host.endsWith('.mzstatic.com') ||
      host.endsWith('.dzcdn.net') ||
      host.endsWith('.qobuz.com')
    );
  } catch {
    return false;
  }
}

function readStoredViewMode(): ViewMode {
  try {
    if (typeof window !== 'undefined') {
      const stored = window.localStorage.getItem(LIBRARY_VIEW_MODE_STORAGE_KEY);
      if (stored === 'grid' || stored === 'list') {
        return stored;
      }
    }
  } catch {
    // Ignore storage access errors
  }
  return 'grid';
}

function readStoredDimension(): LibraryDimension {
  try {
    if (typeof window !== 'undefined') {
      const stored = window.localStorage.getItem(LIBRARY_DIMENSION_STORAGE_KEY);
      if (stored === 'tracks' || stored === 'artists' || stored === 'albums') {
        return stored;
      }
    }
  } catch {
    // Ignore storage access errors
  }
  return 'tracks';
}

function toCanonicalTrack(track: LibraryTrackDto | LibraryTrackVariantDto): CanonicalTrack {
  return {
    platform: track.platform,
    trackId: track.trackId,
    title: track.title,
    artists: track.artists,
    album: track.album,
    releaseDate: 'releaseDate' in track ? track.releaseDate : undefined,
    durationMs: track.durationMs,
    isrc: track.isrc,
    previewUrl: track.previewUrl,
    coverUrl: track.coverUrl,
    externalUrl: track.externalUrl,
    versionType: track.versionType,
  };
}

function variantToTrackDto(
  parent: LibraryTrackDto,
  variant: LibraryTrackVariantDto,
): LibraryTrackDto {
  return {
    ...parent,
    cacheKey: variant.cacheKey,
    platform: variant.platform,
    trackId: variant.trackId,
    title: variant.title,
    artists: variant.artists.length > 0 ? variant.artists : parent.artists,
    album: variant.album ?? parent.album,
    durationMs: variant.durationMs,
    isrc: variant.isrc ?? parent.isrc,
    previewUrl: variant.previewUrl,
    coverUrl: variant.coverUrl ?? parent.coverUrl,
    externalUrl: variant.externalUrl,
    versionType: variant.versionType,
    isDead: variant.isDead,
    deadReason: variant.deadReason,
    mappedPlatforms: variant.mappedPlatforms,
    otherVersions: [],
  };
}

function formatLrcTime(ms: number): string {
  const safeMs = Math.max(0, Math.floor(ms));
  const totalSec = Math.floor(safeMs / 1000);
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function buildPageNumbers(current: number, totalPages: number): Array<number | 'ellipsis'> {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, i) => i + 1);
  }
  const pages: Array<number | 'ellipsis'> = [1];
  const left = Math.max(2, current - 1);
  const right = Math.min(totalPages - 1, current + 1);
  if (left > 2) pages.push('ellipsis');
  for (let p = left; p <= right; p++) {
    pages.push(p);
  }
  if (right < totalPages - 1) pages.push('ellipsis');
  pages.push(totalPages);
  return pages;
}

function CoverArt({
  src,
  alt,
  className,
  iconClassName,
}: {
  src?: string | null;
  alt: string;
  className?: string;
  iconClassName?: string;
}) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const showImage = Boolean(src && src !== failedSrc);

  return (
    <div
      className={cn(
        'relative overflow-hidden bg-slate-100 dark:bg-zinc-800/90 flex items-center justify-center shrink-0',
        className,
      )}
    >
      {showImage ? (
        <img
          src={src!}
          alt={alt}
          loading="lazy"
          decoding="async"
          onError={() => setFailedSrc(src ?? null)}
          className="size-full object-cover"
        />
      ) : (
        <div className="size-full flex items-center justify-center bg-gradient-to-br from-slate-100 to-slate-200/80 dark:from-zinc-800 dark:to-zinc-900 text-slate-400 dark:text-zinc-500">
          <Music2 className={cn('size-8', iconClassName)} aria-hidden="true" />
        </div>
      )}
    </div>
  );
}

function SyncedPlatformStack({
  platforms,
  maxVisible,
  getPlatformName,
  tooltip,
}: {
  platforms: Platform[];
  maxVisible: number;
  getPlatformName: (p: Platform) => string;
  tooltip: string;
}) {
  if (platforms.length === 0) return null;
  const visible = platforms.slice(0, maxVisible);
  const overflow = platforms.length - visible.length;

  return (
    <div
      className="inline-flex items-center -space-x-1.5 shrink-0"
      title={tooltip}
      aria-label={tooltip}
    >
      {visible.map((mp) => (
        <span
          key={mp}
          title={getPlatformName(mp)}
          className="inline-flex items-center justify-center size-5 rounded-full bg-white dark:bg-zinc-900 ring-2 ring-white dark:ring-zinc-900 border border-slate-200/90 dark:border-zinc-700/90 shadow-2xs"
        >
          <PlatformLogo platform={mp} className="size-3.5" />
        </span>
      ))}
      {overflow > 0 && (
        <span className="inline-flex items-center justify-center h-5 min-w-5 px-1 rounded-full bg-slate-100 dark:bg-zinc-800 ring-2 ring-white dark:ring-zinc-900 border border-slate-200/90 dark:border-zinc-700 text-[10px] font-mono font-medium text-slate-600 dark:text-zinc-300">
          +{overflow}
        </span>
      )}
    </div>
  );
}

export function LibraryPage({
  accounts = [],
  rules = [],
  onNotify,
  onRefresh,
  onNavigateAccounts,
  onExtractChapters,
  initialTab,
  initialTabNonce,
}: {
  accounts?: PlatformAccountDto[];
  rules?: SyncRuleDto[];
  onNotify: (msg: string, isError?: boolean) => void;
  onRefresh?: () => Promise<void>;
  onNavigateAccounts?: () => void;
  onExtractChapters?: (videoUrl: string) => void;
  initialTab?: LibrarySubTab;
  initialTabNonce?: number;
}) {
  const { t, isEn } = useI18n();

  const [section, setSection] = useState<LibrarySubTab>(() => initialTab ?? 'browse');

  useEffect(() => {
    if (initialTab) {
      setSection(initialTab);
    }
  }, [initialTab, initialTabNonce]);
  const [viewMode, setViewMode] = useState<ViewMode>(readStoredViewMode);
  const [filtersMeta, setFiltersMeta] = useState<LibraryFiltersDto | null>(null);

  const handleViewModeChange = useCallback((next: ViewMode) => {
    setViewMode(next);
    try {
      window.localStorage.setItem(LIBRARY_VIEW_MODE_STORAGE_KEY, next);
    } catch {
      // Ignore storage write errors
    }
    if (PAGE_SIZE_GRID !== PAGE_SIZE_LIST) {
      setPage(1);
    }
  }, []);

  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === LIBRARY_VIEW_MODE_STORAGE_KEY) {
        if (event.newValue === 'grid' || event.newValue === 'list') {
          setViewMode(event.newValue);
        }
      } else if (event.key === LIBRARY_DIMENSION_STORAGE_KEY) {
        if (
          event.newValue === 'tracks' ||
          event.newValue === 'artists' ||
          event.newValue === 'albums'
        ) {
          setDimension(event.newValue);
        }
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  // Query state
  const [dimension, setDimension] = useState<LibraryDimension>(readStoredDimension);
  const [expandedAlbum, setExpandedAlbum] = useState<LibraryAlbumSummaryDto | null>(null);
  const [expandedAlbumTracks, setExpandedAlbumTracks] = useState<LibraryTrackDto[]>([]);
  const [loadingExpandedAlbum, setLoadingExpandedAlbum] = useState(false);
  const expandedAlbumReqIdRef = useRef(0);
  const expandedAlbumCacheRef = useRef<Map<string, LibraryTrackDto[]>>(new Map());
  const [expandedArtist, setExpandedArtist] = useState<LibraryArtistSummaryDto | null>(null);
  const [expandedArtistTracks, setExpandedArtistTracks] = useState<LibraryTrackDto[]>([]);
  const [loadingExpandedArtist, setLoadingExpandedArtist] = useState(false);
  const expandedArtistReqIdRef = useRef(0);
  const expandedArtistCacheRef = useRef<Map<string, LibraryTrackDto[]>>(new Map());

  const setBoundedExpandedCache = useCallback(
    (cache: Map<string, LibraryTrackDto[]>, key: string, items: LibraryTrackDto[]) => {
      if (cache.has(key)) cache.delete(key);
      cache.set(key, items);
      while (cache.size > 30) {
        const oldestKey = cache.keys().next().value;
        if (oldestKey === undefined) break;
        cache.delete(oldestKey);
      }
    },
    [],
  );

  const handleDimensionChange = useCallback((next: LibraryDimension) => {
    setDimension(next);
    setPage(1);
    setExpandedAlbum(null);
    setExpandedArtist(null);
    if (next !== 'tracks') setSelectedKeys(new Set());
    try {
      window.localStorage.setItem(LIBRARY_DIMENSION_STORAGE_KEY, next);
    } catch {
      // Ignore storage write errors
    }
  }, []);
  const [searchInput, setSearchInput] = useState('');
  const [debouncedQ, setDebouncedQ] = useState('');
  const [searchLyrics, setSearchLyrics] = useState(false);
  const [platform, setPlatform] = useState<string>('');
  const [accountId, setAccountId] = useState<string>('');
  const [ruleId, setRuleId] = useState<string>('');
  const [versionType, setVersionType] = useState<string>('');
  const [tagFilter, setTagFilter] = useState<string>('');
  const [languageFilter, setLanguageFilter] = useState<TrackLanguage | ''>('');
  const [decadeFilter, setDecadeFilter] = useState<TrackDecade | ''>('');
  const [durationFilter, setDurationFilter] = useState<DurationBucket | ''>('');
  const [coverageFilter, setCoverageFilter] = useState<LibraryCoverageFilter>('all');
  const [artistDrilldown, setArtistDrilldown] = useState<string>('');
  const [albumDrilldown, setAlbumDrilldown] = useState<string>('');
  const [onlyDead, setOnlyDead] = useState(false);
  const [onlyStarred, setOnlyStarred] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const [showAdvancedFilters, setShowAdvancedFilters] = useState(false);
  const [sort, setSort] = useState<SortMode>('recent');
  const [groupSort, setGroupSort] = useState<GroupSortMode>('tracks');
  const [page, setPage] = useState(1);

  // Data state
  const [tracks, setTracks] = useState<LibraryTrackDto[]>([]);
  const [artistsList, setArtistsList] = useState<LibraryArtistSummaryDto[]>([]);
  const [albumsList, setAlbumsList] = useState<LibraryAlbumSummaryDto[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);

  // Batch organization workbench state
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(() => new Set());
  const lastClickedIdxRef = useRef<number | null>(null);
  const [tagModalTarget, setTagModalTarget] = useState<{
    keys: string[];
    initialTags?: string[];
  } | null>(null);
  const [addToPlaylistOpen, setAddToPlaylistOpen] = useState(false);
  const [autoTagModalOpen, setAutoTagModalOpen] = useState(false);
  const [organizing, setOrganizing] = useState(false);

  // Audio preview mini-player state
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const previewReqIdRef = useRef(0);
  const primingAudioRef = useRef(false);
  const playbackSessionRef = useRef<{
    reqId: number;
    track: LibraryTrackDto;
    rawUrl: string;
    source: PreviewSource;
    usedProxy: boolean;
    triedRefresh: boolean;
    triedSkipDeezer: boolean;
    handlingFailure: boolean;
  } | null>(null);
  const [playerTrack, setPlayerTrack] = useState<LibraryTrackDto | null>(null);
  const [playerSource, setPlayerSource] = useState<PreviewSource | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [audioTimeMs, setAudioTimeMs] = useState(0);
  const [audioDurationMs, setAudioDurationMs] = useState(30_000);
  const [scrubTimeMs, setScrubTimeMs] = useState<number | null>(null);
  const scrubTimeRef = useRef<number | null>(null);
  const progressBarRef = useRef<HTMLDivElement | null>(null);
  const progressFillRef = useRef<HTMLDivElement | null>(null);
  const progressThumbRef = useRef<HTMLSpanElement | null>(null);
  const progressTimeTextRef = useRef<HTMLSpanElement | null>(null);
  const volumeBarRef = useRef<HTMLDivElement | null>(null);
  const draggingVolumeRef = useRef(false);
  const [draggingVolume, setDraggingVolume] = useState(false);
  const [volume, setVolume] = useState<number>(readStoredVolume);
  const [isMuted, setIsMuted] = useState<boolean>(readStoredMuted);
  const volumeRef = useRef(volume);
  const isMutedRef = useRef(isMuted);
  volumeRef.current = volume;
  isMutedRef.current = isMuted;
  const [previewLoadingKey, setPreviewLoadingKey] = useState<string | null>(null);

  // Synced lyrics modal state
  const [lyricsTrack, setLyricsTrack] = useState<LibraryTrackDto | null>(null);
  const [lyricsData, setLyricsData] = useState<TrackLyricsDto | null>(null);
  const [lyricsLoading, setLyricsLoading] = useState(false);
  const [showTranslation, setShowTranslation] = useState(true);
  const lyricsReqIdRef = useRef(0);

  // Alternate versions state: modal for grid view, inline expandable rows for list view
  const [versionsModalTrack, setVersionsModalTrack] = useState<LibraryTrackDto | null>(null);
  const [expandedVersionKeys, setExpandedVersionKeys] = useState<Record<string, boolean>>({});
  const [jumpPageInput, setJumpPageInput] = useState('');

  const goToPage = useCallback(
    (nextPage: number) => {
      const clamped = Math.min(Math.max(1, Math.floor(nextPage)), Math.max(1, totalPages));
      if (clamped !== page) {
        setPage(clamped);
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
      setJumpPageInput('');
    },
    [page, totalPages],
  );

  const handleJumpPageSubmit = (e: FormEvent) => {
    e.preventDefault();
    const parsed = Number.parseInt(jumpPageInput.trim(), 10);
    if (!Number.isFinite(parsed)) return;
    goToPage(parsed);
  };

  const toggleExpandedVersions = (cacheKey: string) => {
    setExpandedVersionKeys((prev) => ({ ...prev, [cacheKey]: !prev[cacheKey] }));
  };

  const pageSize = viewMode === 'grid' ? PAGE_SIZE_GRID : PAGE_SIZE_LIST;

  const getPlatformName = useCallback(
    (p: Platform): string => getPlatformLabel(p, isEn),
    [isEn],
  );

  const getVersionLabel = useCallback(
    (v: TrackVersionType): string => {
      switch (v) {
        case 'STUDIO':
          return t('library.studio');
        case 'LIVE':
          return t('library.live');
        case 'ACOUSTIC':
          return t('library.acoustic');
        case 'REMIX':
          return 'Remix';
        case 'INSTRUMENTAL':
          return t('library.instrumental');
        case 'UNKNOWN':
        default:
          return t('library.unknown');
      }
    },
    [t],
  );

  const getLyricsSourceLabel = useCallback(
    (source: LyricsSource): string => {
      switch (source) {
        case 'LRCLIB':
          return 'LRCLIB';
        case 'NETEASE':
          return t('library.netease');
        case 'QQMUSIC':
          return t('library.qqMusic');
        case 'NONE':
        default:
          return t('library.noSource');
      }
    },
    [t],
  );

  // Debounce keyword search
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQ(searchInput.trim());
      setPage(1);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const getLanguageLabel = useCallback(
    (lang: TrackLanguage): string => {
      switch (lang) {
        case 'zh':
          return t('library.langZh');
        case 'yue':
          return t('library.langYue');
        case 'en':
          return t('library.langEn');
        case 'ja':
          return t('library.langJa');
        case 'ko':
          return t('library.langKo');
        case 'other':
        default:
          return t('library.langOther');
      }
    },
    [t],
  );

  const getDecadeLabel = useCallback(
    (decade: TrackDecade): string => {
      switch (decade) {
        case '2020s':
          return t('library.decade2020s');
        case '2010s':
          return t('library.decade2010s');
        case '2000s':
          return t('library.decade2000s');
        case '1990s':
          return t('library.decade1990s');
        case '1980s':
          return t('library.decade1980s');
        case 'pre1980':
          return t('library.decadePre1980');
        case 'unknown':
        default:
          return t('library.decadeUnknown');
      }
    },
    [t],
  );

  const loadFilters = useCallback(async () => {
    try {
      const data = await api.getLibraryFilters();
      setFiltersMeta(data);
    } catch (err) {
      onNotify(
        err instanceof Error
          ? err.message
          : t('library.failedToLoadLibrary'),
        true,
      );
    }
  }, [onNotify, t]);

  const loadTracksSeqRef = useRef(0);
  const loadTracksAbortRef = useRef<AbortController | null>(null);

  const loadTracks = useCallback(async () => {
    loadTracksAbortRef.current?.abort();
    const controller = new AbortController();
    loadTracksAbortRef.current = controller;
    const seq = ++loadTracksSeqRef.current;
    setLoading(true);
    try {
      if (dimension === 'artists') {
        const res = await api.getLibraryArtists(
          {
            platform: (platform || undefined) as Platform | undefined,
            accountId: accountId || undefined,
            ruleId: ruleId || undefined,
            tag: tagFilter || undefined,
            language: languageFilter || undefined,
            decade: decadeFilter || undefined,
            onlyStarred: onlyStarred || undefined,
            showArchived: showArchived || undefined,
            q: debouncedQ || undefined,
            sort: groupSort,
            page,
            pageSize: 24,
          },
          { signal: controller.signal },
        );
        if (seq !== loadTracksSeqRef.current || controller.signal.aborted) return;
        setArtistsList(res.items);
        setTotal(res.total);
        setTotalPages(res.totalPages);
        if (res.page !== page) setPage(res.page);
      } else if (dimension === 'albums') {
        const res = await api.getLibraryAlbums(
          {
            platform: (platform || undefined) as Platform | undefined,
            accountId: accountId || undefined,
            ruleId: ruleId || undefined,
            tag: tagFilter || undefined,
            language: languageFilter || undefined,
            decade: decadeFilter || undefined,
            artist: artistDrilldown || undefined,
            onlyStarred: onlyStarred || undefined,
            showArchived: showArchived || undefined,
            q: debouncedQ || undefined,
            sort: groupSort,
            page,
            pageSize: 24,
          },
          { signal: controller.signal },
        );
        if (seq !== loadTracksSeqRef.current || controller.signal.aborted) return;
        setAlbumsList(res.items);
        setTotal(res.total);
        setTotalPages(res.totalPages);
        if (res.page !== page) setPage(res.page);
      } else {
        const res = await api.getLibraryTracks(
          {
            platform: (platform || undefined) as Platform | undefined,
            accountId: accountId || undefined,
            ruleId: ruleId || undefined,
            versionType: (versionType || undefined) as TrackVersionType | undefined,
            tag: tagFilter || undefined,
            language: languageFilter || undefined,
            decade: decadeFilter || undefined,
            durationBucket: durationFilter || undefined,
            coverage: coverageFilter !== 'all' ? coverageFilter : undefined,
            artist: artistDrilldown || undefined,
            album: albumDrilldown || undefined,
            onlyDead: onlyDead || undefined,
            onlyStarred: onlyStarred || undefined,
            showArchived: showArchived || undefined,
            searchLyrics: searchLyrics || undefined,
            q: debouncedQ || undefined,
            sort,
            page,
            pageSize,
          },
          { signal: controller.signal },
        );
        if (seq !== loadTracksSeqRef.current || controller.signal.aborted) return;
        setTracks(res.items);
        setTotal(res.total);
        setTotalPages(res.totalPages);
        if (res.page !== page) {
          setPage(res.page);
        }
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      if (seq !== loadTracksSeqRef.current) return;
      onNotify(
        err instanceof Error
          ? err.message
          : t('library.failedToLoadLibrary2'),
        true,
      );
    } finally {
      if (seq === loadTracksSeqRef.current) {
        setLoading(false);
      }
    }
  }, [
    dimension,
    platform,
    accountId,
    ruleId,
    versionType,
    tagFilter,
    languageFilter,
    decadeFilter,
    durationFilter,
    coverageFilter,
    artistDrilldown,
    albumDrilldown,
    onlyDead,
    onlyStarred,
    showArchived,
    searchLyrics,
    debouncedQ,
    sort,
    groupSort,
    page,
    pageSize,
    onNotify,
    t,
  ]);

  useEffect(() => {
    if (section !== 'browse') return;
    void loadFilters();
  }, [section, loadFilters]);

  useEffect(() => {
    if (section !== 'browse') return;
    void loadTracks();
    return () => {
      loadTracksAbortRef.current?.abort();
    };
  }, [section, loadTracks]);

  const handleRefreshAll = useCallback(async () => {
    await Promise.all([loadFilters(), loadTracks()]);
    onNotify(t('library.libraryRefreshed'));
  }, [loadFilters, loadTracks, onNotify, t]);

  const advancedFilterCount = useMemo(() => {
    let count = 0;
    if (platform) count++;
    if (versionType) count++;
    if (accountId) count++;
    if (ruleId) count++;
    if (tagFilter) count++;
    if (languageFilter) count++;
    if (decadeFilter) count++;
    if (durationFilter) count++;
    if (coverageFilter !== 'all') count++;
    if (onlyDead) count++;
    if (onlyStarred) count++;
    if (showArchived) count++;
    return count;
  }, [
    platform,
    versionType,
    accountId,
    ruleId,
    tagFilter,
    languageFilter,
    decadeFilter,
    durationFilter,
    coverageFilter,
    onlyDead,
    onlyStarred,
    showArchived,
  ]);

  const hasActiveFilters = Boolean(
    searchInput.trim() ||
      platform ||
      versionType ||
      artistDrilldown ||
      albumDrilldown ||
      advancedFilterCount > 0 ||
      sort !== 'recent',
  );

  const resetFilters = () => {
    setSearchInput('');
    setDebouncedQ('');
    setSearchLyrics(false);
    setPlatform('');
    setAccountId('');
    setRuleId('');
    setVersionType('');
    setTagFilter('');
    setLanguageFilter('');
    setDecadeFilter('');
    setDurationFilter('');
    setCoverageFilter('all');
    setArtistDrilldown('');
    setAlbumDrilldown('');
    setOnlyDead(false);
    setOnlyStarred(false);
    setShowArchived(false);
    setSort('recent');
    setGroupSort('tracks');
    setPage(1);
  };

  const toggleTrackSelection = useCallback(
    (cacheKey: string, idx: number, event?: MouseEvent) => {
      setSelectedKeys((prev) => {
        const next = new Set(prev);
        if (event?.shiftKey && lastClickedIdxRef.current !== null) {
          const start = Math.min(lastClickedIdxRef.current, idx);
          const end = Math.max(lastClickedIdxRef.current, idx);
          for (let i = start; i <= end; i++) {
            const k = tracks[i]?.cacheKey;
            if (k) next.add(k);
          }
        } else if (next.has(cacheKey)) {
          next.delete(cacheKey);
        } else {
          next.add(cacheKey);
        }
        return next;
      });
      lastClickedIdxRef.current = idx;
    },
    [tracks],
  );

  const allPageSelected =
    tracks.length > 0 && tracks.every((tr) => selectedKeys.has(tr.cacheKey));

  const toggleSelectAllOnPage = () => {
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (allPageSelected) {
        for (const tr of tracks) next.delete(tr.cacheKey);
      } else {
        for (const tr of tracks) next.add(tr.cacheKey);
      }
      return next;
    });
  };

  const handleOrganizeAction = useCallback(
    async (
      keys: string[],
      action: LibraryOrganizeAction,
      tags?: string[],
      clearAfter = false,
    ) => {
      if (keys.length === 0) return;
      setOrganizing(true);
      try {
        const res = await api.organizeLibraryTracks({ cacheKeys: keys, action, tags });
        if (action === 'star' || action === 'unstar') {
          const nextStarred = action === 'star';
          const keySet = new Set(keys);
          setExpandedAlbumTracks((prev) =>
            prev.map((tr) => (keySet.has(tr.cacheKey) ? { ...tr, starred: nextStarred } : tr)),
          );
          expandedAlbumCacheRef.current.forEach((list, k) => {
            expandedAlbumCacheRef.current.set(
              k,
              list.map((tr) => (keySet.has(tr.cacheKey) ? { ...tr, starred: nextStarred } : tr)),
            );
          });
          setExpandedArtistTracks((prev) =>
            prev.map((tr) => (keySet.has(tr.cacheKey) ? { ...tr, starred: nextStarred } : tr)),
          );
          expandedArtistCacheRef.current.forEach((list, k) => {
            expandedArtistCacheRef.current.set(
              k,
              list.map((tr) => (keySet.has(tr.cacheKey) ? { ...tr, starred: nextStarred } : tr)),
            );
          });
        }
        if (clearAfter) {
          setSelectedKeys(new Set());
        }
        setTagModalTarget(null);
        await Promise.all([loadFilters(), loadTracks()]);
        if (action === 'star') {
          onNotify(t('library.starredSuccess', { count: res.updatedCount }));
        } else if (action === 'unstar') {
          onNotify(t('library.unstarredSuccess', { count: res.updatedCount }));
        } else if (action === 'archive') {
          onNotify(t('library.archivedSuccess', { count: res.updatedCount }));
        } else if (action === 'unarchive') {
          onNotify(t('library.unarchivedSuccess', { count: res.updatedCount }));
        } else {
          onNotify(t('library.tagUpdatedSuccess', { count: res.updatedCount }));
        }
      } catch (err) {
        onNotify(err instanceof Error ? err.message : String(err), true);
      } finally {
        setOrganizing(false);
      }
    },
    [loadFilters, loadTracks, onNotify, t],
  );

  const handleToggleExpandAlbum = useCallback(
    async (album: LibraryAlbumSummaryDto | null) => {
      expandedAlbumReqIdRef.current += 1;
      const reqId = expandedAlbumReqIdRef.current;

      if (!album) {
        setExpandedAlbum(null);
        setLoadingExpandedAlbum(false);
        return;
      }

      setExpandedAlbum(album);
      const cacheKey = JSON.stringify({
        album: album.album,
        platform,
        accountId,
        ruleId,
        tagFilter,
        languageFilter,
        decadeFilter,
        onlyStarred,
        showArchived,
      });
      const cached = expandedAlbumCacheRef.current.get(cacheKey);
      if (cached) {
        setExpandedAlbumTracks(cached);
        setLoadingExpandedAlbum(false);
        return;
      }

      setExpandedAlbumTracks([]);
      setLoadingExpandedAlbum(true);
      try {
        const res = await api.getLibraryTracks({
          album: album.album,
          platform: (platform || undefined) as Platform | undefined,
          accountId: accountId || undefined,
          ruleId: ruleId || undefined,
          tag: tagFilter || undefined,
          language: languageFilter || undefined,
          decade: decadeFilter || undefined,
          onlyStarred: onlyStarred || undefined,
          showArchived: showArchived || undefined,
          page: 1,
          pageSize: 100,
        });
        if (expandedAlbumReqIdRef.current !== reqId) return;
        setBoundedExpandedCache(expandedAlbumCacheRef.current, cacheKey, res.items);
        setExpandedAlbumTracks(res.items);
      } catch (err) {
        if (expandedAlbumReqIdRef.current !== reqId) return;
        onNotify(
          err instanceof Error ? err.message : t('library.failedToLoadLibrary2'),
          true,
        );
      } finally {
        if (expandedAlbumReqIdRef.current === reqId) {
          setLoadingExpandedAlbum(false);
        }
      }
    },
    [
      platform,
      accountId,
      ruleId,
      tagFilter,
      languageFilter,
      decadeFilter,
      onlyStarred,
      showArchived,
      onNotify,
      t,
    ],
  );

  const handleToggleExpandArtist = useCallback(
    async (artist: LibraryArtistSummaryDto | null) => {
      expandedArtistReqIdRef.current += 1;
      const reqId = expandedArtistReqIdRef.current;

      if (!artist) {
        setExpandedArtist(null);
        setLoadingExpandedArtist(false);
        return;
      }

      setExpandedArtist(artist);
      const cacheKey = JSON.stringify({
        artist: artist.artist,
        platform,
        accountId,
        ruleId,
        tagFilter,
        languageFilter,
        decadeFilter,
        onlyStarred,
        showArchived,
      });
      const cached = expandedArtistCacheRef.current.get(cacheKey);
      if (cached) {
        setExpandedArtistTracks(cached);
        setLoadingExpandedArtist(false);
        return;
      }

      setExpandedArtistTracks([]);
      setLoadingExpandedArtist(true);
      try {
        const res = await api.getLibraryTracks({
          artist: artist.artist,
          platform: (platform || undefined) as Platform | undefined,
          accountId: accountId || undefined,
          ruleId: ruleId || undefined,
          tag: tagFilter || undefined,
          language: languageFilter || undefined,
          decade: decadeFilter || undefined,
          onlyStarred: onlyStarred || undefined,
          showArchived: showArchived || undefined,
          page: 1,
          pageSize: 100,
        });
        if (expandedArtistReqIdRef.current !== reqId) return;
        setBoundedExpandedCache(expandedArtistCacheRef.current, cacheKey, res.items);
        setExpandedArtistTracks(res.items);
      } catch (err) {
        if (expandedArtistReqIdRef.current !== reqId) return;
        onNotify(
          err instanceof Error ? err.message : t('library.failedToLoadLibrary2'),
          true,
        );
      } finally {
        if (expandedArtistReqIdRef.current === reqId) {
          setLoadingExpandedArtist(false);
        }
      }
    },
    [
      platform,
      accountId,
      ruleId,
      tagFilter,
      languageFilter,
      decadeFilter,
      onlyStarred,
      showArchived,
      onNotify,
      t,
    ],
  );

  // Fold expanded album/artist drawers when paging or leaving dimension
  useEffect(() => {
    setExpandedAlbum(null);
    setExpandedArtist(null);
  }, [dimension, page, platform, accountId, ruleId, debouncedQ]);

  const handleRunAutoTag = useCallback(
    async (useAi: boolean) => {
      setOrganizing(true);
      try {
        const keys = selectedKeys.size > 0 ? Array.from(selectedKeys) : undefined;
        const res = await api.autoTagLibraryTracks({
          cacheKeys: keys,
          useAi,
          limit: 80,
        });
        setAutoTagModalOpen(false);
        await Promise.all([loadFilters(), loadTracks()]);
        onNotify(
          res.taggedCount > 0
            ? t('library.autoTagDone', { count: res.taggedCount })
            : t('library.autoTagNone'),
        );
      } catch (err) {
        onNotify(err instanceof Error ? err.message : String(err), true);
      } finally {
        setOrganizing(false);
      }
    },
    [selectedKeys, loadFilters, loadTracks, onNotify, t],
  );

  const handleAddSelectedToPlaylist = useCallback(
    async (targetAccId: string, targetPlId: string) => {
      const keys = Array.from(selectedKeys);
      if (keys.length === 0) return;
      setOrganizing(true);
      try {
        const res = await api.addLibraryTracksToPlaylist({
          cacheKeys: keys,
          targetAccountId: targetAccId,
          targetPlaylistId: targetPlId,
        });
        setAddToPlaylistOpen(false);
        setSelectedKeys(new Set());
        await Promise.all([loadFilters(), loadTracks()]);
        onNotify(
          t('library.addToPlaylistResult', {
            added: res.addedCount,
            skipped: res.skippedCount,
            failed: res.failedCount,
          }),
          res.failedCount > 0 && res.addedCount === 0,
        );
      } catch (err) {
        onNotify(err instanceof Error ? err.message : String(err), true);
      } finally {
        setOrganizing(false);
      }
    },
    [selectedKeys, loadFilters, loadTracks, onNotify, t],
  );

  // Stop and clear the persistent audio element without destroying it
  const stopAudio = useCallback(() => {
    previewReqIdRef.current += 1;
    playbackSessionRef.current = null;
    primingAudioRef.current = false;
    const audio = audioRef.current;
    if (!audio) return;
    audio.pause();
    audio.muted = isMutedRef.current;
    audio.volume = volumeRef.current;
    audio.removeAttribute('src');
    audio.load();
  }, []);

  useEffect(() => {
    return () => {
      stopAudio();
    };
  }, [stopAudio]);

  const closePlayer = useCallback(() => {
    stopAudio();
    setPlayerTrack(null);
    setPlayerSource(null);
    setIsPlaying(false);
    setAudioTimeMs(0);
    setAudioDurationMs(30_000);
    setPreviewLoadingKey(null);
  }, [stopAudio]);

  // Synchronously bless the persistent <audio> element inside the click gesture
  // so subsequent play() calls after async preview resolution are not blocked by browser autoplay policy.
  const primeAudioElementSync = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;
    try {
      primingAudioRef.current = true;
      audio.pause();
      audio.muted = true;
      audio.src = SILENT_AUDIO_DATA_URI;
      const playPromise = audio.play();
      if (playPromise && typeof playPromise.then === 'function') {
        void playPromise
          .then(() => {
            if (primingAudioRef.current && audio.src === SILENT_AUDIO_DATA_URI) {
              audio.pause();
            }
          })
          .catch(() => {
            // Ignore silent prime errors; regular playback path handles user-visible notifications
          });
      }
    } catch {
      // Ignore silent prime errors
    }
  }, []);

  const startAudioPlaybackRef = useRef<
    (
      reqId: number,
      track: LibraryTrackDto,
      previewUrl: string,
      source: PreviewSource,
      opts?: {
        forceProxy?: boolean;
        triedRefresh?: boolean;
        triedSkipDeezer?: boolean;
      },
    ) => void
  >(() => {});

  const resolveAndPlayPreview = useCallback(
    async (
      reqId: number,
      track: LibraryTrackDto,
      options: {
        refresh?: boolean;
        skipDeezer?: boolean;
        silentNotFound?: boolean;
        triedRefresh?: boolean;
        triedSkipDeezer?: boolean;
      } = {},
    ): Promise<boolean> => {
      setPreviewLoadingKey(track.cacheKey);
      try {
        const res = await api.getLibraryPreview({
          title: track.title,
          artist: track.artists[0] ?? '',
          isrc: track.isrc,
          cacheKey: track.cacheKey,
          refresh: options.refresh,
          skipDeezer: options.skipDeezer,
        });

        if (reqId !== previewReqIdRef.current) {
          return false;
        }

        if (!res.found || !res.previewUrl) {
          primingAudioRef.current = false;
          if (!options.silentNotFound) {
            onNotify(t('library.no30sAudioPreview'), true);
          }
          return false;
        }

        const updatedTrack: LibraryTrackDto = {
          ...track,
          previewUrl: res.previewUrl,
          coverUrl: track.coverUrl || res.coverUrl || undefined,
        };

        setTracks((prev) =>
          prev.map((item) => (item.cacheKey === track.cacheKey ? updatedTrack : item)),
        );
        setLyricsTrack((prev) =>
          prev && prev.cacheKey === track.cacheKey ? updatedTrack : prev,
        );

        const resolvedSource: PreviewSource =
          res.source === 'DEEZER' || res.source === 'ITUNES' ? res.source : 'CACHE';
        startAudioPlaybackRef.current(reqId, updatedTrack, res.previewUrl, resolvedSource, {
          triedRefresh: Boolean(options.triedRefresh || options.refresh),
          triedSkipDeezer: Boolean(options.triedSkipDeezer || options.skipDeezer),
        });
        return true;
      } catch (err) {
        if (reqId !== previewReqIdRef.current) {
          return false;
        }
        primingAudioRef.current = false;
        if (!options.silentNotFound) {
          onNotify(
            err instanceof Error ? err.message : t('library.failedToResolveTrack'),
            true,
          );
        }
        return false;
      } finally {
        if (reqId === previewReqIdRef.current) {
          setPreviewLoadingKey(null);
        }
      }
    },
    [onNotify, t],
  );

  const handleMediaLoadFailure = useCallback(
    (reqId: number) => {
      const session = playbackSessionRef.current;
      if (
        !session ||
        session.reqId !== reqId ||
        reqId !== previewReqIdRef.current ||
        session.handlingFailure
      ) {
        return;
      }
      session.handlingFailure = true;
      setIsPlaying(false);

      // 1) If direct CDN failed, retry the same URL through the same-origin stream proxy
      if (!session.usedProxy && canProxyPreviewUrl(session.rawUrl)) {
        startAudioPlaybackRef.current(reqId, session.track, session.rawUrl, session.source, {
          forceProxy: true,
          triedRefresh: session.triedRefresh,
          triedSkipDeezer: session.triedSkipDeezer,
        });
        return;
      }

      // 2) Refresh from backend (preferring permanent iTunes preview)
      if (!session.triedRefresh) {
        const skipDz = isDzcdnPreviewUrl(session.rawUrl) || session.source === 'DEEZER';
        void resolveAndPlayPreview(reqId, session.track, {
          refresh: true,
          skipDeezer: skipDz,
          silentNotFound: true,
          triedRefresh: true,
          triedSkipDeezer: skipDz,
        }).then((ok) => {
          if (!ok && reqId === previewReqIdRef.current) {
            onNotify(t('library.previewAudioFailedTo'), true);
          }
        });
        return;
      }

      // 3) If Deezer failed even via proxy, force iTunes fallback
      if (!session.triedSkipDeezer && session.source === 'DEEZER') {
        void resolveAndPlayPreview(reqId, session.track, {
          refresh: true,
          skipDeezer: true,
          silentNotFound: true,
          triedRefresh: true,
          triedSkipDeezer: true,
        }).then((ok) => {
          if (!ok && reqId === previewReqIdRef.current) {
            onNotify(t('library.previewAudioFailedTo'), true);
          }
        });
        return;
      }

      onNotify(t('library.previewAudioFailedTo'), true);
    },
    [onNotify, resolveAndPlayPreview, t],
  );

  const startAudioPlayback = useCallback(
    (
      reqId: number,
      track: LibraryTrackDto,
      previewUrl: string,
      source: PreviewSource,
      opts: {
        forceProxy?: boolean;
        triedRefresh?: boolean;
        triedSkipDeezer?: boolean;
      } = {},
    ) => {
      if (reqId !== previewReqIdRef.current) return;
      const audio = audioRef.current;
      if (!audio) return;

      // Always proxy Deezer signed URLs through backend (same egress IP/proxy as token mint)
      const shouldProxy =
        canProxyPreviewUrl(previewUrl) &&
        (Boolean(opts.forceProxy) || isDzcdnPreviewUrl(previewUrl));
      const playableSrc = shouldProxy ? api.getLibraryPreviewStreamUrl(previewUrl) : previewUrl;

      primingAudioRef.current = false;
      playbackSessionRef.current = {
        reqId,
        track,
        rawUrl: previewUrl,
        source,
        usedProxy: shouldProxy,
        triedRefresh: Boolean(opts.triedRefresh),
        triedSkipDeezer: Boolean(opts.triedSkipDeezer),
        handlingFailure: false,
      };

      audio.pause();
      audio.muted = isMutedRef.current;
      audio.volume = volumeRef.current;
      audio.src = playableSrc;
      audio.load();

      setPlayerTrack(track);
      setPlayerSource(source);
      setAudioTimeMs(0);
      setAudioDurationMs(30_000);

      const playPromise = audio.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        void playPromise.catch((err: unknown) => {
          if (reqId !== previewReqIdRef.current) return;
          const name = err instanceof DOMException ? err.name : '';
          // Interrupted by pause or another track selection: not a playback failure
          if (name === 'AbortError') return;
          if (name === 'NotAllowedError') {
            setIsPlaying(false);
            onNotify(t('library.autoplayBlockedByBrowser'), true);
            return;
          }
          handleMediaLoadFailure(reqId);
        });
      }
    },
    [handleMediaLoadFailure, onNotify, t],
  );
  startAudioPlaybackRef.current = startAudioPlayback;

  const handlePreviewTrack = useCallback(
    async (track: LibraryTrackDto) => {
      const audio = audioRef.current;
      // Toggle play/pause if clicking currently loaded track
      if (playerTrack && playerTrack.cacheKey === track.cacheKey && audio && !audio.error) {
        if (audio.paused) {
          audio.muted = isMutedRef.current;
          audio.volume = volumeRef.current;
          void audio.play().catch((err: unknown) => {
            const name = err instanceof DOMException ? err.name : '';
            if (name === 'AbortError') return;
            onNotify(t('library.failedToResumeAudio'), true);
          });
        } else {
          audio.pause();
        }
        return;
      }

      const reqId = ++previewReqIdRef.current;

      if (track.previewUrl) {
        startAudioPlayback(reqId, track, track.previewUrl, 'CACHE');
        return;
      }

      // Synchronously unlock the persistent <audio> element inside the click gesture
      // before awaiting backend preview resolution.
      primeAudioElementSync();
      await resolveAndPlayPreview(reqId, track);
    },
    [onNotify, playerTrack, primeAudioElementSync, resolveAndPlayPreview, startAudioPlayback, t],
  );

  const togglePlayerPlayPause = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;
    if (audio.error && playerTrack) {
      const reqId = ++previewReqIdRef.current;
      primeAudioElementSync();
      void resolveAndPlayPreview(reqId, playerTrack, {
        refresh: true,
        skipDeezer: true,
      });
      return;
    }
    if (audio.paused) {
      audio.muted = isMutedRef.current;
      audio.volume = volumeRef.current;
      void audio.play().catch((err: unknown) => {
        const name = err instanceof DOMException ? err.name : '';
        if (name === 'AbortError') return;
        onNotify(t('library.playbackFailed'), true);
      });
    } else {
      audio.pause();
    }
  }, [onNotify, playerTrack, primeAudioElementSync, resolveAndPlayPreview, t]);

  const seekAudioMs = useCallback(
    (targetMs: number) => {
      const audio = audioRef.current;
      if (!audio) return;
      const maxSec =
        Number.isFinite(audio.duration) && audio.duration > 0
          ? audio.duration
          : audioDurationMs / 1000;
      const targetSec = targetMs / 1000;
      if (targetSec > maxSec) {
        onNotify(
          t('library.n30sPreviewCannotSeek'),
          false,
        );
        return;
      }
      audio.currentTime = Math.max(0, targetSec);
      setAudioTimeMs(Math.max(0, Math.round(targetSec * 1000)));
      if (audio.paused) {
        void audio.play().catch(() => {});
      }
    },
    [audioDurationMs, onNotify, t],
  );

  // Lyrics modal fetching
  const fetchLyricsForTrack = useCallback(
    async (track: LibraryTrackDto, refresh = false) => {
      const reqId = ++lyricsReqIdRef.current;
      setLyricsTrack(track);
      setLyricsLoading(true);
      if (!refresh) {
        setLyricsData(null);
      }
      try {
        const res = await api.getLibraryLyrics({
          title: track.title,
          artist: track.artists[0] ?? '',
          album: track.album,
          durationMs: track.durationMs,
          platform: track.platform,
          trackId: track.trackId,
          refresh,
        });
        if (reqId !== lyricsReqIdRef.current) return;
        setLyricsData(res);
        if (refresh) {
          onNotify(
            res.found
              ? t('library.lyricsRefreshed')
              : t('library.stillNoLyricsFound'),
            !res.found,
          );
        }
      } catch (err) {
        if (reqId !== lyricsReqIdRef.current) return;
        onNotify(
          err instanceof Error
            ? err.message
            : t('library.failedToFetchLyrics'),
          true,
        );
      } finally {
        if (reqId === lyricsReqIdRef.current) {
          setLyricsLoading(false);
        }
      }
    },
    [onNotify, t],
  );

  const isLyricsTrackPlaying = Boolean(
    lyricsTrack && playerTrack && lyricsTrack.cacheKey === playerTrack.cacheKey,
  );

  const hasTranslations = useMemo(() => {
    if (!lyricsData) return false;
    if (lyricsData.translatedLyrics?.trim()) return true;
    return lyricsData.lines.some((line) => Boolean(line.translation));
  }, [lyricsData]);

  // Build custom Select option lists
  const platformOptions: SelectOption[] = useMemo(() => {
    const opts: SelectOption[] = [{ value: '', label: t('common.allPlatforms') }];
    for (const p of filtersMeta?.platforms ?? []) {
      opts.push({
        value: p.platform,
        label: getPlatformName(p.platform),
        icon: <PlatformLogo platform={p.platform} className="size-3.5" />,
        badge: String(p.count),
      });
    }
    return opts;
  }, [filtersMeta, getPlatformName, t]);

  const accountOptions: SelectOption[] = useMemo(() => {
    const opts: SelectOption[] = [{ value: '', label: t('library.allAccounts') }];
    for (const acc of filtersMeta?.accounts ?? []) {
      opts.push({
        value: acc.id,
        label: acc.displayName,
        icon: <PlatformLogo platform={acc.platform} className="size-3.5" />,
        badge: String(acc.trackCount),
      });
    }
    return opts;
  }, [filtersMeta, t]);

  const ruleOptions: SelectOption[] = useMemo(() => {
    const opts: SelectOption[] = [{ value: '', label: t('library.allRulesPlaylists') }];
    for (const rule of filtersMeta?.rules ?? []) {
      const plLabel = rule.sourcePlaylistName || rule.targetPlaylistName;
      opts.push({
        value: rule.id,
        label: plLabel ? `${rule.name} (${plLabel})` : rule.name,
        icon: <PlatformLogo platform={rule.sourcePlatform} className="size-3.5" />,
        badge: String(rule.trackCount),
      });
    }
    return opts;
  }, [filtersMeta, t]);

  const versionOptions: SelectOption[] = useMemo(() => {
    const opts: SelectOption[] = [{ value: '', label: t('library.allVersions') }];
    for (const v of filtersMeta?.versions ?? []) {
      opts.push({
        value: v.versionType,
        label: getVersionLabel(v.versionType),
        badge: String(v.count),
      });
    }
    return opts;
  }, [filtersMeta, getVersionLabel, t]);

  const sortOptions: SelectOption[] = useMemo(
    () => [
      { value: 'recent', label: t('library.recentlyUpdated') },
      { value: 'starred', label: t('library.sortStarred') },
      { value: 'platforms', label: t('library.sortPlatforms') },
      { value: 'title', label: t('library.sortByTitle') },
      { value: 'artist', label: t('library.sortByArtist') },
      { value: 'duration', label: t('library.sortByDuration') },
    ],
    [t],
  );

  const groupSortOptions: SelectOption[] = useMemo(
    () => [
      { value: 'tracks', label: t('library.groupSortTracks') },
      { value: 'name', label: t('library.groupSortName') },
      { value: 'platforms', label: t('library.groupSortPlatforms') },
      { value: 'recent', label: t('library.groupSortRecent') },
    ],
    [t],
  );

  const languageOptions: SelectOption[] = useMemo(() => {
    const opts: SelectOption[] = [{ value: '', label: t('library.allLanguages') }];
    for (const l of filtersMeta?.languages ?? []) {
      opts.push({
        value: l.language,
        label: getLanguageLabel(l.language),
        badge: String(l.count),
      });
    }
    return opts;
  }, [filtersMeta, getLanguageLabel, t]);

  const decadeOptions: SelectOption[] = useMemo(() => {
    const opts: SelectOption[] = [{ value: '', label: t('library.allDecades') }];
    for (const d of filtersMeta?.decades ?? []) {
      opts.push({
        value: d.decade,
        label: getDecadeLabel(d.decade),
        badge: String(d.count),
      });
    }
    return opts;
  }, [filtersMeta, getDecadeLabel, t]);

  const durationOptions: SelectOption[] = useMemo(
    () => [
      { value: '', label: t('library.allDuration') },
      { value: 'short', label: t('library.durationShort') },
      { value: 'medium', label: t('library.durationMedium') },
      { value: 'long', label: t('library.durationLong') },
    ],
    [t],
  );

  const coverageOptions: SelectOption[] = useMemo(
    () => [
      { value: 'all', label: t('library.allCoverage') },
      {
        value: 'multi',
        label: t('library.coverageMulti'),
        badge: filtersMeta ? String(filtersMeta.multiPlatformCount) : undefined,
      },
      {
        value: 'single',
        label: t('library.coverageSingle'),
        badge: filtersMeta ? String(filtersMeta.singlePlatformCount) : undefined,
      },
      {
        value: 'missing_target',
        label: t('library.coverageMissingTarget'),
        badge: filtersMeta ? String(filtersMeta.missingTargetCount) : undefined,
      },
    ],
    [filtersMeta, t],
  );


  useEffect(() => {
    if (!isPlaying) return;
    let rafId = 0;
    let lastDisplayedSec = -1;
    const tick = () => {
      if (!document.hidden) {
        const audio = audioRef.current;
        if (audio && scrubTimeRef.current === null) {
          const ms = Math.round(audio.currentTime * 1000);
          const durMs =
            Number.isFinite(audio.duration) && audio.duration > 0
              ? Math.round(audio.duration * 1000)
              : audioDurationMs;
          const ratio = durMs > 0 ? Math.min(1, Math.max(0, ms / durMs)) : 0;
          if (progressFillRef.current) {
            progressFillRef.current.style.transform = `scaleX(${ratio})`;
          }
          if (progressThumbRef.current) {
            progressThumbRef.current.style.transform = `translate3d(${ratio * 100}%, 0, 0)`;
          }
          const sec = Math.floor(ms / 1000);
          if (sec !== lastDisplayedSec) {
            lastDisplayedSec = sec;
            if (progressTimeTextRef.current) {
              progressTimeTextRef.current.textContent = formatLrcTime(ms);
            }
          }
        }
      }
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [isPlaying, audioDurationMs]);

  const computeScrubMsFromClientX = useCallback(
    (clientX: number): number => {
      const el = progressBarRef.current;
      if (!el || audioDurationMs <= 0) return 0;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0) return 0;
      const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
      return Math.round(ratio * audioDurationMs);
    },
    [audioDurationMs],
  );

  // Sync volume & mute state with persistent <audio> element and localStorage
  useEffect(() => {
    const audio = audioRef.current;
    if (audio && !primingAudioRef.current) {
      audio.volume = volume;
      audio.muted = isMuted;
    }
    try {
      window.localStorage.setItem(LIBRARY_VOLUME_STORAGE_KEY, String(volume));
      window.localStorage.setItem(LIBRARY_MUTED_STORAGE_KEY, isMuted ? '1' : '0');
    } catch {
      // Ignore storage write errors
    }
  }, [volume, isMuted]);

  const applyVolumeLevel = useCallback((nextRaw: number) => {
    const clamped = Math.round(Math.min(1, Math.max(0, nextRaw)) * 100) / 100;
    setVolume(clamped);
    setIsMuted(clamped === 0);
  }, []);

  const toggleMute = useCallback(() => {
    if (isMuted || volume === 0) {
      if (volume === 0) {
        setVolume(0.5);
      }
      setIsMuted(false);
    } else {
      setIsMuted(true);
    }
  }, [isMuted, volume]);

  const computeVolumeFromClientX = useCallback((clientX: number): number => {
    const el = volumeBarRef.current;
    if (!el) return volumeRef.current;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return volumeRef.current;
    return Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
  }, []);

  const effectiveVolume = isMuted ? 0 : volume;
  const volumePct = Math.round(effectiveVolume * 100);

  const displayedAudioTimeMs = scrubTimeMs ?? audioTimeMs;
  const progressPct =
    audioDurationMs > 0
      ? Math.min(100, Math.max(0, (displayedAudioTimeMs / audioDurationMs) * 100))
      : 0;

  const allSelectedStarred = useMemo(() => {
    if (selectedKeys.size === 0) return false;
    const matched = tracks.filter((tr) => selectedKeys.has(tr.cacheKey));
    return matched.length > 0 && matched.every((tr) => tr.starred);
  }, [selectedKeys, tracks]);

  return (
    <div
      className={cn(
        'space-y-5',
        playerTrack && dimension === 'tracks' && selectedKeys.size > 0
          ? 'pb-36'
          : playerTrack || (dimension === 'tracks' && selectedKeys.size > 0)
            ? 'pb-24'
            : undefined,
      )}
    >
      <PageTabs<LibrarySubTab>
        value={section}
        onChange={setSection}
        ariaLabel={t('common.myLibrary')}
        options={[
          {
            value: 'browse',
            label: t('library.tabMusic'),
            icon: Music2,
            badge: total > 0 ? total : undefined,
          },
          { value: 'videos', label: t('library.tabVideos'), icon: Video },
          { value: 'smart', label: t('library.tabSmart'), icon: Sparkles },
          { value: 'stats', label: t('library.tabStats'), icon: BarChart3 },
          { value: 'scrobble', label: t('library.tabScrobble'), icon: Headphones },
        ]}
        right={
          section === 'browse' ? (
            <div className="flex items-center gap-2 flex-wrap">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setAutoTagModalOpen(true)}
              >
                <Sparkles className="size-3.5" aria-hidden="true" />
                {t('library.autoTagBtn')}
              </Button>
              <Button
                variant="secondary"
                size="sm"
                loading={loading}
                onClick={() => void handleRefreshAll()}
              >
                {!loading && <RefreshCw className="size-3.5" aria-hidden="true" />}
                {t('common.refresh')}
              </Button>
              {dimension === 'tracks' && (
                <SegmentedControl<ViewMode>
                  value={viewMode}
                  onChange={handleViewModeChange}
                  options={[
                    {
                      value: 'grid',
                      label: (
                        <span className="inline-flex items-center gap-1.5">
                          <LayoutGrid className="size-3.5" aria-hidden="true" />
                          {t('library.grid')}
                        </span>
                      ),
                    },
                    {
                      value: 'list',
                      label: (
                        <span className="inline-flex items-center gap-1.5">
                          <List className="size-3.5" aria-hidden="true" />
                          {t('library.list')}
                        </span>
                      ),
                    },
                  ]}
                />
              )}
            </div>
          ) : undefined
        }
      />

      {section === 'videos' ? (
        <Suspense fallback={<PageSuspenseFallback compact />}>
          <div key="library-videos" className="animate-ts-page">
            <VideoLibraryPage
              accounts={accounts}
              rules={rules}
              onNotify={onNotify}
              onRefresh={onRefresh ?? handleRefreshAll}
              onNavigateAccounts={onNavigateAccounts ?? (() => {})}
              onExtractChapters={onExtractChapters}
              embedded
            />
          </div>
        </Suspense>
      ) : section === 'smart' ? (
        <Suspense fallback={<PageSuspenseFallback compact />}>
          <div key="library-smart" className="animate-ts-page">
            <SmartPlaylistsPanel accounts={accounts} onNotify={onNotify} />
          </div>
        </Suspense>
      ) : section === 'stats' ? (
        <Suspense fallback={<PageSuspenseFallback compact />}>
          <div key="library-stats" className="animate-ts-page">
            <InsightsPage accounts={accounts} onNotify={onNotify} embeddedSection="library" />
          </div>
        </Suspense>
      ) : section === 'scrobble' ? (
        <Suspense fallback={<PageSuspenseFallback compact />}>
          <div key="library-scrobble" className="animate-ts-page">
            <ScrobbleInsightsPanel accounts={accounts} onNotify={onNotify} />
          </div>
        </Suspense>
      ) : (
        <div key="library-browse" className="space-y-5 animate-ts-page">
      {/* Filter Toolbar */}
      <Card padded className="space-y-3">
        <div className="flex flex-wrap items-center gap-2.5">
          {/* Dimension Switcher: Tracks / Artists / Albums */}
          <div className="shrink-0 flex items-center">
            <SegmentedControl<LibraryDimension>
              value={dimension}
              onChange={handleDimensionChange}
              options={[
                {
                  value: 'tracks',
                  label: (
                    <span className="inline-flex items-center gap-1.5">
                      <Music2 className="size-3.5" aria-hidden="true" />
                      {t('library.dimensionTracks')}
                    </span>
                  ),
                },
                {
                  value: 'artists',
                  label: (
                    <span className="inline-flex items-center gap-1.5">
                      <User className="size-3.5" aria-hidden="true" />
                      {t('library.dimensionArtists')}
                    </span>
                  ),
                },
                {
                  value: 'albums',
                  label: (
                    <span className="inline-flex items-center gap-1.5">
                      <Disc3 className="size-3.5" aria-hidden="true" />
                      {t('library.dimensionAlbums')}
                    </span>
                  ),
                },
              ]}
            />
          </div>

          <div className="relative flex-1 min-w-[220px]">
            <Search
              className="size-4 text-slate-400 dark:text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <Input
              size="sm"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder={t('library.searchByTitleArtist')}
              className={cn('pl-9', dimension === 'tracks' ? 'pr-24' : 'pr-8')}
            />
            <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center gap-1">
              {searchInput && (
                <button
                  type="button"
                  onClick={() => setSearchInput('')}
                  aria-label={t('library.clearSearch')}
                  className="p-1 text-slate-400 hover:text-slate-600 dark:text-zinc-500 dark:hover:text-zinc-300 cursor-pointer"
                >
                  <X className="size-3.5" />
                </button>
              )}
              {dimension === 'tracks' && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchLyrics((v) => !v);
                    setPage(1);
                  }}
                  className={cn(
                    'inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium border transition-colors cursor-pointer select-none',
                    searchLyrics
                      ? 'bg-stone-900 text-white border-stone-900 dark:bg-zinc-100 dark:text-zinc-900 dark:border-zinc-100'
                      : 'bg-stone-50 dark:bg-zinc-800 text-stone-600 dark:text-zinc-300 border-stone-200 dark:border-zinc-700 hover:border-stone-400',
                  )}
                >
                  <FileText className="size-3" aria-hidden="true" />
                  <span>{t('library.searchLyricsToggle')}</span>
                </button>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap shrink-0">
            <div className="w-[146px] shrink-0">
              <Select
                size="sm"
                value={dimension === 'tracks' ? sort : groupSort}
                options={dimension === 'tracks' ? sortOptions : groupSortOptions}
                onValueChange={(val) => {
                  if (dimension === 'tracks') {
                    setSort(val as SortMode);
                  } else {
                    setGroupSort(val as GroupSortMode);
                  }
                  setPage(1);
                }}
              />
            </div>

            <Button
              variant={showAdvancedFilters || advancedFilterCount > 0 ? 'primary' : 'secondary'}
              size="sm"
              onClick={() => setShowAdvancedFilters((v) => !v)}
            >
              <SlidersHorizontal className="size-3.5" aria-hidden="true" />
              <span>{t('library.advancedFilters')}</span>
              {advancedFilterCount > 0 && (
                <span className="ml-0.5 px-1.5 py-0.2 rounded-full text-[10px] font-mono bg-white/25 dark:bg-zinc-900/20">
                  {advancedFilterCount}
                </span>
              )}
            </Button>

            {hasActiveFilters && (
              <Button variant="ghost" size="sm" onClick={resetFilters}>
                <RotateCcw className="size-3.5" aria-hidden="true" />
                {t('common.resetFilters')}
              </Button>
            )}
          </div>
        </div>

        {/* Active Drill-Down & Facet Chips (Kraft-paper tactile tags) */}
        {(platform ||
          versionType ||
          artistDrilldown ||
          albumDrilldown ||
          tagFilter ||
          languageFilter ||
          decadeFilter ||
          durationFilter ||
          coverageFilter !== 'all' ||
          onlyStarred ||
          onlyDead ||
          showArchived) && (
          <div className="flex items-center gap-1.5 flex-wrap pt-2 border-t border-stone-100 dark:border-zinc-800/80">
            {platform && (
              <span className="ts-kraft-tag inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-xs font-medium">
                <PlatformLogo platform={platform as Platform} className="size-3.5" />
                {getPlatformName(platform as Platform)}
                <button
                  type="button"
                  onClick={() => {
                    setPlatform('');
                    setPage(1);
                  }}
                  className="hover:text-rose-600 cursor-pointer"
                >
                  <X className="size-3" />
                </button>
              </span>
            )}
            {versionType && (
              <span className="ts-kraft-tag inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-xs font-medium">
                {getVersionLabel(versionType as TrackVersionType)}
                <button
                  type="button"
                  onClick={() => {
                    setVersionType('');
                    setPage(1);
                  }}
                  className="hover:text-rose-600 cursor-pointer"
                >
                  <X className="size-3" />
                </button>
              </span>
            )}
            {artistDrilldown && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-stone-100 dark:bg-zinc-800 text-stone-800 dark:text-zinc-200 border border-stone-200/90 dark:border-zinc-700">
                <User className="size-3" aria-hidden="true" />
                {t('library.artistDrilldownChip', { name: artistDrilldown })}
                <button
                  type="button"
                  onClick={() => {
                    setArtistDrilldown('');
                    setPage(1);
                  }}
                  className="hover:text-rose-600 cursor-pointer"
                >
                  <X className="size-3" />
                </button>
              </span>
            )}
            {albumDrilldown && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-stone-100 dark:bg-zinc-800 text-stone-800 dark:text-zinc-200 border border-stone-200/90 dark:border-zinc-700">
                <Disc3 className="size-3" aria-hidden="true" />
                {t('library.albumDrilldownChip', { name: albumDrilldown })}
                <button
                  type="button"
                  onClick={() => {
                    setAlbumDrilldown('');
                    setPage(1);
                  }}
                  className="hover:text-rose-600 cursor-pointer"
                >
                  <X className="size-3" />
                </button>
              </span>
            )}
            {tagFilter && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800">
                <Tag className="size-3" aria-hidden="true" />
                {tagFilter}
                <button
                  type="button"
                  onClick={() => {
                    setTagFilter('');
                    setPage(1);
                  }}
                  className="hover:text-rose-600 cursor-pointer"
                >
                  <X className="size-3" />
                </button>
              </span>
            )}
            {languageFilter && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-slate-100 dark:bg-zinc-800 text-slate-700 dark:text-zinc-200">
                {getLanguageLabel(languageFilter)}
                <button
                  type="button"
                  onClick={() => {
                    setLanguageFilter('');
                    setPage(1);
                  }}
                  className="hover:text-rose-600 cursor-pointer"
                >
                  <X className="size-3" />
                </button>
              </span>
            )}
            {decadeFilter && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-slate-100 dark:bg-zinc-800 text-slate-700 dark:text-zinc-200">
                {getDecadeLabel(decadeFilter)}
                <button
                  type="button"
                  onClick={() => {
                    setDecadeFilter('');
                    setPage(1);
                  }}
                  className="hover:text-rose-600 cursor-pointer"
                >
                  <X className="size-3" />
                </button>
              </span>
            )}
            {onlyStarred && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                <Star className="size-3 fill-current" aria-hidden="true" />
                {t('library.onlyStarred')}
                <button
                  type="button"
                  onClick={() => {
                    setOnlyStarred(false);
                    setPage(1);
                  }}
                  className="hover:text-rose-600 cursor-pointer"
                >
                  <X className="size-3" />
                </button>
              </span>
            )}
          </div>
        )}

        {/* Collapsible Advanced Filter Drawer */}
        {showAdvancedFilters && (
          <div className="pt-3 border-t border-stone-100 dark:border-zinc-800 space-y-3 animate-ts-panel">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              <Select
                size="sm"
                value={platform}
                options={platformOptions}
                placeholder={t('common.allPlatforms')}
                onValueChange={(val) => {
                  setPlatform(val);
                  setPage(1);
                }}
              />
              {dimension === 'tracks' && (
                <Select
                  size="sm"
                  value={versionType}
                  options={versionOptions}
                  placeholder={t('library.allVersions')}
                  onValueChange={(val) => {
                    setVersionType(val);
                    setPage(1);
                  }}
                />
              )}
              <Select
                size="sm"
                value={languageFilter}
                options={languageOptions}
                placeholder={t('library.allLanguages')}
                onValueChange={(val) => {
                  setLanguageFilter(val as TrackLanguage | '');
                  setPage(1);
                }}
              />
              <Select
                size="sm"
                value={decadeFilter}
                options={decadeOptions}
                placeholder={t('library.allDecades')}
                onValueChange={(val) => {
                  setDecadeFilter(val as TrackDecade | '');
                  setPage(1);
                }}
              />
              {dimension === 'tracks' && (
                <>
                  <Select
                    size="sm"
                    value={durationFilter}
                    options={durationOptions}
                    placeholder={t('library.allDuration')}
                    onValueChange={(val) => {
                      setDurationFilter(val as DurationBucket | '');
                      setPage(1);
                    }}
                  />
                  <Select
                    size="sm"
                    value={coverageFilter}
                    options={coverageOptions}
                    placeholder={t('library.allCoverage')}
                    onValueChange={(val) => {
                      setCoverageFilter((val || 'all') as LibraryCoverageFilter);
                      setPage(1);
                    }}
                  />
                </>
              )}
              <Select
                size="sm"
                value={accountId}
                options={accountOptions}
                placeholder={t('library.allAccounts')}
                onValueChange={(val) => {
                  setAccountId(val);
                  setPage(1);
                }}
              />
              <Select
                size="sm"
                value={ruleId}
                options={ruleOptions}
                placeholder={t('library.allRulesPlaylists')}
                onValueChange={(val) => {
                  setRuleId(val);
                  setPage(1);
                }}
              />
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <Switch
                checked={onlyStarred}
                onChange={(checked) => {
                  setOnlyStarred(checked);
                  setPage(1);
                }}
                label={
                  filtersMeta?.starredCount
                    ? `${t('library.onlyStarred')} (${filtersMeta.starredCount})`
                    : t('library.onlyStarred')
                }
                labelPosition="right"
                size="sm"
              />
              {dimension === 'tracks' && (
                <Switch
                  checked={onlyDead}
                  onChange={(checked) => {
                    setOnlyDead(checked);
                    setPage(1);
                  }}
                  label={t('library.deadTracksOnly')}
                  labelPosition="right"
                  size="sm"
                />
              )}
              <Switch
                checked={showArchived}
                onChange={(checked) => {
                  setShowArchived(checked);
                  setPage(1);
                }}
                label={
                  filtersMeta?.archivedCount
                    ? `${t('library.showArchived')} (${filtersMeta.archivedCount})`
                    : t('library.showArchived')
                }
                labelPosition="right"
                size="sm"
              />
            </div>

            {/* Clickable Library Tag Chips */}
            {(filtersMeta?.tags?.length ?? 0) > 0 && (
              <div className="flex items-center gap-1.5 flex-wrap pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setTagFilter('');
                    setPage(1);
                  }}
                  className={cn(
                    'px-2 py-0.5 rounded-md text-xs border transition-colors cursor-pointer',
                    !tagFilter
                      ? 'bg-slate-900 dark:bg-zinc-100 text-white dark:text-zinc-900 border-transparent font-medium'
                      : 'bg-stone-50 dark:bg-zinc-900 text-stone-600 dark:text-zinc-300 border-stone-200 dark:border-zinc-700 hover:border-stone-400',
                  )}
                >
                  {t('library.allTags')}
                </button>
                {filtersMeta!.tags.slice(0, 24).map((tagItem) => {
                  const active = tagFilter.toLowerCase() === tagItem.tag.toLowerCase();
                  return (
                    <button
                      key={tagItem.tag}
                      type="button"
                      onClick={() => {
                        setTagFilter(active ? '' : tagItem.tag);
                        setPage(1);
                      }}
                      className={cn(
                        'inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs border transition-colors cursor-pointer',
                        active
                          ? 'bg-stone-900 text-white border-stone-900 dark:bg-zinc-100 dark:text-zinc-900 dark:border-zinc-100 font-medium'
                          : 'bg-white dark:bg-zinc-900 text-stone-700 dark:text-zinc-300 border-stone-200 dark:border-zinc-700 hover:border-stone-400',
                      )}
                    >
                      <Tag className="size-2.5 opacity-70" aria-hidden="true" />
                      <span>{tagItem.tag}</span>
                      <span className="text-[10px] opacity-70 tabular-nums">{tagItem.count}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </Card>

      {/* Floating Batch Selection Command Pill (portaled to body so zero grid layout jump) */}
      {dimension === 'tracks' &&
        selectedKeys.size > 0 &&
        createPortal(
          <div
            className={cn(
              'fixed left-4 right-4 lg:left-[268px] z-40 pointer-events-none flex justify-center',
              playerTrack ? 'bottom-[132px] sm:bottom-[88px]' : 'bottom-5',
            )}
          >
            <div className="pointer-events-auto max-w-full rounded-2xl sm:rounded-full border border-slate-200/90 dark:border-zinc-700/90 bg-white/95 dark:bg-zinc-900/95 backdrop-blur-md shadow-xl px-2.5 py-1.5 flex items-center gap-1 flex-wrap justify-center animate-ts-player">
              <button
                type="button"
                onClick={toggleSelectAllOnPage}
                className="inline-flex items-center gap-1.5 h-7 px-2 rounded-full text-xs font-medium text-slate-700 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-800 cursor-pointer shrink-0"
              >
                {allPageSelected ? (
                  <CheckSquare className="size-3.5 text-stone-900 dark:text-zinc-100" aria-hidden="true" />
                ) : (
                  <Square className="size-3.5 text-slate-400 dark:text-zinc-500" aria-hidden="true" />
                )}
                <span>{t('library.selectPageAll')}</span>
              </button>

              <span className="inline-flex items-center h-6 px-2 rounded-full bg-slate-100 dark:bg-zinc-800 text-[11.5px] font-medium font-mono tabular-nums text-slate-700 dark:text-zinc-200 shrink-0">
                {t('library.batchSelectedCount', { count: selectedKeys.size })}
              </span>

              <span
                aria-hidden="true"
                className="hidden sm:block h-4 w-px bg-slate-200 dark:bg-zinc-700 mx-1 shrink-0"
              />

              <button
                type="button"
                disabled={organizing}
                onClick={() => setTagModalTarget({ keys: Array.from(selectedKeys) })}
                className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-full text-xs font-medium text-slate-700 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-800 disabled:opacity-50 cursor-pointer transition-transform duration-100 active:scale-[0.98]"
              >
                <Tag className="size-3.5 text-slate-500 dark:text-zinc-400" aria-hidden="true" />
                <span>{t('library.tagAction')}</span>
              </button>

              <button
                type="button"
                disabled={organizing}
                onClick={() =>
                  void handleOrganizeAction(
                    Array.from(selectedKeys),
                    allSelectedStarred ? 'unstar' : 'star',
                  )
                }
                className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-full text-xs font-medium text-slate-700 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-800 disabled:opacity-50 cursor-pointer transition-transform duration-100 active:scale-[0.98]"
              >
                <Star
                  className={cn(
                    'size-3.5',
                    allSelectedStarred
                      ? 'text-amber-500 fill-current'
                      : 'text-amber-500',
                  )}
                  aria-hidden="true"
                />
                <span>
                  {allSelectedStarred ? t('library.unstarAction') : t('library.starAction')}
                </span>
              </button>

              <button
                type="button"
                disabled={organizing}
                onClick={() =>
                  void handleOrganizeAction(
                    Array.from(selectedKeys),
                    showArchived ? 'unarchive' : 'archive',
                    undefined,
                    true,
                  )
                }
                className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-full text-xs font-medium text-slate-700 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-800 disabled:opacity-50 cursor-pointer transition-transform duration-100 active:scale-[0.98]"
              >
                {showArchived ? (
                  <ArchiveRestore className="size-3.5 text-slate-500 dark:text-zinc-400" aria-hidden="true" />
                ) : (
                  <Archive className="size-3.5 text-slate-500 dark:text-zinc-400" aria-hidden="true" />
                )}
                <span>
                  {showArchived ? t('library.unarchiveAction') : t('library.archiveAction')}
                </span>
              </button>

              <span
                aria-hidden="true"
                className="hidden sm:block h-4 w-px bg-slate-200 dark:bg-zinc-700 mx-1 shrink-0"
              />

              <button
                type="button"
                disabled={organizing}
                onClick={() => setAddToPlaylistOpen(true)}
                className="inline-flex items-center gap-1.5 h-7 px-3 rounded-full text-xs font-medium bg-stone-900 hover:bg-stone-800 dark:bg-zinc-100 dark:hover:bg-white text-white dark:text-zinc-900 shadow-2xs disabled:opacity-50 cursor-pointer transition-transform duration-100 active:scale-[0.98]"
              >
                <ListPlus className="size-3.5" aria-hidden="true" />
                <span>{t('library.addToPlaylistAction')}</span>
              </button>

              <button
                type="button"
                onClick={() => setSelectedKeys(new Set())}
                aria-label={t('library.clearSelection')}
                title={t('library.clearSelection')}
                className="size-7 rounded-full inline-flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-100 dark:text-zinc-500 dark:hover:text-zinc-200 dark:hover:bg-zinc-800 cursor-pointer"
              >
                <X className="size-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>,
          document.body,
        )}

      {/* Main Content */}
      {dimension === 'artists' ? (
        loading && artistsList.length === 0 ? (
          <Card padded className="py-16 flex flex-col items-center justify-center gap-3">
            <Loader2 className="size-6 animate-spin text-stone-600 dark:text-zinc-300" />
            <p className="text-xs text-slate-500 dark:text-zinc-400">
              {t('library.loadingLibraryTracks')}
            </p>
          </Card>
        ) : (
          <LibraryArtistsGrid
            items={artistsList}
            getPlatformName={getPlatformName}
            expandedArtist={expandedArtist}
            expandedArtistTracks={expandedArtistTracks}
            loadingExpandedArtist={loadingExpandedArtist}
            onToggleExpandArtist={(art) => void handleToggleExpandArtist(art)}
            playerTrackKey={playerTrack?.cacheKey ?? null}
            isPlaying={isPlaying}
            previewLoadingKey={previewLoadingKey}
            onPreviewTrack={(tr) => void handlePreviewTrack(tr)}
            onOpenLyrics={(tr) => void fetchLyricsForTrack(tr, false)}
            onToggleStarTrack={(tr) =>
              void handleOrganizeAction([tr.cacheKey], tr.starred ? 'unstar' : 'star')
            }
            organizing={organizing}
            getVersionLabel={getVersionLabel}
            toCanonicalTrack={toCanonicalTrack}
          />
        )
      ) : dimension === 'albums' ? (
        loading && albumsList.length === 0 ? (
          <Card padded className="py-16 flex flex-col items-center justify-center gap-3">
            <Loader2 className="size-6 animate-spin text-stone-600 dark:text-zinc-300" />
            <p className="text-xs text-slate-500 dark:text-zinc-400">
              {t('library.loadingLibraryTracks')}
            </p>
          </Card>
        ) : (
          <LibraryAlbumsGrid
            items={albumsList}
            getPlatformName={getPlatformName}
            getDecadeLabel={getDecadeLabel}
            expandedAlbum={expandedAlbum}
            expandedAlbumTracks={expandedAlbumTracks}
            loadingExpandedAlbum={loadingExpandedAlbum}
            onToggleExpandAlbum={(alb) => void handleToggleExpandAlbum(alb)}
            playerTrackKey={playerTrack?.cacheKey ?? null}
            isPlaying={isPlaying}
            previewLoadingKey={previewLoadingKey}
            onPreviewTrack={(tr) => void handlePreviewTrack(tr)}
            onOpenLyrics={(tr) => void fetchLyricsForTrack(tr, false)}
            onToggleStarTrack={(tr) =>
              void handleOrganizeAction([tr.cacheKey], tr.starred ? 'unstar' : 'star')
            }
            organizing={organizing}
            getVersionLabel={getVersionLabel}
            toCanonicalTrack={toCanonicalTrack}
          />
        )
      ) : loading && tracks.length === 0 ? (
        <Card padded className="py-16 flex flex-col items-center justify-center gap-3">
          <Loader2 className="size-6 animate-spin text-stone-600 dark:text-zinc-300" />
          <p className="text-xs text-slate-500 dark:text-zinc-400">
            {t('library.loadingLibraryTracks')}
          </p>
        </Card>
      ) : tracks.length === 0 ? (
        <EmptyState
          illustration={hasActiveFilters ? <SearchEmptyEmblem /> : <LibraryShelfEmblem />}
          title={
            hasActiveFilters
              ? t('library.noTracksMatchYour')
              : t('library.yourLibraryCacheIs')
          }
          description={
            hasActiveFilters
              ? t('library.tryBroadeningYourSearch')
              : t('library.runASyncRule')
          }
          action={
            hasActiveFilters ? (
              <Button variant="secondary" size="sm" onClick={resetFilters}>
                <RotateCcw className="size-3.5" aria-hidden="true" />
                {t('common.resetFilters')}
              </Button>
            ) : undefined
          }
        />
      ) : viewMode === 'grid' ? (
        /* Pure Gallery-White Vinyl Record Wall (matches Albums view, click cover directly to select!) */
        <section
          key={`grid-${page}`}
          className="rounded-2xl bg-white dark:bg-zinc-900 border border-stone-200/90 dark:border-zinc-800 px-5 sm:px-6 py-6 shadow-[0_2px_12px_rgba(0,0,0,0.03)] animate-ts-page"
        >
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-x-6 gap-y-8">
            {tracks.map((track, trackIdx) => {
              const isCurrentPlayer = playerTrack?.cacheKey === track.cacheKey;
              const isTrackPlaying = isCurrentPlayer && isPlaying;
              const isPreviewLoading = previewLoadingKey === track.cacheKey;
              const isSelected = selectedKeys.has(track.cacheKey);
              const releaseYear = track.releaseDate?.slice(0, 4);
              const artistText =
                track.artists.length > 0 ? track.artists.join(' / ') : t('common.unknownArtist');
              const allPlatforms = [
                track.platform,
                ...track.mappedPlatforms.filter((mp) => mp !== track.platform),
              ];
              const shownPlatforms = allPlatforms.slice(0, 4);
              const extraPlatforms = allPlatforms.length - shownPlatforms.length;

              return (
                <div key={track.cacheKey} className="group flex flex-col min-w-0">
                  {/* Click directly anywhere on the vinyl cover sleeve to select/deselect (supports Shift+click) */}
                  <div
                    role="button"
                    tabIndex={0}
                    aria-pressed={isSelected}
                    aria-label={track.title}
                    onClick={(e) => toggleTrackSelection(track.cacheKey, trackIdx, e)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        toggleTrackSelection(track.cacheKey, trackIdx);
                      }
                    }}
                    className={cn(
                      'cursor-pointer select-none focus:outline-none transition-transform duration-300 ease-out',
                      isSelected ? '-translate-y-1.5' : 'group-hover:-translate-y-1',
                    )}
                  >
                    <VinylSleeveThumb
                      size="lg"
                      coverUrl={track.coverUrl}
                      title={track.title}
                      seed={`${track.title}:${track.artists[0] ?? ''}`}
                      isPlaying={isTrackPlaying}
                      selected={isSelected}
                      overlay={
                        <div className="pointer-events-none absolute inset-0 z-10 flex flex-col justify-between p-2">
                          {/* Top cover strip: selected check badge + year/dead/version + star */}
                          <div className="flex items-start justify-between gap-1">
                            <div className="flex items-center gap-1 flex-wrap">
                              <VinylCheckButton
                                checked={isSelected}
                                selectionActive={selectedKeys.size > 0}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  toggleTrackSelection(track.cacheKey, trackIdx, e);
                                }}
                                ariaLabel={t('library.selectPageAll')}
                                className="pointer-events-auto"
                              />
                              {releaseYear && /^\d{4}$/.test(releaseYear) && (
                                <span className="px-1.5 py-0.5 rounded bg-black/75 text-[9.5px] font-mono text-white/95 leading-none">
                                  {releaseYear}
                                </span>
                              )}
                              {track.isDead && (
                                <span
                                  title={
                                    localizeDeadDetail(track.deadReason, isEn) ||
                                    t('library.markedAsUnavailable')
                                  }
                                  className="pointer-events-auto inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[9.5px] font-medium bg-rose-600/90 text-white leading-none"
                                >
                                  <AlertTriangle className="size-2.5" aria-hidden="true" />
                                  {t('library.unavailable')}
                                </span>
                              )}
                              {track.versionType &&
                                track.versionType !== 'UNKNOWN' &&
                                track.versionType !== 'STUDIO' && (
                                  <span className="px-1.5 py-0.5 rounded text-[9.5px] font-medium bg-black/75 text-white/95 leading-none">
                                    {getVersionLabel(track.versionType)}
                                  </span>
                                )}
                            </div>

                            <button
                              type="button"
                              disabled={organizing}
                              onClick={(e) => {
                                e.stopPropagation();
                                void handleOrganizeAction(
                                  [track.cacheKey],
                                  track.starred ? 'unstar' : 'star',
                                );
                              }}
                              title={
                                track.starred ? t('library.unstarAction') : t('library.starAction')
                              }
                              className={cn(
                                'pointer-events-auto size-6 rounded-full flex items-center justify-center transition-all active:scale-90 cursor-pointer shrink-0',
                                track.starred
                                  ? 'bg-amber-500 text-stone-950 opacity-100 shadow-xs'
                                  : 'bg-zinc-950/75 text-white/90 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 hover:bg-amber-500 hover:text-stone-950',
                              )}
                            >
                              <Star
                                className={cn('size-3', track.starred && 'fill-current')}
                                aria-hidden="true"
                              />
                            </button>
                          </div>

                          {/* Bottom cover strip: optional other versions + floating play/pause button */}
                          <div className="flex items-end justify-between gap-1">
                            {track.otherVersions && track.otherVersions.length > 0 ? (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setVersionsModalTrack(track);
                                }}
                                title={t('library.viewOtherVersions')}
                                className="pointer-events-auto inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9.5px] font-medium bg-black/75 hover:bg-black/90 text-white/95 transition-colors cursor-pointer"
                              >
                                <Layers className="size-2.5 shrink-0" aria-hidden="true" />
                                <span>
                                  {t('library.moreVersions', {
                                    count: track.otherVersions.length,
                                  })}
                                </span>
                              </button>
                            ) : (
                              <span />
                            )}

                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                void handlePreviewTrack(track);
                              }}
                              disabled={isPreviewLoading}
                              aria-label={
                                isTrackPlaying
                                  ? t('common.pausePreview')
                                  : t('library.preview30s')
                              }
                              className={cn(
                                'pointer-events-auto size-7 rounded-full flex items-center justify-center shadow-md transition-all active:scale-90 cursor-pointer shrink-0',
                                isTrackPlaying
                                  ? 'bg-[#c94a22] text-white opacity-100'
                                  : 'bg-stone-950/75 hover:bg-stone-900 text-white opacity-0 group-hover:opacity-100 focus-visible:opacity-100',
                              )}
                            >
                              {isPreviewLoading ? (
                                <Loader2 className="size-3.5 animate-spin" />
                              ) : isTrackPlaying ? (
                                <Pause className="size-3.5" />
                              ) : (
                                <Play className="size-3.5 translate-x-[0.5px]" />
                              )}
                            </button>
                          </div>
                        </div>
                      }
                    />
                  </div>

                  {/* Clean Archival Gallery Placard Below Sleeve (unspoiled artwork, zero truncated duration!) */}
                  <div className="pt-3 pr-[22px] sm:pr-[26px] space-y-1 min-w-0">
                    <h3
                      title={track.isrc ? `${track.title} (ISRC: ${track.isrc})` : track.title}
                      className={cn(
                        'text-[13.5px] font-semibold leading-snug truncate transition-colors',
                        isSelected || isTrackPlaying
                          ? 'text-[#b9481d] dark:text-[#ee8358]'
                          : 'text-stone-900 dark:text-zinc-100 group-hover:text-stone-950 dark:group-hover:text-white',
                      )}
                    >
                      {track.title}
                    </h3>

                    <div className="flex items-baseline justify-between gap-2 min-w-0">
                      <p
                        title={artistText}
                        className="text-xs text-stone-500 dark:text-zinc-400 truncate min-w-0"
                      >
                        {artistText}
                      </p>
                      <span
                        className={cn(
                          'text-[10.5px] font-mono tabular-nums whitespace-nowrap shrink-0',
                          isTrackPlaying
                            ? 'text-[#b9481d] dark:text-[#ee8358] font-semibold'
                            : 'text-stone-400 dark:text-zinc-500',
                        )}
                      >
                        {isTrackPlaying
                          ? t('recordRoom.playingNow')
                          : track.durationMs && track.durationMs > 0
                            ? formatDuration(track.durationMs)
                            : ''}
                      </span>
                    </div>

                    {track.matchedLyricSnippet && (
                      <p
                        title={track.matchedLyricSnippet}
                        className="text-[10.5px] text-stone-500 dark:text-zinc-400 truncate"
                      >
                        {t('library.lyricMatchPrefix')} {track.matchedLyricSnippet}
                      </p>
                    )}

                    <div className="pt-1 flex items-center justify-between gap-2 min-w-0">
                      <div
                        className="flex items-center -space-x-1.5 shrink-0"
                        title={allPlatforms.map(getPlatformName).join(' / ')}
                      >
                        {shownPlatforms.map((p) => (
                          <span
                            key={p}
                            className="inline-flex items-center justify-center size-5 rounded-full bg-white dark:bg-zinc-900 ring-2 ring-white dark:ring-zinc-900 border border-stone-200/90 dark:border-zinc-700/90"
                          >
                            <PlatformLogo platform={p} className="size-3" />
                          </span>
                        ))}
                        {extraPlatforms > 0 && (
                          <span className="inline-flex items-center justify-center h-5 min-w-5 px-1 rounded-full bg-stone-100 dark:bg-zinc-800 ring-2 ring-white dark:ring-zinc-900 border border-stone-200 dark:border-zinc-700 text-[9.5px] font-mono text-stone-600 dark:text-zinc-300">
                            +{extraPlatforms}
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-0.5 shrink-0 opacity-65 group-hover:opacity-100 transition-opacity">
                        <button
                          type="button"
                          onClick={() => void fetchLyricsForTrack(track, false)}
                          title={t('library.lyrics')}
                          aria-label={t('library.lyrics')}
                          className="inline-grid place-items-center size-6 rounded-md text-stone-400 hover:text-stone-900 hover:bg-stone-100 dark:text-zinc-500 dark:hover:text-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                        >
                          <FileText className="size-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setTagModalTarget({ keys: [track.cacheKey], initialTags: track.tags })
                          }
                          title={t('library.editTagsBtn')}
                          aria-label={t('library.editTagsBtn')}
                          className="inline-grid place-items-center size-6 rounded-md text-stone-400 hover:text-stone-900 hover:bg-stone-100 dark:text-zinc-500 dark:hover:text-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                        >
                          <Tag className="size-3.5" aria-hidden="true" />
                        </button>
                        <TrackOpenLinks track={toCanonicalTrack(track)} compact />
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      ) : (
        /* List View: Vinyl Liner-Notes Track Ledger */
        <section
          key={`list-${page}`}
          className="rounded-2xl bg-white dark:bg-zinc-900 border border-stone-200/90 dark:border-zinc-800 overflow-hidden shadow-[0_2px_12px_rgba(0,0,0,0.03)] animate-ts-page"
        >
          {/* Desktop Editorial Ledger Header */}
          <div className="hidden md:flex items-center gap-3.5 px-4 py-2.5 bg-stone-50/85 dark:bg-zinc-950/55 border-b border-stone-100 dark:border-zinc-800 text-[11px] font-medium uppercase tracking-[0.06em] text-stone-400 dark:text-zinc-500 select-none">
            <VinylCheckButton
              variant="inline"
              checked={allPageSelected}
              onClick={() => toggleSelectAllOnPage()}
              ariaLabel={t('library.selectPageAll')}
            />
            <div className="w-6 shrink-0 text-right font-mono">#</div>
            <div className="flex-1 min-w-0 pl-[60px]">{t('library.colTrack')}</div>
            <div className="w-[144px] shrink-0">{t('library.colPlatform')}</div>
            <div className="w-[54px] shrink-0 text-right">{t('library.colDuration')}</div>
            <div className="w-[132px] shrink-0 text-right">{t('library.colActions')}</div>
          </div>

          <div className="divide-y divide-stone-100 dark:divide-zinc-800/85">
            {tracks.map((track, trackIdx) => {
              const rowNumber = (page - 1) * pageSize + trackIdx + 1;
              const isCurrentPlayer = playerTrack?.cacheKey === track.cacheKey;
              const isTrackPlaying = isCurrentPlayer && isPlaying;
              const isPreviewLoading = previewLoadingKey === track.cacheKey;
              const isSelected = selectedKeys.has(track.cacheKey);
              const allPlatforms = [
                track.platform,
                ...track.mappedPlatforms.filter((mp) => mp !== track.platform),
              ];
              const shownPlatforms = allPlatforms.slice(0, 5);
              const extraPlatforms = allPlatforms.length - shownPlatforms.length;
              const otherVersions = track.otherVersions ?? [];
              const isVersionsExpanded = Boolean(expandedVersionKeys[track.cacheKey]);
              const releaseYear = track.releaseDate?.slice(0, 4);
              const primaryArtist = track.artists[0] ?? '';

              return (
                <div key={track.cacheKey}>
                  <div
                    className={cn(
                      'group relative px-4 py-2.5 flex flex-col gap-2.5 md:flex-row md:items-center md:gap-3.5 transition-colors',
                      isSelected
                        ? 'bg-stone-100/80 dark:bg-zinc-800/55'
                        : isCurrentPlayer
                          ? 'bg-stone-50/95 dark:bg-zinc-800/40'
                          : 'hover:bg-stone-50/75 dark:hover:bg-zinc-800/30',
                    )}
                  >
                    {/* Subtle active playback rail indicator */}
                    {isCurrentPlayer && (
                      <span
                        aria-hidden="true"
                        className="absolute left-0 top-2 bottom-2 w-[3px] rounded-r-full bg-[#d85a2b] dark:bg-amber-400"
                      />
                    )}

                    {/* Col 1: Select + Row Index + Mini Vinyl Sleeve + Track Liner Notes */}
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <VinylCheckButton
                        variant="inline"
                        checked={isSelected}
                        onClick={(e) => toggleTrackSelection(track.cacheKey, trackIdx, e)}
                        ariaLabel={t('library.selectPageAll')}
                      />

                      <div className="hidden md:flex w-6 shrink-0 items-center justify-end">
                        {isTrackPlaying ? (
                          <AudioEqualizer playing />
                        ) : (
                          <span className="text-[11.5px] font-mono text-stone-400 dark:text-zinc-500 tabular-nums select-none">
                            {String(rowNumber).padStart(2, '0')}
                          </span>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => void handlePreviewTrack(track)}
                        disabled={isPreviewLoading}
                        aria-label={
                          isTrackPlaying
                            ? t('common.pausePreview')
                            : t('library.preview30s')
                        }
                        className="relative shrink-0 cursor-pointer focus:outline-none"
                      >
                        <VinylSleeveThumb
                          size="xs"
                          coverUrl={track.coverUrl}
                          title={track.title}
                          seed={`${track.title}:${primaryArtist}`}
                          isPlaying={isTrackPlaying}
                          overlay={
                            <span
                              className={cn(
                                'absolute inset-0 bg-stone-950/50 text-white flex items-center justify-center transition-opacity duration-150',
                                isTrackPlaying || isPreviewLoading
                                  ? 'opacity-100'
                                  : 'opacity-0 group-hover:opacity-100',
                              )}
                            >
                              {isPreviewLoading ? (
                                <Loader2 className="size-3.5 animate-spin" />
                              ) : isTrackPlaying ? (
                                <Pause className="size-3.5" />
                              ) : (
                                <Play className="size-3.5 translate-x-[0.5px]" />
                              )}
                            </span>
                          }
                        />
                      </button>

                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span
                            title={
                              track.isrc ? `${track.title} (ISRC: ${track.isrc})` : track.title
                            }
                            className={cn(
                              'text-[13.5px] font-semibold truncate',
                              isCurrentPlayer
                                ? 'text-[#b9481d] dark:text-amber-300'
                                : 'text-stone-900 dark:text-zinc-100',
                            )}
                          >
                            {track.title}
                          </span>
                          {track.versionType &&
                            track.versionType !== 'UNKNOWN' &&
                            track.versionType !== 'STUDIO' && (
                              <span className="ts-kraft-tag px-1.5 py-0.5 rounded text-[10px] font-medium leading-none shrink-0">
                                {getVersionLabel(track.versionType)}
                              </span>
                            )}
                          {releaseYear && /^\d{4}$/.test(releaseYear) && (
                            <span className="hidden sm:inline text-[10.5px] font-mono text-stone-400 dark:text-zinc-500 shrink-0 tabular-nums">
                              {releaseYear}
                            </span>
                          )}
                          {otherVersions.length > 0 && (
                            <button
                              type="button"
                              onClick={() => toggleExpandedVersions(track.cacheKey)}
                              className={cn(
                                'inline-flex items-center gap-0.5 h-5 px-1.5 rounded text-[10.5px] font-medium shrink-0 transition-colors cursor-pointer',
                                isVersionsExpanded
                                  ? 'bg-stone-900 text-white dark:bg-zinc-100 dark:text-zinc-900'
                                  : 'bg-stone-100 text-stone-600 hover:bg-stone-200/80 dark:bg-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-700',
                              )}
                            >
                              <Layers className="size-2.5 shrink-0" aria-hidden="true" />
                              <span>
                                {t('library.moreVersions', { count: otherVersions.length })}
                              </span>
                              <ChevronDown
                                className={cn(
                                  'size-2.5 transition-transform',
                                  isVersionsExpanded && 'rotate-180',
                                )}
                                aria-hidden="true"
                              />
                            </button>
                          )}
                          {track.isDead && (
                            <span
                              title={
                                localizeDeadDetail(track.deadReason, isEn) ||
                                t('library.markedAsUnavailable')
                              }
                              className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-rose-50 dark:bg-rose-950/45 text-rose-700 dark:text-rose-300 border border-rose-200/75 dark:border-rose-900/50 text-[10px] font-medium leading-none shrink-0"
                            >
                              <AlertTriangle className="size-2.5" aria-hidden="true" />
                              {t('library.unavailable')}
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-1.5 text-xs text-stone-500 dark:text-zinc-400 min-w-0">
                          {primaryArtist ? (
                            <button
                              type="button"
                              onClick={() => {
                                setArtistDrilldown(primaryArtist);
                                setAlbumDrilldown('');
                                setPage(1);
                              }}
                              className="truncate text-stone-600 dark:text-zinc-300 hover:text-stone-950 dark:hover:text-white hover:underline underline-offset-2 cursor-pointer"
                            >
                              {track.artists.join(' / ')}
                            </button>
                          ) : (
                            <span className="truncate">{t('common.unknownArtist')}</span>
                          )}
                          {track.album && (
                            <>
                              <span className="text-stone-300 dark:text-zinc-700 shrink-0">·</span>
                              <button
                                type="button"
                                onClick={() => {
                                  setAlbumDrilldown(track.album!);
                                  setPage(1);
                                }}
                                className="truncate text-stone-400 dark:text-zinc-500 hover:text-stone-800 dark:hover:text-zinc-200 hover:underline underline-offset-2 cursor-pointer"
                              >
                                {track.album}
                              </button>
                            </>
                          )}
                          {track.tags.slice(0, 3).map((tag) => (
                            <button
                              key={tag}
                              type="button"
                              onClick={() => {
                                setTagFilter(tag);
                                setPage(1);
                              }}
                              className="hidden sm:inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded text-[10px] bg-stone-100 dark:bg-zinc-800 text-stone-600 dark:text-zinc-300 hover:text-stone-900 dark:hover:text-zinc-100 shrink-0 cursor-pointer"
                            >
                              <Tag className="size-2.5 opacity-60" aria-hidden="true" />
                              {tag}
                            </button>
                          ))}
                        </div>
                        {track.matchedLyricSnippet && (
                          <div className="text-[11px] text-stone-500 dark:text-zinc-400 italic truncate">
                            {t('library.lyricMatchPrefix')} {track.matchedLyricSnippet}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Desktop aligned columns / Mobile compact wrap */}
                    <div className="flex items-center justify-between gap-2 pl-8 md:pl-0 md:contents">
                      {/* Col 2: Unified Cross-Platform Coverage */}
                      <div
                        className="md:w-[144px] shrink-0 flex items-center"
                        title={allPlatforms.map(getPlatformName).join(' / ')}
                      >
                        {allPlatforms.length === 1 ? (
                          <span className="inline-flex items-center gap-1.5 min-w-0">
                            <span className="inline-flex items-center justify-center size-5 rounded-full bg-white dark:bg-zinc-900 border border-stone-200/90 dark:border-zinc-700 shrink-0">
                              <PlatformLogo platform={track.platform} className="size-3" />
                            </span>
                            <span className="text-xs text-stone-600 dark:text-zinc-300 truncate">
                              {getPlatformName(track.platform)}
                            </span>
                          </span>
                        ) : (
                          <div className="inline-flex items-center gap-1.5">
                            <div className="inline-flex items-center -space-x-1.5 shrink-0">
                              {shownPlatforms.map((p, pIdx) => (
                                <span
                                  key={p}
                                  title={getPlatformName(p)}
                                  className={cn(
                                    'inline-flex items-center justify-center size-5.5 rounded-full bg-white dark:bg-zinc-900 ring-2 ring-white dark:ring-zinc-900',
                                    pIdx === 0
                                      ? 'border border-stone-400/90 dark:border-zinc-500 z-10'
                                      : 'border border-stone-200/90 dark:border-zinc-700',
                                  )}
                                >
                                  <PlatformLogo platform={p} className="size-3.5" />
                                </span>
                              ))}
                              {extraPlatforms > 0 && (
                                <span className="inline-flex items-center justify-center h-5.5 min-w-5.5 px-1 rounded-full bg-stone-100 dark:bg-zinc-800 ring-2 ring-white dark:ring-zinc-900 border border-stone-200 dark:border-zinc-700 text-[9.5px] font-mono text-stone-600 dark:text-zinc-300">
                                  +{extraPlatforms}
                                </span>
                              )}
                            </div>
                          </div>
                        )}
                      </div>

                      {/* Col 3: Duration */}
                      <div className="md:w-[54px] shrink-0 text-xs font-mono text-stone-400 dark:text-zinc-500 tabular-nums md:text-right">
                        {formatDuration(track.durationMs)}
                      </div>

                      {/* Col 4: Crisp Uniform Icon Actions */}
                      <div className="md:w-[132px] shrink-0 flex items-center md:justify-end gap-1">
                        <button
                          type="button"
                          disabled={organizing}
                          onClick={() =>
                            void handleOrganizeAction(
                              [track.cacheKey],
                              track.starred ? 'unstar' : 'star',
                            )
                          }
                          title={track.starred ? t('library.unstarAction') : t('library.starAction')}
                          aria-label={
                            track.starred ? t('library.unstarAction') : t('library.starAction')
                          }
                          className={cn(
                            'inline-grid place-items-center size-7 rounded-lg transition-colors cursor-pointer',
                            track.starred
                              ? 'text-amber-500 hover:bg-amber-50 dark:hover:bg-amber-950/40'
                              : 'text-stone-400 hover:text-amber-500 hover:bg-stone-100 dark:text-zinc-500 dark:hover:bg-zinc-800',
                          )}
                        >
                          <Star
                            className={cn('size-3.5', track.starred && 'fill-current')}
                            aria-hidden="true"
                          />
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            setTagModalTarget({ keys: [track.cacheKey], initialTags: track.tags })
                          }
                          title={t('library.editTagsBtn')}
                          aria-label={t('library.editTagsBtn')}
                          className="inline-grid place-items-center size-7 rounded-lg text-stone-400 hover:text-stone-900 hover:bg-stone-100 dark:text-zinc-500 dark:hover:text-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                        >
                          <Tag className="size-3.5" aria-hidden="true" />
                        </button>

                        <button
                          type="button"
                          onClick={() => void fetchLyricsForTrack(track, false)}
                          title={t('library.lyrics')}
                          aria-label={t('library.lyrics')}
                          className="inline-grid place-items-center size-7 rounded-lg text-stone-400 hover:text-stone-900 hover:bg-stone-100 dark:text-zinc-500 dark:hover:text-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                        >
                          <FileText className="size-3.5" aria-hidden="true" />
                        </button>

                        <TrackOpenLinks track={toCanonicalTrack(track)} compact />
                      </div>
                    </div>
                  </div>

                  {/* Inline Expandable Mini-Section: Alternate Versions */}
                  {isVersionsExpanded && otherVersions.length > 0 && (
                    <div className="bg-stone-50/80 dark:bg-zinc-950/55 border-t border-stone-100 dark:border-zinc-800/80 px-4 py-3 md:pl-20 space-y-2 animate-ts-panel">
                      <div className="text-[11px] font-medium text-stone-500 dark:text-zinc-400 flex items-center gap-1.5">
                        <Layers className="size-3 text-stone-500 dark:text-zinc-400" />
                        {t('library.alternateVersionsHeading', { count: otherVersions.length })}
                      </div>
                      <div className="space-y-1.5">
                        {otherVersions.map((variant) => {
                          const varDto = variantToTrackDto(track, variant);
                          const isVarCurrent = playerTrack?.cacheKey === variant.cacheKey;
                          const isVarPlaying = isVarCurrent && isPlaying;
                          const isVarLoading = previewLoadingKey === variant.cacheKey;
                          const varAllPlatforms = [
                            variant.platform,
                            ...variant.mappedPlatforms.filter((mp) => mp !== variant.platform),
                          ];
                          return (
                            <div
                              key={variant.cacheKey}
                              className={cn(
                                'rounded-xl border px-3 py-2 flex flex-col gap-2 md:flex-row md:items-center md:gap-3 bg-white dark:bg-zinc-900/90',
                                isVarCurrent
                                  ? 'border-stone-900/70 dark:border-zinc-200/70'
                                  : 'border-stone-200/80 dark:border-zinc-800',
                              )}
                            >
                              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                                <button
                                  type="button"
                                  onClick={() => void handlePreviewTrack(varDto)}
                                  disabled={isVarLoading}
                                  className="relative group/vthumb size-8 rounded-md overflow-hidden shrink-0 cursor-pointer"
                                >
                                  <CoverArt
                                    src={variant.coverUrl ?? track.coverUrl}
                                    alt={variant.title}
                                    className="size-8 rounded-md"
                                    iconClassName="size-3.5"
                                  />
                                  <span
                                    className={cn(
                                      'absolute inset-0 bg-stone-950/50 text-white flex items-center justify-center transition-opacity',
                                      isVarPlaying || isVarLoading
                                        ? 'opacity-100'
                                        : 'opacity-0 group-hover/vthumb:opacity-100',
                                    )}
                                  >
                                    {isVarLoading ? (
                                      <Loader2 className="size-3 animate-spin" />
                                    ) : isVarPlaying ? (
                                      <Pause className="size-3" />
                                    ) : (
                                      <Play className="size-3 translate-x-[0.5px]" />
                                    )}
                                  </span>
                                </button>
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-1.5 min-w-0">
                                    <span className="text-xs font-semibold text-stone-900 dark:text-zinc-100 truncate">
                                      {variant.title}
                                    </span>
                                    {variant.versionType &&
                                      variant.versionType !== 'UNKNOWN' &&
                                      variant.versionType !== 'STUDIO' && (
                                        <span className="ts-kraft-tag px-1.5 py-0.5 rounded text-[9.5px] font-medium leading-none shrink-0">
                                          {getVersionLabel(variant.versionType)}
                                        </span>
                                      )}
                                  </div>
                                  <div className="text-[11px] text-stone-500 dark:text-zinc-400 truncate">
                                    {variant.album || track.album || track.artists.join(' / ')}
                                  </div>
                                </div>
                              </div>

                              <div className="flex items-center gap-2.5 flex-wrap md:shrink-0">
                                <div
                                  className="inline-flex items-center -space-x-1"
                                  title={varAllPlatforms.map(getPlatformName).join(' / ')}
                                >
                                  {varAllPlatforms.slice(0, 4).map((p) => (
                                    <span
                                      key={p}
                                      className="inline-flex items-center justify-center size-5 rounded-full bg-white dark:bg-zinc-900 ring-1 ring-white dark:ring-zinc-900 border border-stone-200 dark:border-zinc-700"
                                    >
                                      <PlatformLogo platform={p} className="size-3" />
                                    </span>
                                  ))}
                                </div>
                                <span className="text-[11.5px] font-mono text-stone-400 dark:text-zinc-500 tabular-nums w-10 text-right">
                                  {formatDuration(variant.durationMs)}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => void fetchLyricsForTrack(varDto, false)}
                                  title={t('library.lyrics')}
                                  className="inline-grid place-items-center size-7 rounded-lg text-stone-400 hover:text-stone-900 hover:bg-stone-100 dark:text-zinc-500 dark:hover:text-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                                >
                                  <FileText className="size-3.5" aria-hidden="true" />
                                </button>
                                <TrackOpenLinks track={toCanonicalTrack(variant)} compact />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Pagination */}
      {total > 0 && (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between pt-1">
          <div className="text-xs text-slate-500 dark:text-zinc-400 tabular-nums">
            {t('library.tracksTotalPageOf', { total, page, totalPages })}
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            <Button
              variant="secondary"
              size="sm"
              disabled={page <= 1 || loading}
              onClick={() => goToPage(page - 1)}
            >
              <ChevronLeft className="size-3.5" aria-hidden="true" />
              {t('library.previous')}
            </Button>

            {/* Clickable page numbers with smart ellipsis */}
            <div className="hidden sm:flex items-center gap-1">
              {buildPageNumbers(page, totalPages).map((entry, idx) =>
                entry === 'ellipsis' ? (
                  <span
                    key={`ellipsis-${idx}`}
                    className="w-7 text-center text-xs text-slate-400 dark:text-zinc-500 select-none"
                  >
                    ...
                  </span>
                ) : (
                  <button
                    key={entry}
                    type="button"
                    disabled={loading}
                    onClick={() => goToPage(entry)}
                    aria-current={entry === page ? 'page' : undefined}
                    className={cn(
                      'min-w-8 h-8 px-2 rounded-lg text-xs font-mono tabular-nums transition-colors cursor-pointer disabled:opacity-50',
                      entry === page
                        ? 'bg-stone-900 text-white dark:bg-zinc-100 dark:text-zinc-900 font-semibold shadow-2xs'
                        : 'text-slate-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800',
                    )}
                  >
                    {entry}
                  </button>
                ),
              )}
            </div>

            <span className="sm:hidden px-2 text-xs font-medium text-slate-700 dark:text-zinc-300 tabular-nums">
              {t('library.label', { page, totalPages })}
            </span>

            <Button
              variant="secondary"
              size="sm"
              disabled={page >= totalPages || loading}
              onClick={() => goToPage(page + 1)}
            >
              {t('common.next')}
              <ChevronRight className="size-3.5" aria-hidden="true" />
            </Button>

            {/* Quick jump-to-page selector */}
            {totalPages > 1 && (
              <form
                onSubmit={handleJumpPageSubmit}
                className="inline-flex items-center gap-1.5 pl-2 ml-1 border-l border-slate-200 dark:border-zinc-800"
              >
                <span className="text-xs text-slate-500 dark:text-zinc-400">
                  {t('library.jumpToPage')}
                </span>
                <input
                  type="number"
                  min={1}
                  max={totalPages}
                  inputMode="numeric"
                  value={jumpPageInput}
                  onChange={(e) => setJumpPageInput(e.target.value)}
                  placeholder={String(page)}
                  aria-label={t('library.jumpToPage')}
                  className="w-14 h-8 px-2 rounded-lg border border-stone-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-mono tabular-nums text-center text-stone-900 dark:text-zinc-100 placeholder:text-stone-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-stone-500 focus:ring-2 focus:ring-stone-900/10 dark:focus:ring-zinc-100/15"
                />
                <span className="text-xs text-slate-400 dark:text-zinc-500 font-mono tabular-nums">
                  / {totalPages}
                </span>
                <Button
                  type="submit"
                  variant="secondary"
                  size="sm"
                  disabled={loading || !jumpPageInput.trim()}
                >
                  {t('library.jumpGo')}
                </Button>
              </form>
            )}
          </div>
        </div>
      )}
        </div>
      )}

      {/* Sticky Bottom 30s Audio Preview Hi-Fi Turntable/Amp Bar (portaled to body) */}
      {playerTrack &&
        createPortal(
          <div className="fixed bottom-4 left-4 right-4 lg:left-[268px] z-40 pointer-events-none flex justify-center">
            <div className="ts-hifi-dark-deck pointer-events-auto w-full max-w-4xl rounded-2xl px-4 py-2.5 text-stone-100 flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-4 animate-ts-player">
            <div
              key={playerTrack.cacheKey}
              className="flex items-center gap-3 min-w-0 sm:w-64 shrink-0 animate-ts-page"
            >
              {/* Spinning Mini Vinyl Disc */}
              <div
                className={cn(
                  'ts-vinyl-disc ts-vinyl-rotor w-11 h-11 shrink-0 grid place-items-center border border-white/10',
                  isPlaying && 'ts-vinyl-playing',
                )}
              >
                <div
                  className="w-[18px] h-[18px] rounded-full overflow-hidden grid place-items-center relative shadow-[0_0_0_1.5px_#111]"
                  style={
                    playerTrack.coverUrl
                      ? undefined
                      : { background: getVinylLabelBackground(playerTrack.title) }
                  }
                >
                  {playerTrack.coverUrl && (
                    <img
                      src={playerTrack.coverUrl}
                      alt=""
                      referrerPolicy="no-referrer"
                      className="absolute inset-0 w-full h-full object-cover" loading="lazy" decoding="async"
                    />
                  )}
                  <span className="relative z-10 w-[4px] h-[4px] rounded-full bg-stone-200 ring-1 ring-black/40" />
                </div>
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="text-[13px] font-semibold text-white truncate">
                    {playerTrack.title}
                  </span>
                  {playerSource && (
                    <span className="text-[9.5px] font-mono uppercase px-1.5 py-0.5 rounded bg-white/10 text-stone-300 shrink-0">
                      {playerSource === 'CACHE' ? t('library.cache') : playerSource}
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-stone-400 truncate">
                  {playerTrack.artists.join(' / ') || t('common.unknownArtist')}
                </p>
              </div>
            </div>

            {/* Tactile Hardware Play/Pause + Precision Amber Scrubber Groove */}
            <div className="flex items-center gap-3 flex-1 min-w-0">
              <button
                type="button"
                onClick={togglePlayerPlayPause}
                aria-label={isPlaying ? t('library.pause') : t('library.play')}
                className="size-8 rounded-full bg-gradient-to-b from-stone-100 to-stone-300 text-stone-950 grid place-items-center shrink-0 shadow-[0_2px_6px_rgba(0,0,0,0.45),inset_0_1px_0_#fff] hover:brightness-105 active:scale-95 transition-transform cursor-pointer"
              >
                {isPlaying ? (
                  <Pause className="size-3.5" />
                ) : (
                  <Play className="size-3.5 translate-x-[1px]" />
                )}
              </button>

              <div className="flex items-center gap-2.5 flex-1 min-w-0">
                <span
                  ref={progressTimeTextRef}
                  className="text-[11px] font-mono text-stone-300 tabular-nums w-9 text-right shrink-0"
                >
                  {formatLrcTime(displayedAudioTimeMs)}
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
                  onKeyDown={(e) => {
                    const liveMs = audioRef.current
                      ? Math.round(audioRef.current.currentTime * 1000)
                      : audioTimeMs;
                    if (e.key === 'ArrowRight') {
                      e.preventDefault();
                      seekAudioMs(Math.min(audioDurationMs, liveMs + 3_000));
                    } else if (e.key === 'ArrowLeft') {
                      e.preventDefault();
                      seekAudioMs(Math.max(0, liveMs - 3_000));
                    }
                  }}
                  className="relative py-2.5 flex-1 flex items-center cursor-pointer touch-none select-none group/bar focus-visible:outline-none"
                >
                  <div className="relative h-1.5 group-hover/bar:h-2 w-full rounded-full bg-[#0f0e0d] border border-[#3a3633] shadow-[inset_0_1px_2px_rgba(0,0,0,0.8)] transition-[height] duration-150">
                    <div
                      ref={progressFillRef}
                      className="h-full w-full origin-left rounded-full bg-gradient-to-r from-amber-600 to-amber-400 will-change-transform"
                      style={{ transform: `scaleX(${progressPct / 100})` }}
                    />
                    <span
                      ref={progressThumbRef}
                      className="pointer-events-none absolute inset-0 will-change-transform"
                      style={{ transform: `translate3d(${progressPct}%, 0, 0)` }}
                    >
                      <span
                        className={cn(
                          'absolute left-0 top-1/2 -translate-y-1/2 -translate-x-1/2 size-3 rounded-full bg-gradient-to-b from-white to-stone-400 shadow-[0_1px_4px_rgba(0,0,0,0.65)] transition-transform duration-100',
                          scrubTimeMs !== null
                            ? 'scale-120 opacity-100'
                            : 'scale-90 opacity-90 group-hover/bar:scale-110',
                        )}
                      />
                    </span>
                  </div>
                </div>

                <span className="text-[11px] font-mono text-stone-400 tabular-nums w-9 shrink-0">
                  {formatLrcTime(audioDurationMs)}
                </span>
              </div>
            </div>

            {/* Right controls: Volume + Lyrics + Close */}
            <div className="flex items-center justify-between sm:justify-end gap-2.5 shrink-0">
              {/* Volume Control */}
              <div className="flex items-center gap-1.5 pr-1 sm:border-r sm:border-white/10 sm:pr-2.5">
                <button
                  type="button"
                  onClick={toggleMute}
                  aria-label={effectiveVolume === 0 ? t('library.unmute') : t('library.mute')}
                  title={
                    effectiveVolume === 0
                      ? t('library.unmute')
                      : `${t('library.mute')} (${volumePct}%)`
                  }
                  className="size-7 rounded-lg inline-grid place-items-center text-stone-300 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                >
                  {effectiveVolume === 0 ? (
                    <VolumeX className="size-4 text-stone-500" />
                  ) : effectiveVolume <= 0.5 ? (
                    <Volume1 className="size-4" />
                  ) : (
                    <Volume2 className="size-4" />
                  )}
                </button>

                <div
                  ref={volumeBarRef}
                  role="slider"
                  tabIndex={0}
                  aria-label={t('library.volume')}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={volumePct}
                  aria-valuetext={`${volumePct}%`}
                  title={`${t('library.volume')} ${volumePct}%`}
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
                  onPointerCancel={(e) => {
                    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                      e.currentTarget.releasePointerCapture(e.pointerId);
                    }
                    draggingVolumeRef.current = false;
                    setDraggingVolume(false);
                  }}
                  onWheel={(e) => {
                    e.preventDefault();
                    const delta = e.deltaY < 0 ? 0.05 : -0.05;
                    applyVolumeLevel(effectiveVolume + delta);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
                      e.preventDefault();
                      applyVolumeLevel(effectiveVolume + 0.05);
                    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
                      e.preventDefault();
                      applyVolumeLevel(effectiveVolume - 0.05);
                    }
                  }}
                  className="relative py-2.5 w-16 flex items-center cursor-pointer touch-none select-none group/vol focus-visible:outline-none"
                >
                  <div className="relative h-1.5 group-hover/vol:h-2 w-full rounded-full bg-[#0f0e0d] border border-[#3a3633] transition-[height] duration-150">
                    <div
                      className="h-full rounded-full bg-stone-200"
                      style={{ width: `${volumePct}%` }}
                    />
                    <span
                      className={cn(
                        'pointer-events-none absolute top-1/2 -translate-y-1/2 -translate-x-1/2 size-2.5 rounded-full bg-white shadow-sm transition-transform duration-100',
                        draggingVolume
                          ? 'scale-115 opacity-100'
                          : 'scale-0 opacity-0 group-hover/vol:scale-100 group-hover/vol:opacity-100 group-focus-visible/vol:scale-100 group-focus-visible/vol:opacity-100',
                      )}
                      style={{ left: `${volumePct}%` }}
                    />
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void fetchLyricsForTrack(playerTrack, false)}
                  className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-lg bg-white/10 hover:bg-white/18 border border-white/15 text-[#faf9f5] text-[11.5px] font-medium transition-colors cursor-pointer"
                >
                  <FileText className="size-3.5" aria-hidden="true" />
                  {t('library.openLyrics')}
                </button>
                <button
                  type="button"
                  onClick={closePlayer}
                  aria-label={t('library.closePlayer')}
                  title={t('library.closePlayer')}
                  className="size-7 rounded-lg inline-grid place-items-center text-stone-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                >
                  <X className="size-4" />
                </button>
              </div>
            </div>
          </div>
        </div>,
          document.body,
        )}

      {/* Immersive Vinyl Gatefold Lyrics Sheet */}
      <LyricsSheetModal
        track={lyricsTrack}
        lyricsData={lyricsData}
        loading={lyricsLoading}
        isCurrentTrack={Boolean(lyricsTrack && playerTrack?.cacheKey === lyricsTrack.cacheKey)}
        isPlaying={isPlaying}
        isPreviewLoading={Boolean(lyricsTrack && previewLoadingKey === lyricsTrack.cacheKey)}
        audioTimeMs={displayedAudioTimeMs}
        audioDurationMs={audioDurationMs}
        audioRef={audioRef}
        showTranslation={showTranslation}
        onChangeShowTranslation={setShowTranslation}
        hasTranslations={hasTranslations}
        canonicalTrack={lyricsTrack ? toCanonicalTrack(lyricsTrack) : null}
        platformName={lyricsTrack ? getPlatformName(lyricsTrack.platform) : ''}
        versionLabel={
          lyricsTrack?.versionType &&
          lyricsTrack.versionType !== 'UNKNOWN' &&
          lyricsTrack.versionType !== 'STUDIO'
            ? getVersionLabel(lyricsTrack.versionType)
            : undefined
        }
        getLyricsSourceLabel={getLyricsSourceLabel}
        onTogglePreview={(tr) => void handlePreviewTrack(tr)}
        onRefresh={(tr) => void fetchLyricsForTrack(tr, true)}
        onClose={() => {
          lyricsReqIdRef.current += 1;
          setLyricsTrack(null);
          setLyricsData(null);
          setLyricsLoading(false);
        }}
      />
      {/* Alternate Versions Mini-Panel Modal (for Grid View) */}
      <Modal
        open={Boolean(versionsModalTrack)}
        onClose={() => setVersionsModalTrack(null)}
        size="lg"
        title={
          versionsModalTrack
            ? t('library.otherVersionsTitle', { title: versionsModalTrack.title })
            : ''
        }
        description={
          versionsModalTrack
            ? t('library.otherVersionsDesc', {
                count: versionsModalTrack.otherVersions?.length ?? 0,
              })
            : undefined
        }
      >
        {versionsModalTrack && (
          <div className="space-y-4">
            {/* Primary Version Card */}
            <div className="rounded-xl border border-stone-200/85 dark:border-zinc-800 bg-stone-50/75 dark:bg-zinc-900/70 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <CoverArt
                  src={versionsModalTrack.coverUrl}
                  alt={versionsModalTrack.title}
                  className="size-11 rounded-lg shrink-0"
                  iconClassName="size-4"
                />
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-sm font-semibold text-slate-900 dark:text-zinc-100 truncate">
                      {versionsModalTrack.title}
                    </span>
                    <Pill tone="info">{t('library.primaryVersion')}</Pill>
                    <VersionBadge version={versionsModalTrack.versionType} />
                  </div>
                  <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-zinc-400 flex-wrap">
                    <PlatformBadge platform={versionsModalTrack.platform} />
                    {versionsModalTrack.album && (
                      <span className="truncate max-w-[220px]">{versionsModalTrack.album}</span>
                    )}
                    {versionsModalTrack.durationMs && (
                      <span className="font-mono tabular-nums">
                        {formatDuration(versionsModalTrack.durationMs)}
                      </span>
                    )}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <Button
                  variant={
                    playerTrack?.cacheKey === versionsModalTrack.cacheKey && isPlaying
                      ? 'primary'
                      : 'secondary'
                  }
                  size="xs"
                  loading={previewLoadingKey === versionsModalTrack.cacheKey}
                  onClick={() => void handlePreviewTrack(versionsModalTrack)}
                >
                  {previewLoadingKey !== versionsModalTrack.cacheKey &&
                    (playerTrack?.cacheKey === versionsModalTrack.cacheKey && isPlaying ? (
                      <Pause className="size-3" aria-hidden="true" />
                    ) : (
                      <Headphones className="size-3" aria-hidden="true" />
                    ))}
                  {playerTrack?.cacheKey === versionsModalTrack.cacheKey && isPlaying
                    ? t('library.pause')
                    : t('library.preview30s2')}
                </Button>
                <Button
                  variant="ghost"
                  size="xs"
                  onClick={() => {
                    const target = versionsModalTrack;
                    setVersionsModalTrack(null);
                    void fetchLyricsForTrack(target, false);
                  }}
                >
                  <FileText className="size-3" aria-hidden="true" />
                  {t('library.lyrics')}
                </Button>
                <TrackOpenLinks track={toCanonicalTrack(versionsModalTrack)} compact />
              </div>
            </div>

            {/* Other Versions List */}
            <div className="space-y-2">
              <div className="text-xs font-medium text-slate-500 dark:text-zinc-400">
                {t('library.alternateVersionsHeading', {
                  count: versionsModalTrack.otherVersions?.length ?? 0,
                })}
              </div>
              <div className="divide-y divide-slate-200/80 dark:divide-zinc-800 rounded-xl border border-slate-200 dark:border-zinc-800 overflow-hidden bg-white dark:bg-zinc-900">
                {(versionsModalTrack.otherVersions ?? []).map((variant) => {
                  const varDto = variantToTrackDto(versionsModalTrack, variant);
                  const isVarCurrent = playerTrack?.cacheKey === variant.cacheKey;
                  const isVarPlaying = isVarCurrent && isPlaying;
                  const isVarLoading = previewLoadingKey === variant.cacheKey;
                  return (
                    <div
                      key={variant.cacheKey}
                      className="p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 hover:bg-slate-50/70 dark:hover:bg-zinc-800/40"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <CoverArt
                          src={variant.coverUrl ?? versionsModalTrack.coverUrl}
                          alt={variant.title}
                          className="size-10 rounded-lg shrink-0"
                          iconClassName="size-4"
                        />
                        <div className="min-w-0 space-y-1">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-[13px] font-medium text-slate-900 dark:text-zinc-100 truncate">
                              {variant.title}
                            </span>
                            <VersionBadge version={variant.versionType} />
                          </div>
                          <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-zinc-400 flex-wrap">
                            <PlatformBadge platform={variant.platform} />
                            {variant.album && (
                              <span className="truncate max-w-[200px]">{variant.album}</span>
                            )}
                            {variant.durationMs && (
                              <span className="font-mono tabular-nums">
                                {formatDuration(variant.durationMs)}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <Button
                          variant={isVarPlaying ? 'primary' : 'secondary'}
                          size="xs"
                          loading={isVarLoading}
                          onClick={() => void handlePreviewTrack(varDto)}
                        >
                          {!isVarLoading &&
                            (isVarPlaying ? (
                              <Pause className="size-3" aria-hidden="true" />
                            ) : (
                              <Headphones className="size-3" aria-hidden="true" />
                            ))}
                          {isVarPlaying ? t('library.pause') : t('library.preview30s2')}
                        </Button>
                        <Button
                          variant="ghost"
                          size="xs"
                          onClick={() => {
                            setVersionsModalTrack(null);
                            void fetchLyricsForTrack(varDto, false);
                          }}
                        >
                          <FileText className="size-3" aria-hidden="true" />
                          {t('library.lyrics')}
                        </Button>
                        <TrackOpenLinks track={toCanonicalTrack(variant)} compact />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </Modal>

      {/* Phase 7 Organization Modals */}
      <LibraryTagModal
        open={Boolean(tagModalTarget)}
        targetCount={tagModalTarget?.keys.length ?? 0}
        initialTags={tagModalTarget?.initialTags}
        existingLibraryTags={filtersMeta?.tags ?? []}
        submitting={organizing}
        onClose={() => setTagModalTarget(null)}
        onSubmit={async (action, tags) => {
          if (!tagModalTarget) return;
          await handleOrganizeAction(tagModalTarget.keys, action, tags);
        }}
      />

      <LibraryAddToPlaylistModal
        open={addToPlaylistOpen}
        targetCount={selectedKeys.size}
        accounts={accounts}
        submitting={organizing}
        onClose={() => setAddToPlaylistOpen(false)}
        onSubmit={handleAddSelectedToPlaylist}
        onNotify={onNotify}
      />

      <LibraryAutoTagModal
        open={autoTagModalOpen}
        selectedCount={selectedKeys.size}
        submitting={organizing}
        onClose={() => setAutoTagModalOpen(false)}
        onRun={handleRunAutoTag}
      />

      {/* Persistent hidden audio element unlocked synchronously within user click gestures */}
      <audio
        ref={audioRef}
        preload="auto"
        playsInline
        className="hidden"
        onLoadedMetadata={() => {
          if (primingAudioRef.current) return;
          const audio = audioRef.current;
          if (audio && Number.isFinite(audio.duration) && audio.duration > 0) {
            setAudioDurationMs(Math.round(audio.duration * 1000));
          }
        }}
        onTimeUpdate={() => {
          // Scrub bar + seconds label are driven via GPU-composited DOM refs in the rAF loop,
          // and LyricsSheetModal polls audioRef locally; only sync React state when paused.
          if (primingAudioRef.current || scrubTimeRef.current !== null) return;
          const audio = audioRef.current;
          if (audio && audio.paused) {
            setAudioTimeMs(Math.round(audio.currentTime * 1000));
          }
        }}
        onPlay={() => {
          if (primingAudioRef.current) return;
          setIsPlaying(true);
        }}
        onPause={() => {
          if (primingAudioRef.current) return;
          setIsPlaying(false);
        }}
        onEnded={() => {
          if (primingAudioRef.current) return;
          setIsPlaying(false);
          setAudioTimeMs(0);
        }}
        onError={() => {
          if (primingAudioRef.current) return;
          const session = playbackSessionRef.current;
          if (!session) return;
          handleMediaLoadFailure(session.reqId);
        }}
      />
    </div>
  );
}
