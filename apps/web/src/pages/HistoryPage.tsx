import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Download,
  History,
  RefreshCw,
  Search,
  Terminal,
  Trash2,
} from 'lucide-react';
import type {
  MappingStatus,
  SyncProgressEvent,
  SyncRuleDto,
  SyncRunDto,
  SyncRunStatus,
  TrackMappingDto,
} from '@tunesync/shared';
import { api } from '../api';
import {
  localizeEventMessage,
  localizeMatchReason,
  localizeRunError,
  useI18n,
  type TranslationKey,
} from '../lib/i18n';
import {
  formatDuration,
  MappingStatusBadge,
  PlatformBadge,
  VersionBadge,
} from '../components/Badges';
import { TrackOpenLinks } from '../components/TrackOpenLinks';
import { HistoryTimelineEmblem } from '../components/EmptyIllustrations';
import {
  Button,
  Card,
  CardHeader,
  EmptyState,
  Input,
  PageHeader,
  Pill,
  SegmentedControl,
  Select,
  StatusDot,
  type SemanticTone,
} from '../components/ui';

interface Props {
  rules: SyncRuleDto[];
  runs: SyncRunDto[];
  events: SyncProgressEvent[];
  onClearEvents: () => void;
  onRefreshRuns: () => Promise<void>;
  embedded?: boolean;
}

type HistorySubTab = 'tracks' | 'runs';

const RUN_STATUS_META: Record<
  SyncRunStatus,
  { key: TranslationKey; tone: SemanticTone; pulse?: boolean }
> = {
  SUCCESS: { key: 'badges.run.SUCCESS', tone: 'success' },
  PARTIAL: { key: 'badges.run.PARTIAL', tone: 'warning' },
  FAILED: { key: 'badges.run.FAILED', tone: 'error' },
  RUNNING: { key: 'badges.run.RUNNING', tone: 'info', pulse: true },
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
    <div className="px-4 py-3 sm:px-5 border-t border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-950/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
      <div className="flex items-center gap-3 flex-wrap text-xs text-slate-500 dark:text-zinc-400">
        <span className="font-mono">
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
        <Button
          variant="secondary"
          size="xs"
          disabled={loading || page <= 1}
          onClick={() => onPageChange(page - 1)}
        >
          <ChevronLeft className="size-3.5" />
          {t('history.prev')}
        </Button>

        <div className="flex items-center gap-1 mx-0.5">
          {pageNumbers.map((item, idx) =>
            item === 'ellipsis' ? (
              <span
                key={`ellipsis-${idx}`}
                className="px-1.5 text-xs text-slate-400 dark:text-zinc-500 select-none"
              >
                …
              </span>
            ) : (
              <button
                key={item}
                type="button"
                disabled={loading}
                onClick={() => onPageChange(item)}
                className={`min-w-7 h-7 px-2 rounded-md text-xs font-mono transition-colors cursor-pointer disabled:opacity-50 ${
                  item === page
                    ? 'bg-stone-900 text-white font-medium shadow-2xs'
                    : 'text-slate-600 dark:text-zinc-300 hover:bg-slate-200/70 dark:hover:bg-zinc-800'
                }`}
              >
                {item}
              </button>
            ),
          )}
        </div>

        <Button
          variant="secondary"
          size="xs"
          disabled={loading || page >= totalPages}
          onClick={() => onPageChange(page + 1)}
        >
          {t('common.next')}
          <ChevronRight className="size-3.5" />
        </Button>
      </div>
    </div>
  );
}

export function HistoryPage({
  rules,
  runs,
  events,
  onClearEvents,
  onRefreshRuns,
  embedded = false,
}: Props) {
  const { t, isEn, locale } = useI18n();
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
  const [showTerminal, setShowTerminal] = useState(events.length > 0);
  const logContainerRef = useRef<HTMLDivElement | null>(null);
  const lastLiveReloadRef = useRef<number>(0);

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

  const loadMappings = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.getMappingsPage({
        ruleId: ruleFilter || undefined,
        status: statusFilter || undefined,
        q: debouncedSearch || undefined,
        page: trackPage,
        pageSize: trackPageSize,
      });
      setMappings(res.items);
      setTotalMappings(res.total);
      setTotalMappingPages(res.totalPages);
      if (res.page !== trackPage) {
        setTrackPage(res.page);
      }
    } catch {
      // ignore transient error
    } finally {
      setLoading(false);
    }
  }, [ruleFilter, statusFilter, debouncedSearch, trackPage, trackPageSize]);

  useEffect(() => {
    loadMappings();
  }, [loadMappings]);

  // Refresh track mappings live during sync (throttled 3s) and immediately when sync finishes
  useEffect(() => {
    const last = events[events.length - 1];
    if (!last) return;
    const now = Date.now();
    if (last.type === 'sync_finished' || last.type === 'sync_error') {
      lastLiveReloadRef.current = now;
      loadMappings();
    } else if (last.type === 'track_processed' && now - lastLiveReloadRef.current >= 3000) {
      lastLiveReloadRef.current = now;
      loadMappings();
    }
  }, [events, loadMappings]);

  // Keep live terminal scrolled to bottom on new events
  useEffect(() => {
    const el = logContainerRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [events, showTerminal]);

  const filteredRuns = ruleFilter ? runs.filter((r) => r.ruleId === ruleFilter) : runs;
  const totalRunsPages = Math.max(1, Math.ceil(filteredRuns.length / runsPageSize));
  const safeRunsPage = Math.min(runsPage, totalRunsPages);
  const pagedRuns = filteredRuns.slice(
    (safeRunsPage - 1) * runsPageSize,
    safeRunsPage * runsPageSize,
  );
  const ruleMap = new Map(rules.map((r) => [r.id, r]));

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
    const esc = (v: string) => `"${v.replace(/"/g, '""')}"`;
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

  const actionButtons = (
    <div className="flex items-center gap-2 flex-wrap">
      <Button
        variant="secondary"
        size="sm"
        onClick={() => setShowTerminal((v) => !v)}
      >
        <Terminal className="size-3.5" />
        {showTerminal
          ? t('history.hideLiveLogs')
          : t('history.liveLogs', { eventsLength: events.length > 0 ? ` (${events.length})` : '' })}
      </Button>
      <Button
        variant="secondary"
        size="sm"
        loading={loading}
        onClick={() => {
          loadMappings();
          onRefreshRuns();
        }}
      >
        {!loading && <RefreshCw className="size-3.5" />}
        {t('history.refresh')}
      </Button>
    </div>
  );

  return (
    <div className="space-y-5">
      {embedded ? (
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <p className="text-xs text-slate-500 dark:text-zinc-400">
            {t('history.inspectPerTrackMappings')}
          </p>
          {actionButtons}
        </div>
      ) : (
        <PageHeader
          title={t('history.syncHistory')}
          description={t('history.inspectPerTrackMappings')}
          actions={actionButtons}
        />
      )}

      {/* Collapsible Real-Time SSE Log Terminal (Chronological: oldest -> newest, auto-scrolls bottom) */}
      {showTerminal && (
        <div className="rounded-xl bg-slate-900 dark:bg-zinc-950 border border-slate-800 dark:border-zinc-800 text-slate-200 overflow-hidden flex flex-col shadow-xs">
          <div className="bg-slate-950/60 dark:bg-zinc-900/80 border-b border-slate-800 dark:border-zinc-800 px-4 py-2.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Terminal className="size-3.5 text-slate-400 shrink-0" />
              <span className="text-xs font-medium text-slate-100">
                {t('history.realTimeSyncLogs')}
              </span>
              <span className="text-[11px] font-mono text-slate-400">
                {t('history.eventCount', { count: events.length })}
              </span>
            </div>
            {events.length > 0 && (
              <button
                type="button"
                onClick={onClearEvents}
                className="inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-slate-100 cursor-pointer"
              >
                <Trash2 className="size-3" />
                {t('common.clear')}
              </button>
            )}
          </div>
          <div
            ref={logContainerRef}
            className="max-h-56 overflow-y-auto px-4 py-3 space-y-1.5 text-xs font-mono"
          >
            {events.length === 0 ? (
              <div className="text-slate-400">
                {t('common.waitingForSyncEvents')}
              </div>
            ) : (
              events.map((ev, idx) => (
                <div key={`${ev.timestamp}-${idx}`} className="leading-relaxed break-words">
                  <span className="text-slate-500">
                    [{new Date(ev.timestamp).toLocaleTimeString(locale)}]
                  </span>{' '}
                  {ev.processed !== undefined && ev.total !== undefined && (
                    <span className="text-[#c84d20]">
                      ({ev.processed}/{ev.total}){' '}
                    </span>
                  )}
                  <span
                    className={
                      ev.type === 'sync_error'
                        ? 'text-rose-400'
                        : ev.type === 'sync_finished'
                          ? 'text-emerald-400'
                          : 'text-slate-200'
                    }
                  >
                    {localizeEventMessage(ev.message, isEn)}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* Main Card with Sub-Tab Switcher + Filter Toolbar */}
      <Card className="overflow-hidden">
        <CardHeader
          title={
            subTab === 'tracks'
              ? t('history.trackMappings', { totalMappings })
              : t('history.syncRuns', { filteredRunsLength: filteredRuns.length })
          }
          description={
            subTab === 'tracks'
              ? t('history.detailedPerTrackStatus')
              : t('history.summaryCountsDurationAnd')
          }
          action={
            <div className="flex items-center gap-2 flex-wrap">
              {subTab === 'tracks' && totalMappings > 0 && (
                <>
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={exporting}
                    onClick={handleExportCsv}
                  >
                    <Download className="size-3.5" />
                    {t('history.exportCsv')}
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={exporting}
                    onClick={handleExportMissingMarkdown}
                  >
                    <Download className="size-3.5" />
                    {t('history.exportUnmatched')}
                  </Button>
                </>
              )}
              <SegmentedControl<HistorySubTab>
                value={subTab}
                onChange={setSubTab}
                options={[
                  { value: 'tracks', label: t('history.tracks') },
                  { value: 'runs', label: t('history.runs') },
                ]}
              />
            </div>
          }
        />

        {/* Filters */}
        <div className="px-4 py-3 sm:px-5 border-b border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-950/60 grid grid-cols-1 sm:grid-cols-12 gap-3">
          <div className="sm:col-span-4">
            <Select size="sm" value={ruleFilter} onChange={(e) => setRuleFilter(e.target.value)}>
              <option value="">{t('history.allSyncRules')}</option>
              {rules.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </Select>
          </div>

          {subTab === 'tracks' && (
            <>
              <div className="sm:col-span-3">
                <Select
                  size="sm"
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                >
                  <option value="">{t('history.allStatuses')}</option>
                  <option value="SYNCED">{t('history.syncedSynced')}</option>
                  <option value="DEGRADED">{t('history.degradedDegraded')}</option>
                  <option value="NEEDS_REVIEW">
                    {t('history.needsReviewNeedsReview')}
                  </option>
                  <option value="NOT_FOUND">
                    {t('history.notFoundNotFound')}
                  </option>
                  <option value="IGNORED">{t('history.ignoredIgnored')}</option>
                </Select>
              </div>
              <div className="sm:col-span-5 relative">
                <Search className="size-3.5 text-slate-400 dark:text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <Input
                  size="sm"
                  value={searchText}
                  onChange={(e) => setSearchText(e.target.value)}
                  placeholder={t('history.searchTitleArtistOr')}
                  className="pl-8"
                />
              </div>
            </>
          )}
        </div>

        {/* Sub-Tab 1: Per-Track Sync Mappings */}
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
                      <tr className="bg-slate-50 dark:bg-zinc-950/60 border-b border-slate-200 dark:border-zinc-800">
                        <th className="px-4 py-2.5 text-xs font-medium text-slate-500 dark:text-zinc-400 whitespace-nowrap">
                          {t('common.sourceTrack')}
                        </th>
                      <th className="px-4 py-2.5 text-xs font-medium text-slate-500 dark:text-zinc-400 whitespace-nowrap">
                        {t('history.targetMatch')}
                      </th>
                      <th className="px-4 py-2.5 text-xs font-medium text-slate-500 dark:text-zinc-400 whitespace-nowrap">
                        {t('history.statusScore')}
                      </th>
                      <th className="px-4 py-2.5 text-xs font-medium text-slate-500 dark:text-zinc-400 whitespace-nowrap">
                        {t('history.matchNote')}
                      </th>
                      <th className="px-4 py-2.5 text-xs font-medium text-slate-500 dark:text-zinc-400 text-right whitespace-nowrap">
                        {t('history.syncedAt')}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-zinc-800">
                    {mappings.map((m) => {
                      const rule = ruleMap.get(m.ruleId);
                      const targetPlatform = m.targetTrack?.platform ?? rule?.targetPlatform;
                      return (
                        <tr key={m.id} className="hover:bg-slate-50 dark:hover:bg-zinc-800/50">
                          <td className="px-4 py-3 align-top max-w-[260px]">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="text-[13px] font-medium text-slate-900 dark:text-zinc-100 break-words">
                                {m.sourceTrack.title}
                              </span>
                              <VersionBadge version={m.sourceTrack.versionType} />
                              <TrackOpenLinks track={m.sourceTrack} compact />
                            </div>
                            <div className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5 truncate">
                              {m.sourceTrack.artists.join(' / ')}
                              {m.sourceTrack.album ? ` · ${m.sourceTrack.album}` : ''}
                            </div>
                            <div className="flex items-center gap-1.5 mt-1.5">
                              <PlatformBadge platform={m.sourceTrack.platform} />
                              <span className="text-[11px] text-slate-400 dark:text-zinc-500 truncate">
                                {m.ruleName}
                              </span>
                            </div>
                          </td>

                          <td className="px-4 py-3 align-top max-w-[280px]">
                            {m.targetTrack ? (
                              <div className="space-y-1">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <ArrowRight className="size-3 text-slate-400 dark:text-zinc-500 shrink-0" />
                                  <span className="text-[13px] font-medium text-slate-900 dark:text-zinc-100 break-words">
                                    {m.targetTrack.title}
                                  </span>
                                  <VersionBadge version={m.targetTrack.versionType} />
                                  <TrackOpenLinks track={m.targetTrack} compact />
                                </div>
                                <div className="text-xs text-slate-500 dark:text-zinc-400 truncate">
                                  {m.targetTrack.artists.join(' / ')} ·{' '}
                                  <span className="font-mono">
                                    {formatDuration(m.targetTrack.durationMs)}
                                  </span>
                                </div>
                                {targetPlatform && (
                                  <div className="flex items-center gap-1.5 pt-0.5">
                                    <PlatformBadge platform={targetPlatform} />
                                    {rule?.targetPlaylistName && (
                                      <span className="text-[11px] text-slate-400 dark:text-zinc-500 truncate">
                                        {rule.targetPlaylistName}
                                      </span>
                                    )}
                                  </div>
                                )}
                              </div>
                            ) : (
                              <div className="space-y-1.5">
                                <span className="text-xs text-slate-400 dark:text-zinc-500">
                                  {t('history.noTargetTrackMatched')}
                                </span>
                                {targetPlatform && (
                                  <div className="flex items-center gap-1.5">
                                    <PlatformBadge platform={targetPlatform} />
                                    {rule?.targetPlaylistName && (
                                      <span className="text-[11px] text-slate-400 dark:text-zinc-500 truncate">
                                        {rule.targetPlaylistName}
                                      </span>
                                    )}
                                  </div>
                                )}
                              </div>
                            )}
                          </td>

                          <td className="px-4 py-3 align-top whitespace-nowrap">
                            <div className="flex flex-col items-start gap-1">
                              <MappingStatusBadge status={m.status as MappingStatus} />
                              {m.matchScore > 0 && (
                                <Pill tone="neutral" mono>
                                  {(m.matchScore * 100).toFixed(0)}%
                                </Pill>
                              )}
                            </div>
                          </td>

                          <td className="px-4 py-3 align-top max-w-[300px]">
                            <p className="text-xs text-slate-600 dark:text-zinc-400 leading-relaxed break-words">
                              {localizeMatchReason(m.matchReason, isEn) || '-'}
                            </p>
                          </td>

                          <td className="px-4 py-3 align-top text-right text-xs text-slate-500 dark:text-zinc-400 font-mono whitespace-nowrap">
                            {new Date(m.lastSyncedAt).toLocaleString(locale)}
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

        {/* Sub-Tab 2: Execution Runs */}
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
                      <tr className="bg-slate-50 dark:bg-zinc-950/60 border-b border-slate-200 dark:border-zinc-800">
                        <th className="px-4 py-2.5 text-xs font-medium text-slate-500 dark:text-zinc-400 whitespace-nowrap">
                          {t('history.rule')}
                        </th>
                      <th className="px-4 py-2.5 text-xs font-medium text-slate-500 dark:text-zinc-400 whitespace-nowrap">
                        {t('common.status')}
                      </th>
                      <th className="px-4 py-2.5 text-xs font-medium text-slate-500 dark:text-zinc-400 text-right whitespace-nowrap">
                        {t('history.added')}
                      </th>
                      <th className="px-4 py-2.5 text-xs font-medium text-slate-500 dark:text-zinc-400 text-right whitespace-nowrap">
                        {t('history.removed')}
                      </th>
                      <th className="px-4 py-2.5 text-xs font-medium text-slate-500 dark:text-zinc-400 text-right whitespace-nowrap">
                        {t('common.degraded')}
                      </th>
                      <th className="px-4 py-2.5 text-xs font-medium text-slate-500 dark:text-zinc-400 text-right whitespace-nowrap">
                        {t('common.review')}
                      </th>
                      <th className="px-4 py-2.5 text-xs font-medium text-slate-500 dark:text-zinc-400 text-right whitespace-nowrap">
                        {t('common.notFound')}
                      </th>
                      <th className="px-4 py-2.5 text-xs font-medium text-slate-500 dark:text-zinc-400 text-right whitespace-nowrap">
                        {t('history.duration')}
                      </th>
                      <th className="px-4 py-2.5 text-xs font-medium text-slate-500 dark:text-zinc-400 text-right whitespace-nowrap">
                        {t('history.startedAt')}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-zinc-800">
                    {pagedRuns.map((run) => {
                      const statusCfg = RUN_STATUS_META[run.status];
                      const rule = ruleMap.get(run.ruleId);
                      return (
                        <tr key={run.id} className="hover:bg-slate-50 dark:hover:bg-zinc-800/50">
                          <td className="px-4 py-3 align-top max-w-[300px]">
                            <div className="text-[13px] font-medium text-slate-900 dark:text-zinc-100 truncate">
                              {run.ruleName ?? run.ruleId}
                            </div>
                            {rule && (() => {
                              const isMultiSource = (rule.sources?.length ?? 1) > 1;
                              const uniqueSourcePlatforms = isMultiSource
                                ? [...new Set(rule.sources!.map((s) => s.platform))]
                                : [rule.sourcePlatform];
                              return (
                                <div className="flex items-center gap-1.5 flex-wrap mt-1">
                                  {isMultiSource ? (
                                    <>
                                      <span className="inline-flex items-center gap-1 flex-wrap">
                                        {uniqueSourcePlatforms.map((platform) => (
                                          <PlatformBadge key={platform} platform={platform} />
                                        ))}
                                      </span>
                                      <Pill tone="info" mono>
                                        {rule.sources!.length}→1
                                      </Pill>
                                    </>
                                  ) : (
                                    <PlatformBadge platform={rule.sourcePlatform} />
                                  )}
                                  <span className="inline-flex items-center gap-1.5 shrink-0">
                                    {rule.syncMode === 'BIDIRECTIONAL' ? (
                                      <ArrowLeftRight className="size-3 text-[#b9481d] dark:text-[#ee8358] shrink-0" />
                                    ) : (
                                      <ArrowRight className="size-3 text-slate-400 dark:text-zinc-500 shrink-0" />
                                    )}
                                    <PlatformBadge platform={rule.targetPlatform} />
                                  </span>
                                </div>
                              );
                            })()}
                            {run.errorMessage && (
                              <div className="text-xs text-rose-600 dark:text-rose-400 mt-1 break-words leading-relaxed">
                                {localizeRunError(run.errorMessage, isEn)}
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-3 align-top whitespace-nowrap">
                            <StatusDot
                              tone={statusCfg.tone}
                              pulse={statusCfg.pulse}
                              label={t(statusCfg.key)}
                            />
                          </td>
                          <td className="px-4 py-3 align-top text-right text-[13px] font-medium text-slate-900 dark:text-zinc-100 font-mono">
                            {run.addedCount > 0 ? `+${run.addedCount}` : '0'}
                          </td>
                          <td className="px-4 py-3 align-top text-right text-xs text-slate-500 dark:text-zinc-400 font-mono">
                            {run.removedCount ? `-${run.removedCount}` : '0'}
                          </td>
                          <td className="px-4 py-3 align-top text-right text-xs text-slate-500 dark:text-zinc-400 font-mono">
                            {run.degradedCount}
                          </td>
                          <td className="px-4 py-3 align-top text-right text-xs text-slate-500 dark:text-zinc-400 font-mono">
                            {run.reviewCount}
                          </td>
                          <td className="px-4 py-3 align-top text-right text-xs text-slate-500 dark:text-zinc-400 font-mono">
                            {run.notFoundCount}
                          </td>
                          <td className="px-4 py-3 align-top text-right text-xs text-slate-500 dark:text-zinc-400 font-mono whitespace-nowrap">
                            {formatElapsed(
                              run.startedAt,
                              run.finishedAt,
                              t('history.inProgress'),
                            )}
                          </td>
                          <td className="px-4 py-3 align-top text-right text-xs text-slate-500 dark:text-zinc-400 font-mono whitespace-nowrap">
                            {new Date(run.startedAt).toLocaleString(locale)}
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
      </Card>
    </div>
  );
}
