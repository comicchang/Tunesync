import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Ban,
  Check,
  ChevronLeft,
  ChevronRight,
  Eye,
  List,
  Loader2,
  Pause,
  Play,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Trash2,
  Video,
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
import { PlatformLogo } from '../components/PlatformLogos';
import { TrackOpenLinks } from '../components/TrackOpenLinks';
import {
  Button,
  EmptyState,
  Input,
  Select,
  cn,
} from '../components/ui';

interface Props {
  reviews: ReviewItemDto[];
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

interface TearAnimationState {
  groupKey: string;
  reviewId: string;
  kind: 'approved' | 'ignored';
  phase: 'stamp' | 'tear';
}

interface TornLedgerEntry {
  id: string;
  title: string;
  artists: string;
  kind: 'approved' | 'ignored';
}

interface BookFlipSnapshot {
  key: string;
  targetName: string;
  candidates: Array<{
    title: string;
    artists: string;
    scorePct: number;
    duration: string;
  }>;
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

function getInitialChar(text: string): string {
  const trimmed = text.trim();
  return trimmed ? trimmed.charAt(0).toUpperCase() : '♪';
}

function GalleryVersionTag({ version }: { version?: TrackVersionType }) {
  const { t } = useI18n();
  const v = version ?? 'UNKNOWN';
  if (v === 'UNKNOWN') return null;
  const isSpecial = v === 'LIVE' || v === 'REMIX' || v === 'ACOUSTIC';
  return (
    <span
      className={cn(
        'inline-flex items-center px-1.5 py-0.5 text-[10px] font-medium rounded whitespace-nowrap shrink-0 leading-none',
        isSpecial
          ? 'bg-amber-50 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300'
          : 'bg-stone-100 text-stone-500 dark:bg-zinc-800 dark:text-zinc-400',
      )}
    >
      {t(`badges.version.${v}` as TranslationKey)}
    </span>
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

export function ReviewsPage({ reviews: liveReviewsSignal, rules, onRefresh, onNotify }: Props) {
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

  // Lightweight drawers/popovers (keeps main book stage 100% calm & borderless)
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [catalogOpen, setCatalogOpen] = useState(false);

  // Server data
  const [listData, setListData] = useState<ReviewListResponseDto | null>(null);
  const [loadingList, setLoadingList] = useState(false);
  const fetchSeqRef = useRef(0);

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

  // Sideways 3D Book Page-Turn + Stamp/Tear State
  const [tearAnim, setTearAnim] = useState<TearAnimationState | null>(null);
  const [revealNonce, setRevealNonce] = useState(0);
  const [sessionTorn, setSessionTorn] = useState<TornLedgerEntry[]>([]);
  const [flipNextOverlay, setFlipNextOverlay] = useState<
    (BookFlipSnapshot & { dir: 'next' | 'prev' }) | null
  >(null);
  const flipTimerRef = useRef<number | null>(null);

  // AI Triage state
  const [triageLoading, setTriageLoading] = useState(false);
  const [triageApplying, setTriageApplying] = useState(false);
  const [triagePreview, setTriagePreview] = useState<ReviewAiTriageResultDto | null>(null);
  const [triageShowItems, setTriageShowItems] = useState(false);
  const [triageDecisionFilter, setTriageDecisionFilter] = useState<'ALL' | ReviewTriageDecision>('ALL');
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

  // Active page index & active target tab per merged group
  const [focusedIndex, setFocusedIndex] = useState<number>(0);
  const [activeGroupItemId, setActiveGroupItemId] = useState<Record<string, string>>({});

  const ruleMap = useMemo(() => new Map(rules.map((r) => [r.id, r])), [rules]);
  const hasActiveFilters = Boolean(ruleFilter || reasonFilter || sort !== 'score_desc');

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
      audioRef.current.pause();
      audioRef.current.src = '';
    }
    setPlayingAudioKey(null);
  }, []);

  useEffect(() => {
    return () => {
      stopAudio();
      if (flipTimerRef.current !== null) {
        window.clearTimeout(flipTimerRef.current);
      }
    };
  }, [stopAudio]);

  const loadList = useCallback(
    async (opts?: { silent?: boolean }) => {
      const seq = ++fetchSeqRef.current;
      if (!opts?.silent) setLoadingList(true);
      try {
        const res = await api.getReviewsList({
          bucket: activeBucket,
          ruleId: ruleFilter || undefined,
          reason: reasonFilter || undefined,
          search: debouncedSearch || undefined,
          sort,
          page,
          pageSize,
        });
        if (seq !== fetchSeqRef.current) return;
        setListData(res);
        setJumpInput(String(res.page));
        if (res.page !== page) {
          setPage(res.page);
        }
      } catch (err) {
        if (seq !== fetchSeqRef.current) return;
        onNotify(err instanceof Error ? err.message : String(err), true);
      } finally {
        if (seq === fetchSeqRef.current) {
          setLoadingList(false);
        }
      }
    },
    [activeBucket, ruleFilter, reasonFilter, debouncedSearch, sort, page, pageSize, onNotify],
  );

  useEffect(() => {
    void loadList();
  }, [loadList]);

  const initialSignalRef = useRef(true);
  useEffect(() => {
    if (initialSignalRef.current) {
      initialSignalRef.current = false;
      return;
    }
    void loadList({ silent: true });
  }, [liveReviewsSignal, loadList]);

  const refreshBoth = useCallback(async () => {
    await Promise.all([loadList({ silent: true }), onRefresh()]);
  }, [loadList, onRefresh]);

  const items = listData?.items ?? [];
  const counts = listData?.counts ?? { actionable: 0, unmatched: 0, resolved: 0 };
  const total = listData?.total ?? 0;
  const totalPages = listData?.totalPages ?? 1;
  const totalUnresolved = counts.actionable + counts.unmatched;
  const isResolvedBucket = activeBucket === 'resolved';

  const reviewGroups = useMemo(() => {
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
  }, [items]);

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

  const selectedSet = new Set(selectedIds);
  const pageIds = items.map((r) => r.id);
  const selectedInPage = items.filter((r) => selectedSet.has(r.id));
  const selectedWithCandidateIds = selectedInPage
    .filter((r) => r.candidates.length > 0)
    .map((r) => r.id);
  const withCandidatePageIds = items.filter((r) => r.candidates.length > 0).map((r) => r.id);
  const highScorePageIds = items
    .filter(
      (r) =>
        r.candidates.length > 0 && Math.round((r.candidates[0]?.score ?? 0) * 100) >= minApprovePct,
    )
    .map((r) => r.id);
  const noCandidatePageIds = items.filter((r) => r.candidates.length === 0).map((r) => r.id);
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

  // Real Sideways Book Page Turn (pivoting right-to-left around the center spine!)
  const turnBookTo = useCallback(
    (nextIndex: number) => {
      if (reviewGroups.length === 0) return;
      const clamped = Math.max(0, Math.min(reviewGroups.length - 1, nextIndex));
      if (clamped === focusedIndex) return;

      const outgoingGroup = reviewGroups[focusedIndex];
      const outgoingItem = outgoingGroup
        ? outgoingGroup.items.find((it) => it.id === activeGroupItemId[outgoingGroup.key]) ??
          outgoingGroup.items[0]
        : null;

      if (flipTimerRef.current !== null) {
        window.clearTimeout(flipTimerRef.current);
        flipTimerRef.current = null;
      }

      if (clamped > focusedIndex && outgoingGroup && outgoingItem) {
        setFlipNextOverlay({
          dir: 'next',
          key: `${outgoingGroup.key}-${Date.now()}`,
          targetName: outgoingItem.ruleName,
          candidates: outgoingItem.candidates.slice(0, 4).map((c) => ({
            title: c.track.title,
            artists: c.track.artists.join(' / '),
            scorePct: Math.round(c.score * 100),
            duration: formatDuration(c.track.durationMs),
          })),
        });
        flipTimerRef.current = window.setTimeout(() => {
          setFlipNextOverlay(null);
          flipTimerRef.current = null;
        }, 630);
      } else if (clamped < focusedIndex) {
        const incomingGroup = reviewGroups[clamped];
        const incomingItem = incomingGroup
          ? incomingGroup.items.find((it) => it.id === activeGroupItemId[incomingGroup.key]) ??
            incomingGroup.items[0]
          : null;
        if (incomingGroup && incomingItem) {
          setFlipNextOverlay({
            dir: 'prev',
            key: `${incomingGroup.key}-${Date.now()}`,
            targetName: incomingItem.ruleName,
            candidates: incomingItem.candidates.slice(0, 4).map((c) => ({
              title: c.track.title,
              artists: c.track.artists.join(' / '),
              scorePct: Math.round(c.score * 100),
              duration: formatDuration(c.track.durationMs),
            })),
          });
          flipTimerRef.current = window.setTimeout(() => {
            setFlipNextOverlay(null);
            flipTimerRef.current = null;
          }, 610);
        }
      }

      setFocusedIndex(clamped);
      setOpenEmbedKey(null);
      setSearchOpenFor(null);
    },
    [reviewGroups, focusedIndex, activeGroupItemId],
  );

  const performStampedTear = useCallback(
    async (
      groupKey: string,
      item: ReviewItemDto,
      kind: 'approved' | 'ignored',
      mutation: () => Promise<void>,
      successMsg: string,
    ) => {
      stopAudio();
      setOpenEmbedKey(null);
      setBusyId(item.id);
      setTearAnim({ groupKey, reviewId: item.id, kind, phase: 'stamp' });
      try {
        await Promise.all([mutation(), sleep(220)]);
        setTearAnim({ groupKey, reviewId: item.id, kind, phase: 'tear' });
        setSessionTorn((prev) => [
          {
            id: `${item.id}-${Date.now()}`,
            title: item.sourceTrack.title,
            artists: item.sourceTrack.artists.join(' / '),
            kind,
          },
          ...prev.slice(0, 8),
        ]);
        await sleep(430);
        setTearAnim(null);
        setRevealNonce((n) => n + 1);
        await refreshBoth();
        onNotify(successMsg);
      } catch (err) {
        setTearAnim(null);
        onNotify(err instanceof Error ? err.message : String(err), true);
      } finally {
        setBusyId(null);
      }
    },
    [stopAudio, refreshBoth, onNotify],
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
      setRevealNonce((n) => n + 1);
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
      setRevealNonce((n) => n + 1);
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
      await performStampedTear(
        groupKey,
        item,
        'approved',
        async () => {
          await api.resolveReview(item.id, { action: 'select_candidate', candidateIndex });
        },
        t('reviews.addedToTargetPlaylist'),
      );
    },
    [performStampedTear, t],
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
    await performStampedTear(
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
      await performStampedTear(
        groupKey,
        item,
        'ignored',
        async () => {
          await api.resolveReview(item.id, { action: 'ignore' });
        },
        t('reviews.markedAsIgnoredFuture'),
      );
    },
    [performStampedTear, t],
  );

  const handleIgnoreGroup = async (groupKey: string, groupItems: ReviewItemDto[]) => {
    if (groupItems.length === 0) return;
    if (groupItems.length === 1) {
      await handleIgnore(groupKey, groupItems[0]!);
      return;
    }
    const lead = groupItems[0]!;
    await performStampedTear(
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
      setSessionTorn([]);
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

  // Keyboard shortcuts (←/→ or J/K to turn pages sideways, 1-3/A to stamp, X to ignore)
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
      if (busyId !== null || batchBusyAction !== null || triageApplying || tearAnim !== null) return;

      const group = reviewGroups[focusedIndex];
      if (!group) return;
      const selectedId = activeGroupItemId[group.key];
      const current = group.items.find((it) => it.id === selectedId) ?? group.items[0];
      if (!current) return;

      const key = e.key.toLowerCase();
      if (key === 'arrowright' || key === 'j') {
        e.preventDefault();
        turnBookTo(focusedIndex + 1);
      } else if (key === 'arrowleft' || key === 'k') {
        e.preventDefault();
        turnBookTo(focusedIndex - 1);
      } else if (!isResolvedBucket && key === 'a') {
        if (current.candidates.length > 0) {
          e.preventDefault();
          void handleSelectCandidate(group.key, current, 0);
        }
      } else if (!isResolvedBucket && (key === '1' || key === '2' || key === '3')) {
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
    tearAnim,
    handleSelectCandidate,
    handleIgnore,
    handleBlockCandidateArtist,
    turnBookTo,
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
  const isTearingCurrent =
    Boolean(tearAnim && activeGroup && tearAnim.groupKey === activeGroup.key);

  // Visible edge bookmark tabs (up to 6 around focusedIndex)
  const edgeTabIndices = useMemo(() => {
    const n = reviewGroups.length;
    if (n === 0) return [];
    const maxTabs = Math.min(6, n);
    let start = Math.max(0, focusedIndex - 2);
    if (start + maxTabs > n) start = Math.max(0, n - maxTabs);
    return Array.from({ length: maxTabs }, (_, i) => start + i);
  }, [reviewGroups.length, focusedIndex]);

  const renderLedgerDiffText = (
    source: CanonicalTrack,
    cand: MatchCandidate,
    artistState: 'match' | 'knockoff' | 'diff',
    blockAction?: { artist: string; disabled: boolean; onBlock: () => void },
  ) => {
    const albumMatched = compareAlbums(source.album, cand.track.album);
    const deltaSec =
      source.durationMs && cand.track.durationMs
        ? Math.round((cand.track.durationMs - source.durationMs) / 1000)
        : null;
    const absDelta = deltaSec !== null ? Math.abs(deltaSec) : null;
    const viewsText = formatCompactViews(cand.track.videoViewCount, isEn);

    return (
      <div className="flex items-center gap-x-2.5 gap-y-1 flex-wrap text-[11.5px] leading-snug">
        {artistState === 'match' && (
          <span className="text-[#26664c] dark:text-emerald-400 font-medium">
            {t('reviews.diff.artistMatch')}
          </span>
        )}
        {artistState === 'knockoff' && (
          <span className="text-rose-600 dark:text-rose-400 font-medium">
            {t('reviews.diff.artistKnockoff')}
          </span>
        )}
        {artistState === 'diff' && (
          <span className="text-amber-700 dark:text-amber-400 font-medium">
            {t('reviews.diff.artistDiff')}
          </span>
        )}
        {albumMatched && (
          <span className="text-[#26664c] dark:text-emerald-400">
            {t('reviews.diff.albumMatch')}
          </span>
        )}
        {absDelta !== null && (
          <span
            className={cn(
              'font-mono tabular-nums',
              absDelta <= 12
                ? 'text-stone-400 dark:text-zinc-500'
                : absDelta <= 35
                  ? 'text-amber-700 dark:text-amber-400'
                  : 'text-rose-600 dark:text-rose-400',
            )}
          >
            {deltaSec! === 0 ? '±0s' : deltaSec! > 0 ? `+${deltaSec}s` : `${deltaSec}s`}
          </span>
        )}
        {cand.track.isOfficialChannel && (
          <span className="text-stone-600 dark:text-zinc-300 font-medium">
            {t('reviews.diff.officialChannel')}
          </span>
        )}
        {viewsText && (
          <span className="inline-flex items-center gap-1 font-mono text-stone-400 dark:text-zinc-500">
            <Eye className="size-3" />
            {viewsText}
          </span>
        )}
        {blockAction && (
          <button
            type="button"
            disabled={blockAction.disabled}
            onClick={(e) => {
              e.stopPropagation();
              blockAction.onBlock();
            }}
            title={t('reviews.blockArtistTooltip', { artist: blockAction.artist })}
            className="inline-flex items-center gap-1 text-rose-500/90 dark:text-rose-400 hover:text-rose-700 underline underline-offset-2 decoration-rose-300 opacity-0 group-hover/cand:opacity-100 focus:opacity-100 transition-opacity cursor-pointer disabled:opacity-50"
          >
            <Ban className="size-3 shrink-0" />
            {t('reviews.blockArtistButton')}
          </button>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-5">
      {/* Ultra-clean Borderless Top Strip (No yellow boxes, no stacked toolbars!) */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-baseline gap-6 flex-wrap">
          <h1 className="text-xl font-bold tracking-tight text-stone-900 dark:text-zinc-100">
            {t('common.reviewQueue')}
          </h1>
          <div role="tablist" className="flex items-baseline gap-5 flex-wrap">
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
                    'relative inline-flex items-baseline gap-1.5 text-[13px] pb-1.5 transition-colors cursor-pointer whitespace-nowrap',
                    active
                      ? 'font-semibold text-stone-900 dark:text-zinc-100'
                      : 'font-medium text-stone-400 dark:text-zinc-500 hover:text-stone-700 dark:hover:text-zinc-300',
                  )}
                >
                  <span>{tab.label}</span>
                  <span
                    className={cn(
                      'font-mono text-[11.5px] tabular-nums',
                      active
                        ? 'text-[#d85a2b] font-semibold'
                        : 'text-stone-400 dark:text-zinc-500',
                    )}
                  >
                    {tab.count}
                  </span>
                  {active && (
                    <span className="absolute left-0 right-0 bottom-0 h-[2px] rounded-full bg-[#d85a2b]" />
                  )}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          {/* Minimal bottom-line search */}
          <div className="relative w-44 sm:w-48">
            <Search className="size-3.5 text-stone-400 dark:text-zinc-500 absolute left-1 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder={t('reviews.searchTitleArtistOr')}
              className="w-full h-8 pl-6 pr-6 bg-transparent border-b border-stone-200 dark:border-zinc-800 focus:border-stone-900 dark:focus:border-zinc-300 focus:outline-none text-xs text-stone-800 dark:text-zinc-200 placeholder:text-stone-400 dark:placeholder:text-zinc-500 transition-colors"
            />
            {searchInput && (
              <button
                type="button"
                onClick={() => setSearchInput('')}
                className="absolute right-1 top-1/2 -translate-y-1/2 text-stone-400 hover:text-stone-700 cursor-pointer"
              >
                <X className="size-3" />
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => setFiltersOpen((v) => !v)}
            className={cn(
              'h-8 px-2.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer',
              filtersOpen || hasActiveFilters
                ? 'bg-stone-100 dark:bg-zinc-800 text-stone-900 dark:text-zinc-100'
                : 'text-stone-500 dark:text-zinc-400 hover:text-stone-900 dark:hover:text-zinc-200 hover:bg-stone-100/70 dark:hover:bg-zinc-800/60',
            )}
          >
            <SlidersHorizontal className="size-3.5" />
            <span>{t('reviews.bookFilterBtn')}</span>
            {hasActiveFilters && <span className="size-1.5 rounded-full bg-[#d85a2b]" />}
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
                'h-8 px-2.5 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap',
                batchMode || selectedInPage.length > 0
                  ? 'bg-stone-900 text-white dark:bg-zinc-100 dark:text-zinc-900'
                  : 'text-stone-500 dark:text-zinc-400 hover:text-stone-900 dark:hover:text-zinc-200 hover:bg-stone-100/70 dark:hover:bg-zinc-800/60',
              )}
            >
              {t('reviews.notepadBatchToggle')}
            </button>
          )}

          {totalUnresolved > 0 && (
            <Button
              variant="primary"
              size="xs"
              loading={triageLoading}
              disabled={triageApplying || clearing}
              onClick={handleTriagePreview}
            >
              {triageLoading ? t('reviews.triageScanning') : t('reviews.triageButton')}
            </Button>
          )}

          {totalUnresolved > 0 && (
            <button
              type="button"
              disabled={triageLoading || triageApplying || clearing}
              onClick={handleClearAll}
              title={ruleFilter ? t('reviews.clearRuleReMatch') : t('reviews.clearQueueReMatch')}
              className="size-8 rounded-lg text-stone-400 dark:text-zinc-500 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-stone-100 dark:hover:bg-zinc-800 inline-flex items-center justify-center transition-colors cursor-pointer disabled:opacity-40"
            >
              {clearing ? <Loader2 className="size-3.5 animate-spin" /> : <Trash2 className="size-3.5" />}
            </button>
          )}

          <button
            type="button"
            disabled={loadingList}
            onClick={() => void loadList()}
            title={t('common.refresh')}
            className="size-8 rounded-lg text-stone-400 dark:text-zinc-500 hover:text-stone-900 dark:hover:text-zinc-100 hover:bg-stone-100 dark:hover:bg-zinc-800 inline-flex items-center justify-center transition-colors cursor-pointer disabled:opacity-40"
          >
            <RefreshCw className={cn('size-3.5', loadingList && 'animate-spin')} />
          </button>
        </div>
      </div>

      {/* Collapsible Filter Strip (Pure White Card — Hidden by default for visual calm!) */}
      {filtersOpen && (
        <div className="rounded-xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-3.5 py-2.5 grid grid-cols-1 sm:grid-cols-3 gap-2.5 shadow-2xs">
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

      {/* Optional Batch Actions Ribbon (Pure white & neutral stone) */}
      {!isResolvedBucket && items.length > 0 && (batchMode || selectedInPage.length > 0) && (
        <div className="rounded-xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 shadow-2xs">
          <div className="flex items-center gap-3 flex-wrap text-xs">
            <label className="inline-flex items-center gap-2 font-medium text-stone-700 dark:text-zinc-300 cursor-pointer select-none">
              <input
                ref={selectAllCheckboxRef}
                type="checkbox"
                checked={allPageSelected}
                onChange={toggleSelectAllPage}
                disabled={batchBusyAction !== null}
                className="rounded border-stone-400 dark:border-zinc-600 accent-[#d85a2b] cursor-pointer"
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

      {/* Triage Dry-Run Panel (Pure white gallery styling) */}
      {triagePreview && (
        <div className="rounded-2xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-hidden shadow-xs">
          <div className="px-5 py-4 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1">
                <div className="flex items-center gap-2.5 flex-wrap">
                  <span className="text-sm font-semibold text-stone-900 dark:text-zinc-100">
                    {t('reviews.triagePreviewTitle', { scanned: triagePreview.scanned })}
                  </span>
                  <span className="font-mono text-[11px] text-stone-500 dark:text-zinc-400 border border-stone-200 dark:border-zinc-700 px-2 py-0.5 rounded">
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

            <div className="grid grid-cols-2 sm:grid-cols-4 border border-stone-200 dark:border-zinc-800 rounded-xl divide-y sm:divide-y-0 sm:divide-x divide-stone-200 dark:divide-zinc-800 overflow-hidden">
              {(
                [
                  {
                    key: 'AUTO_APPROVE' as const,
                    label: t('reviews.triageStatApprove'),
                    val: triagePreview.autoApproveCount,
                    color: 'text-[#26664c] dark:text-emerald-400',
                  },
                  {
                    key: 'AUTO_RESOLVE_DEGRADED' as const,
                    label: t('reviews.triageStatDegraded'),
                    val: triagePreview.autoResolveDegradedCount,
                    color: 'text-[#d85a2b]',
                  },
                  {
                    key: 'AUTO_ARCHIVE_UNMATCHED' as const,
                    label: t('reviews.triageStatArchive'),
                    val: triagePreview.autoArchiveUnmatchedCount,
                    color: 'text-amber-700 dark:text-amber-400',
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
                    <div className={cn('text-xl font-semibold font-mono tabular-nums mt-0.5', stat.color)}>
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
                  <div className="rounded-xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-950/60 overflow-hidden">
                    <div className="px-3.5 py-2 border-b border-stone-100 dark:border-zinc-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div className="flex items-center gap-3 flex-wrap text-xs">
                        {(
                          [
                            { key: 'ALL', label: t('reviews.triageFilterAll'), count: triagePreview.items.length },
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
                                ? 'font-semibold text-stone-900 dark:text-zinc-100 underline underline-offset-4 decoration-[#d85a2b]'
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
                                      ? 'text-[#26664c] dark:text-emerald-400'
                                      : row.decision === 'AUTO_RESOLVE_DEGRADED'
                                        ? 'text-[#d85a2b]'
                                        : row.decision === 'AUTO_ARCHIVE_UNMATCHED'
                                          ? 'text-amber-700 dark:text-amber-400'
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

      {/* MAIN STAGE: Loading / Empty / Pure-White Open Art-Book Spread */}
      {loadingList && !listData ? (
        <div className="py-20 flex items-center justify-center gap-2 text-xs text-stone-500 dark:text-zinc-400">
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
          const reasonMeta = reasonCfg
            ? { label: t(reasonCfg.key), tone: reasonCfg.tone }
            : { label: item.reason, tone: 'warning' as const };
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
            isTearingCurrent;
          const sheetOrderNum = String((page - 1) * pageSize + focusedIndex + 1).padStart(3, '0');
          const hasNextSheet = focusedIndex < reviewGroups.length - 1;
          const hasPrevSheet = focusedIndex > 0;

          return (
            <div className={cn('relative pt-1 pb-4 transition-opacity', loadingList && 'opacity-70')}>
              {/* Book Wrapper leaving room on right for protruding bookmark tabs */}
              <div className="relative pr-0 xl:pr-11">
                {/* Protruding Crisp White Bookmark Tabs on Right Edge of Book */}
                <div className="hidden xl:flex flex-col gap-2 absolute right-0 top-12 z-10">
                  {edgeTabIndices.map((idx) => {
                    const isCur = idx === focusedIndex;
                    const g = reviewGroups[idx]!;
                    return (
                      <button
                        key={g.key}
                        type="button"
                        onClick={() => turnBookTo(idx)}
                        title={`${g.sourceTrack.title} · ${g.sourceTrack.artists[0] ?? ''}`}
                        className={cn(
                          'font-mono text-[10.5px] font-semibold py-2 pl-3 pr-2.5 rounded-r-lg border border-l-0 transition-all cursor-pointer text-right shadow-xs',
                          isCur
                            ? 'w-12 bg-[#d85a2b] text-white border-[#d85a2b] shadow-sm'
                            : 'w-10 bg-white dark:bg-zinc-900 text-stone-500 dark:text-zinc-400 border-stone-200 dark:border-zinc-800 hover:w-11 hover:text-stone-900 dark:hover:text-zinc-100',
                        )}
                      >
                        {String(idx + 1).padStart(2, '0')}
                      </button>
                    );
                  })}

                  <button
                    type="button"
                    onClick={() => setCatalogOpen((v) => !v)}
                    className={cn(
                      'mt-2 w-11 py-2 pl-2.5 pr-2 rounded-r-lg border border-l-0 text-[10.5px] font-semibold transition-all cursor-pointer shadow-xs text-center',
                      catalogOpen
                        ? 'bg-stone-900 text-white border-stone-900 dark:bg-zinc-100 dark:text-zinc-900'
                        : 'bg-stone-800 text-stone-100 border-stone-800 hover:bg-stone-900 dark:bg-zinc-800 dark:text-zinc-200 dark:border-zinc-700',
                    )}
                  >
                    {t('reviews.bookCatalogTab')}
                  </button>
                </div>

                {/* Hardcover Charcoal Art-Book Frame */}
                <div className="relative z-20 rounded-2xl bg-gradient-to-br from-stone-800 via-stone-900 to-stone-950 dark:from-zinc-900 dark:via-zinc-950 dark:to-black p-2.5 sm:p-3.5 shadow-[0_24px_48px_-20px_rgba(28,25,23,0.28)] dark:shadow-[0_28px_56px_-18px_rgba(0,0,0,0.7)]">
                  {/* PURE WHITE Museum Art-Book Two-Page Paper Block — Fixed Physical Height + Unclipped 3D Page Stage */}
                  <div className="ts-book-stage relative rounded-lg bg-white dark:bg-zinc-900 shadow-[0_3px_0_#e7e5e4,0_6px_0_#d6d3d1] dark:shadow-[0_3px_0_#27272a,0_6px_0_#18181b] grid grid-cols-1 lg:grid-cols-[minmax(0,0.88fr)_minmax(0,1.12fr)] lg:h-[640px]">
                    {/* Bookmark Ribbon tucked cleanly INSIDE top spine seam (never poking above dark cover!) */}
                    <div
                      aria-hidden="true"
                      className="hidden lg:block pointer-events-none absolute top-0 left-[44%] -translate-x-1/2 w-3 h-9 z-30 shadow-xs"
                      style={{
                        background: 'linear-gradient(90deg, #b64218, #d85a2b 52%, #a83a13)',
                        clipPath: 'polygon(0 0, 100% 0, 100% 100%, 50% 78%, 0 100%)',
                      }}
                    />

                    {/* REAL 2-SIDED SOFT-FLEXING 3D BOOK LEAF (Unclipped across the spine onto left/right page!) */}
                    {flipNextOverlay && (
                      <div
                        key={flipNextOverlay.key}
                        aria-hidden="true"
                        className={cn(
                          'hidden lg:block pointer-events-none absolute left-[44%] right-0 top-0 bottom-0 z-40',
                          flipNextOverlay.dir === 'next'
                            ? 'animate-ts-book-turn-next'
                            : 'animate-ts-book-turn-prev',
                        )}
                      >
                        {/* Front face of turning right page */}
                        <div className="absolute inset-0 rounded-r-lg bg-white dark:bg-zinc-900 border-l border-stone-200/80 dark:border-zinc-800 px-8 py-7 overflow-hidden [backface-visibility:hidden] shadow-[-6px_6px_24px_rgba(28,25,23,0.14)]">
                          <div className="pb-3.5 border-b border-stone-900/15 dark:border-zinc-700 flex items-baseline justify-between">
                            <span className="text-[15px] font-bold text-stone-900 dark:text-zinc-100">
                              {t('reviews.bookPickTarget')}
                            </span>
                            <span className="text-xs text-stone-400 truncate max-w-[200px]">
                              {flipNextOverlay.targetName}
                            </span>
                          </div>
                          <div className="mt-2 divide-y divide-stone-100 dark:divide-zinc-800">
                            {flipNextOverlay.candidates.map((c, i) => (
                              <div key={i} className="py-3.5 flex items-center justify-between gap-4">
                                <div className="min-w-0">
                                  <div className="text-[14.5px] font-semibold text-stone-900 dark:text-zinc-100 truncate">
                                    {c.title}
                                  </div>
                                  <div className="text-xs text-stone-400 truncate mt-0.5">
                                    {c.artists} · {c.duration}
                                  </div>
                                </div>
                                <span className="font-mono text-xs font-semibold text-stone-400">
                                  {c.scorePct}%
                                </span>
                              </div>
                            ))}
                          </div>
                          {/* Curved paper-bend specular light & fold shadow */}
                          <div
                            className="absolute inset-0 animate-ts-book-fold-shadow"
                            style={{
                              background:
                                'linear-gradient(90deg, rgba(28,25,23,0.12) 0%, rgba(255,255,255,0.45) 38%, rgba(28,25,23,0.06) 72%, rgba(28,25,23,0.16) 100%)',
                            }}
                          />
                        </div>
                        {/* Reverse translucent paper back face landing smoothly onto the left page */}
                        <div
                          className="absolute inset-0 rounded-l-lg bg-stone-50 dark:bg-zinc-900 border-r border-stone-200 dark:border-zinc-800 [transform:rotateY(180deg)] [backface-visibility:hidden] shadow-[8px_6px_26px_rgba(28,25,23,0.15)]"
                          style={{
                            background:
                              'linear-gradient(270deg, #e7e5e4 0%, #f5f5f4 10%, #ffffff 55%, #fafaf9 100%)',
                          }}
                        />
                      </div>
                    )}

                    {/* ===================================================
                        LEFT PAGE: Gallery Album Print + Track Story
                       =================================================== */}
                    <div
                      key={`left-${group.key}-${revealNonce}`}
                      className="relative rounded-t-lg lg:rounded-tr-none lg:rounded-l-lg bg-white dark:bg-zinc-900 lg:bg-gradient-to-r lg:from-white lg:via-white lg:via-[91%] lg:to-stone-200/60 dark:lg:from-zinc-900 dark:lg:via-zinc-900 dark:lg:via-[91%] dark:lg:to-black/50 px-6 py-6 sm:px-8 sm:py-7 flex flex-col justify-between gap-4 border-b lg:border-b-0 border-stone-200 dark:border-zinc-800 overflow-hidden"
                    >
                      {/* Top Page Number & Rubber Stamp */}
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-[11px] text-stone-400 dark:text-zinc-500 tracking-wider">
                          P.{String(focusedIndex + 1).padStart(2, '0')} /{' '}
                          {String(reviewGroups.length).padStart(2, '0')} · NO.{sheetOrderNum}
                        </span>
                        <span
                          className={cn(
                            'border-[1.5px] rounded-[3px] px-2 py-0.5 font-mono text-[10.5px] font-bold tracking-[0.1em] -rotate-2 whitespace-nowrap',
                            isResolvedBucket
                              ? 'border-[#26664c] text-[#26664c] dark:border-emerald-400 dark:text-emerald-400'
                              : reasonMeta.tone === 'error'
                                ? 'border-rose-600 text-rose-600 dark:border-rose-400 dark:text-rose-400'
                                : 'border-[#c84d20] text-[#c84d20] dark:border-[#e8794d] dark:text-[#e8794d]',
                          )}
                        >
                          {isResolvedBucket ? t('reviews.bucket.resolved') : reasonMeta.label}
                        </span>
                      </div>

                      {/* Centerpiece: Neutral-Taped Gallery Album Print */}
                      <div className="flex flex-col items-center text-center my-auto">
                        <div className="relative mb-6">
                          {/* Neutral Frosted Translucent Tape (zero yellow!) */}
                          <div
                            aria-hidden="true"
                            className="absolute -top-2.5 left-1/2 -translate-x-1/2 rotate-2 w-16 h-5 bg-stone-200/75 dark:bg-zinc-700/70 backdrop-blur-[1px] border-x border-dashed border-stone-300/80 dark:border-zinc-600/80 z-20"
                          />
                          <div
                            onClick={() => {
                              if (item.sourceTrack.previewUrl) {
                                toggleAudioPreview(`src-${item.id}`, item.sourceTrack.previewUrl);
                              }
                            }}
                            className={cn(
                              'group/art relative size-48 sm:size-52 bg-white dark:bg-zinc-800 p-2.5 pb-6 border border-stone-200/90 dark:border-zinc-700 shadow-[0_14px_28px_-12px_rgba(28,25,23,0.18),0_2px_6px_rgba(28,25,23,0.06)] -rotate-1 transition-transform duration-300 hover:rotate-0',
                              item.sourceTrack.previewUrl && 'cursor-pointer',
                            )}
                          >
                            <div className="relative size-full overflow-hidden bg-stone-100 dark:bg-zinc-900">
                              {item.sourceTrack.coverUrl ? (
                                <img
                                  src={item.sourceTrack.coverUrl}
                                  alt={item.sourceTrack.title}
                                  referrerPolicy="no-referrer"
                                  className="size-full object-cover block"
                                />
                              ) : (
                                <div className="size-full bg-stone-900 text-stone-100 flex items-center justify-center font-semibold text-4xl">
                                  {getInitialChar(item.sourceTrack.title)}
                                </div>
                              )}
                              {item.sourceTrack.previewUrl && (
                                <div
                                  className={cn(
                                    'absolute inset-0 bg-black/35 flex items-center justify-center transition-opacity',
                                    playingAudioKey === `src-${item.id}`
                                      ? 'opacity-100'
                                      : 'opacity-0 group-hover/art:opacity-100',
                                  )}
                                >
                                  <span className="size-11 rounded-full bg-white/95 text-stone-900 flex items-center justify-center shadow-md">
                                    {playingAudioKey === `src-${item.id}` ? (
                                      <Pause className="size-4 text-[#d85a2b]" />
                                    ) : (
                                      <Play className="size-4 translate-x-[1px]" />
                                    )}
                                  </span>
                                </div>
                              )}
                            </div>
                            <div className="absolute bottom-1.5 inset-x-2.5 flex items-center justify-between font-mono text-[9.5px] text-stone-400 dark:text-zinc-500">
                              <span className="truncate max-w-[110px]">
                                {getPlatformLabel(item.sourceTrack.platform, isEn)}
                              </span>
                              <span>{formatDuration(item.sourceTrack.durationMs)}</span>
                            </div>
                          </div>
                        </div>

                        <h2 className="text-[22px] sm:text-2xl font-bold tracking-tight text-stone-900 dark:text-zinc-100 leading-snug break-words max-w-sm">
                          {item.sourceTrack.title}
                        </h2>
                        {item.sourceTrack.subtitle && (
                          <div className="text-xs text-amber-700 dark:text-amber-400 mt-1">
                            {item.sourceTrack.subtitle}
                          </div>
                        )}
                        <p className="text-[13.5px] text-stone-500 dark:text-zinc-400 mt-1.5 break-words max-w-sm">
                          {item.sourceTrack.artists.join(' / ')}
                          {item.sourceTrack.releaseDate
                            ? ` · ${item.sourceTrack.releaseDate.slice(0, 4)}`
                            : ''}
                        </p>

                        {/* Clean Neutral Platform Flow Pill */}
                        <div className="mt-3.5 inline-flex items-center gap-2 px-3 py-1 rounded-full bg-stone-100 dark:bg-zinc-800 text-xs text-stone-600 dark:text-zinc-300 flex-wrap justify-center">
                          <span className="inline-flex items-center gap-1">
                            <PlatformLogo platform={item.sourceTrack.platform} className="size-3.5" />
                            {getPlatformLabel(item.sourceTrack.platform, isEn)}
                          </span>
                          {targetPlatform && (
                            <>
                              <ArrowRight className="size-3 text-stone-400" />
                              <span className="inline-flex items-center gap-1 font-semibold text-stone-900 dark:text-zinc-100">
                                <PlatformLogo platform={targetPlatform} className="size-3.5" />
                                {getPlatformLabel(targetPlatform, isEn)}
                              </span>
                            </>
                          )}
                          <GalleryVersionTag version={item.sourceTrack.versionType} />
                        </div>

                        {/* Calm Neutral Margin Note (Why it paused) */}
                        {item.matchReason && (
                          <div className="mt-5 w-full text-left px-3.5 py-2.5 border-l-2 border-stone-300 dark:border-zinc-700 bg-stone-50/90 dark:bg-zinc-800/40 rounded-r-lg text-xs text-stone-600 dark:text-zinc-400 leading-relaxed">
                            <span className="font-semibold text-stone-800 dark:text-zinc-200 mr-1.5">
                              {t('reviews.bookWhyHere')}
                            </span>
                            {localizeMatchReason(item.matchReason, isEn)}
                          </div>
                        )}
                      </div>

                      {/* Left Page Bottom Actions + Prev Page Flip */}
                      <div className="pt-3.5 border-t border-dashed border-stone-200 dark:border-zinc-800 flex items-center justify-between gap-3 flex-wrap text-xs">
                        <div className="flex items-center gap-3.5 flex-wrap">
                          {!isResolvedBucket && (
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
                                className="font-medium text-stone-800 dark:text-zinc-200 underline underline-offset-4 decoration-stone-300 dark:decoration-zinc-600 hover:decoration-stone-900 cursor-pointer"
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
                                className="text-stone-500 dark:text-zinc-400 hover:text-rose-600 dark:hover:text-rose-400 transition-colors cursor-pointer disabled:opacity-40"
                              >
                                {isMerged
                                  ? t('reviews.ignoreAllTargets', { count: group.items.length })
                                  : t('reviews.bookIgnoreFlip')}
                              </button>
                            </>
                          )}
                          <TrackOpenLinks track={item.sourceTrack} />
                        </div>

                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setCatalogOpen((v) => !v)}
                            className="xl:hidden inline-flex items-center gap-1 text-stone-500 hover:text-stone-900 dark:hover:text-zinc-100 cursor-pointer"
                          >
                            <List className="size-3.5" />
                            <span>{t('reviews.bookCatalogTab')}</span>
                          </button>
                          <button
                            type="button"
                            disabled={!hasPrevSheet || isBusy}
                            onClick={() => turnBookTo(focusedIndex - 1)}
                            className="inline-flex items-center gap-0.5 font-mono text-stone-500 dark:text-zinc-400 hover:text-stone-900 dark:hover:text-zinc-100 disabled:opacity-30 cursor-pointer transition-colors"
                          >
                            <ChevronLeft className="size-3.5" />
                            <span>{t('reviews.bookPrevPage')}</span>
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* ===================================================
                        RIGHT PAGE: Pure-White Candidate Tasting Notes (Fixed Height + Silent Scroll)
                       =================================================== */}
                    <div className="relative rounded-b-lg lg:rounded-bl-none lg:rounded-r-lg bg-white dark:bg-zinc-900 overflow-hidden lg:h-full">
                      {/* Center Spine Gutter Shadow & Bookbinding Stitches */}
                      <div
                        aria-hidden="true"
                        className="hidden lg:block pointer-events-none absolute inset-y-0 left-0 w-7 bg-gradient-to-r from-stone-200/70 via-stone-100/20 to-transparent dark:from-black/55 dark:via-black/15 dark:to-transparent z-20"
                      />
                      <div
                        aria-hidden="true"
                        className="hidden lg:block pointer-events-none absolute left-0 top-16 bottom-16 w-[3px] z-20 opacity-35"
                        style={{
                          background:
                            'repeating-linear-gradient(180deg, rgba(28,25,23,0.45) 0 12px, transparent 12px 46px)',
                        }}
                      />

                      {/* Soft cast shadow on newly revealed right page while previous leaf swings over */}
                      {flipNextOverlay && (
                        <div
                          aria-hidden="true"
                          className="hidden lg:block pointer-events-none absolute inset-0 z-20 animate-ts-book-fold-shadow bg-gradient-to-r from-stone-900/12 via-stone-900/4 to-transparent dark:from-black/40"
                        />
                      )}

                      {/* Active Right Page Content */}
                      <div
                        key={`right-${group.key}-${revealNonce}`}
                        className={cn(
                          'relative z-10 h-full px-6 py-6 sm:px-9 sm:py-7 flex flex-col justify-between gap-3',
                          isTearingCurrent && tearAnim?.phase === 'tear'
                            ? 'animate-ts-book-tear-sideways pointer-events-none'
                            : '',
                        )}
                      >
                        {/* Rubber Stamp Overlay on Approve / Ignore */}
                        {isTearingCurrent && tearAnim && (
                          <div
                            aria-hidden="true"
                            className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center bg-white/35 dark:bg-black/25"
                          >
                            <div
                              className={cn(
                                'animate-ts-stamp-slam border-[2.5px] rounded px-5 py-2 font-mono text-base sm:text-lg font-extrabold tracking-[0.2em] uppercase bg-white/95 dark:bg-zinc-950/95 shadow-sm',
                                tearAnim.kind === 'approved'
                                  ? 'border-[#26664c] text-[#26664c] dark:border-emerald-400 dark:text-emerald-400'
                                  : 'border-stone-700 text-stone-700 dark:border-zinc-300 dark:text-zinc-200',
                              )}
                            >
                              {tearAnim.kind === 'approved'
                                ? t('reviews.notepadStampApproved')
                                : t('reviews.notepadStampIgnored')}
                            </div>
                          </div>
                        )}

                        <div className="flex-1 min-h-0 flex flex-col">
                          {/* Right Page Header + Merged Target Switcher */}
                          <div className="pb-3 border-b border-stone-200 dark:border-zinc-800 flex items-baseline justify-between gap-3 flex-wrap shrink-0">
                            <span className="text-[15px] font-bold tracking-tight text-stone-900 dark:text-zinc-100">
                              {t('reviews.bookPickTarget')}
                            </span>

                            {isMerged ? (
                              <div className="flex items-center gap-3.5 flex-wrap">
                                {group.items.map((subItem, subIdx) => {
                                  const subRule = ruleMap.get(subItem.ruleId);
                                  const subTargetPlatform =
                                    subItem.direction === 'REVERSE'
                                      ? subRule?.sourcePlatform
                                      : subRule?.targetPlatform;
                                  const subActive = subItem.id === item.id;
                                  const topPct =
                                    subItem.candidates.length > 0
                                      ? `${Math.round((subItem.candidates[0]?.score ?? 0) * 100)}%`
                                      : t('reviews.noCandidatesShort');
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
                                        'inline-flex items-center gap-1.5 text-xs pb-0.5 transition-colors cursor-pointer border-b-[1.5px]',
                                        subActive
                                          ? 'border-[#d85a2b] text-[#d85a2b] font-semibold'
                                          : 'border-transparent text-stone-400 dark:text-zinc-500 hover:text-stone-800 dark:hover:text-zinc-200',
                                      )}
                                    >
                                      {subTargetPlatform && (
                                        <PlatformLogo platform={subTargetPlatform} className="size-3.5 shrink-0" />
                                      )}
                                      <span className="truncate max-w-[130px]">
                                        {subRule?.name ?? subItem.ruleName}
                                        {group.items.filter((x) => x.ruleId === subItem.ruleId).length > 1
                                          ? ` #${subIdx + 1}`
                                          : ''}
                                      </span>
                                      <span className="font-mono text-[10.5px] tabular-nums">{topPct}</span>
                                    </button>
                                  );
                                })}
                              </div>
                            ) : (
                              <span className="text-xs text-stone-400 dark:text-zinc-500 truncate max-w-[240px]">
                                {item.ruleName}
                                {targetPlaylistName ? ` · ${targetPlaylistName}` : ''}
                              </span>
                            )}
                          </div>

                          {/* Resolved Target Banner (Resolved bucket only) */}
                          {item.selectedTargetTrack && isResolvedBucket && (
                            <div className="mt-4 py-3 px-4 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/25 border border-emerald-200/80 dark:border-emerald-900/60 flex items-center justify-between gap-3">
                              <div className="min-w-0">
                                <div className="text-[11px] font-medium text-[#26664c] dark:text-emerald-400">
                                  {t('reviews.resolvedTargetLabel')}
                                </div>
                                <div className="text-[13.5px] font-semibold text-stone-900 dark:text-zinc-100 truncate mt-0.5">
                                  {item.selectedTargetTrack.title} ·{' '}
                                  {item.selectedTargetTrack.artists.join(' / ')}
                                </div>
                              </div>
                              <TrackOpenLinks track={item.selectedTargetTrack} />
                            </div>
                          )}

                          {/* Spacious, Editorial Pure-White Candidate Tasting Notes (Scrolls silently inside fixed book height) */}
                          <div className="flex-1 min-h-0 overflow-y-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                          {item.candidates.length === 0 ? (
                            <div className="py-16 text-center space-y-2">
                              <div className="text-sm font-medium text-stone-600 dark:text-zinc-300">
                                {t('reviews.noAutomaticCandidatesFound')}
                              </div>
                              {!isResolvedBucket && !isSearchOpen && (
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
                                  className="text-xs font-semibold text-[#d85a2b] underline underline-offset-4 cursor-pointer"
                                >
                                  {t('reviews.searchTarget')}
                                </button>
                              )}
                            </div>
                          ) : (
                            <div className="mt-2 divide-y divide-stone-100/90 dark:divide-zinc-800/80">
                              {item.candidates.map((cand, idx) => {
                                const audioKey = `cand-${item.id}-${idx}`;
                                const embedKey = `embed-${item.id}-${idx}`;
                                const embedUrl = isVideoPlatform(cand.track.platform)
                                  ? getVideoEmbedUrl(cand.track)
                                  : null;
                                const isEmbedOpen = openEmbedKey === embedKey;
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
                                const isTopPick = idx === 0 && !isResolvedBucket && cand.score >= 0.72;
                                const scorePct = Math.round(cand.score * 100);
                                const localizedReason = cand.reason
                                  ? localizeMatchReason(cand.reason, isEn)
                                  : null;

                                return (
                                  <div
                                    key={`${cand.track.trackId}-${idx}`}
                                    className={cn(
                                      'group/cand py-3.5 transition-colors space-y-2',
                                      isTopPick
                                        ? 'px-3.5 rounded-xl bg-stone-50 dark:bg-zinc-800/50 border-b-0 my-1'
                                        : 'px-2 hover:bg-stone-50/70 dark:hover:bg-zinc-800/30 rounded-lg',
                                    )}
                                  >
                                    <div className="flex items-center justify-between gap-3">
                                      <div className="flex items-start gap-2.5 min-w-0 flex-1">
                                        <span
                                          className={cn(
                                            'font-mono text-[11.5px] w-5 shrink-0 mt-0.5 tabular-nums',
                                            isTopPick
                                              ? 'text-[#d85a2b] font-bold'
                                              : 'text-stone-300 dark:text-zinc-600',
                                          )}
                                        >
                                          {String(idx + 1).padStart(2, '0')}
                                        </span>

                                        <div className="min-w-0 flex-1 space-y-1">
                                          <div className="flex items-center gap-2 min-w-0">
                                            <span
                                              title={localizedReason ?? undefined}
                                              className="text-[14.5px] font-semibold text-stone-900 dark:text-zinc-100 leading-snug truncate"
                                            >
                                              {cand.track.title}
                                            </span>
                                            {isTopPick && (
                                              <span className="text-[11px] font-semibold text-[#d85a2b] shrink-0">
                                                {t('reviews.bookBestMatch')}
                                              </span>
                                            )}
                                            <GalleryVersionTag version={cand.versionType} />
                                          </div>

                                          {/* Single clean non-wrapping meta line (Duration never wraps to an orphan line!) */}
                                          <div className="flex items-center gap-1.5 min-w-0 text-xs text-stone-500 dark:text-zinc-400">
                                            <span className="truncate">
                                              {cand.track.artists.join(' / ')}
                                              {cand.track.album ? ` · ${cand.track.album}` : ''}
                                            </span>
                                            <span className="text-stone-300 dark:text-zinc-700 shrink-0">·</span>
                                            <span className="font-mono tabular-nums shrink-0 text-stone-400 dark:text-zinc-500">
                                              {formatDuration(cand.track.durationMs)}
                                            </span>
                                          </div>

                                          {renderLedgerDiffText(
                                            item.sourceTrack,
                                            cand,
                                            artistState,
                                            canBlockArtist
                                              ? {
                                                  artist: primaryArtist,
                                                  disabled: isBusy,
                                                  onBlock: () =>
                                                    void handleBlockCandidateArtist(item, idx),
                                                }
                                              : undefined,
                                          )}
                                        </div>
                                      </div>

                                      {/* Right Controls: Clean Score + Hover Utility Links + Quiet Action */}
                                      <div className="flex items-center gap-2 shrink-0">
                                        <div className="hidden sm:flex items-center gap-1 opacity-0 group-hover/cand:opacity-100 focus-within:opacity-100 transition-opacity">
                                          {cand.track.previewUrl && (
                                            <button
                                              type="button"
                                              onClick={() =>
                                                toggleAudioPreview(audioKey, cand.track.previewUrl!)
                                              }
                                              title={t('reviews.playPreview')}
                                              className="size-7 rounded-full border border-stone-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 inline-flex items-center justify-center text-stone-600 dark:text-zinc-300 hover:border-stone-900 cursor-pointer"
                                            >
                                              {playingAudioKey === audioKey ? (
                                                <Pause className="size-3 text-[#d85a2b]" />
                                              ) : (
                                                <Play className="size-3 translate-x-[0.5px]" />
                                              )}
                                            </button>
                                          )}
                                          {embedUrl && (
                                            <button
                                              type="button"
                                              onClick={() =>
                                                setOpenEmbedKey((prev) =>
                                                  prev === embedKey ? null : embedKey,
                                                )
                                              }
                                              title={t('reviews.previewVideo')}
                                              className={cn(
                                                'size-7 rounded-full border inline-flex items-center justify-center cursor-pointer transition-colors',
                                                isEmbedOpen
                                                  ? 'border-[#d85a2b] text-[#d85a2b]'
                                                  : 'border-stone-200 dark:border-zinc-700 text-stone-600 dark:text-zinc-300 hover:border-stone-900',
                                              )}
                                            >
                                              <Video className="size-3" />
                                            </button>
                                          )}
                                          <TrackOpenLinks track={cand.track} />
                                        </div>

                                        <span
                                          className={cn(
                                            'font-mono tabular-nums w-9 text-right',
                                            scorePct >= 85
                                              ? 'text-[13px] font-bold text-stone-900 dark:text-zinc-100'
                                              : 'text-xs font-medium text-stone-400 dark:text-zinc-500',
                                          )}
                                        >
                                          {scorePct}%
                                        </span>

                                        {!isResolvedBucket && (
                                          <button
                                            type="button"
                                            disabled={isBusy}
                                            onClick={() =>
                                              void handleSelectCandidate(group.key, item, idx)
                                            }
                                            className={cn(
                                              'h-7 px-3 rounded-lg text-xs font-medium transition-colors cursor-pointer disabled:opacity-45 whitespace-nowrap',
                                              isTopPick
                                                ? 'bg-stone-900 text-white hover:bg-[#d85a2b] dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-[#e86b3c] dark:hover:text-white font-semibold'
                                                : 'bg-stone-100 text-stone-700 hover:bg-stone-900 hover:text-white dark:bg-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-100 dark:hover:text-zinc-900',
                                            )}
                                          >
                                            {isTopPick
                                              ? t('reviews.bookStampPick')
                                              : t('reviews.bookPickThis')}
                                          </button>
                                        )}
                                      </div>
                                    </div>

                                    {isEmbedOpen && embedUrl && (
                                      <div className="rounded-lg overflow-hidden border border-stone-200 dark:border-zinc-800 bg-black aspect-video max-w-xl">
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

                          {/* Inline Manual Search on Right Page */}
                          {isSearchOpen && !isResolvedBucket && (
                            <div className="mt-4 pt-4 border-t border-dashed border-stone-200 dark:border-zinc-800 space-y-3">
                              <div className="text-xs font-medium text-stone-700 dark:text-zinc-300">
                                {t('reviews.searchTargetPlatformCatalog')}
                              </div>
                              <div className="flex items-center gap-2">
                                <Input
                                  size="sm"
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
                                />
                                <Button
                                  variant="primary"
                                  size="sm"
                                  loading={searching}
                                  onClick={() => void handleManualSearch(item)}
                                >
                                  {searching ? t('reviews.searching') : t('reviews.search')}
                                </Button>
                              </div>

                              {manualError && (
                                <div className="text-xs text-rose-600 dark:text-rose-400">
                                  {t('reviews.searchFailed')}
                                  {manualError}
                                </div>
                              )}

                              {!searching &&
                                !manualError &&
                                manualSearchedFor === item.id &&
                                manualResults.length === 0 && (
                                  <div className="py-3 text-center text-xs text-stone-500 dark:text-zinc-400 border border-dashed border-stone-200 dark:border-zinc-700 rounded-lg">
                                    {t('reviews.noMatchingTracksFound')}
                                  </div>
                                )}

                              {manualResults.length > 0 && (
                                <div className="divide-y divide-stone-100 dark:divide-zinc-800 max-h-52 overflow-y-auto border-t border-stone-200 dark:border-zinc-800">
                                  {manualResults.map((track) => (
                                    <div
                                      key={track.trackId}
                                      className="py-2.5 flex items-center justify-between gap-3"
                                    >
                                      <div className="min-w-0 flex-1">
                                        <div className="text-[13px] font-medium text-stone-900 dark:text-zinc-100 truncate">
                                          {track.title}
                                        </div>
                                        <div className="text-xs text-stone-500 dark:text-zinc-400 truncate">
                                          {track.artists.join(' / ')} ·{' '}
                                          {track.album ?? t('reviews.unknownAlbum')} ·{' '}
                                          <span className="font-mono">
                                            {formatDuration(track.durationMs)}
                                          </span>
                                        </div>
                                      </div>
                                      <div className="flex items-center gap-2 shrink-0">
                                        <TrackOpenLinks track={track} />
                                        <button
                                          type="button"
                                          disabled={isBusy}
                                          onClick={() => void handleManualPick(group.key, item, track)}
                                          className="h-7 px-2.5 rounded-md border border-stone-900 dark:border-zinc-300 text-xs font-semibold text-stone-900 dark:text-zinc-100 hover:bg-stone-900 hover:text-white dark:hover:bg-zinc-100 dark:hover:text-zinc-900 transition-colors cursor-pointer disabled:opacity-50"
                                        >
                                          {t('reviews.add')}
                                        </button>
                                      </div>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          )}
                          </div>
                        </div>

                        {/* Right Page Bottom Hint (leaves space for bottom-right curled corner!) */}
                        <div className="pt-2 shrink-0 flex items-center justify-between gap-3 text-[11.5px] text-stone-400 dark:text-zinc-500 pr-20">
                          <span>{t('reviews.bookCurlHint')}</span>
                          <span className="font-mono hidden sm:inline">
                            {t('reviews.bookShortcutShort')}
                          </span>
                        </div>

                        {/* REAL INTERACTIVE CURLED BOTTOM-RIGHT BOOK CORNER (Click to turn sideways!) */}
                        {hasNextSheet && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => turnBookTo(focusedIndex + 1)}
                            title={t('reviews.bookNextPage')}
                            aria-label={t('reviews.bookNextPage')}
                            className="group/curl absolute right-0 bottom-0 size-[76px] hover:size-[96px] transition-all duration-300 ease-out cursor-pointer focus:outline-none z-20 overflow-hidden disabled:opacity-40"
                          >
                            {/* Peek of next pure-white page underneath */}
                            <span
                              aria-hidden="true"
                              className="absolute inset-0 bg-gradient-to-br from-transparent via-transparent to-stone-100 dark:to-zinc-800"
                              style={{
                                background:
                                  'linear-gradient(135deg, transparent 50%, rgba(231,229,228,0.85) 50%, #f5f5f4 100%)',
                              }}
                            />
                            <span className="absolute right-2.5 bottom-2 font-mono text-[10px] font-semibold text-stone-500 group-hover/curl:text-[#d85a2b] transition-colors">
                              {t('reviews.bookNextPage')}
                            </span>
                            {/* Curled paper back-flap folding diagonally toward top-left */}
                            <span
                              aria-hidden="true"
                              className="absolute inset-0 rounded-tl-2xl transition-all duration-300"
                              style={{
                                background:
                                  'linear-gradient(315deg, transparent 49.4%, rgba(28,25,23,0.12) 49.6%, #f5f5f4 53%, #ffffff 70%, #e7e5e4 94%, #d6d3d1 100%)',
                                filter: 'drop-shadow(-4px -4px 7px rgba(28,25,23,0.14))',
                              }}
                            />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Collapsible Book Index & Pagination Drawer (Opens cleanly when clicking "目录" or "批量") */}
              {catalogOpen && (
                <div className="mt-4 rounded-2xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5 shadow-xs space-y-4">
                  <div className="flex items-center justify-between gap-3 border-b border-stone-100 dark:border-zinc-800 pb-3">
                    <div className="flex items-baseline gap-3">
                      <span className="text-sm font-bold text-stone-900 dark:text-zinc-100">
                        {t('reviews.notepadIndexTitle')}
                      </span>
                      <span className="font-mono text-xs text-stone-400 dark:text-zinc-500 tabular-nums">
                        {t('reviews.notepadIndexProgress', {
                          torn: sessionTorn.length,
                          remaining: reviewGroups.length,
                        })}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setCatalogOpen(false)}
                      className="text-stone-400 hover:text-stone-800 dark:hover:text-zinc-200 p-1 cursor-pointer"
                    >
                      <X className="size-4" />
                    </button>
                  </div>

                  {/* Compact multi-column index grid (Zero awkward scrollbars!) */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                    {!isResolvedBucket &&
                      sessionTorn.map((torn) => (
                        <div
                          key={torn.id}
                          className="px-3 py-2 rounded-xl bg-stone-50 dark:bg-zinc-800/40 flex items-center justify-between gap-2 opacity-60"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <HandwrittenCheck className="size-3.5 text-[#d85a2b] shrink-0" />
                            <span className="text-xs text-stone-500 truncate line-through decoration-[#d85a2b]">
                              {torn.title} · {torn.artists}
                            </span>
                          </div>
                          <span className="font-mono text-[10px] text-stone-400 shrink-0">
                            {t('reviews.notepadTornTag')}
                          </span>
                        </div>
                      ))}

                    {reviewGroups.map((g, gIdx) => {
                      const isCur = gIdx === focusedIndex;
                      const lead = g.items[0]!;
                      const topScore =
                        lead.candidates.length > 0
                          ? `${Math.round((lead.candidates[0]?.score ?? 0) * 100)}%`
                          : null;
                      const gSelectedCount = g.items.filter((it) => selectedSet.has(it.id)).length;
                      const gAllSelected = gSelectedCount === g.items.length;

                      return (
                        <div
                          key={g.key}
                          onClick={() => {
                            turnBookTo(gIdx);
                            if (!batchMode) setCatalogOpen(false);
                          }}
                          className={cn(
                            'px-3 py-2.5 rounded-xl flex items-center justify-between gap-2 cursor-pointer transition-colors border',
                            isCur
                              ? 'bg-stone-100/90 dark:bg-zinc-800 border-stone-300 dark:border-zinc-700'
                              : 'bg-white dark:bg-zinc-900 border-stone-100 dark:border-zinc-800 hover:bg-stone-50 dark:hover:bg-zinc-800/50',
                          )}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            {batchMode && !isResolvedBucket ? (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  toggleSelectGroup(gIdx, e.shiftKey);
                                }}
                                className={cn(
                                  'size-4 shrink-0 rounded border inline-flex items-center justify-center cursor-pointer',
                                  gAllSelected
                                    ? 'border-[#d85a2b] bg-[#d85a2b] text-white'
                                    : 'border-stone-300 dark:border-zinc-600 bg-white dark:bg-zinc-900',
                                )}
                              >
                                {gAllSelected && <Check className="size-3" />}
                              </button>
                            ) : (
                              <span
                                className={cn(
                                  'font-mono text-[11px] tabular-nums shrink-0',
                                  isCur ? 'text-[#d85a2b] font-bold' : 'text-stone-400',
                                )}
                              >
                                {String(gIdx + 1).padStart(2, '0')}
                              </span>
                            )}
                            <div className="min-w-0">
                              <div className="text-xs font-semibold text-stone-900 dark:text-zinc-100 truncate">
                                {g.sourceTrack.title}
                              </div>
                              <div className="text-[11px] text-stone-400 dark:text-zinc-500 truncate">
                                {g.sourceTrack.artists[0] ?? ''}
                                {topScore ? ` · ${topScore}` : ''}
                              </div>
                            </div>
                          </div>
                          {isCur && (
                            <span className="font-mono text-[10px] font-semibold text-[#d85a2b] shrink-0">
                              {t('reviews.notepadCurrentTag')}
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {totalPages > 1 && (
                    <div className="pt-3 border-t border-stone-100 dark:border-zinc-800 flex items-center justify-between gap-3 flex-wrap">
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
                                'min-w-[26px] h-7 px-1.5 rounded text-xs font-mono tabular-nums cursor-pointer transition-colors',
                                entry === page
                                  ? 'bg-stone-900 text-white dark:bg-zinc-100 dark:text-zinc-900 font-semibold'
                                  : 'text-stone-600 dark:text-zinc-400 hover:bg-stone-100 dark:hover:bg-zinc-800',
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
                          className="w-12 h-7 px-1.5 ml-1 rounded border border-stone-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-mono text-center text-stone-800 dark:text-zinc-200"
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
