import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  BadgeCheck,
  Ban,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  ListVideo,
  Music2,
  Play,
  RefreshCw,
  Search,
  SkipBack,
  SkipForward,
  Square,
  Video,
  X,
} from 'lucide-react';
import {
  isVideoPlatform,
  type CanonicalTrack,
  type PlatformAccountDto,
  type PlaylistSummary,
  type PreferredCreator,
  type SyncRuleDto,
  type VideoContentMode,
  type VideoLibraryItemDto,
  type VideoLibraryListResponseDto,
} from '@tunesync/shared';
import { api } from '../api';
import { formatDuration, PlatformBadge, VersionBadge } from '../components/Badges';
import { CreatorBroadcastEmblem } from '../components/EmptyIllustrations';
import { PlatformLogo } from '../components/PlatformLogos';
import { TrackOpenLinks } from '../components/TrackOpenLinks';
import { VideoEmbedPlayer, type VideoEmbedTarget } from '../components/VideoEmbedPlayer';
import {
  Button,
  EmptyState,
  Input,
  Modal,
  PageHeader,
  SegmentedControl,
  Select,
  Switch,
  cn,
  type SelectOption,
} from '../components/ui';
import { useI18n, type TranslationKey } from '../lib/i18n';

interface Props {
  accounts: PlatformAccountDto[];
  rules: SyncRuleDto[];
  onNotify: (msg: string, isError?: boolean) => void;
  onRefresh: () => Promise<void>;
  onNavigateAccounts: () => void;
  onExtractChapters?: (videoUrl: string) => void;
  embedded?: boolean;
}

type StatusFilter = 'all' | 'linked' | 'unlinked' | 'dead';

const STORAGE_KEY = 'tunesync:video-library-selection';

const VALID_PAGE_SIZES = [12, 24, 48, 96] as const;
const FRONTEND_PLAYLISTS_TTL_MS = 5 * 60 * 1000;
const FRONTEND_ITEMS_TTL_MS = 3 * 60 * 1000;

const videoPlaylistsCache = new Map<string, { data: PlaylistSummary[]; fetchedAt: number }>();
const videoItemsCache = new Map<
  string,
  { data: VideoLibraryListResponseDto; fetchedAt: number }
>();

function makeItemsCacheKey(accountId: string, playlistId: string): string {
  return `${accountId}:${playlistId}`;
}

function isAbortError(err: unknown): boolean {
  if (typeof DOMException !== 'undefined' && err instanceof DOMException) {
    return err.name === 'AbortError';
  }
  return err instanceof Error && err.name === 'AbortError';
}

interface SavedVideoLibrarySelection {
  accountId?: string;
  playlistId?: string;
  playlistByAccount?: Record<string, string>;
  statusFilter?: StatusFilter;
  pageSize?: number;
}

function buildPageNumbers(current: number, totalPages: number): Array<number | 'ellipsis'> {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, i) => i + 1);
  }
  const pages: Array<number | 'ellipsis'> = [1];
  const left = Math.max(2, current - 1);
  const right = Math.min(totalPages - 1, current + 1);
  if (left > 2) pages.push('ellipsis');
  for (let p = left; p <= right; p++) pages.push(p);
  if (right < totalPages - 1) pages.push('ellipsis');
  pages.push(totalPages);
  return pages;
}

const VALID_STATUS_FILTERS: StatusFilter[] = ['all', 'linked', 'unlinked', 'dead'];

function loadSavedSelection(): SavedVideoLibrarySelection {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as SavedVideoLibrarySelection) : {};
  } catch {
    return {};
  }
}

function saveSelection(patch: Partial<SavedVideoLibrarySelection>): void {
  try {
    const prev = loadSavedSelection();
    const next: SavedVideoLibrarySelection = {
      ...prev,
      ...patch,
      playlistByAccount: {
        ...(prev.playlistByAccount ?? {}),
        ...(patch.playlistByAccount ?? {}),
      },
    };
    if (patch.accountId && patch.playlistId) {
      next.playlistByAccount = {
        ...(next.playlistByAccount ?? {}),
        [patch.accountId]: patch.playlistId,
      };
    }
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
}

function getVideoUrl(track: CanonicalTrack): string {
  if (track.externalUrl) return track.externalUrl;
  if (track.platform === 'bilibili') {
    return `https://www.bilibili.com/video/${encodeURIComponent(track.trackId)}`;
  }
  return `https://www.youtube.com/watch?v=${encodeURIComponent(track.trackId)}`;
}

function padTapeNumber(num: number): string {
  return String(Math.max(1, num)).padStart(2, '0');
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return (
    tag === 'INPUT' ||
    tag === 'TEXTAREA' ||
    tag === 'SELECT' ||
    target.isContentEditable
  );
}

const VHS_SPINE_BORDER_CLASSES = [
  'border-r-[#d85a2b]',
  'border-r-[#c2842a]',
  'border-r-[#26664c]',
] as const;

export function VideoLibraryPage({
  accounts,
  rules,
  onNotify,
  onRefresh,
  onNavigateAccounts,
  onExtractChapters,
  embedded = false,
}: Props) {
  const { t } = useI18n();
  const videoAccounts = useMemo(() => {
    const ruleAccIds = new Set<string>();
    for (const r of rules) {
      ruleAccIds.add(r.targetAccountId);
      ruleAccIds.add(r.sourceAccountId);
      for (const s of r.extraSources ?? []) ruleAccIds.add(s.accountId);
    }
    return accounts
      .filter((a) => isVideoPlatform(a.platform))
      .sort((a, b) => Number(ruleAccIds.has(b.id)) - Number(ruleAccIds.has(a.id)));
  }, [accounts, rules]);

  const [selectedAccountId, setSelectedAccountId] = useState<string>(() => {
    const saved = loadSavedSelection();
    return saved.accountId ?? '';
  });
  const [playlists, setPlaylists] = useState<PlaylistSummary[]>(() => {
    const saved = loadSavedSelection();
    return saved.accountId ? (videoPlaylistsCache.get(saved.accountId)?.data ?? []) : [];
  });
  const [loadingPlaylists, setLoadingPlaylists] = useState(false);
  const [selectedPlaylistId, setSelectedPlaylistId] = useState<string>(() => {
    const saved = loadSavedSelection();
    if (saved.accountId && saved.playlistByAccount?.[saved.accountId]) {
      return saved.playlistByAccount[saved.accountId]!;
    }
    return saved.playlistId ?? '';
  });

  const [libraryData, setLibraryData] = useState<VideoLibraryListResponseDto | null>(() => {
    const saved = loadSavedSelection();
    const accId = saved.accountId ?? '';
    const plId = (accId && saved.playlistByAccount?.[accId]) || saved.playlistId || '';
    return accId && plId ? (videoItemsCache.get(makeItemsCacheKey(accId, plId))?.data ?? null) : null;
  });
  const [loadingItems, setLoadingItems] = useState<boolean>(() => {
    const saved = loadSavedSelection();
    const accId = saved.accountId ?? '';
    const plId = (accId && saved.playlistByAccount?.[accId]) || saved.playlistId || '';
    return Boolean(accId && plId && !videoItemsCache.has(makeItemsCacheKey(accId, plId)));
  });
  const [itemsErrorKey, setItemsErrorKey] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>(() => {
    const saved = loadSavedSelection().statusFilter;
    return saved && VALID_STATUS_FILTERS.includes(saved) ? saved : 'all';
  });
  const [searchText, setSearchText] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(() => {
    const saved = loadSavedSelection().pageSize;
    return saved && (VALID_PAGE_SIZES as readonly number[]).includes(saved) ? saved : 24;
  });
  const [jumpPageInput, setJumpPageInput] = useState('');

  // Desktop VCR Deck active tape & inline playback state
  const [activeVideoId, setActiveVideoId] = useState<string | null>(null);
  const [isDeckPlaying, setIsDeckPlaying] = useState(false);
  const deckSectionRef = useRef<HTMLElement | null>(null);

  // Replace video modal state
  const [replacingItem, setReplacingItem] = useState<VideoLibraryItemDto | null>(null);
  const [replaceQuery, setReplaceQuery] = useState('');
  const [replaceContentMode, setReplaceContentMode] = useState<VideoContentMode>('STUDIO_AUDIO');
  const [replaceSelectedPreset, setReplaceSelectedPreset] = useState<PreferredCreator | null>(null);
  const [replaceRemoveOld, setReplaceRemoveOld] = useState(true);
  const [searchingCandidates, setSearchingCandidates] = useState(false);
  const [candidates, setCandidates] = useState<CanonicalTrack[]>([]);
  const [committingTrackId, setCommittingTrackId] = useState<string | null>(null);
  const [blockingCreator, setBlockingCreator] = useState(false);
  const [presetsByPlatform, setPresetsByPlatform] = useState<{
    bilibili: PreferredCreator[];
    youtube: PreferredCreator[];
  }>({ bilibili: [], youtube: [] });
  const [replaceEmbedTarget, setReplaceEmbedTarget] = useState<VideoEmbedTarget | null>(null);

  // Load curated official creator presets once
  useEffect(() => {
    api
      .getVideoCreatorsLibrary()
      .then((res) => {
        if (res.presets) setPresetsByPlatform(res.presets);
      })
      .catch(() => {
        // non-fatal
      });
  }, []);

  const playlistsRef = useRef<PlaylistSummary[]>(playlists);
  playlistsRef.current = playlists;
  const playlistsAbortRef = useRef<AbortController | null>(null);
  const itemsAbortRef = useRef<AbortController | null>(null);
  const playlistsSeqRef = useRef(0);
  const itemsSeqRef = useRef(0);

  const getPreferredPlaylistIdForAccount = useCallback(
    (accId: string): string => {
      const savedForAcc = loadSavedSelection().playlistByAccount?.[accId];
      if (savedForAcc) return savedForAcc;
      for (const r of rules) {
        if (r.targetAccountId === accId && r.targetPlaylistId) return r.targetPlaylistId;
      }
      for (const r of rules) {
        if (r.sourceAccountId === accId && r.sourcePlaylistId) return r.sourcePlaylistId;
        for (const s of r.extraSources ?? []) {
          if (s.accountId === accId && s.playlistId) return s.playlistId;
        }
      }
      return videoPlaylistsCache.get(accId)?.data[0]?.id ?? '';
    },
    [rules],
  );

  // Ensure a valid video account is selected once accounts have loaded
  // (never wipe saved localStorage selection while accounts are still empty during initial fetch!)
  useEffect(() => {
    if (videoAccounts.length === 0) {
      if (accounts.length > 0) {
        setSelectedAccountId('');
        setPlaylists([]);
        setSelectedPlaylistId('');
        setLibraryData(null);
        setLoadingItems(false);
      }
      return;
    }
    const exists = videoAccounts.some((a) => a.id === selectedAccountId);
    if (!exists) {
      const savedAccId = loadSavedSelection().accountId;
      const restored =
        savedAccId && videoAccounts.some((a) => a.id === savedAccId)
          ? savedAccId
          : videoAccounts[0]!.id;
      const restoredPlId = getPreferredPlaylistIdForAccount(restored);
      const cachedPl = videoPlaylistsCache.get(restored)?.data ?? [];
      const cachedItems = restoredPlId
        ? (videoItemsCache.get(makeItemsCacheKey(restored, restoredPlId))?.data ?? null)
        : null;
      setSelectedAccountId(restored);
      setPlaylists(cachedPl);
      setSelectedPlaylistId(restoredPlId);
      setLibraryData(cachedItems);
      setLoadingItems(Boolean(restoredPlId) && !cachedItems);
    }
  }, [accounts.length, videoAccounts, selectedAccountId, getPreferredPlaylistIdForAccount]);

  const activeAccount = useMemo(
    () => videoAccounts.find((a) => a.id === selectedAccountId) ?? null,
    [videoAccounts, selectedAccountId],
  );

  const rulePlaylistIdsForAccount = useMemo(() => {
    const ids = new Set<string>();
    if (!selectedAccountId) return ids;
    for (const r of rules) {
      if (r.targetAccountId === selectedAccountId) ids.add(r.targetPlaylistId);
      if (r.sourceAccountId === selectedAccountId) ids.add(r.sourcePlaylistId);
      for (const s of r.extraSources ?? []) {
        if (s.accountId === selectedAccountId) ids.add(s.playlistId);
      }
    }
    return ids;
  }, [rules, selectedAccountId]);

  const rulePlaylistIdsRef = useRef<Set<string>>(rulePlaylistIdsForAccount);
  rulePlaylistIdsRef.current = rulePlaylistIdsForAccount;

  const sortedPlaylists = useMemo(() => {
    if (rulePlaylistIdsForAccount.size === 0) return playlists;
    return [...playlists].sort(
      (a, b) =>
        Number(rulePlaylistIdsForAccount.has(b.id)) - Number(rulePlaylistIdsForAccount.has(a.id)),
    );
  }, [playlists, rulePlaylistIdsForAccount]);

  const isSelectedAccountReady =
    Boolean(selectedAccountId) && videoAccounts.some((a) => a.id === selectedAccountId);

  const loadPlaylists = useCallback(
    async (accId: string, options?: { forceRefresh?: boolean }) => {
      if (!accId) return;
      const forceRefresh = options?.forceRefresh === true;
      const cached = videoPlaylistsCache.get(accId);
      const isFresh =
        !forceRefresh &&
        cached !== undefined &&
        Date.now() - cached.fetchedAt < FRONTEND_PLAYLISTS_TTL_MS;

      const applyPlaylistList = (list: PlaylistSummary[]) => {
        setPlaylists(list);
        const saved = loadSavedSelection();
        const savedForAcc = saved.playlistByAccount?.[accId];
        const ruleIds = rulePlaylistIdsRef.current;
        const preferredFirst =
          (savedForAcc && list.some((p) => p.id === savedForAcc) ? savedForAcc : null) ??
          list.find((p) => ruleIds.has(p.id))?.id ??
          list[0]?.id ??
          '';
        setSelectedPlaylistId((prev) => {
          if (prev && list.some((p) => p.id === prev)) return prev;
          return preferredFirst;
        });
      };

      if (isFresh) {
        playlistsAbortRef.current?.abort();
        setLoadingPlaylists(false);
        applyPlaylistList(cached.data);
        return;
      }

      if (cached) {
        applyPlaylistList(cached.data);
      }

      playlistsAbortRef.current?.abort();
      const controller = new AbortController();
      playlistsAbortRef.current = controller;
      const seq = ++playlistsSeqRef.current;

      if (!cached || forceRefresh) {
        setLoadingPlaylists(true);
      }
      try {
        const list = await api.getPlaylists(accId, { signal: controller.signal });
        if (playlistsSeqRef.current !== seq || controller.signal.aborted) return;
        videoPlaylistsCache.set(accId, { data: list, fetchedAt: Date.now() });
        applyPlaylistList(list);
      } catch (err) {
        if (isAbortError(err) || playlistsSeqRef.current !== seq) return;
        if (!cached) {
          setPlaylists([]);
          setLoadingItems(false);
        }
        onNotify(err instanceof Error ? err.message : String(err), true);
      } finally {
        if (playlistsSeqRef.current === seq) {
          setLoadingPlaylists(false);
        }
      }
    },
    [onNotify],
  );

  // Load playlists / favorite folders for selected account
  useEffect(() => {
    if (!isSelectedAccountReady) return;
    void loadPlaylists(selectedAccountId);
    return () => {
      playlistsAbortRef.current?.abort();
    };
  }, [selectedAccountId, isSelectedAccountReady, loadPlaylists]);

  const loadVideoItems = useCallback(
    async (accId: string, plId: string, options?: { forceRefresh?: boolean }) => {
      if (!accId || !plId) return;
      const forceRefresh = options?.forceRefresh === true;
      const cacheKey = makeItemsCacheKey(accId, plId);
      const cached = videoItemsCache.get(cacheKey);
      const isFresh =
        !forceRefresh &&
        cached !== undefined &&
        Date.now() - cached.fetchedAt < FRONTEND_ITEMS_TTL_MS;

      saveSelection({ accountId: accId, playlistId: plId });

      const syncPlaylistTrackCount = (total: number) => {
        setPlaylists((prev) =>
          prev.map((p) => (p.id === plId && p.trackCount !== total ? { ...p, trackCount: total } : p)),
        );
        const cachedPl = videoPlaylistsCache.get(accId);
        if (cachedPl) {
          videoPlaylistsCache.set(accId, {
            ...cachedPl,
            data: cachedPl.data.map((p) =>
              p.id === plId && p.trackCount !== total ? { ...p, trackCount: total } : p,
            ),
          });
        }
      };

      if (isFresh) {
        itemsAbortRef.current?.abort();
        setItemsErrorKey(null);
        setLibraryData(cached.data);
        setLoadingItems(false);
        syncPlaylistTrackCount(cached.data.total);
        return;
      }

      setItemsErrorKey(null);
      if (cached) {
        setLibraryData(cached.data);
      } else {
        setLibraryData(null);
      }

      itemsAbortRef.current?.abort();
      const controller = new AbortController();
      itemsAbortRef.current = controller;
      const seq = ++itemsSeqRef.current;

      setLoadingItems(true);
      try {
        const plName = playlistsRef.current.find((p) => p.id === plId)?.name;
        const data = await api.getVideoLibraryItems(
          {
            accountId: accId,
            playlistId: plId,
            playlistName: plName,
            refresh: forceRefresh,
          },
          { signal: controller.signal },
        );
        if (itemsSeqRef.current !== seq || controller.signal.aborted) return;
        videoItemsCache.set(cacheKey, { data, fetchedAt: Date.now() });
        setItemsErrorKey(null);
        setLibraryData(data);
        syncPlaylistTrackCount(data.total);

        // If server served an instant SQLite snapshot while revalidating in background,
        // quietly pull the refreshed snapshot once after a short delay with zero loading spinner.
        if (data.refreshing && !forceRefresh) {
          window.setTimeout(() => {
            if (itemsSeqRef.current !== seq || controller.signal.aborted) return;
            void api
              .getVideoLibraryItems(
                { accountId: accId, playlistId: plId, playlistName: plName, refresh: false },
                { signal: controller.signal },
              )
              .then((fresh) => {
                if (itemsSeqRef.current !== seq || controller.signal.aborted) return;
                if (!fresh.refreshing || fresh.total !== data.total) {
                  videoItemsCache.set(cacheKey, { data: fresh, fetchedAt: Date.now() });
                  setLibraryData(fresh);
                  syncPlaylistTrackCount(fresh.total);
                }
              })
              .catch(() => {
                // Silent background update
              });
          }, 4000);
        }
      } catch (err) {
        if (isAbortError(err) || itemsSeqRef.current !== seq) return;
        setItemsErrorKey(cacheKey);
        onNotify(err instanceof Error ? err.message : String(err), true);
      } finally {
        if (itemsSeqRef.current === seq) {
          setLoadingItems(false);
        }
      }
    },
    [onNotify],
  );

  useEffect(() => {
    if (!isSelectedAccountReady || !selectedPlaylistId) {
      itemsAbortRef.current?.abort();
      setLibraryData(null);
      setLoadingItems(false);
      return;
    }
    void loadVideoItems(selectedAccountId, selectedPlaylistId);
    return () => {
      itemsAbortRef.current?.abort();
    };
  }, [isSelectedAccountReady, selectedAccountId, selectedPlaylistId, loadVideoItems]);

  const activeLibraryData =
    libraryData &&
    libraryData.accountId === selectedAccountId &&
    libraryData.playlistId === selectedPlaylistId
      ? libraryData
      : null;

  const filteredItems = useMemo(() => {
    const all = activeLibraryData?.items ?? [];
    const q = searchText.trim().toLowerCase();
    return all.filter((item) => {
      if (statusFilter === 'linked' && item.linkedTracks.length === 0) return false;
      if (statusFilter === 'unlinked' && item.linkedTracks.length > 0) return false;
      if (statusFilter === 'dead' && item.video.availability !== 'UNAVAILABLE') return false;
      if (!q) return true;
      const hay = [
        item.video.title,
        item.video.channelName ?? '',
        ...item.video.artists,
        item.video.trackId,
        ...item.linkedTracks.flatMap((lt) => [lt.title, ...lt.artists, lt.album ?? '']),
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [activeLibraryData, statusFilter, searchText]);

  const totalFiltered = filteredItems.length;
  const totalPages = Math.max(1, Math.ceil(totalFiltered / pageSize));
  const safePage = Math.min(page, totalPages);

  useEffect(() => {
    setPage(1);
    setJumpPageInput('');
    setIsDeckPlaying(false);
  }, [selectedAccountId, selectedPlaylistId, statusFilter, searchText, pageSize]);

  const pagedItems = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredItems.slice(start, start + pageSize);
  }, [filteredItems, safePage, pageSize]);

  // Active loaded VHS tape in the desktop VCR deck
  const activeIndex = useMemo(() => {
    if (filteredItems.length === 0) return -1;
    if (activeVideoId) {
      const idx = filteredItems.findIndex((item) => item.video.trackId === activeVideoId);
      if (idx >= 0) return idx;
    }
    return 0;
  }, [filteredItems, activeVideoId]);

  const activeItem = activeIndex >= 0 ? (filteredItems[activeIndex] ?? null) : null;

  const selectTapeAtIndex = useCallback(
    (nextIndex: number, options?: { scrollDeckIntoView?: boolean }) => {
      if (filteredItems.length === 0) return;
      const clamped = Math.max(0, Math.min(filteredItems.length - 1, nextIndex));
      const target = filteredItems[clamped];
      if (!target) return;
      setActiveVideoId(target.video.trackId);
      const targetPage = Math.floor(clamped / pageSize) + 1;
      if (targetPage !== safePage) {
        setPage(targetPage);
      }
      if (options?.scrollDeckIntoView && deckSectionRef.current) {
        const rect = deckSectionRef.current.getBoundingClientRect();
        if (rect.top < 0 || rect.bottom > window.innerHeight) {
          deckSectionRef.current.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
      }
    },
    [filteredItems, pageSize, safePage],
  );

  // Global Left / Right keyboard tape switching when no modal or input is active
  useEffect(() => {
    if (filteredItems.length <= 1 || replacingItem) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (isEditableElement(e.target)) return;
      if (e.key === 'ArrowLeft') {
        if (activeIndex > 0) {
          e.preventDefault();
          selectTapeAtIndex(activeIndex - 1);
        }
      } else if (e.key === 'ArrowRight') {
        if (activeIndex < filteredItems.length - 1) {
          e.preventDefault();
          selectTapeAtIndex(activeIndex + 1);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeIndex, filteredItems.length, replacingItem, selectTapeAtIndex]);

  const handleTapeKeyDown = (e: React.KeyboardEvent, tapeGlobalIdx: number) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      const target = filteredItems[tapeGlobalIdx];
      if (!target) return;
      if (activeItem?.video.trackId === target.video.trackId) {
        if (target.video.platform === 'youtube' || target.video.platform === 'bilibili') {
          setIsDeckPlaying(true);
        }
      } else {
        selectTapeAtIndex(tapeGlobalIdx, { scrollDeckIntoView: true });
      }
      return;
    }
    if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') {
      if (activeIndex > 0) {
        e.preventDefault();
        selectTapeAtIndex(activeIndex - 1);
      }
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowRight') {
      if (activeIndex < filteredItems.length - 1) {
        e.preventDefault();
        selectTapeAtIndex(activeIndex + 1);
      }
    }
  };

  const goToPage = useCallback(
    (nextPage: number) => {
      const clamped = Math.max(1, Math.min(totalPages, nextPage));
      setPage(clamped);
      setJumpPageInput('');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [totalPages],
  );

  const handleJumpPageSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = Number.parseInt(jumpPageInput.trim(), 10);
    if (!Number.isFinite(parsed)) return;
    goToPage(parsed);
  };

  const runCandidateSearch = useCallback(
    async (
      query: string,
      mode: VideoContentMode,
      preset: PreferredCreator | null,
      accId: string,
    ) => {
      const trimmed = query.trim();
      if (!trimmed || !accId) return;
      setSearchingCandidates(true);
      try {
        const res = await api.searchVideoLibraryCandidates({
          accountId: accId,
          query: trimmed,
          contentMode: mode,
          preferredCreator: preset ?? undefined,
          preferOfficialLabels: true,
          preferSinglePart: true,
          limit: 12,
        });
        setCandidates(res);
      } catch (err) {
        setCandidates([]);
        onNotify(err instanceof Error ? err.message : String(err), true);
      } finally {
        setSearchingCandidates(false);
      }
    },
    [onNotify],
  );

  const openReplaceModal = (item: VideoLibraryItemDto) => {
    const initialQuery = item.suggestedSearchQuery || item.video.title;
    setReplacingItem(item);
    setReplaceEmbedTarget(null);
    setReplaceQuery(initialQuery);
    setReplaceContentMode('STUDIO_AUDIO');
    setReplaceSelectedPreset(null);
    setReplaceRemoveOld(true);
    setCandidates([]);
    if (initialQuery.trim() && selectedAccountId) {
      void runCandidateSearch(initialQuery, 'STUDIO_AUDIO', null, selectedAccountId);
    }
  };

  const targetRulesForActiveAccount = useMemo(
    () =>
      rules.filter(
        (r) =>
          r.targetAccountId === selectedAccountId &&
          (!selectedPlaylistId || r.targetPlaylistId === selectedPlaylistId),
      ),
    [rules, selectedAccountId, selectedPlaylistId],
  );

  const isCreatorAlreadyBlocked = useCallback(
    (creatorId?: string, creatorName?: string) => {
      const targetRules =
        targetRulesForActiveAccount.length > 0
          ? targetRulesForActiveAccount
          : rules.filter((r) => r.targetAccountId === selectedAccountId);
      if (targetRules.length === 0) return false;
      const normId = creatorId?.trim().toLowerCase();
      const normName = creatorName?.trim().toLowerCase();
      return targetRules.every((r) =>
        (r.videoOptions?.blockedCreators ?? []).some(
          (b) =>
            (normId && b.id && b.id.trim().toLowerCase() === normId) ||
            (normName && b.name.trim().toLowerCase() === normName),
        ),
      );
    },
    [rules, selectedAccountId, targetRulesForActiveAccount],
  );

  const handleBlockCreatorFromReplaceModal = async (video: CanonicalTrack) => {
    if (!activeAccount || !isVideoPlatform(activeAccount.platform)) return;
    const creatorName = (video.channelName || video.artists[0] || '').trim();
    if (!creatorName) return;
    const targetRules =
      targetRulesForActiveAccount.length > 0
        ? targetRulesForActiveAccount
        : rules.filter((r) => r.targetAccountId === selectedAccountId);
    if (targetRules.length === 0) return;

    setBlockingCreator(true);
    try {
      const creatorEntry: PreferredCreator = {
        ...(video.channelId ? { id: video.channelId } : {}),
        name: creatorName,
        platform: activeAccount.platform,
        isOfficial: video.isOfficialChannel,
      };
      let updatedCount = 0;
      for (const r of targetRules) {
        const curOpts = r.videoOptions ?? {
          contentMode: 'STUDIO_AUDIO' as const,
          preferOfficialLabels: true,
          preferredCreators: [],
          blockedCreators: [],
          strictCreatorsOnly: false,
          preferSinglePart: true,
        };
        const existingBlocked = curOpts.blockedCreators ?? [];
        const dup = existingBlocked.some(
          (b) =>
            (creatorEntry.id && b.id && b.id === creatorEntry.id) ||
            b.name.trim().toLowerCase() === creatorName.toLowerCase(),
        );
        if (dup) continue;
        const nextPreferred = (curOpts.preferredCreators ?? []).filter(
          (p) =>
            !(
              (creatorEntry.id && p.id && p.id === creatorEntry.id) ||
              p.name.trim().toLowerCase() === creatorName.toLowerCase()
            ),
        );
        await api.updateRule(r.id, {
          videoOptions: {
            ...curOpts,
            preferredCreators: nextPreferred,
            strictCreatorsOnly: nextPreferred.length === 0 ? false : curOpts.strictCreatorsOnly,
            blockedCreators: [...existingBlocked, creatorEntry],
          },
        });
        updatedCount += 1;
      }
      await onRefresh();
      if (selectedAccountId && replaceQuery.trim()) {
        await runCandidateSearch(
          replaceQuery,
          replaceContentMode,
          replaceSelectedPreset,
          selectedAccountId,
        );
      }
      if (updatedCount > 0) {
        onNotify(
          t('videoLibrary.blockCreatorSuccess', { name: creatorName, count: updatedCount }),
        );
      } else {
        onNotify(t('videoLibrary.blockCreatorAlready'));
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBlockingCreator(false);
    }
  };

  const handleCommitReplace = async (candidate: CanonicalTrack) => {
    if (!replacingItem || !selectedAccountId || !selectedPlaylistId) return;
    setCommittingTrackId(candidate.trackId);
    try {
      const res = await api.replaceVideoLibraryItem({
        accountId: selectedAccountId,
        playlistId: selectedPlaylistId,
        oldTrackId: replacingItem.video.trackId,
        newTrack: candidate,
        removeOld: replaceRemoveOld,
      });
      await loadVideoItems(selectedAccountId, selectedPlaylistId, { forceRefresh: true });
      setActiveVideoId(res.newTrack.trackId);
      setIsDeckPlaying(false);
      setReplacingItem(null);
      onNotify(
        t('videoLibrary.replacedSuccess', {
          title: res.newTrack.title,
          mappings: res.updatedMappingsCount,
        }),
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setCommittingTrackId(null);
    }
  };

  const playlistOptions: SelectOption[] = sortedPlaylists.map((pl) => {
    const inRule = rulePlaylistIdsForAccount.has(pl.id);
    const countPart = typeof pl.trackCount === 'number' ? String(pl.trackCount) : undefined;
    const badge = inRule
      ? countPart
        ? `${t('videoLibrary.inRuleBadge')} · ${countPart}`
        : t('videoLibrary.inRuleBadge')
      : countPart;
    return {
      value: pl.id,
      label: pl.name,
      badge,
    };
  });

  const activePlatformPresets =
    activeAccount?.platform === 'bilibili'
      ? presetsByPlatform.bilibili
      : activeAccount?.platform === 'youtube'
        ? presetsByPlatform.youtube
        : [];

  const isLoadingView =
    !activeLibraryData &&
    (loadingItems ||
      loadingPlaylists ||
      (Boolean(selectedPlaylistId) &&
        itemsErrorKey !== makeItemsCacheKey(selectedAccountId, selectedPlaylistId)));

  const activeVideo = activeItem?.video ?? null;
  const activeIsDead = activeVideo?.availability === 'UNAVAILABLE';
  const activeWatchUrl = activeVideo ? getVideoUrl(activeVideo) : '';
  const activeCreatorName = activeVideo
    ? activeVideo.channelName || activeVideo.artists[0] || ''
    : '';
  const activeCanEmbed =
    activeVideo?.platform === 'youtube' || activeVideo?.platform === 'bilibili';
  const activeCanExtractChapters = Boolean(
    activeVideo &&
      onExtractChapters &&
      ((activeVideo.videoPartsCount && activeVideo.videoPartsCount > 1) ||
        (activeVideo.durationMs && activeVideo.durationMs >= 8 * 60_000)),
  );
  const activePlatformUpper =
    activeVideo?.platform === 'bilibili'
      ? 'BILIBILI'
      : activeVideo?.platform === 'youtube'
        ? 'YOUTUBE'
        : (activeVideo?.platform ?? '').toUpperCase();
  const activePlatformShort =
    activeVideo?.platform === 'bilibili'
      ? 'BILI'
      : activeVideo?.platform === 'youtube'
        ? 'YT'
        : activePlatformUpper;
  const activeNumLabel = padTapeNumber(activeIndex + 1);
  const totalNumLabel = padTapeNumber(filteredItems.length);

  const filterPillOptions: Array<{ value: StatusFilter; label: string; count?: number }> = [
    { value: 'all', label: t('videoLibrary.filterAll') },
    { value: 'linked', label: t('videoLibrary.vhsFilterLinkedShort') },
    { value: 'unlinked', label: t('videoLibrary.filterUnlinked') },
    {
      value: 'dead',
      label: t('videoLibrary.filterDead'),
      count: activeLibraryData && activeLibraryData.deadCount > 0 ? activeLibraryData.deadCount : undefined,
    },
  ];

  return (
    <div className="space-y-5 animate-ts-page">
      {!embedded && (
        <PageHeader
          title={t('videoLibrary.pageTitle')}
          description={t('videoLibrary.pageDesc')}
        />
      )}

      {videoAccounts.length === 0 ? (
        <section className="rounded-2xl bg-white dark:bg-zinc-900 border border-[#e5e0d5] dark:border-zinc-800 p-8 shadow-[0_2px_12px_rgba(28,25,23,0.03)]">
          <EmptyState
            illustration={<CreatorBroadcastEmblem />}
            title={t('videoLibrary.noAccountTitle')}
            description={t('videoLibrary.noAccountDesc')}
            action={
              <Button variant="primary" size="sm" onClick={onNavigateAccounts}>
                {t('videoLibrary.goConnectAccount')}
              </Button>
            }
          />
        </section>
      ) : (
        <div className="space-y-5">
          {/* Compact Single-Line Warm Source Console */}
          <section className="rounded-2xl bg-white dark:bg-zinc-900 border border-[#e5e0d5] dark:border-zinc-800 shadow-[0_1px_2px_rgba(28,25,23,0.03)] px-3.5 py-2.5">
            <div className="flex flex-wrap xl:flex-nowrap items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                {/* Platform Account Segmented Switcher */}
                <div
                  role="tablist"
                  aria-label={t('videoLibrary.selectAccount')}
                  className="inline-flex flex-wrap items-center gap-0.5 p-[3px] rounded-[10px] bg-[#f3f0e8] dark:bg-zinc-800/80 border border-[#e7e2d8] dark:border-zinc-700/70 shrink-0"
                >
                  {videoAccounts.map((acc) => {
                    const active = acc.id === selectedAccountId;
                    return (
                      <button
                        key={acc.id}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => {
                          if (acc.id === selectedAccountId) return;
                          const nextPlId = getPreferredPlaylistIdForAccount(acc.id);
                          const cachedPl = videoPlaylistsCache.get(acc.id)?.data ?? [];
                          const cachedItems = nextPlId
                            ? (videoItemsCache.get(makeItemsCacheKey(acc.id, nextPlId))?.data ?? null)
                            : null;
                          playlistsAbortRef.current?.abort();
                          itemsAbortRef.current?.abort();
                          saveSelection({
                            accountId: acc.id,
                            ...(nextPlId ? { playlistId: nextPlId } : {}),
                          });
                          setSelectedAccountId(acc.id);
                          setPlaylists(cachedPl);
                          setLoadingPlaylists(cachedPl.length === 0);
                          setSelectedPlaylistId(nextPlId);
                          setItemsErrorKey(null);
                          setLibraryData(cachedItems);
                          setLoadingItems(!cachedItems);
                          setActiveVideoId(null);
                          setIsDeckPlaying(false);
                        }}
                        className={cn(
                          'inline-flex items-center gap-1.5 h-[28px] px-2.5 rounded-[8px] text-[12.5px] transition-all cursor-pointer select-none',
                          active
                            ? 'bg-white dark:bg-zinc-900 text-[#1c1917] dark:text-zinc-50 font-semibold shadow-[0_1px_2px_rgba(28,25,23,0.06)]'
                            : 'text-[#78716c] dark:text-zinc-400 font-medium hover:text-[#1c1917] dark:hover:text-zinc-200',
                        )}
                      >
                        <PlatformLogo platform={acc.platform} className="size-3.5 shrink-0" />
                        <span className="truncate max-w-[135px]">{acc.displayName}</span>
                      </button>
                    );
                  })}
                </div>

                {/* Favorites / Playlist Dropdown */}
                <div className="min-w-[180px] w-full sm:w-[225px] xl:w-[235px]">
                  <Select
                    size="sm"
                    value={selectedPlaylistId}
                    onChange={(e) => {
                      const nextPlId = e.target.value;
                      if (nextPlId === selectedPlaylistId) return;
                      const cachedItems =
                        selectedAccountId && nextPlId
                          ? (videoItemsCache.get(makeItemsCacheKey(selectedAccountId, nextPlId))
                              ?.data ?? null)
                          : null;
                      itemsAbortRef.current?.abort();
                      setSelectedPlaylistId(nextPlId);
                      setItemsErrorKey(null);
                      setLibraryData(cachedItems);
                      setLoadingItems(Boolean(nextPlId) && !cachedItems);
                      setActiveVideoId(null);
                      setIsDeckPlaying(false);
                    }}
                    disabled={loadingPlaylists || playlists.length === 0}
                    className="h-[34px] rounded-[10px] bg-[#faf8f4] dark:bg-zinc-950/70 border-[#e5e0d5] dark:border-zinc-700/80 text-[12.5px]"
                    options={
                      playlists.length > 0
                        ? playlistOptions
                        : [
                            {
                              value: '',
                              label: loadingPlaylists
                                ? t('videoLibrary.loadingPlaylists')
                                : t('videoLibrary.noPlaylists'),
                            },
                          ]
                    }
                    aria-label={t('videoLibrary.selectPlaylist')}
                  />
                </div>

                {/* Compact Status Filter Pills */}
                <div
                  role="tablist"
                  aria-label={t('videoLibrary.filterAll')}
                  className="inline-flex items-center gap-0.5 p-[3px] rounded-[10px] bg-[#f3f0e8] dark:bg-zinc-800/80 border border-[#e7e2d8] dark:border-zinc-700/70 shrink-0"
                >
                  {filterPillOptions.map((opt) => {
                    const active = statusFilter === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => {
                          setStatusFilter(opt.value);
                          saveSelection({ statusFilter: opt.value });
                        }}
                        className={cn(
                          'inline-flex items-center gap-1 h-[26px] px-2.5 rounded-[7px] text-xs transition-all cursor-pointer select-none whitespace-nowrap',
                          active
                            ? 'bg-[#1c1917] dark:bg-zinc-100 text-[#faf8f4] dark:text-zinc-900 font-semibold shadow-2xs'
                            : 'text-[#78716c] dark:text-zinc-400 font-medium hover:text-[#1c1917] dark:hover:text-zinc-200',
                        )}
                      >
                        <span>{opt.label}</span>
                        {opt.count !== undefined && (
                          <span
                            className={cn(
                              'font-mono text-[10.5px] px-1 rounded tabular-nums',
                              active
                                ? 'bg-white/15 text-[#faf8f4] dark:bg-zinc-900/15 dark:text-zinc-900'
                                : 'bg-[#d85a2b]/12 text-[#c84d20] dark:bg-[#e26d3f]/20 dark:text-[#f09a75]',
                            )}
                          >
                            {opt.count}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Right: Search Input & Refresh Trigger */}
              <div className="flex items-center gap-2 shrink-0 w-full sm:w-auto">
                <div className="relative flex-1 sm:w-[225px] xl:w-[235px]">
                  <Search
                    className="size-3.5 text-[#a8a29e] dark:text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    type="text"
                    value={searchText}
                    onChange={(e) => setSearchText(e.target.value)}
                    placeholder={t('videoLibrary.searchPlaceholder')}
                    className="w-full h-[34px] pl-8 pr-7 rounded-[10px] bg-[#faf8f4] dark:bg-zinc-950/70 border border-[#e5e0d5] dark:border-zinc-700/80 text-[12.5px] text-[#1c1917] dark:text-zinc-100 placeholder:text-[#a8a29e] dark:placeholder:text-zinc-500 focus:outline-none focus:border-[#d85a2b]/70 dark:focus:border-[#e26d3f]/70 focus:ring-2 focus:ring-[#d85a2b]/15 transition-colors"
                  />
                  {searchText && (
                    <button
                      type="button"
                      onClick={() => setSearchText('')}
                      aria-label={t('common.close')}
                      className="absolute right-2 top-1/2 -translate-y-1/2 size-5 rounded grid place-items-center text-[#a8a29e] hover:text-[#1c1917] dark:text-zinc-500 dark:hover:text-zinc-200 cursor-pointer"
                    >
                      <X className="size-3" />
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  disabled={!selectedAccountId || !selectedPlaylistId || loadingItems}
                  onClick={() => {
                    void loadPlaylists(selectedAccountId, { forceRefresh: true });
                    void loadVideoItems(selectedAccountId, selectedPlaylistId, {
                      forceRefresh: true,
                    });
                  }}
                  title={t('common.refresh')}
                  aria-label={t('common.refresh')}
                  className="size-[34px] rounded-[10px] bg-[#faf8f4] dark:bg-zinc-950/70 border border-[#e5e0d5] dark:border-zinc-700/80 text-[#57534e] dark:text-zinc-300 hover:bg-[#f3f0e8] dark:hover:bg-zinc-800 hover:text-[#1c1917] dark:hover:text-zinc-50 disabled:opacity-45 inline-flex items-center justify-center transition-colors shrink-0 cursor-pointer"
                >
                  <RefreshCw className={cn('size-3.5', loadingItems && 'animate-spin')} />
                </button>
              </div>
            </div>
          </section>

          {isLoadingView ? (
            <div className="space-y-6 animate-pulse">
              {/* VCR Deck Loading Skeleton */}
              <div className="rounded-[22px] p-4 border border-[#cbc5b8] dark:border-[#37322e] bg-gradient-to-b from-[#e7e3da] to-[#dcd7cc] dark:from-[#262321] dark:to-[#1a1817]">
                <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.46fr)_minmax(0,1fr)] gap-4">
                  <div className="rounded-2xl bg-[#1b1918] p-2.5 border border-[#2e2a27]">
                    <div className="aspect-video rounded-[11px] bg-[#2a2623]" />
                  </div>
                  <div className="rounded-2xl bg-[#23201e] p-5 border border-[#35302c] flex flex-col justify-between gap-4 min-h-[260px]">
                    <div className="grid grid-cols-[1fr_92px] gap-3">
                      <div className="h-10 rounded-[9px] bg-[#141211]" />
                      <div className="h-10 rounded-[9px] bg-[#0d1210]" />
                    </div>
                    <div className="h-24 rounded-[10px] bg-[#312d2a]" />
                    <div className="h-14 rounded-[11px] bg-[#1a1817]" />
                    <div className="grid grid-cols-4 gap-2">
                      <div className="h-10 rounded-[9px] bg-[#3c3733]" />
                      <div className="h-10 rounded-[9px] bg-[#3c3733]" />
                      <div className="h-10 rounded-[9px] bg-[#3c3733]" />
                      <div className="h-10 rounded-[9px] bg-[#3c3733]" />
                    </div>
                  </div>
                </div>
              </div>

              {/* VHS Cassette Shelf Skeleton */}
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-7">
                {Array.from({ length: 3 }).map((_, idx) => (
                  <div key={idx} className="relative pr-[34px]">
                    <div className="rounded-[12px_6px_6px_12px] border border-[#dcd6ca] dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-hidden grid grid-cols-[32px_minmax(0,1fr)]">
                      <div className="bg-[#23201e] dark:bg-zinc-950" />
                      <div>
                        <div className="aspect-video bg-stone-200 dark:bg-zinc-800" />
                        <div className="p-3 space-y-2">
                          <div className="h-3.5 bg-stone-200 dark:bg-zinc-800 rounded w-4/5" />
                          <div className="h-3 bg-stone-100 dark:bg-zinc-800/70 rounded w-1/2" />
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : filteredItems.length === 0 ? (
            <section className="rounded-2xl bg-white dark:bg-zinc-900 border border-[#e5e0d5] dark:border-zinc-800 p-8 shadow-[0_2px_12px_rgba(28,25,23,0.03)]">
              <EmptyState
                illustration={<CreatorBroadcastEmblem />}
                title={t('videoLibrary.emptyTitle')}
                description={t('videoLibrary.emptyDesc')}
              />
            </section>
          ) : (
            <div
              key={`${selectedAccountId}-${selectedPlaylistId}-${safePage}`}
              className="space-y-6 animate-ts-page"
            >
              {/* HERO: Brushed Aluminum & Charcoal Desktop VCR Playback Deck */}
              {activeItem && activeVideo && (
                <section
                  ref={deckSectionRef}
                  onKeyDown={(e) => {
                    if (isEditableElement(e.target)) return;
                    if (e.key === 'ArrowUp' && activeIndex > 0) {
                      e.preventDefault();
                      selectTapeAtIndex(activeIndex - 1);
                    } else if (e.key === 'ArrowDown' && activeIndex < filteredItems.length - 1) {
                      e.preventDefault();
                      selectTapeAtIndex(activeIndex + 1);
                    }
                  }}
                  className={cn(
                    'rounded-[22px] p-3.5 sm:p-4 border transition-colors',
                    'bg-gradient-to-b from-[#e7e3da] to-[#dcd7cc] border-[#cbc5b8]',
                    'shadow-[inset_0_1px_0_rgba(255,255,255,0.75),0_14px_32px_-12px_rgba(28,25,23,0.16)]',
                    'dark:from-[#262321] dark:to-[#1a1817] dark:border-[#37322e]',
                    'dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.07),0_18px_36px_-14px_rgba(0,0,0,0.6)]',
                  )}
                >
                  <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.46fr)_minmax(0,1fr)] gap-4 items-stretch">
                    {/* Left: Recessed 16:9 CRT Monitor Bay */}
                    <div className="bg-[#1b1918] dark:bg-[#100f0e] rounded-2xl p-2.5 border border-[#2e2a27] dark:border-[#2a2623] shadow-[inset_0_2px_8px_rgba(0,0,0,0.6)] flex flex-col justify-center">
                      {isDeckPlaying && activeCanEmbed ? (
                        <VideoEmbedPlayer
                          target={{
                            platform: activeVideo.platform as 'bilibili' | 'youtube',
                            videoId: activeVideo.trackId,
                            title: activeVideo.title,
                            creatorName: activeCreatorName || undefined,
                            externalUrl: activeWatchUrl,
                            badgeText: `#${activeNumLabel}`,
                          }}
                          onClose={() => setIsDeckPlaying(false)}
                          className="w-full rounded-[11px] border-[#2e2a27] shadow-none"
                        />
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            if (activeCanEmbed) {
                              setIsDeckPlaying(true);
                            } else {
                              window.open(activeWatchUrl, '_blank', 'noopener,noreferrer');
                            }
                          }}
                          aria-label={`${t('videoLibrary.vhsPlayNow')}: ${activeVideo.title}`}
                          className="group/crt relative w-full aspect-video rounded-[11px] overflow-hidden bg-[#0e0d0c] block text-left cursor-pointer focus-visible:outline-2 focus-visible:outline-[#d85a2b]"
                        >
                          {activeVideo.coverUrl ? (
                            <img
                              src={activeVideo.coverUrl}
                              alt={activeVideo.title}
                              referrerPolicy="no-referrer"
                              className={cn(
                                'w-full h-full object-cover block contrast-[1.04] brightness-[0.92] transition-transform duration-500 ease-out group-hover/crt:scale-[1.02]',
                                activeIsDead && 'grayscale opacity-45',
                              )}
                            />
                          ) : (
                            <div className="w-full h-full grid place-items-center text-stone-600">
                              <Video className="size-10" />
                            </div>
                          )}

                          {/* Subtle CRT Scanline & Optical Glass Reflection */}
                          <div
                            className="pointer-events-none absolute inset-0"
                            style={{
                              background:
                                'repeating-linear-gradient(180deg, rgba(255,255,255,0.025) 0 1px, transparent 1px 3px), linear-gradient(135deg, rgba(255,255,255,0.10) 0%, transparent 32%, rgba(0,0,0,0.45) 100%)',
                            }}
                          />

                          {/* Top OSD Status Chips */}
                          <div className="absolute top-3 left-3.5 right-3.5 flex items-center justify-between gap-2 text-[11px] sm:text-[11.5px] text-[#faf8f4]/90 [text-shadow:0_1px_4px_rgba(0,0,0,0.7)]">
                            <span className="inline-flex items-center gap-1.5 font-mono tabular-nums bg-[#141210]/72 border border-white/16 px-2.5 py-[3px] rounded-[6px] truncate">
                              {activeIsDead && (
                                <AlertTriangle className="size-3 text-[#f09a75] shrink-0" />
                              )}
                              <span className="truncate">
                                {t('videoLibrary.vhsOsdTapeStatus', {
                                  current: activeNumLabel,
                                  total: totalNumLabel,
                                })}
                              </span>
                            </span>
                            <div className="flex items-center gap-1.5 shrink-0">
                              {activeVideo.videoPartsCount && activeVideo.videoPartsCount > 1 && (
                                <span className="font-mono tabular-nums bg-[#141210]/72 border border-white/16 px-2 py-[3px] rounded-[6px]">
                                  {activeVideo.videoPartsCount}P
                                </span>
                              )}
                              <span className="hidden sm:inline-flex font-mono bg-[#141210]/72 border border-white/16 px-2.5 py-[3px] rounded-[6px]">
                                {t('videoLibrary.vhsOsdHifi', {
                                  platform: activePlatformUpper,
                                })}
                              </span>
                            </div>
                          </div>

                          {/* Centered Tactile Glass Play Trigger */}
                          <div className="absolute inset-0 grid place-items-center pointer-events-none">
                            <span className="size-[64px] sm:size-[68px] rounded-full bg-[#1c1917]/78 border-[1.5px] border-white/30 backdrop-blur-md flex items-center justify-center shadow-[0_10px_28px_rgba(0,0,0,0.42)] group-hover/crt:scale-105 group-hover/crt:bg-[#d85a2b]/92 group-hover/crt:border-[#f4a582]/75 transition-all duration-200">
                              <Play className="size-6 fill-white text-white ml-0.5" />
                            </span>
                          </div>

                          {/* Bottom OSD Hint & Duration */}
                          <div className="absolute bottom-3 left-3.5 right-3.5 flex items-center justify-between gap-2 text-xs text-[#faf8f4]/88 [text-shadow:0_1px_4px_rgba(0,0,0,0.75)]">
                            <span className="truncate">
                              {activeIsDead
                                ? t('videoLibrary.deadBadge')
                                : t('videoLibrary.vhsClickToPlay')}
                            </span>
                            {activeVideo.durationMs ? (
                              <span className="font-mono tabular-nums bg-[#141210]/72 border border-white/16 px-2.5 py-[3px] rounded-[6px] shrink-0">
                                {formatDuration(activeVideo.durationMs)}
                              </span>
                            ) : null}
                          </div>
                        </button>
                      )}
                    </div>

                    {/* Right: Dark VCR Front Control Faceplate */}
                    <div className="bg-[#23201e] dark:bg-[#171514] rounded-2xl p-4 sm:px-5 sm:py-[18px] border border-[#35302c] dark:border-[#2c2825] shadow-[inset_0_1px_0_rgba(255,255,255,0.06)] text-[#f5f2eb] flex flex-col justify-between gap-3.5">
                      {/* Top Hardware Row: VHS Slot + Fluorescent Green VFD Display */}
                      <div className="grid grid-cols-[1fr_auto] gap-3 items-center">
                        <div className="bg-[#141211] border border-[#38332f] rounded-[9px] px-3 py-2 shadow-[inset_0_3px_6px_rgba(0,0,0,0.7)] flex items-center justify-between gap-2 min-w-0">
                          <span className="font-mono text-[10.5px] tracking-[0.14em] text-[#a8a29e] font-bold uppercase truncate">
                            {t('videoLibrary.vhsTapeSlot')}
                          </span>
                          <span className="font-mono text-[11px] tabular-nums text-[#f4efe6] bg-[#2c2825] px-2 py-0.5 rounded-[5px] border border-[#443e39] shrink-0">
                            {t('videoLibrary.vhsLoadedBadge', {
                              num: activeNumLabel,
                            })}
                          </span>
                        </div>

                        <div className="bg-[#0d1210] border border-[#2b3530] rounded-[9px] px-3 py-1.5 shadow-[inset_0_2px_6px_rgba(0,0,0,0.85)] text-right font-mono shrink-0">
                          <div className="text-[17px] font-bold tracking-[0.08em] text-[#7ee3b8] leading-[1.1] tabular-nums [text-shadow:0_0_10px_rgba(126,227,184,0.35)]">
                            {activeVideo.durationMs ? formatDuration(activeVideo.durationMs) : '--:--'}
                          </div>
                          <div className="text-[9.5px] tracking-[0.12em] text-[#5ca887] mt-0.5 tabular-nums uppercase">
                            {isDeckPlaying ? 'PLAY' : 'SP'} · {activePlatformShort} · CH-{activeNumLabel}
                          </div>
                        </div>
                      </div>

                      {/* Three-Stripe Lined Paper Cassette Label Sticker */}
                      <div className="bg-[#f8f5ee] dark:bg-[#efeae0] text-[#1c1917] rounded-[10px] overflow-hidden border border-[#dcd6ca] dark:border-[#c8c0b0] shadow-[0_3px_10px_rgba(0,0,0,0.28)]">
                        <div
                          className="h-1.5"
                          style={{
                            background:
                              'linear-gradient(90deg, #d85a2b 0 42%, #c2842a 42% 72%, #26664c 72% 100%)',
                          }}
                        />
                        <div
                          className="px-3.5 py-3"
                          style={{
                            backgroundImage:
                              'repeating-linear-gradient(180deg, transparent 0 23px, rgba(28,25,23,0.06) 23px 24px)',
                          }}
                        >
                          <div className="flex items-center justify-between gap-2 font-mono text-[10.5px] text-[#78716c] mb-1">
                            <span className="tabular-nums shrink-0">
                              {t('videoLibrary.vhsStickerKicker', {
                                num: activeNumLabel,
                              })}
                            </span>
                            <span className="truncate" title={activeVideo.trackId}>
                              ID: {activeVideo.trackId}
                            </span>
                          </div>

                          <a
                            href={activeWatchUrl}
                            target="_blank"
                            rel="noreferrer"
                            title={activeVideo.title}
                            className={cn(
                              'block text-[15px] sm:text-[16px] font-bold leading-[1.3] line-clamp-2 hover:text-[#c84d20] transition-colors',
                              activeIsDead ? 'text-[#78716c] line-through' : 'text-[#1c1917]',
                            )}
                          >
                            {activeVideo.title}
                          </a>

                          <div className="mt-1.5 flex items-center justify-between gap-2 text-xs text-[#57534e]">
                            <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                              <span className="truncate font-medium max-w-[200px]">
                                {activeCreatorName}
                              </span>
                              {activeVideo.isOfficialChannel && (
                                <span className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-[#9a3412] bg-[#fff0e9] border border-[#f4cfc0] px-1.5 py-[1px] rounded-[4px] shrink-0">
                                  <BadgeCheck className="size-3 shrink-0" aria-hidden="true" />
                                  {t('videoLibrary.vhsOfficialChannel')}
                                </span>
                              )}
                              {activeIsDead && (
                                <span className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-[#c84d20] bg-[#fff0e9] border border-[#d85a2b]/40 px-1.5 py-[1px] rounded-[4px] shrink-0">
                                  <AlertTriangle className="size-3 shrink-0" aria-hidden="true" />
                                  {t('videoLibrary.deadBadge')}
                                </span>
                              )}
                            </div>

                            <PlatformLogo
                              platform={activeVideo.platform}
                              className="size-3.5 shrink-0 opacity-85"
                            />
                          </div>
                        </div>
                      </div>

                      {/* Linked Soundtrack Reel Strip */}
                      <div className="bg-[#1a1817] border border-[#35302c] rounded-[11px] px-3 py-2.5">
                        {activeItem.linkedTracks.length === 0 ? (
                          <div className="flex items-center gap-2.5">
                            <div
                              className="size-[32px] rounded-full shrink-0 border border-[#3f3a35] opacity-45"
                              style={{
                                background:
                                  'radial-gradient(circle at center, #1a1817 0 5px, #b8b2a6 5px 9px, #2b2724 9px 16px)',
                              }}
                              aria-hidden="true"
                            />
                            <div className="min-w-0">
                              <div className="text-[10.5px] text-[#78716c]">
                                {t('videoLibrary.linkedMusicHeading')}
                              </div>
                              <div className="text-xs text-[#a8a29e] truncate">
                                {t('videoLibrary.noLinkedMusic')}
                              </div>
                            </div>
                          </div>
                        ) : (
                          <div className="space-y-2 max-h-[126px] overflow-y-auto pr-0.5">
                            {activeItem.linkedTracks.map((lt, ltIdx) => (
                              <div
                                key={`${lt.platform}:${lt.trackId}`}
                                className={cn(
                                  'flex items-center justify-between gap-2.5',
                                  ltIdx > 0 && 'pt-2 border-t border-[#2c2825]',
                                )}
                              >
                                <div className="flex items-center gap-2.5 min-w-0">
                                  <div
                                    className={cn(
                                      'size-[34px] rounded-full shrink-0 border border-[#4d4741]',
                                      isDeckPlaying && 'animate-[spin_6s_linear_infinite]',
                                    )}
                                    style={{
                                      background:
                                        'radial-gradient(circle at center, #1a1817 0 5px, #e8e3d9 5px 10px, #2b2724 10px 17px)',
                                    }}
                                    aria-hidden="true"
                                  />
                                  <div className="min-w-0">
                                    <div className="flex items-center gap-1.5 text-[10.5px] text-[#a8a29e]">
                                      <PlatformLogo
                                        platform={lt.platform}
                                        className="size-3 shrink-0"
                                      />
                                      <span className="truncate">
                                        {t('videoLibrary.vhsLinkedSoundtrack')}
                                      </span>
                                      {lt.versionType && lt.versionType !== 'UNKNOWN' && (
                                        <VersionBadge version={lt.versionType} />
                                      )}
                                    </div>
                                    <div
                                      className="text-[13px] font-semibold text-[#faf8f4] truncate mt-0.5"
                                      title={`${lt.title} · ${lt.artists.join(' / ')}`}
                                    >
                                      {lt.title}
                                      {lt.artists.length > 0 && (
                                        <span className="font-normal text-[#a8a29e]">
                                          {' '}
                                          · {lt.artists.join(' / ')}
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                </div>

                                <TrackOpenLinks
                                  track={{
                                    platform: lt.platform,
                                    trackId: lt.trackId,
                                    title: lt.title,
                                    artists: lt.artists,
                                    album: lt.album,
                                    externalUrl: lt.externalUrl,
                                  }}
                                  className="[&_a]:bg-[#2f2b28] [&_a]:border-[#48423d] [&_a]:text-[#f5f2eb] [&_a:hover]:bg-[#3d3834] [&_a:hover]:border-[#615a53] [&_a:hover]:text-white dark:[&_a]:bg-[#2f2b28] dark:[&_a]:border-[#48423d] dark:[&_a]:text-[#f5f2eb]"
                                />
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      {/* 4 Tactile Mechanical Transport Keys */}
                      <div className="grid grid-cols-2 sm:grid-cols-[1.45fr_1fr_0.72fr_0.72fr] gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            if (activeCanEmbed) {
                              setIsDeckPlaying((prev) => !prev);
                            } else {
                              window.open(activeWatchUrl, '_blank', 'noopener,noreferrer');
                            }
                          }}
                          className={cn(
                            'rounded-[9px] py-2.5 px-2.5 text-center text-[12.5px] font-semibold text-white transition-all inline-flex items-center justify-center gap-1.5 cursor-pointer select-none',
                            'bg-gradient-to-b from-[#e26738] to-[#c94e20] border border-[#ef8258] border-b-[3px] border-b-[#8a3212]',
                            'shadow-[inset_0_1px_0_rgba(255,255,255,0.22)] hover:brightness-105',
                            'active:border-b active:translate-y-[2px]',
                          )}
                        >
                          {isDeckPlaying ? (
                            <>
                              <Square className="size-3 fill-current shrink-0" />
                              <span>{t('videoLibrary.vhsStopDeck')}</span>
                            </>
                          ) : (
                            <>
                              <Play className="size-3.5 fill-current shrink-0" />
                              <span>{t('videoLibrary.vhsPlayNow')}</span>
                            </>
                          )}
                        </button>

                        <button
                          type="button"
                          onClick={() => openReplaceModal(activeItem)}
                          className={cn(
                            'rounded-[9px] py-2.5 px-2 text-center text-[12.5px] font-semibold text-[#f5f2eb] transition-all inline-flex items-center justify-center gap-1.5 cursor-pointer select-none',
                            'bg-gradient-to-b from-[#3c3733] to-[#2c2825] border border-[#4d4741] border-b-[3px] border-b-[#161413]',
                            'shadow-[inset_0_1px_0_rgba(255,255,255,0.12)] hover:from-[#47413c] hover:to-[#35302c]',
                            'active:border-b active:translate-y-[2px]',
                          )}
                        >
                          <ArrowRightLeft className="size-3.5 shrink-0" />
                          <span className="truncate">
                            {activeIsDead
                              ? t('videoLibrary.rescueVideo')
                              : t('videoLibrary.vhsSwapSource')}
                          </span>
                        </button>

                        <button
                          type="button"
                          disabled={activeIndex <= 0}
                          onClick={() => selectTapeAtIndex(activeIndex - 1)}
                          className={cn(
                            'rounded-[9px] py-2.5 px-2 text-center text-[12.5px] font-semibold text-[#f5f2eb] transition-all inline-flex items-center justify-center gap-1 cursor-pointer select-none',
                            'bg-gradient-to-b from-[#3c3733] to-[#2c2825] border border-[#4d4741] border-b-[3px] border-b-[#161413]',
                            'shadow-[inset_0_1px_0_rgba(255,255,255,0.12)] hover:from-[#47413c] hover:to-[#35302c]',
                            'active:border-b active:translate-y-[2px]',
                            'disabled:opacity-35 disabled:hover:from-[#3c3733] disabled:hover:to-[#2c2825] disabled:active:translate-y-0 disabled:active:border-b-[3px]',
                          )}
                        >
                          <SkipBack className="size-3 shrink-0" />
                          <span>{t('videoLibrary.vhsPrevTape')}</span>
                        </button>

                        <button
                          type="button"
                          disabled={activeIndex >= filteredItems.length - 1}
                          onClick={() => selectTapeAtIndex(activeIndex + 1)}
                          className={cn(
                            'rounded-[9px] py-2.5 px-2 text-center text-[12.5px] font-semibold text-[#f5f2eb] transition-all inline-flex items-center justify-center gap-1 cursor-pointer select-none',
                            'bg-gradient-to-b from-[#3c3733] to-[#2c2825] border border-[#4d4741] border-b-[3px] border-b-[#161413]',
                            'shadow-[inset_0_1px_0_rgba(255,255,255,0.12)] hover:from-[#47413c] hover:to-[#35302c]',
                            'active:border-b active:translate-y-[2px]',
                            'disabled:opacity-35 disabled:hover:from-[#3c3733] disabled:hover:to-[#2c2825] disabled:active:translate-y-0 disabled:active:border-b-[3px]',
                          )}
                        >
                          <span>{t('videoLibrary.vhsNextTape')}</span>
                          <SkipForward className="size-3 shrink-0" />
                        </button>
                      </div>

                      {/* VCR Faceplate Footer: Chapters Extraction + Watch Original */}
                      <div className="flex items-center justify-between gap-2 text-[11.5px] text-[#a8a29e] pt-0.5 flex-wrap">
                        {activeCanExtractChapters && onExtractChapters ? (
                          <button
                            type="button"
                            onClick={() => onExtractChapters(activeWatchUrl)}
                            className="inline-flex items-center gap-1.5 text-[#d6d0c4] hover:text-white transition-colors cursor-pointer"
                          >
                            <ListVideo className="size-3.5 text-[#e26d3f]" />
                            <span>{t('videoLibrary.extractChaptersQuick')}</span>
                          </button>
                        ) : (
                          <span className="truncate">
                            {t('videoLibrary.vhsKeyboardHint')}
                          </span>
                        )}

                        <a
                          href={activeWatchUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 font-medium text-[#e7e3da] hover:text-white transition-colors shrink-0"
                        >
                          <span>{t('videoLibrary.vhsWatchOriginal')}</span>
                          <ExternalLink className="size-3" />
                        </a>
                      </div>
                    </div>
                  </div>
                </section>
              )}

              {/* BOTTOM: Physical VHS Cassette Shelf */}
              <section className="space-y-3.5">
                <div className="flex flex-wrap items-baseline justify-between gap-2 px-1">
                  <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
                    <h2 className="text-[15px] font-bold text-[#1c1917] dark:text-zinc-100">
                      {t('videoLibrary.vhsShelfTitle')}
                    </h2>
                    <span className="text-[12.5px] text-[#78716c] dark:text-zinc-400">
                      {t('videoLibrary.vhsShelfSubtitle', {
                        count: totalFiltered,
                      })}
                    </span>
                    {activeLibraryData && (
                      <span className="hidden md:inline-flex items-center gap-1.5 text-[11.5px] font-mono text-[#78716c] dark:text-zinc-500 tabular-nums">
                        <span>·</span>
                        <span className="text-[#26664c] dark:text-emerald-400">
                          {t('videoLibrary.statLinked', { count: activeLibraryData.linkedCount })}
                        </span>
                        {activeLibraryData.deadCount > 0 && (
                          <>
                            <span>·</span>
                            <span className="text-[#c84d20] dark:text-[#ee8358]">
                              {t('videoLibrary.statDead', { count: activeLibraryData.deadCount })}
                            </span>
                          </>
                        )}
                      </span>
                    )}
                  </div>

                  <span className="text-xs text-[#78716c] dark:text-zinc-500 hidden sm:inline">
                    {t('videoLibrary.vhsShelfHint')}
                  </span>
                </div>

                {/* 3-Column Responsive VHS Slipcase + Peeking Tape Shell Grid */}
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-7">
                  {pagedItems.map((item, idx) => {
                    const { video, linkedTracks } = item;
                    const globalIdx = (safePage - 1) * pageSize + idx;
                    const tapeNum = padTapeNumber(globalIdx + 1);
                    const isActive = activeItem?.video.trackId === video.trackId;
                    const isDead = video.availability === 'UNAVAILABLE';
                    const creatorName = video.channelName || video.artists[0] || '';
                    const spineAccent = isDead
                      ? 'border-r-[#c84d20]'
                      : VHS_SPINE_BORDER_CLASSES[globalIdx % 3];

                    return (
                      <div
                        key={video.trackId}
                        role="button"
                        tabIndex={0}
                        aria-pressed={isActive}
                        aria-label={`${tapeNum} ${video.title}`}
                        onClick={() => {
                          if (isActive) {
                            if (video.platform === 'youtube' || video.platform === 'bilibili') {
                              setIsDeckPlaying(true);
                            }
                          } else {
                            selectTapeAtIndex(globalIdx, { scrollDeckIntoView: true });
                          }
                        }}
                        onKeyDown={(e) => handleTapeKeyDown(e, globalIdx)}
                        className="group/vhs relative pr-[34px] text-left cursor-pointer focus-visible:outline-none"
                      >
                        {/* Peeking Black Plastic VHS Cassette Shell + Gear Spool Window */}
                        <div
                          aria-hidden="true"
                          className={cn(
                            'absolute top-2.5 bottom-2.5 right-0 w-[66px] z-[1] rounded-r-[9px] border border-[#3c3733] pl-[22px]',
                            'bg-gradient-to-r from-[#1b1918] via-[#2a2725] to-[#1f1d1b]',
                            'flex flex-col items-center justify-center gap-2.5',
                            'transition-all duration-300 ease-out',
                            isActive
                              ? 'translate-x-[8px] shadow-[8px_10px_22px_rgba(28,25,23,0.24)] dark:shadow-[8px_10px_24px_rgba(0,0,0,0.65)]'
                              : 'translate-x-0 group-hover/vhs:translate-x-[7px] shadow-[6px_8px_18px_rgba(28,25,23,0.18)] dark:shadow-[6px_8px_20px_rgba(0,0,0,0.52)]',
                          )}
                        >
                          <div className="w-3.5 h-[3px] bg-[#46403b] rounded-[2px]" />
                          <div className="w-6 h-[76px] bg-[#11100f] border border-[#443e3a] rounded-[5px] flex items-center justify-center overflow-hidden relative">
                            <div
                              className={cn(
                                'size-[44px] rounded-full border-2 border-dashed border-white/45 -ml-3.5 transition-transform duration-500',
                                isActive && isDeckPlaying
                                  ? 'animate-[spin_8s_linear_infinite]'
                                  : 'group-hover/vhs:rotate-45',
                              )}
                              style={{
                                background:
                                  'radial-gradient(circle at center, #11100f 0 7px, #e8e4dc 7px 14px, #35302c 14px 22px)',
                              }}
                            />
                          </div>
                          <div className="w-3.5 h-[3px] bg-[#46403b] rounded-[2px]" />
                        </div>

                        {/* Cardboard VHS Slipcase */}
                        <article
                          className={cn(
                            'relative z-[2] bg-white dark:bg-zinc-900 border rounded-[12px_6px_6px_12px] overflow-hidden grid grid-cols-[32px_minmax(0,1fr)] transition-all duration-200',
                            'group-focus-visible/vhs:ring-2 group-focus-visible/vhs:ring-[#d85a2b]/60',
                            isActive
                              ? 'border-[#d85a2b] dark:border-[#e26d3f] shadow-[0_14px_26px_-10px_rgba(216,90,43,0.22),0_0_0_1px_rgba(216,90,43,0.35)] dark:shadow-[0_14px_28px_-10px_rgba(226,109,63,0.32),0_0_0_1px_rgba(226,109,63,0.45)]'
                              : isDead
                                ? 'border-[#d85a2b]/45 dark:border-[#e26d3f]/40 shadow-[0_10px_22px_-10px_rgba(28,25,23,0.16),2px_0_0_#ece7dd] dark:shadow-[0_10px_22px_-10px_rgba(0,0,0,0.45),2px_0_0_#27272a]'
                                : 'border-[#dcd6ca] dark:border-zinc-700/80 shadow-[0_10px_22px_-10px_rgba(28,25,23,0.18),2px_0_0_#ece7dd] dark:shadow-[0_10px_22px_-10px_rgba(0,0,0,0.48),2px_0_0_#27272a] group-hover/vhs:border-[#bfb7a8] dark:group-hover/vhs:border-zinc-600',
                          )}
                        >
                          {/* Left Printed VHS Spine */}
                          <div
                            className={cn(
                              'bg-[#23201e] dark:bg-[#171514] text-[#faf8f4] flex flex-col items-center justify-between py-2.5 px-1 border-r-2 select-none',
                              spineAccent,
                            )}
                          >
                            <span className="font-mono text-[9px] font-extrabold tracking-[0.08em] border border-white/40 px-[3px] py-[1px] rounded-[3px] leading-none">
                              VHS
                            </span>
                            <span className="[writing-mode:vertical-rl] font-mono text-[10.5px] tracking-[0.14em] text-[#d6d0c4] tabular-nums">
                              NO.{tapeNum}
                            </span>
                            <span className="leading-none">
                              {isActive ? (
                                <Play className="size-2.5 fill-[#d85a2b] text-[#d85a2b]" />
                              ) : isDead ? (
                                <AlertTriangle className="size-2.5 text-[#e26d3f]" />
                              ) : (
                                <span className="font-mono text-[9px] text-[#78716c]">▪</span>
                              )}
                            </span>
                          </div>

                          {/* Right Slipcase Front Face */}
                          <div className="flex flex-col min-w-0">
                            <div className="relative w-full aspect-video bg-[#141210] overflow-hidden">
                              {video.coverUrl ? (
                                <img
                                  src={video.coverUrl}
                                  alt={video.title}
                                  referrerPolicy="no-referrer"
                                  loading="lazy"
                                  className={cn(
                                    'w-full h-full object-cover block transition-transform duration-500 ease-out group-hover/vhs:scale-[1.03]',
                                    isDead && 'grayscale opacity-45',
                                  )}
                                />
                              ) : (
                                <div className="w-full h-full grid place-items-center text-stone-600">
                                  <Video className="size-7" />
                                </div>
                              )}

                              {/* Top-left Loaded / Index / Dead Tag */}
                              <span
                                className={cn(
                                  'absolute top-2 left-2 text-[10px] font-bold px-[7px] py-[2px] rounded-[5px] inline-flex items-center gap-1',
                                  isDead
                                    ? 'bg-[#c84d20]/95 text-[#faf8f4]'
                                    : isActive
                                      ? 'bg-[#d85a2b] text-[#faf8f4]'
                                      : 'bg-[#141210]/80 text-[#faf8f4] font-mono tabular-nums',
                                )}
                              >
                                {isDead ? (
                                  <>
                                    <AlertTriangle className="size-2.5" />
                                    {t('videoLibrary.deadBadge')}
                                  </>
                                ) : isActive ? (
                                  t('videoLibrary.vhsLoadedInDeck')
                                ) : (
                                  tapeNum
                                )}
                              </span>

                              {/* Top-right Multi-part Badge */}
                              {video.videoPartsCount && video.videoPartsCount > 1 && (
                                <span className="absolute top-2 right-2 bg-[#141210]/82 text-[#faf8f4] font-mono tabular-nums text-[10px] px-1.5 py-[2px] rounded-[4px]">
                                  {video.videoPartsCount}P
                                </span>
                              )}

                              {/* Bottom-right Duration Badge */}
                              {video.durationMs ? (
                                <span className="absolute bottom-2 right-2 bg-[#141210]/82 text-[#faf8f4] font-mono tabular-nums text-[10px] px-1.5 py-[2px] rounded-[4px]">
                                  {formatDuration(video.durationMs)}
                                </span>
                              ) : null}
                            </div>

                            {/* Bottom Paper Label Strip */}
                            <div className="px-3 pt-2.5 pb-[11px] bg-[#fdfbf7] dark:bg-zinc-900 border-t border-[#ece7dd] dark:border-zinc-800">
                              <div
                                title={video.title}
                                className={cn(
                                  'text-[13px] font-semibold truncate',
                                  isDead
                                    ? 'text-[#78716c] dark:text-zinc-500 line-through'
                                    : 'text-[#1c1917] dark:text-zinc-100',
                                )}
                              >
                                {video.title}
                              </div>
                              <div className="flex items-center justify-between gap-2 mt-1 text-[11.5px] text-[#78716c] dark:text-zinc-400">
                                <span className="inline-flex items-center gap-1 min-w-0 truncate">
                                  {video.isOfficialChannel && (
                                    <BadgeCheck
                                      className="size-3 text-[#d85a2b] shrink-0"
                                      aria-hidden="true"
                                    />
                                  )}
                                  <span className="truncate">{creatorName}</span>
                                </span>

                                {isDead ? (
                                  <span className="text-[10.5px] font-semibold text-[#c84d20] dark:text-[#f09a75] bg-[#fff0e9] dark:bg-[#d85a2b]/15 px-1.5 py-[1px] rounded-[4px] shrink-0">
                                    {t('videoLibrary.deadBadge')}
                                  </span>
                                ) : linkedTracks.length > 0 ? (
                                  <span className="text-[10.5px] font-semibold text-[#26664c] dark:text-emerald-300 bg-[#e9f4ee] dark:bg-emerald-950/60 px-1.5 py-[1px] rounded-[4px] shrink-0">
                                    {t('videoLibrary.vhsLinkedShort')}
                                  </span>
                                ) : (
                                  <span className="shrink-0 text-[#78716c] dark:text-zinc-500">
                                    {t('videoLibrary.filterUnlinked')}
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>
                        </article>
                      </div>
                    );
                  })}
                </div>
              </section>

              {/* Pagination Bar (automatically hidden when only 1 page) */}
              {totalPages > 1 && (
                <div className="rounded-2xl border border-[#e5e0d5] dark:border-zinc-800 bg-white dark:bg-zinc-900 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-3 flex-wrap text-xs text-stone-500 dark:text-zinc-400">
                    <span className="font-mono tabular-nums">
                      {t('history.of', {
                        start: (safePage - 1) * pageSize + 1,
                        end: Math.min(safePage * pageSize, totalFiltered),
                        total: totalFiltered,
                      })}
                    </span>
                    <div className="w-28">
                      <Select
                        size="sm"
                        value={String(pageSize)}
                        onChange={(e) => {
                          const nextSize = Number(e.target.value);
                          if ((VALID_PAGE_SIZES as readonly number[]).includes(nextSize)) {
                            setPageSize(nextSize);
                            saveSelection({ pageSize: nextSize });
                          }
                        }}
                        options={VALID_PAGE_SIZES.map((sz) => ({
                          value: String(sz),
                          label: t('videoLibrary.perPage', { count: sz }),
                        }))}
                        aria-label={t('videoLibrary.perPage', { count: pageSize })}
                      />
                    </div>
                  </div>

                  <div className="flex items-center gap-1 flex-wrap">
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={safePage <= 1}
                      onClick={() => goToPage(safePage - 1)}
                    >
                      <ChevronLeft className="size-3.5" aria-hidden="true" />
                      {t('history.prev')}
                    </Button>

                    <div className="hidden sm:flex items-center gap-1 mx-0.5">
                      {buildPageNumbers(safePage, totalPages).map((entry, idx) =>
                        entry === 'ellipsis' ? (
                          <span
                            key={`ellipsis-${idx}`}
                            className="w-7 text-center text-xs text-stone-400 dark:text-zinc-500 select-none"
                          >
                            ...
                          </span>
                        ) : (
                          <button
                            key={entry}
                            type="button"
                            onClick={() => goToPage(entry)}
                            aria-current={entry === safePage ? 'page' : undefined}
                            className={cn(
                              'min-w-8 h-8 px-2 rounded-lg text-xs font-mono tabular-nums transition-colors cursor-pointer',
                              entry === safePage
                                ? 'bg-[#1c1917] dark:bg-zinc-100 text-white dark:text-zinc-900 font-semibold'
                                : 'text-stone-600 dark:text-zinc-300 hover:bg-stone-100 dark:hover:bg-zinc-800',
                            )}
                          >
                            {entry}
                          </button>
                        ),
                      )}
                    </div>

                    <span className="sm:hidden px-2 text-xs font-medium text-stone-700 dark:text-zinc-300 tabular-nums">
                      {t('library.label', { page: safePage, totalPages })}
                    </span>

                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={safePage >= totalPages}
                      onClick={() => goToPage(safePage + 1)}
                    >
                      {t('common.next')}
                      <ChevronRight className="size-3.5" aria-hidden="true" />
                    </Button>

                    <form
                      onSubmit={handleJumpPageSubmit}
                      className="inline-flex items-center gap-1.5 pl-2 ml-1 border-l border-stone-200 dark:border-zinc-800"
                    >
                      <span className="text-xs text-stone-500 dark:text-zinc-400">
                        {t('library.jumpToPage')}
                      </span>
                      <input
                        type="number"
                        min={1}
                        max={totalPages}
                        inputMode="numeric"
                        value={jumpPageInput}
                        onChange={(e) => setJumpPageInput(e.target.value)}
                        placeholder={String(safePage)}
                        aria-label={t('library.jumpToPage')}
                        className="w-14 h-8 px-2 rounded-lg border border-stone-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-mono tabular-nums text-center text-stone-900 dark:text-zinc-100 placeholder:text-stone-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-[#c84d20]/75 focus:ring-2 focus:ring-[#d85a2b]/15"
                      />
                      <span className="text-xs text-stone-400 dark:text-zinc-500 font-mono tabular-nums">
                        / {totalPages}
                      </span>
                      <Button
                        type="submit"
                        variant="secondary"
                        size="sm"
                        disabled={!jumpPageInput.trim()}
                      >
                        {t('library.jumpGo')}
                      </Button>
                    </form>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Quick Replace Video Modal */}
      <Modal
        open={Boolean(replacingItem)}
        onClose={() => {
          if (!committingTrackId) {
            setReplacingItem(null);
            setReplaceEmbedTarget(null);
          }
        }}
        title={t('videoLibrary.replaceModalTitle')}
        description={t('videoLibrary.replaceModalDesc')}
        size="xl"
      >
        {replacingItem && (
          <div className="space-y-4">
            <div className="rounded-xl border border-stone-200/90 dark:border-zinc-800 bg-stone-50/75 dark:bg-zinc-950/60 p-3.5 space-y-2">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2 min-w-0">
                  <PlatformBadge platform={replacingItem.video.platform} />
                  <span className="text-xs font-semibold text-stone-900 dark:text-zinc-100 truncate">
                    {replacingItem.video.title}
                  </span>
                </div>
                <div className="flex items-center gap-2 shrink-0 flex-wrap">
                  {(replacingItem.video.platform === 'bilibili' ||
                    replacingItem.video.platform === 'youtube') && (
                    <Button
                      type="button"
                      variant={
                        replaceEmbedTarget?.videoId === replacingItem.video.trackId
                          ? 'primary'
                          : 'secondary'
                      }
                      size="xs"
                      onClick={() => {
                        if (replaceEmbedTarget?.videoId === replacingItem.video.trackId) {
                          setReplaceEmbedTarget(null);
                        } else if (
                          replacingItem.video.platform === 'bilibili' ||
                          replacingItem.video.platform === 'youtube'
                        ) {
                          setReplaceEmbedTarget({
                            platform: replacingItem.video.platform,
                            videoId: replacingItem.video.trackId,
                            title: replacingItem.video.title,
                            creatorName:
                              replacingItem.video.channelName || replacingItem.video.artists[0],
                            externalUrl: getVideoUrl(replacingItem.video),
                            badgeText: t('videoLibrary.currentVideoBadge'),
                          });
                        }
                      }}
                    >
                      <Play className="size-3" aria-hidden="true" />
                      {t('videoLibrary.embedPlayCurrent')}
                    </Button>
                  )}
                  <span className="text-[11px] font-mono text-stone-400 dark:text-zinc-500">
                    {replacingItem.video.trackId}
                  </span>
                  {(() => {
                    const creatorName = (
                      replacingItem.video.channelName ||
                      replacingItem.video.artists[0] ||
                      ''
                    ).trim();
                    const hasRule = rules.some((r) => r.targetAccountId === selectedAccountId);
                    if (!creatorName || !hasRule) return null;
                    const blocked = isCreatorAlreadyBlocked(
                      replacingItem.video.channelId,
                      creatorName,
                    );
                    return (
                      <Button
                        type="button"
                        variant="secondary"
                        size="xs"
                        loading={blockingCreator}
                        disabled={blocked}
                        onClick={() => void handleBlockCreatorFromReplaceModal(replacingItem.video)}
                        title={
                          blocked
                            ? t('videoLibrary.blockCreatorAlready')
                            : `${t('videoLibrary.blockCreatorBtn')}: ${creatorName}`
                        }
                      >
                        {!blockingCreator && (
                          <Ban className="size-3 text-[#c84d20]" aria-hidden="true" />
                        )}
                        {blocked
                          ? t('rules.videoOptions.addedBlocked')
                          : `${t('videoLibrary.blockCreatorBtn')} (${creatorName})`}
                      </Button>
                    );
                  })()}
                </div>
              </div>
              {replacingItem.linkedTracks[0] && (
                <div className="flex items-center gap-1.5 text-xs text-stone-500 dark:text-zinc-400">
                  <Music2 className="size-3.5 shrink-0 text-[#c84d20]" />
                  <span>{t('videoLibrary.replaceLinkedSongHint')}</span>
                  <span className="font-medium text-stone-800 dark:text-zinc-200">
                    {replacingItem.linkedTracks[0].title} -{' '}
                    {replacingItem.linkedTracks[0].artists.join(' / ')}
                  </span>
                </div>
              )}
            </div>

            {replaceEmbedTarget && (
              <VideoEmbedPlayer
                target={replaceEmbedTarget}
                compact
                onClose={() => setReplaceEmbedTarget(null)}
              />
            )}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (selectedAccountId) {
                  void runCandidateSearch(
                    replaceQuery,
                    replaceContentMode,
                    replaceSelectedPreset,
                    selectedAccountId,
                  );
                }
              }}
              className="space-y-3"
            >
              <div className="flex items-center gap-2">
                <Input
                  value={replaceQuery}
                  onChange={(e) => setReplaceQuery(e.target.value)}
                  placeholder={t('videoLibrary.replaceSearchPlaceholder')}
                  className="flex-1"
                />
                <Button
                  type="submit"
                  variant="primary"
                  size="sm"
                  loading={searchingCandidates}
                  disabled={!replaceQuery.trim()}
                >
                  {!searchingCandidates && <Search className="size-3.5" />}
                  {t('videoLibrary.searchCandidatesBtn')}
                </Button>
              </div>

              <div className="flex items-center justify-between gap-3 flex-wrap">
                <SegmentedControl
                  value={replaceContentMode}
                  onChange={(mode) => {
                    setReplaceContentMode(mode);
                    if (selectedAccountId && replaceQuery.trim()) {
                      void runCandidateSearch(
                        replaceQuery,
                        mode,
                        replaceSelectedPreset,
                        selectedAccountId,
                      );
                    }
                  }}
                  options={[
                    { value: 'STUDIO_AUDIO', label: t('rules.videoOptions.modeStudioAudio') },
                    { value: 'OFFICIAL_MV', label: t('rules.videoOptions.modeOfficialMv') },
                    { value: 'LIVE_PERFORMANCE', label: t('rules.videoOptions.modeLive') },
                    { value: 'ANY', label: t('rules.videoOptions.modeAny') },
                  ]}
                />

                <div className="flex items-center gap-2 text-xs text-stone-600 dark:text-zinc-300">
                  <span>{t('videoLibrary.removeOldToggle')}</span>
                  <Switch
                    checked={replaceRemoveOld}
                    onChange={setReplaceRemoveOld}
                    ariaLabel={t('videoLibrary.removeOldToggle')}
                  />
                </div>
              </div>

              {activePlatformPresets.length > 0 && (
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-[11px] text-stone-400 dark:text-zinc-500">
                    {t('videoLibrary.filterByCreator')}
                  </span>
                  {activePlatformPresets.slice(0, 10).map((preset) => {
                    const active = replaceSelectedPreset?.name === preset.name;
                    return (
                      <button
                        key={preset.id ?? preset.name}
                        type="button"
                        onClick={() => {
                          const next = active ? null : preset;
                          setReplaceSelectedPreset(next);
                          if (selectedAccountId && replaceQuery.trim()) {
                            void runCandidateSearch(
                              replaceQuery,
                              replaceContentMode,
                              next,
                              selectedAccountId,
                            );
                          }
                        }}
                        className={cn(
                          'inline-flex items-center gap-1 rounded-lg border px-2.5 py-0.5 text-[11px] font-medium transition-colors cursor-pointer',
                          active
                            ? 'border-[#c84d20] bg-stone-900 text-white dark:bg-zinc-100 dark:text-zinc-900 dark:border-zinc-100'
                            : 'border-stone-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-stone-600 dark:text-zinc-300 hover:border-stone-400 dark:hover:border-zinc-600',
                        )}
                      >
                        {preset.isOfficial && (
                          <BadgeCheck
                            className={cn(
                              'size-3 shrink-0',
                              active ? 'text-[#f09a75] dark:text-[#c84d20]' : 'text-[#d85a2b]',
                            )}
                          />
                        )}
                        <span>{preset.name}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </form>

            {/* Candidate Results */}
            <div className="rounded-xl border border-stone-200/90 dark:border-zinc-800 max-h-[420px] overflow-y-auto bg-white dark:bg-zinc-900">
              {searchingCandidates ? (
                <div className="py-10 text-center text-xs text-stone-500 dark:text-zinc-400">
                  {t('videoLibrary.searchingCandidates')}
                </div>
              ) : candidates.length === 0 ? (
                <div className="py-10 text-center text-xs text-stone-500 dark:text-zinc-400">
                  {t('videoLibrary.noCandidates')}
                </div>
              ) : (
                candidates.map((cand) => {
                  const isCurrent = cand.trackId === replacingItem.video.trackId;
                  const candUrl = getVideoUrl(cand);
                  return (
                    <div
                      key={cand.trackId}
                      className="p-3 border-b border-stone-100 dark:border-zinc-800/80 last:border-b-0 flex flex-col sm:flex-row sm:items-center gap-3 hover:bg-stone-50/75 dark:hover:bg-zinc-800/40 transition-[background-color]"
                    >
                      <a
                        href={candUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="relative w-32 aspect-video rounded-lg overflow-hidden bg-stone-950 shrink-0 block"
                      >
                        {cand.coverUrl ? (
                          <img
                            src={cand.coverUrl}
                            alt={cand.title}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <div className="w-full h-full grid place-items-center text-stone-500">
                            <Video className="size-5" />
                          </div>
                        )}
                        {cand.durationMs ? (
                          <span className="absolute bottom-1 right-1 rounded bg-black/75 text-white px-1 py-0.5 text-[10px] font-mono tabular-nums">
                            {formatDuration(cand.durationMs)}
                          </span>
                        ) : null}
                      </a>

                      <div className="flex-1 min-w-0 space-y-1">
                        <a
                          href={candUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="text-xs font-semibold text-stone-900 dark:text-zinc-100 hover:text-[#c84d20] dark:hover:text-[#ee8358] line-clamp-2"
                        >
                          {cand.title}
                        </a>
                        <div className="flex items-center gap-2 text-[11.5px] text-stone-500 dark:text-zinc-400 flex-wrap">
                          <span className="inline-flex items-center gap-1">
                            {cand.isOfficialChannel && (
                              <BadgeCheck className="size-3.5 text-[#d85a2b] shrink-0" />
                            )}
                            <span>{cand.channelName || cand.artists.join(' / ')}</span>
                          </span>
                          <span className="font-mono text-[10.5px] text-stone-400 dark:text-zinc-500">
                            {cand.trackId}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {(cand.platform === 'bilibili' || cand.platform === 'youtube') && (
                          <Button
                            variant={
                              replaceEmbedTarget?.videoId === cand.trackId
                                ? 'primary'
                                : 'secondary'
                            }
                            size="xs"
                            onClick={() => {
                              if (replaceEmbedTarget?.videoId === cand.trackId) {
                                setReplaceEmbedTarget(null);
                              } else if (
                                cand.platform === 'bilibili' ||
                                cand.platform === 'youtube'
                              ) {
                                setReplaceEmbedTarget({
                                  platform: cand.platform,
                                  videoId: cand.trackId,
                                  title: cand.title,
                                  creatorName: cand.channelName || cand.artists[0],
                                  externalUrl: candUrl,
                                  badgeText: t('videoLibrary.embedCandidateBadge'),
                                });
                              }
                            }}
                          >
                            <Play className="size-3" />
                            {t('videoLibrary.embedCompareBtn')}
                          </Button>
                        )}
                        <a
                          href={candUrl}
                          target="_blank"
                          rel="noreferrer"
                          title={t('videoLibrary.previewVideo')}
                          aria-label={t('videoLibrary.previewVideo')}
                          className="size-7 rounded-lg inline-flex items-center justify-center border border-stone-200 dark:border-zinc-700 text-stone-500 dark:text-zinc-400 hover:bg-stone-100 dark:hover:bg-zinc-800"
                        >
                          <ExternalLink className="size-3" />
                        </a>
                        <Button
                          variant={isCurrent ? 'secondary' : 'primary'}
                          size="xs"
                          disabled={isCurrent || Boolean(committingTrackId)}
                          loading={committingTrackId === cand.trackId}
                          onClick={() => void handleCommitReplace(cand)}
                        >
                          {isCurrent
                            ? t('videoLibrary.currentVideoBadge')
                            : t('videoLibrary.useThisVideo')}
                        </Button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
