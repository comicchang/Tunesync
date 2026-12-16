import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ArrowLeftRight,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Disc3,
  Download,
  RefreshCw,
  Search,
  Terminal,
  Trash2,
  X,
} from 'lucide-react';
import type {
  MappingStatus,
  SyncRuleDto,
  SyncRunDto,
  SyncRunStatus,
  TrackMappingDto,
} from '@tunesync/shared';
import { api } from '../api';
import {
  clearSseEvents,
  getSseEventCountSnapshot,
  useLatestSseEvent,
  useSseEventCount,
  useSseEvents,
} from '../sse-store';
import {
  localizeEventMessage,
  localizeMatchReason,
  localizeRunError,
  useI18n,
  type TranslationKey,
} from '../lib/i18n';
import {
  formatDuration,
  getPlatformLabel,
  VersionBadge,
} from '../components/Badges';
import { PlatformLogo } from '../components/PlatformLogos';
import { TrackOpenLinks } from '../components/TrackOpenLinks';
import { HistoryTimelineEmblem } from '../components/EmptyIllustrations';
import {
  Button,
  EmptyState,
  PageHeader,
  Select,
  StatusDot,
  cn,
  type SemanticTone,
} from '../components/ui';

export interface HistoryPageHandle {
  toggleTerminal: () => void;
  refresh: () => void;
}

interface Props {
  rules: SyncRuleDto[];
  runs: SyncRunDto[];
  onRefreshRuns: () => Promise<void>;
  embedded?: boolean;
  hideInlineActions?: boolean;
  onTerminalOpenChange?: (open: boolean) => void;
  onLoadingChange?: (loading: boolean) => void;
}

type HistorySubTab = 'tracks' | 'runs';

const RUN_STATUS_META: Record<
  SyncRunStatus,
  { key: TranslationKey; stampText: string; tone: SemanticTone; pulse?: boolean }
> = {
  SUCCESS: { key: 'badges.run.SUCCESS', stampText: 'SUCCESS', tone: 'success' },
  PARTIAL: { key: 'badges.run.PARTIAL', stampText: 'PARTIAL', tone: 'warning' },
  FAILED: { key: 'badges.run.FAILED', stampText: 'FAILED', tone: 'error' },
  RUNNING: { key: 'badges.run.RUNNING', stampText: 'RUNNING', tone: 'info', pulse: true },
};

function formatElapsed(
  startedAt: number,
  finishedAt: number | null,
  inProgressLabel: string,
): string {
  if (!finishedAt || finishedAt < startedAt) return inProgressLabel;
  const sec = Math.max(1, Math.round((finishedAt - startedAt) / 1000));
  if (sec < 60) return `${sec}s`;
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}m ${s}s`;
}

function formatReceiptTime(ts: number, locale: string): string {
  const d = new Date(ts);
  const now = new Date();
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  if (sameDay) {
    return d.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit', hour12: false });
  }
  return d.toLocaleString(locale, {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

function formatCompactDateTime(ts: number, locale: string): string {
  return new Date(ts).toLocaleString(locale, {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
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

/** Crisp sawtooth zigzag tear edge for thermal checkout receipts */
const RECEIPT_TEETH_COUNT = 24;
const RECEIPT_TOOTH_W = 10; // 24 * 10 = 240 viewBox width
const RECEIPT_POLY_POINTS = (() => {
  const pts: string[] = ['0,0'];
  for (let i = 0; i < RECEIPT_TEETH_COUNT; i++) {
    const x0 = i * RECEIPT_TOOTH_W;
    const xMid = x0 + RECEIPT_TOOTH_W / 2;
    const x1 = x0 + RECEIPT_TOOTH_W;
    if (i === 0) pts.push(`${x0},1.5`);
    pts.push(`${xMid},7`);
    pts.push(`${x1},1.5`);
  }
  pts.push(`${RECEIPT_TEETH_COUNT * RECEIPT_TOOTH_W},0`);
  return pts.join(' ');
})();

const RECEIPT_STROKE_POINTS = (() => {
  const pts: string[] = [];
  for (let i = 0; i < RECEIPT_TEETH_COUNT; i++) {
    const x0 = i * RECEIPT_TOOTH_W;
    const xMid = x0 + RECEIPT_TOOTH_W / 2;
    const x1 = x0 + RECEIPT_TOOTH_W;
    if (i === 0) pts.push(`${x0},1.5`);
    pts.push(`${xMid},7`);
    pts.push(`${x1},1.5`);
  }
  return pts.join(' ');
})();

function ReceiptSerratedEdge({ selected }: { selected: boolean }) {
  return (
    <svg
      viewBox="0 0 240 8"
      preserveAspectRatio="none"
      aria-hidden="true"
      className="w-full h-[8px] block -mt-px select-none"
    >
      <polygon
        points={RECEIPT_POLY_POINTS}
        className="fill-white dark:fill-zinc-900"
      />
      <polyline
        points={RECEIPT_STROKE_POINTS}
        fill="none"
        strokeWidth="1.2"
        vectorEffect="non-scaling-stroke"
        className={
          selected
            ? 'stroke-[#D65427]/45 dark:stroke-[#EE7C52]/45'
            : 'stroke-stone-200/95 dark:stroke-zinc-800'
        }
      />
    </svg>
  );
}

function ReceiptDottedRow({
  label,
  value,
  highlight = false,
  accent = false,
}: {
  label: string;
  value: string;
  highlight?: boolean;
  accent?: boolean;
}) {
  return (
    <div className="flex items-baseline gap-1.5 text-[11.5px] font-mono leading-snug">
      <span className="text-stone-500 dark:text-zinc-400 shrink-0">{label}</span>
      <span
        aria-hidden="true"
        className="flex-1 border-b border-dotted border-stone-300/90 dark:border-zinc-700/90 min-w-3 -translate-y-[3px]"
      />
      <span
        className={cn(
          'tabular-nums shrink-0',
          accent
            ? 'font-bold text-[#C94A22] dark:text-[#EE7C52]'
            : highlight
              ? 'font-bold text-stone-900 dark:text-zinc-100'
              : 'text-stone-600 dark:text-zinc-300',
        )}
      >
        {value}
      </span>
    </div>
  );
}

/** Mini tactile LP vinyl-sleeve thumbnail (cardboard jacket + subtle peeking black vinyl crescent) */
function TrackMiniCover({
  coverUrl,
  title,
}: {
  coverUrl?: string | null;
  title: string;
}) {
  const [failed, setFailed] = useState(false);
  const src = coverUrl?.trim();
  const normalizedSrc = src
    ? src.startsWith('//')
      ? `https:${src}`
      : src.startsWith('http://')
        ? src.replace(/^http:\/\//, 'https://')
        : src
    : null;

  return (
    <div className="relative size-[34px] mr-1.5 shrink-0 select-none">
      {/* Subtle peeking black vinyl record crescent behind the sleeve */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute top-[3px] -right-[5px] size-[28px] rounded-full bg-[radial-gradient(circle_at_50%_50%,#C94A22_0%,#C94A22_18%,#14161A_20%,#262930_48%,#131518_76%,#2E323A_100%)] shadow-[0_1px_2px_rgba(0,0,0,0.28)]"
      />
      {/* Front square cardboard sleeve */}
      <div className="relative z-10 size-[34px] rounded-[4px] overflow-hidden bg-stone-100 dark:bg-zinc-800 border border-stone-300/80 dark:border-zinc-700 shadow-[0_1.5px_3px_rgba(0,0,0,0.16),inset_0_1px_0_rgba(255,255,255,0.45)] grid place-items-center">
        {normalizedSrc && !failed ? (
          <img
            src={normalizedSrc}
            alt={title}
            referrerPolicy="no-referrer"
            loading="lazy"
            onError={() => setFailed(true)}
            className="size-full object-cover" decoding="async"
          />
        ) : (
          <Disc3 className="size-3.5 text-stone-400 dark:text-zinc-500" aria-hidden="true" />
        )}
      </div>
    </div>
  );
}

/** Quiet Editorial Archival Status + Confidence Tag (soft tinted dot-tag, zero harsh split boxes) */
function AuditStatusScorePill({
  status,
  score,
  t,
}: {
  status: MappingStatus;
  score: number;
  t: (key: TranslationKey) => string;
}) {
  const pct = score > 0 ? `${Math.round(score * 100)}%` : '';

  if (status === 'SYNCED') {
    return (
      <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-stone-100/85 dark:bg-zinc-800/80 border border-stone-200/90 dark:border-zinc-700/80 text-[11.5px] whitespace-nowrap">
        <span className="size-1.5 rounded-full bg-stone-700 dark:bg-zinc-300 shrink-0" />
        <span className="font-medium text-stone-700 dark:text-zinc-200">
          {t('history.filterSynced')}
        </span>
        {pct && (
          <span className="font-mono text-[11px] text-stone-400 dark:text-zinc-500 tabular-nums">
            {pct}
          </span>
        )}
      </span>
    );
  }
  if (status === 'DEGRADED') {
    return (
      <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-[#C94A22]/[0.08] border border-[#C94A22]/25 dark:border-[#EE7C52]/30 text-[11.5px] whitespace-nowrap">
        <span className="size-1.5 rounded-full bg-[#C94A22] dark:bg-[#EE7C52] shrink-0" />
        <span className="font-medium text-[#B53D1B] dark:text-[#F0865F]">
          {t('history.filterDegraded')}
        </span>
        {pct && (
          <span className="font-mono text-[11px] text-[#C94A22]/75 dark:text-[#EE7C52]/80 tabular-nums">
            {pct}
          </span>
        )}
      </span>
    );
  }
  if (status === 'NEEDS_REVIEW') {
    return (
      <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-amber-500/[0.09] border border-amber-500/25 text-[11.5px] whitespace-nowrap">
        <span className="size-1.5 rounded-full bg-amber-600 dark:bg-amber-400 shrink-0" />
        <span className="font-medium text-amber-800 dark:text-amber-300">
          {t('history.filterReview')}
        </span>
        {pct && (
          <span className="font-mono text-[11px] text-amber-700/75 dark:text-amber-300/75 tabular-nums">
            {pct}
          </span>
        )}
      </span>
    );
  }
  if (status === 'NOT_FOUND') {
    return (
      <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border border-dashed border-stone-300 dark:border-zinc-700 bg-stone-50/70 dark:bg-zinc-900/50 text-stone-500 dark:text-zinc-400 text-[11.5px] font-medium whitespace-nowrap">
        {t('history.filterNotFound')}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center px-2 py-0.5 rounded-md border border-stone-200 dark:border-zinc-700 text-stone-400 dark:text-zinc-500 text-[11.5px] font-medium whitespace-nowrap">
      {t('history.filterIgnored')}
    </span>
  );
}

function PaginationBar({
  page,
  totalPages,
  pageSize,
  total,
  loading,
  onPageChange,
  onPageSizeChange,
}: {
  page: number;
  totalPages: number;
  pageSize: number;
  total: number;
  loading?: boolean;
  onPageChange: (nextPage: number) => void;
  onPageSizeChange: (nextSize: number) => void;
}) {
  const { t } = useI18n();
  if (total === 0) return null;
  const start = (page - 1) * pageSize + 1;
  const end = Math.min(page * pageSize, total);
  const pageNumbers = buildPageNumbers(page, totalPages);

  return (
    <div className="px-4 py-3 sm:px-5 border-t border-stone-100 dark:border-zinc-800 bg-stone-50/50 dark:bg-zinc-950/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
      <div className="flex items-center gap-3 flex-wrap text-xs text-stone-500 dark:text-zinc-400">
        <span className="font-mono tabular-nums">
          {t('history.of', { start, end, total })}
        </span>
        <div className="w-28">
          <Select
            size="sm"
            value={String(pageSize)}
            onChange={(e) => onPageSizeChange(Number(e.target.value))}
          >
            <option value="20">{t('history.n20Page')}</option>
            <option value="50">{t('history.n50Page')}</option>
            <option value="100">{t('history.n100Page')}</option>
          </Select>
        </div>
      </div>

      <div className="flex items-center gap-1 flex-wrap">
        <button
          type="button"
          disabled={loading || page <= 1}
          onClick={() => onPageChange(page - 1)}
          aria-label={t('history.prev')}
          className="size-7 rounded-md grid place-items-center text-stone-500 dark:text-zinc-400 hover:bg-stone-200/70 dark:hover:bg-zinc-800 hover:text-stone-900 dark:hover:text-zinc-100 disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed transition-colors"
        >
          <ChevronLeft className="size-3.5" />
        </button>

        <div className="flex items-center gap-1 mx-0.5">
          {pageNumbers.map((item, idx) =>
            item === 'ellipsis' ? (
              <span
                key={`ellipsis-${idx}`}
                className="px-1.5 text-xs text-stone-400 dark:text-zinc-500 select-none"
              >
                …
              </span>
            ) : (
              <button
                key={item}
                type="button"
                disabled={loading}
                onClick={() => onPageChange(item)}
                className={cn(
                  'min-w-7 h-7 px-2 rounded-md text-xs font-mono tabular-nums transition-colors cursor-pointer disabled:opacity-50',
                  item === page
                    ? 'bg-[#191B1F] dark:bg-zinc-100 text-white dark:text-zinc-950 font-semibold'
                    : 'text-stone-600 dark:text-zinc-300 hover:bg-stone-200/70 dark:hover:bg-zinc-800',
                )}
              >
                {item}
              </button>
            ),
          )}
        </div>

        <button
          type="button"
          disabled={loading || page >= totalPages}
          onClick={() => onPageChange(page + 1)}
          aria-label={t('common.next')}
          className="size-7 rounded-md grid place-items-center text-stone-500 dark:text-zinc-400 hover:bg-stone-200/70 dark:hover:bg-zinc-800 hover:text-stone-900 dark:hover:text-zinc-100 disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed transition-colors"
        >
          <ChevronRight className="size-3.5" />
        </button>
      </div>
    </div>
  );
}

function LiveLogsToggleLabel({ showTerminal }: { showTerminal: boolean }) {
  const { t } = useI18n();
  const count = useSseEventCount();
  return (
    <>
      {showTerminal
        ? t('history.hideLiveLogs')
        : t('history.liveLogs', { eventsLength: count > 0 ? ` (${count})` : '' })}
    </>
  );
}

function LiveSyncTerminalDrawer({ onClose }: { onClose: () => void }) {
  const { t, isEn, locale } = useI18n();
  const events = useSseEvents();
  const logContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = logContainerRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [events]);

  return (
    <div className="rounded-2xl bg-[#16181D] border border-zinc-800 text-stone-200 overflow-hidden flex flex-col shadow-sm animate-ts-panel">
      <div className="bg-[#1C1F26] border-b border-zinc-800 px-4 py-2.5 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="size-2 rounded-full bg-[#D8572A] shrink-0" />
          <Terminal className="size-3.5 text-zinc-400 shrink-0" />
          <span className="text-xs font-medium text-stone-100">
            {t('history.realTimeSyncLogs')}
          </span>
          <span className="text-[11px] font-mono text-zinc-400">
            {t('history.eventCount', { count: events.length })}
          </span>
        </div>
        <div className="flex items-center gap-3">
          {events.length > 0 && (
            <button
              type="button"
              onClick={clearSseEvents}
              className="inline-flex items-center gap-1 text-[11px] text-zinc-400 hover:text-stone-100 cursor-pointer"
            >
              <Trash2 className="size-3" />
              {t('common.clear')}
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label={t('common.close')}
            className="text-zinc-400 hover:text-stone-100 cursor-pointer"
          >
            <X className="size-3.5" />
          </button>
        </div>
      </div>
      <div
        ref={logContainerRef}
        className="max-h-52 overflow-y-auto px-4 py-3 space-y-1.5 text-xs font-mono"
      >
        {events.length === 0 ? (
          <div className="text-zinc-500">{t('common.waitingForSyncEvents')}</div>
        ) : (
          events.map((ev, idx) => (
            <div key={`${ev.timestamp}-${idx}`} className="leading-relaxed break-words">
              <span className="text-zinc-500">
                [{new Date(ev.timestamp).toLocaleTimeString(locale)}]
              </span>{' '}
              {ev.processed !== undefined && ev.total !== undefined && (
                <span className="text-[#E66B3B]">
                  ({ev.processed}/{ev.total}){' '}
                </span>
              )}
              <span
                className={
                  ev.type === 'sync_error'
                    ? 'text-rose-400'
                    : ev.type === 'sync_finished'
                      ? 'text-stone-100 font-semibold'
                      : 'text-stone-300'
                }
              >
                {localizeEventMessage(ev.message, isEn)}
              </span>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

export const HistoryPage = forwardRef<HistoryPageHandle, Props>(function HistoryPage(
  {
    rules,
    runs,
    onRefreshRuns,
    embedded = false,
    hideInlineActions = false,
    onTerminalOpenChange,
    onLoadingChange,
  },
  ref,
) {
  const { t, isEn, locale } = useI18n();
  const latestEvent = useLatestSseEvent();
  const [subTab, setSubTab] = useState<HistorySubTab>('tracks');
  const [ruleFilter, setRuleFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [searchText, setSearchText] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [mappings, setMappings] = useState<TrackMappingDto[]>([]);
  const [totalMappings, setTotalMappings] = useState(0);
  const [totalMappingPages, setTotalMappingPages] = useState(1);
  const [trackPage, setTrackPage] = useState(1);
  const [trackPageSize, setTrackPageSize] = useState(20);
  const [runsPage, setRunsPage] = useState(1);
  const [runsPageSize, setRunsPageSize] = useState(20);
  const [exporting, setExporting] = useState(false);
  const [loading, setLoading] = useState(false);
  const [showTerminal, setShowTerminal] = useState(() => getSseEventCountSnapshot() > 0);
  const lastLiveReloadRef = useRef<number>(0);
  const mappingsAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    onTerminalOpenChange?.(showTerminal);
  }, [showTerminal, onTerminalOpenChange]);

  useEffect(() => {
    onLoadingChange?.(loading);
  }, [loading, onLoadingChange]);

  // Debounce search text & reset page to 1 when filters change
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchText.trim());
    }, 250);
    return () => window.clearTimeout(timer);
  }, [searchText]);

  useEffect(() => {
    setTrackPage(1);
  }, [ruleFilter, statusFilter, debouncedSearch, trackPageSize]);

  useEffect(() => {
    setRunsPage(1);
  }, [ruleFilter, runsPageSize]);

  const mappingsSeqRef = useRef(0);

  const loadMappings = useCallback(async () => {
    mappingsAbortRef.current?.abort();
    const controller = new AbortController();
    mappingsAbortRef.current = controller;
    const seq = ++mappingsSeqRef.current;
    setLoading(true);
    try {
      const res = await api.getMappingsPage(
        {
          ruleId: ruleFilter || undefined,
          status: statusFilter || undefined,
          q: debouncedSearch || undefined,
          page: trackPage,
          pageSize: trackPageSize,
        },
        { signal: controller.signal },
      );
      if (seq !== mappingsSeqRef.current || controller.signal.aborted) return;
      setMappings(res.items);
      setTotalMappings(res.total);
      setTotalMappingPages(res.totalPages);
      if (res.page !== trackPage) {
        setTrackPage(res.page);
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      // ignore transient error
    } finally {
      if (seq === mappingsSeqRef.current) {
        setLoading(false);
      }
    }
  }, [ruleFilter, statusFilter, debouncedSearch, trackPage, trackPageSize]);

  useEffect(() => {
    void loadMappings();
    return () => {
      mappingsAbortRef.current?.abort();
    };
  }, [loadMappings]);

  const handleRefreshAll = useCallback(() => {
    void loadMappings();
    void onRefreshRuns();
  }, [loadMappings, onRefreshRuns]);

  useImperativeHandle(
    ref,
    () => ({
      toggleTerminal: () => setShowTerminal((v) => !v),
      refresh: handleRefreshAll,
    }),
    [handleRefreshAll],
  );

  // Refresh track mappings live during sync (throttled 3s) and immediately when sync finishes
  useEffect(() => {
    if (!latestEvent) return;
    const now = Date.now();
    if (latestEvent.type === 'sync_finished' || latestEvent.type === 'sync_error') {
      lastLiveReloadRef.current = now;
      void loadMappings();
    } else if (latestEvent.type === 'track_processed' && now - lastLiveReloadRef.current >= 3000) {
      lastLiveReloadRef.current = now;
      void loadMappings();
    }
  }, [latestEvent, loadMappings]);

  const filteredRuns = useMemo(
    () => (ruleFilter ? runs.filter((r) => r.ruleId === ruleFilter) : runs),
    [runs, ruleFilter],
  );
  const recentReceipts = useMemo(() => runs.slice(0, 4), [runs]);
  const totalRunsPages = Math.max(1, Math.ceil(filteredRuns.length / runsPageSize));
  const safeRunsPage = Math.min(runsPage, totalRunsPages);
  const pagedRuns = filteredRuns.slice(
    (safeRunsPage - 1) * runsPageSize,
    safeRunsPage * runsPageSize,
  );
  const ruleMap = useMemo(() => new Map(rules.map((r) => [r.id, r])), [rules]);

  const downloadFile = (filename: string, content: string, mime: string) => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const fetchAllFilteredForExport = async (): Promise<TrackMappingDto[]> => {
    setExporting(true);
    try {
      return await api.getMappings({
        ruleId: ruleFilter || undefined,
        status: statusFilter || undefined,
        q: debouncedSearch || undefined,
        limit: 5000,
      });
    } finally {
      setExporting(false);
    }
  };

  const handleExportCsv = async () => {
    const allItems = await fetchAllFilteredForExport();
    const esc = (v: string) => {
      const safe = /^[\t\r ]*[=+\-@]/.test(v) ? `'${v}` : v;
      return `"${safe.replace(/"/g, '""')}"`;
    };
    const header = [
      t('history.rule'),
      t('history.sourceTitle'),
      t('history.sourceArtist'),
      t('history.sourceVersion'),
      t('common.status'),
      t('history.matchScore'),
      t('history.targetPlatform'),
      t('history.targetTitle'),
      t('history.targetArtist'),
      t('history.targetVersion'),
      t('history.matchNote'),
      t('history.syncedAt'),
    ].join(',');
    const lines = allItems.map((m) =>
      [
        m.ruleName,
        m.sourceTrack.title,
        m.sourceTrack.artists.join(' / '),
        m.sourceTrack.versionType ?? '',
        m.status,
        m.matchScore > 0 ? `${Math.round(m.matchScore * 100)}%` : '',
        m.targetTrack?.platform ?? ruleMap.get(m.ruleId)?.targetPlatform ?? '',
        m.targetTrack?.title ?? '',
        m.targetTrack?.artists.join(' / ') ?? '',
        m.targetTrack?.versionType ?? '',
        localizeMatchReason(m.matchReason, isEn),
        new Date(m.lastSyncedAt).toLocaleString(locale),
      ]
        .map(esc)
        .join(','),
    );
    downloadFile(
      `tunesync-mappings-${new Date().toISOString().slice(0, 10)}.csv`,
      '\uFEFF' + [header, ...lines].join('\n'),
      'text/csv;charset=utf-8',
    );
  };

  const handleExportMissingMarkdown = async () => {
    const allItems = await fetchAllFilteredForExport();
    const missing = allItems.filter(
      (m) => m.status === 'NOT_FOUND' || m.status === 'NEEDS_REVIEW',
    );
    const targetList = missing.length > 0 ? missing : allItems;
    const todayStr = new Date().toLocaleDateString(locale);
    const md = [
      t('history.tunesyncUnmatchedPendingReview', { todayStr }),
      '',
      t('history.exportTotalTracks', { count: targetList.length }),
      '',
      t('history.titleArtistAlbumStatus'),
      '| :--- | :--- | :--- | :--- | :--- | :--- |',
      ...targetList.map(
        (m) =>
          `| ${m.sourceTrack.title.replace(/\|/g, '\\|')} | ${m.sourceTrack.artists
            .join(' / ')
            .replace(/\|/g, '\\|')} | ${(m.sourceTrack.album ?? '').replace(/\|/g, '\\|')} | ${
            m.status
          } | ${m.ruleName.replace(/\|/g, '\\|')} | ${localizeMatchReason(m.matchReason, isEn).replace(/\|/g, '\\|')} |`,
      ),
    ].join('\n');
    downloadFile(
      `tunesync-missing-${new Date().toISOString().slice(0, 10)}.md`,
      md,
      'text/markdown;charset=utf-8',
    );
  };

  const statusChips: Array<{ value: string; label: string }> = [
    { value: '', label: t('history.filterAll') },
    { value: 'SYNCED', label: t('history.filterSynced') },
    { value: 'DEGRADED', label: t('history.filterDegraded') },
    { value: 'NEEDS_REVIEW', label: t('history.filterReview') },
    { value: 'NOT_FOUND', label: t('history.filterNotFound') },
    { value: 'IGNORED', label: t('history.filterIgnored') },
  ];

  const actionButtons = (
    <div className="flex items-center gap-2 flex-wrap">
      <Button
        variant="secondary"
        size="sm"
        onClick={() => setShowTerminal((v) => !v)}
      >
        <Terminal className="size-3.5" />
        <LiveLogsToggleLabel showTerminal={showTerminal} />
      </Button>
      <Button
        variant="secondary"
        size="sm"
        loading={loading}
        onClick={handleRefreshAll}
      >
        {!loading && <RefreshCw className="size-3.5" />}
        {t('history.refresh')}
      </Button>
    </div>
  );

  return (
    <div className="space-y-6 animate-ts-page">
      {!embedded && (
        <PageHeader
          title={t('history.syncHistory')}
          description={t('history.inspectPerTrackMappings')}
          actions={actionButtons}
        />
      )}

      {embedded && !hideInlineActions && (
        <div className="flex items-center justify-end gap-2">{actionButtons}</div>
      )}

      {/* Collapsible Real-Time SSE Log Terminal (isolated SSE subscriber) */}
      {showTerminal && <LiveSyncTerminalDrawer onClose={() => setShowTerminal(false)} />}

      {/* =====================================================================
          SECTION 01 · Record-Store Thermal Checkout Receipt Strip
          ===================================================================== */}
      {recentReceipts.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-baseline gap-2.5 flex-wrap">
              <h2 className="text-[15.5px] font-semibold tracking-tight text-stone-900 dark:text-zinc-100">
                {t('history.recentReceiptsTitle')}
              </h2>
              <span className="text-[12px] text-stone-400 dark:text-zinc-500">
                {t('history.recentReceiptsHint')}
              </span>
            </div>

            {ruleFilter && (
              <button
                type="button"
                onClick={() => setRuleFilter('')}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11.5px] font-medium bg-stone-200/80 dark:bg-zinc-800 text-stone-700 dark:text-zinc-300 hover:bg-stone-300/80 dark:hover:bg-zinc-700 transition-colors cursor-pointer"
              >
                <X className="size-3" />
                <span>{t('history.clearRuleFilter')}</span>
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 items-stretch">
            {recentReceipts.map((run, idx) => {
              const rule = ruleMap.get(run.ruleId);
              const isSelected = ruleFilter === run.ruleId;
              const runOrdinal = String(Math.max(1, runs.length - idx)).padStart(3, '0');
              const statusMeta = RUN_STATUS_META[run.status];
              const isMultiSource = (rule?.sources?.length ?? 1) > 1;
              const elapsedLabel = formatElapsed(
                run.startedAt,
                run.finishedAt,
                t('history.inProgress'),
              );

              const stampBadgeClass =
                run.status === 'SUCCESS'
                  ? 'bg-[#191B1F] dark:bg-zinc-100 text-white dark:text-zinc-950'
                  : run.status === 'PARTIAL'
                    ? 'bg-[#C94A22] text-white'
                    : run.status === 'FAILED'
                      ? 'bg-rose-600 text-white'
                      : 'bg-[#2C3037] text-stone-100';

              return (
                <button
                  key={run.id}
                  type="button"
                  onClick={() => {
                    setRuleFilter((cur) => (cur === run.ruleId ? '' : run.ruleId));
                    setSubTab('tracks');
                  }}
                  title={run.errorMessage ? localizeRunError(run.errorMessage, isEn) : undefined}
                  className={cn(
                    'group text-left flex flex-col cursor-pointer focus:outline-none transition-transform duration-150 hover:-translate-y-0.5',
                    'drop-shadow-[0_3px_7px_rgba(24,24,27,0.06)] dark:drop-shadow-[0_4px_10px_rgba(0,0,0,0.45)]',
                  )}
                >
                  {/* Thermal Paper Body */}
                  <div
                    className={cn(
                      'w-full flex-1 flex flex-col justify-between bg-white dark:bg-zinc-900 border-x border-t rounded-t-xl overflow-hidden transition-colors',
                      isSelected
                        ? 'border-[#D65427]/55 dark:border-[#EE7C52]/55'
                        : 'border-stone-200/95 dark:border-zinc-800 group-hover:border-stone-300 dark:group-hover:border-zinc-700',
                    )}
                  >
                    {/* Top Selection Strip */}
                    <div
                      className={cn(
                        'h-[3px] w-full transition-colors',
                        isSelected
                          ? 'bg-[#D65427]'
                          : 'bg-stone-200/75 dark:bg-zinc-800 group-hover:bg-stone-300 dark:group-hover:bg-zinc-700',
                      )}
                    />

                    <div className="px-4 pt-3.5 pb-3.5 flex-1 flex flex-col justify-between gap-3">
                      {/* Receipt Top Header */}
                      <div className="space-y-1">
                        <div className="flex items-center justify-between gap-2 text-[10.5px] font-mono tracking-wider text-stone-400 dark:text-zinc-500">
                          <span>RUN #{runOrdinal}</span>
                          <span className="tabular-nums">
                            {formatReceiptTime(run.startedAt, locale)}
                          </span>
                        </div>

                        <div
                          className="text-[14.5px] font-semibold text-stone-900 dark:text-zinc-100 truncate leading-snug"
                          title={run.ruleName ?? rule?.name ?? run.ruleId}
                        >
                          {run.ruleName ?? rule?.name ?? run.ruleId}
                        </div>

                        {rule && (
                          <div className="flex items-center gap-1.5 text-[11.5px] text-stone-500 dark:text-zinc-400 pt-0.5 min-w-0">
                            <PlatformLogo platform={rule.sourcePlatform} className="size-3 shrink-0" />
                            <span className="truncate">
                              {isMultiSource
                                ? `${rule.sources!.length}→1`
                                : getPlatformLabel(rule.sourcePlatform, isEn)}
                            </span>
                            {rule.syncMode === 'BIDIRECTIONAL' ? (
                              <ArrowLeftRight className="size-3 text-[#C94A22] shrink-0" />
                            ) : (
                              <ArrowRight className="size-3 text-stone-400 shrink-0" />
                            )}
                            <PlatformLogo platform={rule.targetPlatform} className="size-3 shrink-0" />
                            <span className="truncate">
                              {getPlatformLabel(rule.targetPlatform, isEn)}
                            </span>
                          </div>
                        )}
                      </div>

                      {/* Dashed Thermal Divider + Dotted-Leader Ledger Rows */}
                      <div className="pt-2.5 border-t border-dashed border-stone-200 dark:border-zinc-700/85 space-y-1.5">
                        <ReceiptDottedRow
                          label={t('history.receiptAdded')}
                          value={run.addedCount > 0 ? `+${run.addedCount}` : '0'}
                          highlight={run.addedCount > 0}
                        />
                        {(run.removedCount ?? 0) > 0 && (
                          <ReceiptDottedRow
                            label={t('history.receiptRemoved')}
                            value={`-${run.removedCount}`}
                          />
                        )}
                        <ReceiptDottedRow
                          label={t('history.receiptDegraded')}
                          value={String(run.degradedCount)}
                          accent={run.degradedCount > 0}
                        />
                        {run.reviewCount > 0 || run.notFoundCount === 0 ? (
                          <ReceiptDottedRow
                            label={t('history.receiptReview')}
                            value={String(run.reviewCount)}
                            accent={run.reviewCount > 0}
                          />
                        ) : (
                          <ReceiptDottedRow
                            label={t('history.receiptNotFound')}
                            value={String(run.notFoundCount)}
                            accent={run.notFoundCount > 0}
                          />
                        )}
                        <ReceiptDottedRow label={t('history.duration')} value={elapsedLabel} />
                      </div>

                      {/* Bottom Status Stamp */}
                      <div className="pt-1 flex items-center justify-between gap-2">
                        <span
                          className={cn(
                            'inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-[5px] text-[10.5px] font-mono font-semibold tracking-wider',
                            stampBadgeClass,
                          )}
                        >
                          {run.status === 'RUNNING' && (
                            <span className="size-1.5 rounded-full bg-[#F06839] animate-pulse" />
                          )}
                          <span>{statusMeta.stampText}</span>
                        </span>
                        {run.errorMessage && (
                          <span className="text-[10.5px] text-rose-500 truncate max-w-[120px]">
                            {localizeRunError(run.errorMessage, isEn)}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Serrated Zigzag Paper Bottom Edge */}
                  <ReceiptSerratedEdge selected={isSelected} />
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* =====================================================================
          SECTION 02 · Tactile Archival Studio Cue-Sheet Ledger Binder
          ===================================================================== */}
      <section className="relative">
        {/* Main Physical Loose-Leaf Ledger Sheet */}
        <div className="relative rounded-xl border border-stone-300/90 dark:border-zinc-700/90 bg-white dark:bg-zinc-900/95 shadow-[0_4px_18px_-8px_rgba(24,24,27,0.12),inset_0_1px_0_rgba(255,255,255,0.9)] dark:shadow-[0_6px_22px_-8px_rgba(0,0,0,0.55)] overflow-hidden">
          {/* Left Loose-Leaf Binder Punch Margin Strip (Desktop) */}
          <div
            aria-hidden="true"
            className="pointer-events-none hidden sm:flex flex-col items-center justify-around py-14 absolute inset-y-0 left-0 w-[26px] bg-[#F7F6F3] dark:bg-zinc-950/60 border-r-[3px] border-double border-[#D65427]/30 dark:border-[#EE7C52]/25 z-10"
          >
            {[0, 1, 2, 3, 4, 5].map((hole) => (
              <span
                key={hole}
                className="size-[9px] rounded-full bg-[#FAFAFA] dark:bg-[#111113] border border-stone-300/85 dark:border-zinc-700 shadow-[inset_0_1.5px_2px_rgba(0,0,0,0.2)]"
              />
            ))}
          </div>

          <div className="sm:pl-[26px]">
            {/* Integrated Editorial Ledger Top Header: Underlined Tabs + Right Export Keys */}
            <div className="px-4 sm:px-5 border-b border-stone-200/85 dark:border-zinc-800 bg-[#FAF9F7] dark:bg-zinc-900 flex items-center justify-between gap-3 flex-wrap">
              <div className="flex items-center gap-5">
                <button
                  type="button"
                  onClick={() => setSubTab('tracks')}
                  className={cn(
                    'relative inline-flex items-center gap-2 py-3 text-[13px] font-semibold transition-colors cursor-pointer select-none',
                    subTab === 'tracks'
                      ? 'text-stone-950 dark:text-zinc-50'
                      : 'text-stone-400 dark:text-zinc-500 hover:text-stone-700 dark:hover:text-zinc-300',
                  )}
                >
                  <span>{t('history.tracks')}</span>
                  <span
                    className={cn(
                      'font-mono text-[11px] font-medium tabular-nums',
                      subTab === 'tracks'
                        ? 'text-stone-500 dark:text-zinc-400'
                        : 'text-stone-400/80 dark:text-zinc-600',
                    )}
                  >
                    {totalMappings.toLocaleString()}
                  </span>
                  {subTab === 'tracks' && (
                    <span className="absolute inset-x-0 -bottom-px h-[2px] bg-[#D65427] rounded-full" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => setSubTab('runs')}
                  className={cn(
                    'relative inline-flex items-center gap-2 py-3 text-[13px] font-semibold transition-colors cursor-pointer select-none',
                    subTab === 'runs'
                      ? 'text-stone-950 dark:text-zinc-50'
                      : 'text-stone-400 dark:text-zinc-500 hover:text-stone-700 dark:hover:text-zinc-300',
                  )}
                >
                  <span>{t('history.allRunsTab')}</span>
                  <span
                    className={cn(
                      'font-mono text-[11px] font-medium tabular-nums',
                      subTab === 'runs'
                        ? 'text-stone-500 dark:text-zinc-400'
                        : 'text-stone-400/80 dark:text-zinc-600',
                    )}
                  >
                    {filteredRuns.length}
                  </span>
                  {subTab === 'runs' && (
                    <span className="absolute inset-x-0 -bottom-px h-[2px] bg-[#D65427] rounded-full" />
                  )}
                </button>
              </div>

              {subTab === 'tracks' && totalMappings > 0 && (
                <div className="flex items-center gap-1.5 py-2">
                  <button
                    type="button"
                    disabled={exporting}
                    onClick={() => void handleExportCsv()}
                    className="h-7 px-2.5 rounded-md border border-stone-200/95 dark:border-zinc-700 bg-white dark:bg-zinc-800 hover:bg-stone-50 dark:hover:bg-zinc-700 text-[11.5px] font-medium text-stone-600 dark:text-zinc-200 inline-flex items-center gap-1.5 shadow-[0_1px_0_rgba(0,0,0,0.05)] dark:shadow-none active:translate-y-[0.5px] transition-all cursor-pointer disabled:opacity-50"
                  >
                    <Download className="size-3 text-stone-400" />
                    <span>{t('history.exportCsv')}</span>
                  </button>
                  <button
                    type="button"
                    disabled={exporting}
                    onClick={() => void handleExportMissingMarkdown()}
                    className="h-7 px-2.5 rounded-md border border-stone-200/95 dark:border-zinc-700 bg-white dark:bg-zinc-800 hover:bg-stone-50 dark:hover:bg-zinc-700 text-[11.5px] font-medium text-stone-600 dark:text-zinc-200 inline-flex items-center gap-1.5 shadow-[0_1px_0_rgba(0,0,0,0.05)] dark:shadow-none active:translate-y-[0.5px] transition-all cursor-pointer disabled:opacity-50"
                  >
                    <span>{t('history.exportUnmatchedShort')}</span>
                  </button>
                </div>
              )}
            </div>

            {/* Single-Row Tactile Filter & Search Bar */}
            <div className="px-4 py-2.5 sm:px-5 border-b border-stone-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900/95 flex flex-wrap items-center justify-between gap-2.5">
              {/* Left: Rule Selector + Tactile Keycap Status Filters */}
              <div className="flex flex-wrap items-center gap-2">
                <div className="w-[168px]">
                  <Select
                    size="sm"
                    value={ruleFilter}
                    onChange={(e) => setRuleFilter(e.target.value)}
                  >
                    <option value="">{t('history.allRulesShort')}</option>
                    {rules.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                      </option>
                    ))}
                  </Select>
                </div>

                {subTab === 'tracks' && (
                  <div className="flex items-center gap-1 flex-wrap">
                    {statusChips.map((chip) => {
                      const active = statusFilter === chip.value;
                      return (
                        <button
                          key={chip.value || 'all'}
                          type="button"
                          onClick={() => setStatusFilter(chip.value)}
                          className={cn(
                            'h-7 px-2.5 rounded-md text-[11.5px] font-medium border transition-all cursor-pointer select-none',
                            active
                              ? 'bg-[#191B1F] dark:bg-zinc-100 border-[#191B1F] dark:border-zinc-100 text-white dark:text-zinc-950 shadow-[inset_0_1px_2px_rgba(0,0,0,0.45)]'
                              : 'bg-white dark:bg-zinc-800/80 border-stone-200/95 dark:border-zinc-700 text-stone-600 dark:text-zinc-400 hover:border-stone-300 dark:hover:border-zinc-600 hover:text-stone-900 dark:hover:text-zinc-100 shadow-[0_1px_0_rgba(0,0,0,0.05),inset_0_1px_0_rgba(255,255,255,0.9)] dark:shadow-none active:translate-y-[0.5px]',
                          )}
                        >
                          {chip.label}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Right: Recessed Ledger Search Input */}
              {subTab === 'tracks' && (
                <div className="relative w-full sm:w-[210px]">
                  <Search className="size-3.5 text-stone-400 dark:text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={searchText}
                    onChange={(e) => setSearchText(e.target.value)}
                    placeholder={t('history.searchShort')}
                    className="w-full h-8 pl-8 pr-7 rounded-md bg-stone-50/90 dark:bg-zinc-950 border border-stone-200/95 dark:border-zinc-800 shadow-[inset_0_1px_2px_rgba(0,0,0,0.04)] text-[12px] text-stone-900 dark:text-zinc-100 placeholder:text-stone-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-stone-400 dark:focus:border-zinc-600 focus:bg-white dark:focus:bg-zinc-900 transition-colors"
                  />
                  {searchText && (
                    <button
                      type="button"
                      onClick={() => setSearchText('')}
                      aria-label={t('common.clear')}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-stone-400 hover:text-stone-700 dark:hover:text-zinc-200 cursor-pointer"
                    >
                      <X className="size-3" />
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Sub-Tab 1: Per-Track Audit Ledger Sheet */}
            {subTab === 'tracks' && (
              <>
                {mappings.length === 0 ? (
                  <EmptyState
                    compact
                    illustration={<HistoryTimelineEmblem className="size-12" />}
                    title={t('history.noMatchingTrackRecords')}
                    description={t('history.onceAPlaylistSync')}
                  />
                ) : (
                  <>
                    <div className="overflow-x-auto">
                      <table className="w-full border-collapse text-left">
                        <thead>
                          <tr className="bg-[#F6F5F1] dark:bg-zinc-950/60 border-b-[3px] border-double border-stone-300/90 dark:border-zinc-700">
                            <th className="w-10 pl-4 pr-1 py-2 text-[10.5px] font-mono font-medium text-stone-400 dark:text-zinc-500 whitespace-nowrap">
                              #
                            </th>
                            <th className="px-3 py-2 text-[11px] font-mono font-medium tracking-wide text-stone-500 dark:text-zinc-400 whitespace-nowrap">
                              {t('common.sourceTrack')}
                            </th>
                            <th className="px-3 py-2 text-[11px] font-mono font-medium tracking-wide text-stone-500 dark:text-zinc-400 whitespace-nowrap">
                              {t('history.targetMatch')}
                            </th>
                            <th className="px-3 py-2 text-[11px] font-mono font-medium tracking-wide text-stone-500 dark:text-zinc-400 whitespace-nowrap">
                              {t('history.statusScore')}
                            </th>
                            <th className="px-3 py-2 text-[11px] font-mono font-medium tracking-wide text-stone-500 dark:text-zinc-400 whitespace-nowrap">
                              {t('history.matchNote')}
                            </th>
                            <th className="px-4 sm:px-5 py-2 text-[11px] font-mono font-medium tracking-wide text-stone-500 dark:text-zinc-400 text-right whitespace-nowrap">
                              {t('history.syncedAt')}
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-stone-200/70 dark:divide-zinc-800/80">
                          {mappings.map((m, rowIdx) => {
                            const rule = ruleMap.get(m.ruleId);
                            const targetPlatform = m.targetTrack?.platform ?? rule?.targetPlatform;
                            const reasonText = localizeMatchReason(m.matchReason, isEn) || '—';
                            const lineNo = String((trackPage - 1) * trackPageSize + rowIdx + 1).padStart(
                              2,
                              '0',
                            );

                            return (
                              <tr
                                key={m.id}
                                className="hover:bg-[#FAF9F6] dark:hover:bg-zinc-800/40 transition-colors"
                              >
                                {/* Monospace Ledger Line Index */}
                                <td className="pl-4 pr-1 py-3 align-middle font-mono text-[11px] text-stone-400/90 dark:text-zinc-500 tabular-nums select-none">
                                  {lineNo}
                                </td>

                                {/* Source Track with Mini Vinyl-Sleeve Cover */}
                                <td className="px-3 py-3 align-middle max-w-[270px]">
                                  <div className="flex items-center gap-2.5 min-w-0">
                                    <TrackMiniCover
                                      coverUrl={m.sourceTrack.coverUrl}
                                      title={m.sourceTrack.title}
                                    />
                                    <div className="min-w-0 flex-1">
                                      <div className="flex items-center gap-1.5 min-w-0">
                                        <span
                                          className="text-[13px] font-medium text-stone-900 dark:text-zinc-100 truncate"
                                          title={m.sourceTrack.title}
                                        >
                                          {m.sourceTrack.title}
                                        </span>
                                        <VersionBadge version={m.sourceTrack.versionType} />
                                        <TrackOpenLinks track={m.sourceTrack} compact />
                                      </div>
                                      <div className="flex items-center gap-1.5 text-[11.5px] text-stone-500 dark:text-zinc-400 mt-0.5 min-w-0">
                                        <PlatformLogo
                                          platform={m.sourceTrack.platform}
                                          className="size-3 shrink-0"
                                        />
                                        <span className="truncate">
                                          {m.sourceTrack.artists.join(' / ')}
                                        </span>
                                        <span className="text-stone-300 dark:text-zinc-600">·</span>
                                        <span
                                          className="text-stone-400 dark:text-zinc-500 truncate max-w-[90px]"
                                          title={m.ruleName}
                                        >
                                          {m.ruleName}
                                        </span>
                                      </div>
                                    </div>
                                  </div>
                                </td>

                                {/* Target Match with Subtle Dotted Connector */}
                                <td className="px-3 py-3 align-middle max-w-[280px]">
                                  {m.targetTrack ? (
                                    <div className="flex items-center gap-2 min-w-0">
                                      <span
                                        aria-hidden="true"
                                        className="inline-flex items-center text-stone-300 dark:text-zinc-600 shrink-0"
                                      >
                                        <span className="w-2.5 border-t border-dashed border-stone-300 dark:border-zinc-600" />
                                        <ArrowRight className="size-3 -ml-1" />
                                      </span>
                                      <div className="min-w-0 flex-1">
                                        <div className="flex items-center gap-1.5 min-w-0">
                                          <span
                                            className="text-[13px] font-medium text-stone-900 dark:text-zinc-100 truncate"
                                            title={m.targetTrack.title}
                                          >
                                            {m.targetTrack.title}
                                          </span>
                                          <VersionBadge version={m.targetTrack.versionType} />
                                          <TrackOpenLinks track={m.targetTrack} compact />
                                        </div>
                                        <div className="flex items-center gap-1.5 text-[11.5px] text-stone-500 dark:text-zinc-400 mt-0.5 min-w-0">
                                          {targetPlatform && (
                                            <PlatformLogo
                                              platform={targetPlatform}
                                              className="size-3 shrink-0"
                                            />
                                          )}
                                          <span className="truncate">
                                            {m.targetTrack.artists.join(' / ')}
                                          </span>
                                          {m.targetTrack.durationMs ? (
                                            <>
                                              <span className="text-stone-300 dark:text-zinc-600">·</span>
                                              <span className="font-mono tabular-nums shrink-0">
                                                {formatDuration(m.targetTrack.durationMs)}
                                              </span>
                                            </>
                                          ) : null}
                                        </div>
                                      </div>
                                    </div>
                                  ) : (
                                    <div className="flex items-center gap-2 text-[12px] text-stone-400 dark:text-zinc-500">
                                      <span
                                        aria-hidden="true"
                                        className="inline-flex items-center text-stone-300 dark:text-zinc-600 shrink-0"
                                      >
                                        <span className="w-2.5 border-t border-dashed border-stone-300 dark:border-zinc-600" />
                                        <ArrowRight className="size-3 -ml-1" />
                                      </span>
                                      <span>{t('history.noTargetTrackMatched')}</span>
                                    </div>
                                  )}
                                </td>

                                {/* Framed Archival Ink-Stamp Status & Score */}
                                <td className="px-3 py-3 align-middle whitespace-nowrap">
                                  <AuditStatusScorePill
                                    status={m.status as MappingStatus}
                                    score={m.matchScore}
                                    t={t}
                                  />
                                </td>

                                {/* Localized Match Reason */}
                                <td className="px-3 py-3 align-middle max-w-[260px]">
                                  <p
                                    className="text-[12px] text-stone-500 dark:text-zinc-400 line-clamp-2 leading-relaxed"
                                    title={reasonText}
                                  >
                                    {reasonText}
                                  </p>
                                </td>

                                {/* Monospace Timestamp */}
                                <td
                                  className="px-4 sm:px-5 py-3 align-middle text-right text-[11.5px] text-stone-400 dark:text-zinc-500 font-mono tabular-nums whitespace-nowrap"
                                  title={new Date(m.lastSyncedAt).toLocaleString(locale)}
                                >
                                  {formatCompactDateTime(m.lastSyncedAt, locale)}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>

                    <PaginationBar
                      page={trackPage}
                      totalPages={totalMappingPages}
                      pageSize={trackPageSize}
                      total={totalMappings}
                      loading={loading}
                      onPageChange={setTrackPage}
                      onPageSizeChange={setTrackPageSize}
                    />
                  </>
                )}
              </>
            )}

            {/* Sub-Tab 2: All Execution Runs Ledger */}
            {subTab === 'runs' && (
              <>
                {filteredRuns.length === 0 ? (
                  <EmptyState
                    compact
                    illustration={<HistoryTimelineEmblem className="size-12" />}
                    title={t('history.noSyncRunsYet')}
                    description={t('history.triggerASyncFrom')}
                  />
                ) : (
                  <>
                    <div className="overflow-x-auto">
                      <table className="w-full border-collapse text-left">
                        <thead>
                          <tr className="bg-[#F6F5F1] dark:bg-zinc-950/60 border-b-[3px] border-double border-stone-300/90 dark:border-zinc-700">
                            <th className="px-4 sm:px-5 py-2 text-[11px] font-mono font-medium tracking-wide text-stone-500 dark:text-zinc-400 whitespace-nowrap">
                              {t('history.rule')}
                            </th>
                            <th className="px-3 py-2 text-[11px] font-mono font-medium tracking-wide text-stone-500 dark:text-zinc-400 whitespace-nowrap">
                              {t('common.status')}
                            </th>
                            <th className="px-3 py-2 text-[11px] font-mono font-medium tracking-wide text-stone-500 dark:text-zinc-400 text-right whitespace-nowrap">
                              {t('history.added')}
                            </th>
                            <th className="px-3 py-2 text-[11px] font-mono font-medium tracking-wide text-stone-500 dark:text-zinc-400 text-right whitespace-nowrap">
                              {t('history.removed')}
                            </th>
                            <th className="px-3 py-2 text-[11px] font-mono font-medium tracking-wide text-stone-500 dark:text-zinc-400 text-right whitespace-nowrap">
                              {t('common.degraded')}
                            </th>
                            <th className="px-3 py-2 text-[11px] font-mono font-medium tracking-wide text-stone-500 dark:text-zinc-400 text-right whitespace-nowrap">
                              {t('common.review')}
                            </th>
                            <th className="px-3 py-2 text-[11px] font-mono font-medium tracking-wide text-stone-500 dark:text-zinc-400 text-right whitespace-nowrap">
                              {t('common.notFound')}
                            </th>
                            <th className="px-3 py-2 text-[11px] font-mono font-medium tracking-wide text-stone-500 dark:text-zinc-400 text-right whitespace-nowrap">
                              {t('history.duration')}
                            </th>
                            <th className="px-4 sm:px-5 py-2 text-[11px] font-mono font-medium tracking-wide text-stone-500 dark:text-zinc-400 text-right whitespace-nowrap">
                              {t('history.startedAt')}
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-stone-200/70 dark:divide-zinc-800/80">
                          {pagedRuns.map((run) => {
                            const statusCfg = RUN_STATUS_META[run.status];
                            const rule = ruleMap.get(run.ruleId);
                            const isMultiSource = (rule?.sources?.length ?? 1) > 1;
                            return (
                              <tr
                                key={run.id}
                                onClick={() => {
                                  setRuleFilter(run.ruleId);
                                  setSubTab('tracks');
                                }}
                                title={t('history.viewRuleTracksTip')}
                                className="hover:bg-[#FAF9F6] dark:hover:bg-zinc-800/40 cursor-pointer transition-colors"
                              >
                                <td className="px-4 sm:px-5 py-3 align-middle max-w-[300px]">
                                  <div className="text-[13px] font-medium text-stone-900 dark:text-zinc-100 truncate">
                                    {run.ruleName ?? rule?.name ?? run.ruleId}
                                  </div>
                                  {rule && (
                                    <div className="flex items-center gap-1.5 text-[11px] text-stone-400 dark:text-zinc-500 mt-0.5">
                                      <PlatformLogo platform={rule.sourcePlatform} className="size-3" />
                                      <span>
                                        {isMultiSource
                                          ? `${rule.sources!.length}→1`
                                          : getPlatformLabel(rule.sourcePlatform, isEn)}
                                      </span>
                                      {rule.syncMode === 'BIDIRECTIONAL' ? (
                                        <ArrowLeftRight className="size-3 text-[#C94A22]" />
                                      ) : (
                                        <ArrowRight className="size-3" />
                                      )}
                                      <PlatformLogo platform={rule.targetPlatform} className="size-3" />
                                      <span>{getPlatformLabel(rule.targetPlatform, isEn)}</span>
                                    </div>
                                  )}
                                  {run.errorMessage && (
                                    <div className="text-[11.5px] text-rose-600 dark:text-rose-400 mt-1 break-words leading-snug">
                                      {localizeRunError(run.errorMessage, isEn)}
                                    </div>
                                  )}
                                </td>
                                <td className="px-3 py-3 align-middle whitespace-nowrap">
                                  <StatusDot
                                    tone={statusCfg.tone}
                                    pulse={statusCfg.pulse}
                                    label={t(statusCfg.key)}
                                  />
                                </td>
                                <td className="px-3 py-3 align-middle text-right text-[13px] font-semibold text-stone-900 dark:text-zinc-100 font-mono tabular-nums">
                                  {run.addedCount > 0 ? `+${run.addedCount}` : '0'}
                                </td>
                                <td className="px-3 py-3 align-middle text-right text-xs text-stone-500 dark:text-zinc-400 font-mono tabular-nums">
                                  {run.removedCount ? `-${run.removedCount}` : '0'}
                                </td>
                                <td
                                  className={cn(
                                    'px-3 py-3 align-middle text-right text-xs font-mono tabular-nums',
                                    run.degradedCount > 0
                                      ? 'text-[#C94A22] dark:text-[#EE7C52] font-semibold'
                                      : 'text-stone-400 dark:text-zinc-500',
                                  )}
                                >
                                  {run.degradedCount}
                                </td>
                                <td
                                  className={cn(
                                    'px-3 py-3 align-middle text-right text-xs font-mono tabular-nums',
                                    run.reviewCount > 0
                                      ? 'text-amber-600 dark:text-amber-400 font-semibold'
                                      : 'text-stone-400 dark:text-zinc-500',
                                  )}
                                >
                                  {run.reviewCount}
                                </td>
                                <td className="px-3 py-3 align-middle text-right text-xs text-stone-400 dark:text-zinc-500 font-mono tabular-nums">
                                  {run.notFoundCount}
                                </td>
                                <td className="px-3 py-3 align-middle text-right text-xs text-stone-500 dark:text-zinc-400 font-mono tabular-nums whitespace-nowrap">
                                  {formatElapsed(
                                    run.startedAt,
                                    run.finishedAt,
                                    t('history.inProgress'),
                                  )}
                                </td>
                                <td className="px-4 sm:px-5 py-3 align-middle text-right text-xs text-stone-400 dark:text-zinc-500 font-mono tabular-nums whitespace-nowrap">
                                  {formatCompactDateTime(run.startedAt, locale)}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>

                    <PaginationBar
                      page={safeRunsPage}
                      totalPages={totalRunsPages}
                      pageSize={runsPageSize}
                      total={filteredRuns.length}
                      onPageChange={setRunsPage}
                      onPageSizeChange={setRunsPageSize}
                    />
                  </>
                )}
              </>
            )}
          </div>
        </div>

        {/* Stacked Loose-Leaf Paper Depth Edge at Bottom */}
        <div
          aria-hidden="true"
          className="mx-3 h-[4px] rounded-b-lg bg-white/90 dark:bg-zinc-900/75 border-x border-b border-stone-300/80 dark:border-zinc-800 shadow-[0_2px_4px_-2px_rgba(24,24,27,0.08)]"
        />
        <div
          aria-hidden="true"
          className="mx-6 h-[3px] rounded-b-lg bg-stone-100/90 dark:bg-zinc-900/45 border-x border-b border-stone-200/90 dark:border-zinc-800/70"
        />
      </section>
    </div>
  );
});
