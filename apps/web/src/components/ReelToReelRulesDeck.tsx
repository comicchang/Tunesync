import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Copy,
  Eye,
  GitCompareArrows,
  GripVertical,
  Loader2,
  Moon,
  Pencil,
  Play,
  RotateCcw,
  Square,
  Trash2,
} from 'lucide-react';
import {
  isLocalMediaPlatform,
  isVideoPlatform,
  resolveRuleVersionPreferences,
  resolveVideoContentPriorities,
  type SyncProgressEvent,
  type SyncRuleDto,
  type SyncRunDto,
} from '@tunesync/shared';
import { getVersionPolicyLabel } from './Badges';
import { PlatformLogo } from './PlatformLogos';
import { Switch, cn } from './ui';
import type { TranslationKey } from '../lib/i18n';

interface ReelToReelRulesDeckProps {
  orderedRules: SyncRuleDto[];
  runs: SyncRunDto[];
  events: SyncProgressEvent[];
  busyRuleIds: ReadonlySet<string>;
  dryRunLoadingId: string | null;
  diffLoadingId: string | null;
  retryingNotFoundRuleId: string | null;
  draggingRuleId: string | null;
  dragOverRuleId: string | null;
  reorderingRules: boolean;
  isEn: boolean;
  locale: string;
  syncModeLabels: Record<SyncRuleDto['syncMode'], { label: string; desc: string }>;
  t: (key: TranslationKey, params?: Record<string, string | number>) => string;
  onDragStartRule: (ruleId: string) => void;
  onDragOverRule: (ruleId: string) => void;
  onDragLeaveRule: (ruleId: string) => void;
  onDropRule: (ruleId: string) => void;
  onDragEndRule: () => void;
  onMoveRuleByOffset: (index: number, delta: -1 | 1) => void;
  onToggleRule: (rule: SyncRuleDto) => void;
  onOpenDiff: (ruleId: string) => void;
  onDryRun: (ruleId: string) => void;
  onRetryNotFound: (rule: SyncRuleDto) => void;
  onSyncRule: (ruleId: string) => void;
  onCancelSyncRule: (ruleId: string) => void;
  onCloneRule: (rule: SyncRuleDto) => void;
  onEditRule: (rule: SyncRuleDto) => void;
  onDeleteRule: (rule: SyncRuleDto) => void;
}

function formatRunTimestamp(ts: number, locale: string): string {
  return new Date(ts).toLocaleString(locale, {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatRunDuration(startedAt: number, finishedAt: number | null): string {
  if (!finishedAt || finishedAt < startedAt) return '...';
  const secs = Math.max(0.1, (finishedAt - startedAt) / 1000);
  if (secs < 60) return `${secs.toFixed(1)}s`;
  const mins = Math.floor(secs / 60);
  const rem = Math.round(secs % 60);
  return `${mins}m ${rem}s`;
}

/**
 * Precision 3-spoke NAB brushed-aluminum open-reel tape hub (Revox / Nagra aesthetic).
 */
function OpenReelHub({
  spinning,
  tapeFillRatio = 0.72,
}: {
  spinning: boolean;
  tapeFillRatio?: number;
}) {
  const tapeRadius = Math.round(23 + Math.max(0.25, Math.min(1, tapeFillRatio)) * 20);
  return (
    <div className="relative size-[84px] sm:size-[94px] shrink-0 select-none">
      <svg
        viewBox="0 0 100 100"
        aria-hidden="true"
        className={cn(
          'w-full h-full drop-shadow-[0_6px_14px_rgba(0,0,0,0.55)]',
          spinning && 'animate-ts-reel-spin',
        )}
      >
        <defs>
          <linearGradient id="ts-reel-metal" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#ECEEF1" />
            <stop offset="32%" stopColor="#B8BEC6" />
            <stop offset="56%" stopColor="#E6E9ED" />
            <stop offset="82%" stopColor="#8F96A0" />
            <stop offset="100%" stopColor="#CDD2D8" />
          </linearGradient>
          <radialGradient id="ts-reel-tape" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#1B1613" />
            <stop offset="72%" stopColor="#2A211C" />
            <stop offset="100%" stopColor="#17120F" />
          </radialGradient>
          <mask id="ts-reel-cutouts">
            <circle cx="50" cy="50" r="47" fill="white" />
            {/* Three authentic NAB trapezoidal flange windows */}
            {[0, 120, 240].map((deg) => (
              <path
                key={deg}
                d="M 38 14 A 38 38 0 0 1 62 14 L 56 32 A 19 19 0 0 0 44 32 Z"
                fill="black"
                transform={`rotate(${deg} 50 50)`}
              />
            ))}
          </mask>
        </defs>

        {/* Dark ferric magnetic tape pack wound behind aluminum flange */}
        <circle cx="50" cy="50" r={tapeRadius} fill="url(#ts-reel-tape)" />
        <circle
          cx="50"
          cy="50"
          r={Math.max(20, tapeRadius - 4)}
          fill="none"
          stroke="rgba(255,255,255,0.06)"
          strokeWidth="0.7"
        />

        {/* Machined brushed-aluminum 3-spoke flange */}
        <circle
          cx="50"
          cy="50"
          r="46.5"
          fill="url(#ts-reel-metal)"
          mask="url(#ts-reel-cutouts)"
        />
        <circle
          cx="50"
          cy="50"
          r="46.5"
          fill="none"
          stroke="rgba(255,255,255,0.45)"
          strokeWidth="0.9"
        />
        <circle
          cx="50"
          cy="50"
          r="45.2"
          fill="none"
          stroke="rgba(0,0,0,0.35)"
          strokeWidth="0.6"
        />

        {/* Center NAB hub cap + 3 micro fasteners */}
        <circle cx="50" cy="50" r="16.5" fill="#232529" stroke="rgba(255,255,255,0.22)" strokeWidth="1" />
        <circle cx="50" cy="50" r="11.5" fill="url(#ts-reel-metal)" />
        <circle cx="50" cy="50" r="4.8" fill="#131416" stroke="rgba(255,255,255,0.25)" strokeWidth="0.8" />
        {[30, 150, 270].map((deg) => (
          <circle
            key={deg}
            cx="50"
            cy="36.2"
            r="1.35"
            fill="#8D939C"
            transform={`rotate(${deg} 50 50)`}
          />
        ))}
      </svg>
    </div>
  );
}

export function ReelToReelRulesDeck({
  orderedRules,
  runs,
  events,
  busyRuleIds,
  dryRunLoadingId,
  diffLoadingId,
  retryingNotFoundRuleId,
  draggingRuleId,
  dragOverRuleId,
  reorderingRules,
  isEn,
  locale,
  syncModeLabels,
  t,
  onDragStartRule,
  onDragOverRule,
  onDragLeaveRule,
  onDropRule,
  onDragEndRule,
  onMoveRuleByOffset,
  onToggleRule,
  onOpenDiff,
  onDryRun,
  onRetryNotFound,
  onSyncRule,
  onCancelSyncRule,
  onCloneRule,
  onEditRule,
  onDeleteRule,
}: ReelToReelRulesDeckProps) {
  const [selectedRuleId, setSelectedRuleId] = useState<string>(() => orderedRules[0]?.id ?? '');
  const [statusFilter, setStatusFilter] = useState<'all' | 'enabled' | 'paused'>('all');

  useEffect(() => {
    if (orderedRules.length === 0) return;
    if (!orderedRules.some((r) => r.id === selectedRuleId)) {
      setSelectedRuleId(orderedRules[0]!.id);
    }
  }, [orderedRules, selectedRuleId]);

  const enabledCount = useMemo(
    () => orderedRules.filter((r) => r.enabled).length,
    [orderedRules],
  );
  const pausedCount = orderedRules.length - enabledCount;

  const filteredRules = useMemo(() => {
    if (statusFilter === 'enabled') return orderedRules.filter((r) => r.enabled);
    if (statusFilter === 'paused') return orderedRules.filter((r) => !r.enabled);
    return orderedRules;
  }, [orderedRules, statusFilter]);

  const selectedRule =
    orderedRules.find((r) => r.id === selectedRuleId) ?? filteredRules[0] ?? orderedRules[0] ?? null;

  const selectedRuleIndex = selectedRule
    ? orderedRules.findIndex((r) => r.id === selectedRule.id)
    : -1;

  // Recent runs for selected rule (up to 4)
  const selectedRuleRuns = useMemo(() => {
    if (!selectedRule) return [];
    return runs
      .filter((run) => run.ruleId === selectedRule.id)
      .sort((a, b) => b.startedAt - a.startedAt)
      .slice(0, 4);
  }, [runs, selectedRule]);

  // Latest live progress event for selected rule
  const latestEvent = useMemo(() => {
    if (!selectedRule) return null;
    for (let i = events.length - 1; i >= 0; i--) {
      const ev = events[i]!;
      if (ev.ruleId === selectedRule.id) return ev;
    }
    return null;
  }, [events, selectedRule]);

  if (!selectedRule) return null;

  const isSelectedSyncing =
    busyRuleIds.has(selectedRule.id) || Boolean(selectedRule.isRunning);
  const isSelectedDryRunning = dryRunLoadingId === selectedRule.id;
  const isSelectedDiffLoading = diffLoadingId === selectedRule.id;
  const isSelectedRetrying = retryingNotFoundRuleId === selectedRule.id;
  const isSelectedMultiSource = (selectedRule.sources?.length ?? 1) > 1;
  const selectedSourcePlatforms = isSelectedMultiSource
    ? [...new Set(selectedRule.sources!.map((s) => s.platform))]
    : [selectedRule.sourcePlatform];
  const selectedHasCounts =
    selectedRule.sourceTrackCount != null && selectedRule.targetTrackCount != null;
  const selectedCountGap = selectedHasCounts
    ? selectedRule.sourceTrackCount! - selectedRule.targetTrackCount!
    : null;

  // Version policy summary
  const versionSummary = (() => {
    const resolved = resolveRuleVersionPreferences(selectedRule);
    const hasCustom =
      Array.isArray(selectedRule.versionPriorities) && selectedRule.versionPriorities.length > 0;
    if (!hasCustom) return getVersionPolicyLabel(selectedRule.versionPolicy, isEn);
    const chain = resolved.priorities
      .slice(0, 3)
      .map((p) => t(`rules.versionPriority.short.${p}` as TranslationKey))
      .join(' > ');
    return `${resolved.followSourceFirst ? `${t('rules.versionPriority.badgeFollow')} · ` : ''}${chain}${
      resolved.priorities.length > 3 ? '…' : ''
    }${resolved.strictOnly ? ` (${t('rules.versionPriority.badgeStrict')})` : ''}`;
  })();

  // Active filter & guard summaries
  const activeGuards: string[] = [];
  if (selectedRule.skipInstrumental) activeGuards.push(t('rules.skipInstrumental'));
  if (selectedRule.skipRemix) activeGuards.push(t('rules.skipRemix'));
  if (selectedRule.skipNonMusic) activeGuards.push(t('rules.skipNonMusic'));
  if (selectedRule.excludeKeywords?.trim()) activeGuards.push(t('rules.keywordFilter'));
  if (
    (selectedRule.syncMode === 'MIRROR' || selectedRule.syncMode === 'BIDIRECTIONAL') &&
    selectedRule.deleteCircuitRatio != null
  ) {
    activeGuards.push(
      t('rules.breaker', { ruleDeleteCircuitRatio: selectedRule.deleteCircuitRatio }),
    );
  }
  if (isVideoPlatform(selectedRule.targetPlatform) && selectedRule.videoOptions) {
    const priorities = resolveVideoContentPriorities(selectedRule.videoOptions);
    if (priorities.length > 0) {
      activeGuards.push(
        priorities
          .map((p) => t(`rules.videoOptions.modeBadge.${p}` as TranslationKey))
          .join(' > '),
      );
    }
  }

  // Live progress percentage when syncing
  const liveProgressPct =
    isSelectedSyncing &&
    latestEvent &&
    typeof latestEvent.processed === 'number' &&
    typeof latestEvent.total === 'number' &&
    latestEvent.total > 0
      ? Math.min(100, Math.round((latestEvent.processed / latestEvent.total) * 100))
      : null;

  const sourceTitleDisplay = isSelectedMultiSource
    ? selectedRule.sources!.map((s) => s.playlistName || s.playlistId).join(' + ')
    : selectedRule.sourcePlaylistName || selectedRule.sourcePlaylistId;
  const targetTitleDisplay = selectedRule.targetPlaylistName || selectedRule.targetPlaylistId;

  const latestRun = selectedRuleRuns[0] ?? null;

  // Tape spool fill balance (visual feedback reflecting relative playlist sizes)
  const maxTracks = Math.max(
    1,
    selectedRule.sourceTrackCount ?? 100,
    selectedRule.targetTrackCount ?? 100,
  );
  const leftFill = selectedRule.sourceTrackCount != null
    ? 0.45 + (selectedRule.sourceTrackCount / maxTracks) * 0.48
    : 0.72;
  const rightFill = selectedRule.targetTrackCount != null
    ? 0.45 + (selectedRule.targetTrackCount / maxTracks) * 0.48
    : 0.72;

  return (
    <div className="grid grid-cols-1 xl:grid-cols-[340px_minmax(0,1fr)] gap-4 items-start">
      {/* Left Column: High-Density Master Patch Selector List */}
      <aside className="rounded-2xl bg-white dark:bg-zinc-900/95 border border-[#E4E4E0] dark:border-zinc-800 shadow-[0_6px_20px_-14px_rgba(20,20,18,0.1)] overflow-hidden">
        <div className="px-4 py-3 border-b border-[#EEEDE9] dark:border-zinc-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <h2 className="text-[13px] font-semibold text-[#141413] dark:text-zinc-100 truncate">
              {t('rules.deckListTitle')}
            </h2>
            <span className="text-[11px] font-mono tabular-nums text-[#7C7F85] dark:text-zinc-400">
              {enabledCount}/{orderedRules.length}
            </span>
          </div>

          {pausedCount > 0 && enabledCount > 0 && (
            <div className="inline-flex items-center gap-0.5 p-0.5 rounded-lg bg-[#F3F2EE] dark:bg-zinc-800 text-[10.5px]">
              {(
                [
                  { id: 'all', label: String(orderedRules.length) },
                  { id: 'enabled', label: `${enabledCount}` },
                  { id: 'paused', label: `${pausedCount}` },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setStatusFilter(opt.id)}
                  className={cn(
                    'px-2 py-0.5 rounded-md font-mono transition-colors cursor-pointer',
                    statusFilter === opt.id
                      ? 'bg-white dark:bg-zinc-700 text-[#141413] dark:text-white font-semibold shadow-2xs'
                      : 'text-[#7A7D82] dark:text-zinc-400 hover:text-[#141413] dark:hover:text-zinc-200',
                  )}
                >
                  {opt.id === 'all'
                    ? t('rules.deckFilterAll')
                    : opt.id === 'enabled'
                      ? `${t('common.enabled')} ${opt.label}`
                      : `${t('rules.deckPaused')} ${opt.label}`}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="p-2 space-y-1 max-h-[580px] overflow-y-auto">
          {filteredRules.map((rule) => {
            const ruleIdx = orderedRules.findIndex((r) => r.id === rule.id);
            const isSelected = rule.id === selectedRule.id;
            const isSyncing = busyRuleIds.has(rule.id) || Boolean(rule.isRunning);
            const isMulti = (rule.sources?.length ?? 1) > 1;
            const srcPlatforms = isMulti
              ? [...new Set(rule.sources!.map((s) => s.platform))]
              : [rule.sourcePlatform];
            const hasCounts = rule.sourceTrackCount != null && rule.targetTrackCount != null;
            const gap = hasCounts ? rule.sourceTrackCount! - rule.targetTrackCount! : null;
            const isDragging = draggingRuleId === rule.id;
            const isDragOver = dragOverRuleId === rule.id && draggingRuleId !== rule.id;

            return (
              <div
                key={rule.id}
                draggable={orderedRules.length > 1 && !reorderingRules && statusFilter === 'all'}
                onDragStart={(e) => {
                  onDragStartRule(rule.id);
                  e.dataTransfer.effectAllowed = 'move';
                  e.dataTransfer.setData('text/plain', rule.id);
                }}
                onDragOver={(e) => {
                  if (!draggingRuleId || draggingRuleId === rule.id) return;
                  e.preventDefault();
                  e.dataTransfer.dropEffect = 'move';
                  onDragOverRule(rule.id);
                }}
                onDragLeave={() => onDragLeaveRule(rule.id)}
                onDrop={(e) => {
                  e.preventDefault();
                  onDropRule(rule.id);
                }}
                onDragEnd={onDragEndRule}
                onClick={() => setSelectedRuleId(rule.id)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setSelectedRuleId(rule.id);
                  }
                }}
                className={cn(
                  'group/item relative rounded-xl px-3 py-2.5 transition-colors cursor-pointer select-none focus:outline-none focus-visible:ring-2 focus-visible:ring-stone-400/50',
                  isSelected
                    ? 'bg-[#F2F1EC] dark:bg-zinc-800/90'
                    : 'hover:bg-[#F8F7F4] dark:hover:bg-zinc-800/45',
                  isDragging && 'opacity-45',
                  isDragOver && 'ring-1 ring-[#C94A22]',
                )}
              >
                {/* Row 1: Status dot + index + name + hover quick sync / reorder */}
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className={cn(
                      'size-2 rounded-full shrink-0 transition-colors',
                      isSyncing
                        ? 'bg-[#D94E26] animate-pulse'
                        : rule.enabled
                          ? 'bg-[#181817] dark:bg-zinc-200'
                          : 'border border-[#B6B8BC] dark:border-zinc-600 bg-transparent',
                    )}
                  />
                  <span className="text-[10.5px] font-mono tabular-nums text-[#96999E] dark:text-zinc-500 shrink-0">
                    {String(ruleIdx + 1).padStart(2, '0')}
                  </span>
                  <span
                    className={cn(
                      'text-[13px] truncate flex-1',
                      isSelected
                        ? 'font-semibold text-[#141413] dark:text-white'
                        : rule.enabled
                          ? 'font-medium text-[#2A2B2E] dark:text-zinc-200'
                          : 'font-medium text-[#8B8E94] dark:text-zinc-500',
                    )}
                    title={rule.name}
                  >
                    {rule.name}
                  </span>

                  {/* Hover quick sync / stop + reorder micro-controls */}
                  <div
                    className="flex items-center gap-0.5 shrink-0"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {orderedRules.length > 1 && statusFilter === 'all' && (
                      <span className="hidden group-hover/item:inline-flex items-center mr-0.5">
                        <button
                          type="button"
                          disabled={ruleIdx === 0 || reorderingRules}
                          onClick={() => onMoveRuleByOffset(ruleIdx, -1)}
                          aria-label={t('rules.moveUp')}
                          className="p-0.5 rounded text-[#8E9197] hover:text-[#141413] dark:hover:text-zinc-100 disabled:opacity-25 cursor-pointer"
                        >
                          <ChevronUp className="size-3" />
                        </button>
                        <button
                          type="button"
                          disabled={ruleIdx === orderedRules.length - 1 || reorderingRules}
                          onClick={() => onMoveRuleByOffset(ruleIdx, 1)}
                          aria-label={t('rules.moveDown')}
                          className="p-0.5 rounded text-[#8E9197] hover:text-[#141413] dark:hover:text-zinc-100 disabled:opacity-25 cursor-pointer"
                        >
                          <ChevronDown className="size-3" />
                        </button>
                        <GripVertical className="size-3 text-[#C2C4C8] dark:text-zinc-600 cursor-grab" />
                      </span>
                    )}

                    {isSyncing ? (
                      <button
                        type="button"
                        onClick={() => onCancelSyncRule(rule.id)}
                        title={t('rules.stopSync')}
                        aria-label={t('rules.stopSync')}
                        className="size-6 rounded-lg bg-[#D94E26]/12 text-[#C94A22] hover:bg-[#D94E26]/20 grid place-items-center transition-colors cursor-pointer"
                      >
                        <Loader2 className="size-3 animate-spin" />
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onSyncRule(rule.id)}
                        title={t('common.syncNow')}
                        aria-label={t('common.syncNow')}
                        className="size-6 rounded-lg text-[#7A7D82] hover:text-[#141413] hover:bg-black/[0.06] dark:text-zinc-400 dark:hover:text-white dark:hover:bg-white/[0.08] grid place-items-center opacity-0 group-hover/item:opacity-100 transition-all cursor-pointer"
                      >
                        <Play className="size-3 translate-x-[0.5px]" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Row 2: Platform logos + direction + interval + track parity */}
                <div className="mt-1.5 pl-4 flex items-center justify-between gap-2 text-[11px]">
                  <div className="flex items-center gap-1.5 min-w-0 text-[#6F7278] dark:text-zinc-400">
                    <span className="inline-flex items-center gap-0.5 shrink-0">
                      {srcPlatforms.slice(0, 2).map((p) => (
                        <PlatformLogo key={p} platform={p} className="size-3.5" />
                      ))}
                      {srcPlatforms.length > 2 && (
                        <span className="text-[9.5px] font-mono">+{srcPlatforms.length - 2}</span>
                      )}
                    </span>
                    {rule.syncMode === 'BIDIRECTIONAL' ? (
                      <ArrowLeftRight className="size-2.5 text-[#9A9DA2] shrink-0" />
                    ) : (
                      <ArrowRight className="size-2.5 text-[#9A9DA2] shrink-0" />
                    )}
                    <PlatformLogo platform={rule.targetPlatform} className="size-3.5 shrink-0" />
                    <span className="text-[#C8CACD] dark:text-zinc-600">·</span>
                    <span className="font-mono tabular-nums truncate">
                      {t('rules.everyM', { rulePollIntervalMinutes: rule.pollIntervalMinutes })}
                    </span>
                  </div>

                  <div className="shrink-0 font-mono tabular-nums text-[10.5px]">
                    {!rule.enabled ? (
                      <span className="text-[#9A9DA2] dark:text-zinc-500">
                        {t('rules.deckPaused')}
                      </span>
                    ) : hasCounts ? (
                      gap === 0 ? (
                        <span className="text-[#6E7177] dark:text-zinc-400">
                          {rule.sourceTrackCount}/{rule.targetTrackCount}
                        </span>
                      ) : (
                        <span className="text-[#C94A22] dark:text-[#EE8058] font-semibold">
                          {rule.sourceTrackCount}/{rule.targetTrackCount} ({gap! > 0 ? `+${gap}` : gap})
                        </span>
                      )
                    ) : (
                      <span className="text-[#9A9DA2] dark:text-zinc-500">
                        {syncModeLabels[rule.syncMode].label}
                      </span>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </aside>

      {/* Right Main Stage: Compact Revox Reel-to-Reel Master Duplicator + Policy Matrix + Recent Runs */}
      <section className="rounded-2xl bg-white dark:bg-zinc-900/95 border border-[#E4E4E0] dark:border-zinc-800 shadow-[0_10px_28px_-16px_rgba(20,20,18,0.14)] overflow-hidden min-w-0">
        {/* 1. Compact Matte-Charcoal Reel-to-Reel Tape Transport Bay */}
        <div className="relative bg-gradient-to-b from-[#1D1F22] via-[#17181B] to-[#131417] text-stone-100 px-5 sm:px-6 pt-4 pb-5 border-b border-black/40 shadow-[inset_0_2px_14px_rgba(0,0,0,0.65)] overflow-hidden">
          {/* Subtle anodized brushed grain */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 opacity-[0.12]"
            style={{
              backgroundImage:
                'repeating-linear-gradient(0deg, rgba(255,255,255,0.16) 0px, rgba(255,255,255,0.16) 1px, transparent 1px, transparent 3px)',
            }}
          />

          {/* Top Deck Micro-Header: Channel Index + Rule Title + Power Switch */}
          <div className="relative z-10 flex items-center justify-between gap-3 mb-4">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="px-1.5 py-0.5 rounded bg-white/[0.08] border border-white/[0.1] text-[10px] font-mono tracking-wider text-stone-300 shrink-0">
                CH {String(selectedRuleIndex + 1).padStart(2, '0')}
              </span>
              <h3
                className="text-[15px] sm:text-[16px] font-semibold tracking-tight text-white truncate"
                title={selectedRule.name}
              >
                {selectedRule.name}
              </h3>
              {isSelectedMultiSource && (
                <span className="hidden sm:inline-flex px-1.5 py-0.5 rounded bg-white/[0.07] text-[10px] font-mono text-stone-300 shrink-0">
                  {t('rules.multiSource1', { sourcesLength: selectedRule.sources!.length })}
                </span>
              )}
            </div>

            <div className="flex items-center gap-2.5 shrink-0">
              <span
                className={cn(
                  'text-[10.5px] font-mono tracking-wider uppercase',
                  isSelectedSyncing
                    ? 'text-[#F07A50]'
                    : selectedRule.enabled
                      ? 'text-stone-300'
                      : 'text-stone-500',
                )}
              >
                {isSelectedSyncing
                  ? liveProgressPct != null
                    ? `${liveProgressPct}%`
                    : t('app.syncing')
                  : selectedRule.enabled
                    ? t('common.enabled')
                    : t('rules.deckPaused')}
              </span>
              <Switch
                size="sm"
                checked={selectedRule.enabled}
                onChange={() => onToggleRule(selectedRule)}
                aria-label={
                  selectedRule.enabled
                    ? t('rules.clickToPauseScheduled')
                    : t('rules.clickToEnableScheduled')
                }
              />
            </div>
          </div>

          {/* Compact Dual-Reel & Center Magnetic Head Bridge Assembly */}
          <div className="relative z-10 grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_minmax(190px,225px)_minmax(0,1fr)] items-center gap-4">
            {/* Left: Source Master Reel */}
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="relative shrink-0">
                <OpenReelHub spinning={isSelectedSyncing} tapeFillRatio={leftFill} />
                <span className="absolute -bottom-1 -right-1 size-7 rounded-lg bg-[#222428] border border-white/15 shadow-md grid place-items-center">
                  <PlatformLogo platform={selectedSourcePlatforms[0]!} className="size-4" />
                </span>
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-[9.5px] font-mono tracking-[0.14em] uppercase text-stone-400">
                  {isSelectedMultiSource
                    ? t('rules.sources', { sourcesLength: selectedRule.sources!.length })
                    : 'SOURCE'}
                </div>
                <div
                  className="text-[13px] font-semibold text-stone-100 truncate mt-0.5"
                  title={sourceTitleDisplay}
                >
                  {sourceTitleDisplay}
                </div>
                <div className="mt-1 flex items-center gap-1.5 text-[11px] font-mono tabular-nums text-stone-400">
                  {selectedRule.sourceTrackCount != null && (
                    <span className="text-stone-200">
                      {t('recordRoom.trackCountUnit', { count: selectedRule.sourceTrackCount })}
                    </span>
                  )}
                  {isSelectedMultiSource && (
                    <span className="inline-flex items-center gap-1">
                      {selectedSourcePlatforms.map((p) => (
                        <PlatformLogo key={p} platform={p} className="size-3" />
                      ))}
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* Center: Magnetic Tape Path + Guide Rollers + Read/Write Head Bridge */}
            <div className="relative flex flex-col items-center justify-center">
              {/* Tensioned magnetic tape ribbon + chrome guide rollers */}
              <svg
                viewBox="0 0 220 26"
                aria-hidden="true"
                className="w-full h-5 mb-1.5 hidden md:block overflow-visible"
              >
                <path
                  d="M 0 18 L 28 18 Q 38 18 44 10 L 176 10 Q 182 18 192 18 L 220 18"
                  fill="none"
                  stroke={isSelectedSyncing ? '#DE5526' : selectedRule.enabled ? '#72767E' : '#3E4147'}
                  strokeWidth={isSelectedSyncing ? '2' : '1.5'}
                  strokeDasharray={selectedRule.enabled ? undefined : '4 4'}
                />
                {/* Left & Right machined stainless guide rollers */}
                <circle cx="34" cy="15" r="5" fill="#B8BEC6" stroke="#18191C" strokeWidth="1.5" />
                <circle cx="34" cy="15" r="1.8" fill="#232529" />
                <circle cx="186" cy="15" r="5" fill="#B8BEC6" stroke="#18191C" strokeWidth="1.5" />
                <circle cx="186" cy="15" r="1.8" fill="#232529" />
              </svg>

              {/* Brushed-Metal Read/Write Head Bridge Readout */}
              <div className="w-full rounded-xl bg-gradient-to-b from-[#282B30] to-[#1D1F23] border border-white/[0.12] px-3 py-2 text-center shadow-[0_6px_14px_rgba(0,0,0,0.45),inset_0_1px_0_rgba(255,255,255,0.12)]">
                <div className="flex items-center justify-center gap-1.5 text-[11px] font-medium text-stone-100">
                  {selectedRule.syncMode === 'BIDIRECTIONAL' ? (
                    <ArrowLeftRight className="size-3 text-[#EC7246] shrink-0" />
                  ) : (
                    <ArrowRight className="size-3 text-stone-300 shrink-0" />
                  )}
                  <span className="truncate">{syncModeLabels[selectedRule.syncMode].label}</span>
                </div>

                {isSelectedSyncing ? (
                  <div className="mt-1.5 space-y-1">
                    <div className="h-1 w-full rounded-full bg-white/10 overflow-hidden">
                      <div
                        className="h-full bg-[#DE5526] rounded-full transition-all duration-300"
                        style={{ width: `${liveProgressPct ?? 35}%` }}
                      />
                    </div>
                    <div className="text-[10px] font-mono text-stone-400 truncate">
                      {latestEvent?.trackTitle ||
                        latestEvent?.message ||
                        t('app.syncing')}
                    </div>
                  </div>
                ) : (
                  <div
                    className={cn(
                      'mt-0.5 text-[10.5px] font-mono tabular-nums truncate',
                      !selectedRule.enabled
                        ? 'text-stone-500'
                        : selectedHasCounts && selectedCountGap !== 0
                          ? 'text-[#F0865E] font-semibold'
                          : 'text-stone-400',
                    )}
                  >
                    {!selectedRule.enabled
                      ? t('rules.deckPaused')
                      : selectedHasCounts
                        ? selectedCountGap === 0
                          ? t('rules.inSync')
                          : selectedCountGap! > 0
                            ? t('rules.source2', { countGap: selectedCountGap! })
                            : t('rules.target2', { absCountGap: Math.abs(selectedCountGap!) })
                        : t('rules.everyM', {
                            rulePollIntervalMinutes: selectedRule.pollIntervalMinutes,
                          })}
                  </div>
                )}
              </div>
            </div>

            {/* Right: Target Copy Reel */}
            <div className="flex items-center md:flex-row-reverse gap-3.5 min-w-0 md:text-right">
              <div className="relative shrink-0">
                <OpenReelHub spinning={isSelectedSyncing} tapeFillRatio={rightFill} />
                <span className="absolute -bottom-1 -left-1 md:left-auto md:-left-1 size-7 rounded-lg bg-[#222428] border border-white/15 shadow-md grid place-items-center">
                  <PlatformLogo platform={selectedRule.targetPlatform} className="size-4" />
                </span>
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-[9.5px] font-mono tracking-[0.14em] uppercase text-stone-400">
                  TARGET
                </div>
                <div
                  className="text-[13px] font-semibold text-stone-100 truncate mt-0.5"
                  title={targetTitleDisplay}
                >
                  {targetTitleDisplay}
                </div>
                <div className="mt-1 text-[11px] font-mono tabular-nums text-stone-200">
                  {selectedRule.targetTrackCount != null
                    ? t('recordRoom.trackCountUnit', { count: selectedRule.targetTrackCount })
                    : selectedRule.targetPlaylistId}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* 2. Full Policy & Spec Matrix (Clean Architectural 4-Column Hairline Strip) */}
        <div className="px-5 sm:px-6 py-3.5 border-b border-[#EEEDE9] dark:border-zinc-800 bg-white dark:bg-zinc-900">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-y-3 gap-x-5">
            <div className="min-w-0">
              <div className="text-[10.5px] text-[#8A8D93] dark:text-zinc-500">
                {t('rules.deckScheduleLabel')}
              </div>
              <div className="mt-0.5 text-[12.5px] font-medium text-[#181817] dark:text-zinc-100 flex items-center gap-1.5 flex-wrap">
                <span className="font-mono tabular-nums">
                  {t('rules.everyM', { rulePollIntervalMinutes: selectedRule.pollIntervalMinutes })}
                </span>
                {selectedRule.idleSyncOnly && (
                  <span className="inline-flex items-center gap-0.5 text-[11px] font-mono text-[#6B6E74] dark:text-zinc-400">
                    <Moon className="size-3" />
                    {selectedRule.idleStartTime || '00:00'}–{selectedRule.idleEndTime || '07:00'}
                  </span>
                )}
              </div>
            </div>

            <div className="min-w-0">
              <div className="text-[10.5px] text-[#8A8D93] dark:text-zinc-500">
                {t('rules.deckVersionLabel')}
              </div>
              <div
                className="mt-0.5 text-[12.5px] font-medium text-[#181817] dark:text-zinc-100 truncate"
                title={versionSummary}
              >
                {versionSummary}
              </div>
            </div>

            <div className="min-w-0">
              <div className="text-[10.5px] text-[#8A8D93] dark:text-zinc-500">
                {t('rules.deckFiltersLabel')}
              </div>
              <div
                className="mt-0.5 text-[12.5px] font-medium text-[#181817] dark:text-zinc-100 truncate"
                title={activeGuards.join(' · ')}
              >
                {activeGuards.length > 0 ? activeGuards.join(' · ') : t('rules.deckDefaultPolicy')}
              </div>
            </div>

            <div className="min-w-0">
              <div className="text-[10.5px] text-[#8A8D93] dark:text-zinc-500">
                {t('rules.deckLastRunLabel')}
              </div>
              <div className="mt-0.5 text-[12.5px] font-mono tabular-nums text-[#181817] dark:text-zinc-100 truncate">
                {latestRun ? (
                  <span className="inline-flex items-center gap-1.5">
                    <span>{formatRunTimestamp(latestRun.startedAt, locale)}</span>
                    <span
                      className={cn(
                        'text-[11px]',
                        latestRun.status === 'FAILED'
                          ? 'text-rose-600 dark:text-rose-400'
                          : latestRun.addedCount > 0
                            ? 'text-[#C94A22] dark:text-[#EE8058]'
                            : 'text-[#6E7177] dark:text-zinc-400',
                      )}
                    >
                      +{latestRun.addedCount}
                    </span>
                  </span>
                ) : (
                  <span className="font-sans text-[#9A9DA2] dark:text-zinc-500">
                    {t('history.noSyncRunsYet')}
                  </span>
                )}
              </div>
            </div>
          </div>

          {selectedRule.notes?.trim() && (
            <div className="mt-2.5 pt-2.5 border-t border-[#F3F2EE] dark:border-zinc-800/80 text-xs text-[#6B6E74] dark:text-zinc-400 truncate">
              {t('rules.notes')}
              {selectedRule.notes}
            </div>
          )}
        </div>

        {/* 3. Studio Transport Action Rail */}
        <div className="px-5 sm:px-6 py-3 border-b border-[#EEEDE9] dark:border-zinc-800 bg-[#FAFAF8]/80 dark:bg-zinc-900/60 flex items-center justify-between gap-2.5 flex-wrap">
          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              disabled={isSelectedDiffLoading}
              onClick={() => onOpenDiff(selectedRule.id)}
              className="h-8 px-3 rounded-lg bg-white dark:bg-zinc-900 hover:bg-[#F3F2EE] dark:hover:bg-zinc-800 border border-[#DFDED9] dark:border-zinc-700 text-xs font-medium text-[#242528] dark:text-zinc-200 inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
            >
              {isSelectedDiffLoading ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <GitCompareArrows className="size-3.5 text-[#686B70] dark:text-zinc-400" />
              )}
              <span>{isSelectedDiffLoading ? t('rules.loading') : t('rules.diff')}</span>
            </button>

            <button
              type="button"
              disabled={isSelectedDryRunning}
              onClick={() => onDryRun(selectedRule.id)}
              className="h-8 px-3 rounded-lg bg-white dark:bg-zinc-900 hover:bg-[#F3F2EE] dark:hover:bg-zinc-800 border border-[#DFDED9] dark:border-zinc-700 text-xs font-medium text-[#242528] dark:text-zinc-200 inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
            >
              {isSelectedDryRunning ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <Eye className="size-3.5 text-[#686B70] dark:text-zinc-400" />
              )}
              <span>{isSelectedDryRunning ? t('rules.previewing') : t('rules.dryRun')}</span>
            </button>

            <button
              type="button"
              disabled={isSelectedSyncing || isSelectedRetrying}
              onClick={() => onRetryNotFound(selectedRule)}
              title={
                isLocalMediaPlatform(selectedRule.targetPlatform)
                  ? t('rules.triggerLocalLibraryScan')
                  : t('rules.bypassRetryCooldownAnd')
              }
              className="h-8 px-3 rounded-lg bg-white dark:bg-zinc-900 hover:bg-[#F3F2EE] dark:hover:bg-zinc-800 border border-[#DFDED9] dark:border-zinc-700 text-xs font-medium text-[#242528] dark:text-zinc-200 inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-45"
            >
              {isSelectedRetrying ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <RotateCcw className="size-3.5 text-[#686B70] dark:text-zinc-400" />
              )}
              <span>{isSelectedRetrying ? t('rules.retrying') : t('rules.backfill')}</span>
            </button>

            <span className="h-4 w-[1px] bg-[#E3E2DD] dark:bg-zinc-700 mx-1 hidden sm:inline-block" />

            <button
              type="button"
              onClick={() => onEditRule(selectedRule)}
              className="h-8 px-2.5 rounded-lg bg-white dark:bg-zinc-900 hover:bg-[#F3F2EE] dark:hover:bg-zinc-800 border border-[#DFDED9] dark:border-zinc-700 text-xs font-medium text-[#242528] dark:text-zinc-200 inline-flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <Pencil className="size-3 text-[#686B70] dark:text-zinc-400" />
              <span>{t('rules.deckEditBtn')}</span>
            </button>

            <button
              type="button"
              onClick={() => onCloneRule(selectedRule)}
              title={t('rules.duplicateAsNewRule')}
              aria-label={t('rules.duplicateRule', { ruleName: selectedRule.name })}
              className="size-8 rounded-lg bg-white dark:bg-zinc-900 hover:bg-[#F3F2EE] dark:hover:bg-zinc-800 border border-[#DFDED9] dark:border-zinc-700 text-[#686B70] hover:text-[#141413] dark:text-zinc-400 dark:hover:text-white grid place-items-center transition-colors cursor-pointer"
            >
              <Copy className="size-3.5" />
            </button>

            <button
              type="button"
              onClick={() => onDeleteRule(selectedRule)}
              title={t('rules.deleteRule2')}
              aria-label={t('rules.deleteRule', { ruleName: selectedRule.name })}
              className="size-8 rounded-lg bg-white dark:bg-zinc-900 hover:bg-rose-50 dark:hover:bg-rose-950/40 border border-[#DFDED9] dark:border-zinc-700 text-[#85888E] hover:text-rose-600 hover:border-rose-200 dark:hover:text-rose-400 grid place-items-center transition-colors cursor-pointer"
            >
              <Trash2 className="size-3.5" />
            </button>
          </div>

          {isSelectedSyncing ? (
            <button
              type="button"
              onClick={() => onCancelSyncRule(selectedRule.id)}
              className="h-8 px-4 rounded-lg bg-[#C94A22] hover:bg-[#B23F1B] text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer"
            >
              <Square className="size-3 fill-current" />
              <span>{t('rules.stopSync')}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onSyncRule(selectedRule.id)}
              className="h-8 px-4 rounded-lg bg-[#151514] hover:bg-[#262624] active:scale-[0.985] dark:bg-zinc-100 dark:hover:bg-white text-white dark:text-zinc-950 text-xs font-semibold inline-flex items-center gap-1.5 shadow-xs transition-all cursor-pointer"
            >
              <Play className="size-3 fill-current" />
              <span>{t('common.syncNow')}</span>
            </button>
          )}
        </div>

        {/* 4. Recent Sync Runs Ledger for Selected Rule */}
        <div className="px-5 sm:px-6 py-3.5 bg-white dark:bg-zinc-900">
          <div className="flex items-center justify-between gap-2 mb-2">
            <h4 className="text-[11.5px] font-semibold text-[#474A50] dark:text-zinc-300">
              {t('rules.deckRecentRunsTitle')}
            </h4>
            {selectedRuleRuns.length > 0 && (
              <span className="text-[10.5px] font-mono text-[#96999E] dark:text-zinc-500">
                {selectedRuleRuns.length}
              </span>
            )}
          </div>

          {selectedRuleRuns.length === 0 ? (
            <p className="text-xs text-[#96999E] dark:text-zinc-500 py-1.5">
              {t('rules.deckNoRunsYet')}
            </p>
          ) : (
            <div className="divide-y divide-[#F2F1ED] dark:divide-zinc-800/80">
              {selectedRuleRuns.map((run) => {
                const isFailed = run.status === 'FAILED';
                const isRunning = run.status === 'RUNNING';
                return (
                  <div
                    key={run.id}
                    className="py-2 flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      <span
                        className={cn(
                          'size-1.5 rounded-full shrink-0',
                          isRunning
                            ? 'bg-[#D94E26] animate-pulse'
                            : isFailed
                              ? 'bg-rose-500'
                              : run.status === 'PARTIAL'
                                ? 'bg-amber-500'
                                : 'bg-[#181817] dark:bg-zinc-300',
                        )}
                      />
                      <span className="font-mono tabular-nums text-[11.5px] text-[#55585E] dark:text-zinc-300 shrink-0">
                        {formatRunTimestamp(run.startedAt, locale)}
                      </span>
                      {run.dryRun && (
                        <span className="px-1.5 py-0.5 rounded bg-[#F3F2EE] dark:bg-zinc-800 text-[10px] font-medium text-[#686B70] dark:text-zinc-400 shrink-0">
                          {t('rules.dryRun')}
                        </span>
                      )}
                      {isFailed && run.errorMessage ? (
                        <span
                          className="text-rose-600 dark:text-rose-400 truncate"
                          title={run.errorMessage}
                        >
                          {run.errorMessage}
                        </span>
                      ) : (
                        <div className="flex items-center gap-2.5 font-mono tabular-nums text-[11px] text-[#6E7177] dark:text-zinc-400 truncate">
                          <span
                            className={cn(
                              run.addedCount > 0 && 'text-[#181817] dark:text-zinc-100 font-semibold',
                            )}
                          >
                            +{run.addedCount} {t('history.added')}
                          </span>
                          {(run.removedCount ?? 0) > 0 && (
                            <span>
                              -{run.removedCount} {t('history.removed')}
                            </span>
                          )}
                          {run.reviewCount > 0 && (
                            <span className="text-[#C94A22] dark:text-[#EE8058]">
                              {run.reviewCount} {t('common.review')}
                            </span>
                          )}
                          {run.notFoundCount > 0 && (
                            <span>
                              {run.notFoundCount} {t('common.notFound')}
                            </span>
                          )}
                        </div>
                      )}
                    </div>

                    <span className="font-mono tabular-nums text-[11px] text-[#96999E] dark:text-zinc-500 shrink-0">
                      {formatRunDuration(run.startedAt, run.finishedAt)}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
