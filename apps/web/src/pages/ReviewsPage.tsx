import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Ban,
  Check,
  ChevronLeft,
  ChevronRight,
  Eye,
  Loader2,
  Pause,
  Play,
  RefreshCw,
  Search,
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
  PageHeader,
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

interface FlipSnapshot {
  key: string;
  orderNum: string;
  ruleName: string;
  title: string;
  artists: string;
  album?: string;
  coverUrl?: string;
  reasonLabel: string;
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

function PaperVersionTag({ version }: { version?: TrackVersionType }) {
  const { t } = useI18n();
  const v = version ?? 'UNKNOWN';
  const isSpecial = v === 'LIVE' || v === 'REMIX' || v === 'ACOUSTIC';
  return (
    <span
      className={cn(
        'inline-flex items-center px-1.5 py-0.5 text-[10.5px] font-medium rounded-[4px] border whitespace-nowrap shrink-0 leading-none',
        isSpecial
          ? 'border-[#e4c89b] bg-[#fbf5e8] text-[#9a6318] dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-300'
          : 'border-[#dcd5c7] bg-[#f5f1e8] text-stone-600 dark:border-zinc-700 dark:bg-zinc-800/80 dark:text-zinc-300',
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

  // Stamp & Tear-off Animation + 3D Page Flip + Session Torn Ledger
  const [tearAnim, setTearAnim] = useState<TearAnimationState | null>(null);
  const [revealNonce, setRevealNonce] = useState(0);
  const [sessionTorn, setSessionTorn] = useState<TornLedgerEntry[]>([]);
  const [flipUpOverlay, setFlipUpOverlay] = useState<FlipSnapshot | null>(null);
  const [flipDownNonce, setFlipDownNonce] = useState(0);
  const [lastFlipDir, setLastFlipDir] = useState<'reveal' | 'up' | 'down'>('reveal');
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

  // In-sheet audio / video preview state
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playingAudioKey, setPlayingAudioKey] = useState<string | null>(null);
  const [openEmbedKey, setOpenEmbedKey] = useState<string | null>(null);

  // Active sheet index & active target tab per merged group
  const [focusedIndex, setFocusedIndex] = useState<number>(0);
  const [activeGroupItemId, setActiveGroupItemId] = useState<Record<string, string>>({});

  const ruleMap = useMemo(() => new Map(rules.map((r) => [r.id, r])), [rules]);

  // Debounce search query
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
    }, 250);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  // Reset on filter/bucket change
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
          ...prev.slice(0, 5),
        ]);
        await sleep(420);
        setTearAnim(null);
        setLastFlipDir('reveal');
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

  const flipToSheet = useCallback(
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
        const cfg =
          outgoingItem.reason in REASON_CONFIG
            ? REASON_CONFIG[outgoingItem.reason as KnownReason]
            : undefined;
        setLastFlipDir('up');
        setFlipUpOverlay({
          key: `${outgoingGroup.key}-${Date.now()}`,
          orderNum: String((page - 1) * pageSize + focusedIndex + 1).padStart(3, '0'),
          ruleName: outgoingItem.ruleName,
          title: outgoingItem.sourceTrack.title,
          artists: outgoingItem.sourceTrack.artists.join(' / '),
          album: outgoingItem.sourceTrack.album,
          coverUrl: outgoingItem.sourceTrack.coverUrl,
          reasonLabel: cfg ? t(cfg.key) : outgoingItem.reason,
        });
        flipTimerRef.current = window.setTimeout(() => {
          setFlipUpOverlay(null);
          flipTimerRef.current = null;
        }, 390);
      } else if (clamped < focusedIndex) {
        setFlipUpOverlay(null);
        setLastFlipDir('down');
        setFlipDownNonce((n) => n + 1);
      }

      setFocusedIndex(clamped);
      setOpenEmbedKey(null);
      setSearchOpenFor(null);
    },
    [reviewGroups, focusedIndex, activeGroupItemId, page, pageSize, t],
  );

  // Keyboard shortcuts for rapid sheet-by-sheet triage
  useEffect(() => {
    if (isResolvedBucket || reviewGroups.length === 0) return;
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
      if (key === 'j') {
        e.preventDefault();
        flipToSheet(focusedIndex + 1);
      } else if (key === 'k') {
        e.preventDefault();
        flipToSheet(focusedIndex - 1);
      } else if (key === 'a') {
        if (current.candidates.length > 0) {
          e.preventDefault();
          void handleSelectCandidate(group.key, current, 0);
        }
      } else if (key === '1' || key === '2' || key === '3') {
        const idx = Number(key) - 1;
        if (current.candidates[idx]) {
          e.preventDefault();
          void handleSelectCandidate(group.key, current, idx);
        }
      } else if (key === 'x') {
        e.preventDefault();
        void handleIgnore(group.key, current);
      } else if (key === 'b') {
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
    flipToSheet,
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

  const bucketTabs: Array<{
    id: ReviewBucket;
    label: string;
    count: number;
  }> = [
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
          <span className="text-[#b91c1c] dark:text-rose-400 font-medium">
            {t('reviews.diff.artistKnockoff')}
          </span>
        )}
        {artistState === 'diff' && (
          <span className="text-[#a16207] dark:text-amber-400 font-medium">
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
                ? 'text-stone-500 dark:text-zinc-400'
                : absDelta <= 35
                  ? 'text-[#a16207] dark:text-amber-400'
                  : 'text-[#b91c1c] dark:text-rose-400',
            )}
          >
            {deltaSec! === 0 ? '±0s' : deltaSec! > 0 ? `+${deltaSec}s` : `${deltaSec}s`}
          </span>
        )}
        {cand.track.isOfficialChannel && (
          <span className="text-stone-700 dark:text-zinc-300 font-medium">
            {t('reviews.diff.officialChannel')}
          </span>
        )}
        {viewsText && (
          <span className="inline-flex items-center gap-1 font-mono text-stone-500 dark:text-zinc-400">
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
            className="inline-flex items-center gap-1 text-[#b91c1c] dark:text-rose-400 underline underline-offset-2 decoration-[#b91c1c]/40 hover:decoration-[#b91c1c] cursor-pointer disabled:opacity-50"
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
      <PageHeader
        title={t('common.reviewQueue')}
        description={t('reviews.resolveCrossRegionTranslations')}
        actions={
          <div className="flex items-center gap-2 flex-wrap">
            {totalUnresolved > 0 ? (
              <>
                <Button
                  variant="primary"
                  size="sm"
                  loading={triageLoading}
                  disabled={triageApplying || clearing}
                  onClick={handleTriagePreview}
                >
                  {triageLoading ? t('reviews.triageScanning') : t('reviews.triageButton')}
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  loading={clearing}
                  disabled={triageLoading || triageApplying}
                  onClick={handleClearAll}
                >
                  {!clearing && <Trash2 className="size-3.5 text-stone-500 dark:text-zinc-400" />}
                  {clearing
                    ? t('reviews.clearing')
                    : ruleFilter
                      ? t('reviews.clearRuleReMatch')
                      : t('reviews.clearQueueReMatch')}
                </Button>
              </>
            ) : (
              <span className="text-xs font-mono text-[#26664c] dark:text-emerald-400 border border-[#26664c]/30 dark:border-emerald-500/30 px-2.5 py-1 rounded">
                {t('reviews.queueClear')}
              </span>
            )}
          </div>
        }
      />

      {/* Tier 1: Bucket Tabs + Quick Utility Actions (Zero overflow/scrollbar!) */}
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div
          role="tablist"
          className="inline-flex items-center gap-1 rounded-xl bg-[#efebe2] dark:bg-zinc-900 border border-[#e3ddd2] dark:border-zinc-800 p-1 flex-wrap"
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
                  'inline-flex items-center gap-2 rounded-lg px-3.5 py-1.5 text-[12.5px] transition-all cursor-pointer whitespace-nowrap',
                  active
                    ? 'bg-white dark:bg-zinc-800 text-stone-900 dark:text-zinc-100 font-semibold shadow-2xs'
                    : 'text-stone-600 dark:text-zinc-400 font-medium hover:text-stone-900 dark:hover:text-zinc-200',
                )}
              >
                <span>{tab.label}</span>
                <span
                  className={cn(
                    'font-mono text-[11px] tabular-nums px-1.5 py-0.5 rounded-md leading-none',
                    active
                      ? 'bg-[#d85a2b]/12 text-[#c84d20] dark:bg-[#e86b3c]/20 dark:text-[#f09a75] font-semibold'
                      : 'bg-stone-200/70 dark:bg-zinc-800 text-stone-500 dark:text-zinc-400',
                  )}
                >
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2">
          {!isResolvedBucket && items.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setBatchMode((prev) => {
                  if (prev) setSelectedIds([]);
                  return !prev;
                });
              }}
              className={cn(
                'h-8 px-3 rounded-lg border text-xs font-medium transition-colors cursor-pointer whitespace-nowrap',
                batchMode || selectedInPage.length > 0
                  ? 'bg-stone-900 text-white border-stone-900 dark:bg-zinc-100 dark:text-zinc-900 dark:border-zinc-100'
                  : 'bg-white dark:bg-zinc-900 text-stone-600 dark:text-zinc-300 border-[#e2dcd0] dark:border-zinc-700 hover:border-stone-400',
              )}
            >
              {t('reviews.notepadBatchToggle')}
            </button>
          )}
          <button
            type="button"
            disabled={loadingList}
            onClick={() => void loadList()}
            title={t('common.refresh')}
            className="h-8 px-2.5 rounded-lg border border-[#e2dcd0] dark:border-zinc-700 bg-white dark:bg-zinc-900 text-stone-600 dark:text-zinc-300 hover:text-stone-900 dark:hover:text-zinc-100 transition-colors cursor-pointer disabled:opacity-50 inline-flex items-center gap-1.5 text-xs"
          >
            <RefreshCw className={cn('size-3.5', loadingList && 'animate-spin')} />
            <span className="hidden sm:inline">{t('common.refresh')}</span>
          </button>
        </div>
      </div>

      {/* Tier 2: Balanced Single-Row Filter Strip */}
      <div className="rounded-xl border border-[#e4ded2] dark:border-zinc-800 bg-white dark:bg-zinc-900/90 p-2.5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-[1fr_0.9fr_0.9fr_1.5fr] gap-2.5">
        <Select
          size="sm"
          value={ruleFilter}
          onChange={(e) => setRuleFilter(e.target.value)}
        >
          <option value="">{t('reviews.allSyncRulesShort')}</option>
          {rules.map((r) => (
            <option key={r.id} value={r.id}>
              {r.name}
            </option>
          ))}
        </Select>
        <Select
          size="sm"
          value={reasonFilter}
          onChange={(e) => setReasonFilter(e.target.value)}
        >
          <option value="">{t('reviews.allReasons')}</option>
          <option value="LOW_CONFIDENCE">{t(REASON_CONFIG.LOW_CONFIDENCE.key)}</option>
          <option value="VERSION_DEGRADED">{t(REASON_CONFIG.VERSION_DEGRADED.key)}</option>
          <option value="STRICT_MISMATCH">{t(REASON_CONFIG.STRICT_MISMATCH.key)}</option>
          <option value="NOT_FOUND">{t(REASON_CONFIG.NOT_FOUND.key)}</option>
        </Select>
        <Select
          size="sm"
          value={sort}
          onChange={(e) => setSort(e.target.value as ReviewSort)}
        >
          <option value="score_desc">{t('reviews.sort.scoreDesc')}</option>
          <option value="score_asc">{t('reviews.sort.scoreAsc')}</option>
          <option value="newest">{t('reviews.sort.createdDesc')}</option>
          <option value="oldest">{t('reviews.sort.createdAsc')}</option>
        </Select>
        <div className="relative">
          <Search className="size-3.5 text-stone-400 dark:text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <Input
            size="sm"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder={t('reviews.searchTitleArtistOr')}
            className="pl-8"
          />
        </div>
      </div>

      {/* Optional Batch Actions Ribbon (Only visible when batchMode or selection active) */}
      {!isResolvedBucket && items.length > 0 && (batchMode || selectedInPage.length > 0) && (
        <div className="rounded-xl border border-[#e2dcd0] dark:border-zinc-800 bg-[#faf8f4] dark:bg-zinc-900/80 px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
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
                className="text-stone-400 dark:text-zinc-500 hover:text-stone-800 dark:hover:text-zinc-200 cursor-pointer"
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

      {/* Triage Dry-Run Ledger Panel (Clean warm editorial, zero AI stars) */}
      {triagePreview && (
        <div className="rounded-xl border border-[#dfd8ca] dark:border-zinc-800 bg-[#fffdf8] dark:bg-zinc-900 overflow-hidden shadow-2xs">
          <div className="px-5 py-4 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1">
                <div className="flex items-center gap-2.5 flex-wrap">
                  <span className="text-sm font-semibold text-stone-900 dark:text-zinc-100">
                    {t('reviews.triagePreviewTitle', { scanned: triagePreview.scanned })}
                  </span>
                  <span className="font-mono text-[11px] text-stone-500 dark:text-zinc-400 border border-[#e2dcd0] dark:border-zinc-700 px-2 py-0.5 rounded">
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

            <div className="grid grid-cols-2 sm:grid-cols-4 border border-[#e5dfd3] dark:border-zinc-800 rounded-lg divide-y sm:divide-y-0 sm:divide-x divide-[#e5dfd3] dark:divide-zinc-800 overflow-hidden bg-white dark:bg-zinc-950/40">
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
                    color: 'text-[#c2842a]',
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
                        ? 'bg-[#faf6ee] dark:bg-zinc-800/80'
                        : 'hover:bg-[#faf8f4] dark:hover:bg-zinc-900/60',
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
                  <div className="rounded-lg border border-[#e5dfd3] dark:border-zinc-800 bg-white dark:bg-zinc-950/60 overflow-hidden">
                    <div className="px-3.5 py-2 border-b border-[#ece7dc] dark:border-zinc-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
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
                      <div className="divide-y divide-dotted divide-[#e5dfd3] dark:divide-zinc-800 max-h-80 overflow-y-auto">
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
                                          ? 'text-[#c2842a]'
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
                      <div className="px-3.5 py-2 border-t border-[#ece7dc] dark:border-zinc-800 flex items-center justify-between gap-2 text-xs text-stone-500 dark:text-zinc-400">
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

            <div className="flex items-center justify-end gap-2 pt-1 border-t border-dashed border-[#e2dcd0] dark:border-zinc-800">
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

      {/* Main Content: Loading / Empty / Physical Tear-Off Notepad + Flat Ledger */}
      {loadingList && !listData ? (
        <div className="py-16 flex items-center justify-center gap-2 text-xs text-stone-500 dark:text-zinc-400">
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
          const remainingCount = isResolvedBucket ? total : Math.max(reviewGroups.length, total);

          return (
            <div
              className={cn(
                'grid grid-cols-1 lg:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)] gap-5 items-stretch transition-opacity',
                loadingList && 'opacity-70',
              )}
            >
              {/* LEFT: Warm Linen Desk Surface & Brass-Rivet Cotton-Paper Notepad */}
              <div className="rounded-2xl bg-[#f1ece2] dark:bg-zinc-900/75 border border-[#e3ddd1] dark:border-zinc-800 px-4 py-5 sm:px-6 sm:py-6 shadow-[inset_0_1px_8px_rgba(28,25,23,0.04)] overflow-x-clip flex flex-col justify-between">
                {/* Desk meta caption + tactile sheet flip buttons */}
                <div className="mb-3.5 flex items-center justify-between gap-3 flex-wrap text-[11.5px] text-stone-500 dark:text-zinc-400">
                  <div className="flex items-center gap-2.5">
                    <span className="font-mono tabular-nums text-stone-700 dark:text-zinc-300 font-medium">
                      {t('reviews.notepadPageCounter', {
                        current: String(focusedIndex + 1).padStart(2, '0'),
                        total: String(reviewGroups.length).padStart(2, '0'),
                      })}
                    </span>
                    {reviewGroups.length > 1 && (
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          disabled={focusedIndex <= 0 || isBusy}
                          onClick={() => flipToSheet(focusedIndex - 1)}
                          title={t('common.prevPage')}
                          className="size-6 rounded border border-[#d8d1c4] dark:border-zinc-700 bg-[#fffdf8] dark:bg-zinc-900 inline-flex items-center justify-center text-stone-600 dark:text-zinc-300 hover:border-stone-900 dark:hover:border-zinc-300 disabled:opacity-35 cursor-pointer transition-colors"
                        >
                          <ChevronLeft className="size-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={focusedIndex >= reviewGroups.length - 1 || isBusy}
                          onClick={() => flipToSheet(focusedIndex + 1)}
                          title={t('common.nextPage')}
                          className="size-6 rounded border border-[#d8d1c4] dark:border-zinc-700 bg-[#fffdf8] dark:bg-zinc-900 inline-flex items-center justify-center text-stone-600 dark:text-zinc-300 hover:border-stone-900 dark:hover:border-zinc-300 disabled:opacity-35 cursor-pointer transition-colors"
                        >
                          <ChevronRight className="size-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                  <span>{t('reviews.notepadTearHint')}</span>
                </div>

                {/* Physical Stacked Paper Pad */}
                <div className="relative pb-3.5 flex-1">
                  {/* Dynamic stacked sheets underneath reflecting remaining queue thickness */}
                  {reviewGroups.length > 2 && (
                    <div
                      aria-hidden="true"
                      className="absolute left-2.5 right-2.5 top-5 -bottom-0 rounded-b border border-[#d6cec0] dark:border-zinc-700/80 bg-[#efeae0] dark:bg-zinc-900"
                    />
                  )}
                  {reviewGroups.length > 1 && (
                    <div
                      aria-hidden="true"
                      className="absolute left-1.5 right-1.5 top-3 bottom-1.5 rounded-b border border-[#dbd4c6] dark:border-zinc-700 bg-[#f6f2e9] dark:bg-zinc-900/95 shadow-sm"
                    />
                  )}

                  {/* Top Matte-Charcoal Binding Spine with Brass Rivets */}
                  <div className="relative z-20 h-8 rounded-t-md bg-gradient-to-b from-[#2c2825] to-[#1c1917] dark:from-zinc-800 dark:to-zinc-900 px-5 flex items-center justify-between shadow-[0_3px_8px_rgba(28,25,23,0.22)]">
                    <span
                      aria-hidden="true"
                      className="size-2.5 rounded-full shadow-[0_1px_2px_rgba(0,0,0,0.65)]"
                      style={{
                        background:
                          'radial-gradient(circle at 35% 35%, #f3d79b, #b68232 72%, #785016)',
                      }}
                    />
                    <span className="font-mono text-[10.5px] font-semibold tracking-[0.18em] text-[#cbc4b6] dark:text-zinc-300 uppercase truncate px-2">
                      {isResolvedBucket
                        ? t('reviews.notepadSpineDone')
                        : t('reviews.notepadSpine', { count: remainingCount })}
                    </span>
                    <span
                      aria-hidden="true"
                      className="size-2.5 rounded-full shadow-[0_1px_2px_rgba(0,0,0,0.65)]"
                      style={{
                        background:
                          'radial-gradient(circle at 35% 35%, #f3d79b, #b68232 72%, #785016)',
                      }}
                    />
                  </div>

                  {/* 3D Top-Bound Outgoing Page Flip Overlay (Hinges upward from brass spine!) */}
                  {flipUpOverlay && (
                    <div
                      key={flipUpOverlay.key}
                      aria-hidden="true"
                      className="pointer-events-none absolute left-0 right-0 top-8 bottom-3.5 z-30 bg-[#fffdf8] dark:bg-[#191816] border-x border-b border-[#dcd5c7] dark:border-zinc-800 rounded-b-[3px] animate-ts-notepad-flip-up overflow-hidden"
                    >
                      <div className="px-6 py-2 border-b-[1.5px] border-dashed border-[#d3cab9] dark:border-zinc-700/90 flex items-center justify-between gap-2 font-mono text-[10px] tracking-[0.08em] text-stone-400 dark:text-zinc-500">
                        <span>{t('reviews.notepadTearLine', { num: flipUpOverlay.orderNum })}</span>
                        <span className="truncate max-w-[60%] text-right">{flipUpOverlay.ruleName}</span>
                      </div>
                      <div className="px-6 sm:px-7 py-5 flex items-start justify-between gap-4 border-b-[1.5px] border-stone-900/20 dark:border-zinc-700">
                        <div className="flex items-start gap-4 min-w-0">
                          <div className="size-[62px] shrink-0 p-[3px] bg-white dark:bg-zinc-900 border border-[#d8d1c4] dark:border-zinc-700">
                            {flipUpOverlay.coverUrl ? (
                              <img
                                src={flipUpOverlay.coverUrl}
                                alt=""
                                referrerPolicy="no-referrer"
                                className="size-full object-cover block"
                              />
                            ) : (
                              <div className="size-full bg-[#2c2724] text-[#f5efe6] flex items-center justify-center font-semibold text-lg">
                                {getInitialChar(flipUpOverlay.title)}
                              </div>
                            )}
                          </div>
                          <div className="min-w-0 space-y-1">
                            <div className="text-[19px] font-bold text-stone-900 dark:text-zinc-100 truncate">
                              {flipUpOverlay.title}
                            </div>
                            <div className="text-xs text-stone-500 dark:text-zinc-400 truncate">
                              {flipUpOverlay.artists}
                              {flipUpOverlay.album ? ` · ${flipUpOverlay.album}` : ''}
                            </div>
                          </div>
                        </div>
                        <div className="shrink-0 border-[1.5px] border-[#b84a20] text-[#b84a20] rounded-[3px] px-2.5 py-1 font-mono text-[11px] font-bold tracking-[0.1em] -rotate-2 opacity-80">
                          {flipUpOverlay.reasonLabel}
                        </div>
                      </div>
                      {/* Subtle lifting curl shadow across bottom of flipping paper */}
                      <div className="absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-stone-900/12 to-transparent dark:from-black/35" />
                    </div>
                  )}

                  {/* Active Cotton-Paper Sheet (animates tear-off or 3D flip-down!) */}
                  <div
                    key={`${group.key}-${revealNonce}-${flipDownNonce}`}
                    className={cn(
                      'relative z-10 bg-[#fffdf8] dark:bg-[#191816] border-x border-b border-[#dcd5c7] dark:border-zinc-800 rounded-b-[3px] shadow-[0_16px_30px_-14px_rgba(28,25,23,0.22)] dark:shadow-[0_18px_34px_-14px_rgba(0,0,0,0.55)]',
                      isTearingCurrent && tearAnim?.phase === 'tear'
                        ? 'animate-ts-page-tear-off pointer-events-none'
                        : lastFlipDir === 'down'
                          ? 'animate-ts-notepad-flip-down'
                          : lastFlipDir === 'reveal'
                            ? 'animate-ts-sheet-reveal'
                            : '',
                    )}
                  >
                    {/* Sawtooth Torn Top Edge revealed during tear-off phase */}
                    {isTearingCurrent && tearAnim?.phase === 'tear' && (
                      <div
                        aria-hidden="true"
                        className="absolute -top-2 inset-x-0 h-2 bg-[#fffdf8] dark:bg-[#191816]"
                        style={{
                          clipPath:
                            'polygon(0% 100%, 2.5% 0%, 5% 100%, 7.5% 0%, 10% 100%, 12.5% 0%, 15% 100%, 17.5% 0%, 20% 100%, 22.5% 0%, 25% 100%, 27.5% 0%, 30% 100%, 32.5% 0%, 35% 100%, 37.5% 0%, 40% 100%, 42.5% 0%, 45% 100%, 47.5% 0%, 50% 100%, 52.5% 0%, 55% 100%, 57.5% 0%, 60% 100%, 62.5% 0%, 65% 100%, 67.5% 0%, 70% 100%, 72.5% 0%, 75% 100%, 77.5% 0%, 80% 100%, 82.5% 0%, 85% 100%, 87.5% 0%, 90% 100%, 92.5% 0%, 95% 100%, 97.5% 0%, 100% 100%)',
                        }}
                      />
                    )}
                    {/* Slammed Rubber Stamp Overlay on Complete/Ignore */}
                    {isTearingCurrent && tearAnim && (
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center bg-[#fffdf8]/25 dark:bg-black/20"
                      >
                        <div
                          className={cn(
                            'animate-ts-stamp-slam border-[2.5px] rounded px-5 py-2 font-mono text-base sm:text-lg font-extrabold tracking-[0.2em] uppercase bg-[#fffdf8]/90 dark:bg-zinc-950/90 shadow-sm',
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

                    {/* Top Perforation Tear Line */}
                    <div className="px-6 py-2 border-b-[1.5px] border-dashed border-[#d3cab9] dark:border-zinc-700/90 flex items-center justify-between gap-2 font-mono text-[10px] tracking-[0.08em] text-stone-400 dark:text-zinc-500">
                      <span>{t('reviews.notepadTearLine', { num: sheetOrderNum })}</span>
                      <span className="truncate max-w-[60%] text-right">
                        {item.ruleName}
                        {targetPlaylistName ? ` · ${targetPlaylistName}` : ''}
                      </span>
                    </div>

                    {/* Multi-Target Flat Paper Tab Strip (if same song has 2+ rules) */}
                    {isMerged && (
                      <div className="px-6 pt-2.5 flex items-center gap-4 flex-wrap border-b border-[#ece6da] dark:border-zinc-800">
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
                                'inline-flex items-center gap-1.5 pb-2 text-xs transition-colors cursor-pointer border-b-2 -mb-px',
                                subActive
                                  ? 'border-[#d85a2b] text-stone-900 dark:text-zinc-100 font-semibold'
                                  : 'border-transparent text-stone-500 dark:text-zinc-400 hover:text-stone-800 dark:hover:text-zinc-200',
                              )}
                            >
                              {subTargetPlatform && (
                                <PlatformLogo platform={subTargetPlatform} className="size-3.5 shrink-0" />
                              )}
                              <span className="truncate max-w-[160px]">
                                {subRule?.name ?? subItem.ruleName}
                                {group.items.filter((x) => x.ruleId === subItem.ruleId).length > 1
                                  ? ` #${subIdx + 1}`
                                  : ''}
                              </span>
                              <span className="font-mono text-[10.5px] text-stone-400 dark:text-zinc-500 tabular-nums">
                                {topPct}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {/* Main Cotton Paper Body */}
                    <div className="px-6 sm:px-7 py-5 sm:py-6">
                      {/* Source Track Block printed directly on paper + Ink Rubber Stamp */}
                      <div className="pb-5 border-b-[1.5px] border-stone-900 dark:border-zinc-200 flex items-start justify-between gap-4">
                        <div className="flex items-start gap-4 min-w-0 flex-1">
                          {/* Printed Square Cover Photo */}
                          <div className="size-[62px] shrink-0 p-[3px] bg-white dark:bg-zinc-900 border border-[#d8d1c4] dark:border-zinc-700 shadow-[0_3px_8px_rgba(28,25,23,0.10)]">
                            {item.sourceTrack.coverUrl ? (
                              <img
                                src={item.sourceTrack.coverUrl}
                                alt={item.sourceTrack.title}
                                referrerPolicy="no-referrer"
                                className="size-full object-cover block"
                              />
                            ) : (
                              <div className="size-full bg-[#2c2724] text-[#f5efe6] flex items-center justify-center font-semibold text-lg">
                                {getInitialChar(item.sourceTrack.title)}
                              </div>
                            )}
                          </div>

                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex items-center gap-2 flex-wrap text-[11px] text-stone-500 dark:text-zinc-400">
                              <span>{t('reviews.notepadSourcePrefix')}</span>
                              <span>·</span>
                              <span className="inline-flex items-center gap-1 text-stone-700 dark:text-zinc-300 font-medium">
                                <PlatformLogo platform={item.sourceTrack.platform} className="size-3.5" />
                                {getPlatformLabel(item.sourceTrack.platform, isEn)}
                              </span>
                              {targetPlatform && (
                                <>
                                  <ArrowRight className="size-3 text-stone-400" />
                                  <span className="inline-flex items-center gap-1 text-stone-700 dark:text-zinc-300 font-medium">
                                    <PlatformLogo platform={targetPlatform} className="size-3.5" />
                                    {getPlatformLabel(targetPlatform, isEn)}
                                  </span>
                                </>
                              )}
                            </div>

                            <h3 className="text-[19px] sm:text-[20px] font-bold tracking-tight text-stone-900 dark:text-zinc-100 leading-snug break-words">
                              {item.sourceTrack.title}
                            </h3>
                            {item.sourceTrack.subtitle && (
                              <div className="text-xs text-[#a16207] dark:text-amber-400">
                                {item.sourceTrack.subtitle}
                              </div>
                            )}

                            <div className="flex items-center gap-x-2 gap-y-1 flex-wrap text-[12.5px] text-stone-600 dark:text-zinc-400">
                              <span>{item.sourceTrack.artists.join(' / ')}</span>
                              {item.sourceTrack.album && (
                                <>
                                  <span className="text-stone-300 dark:text-zinc-700">·</span>
                                  <span className="truncate max-w-[220px]">{item.sourceTrack.album}</span>
                                </>
                              )}
                              <span className="text-stone-300 dark:text-zinc-700">·</span>
                              <span className="font-mono tabular-nums">
                                {formatDuration(item.sourceTrack.durationMs)}
                              </span>
                              <PaperVersionTag version={item.sourceTrack.versionType} />
                              {item.sourceTrack.releaseDate && (
                                <span className="font-mono text-[11.5px] text-stone-400 dark:text-zinc-500">
                                  {item.sourceTrack.releaseDate.slice(0, 4)}
                                </span>
                              )}
                              {item.sourceTrack.previewUrl && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    toggleAudioPreview(`src-${item.id}`, item.sourceTrack.previewUrl!)
                                  }
                                  title={t('reviews.playPreview')}
                                  className="inline-flex items-center justify-center size-6 rounded-full border border-[#d5cdc0] dark:border-zinc-700 bg-white dark:bg-zinc-900 text-stone-600 dark:text-zinc-300 hover:border-stone-900 dark:hover:border-zinc-300 cursor-pointer"
                                >
                                  {playingAudioKey === `src-${item.id}` ? (
                                    <Pause className="size-3 text-[#d85a2b]" />
                                  ) : (
                                    <Play className="size-3 translate-x-[0.5px]" />
                                  )}
                                </button>
                              )}
                              <TrackOpenLinks track={item.sourceTrack} />
                            </div>
                          </div>
                        </div>

                        {/* Authentic Tilted Ink Rubber Stamp */}
                        <div
                          className={cn(
                            'shrink-0 border-[1.5px] rounded-[3px] px-2.5 py-1 font-mono text-[11px] font-bold tracking-[0.1em] -rotate-2 opacity-90 whitespace-nowrap mt-1',
                            isResolvedBucket
                              ? 'border-[#26664c] text-[#26664c] dark:border-emerald-400 dark:text-emerald-400'
                              : reasonMeta.tone === 'error'
                                ? 'border-[#b91c1c] text-[#b91c1c] dark:border-rose-400 dark:text-rose-400'
                                : 'border-[#b84a20] text-[#b84a20] dark:border-[#e8794d] dark:text-[#e8794d]',
                          )}
                        >
                          {isResolvedBucket ? t('reviews.bucket.resolved') : reasonMeta.label}
                        </div>
                      </div>

                      {/* Subtle Match Reason Note (Flat printed annotation, no colored box) */}
                      {item.matchReason && (
                        <div className="py-2.5 border-b border-[#ece6da] dark:border-zinc-800/90 text-xs text-stone-600 dark:text-zinc-400 leading-relaxed">
                          <span className="font-mono text-[11px] text-stone-400 dark:text-zinc-500 mr-1.5">
                            {t('reviews.matchNote')}
                          </span>
                          {localizeMatchReason(item.matchReason, isEn)}
                        </div>
                      )}

                      {/* Resolved Target Summary (Resolved bucket only) */}
                      {item.selectedTargetTrack && isResolvedBucket && (
                        <div className="mt-3 py-3 px-3.5 border-l-2 border-[#26664c] bg-[#26664c]/[0.05] dark:bg-emerald-950/20 flex items-center justify-between gap-3">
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

                      {/* Ruled Ledger Column Header */}
                      <div className="pt-3.5 pb-2 border-b border-[#e5dfd3] dark:border-zinc-800 flex items-center justify-between gap-2 text-[11px] text-stone-400 dark:text-zinc-500">
                        <span>
                          {targetPlatform ? getPlatformLabel(targetPlatform, isEn) : t('reviews.target')}{' '}
                          {t('reviews.topCandidates', { candidatesLength: item.candidates.length })}
                        </span>
                        <span className="font-mono">{t('reviews.notepadScoreCol')}</span>
                      </div>

                      {/* Candidate Ruled Paper Rows (FLAT ON PAPER — clean solid accent, zero dotted border bugs!) */}
                      {item.candidates.length === 0 ? (
                        <div className="py-8 text-center text-xs text-stone-500 dark:text-zinc-400 border-b border-dotted border-[#d8d1c4] dark:border-zinc-800">
                          {t('reviews.noAutomaticCandidatesFound')}
                        </div>
                      ) : (
                        <div>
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
                                style={isTopPick ? { borderLeftStyle: 'solid' } : undefined}
                                className={cn(
                                  'py-3.5 transition-colors space-y-2.5 border-b border-dotted border-[#d8d1c4] dark:border-zinc-800 last:border-b-0',
                                  isTopPick
                                    ? 'bg-[#faf4ea]/80 dark:bg-[#d85a2b]/[0.07] border-l-[2.5px] border-l-[#d85a2b] pl-3 pr-2'
                                    : 'px-1 hover:bg-stone-100/50 dark:hover:bg-zinc-800/30',
                                )}
                              >
                                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                                  <div className="flex items-start gap-2.5 min-w-0 flex-1">
                                    {/* Printed Paper Checkbox */}
                                    <button
                                      type="button"
                                      disabled={isResolvedBucket || isBusy}
                                      onClick={() => void handleSelectCandidate(group.key, item, idx)}
                                      aria-label={t('reviews.notepadApproveTear')}
                                      className={cn(
                                        'mt-0.5 size-4 rounded-[2px] border-[1.5px] shrink-0 transition-colors cursor-pointer disabled:cursor-default flex items-center justify-center',
                                        isTopPick
                                          ? 'border-[#d85a2b] hover:bg-[#d85a2b]/10'
                                          : 'border-stone-400 dark:border-zinc-600 hover:border-stone-900 dark:hover:border-zinc-200',
                                      )}
                                    />
                                    <span className="font-mono text-[11.5px] text-stone-400 dark:text-zinc-500 w-5 shrink-0 mt-0.5 tabular-nums">
                                      {String(idx + 1).padStart(2, '0')}
                                    </span>

                                    <div className="min-w-0 flex-1 space-y-1">
                                      <div className="flex items-center gap-x-2 gap-y-0.5 flex-wrap">
                                        <span className="text-[14px] font-semibold text-stone-900 dark:text-zinc-100 break-words leading-snug">
                                          {cand.track.title}
                                        </span>
                                        {isTopPick && (
                                          <span className="text-[11px] font-semibold text-[#d85a2b]">
                                            {t('reviews.notepadTopPick')}
                                          </span>
                                        )}
                                        <PaperVersionTag version={cand.versionType} />
                                      </div>

                                      <div className="text-xs text-stone-600 dark:text-zinc-400 flex items-center gap-x-2 gap-y-0.5 flex-wrap">
                                        <span className="truncate max-w-[220px]">
                                          {cand.track.artists.join(' / ')}
                                        </span>
                                        {cand.track.album && (
                                          <>
                                            <span className="text-stone-300 dark:text-zinc-700">·</span>
                                            <span className="truncate max-w-[160px]">
                                              {cand.track.album}
                                            </span>
                                          </>
                                        )}
                                        <span className="text-stone-300 dark:text-zinc-700">·</span>
                                        <span className="font-mono tabular-nums">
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

                                      {localizedReason && (
                                        <div
                                          title={localizedReason}
                                          className="text-[11px] text-stone-400 dark:text-zinc-500 truncate"
                                        >
                                          {localizedReason}
                                        </div>
                                      )}
                                    </div>
                                  </div>

                                  {/* Right Side: Plain Mono Score + Preview + Ink Approve Button */}
                                  <div className="flex items-center gap-2.5 shrink-0 pl-8 sm:pl-0">
                                    <span
                                      className={cn(
                                        'font-mono text-[13px] tabular-nums w-9 text-right',
                                        scorePct >= 85
                                          ? 'font-bold text-stone-900 dark:text-zinc-100'
                                          : 'font-medium text-stone-500 dark:text-zinc-400',
                                      )}
                                    >
                                      {scorePct}%
                                    </span>

                                    {cand.track.previewUrl && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          toggleAudioPreview(audioKey, cand.track.previewUrl!)
                                        }
                                        title={t('reviews.playPreview')}
                                        className="size-7 rounded-full border border-[#d5cdc0] dark:border-zinc-700 bg-[#fffdf8] dark:bg-zinc-900 inline-flex items-center justify-center text-stone-600 dark:text-zinc-300 hover:border-stone-900 dark:hover:border-zinc-300 cursor-pointer"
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
                                            : 'border-[#d5cdc0] dark:border-zinc-700 text-stone-600 dark:text-zinc-300 hover:border-stone-900',
                                        )}
                                      >
                                        <Video className="size-3.5" />
                                      </button>
                                    )}

                                    <TrackOpenLinks track={cand.track} />

                                    {!isResolvedBucket && (
                                      <button
                                        type="button"
                                        disabled={isBusy}
                                        onClick={() =>
                                          void handleSelectCandidate(group.key, item, idx)
                                        }
                                        className={cn(
                                          'h-8 px-3 rounded-[6px] text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap',
                                          isTopPick
                                            ? 'bg-stone-900 text-[#fffdf8] hover:bg-[#d85a2b] dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-[#e86b3c] dark:hover:text-white'
                                            : 'border border-stone-900 dark:border-zinc-400 text-stone-900 dark:text-zinc-100 hover:bg-stone-900 hover:text-[#fffdf8] dark:hover:bg-zinc-100 dark:hover:text-zinc-900',
                                        )}
                                      >
                                        {isTopPick
                                          ? t('reviews.notepadApproveTear')
                                          : t('reviews.notepadPickShort')}
                                      </button>
                                    )}
                                  </div>
                                </div>

                                {isEmbedOpen && embedUrl && (
                                  <div className="rounded overflow-hidden border border-[#d8d1c4] dark:border-zinc-800 bg-black aspect-video max-w-xl">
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

                      {/* Inline Manual Search Printed Panel */}
                      {isSearchOpen && !isResolvedBucket && (
                        <div className="mt-4 pt-4 border-t border-dashed border-[#d8d1c4] dark:border-zinc-800 space-y-3">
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
                            <div className="text-xs text-[#b91c1c] dark:text-rose-400">
                              {t('reviews.searchFailed')}
                              {manualError}
                            </div>
                          )}

                          {!searching &&
                            !manualError &&
                            manualSearchedFor === item.id &&
                            manualResults.length === 0 && (
                              <div className="py-3 text-center text-xs text-stone-500 dark:text-zinc-400 border border-dashed border-[#d8d1c4] dark:border-zinc-700 rounded">
                                {t('reviews.noMatchingTracksFound')}
                              </div>
                            )}

                          {manualResults.length > 0 && (
                            <div className="divide-y divide-dotted divide-[#d8d1c4] dark:divide-zinc-800 max-h-56 overflow-y-auto border-t border-[#e5dfd3] dark:border-zinc-800">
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
                                      className="h-7 px-2.5 rounded border border-stone-900 dark:border-zinc-300 text-xs font-semibold text-stone-900 dark:text-zinc-100 hover:bg-stone-900 hover:text-white dark:hover:bg-zinc-100 dark:hover:text-zinc-900 transition-colors cursor-pointer disabled:opacity-50"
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

                      {/* Bottom Paper Editorial Action Line */}
                      {!isResolvedBucket && (
                        <div className="mt-5 pt-3.5 border-t border-dashed border-[#d8d1c4] dark:border-zinc-800 flex flex-wrap items-center justify-between gap-3">
                          <div className="flex items-center gap-4 flex-wrap text-xs">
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
                              className="font-medium text-stone-900 dark:text-zinc-100 underline underline-offset-4 decoration-[#cbc4b6] dark:decoration-zinc-600 hover:decoration-stone-900 dark:hover:decoration-zinc-200 cursor-pointer"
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
                              className="text-stone-500 dark:text-zinc-400 hover:text-[#b91c1c] dark:hover:text-rose-400 transition-colors cursor-pointer disabled:opacity-50"
                            >
                              {isMerged
                                ? t('reviews.ignoreAllTargets', { count: group.items.length })
                                : t('reviews.notepadIgnoreTear')}
                            </button>

                            {reviewGroups.length > 1 && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() =>
                                  flipToSheet((focusedIndex + 1) % reviewGroups.length)
                                }
                                className="text-stone-500 dark:text-zinc-400 hover:text-stone-900 dark:hover:text-zinc-100 transition-colors cursor-pointer"
                              >
                                {t('reviews.notepadSkipNext')}
                              </button>
                            )}
                          </div>

                          <span className="font-mono text-[11px] text-stone-400 dark:text-zinc-500 hidden sm:inline">
                            {t('reviews.keyboardHint')}
                          </span>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              {/* RIGHT: Cohesive Editorial Queue Ledger Card (Height-balanced with Left Desk) */}
              <aside className="rounded-2xl bg-[#fffdf9] dark:bg-zinc-900/95 border border-[#e4ded2] dark:border-zinc-800 p-5 flex flex-col justify-between min-w-0">
                <div className="min-w-0 flex-1 flex flex-col">
                  <div className="pb-3 border-b-[1.5px] border-stone-900 dark:border-zinc-200 flex items-baseline justify-between gap-2">
                    <span className="text-sm font-bold tracking-wide text-stone-900 dark:text-zinc-100">
                      {t('reviews.notepadIndexTitle')}
                    </span>
                    <span className="font-mono text-[11.5px] text-stone-500 dark:text-zinc-400 tabular-nums">
                      {t('reviews.notepadIndexProgress', {
                        torn: sessionTorn.length,
                        remaining: reviewGroups.length,
                      })}
                    </span>
                  </div>

                  <div className="divide-y divide-[#ece6da] dark:divide-zinc-800 max-h-[560px] overflow-y-auto ts-thin-scroll pr-1">
                  {/* Recently Torn Entries (Red-ink strikethrough + handwritten check) */}
                  {!isResolvedBucket &&
                    sessionTorn.map((torn) => (
                      <div
                        key={torn.id}
                        className="py-3 px-2.5 flex items-center justify-between gap-2.5 opacity-60"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="size-4 shrink-0 rounded-[2px] border-[1.5px] border-[#d85a2b] text-[#d85a2b] inline-flex items-center justify-center">
                            <HandwrittenCheck className="size-3" />
                          </span>
                          <div className="min-w-0">
                            <div className="text-[13px] font-medium text-stone-500 dark:text-zinc-400 truncate line-through decoration-[#d85a2b] decoration-[1.5px]">
                              {torn.title} · {torn.artists}
                            </div>
                            <div className="text-[11px] text-stone-400 dark:text-zinc-500">
                              {torn.kind === 'approved'
                                ? t('reviews.notepadTornApproved')
                                : t('reviews.notepadTornIgnored')}
                            </div>
                          </div>
                        </div>
                        <span className="font-mono text-[10.5px] text-stone-400 dark:text-zinc-500 shrink-0">
                          {t('reviews.notepadTornTag')}
                        </span>
                      </div>
                    ))}

                  {/* Current Page Sheets */}
                  {reviewGroups.map((g, gIdx) => {
                    const isCurrent = gIdx === focusedIndex;
                    const lead = g.items[0]!;
                    const gReasonCfg =
                      lead.reason in REASON_CONFIG
                        ? REASON_CONFIG[lead.reason as KnownReason]
                        : undefined;
                    const gReasonLabel = gReasonCfg ? t(gReasonCfg.key) : lead.reason;
                    const topScore =
                      lead.candidates.length > 0
                        ? `${Math.round((lead.candidates[0]?.score ?? 0) * 100)}%`
                        : null;
                    const gSelectedCount = g.items.filter((it) => selectedSet.has(it.id)).length;
                    const gAllSelected = gSelectedCount === g.items.length;

                    return (
                      <div
                        key={g.key}
                        onClick={() => flipToSheet(gIdx)}
                        className={cn(
                          'py-3 px-2.5 flex items-center justify-between gap-2.5 cursor-pointer transition-colors',
                          isCurrent
                            ? 'bg-[#faf4ea] dark:bg-zinc-800/80 border-l-2 border-[#d85a2b] pl-3'
                            : 'hover:bg-[#faf8f4] dark:hover:bg-zinc-800/40',
                        )}
                      >
                        <div className="flex items-center gap-2.5 min-w-0 flex-1">
                          {batchMode && !isResolvedBucket ? (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                toggleSelectGroup(gIdx, e.shiftKey);
                              }}
                              aria-label={t('reviews.select2', {
                                sourceTrackTitle: g.sourceTrack.title,
                              })}
                              className={cn(
                                'size-4 shrink-0 rounded-[2px] border-[1.5px] inline-flex items-center justify-center cursor-pointer',
                                gAllSelected
                                  ? 'border-[#d85a2b] bg-[#d85a2b] text-white'
                                  : 'border-stone-400 dark:border-zinc-600 bg-white dark:bg-zinc-900',
                              )}
                            >
                              {gAllSelected && <Check className="size-3" />}
                            </button>
                          ) : (
                            <span
                              className={cn(
                                'size-4 shrink-0 rounded-[2px] border-[1.5px] inline-flex items-center justify-center',
                                isResolvedBucket
                                  ? 'border-[#26664c] text-[#26664c]'
                                  : isCurrent
                                    ? 'border-stone-900 dark:border-zinc-200'
                                    : 'border-[#b5ada0] dark:border-zinc-600',
                              )}
                            >
                              {isResolvedBucket && <HandwrittenCheck className="size-3" />}
                            </span>
                          )}

                          <div className="min-w-0 flex-1">
                            <div className="text-[13px] font-semibold text-stone-900 dark:text-zinc-100 truncate">
                              {g.sourceTrack.title}
                              <span className="font-normal text-stone-500 dark:text-zinc-400">
                                {' '}
                                · {g.sourceTrack.artists[0] ?? ''}
                              </span>
                            </div>
                            <div className="text-[11px] text-stone-500 dark:text-zinc-400 truncate mt-0.5">
                              {gReasonLabel}
                              {topScore ? ` · ${topScore}` : ''}
                              {g.items.length > 1 ? ` · ${g.items.length}×` : ''}
                            </div>
                          </div>
                        </div>

                        <span
                          className={cn(
                            'font-mono text-[11px] tabular-nums shrink-0',
                            isCurrent
                              ? 'text-[#d85a2b] font-bold'
                              : 'text-stone-400 dark:text-zinc-500',
                          )}
                        >
                          {isCurrent
                            ? t('reviews.notepadCurrentTag')
                            : `#${String(gIdx + 1).padStart(2, '0')}`}
                        </span>
                      </div>
                    );
                  })}
                  </div>
                </div>

                {/* Pagination Bar (Only shown when totalPages > 1) */}
                <div>
                {totalPages > 1 && (
                  <div className="mt-4 pt-3 border-t border-[#e5dfd3] dark:border-zinc-800 space-y-2.5">
                    <div className="flex items-center justify-between gap-2 text-xs text-stone-500 dark:text-zinc-400">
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
                    <div className="flex items-center justify-between gap-1.5 flex-wrap">
                      <div className="flex items-center gap-1">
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
                            <span
                              key={`ellipsis-${idx}`}
                              className="px-1 text-xs text-stone-400 dark:text-zinc-500"
                            >
                              …
                            </span>
                          ) : (
                            <button
                              key={entry}
                              type="button"
                              disabled={loadingList}
                              onClick={() => setPage(entry)}
                              className={cn(
                                'min-w-[26px] h-7 px-1.5 rounded text-xs font-mono tabular-nums transition-colors cursor-pointer',
                                entry === page
                                  ? 'bg-stone-900 text-white dark:bg-zinc-100 dark:text-zinc-900 font-semibold'
                                  : 'text-stone-600 dark:text-zinc-400 hover:bg-stone-200/70 dark:hover:bg-zinc-800',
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
                      </div>
                      <div className="flex items-center gap-1">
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
                          className="w-12 h-7 px-1.5 rounded border border-[#dcd6ca] dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-mono text-center text-stone-800 dark:text-zinc-200"
                        />
                        <Button variant="secondary" size="xs" onClick={handleJumpPage}>
                          {t('reviews.jumpGo')}
                        </Button>
                      </div>
                    </div>
                  </div>
                )}

                <p className="mt-3.5 text-[11.5px] leading-relaxed text-stone-400 dark:text-zinc-500">
                  {t('reviews.notepadIndexHint')}
                </p>
                </div>
              </aside>
            </div>
          );
        })()
      )}
    </div>
  );
}
