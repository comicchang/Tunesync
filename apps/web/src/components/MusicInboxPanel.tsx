import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Archive,
  Check,
  CheckSquare,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Inbox,
  LayoutGrid,
  List,
  ListPlus,
  Loader2,
  Music2,
  Pause,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Sparkles,
  Square,
  Trash2,
  Undo2,
  Upload,
  Volume1,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  isVideoPlatform,
  type InboxCaptureItemResultDto,
  type InboxFilterBucket,
  type InboxItemDto,
  type InboxMatchItemDto,
  type InboxMatchResultDto,
  type InboxSummaryCountsDto,
  type InboxTrackDto,
  type Platform,
  type PlatformAccountDto,
  type PlaylistSummary,
} from '@tunesync/shared';
import { api } from '../api';
import { formatDuration, getPlatformLabel, VersionBadge } from './Badges';
import { InboxSleeveEmblem } from './EmptyIllustrations';
import { PlatformLogo } from './PlatformLogos';
import {
  VinylCheckButton,
  VinylSleeveThumb,
  getVinylLabelBackground,
} from './TactileRecordPrimitives';
import {
  AlertBanner,
  AudioEqualizer,
  Button,
  Card,
  CardBody,
  EmptyState,
  Input,
  Modal,
  Pill,
  SegmentedControl,
  Select,
  Switch,
  cn,
} from './ui';
import { useI18n } from '../lib/i18n';

interface MusicInboxPanelProps {
  accounts: PlatformAccountDto[];
  onNotify: (msg: string, isError?: boolean) => void;
  onImmediateImport?: (rawInput: string) => void;
  onCountsChange?: (counts: InboxSummaryCountsDto) => void;
  refreshNonce?: number;
}

type TrackViewMode = 'grid' | 'list';
type PreviewSource = 'CACHE' | 'DEEZER' | 'ITUNES';

const RECENT_TARGETS_KEY = 'tunesync:inbox:recent-targets';
const VIEW_MODE_KEY = 'tunesync:inbox:view-mode';
const VOLUME_STORAGE_KEY = 'tunesync:library:volume';
const MUTED_STORAGE_KEY = 'tunesync:library:muted';
const CREATE_NEW_VALUE = '__CREATE_NEW__';
const GRID_PAGE_SIZE = 30;
const LIST_PAGE_SIZE = 50;

const FAVORITE_PLAYLIST_IDS = new Set([
  'spotify:liked_songs',
  'apple_music:favorite_songs',
  'apple_music:library_songs',
  'tidal:favorite_tracks',
  'qobuz:favorite_tracks',
  'navidrome:starred',
  'jellyfin:favorites',
  'plex:favorites',
  'deezer:loved',
  'LM',
  'LL',
  'liked',
  'loved',
]);

interface RecentTargetEntry {
  accountId: string;
  playlistId: string;
  playlistName: string;
}

function readRecentTargets(): RecentTargetEntry[] {
  try {
    const raw = window.localStorage.getItem(RECENT_TARGETS_KEY);
    return raw ? (JSON.parse(raw) as RecentTargetEntry[]) : [];
  } catch {
    return [];
  }
}

function saveRecentTarget(entry: RecentTargetEntry): void {
  try {
    const prev = readRecentTargets().filter(
      (x) => !(x.accountId === entry.accountId && x.playlistId === entry.playlistId),
    );
    window.localStorage.setItem(RECENT_TARGETS_KEY, JSON.stringify([entry, ...prev].slice(0, 8)));
  } catch {
    // ignore storage errors
  }
}

function readStoredViewMode(): TrackViewMode {
  try {
    const raw = window.localStorage.getItem(VIEW_MODE_KEY);
    if (raw === 'grid' || raw === 'list') return raw;
  } catch {
    // ignore
  }
  return 'grid';
}

function readStoredVolume(): number {
  try {
    const raw = window.localStorage.getItem(VOLUME_STORAGE_KEY);
    if (raw !== null) {
      const parsed = Number.parseFloat(raw);
      if (Number.isFinite(parsed) && parsed >= 0 && parsed <= 1) return parsed;
    }
  } catch {
    // ignore
  }
  return 1;
}

function readStoredMuted(): boolean {
  try {
    return window.localStorage.getItem(MUTED_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function formatMiniTime(ms: number): string {
  const sec = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function isWritableAccount(acc: PlatformAccountDto): boolean {
  if (isVideoPlatform(acc.platform)) return false;
  if (acc.authMode === 'public_only') return false;
  return true;
}

function isFavoritePlaylist(pl: PlaylistSummary): boolean {
  if (FAVORITE_PLAYLIST_IDS.has(pl.id)) return true;
  return /^(我喜欢|我喜欢的音乐|喜爱的歌曲|收藏的曲目|红心歌曲|liked songs|favorite tracks|favourite tracks|loved tracks)$/i.test(
    pl.name.trim(),
  );
}

function getDateBucket(ts: number): 'today' | 'yesterday' | 'earlier' {
  const now = new Date();
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startYesterday = startToday - 24 * 60 * 60 * 1000;
  if (ts >= startToday) return 'today';
  if (ts >= startYesterday) return 'yesterday';
  return 'earlier';
}

function InboxCoverArt({
  src,
  alt,
  className,
  iconClassName = 'size-5',
}: {
  src?: string | null;
  alt: string;
  className?: string;
  iconClassName?: string;
}) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  return (
    <div
      className={cn(
        'relative overflow-hidden bg-slate-100 dark:bg-zinc-800 flex items-center justify-center text-slate-400 dark:text-zinc-500 select-none',
        className,
      )}
    >
      {src && !failed ? (
        <img
          src={src}
          alt={alt}
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className="size-full object-cover"
        />
      ) : (
        <Music2 className={iconClassName} aria-hidden="true" />
      )}
    </div>
  );
}

function TactileLpSleeveVisual({
  coverUrl,
  title,
  seed,
  isPlaying,
  isLoading,
  isSelected,
  playTitle,
  onPlayClick,
}: {
  coverUrl?: string | null;
  title: string;
  seed: string;
  isPlaying: boolean;
  isLoading: boolean;
  isSelected: boolean;
  playTitle: string;
  onPlayClick: () => void;
}) {
  return (
    <div className="relative flex items-center justify-center py-1.5 px-1">
      <div className="relative w-full max-w-[184px] aspect-[1.26/1] flex items-center">
        {/* 180g Glossy Black Vinyl Disc with Micro-Grooves & Conic Specular Reflections */}
        <div
          aria-hidden="true"
          className={cn(
            'ts-vinyl-rotor absolute right-0 top-1/2 -translate-y-1/2 w-[74%] aspect-square rounded-full border border-black/80 shadow-[0_10px_20px_-4px_rgba(0,0,0,0.45),0_2px_6px_rgba(0,0,0,0.28)] transition-transform duration-300 ease-out grid place-items-center overflow-hidden',
            isPlaying
              ? 'translate-x-2.5 ts-vinyl-playing'
              : isSelected
                ? 'translate-x-2 group-hover:translate-x-3'
                : 'group-hover:translate-x-2.5',
          )}
          style={{
            backgroundImage: [
              'conic-gradient(from 28deg at 50% 50%, rgba(255,255,255,0) 0deg, rgba(255,255,255,0.22) 22deg, rgba(255,255,255,0) 48deg, rgba(255,255,255,0) 182deg, rgba(255,255,255,0.18) 206deg, rgba(255,255,255,0) 232deg)',
              'repeating-radial-gradient(circle at 50% 50%, #111214 0px, #111214 1.8px, #24272d 2.6px, #0d0e10 4px)',
            ].join(', '),
          }}
        >
          {/* Outer glossy vinyl rim highlight */}
          <span className="pointer-events-none absolute inset-0 rounded-full ring-1 ring-inset ring-white/15" />
          {/* Paper center label + spindle hole */}
          <div
            className="relative z-10 w-[34%] h-[34%] rounded-full grid place-items-center shadow-[0_0_0_2px_#0e0f11,inset_0_1px_2px_rgba(255,255,255,0.3)]"
            style={{ background: getVinylLabelBackground(seed) }}
          >
            <span className="size-1.5 rounded-full bg-stone-950 ring-1 ring-white/35" />
          </div>
        </div>

        {/* Physical Cardboard LP Jacket Sleeve */}
        <div className="relative z-10 w-[76%] aspect-square rounded-[4px] overflow-hidden bg-stone-200 dark:bg-zinc-800 border border-black/15 dark:border-white/10 shadow-[8px_12px_20px_-4px_rgba(0,0,0,0.42),2px_4px_8px_-1px_rgba(0,0,0,0.2)]">
          <InboxCoverArt
            src={coverUrl}
            alt={title}
            className="size-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.03]"
            iconClassName="size-8"
          />

          {/* Tactile cardboard left spine crease & top paper laminate highlight */}
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-0"
            style={{
              backgroundImage: [
                'linear-gradient(90deg, rgba(255,255,255,0.34) 0%, rgba(0,0,0,0.22) 3%, rgba(255,255,255,0.18) 5.5%, rgba(255,255,255,0) 11%)',
                'linear-gradient(180deg, rgba(255,255,255,0.16) 0%, rgba(255,255,255,0) 12%, rgba(0,0,0,0) 88%, rgba(0,0,0,0.18) 100%)',
              ].join(', '),
            }}
          />

          {/* Centered Machined Play/Pause Disc */}
          <button
            type="button"
            onClick={onPlayClick}
            disabled={isLoading}
            title={playTitle}
            className={cn(
              'absolute inset-0 m-auto size-10 rounded-full flex items-center justify-center border transition-all duration-150 cursor-pointer',
              isPlaying
                ? 'bg-[#191B1F]/92 border-[#D65427] text-white shadow-[0_6px_16px_rgba(214,84,39,0.45),inset_0_1px_0_rgba(255,255,255,0.2)] opacity-100 scale-100'
                : isLoading
                  ? 'bg-[#191B1F]/90 border-white/25 text-white shadow-[0_6px_16px_rgba(0,0,0,0.45)] opacity-100 scale-100'
                  : 'bg-[#191B1F]/82 hover:bg-[#191B1F] border-white/25 text-white shadow-[0_6px_16px_rgba(0,0,0,0.45),inset_0_1px_0_rgba(255,255,255,0.2)] opacity-0 group-hover:opacity-100 focus-visible:opacity-100 scale-90 group-hover:scale-100',
            )}
          >
            {isLoading ? (
              <Loader2 className="size-4 animate-spin" />
            ) : isPlaying ? (
              <Pause className="size-4" />
            ) : (
              <Play className="size-4 translate-x-[1px]" />
            )}
          </button>
        </div>
      </div>
    </div>
  );
}

function BoxSetStackCover({
  coverUrl,
  alt,
  expanded,
}: {
  coverUrl?: string | null;
  alt: string;
  expanded: boolean;
}) {
  return (
    <div className="relative w-[66px] h-[52px] shrink-0 select-none" aria-hidden="true">
      {/* Back vinyl peeking out further when expanded */}
      <div
        className={cn(
          'absolute right-0 top-1/2 -translate-y-1/2 size-[44px] rounded-full border border-black/80 shadow-[0_4px_10px_rgba(0,0,0,0.3)] transition-transform duration-300 grid place-items-center',
          expanded ? 'translate-x-1' : 'translate-x-0 group-hover/box:translate-x-0.5',
        )}
        style={{
          backgroundImage: [
            'conic-gradient(from 30deg, transparent 0deg, rgba(255,255,255,0.2) 25deg, transparent 52deg, transparent 185deg, rgba(255,255,255,0.16) 210deg, transparent 235deg)',
            'repeating-radial-gradient(circle at 50% 50%, #121316 0px, #121316 1.5px, #25282e 2.4px, #0d0e10 3.6px)',
          ].join(', '),
        }}
      >
        <span className="size-3.5 rounded-full bg-[#D65427]/90 ring-1 ring-black/70 grid place-items-center">
          <span className="size-1 rounded-full bg-stone-950" />
        </span>
      </div>
      {/* Middle inner slipcase layer */}
      <div className="absolute left-1.5 top-1 size-[44px] rounded-[4px] bg-[#DDD7CA] dark:bg-zinc-700 border border-black/15 shadow-xs rotate-[3deg]" />
      {/* Front physical LP Box-Set cover */}
      <div className="relative z-10 size-[48px] top-0.5 rounded-[4px] overflow-hidden bg-stone-200 dark:bg-zinc-800 border border-black/15 dark:border-white/10 shadow-[4px_6px_12px_-2px_rgba(0,0,0,0.34)]">
        <InboxCoverArt src={coverUrl} alt={alt} className="size-full object-cover" iconClassName="size-5" />
        <span
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              'linear-gradient(90deg, rgba(255,255,255,0.3) 0%, rgba(0,0,0,0.22) 6%, rgba(255,255,255,0.15) 11%, transparent 20%)',
          }}
        />
      </div>
    </div>
  );
}

export function MusicInboxPanel({
  accounts,
  onNotify,
  onImmediateImport,
  onCountsChange,
  refreshNonce = 0,
}: MusicInboxPanelProps) {
  const { t, isEn } = useI18n();

  const writableAccounts = useMemo(() => accounts.filter(isWritableAccount), [accounts]);

  // Capture input state
  const [captureInput, setCaptureInput] = useState('');
  const [capturing, setCapturing] = useState(false);
  const [lastCreatedId, setLastCreatedId] = useState<string | null>(null);
  const [duplicateNotice, setDuplicateNotice] = useState<{
    input: string;
    existingItemId: string;
    existingTitle: string;
  } | null>(null);

  // List, view mode & pagination state
  const [bucket, setBucket] = useState<InboxFilterBucket>('pending');
  const [viewMode, setViewMode] = useState<TrackViewMode>(readStoredViewMode);
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [items, setItems] = useState<InboxItemDto[]>([]);
  const [counts, setCounts] = useState<InboxSummaryCountsDto>({
    pendingItems: 0,
    needsInfoItems: 0,
    processedItems: 0,
    selectedTracks: 0,
    selectedItems: 0,
  });
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());
  const [pageByItemId, setPageByItemId] = useState<Record<string, number>>({});
  const [manualOpenId, setManualOpenId] = useState<string | null>(null);
  const [manualTitle, setManualTitle] = useState('');
  const [manualArtist, setManualArtist] = useState('');
  const [manualAlbum, setManualAlbum] = useState('');
  const [savingManual, setSavingManual] = useState(false);

  // Bottom 30s Audio Preview Mini-Player state (matching LibraryPage)
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const progressBarRef = useRef<HTMLDivElement | null>(null);
  const volumeBarRef = useRef<HTMLDivElement | null>(null);
  const scrubTimeRef = useRef<number | null>(null);
  const draggingVolumeRef = useRef(false);
  const previewSeqRef = useRef(0);

  const [playerTrack, setPlayerTrack] = useState<InboxTrackDto | null>(null);
  const [playerSource, setPlayerSource] = useState<PreviewSource | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [loadingPreviewTrackId, setLoadingPreviewTrackId] = useState<string | null>(null);
  const [audioTimeMs, setAudioTimeMs] = useState(0);
  const [audioDurationMs, setAudioDurationMs] = useState(30_000);
  const [scrubTimeMs, setScrubTimeMs] = useState<number | null>(null);
  const [volume, setVolume] = useState<number>(readStoredVolume);
  const [muted, setMuted] = useState<boolean>(readStoredMuted);
  const [draggingVolume, setDraggingVolume] = useState(false);

  // Commit modal state
  const [commitModalOpen, setCommitModalOpen] = useState(false);
  const [commitTrackIds, setCommitTrackIds] = useState<string[]>([]);
  const [targetAccountId, setTargetAccountId] = useState('');
  const [targetPlaylists, setTargetPlaylists] = useState<PlaylistSummary[]>([]);
  const [loadingTargetPlaylists, setLoadingTargetPlaylists] = useState(false);
  const [targetPlaylistId, setTargetPlaylistId] = useState('');
  const [newPlaylistName, setNewPlaylistName] = useState('');
  const [removeAfterCommit, setRemoveAfterCommit] = useState(true);
  const [matching, setMatching] = useState(false);
  const [matchResult, setMatchResult] = useState<InboxMatchResultDto | null>(null);
  const [chosenCandidateByRow, setChosenCandidateByRow] = useState<Record<string, string>>({});
  const [committing, setCommitting] = useState(false);
  const commitReqIdRef = useRef<string>('');

  const handleViewModeChange = (next: TrackViewMode) => {
    setViewMode(next);
    try {
      window.localStorage.setItem(VIEW_MODE_KEY, next);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(searchInput.trim()), 220);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  // Sync volume & mute to audio element and localStorage
  useEffect(() => {
    const audio = audioRef.current;
    if (audio) {
      audio.volume = muted ? 0 : volume;
      audio.muted = muted;
    }
  }, [volume, muted]);

  const applyVolumeLevel = useCallback((nextVol: number) => {
    const clamped = Math.max(0, Math.min(1, Number(nextVol.toFixed(2))));
    setVolume(clamped);
    setMuted(clamped === 0);
    try {
      window.localStorage.setItem(VOLUME_STORAGE_KEY, String(clamped));
      window.localStorage.setItem(MUTED_STORAGE_KEY, clamped === 0 ? '1' : '0');
    } catch {
      // ignore
    }
  }, []);

  const toggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      if (!next && volume === 0) {
        setVolume(0.7);
        try {
          window.localStorage.setItem(VOLUME_STORAGE_KEY, '0.7');
        } catch {
          // ignore
        }
      }
      try {
        window.localStorage.setItem(MUTED_STORAGE_KEY, next ? '1' : '0');
      } catch {
        // ignore
      }
      return next;
    });
  }, [volume]);

  const closePlayer = useCallback(() => {
    previewSeqRef.current += 1;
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
    setAudioDurationMs(30_000);
    setScrubTimeMs(null);
    setLoadingPreviewTrackId(null);
  }, []);

  useEffect(() => () => closePlayer(), [closePlayer]);

  const togglePlayerPlayPause = useCallback(() => {
    const audio = audioRef.current;
    if (!audio || !playerTrack) return;
    if (audio.paused) {
      void audio
        .play()
        .then(() => setIsPlaying(true))
        .catch(() => {
          setIsPlaying(false);
          onNotify(t('common.browserBlockedOrFailed'), true);
        });
    } else {
      audio.pause();
      setIsPlaying(false);
    }
  }, [playerTrack, onNotify, t]);

  const seekAudioMs = useCallback((targetMs: number) => {
    const audio = audioRef.current;
    if (!audio) return;
    const clamped = Math.max(0, Math.min(audioDurationMs, targetMs));
    audio.currentTime = clamped / 1000;
    setAudioTimeMs(clamped);
  }, [audioDurationMs]);

  const computeScrubMsFromClientX = useCallback(
    (clientX: number): number => {
      const bar = progressBarRef.current;
      if (!bar) return audioTimeMs;
      const rect = bar.getBoundingClientRect();
      if (rect.width <= 0) return audioTimeMs;
      const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      return Math.round(ratio * audioDurationMs);
    },
    [audioDurationMs, audioTimeMs],
  );

  const computeVolumeFromClientX = useCallback((clientX: number): number => {
    const bar = volumeBarRef.current;
    if (!bar) return volume;
    const rect = bar.getBoundingClientRect();
    if (rect.width <= 0) return volume;
    return Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
  }, [volume]);

  const loadInbox = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const res = await api.getInbox({
          bucket,
          q: debouncedSearch || undefined,
          page: 1,
          pageSize: 60,
        });
        setItems(res.items);
        setCounts(res.counts);
        onCountsChange?.(res.counts);
      } catch (err) {
        if (!silent) {
          onNotify(err instanceof Error ? err.message : String(err), true);
        }
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [bucket, debouncedSearch, onCountsChange, onNotify],
  );

  useEffect(() => {
    void loadInbox(false);
  }, [loadInbox, refreshNonce]);

  const hasParsingItems = useMemo(
    () => items.some((it) => it.parseStatus === 'PARSING'),
    [items],
  );

  useEffect(() => {
    if (!hasParsingItems) return;
    const timer = window.setInterval(() => {
      void loadInbox(true);
    }, 2000);
    return () => window.clearInterval(timer);
  }, [hasParsingItems, loadInbox]);

  useEffect(() => {
    if (!targetAccountId && writableAccounts.length > 0) {
      const recents = readRecentTargets();
      const recentMatch = recents.find((r) =>
        writableAccounts.some((a) => a.id === r.accountId),
      );
      setTargetAccountId(recentMatch?.accountId ?? writableAccounts[0]!.id);
    }
  }, [targetAccountId, writableAccounts]);

  useEffect(() => {
    if (!commitModalOpen || !targetAccountId) return;
    let active = true;
    setLoadingTargetPlaylists(true);
    setMatchResult(null);
    api
      .getPlaylists(targetAccountId)
      .then((list) => {
        if (!active) return;
        const editable = list.filter((p) => p.editable !== false);
        const usable = editable.length > 0 ? editable : list;
        const recents = readRecentTargets().filter((r) => r.accountId === targetAccountId);
        const recentRank = new Map(recents.map((r, idx) => [r.playlistId, idx]));

        const sorted = [...usable].sort((a, b) => {
          const aFav = isFavoritePlaylist(a) ? 0 : 1;
          const bFav = isFavoritePlaylist(b) ? 0 : 1;
          if (aFav !== bFav) return aFav - bFav;
          const aRec = recentRank.get(a.id) ?? 999;
          const bRec = recentRank.get(b.id) ?? 999;
          if (aRec !== bRec) return aRec - bRec;
          return 0;
        });

        setTargetPlaylists(sorted);
        setTargetPlaylistId((prev) => {
          if (prev === CREATE_NEW_VALUE) return prev;
          if (prev && sorted.some((p) => p.id === prev)) return prev;
          return sorted[0]?.id ?? CREATE_NEW_VALUE;
        });
      })
      .catch(() => {
        if (active) setTargetPlaylists([]);
      })
      .finally(() => {
        if (active) setLoadingTargetPlaylists(false);
      });
    return () => {
      active = false;
    };
  }, [commitModalOpen, targetAccountId]);

  const handleCapture = async (forceDuplicate = false, overrideRaw?: string) => {
    const raw = (overrideRaw ?? captureInput).trim();
    if (!raw) return;
    setCapturing(true);
    setDuplicateNotice(null);
    try {
      const res = await api.captureInbox({ rawInput: raw, forceDuplicate });
      if (res.createdCount > 0) {
        if (!overrideRaw) setCaptureInput('');
        const firstCreated = res.results.find((r) => r.outcome === 'created')?.item;
        setLastCreatedId(firstCreated?.id ?? null);
        onNotify(t('inbox.savedToast', { count: res.createdCount }));
        if (bucket !== 'pending') setBucket('pending');
        await loadInbox(true);
      }
      const dup: InboxCaptureItemResultDto | undefined = res.results.find(
        (r) => r.outcome === 'duplicate',
      );
      if (dup && dup.existingItemId) {
        setDuplicateNotice({
          input: dup.input,
          existingItemId: dup.existingItemId,
          existingTitle: dup.existingTitle || dup.input,
        });
        onNotify(t('inbox.duplicateToast', { title: dup.existingTitle || dup.input }));
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setCapturing(false);
    }
  };

  const handleUndoCapture = async () => {
    if (!lastCreatedId) return;
    const id = lastCreatedId;
    setLastCreatedId(null);
    try {
      await api.deleteInboxItem(id);
      await loadInbox(true);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    }
  };

  const handlePreviewTrack = async (trackRow: InboxTrackDto) => {
    if (playerTrack?.id === trackRow.id) {
      togglePlayerPlayPause();
      return;
    }

    const reqSeq = ++previewSeqRef.current;
    setLoadingPreviewTrackId(trackRow.id);
    try {
      let rawUrl = trackRow.track.previewUrl || null;
      let resolvedSource: PreviewSource = rawUrl ? 'CACHE' : 'DEEZER';

      if (!rawUrl) {
        const res = await api.getLibraryPreview({
          title: trackRow.track.title,
          artist: trackRow.track.artists[0],
          isrc: trackRow.track.isrc,
        });
        if (reqSeq !== previewSeqRef.current) return;
        rawUrl = res.previewUrl || null;
        if (res.source === 'ITUNES') resolvedSource = 'ITUNES';
        else if (res.source === 'DEEZER') resolvedSource = 'DEEZER';
        else resolvedSource = 'CACHE';
      }

      if (!rawUrl) {
        onNotify(t('library.no30sAudioPreview'), true);
        return;
      }

      const playableUrl = /dzcdn\.net/i.test(rawUrl)
        ? api.getLibraryPreviewStreamUrl(rawUrl)
        : rawUrl;
      const audio = audioRef.current;
      if (!audio) return;

      audio.pause();
      audio.src = playableUrl;
      audio.currentTime = 0;
      audio.volume = muted ? 0 : volume;
      audio.muted = muted;

      setPlayerTrack(trackRow);
      setPlayerSource(resolvedSource);
      setAudioTimeMs(0);
      setAudioDurationMs(30_000);
      setScrubTimeMs(null);

      await audio.play();
      if (reqSeq !== previewSeqRef.current) return;
      setIsPlaying(true);
    } catch (err) {
      if (reqSeq === previewSeqRef.current) {
        setIsPlaying(false);
        onNotify(err instanceof Error ? err.message : t('common.browserBlockedOrFailed'), true);
      }
    } finally {
      if (reqSeq === previewSeqRef.current) {
        setLoadingPreviewTrackId(null);
      }
    }
  };

  const toggleTrackSelected = async (item: InboxItemDto, tr: InboxTrackDto, nextSelected: boolean) => {
    setItems((prev) =>
      prev.map((it) =>
        it.id === item.id
          ? {
              ...it,
              lastViewedIndex: Math.max(it.lastViewedIndex, tr.sourceIndex + 1),
              tracks: it.tracks.map((row) =>
                row.id === tr.id ? { ...row, selected: nextSelected } : row,
              ),
            }
          : it,
      ),
    );
    try {
      const res = await api.patchInboxTracks({ trackIds: [tr.id], selected: nextSelected });
      setCounts(res.counts);
      onCountsChange?.(res.counts);
      if (item.totalTracks > 1 && tr.sourceIndex + 1 > item.lastViewedIndex) {
        void api.updateInboxItem(item.id, { lastViewedIndex: tr.sourceIndex + 1 }).catch(() => {});
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
      await loadInbox(true);
    }
  };

  const selectPendingInCard = async (item: InboxItemDto, batchLimit = 500) => {
    const pendingRows = item.tracks.filter(
      (tr) => tr.status === 'PENDING' || tr.status === 'VERIFYING',
    );
    const unselected = pendingRows.filter((tr) => !tr.selected).slice(0, batchLimit);
    const targetRows = unselected.length > 0 ? unselected : pendingRows.slice(0, batchLimit);
    const nextSelected = unselected.length > 0;
    if (targetRows.length === 0) return;
    try {
      const res = await api.patchInboxTracks({
        trackIds: targetRows.map((r) => r.id),
        selected: nextSelected,
      });
      setCounts(res.counts);
      onCountsChange?.(res.counts);
      await loadInbox(true);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    }
  };

  const selectedTrackIdsAcrossItems = useMemo(() => {
    const ids: string[] = [];
    for (const it of items) {
      for (const tr of it.tracks) {
        if (tr.selected && (tr.status === 'PENDING' || tr.status === 'VERIFYING')) {
          ids.push(tr.id);
        }
      }
    }
    return ids;
  }, [items]);

  const handleBulkTrackAction = async (
    trackIds: string[],
    patch: { selected?: boolean; action?: 'archive' | 'restore' },
  ) => {
    if (trackIds.length === 0) return;
    try {
      const res = await api.patchInboxTracks({ trackIds, ...patch });
      setCounts(res.counts);
      onCountsChange?.(res.counts);
      await loadInbox(true);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    }
  };

  const handleItemAction = async (itemId: string, action: 'archive' | 'restore') => {
    try {
      await api.updateInboxItem(itemId, { action });
      await loadInbox(true);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    }
  };

  const handleDeleteItem = async (itemId: string) => {
    try {
      await api.deleteInboxItem(itemId);
      if (lastCreatedId === itemId) setLastCreatedId(null);
      if (playerTrack?.itemId === itemId) closePlayer();
      await loadInbox(true);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    }
  };

  const handleRetryItem = async (itemId: string) => {
    try {
      await api.retryInboxItem(itemId);
      await loadInbox(true);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    }
  };

  const handleSaveManualTrack = async (itemId: string) => {
    if (!manualTitle.trim() || !manualArtist.trim()) return;
    setSavingManual(true);
    try {
      const artists = manualArtist
        .split(/[/、,，]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      await api.updateInboxItem(itemId, {
        title: manualTitle.trim(),
        manualTrack: {
          title: manualTitle.trim(),
          artists: artists.length > 0 ? artists : [manualArtist.trim()],
          ...(manualAlbum.trim() ? { album: manualAlbum.trim() } : {}),
        },
      });
      setManualOpenId(null);
      setManualTitle('');
      setManualArtist('');
      setManualAlbum('');
      await loadInbox(true);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setSavingManual(false);
    }
  };

  const openCommitModal = (trackIds: string[]) => {
    const capped = trackIds.slice(0, 500);
    if (capped.length === 0) return;
    setCommitTrackIds(capped);
    setMatchResult(null);
    setChosenCandidateByRow({});
    setNewPlaylistName('');
    commitReqIdRef.current = `inbox-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    setCommitModalOpen(true);
  };

  const handleRunMatch = async () => {
    if (!targetAccountId || commitTrackIds.length === 0) return;
    setMatching(true);
    try {
      const res = await api.matchInboxTracks({
        trackIds: commitTrackIds,
        targetAccountId,
        targetPlaylistId:
          targetPlaylistId && targetPlaylistId !== CREATE_NEW_VALUE ? targetPlaylistId : undefined,
        versionPolicy: 'PREFER_STUDIO',
        useAi: true,
        useMusicBrainz: false,
      });
      setMatchResult(res);
      const initialChoices: Record<string, string> = {};
      for (const item of res.items) {
        if (item.selectedCandidate?.track.trackId) {
          initialChoices[item.inboxTrackId] = item.selectedCandidate.track.trackId;
        } else if (item.status === 'ALREADY_EXISTS' && item.candidates[0]?.track.trackId) {
          initialChoices[item.inboxTrackId] = item.candidates[0].track.trackId;
        }
      }
      setChosenCandidateByRow(initialChoices);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setMatching(false);
    }
  };

  const committablePairs = useMemo(() => {
    if (!matchResult) return [];
    const pairs: Array<{ inboxTrackId: string; targetTrackId: string }> = [];
    for (const item of matchResult.items) {
      const chosenId = chosenCandidateByRow[item.inboxTrackId];
      if (chosenId) {
        pairs.push({ inboxTrackId: item.inboxTrackId, targetTrackId: chosenId });
      }
    }
    return pairs;
  }, [matchResult, chosenCandidateByRow]);

  const handleConfirmCommit = async () => {
    if (!targetAccountId || committablePairs.length === 0) return;
    const isCreatingNew = targetPlaylistId === CREATE_NEW_VALUE;
    if (isCreatingNew && !newPlaylistName.trim()) return;
    setCommitting(true);
    try {
      const res = await api.commitInboxTracks({
        targetAccountId,
        targetPlaylistId: isCreatingNew ? undefined : targetPlaylistId,
        createPlaylistName: isCreatingNew ? newPlaylistName.trim() : undefined,
        keepInInbox: !removeAfterCommit,
        requestId: commitReqIdRef.current,
        items: committablePairs,
      });
      saveRecentTarget({
        accountId: targetAccountId,
        playlistId: res.targetPlaylistId,
        playlistName: res.targetPlaylistName,
      });
      onNotify(res.message);
      setCommitModalOpen(false);
      await loadInbox(true);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setCommitting(false);
    }
  };

  const groupedItems = useMemo(() => {
    const groups: Record<'today' | 'yesterday' | 'earlier', InboxItemDto[]> = {
      today: [],
      yesterday: [],
      earlier: [],
    };
    for (const it of items) {
      groups[getDateBucket(it.createdAt)].push(it);
    }
    return groups;
  }, [items]);

  const renderSavedPlatformsStack = (platforms: Platform[]) => {
    if (!platforms || platforms.length === 0) return null;
    const label = platforms.map((p) => getPlatformLabel(p, isEn)).join(' / ');
    return (
      <span
        className="inline-flex items-center -space-x-1.5 shrink-0"
        title={t('inbox.savedInLibraryTitle', { platforms: label })}
      >
        {platforms.slice(0, 4).map((p) => (
          <span
            key={p}
            className="size-5 rounded-full bg-white dark:bg-zinc-900 ring-1 ring-slate-200 dark:ring-zinc-700 grid place-items-center shadow-2xs"
          >
            <PlatformLogo platform={p} className="size-3.5" />
          </span>
        ))}
      </span>
    );
  };

  const renderTrackStatusPill = (tr: InboxTrackDto) => {
    if (tr.status === 'ADDED') {
      return (
        <Pill tone="success">
          {t('inbox.statusAdded')}
          {tr.committedPlaylistName ? ` · ${tr.committedPlaylistName}` : ''}
        </Pill>
      );
    }
    if (tr.status === 'ALREADY_EXISTS') {
      return (
        <Pill tone="info">
          {t('inbox.statusExists')}
          {tr.committedPlaylistName ? ` · ${tr.committedPlaylistName}` : ''}
        </Pill>
      );
    }
    if (tr.status === 'ARCHIVED') return <Pill tone="neutral">{t('inbox.statusArchived')}</Pill>;
    if (tr.status === 'VERIFYING') return <Pill tone="warning">{t('inbox.statusVerifying')}</Pill>;
    if (tr.status === 'COMMITTING') return <Pill tone="info">{t('inbox.statusCommitting')}</Pill>;
    return null;
  };

  const favoritePlaylists = useMemo(
    () => targetPlaylists.filter((p) => isFavoritePlaylist(p)),
    [targetPlaylists],
  );
  const otherPlaylists = useMemo(
    () => targetPlaylists.filter((p) => !isFavoritePlaylist(p)),
    [targetPlaylists],
  );

  const displayedAudioTimeMs = scrubTimeMs ?? audioTimeMs;
  const progressPct =
    audioDurationMs > 0
      ? Math.max(0, Math.min(100, (displayedAudioTimeMs / audioDurationMs) * 100))
      : 0;
  const effectiveVolume = muted ? 0 : volume;
  const volumePct = Math.round(effectiveVolume * 100);

  return (
    <div className={cn('space-y-5 animate-ts-panel', playerTrack && 'pb-24')}>
      {/* Scheme 1A: Crisp Gallery-White Quick Drop Listening Slot */}
      <section className="rounded-2xl bg-white dark:bg-zinc-900 border border-[#E5E3DE] dark:border-zinc-800 shadow-[0_1px_3px_rgba(0,0,0,0.03)] p-3.5 sm:p-4 space-y-2.5">
        <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
          <div className="flex-1 flex items-center gap-2.5 rounded-xl bg-[#F8F7F4] dark:bg-zinc-950 border border-[#E2DFD7] dark:border-zinc-800 shadow-[inset_0_1px_2px_rgba(0,0,0,0.04)] px-3.5 py-2 focus-within:bg-white dark:focus-within:bg-zinc-950 focus-within:border-stone-400 dark:focus-within:border-zinc-600 transition-colors">
            <Music2 className="size-4 text-stone-400 dark:text-zinc-500 shrink-0" aria-hidden="true" />
            <textarea
              rows={1}
              value={captureInput}
              onChange={(e) => setCaptureInput(e.target.value)}
              placeholder={t('inbox.capturePlaceholder')}
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && captureInput.trim()) {
                  e.preventDefault();
                  void handleCapture(false);
                }
              }}
              className="w-full bg-transparent text-[13px] text-stone-900 dark:text-zinc-100 placeholder:text-stone-400 dark:placeholder:text-zinc-500 focus:outline-none resize-none leading-6 max-h-24"
            />
            <span className="hidden md:inline-flex items-center px-1.5 py-0.5 rounded bg-white dark:bg-zinc-900 border border-stone-200/80 dark:border-zinc-700 text-[10px] font-mono text-stone-400 dark:text-zinc-500 shrink-0 select-none">
              ⌘ ⏎
            </span>
          </div>

          <div className="flex items-center gap-2 justify-end shrink-0">
            {lastCreatedId && (
              <button
                type="button"
                onClick={() => void handleUndoCapture()}
                className="inline-flex items-center gap-1 text-xs text-stone-600 dark:text-zinc-300 hover:text-stone-900 dark:hover:text-zinc-100 hover:underline cursor-pointer px-1.5"
              >
                <Undo2 className="size-3.5" />
                {t('inbox.undoCapture')}
              </button>
            )}
            <Button
              variant="primary"
              size="sm"
              loading={capturing}
              disabled={!captureInput.trim()}
              onClick={() => void handleCapture(false)}
              className="h-10 px-4 rounded-xl"
            >
              {!capturing && <Plus className="size-3.5" />}
              {capturing ? t('inbox.savingBtn') : t('inbox.dropSlotBtn')}
            </Button>
            {onImmediateImport && (
              <Button
                variant="secondary"
                size="sm"
                disabled={!captureInput.trim() || capturing}
                onClick={() => onImmediateImport(captureInput.trim())}
                className="h-10 px-3.5 rounded-xl"
              >
                <Upload className="size-3.5" />
                {t('inbox.importNowBtn')}
              </Button>
            )}
          </div>
        </div>

        {duplicateNotice && (
          <AlertBanner
            tone="info"
            title={t('inbox.duplicateToast', { title: duplicateNotice.existingTitle })}
            action={
              <div className="flex items-center gap-1.5">
                <Button
                  variant="secondary"
                  size="xs"
                  onClick={() => {
                    const id = duplicateNotice.existingItemId;
                    setDuplicateNotice(null);
                    void handleItemAction(id, 'restore');
                  }}
                >
                  {t('inbox.requeueDuplicate')}
                </Button>
                <Button
                  variant="ghost"
                  size="xs"
                  onClick={() => {
                    const input = duplicateNotice.input;
                    setDuplicateNotice(null);
                    void handleCapture(true, input);
                  }}
                >
                  {t('inbox.duplicateKeepBoth')}
                </Button>
              </div>
            }
          />
        )}
      </section>

      {/* Filter Pills Ribbon + Search & Grid/List View Toggle */}
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2 flex-wrap">
          {(
            [
              { value: 'pending' as InboxFilterBucket, label: t('inbox.bucketPending'), count: counts.pendingItems },
              { value: 'needs_info' as InboxFilterBucket, label: t('inbox.bucketNeedsInfo'), count: counts.needsInfoItems },
              { value: 'processed' as InboxFilterBucket, label: t('inbox.bucketProcessed'), count: counts.processedItems },
            ] as const
          ).map((opt) => {
            const active = bucket === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => setBucket(opt.value)}
                className={cn(
                  'inline-flex items-center gap-2 h-8 px-3.5 rounded-full text-xs font-medium transition-all cursor-pointer',
                  active
                    ? 'bg-[#191B1F] text-white dark:bg-zinc-100 dark:text-zinc-900 shadow-xs'
                    : 'bg-[#EEEDE9] dark:bg-zinc-900 text-stone-600 dark:text-zinc-400 border border-[#E4E1D9] dark:border-zinc-800 hover:bg-[#E7E5DF] dark:hover:bg-zinc-800 hover:text-stone-900 dark:hover:text-zinc-100',
                )}
              >
                <span>{opt.label}</span>
                {opt.count > 0 && (
                  <span
                    className={cn(
                      'px-1.5 py-0.5 rounded-full text-[10.5px] font-mono leading-none tabular-nums',
                      active
                        ? 'bg-white/18 text-white dark:bg-zinc-900/18 dark:text-zinc-900'
                        : 'bg-white/80 dark:bg-zinc-800 text-stone-600 dark:text-zinc-300',
                    )}
                  >
                    {opt.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2 flex-1 sm:flex-initial justify-end flex-wrap">
          <div className="relative flex-1 sm:w-56">
            <Search className="size-3.5 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <Input
              size="sm"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder={t('inbox.searchPlaceholder')}
              className="pl-8 bg-white dark:bg-zinc-900 border-[#E5E3DE] dark:border-zinc-800"
            />
          </div>
          <div className="inline-flex items-center p-0.5 rounded-xl bg-white dark:bg-zinc-900 border border-[#E5E3DE] dark:border-zinc-800">
            <button
              type="button"
              onClick={() => handleViewModeChange('grid')}
              title={t('library.grid')}
              aria-pressed={viewMode === 'grid'}
              className={cn(
                'size-7 rounded-lg grid place-items-center transition-colors cursor-pointer',
                viewMode === 'grid'
                  ? 'bg-[#F0EFEA] dark:bg-zinc-800 text-stone-900 dark:text-zinc-100'
                  : 'text-stone-400 hover:text-stone-700 dark:hover:text-zinc-200',
              )}
            >
              <LayoutGrid className="size-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => handleViewModeChange('list')}
              title={t('library.list')}
              aria-pressed={viewMode === 'list'}
              className={cn(
                'size-7 rounded-lg grid place-items-center transition-colors cursor-pointer',
                viewMode === 'list'
                  ? 'bg-[#F0EFEA] dark:bg-zinc-800 text-stone-900 dark:text-zinc-100'
                  : 'text-stone-400 hover:text-stone-700 dark:hover:text-zinc-200',
              )}
            >
              <List className="size-3.5" aria-hidden="true" />
            </button>
          </div>
          {bucket === 'processed' && counts.processedItems > 0 && (
            <Button
              variant="ghost"
              size="sm"
              onClick={async () => {
                try {
                  const res = await api.clearProcessedInbox();
                  onNotify(t('inbox.clearedProcessedToast', { count: res.deletedItems }));
                  await loadInbox(true);
                } catch (err) {
                  onNotify(err instanceof Error ? err.message : String(err), true);
                }
              }}
            >
              <Trash2 className="size-3.5" />
              {t('inbox.clearProcessed')}
            </Button>
          )}
          <Button variant="ghost" size="sm" iconOnly onClick={() => void loadInbox(false)}>
            <RefreshCw className={cn('size-3.5', loading && 'animate-spin')} />
          </Button>
        </div>
      </div>

      {/* Inbox Items List */}
      {loading && items.length === 0 ? (
        <Card>
          <CardBody className="py-12 flex items-center justify-center gap-2 text-xs text-stone-500 dark:text-zinc-400">
            <Loader2 className="size-4 animate-spin" />
            {t('common.loading')}
          </CardBody>
        </Card>
      ) : items.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[#DFDCD4] dark:border-zinc-800 bg-white/75 dark:bg-zinc-900/50 px-6 py-12 flex flex-col items-center text-center gap-4">
          {/* Scheme 1A LP Sleeve + Peeking Black Vinyl Silhouette */}
          <div className="relative w-28 h-20 flex items-center justify-center select-none" aria-hidden="true">
            <div
              className="absolute right-2 size-[70px] rounded-full border border-black/30 shadow-[0_4px_12px_rgba(0,0,0,0.18)] grid place-items-center"
              style={{
                background:
                  'repeating-radial-gradient(circle at 50% 50%, #151618 0px, #151618 2px, #25272b 3px, #121315 4.5px)',
              }}
            >
              <span className="size-5 rounded-full bg-[#D65427]/90 grid place-items-center shadow-[0_0_0_2px_#141414]">
                <span className="size-1.5 rounded-full bg-stone-950" />
              </span>
            </div>
            <div className="relative z-10 -translate-x-3 size-[74px] rounded-[5px] bg-gradient-to-br from-[#F7F6F2] to-[#ECEAE2] dark:from-zinc-800 dark:to-zinc-900 border border-[#DBD7CD] dark:border-zinc-700 shadow-[3px_6px_14px_rgba(0,0,0,0.12)] grid place-items-center">
              <Music2 className="size-6 text-stone-400 dark:text-zinc-500" />
            </div>
          </div>

          <div className="space-y-1 max-w-md">
            <h3 className="text-[14.5px] font-semibold text-stone-800 dark:text-zinc-100">
              {bucket === 'pending' ? t('inbox.emptyPendingTitle') : t('inbox.emptyBucketTitle')}
            </h3>
            {bucket === 'pending' && (
              <p className="text-xs leading-relaxed text-stone-500 dark:text-zinc-400">
                {t('inbox.emptyPendingDesc')}
              </p>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-6">
          {(
            [
              { key: 'today' as const, label: t('inbox.groupToday') },
              { key: 'yesterday' as const, label: t('inbox.groupYesterday') },
              { key: 'earlier' as const, label: t('inbox.groupEarlier') },
            ] as const
          ).map((grp) => {
            const list = groupedItems[grp.key];
            if (list.length === 0) return null;
            const singleItems = list.filter(
              (it) => it.parseStatus === 'READY' && it.totalTracks === 1 && it.tracks[0],
            );
            const nonSingleItems = list.filter(
              (it) => !(it.parseStatus === 'READY' && it.totalTracks === 1 && it.tracks[0]),
            );
            const showSleeveGrid = viewMode === 'grid' && singleItems.length > 0;
            const showCompactList = viewMode === 'list' && singleItems.length > 0;
            const groupTrackTotal = list.reduce((sum, it) => sum + Math.max(1, it.totalTracks), 0);
            return (
              <section key={grp.key} className="space-y-3.5">
                {/* Group Header (Scheme 1A: 今天 · N 首) */}
                <div className="flex items-center gap-2 px-0.5">
                  <h3 className="text-[13px] font-semibold text-stone-800 dark:text-zinc-200 tracking-tight">
                    {grp.label}
                  </h3>
                  <span className="text-xs text-stone-400 dark:text-zinc-500 font-mono tabular-nums">
                    · {t('inbox.tracksCountBadge', { count: groupTrackTotal })}
                  </span>
                  {grp.key === 'today' && (
                    <span className="size-1.5 rounded-full bg-[#D65427]/70" aria-hidden="true" />
                  )}
                </div>

                {/* Scheme 1A: Record-Shop 3D LP Sleeve Listening Grid */}
                {showSleeveGrid && (
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4">
                    {singleItems.map((item) => {
                      const singleRow = item.tracks[0]!;
                      const isProcessed = item.pendingTracks === 0;
                      const isCurrentPlayer = playerTrack?.id === singleRow.id;
                      const isTrackPlaying = isCurrentPlayer && isPlaying;
                      const isPreviewLoading = loadingPreviewTrackId === singleRow.id;
                      const coverSrc = singleRow.track.coverUrl || item.coverUrl;
                      const artistLine =
                        singleRow.track.artists.join(' / ') || t('common.unknownArtist');

                      return (
                        <div
                          key={item.id}
                          className={cn(
                            'group relative rounded-2xl border p-3.5 flex flex-col justify-between gap-2.5 transition-all duration-200 bg-gradient-to-b from-white via-[#FCFBF8] to-[#F4F1EA] dark:from-zinc-900 dark:via-zinc-900 dark:to-zinc-950',
                            singleRow.selected
                              ? 'border-stone-900/85 dark:border-zinc-200/85 shadow-[0_12px_24px_-8px_rgba(24,18,12,0.22),inset_0_1px_0_rgba(255,255,255,0.95)] -translate-y-0.5'
                              : isCurrentPlayer
                                ? 'border-[#D65427]/75 shadow-[0_12px_24px_-8px_rgba(214,84,39,0.22),inset_0_1px_0_rgba(255,255,255,0.95)] -translate-y-0.5'
                                : 'border-[#DFDBD2] dark:border-zinc-800 shadow-[0_5px_14px_-6px_rgba(24,18,12,0.14),0_1px_2px_rgba(0,0,0,0.04),inset_0_1px_0_rgba(255,255,255,0.95)] dark:shadow-[0_6px_16px_-6px_rgba(0,0,0,0.5)] hover:border-stone-400/80 dark:hover:border-zinc-700 hover:-translate-y-1 hover:shadow-[0_16px_28px_-10px_rgba(24,18,12,0.2),0_4px_10px_-2px_rgba(0,0,0,0.06)]',
                            isProcessed && 'opacity-75',
                          )}
                        >
                          {/* Top Row: Circular Check Button Left + Hover Quick Actions Right */}
                          <div className="flex items-center justify-between gap-1 -mb-1 relative z-20">
                            {!isProcessed ? (
                              <button
                                type="button"
                                onClick={() =>
                                  void toggleTrackSelected(item, singleRow, !singleRow.selected)
                                }
                                aria-label={t('library.selectPageAll')}
                                aria-pressed={singleRow.selected}
                                className={cn(
                                  'size-5 rounded-full border grid place-items-center transition-all cursor-pointer shrink-0 shadow-[inset_0_1px_2px_rgba(0,0,0,0.08)]',
                                  singleRow.selected
                                    ? 'bg-[#191B1F] border-[#191B1F] text-white dark:bg-zinc-100 dark:border-zinc-100 dark:text-zinc-900 shadow-xs'
                                    : 'bg-white/90 dark:bg-zinc-900 border-stone-300 dark:border-zinc-600 text-transparent hover:border-stone-500 dark:hover:border-zinc-400',
                                )}
                              >
                                <Check className="size-3 stroke-[2.5]" />
                              </button>
                            ) : (
                              <span className="size-5" aria-hidden="true" />
                            )}

                            <div className="flex items-center gap-0.5 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:focus-within:opacity-100 transition-opacity">
                              <button
                                type="button"
                                onClick={() => openCommitModal([singleRow.id])}
                                title={t('inbox.addToPlaylistBtn')}
                                className="size-6 rounded-md inline-grid place-items-center text-stone-400 hover:text-stone-900 hover:bg-stone-200/60 dark:hover:text-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                              >
                                <ListPlus className="size-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  void handleItemAction(item.id, isProcessed ? 'restore' : 'archive')
                                }
                                title={isProcessed ? t('inbox.restoreBtn') : t('inbox.archiveBtn')}
                                className="size-6 rounded-md inline-grid place-items-center text-stone-400 hover:text-stone-900 hover:bg-stone-200/60 dark:hover:text-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                              >
                                {isProcessed ? (
                                  <RotateCcw className="size-3" />
                                ) : (
                                  <Archive className="size-3" />
                                )}
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleDeleteItem(item.id)}
                                title={t('common.delete')}
                                className="size-6 rounded-md inline-grid place-items-center text-stone-400 hover:text-rose-600 hover:bg-stone-200/60 dark:hover:bg-zinc-800 cursor-pointer"
                              >
                                <Trash2 className="size-3" />
                              </button>
                            </div>
                          </div>

                          {/* 3D Cardboard LP Jacket + Specular Glossy Vinyl Disc */}
                          <TactileLpSleeveVisual
                            coverUrl={coverSrc}
                            title={singleRow.track.title}
                            seed={`${singleRow.track.title}:${singleRow.track.artists[0] ?? ''}`}
                            isPlaying={isTrackPlaying}
                            isLoading={isPreviewLoading}
                            isSelected={singleRow.selected}
                            playTitle={isTrackPlaying ? t('library.pause') : t('reviews.playPreview')}
                            onPlayClick={() => void handlePreviewTrack(singleRow)}
                          />

                          {/* Metadata Footer */}
                          <div className="space-y-1 min-w-0 pt-0.5 border-t border-stone-200/60 dark:border-zinc-800/80">
                            <div className="flex items-center justify-between gap-2 min-w-0 pt-1.5">
                              <div
                                className="text-[13px] font-semibold text-stone-900 dark:text-zinc-100 truncate leading-snug"
                                title={singleRow.track.title}
                              >
                                {singleRow.track.title}
                              </div>
                              <div className="shrink-0 flex items-center gap-1">
                                {isTrackPlaying ? (
                                  <AudioEqualizer playing className="text-[#D65427]" />
                                ) : item.sourcePlatform ? (
                                  <PlatformLogo platform={item.sourcePlatform} className="size-3.5 opacity-85" />
                                ) : (
                                  <Music2 className="size-3.5 text-stone-300 dark:text-zinc-600" aria-hidden="true" />
                                )}
                              </div>
                            </div>

                            <div className="flex items-center justify-between gap-2 min-w-0">
                              <span
                                className="text-[11.5px] text-stone-500 dark:text-zinc-400 truncate"
                                title={artistLine}
                              >
                                {artistLine}
                              </span>
                              {singleRow.track.durationMs ? (
                                <span className="text-[11px] font-mono text-stone-400 dark:text-zinc-500 tabular-nums shrink-0">
                                  {formatDuration(singleRow.track.durationMs)}
                                </span>
                              ) : null}
                            </div>

                            {(singleRow.savedPlatforms.length > 0 || singleRow.status !== 'PENDING') && (
                              <div className="flex items-center gap-1.5 flex-wrap pt-1">
                                {renderSavedPlatformsStack(singleRow.savedPlatforms)}
                                {renderTrackStatusPill(singleRow)}
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Clean Gallery List View for single tracks when viewMode === 'list' */}
                {showCompactList && (
                  <div className="rounded-2xl bg-white dark:bg-zinc-900 border border-[#E5E3DE] dark:border-zinc-800 divide-y divide-stone-100 dark:divide-zinc-800/80 overflow-hidden shadow-[0_1px_2px_rgba(0,0,0,0.02)]">
                    {singleItems.map((item) => {
                      const singleRow = item.tracks[0]!;
                      const isProcessed = item.pendingTracks === 0;
                      const isTrackPlaying = playerTrack?.id === singleRow.id && isPlaying;
                      const isPreviewLoading = loadingPreviewTrackId === singleRow.id;
                      return (
                        <div
                          key={item.id}
                          className="px-4 py-2.5 flex items-center justify-between gap-3 flex-wrap sm:flex-nowrap hover:bg-[#FAF9F6] dark:hover:bg-zinc-800/40 transition-colors"
                        >
                          <div className="flex items-center gap-3 min-w-0 flex-1">
                            {!isProcessed && (
                              <VinylCheckButton
                                variant="inline"
                                checked={singleRow.selected}
                                onClick={() =>
                                  void toggleTrackSelected(item, singleRow, !singleRow.selected)
                                }
                                ariaLabel={t('library.selectPageAll')}
                              />
                            )}
                            <VinylSleeveThumb
                              size="xs"
                              coverUrl={singleRow.track.coverUrl || item.coverUrl}
                              title={singleRow.track.title}
                              seed={`${singleRow.track.title}:${singleRow.track.artists[0] ?? ''}`}
                              isPlaying={isTrackPlaying}
                              overlay={
                                <button
                                  type="button"
                                  onClick={() => void handlePreviewTrack(singleRow)}
                                  title={t('reviews.playPreview')}
                                  className={cn(
                                    'absolute inset-0 z-20 bg-black/45 text-white grid place-items-center transition-opacity cursor-pointer',
                                    isTrackPlaying || isPreviewLoading
                                      ? 'opacity-100'
                                      : 'opacity-0 group-hover/vinyl:opacity-100',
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
                              }
                            />
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2 flex-wrap">
                                {isTrackPlaying && (
                                  <AudioEqualizer playing className="text-[#D65427] shrink-0" />
                                )}
                                <span className="text-[13.5px] font-semibold text-stone-900 dark:text-zinc-100 truncate">
                                  {singleRow.track.title}
                                </span>
                                {renderTrackStatusPill(singleRow)}
                              </div>
                              <p className="text-xs text-stone-500 dark:text-zinc-400 truncate mt-0.5">
                                {[
                                  singleRow.track.artists.join(' / '),
                                  singleRow.track.album,
                                  item.sourcePlatform
                                    ? item.sourcePlatform === 'qishui'
                                      ? t('transfer.qishuiMusic')
                                      : getPlatformLabel(item.sourcePlatform, isEn)
                                    : null,
                                ]
                                  .filter(Boolean)
                                  .join(' · ')}
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 shrink-0 flex-wrap">
                            {renderSavedPlatformsStack(singleRow.savedPlatforms)}
                            {singleRow.track.durationMs && (
                              <span className="text-[11px] font-mono text-stone-400 dark:text-zinc-500 tabular-nums">
                                {formatDuration(singleRow.track.durationMs)}
                              </span>
                            )}
                            <Button
                              variant="secondary"
                              size="xs"
                              onClick={() => openCommitModal([singleRow.id])}
                            >
                              <ListPlus className="size-3.5" />
                              {t('inbox.addToPlaylistBtn')}
                            </Button>
                            <Button
                              variant="ghost"
                              size="xs"
                              iconOnly
                              title={isProcessed ? t('inbox.restoreBtn') : t('inbox.archiveBtn')}
                              onClick={() =>
                                void handleItemAction(item.id, isProcessed ? 'restore' : 'archive')
                              }
                            >
                              {isProcessed ? (
                                <RotateCcw className="size-3.5" />
                              ) : (
                                <Archive className="size-3.5" />
                              )}
                            </Button>
                            <Button
                              variant="ghost"
                              size="xs"
                              iconOnly
                              title={t('common.delete')}
                              onClick={() => void handleDeleteItem(item.id)}
                            >
                              <Trash2 className="size-3.5 text-stone-400 hover:text-rose-500" />
                            </Button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Multi-track Box Sets (Tactile Archival Slipcase Header + Open-Air 3D LP Sleeves) */}
                {nonSingleItems.length > 0 && (
                <div className="space-y-5">
                  {nonSingleItems.map((item) => {
                    const isExpanded = expandedIds.has(item.id);
                    const isManualOpen = manualOpenId === item.id;
                    const isProcessed = item.parseStatus === 'READY' && item.pendingTracks === 0;
                    const itemCover = item.coverUrl || item.tracks[0]?.track.coverUrl || null;
                    const isMultiTrack = item.parseStatus === 'READY' && item.totalTracks > 1;

                    const pageSize = viewMode === 'grid' ? GRID_PAGE_SIZE : LIST_PAGE_SIZE;
                    const currentPage = pageByItemId[item.id] ?? 1;
                    const totalPages = Math.max(1, Math.ceil(item.tracks.length / pageSize));
                    const safePage = Math.min(currentPage, totalPages);
                    const pagedTracks = item.tracks.slice(
                      (safePage - 1) * pageSize,
                      safePage * pageSize,
                    );

                    const toggleExpand = () => {
                      if (!isMultiTrack) return;
                      setExpandedIds((prev) => {
                        const next = new Set(prev);
                        if (next.has(item.id)) next.delete(item.id);
                        else next.add(item.id);
                        return next;
                      });
                    };

                    return (
                      <div key={item.id} className="space-y-4">
                        {/* Tactile Archival Box-Set Slipcase Rail (NOT a flat white SaaS box) */}
                        <div className="group/box relative rounded-2xl overflow-hidden bg-gradient-to-b from-[#F6F3EC] via-[#F0ECE3] to-[#E8E3D7] dark:from-zinc-900 dark:via-zinc-900 dark:to-zinc-950 border border-[#D8D2C5] dark:border-zinc-800 shadow-[0_8px_22px_-10px_rgba(32,24,14,0.22),0_1px_2px_rgba(0,0,0,0.05),inset_0_1px_0_rgba(255,255,255,0.9)] dark:shadow-[0_8px_24px_-10px_rgba(0,0,0,0.6),inset_0_1px_0_rgba(255,255,255,0.05)]">
                          {/* Subtle Left Archival Spine Accent Strip */}
                          <span
                            aria-hidden="true"
                            className="absolute inset-y-0 left-0 w-1 bg-gradient-to-b from-[#D65427] via-[#B8431B] to-[#8F3314] opacity-85"
                          />

                          {/* Main Slipcase Header Row */}
                          <div className="pl-4 pr-3.5 sm:pl-5 sm:pr-4 py-3.5 flex items-center justify-between gap-3 flex-wrap sm:flex-nowrap">
                            <div
                              onClick={isMultiTrack ? toggleExpand : undefined}
                              className={cn(
                                'flex items-center gap-3.5 min-w-0 flex-1',
                                isMultiTrack && 'cursor-pointer',
                              )}
                            >
                              {isMultiTrack ? (
                                <BoxSetStackCover
                                  coverUrl={itemCover}
                                  alt={item.title}
                                  expanded={isExpanded}
                                />
                              ) : (
                                <span className="size-11 rounded-xl bg-white/80 dark:bg-zinc-800 border border-[#DBD5C8] dark:border-zinc-700 shadow-2xs grid place-items-center text-stone-500 shrink-0">
                                  {item.parseStatus === 'PARSING' ? (
                                    <Loader2 className="size-4 animate-spin text-[#D65427]" />
                                  ) : (
                                    <Music2 className="size-4" />
                                  )}
                                </span>
                              )}

                              <div className="min-w-0 flex-1 space-y-1">
                                <div className="flex items-center gap-2 flex-wrap">
                                  {isMultiTrack && (
                                    <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-[#1F2126] text-[#F5F2EB] dark:bg-zinc-100 dark:text-zinc-900 font-mono text-[9.5px] font-semibold tracking-[0.12em] uppercase shrink-0">
                                      BOX SET
                                    </span>
                                  )}
                                  <span className="text-[14.5px] font-bold tracking-tight text-stone-900 dark:text-zinc-100 truncate">
                                    {item.title}
                                  </span>
                                  {item.parseStatus === 'PARSING' && (
                                    <Pill tone="info">{t('inbox.parsingBadge')}</Pill>
                                  )}
                                  {item.parseStatus === 'NEEDS_INFO' && (
                                    <Pill tone="warning">{t('inbox.needsInfoBadge')}</Pill>
                                  )}
                                  {item.totalTracks > 1 && (
                                    <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-mono font-semibold bg-white/75 dark:bg-zinc-800 text-stone-700 dark:text-zinc-300 border border-[#D8D2C5] dark:border-zinc-700 shadow-[inset_0_1px_0_rgba(255,255,255,0.8)]">
                                      {t('inbox.tracksCountBadge', { count: item.totalTracks })}
                                    </span>
                                  )}
                                </div>

                                {item.parseError && (
                                  <p className="text-xs text-amber-700 dark:text-amber-300 line-clamp-1">
                                    {item.parseError}
                                  </p>
                                )}

                                {item.totalTracks > 1 && (
                                  <div className="flex items-center gap-2.5 flex-wrap text-[11.5px] text-stone-500 dark:text-zinc-400">
                                    {(item.selectedTracks > 0 || item.lastViewedIndex > 0) && (
                                      <span>
                                        {item.lastViewedIndex > 0
                                          ? t('inbox.selectedProgressHint', {
                                              selected: item.selectedTracks,
                                              pos: item.lastViewedIndex,
                                            })
                                          : t('inbox.selectedOnlyHint', {
                                              selected: item.selectedTracks,
                                            })}
                                      </span>
                                    )}
                                    {item.sourcePlatform && (
                                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white/65 dark:bg-zinc-800/80 border border-[#DED8CB] dark:border-zinc-700/80 text-[11px] font-medium text-stone-600 dark:text-zinc-300">
                                        <PlatformLogo platform={item.sourcePlatform} className="size-3" />
                                        {item.sourcePlatform === 'qishui'
                                          ? t('transfer.qishuiMusic')
                                          : getPlatformLabel(item.sourcePlatform, isEn)}
                                      </span>
                                    )}
                                  </div>
                                )}
                              </div>
                            </div>

                            {/* Right Hardware Latch Controls */}
                            <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
                              {item.sourceUrl && (
                                <a
                                  href={item.sourceUrl}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="size-8 rounded-xl inline-grid place-items-center bg-white/75 hover:bg-white dark:bg-zinc-800 dark:hover:bg-zinc-700 border border-[#D7D1C4] dark:border-zinc-700 text-stone-500 hover:text-stone-900 dark:text-zinc-400 dark:hover:text-zinc-100 shadow-[0_1px_1px_rgba(0,0,0,0.04)] transition-colors"
                                >
                                  <ExternalLink className="size-3.5" />
                                </a>
                              )}

                              {item.parseStatus === 'NEEDS_INFO' && (
                                <>
                                  <Button
                                    variant="secondary"
                                    size="xs"
                                    onClick={() => {
                                      setManualOpenId(isManualOpen ? null : item.id);
                                      setManualTitle(item.title || '');
                                      setManualArtist('');
                                      setManualAlbum('');
                                    }}
                                  >
                                    {t('inbox.manualFillBtn')}
                                  </Button>
                                  {item.sourceUrl && (
                                    <Button
                                      variant="ghost"
                                      size="xs"
                                      onClick={() => void handleRetryItem(item.id)}
                                    >
                                      <RefreshCw className="size-3" />
                                      {t('inbox.retryParseBtn')}
                                    </Button>
                                  )}
                                </>
                              )}

                              {isMultiTrack && (
                                <button
                                  type="button"
                                  onClick={toggleExpand}
                                  className={cn(
                                    'h-8 px-3 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 border transition-all cursor-pointer shadow-[0_1px_2px_rgba(0,0,0,0.06)] active:translate-y-[0.5px]',
                                    isExpanded
                                      ? 'bg-white hover:bg-stone-50 dark:bg-zinc-800 dark:hover:bg-zinc-700 border-[#CFC8B9] dark:border-zinc-600 text-stone-800 dark:text-zinc-100'
                                      : 'bg-[#1F2126] hover:bg-[#2E3138] dark:bg-zinc-100 dark:hover:bg-white border-black/30 dark:border-zinc-200 text-white dark:text-zinc-900',
                                  )}
                                >
                                  {isExpanded ? (
                                    <ChevronDown className="size-3.5" />
                                  ) : (
                                    <ChevronRight className="size-3.5" />
                                  )}
                                  <span>
                                    {isExpanded ? t('inbox.collapsePickBtn') : t('inbox.expandPickBtn')}
                                  </span>
                                </button>
                              )}

                              {item.parseStatus === 'READY' && (
                                <button
                                  type="button"
                                  title={isProcessed ? t('inbox.restoreBtn') : t('inbox.archiveBtn')}
                                  onClick={() =>
                                    void handleItemAction(item.id, isProcessed ? 'restore' : 'archive')
                                  }
                                  className="size-8 rounded-xl inline-grid place-items-center bg-white/75 hover:bg-white dark:bg-zinc-800 dark:hover:bg-zinc-700 border border-[#D7D1C4] dark:border-zinc-700 text-stone-500 hover:text-stone-900 dark:text-zinc-400 dark:hover:text-zinc-100 shadow-[0_1px_1px_rgba(0,0,0,0.04)] transition-colors cursor-pointer"
                                >
                                  {isProcessed ? (
                                    <RotateCcw className="size-3.5" />
                                  ) : (
                                    <Archive className="size-3.5" />
                                  )}
                                </button>
                              )}

                              <button
                                type="button"
                                title={t('common.delete')}
                                onClick={() => void handleDeleteItem(item.id)}
                                className="size-8 rounded-xl inline-grid place-items-center bg-white/75 hover:bg-rose-50 dark:bg-zinc-800 dark:hover:bg-rose-950/60 border border-[#D7D1C4] hover:border-rose-300 dark:border-zinc-700 text-stone-400 hover:text-rose-600 shadow-[0_1px_1px_rgba(0,0,0,0.04)] transition-colors cursor-pointer"
                              >
                                <Trash2 className="size-3.5" />
                              </button>
                            </div>
                          </div>

                          {/* Integrated Lower Slipcase Control Rail (only when expanded) */}
                          {isExpanded && isMultiTrack && (
                            <div className="pl-4 pr-3.5 sm:pl-5 sm:pr-4 py-2 border-t border-[#DCD6C9] dark:border-zinc-800 bg-[#EAE5DA]/65 dark:bg-zinc-950/55 flex items-center justify-between gap-2 flex-wrap text-xs">
                              <div className="flex items-center gap-2 flex-wrap">
                                <button
                                  type="button"
                                  title={item.pendingTracks > 500 ? t('inbox.batchLimitHint') : undefined}
                                  onClick={() => void selectPendingInCard(item, 500)}
                                  className="h-7 px-2.5 rounded-lg bg-white/90 hover:bg-white dark:bg-zinc-800 dark:hover:bg-zinc-700 border border-[#D5CFC2] dark:border-zinc-700 text-[11.5px] font-medium text-stone-700 dark:text-zinc-200 shadow-[0_1px_1px_rgba(0,0,0,0.04)] cursor-pointer transition-colors"
                                >
                                  {item.pendingTracks > 500
                                    ? t('inbox.selectNextBatch', { count: 500 })
                                    : t('inbox.selectAllPending')}
                                </button>
                                {item.selectedTracks > 0 && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      openCommitModal(
                                        item.tracks
                                          .filter(
                                            (tr) =>
                                              tr.selected &&
                                              (tr.status === 'PENDING' || tr.status === 'VERIFYING'),
                                          )
                                          .map((tr) => tr.id),
                                      )
                                    }
                                    className="h-7 px-3 rounded-lg bg-[#D65427] hover:bg-[#C1481F] text-white text-[11.5px] font-semibold inline-flex items-center gap-1.5 shadow-xs cursor-pointer transition-colors"
                                  >
                                    <ListPlus className="size-3.5" />
                                    <span>
                                      {t('inbox.addToPlaylistBtn')} ({item.selectedTracks})
                                    </span>
                                  </button>
                                )}
                              </div>

                              {totalPages > 1 && (
                                <div className="inline-flex items-center gap-1 p-0.5 rounded-lg bg-white/80 dark:bg-zinc-900 border border-[#D5CFC2] dark:border-zinc-700 text-[11.5px] font-mono text-stone-600 dark:text-zinc-300">
                                  <button
                                    type="button"
                                    disabled={safePage <= 1}
                                    onClick={() =>
                                      setPageByItemId((p) => ({ ...p, [item.id]: safePage - 1 }))
                                    }
                                    className="size-6 rounded-md grid place-items-center hover:bg-stone-100 dark:hover:bg-zinc-800 disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
                                  >
                                    <ChevronLeft className="size-3.5" />
                                  </button>
                                  <span className="px-1.5 tabular-nums">
                                    {safePage} / {totalPages}
                                  </span>
                                  <button
                                    type="button"
                                    disabled={safePage >= totalPages}
                                    onClick={() =>
                                      setPageByItemId((p) => ({ ...p, [item.id]: safePage + 1 }))
                                    }
                                    className="size-6 rounded-md grid place-items-center hover:bg-stone-100 dark:hover:bg-zinc-800 disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
                                  >
                                    <ChevronRight className="size-3.5" />
                                  </button>
                                </div>
                              )}
                            </div>
                          )}

                          {/* Inline Manual Fill Form for NEEDS_INFO */}
                          {isManualOpen && (
                            <div className="px-4 py-3 border-t border-[#DCD6C9] dark:border-zinc-800 bg-white/80 dark:bg-zinc-950/60">
                              <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                                <Input
                                  size="sm"
                                  value={manualTitle}
                                  onChange={(e) => setManualTitle(e.target.value)}
                                  placeholder={t('inbox.manualTitlePlaceholder')}
                                />
                                <Input
                                  size="sm"
                                  value={manualArtist}
                                  onChange={(e) => setManualArtist(e.target.value)}
                                  placeholder={t('inbox.manualArtistPlaceholder')}
                                />
                                <Input
                                  size="sm"
                                  value={manualAlbum}
                                  onChange={(e) => setManualAlbum(e.target.value)}
                                  placeholder={t('inbox.manualAlbumPlaceholder')}
                                />
                                <Button
                                  variant="primary"
                                  size="sm"
                                  loading={savingManual}
                                  disabled={!manualTitle.trim() || !manualArtist.trim()}
                                  onClick={() => void handleSaveManualTrack(item.id)}
                                >
                                  <Check className="size-3.5" />
                                  {t('inbox.saveManualBtn')}
                                </Button>
                              </div>
                            </div>
                          )}
                        </div>

                        {/* Unboxed Freestanding 3D LP Sleeves Grid OR Clean Gallery List */}
                        {isExpanded && isMultiTrack && (
                          <div className="space-y-4">
                            {viewMode === 'grid' ? (
                              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4">
                                {pagedTracks.map((tr) => {
                                  const rowProcessed =
                                    tr.status === 'ADDED' ||
                                    tr.status === 'ALREADY_EXISTS' ||
                                    tr.status === 'ARCHIVED';
                                  const isCurrentPlayer = playerTrack?.id === tr.id;
                                  const isTrackPlaying = isCurrentPlayer && isPlaying;
                                  const isPreviewLoading = loadingPreviewTrackId === tr.id;
                                  const artistLine =
                                    tr.track.artists.join(' / ') || t('common.unknownArtist');

                                  return (
                                    <div
                                      key={tr.id}
                                      className={cn(
                                        'group relative rounded-2xl border p-3.5 flex flex-col justify-between gap-2.5 transition-all duration-200 bg-gradient-to-b from-white via-[#FCFBF8] to-[#F4F1EA] dark:from-zinc-900 dark:via-zinc-900 dark:to-zinc-950',
                                        tr.selected
                                          ? 'border-stone-900/85 dark:border-zinc-200/85 shadow-[0_12px_24px_-8px_rgba(24,18,12,0.22),inset_0_1px_0_rgba(255,255,255,0.95)] -translate-y-0.5'
                                          : isCurrentPlayer
                                            ? 'border-[#D65427]/75 shadow-[0_12px_24px_-8px_rgba(214,84,39,0.22),inset_0_1px_0_rgba(255,255,255,0.95)] -translate-y-0.5'
                                            : 'border-[#DFDBD2] dark:border-zinc-800 shadow-[0_5px_14px_-6px_rgba(24,18,12,0.14),0_1px_2px_rgba(0,0,0,0.04),inset_0_1px_0_rgba(255,255,255,0.95)] dark:shadow-[0_6px_16px_-6px_rgba(0,0,0,0.5)] hover:border-stone-400/80 dark:hover:border-zinc-700 hover:-translate-y-1 hover:shadow-[0_16px_28px_-10px_rgba(24,18,12,0.2),0_4px_10px_-2px_rgba(0,0,0,0.06)]',
                                        rowProcessed && 'opacity-65',
                                      )}
                                    >
                                      {/* Top Row: Circular Check Left + Track Index & Quick Actions Right */}
                                      <div className="flex items-center justify-between gap-1 -mb-1 relative z-20">
                                        {!rowProcessed ? (
                                          <button
                                            type="button"
                                            onClick={() =>
                                              void toggleTrackSelected(item, tr, !tr.selected)
                                            }
                                            aria-label={t('library.selectPageAll')}
                                            aria-pressed={tr.selected}
                                            className={cn(
                                              'size-5 rounded-full border grid place-items-center transition-all cursor-pointer shrink-0 shadow-[inset_0_1px_2px_rgba(0,0,0,0.08)]',
                                              tr.selected
                                                ? 'bg-[#191B1F] border-[#191B1F] text-white dark:bg-zinc-100 dark:border-zinc-100 dark:text-zinc-900 shadow-xs'
                                                : 'bg-white/90 dark:bg-zinc-900 border-stone-300 dark:border-zinc-600 text-transparent hover:border-stone-500 dark:hover:border-zinc-400',
                                            )}
                                          >
                                            <Check className="size-3 stroke-[2.5]" />
                                          </button>
                                        ) : (
                                          <span className="size-5" aria-hidden="true" />
                                        )}

                                        <div className="flex items-center gap-0.5">
                                          <span className="text-[10px] font-mono text-stone-400 dark:text-zinc-500 mr-0.5 group-hover:hidden">
                                            #{tr.sourceIndex + 1}
                                          </span>
                                          <div className="hidden group-hover:flex focus-within:flex items-center gap-0.5">
                                            <button
                                              type="button"
                                              onClick={() => openCommitModal([tr.id])}
                                              title={t('inbox.addToPlaylistBtn')}
                                              className="size-6 rounded-md inline-grid place-items-center text-stone-400 hover:text-stone-900 hover:bg-stone-200/60 dark:hover:text-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                                            >
                                              <ListPlus className="size-3.5" />
                                            </button>
                                            {tr.track.externalUrl && (
                                              <a
                                                href={tr.track.externalUrl}
                                                target="_blank"
                                                rel="noreferrer"
                                                className="size-6 rounded-md inline-grid place-items-center text-stone-400 hover:text-stone-800 dark:hover:text-zinc-200 hover:bg-stone-200/60 dark:hover:bg-zinc-800"
                                              >
                                                <ExternalLink className="size-3" />
                                              </a>
                                            )}
                                          </div>
                                        </div>
                                      </div>

                                      {/* 3D Cardboard LP Jacket + Specular Glossy Vinyl Disc */}
                                      <TactileLpSleeveVisual
                                        coverUrl={tr.track.coverUrl}
                                        title={tr.track.title}
                                        seed={`${tr.track.title}:${tr.track.artists[0] ?? ''}`}
                                        isPlaying={isTrackPlaying}
                                        isLoading={isPreviewLoading}
                                        isSelected={tr.selected}
                                        playTitle={isTrackPlaying ? t('library.pause') : t('reviews.playPreview')}
                                        onPlayClick={() => void handlePreviewTrack(tr)}
                                      />

                                      {/* Metadata Footer */}
                                      <div className="space-y-1 min-w-0 pt-0.5 border-t border-stone-200/60 dark:border-zinc-800/80">
                                        <div className="flex items-center justify-between gap-2 min-w-0 pt-1.5">
                                          <div
                                            className="text-[13px] font-semibold text-stone-900 dark:text-zinc-100 truncate leading-snug"
                                            title={tr.track.title}
                                          >
                                            {tr.track.title}
                                          </div>
                                          <div className="shrink-0 flex items-center gap-1">
                                            {isTrackPlaying ? (
                                              <AudioEqualizer playing className="text-[#D65427]" />
                                            ) : (
                                              <Music2 className="size-3.5 text-stone-300 dark:text-zinc-600" aria-hidden="true" />
                                            )}
                                          </div>
                                        </div>

                                        <div className="flex items-center justify-between gap-2 min-w-0">
                                          <span
                                            className="text-[11.5px] text-stone-500 dark:text-zinc-400 truncate"
                                            title={artistLine}
                                          >
                                            {artistLine}
                                          </span>
                                          {tr.track.durationMs && tr.track.durationMs > 0 ? (
                                            <span className="text-[11px] font-mono text-stone-400 dark:text-zinc-500 tabular-nums shrink-0">
                                              {formatDuration(tr.track.durationMs)}
                                            </span>
                                          ) : null}
                                        </div>

                                        {(tr.savedPlatforms.length > 0 || tr.status !== 'PENDING') && (
                                          <div className="flex items-center gap-1.5 flex-wrap pt-1">
                                            {renderSavedPlatformsStack(tr.savedPlatforms)}
                                            {renderTrackStatusPill(tr)}
                                          </div>
                                        )}
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            ) : (
                              /* Compact List View in its own clean recessed tray */
                              <div className="rounded-2xl bg-white dark:bg-zinc-900 border border-[#DFDBD2] dark:border-zinc-800 divide-y divide-stone-100 dark:divide-zinc-800/70 max-h-[520px] overflow-y-auto shadow-[0_3px_10px_-4px_rgba(0,0,0,0.06)]">
                                {pagedTracks.map((tr) => {
                                  const rowProcessed =
                                    tr.status === 'ADDED' ||
                                    tr.status === 'ALREADY_EXISTS' ||
                                    tr.status === 'ARCHIVED';
                                  const isCurrentPlayer = playerTrack?.id === tr.id;
                                  const isTrackPlaying = isCurrentPlayer && isPlaying;
                                  return (
                                    <div
                                      key={tr.id}
                                      className={cn(
                                        'px-4 py-2 flex items-center justify-between gap-3 text-xs hover:bg-[#FAF9F6] dark:hover:bg-zinc-800/50',
                                        isCurrentPlayer && 'bg-[#FBF4F0] dark:bg-zinc-800/45',
                                        rowProcessed && 'opacity-60',
                                      )}
                                    >
                                      <div className="flex items-center gap-2.5 min-w-0 flex-1">
                                        <VinylCheckButton
                                          variant="inline"
                                          checked={tr.selected}
                                          onClick={() => {
                                            if (!rowProcessed) {
                                              void toggleTrackSelected(item, tr, !tr.selected);
                                            }
                                          }}
                                          ariaLabel={t('library.selectPageAll')}
                                          className={rowProcessed ? 'opacity-40 pointer-events-none' : undefined}
                                        />
                                        <span className="w-6 font-mono text-[11px] text-stone-400 dark:text-zinc-500 text-right shrink-0">
                                          {tr.sourceIndex + 1}
                                        </span>
                                        <button
                                          type="button"
                                          onClick={() => void handlePreviewTrack(tr)}
                                          className="group/rowthumb relative size-9 rounded-md overflow-hidden shrink-0 cursor-pointer ring-1 ring-stone-200/80 dark:ring-zinc-700"
                                        >
                                          <InboxCoverArt
                                            src={tr.track.coverUrl}
                                            alt={tr.track.title}
                                            className="size-full"
                                            iconClassName="size-4"
                                          />
                                          <span
                                            className={cn(
                                              'absolute inset-0 bg-stone-950/45 text-white grid place-items-center transition-opacity',
                                              isCurrentPlayer || loadingPreviewTrackId === tr.id
                                                ? 'opacity-100'
                                                : 'opacity-0 group-hover/rowthumb:opacity-100',
                                            )}
                                          >
                                            {loadingPreviewTrackId === tr.id ? (
                                              <Loader2 className="size-3.5 animate-spin" />
                                            ) : isTrackPlaying ? (
                                              <Pause className="size-3.5" />
                                            ) : (
                                              <Play className="size-3.5 translate-x-[0.5px]" />
                                            )}
                                          </span>
                                        </button>
                                        <div className="min-w-0 flex-1">
                                          <div className="flex items-center gap-1.5 flex-wrap">
                                            {isTrackPlaying && (
                                              <AudioEqualizer
                                                playing
                                                className="text-[#D65427] shrink-0"
                                              />
                                            )}
                                            <span className="font-medium text-stone-800 dark:text-zinc-100 truncate">
                                              {tr.track.title}
                                            </span>
                                            <span className="text-stone-500 dark:text-zinc-400 truncate">
                                              {tr.track.artists.join(' / ')}
                                            </span>
                                            {renderTrackStatusPill(tr)}
                                          </div>
                                        </div>
                                      </div>
                                      <div className="flex items-center gap-2 shrink-0">
                                        {renderSavedPlatformsStack(tr.savedPlatforms)}
                                        {tr.track.durationMs && (
                                          <span className="font-mono text-[11px] text-stone-400 dark:text-zinc-500">
                                            {formatDuration(tr.track.durationMs)}
                                          </span>
                                        )}
                                        <button
                                          type="button"
                                          onClick={() => openCommitModal([tr.id])}
                                          title={t('inbox.addToPlaylistBtn')}
                                          className="text-stone-400 hover:text-stone-900 dark:hover:text-zinc-100 cursor-pointer"
                                        >
                                          <ListPlus className="size-3.5" />
                                        </button>
                                        {tr.track.externalUrl && (
                                          <a
                                            href={tr.track.externalUrl}
                                            target="_blank"
                                            rel="noreferrer"
                                            className="text-stone-400 hover:text-stone-700 dark:hover:text-zinc-200"
                                          >
                                            <ExternalLink className="size-3" />
                                          </a>
                                        )}
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            )}

                            {/* Bottom Mechanical Pagination Stepper */}
                            {totalPages > 1 && (
                              <div className="flex items-center justify-center gap-2 text-xs font-mono text-stone-500 dark:text-zinc-400 pt-1">
                                <Button
                                  variant="secondary"
                                  size="xs"
                                  disabled={safePage <= 1}
                                  onClick={() =>
                                    setPageByItemId((p) => ({ ...p, [item.id]: safePage - 1 }))
                                  }
                                >
                                  <ChevronLeft className="size-3.5" />
                                  {t('common.prevPage')}
                                </Button>
                                <span className="px-2 tabular-nums">
                                  {safePage} / {totalPages}
                                </span>
                                <Button
                                  variant="secondary"
                                  size="xs"
                                  disabled={safePage >= totalPages}
                                  onClick={() =>
                                    setPageByItemId((p) => ({ ...p, [item.id]: safePage + 1 }))
                                  }
                                >
                                  {t('common.nextPage')}
                                  <ChevronRight className="size-3.5" />
                                </Button>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
                )}
              </section>
            );
          })}
        </div>
      )}

      {/* Scheme 1A: Matte-Charcoal Bottom Floating Batch Action Dock */}
      {counts.selectedTracks > 0 && (
        <div
          className={cn(
            'sticky z-20 flex justify-center pointer-events-none',
            playerTrack ? 'bottom-[88px]' : 'bottom-4',
          )}
        >
          <div className="pointer-events-auto rounded-2xl bg-[#1F2125]/95 backdrop-blur-md text-white border border-white/10 shadow-[0_14px_34px_rgba(0,0,0,0.28)] px-4 py-2.5 flex items-center gap-3 flex-wrap justify-center animate-ts-player">
            <div className="text-xs font-medium flex items-center gap-2">
              <span className="size-2 rounded-full bg-[#D65427] shadow-[0_0_6px_rgba(214,84,39,0.7)] shrink-0" />
              <span>
                {t('inbox.selectionSummary', {
                  tracks: counts.selectedTracks,
                  items: counts.selectedItems,
                })}
              </span>
            </div>
            <span className="hidden sm:block h-4 w-px bg-white/15" aria-hidden="true" />
            <div className="flex items-center gap-2 flex-wrap justify-center">
              <button
                type="button"
                onClick={() => openCommitModal(selectedTrackIdsAcrossItems)}
                className="h-8 px-4 rounded-xl text-xs font-semibold bg-[#D65427] hover:bg-[#C3491F] text-white shadow-sm transition-colors cursor-pointer inline-flex items-center gap-1.5"
              >
                <ListPlus className="size-3.5" />
                {t('inbox.matchAndImportBtn')}
              </button>
              <button
                type="button"
                onClick={() => void handleBulkTrackAction(selectedTrackIdsAcrossItems, { action: 'archive' })}
                className="h-8 px-3 rounded-xl text-xs font-medium text-stone-200 hover:text-white bg-white/8 hover:bg-white/15 border border-white/10 transition-colors cursor-pointer inline-flex items-center gap-1.5"
              >
                <Archive className="size-3.5" />
                {t('inbox.archiveBtn')}
              </button>
              <button
                type="button"
                onClick={() => void handleBulkTrackAction(selectedTrackIdsAcrossItems, { selected: false })}
                className="h-8 px-2.5 rounded-xl text-xs font-medium text-stone-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
              >
                {t('inbox.clearSelection')}
              </button>
            </div>
          </div>
        </div>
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
            setAudioTimeMs(Math.round(audio.currentTime * 1000));
          }
        }}
        onEnded={() => {
          setIsPlaying(false);
          setAudioTimeMs(0);
        }}
        onError={() => {
          setIsPlaying(false);
          onNotify(t('common.browserBlockedOrFailed'), true);
        }}
      />

      {/* Sticky Bottom 30s Audio Preview Hi-Fi Turntable Bar (Portaled to body, matching LibraryPage) */}
      {playerTrack &&
        createPortal(
          <div className="fixed bottom-4 left-4 right-4 lg:left-[268px] z-40 pointer-events-none flex justify-center">
            <div className="ts-hifi-dark-deck pointer-events-auto w-full max-w-4xl rounded-2xl px-4 py-2.5 text-stone-100 flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-4 animate-ts-player">
              <div
                key={playerTrack.id}
                className="flex items-center gap-3 min-w-0 sm:w-64 shrink-0 animate-ts-page"
              >
                <div
                  className={cn(
                    'ts-vinyl-disc ts-vinyl-rotor w-11 h-11 shrink-0 grid place-items-center border border-white/10',
                    isPlaying && 'ts-vinyl-playing',
                  )}
                >
                  <div
                    className="w-[18px] h-[18px] rounded-full overflow-hidden grid place-items-center relative shadow-[0_0_0_1.5px_#111]"
                    style={
                      playerTrack.track.coverUrl
                        ? undefined
                        : { background: getVinylLabelBackground(playerTrack.track.title) }
                    }
                  >
                    {playerTrack.track.coverUrl && (
                      <img
                        src={playerTrack.track.coverUrl}
                        alt=""
                        referrerPolicy="no-referrer"
                        className="absolute inset-0 w-full h-full object-cover"
                      />
                    )}
                    <span className="relative z-10 w-[4px] h-[4px] rounded-full bg-stone-200 ring-1 ring-black/40" />
                  </div>
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="text-[13px] font-semibold text-white truncate">
                      {playerTrack.track.title}
                    </span>
                    {playerSource && (
                      <span className="text-[9.5px] font-mono uppercase px-1.5 py-0.5 rounded bg-white/10 text-stone-300 shrink-0">
                        {playerSource === 'CACHE' ? t('library.cache') : playerSource}
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-stone-400 truncate">
                    {playerTrack.track.artists.join(' / ') || t('common.unknownArtist')}
                  </p>
                </div>
              </div>

              {/* Play/Pause + Precision Amber Scrubber Groove */}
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
                  <span className="text-[11px] font-mono text-stone-300 tabular-nums w-9 text-right shrink-0">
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
                    <div className="relative h-1.5 group-hover/bar:h-2 w-full rounded-full bg-[#0f0e0d] border border-[#3a3633] shadow-[inset_0_1px_2px_rgba(0,0,0,0.8)] transition-[height] duration-150">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-amber-600 to-amber-400"
                        style={{ width: `${progressPct}%` }}
                      />
                      <span
                        className={cn(
                          'pointer-events-none absolute top-1/2 -translate-y-1/2 -translate-x-1/2 size-3 rounded-full bg-gradient-to-b from-white to-stone-400 shadow-[0_1px_4px_rgba(0,0,0,0.65)] transition-transform duration-100',
                          scrubTimeMs !== null
                            ? 'scale-120 opacity-100'
                            : 'scale-90 opacity-90 group-hover/bar:scale-110',
                        )}
                        style={{ left: `${progressPct}%` }}
                      />
                    </div>
                  </div>

                  <span className="text-[11px] font-mono text-stone-400 tabular-nums w-9 shrink-0">
                    {formatMiniTime(audioDurationMs)}
                  </span>
                </div>
              </div>

              {/* Right controls: Volume + Quick Add + Close */}
              <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0">
                <div className="flex items-center gap-1.5 pr-1 sm:border-r sm:border-white/10 sm:pr-2.5">
                  <button
                    type="button"
                    onClick={toggleMute}
                    aria-label={effectiveVolume === 0 ? t('library.unmute') : t('library.mute')}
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
                    <div className="relative h-1.5 w-full rounded-full bg-[#0f0e0d] border border-[#3a3633]">
                      <div
                        className="h-full rounded-full bg-stone-200"
                        style={{ width: `${volumePct}%` }}
                      />
                      <span
                        className={cn(
                          'pointer-events-none absolute top-1/2 -translate-y-1/2 -translate-x-1/2 size-2.5 rounded-full bg-white shadow-xs transition-opacity',
                          draggingVolume ? 'opacity-100' : 'opacity-0 group-hover/vol:opacity-100',
                        )}
                        style={{ left: `${volumePct}%` }}
                      />
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => openCommitModal([playerTrack.id])}
                  className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-lg bg-white/10 hover:bg-white/18 border border-white/15 text-[#faf9f5] text-[11.5px] font-medium transition-colors cursor-pointer"
                >
                  <ListPlus className="size-3.5" />
                  {t('inbox.addToPlaylistBtn')}
                </button>

                <button
                  type="button"
                  onClick={closePlayer}
                  aria-label={t('common.close')}
                  className="size-7 rounded-lg inline-grid place-items-center text-stone-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                >
                  <X className="size-4" />
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}

      {/* Add to Target Playlist Modal */}
      <Modal
        open={commitModalOpen}
        onClose={() => !committing && setCommitModalOpen(false)}
        title={t('inbox.commitModalTitle')}
        description={t('inbox.commitModalDesc', { count: commitTrackIds.length })}
        size="lg"
      >
        <div className="space-y-4">
          {writableAccounts.length === 0 ? (
            <AlertBanner tone="warning" title={t('inbox.noWritableAccounts')} />
          ) : (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-medium text-slate-600 dark:text-zinc-300">
                    {t('inbox.targetAccountLabel')}
                  </label>
                  <Select
                    size="sm"
                    value={targetAccountId}
                    onChange={(e) => {
                      setTargetAccountId(e.target.value);
                      setMatchResult(null);
                    }}
                  >
                    {writableAccounts.map((acc) => (
                      <option key={acc.id} value={acc.id}>
                        {acc.displayName} ({getPlatformLabel(acc.platform, isEn)})
                      </option>
                    ))}
                  </Select>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-medium text-slate-600 dark:text-zinc-300">
                    {t('inbox.targetPlaylistLabel')}
                  </label>
                  {loadingTargetPlaylists ? (
                    <div className="h-9 px-3 rounded-lg border border-slate-200 dark:border-zinc-800 flex items-center text-xs text-slate-400">
                      <Loader2 className="size-3.5 animate-spin mr-1.5" />
                      {t('common.loading')}
                    </div>
                  ) : (
                    <Select
                      size="sm"
                      value={targetPlaylistId}
                      onChange={(e) => {
                        setTargetPlaylistId(e.target.value);
                        setMatchResult(null);
                      }}
                    >
                      {favoritePlaylists.length > 0 && (
                        <optgroup label={t('inbox.favoriteGroupLabel')}>
                          {favoritePlaylists.map((pl) => (
                            <option key={pl.id} value={pl.id}>
                              ★ {pl.name}
                              {typeof pl.trackCount === 'number' ? ` (${pl.trackCount})` : ''}
                            </option>
                          ))}
                        </optgroup>
                      )}
                      {otherPlaylists.length > 0 && (
                        <optgroup label={t('inbox.otherPlaylistsLabel')}>
                          {otherPlaylists.map((pl) => (
                            <option key={pl.id} value={pl.id}>
                              {pl.name}
                              {typeof pl.trackCount === 'number' ? ` (${pl.trackCount})` : ''}
                            </option>
                          ))}
                        </optgroup>
                      )}
                      <option value={CREATE_NEW_VALUE}>{t('inbox.createNewOption')}</option>
                    </Select>
                  )}
                </div>
              </div>

              {targetPlaylistId === CREATE_NEW_VALUE && (
                <Input
                  size="sm"
                  value={newPlaylistName}
                  onChange={(e) => setNewPlaylistName(e.target.value)}
                  placeholder={t('inbox.newPlaylistPlaceholder')}
                />
              )}

              <div className="flex items-center justify-between gap-3 flex-wrap pt-1">
                <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-zinc-300">
                  <Switch checked={removeAfterCommit} onChange={setRemoveAfterCommit} />
                  <span>{t('inbox.removeAfterCommitLabel')}</span>
                </div>
                <Button
                  variant="secondary"
                  size="sm"
                  loading={matching}
                  disabled={!targetAccountId || loadingTargetPlaylists}
                  onClick={() => void handleRunMatch()}
                >
                  {!matching && <Sparkles className="size-3.5" />}
                  {matching ? t('inbox.matchingBtn') : t('inbox.startMatchBtn')}
                </Button>
              </div>

              {matchResult && (
                <div className="space-y-3 pt-2 border-t border-slate-100 dark:border-zinc-800">
                  <div className="text-xs font-medium text-slate-700 dark:text-zinc-300">
                    {t('inbox.matchSummary', {
                      matched: matchResult.summary.matched,
                      exists: matchResult.summary.alreadyExists,
                      review: matchResult.summary.needsReview,
                      notFound: matchResult.summary.notFound,
                    })}
                  </div>

                  <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 dark:divide-zinc-800 rounded-xl border border-slate-200/80 dark:border-zinc-800">
                    {matchResult.items.map((item: InboxMatchItemDto) => {
                      const chosenId = chosenCandidateByRow[item.inboxTrackId] ?? '';
                      return (
                        <div key={item.inboxTrackId} className="px-3.5 py-2.5 space-y-1.5 text-xs">
                          <div className="flex items-center justify-between gap-2">
                            <div className="min-w-0">
                              <span className="font-medium text-slate-900 dark:text-zinc-100">
                                {item.input.title}
                              </span>
                              <span className="text-slate-500 dark:text-zinc-400 ml-1.5">
                                {item.input.artists.join(' / ')}
                              </span>
                            </div>
                            <Pill
                              tone={
                                item.status === 'MATCHED'
                                  ? 'success'
                                  : item.status === 'ALREADY_EXISTS'
                                    ? 'info'
                                    : item.status === 'NEEDS_REVIEW'
                                      ? 'warning'
                                      : 'error'
                              }
                            >
                              {item.status}
                            </Pill>
                          </div>

                          {item.candidates.length > 0 && item.status !== 'ALREADY_EXISTS' && (
                            <div className="flex items-center gap-2">
                              <Select
                                size="sm"
                                value={chosenId}
                                onChange={(e) =>
                                  setChosenCandidateByRow((prev) => ({
                                    ...prev,
                                    [item.inboxTrackId]: e.target.value,
                                  }))
                                }
                              >
                                <option value="">{t('inbox.skipTrackOption')}</option>
                                {item.candidates.slice(0, 5).map((cand) => (
                                  <option key={cand.track.trackId} value={cand.track.trackId}>
                                    {cand.track.title} · {cand.track.artists.join(' / ')} ({Math.round(cand.score * 100)}%)
                                  </option>
                                ))}
                              </Select>
                              {item.selectedCandidate?.versionType && (
                                <VersionBadge version={item.selectedCandidate.versionType} />
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  <div className="flex justify-end gap-2 pt-1">
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={committing}
                      onClick={() => setCommitModalOpen(false)}
                    >
                      {t('common.cancel')}
                    </Button>
                    <Button
                      variant="primary"
                      size="sm"
                      loading={committing}
                      disabled={
                        committablePairs.length === 0 ||
                        (targetPlaylistId === CREATE_NEW_VALUE && !newPlaylistName.trim())
                      }
                      onClick={() => void handleConfirmCommit()}
                    >
                      {!committing && <Plus className="size-3.5" />}
                      {committing
                        ? t('inbox.committingBtn')
                        : t('inbox.confirmCommitBtn', { count: committablePairs.length })}
                    </Button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </Modal>
    </div>
  );
}
