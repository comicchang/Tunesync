import { useMemo, useState } from 'react';
import {
  Ban,
  Check,
  Clock,
  Loader2,
  Minus,
  Pin,
  Plus,
  Radio,
  Save,
  Search,
  Sliders,
  Trash2,
  X,
} from 'lucide-react';
import type {
  AiSettings,
  DailyDiscoveryArtistAffinityDto,
  DailyDiscoveryConfigDto,
  DailyDiscoveryTargetMode,
  PlatformAccountDto,
  PlaylistSummary,
  SyncRuleDto,
} from '@tunesync/shared';
import { useI18n } from '../lib/i18n';
import { PlatformBadge } from './Badges';
import { ArtistVinylEmblem } from './EmptyIllustrations';
import {
  Button,
  EmptyState,
  Input,
  Select,
  Switch,
  TimePicker,
  cn,
} from './ui';

export interface DiscoveryPreferencesTabProps {
  prefsSubView: 'strategy' | 'artists';
  onChangeSubView: (view: 'strategy' | 'artists') => void;
  config: (DailyDiscoveryConfigDto & { nextRunAt: number | null }) | null;
  onChangeConfig: (next: DailyDiscoveryConfigDto & { nextRunAt: number | null }) => void;
  hasUnsavedChanges: boolean;
  savingConfig: boolean;
  onSaveConfig: () => void | Promise<void>;
  aiSettings: AiSettings | null;
  rules: SyncRuleDto[];
  writableAccounts: PlatformAccountDto[];
  quickCreateAccountId: string;
  onChangeQuickCreateAccountId: (id: string) => void;
  quickCreateName: string;
  onChangeQuickCreateName: (name: string) => void;
  quickCreateMode: DailyDiscoveryTargetMode;
  onChangeQuickCreateMode: (mode: DailyDiscoveryTargetMode) => void;
  creatingTarget: boolean;
  onQuickCreateTarget: () => void | Promise<void>;
  bindAccountId: string;
  onChangeBindAccountId: (id: string) => void;
  bindPlaylists: PlaylistSummary[];
  loadingBindPlaylists: boolean;
  bindPlaylistId: string;
  onChangeBindPlaylistId: (id: string) => void;
  bindMode: 'replace' | 'append';
  onChangeBindMode: (mode: 'replace' | 'append') => void;
  bindingTarget: boolean;
  onAddExistingTarget: () => void | Promise<void>;
  onRemoveTarget: (accountId: string, playlistId: string) => void | Promise<void>;
  artists: DailyDiscoveryArtistAffinityDto[];
  maxAffinity: number;
  totalLibraryTracks: number;
  onPinArtist: (name: string, pin: boolean) => void | Promise<void>;
  onBlockArtist: (name: string, block: boolean) => void | Promise<void>;
  onUnblockTrack: (key: string) => void | Promise<void>;
  manualBlockArtist: string;
  onChangeManualBlockArtist: (val: string) => void;
}

/** Artist portrait avatar with graceful fallback (artist portrait -> album cover -> vinyl initial). */
function ArtistPortraitAvatar({
  name,
  avatarUrl,
  coverUrl,
  pinned,
  blocked,
}: {
  name: string;
  avatarUrl?: string;
  coverUrl?: string;
  pinned: boolean;
  blocked: boolean;
}) {
  const [stage, setStage] = useState<'avatar' | 'cover' | 'fallback'>(() =>
    avatarUrl ? 'avatar' : coverUrl ? 'cover' : 'fallback',
  );

  const activeSrc =
    stage === 'avatar' ? avatarUrl : stage === 'cover' ? coverUrl : undefined;
  const initial = (name.trim().charAt(0) || '?').toUpperCase();

  if (activeSrc) {
    return (
      <div
        className={cn(
          'relative size-10 shrink-0 rounded-full overflow-hidden bg-stone-100 dark:bg-zinc-800 select-none',
          blocked
            ? 'grayscale opacity-70 ring-1 ring-stone-300 dark:ring-zinc-700'
            : pinned
              ? 'ring-2 ring-[#d99543] shadow-xs'
              : 'ring-1 ring-stone-200/90 dark:ring-zinc-700',
        )}
      >
        <img
          src={activeSrc}
          alt={name}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => {
            if (stage === 'avatar' && coverUrl && coverUrl !== avatarUrl) {
              setStage('cover');
            } else {
              setStage('fallback');
            }
          }}
          className="size-full object-cover"
        />
      </div>
    );
  }

  return (
    <div
      className={cn(
        'relative size-10 shrink-0 rounded-full flex items-center justify-center select-none',
        blocked
          ? 'bg-stone-200 dark:bg-zinc-800 ring-1 ring-stone-300 dark:ring-zinc-700'
          : 'bg-[#1a1a19] ring-1 ring-black/15 shadow-[inset_0_0_0_2px_rgba(255,255,255,0.06)]',
      )}
      style={
        blocked
          ? undefined
          : {
              backgroundImage:
                'repeating-radial-gradient(circle at center, rgba(255,255,255,0.06) 0px, rgba(255,255,255,0.06) 1px, transparent 1px, transparent 3px)',
            }
      }
    >
      <span
        className={cn(
          'size-5 rounded-full flex items-center justify-center text-[10px] font-bold leading-none',
          blocked
            ? 'bg-stone-300 text-stone-500 dark:bg-zinc-700 dark:text-zinc-400'
            : pinned
              ? 'bg-[#d99543] text-stone-950'
              : 'bg-stone-100 text-stone-800 dark:bg-zinc-200 dark:text-zinc-900',
        )}
      >
        {initial}
      </span>
    </div>
  );
}

/** Segmented analog VU affinity bar (14 precision segments). */
function AffinityVuMeter({
  percent,
  pinned,
  blocked,
}: {
  percent: number;
  pinned: boolean;
  blocked: boolean;
}) {
  const segments = 14;
  const activeCount = Math.max(1, Math.round((percent / 100) * segments));
  return (
    <div className="flex items-center gap-[3px] h-2" aria-hidden="true">
      {Array.from({ length: segments }).map((_, i) => {
        const lit = i < activeCount;
        const isPeak = i >= 11;
        return (
          <span
            key={i}
            className={cn(
              'h-full w-2.5 rounded-[2px] transition-colors',
              !lit
                ? 'bg-stone-100 dark:bg-zinc-800/90'
                : blocked
                  ? 'bg-stone-300 dark:bg-zinc-700'
                  : pinned
                    ? isPeak
                      ? 'bg-[#d85a2b]'
                      : 'bg-stone-900 dark:bg-zinc-100'
                    : isPeak
                      ? 'bg-stone-700 dark:bg-zinc-300'
                      : 'bg-stone-500/80 dark:bg-zinc-400',
            )}
          />
        );
      })}
    </div>
  );
}

export function DiscoveryPreferencesTab({
  prefsSubView,
  onChangeSubView,
  config,
  onChangeConfig,
  hasUnsavedChanges,
  savingConfig,
  onSaveConfig,
  aiSettings,
  rules,
  writableAccounts,
  quickCreateAccountId,
  onChangeQuickCreateAccountId,
  quickCreateName,
  onChangeQuickCreateName,
  quickCreateMode,
  onChangeQuickCreateMode,
  creatingTarget,
  onQuickCreateTarget,
  bindAccountId,
  onChangeBindAccountId,
  bindPlaylists,
  loadingBindPlaylists,
  bindPlaylistId,
  onChangeBindPlaylistId,
  bindMode,
  onChangeBindMode,
  bindingTarget,
  onAddExistingTarget,
  onRemoveTarget,
  artists,
  maxAffinity,
  totalLibraryTracks,
  onPinArtist,
  onBlockArtist,
  onUnblockTrack,
  manualBlockArtist,
  onChangeManualBlockArtist,
}: DiscoveryPreferencesTabProps) {
  const { t } = useI18n();
  const [connectTab, setConnectTab] = useState<'create' | 'bind'>('create');
  const [artistFilter, setArtistFilter] = useState<'all' | 'pinned' | 'blocked'>('all');
  const [artistSearch, setArtistSearch] = useState('');

  const pinnedCount = useMemo(() => artists.filter((a) => a.pinned).length, [artists]);
  const blockedArtistCount = useMemo(() => artists.filter((a) => a.blocked).length, [artists]);

  const filteredArtists = useMemo(() => {
    const q = artistSearch.trim().toLowerCase();
    return artists.filter((art) => {
      if (artistFilter === 'pinned' && !art.pinned) return false;
      if (artistFilter === 'blocked' && !art.blocked) return false;
      if (q && !art.name.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [artists, artistFilter, artistSearch]);

  const exploreRatio = config?.exploreRatio ?? 25;
  const familiarRatio = Math.max(0, 100 - exploreRatio);
  const trackCount = config?.trackCount ?? 25;
  const approxExploreTracks = Math.round((trackCount * exploreRatio) / 100);
  const approxFamiliarTracks = Math.max(0, trackCount - approxExploreTracks);
  const crossfaderPercent = Math.max(0, Math.min(100, (exploreRatio / 80) * 100));

  const clampUpdate = (
    key: 'trackCount' | 'maxPerArtist' | 'cooldownDays' | 'minArtistTracks',
    next: number,
    min: number,
    max: number,
  ) => {
    if (!config) return;
    const clamped = Math.max(min, Math.min(max, Math.round(next)));
    onChangeConfig({ ...config, [key]: clamped });
  };

  return (
    <div className="space-y-4">
      {/* Unified Studio Desk Command Header */}
      <div className="rounded-2xl bg-white dark:bg-zinc-900 border border-stone-200/90 dark:border-zinc-800 px-4 py-3 shadow-[0_1px_6px_rgba(0,0,0,0.025)] flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex items-center gap-3 flex-wrap">
          <div className="inline-flex items-center p-1 rounded-xl bg-stone-100/90 dark:bg-zinc-950 border border-stone-200/70 dark:border-zinc-800">
            <button
              type="button"
              onClick={() => onChangeSubView('strategy')}
              className={cn(
                'inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-medium transition-all cursor-pointer',
                prefsSubView === 'strategy'
                  ? 'bg-white dark:bg-zinc-800 text-stone-900 dark:text-zinc-100 font-semibold shadow-2xs ring-1 ring-stone-200/80 dark:ring-zinc-700'
                  : 'text-stone-500 dark:text-zinc-400 hover:text-stone-900 dark:hover:text-zinc-200',
              )}
            >
              <Sliders className="size-3.5" />
              <span>{t('dailyDiscovery.prefsTabDesk')}</span>
            </button>
            <button
              type="button"
              onClick={() => onChangeSubView('artists')}
              className={cn(
                'inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-medium transition-all cursor-pointer',
                prefsSubView === 'artists'
                  ? 'bg-white dark:bg-zinc-800 text-stone-900 dark:text-zinc-100 font-semibold shadow-2xs ring-1 ring-stone-200/80 dark:ring-zinc-700'
                  : 'text-stone-500 dark:text-zinc-400 hover:text-stone-900 dark:hover:text-zinc-200',
              )}
            >
              <Radio className="size-3.5" />
              <span>{t('dailyDiscovery.prefsTabArtists')}</span>
              {artists.length > 0 && (
                <span className="text-[10.5px] font-mono text-stone-400 dark:text-zinc-500 tabular-nums">
                  {artists.length}
                </span>
              )}
            </button>
          </div>

          {config && (
            <div className="hidden sm:flex items-center gap-2 text-[11.5px] text-stone-500 dark:text-zinc-400 font-mono">
              <span className="inline-flex items-center gap-1.5">
                <span
                  className={cn(
                    'size-1.5 rounded-full',
                    config.enabled ? 'bg-[#d85a2b]' : 'bg-stone-300 dark:bg-zinc-600',
                  )}
                />
                {config.enabled
                  ? t('dailyDiscovery.prefsSummaryScheduleOn', { time: config.scheduleTime })
                  : t('dailyDiscovery.prefsSummaryScheduleOff')}
              </span>
              <span className="text-stone-300 dark:text-zinc-700">·</span>
              <span>
                {t('dailyDiscovery.prefsSummaryTargets', { count: config.targets.length })}
              </span>
            </div>
          )}
        </div>

        {prefsSubView === 'strategy' && config && (
          <div className="flex items-center gap-2.5 self-end md:self-auto">
            {hasUnsavedChanges && (
              <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#b9481d] dark:text-amber-300">
                <span className="size-1.5 rounded-full bg-[#d85a2b]" />
                {t('dailyDiscovery.prefsUnsavedChanges')}
              </span>
            )}
            <Button
              variant="primary"
              size="sm"
              disabled={savingConfig}
              onClick={() => void onSaveConfig()}
              className="h-8 px-3.5 rounded-xl"
            >
              {savingConfig ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <Save className="size-3.5" />
              )}
              {t('dailyDiscovery.saveConfig')}
            </Button>
          </div>
        )}
      </div>

      {prefsSubView === 'strategy' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* LEFT 7 COLS: Studio Mixing Console */}
          {config && (
            <section className="lg:col-span-7 rounded-2xl bg-white dark:bg-zinc-900 border border-stone-200/90 dark:border-zinc-800 overflow-hidden shadow-[0_2px_12px_rgba(0,0,0,0.03)]">
              {/* Auto-Pressing Timer Strip */}
              <div className="px-5 py-4 border-b border-stone-100 dark:border-zinc-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <Switch
                    size="md"
                    checked={config.enabled}
                    onChange={(enabled) => onChangeConfig({ ...config, enabled })}
                    ariaLabel={t('dailyDiscovery.enableSchedule')}
                  />
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-stone-900 dark:text-zinc-100 leading-tight">
                      {t('dailyDiscovery.scheduleCardTitle')}
                    </div>
                    <p className="text-[11.5px] text-stone-500 dark:text-zinc-400 mt-0.5 truncate">
                      {t('dailyDiscovery.enableSchedule')}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-stone-400 dark:text-zinc-500">
                    <Clock className="size-3.5" />
                    {t('dailyDiscovery.scheduleTime')}
                  </span>
                  <div className="w-[116px]">
                    <TimePicker
                      size="sm"
                      value={config.scheduleTime}
                      disabled={!config.enabled}
                      onChange={(val) => onChangeConfig({ ...config, scheduleTime: val })}
                    />
                  </div>
                </div>
              </div>

              <div className="p-5 space-y-5">
                {/* Tactile Crossfader: Familiar vs Explore Mix Balance */}
                <div className="rounded-xl bg-stone-50/90 dark:bg-zinc-950/80 border border-stone-200/80 dark:border-zinc-800 p-4 space-y-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-stone-500 dark:text-zinc-400">
                      {t('dailyDiscovery.prefsCrossfaderTitle')}
                    </span>
                    <span className="text-[11px] font-mono text-stone-400 dark:text-zinc-500 tabular-nums">
                      {familiarRatio}% / {exploreRatio}%
                    </span>
                  </div>

                  {/* Dual Channel Readouts */}
                  <div className="grid grid-cols-2 gap-3">
                    <div className="rounded-lg bg-white dark:bg-zinc-900 border border-stone-200/75 dark:border-zinc-800 px-3 py-2">
                      <div className="flex items-baseline justify-between gap-1">
                        <span className="text-[11.5px] font-medium text-stone-600 dark:text-zinc-300">
                          {t('dailyDiscovery.prefsFamiliarLabel')}
                        </span>
                        <span className="text-base font-mono font-bold text-stone-900 dark:text-zinc-100 tabular-nums">
                          {familiarRatio}%
                        </span>
                      </div>
                      <div className="text-[10.5px] font-mono text-stone-400 dark:text-zinc-500 mt-0.5 tabular-nums">
                        {t('dailyDiscovery.prefsApproxTracks', { count: approxFamiliarTracks })}
                      </div>
                    </div>

                    <div className="rounded-lg bg-white dark:bg-zinc-900 border border-stone-200/75 dark:border-zinc-800 px-3 py-2">
                      <div className="flex items-baseline justify-between gap-1">
                        <span className="text-[11.5px] font-medium text-stone-600 dark:text-zinc-300">
                          {t('dailyDiscovery.prefsExploreLabel')}
                        </span>
                        <span className="text-base font-mono font-bold text-[#c84d20] dark:text-amber-300 tabular-nums">
                          {exploreRatio}%
                        </span>
                      </div>
                      <div className="text-[10.5px] font-mono text-stone-400 dark:text-zinc-500 mt-0.5 tabular-nums">
                        {t('dailyDiscovery.prefsApproxTracks', { count: approxExploreTracks })}
                      </div>
                    </div>
                  </div>

                  {/* Physical Horizontal Fader Slot & Machined Cap */}
                  <div className="pt-1 pb-0.5">
                    <div className="relative h-8 flex items-center">
                      {/* Recessed Rail */}
                      <div className="w-full h-2 rounded-full bg-stone-200/95 dark:bg-zinc-800 shadow-[inset_0_1px_2px_rgba(0,0,0,0.18)] overflow-hidden">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-stone-700 to-[#d85a2b] dark:from-zinc-400 dark:to-[#e26d3f] transition-[width] duration-75"
                          style={{ width: `${crossfaderPercent}%` }}
                        />
                      </div>

                      {/* Machined Fader Cap */}
                      <div
                        className="pointer-events-none absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-7 h-5.5 rounded-md bg-gradient-to-b from-white to-stone-200 dark:from-zinc-600 dark:to-zinc-800 border border-stone-400/80 dark:border-zinc-500 shadow-[0_2px_5px_rgba(0,0,0,0.18),inset_0_1px_0_rgba(255,255,255,0.9)] flex items-center justify-center gap-[3px] transition-[left] duration-75"
                        style={{ left: `${crossfaderPercent}%` }}
                      >
                        <span className="w-px h-2.5 bg-stone-400/70 dark:bg-zinc-400/60" />
                        <span className="w-[2px] h-3.5 rounded-full bg-[#d85a2b]" />
                        <span className="w-px h-2.5 bg-stone-400/70 dark:bg-zinc-400/60" />
                      </div>

                      <input
                        id="daily-explore-ratio"
                        type="range"
                        min={0}
                        max={80}
                        step={5}
                        value={exploreRatio}
                        aria-label={t('dailyDiscovery.exploreRatio')}
                        onChange={(e) =>
                          onChangeConfig({ ...config, exploreRatio: Number(e.target.value) })
                        }
                        className="absolute inset-0 w-full h-full opacity-0 cursor-ew-resize"
                      />
                    </div>

                    {/* Graduated Scale Ticks */}
                    <div className="flex items-center justify-between text-[10px] font-mono text-stone-400 dark:text-zinc-500 select-none mt-1 px-0.5 tabular-nums">
                      {[0, 20, 40, 60, 80].map((tick) => (
                        <button
                          key={tick}
                          type="button"
                          onClick={() => onChangeConfig({ ...config, exploreRatio: tick })}
                          className={cn(
                            'hover:text-stone-900 dark:hover:text-zinc-200 transition-colors cursor-pointer',
                            exploreRatio === tick && 'text-stone-900 dark:text-zinc-100 font-semibold',
                          )}
                        >
                          {tick}%
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* 2x2 Tactile Precision Parameter Cells */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {/* 1. Track Count */}
                  <div className="rounded-xl border border-stone-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900/70 p-3.5 flex flex-col justify-between gap-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-xs font-semibold text-stone-800 dark:text-zinc-200">
                          {t('dailyDiscovery.trackCount')}
                        </div>
                        <div className="text-[11px] text-stone-400 dark:text-zinc-500 mt-0.5">
                          {t('dailyDiscovery.prefsTrackCountHint')}
                        </div>
                      </div>
                      <div className="flex items-baseline gap-1 shrink-0">
                        <span className="text-xl font-mono font-bold text-stone-900 dark:text-zinc-100 tabular-nums leading-none">
                          {config.trackCount}
                        </span>
                        <span className="text-[10.5px] text-stone-400 dark:text-zinc-500">
                          {t('dailyDiscovery.prefsUnitTracks')}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1">
                        {[15, 25, 30, 50].map((val) => (
                          <button
                            key={val}
                            type="button"
                            onClick={() => clampUpdate('trackCount', val, 5, 50)}
                            className={cn(
                              'h-6 px-2 rounded-md text-[11px] font-mono tabular-nums transition-colors cursor-pointer',
                              config.trackCount === val
                                ? 'bg-stone-900 text-white dark:bg-zinc-100 dark:text-zinc-900 font-semibold'
                                : 'bg-stone-100 dark:bg-zinc-800 text-stone-600 dark:text-zinc-300 hover:bg-stone-200/80 dark:hover:bg-zinc-700',
                            )}
                          >
                            {val}
                          </button>
                        ))}
                      </div>
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => clampUpdate('trackCount', config.trackCount - 5, 5, 50)}
                          className="size-6 rounded-md border border-stone-200 dark:border-zinc-700 flex items-center justify-center text-stone-600 dark:text-zinc-300 hover:bg-stone-100 dark:hover:bg-zinc-800 cursor-pointer"
                        >
                          <Minus className="size-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => clampUpdate('trackCount', config.trackCount + 5, 5, 50)}
                          className="size-6 rounded-md border border-stone-200 dark:border-zinc-700 flex items-center justify-center text-stone-600 dark:text-zinc-300 hover:bg-stone-100 dark:hover:bg-zinc-800 cursor-pointer"
                        >
                          <Plus className="size-3" />
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* 2. Max Per Artist (5-Step Selector) */}
                  <div className="rounded-xl border border-stone-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900/70 p-3.5 flex flex-col justify-between gap-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-xs font-semibold text-stone-800 dark:text-zinc-200">
                          {t('dailyDiscovery.maxPerArtist')}
                        </div>
                        <div className="text-[11px] text-stone-400 dark:text-zinc-500 mt-0.5">
                          {t('dailyDiscovery.prefsMaxPerArtistHint')}
                        </div>
                      </div>
                      <div className="flex items-baseline gap-1 shrink-0">
                        <span className="text-xl font-mono font-bold text-stone-900 dark:text-zinc-100 tabular-nums leading-none">
                          {config.maxPerArtist}
                        </span>
                        <span className="text-[10.5px] text-stone-400 dark:text-zinc-500">
                          {t('dailyDiscovery.prefsUnitTracks')}
                        </span>
                      </div>
                    </div>

                    <div className="grid grid-cols-5 gap-1">
                      {[1, 2, 3, 4, 5].map((step) => (
                        <button
                          key={step}
                          type="button"
                          onClick={() => clampUpdate('maxPerArtist', step, 1, 5)}
                          className={cn(
                            'h-6 rounded-md text-[11px] font-mono tabular-nums transition-colors cursor-pointer',
                            config.maxPerArtist === step
                              ? 'bg-stone-900 text-white dark:bg-zinc-100 dark:text-zinc-900 font-semibold'
                              : 'bg-stone-100 dark:bg-zinc-800 text-stone-600 dark:text-zinc-300 hover:bg-stone-200/80 dark:hover:bg-zinc-700',
                          )}
                        >
                          {step}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* 3. Repeat Cooldown Days */}
                  <div className="rounded-xl border border-stone-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900/70 p-3.5 flex flex-col justify-between gap-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-xs font-semibold text-stone-800 dark:text-zinc-200">
                          {t('dailyDiscovery.cooldownDays')}
                        </div>
                        <div className="text-[11px] text-stone-400 dark:text-zinc-500 mt-0.5">
                          {t('dailyDiscovery.prefsCooldownHint')}
                        </div>
                      </div>
                      <div className="flex items-baseline gap-1 shrink-0">
                        <span className="text-xl font-mono font-bold text-stone-900 dark:text-zinc-100 tabular-nums leading-none">
                          {config.cooldownDays}
                        </span>
                        <span className="text-[10.5px] text-stone-400 dark:text-zinc-500">
                          {t('dailyDiscovery.prefsUnitDays')}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1 flex-wrap">
                        {[7, 14, 30, 60, 90].map((days) => (
                          <button
                            key={days}
                            type="button"
                            onClick={() => clampUpdate('cooldownDays', days, 1, 180)}
                            className={cn(
                              'h-6 px-1.5 rounded-md text-[11px] font-mono tabular-nums transition-colors cursor-pointer',
                              config.cooldownDays === days
                                ? 'bg-stone-900 text-white dark:bg-zinc-100 dark:text-zinc-900 font-semibold'
                                : 'bg-stone-100 dark:bg-zinc-800 text-stone-600 dark:text-zinc-300 hover:bg-stone-200/80 dark:hover:bg-zinc-700',
                            )}
                          >
                            {days}d
                          </button>
                        ))}
                      </div>
                      <div className="inline-flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => clampUpdate('cooldownDays', config.cooldownDays - 5, 1, 180)}
                          className="size-6 rounded-md border border-stone-200 dark:border-zinc-700 flex items-center justify-center text-stone-600 dark:text-zinc-300 hover:bg-stone-100 dark:hover:bg-zinc-800 cursor-pointer"
                        >
                          <Minus className="size-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => clampUpdate('cooldownDays', config.cooldownDays + 5, 1, 180)}
                          className="size-6 rounded-md border border-stone-200 dark:border-zinc-700 flex items-center justify-center text-stone-600 dark:text-zinc-300 hover:bg-stone-100 dark:hover:bg-zinc-800 cursor-pointer"
                        >
                          <Plus className="size-3" />
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* 4. Min Library Tracks Per Artist */}
                  <div className="rounded-xl border border-stone-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900/70 p-3.5 flex flex-col justify-between gap-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-xs font-semibold text-stone-800 dark:text-zinc-200">
                          {t('dailyDiscovery.minArtistTracks')}
                        </div>
                        <div className="text-[11px] text-stone-400 dark:text-zinc-500 mt-0.5">
                          {t('dailyDiscovery.prefsMinArtistHint', { count: config.minArtistTracks })}
                        </div>
                      </div>
                      <div className="flex items-baseline gap-1 shrink-0">
                        <span className="text-xl font-mono font-bold text-stone-900 dark:text-zinc-100 tabular-nums leading-none">
                          {config.minArtistTracks}
                        </span>
                        <span className="text-[10.5px] text-stone-400 dark:text-zinc-500">
                          {t('dailyDiscovery.prefsUnitTracks')}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1">
                        {[1, 2, 3, 5].map((cnt) => (
                          <button
                            key={cnt}
                            type="button"
                            onClick={() => clampUpdate('minArtistTracks', cnt, 1, 20)}
                            className={cn(
                              'h-6 px-2 rounded-md text-[11px] font-mono tabular-nums transition-colors cursor-pointer',
                              config.minArtistTracks === cnt
                                ? 'bg-stone-900 text-white dark:bg-zinc-100 dark:text-zinc-900 font-semibold'
                                : 'bg-stone-100 dark:bg-zinc-800 text-stone-600 dark:text-zinc-300 hover:bg-stone-200/80 dark:hover:bg-zinc-700',
                            )}
                          >
                            {cnt}
                          </button>
                        ))}
                      </div>
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() =>
                            clampUpdate('minArtistTracks', config.minArtistTracks - 1, 1, 20)
                          }
                          className="size-6 rounded-md border border-stone-200 dark:border-zinc-700 flex items-center justify-center text-stone-600 dark:text-zinc-300 hover:bg-stone-100 dark:hover:bg-zinc-800 cursor-pointer"
                        >
                          <Minus className="size-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            clampUpdate('minArtistTracks', config.minArtistTracks + 1, 1, 20)
                          }
                          className="size-6 rounded-md border border-stone-200 dark:border-zinc-700 flex items-center justify-center text-stone-600 dark:text-zinc-300 hover:bg-stone-100 dark:hover:bg-zinc-800 cursor-pointer"
                        >
                          <Plus className="size-3" />
                        </button>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Hardware Toggle Switches Bank */}
                <div className="rounded-xl border border-stone-200/80 dark:border-zinc-800 divide-y divide-stone-100 dark:divide-zinc-800">
                  {/* Switch 1: AI Style Exploration */}
                  <div className="px-4 py-3.5 space-y-2">
                    <div className="flex items-center justify-between gap-4">
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-stone-900 dark:text-zinc-100">
                          {t('dailyDiscovery.prefsToggleAiTitle')}
                        </div>
                        <p className="text-[11px] text-stone-500 dark:text-zinc-400 mt-0.5 leading-relaxed">
                          {t('dailyDiscovery.prefsToggleAiDesc')}
                        </p>
                      </div>
                      <Switch
                        size="md"
                        checked={config.useAiExplore}
                        onChange={(useAiExplore) => onChangeConfig({ ...config, useAiExplore })}
                        ariaLabel={t('dailyDiscovery.prefsToggleAiTitle')}
                      />
                    </div>
                    {config.useAiExplore && aiSettings && (
                      <div className="text-[11px] font-mono text-stone-600 dark:text-zinc-300 bg-stone-50 dark:bg-zinc-950/70 border border-stone-200/70 dark:border-zinc-800 rounded-lg px-2.5 py-1.5 leading-relaxed">
                        {aiSettings.routing?.discovery === 'openai_compatible' &&
                        aiSettings.cloud?.enabled
                          ? t('dailyDiscovery.aiEngineCloud', {
                              model: aiSettings.cloud.model || aiSettings.model,
                            })
                          : aiSettings.routing?.discovery === 'ollama' && aiSettings.ollama?.enabled
                            ? t('dailyDiscovery.aiEngineOllama', {
                                model: aiSettings.ollama.model || aiSettings.model,
                              })
                            : t('dailyDiscovery.aiEngineUnassigned')}
                      </div>
                    )}
                  </div>

                  {/* Switch 2: Prefer Studio Originals */}
                  <div className="px-4 py-3.5 flex items-center justify-between gap-4">
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-stone-900 dark:text-zinc-100">
                        {t('dailyDiscovery.preferStudioOnly')}
                      </div>
                      <p className="text-[11px] text-stone-500 dark:text-zinc-400 mt-0.5 leading-relaxed">
                        {t('dailyDiscovery.prefsToggleStudioDesc')}
                      </p>
                    </div>
                    <Switch
                      size="md"
                      checked={config.preferStudioOnly}
                      onChange={(preferStudioOnly) =>
                        onChangeConfig({ ...config, preferStudioOnly })
                      }
                      ariaLabel={t('dailyDiscovery.preferStudioOnly')}
                    />
                  </div>

                  {/* Switch 3: Weekly Theme Rotation */}
                  <div className="px-4 py-3.5 flex items-center justify-between gap-4">
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-stone-900 dark:text-zinc-100">
                        {t('dailyDiscovery.prefsToggleRotationTitle')}
                      </div>
                      <p className="text-[11px] text-stone-500 dark:text-zinc-400 mt-0.5 leading-relaxed">
                        {t('dailyDiscovery.prefsToggleRotationDesc')}
                      </p>
                    </div>
                    <Switch
                      size="md"
                      checked={config.weeklyRotation}
                      onChange={(weeklyRotation) =>
                        onChangeConfig({ ...config, weeklyRotation })
                      }
                      ariaLabel={t('dailyDiscovery.prefsToggleRotationTitle')}
                    />
                  </div>
                </div>

                {/* Seed Playlist Scope (only when sync rules exist) */}
                {rules.length > 0 && (
                  <div className="pt-1 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <div className="text-xs font-semibold text-stone-800 dark:text-zinc-200">
                          {t('dailyDiscovery.sourceScopeTitle')}
                        </div>
                        <p className="text-[11px] text-stone-400 dark:text-zinc-500 mt-0.5">
                          {t('dailyDiscovery.sourceScopeHint')}
                        </p>
                      </div>
                      {config.sourceRuleIds.length > 0 && (
                        <button
                          type="button"
                          onClick={() => onChangeConfig({ ...config, sourceRuleIds: [] })}
                          className="text-[11px] text-stone-500 hover:text-stone-900 dark:text-zinc-400 dark:hover:text-zinc-100 underline underline-offset-2 cursor-pointer shrink-0"
                        >
                          {t('dailyDiscovery.sourceScopeAll')}
                        </button>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <button
                        type="button"
                        onClick={() => onChangeConfig({ ...config, sourceRuleIds: [] })}
                        className={cn(
                          'inline-flex items-center gap-1 h-7 px-2.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer',
                          config.sourceRuleIds.length === 0
                            ? 'bg-stone-900 text-white border-stone-900 dark:bg-zinc-100 dark:text-zinc-900 dark:border-zinc-100'
                            : 'bg-white dark:bg-zinc-900 text-stone-600 dark:text-zinc-300 border-stone-200 dark:border-zinc-800 hover:border-stone-400',
                        )}
                      >
                        {config.sourceRuleIds.length === 0 && <Check className="size-3" />}
                        {t('dailyDiscovery.sourceScopeAll')}
                      </button>
                      {rules.map((r) => {
                        const active = config.sourceRuleIds.includes(r.id);
                        return (
                          <button
                            key={r.id}
                            type="button"
                            onClick={() => {
                              const next = active
                                ? config.sourceRuleIds.filter((id) => id !== r.id)
                                : [...config.sourceRuleIds, r.id];
                              onChangeConfig({ ...config, sourceRuleIds: next });
                            }}
                            className={cn(
                              'inline-flex items-center gap-1 h-7 px-2.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer',
                              active
                                ? 'bg-stone-900 text-white border-stone-900 dark:bg-zinc-100 dark:text-zinc-900 dark:border-zinc-100'
                                : 'bg-white dark:bg-zinc-900 text-stone-600 dark:text-zinc-300 border-stone-200 dark:border-zinc-800 hover:border-stone-400',
                            )}
                          >
                            {active && <Check className="size-3" />}
                            {r.name}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            </section>
          )}

          {/* RIGHT 5 COLS: Output Patchbay (Target App Playlists) */}
          <section className="lg:col-span-5 rounded-2xl bg-white dark:bg-zinc-900 border border-stone-200/90 dark:border-zinc-800 overflow-hidden shadow-[0_2px_12px_rgba(0,0,0,0.03)]">
            {/* Header & Active Output Channels */}
            <div className="px-5 py-4 border-b border-stone-100 dark:border-zinc-800 flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-stone-900 dark:text-zinc-100">
                  {t('dailyDiscovery.targetsCardTitle')}
                </h3>
                <p className="text-[11.5px] text-stone-500 dark:text-zinc-400 mt-0.5">
                  {t('dailyDiscovery.prefsActiveOutputsTitle')}
                </p>
              </div>
              <span className="px-2 py-0.5 rounded-md bg-stone-100 dark:bg-zinc-800 text-[11px] font-mono font-semibold text-stone-600 dark:text-zinc-300 tabular-nums">
                {String(config?.targets.length ?? 0).padStart(2, '0')}
              </span>
            </div>

            <div className="p-4 space-y-2.5">
              {!config || config.targets.length === 0 ? (
                <div className="rounded-xl border border-dashed border-stone-200 dark:border-zinc-800 bg-stone-50/50 dark:bg-zinc-950/40 px-4 py-5 text-center">
                  <p className="text-xs text-stone-500 dark:text-zinc-400 leading-relaxed">
                    {t('dailyDiscovery.noTargets')}
                  </p>
                </div>
              ) : (
                config.targets.map((tg, idx) => (
                  <div
                    key={`${tg.accountId}:${tg.playlistId}`}
                    className="group flex items-center justify-between gap-3 px-3.5 py-3 rounded-xl border border-stone-200/85 dark:border-zinc-800 bg-white dark:bg-zinc-950/60 hover:border-stone-300 dark:hover:border-zinc-700 transition-colors"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      {/* Tactile Patchbay Jack Socket */}
                      <div className="flex flex-col items-center gap-1 shrink-0">
                        <span className="size-4 rounded-full bg-stone-100 dark:bg-zinc-800 border border-stone-300 dark:border-zinc-600 flex items-center justify-center">
                          <span className="size-1.5 rounded-full bg-[#d85a2b]" />
                        </span>
                        <span className="text-[9px] font-mono text-stone-400 dark:text-zinc-500 leading-none">
                          {`O${idx + 1}`}
                        </span>
                      </div>

                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <PlatformBadge platform={tg.platform} />
                          <span className="text-[13px] font-semibold text-stone-900 dark:text-zinc-100 truncate">
                            {tg.playlistName}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 text-[11px] text-stone-500 dark:text-zinc-400 flex-wrap">
                          <span className="truncate max-w-[140px]">
                            {tg.accountName || tg.accountId}
                          </span>
                          <span className="text-stone-300 dark:text-zinc-700">·</span>
                          <span>
                            {tg.mode === 'replace'
                              ? t('dailyDiscovery.modeReplace')
                              : tg.mode === 'daily_new'
                                ? t('dailyDiscovery.modeDailyNew')
                                : t('dailyDiscovery.modeAppend')}
                          </span>
                          {tg.managedByTunesync && (
                            <>
                              <span className="text-stone-300 dark:text-zinc-700">·</span>
                              <span className="text-stone-600 dark:text-zinc-300 font-medium">
                                {t('dailyDiscovery.managedBadge')}
                              </span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => void onRemoveTarget(tg.accountId, tg.playlistId)}
                      title={t('dailyDiscovery.removeTarget')}
                      className="size-7 rounded-lg flex items-center justify-center text-stone-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer shrink-0"
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  </div>
                ))
              )}
            </div>

            {/* Footer Connect New Output Workspace (Tabbed Single Form) */}
            <div className="border-t border-stone-100 dark:border-zinc-800 bg-stone-50/75 dark:bg-zinc-950/45 p-4 space-y-3.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-stone-800 dark:text-zinc-200">
                  {t('dailyDiscovery.prefsAddOutputTitle')}
                </span>
                {writableAccounts.length > 0 && (
                  <div className="inline-flex items-center p-0.5 rounded-lg bg-stone-200/65 dark:bg-zinc-800/90">
                    <button
                      type="button"
                      onClick={() => setConnectTab('create')}
                      className={cn(
                        'h-6 px-2.5 rounded-md text-[11px] font-medium transition-colors cursor-pointer',
                        connectTab === 'create'
                          ? 'bg-white dark:bg-zinc-900 text-stone-900 dark:text-zinc-100 shadow-2xs'
                          : 'text-stone-500 dark:text-zinc-400 hover:text-stone-800 dark:hover:text-zinc-200',
                      )}
                    >
                      {t('dailyDiscovery.prefsTabQuickCreate')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConnectTab('bind')}
                      className={cn(
                        'h-6 px-2.5 rounded-md text-[11px] font-medium transition-colors cursor-pointer',
                        connectTab === 'bind'
                          ? 'bg-white dark:bg-zinc-900 text-stone-900 dark:text-zinc-100 shadow-2xs'
                          : 'text-stone-500 dark:text-zinc-400 hover:text-stone-800 dark:hover:text-zinc-200',
                      )}
                    >
                      {t('dailyDiscovery.prefsTabBindEmpty')}
                    </button>
                  </div>
                )}
              </div>

              {writableAccounts.length === 0 ? (
                <p className="text-xs text-stone-600 dark:text-zinc-400 bg-white dark:bg-zinc-900 border border-stone-200/80 dark:border-zinc-800 rounded-xl p-3 leading-relaxed">
                  {t('dailyDiscovery.noWritableAccounts')}
                </p>
              ) : connectTab === 'create' ? (
                <div className="space-y-2.5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <Select
                      value={quickCreateAccountId}
                      onChange={(e) => onChangeQuickCreateAccountId(e.target.value)}
                    >
                      {writableAccounts.map((acc) => (
                        <option key={acc.id} value={acc.id}>
                          {acc.displayName} ({acc.platform})
                        </option>
                      ))}
                    </Select>
                    <Select
                      value={quickCreateMode}
                      onChange={(e) =>
                        onChangeQuickCreateMode(e.target.value as DailyDiscoveryTargetMode)
                      }
                    >
                      <option value="replace">{t('dailyDiscovery.modeReplace')}</option>
                      <option value="daily_new">{t('dailyDiscovery.modeDailyNew')}</option>
                      <option value="append">{t('dailyDiscovery.modeAppend')}</option>
                    </Select>
                  </div>
                  <div className="flex items-center gap-2">
                    <Input
                      value={quickCreateName}
                      onChange={(e) => onChangeQuickCreateName(e.target.value)}
                      placeholder={t('dailyDiscovery.quickCreateNamePlaceholder')}
                    />
                    <Button
                      variant="primary"
                      size="sm"
                      disabled={creatingTarget}
                      onClick={() => void onQuickCreateTarget()}
                      className="shrink-0 h-9 px-3.5 rounded-lg"
                    >
                      {creatingTarget ? (
                        <Loader2 className="size-3.5 animate-spin" />
                      ) : (
                        <Plus className="size-3.5" />
                      )}
                      {creatingTarget
                        ? t('dailyDiscovery.creatingTarget')
                        : t('dailyDiscovery.quickCreateBtn')}
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="space-y-2.5">
                  <p className="text-[11px] text-stone-500 dark:text-zinc-400">
                    {t('dailyDiscovery.addExistingHint')}
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <Select
                      value={bindAccountId}
                      onChange={(e) => onChangeBindAccountId(e.target.value)}
                    >
                      {writableAccounts.map((acc) => (
                        <option key={acc.id} value={acc.id}>
                          {acc.displayName} ({acc.platform})
                        </option>
                      ))}
                    </Select>
                    <Select
                      value={bindPlaylistId}
                      disabled={loadingBindPlaylists || bindPlaylists.length === 0}
                      onChange={(e) => onChangeBindPlaylistId(e.target.value)}
                    >
                      {bindPlaylists.length === 0 ? (
                        <option value="">
                          {loadingBindPlaylists ? t('common.loading') : '-'}
                        </option>
                      ) : (
                        bindPlaylists.map((pl) => (
                          <option key={pl.id} value={pl.id}>
                            {pl.name} (0)
                          </option>
                        ))
                      )}
                    </Select>
                  </div>

                  {!loadingBindPlaylists && bindPlaylists.length === 0 ? (
                    <p className="text-[11px] text-stone-500 dark:text-zinc-400 bg-white dark:bg-zinc-900 border border-stone-200/80 dark:border-zinc-800 rounded-lg px-3 py-2 leading-relaxed">
                      {t('dailyDiscovery.noEligibleEmptyPlaylists')}
                    </p>
                  ) : (
                    <div className="flex items-center gap-2">
                      <Select
                        value={bindMode}
                        onChange={(e) => onChangeBindMode(e.target.value as 'replace' | 'append')}
                        className="flex-1"
                      >
                        <option value="replace">{t('dailyDiscovery.modeReplace')}</option>
                        <option value="append">{t('dailyDiscovery.modeAppend')}</option>
                      </Select>
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={!bindPlaylistId || bindingTarget}
                        onClick={() => void onAddExistingTarget()}
                        className="shrink-0 h-9 px-3.5 rounded-lg"
                      >
                        {bindingTarget ? (
                          <Loader2 className="size-3.5 animate-spin" />
                        ) : (
                          <Plus className="size-3.5" />
                        )}
                        {bindingTarget
                          ? t('dailyDiscovery.bindingTarget')
                          : t('dailyDiscovery.addTargetBtn')}
                      </Button>
                    </div>
                  )}
                </div>
              )}
            </div>
          </section>
        </div>
      ) : (
        /* ARTIST TASTE INDEX & MUTE RACK */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* LEFT 8 COLS: Artist Affinity Index */}
          <section className="lg:col-span-8 rounded-2xl bg-white dark:bg-zinc-900 border border-stone-200/90 dark:border-zinc-800 overflow-hidden shadow-[0_2px_12px_rgba(0,0,0,0.03)]">
            <div className="px-5 py-4 border-b border-stone-100 dark:border-zinc-800 space-y-3">
              <div className="flex items-start justify-between gap-3 flex-wrap">
                <div>
                  <h3 className="text-sm font-semibold text-stone-900 dark:text-zinc-100">
                    {t('dailyDiscovery.artistsTitle')}
                  </h3>
                  <p className="text-[11.5px] text-stone-500 dark:text-zinc-400 mt-0.5">
                    {t('dailyDiscovery.artistsDesc')}
                  </p>
                </div>
                {totalLibraryTracks > 0 && (
                  <span className="text-[11px] font-mono text-stone-400 dark:text-zinc-500 shrink-0 tabular-nums">
                    {t('dailyDiscovery.indexedTracks', { count: totalLibraryTracks })}
                  </span>
                )}
              </div>

              {artists.length > 0 && (
                <div className="flex items-center justify-between gap-2.5 flex-wrap">
                  <div className="inline-flex items-center gap-1">
                    {(
                      [
                        { key: 'all', label: t('dailyDiscovery.prefsFilterAll'), count: artists.length },
                        { key: 'pinned', label: t('dailyDiscovery.prefsFilterPinned'), count: pinnedCount },
                        { key: 'blocked', label: t('dailyDiscovery.prefsFilterBlocked'), count: blockedArtistCount },
                      ] as const
                    ).map((item) => (
                      <button
                        key={item.key}
                        type="button"
                        onClick={() => setArtistFilter(item.key)}
                        className={cn(
                          'inline-flex items-center gap-1 h-7 px-2.5 rounded-lg text-xs font-medium transition-colors cursor-pointer',
                          artistFilter === item.key
                            ? 'bg-stone-900 text-white dark:bg-zinc-100 dark:text-zinc-900'
                            : 'bg-stone-100/90 dark:bg-zinc-800 text-stone-600 dark:text-zinc-300 hover:bg-stone-200/70 dark:hover:bg-zinc-700',
                        )}
                      >
                        <span>{item.label}</span>
                        <span className="text-[10.5px] font-mono opacity-70 tabular-nums">
                          {item.count}
                        </span>
                      </button>
                    ))}
                  </div>

                  <div className="relative w-full sm:w-52">
                    <Search className="pointer-events-none size-3.5 text-stone-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={artistSearch}
                      onChange={(e) => setArtistSearch(e.target.value)}
                      placeholder={t('dailyDiscovery.prefsSearchArtistPlaceholder')}
                      className="w-full h-7 pl-8 pr-7 rounded-lg bg-stone-50 dark:bg-zinc-950 border border-stone-200/90 dark:border-zinc-800 text-xs text-stone-800 dark:text-zinc-100 placeholder:text-stone-400 focus:outline-none focus:border-stone-400 dark:focus:border-zinc-600"
                    />
                    {artistSearch && (
                      <button
                        type="button"
                        onClick={() => setArtistSearch('')}
                        className="absolute right-2 top-1/2 -translate-y-1/2 text-stone-400 hover:text-stone-700 cursor-pointer"
                      >
                        <X className="size-3" />
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>

            {artists.length === 0 ? (
              <div className="p-6">
                <EmptyState
                  illustration={<ArtistVinylEmblem />}
                  title={t('dailyDiscovery.artistsTitle')}
                  description={t('dailyDiscovery.noArtistsYet')}
                />
              </div>
            ) : filteredArtists.length === 0 ? (
              <div className="px-5 py-10 text-center text-xs text-stone-400 dark:text-zinc-500">
                {t('dailyDiscovery.prefsNoMatchingArtists')}
              </div>
            ) : (
              <div className="divide-y divide-stone-100 dark:divide-zinc-800">
                {filteredArtists.map((art, idx) => {
                  const pct = Math.min(
                    100,
                    Math.max(8, Math.round((art.affinityScore / maxAffinity) * 100)),
                  );
                  return (
                    <div
                      key={`${art.name}-${idx}`}
                      className={cn(
                        'px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors hover:bg-stone-50/70 dark:hover:bg-zinc-800/35',
                        art.blocked && 'opacity-60 bg-stone-50/50 dark:bg-zinc-950/35',
                      )}
                    >
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        <span className="text-[11px] font-mono text-stone-400 dark:text-zinc-500 w-5 text-right tabular-nums shrink-0">
                          {String(idx + 1).padStart(2, '0')}
                        </span>
                        <ArtistPortraitAvatar
                          key={`${art.name}:${art.avatarUrl ?? ''}:${art.coverUrl ?? ''}`}
                          name={art.name}
                          avatarUrl={art.avatarUrl}
                          coverUrl={art.coverUrl}
                          pinned={art.pinned}
                          blocked={art.blocked}
                        />
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span
                              className={cn(
                                'text-[13.5px] font-semibold text-stone-900 dark:text-zinc-100 truncate',
                                art.blocked && 'line-through text-stone-500 dark:text-zinc-500',
                              )}
                            >
                              {art.name}
                            </span>
                            {art.pinned && (
                              <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border border-amber-200/80 dark:border-amber-900/50 text-[10px] font-medium leading-none">
                                <Pin className="size-2.5" />
                                {t('dailyDiscovery.pinned')}
                              </span>
                            )}
                            {art.blocked && (
                              <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border border-rose-200/80 dark:border-rose-900/50 text-[10px] font-medium leading-none">
                                {t('dailyDiscovery.blocked')}
                              </span>
                            )}
                            <span className="text-[11px] font-mono text-stone-400 dark:text-zinc-500 tabular-nums">
                              {t('dailyDiscovery.tracksInLib', { count: art.trackCount })}
                              {(art.recentTrackCount ?? 0) > 0
                                ? ` · ${t('dailyDiscovery.recentAddedBadge', {
                                    count: art.recentTrackCount ?? 0,
                                  })}`
                                : ''}
                              {art.starredCount > 0
                                ? ` · ${t('dailyDiscovery.starredCount', { count: art.starredCount })}`
                                : ''}
                            </span>
                          </div>

                          <div className="flex items-center gap-3">
                            <AffinityVuMeter
                              percent={pct}
                              pinned={art.pinned}
                              blocked={art.blocked}
                            />
                            {art.sampleTitles.length > 0 && (
                              <span className="text-[11px] text-stone-400 dark:text-zinc-500 truncate min-w-0">
                                {art.sampleTitles.join(' · ')}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0 self-end sm:self-center">
                        <button
                          type="button"
                          onClick={() => void onPinArtist(art.name, !art.pinned)}
                          className={cn(
                            'inline-flex items-center gap-1 h-7 px-2.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer',
                            art.pinned
                              ? 'bg-stone-900 text-white border-stone-900 dark:bg-zinc-100 dark:text-zinc-900 dark:border-zinc-100'
                              : 'bg-white dark:bg-zinc-900 text-stone-600 dark:text-zinc-300 border-stone-200 dark:border-zinc-700 hover:border-stone-400',
                          )}
                        >
                          <Pin className="size-3" />
                          {art.pinned ? t('dailyDiscovery.pinned') : t('dailyDiscovery.pin')}
                        </button>
                        <button
                          type="button"
                          onClick={() => void onBlockArtist(art.name, !art.blocked)}
                          className={cn(
                            'inline-flex items-center gap-1 h-7 px-2.5 rounded-lg text-xs font-medium transition-colors cursor-pointer',
                            art.blocked
                              ? 'bg-stone-100 dark:bg-zinc-800 text-stone-700 dark:text-zinc-200 hover:bg-stone-200'
                              : 'text-stone-400 dark:text-zinc-500 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50/70 dark:hover:bg-rose-950/30',
                          )}
                        >
                          <Ban className="size-3" />
                          {art.blocked ? t('dailyDiscovery.unblock') : t('dailyDiscovery.block')}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* RIGHT 4 COLS: Mute & Blocklist Drawer */}
          <aside className="lg:col-span-4 rounded-2xl bg-white dark:bg-zinc-900 border border-stone-200/90 dark:border-zinc-800 overflow-hidden shadow-[0_2px_12px_rgba(0,0,0,0.03)]">
            <div className="px-5 py-4 border-b border-stone-100 dark:border-zinc-800">
              <h3 className="text-sm font-semibold text-stone-900 dark:text-zinc-100">
                {t('dailyDiscovery.manualBlockTitle')}
              </h3>
            </div>

            <div className="p-4 space-y-5">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const name = manualBlockArtist.trim();
                  if (!name) return;
                  onChangeManualBlockArtist('');
                  void onBlockArtist(name, true);
                }}
                className="flex items-center gap-2"
              >
                <Input
                  value={manualBlockArtist}
                  onChange={(e) => onChangeManualBlockArtist(e.target.value)}
                  placeholder={t('dailyDiscovery.manualBlockPlaceholder')}
                  className="text-xs h-8.5"
                />
                <Button
                  type="submit"
                  variant="secondary"
                  size="sm"
                  className="shrink-0 h-8.5 px-3 rounded-lg"
                >
                  <Plus className="size-3.5" />
                  {t('dailyDiscovery.addBlockArtist')}
                </Button>
              </form>

              <div className="space-y-2.5">
                <div className="text-xs font-semibold text-stone-700 dark:text-zinc-300">
                  {t('dailyDiscovery.blockedArtistsLabel', {
                    count: config?.blockedArtists.length ?? 0,
                  })}
                </div>
                {!config || config.blockedArtists.length === 0 ? (
                  <p className="text-xs text-stone-400 dark:text-zinc-500">
                    {t('dailyDiscovery.noBlockedArtists')}
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {config.blockedArtists.map((name) => (
                      <span
                        key={name}
                        className="inline-flex items-center gap-1 h-7 px-2.5 rounded-lg text-xs bg-stone-100 dark:bg-zinc-800 text-stone-700 dark:text-zinc-200 border border-stone-200/80 dark:border-zinc-700"
                      >
                        <span>{name}</span>
                        <button
                          type="button"
                          onClick={() => void onBlockArtist(name, false)}
                          className="text-stone-400 hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer"
                        >
                          <X className="size-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>

              <div className="pt-4 border-t border-stone-100 dark:border-zinc-800 space-y-2.5">
                <div className="text-xs font-semibold text-stone-700 dark:text-zinc-300">
                  {t('dailyDiscovery.blockedTracksLabel', {
                    count: config?.blockedTracks.length ?? 0,
                  })}
                </div>
                {!config || config.blockedTracks.length === 0 ? (
                  <p className="text-xs text-stone-400 dark:text-zinc-500">
                    {t('dailyDiscovery.noBlockedTracks')}
                  </p>
                ) : (
                  <div className="space-y-1.5 max-h-64 overflow-y-auto pr-0.5">
                    {config.blockedTracks.map((bt) => (
                      <div
                        key={bt.key}
                        className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-stone-50 dark:bg-zinc-950/70 border border-stone-200/75 dark:border-zinc-800 text-xs"
                      >
                        <span className="truncate text-stone-700 dark:text-zinc-300">
                          {bt.title}
                          {bt.artist ? ` · ${bt.artist}` : ''}
                        </span>
                        <button
                          type="button"
                          onClick={() => void onUnblockTrack(bt.key)}
                          className="text-stone-400 hover:text-rose-600 cursor-pointer shrink-0"
                        >
                          <X className="size-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}
