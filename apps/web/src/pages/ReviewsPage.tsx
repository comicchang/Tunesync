import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Loader2,
  MoreHorizontal,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  isVideoPlatform,
  type CanonicalTrack,
  type MatchCandidate,
  type ReviewAiTriageResultDto,
  type ReviewBucket,
  type ReviewItemDto,
  type ReviewListResponseDto,
  type ReviewTriageDecision,
  type SyncRuleDto,
  type TrackVersionType,
} from '@tunesync/shared';
import { api } from '../api';
import { localizeMatchReason, useI18n, type TranslationKey } from '../lib/i18n';
import { formatDuration, getPlatformLabel } from '../components/Badges';
import { QueueClearEmblem, SearchEmptyEmblem } from '../components/EmptyIllustrations';
import { VinylCheckButton, getVinylLabelBackground } from '../components/TactileRecordPrimitives';
import { Button, EmptyState, Input, Select, cn } from '../components/ui';

interface Props {
  syncTickNonce: number;
  rules: SyncRuleDto[];
  onRefresh: () => Promise<void>;
  onNotify: (msg: string, isError?: boolean) => void;
}

const REASON_CONFIG = {
  LOW_CONFIDENCE: { key: 'reviews.reason.LOW_CONFIDENCE' as TranslationKey, tone: 'info' },
  VERSION_DEGRADED: {
    key: 'reviews.reason.VERSION_DEGRADED' as TranslationKey,
    tone: 'warning',
  },
  STRICT_MISMATCH: {
    key: 'reviews.reason.STRICT_MISMATCH' as TranslationKey,
    tone: 'warning',
  },
  NOT_FOUND: { key: 'reviews.reason.NOT_FOUND' as TranslationKey, tone: 'error' },
} as const;

type KnownReason = keyof typeof REASON_CONFIG;
type ReviewSort = 'score_desc' | 'score_asc' | 'newest' | 'oldest';

interface ArchiveAnimState {
  groupKey: string;
  reviewId: string;
  kind: 'approved' | 'ignored' | 'reverted';
  phase: 'stamp' | 'fold';
}

interface OutgoingGatefoldGhost {
  key: string;
  dir: 'next' | 'prev';
  orderNo: string;
  title: string;
  artists: string;
  coverUrl?: string;
  seed: string;
  stampKind?: 'approved' | 'ignored' | 'reverted';
  candidates: Array<{ title: string; subtitle: string; scorePct: number; duration: string }>;
}

function buildReviewGroups(items: ReviewItemDto[]) {
  const normGroupToken = (raw: string) =>
    raw
      .normalize('NFKC')
      .toLowerCase()
      .replace(/[\s\p{P}]+/gu, '')
      .trim();
  const groups: Array<{
    key: string;
    sourceTrack: CanonicalTrack;
    items: ReviewItemDto[];
  }> = [];
  const byKey = new Map<string, (typeof groups)[number]>();
  for (const item of items) {
    const normTitle = normGroupToken(item.sourceTrack.title);
    const normArtists = normGroupToken(item.sourceTrack.artists.join('/'));
    const key =
      normTitle && normArtists
        ? `${item.sourceTrack.platform}::${normTitle}::${normArtists}::${item.sourceTrack.versionType}`
        : `${item.sourceTrack.platform}::${item.sourceTrack.trackId}`;
    const existing = byKey.get(key);
    if (existing) {
      existing.items.push(item);
    } else {
      const entry = { key, sourceTrack: item.sourceTrack, items: [item] };
      byKey.set(key, entry);
      groups.push(entry);
    }
  }
  return groups;
}

interface ArchivedLedgerEntry {
  id: string;
  title: string;
  artists: string;
  kind: 'approved' | 'ignored';
}

const SCATTER_SLOTS = [
  {
    leftPct: 1.0,
    topPx: 14,
    zIndex: 16,
    restTransform: 'rotate(-6deg)',
    activeTransform: 'translateY(-4px) rotate(-4.8deg)',
    discPeekPx: 24,
  },
  {
    leftPct: 16.4,
    topPx: 50,
    zIndex: 12,
    restTransform: 'rotate(4.6deg)',
    activeTransform: 'translateY(-4px) rotate(3.4deg)',
    discPeekPx: 18,
  },
  {
    leftPct: 31.8,
    topPx: 18,
    zIndex: 15,
    restTransform: 'rotate(-3.8deg)',
    activeTransform: 'translateY(-4px) rotate(-2.6deg)',
    discPeekPx: 22,
  },
  {
    leftPct: 47.4,
    topPx: 54,
    zIndex: 11,
    restTransform: 'rotate(5.4deg)',
    activeTransform: 'translateY(-4px) rotate(4deg)',
    discPeekPx: 16,
  },
  {
    leftPct: 62.6,
    topPx: 18,
    zIndex: 14,
    restTransform: 'rotate(-4.6deg)',
    activeTransform: 'translateY(-4px) rotate(-3.2deg)',
    discPeekPx: 20,
  },
] as const;

const STACK_SIZE = 5;

function hashString(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function normCompareText(s: string): string {
  return s
    .toLowerCase()
    .replace(/[\s\-_·•.,()[\]（）【】'"`~!@#$%^&*+=<>?/\\|:;，。！？、：；《》]+/g, '')
    .trim();
}

function compareArtists(
  sourceArtists: string[],
  candidate: CanonicalTrack,
  reason?: string | null,
): 'match' | 'knockoff' | 'diff' {
  if (reason && /山寨|同音|形近|黑名单|knockoff|homophone|lookalike/i.test(reason)) {
    return 'knockoff';
  }
  const srcNorms = sourceArtists.map(normCompareText).filter(Boolean);
  const candNorms = candidate.artists.map(normCompareText).filter(Boolean);
  if (srcNorms.length === 0) return 'diff';
  for (const s of srcNorms) {
    for (const c of candNorms) {
      if (s === c) return 'match';
      if (s.length >= 3 && c.length >= 3 && (s.includes(c) || c.includes(s))) {
        return 'match';
      }
    }
  }
  if (isVideoPlatform(candidate.platform)) {
    const normTitle = normCompareText(candidate.title);
    if (srcNorms.some((s) => s.length >= 2 && normTitle.includes(s))) {
      return 'match';
    }
  }
  const backendArtistPct = reason?.match(/(?:歌手|Artist)\s*(\d+)%/i);
  if (backendArtistPct?.[1] && Number(backendArtistPct[1]) >= 85) {
    return 'match';
  }
  return 'diff';
}

function compareAlbums(sourceAlbum?: string, candidateAlbum?: string): boolean {
  if (!sourceAlbum || !candidateAlbum) return false;
  const a = normCompareText(sourceAlbum);
  const b = normCompareText(candidateAlbum);
  if (a.length < 2 || b.length < 2) return false;
  return a === b || a.includes(b) || b.includes(a);
}

function formatCompactViews(views: number | undefined, isEn: boolean): string | null {
  if (!views || views <= 0) return null;
  try {
    return new Intl.NumberFormat(isEn ? 'en-US' : 'zh-CN', {
      notation: 'compact',
      maximumFractionDigits: 1,
    }).format(views);
  } catch {
    return String(views);
  }
}

function getVideoEmbedUrl(track: CanonicalTrack): string | null {
  if (track.platform === 'bilibili') {
    const bvid = track.trackId.startsWith('BV')
      ? track.trackId
      : track.externalUrl?.match(/BV[0-9A-Za-z]{10}/)?.[0];
    if (bvid) {
      return `https://player.bilibili.com/player.html?bvid=${encodeURIComponent(bvid)}&high_quality=1&danmaku=0&autoplay=0`;
    }
    return null;
  }
  if (track.platform === 'youtube') {
    const vid = /^[A-Za-z0-9_-]{11}$/.test(track.trackId)
      ? track.trackId
      : track.externalUrl?.match(/(?:v=|youtu\.be\/)([A-Za-z0-9_-]{11})/)?.[1];
    if (vid) {
      return `https://www.youtube.com/embed/${encodeURIComponent(vid)}?rel=0`;
    }
    return null;
  }
  return null;
}

function buildPageRange(current: number, total: number): Array<number | 'ellipsis'> {
  if (total <= 7) {
    return Array.from({ length: total }, (_, i) => i + 1);
  }
  const pages: Array<number | 'ellipsis'> = [1];
  const start = Math.max(2, current - 1);
  const end = Math.min(total - 1, current + 1);
  if (start > 2) pages.push('ellipsis');
  for (let p = start; p <= end; p++) pages.push(p);
  if (end < total - 1) pages.push('ellipsis');
  pages.push(total);
  return pages;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function getShortVersionCode(version?: TrackVersionType): string | null {
  switch (version) {
    case 'STUDIO':
      return 'STUDIO';
    case 'LIVE':
      return 'LIVE';
    case 'REMIX':
      return 'REMIX';
    case 'ACOUSTIC':
      return 'ACOUSTIC';
    case 'INSTRUMENTAL':
      return 'INST';
    default:
      return null;
  }
}

function getPlatformShortUpper(platform: CanonicalTrack['platform']): string {
  switch (platform) {
    case 'apple_music':
      return 'APPLE';
    case 'youtube_music':
      return 'YT MUSIC';
    case 'qqmusic':
      return 'QQ';
    case 'netease':
      return 'NETEASE';
    default:
      return platform.toUpperCase();
  }
}

/** Deterministic minimalist Swiss / ECM / Charcoal archival cover when a track lacks cover art. */
function ArchivalSleeveFallback({
  seed,
  title,
  orderCode,
  compact = false,
}: {
  seed: string;
  title: string;
  orderCode: string;
  compact?: boolean;
}) {
  const variant = hashString(seed) % 3;
  if (variant === 0) {
    return (
      <div className="relative size-full bg-[#f8f8f5] dark:bg-zinc-800 p-3.5 flex flex-col justify-between overflow-hidden text-[#141413] dark:text-zinc-100">
        <div
          aria-hidden="true"
          className="absolute -right-5 -top-5 size-[96px] rounded-full border-[16px] border-[#141413] dark:border-zinc-200 opacity-90"
        />
        <span className="relative z-10 font-mono text-[8.5px] tracking-[0.16em] text-[#787872] dark:text-zinc-400">
          EDITION · {orderCode}
        </span>
        {!compact && (
          <span className="relative z-10 font-serif text-base font-bold tracking-tight line-clamp-2 pr-4">
            {title}
          </span>
        )}
      </div>
    );
  }
  if (variant === 1) {
    return (
      <div className="relative size-full bg-[#1b1b1a] p-3.5 flex flex-col justify-between overflow-hidden text-[#f4f4f0]">
        <div aria-hidden="true" className="absolute top-3.5 right-3.5 flex gap-1.5">
          <span className="w-2.5 h-16 bg-[#f4f4f0]" />
          <span className="w-2.5 h-11 bg-[#c94a22]" />
          <span className="w-2.5 h-14 bg-[#f4f4f0]/55" />
        </div>
        <span className="relative z-10 font-serif text-sm font-semibold tracking-wide line-clamp-2 max-w-[65%]">
          {title}
        </span>
        {!compact && (
          <span className="relative z-10 font-mono text-[8.5px] tracking-[0.16em] text-white/55">
            NO.{orderCode}
          </span>
        )}
      </div>
    );
  }
  return (
    <div className="relative size-full bg-[#efefe9] dark:bg-zinc-900 p-3.5 flex flex-col justify-between overflow-hidden text-[#141413] dark:text-zinc-100">
      <div aria-hidden="true" className="absolute top-0 inset-x-0 h-[36%] bg-[#c94a22]" />
      <div
        aria-hidden="true"
        className="absolute top-5 right-3.5 size-14 rounded-full bg-[#141413]"
      />
      <span className="relative z-10 font-mono text-[8.5px] tracking-[0.16em] text-white/90">
        CAT · {orderCode}
      </span>
      {!compact && (
        <span className="relative z-10 font-serif text-sm font-bold tracking-tight line-clamp-2">
          {title}
        </span>
      )}
    </div>
  );
}

/** Deterministic archival matrix barcode bars for the left gatefold colophon. */
function MiniMatrixBarcode({ seed }: { seed: string }) {
  const widths = useMemo(() => {
    let h = hashString(seed);
    const out: number[] = [];
    for (let i = 0; i < 15; i++) {
      h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
      out.push((h % 3) + 1);
    }
    return out;
  }, [seed]);

  return (
    <div aria-hidden="true" className="flex items-end gap-[1.5px] h-[17px] opacity-70 shrink-0">
      {widths.map((w, idx) => (
        <i
          key={idx}
          className="block h-full bg-[#141413] dark:bg-zinc-200"
          style={{ width: `${w}px` }}
        />
      ))}
    </div>
  );
}

function HandwrittenCheck({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      className={cn('size-3.5', className)}
      aria-hidden="true"
    >
      <path
        d="M2.5 8.8c1.5 1.4 2.8 2.9 3.6 4.1 1.7-3.4 4.3-6.7 7.4-9.6"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function ReviewsPage({ syncTickNonce, rules, onRefresh, onNotify }: Props) {
  const { t, isEn } = useI18n();

  // Bucket, filter, sort, pagination state
  const [activeBucket, setActiveBucket] = useState<ReviewBucket>('actionable');
  const [ruleFilter, setRuleFilter] = useState('');
  const [reasonFilter, setReasonFilter] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [sort, setSort] = useState<ReviewSort>('score_desc');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [jumpInput, setJumpInput] = useState('1');

  // Lightweight drawers (keeps gatefold + 3D vinyl tabletop pure & calm)
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [catalogOpen, setCatalogOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const moreMenuRef = useRef<HTMLDivElement | null>(null);

  // Server data
  const [listData, setListData] = useState<ReviewListResponseDto | null>(null);
  const [loadingList, setLoadingList] = useState(false);
  const fetchSeqRef = useRef(0);
  const listAbortRef = useRef<AbortController | null>(null);
  // Maps in-flight review ID -> the source bucket it is leaving so switching tabs never hides
  // a newly reverted item from its destination bucket or resurrects it in its origin bucket.
  const inFlightResolvedIdsRef = useRef<Map<string, ReviewBucket>>(new Map());
  const inFlightCountRef = useRef(0);
  const loadListRef = useRef<(opts?: { silent?: boolean }) => Promise<ReviewListResponseDto | null>>(
    async () => null,
  );

  // Selection & mutations
  const [busyId, setBusyId] = useState<string | null>(null);
  const [clearing, setClearing] = useState(false);
  const [batchMode, setBatchMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [minApprovePct, setMinApprovePct] = useState<number>(80);
  const [batchBusyAction, setBatchBusyAction] = useState<
    'select_top_candidate' | 'approve_threshold' | 'ignore' | null
  >(null);
  const lastClickedIndexRef = useRef<number | null>(null);
  const selectAllCheckboxRef = useRef<HTMLInputElement | null>(null);

  // Smooth, zero-flicker gatefold sleeve-glide & vinyl slide state
  const [archiveAnim, setArchiveAnim] = useState<ArchiveAnimState | null>(null);
  const [outgoingGhost, setOutgoingGhost] = useState<OutgoingGatefoldGhost | null>(null);
  const [vinylPullNonce, setVinylPullNonce] = useState(0);
  const ghostTimerRef = useRef<number | null>(null);
  const [sessionArchived, setSessionArchived] = useState<ArchivedLedgerEntry[]>([]);
  const [hoveredCandidateIdx, setHoveredCandidateIdx] = useState<number | null>(null);
  const [hoveredJacketIdx, setHoveredJacketIdx] = useState<number | null>(null);

  // AI Triage state
  const [triageLoading, setTriageLoading] = useState(false);
  const [triageApplying, setTriageApplying] = useState(false);
  const [triagePreview, setTriagePreview] = useState<ReviewAiTriageResultDto | null>(null);
  const [triageShowItems, setTriageShowItems] = useState(false);
  const [triageDecisionFilter, setTriageDecisionFilter] = useState<'ALL' | ReviewTriageDecision>(
    'ALL',
  );
  const [triageSearch, setTriageSearch] = useState('');
  const [triagePage, setTriagePage] = useState(1);
  const TRIAGE_PAGE_SIZE = 50;

  // Manual search state
  const [searchOpenFor, setSearchOpenFor] = useState<string | null>(null);
  const [manualQuery, setManualQuery] = useState('');
  const [manualResults, setManualResults] = useState<CanonicalTrack[]>([]);
  const [manualSearchedFor, setManualSearchedFor] = useState<string | null>(null);
  const [manualError, setManualError] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);

  // Audio / video preview state
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playingAudioKey, setPlayingAudioKey] = useState<string | null>(null);
  const [openEmbedKey, setOpenEmbedKey] = useState<string | null>(null);

  // Active opened record index & active target pressing tab per merged group
  const [focusedIndex, setFocusedIndex] = useState<number>(0);
  const [activeGroupItemId, setActiveGroupItemId] = useState<Record<string, string>>({});

  const ruleMap = useMemo(() => new Map(rules.map((r) => [r.id, r])), [rules]);
  const hasActiveFilters = Boolean(ruleFilter || reasonFilter || sort !== 'score_desc');

  useEffect(() => {
    if (!moreMenuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (moreMenuRef.current && !moreMenuRef.current.contains(e.target as Node)) {
        setMoreMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMoreMenuOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [moreMenuOpen]);

  // Debounce search query
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
    }, 250);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    setPage(1);
    setSelectedIds([]);
    setFocusedIndex(0);
    setOpenEmbedKey(null);
    setSearchOpenFor(null);
  }, [activeBucket, ruleFilter, reasonFilter, debouncedSearch, sort, pageSize]);

  const stopAudio = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.onended = null;
      audioRef.current.onerror = null;
      audioRef.current.pause();
      audioRef.current.removeAttribute('src');
      audioRef.current.load();
    }
    setPlayingAudioKey(null);
  }, []);

  const clearMotionTimers = useCallback(() => {
    if (ghostTimerRef.current !== null) {
      window.clearTimeout(ghostTimerRef.current);
      ghostTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      stopAudio();
      clearMotionTimers();
    };
  }, [stopAudio, clearMotionTimers]);

  const loadList = useCallback(
    async (opts?: { silent?: boolean }): Promise<ReviewListResponseDto | null> => {
      listAbortRef.current?.abort();
      const controller = new AbortController();
      listAbortRef.current = controller;
      const seq = ++fetchSeqRef.current;
      if (!opts?.silent) setLoadingList(true);
      try {
        const res = await api.getReviewsList(
          {
            bucket: activeBucket,
            ruleId: ruleFilter || undefined,
            reason: reasonFilter || undefined,
            search: debouncedSearch || undefined,
            sort,
            page,
            pageSize,
          },
          { signal: controller.signal },
        );
        if (seq !== fetchSeqRef.current || controller.signal.aborted) return null;
        const hiddenMap = inFlightResolvedIdsRef.current;
        const hiddenForBucket = new Set<string>();
        for (const [id, srcBucket] of hiddenMap.entries()) {
          if (srcBucket === activeBucket) hiddenForBucket.add(id);
        }
        const filteredItems =
          hiddenForBucket.size > 0
            ? res.items.filter((it) => !hiddenForBucket.has(it.id))
            : res.items;
        const hiddenHitCount = res.items.length - filteredItems.length;
        const filteredRes: ReviewListResponseDto =
          hiddenHitCount > 0
            ? {
                ...res,
                items: filteredItems,
                total: Math.max(0, res.total - hiddenHitCount),
                counts: {
                  ...res.counts,
                  [activeBucket]: Math.max(0, res.counts[activeBucket] - hiddenHitCount),
                },
              }
            : res;
        setListData(filteredRes);
        setJumpInput(String(filteredRes.page));
        if (filteredRes.page !== page) {
          setPage(filteredRes.page);
        }
        return filteredRes;
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return null;
        if (seq !== fetchSeqRef.current) return null;
        onNotify(err instanceof Error ? err.message : String(err), true);
        return null;
      } finally {
        if (seq === fetchSeqRef.current) {
          setLoadingList(false);
        }
      }
    },
    [activeBucket, ruleFilter, reasonFilter, debouncedSearch, sort, page, pageSize, onNotify],
  );
  loadListRef.current = loadList;

  useEffect(() => {
    void loadList();
    return () => {
      listAbortRef.current?.abort();
    };
  }, [loadList]);

  const initialSignalRef = useRef(true);
  useEffect(() => {
    if (initialSignalRef.current) {
      initialSignalRef.current = false;
      return;
    }
    // Skip reactive background reload while user has optimistic mutations in flight so rapid flipping never stutters
    if (inFlightCountRef.current > 0) return;
    void loadListRef.current({ silent: true });
  }, [syncTickNonce]);

  const refreshBoth = useCallback(async () => {
    await Promise.all([loadList({ silent: true }), onRefresh()]);
  }, [loadList, onRefresh]);

  const items = useMemo(() => listData?.items ?? [], [listData?.items]);
  const counts = listData?.counts ?? { actionable: 0, unmatched: 0, resolved: 0 };
  const total = listData?.total ?? 0;
  const totalPages = listData?.totalPages ?? 1;
  const totalUnresolved = counts.actionable + counts.unmatched;
  const isResolvedBucket = activeBucket === 'resolved';

  const reviewGroups = useMemo(() => buildReviewGroups(items), [items]);

  useEffect(() => {
    const validIds = new Set(items.map((r) => r.id));
    setSelectedIds((prev) => {
      const next = prev.filter((id) => validIds.has(id));
      return next.length === prev.length ? prev : next;
    });
    setFocusedIndex((prev) => {
      if (reviewGroups.length === 0) return 0;
      return Math.min(prev, reviewGroups.length - 1);
    });
  }, [items, reviewGroups.length]);

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const pageIds = useMemo(() => items.map((r) => r.id), [items]);
  const selectedInPage = useMemo(
    () => items.filter((r) => selectedSet.has(r.id)),
    [items, selectedSet],
  );
  const selectedWithCandidateIds = useMemo(
    () => selectedInPage.filter((r) => r.candidates.length > 0).map((r) => r.id),
    [selectedInPage],
  );
  const withCandidatePageIds = useMemo(
    () => items.filter((r) => r.candidates.length > 0).map((r) => r.id),
    [items],
  );
  const highScorePageIds = useMemo(
    () =>
      items
        .filter(
          (r) =>
            r.candidates.length > 0 &&
            Math.round((r.candidates[0]?.score ?? 0) * 100) >= minApprovePct,
        )
        .map((r) => r.id),
    [items, minApprovePct],
  );
  const noCandidatePageIds = useMemo(
    () => items.filter((r) => r.candidates.length === 0).map((r) => r.id),
    [items],
  );
  const allPageSelected = pageIds.length > 0 && selectedInPage.length === pageIds.length;
  const somePageSelected = selectedInPage.length > 0 && selectedInPage.length < pageIds.length;

  useEffect(() => {
    if (selectAllCheckboxRef.current) {
      selectAllCheckboxRef.current.indeterminate = somePageSelected;
    }
  }, [somePageSelected]);

  const toggleAudioPreview = (key: string, url: string) => {
    if (playingAudioKey === key) {
      stopAudio();
      return;
    }
    stopAudio();
    const audio = new Audio(url);
    audioRef.current = audio;
    setPlayingAudioKey(key);
    audio.onended = () => setPlayingAudioKey(null);
    audio.onerror = () => {
      setPlayingAudioKey(null);
      onNotify(t('reviews.previewPlaybackFailed'), true);
    };
    audio.play().catch(() => {
      setPlayingAudioKey(null);
      onNotify(t('reviews.previewPlaybackFailed'), true);
    });
  };

  const toggleSelectGroup = (groupIndex: number, shiftKey: boolean) => {
    const targetGroup = reviewGroups[groupIndex];
    if (!targetGroup) return;
    setSelectedIds((prev) => {
      const next = new Set(prev);
      const allInGroupSelected = targetGroup.items.every((it) => next.has(it.id));
      const willSelect = !allInGroupSelected;
      const start =
        shiftKey && lastClickedIndexRef.current !== null
          ? Math.min(lastClickedIndexRef.current, groupIndex)
          : groupIndex;
      const end =
        shiftKey && lastClickedIndexRef.current !== null
          ? Math.max(lastClickedIndexRef.current, groupIndex)
          : groupIndex;
      for (let gi = start; gi <= end; gi++) {
        const g = reviewGroups[gi];
        if (!g) continue;
        for (const it of g.items) {
          if (willSelect) next.add(it.id);
          else next.delete(it.id);
        }
      }
      return [...next];
    });
    lastClickedIndexRef.current = groupIndex;
  };

  const toggleSelectAllPage = () => {
    if (allPageSelected) {
      const pageSet = new Set(pageIds);
      setSelectedIds((prev) => prev.filter((id) => !pageSet.has(id)));
    } else {
      setSelectedIds((prev) => [...new Set([...prev, ...pageIds])]);
    }
  };

  const launchOutgoingGhost = useCallback(
    (dir: 'next' | 'prev', stampKind?: 'approved' | 'ignored' | 'reverted') => {
      const outgoingGroup = reviewGroups[focusedIndex];
      const outgoingItem = outgoingGroup
        ? outgoingGroup.items.find((it) => it.id === activeGroupItemId[outgoingGroup.key]) ??
          outgoingGroup.items[0]
        : null;
      if (!outgoingGroup || !outgoingItem) return;
      clearMotionTimers();
      setOutgoingGhost({
        key: `${outgoingGroup.key}-${Date.now()}`,
        dir,
        orderNo: String((page - 1) * pageSize + focusedIndex + 1).padStart(3, '0'),
        title: outgoingItem.sourceTrack.title,
        artists: outgoingItem.sourceTrack.artists.join(' / '),
        coverUrl: outgoingItem.sourceTrack.coverUrl,
        seed: outgoingGroup.key,
        stampKind,
        candidates: outgoingItem.candidates.slice(0, 5).map((c) => ({
          title: c.track.title,
          subtitle: c.track.artists.join(' / '),
          scorePct: Math.round(c.score * 100),
          duration: formatDuration(c.track.durationMs),
        })),
      });
      ghostTimerRef.current = window.setTimeout(() => {
        setOutgoingGhost(null);
        ghostTimerRef.current = null;
      }, 320);
    },
    [reviewGroups, focusedIndex, activeGroupItemId, page, pageSize, clearMotionTimers],
  );

  // Instant, buttery-smooth sleeve swap: outgoing gatefold glides smoothly off top while new gatefold settles & vinyl slides out!
  const openVinylRecord = useCallback(
    (nextIndex: number) => {
      if (reviewGroups.length === 0) return;
      const clamped = Math.max(0, Math.min(reviewGroups.length - 1, nextIndex));
      if (clamped === focusedIndex) return;
      const dir: 'next' | 'prev' = clamped > focusedIndex ? 'next' : 'prev';

      stopAudio();
      launchOutgoingGhost(dir);
      setFocusedIndex(clamped);
      setVinylPullNonce((n) => n + 1);
      setOpenEmbedKey(null);
      setSearchOpenFor(null);
    },
    [reviewGroups.length, focusedIndex, stopAudio, launchOutgoingGhost],
  );

  // Instant optimistic stamp & page-turn (~180ms), while remote platform write completes safely in background!
  const performVinylArchive = useCallback(
    async (
      groupKey: string,
      item: ReviewItemDto,
      kind: 'approved' | 'ignored' | 'reverted',
      mutation: () => Promise<string | void>,
      defaultSuccessMsg: string,
      extraRemovedIds?: string[],
    ) => {
      const removedIds = extraRemovedIds && extraRemovedIds.length > 0 ? extraRemovedIds : [item.id];
      if (removedIds.some((id) => inFlightResolvedIdsRef.current.has(id))) return;

      stopAudio();
      clearMotionTimers();
      setOpenEmbedKey(null);
      setSearchOpenFor(null);

      for (const id of removedIds) {
        inFlightResolvedIdsRef.current.set(id, activeBucket);
      }
      inFlightCountRef.current += 1;

      // Start remote write immediately in background (do NOT block UI flip!)
      const mutationPromise = mutation();

      // Tactile 180ms archival stamp + vinyl retract beat
      setBusyId(item.id);
      setArchiveAnim({ groupKey, reviewId: item.id, kind, phase: 'stamp' });
      await sleep(180);

      const removedSet = new Set(removedIds);
      const removedCount = removedIds.length;

      // Capture stamped outgoing gatefold & advance immediately!
      launchOutgoingGhost('next', kind);
      setArchiveAnim(null);
      setBusyId(null);

      if (kind !== 'reverted') {
        setSessionArchived((prev) => [
          {
            id: `${item.id}-${Date.now()}`,
            title: item.sourceTrack.title,
            artists: item.sourceTrack.artists.join(' / '),
            kind,
          },
          ...prev.slice(0, 8),
        ]);
      }

      const currentItems = listData?.items ?? [];
      const nextItems = currentItems.filter((it) => !removedSet.has(it.id));
      const nextGroups = buildReviewGroups(nextItems);

      setListData((prev) => {
        if (!prev) return prev;
        const nextTotal = Math.max(0, prev.total - removedCount);
        const nextCounts = { ...prev.counts };
        if (kind === 'reverted') {
          nextCounts.resolved = Math.max(0, nextCounts.resolved - removedCount);
          const goesToUnmatched = item.reason === 'NOT_FOUND' && item.candidates.length === 0;
          if (goesToUnmatched) {
            nextCounts.unmatched = nextCounts.unmatched + removedCount;
          } else {
            nextCounts.actionable = nextCounts.actionable + removedCount;
          }
        } else {
          if (activeBucket === 'actionable') {
            nextCounts.actionable = Math.max(0, nextCounts.actionable - removedCount);
          } else if (activeBucket === 'unmatched') {
            nextCounts.unmatched = Math.max(0, nextCounts.unmatched - removedCount);
          }
          nextCounts.resolved = nextCounts.resolved + removedCount;
        }
        return {
          ...prev,
          items: nextItems,
          total: nextTotal,
          totalPages: Math.max(1, Math.ceil(nextTotal / prev.pageSize)),
          counts: nextCounts,
        };
      });

      const curAtSameSlot = nextGroups[focusedIndex];
      if (curAtSameSlot && curAtSameSlot.key === groupKey) {
        if (focusedIndex + 1 < nextGroups.length) {
          setFocusedIndex(focusedIndex + 1);
        } else if (page < totalPages) {
          setFocusedIndex(0);
          setPage(page + 1);
        }
      } else if (focusedIndex >= nextGroups.length && nextGroups.length > 0) {
        if (page < totalPages) {
          setFocusedIndex(0);
          setPage(page + 1);
        } else {
          setFocusedIndex(nextGroups.length - 1);
        }
      } else if (nextGroups.length === 0) {
        if (page < totalPages) {
          setFocusedIndex(0);
          setPage(page + 1);
        } else {
          setFocusedIndex(0);
        }
      }

      setVinylPullNonce((n) => n + 1);

      // Reconcile remote write result in background (rollback & reload on error)
      mutationPromise
        .then(async (customMsg) => {
          onNotify(typeof customMsg === 'string' && customMsg ? customMsg : defaultSuccessMsg);
          for (const id of removedIds) {
            inFlightResolvedIdsRef.current.delete(id);
          }
          inFlightCountRef.current = Math.max(0, inFlightCountRef.current - 1);
          if (inFlightCountRef.current === 0) {
            // Use latest loadListRef so switching tabs mid-flight refreshes the currently visible tab
            await loadListRef.current({ silent: true });
            void onRefresh();
          }
        })
        .catch(async (err) => {
          for (const id of removedIds) {
            inFlightResolvedIdsRef.current.delete(id);
          }
          inFlightCountRef.current = Math.max(0, inFlightCountRef.current - 1);
          onNotify(err instanceof Error ? err.message : String(err), true);
          await loadListRef.current({ silent: true });
        });
    },
    [
      stopAudio,
      clearMotionTimers,
      launchOutgoingGhost,
      listData,
      activeBucket,
      focusedIndex,
      page,
      totalPages,
      loadList,
      onRefresh,
      onNotify,
    ],
  );

  const runBatchResolve = async (
    targetIds: string[],
    action: 'select_top_candidate' | 'ignore',
    busyKey: 'select_top_candidate' | 'approve_threshold' | 'ignore',
    messages: {
      success: (count: number) => string;
      partial: (succeeded: number, failed: number, firstErr: string) => string;
    },
  ) => {
    setBatchBusyAction(busyKey);
    try {
      let totalSucceeded = 0;
      let totalFailed = 0;
      const allErrors: Array<{ id: string; error: string }> = [];

      for (let i = 0; i < targetIds.length; i += 200) {
        const chunk = targetIds.slice(i, i + 200);
        const res = await api.batchResolveReviews({ reviewIds: chunk, action });
        totalSucceeded += res.succeeded;
        totalFailed += res.failed;
        allErrors.push(...res.errors);
      }

      const failedSet = new Set(allErrors.map((e) => e.id));
      setSelectedIds((prev) => {
        const remaining = prev.filter((id) => !targetIds.includes(id) || failedSet.has(id));
        if (busyKey === 'approve_threshold' && failedSet.size > 0) {
          return [...new Set([...remaining, ...failedSet])];
        }
        return remaining;
      });
      setVinylPullNonce((n) => n + 1);
      await refreshBoth();
      if (totalFailed === 0) {
        onNotify(messages.success(totalSucceeded));
      } else {
        const firstErr = allErrors[0]?.error
          ? t('reviews.firstErrorPart', { error: allErrors[0].error })
          : '';
        onNotify(messages.partial(totalSucceeded, totalFailed, firstErr), totalSucceeded === 0);
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBatchBusyAction(null);
    }
  };

  const handleBatchResolve = async (action: 'select_top_candidate' | 'ignore') => {
    const targetIds =
      action === 'select_top_candidate'
        ? selectedWithCandidateIds
        : selectedInPage.map((r) => r.id);
    if (targetIds.length === 0) return;

    const confirmMsg =
      action === 'ignore'
        ? t('reviews.confirmBatchIgnore', { count: targetIds.length })
        : t('reviews.confirmBatchApprove', { count: targetIds.length });
    if (!confirm(confirmMsg)) return;

    await runBatchResolve(
      targetIds,
      action,
      action,
      action === 'ignore'
        ? {
            success: (count) => t('reviews.batchIgnoreSuccess', { count }),
            partial: (ok, fail, errPart) =>
              t('reviews.batchIgnorePartial', { ok, fail, errPart }),
          }
        : {
            success: (count) => t('reviews.batchApproveSuccess', { count }),
            partial: (ok, fail, errPart) =>
              t('reviews.batchApprovePartial', { ok, fail, errPart }),
          },
    );
  };

  const handleApproveByThreshold = async () => {
    if (highScorePageIds.length === 0) return;
    const isFiltered = Boolean(ruleFilter || reasonFilter || debouncedSearch);
    const scope = isFiltered ? t('reviews.scopeFiltered') : t('reviews.scopePage');
    const confirmMsg = t('reviews.confirmApproveThreshold', {
      scope,
      pct: minApprovePct,
      count: highScorePageIds.length,
    });
    if (!confirm(confirmMsg)) return;

    await runBatchResolve(highScorePageIds, 'select_top_candidate', 'approve_threshold', {
      success: (count) => t('reviews.approveThresholdSuccess', { pct: minApprovePct, count }),
      partial: (ok, fail, errPart) =>
        t('reviews.approveThresholdPartial', { pct: minApprovePct, ok, fail, errPart }),
    });
  };

  const handleTriagePreview = async () => {
    setTriageLoading(true);
    try {
      const res = await api.aiTriageReviews({
        dryRun: true,
        ruleId: ruleFilter || undefined,
        bucket: 'all_unresolved',
        useAi: true,
        autoApproveThreshold: minApprovePct / 100,
        archiveUnmatched: true,
      });
      setTriagePreview(res);
      setTriageShowItems(false);
      setTriageDecisionFilter('ALL');
      setTriageSearch('');
      setTriagePage(1);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setTriageLoading(false);
    }
  };

  const handleTriageApply = async () => {
    if (!triagePreview) return;
    const totalWillHandle =
      triagePreview.autoApproveCount +
      triagePreview.autoResolveDegradedCount +
      triagePreview.autoArchiveUnmatchedCount;
    if (totalWillHandle === 0) {
      setTriagePreview(null);
      return;
    }
    if (
      !confirm(
        t('reviews.triageConfirmApply', {
          approve: triagePreview.autoApproveCount,
          degraded: triagePreview.autoResolveDegradedCount,
          archive: triagePreview.autoArchiveUnmatchedCount,
        }),
      )
    ) {
      return;
    }
    setTriageApplying(true);
    try {
      const res = await api.aiTriageReviews({
        dryRun: false,
        ruleId: ruleFilter || undefined,
        bucket: 'all_unresolved',
        useAi: true,
        autoApproveThreshold: minApprovePct / 100,
        archiveUnmatched: true,
      });
      setTriagePreview(null);
      setVinylPullNonce((n) => n + 1);
      await refreshBoth();
      onNotify(
        t('reviews.triageAppliedToast', {
          approved: res.appliedApprovedCount,
          archived: res.appliedArchivedCount,
          remaining: res.keepForHumanCount,
          failed: res.failedCount,
        }),
        res.failedCount > 0 && res.appliedApprovedCount === 0 && res.appliedArchivedCount === 0,
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setTriageApplying(false);
    }
  };

  const handleSelectCandidate = useCallback(
    async (groupKey: string, item: ReviewItemDto, candidateIndex: number) => {
      await performVinylArchive(
        groupKey,
        item,
        'approved',
        async () => {
          await api.resolveReview(item.id, { action: 'select_candidate', candidateIndex });
        },
        t('reviews.addedToTargetPlaylist'),
      );
    },
    [performVinylArchive, t],
  );

  const handleBlockCandidateArtist = useCallback(
    async (item: ReviewItemDto, candidateIndex: number) => {
      const cand = item.candidates[candidateIndex];
      const artistName = cand?.track.artists[0]?.trim();
      if (!artistName) return;
      if (!confirm(t('reviews.confirmBlockArtist', { artist: artistName }))) return;
      setBusyId(item.id);
      try {
        await api.resolveReview(item.id, {
          action: 'block_artist',
          candidateIndex,
          blockArtistName: artistName,
        });
        await refreshBoth();
        onNotify(t('reviews.blockedArtistToast', { artist: artistName }));
      } catch (err) {
        onNotify(err instanceof Error ? err.message : String(err), true);
      } finally {
        setBusyId(null);
      }
    },
    [refreshBoth, onNotify, t],
  );

  const handleManualPick = async (groupKey: string, item: ReviewItemDto, track: CanonicalTrack) => {
    await performVinylArchive(
      groupKey,
      item,
      'approved',
      async () => {
        await api.resolveReview(item.id, { action: 'manual_track', customTrack: track });
        setSearchOpenFor(null);
        setManualResults([]);
        setManualSearchedFor(null);
        setManualError(null);
      },
      t('reviews.manuallySelectedAndAdded', { trackTitle: track.title }),
    );
  };

  const handleIgnore = useCallback(
    async (groupKey: string, item: ReviewItemDto) => {
      await performVinylArchive(
        groupKey,
        item,
        'ignored',
        async () => {
          await api.resolveReview(item.id, { action: 'ignore' });
        },
        t('reviews.markedAsIgnoredFuture'),
      );
    },
    [performVinylArchive, t],
  );

  const handleRevert = useCallback(
    async (groupKey: string, item: ReviewItemDto) => {
      await performVinylArchive(
        groupKey,
        item,
        'reverted',
        async () => {
          const res = await api.revertReview(item.id);
          if (res.removeWarning) {
            return t('reviews.vinylRevertSuccessWarn', { warning: res.removeWarning });
          }
          if (res.removedFromPlaylist) {
            return t('reviews.vinylRevertSuccessRemoved');
          }
          return t('reviews.vinylRevertSuccess');
        },
        t('reviews.vinylRevertSuccess'),
      );
    },
    [performVinylArchive, t],
  );

  const handleIgnoreGroup = async (groupKey: string, groupItems: ReviewItemDto[]) => {
    if (groupItems.length === 0) return;
    if (groupItems.length === 1) {
      await handleIgnore(groupKey, groupItems[0]!);
      return;
    }
    const lead = groupItems[0]!;
    await performVinylArchive(
      groupKey,
      lead,
      'ignored',
      async () => {
        await api.batchResolveReviews({
          reviewIds: groupItems.map((it) => it.id),
          action: 'ignore',
        });
      },
      t('reviews.batchIgnoreSuccess', { count: groupItems.length }),
      groupItems.map((it) => it.id),
    );
  };

  const handleClearAll = async () => {
    const activeRuleName = ruleFilter ? ruleMap.get(ruleFilter)?.name : null;
    const scope = activeRuleName
      ? t('reviews.clearScopeRule', { name: activeRuleName })
      : t('reviews.clearScopeAll');
    if (!confirm(t('reviews.confirmClearQueue', { scope }))) {
      return;
    }
    setClearing(true);
    try {
      const res = await api.clearReviews('reset_for_resync', ruleFilter || undefined);
      setTriagePreview(null);
      setSessionArchived([]);
      await refreshBoth();
      onNotify(
        t('reviews.clearedQueueToast', {
          cleared: res.clearedReviews,
          reset: res.resetMappings,
        }),
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setClearing(false);
    }
  };

  const handleManualSearch = async (item: ReviewItemDto) => {
    const rule = ruleMap.get(item.ruleId);
    if (!rule) {
      onNotify(t('reviews.syncRuleNotFound'), true);
      return;
    }
    if (!manualQuery.trim()) return;
    const searchAccountId =
      item.direction === 'REVERSE' ? rule.sourceAccountId : rule.targetAccountId;
    setSearching(true);
    setManualError(null);
    setManualSearchedFor(null);
    try {
      const tracks = await api.searchAccountTracks(searchAccountId, manualQuery.trim());
      setManualResults(tracks);
      setManualSearchedFor(item.id);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setManualResults([]);
      setManualError(msg);
      onNotify(msg, true);
    } finally {
      setSearching(false);
    }
  };

  // Keyboard shortcuts (←/→ or J/K switch vinyl disc, 1-5/A pick pressing, X ignore, B block artist)
  useEffect(() => {
    if (reviewGroups.length === 0) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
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
      if (busyId !== null || batchBusyAction !== null || triageApplying || archiveAnim !== null) {
        return;
      }

      const group = reviewGroups[focusedIndex];
      if (!group) return;
      const selectedId = activeGroupItemId[group.key];
      const current = group.items.find((it) => it.id === selectedId) ?? group.items[0];
      if (!current) return;

      const key = e.key.toLowerCase();
      if (key === 'arrowright' || key === 'j') {
        e.preventDefault();
        openVinylRecord(focusedIndex + 1);
      } else if (key === 'arrowleft' || key === 'k') {
        e.preventDefault();
        openVinylRecord(focusedIndex - 1);
      } else if (!isResolvedBucket && key === 'a') {
        if (current.candidates.length > 0) {
          e.preventDefault();
          void handleSelectCandidate(group.key, current, 0);
        }
      } else if (!isResolvedBucket && ['1', '2', '3', '4', '5'].includes(key)) {
        const idx = Number(key) - 1;
        if (current.candidates[idx]) {
          e.preventDefault();
          void handleSelectCandidate(group.key, current, idx);
        }
      } else if (!isResolvedBucket && key === 'x') {
        e.preventDefault();
        void handleIgnore(group.key, current);
      } else if (!isResolvedBucket && key === 'b') {
        const topCand = current.candidates[0];
        if (
          topCand?.track.artists[0]?.trim() &&
          compareArtists(current.sourceTrack.artists, topCand.track, topCand.reason) !== 'match'
        ) {
          e.preventDefault();
          void handleBlockCandidateArtist(current, 0);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    isResolvedBucket,
    reviewGroups,
    activeGroupItemId,
    focusedIndex,
    busyId,
    batchBusyAction,
    triageApplying,
    archiveAnim,
    handleSelectCandidate,
    handleIgnore,
    handleBlockCandidateArtist,
    openVinylRecord,
  ]);

  const handleJumpPage = () => {
    const parsed = Number.parseInt(jumpInput, 10);
    if (!Number.isFinite(parsed)) {
      setJumpInput(String(page));
      return;
    }
    const clamped = Math.min(Math.max(parsed, 1), totalPages);
    setPage(clamped);
    setJumpInput(String(clamped));
  };

  const bucketTabs: Array<{ id: ReviewBucket; label: string; count: number }> = [
    { id: 'actionable', label: t('reviews.bucket.actionable'), count: counts.actionable },
    { id: 'unmatched', label: t('reviews.bucket.unmatched'), count: counts.unmatched },
    { id: 'resolved', label: t('reviews.bucket.resolved'), count: counts.resolved },
  ];

  const triageTotalActionable = triagePreview
    ? triagePreview.autoApproveCount +
      triagePreview.autoResolveDegradedCount +
      triagePreview.autoArchiveUnmatchedCount
    : 0;

  const triageFilteredItems = useMemo(() => {
    if (!triagePreview) return [];
    const q = triageSearch.trim().toLowerCase();
    return triagePreview.items.filter((row) => {
      if (triageDecisionFilter !== 'ALL' && row.decision !== triageDecisionFilter) {
        return false;
      }
      if (!q) return true;
      return (
        row.sourceTitle.toLowerCase().includes(q) ||
        row.sourceArtists.some((a) => a.toLowerCase().includes(q)) ||
        (row.candidateTitle?.toLowerCase().includes(q) ?? false) ||
        (row.candidateArtists?.some((a) => a.toLowerCase().includes(q)) ?? false) ||
        row.reason.toLowerCase().includes(q)
      );
    });
  }, [triagePreview, triageDecisionFilter, triageSearch]);

  const triageTotalPages = Math.max(1, Math.ceil(triageFilteredItems.length / TRIAGE_PAGE_SIZE));
  const safeTriagePage = Math.min(triagePage, triageTotalPages);
  const triagePagedItems = useMemo(() => {
    const start = (safeTriagePage - 1) * TRIAGE_PAGE_SIZE;
    return triageFilteredItems.slice(start, start + TRIAGE_PAGE_SIZE);
  }, [triageFilteredItems, safeTriagePage]);

  const selectTriageCategory = (decision: 'ALL' | ReviewTriageDecision) => {
    if (triageShowItems && triageDecisionFilter === decision && decision !== 'ALL') {
      setTriageDecisionFilter('ALL');
    } else {
      setTriageDecisionFilter(decision);
      setTriageShowItems(true);
    }
    setTriagePage(1);
  };

  const activeGroup = reviewGroups[focusedIndex] ?? reviewGroups[0] ?? null;
  const activeItem = activeGroup
    ? activeGroup.items.find((it) => it.id === activeGroupItemId[activeGroup.key]) ??
      activeGroup.items[0]!
    : null;
  const isArchivingCurrent = Boolean(
    archiveAnim && activeGroup && archiveAnim.groupKey === activeGroup.key,
  );

  // 5-record physical stack slice for the scattered 3D vinyl tabletop
  const stackIndexInPage = Math.floor(focusedIndex / STACK_SIZE);
  const stackStart = stackIndexInPage * STACK_SIZE;
  const visibleStackGroups = reviewGroups.slice(stackStart, stackStart + STACK_SIZE);
  const stacksPerPage = Math.max(1, Math.ceil(pageSize / STACK_SIZE));
  const currentGlobalStack = (page - 1) * stacksPerPage + stackIndexInPage + 1;
  const totalEstimatedStacks = Math.max(
    currentGlobalStack,
    Math.ceil(Math.max(total, reviewGroups.length) / STACK_SIZE),
  );
  const currentShownEndGlobal = (page - 1) * pageSize + stackStart + visibleStackGroups.length;
  const remainingBeyondStack = Math.max(0, total - currentShownEndGlobal);
  const hasNextStackInPage = stackStart + STACK_SIZE < reviewGroups.length;
  const hasPrevStackInPage = stackStart > 0;
  const hasNextServerPage = page < totalPages;
  const hasPrevServerPage = page > 1;

  const handleAdvanceStack = () => {
    if (hasNextStackInPage) {
      openVinylRecord(stackStart + STACK_SIZE);
    } else if (hasNextServerPage) {
      stopAudio();
      launchOutgoingGhost('next');
      setFocusedIndex(0);
      setPage((p) => p + 1);
      setVinylPullNonce((n) => n + 1);
    } else if (stackStart > 0) {
      openVinylRecord(0);
    } else if (page > 1) {
      stopAudio();
      launchOutgoingGhost('prev');
      setFocusedIndex(0);
      setPage(1);
      setVinylPullNonce((n) => n + 1);
    } else {
      setCatalogOpen((v) => !v);
    }
  };

  const handlePrevStack = () => {
    if (hasPrevStackInPage) {
      openVinylRecord(Math.max(0, stackStart - STACK_SIZE));
    } else if (hasPrevServerPage) {
      stopAudio();
      launchOutgoingGhost('prev');
      setFocusedIndex(0);
      setPage((p) => Math.max(1, p - 1));
      setVinylPullNonce((n) => n + 1);
    }
  };

  const renderInlinePrintNote = (
    source: CanonicalTrack,
    cand: MatchCandidate,
    artistState: 'match' | 'knockoff' | 'diff',
  ) => {
    const albumMatched = compareAlbums(source.album, cand.track.album);
    const deltaSec =
      source.durationMs && cand.track.durationMs
        ? Math.round((cand.track.durationMs - source.durationMs) / 1000)
        : null;
    const deltaStr =
      deltaSec !== null
        ? deltaSec === 0
          ? '±0s'
          : deltaSec > 0
            ? `+${deltaSec}s`
            : `${deltaSec}s`
        : null;
    const viewsText = formatCompactViews(cand.track.videoViewCount, isEn);

    const parts: string[] = [];
    if (artistState === 'match' && albumMatched) {
      parts.push(t('reviews.vinylArtistAlbumMatch'));
    } else if (artistState === 'match') {
      parts.push(t('reviews.diff.artistMatch'));
    } else if (artistState === 'knockoff') {
      parts.push(t('reviews.diff.artistKnockoff'));
    } else {
      parts.push(t('reviews.vinylArtistDiffShort'));
    }
    if (deltaStr) parts.push(deltaStr);
    if (cand.track.isOfficialChannel) parts.push(t('reviews.diff.officialChannel'));
    if (viewsText) parts.push(viewsText);

    return {
      text: parts.join(' · '),
      strong: artistState === 'match',
    };
  };

  return (
    <div className="max-w-[1300px] mx-auto px-5 space-y-6 pb-8 overflow-x-clip">
      {/* =====================================================================
          SOFT SYMMETRICAL GALLERY HEADER (Unified 32px midline, whisper-light borders)
         ===================================================================== */}
      <div className="pb-4 border-b border-stone-200/60 dark:border-zinc-800/70 flex flex-col xl:flex-row xl:items-center justify-between gap-3.5">
        <div className="flex items-center gap-3.5 flex-wrap">
          <h1 className="text-[18px] font-bold tracking-[-0.02em] text-[#141413] dark:text-zinc-100 shrink-0">
            {t('common.reviewQueue')}
          </h1>

          <div
            role="tablist"
            className="inline-flex items-center h-8 p-[3px] rounded-full bg-stone-200/55 dark:bg-zinc-900/90"
          >
            {bucketTabs.map((tab) => {
              const active = activeBucket === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setActiveBucket(tab.id)}
                  className={cn(
                    'h-full px-3.5 rounded-full inline-flex items-center gap-1.5 text-[12px] transition-all cursor-pointer whitespace-nowrap',
                    active
                      ? 'bg-white dark:bg-zinc-800 text-[#141413] dark:text-zinc-100 font-semibold shadow-[0_1px_3px_rgba(20,20,19,0.08)]'
                      : 'text-[#73736e] dark:text-zinc-400 hover:text-[#141413] dark:hover:text-zinc-200',
                  )}
                >
                  <span>{tab.label}</span>
                  <span
                    className={cn(
                      'font-mono text-[11px] tabular-nums',
                      active ? 'text-[#c94a22] font-semibold' : 'text-[#9a9a94] dark:text-zinc-500',
                    )}
                  >
                    {tab.count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {/* Soft 32px Pill Search Input */}
          <div className="relative w-44 sm:w-52 h-8">
            <Search
              aria-hidden="true"
              className="size-3.5 text-[#9a9a94] dark:text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder={t('reviews.searchTitleArtistOr')}
              className="w-full h-full pl-8 pr-7 rounded-full bg-white/90 dark:bg-zinc-900 border border-stone-200/75 dark:border-zinc-800 shadow-[0_1px_2px_rgba(20,20,19,0.03)] focus:bg-white focus:border-stone-400/80 dark:focus:border-zinc-600 focus:outline-none text-[12px] text-[#141413] dark:text-zinc-200 placeholder:text-[#a3a39d] dark:placeholder:text-zinc-500 transition-colors"
            />
            {searchInput && (
              <button
                type="button"
                onClick={() => setSearchInput('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#9a9a94] hover:text-[#141413] dark:hover:text-zinc-100 cursor-pointer"
                aria-label={t('common.clearSelection')}
              >
                <X className="size-3" />
              </button>
            )}
          </div>

          {/* Soft 32px Pill Utility Capsule (zero hard grid dividers) */}
          <div className="inline-flex items-center h-8 px-1 gap-0.5 rounded-full bg-white/90 dark:bg-zinc-900 border border-stone-200/75 dark:border-zinc-800 shadow-[0_1px_2px_rgba(20,20,19,0.03)]">
            <button
              type="button"
              onClick={() => setFiltersOpen((v) => !v)}
              className={cn(
                'h-6 px-2.5 rounded-full inline-flex items-center gap-1.5 text-[12px] transition-colors cursor-pointer whitespace-nowrap',
                filtersOpen || hasActiveFilters
                  ? 'bg-stone-100 dark:bg-zinc-800 text-[#141413] dark:text-zinc-100 font-semibold'
                  : 'text-[#6b6b66] dark:text-zinc-400 hover:text-[#141413] dark:hover:text-zinc-100 hover:bg-stone-100/80 dark:hover:bg-zinc-800/60',
              )}
            >
              <span>{t('reviews.bookFilterBtn')}</span>
              {hasActiveFilters && <span className="size-1.5 rounded-full bg-[#c94a22]" />}
            </button>

            {!isResolvedBucket && items.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setBatchMode((prev) => {
                    if (prev) setSelectedIds([]);
                    else setCatalogOpen(true);
                    return !prev;
                  });
                }}
                className={cn(
                  'h-6 px-2.5 rounded-full inline-flex items-center text-[12px] transition-colors cursor-pointer whitespace-nowrap',
                  batchMode || selectedInPage.length > 0
                    ? 'bg-stone-900 text-white dark:bg-zinc-100 dark:text-zinc-950 font-semibold'
                    : 'text-[#6b6b66] dark:text-zinc-400 hover:text-[#141413] dark:hover:text-zinc-100 hover:bg-stone-100/80 dark:hover:bg-zinc-800/60',
                )}
              >
                {t('reviews.vinylBatchShort')}
              </button>
            )}

            <button
              type="button"
              disabled={loadingList}
              onClick={() => void loadList()}
              title={t('common.refresh')}
              className="size-6 rounded-full inline-grid place-items-center text-[#8c8c87] hover:text-[#141413] dark:hover:text-zinc-100 hover:bg-stone-100/80 dark:hover:bg-zinc-800/60 transition-colors cursor-pointer disabled:opacity-40"
            >
              <RefreshCw className={cn('size-3.5', loadingList && 'animate-spin')} />
            </button>

            {totalUnresolved > 0 && (
              <div ref={moreMenuRef} className="relative">
                <button
                  type="button"
                  disabled={triageLoading || triageApplying || clearing}
                  onClick={() => setMoreMenuOpen((v) => !v)}
                  title={t('reviews.vinylMoreActions')}
                  aria-label={t('reviews.vinylMoreActions')}
                  aria-expanded={moreMenuOpen}
                  className={cn(
                    'size-6 rounded-full inline-grid place-items-center transition-colors cursor-pointer disabled:opacity-40',
                    moreMenuOpen
                      ? 'bg-stone-100 dark:bg-zinc-800 text-[#141413] dark:text-zinc-100'
                      : 'text-[#8c8c87] hover:text-[#141413] dark:hover:text-zinc-100 hover:bg-stone-100/80 dark:hover:bg-zinc-800/60',
                  )}
                >
                  {clearing ? (
                    <Loader2 className="size-3.5 animate-spin" />
                  ) : (
                    <MoreHorizontal className="size-3.5" />
                  )}
                </button>

                {moreMenuOpen && (
                  <div className="animate-ts-popover-down absolute right-0 top-[calc(100%+8px)] z-50 w-72 rounded-xl bg-white dark:bg-zinc-900 border border-stone-200/90 dark:border-zinc-800 shadow-[0_14px_32px_-8px_rgba(20,20,19,0.16)] p-1.5">
                    <button
                      type="button"
                      disabled={triageLoading || triageApplying || clearing}
                      onClick={() => {
                        setMoreMenuOpen(false);
                        void handleClearAll();
                      }}
                      className="w-full text-left px-3 py-2.5 rounded-lg hover:bg-rose-50/70 dark:hover:bg-rose-950/30 transition-colors cursor-pointer disabled:opacity-40 group/clr"
                    >
                      <div className="flex items-center gap-2 text-[12.5px] font-semibold text-rose-700 dark:text-rose-400">
                        <Trash2 className="size-3.5 shrink-0" />
                        <span>
                          {ruleFilter
                            ? t('reviews.clearRuleReMatch')
                            : t('reviews.clearQueueReMatch')}
                        </span>
                      </div>
                      <p className="mt-1 pl-[22px] text-[11px] leading-relaxed text-stone-500 dark:text-zinc-400">
                        {t('reviews.vinylClearQueueDesc')}
                      </p>
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Primary 32px Soft Ink Pill Action */}
          {totalUnresolved > 0 && (
            <button
              type="button"
              disabled={triageLoading || triageApplying || clearing}
              onClick={handleTriagePreview}
              className="h-8 px-4 rounded-full bg-stone-900 hover:bg-[#c94a22] dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-[#e05a2b] dark:hover:text-white text-white text-[12px] font-medium inline-flex items-center gap-1.5 shadow-[0_2px_6px_rgba(20,20,19,0.12)] transition-colors cursor-pointer disabled:opacity-40 whitespace-nowrap"
            >
              {triageLoading && <Loader2 className="size-3 animate-spin" />}
              <span>
                {triageLoading ? t('reviews.triageScanning') : t('reviews.vinylTriageShort')}
              </span>
            </button>
          )}
        </div>
      </div>

      {/* Collapsible Filter Strip (Soft rounded tray matching top gallery pills) */}
      {filtersOpen && (
        <div className="rounded-2xl bg-stone-100/70 dark:bg-zinc-900/80 ring-1 ring-stone-200/50 dark:ring-zinc-800/80 p-2 grid grid-cols-1 sm:grid-cols-3 gap-2">
          <Select size="sm" value={ruleFilter} onChange={(e) => setRuleFilter(e.target.value)}>
            <option value="">{t('reviews.allSyncRulesShort')}</option>
            {rules.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </Select>
          <Select size="sm" value={reasonFilter} onChange={(e) => setReasonFilter(e.target.value)}>
            <option value="">{t('reviews.allReasons')}</option>
            <option value="LOW_CONFIDENCE">{t(REASON_CONFIG.LOW_CONFIDENCE.key)}</option>
            <option value="VERSION_DEGRADED">{t(REASON_CONFIG.VERSION_DEGRADED.key)}</option>
            <option value="STRICT_MISMATCH">{t(REASON_CONFIG.STRICT_MISMATCH.key)}</option>
            <option value="NOT_FOUND">{t(REASON_CONFIG.NOT_FOUND.key)}</option>
          </Select>
          <Select size="sm" value={sort} onChange={(e) => setSort(e.target.value as ReviewSort)}>
            <option value="score_desc">{t('reviews.sort.scoreDesc')}</option>
            <option value="score_asc">{t('reviews.sort.scoreAsc')}</option>
            <option value="newest">{t('reviews.sort.createdDesc')}</option>
            <option value="oldest">{t('reviews.sort.createdAsc')}</option>
          </Select>
        </div>
      )}

      {/* Optional Batch Actions Ribbon */}
      {!isResolvedBucket && items.length > 0 && (batchMode || selectedInPage.length > 0) && (
        <div className="rounded-2xl bg-white/95 dark:bg-zinc-900/95 border border-stone-200/70 dark:border-zinc-800/80 shadow-[0_2px_10px_rgba(20,20,19,0.03)] px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 flex-wrap text-xs">
            <label className="inline-flex items-center gap-2 font-medium text-stone-700 dark:text-zinc-300 cursor-pointer select-none">
              <input
                ref={selectAllCheckboxRef}
                type="checkbox"
                checked={allPageSelected}
                onChange={toggleSelectAllPage}
                disabled={batchBusyAction !== null}
                className="rounded border-stone-400 dark:border-zinc-600 accent-[#c94a22] cursor-pointer"
              />
              <span>{t('reviews.selectAllPage', { count: items.length })}</span>
            </label>
            {highScorePageIds.length > 0 && (
              <button
                type="button"
                disabled={batchBusyAction !== null}
                onClick={() => setSelectedIds(highScorePageIds)}
                className="text-stone-600 dark:text-zinc-300 underline underline-offset-2 decoration-stone-300 hover:text-stone-900 dark:hover:text-zinc-100 cursor-pointer"
              >
                {t('reviews.select', {
                  minApprovePct,
                  highScoreFilteredIdsLength: highScorePageIds.length,
                })}
              </button>
            )}
            {withCandidatePageIds.length > 0 && (
              <button
                type="button"
                disabled={batchBusyAction !== null}
                onClick={() => setSelectedIds(withCandidatePageIds)}
                className="text-stone-600 dark:text-zinc-300 underline underline-offset-2 decoration-stone-300 hover:text-stone-900 dark:hover:text-zinc-100 cursor-pointer"
              >
                {t('reviews.withCandidates', { value: withCandidatePageIds.length })}
              </button>
            )}
            {noCandidatePageIds.length > 0 && (
              <button
                type="button"
                disabled={batchBusyAction !== null}
                onClick={() => setSelectedIds(noCandidatePageIds)}
                className="text-stone-600 dark:text-zinc-300 underline underline-offset-2 decoration-stone-300 hover:text-stone-900 dark:hover:text-zinc-100 cursor-pointer"
              >
                {t('reviews.noCandidates', {
                  noCandidateFilteredIdsLength: noCandidatePageIds.length,
                })}
              </button>
            )}
            {selectedInPage.length > 0 && (
              <button
                type="button"
                disabled={batchBusyAction !== null}
                onClick={() => setSelectedIds([])}
                className="text-stone-400 hover:text-stone-800 dark:hover:text-zinc-200 cursor-pointer"
              >
                {t('common.clearSelection')}
              </button>
            )}
          </div>

          {selectedInPage.length > 0 ? (
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-mono text-xs text-stone-500 dark:text-zinc-400">
                {t('common.selected', { selectedInFilteredLength: selectedInPage.length })}
              </span>
              {selectedWithCandidateIds.length > 0 && (
                <Button
                  variant="primary"
                  size="xs"
                  loading={batchBusyAction === 'select_top_candidate'}
                  disabled={batchBusyAction !== null && batchBusyAction !== 'select_top_candidate'}
                  onClick={() => handleBatchResolve('select_top_candidate')}
                >
                  {batchBusyAction === 'select_top_candidate'
                    ? t('reviews.approving')
                    : t('reviews.approveTop', { value: selectedWithCandidateIds.length })}
                </Button>
              )}
              <Button
                variant="secondary"
                size="xs"
                loading={batchBusyAction === 'ignore'}
                disabled={batchBusyAction !== null && batchBusyAction !== 'ignore'}
                onClick={() => handleBatchResolve('ignore')}
              >
                {batchBusyAction === 'ignore'
                  ? t('reviews.ignoring')
                  : t('reviews.ignore', { selectedInFilteredLength: selectedInPage.length })}
              </Button>
            </div>
          ) : (
            <div className="flex items-center gap-2 flex-wrap">
              <div className="w-[116px]">
                <Select
                  size="sm"
                  value={String(minApprovePct)}
                  onChange={(e) => setMinApprovePct(Number(e.target.value) || 80)}
                  disabled={batchBusyAction !== null}
                  aria-label={t('reviews.autoApproveMatchScore')}
                >
                  <option value="90">{t('reviews.score90')}</option>
                  <option value="85">{t('reviews.score85')}</option>
                  <option value="80">{t('reviews.score80')}</option>
                  <option value="75">{t('reviews.score75')}</option>
                </Select>
              </div>
              <Button
                variant="primary"
                size="xs"
                loading={batchBusyAction === 'approve_threshold'}
                disabled={
                  highScorePageIds.length === 0 ||
                  (batchBusyAction !== null && batchBusyAction !== 'approve_threshold')
                }
                onClick={handleApproveByThreshold}
              >
                {batchBusyAction === 'approve_threshold'
                  ? t('reviews.approving2')
                  : t('reviews.approve', {
                      minApprovePct,
                      highScoreFilteredIdsLength: highScorePageIds.length,
                    })}
              </Button>
            </div>
          )}
        </div>
      )}

      {/* Triage Dry-Run Panel */}
      {triagePreview && (
        <div className="rounded-2xl border border-stone-200/75 dark:border-zinc-800/80 bg-white dark:bg-zinc-900 shadow-[0_4px_18px_rgba(20,20,19,0.04)] overflow-hidden">
          <div className="px-5 py-4 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1">
                <div className="flex items-center gap-2.5 flex-wrap">
                  <span className="text-sm font-semibold text-stone-900 dark:text-zinc-100">
                    {t('reviews.triagePreviewTitle', { scanned: triagePreview.scanned })}
                  </span>
                  <span className="font-mono text-[11px] text-stone-500 dark:text-zinc-400 rounded-full border border-stone-200/80 dark:border-zinc-700 px-2.5 py-0.5">
                    {triagePreview.aiUsed && triagePreview.aiModel
                      ? triagePreview.aiModel
                      : t('reviews.triageRuleOnlyBadge')}
                  </span>
                </div>
                <p className="text-xs text-stone-500 dark:text-zinc-400">
                  {t('reviews.triagePreviewDesc')}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setTriagePreview(null)}
                aria-label={t('common.close')}
                className="text-stone-400 hover:text-stone-700 dark:hover:text-zinc-200 p-1 cursor-pointer"
              >
                <X className="size-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 rounded-xl border border-stone-200/75 dark:border-zinc-800 divide-y sm:divide-y-0 sm:divide-x divide-stone-200/75 dark:divide-zinc-800 overflow-hidden">
              {(
                [
                  {
                    key: 'AUTO_APPROVE' as const,
                    label: t('reviews.triageStatApprove'),
                    val: triagePreview.autoApproveCount,
                    color: 'text-[#141413] dark:text-zinc-100',
                  },
                  {
                    key: 'AUTO_RESOLVE_DEGRADED' as const,
                    label: t('reviews.triageStatDegraded'),
                    val: triagePreview.autoResolveDegradedCount,
                    color: 'text-[#c94a22]',
                  },
                  {
                    key: 'AUTO_ARCHIVE_UNMATCHED' as const,
                    label: t('reviews.triageStatArchive'),
                    val: triagePreview.autoArchiveUnmatchedCount,
                    color: 'text-stone-600 dark:text-zinc-300',
                  },
                  {
                    key: 'KEEP_FOR_HUMAN' as const,
                    label: t('reviews.triageStatHuman'),
                    val: triagePreview.keepForHumanCount,
                    color: 'text-stone-900 dark:text-zinc-100',
                  },
                ]
              ).map((stat) => {
                const selected = triageShowItems && triageDecisionFilter === stat.key;
                return (
                  <button
                    key={stat.key}
                    type="button"
                    onClick={() => selectTriageCategory(stat.key)}
                    className={cn(
                      'px-4 py-3 text-left transition-colors cursor-pointer',
                      selected
                        ? 'bg-stone-100/90 dark:bg-zinc-800/80'
                        : 'bg-white dark:bg-zinc-900 hover:bg-stone-50 dark:hover:bg-zinc-800/40',
                    )}
                  >
                    <div className="text-[11px] text-stone-500 dark:text-zinc-400">{stat.label}</div>
                    <div
                      className={cn(
                        'text-xl font-semibold font-mono tabular-nums mt-0.5',
                        stat.color,
                      )}
                    >
                      {stat.val}
                    </div>
                  </button>
                );
              })}
            </div>

            {triagePreview.items.length > 0 && (
              <div className="space-y-2.5">
                <button
                  type="button"
                  onClick={() => setTriageShowItems((prev) => !prev)}
                  className="text-xs font-medium text-stone-700 dark:text-zinc-300 underline underline-offset-2 decoration-stone-300 hover:text-stone-900 dark:hover:text-zinc-100 cursor-pointer"
                >
                  {triageShowItems
                    ? t('reviews.triageHideDetails')
                    : t('reviews.triageShowDetails', { count: triagePreview.items.length })}
                </button>
                {triageShowItems && (
                  <div className="rounded-xl border border-stone-200/75 dark:border-zinc-800 bg-white dark:bg-zinc-950/60 overflow-hidden">
                    <div className="px-3.5 py-2 border-b border-stone-100 dark:border-zinc-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div className="flex items-center gap-3 flex-wrap text-xs">
                        {(
                          [
                            {
                              key: 'ALL',
                              label: t('reviews.triageFilterAll'),
                              count: triagePreview.items.length,
                            },
                            {
                              key: 'AUTO_APPROVE',
                              label: t('reviews.triageDecision.AUTO_APPROVE'),
                              count: triagePreview.autoApproveCount,
                            },
                            {
                              key: 'AUTO_RESOLVE_DEGRADED',
                              label: t('reviews.triageDecision.AUTO_RESOLVE_DEGRADED'),
                              count: triagePreview.autoResolveDegradedCount,
                            },
                            {
                              key: 'AUTO_ARCHIVE_UNMATCHED',
                              label: t('reviews.triageDecision.AUTO_ARCHIVE_UNMATCHED'),
                              count: triagePreview.autoArchiveUnmatchedCount,
                            },
                            {
                              key: 'KEEP_FOR_HUMAN',
                              label: t('reviews.triageDecision.KEEP_FOR_HUMAN'),
                              count: triagePreview.keepForHumanCount,
                            },
                          ] as Array<{ key: 'ALL' | ReviewTriageDecision; label: string; count: number }>
                        ).map((opt) => (
                          <button
                            key={opt.key}
                            type="button"
                            onClick={() => {
                              setTriageDecisionFilter(opt.key);
                              setTriagePage(1);
                            }}
                            className={cn(
                              'cursor-pointer transition-colors',
                              triageDecisionFilter === opt.key
                                ? 'font-semibold text-stone-900 dark:text-zinc-100 underline underline-offset-4 decoration-[#c94a22]'
                                : 'text-stone-500 dark:text-zinc-400 hover:text-stone-800 dark:hover:text-zinc-200',
                            )}
                          >
                            {opt.label} ({opt.count})
                          </button>
                        ))}
                      </div>
                      <div className="relative w-full sm:w-52 shrink-0">
                        <Search className="size-3.5 text-stone-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <Input
                          size="sm"
                          value={triageSearch}
                          onChange={(e) => {
                            setTriageSearch(e.target.value);
                            setTriagePage(1);
                          }}
                          placeholder={t('reviews.triageSearchPlaceholder')}
                          className="pl-8"
                        />
                      </div>
                    </div>

                    {triagePagedItems.length === 0 ? (
                      <div className="px-3 py-6 text-center text-xs text-stone-400 dark:text-zinc-500">
                        {t('reviews.triageNoMatches')}
                      </div>
                    ) : (
                      <div className="divide-y divide-stone-100 dark:divide-zinc-800 max-h-80 overflow-y-auto">
                        {triagePagedItems.map((row) => (
                          <div
                            key={row.reviewId}
                            className="px-3.5 py-2 flex items-center justify-between gap-2 text-xs"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span
                                  className={cn(
                                    'font-medium shrink-0',
                                    row.decision === 'AUTO_APPROVE'
                                      ? 'text-[#141413] dark:text-zinc-100'
                                      : row.decision === 'AUTO_RESOLVE_DEGRADED'
                                        ? 'text-[#c94a22]'
                                        : 'text-stone-500 dark:text-zinc-400',
                                  )}
                                >
                                  [{t(`reviews.triageDecision.${row.decision}` as TranslationKey)}]
                                </span>
                                <span className="font-medium text-stone-900 dark:text-zinc-100 truncate">
                                  {row.sourceTitle}
                                </span>
                                <span className="text-stone-400 dark:text-zinc-500 truncate">
                                  {row.sourceArtists.join(' / ')}
                                </span>
                                {row.candidateTitle && (
                                  <>
                                    <ArrowRight className="size-3 text-stone-400 shrink-0" />
                                    <span className="text-stone-700 dark:text-zinc-300 truncate">
                                      {row.candidateTitle}
                                    </span>
                                  </>
                                )}
                              </div>
                              <div className="text-[11px] text-stone-400 dark:text-zinc-500 mt-0.5 truncate">
                                {localizeMatchReason(row.reason, isEn)}
                              </div>
                            </div>
                            <span className="font-mono text-[11.5px] text-stone-500 dark:text-zinc-400 shrink-0 tabular-nums">
                              {Math.round(row.confidence * 100)}%
                            </span>
                          </div>
                        ))}
                      </div>
                    )}

                    {triageTotalPages > 1 && (
                      <div className="px-3.5 py-2 border-t border-stone-100 dark:border-zinc-800 flex items-center justify-between gap-2 text-xs text-stone-500 dark:text-zinc-400">
                        <span>
                          {t('reviews.triagePageSummary', {
                            total: triageFilteredItems.length,
                            page: safeTriagePage,
                            pages: triageTotalPages,
                          })}
                        </span>
                        <div className="flex items-center gap-1.5">
                          <Button
                            variant="secondary"
                            size="xs"
                            disabled={safeTriagePage <= 1}
                            onClick={() => setTriagePage((p) => Math.max(1, p - 1))}
                          >
                            <ChevronLeft className="size-3.5" />
                            {t('common.prevPage')}
                          </Button>
                          <Button
                            variant="secondary"
                            size="xs"
                            disabled={safeTriagePage >= triageTotalPages}
                            onClick={() => setTriagePage((p) => Math.min(triageTotalPages, p + 1))}
                          >
                            {t('common.nextPage')}
                            <ChevronRight className="size-3.5" />
                          </Button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-1 border-t border-stone-100 dark:border-zinc-800">
              <Button
                variant="secondary"
                size="sm"
                disabled={triageApplying}
                onClick={() => setTriagePreview(null)}
              >
                {t('common.cancel')}
              </Button>
              <Button
                variant="primary"
                size="sm"
                loading={triageApplying}
                disabled={triageTotalActionable === 0}
                onClick={handleTriageApply}
              >
                {triageApplying
                  ? t('reviews.triageApplying')
                  : t('reviews.triageApplyButton', { count: triageTotalActionable })}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          MAIN STAGE: OPENED 12" GATEFOLD VINYL INNER SLEEVE + 3D SCATTERED PILE
         ===================================================================== */}
      {loadingList && !listData ? (
        <div className="py-24 flex items-center justify-center gap-2 text-xs text-stone-500 dark:text-zinc-400">
          <Loader2 className="size-4 animate-spin" />
          <span>{t('common.loading')}</span>
        </div>
      ) : !activeGroup || !activeItem ? (
        ruleFilter || reasonFilter || debouncedSearch ? (
          <EmptyState
            compact
            illustration={<SearchEmptyEmblem className="size-12" />}
            title={t('reviews.noMatchingReviewItems')}
            description={t('reviews.tryChangingTheSync')}
            action={
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  setRuleFilter('');
                  setReasonFilter('');
                  setSearchInput('');
                }}
              >
                {t('common.resetFilters')}
              </Button>
            }
          />
        ) : (
          <EmptyState
            illustration={<QueueClearEmblem />}
            title={
              activeBucket === 'actionable'
                ? t('reviews.emptyActionableTitle')
                : activeBucket === 'unmatched'
                  ? t('reviews.emptyUnmatchedTitle')
                  : t('reviews.emptyResolvedTitle')
            }
            description={
              activeBucket === 'actionable'
                ? t('reviews.emptyActionableDesc')
                : activeBucket === 'unmatched'
                  ? t('reviews.emptyUnmatchedDesc')
                  : t('reviews.emptyResolvedDesc')
            }
          />
        )
      ) : (
        (() => {
          const group = activeGroup;
          const item = activeItem;
          const isMerged = group.items.length > 1;
          const reasonCfg =
            item.reason in REASON_CONFIG ? REASON_CONFIG[item.reason as KnownReason] : undefined;
          const reasonLabel = reasonCfg ? t(reasonCfg.key) : item.reason;
          const rule = ruleMap.get(item.ruleId);
          const targetPlatform =
            item.direction === 'REVERSE' ? rule?.sourcePlatform : rule?.targetPlatform;
          const targetPlaylistName =
            item.direction === 'REVERSE' ? rule?.sourcePlaylistName : rule?.targetPlaylistName;
          const isSearchOpen = searchOpenFor === item.id;
          const isBusy =
            group.items.some((it) => busyId === it.id) ||
            batchBusyAction !== null ||
            triageApplying ||
            isArchivingCurrent;
          const globalOrderNum = (page - 1) * pageSize + focusedIndex + 1;
          const sheetOrderNum = String(globalOrderNum).padStart(3, '0');
          const sourcePlatformLabel = getPlatformLabel(item.sourceTrack.platform, isEn);
          const targetPlatformLabel = targetPlatform
            ? getPlatformLabel(targetPlatform, isEn)
            : null;
          const versionLabel =
            item.sourceTrack.versionType && item.sourceTrack.versionType !== 'UNKNOWN'
              ? t(`badges.version.${item.sourceTrack.versionType}` as TranslationKey)
              : t('reviews.unknown');
          const releaseYear = item.sourceTrack.releaseDate?.slice(0, 4);
          const isDiscSpinning = Boolean(playingAudioKey !== null || hoveredCandidateIdx !== null);
          const isVinylRetracting = isArchivingCurrent;
          const isArchivingGlideOut = isArchivingCurrent && archiveAnim?.phase === 'fold';

          return (
            <div className={cn('space-y-7 transition-opacity', loadingList && 'opacity-70')}>
              {/* =============================================================
                  HERO: OPENED 12" GATEFOLD VINYL INNER SLEEVE + PEEKING BLACK DISC
                 ============================================================= */}
              <div className="relative -mx-4 sm:-mx-6 lg:mx-0 flex items-center justify-center lg:pr-[116px] xl:pr-[132px]">
                {/* Stationary Gatefold Stage (Flat full-bleed on mobile, 3D gatefold on lg+) */}
                <div className="relative w-full max-w-[1096px] lg:h-[552px] border-y border-[#eaeae5] dark:border-zinc-800 lg:border-0">
                  {/* Right-Pocket Spine Clip Container (clips strictly at left center spine, never clips right/top/bottom shadow!) */}
                  <div
                    aria-hidden="true"
                    className="hidden lg:block pointer-events-none absolute left-1/2 -right-[112px] xl:-right-[124px] -inset-y-12 z-[1]"
                    style={{ clipPath: 'inset(-80px -120px -80px 0px)' }}
                  >
                    {/* Peeking 12-inch Matte-Black Vinyl Disc sliding cleanly out of the right cardboard pocket */}
                    <div
                      key={`disc-${vinylPullNonce}`}
                      className={cn(
                        'absolute right-[18px] xl:right-[20px] top-1/2 -translate-y-1/2 size-[480px] xl:size-[504px] overflow-hidden ts-gatefold-vinyl',
                        isVinylRetracting
                          ? 'animate-ts-vinyl-glide-in'
                          : vinylPullNonce > 0
                            ? 'animate-ts-vinyl-glide-out'
                            : '',
                      )}
                    >
                      {/* Grooves + Studio Specular Sheen (rotates smoothly when previewing!) */}
                      <div
                        className={cn(
                          'absolute inset-[2px] ts-gatefold-vinyl-grooves ts-vinyl-rotor',
                          isDiscSpinning && !isVinylRetracting && 'ts-vinyl-playing',
                        )}
                      />
                      {/* Recessed cast shadow from right cardboard pocket lip onto vinyl surface */}
                      <div
                        className="absolute inset-y-0 left-[50%] w-9 pointer-events-none"
                        style={{
                          background:
                            'linear-gradient(90deg, rgba(10,10,9,0.55) 0%, rgba(10,10,9,0.18) 42%, transparent 100%)',
                        }}
                      />
                      {/* Pure minimalist pressed label ring (zero floating text) */}
                      <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 size-[144px] rounded-full border border-[#d8d8d2]/80" />
                    </div>
                  </div>

                  {/* Outgoing Gatefold Sleeve Ghost gliding smoothly off top on record switch (Zero blank void!) */}
                  {outgoingGhost && (
                    <div
                      key={outgoingGhost.key}
                      aria-hidden="true"
                      className={cn(
                        'hidden lg:grid pointer-events-none absolute inset-0 z-[20] grid-cols-2',
                        outgoingGhost.dir === 'next'
                          ? 'animate-ts-gatefold-out-next'
                          : 'animate-ts-gatefold-out-prev',
                      )}
                    >
                      <div className="ts-gatefold-panel-left relative h-full px-7 py-7 pr-8 bg-gradient-to-r from-white via-white via-[91%] to-[#f4f4f1] dark:from-zinc-900 dark:via-zinc-900 dark:to-zinc-950 flex flex-col justify-between overflow-hidden">
                        <div>
                          <div className="pb-2.5 border-b border-[#141413] dark:border-zinc-200 flex items-baseline justify-between font-mono text-[9.5px] tracking-[0.16em] text-[#8c8c87]">
                            <span>CAT. TS-{outgoingGhost.orderNo} · 33 RPM · STEREO</span>
                          </div>
                          <div className="mt-6 grid grid-cols-[172px_minmax(0,1fr)] xl:grid-cols-[192px_minmax(0,1fr)] gap-6 items-start">
                            <div className="size-[172px] xl:size-[192px] bg-[#141413] overflow-hidden shadow-md">
                              {outgoingGhost.coverUrl ? (
                                <img
                                  src={outgoingGhost.coverUrl}
                                  alt=""
                                  referrerPolicy="no-referrer"
                                  className="size-full object-cover block" loading="lazy" decoding="async"
                                />
                              ) : (
                                <ArchivalSleeveFallback
                                  seed={outgoingGhost.seed}
                                  title={outgoingGhost.title}
                                  orderCode={outgoingGhost.orderNo}
                                />
                              )}
                            </div>
                            <div className="min-w-0">
                              <div className="text-[24px] xl:text-[26px] font-bold tracking-[-0.025em] leading-[1.14] text-[#141413] dark:text-zinc-100 line-clamp-2">
                                {outgoingGhost.title}
                              </div>
                              <div className="mt-1.5 text-[13px] text-[#52524e] dark:text-zinc-400 truncate">
                                {outgoingGhost.artists}
                              </div>
                            </div>
                          </div>
                        </div>
                        <div className="pt-3 border-t border-[#141413] dark:border-zinc-200 font-mono text-[11px] text-[#6b6b66] text-right">
                          NO. {outgoingGhost.orderNo}
                        </div>
                      </div>
                      <div className="ts-gatefold-panel-right relative h-full px-7 py-7 pl-8 pr-7 bg-gradient-to-r from-[#f3f3f0] via-white via-[9%] to-white dark:from-zinc-950 dark:via-zinc-900 dark:to-zinc-900 overflow-hidden">
                        <div className="pb-2.5 border-b border-[#141413] dark:border-zinc-200 font-mono text-[10px] font-bold tracking-[0.16em] text-[#141413] dark:text-zinc-100">
                          {t('reviews.vinylSideATitle')}
                        </div>
                        <div className="mt-1 divide-y divide-[#eaeae5] dark:divide-zinc-800/80">
                          {outgoingGhost.candidates.map((c, i) => (
                            <div
                              key={i}
                              className="py-3.5 grid grid-cols-[26px_minmax(0,1fr)_auto] gap-3 items-baseline"
                            >
                              <span
                                className={cn(
                                  'font-mono text-[11px]',
                                  i === 0 ? 'text-[#c94a22] font-bold' : 'text-[#a3a39d]',
                                )}
                              >
                                A{i + 1}
                              </span>
                              <div className="min-w-0">
                                <div className="text-[14.5px] font-semibold text-[#141413] dark:text-zinc-100 truncate">
                                  {c.title}
                                </div>
                                <div className="text-[11px] text-[#787872] truncate mt-1">
                                  {c.subtitle}
                                </div>
                              </div>
                              <span className="font-mono text-[11.5px] text-[#8c8c87]">
                                {c.duration} · {c.scorePct}%
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                      <div className="pointer-events-none absolute top-0 bottom-0 left-1/2 -translate-x-1/2 w-7 ts-gatefold-spine" />
                      {outgoingGhost.stampKind && (
                        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center bg-white/20 dark:bg-black/20">
                          <div
                            className={cn(
                              'border-[2px] px-5 py-2 font-mono text-sm sm:text-base font-bold tracking-[0.2em] uppercase bg-white/95 dark:bg-zinc-950/95 shadow-sm -rotate-3',
                              outgoingGhost.stampKind === 'approved'
                                ? 'border-[#c94a22] text-[#c94a22]'
                                : 'border-[#141413] text-[#141413] dark:border-zinc-200 dark:text-zinc-200',
                            )}
                          >
                            {outgoingGhost.stampKind === 'approved'
                              ? t('reviews.vinylResolvedStamp')
                              : outgoingGhost.stampKind === 'reverted'
                                ? t('reviews.vinylRevertStamp')
                                : t('reviews.vinylIgnoredStamp')}
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Active Opened Double-Panel Gatefold Spread (Stays mounted & rock-steady!) */}
                  <div
                    className={cn(
                      'relative z-[3] w-full h-full grid grid-cols-1 lg:grid-cols-2',
                      isArchivingGlideOut
                        ? 'animate-ts-gatefold-out-next pointer-events-none'
                        : vinylPullNonce > 0 && outgoingGhost
                          ? 'animate-ts-gatefold-settle'
                          : '',
                    )}
                  >
                    {/* Twin-scored cardboard center spine crease */}
                    <div
                      aria-hidden="true"
                      className="hidden lg:block pointer-events-none absolute top-0 bottom-0 left-1/2 -translate-x-1/2 w-7 z-[8] ts-gatefold-spine"
                    />

                    {/* Archival confirmation ink stamp overlay when approving/ignoring */}
                    {isArchivingCurrent && archiveAnim && (
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center bg-white/25 dark:bg-black/25"
                      >
                        <div
                          className={cn(
                            'animate-ts-stamp-slam border-[2px] px-5 py-2 font-mono text-sm sm:text-base font-bold tracking-[0.2em] uppercase bg-white/95 dark:bg-zinc-950/95 shadow-sm',
                            archiveAnim.kind === 'approved'
                              ? 'border-[#c94a22] text-[#c94a22]'
                              : 'border-[#141413] text-[#141413] dark:border-zinc-200 dark:text-zinc-200',
                          )}
                        >
                          {archiveAnim.kind === 'approved'
                            ? t('reviews.vinylResolvedStamp')
                            : archiveAnim.kind === 'reverted'
                              ? t('reviews.vinylRevertStamp')
                              : t('reviews.vinylIgnoredStamp')}
                        </div>
                      </div>
                    )}

                    {/* =========================================================
                        LEFT INNER PANEL: ARCHIVAL LP LINER NOTES / 扉页
                       ========================================================= */}
                    <div className="ts-gatefold-panel-left relative z-[4] h-full px-4 py-5 sm:px-6 sm:py-6 lg:px-7 lg:py-7 lg:pr-8 bg-white dark:bg-zinc-900 lg:bg-gradient-to-r lg:from-white lg:via-white lg:via-[91%] lg:to-[#f4f4f1] dark:lg:from-zinc-900 dark:lg:via-zinc-900 dark:lg:via-[91%] dark:lg:to-zinc-950/90 flex flex-col justify-between gap-5 border-b lg:border-b-0 border-[#eaeae5] dark:border-zinc-800">
                      {/* Subtle archival paper dot grain */}
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-0 z-[1] opacity-30 dark:opacity-15"
                        style={{
                          backgroundImage:
                            'radial-gradient(rgba(20,20,19,0.04) 0.5px, transparent 0.5px)',
                          backgroundSize: '6px 6px',
                        }}
                      />

                      <div className="relative z-[2] min-w-0">
                        {/* Archival Catalog Top Hairline */}
                        <div className="pb-2.5 border-b border-[#141413] dark:border-zinc-200 flex items-baseline justify-between gap-3 font-mono text-[9.5px] tracking-[0.16em] text-[#8c8c87] dark:text-zinc-400">
                          <span className="truncate">CAT. TS-{sheetOrderNum} · 33 RPM · STEREO</span>
                          <span className="text-[#c94a22] font-bold tracking-[0.12em] shrink-0">
                            {isResolvedBucket ? t('reviews.bucket.resolved') : reasonLabel}
                          </span>
                        </div>

                        {/* Mounted Square Album Plate + Editorial Credits Ledger */}
                        <div className="mt-5 grid grid-cols-1 sm:grid-cols-[156px_minmax(0,1fr)] xl:grid-cols-[174px_minmax(0,1fr)] gap-5 items-start">
                          <div className="flex flex-col gap-1.5">
                            <div
                              onClick={() => {
                                if (item.sourceTrack.previewUrl) {
                                  toggleAudioPreview(`src-${item.id}`, item.sourceTrack.previewUrl);
                                }
                              }}
                              className={cn(
                                'group/plate relative size-[156px] xl:size-[174px] bg-[#141413] overflow-hidden shadow-none lg:shadow-[0_10px_20px_-10px_rgba(20,20,19,0.28)]',
                                item.sourceTrack.previewUrl && 'cursor-pointer',
                              )}
                            >
                              {item.sourceTrack.coverUrl ? (
                                <img
                                  src={item.sourceTrack.coverUrl}
                                  alt={item.sourceTrack.title}
                                  referrerPolicy="no-referrer"
                                  className="size-full object-cover block" loading="lazy" decoding="async"
                                />
                              ) : (
                                <ArchivalSleeveFallback
                                  seed={group.key}
                                  title={item.sourceTrack.title}
                                  orderCode={sheetOrderNum}
                                />
                              )}
                              <div
                                aria-hidden="true"
                                className="pointer-events-none absolute inset-0 shadow-[inset_0_0_0_1px_rgba(20,20,19,0.1)]"
                              />
                              {item.sourceTrack.previewUrl && (
                                <div
                                  className={cn(
                                    'absolute inset-0 bg-black/35 flex items-center justify-center transition-opacity',
                                    playingAudioKey === `src-${item.id}`
                                      ? 'opacity-100'
                                      : 'opacity-0 group-hover/plate:opacity-100',
                                  )}
                                >
                                  <span className="size-10 rounded-full bg-white/95 text-[#141413] flex items-center justify-center shadow-md">
                                    {playingAudioKey === `src-${item.id}` ? (
                                      <Pause className="size-4 text-[#c94a22]" />
                                    ) : (
                                      <Play className="size-4 translate-x-[1px]" />
                                    )}
                                  </span>
                                </div>
                              )}
                            </div>
                            <div className="font-mono text-[9px] tracking-[0.12em] text-[#9a9a94] dark:text-zinc-500 truncate">
                              {t('reviews.vinylPlateCaption', { platform: sourcePlatformLabel })}
                            </div>
                          </div>

                          <div className="min-w-0 flex flex-col gap-2.5">
                            <div className="min-w-0">
                              <h2
                                title={item.sourceTrack.title}
                                className="text-[19px] xl:text-[21px] font-bold tracking-[-0.02em] leading-[1.24] text-[#141413] dark:text-zinc-100 line-clamp-3 break-words"
                              >
                                {item.sourceTrack.title}
                              </h2>
                              <p
                                title={`${item.sourceTrack.artists.join(' / ')}${item.sourceTrack.album ? ` · ${item.sourceTrack.album}` : ''}`}
                                className="mt-1 text-[12.5px] text-[#52524e] dark:text-zinc-400 line-clamp-2 leading-snug"
                              >
                                {item.sourceTrack.artists.join(' / ')}
                                {item.sourceTrack.album ? ` · ${item.sourceTrack.album}` : ''}
                              </p>
                            </div>

                            <div className="pt-2.5 border-t border-[#eaeae5] dark:border-zinc-800 space-y-1.5 text-[11px]">
                              <div className="flex items-baseline justify-between gap-3">
                                <span className="font-mono text-[9px] tracking-[0.12em] text-[#9a9a94] dark:text-zinc-500 shrink-0">
                                  ROUTE
                                </span>
                                <span className="text-[#1f1f1d] dark:text-zinc-200 font-medium text-right truncate">
                                  {sourcePlatformLabel}
                                  {targetPlatformLabel ? ` → ${targetPlatformLabel}` : ''}
                                </span>
                              </div>
                              <div className="flex items-baseline justify-between gap-3">
                                <span className="font-mono text-[9px] tracking-[0.12em] text-[#9a9a94] dark:text-zinc-500 shrink-0">
                                  EDITION
                                </span>
                                <span className="text-[#1f1f1d] dark:text-zinc-200 font-medium text-right truncate">
                                  {versionLabel}
                                  {releaseYear ? ` · ${releaseYear}` : ''}
                                </span>
                              </div>
                              <div className="flex items-baseline justify-between gap-3">
                                <span className="font-mono text-[9px] tracking-[0.12em] text-[#9a9a94] dark:text-zinc-500 shrink-0">
                                  RUNTIME
                                </span>
                                <span className="font-mono text-[#1f1f1d] dark:text-zinc-200 font-medium tabular-nums">
                                  {formatDuration(item.sourceTrack.durationMs)}
                                </span>
                              </div>
                              <div className="flex items-baseline justify-between gap-3">
                                <span className="font-mono text-[9px] tracking-[0.12em] text-[#9a9a94] dark:text-zinc-500 shrink-0">
                                  RULE
                                </span>
                                <span className="text-[#1f1f1d] dark:text-zinc-200 font-medium text-right truncate">
                                  {targetPlaylistName || item.ruleName}
                                </span>
                              </div>
                            </div>
                          </div>
                        </div>

                        {/* Editorial Liner Note Prose + Archival Colophon Barcode */}
                        <div className="mt-5 pt-4 border-t border-[#eaeae5] dark:border-zinc-800 space-y-4">
                          <div className="pl-3.5 border-l-[1.5px] border-[#141413] dark:border-zinc-200">
                            <div className="font-mono text-[9px] tracking-[0.16em] text-[#8c8c87] dark:text-zinc-500 mb-1.5">
                              {t('reviews.vinylLinerNoteLabel')}
                            </div>
                            <p className="font-serif text-[12.5px] leading-[1.7] text-[#363633] dark:text-zinc-300 line-clamp-3">
                              {item.matchReason
                                ? localizeMatchReason(item.matchReason, isEn)
                                : t('reviews.vinylLinerNoteFallback')}
                            </p>
                          </div>

                          <div className="pt-3 border-t border-dotted border-[#d8d8d2] dark:border-zinc-800 flex items-end justify-between gap-3 font-mono text-[8.5px] tracking-[0.12em] text-[#9a9a94] dark:text-zinc-500">
                            <div className="space-y-0.5 min-w-0">
                              <div className="truncate">PRESSING SHEET · ARCHIVAL REVIEW EDITION</div>
                              <div className="truncate">
                                MATRIX NO. TS-{sheetOrderNum}A · HAND VERIFIED
                              </div>
                            </div>
                            <MiniMatrixBarcode seed={`${group.key}-${sheetOrderNum}`} />
                          </div>
                        </div>
                      </div>

                      {/* Left Panel Pure Print Footer (wraps cleanly on mobile; exact 34px height on lg+) */}
                      <div className="relative z-[2] min-h-[34px] lg:h-[34px] pt-3 border-t border-[#141413] dark:border-zinc-200 flex items-center justify-between gap-x-3 gap-y-2 flex-wrap lg:flex-nowrap text-[11px] shrink-0">
                        <div className="flex items-center gap-3.5 sm:gap-4 flex-wrap lg:flex-nowrap whitespace-nowrap min-w-0">
                          {isResolvedBucket ? (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleRevert(group.key, item)}
                              className="inline-flex items-center gap-1 h-[20px] leading-none text-[#c94a22] font-semibold border-b-[1.5px] border-[#c94a22] hover:opacity-80 transition-opacity cursor-pointer disabled:opacity-40"
                            >
                              <RotateCcw className="size-3 shrink-0" />
                              <span>{t('reviews.vinylRevertAction')}</span>
                            </button>
                          ) : (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  if (isSearchOpen) {
                                    setSearchOpenFor(null);
                                    setManualSearchedFor(null);
                                    setManualError(null);
                                  } else {
                                    setSearchOpenFor(item.id);
                                    setManualQuery(
                                      `${item.sourceTrack.title} ${item.sourceTrack.artists[0] ?? ''}`,
                                    );
                                    setManualResults([]);
                                    setManualSearchedFor(null);
                                    setManualError(null);
                                  }
                                }}
                                className="inline-flex items-center h-[20px] leading-none text-[#141413] dark:text-zinc-100 font-medium border-b border-[#141413] dark:border-zinc-200 hover:text-[#c94a22] hover:border-[#c94a22] transition-colors cursor-pointer"
                              >
                                {isSearchOpen ? t('reviews.hideSearch') : t('reviews.searchTarget')}
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => {
                                  if (isMerged) {
                                    void handleIgnoreGroup(group.key, group.items);
                                  } else {
                                    void handleIgnore(group.key, item);
                                  }
                                }}
                                className="inline-flex items-center h-[20px] leading-none text-[#73736e] dark:text-zinc-400 border-b border-[#d4d4ce] dark:border-zinc-700 hover:text-[#c94a22] hover:border-[#c94a22] transition-colors cursor-pointer disabled:opacity-40"
                              >
                                {isMerged
                                  ? t('reviews.ignoreAllTargets', { count: group.items.length })
                                  : t('reviews.vinylIgnoreDisc')}
                              </button>
                            </>
                          )}
                          {item.sourceTrack.externalUrl && (
                            <a
                              href={item.sourceTrack.externalUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-0.5 h-[20px] leading-none text-[#73736e] dark:text-zinc-400 border-b border-[#d4d4ce] dark:border-zinc-700 hover:text-[#141413] dark:hover:text-zinc-100 transition-colors"
                            >
                              <span>{t('reviews.vinylOpenSource')}</span>
                              <ArrowUpRight className="size-3 shrink-0" />
                            </a>
                          )}
                        </div>
                        <span className="font-mono text-[#6b6b66] dark:text-zinc-400 leading-none shrink-0">
                          NO. {sheetOrderNum} / {Math.max(total, reviewGroups.length)}
                        </span>
                      </div>
                    </div>

                    {/* =========================================================
                        RIGHT POCKET PANEL: CLASSIC LP SIDE-A TRACKLIST SHEET
                       ========================================================= */}
                    <div className="ts-gatefold-panel-right relative z-[2] px-4 py-5 sm:px-6 sm:py-6 lg:px-7 lg:py-7 lg:pl-8 lg:pr-7 bg-white dark:bg-zinc-900 lg:bg-gradient-to-r lg:from-[#f3f3f0] lg:via-white lg:via-[9%] lg:to-white dark:lg:from-zinc-950/90 dark:lg:via-zinc-900 dark:lg:via-[9%] dark:lg:to-zinc-900 flex flex-col justify-between gap-3 lg:h-full overflow-hidden">
                      {/* Subtle archival paper dot grain */}
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-0 z-[1] opacity-30 dark:opacity-15"
                        style={{
                          backgroundImage:
                            'radial-gradient(rgba(20,20,19,0.04) 0.5px, transparent 0.5px)',
                          backgroundSize: '6px 6px',
                        }}
                      />

                      {/* Subtle vertical shadow along right pocket opening */}
                      <div
                        aria-hidden="true"
                        className="hidden lg:block pointer-events-none absolute inset-y-0 right-0 w-2.5 z-[3]"
                        style={{
                          background:
                            'linear-gradient(270deg, rgba(20,20,19,0.085), transparent)',
                        }}
                      />

                      <div className="relative z-[2] flex-1 min-h-0 flex flex-col">
                      {/* Side A Header + Merged Pressing Target Switcher (wraps cleanly on mobile; single-line on lg+) */}
                      <div className="pb-2.5 border-b border-[#141413] dark:border-zinc-200 flex items-baseline justify-between gap-x-3 gap-y-1.5 flex-wrap lg:flex-nowrap shrink-0">
                        <span className="font-mono text-[10px] font-bold tracking-[0.14em] text-[#141413] dark:text-zinc-100 whitespace-nowrap shrink-0">
                          {t('reviews.vinylSideATitle')}
                        </span>

                        {isMerged ? (
                          <div className="flex items-baseline gap-3.5 font-mono text-[10px] tracking-[0.08em] overflow-x-auto ts-scrollbar-none min-w-0">
                            {group.items.map((subItem, subIdx) => {
                              const subRule = ruleMap.get(subItem.ruleId);
                              const subPlatform =
                                subItem.direction === 'REVERSE'
                                  ? subRule?.sourcePlatform
                                  : subRule?.targetPlatform;
                              const subActive = subItem.id === item.id;
                              const topPct =
                                subItem.candidates.length > 0
                                  ? `${Math.round((subItem.candidates[0]?.score ?? 0) * 100)}%`
                                  : '--';
                              const platCode = subPlatform
                                ? getPlatformShortUpper(subPlatform)
                                : subItem.ruleName;
                              const dupCount = group.items.filter(
                                (x) => x.ruleId === subItem.ruleId,
                              ).length;

                              return (
                                <button
                                  key={subItem.id}
                                  type="button"
                                  onClick={() =>
                                    setActiveGroupItemId((prev) => ({
                                      ...prev,
                                      [group.key]: subItem.id,
                                    }))
                                  }
                                  className={cn(
                                    'cursor-pointer pb-0.5 transition-colors whitespace-nowrap',
                                    subActive
                                      ? 'text-[#141413] dark:text-zinc-100 font-bold border-b-[1.5px] border-[#c94a22]'
                                      : 'text-[#9a9a94] dark:text-zinc-500 hover:text-[#141413] dark:hover:text-zinc-200',
                                  )}
                                >
                                  {platCode}
                                  {dupCount > 1 ? `#${subIdx + 1}` : ''} · {topPct}
                                </button>
                              );
                            })}
                          </div>
                        ) : (
                          <span className="font-mono text-[10px] tracking-[0.1em] text-[#8c8c87] dark:text-zinc-400 truncate max-w-[220px]">
                            {targetPlatform ? getPlatformShortUpper(targetPlatform) : item.ruleName}
                            {item.candidates.length > 0
                              ? ` · ${Math.round((item.candidates[0]?.score ?? 0) * 100)}%`
                              : ''}
                          </span>
                        )}
                      </div>

                      {/* Resolved Target Archival Print Row + Undo Action (Resolved bucket only) */}
                      {isResolvedBucket && (
                        <div className="mt-3 pb-3 border-b border-[#141413]/20 dark:border-zinc-700 flex items-baseline justify-between gap-3">
                          <div className="min-w-0">
                            <div className="font-mono text-[9.5px] tracking-[0.14em] text-[#c94a22] font-bold">
                              {item.selectedTargetTrack
                                ? t('reviews.resolvedTargetLabel')
                                : t('reviews.vinylResolvedIgnoredLabel')}
                            </div>
                            {item.selectedTargetTrack && (
                              <div className="text-[14px] font-semibold text-[#141413] dark:text-zinc-100 truncate mt-0.5">
                                {item.selectedTargetTrack.title} ·{' '}
                                {item.selectedTargetTrack.artists.join(' / ')}
                              </div>
                            )}
                          </div>
                          <div className="flex items-baseline gap-3 shrink-0">
                            {item.selectedTargetTrack?.externalUrl && (
                              <a
                                href={item.selectedTargetTrack.externalUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="font-mono text-[10.5px] text-[#73736e] hover:text-[#141413] dark:hover:text-zinc-100 border-b border-[#d4d4ce]"
                              >
                                ↗
                              </a>
                            )}
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleRevert(group.key, item)}
                              className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-[#c94a22] border-b-[1.5px] border-[#c94a22] pb-0.5 hover:opacity-80 transition-opacity cursor-pointer disabled:opacity-40 whitespace-nowrap"
                            >
                              <RotateCcw className="size-3" />
                              <span>{t('reviews.vinylRevertAction')}</span>
                            </button>
                          </div>
                        </div>
                      )}

                      {/* Scrollable LP Tracklist Area (Silent scroll preserves fixed gatefold height!) */}
                      <div className="flex-1 min-h-0 overflow-y-auto ts-scrollbar-none">
                        {/* Inline Archival Manual Search (pure print styling) */}
                        {isSearchOpen && !isResolvedBucket ? (
                          <div className="pt-4 space-y-3">
                            <div className="font-mono text-[10px] tracking-[0.12em] text-[#8c8c87] dark:text-zinc-400">
                              {t('reviews.searchTargetPlatformCatalog')}
                            </div>
                            <div className="flex items-baseline gap-3">
                              <input
                                type="text"
                                value={manualQuery}
                                onChange={(e) => {
                                  setManualQuery(e.target.value);
                                  if (manualSearchedFor === item.id) setManualSearchedFor(null);
                                  if (manualError) setManualError(null);
                                }}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    void handleManualSearch(item);
                                  }
                                }}
                                placeholder={t('reviews.searchByEnglishTitle')}
                                className="flex-1 pb-1.5 bg-transparent border-b border-[#141413] dark:border-zinc-300 focus:border-[#c94a22] focus:outline-none text-[13px] text-[#141413] dark:text-zinc-100 placeholder:text-[#a3a39d]"
                              />
                              <button
                                type="button"
                                disabled={searching}
                                onClick={() => void handleManualSearch(item)}
                                className="text-[12px] font-semibold text-[#141413] dark:text-zinc-100 border-b-[1.5px] border-[#c94a22] pb-0.5 hover:text-[#c94a22] cursor-pointer disabled:opacity-40 shrink-0"
                              >
                                {searching ? t('reviews.searching') : t('reviews.search')}
                              </button>
                            </div>

                            {manualError && (
                              <div className="text-xs text-[#c94a22]">
                                {t('reviews.searchFailed')}
                                {manualError}
                              </div>
                            )}

                            {!searching &&
                              !manualError &&
                              manualSearchedFor === item.id &&
                              manualResults.length === 0 && (
                                <div className="py-8 text-center text-xs text-[#8c8c87]">
                                  {t('reviews.noMatchingTracksFound')}
                                </div>
                              )}

                            {manualResults.length > 0 && (
                              <div className="divide-y divide-[#eaeae5] dark:divide-zinc-800 border-t border-[#eaeae5] dark:border-zinc-800">
                                {manualResults.map((track, mIdx) => (
                                  <div
                                    key={`${track.trackId}-${mIdx}`}
                                    className="py-3 grid grid-cols-[26px_minmax(0,1fr)_auto] gap-3 items-baseline"
                                  >
                                    <span className="font-mono text-[10.5px] text-[#a3a39d]">
                                      M{mIdx + 1}
                                    </span>
                                    <div className="min-w-0">
                                      <div className="text-[14px] font-semibold text-[#141413] dark:text-zinc-100 truncate">
                                        {track.title}
                                      </div>
                                      <div className="text-[11px] text-[#787872] dark:text-zinc-400 truncate mt-0.5">
                                        {track.artists.join(' / ')}
                                        {track.album ? ` · ${track.album}` : ''}
                                      </div>
                                    </div>
                                    <div className="flex items-baseline gap-3 shrink-0">
                                      <span className="font-mono text-[11px] text-[#9a9a94]">
                                        {formatDuration(track.durationMs)}
                                      </span>
                                      {track.externalUrl && (
                                        <a
                                          href={track.externalUrl}
                                          target="_blank"
                                          rel="noreferrer"
                                          className="text-[10.5px] text-[#9a9a94] hover:text-[#141413] dark:hover:text-zinc-100"
                                        >
                                          ↗
                                        </a>
                                      )}
                                      <button
                                        type="button"
                                        disabled={isBusy}
                                        onClick={() => void handleManualPick(group.key, item, track)}
                                        className="text-[11.5px] font-semibold text-[#c94a22] border-b-[1.5px] border-[#c94a22] pb-0.5 cursor-pointer disabled:opacity-40"
                                      >
                                        {t('reviews.vinylPick')}
                                      </button>
                                    </div>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        ) : item.candidates.length === 0 ? (
                          <div className="py-20 text-center space-y-2.5">
                            <div className="text-[13px] text-[#6b6b66] dark:text-zinc-400">
                              {t('reviews.noAutomaticCandidatesFound')}
                            </div>
                            {!isResolvedBucket && (
                              <button
                                type="button"
                                onClick={() => {
                                  setSearchOpenFor(item.id);
                                  setManualQuery(
                                    `${item.sourceTrack.title} ${item.sourceTrack.artists[0] ?? ''}`,
                                  );
                                  setManualResults([]);
                                  setManualSearchedFor(null);
                                  setManualError(null);
                                }}
                                className="text-[12px] font-semibold text-[#c94a22] border-b-[1.5px] border-[#c94a22] pb-0.5 cursor-pointer"
                              >
                                {t('reviews.searchTarget')}
                              </button>
                            )}
                          </div>
                        ) : (
                          <div className="mt-1 divide-y divide-[#eaeae5] dark:divide-zinc-800/80">
                            {item.candidates.map((cand, idx) => {
                              const audioKey = `cand-${item.id}-${idx}`;
                              const embedKey = `embed-${item.id}-${idx}`;
                              const embedUrl = isVideoPlatform(cand.track.platform)
                                ? getVideoEmbedUrl(cand.track)
                                : null;
                              const isEmbedOpen = openEmbedKey === embedKey;
                              const isPlayingThis = playingAudioKey === audioKey;
                              const artistState = compareArtists(
                                item.sourceTrack.artists,
                                cand.track,
                                cand.reason,
                              );
                              const primaryArtist = cand.track.artists[0]?.trim() ?? '';
                              const canBlockArtist =
                                !isResolvedBucket &&
                                artistState !== 'match' &&
                                Boolean(primaryArtist);
                              const isLead = idx === 0 && !isResolvedBucket;
                              const scorePct = Math.round(cand.score * 100);
                              const verCode = getShortVersionCode(cand.track.versionType);
                              const note = renderInlinePrintNote(
                                item.sourceTrack,
                                cand,
                                artistState,
                              );

                              return (
                                <div
                                  key={`${cand.track.trackId}-${idx}`}
                                  onMouseEnter={() => setHoveredCandidateIdx(idx)}
                                  onMouseLeave={() =>
                                    setHoveredCandidateIdx((prev) => (prev === idx ? null : prev))
                                  }
                                  className="py-3.5 space-y-2.5"
                                >
                                  <div className="grid grid-cols-[22px_minmax(0,1fr)] gap-2.5 items-baseline">
                                    {/* LP Track Code A1..A5 */}
                                    <span
                                      className={cn(
                                        'font-mono text-[11px] tracking-[0.04em]',
                                        isLead
                                          ? 'text-[#c94a22] font-bold'
                                          : 'text-[#a3a39d] dark:text-zinc-500',
                                      )}
                                    >
                                      A{idx + 1}
                                    </span>

                                    {/* Full-Width Track Row: Line 1 = Full Title + Version + Duration/Score; Line 2 = Artist/Match + Actions */}
                                    <div className="min-w-0 space-y-1">
                                      <div className="flex items-baseline justify-between gap-3 min-w-0">
                                        <div className="flex items-baseline gap-2 min-w-0 flex-1">
                                          <span
                                            title={cand.track.title}
                                            className={cn(
                                              'text-[14px] tracking-[-0.01em] text-[#141413] dark:text-zinc-100 leading-snug break-words line-clamp-2',
                                              isLead ? 'font-bold' : 'font-semibold',
                                            )}
                                          >
                                            {cand.track.title}
                                          </span>
                                          {verCode && (
                                            <span className="font-mono text-[9px] tracking-[0.08em] text-[#8c8c87] dark:text-zinc-500 uppercase shrink-0">
                                              {verCode}
                                            </span>
                                          )}
                                        </div>

                                        <div className="flex items-baseline gap-2.5 shrink-0">
                                          <span className="font-mono text-[11px] text-[#9a9a94] dark:text-zinc-500 tabular-nums">
                                            {formatDuration(cand.track.durationMs)}
                                          </span>
                                          <span
                                            className={cn(
                                              'font-mono text-[11.5px] tabular-nums w-8 text-right',
                                              isLead
                                                ? 'text-[#141413] dark:text-zinc-100 font-bold'
                                                : 'text-[#8c8c87] dark:text-zinc-400',
                                            )}
                                          >
                                            {scorePct}%
                                          </span>
                                        </div>
                                      </div>

                                      <div className="flex items-baseline justify-between gap-3 min-w-0">
                                        <div className="flex items-baseline gap-1.5 text-[11px] text-[#787872] dark:text-zinc-400 whitespace-nowrap overflow-hidden min-w-0 flex-1">
                                          <span
                                            title={cand.track.artists.join(' / ')}
                                            className="truncate min-w-0 shrink"
                                          >
                                            {cand.track.artists.join(' / ')}
                                          </span>
                                          <span className="text-[#c9c9c2] dark:text-zinc-600 shrink-0">·</span>
                                          <span
                                            className={cn(
                                              'shrink-0',
                                              note.strong
                                                ? 'text-[#1f1f1d] dark:text-zinc-200 font-medium'
                                                : 'text-[#9a9a94] dark:text-zinc-500',
                                            )}
                                          >
                                            {note.text}
                                          </span>
                                          {canBlockArtist && (
                                            <button
                                              type="button"
                                              disabled={isBusy}
                                              onClick={() =>
                                                void handleBlockCandidateArtist(item, idx)
                                              }
                                              title={t('reviews.blockArtistTooltip', {
                                                artist: primaryArtist,
                                              })}
                                              className="shrink-0 text-[10.5px] text-[#9a9a94] hover:text-[#c94a22] border-b border-[#d8d8d2] dark:border-zinc-700 hover:border-[#c94a22] transition-colors cursor-pointer disabled:opacity-40"
                                            >
                                              {t('reviews.vinylBlockShort')}
                                            </button>
                                          )}
                                        </div>

                                        <div className="flex items-baseline gap-3 shrink-0">
                                          {cand.track.previewUrl ? (
                                            <button
                                              type="button"
                                              onClick={() =>
                                                toggleAudioPreview(audioKey, cand.track.previewUrl!)
                                              }
                                              className={cn(
                                                'text-[10.5px] transition-colors cursor-pointer whitespace-nowrap',
                                                isPlayingThis
                                                  ? 'text-[#c94a22] font-semibold'
                                                  : 'text-[#9a9a94] hover:text-[#141413] dark:hover:text-zinc-100',
                                              )}
                                            >
                                              {isPlayingThis
                                                ? t('reviews.vinylPause')
                                                : t('reviews.vinylListen')}
                                            </button>
                                          ) : embedUrl ? (
                                            <button
                                              type="button"
                                              onClick={() =>
                                                setOpenEmbedKey(isEmbedOpen ? null : embedKey)
                                              }
                                              className={cn(
                                                'text-[10.5px] transition-colors cursor-pointer whitespace-nowrap',
                                                isEmbedOpen
                                                  ? 'text-[#c94a22] font-semibold'
                                                  : 'text-[#9a9a94] hover:text-[#141413] dark:hover:text-zinc-100',
                                              )}
                                            >
                                              {t('reviews.vinylVideo')}
                                            </button>
                                          ) : cand.track.externalUrl ? (
                                            <a
                                              href={cand.track.externalUrl}
                                              target="_blank"
                                              rel="noreferrer"
                                              className="text-[10.5px] text-[#9a9a94] hover:text-[#141413] dark:hover:text-zinc-100 whitespace-nowrap"
                                            >
                                              {t('reviews.vinylListen')}
                                            </a>
                                          ) : null}

                                          {!isResolvedBucket && (
                                            <button
                                              type="button"
                                              disabled={isBusy}
                                              onClick={() =>
                                                void handleSelectCandidate(group.key, item, idx)
                                              }
                                              className={cn(
                                                'inline-block text-[11.5px] font-semibold tracking-[0.02em] pb-0.5 transition-colors cursor-pointer disabled:opacity-40 whitespace-nowrap',
                                                isLead
                                                  ? 'text-[#c94a22] border-b-[1.5px] border-[#c94a22]'
                                                  : 'text-[#52524e] dark:text-zinc-300 border-b border-[#d4d4ce] dark:border-zinc-700 hover:text-[#c94a22] hover:border-[#c94a22]',
                                              )}
                                            >
                                              {isLead
                                                ? t('reviews.vinylPickLead')
                                                : t('reviews.vinylPick')}
                                            </button>
                                          )}
                                        </div>
                                      </div>
                                    </div>
                                  </div>

                                  {isEmbedOpen && embedUrl && (
                                    <div className="overflow-hidden border border-[#deded8] dark:border-zinc-800 bg-black aspect-video max-w-md ml-9">
                                      <iframe
                                        src={embedUrl}
                                        title={cand.track.title}
                                        className="w-full h-full"
                                        allowFullScreen
                                        sandbox="allow-scripts allow-same-origin allow-presentation allow-popups"
                                      />
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Right Panel Pure Print Footer (exact 34px height matches left panel hairline across spine) */}
                    <div className="relative z-[2] h-[34px] pt-3 border-t border-[#141413] dark:border-zinc-200 flex items-center justify-between gap-3 font-mono text-[10px] leading-none tracking-[0.06em] text-[#8c8c87] dark:text-zinc-500 shrink-0">
                      <span className="truncate">{t('reviews.vinylFooterArchiveHint')}</span>
                      <span className="hidden sm:inline shrink-0 text-[#52524e] dark:text-zinc-400">
                        {t('reviews.vinylFooterShortcuts')}
                      </span>
                    </div>
                  </div>
                </div>
              </div>
              </div>

              {/* =============================================================
                  BOTTOM: SCATTERED 3D VINYL RECORD JACKETS ON GALLERY TABLE
                 ============================================================= */}
              <div className="max-w-[1220px] mx-auto pt-1">
                <div className="px-1 sm:px-3 mb-3 flex items-baseline justify-between gap-3 flex-wrap">
                  <span className="font-mono text-[10.5px] font-bold tracking-[0.15em] text-[#141413] dark:text-zinc-100">
                    {t('reviews.vinylPileHeading')}
                  </span>

                  <div className="flex items-baseline gap-4 font-mono text-[11px] text-[#8c8c87] dark:text-zinc-400">
                    {(hasPrevStackInPage || hasPrevServerPage) && (
                      <button
                        type="button"
                        onClick={handlePrevStack}
                        className="text-[#52524e] dark:text-zinc-300 hover:text-[#c94a22] border-b border-[#d4d4ce] dark:border-zinc-700 pb-0.5 cursor-pointer transition-colors"
                      >
                        ← {t('reviews.vinylPilePrevStack')}
                      </button>
                    )}
                    <span>
                      {t('reviews.vinylPileProgress', {
                        stack: currentGlobalStack,
                        totalStacks: totalEstimatedStacks,
                        total: Math.max(total, reviewGroups.length),
                      })}
                    </span>
                    <button
                      type="button"
                      onClick={() => setCatalogOpen((v) => !v)}
                      className={cn(
                        'pb-0.5 transition-colors cursor-pointer',
                        catalogOpen
                          ? 'text-[#c94a22] font-semibold border-b border-[#c94a22]'
                          : 'text-[#52524e] dark:text-zinc-300 hover:text-[#141413] dark:hover:text-zinc-100 border-b border-[#d4d4ce] dark:border-zinc-700',
                      )}
                    >
                      {t('reviews.vinylPileViewAll')}
                    </button>
                  </div>
                </div>

                {/* Desktop 3D Perspective Scattered Tabletop (lg+) — Non-overlapping stationary hit columns + smooth neighbor parting! */}
                {(() => {
                  const showArchiveStack =
                    remainingBeyondStack > 0 ||
                    hasNextStackInPage ||
                    hasNextServerPage ||
                    stackStart > 0;
                  const archiveSlotIdx = visibleStackGroups.length;
                  const isArchiveHovered = hoveredJacketIdx === archiveSlotIdx;

                  const getPartingShiftPx = (idx: number): number => {
                    if (hoveredJacketIdx === null || hoveredJacketIdx === idx) return 0;
                    const dist = idx - hoveredJacketIdx;
                    if (dist === -1) return -34;
                    if (dist < -1) return -18;
                    if (dist === 1) return 42;
                    return 22;
                  };

                  return (
                    <div
                      onMouseLeave={() => setHoveredJacketIdx(null)}
                      className="hidden lg:block relative w-full h-[276px]"
                    >
                      {/* Stationary, non-overlapping hit-zones aligned 1:1 to each visual jacket's exact leftPct slot! */}
                      <div className="pointer-events-none absolute inset-0 z-[45]">
                        {visibleStackGroups.map((g, slotIdx) => {
                          const globalIdxInPage = stackStart + slotIdx;
                          const slot = SCATTER_SLOTS[slotIdx] ?? SCATTER_SLOTS[0]!;
                          const nextSlot =
                            slotIdx < visibleStackGroups.length - 1
                              ? SCATTER_SLOTS[slotIdx + 1]
                              : null;
                          const hitWidthPct = nextSlot
                            ? nextSlot.leftPct - slot.leftPct
                            : 17.2;

                          return (
                            <button
                              key={`hit-${g.key}`}
                              type="button"
                              aria-label={`${g.sourceTrack.title} · ${g.sourceTrack.artists[0] ?? ''}`}
                              onMouseEnter={() => setHoveredJacketIdx(slotIdx)}
                              onFocus={() => setHoveredJacketIdx(slotIdx)}
                              onBlur={() =>
                                setHoveredJacketIdx((prev) => (prev === slotIdx ? null : prev))
                              }
                              onClick={(e) => {
                                if (batchMode && !isResolvedBucket) {
                                  toggleSelectGroup(globalIdxInPage, e.shiftKey);
                                  return;
                                }
                                openVinylRecord(globalIdxInPage);
                              }}
                              style={{
                                left: `${slot.leftPct}%`,
                                width: `${hitWidthPct}%`,
                              }}
                              className="pointer-events-auto absolute inset-y-0 bg-transparent cursor-pointer focus:outline-none"
                            />
                          );
                        })}
                        {!showArchiveStack && visibleStackGroups.length > 0 && (
                          <div
                            aria-hidden="true"
                            onMouseEnter={() => setHoveredJacketIdx(null)}
                            style={{
                              left: `${(SCATTER_SLOTS[visibleStackGroups.length - 1]?.leftPct ?? 0) + 17.2}%`,
                              right: 0,
                            }}
                            className="pointer-events-auto absolute inset-y-0"
                          />
                        )}
                        {showArchiveStack && (
                          <button
                            type="button"
                            aria-label={t('reviews.vinylPileRestDesc')}
                            onMouseEnter={() => setHoveredJacketIdx(archiveSlotIdx)}
                            onFocus={() => setHoveredJacketIdx(archiveSlotIdx)}
                            onBlur={() =>
                              setHoveredJacketIdx((prev) => (prev === archiveSlotIdx ? null : prev))
                            }
                            onClick={handleAdvanceStack}
                            style={{ right: '1.8%', width: '18%' }}
                            className="pointer-events-auto absolute inset-y-0 bg-transparent cursor-pointer focus:outline-none"
                          />
                        )}
                      </div>

                      {/* Visual 3D Scattered Vinyl Jackets (part smoothly left/right around hovered disc!) */}
                      {visibleStackGroups.map((g, slotIdx) => {
                        const globalIdxInPage = stackStart + slotIdx;
                        const isOpened = globalIdxInPage === focusedIndex;
                        const isHovered = hoveredJacketIdx === slotIdx;
                        const slot = SCATTER_SLOTS[slotIdx] ?? SCATTER_SLOTS[0]!;
                        const lead = g.items[0]!;
                        const orderNo = String(
                          (page - 1) * pageSize + globalIdxInPage + 1,
                        ).padStart(3, '0');
                        const topScore =
                          lead.candidates.length > 0
                            ? `${Math.round((lead.candidates[0]?.score ?? 0) * 100)}%`
                            : null;
                        const gAllSelected = g.items.every((it) => selectedSet.has(it.id));
                        const shiftX = getPartingShiftPx(slotIdx);
                        const discShift = isHovered
                          ? slot.discPeekPx + 10
                          : isOpened
                            ? slot.discPeekPx + 6
                            : slot.discPeekPx;

                        const baseTransform = isHovered
                          ? 'translateY(-10px) rotate(0deg) scale(1.03)'
                          : isOpened
                            ? slot.activeTransform
                            : slot.restTransform;

                        return (
                          <div
                            key={g.key}
                            aria-hidden="true"
                            style={{
                              left: `${slot.leftPct}%`,
                              top: `${slot.topPx}px`,
                              zIndex: isHovered ? 32 : isOpened ? 24 : slot.zIndex,
                              transform: `translate3d(${shiftX}px, 0, 0)`,
                              transition:
                                'transform 340ms cubic-bezier(0.22, 1, 0.36, 1)',
                            }}
                            className="pointer-events-none absolute w-[164px] h-[164px] xl:w-[178px] xl:h-[178px]"
                          >
                            <div
                              style={{ transform: baseTransform }}
                              className="ts-lp-jacket relative size-full bg-[#141413]"
                            >
                              {/* Tactile Vermilion Paper Index Tab on the Currently Opened Record */}
                              {isOpened && (
                                <div className="absolute -top-[9px] right-3.5 z-[8] bg-[#c94a22] text-white font-mono text-[8.5px] font-bold tracking-[0.14em] px-2 py-[2.5px] shadow-[0_3px_6px_rgba(18,18,16,0.22)]">
                                  {t('reviews.vinylPileOpenedTab')}
                                </div>
                              )}

                              {/* Batch Selection Paper Mark */}
                              {batchMode && !isResolvedBucket && (
                                <div
                                  className={cn(
                                    'absolute top-2 left-2 z-[9] size-5 border flex items-center justify-center transition-colors',
                                    gAllSelected
                                      ? 'bg-[#c94a22] border-[#c94a22] text-white'
                                      : 'bg-white/95 border-[#141413]/40 text-transparent',
                                  )}
                                >
                                  <Check className="size-3" />
                                </div>
                              )}

                              {/* Peeking Grooved Matte-Black Mini Vinyl Disc */}
                              <div
                                className="ts-lp-mini-disc absolute top-[8px] size-[148px] xl:size-[162px] z-[1]"
                                style={{ right: `-${discShift}px` }}
                              />

                              {/* Square Cardboard Jacket Face */}
                              <div className="ts-lp-jacket-face relative size-full overflow-hidden z-[2] bg-[#181817]">
                                {g.sourceTrack.coverUrl ? (
                                  <img
                                    src={g.sourceTrack.coverUrl}
                                    alt=""
                                    loading="lazy"
                                    referrerPolicy="no-referrer"
                                    className="size-full object-cover block" decoding="async"
                                  />
                                ) : (
                                  <ArchivalSleeveFallback
                                    seed={g.key}
                                    title={g.sourceTrack.title}
                                    orderCode={orderNo}
                                    compact
                                  />
                                )}

                                {/* Record-Shop Archival Corner Sticker (hugs text width tightly, never blocks full cover) */}
                                <div
                                  className={cn(
                                    'absolute left-2.5 bottom-2.5 z-[6] max-w-[calc(100%-20px)] bg-white/95 dark:bg-zinc-900/95 text-[#141413] dark:text-zinc-100 px-2 py-1.5 shadow-[0_2px_6px_rgba(0,0,0,0.2)] border-l-2',
                                    isOpened
                                      ? 'border-l-[#c94a22]'
                                      : 'border-l-[#141413] dark:border-l-zinc-300',
                                  )}
                                >
                                  <div className="flex items-baseline justify-between gap-2.5 font-mono text-[8.5px] tracking-[0.08em] text-[#787872] dark:text-zinc-400">
                                    <span>NO.{orderNo}</span>
                                    <span className={cn(isOpened && 'text-[#c94a22] font-bold')}>
                                      {topScore ?? 'LP'}
                                      {g.items.length > 1 ? ` · ${g.items.length}×` : ''}
                                    </span>
                                  </div>
                                  <div className="text-[11px] font-bold text-[#141413] dark:text-zinc-100 line-clamp-2 mt-0.5 leading-[1.25] break-words">
                                    {g.sourceTrack.title}
                                  </div>
                                  <div className="text-[9.5px] text-[#6b6b66] dark:text-zinc-400 truncate leading-tight mt-0.5">
                                    {g.sourceTrack.artists[0] ?? ''}
                                  </div>
                                </div>
                              </div>
                            </div>
                          </div>
                        );
                      })}

                      {/* Physical Layered Cardboard Pile for Remaining Records (Far Right — pure 2D antialiased!) */}
                      {showArchiveStack && (
                        <div
                          aria-hidden="true"
                          style={{
                            right: '3.0%',
                            top: '32px',
                            zIndex: isArchiveHovered ? 32 : 10,
                            transform: isArchiveHovered
                              ? 'translate(-6px, -8px) rotate(0deg) scale(1.02)'
                              : `translate(${Math.min(10, getPartingShiftPx(archiveSlotIdx))}px, 0px) rotate(2.8deg)`,
                            outline: '1px solid transparent',
                            transition: 'transform 340ms cubic-bezier(0.22, 1, 0.36, 1)',
                          }}
                          className="pointer-events-none absolute w-[172px] h-[172px] xl:w-[184px] xl:h-[184px] text-left"
                        >
                          {/* Peeking black discs inside remaining stack */}
                          <span
                            className="absolute top-[12px] size-[150px] xl:size-[158px] rounded-full bg-[#141413] -z-[1] shadow-[2px_8px_12px_rgba(18,18,16,0.22)] transition-all duration-300"
                            style={{ right: isArchiveHovered ? '-20px' : '-14px' }}
                          />
                          {/* Layered 3D Cardboard Sleeves Underneath */}
                          <span
                            className="absolute inset-0 rounded-[2px] bg-[#ecece7] dark:bg-zinc-800 border border-[#d4d4ce]/90 dark:border-zinc-700 shadow-[0_18px_26px_-10px_rgba(18,18,16,0.2)]"
                            style={{
                              transform: 'translate(-12px, 13px) rotate(-4.4deg)',
                              outline: '1px solid transparent',
                            }}
                          />
                          <span
                            className="absolute inset-0 rounded-[2px] bg-[#f3f3ef] dark:bg-zinc-800/80 border border-[#d4d4ce]/90 dark:border-zinc-700"
                            style={{
                              transform: 'translate(-7px, 8px) rotate(-2.2deg)',
                              outline: '1px solid transparent',
                            }}
                          />
                          <span
                            className="absolute inset-0 rounded-[2px] bg-[#fafaf7] dark:bg-zinc-900 border border-[#d4d4ce]/90 dark:border-zinc-700"
                            style={{
                              transform: 'translate(-3.5px, 3.5px) rotate(1.4deg)',
                              outline: '1px solid transparent',
                            }}
                          />

                          {/* Top Archival Stack Sleeve */}
                          <div
                            className="relative size-full rounded-[2px] bg-white dark:bg-zinc-900 border border-[#262624]/80 dark:border-zinc-300 p-4 flex flex-col justify-between shadow-[0_12px_22px_-10px_rgba(18,18,16,0.2)]"
                            style={{ outline: '1px solid transparent' }}
                          >
                            <div>
                              <div className="font-mono text-[8.5px] tracking-[0.16em] text-[#8c8c87] dark:text-zinc-500">
                                ARCHIVE STACK
                              </div>
                              <div className="font-mono text-[34px] font-bold tracking-[-0.04em] leading-none text-[#141413] dark:text-zinc-100 mt-1.5 tabular-nums">
                                {remainingBeyondStack > 0 ? `+${remainingBeyondStack}` : `${total}`}
                              </div>
                              <div className="text-[11px] text-[#6b6b66] dark:text-zinc-400 mt-1.5">
                                {t('reviews.vinylPileRestDesc')}
                              </div>
                            </div>

                            <div className="pt-2.5 border-t border-[#eaeae5] dark:border-zinc-800 flex items-baseline justify-between font-mono text-[10px] font-semibold text-[#141413] dark:text-zinc-100">
                              <span>
                                {hasNextStackInPage || hasNextServerPage
                                  ? t('reviews.vinylPileNextRange', {
                                      range: `${String(currentShownEndGlobal + 1).padStart(2, '0')}–${String(
                                        Math.min(total, currentShownEndGlobal + STACK_SIZE),
                                      ).padStart(2, '0')}`,
                                    })
                                  : t('reviews.vinylPileBackFirst')}
                              </span>
                              <span className="text-[#c94a22]">
                                {hasNextStackInPage || hasNextServerPage
                                  ? t('reviews.vinylPileFlipNext')
                                  : '↺'}
                              </span>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })()}

                {/* Responsive Tablet/Mobile Horizontal Vinyl Sleeve Row (< lg) */}
                <div className="lg:hidden flex items-center gap-5 overflow-x-auto ts-scrollbar-none py-3 px-2">
                  {visibleStackGroups.map((g, slotIdx) => {
                    const globalIdxInPage = stackStart + slotIdx;
                    const isOpened = globalIdxInPage === focusedIndex;
                    const lead = g.items[0]!;
                    const orderNo = String((page - 1) * pageSize + globalIdxInPage + 1).padStart(
                      3,
                      '0',
                    );
                    const topScore =
                      lead.candidates.length > 0
                        ? `${Math.round((lead.candidates[0]?.score ?? 0) * 100)}%`
                        : null;
                    return (
                      <button
                        key={g.key}
                        type="button"
                        onClick={() => openVinylRecord(globalIdxInPage)}
                        className={cn(
                          'relative shrink-0 w-[148px] h-[148px] bg-[#141413] text-left cursor-pointer transition-transform',
                          isOpened ? '-translate-y-1.5' : 'opacity-90',
                        )}
                      >
                        {isOpened && (
                          <span className="absolute -top-2 right-2 z-10 bg-[#c94a22] text-white font-mono text-[8px] font-bold px-1.5 py-0.5">
                            {t('reviews.vinylPileOpenedTab')}
                          </span>
                        )}
                        <div className="relative size-full overflow-hidden">
                          {g.sourceTrack.coverUrl ? (
                            <img
                              src={g.sourceTrack.coverUrl}
                              alt={g.sourceTrack.title}
                              loading="lazy"
                              referrerPolicy="no-referrer"
                              className="size-full object-cover block" decoding="async"
                            />
                          ) : (
                            <ArchivalSleeveFallback
                              seed={g.key}
                              title={g.sourceTrack.title}
                              orderCode={orderNo}
                              compact
                            />
                          )}
                          <div
                            className={cn(
                              'absolute left-2 bottom-2 bg-white/95 dark:bg-zinc-900/95 px-2 py-1 max-w-[calc(100%-16px)] border-l-2',
                              isOpened ? 'border-l-[#c94a22]' : 'border-l-[#141413]',
                            )}
                          >
                            <div className="font-mono text-[8px] text-[#787872]">
                              NO.{orderNo} {topScore ? `· ${topScore}` : ''}
                            </div>
                            <div className="text-[11px] font-bold text-[#141413] dark:text-zinc-100 truncate">
                              {g.sourceTrack.title}
                            </div>
                          </div>
                        </div>
                      </button>
                    );
                  })}
                  {(hasNextStackInPage || hasNextServerPage) && (
                    <button
                      type="button"
                      onClick={handleAdvanceStack}
                      className="shrink-0 w-[132px] h-[148px] bg-white dark:bg-zinc-900 border border-[#141413] dark:border-zinc-300 p-3.5 flex flex-col justify-between text-left cursor-pointer"
                    >
                      <div>
                        <div className="font-mono text-[8px] tracking-widest text-[#8c8c87]">
                          STACK
                        </div>
                        <div className="font-mono text-2xl font-bold text-[#141413] dark:text-zinc-100 mt-1">
                          +{remainingBeyondStack}
                        </div>
                      </div>
                      <span className="font-mono text-[10px] font-semibold text-[#c94a22]">
                        {t('reviews.vinylPileFlipNext')}
                      </span>
                    </button>
                  )}
                </div>
              </div>

              {/* =============================================================
                  COLLAPSIBLE FULL VINYL RECORD CATALOG WALL (Orderly Grid)
                 ============================================================= */}
              {catalogOpen && (
                <div className="rounded-2xl border border-stone-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900 shadow-[0_2px_14px_rgba(20,20,19,0.03)] p-5 sm:p-6 space-y-5">
                  <div className="flex items-center justify-between gap-3 border-b border-stone-100 dark:border-zinc-800 pb-3.5">
                    <div className="flex items-baseline gap-3">
                      <span className="text-sm font-bold text-[#141413] dark:text-zinc-100">
                        {t('reviews.vinylPileViewAll')}
                      </span>
                      <span className="font-mono text-xs text-stone-400 dark:text-zinc-500 tabular-nums">
                        {t('reviews.notepadIndexProgress', {
                          torn: sessionArchived.length,
                          remaining: reviewGroups.length,
                        })}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setCatalogOpen(false)}
                      aria-label={t('common.close')}
                      className="size-7 rounded-full inline-grid place-items-center text-stone-400 hover:text-[#141413] hover:bg-stone-100 dark:hover:text-zinc-200 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                    >
                      <X className="size-4" />
                    </button>
                  </div>

                  {!isResolvedBucket && sessionArchived.length > 0 && (
                    <div className="flex items-center gap-2 flex-wrap">
                      {sessionArchived.map((entry) => (
                        <div
                          key={entry.id}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-stone-50 dark:bg-zinc-800/70 border border-stone-200/70 dark:border-zinc-700/70 opacity-75 max-w-[220px]"
                        >
                          <HandwrittenCheck className="size-3 text-[#c94a22] shrink-0" />
                          <span className="text-[11px] text-stone-500 dark:text-zinc-400 truncate line-through decoration-[#c94a22]/70">
                            {entry.title}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Neat, Perfectly Aligned Archival Vinyl Record Wall */}
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-x-6 gap-y-7">
                    {reviewGroups.map((g, gIdx) => {
                      const isCur = gIdx === focusedIndex;
                      const lead = g.items[0]!;
                      const orderNo = String((page - 1) * pageSize + gIdx + 1).padStart(2, '0');
                      const topScore =
                        lead.candidates.length > 0
                          ? `${Math.round((lead.candidates[0]?.score ?? 0) * 100)}%`
                          : null;
                      const gAllSelected = g.items.every((it) => selectedSet.has(it.id));
                      const labelBg = getVinylLabelBackground(
                        `${g.sourceTrack.title}:${g.sourceTrack.artists[0] ?? ''}`,
                      );

                      return (
                        <div
                          key={g.key}
                          role="button"
                          tabIndex={0}
                          onClick={(e) => {
                            if (batchMode && !isResolvedBucket) {
                              toggleSelectGroup(gIdx, e.shiftKey);
                            } else {
                              openVinylRecord(gIdx);
                              setCatalogOpen(false);
                            }
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              if (batchMode && !isResolvedBucket) {
                                toggleSelectGroup(gIdx, e.shiftKey);
                              } else {
                                openVinylRecord(gIdx);
                                setCatalogOpen(false);
                              }
                            }
                          }}
                          className="group/cat flex flex-col min-w-0 text-left cursor-pointer select-none focus:outline-none"
                        >
                          {/* Orderly Vinyl Jacket + Subtly Peeking Grooved Black Disc */}
                          <div
                            className={cn(
                              'relative w-full pr-[20px] sm:pr-[22px] transition-transform duration-300 ease-out',
                              isCur || gAllSelected
                                ? '-translate-y-1'
                                : 'group-hover/cat:-translate-y-1',
                            )}
                          >
                            {/* Pure 2D Grooved Vinyl Disc Tucked Behind Right Edge */}
                            <div
                              aria-hidden="true"
                              className={cn(
                                'pointer-events-none absolute right-0 top-[7%] bottom-[7%] aspect-square z-[1] transition-transform duration-300 ease-out',
                                isCur
                                  ? 'translate-x-[4px]'
                                  : 'translate-x-[-4px] group-hover/cat:translate-x-[3px]',
                              )}
                            >
                              <div className="ts-vinyl-disc w-full h-full grid place-items-center shadow-[0_6px_14px_rgba(0,0,0,0.22)]">
                                <div
                                  className="w-[34%] h-[34%] rounded-full grid place-items-center shadow-[0_0_0_1.5px_#111]"
                                  style={{ background: labelBg }}
                                >
                                  <span className="w-[16%] h-[16%] rounded-full bg-stone-200" />
                                </div>
                              </div>
                            </div>

                            {/* Crisp Square Record Sleeve */}
                            <div
                              className={cn(
                                'relative z-[2] aspect-square w-full rounded-[5px] overflow-hidden bg-[#141413] transition-shadow duration-300',
                                isCur
                                  ? 'shadow-[0_12px_24px_-8px_rgba(20,20,19,0.34)] ring-[1.5px] ring-[#c94a22]/85'
                                  : gAllSelected
                                    ? 'shadow-[0_10px_22px_-8px_rgba(20,20,19,0.28)] ring-[1.5px] ring-stone-900 dark:ring-zinc-100'
                                    : 'shadow-[0_6px_16px_-6px_rgba(20,20,19,0.22)] ring-1 ring-black/[0.06] dark:ring-white/[0.08] group-hover/cat:shadow-[0_12px_22px_-8px_rgba(20,20,19,0.28)]',
                              )}
                            >
                              {g.sourceTrack.coverUrl ? (
                                <img
                                  src={g.sourceTrack.coverUrl}
                                  alt={g.sourceTrack.title}
                                  loading="lazy"
                                  referrerPolicy="no-referrer"
                                  className="size-full object-cover block" decoding="async"
                                />
                              ) : (
                                <ArchivalSleeveFallback
                                  seed={g.key}
                                  title={g.sourceTrack.title}
                                  orderCode={orderNo}
                                  compact
                                />
                              )}

                              {/* Subtle left cardboard spine crease */}
                              <div
                                aria-hidden="true"
                                className="pointer-events-none absolute inset-y-0 left-0 w-[5px] bg-gradient-to-r from-white/25 via-black/15 to-transparent"
                              />

                              {/* Minimal Top Corner Markers (zero clutter over artwork) */}
                              <div className="pointer-events-none absolute inset-x-2 top-2 flex items-start justify-between gap-1">
                                <div className="flex items-center gap-1">
                                  {batchMode && !isResolvedBucket ? (
                                    <VinylCheckButton
                                      checked={gAllSelected}
                                      selectionActive
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        toggleSelectGroup(gIdx, e.shiftKey);
                                      }}
                                      ariaLabel={g.sourceTrack.title}
                                      className="pointer-events-auto"
                                    />
                                  ) : (
                                    <span
                                      className={cn(
                                        'px-1.5 py-0.5 rounded font-mono text-[9.5px] leading-none backdrop-blur-xs tabular-nums',
                                        isCur
                                          ? 'bg-[#c94a22] text-white font-semibold'
                                          : 'bg-black/55 text-white/95',
                                      )}
                                    >
                                      {orderNo}
                                    </span>
                                  )}
                                </div>

                                {isCur && (
                                  <span className="px-1.5 py-0.5 rounded bg-[#c94a22] text-white font-mono text-[9px] font-semibold leading-none shadow-xs">
                                    {t('reviews.vinylPileOpenedTab')}
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>

                          {/* Clean Gallery Placard Below Sleeve */}
                          <div className="pt-2.5 pr-[20px] sm:pr-[22px] space-y-0.5 min-w-0">
                            <div
                              title={g.sourceTrack.title}
                              className={cn(
                                'text-[13px] font-semibold leading-snug truncate transition-colors',
                                isCur
                                  ? 'text-[#c94a22]'
                                  : 'text-[#141413] dark:text-zinc-100 group-hover/cat:text-stone-950 dark:group-hover/cat:text-white',
                              )}
                            >
                              {g.sourceTrack.title}
                            </div>
                            <div className="flex items-baseline justify-between gap-2 min-w-0">
                              <span className="text-[11.5px] text-stone-500 dark:text-zinc-400 truncate min-w-0">
                                {g.sourceTrack.artists[0] ?? ''}
                              </span>
                              {(topScore || g.items.length > 1) && (
                                <span className="font-mono text-[10.5px] tabular-nums text-stone-400 dark:text-zinc-500 whitespace-nowrap shrink-0">
                                  {topScore ?? ''}
                                  {g.items.length > 1
                                    ? `${topScore ? ' · ' : ''}${g.items.length}×`
                                    : ''}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {totalPages > 1 && (
                    <div className="pt-3.5 border-t border-stone-100 dark:border-zinc-800 flex items-center justify-between gap-3 flex-wrap">
                      <div className="flex items-center gap-2.5 text-xs text-stone-500 dark:text-zinc-400">
                        <span className="font-mono tabular-nums">
                          {t('reviews.paginationSummary', { page, totalPages, total })}
                        </span>
                        <div className="w-[116px]">
                          <Select
                            size="sm"
                            value={String(pageSize)}
                            onChange={(e) => setPageSize(Number(e.target.value) || 20)}
                            aria-label={t('reviews.pageSizeLabel')}
                          >
                            <option value="20">{t('reviews.perPageOption', { size: 20 })}</option>
                            <option value="30">{t('reviews.perPageOption', { size: 30 })}</option>
                            <option value="50">{t('reviews.perPageOption', { size: 50 })}</option>
                            <option value="100">{t('reviews.perPageOption', { size: 100 })}</option>
                          </Select>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <Button
                          variant="secondary"
                          size="xs"
                          disabled={page <= 1 || loadingList}
                          onClick={() => setPage((p) => Math.max(1, p - 1))}
                        >
                          <ChevronLeft className="size-3.5" />
                        </Button>
                        {buildPageRange(page, totalPages).map((entry, idx) =>
                          entry === 'ellipsis' ? (
                            <span key={`e-${idx}`} className="px-1 text-xs text-stone-400">
                              …
                            </span>
                          ) : (
                            <button
                              key={entry}
                              type="button"
                              disabled={loadingList}
                              onClick={() => setPage(entry)}
                              className={cn(
                                'min-w-[26px] h-7 px-1.5 rounded-lg text-xs font-mono tabular-nums cursor-pointer transition-colors',
                                entry === page
                                  ? 'bg-[#141413] text-white dark:bg-zinc-100 dark:text-zinc-900 font-semibold'
                                  : 'text-stone-500 dark:text-zinc-400 hover:bg-stone-100 dark:hover:bg-zinc-800',
                              )}
                            >
                              {entry}
                            </button>
                          ),
                        )}
                        <Button
                          variant="secondary"
                          size="xs"
                          disabled={page >= totalPages || loadingList}
                          onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                        >
                          <ChevronRight className="size-3.5" />
                        </Button>
                        <input
                          type="number"
                          min={1}
                          max={totalPages}
                          value={jumpInput}
                          onChange={(e) => setJumpInput(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              handleJumpPage();
                            }
                          }}
                          className="w-12 h-7 px-1.5 ml-1 rounded-lg border border-stone-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-mono text-center text-[#141413] dark:text-zinc-200 focus:outline-none focus:border-stone-400"
                        />
                        <Button variant="secondary" size="xs" onClick={handleJumpPage}>
                          {t('reviews.jumpGo')}
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })()
      )}
    </div>
  );
}
