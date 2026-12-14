import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  ArrowUpDown,
  Check,
  CheckCircle2,
  Disc3,
  Loader2,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import type {
  PlatformAccountDto,
  PlaylistPolishPreviewDto,
  PlaylistPolishSortBy,
  PlaylistSummary,
  VersionUpgradeKind,
  VersionUpgradeScanResultDto,
} from '@tunesync/shared';
import { api } from '../api';
import { formatDuration, getPlatformLabel, VersionBadge } from './Badges';
import { SyncRulesEmblem } from './EmptyIllustrations';
import { PlatformLogo } from './PlatformLogos';
import { Button, EmptyState, Select, cn, type SelectOption } from './ui';
import { useI18n, type TranslationKey } from '../lib/i18n';

interface PlaylistPolishPanelProps {
  mode: 'polish' | 'upgrade';
  accounts: PlatformAccountDto[];
  onNotify: (msg: string, isError?: boolean) => void;
}

function isWritableAccount(acc: PlatformAccountDto): boolean {
  if (acc.platform === 'bilibili' || acc.platform === 'youtube') return false;
  if (acc.authMode === 'public_only') return false;
  return true;
}

const SORT_OPTIONS: Array<{ value: PlaylistPolishSortBy; labelKey: TranslationKey; code: string }> = [
  { value: 'artist_asc', labelKey: 'playlistPolish.sortArtistAsc', code: '01' },
  { value: 'title_asc', labelKey: 'playlistPolish.sortTitleAsc', code: '02' },
  { value: 'release_date_desc', labelKey: 'playlistPolish.sortDateDesc', code: '03' },
  { value: 'release_date_asc', labelKey: 'playlistPolish.sortDateAsc', code: '04' },
  { value: 'duration_asc', labelKey: 'playlistPolish.sortDurationAsc', code: '05' },
];

const UPGRADE_KIND_OPTIONS: Array<{
  value: VersionUpgradeKind;
  labelKey: TranslationKey;
  code: string;
  dotClass: string;
}> = [
  {
    value: 'COMPILATION_TO_ALBUM',
    labelKey: 'playlistPolish.kindCompilation',
    code: '01',
    dotClass: 'bg-amber-600 dark:bg-amber-400',
  },
  {
    value: 'LIVE_TO_STUDIO',
    labelKey: 'playlistPolish.kindLiveToStudio',
    code: '02',
    dotClass: 'bg-[#c94a22]',
  },
  {
    value: 'REMASTER_OR_HIRES',
    labelKey: 'playlistPolish.kindRemaster',
    code: '03',
    dotClass: 'bg-[#26664c] dark:bg-emerald-400',
  },
];

function TrackSleeveThumb({
  coverUrl,
  alt,
  muted = false,
}: {
  coverUrl?: string;
  alt: string;
  muted?: boolean;
}) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [coverUrl]);

  return (
    <span className="size-10 rounded-lg overflow-hidden bg-stone-100 dark:bg-zinc-800 ring-1 ring-black/8 dark:ring-white/10 shrink-0 grid place-items-center shadow-[0_1px_4px_rgba(20,20,19,0.06)]">
      {coverUrl && !failed ? (
        <img
          src={coverUrl}
          alt={alt}
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className={cn('size-full object-cover', muted && 'grayscale-[30%] opacity-90')}
        />
      ) : (
        <Disc3 className="size-4 text-stone-400 dark:text-zinc-500" aria-hidden="true" />
      )}
    </span>
  );
}

export function PlaylistPolishPanel({ mode, accounts, onNotify }: PlaylistPolishPanelProps) {
  const { t, isEn } = useI18n();
  const writableAccounts = useMemo(() => accounts.filter(isWritableAccount), [accounts]);

  const [accountId, setAccountId] = useState('');
  const [playlists, setPlaylists] = useState<PlaylistSummary[]>([]);
  const [loadingPlaylists, setLoadingPlaylists] = useState(false);
  const [playlistId, setPlaylistId] = useState('');

  // Polish (Sort) state
  const [sortBy, setSortBy] = useState<PlaylistPolishSortBy>('artist_asc');
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [preview, setPreview] = useState<PlaylistPolishPreviewDto | null>(null);
  const [sorting, setSorting] = useState(false);

  // Upgrade state (persisted background runs)
  const [selectedKinds, setSelectedKinds] = useState<VersionUpgradeKind[]>([
    'COMPILATION_TO_ALBUM',
    'LIVE_TO_STUDIO',
    'REMASTER_OR_HIRES',
  ]);
  const [maxTracks, setMaxTracks] = useState(100);
  const [startingScan, setStartingScan] = useState(false);
  const [upgradeRuns, setUpgradeRuns] = useState<VersionUpgradeScanResultDto[]>([]);
  const [selectedUpgradeRunId, setSelectedUpgradeRunId] = useState<string | null>(null);
  const [selectedFindingIds, setSelectedFindingIds] = useState<Set<string>>(new Set());
  const [applyingUpgrades, setApplyingUpgrades] = useState(false);

  const upgradeResult = useMemo(
    () => upgradeRuns.find((r) => r.id === selectedUpgradeRunId) ?? upgradeRuns[0] ?? null,
    [upgradeRuns, selectedUpgradeRunId],
  );
  const hasRunningUpgrade = useMemo(
    () => upgradeRuns.some((r) => r.status === 'RUNNING'),
    [upgradeRuns],
  );

  const loadUpgradeRuns = useCallback(async () => {
    try {
      const res = await api.listPlaylistUpgradeRuns(20);
      setUpgradeRuns(res.runs);
      setSelectedUpgradeRunId((prev) => {
        if (prev && res.runs.some((r) => r.id === prev)) return prev;
        return res.runs[0]?.id ?? null;
      });
    } catch {
      // ignore background poll error
    }
  }, []);

  useEffect(() => {
    if (mode === 'upgrade') {
      void loadUpgradeRuns();
    }
  }, [mode, loadUpgradeRuns]);

  useEffect(() => {
    if (mode !== 'upgrade' || !hasRunningUpgrade) return;
    const timer = window.setInterval(() => {
      void loadUpgradeRuns();
    }, 2500);
    return () => window.clearInterval(timer);
  }, [mode, hasRunningUpgrade, loadUpgradeRuns]);

  useEffect(() => {
    if (upgradeResult?.status === 'COMPLETED') {
      setSelectedFindingIds(new Set(upgradeResult.findings.map((f) => f.id)));
    }
  }, [upgradeResult?.id, upgradeResult?.status]);

  useEffect(() => {
    if (writableAccounts.length > 0 && !accountId) {
      setAccountId(writableAccounts[0]!.id);
    }
  }, [writableAccounts, accountId]);

  useEffect(() => {
    if (!accountId) {
      setPlaylists([]);
      setPlaylistId('');
      return;
    }
    let cancelled = false;
    setLoadingPlaylists(true);
    api
      .getPlaylists(accountId)
      .then((list) => {
        if (cancelled) return;
        const editable = list.filter((p) => p.editable !== false);
        setPlaylists(editable);
        setPlaylistId(editable[0]?.id ?? '');
      })
      .catch(() => {
        if (!cancelled) {
          setPlaylists([]);
          setPlaylistId('');
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingPlaylists(false);
      });
    return () => {
      cancelled = true;
    };
  }, [accountId]);

  const currentPlaylist = useMemo(
    () => playlists.find((p) => p.id === playlistId) ?? null,
    [playlists, playlistId],
  );

  const accountSelectOptions: SelectOption[] = useMemo(
    () =>
      writableAccounts.map((acc) => ({
        value: acc.id,
        label: acc.displayName,
        badge: getPlatformLabel(acc.platform, isEn),
        icon: <PlatformLogo platform={acc.platform} className="size-4 shrink-0" />,
      })),
    [writableAccounts, isEn],
  );

  const playlistSelectOptions: SelectOption[] = useMemo(
    () =>
      playlists.map((pl) => ({
        value: pl.id,
        label: pl.name,
        badge: pl.trackCount != null ? String(pl.trackCount) : undefined,
      })),
    [playlists],
  );

  const scanLimitOptions: SelectOption[] = useMemo(
    () => [
      { value: '50', label: t('playlistPolish.scanLimitOption', { count: 50 }) },
      { value: '100', label: t('playlistPolish.scanLimitOption', { count: 100 }) },
      { value: '200', label: t('playlistPolish.scanLimitOption', { count: 200 }) },
      { value: '0', label: t('playlistPolish.scanLimitAll') },
    ],
    [t],
  );

  const handleLoadPreview = useCallback(
    async (overrideSortBy?: PlaylistPolishSortBy) => {
      if (!accountId || !playlistId) return;
      setLoadingPreview(true);
      try {
        const res = await api.previewPlaylistPolish({
          accountId,
          playlistId,
          playlistName: currentPlaylist?.name,
          sortBy: overrideSortBy ?? sortBy,
        });
        setPreview(res);
      } catch (err) {
        onNotify(err instanceof Error ? err.message : String(err), true);
      } finally {
        setLoadingPreview(false);
      }
    },
    [accountId, playlistId, currentPlaylist?.name, sortBy, onNotify],
  );

  const handleApplySort = async () => {
    if (!preview || !preview.orderChanged) return;
    setSorting(true);
    try {
      const res = await api.applyPlaylistSort({
        accountId: preview.accountId,
        playlistId: preview.playlistId,
        orderedTrackIds: preview.proposedOrder.map((t) => t.trackId),
      });
      onNotify(t('playlistPolish.sortSuccess', { count: res.reorderedCount }));
      await handleLoadPreview();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setSorting(false);
    }
  };

  const toggleKind = (kind: VersionUpgradeKind) => {
    setSelectedKinds((prev) => {
      if (prev.includes(kind)) {
        return prev.length > 1 ? prev.filter((k) => k !== kind) : prev;
      }
      return [...prev, kind];
    });
  };

  const handleScanUpgrades = async () => {
    if (!accountId || !playlistId) return;
    setStartingScan(true);
    try {
      const started = await api.startPlaylistVersionUpgradeScan({
        accountId,
        playlistId,
        playlistName: currentPlaylist?.name,
        kinds: selectedKinds,
        maxTracks,
      });
      setUpgradeRuns((prev) => [started, ...prev.filter((r) => r.id !== started.id)]);
      setSelectedUpgradeRunId(started.id ?? null);
      onNotify(t('playlistPolish.upgradeScanStarted'));
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setStartingScan(false);
    }
  };

  const handleDeleteUpgradeRun = async (runId: string) => {
    try {
      await api.deletePlaylistUpgradeRun(runId);
      setUpgradeRuns((prev) => prev.filter((r) => r.id !== runId));
      if (selectedUpgradeRunId === runId) setSelectedUpgradeRunId(null);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    }
  };

  const handleApplyUpgrades = async () => {
    if (!upgradeResult) return;
    const picked = upgradeResult.findings.filter((f) => selectedFindingIds.has(f.id));
    if (picked.length === 0) return;
    setApplyingUpgrades(true);
    try {
      const res = await api.applyPlaylistVersionUpgrades({
        accountId: upgradeResult.accountId,
        playlistId: upgradeResult.playlistId,
        runId: upgradeResult.id,
        replacements: picked.map((f) => ({
          oldTrackId: f.currentTrack.trackId,
          newTrackId: f.candidateTrack.trackId,
        })),
      });
      onNotify(t('playlistPolish.upgradeApplySuccess', { count: res.replacedCount }));
      const removedIds = new Set(picked.map((f) => f.id));
      setUpgradeRuns((prev) =>
        prev.map((r) =>
          r.id === upgradeResult.id
            ? { ...r, findings: r.findings.filter((f) => !removedIds.has(f.id)) }
            : r,
        ),
      );
      setSelectedFindingIds(new Set());
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setApplyingUpgrades(false);
    }
  };

  const renderKindStamp = (kind: VersionUpgradeKind) => {
    if (kind === 'COMPILATION_TO_ALBUM') {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-medium border bg-amber-50 text-amber-800 border-amber-200/80 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/60">
          <span className="size-1.5 rounded-full bg-amber-600 dark:bg-amber-400" />
          {t('playlistPolish.kindCompilation')}
        </span>
      );
    }
    if (kind === 'LIVE_TO_STUDIO') {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-medium border bg-[#c94a22]/[0.08] text-[#b33d18] border-[#c94a22]/20 dark:bg-[#e86b3c]/15 dark:text-[#f09a75] dark:border-[#e86b3c]/30">
          <span className="size-1.5 rounded-full bg-[#c94a22]" />
          {t('playlistPolish.kindLiveToStudio')}
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-medium border bg-[#26664c]/[0.08] text-[#26664c] border-[#26664c]/20 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/60">
        <span className="size-1.5 rounded-full bg-[#26664c] dark:bg-emerald-400" />
        {t('playlistPolish.kindRemaster')}
      </span>
    );
  };

  const changedTrackCount = useMemo(() => {
    if (!preview) return 0;
    return preview.proposedOrder.reduce(
      (sum, item, idx) => sum + (item.index !== idx ? 1 : 0),
      0,
    );
  }, [preview]);

  if (writableAccounts.length === 0) {
    return (
      <section className="rounded-2xl bg-white dark:bg-zinc-900 border border-stone-200/85 dark:border-zinc-800 p-8 shadow-[0_1px_4px_rgba(20,20,19,0.03)]">
        <EmptyState
          illustration={<SyncRulesEmblem />}
          title={t('playlistPolish.noWritableTitle')}
          description={t('playlistPolish.noWritableDesc')}
        />
      </section>
    );
  }

  return (
    <div className="space-y-4">
      {/* Crisp Pure-White Target Playlist Picker + Strategy Deck */}
      <section className="rounded-2xl bg-white dark:bg-zinc-900 border border-stone-200/85 dark:border-zinc-800 shadow-[0_1px_4px_rgba(20,20,19,0.03)] overflow-hidden">
        {/* Compact Target Playlist Row */}
        <div className="p-4 sm:px-5 grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
          <div className="md:col-span-4 space-y-1.5">
            <div className="text-[11.5px] font-medium text-stone-500 dark:text-zinc-400">
              {t('playlistPolish.accountLabel')}
            </div>
            <Select
              size="sm"
              value={accountId}
              options={accountSelectOptions}
              onValueChange={(val) => {
                setAccountId(val);
                setPreview(null);
              }}
            />
          </div>

          <div className="md:col-span-5 space-y-1.5">
            <div className="text-[11.5px] font-medium text-stone-500 dark:text-zinc-400">
              {t('playlistPolish.playlistLabel')}
            </div>
            <Select
              size="sm"
              value={playlistId}
              disabled={loadingPlaylists || playlists.length === 0}
              options={playlistSelectOptions}
              placeholder={
                loadingPlaylists ? t('common.loading') : t('common.selectAPlaylist')
              }
              onValueChange={(val) => {
                setPlaylistId(val);
                setPreview(null);
              }}
            />
          </div>

          <div className="md:col-span-3 flex justify-end">
            {mode === 'polish' ? (
              <Button
                variant="primary"
                size="sm"
                className="w-full md:w-auto"
                disabled={!accountId || !playlistId || loadingPreview}
                onClick={() => void handleLoadPreview()}
              >
                {loadingPreview ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  <ArrowUpDown className="size-3.5" />
                )}
                {t('playlistPolish.analyzeBtn')}
              </Button>
            ) : (
              <Button
                variant="primary"
                size="sm"
                className="w-full md:w-auto"
                disabled={!accountId || !playlistId || startingScan}
                onClick={() => void handleScanUpgrades()}
              >
                {startingScan ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  <Disc3 className="size-3.5" />
                )}
                {startingScan
                  ? t('playlistPolish.scanningBtn')
                  : t('playlistPolish.scanUpgradeBtn')}
              </Button>
            )}
          </div>
        </div>

        {/* Clean Strategy Selector Bar */}
        {mode === 'polish' ? (
          <div className="px-4 sm:px-5 py-3.5 bg-white dark:bg-zinc-900 border-t border-stone-100 dark:border-zinc-800/80 space-y-2">
            <div className="flex items-center gap-1.5 text-[11px] font-medium text-stone-500 dark:text-zinc-400">
              <SlidersHorizontal className="size-3" aria-hidden="true" />
              <span>{t('playlistPolish.sortStrategyLabel')}</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {SORT_OPTIONS.map((opt) => {
                const active = sortBy === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => {
                      setSortBy(opt.value);
                      if (preview) {
                        void handleLoadPreview(opt.value);
                      }
                    }}
                    className={cn(
                      'inline-flex items-center gap-2 h-8 px-3.5 rounded-full text-xs font-medium border transition-all cursor-pointer',
                      active
                        ? 'bg-[#141413] text-white border-[#141413] dark:bg-zinc-100 dark:text-zinc-900 dark:border-zinc-100 shadow-[0_1px_4px_rgba(20,20,19,0.14)]'
                        : 'bg-white dark:bg-zinc-900 text-stone-600 dark:text-zinc-300 border-stone-200/85 dark:border-zinc-800 hover:border-stone-400 dark:hover:border-zinc-600',
                    )}
                  >
                    <span
                      className={cn(
                        'text-[10px] font-mono tabular-nums',
                        active
                          ? 'text-[#c94a22] dark:text-[#b33d18]'
                          : 'text-stone-400 dark:text-zinc-500',
                      )}
                    >
                      {opt.code}
                    </span>
                    <span>{t(opt.labelKey)}</span>
                  </button>
                );
              })}
            </div>
          </div>
        ) : (
          <div className="px-4 sm:px-5 py-3.5 bg-white dark:bg-zinc-900 border-t border-stone-100 dark:border-zinc-800/80 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-stone-500 dark:text-zinc-400">
                <SlidersHorizontal className="size-3" aria-hidden="true" />
                <span>{t('playlistPolish.upgradeStrategyLabel')}</span>
              </div>
              <div className="w-[152px] shrink-0">
                <Select
                  size="sm"
                  value={String(maxTracks)}
                  options={scanLimitOptions}
                  onValueChange={(val) => setMaxTracks(Number(val))}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {UPGRADE_KIND_OPTIONS.map((opt) => {
                const active = selectedKinds.includes(opt.value);
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => toggleKind(opt.value)}
                    className={cn(
                      'text-left rounded-xl px-3.5 py-2.5 border transition-all cursor-pointer flex items-center justify-between gap-2.5',
                      active
                        ? 'bg-[#141413] text-white border-[#141413] dark:bg-zinc-100 dark:text-zinc-900 dark:border-zinc-100 shadow-[0_2px_8px_rgba(20,20,19,0.12)]'
                        : 'bg-white dark:bg-zinc-900 text-stone-700 dark:text-zinc-300 border-stone-200/85 dark:border-zinc-800 hover:border-stone-400 dark:hover:border-zinc-600',
                    )}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={cn(
                          'size-2 rounded-full shrink-0',
                          active ? 'bg-[#c94a22]' : opt.dotClass,
                        )}
                      />
                      <span className="text-xs font-medium truncate">{t(opt.labelKey)}</span>
                    </div>
                    <span
                      className={cn(
                        'size-4.5 rounded-full grid place-items-center shrink-0 text-[10px] font-mono',
                        active
                          ? 'bg-white/15 text-white dark:bg-zinc-900/15 dark:text-zinc-900'
                          : 'bg-stone-100 dark:bg-zinc-800 text-stone-400 dark:text-zinc-500',
                      )}
                    >
                      {active ? <Check className="size-3 stroke-[2.5]" /> : opt.code}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </section>

      {/* Mode 1: Playlist Sort Preview */}
      {mode === 'polish' &&
        (loadingPreview && !preview ? (
          <section className="rounded-2xl bg-white dark:bg-zinc-900 border border-stone-200/85 dark:border-zinc-800 p-12 text-center">
            <Loader2 className="size-6 animate-spin text-[#c94a22] mx-auto mb-2" />
            <div className="text-xs text-stone-500 dark:text-zinc-400">{t('common.loading')}</div>
          </section>
        ) : !preview ? (
          <section className="rounded-2xl bg-white dark:bg-zinc-900 border border-stone-200/85 dark:border-zinc-800 p-8 shadow-[0_1px_4px_rgba(20,20,19,0.03)]">
            <EmptyState
              illustration={<SyncRulesEmblem />}
              title={t('playlistPolish.emptySortHintTitle')}
              description={t('playlistPolish.emptySortHintDesc')}
            />
          </section>
        ) : (
          <section className="rounded-2xl bg-white dark:bg-zinc-900 border border-stone-200/85 dark:border-zinc-800 shadow-[0_1px_4px_rgba(20,20,19,0.03)] overflow-hidden">
            {/* Preview Header */}
            <div className="px-4 sm:px-5 py-3.5 bg-white dark:bg-zinc-900 border-b border-stone-100 dark:border-zinc-800/80 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="size-8 rounded-full bg-stone-50 dark:bg-zinc-800 border border-stone-200/80 dark:border-zinc-700 grid place-items-center shrink-0">
                  <PlatformLogo platform={preview.platform} className="size-4" />
                </span>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="text-sm font-semibold text-[#141413] dark:text-zinc-100 truncate">
                      {preview.playlistName || t('playlistPolish.sortTitle')}
                    </h3>
                    <span
                      className={cn(
                        'inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-mono tabular-nums border',
                        preview.orderChanged
                          ? 'bg-[#c94a22]/[0.08] text-[#b33d18] border-[#c94a22]/20 dark:bg-[#e86b3c]/15 dark:text-[#f09a75] dark:border-[#e86b3c]/30'
                          : 'bg-[#26664c]/[0.08] text-[#26664c] border-[#26664c]/20 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/60',
                      )}
                    >
                      {preview.orderChanged
                        ? t('playlistPolish.sortChangedCount', {
                            changed: changedTrackCount,
                            total: preview.totalTracks,
                          })
                        : t('playlistPolish.sortUnchangedHint')}
                    </span>
                  </div>
                </div>
              </div>

              <Button
                variant="primary"
                size="sm"
                disabled={sorting || !preview.orderChanged || !preview.canModify}
                onClick={() => void handleApplySort()}
              >
                {sorting ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  <Check className="size-3.5" />
                )}
                {t('playlistPolish.applySortBtn')}
              </Button>
            </div>

            {/* Before -> After Order Shift List */}
            <div className="divide-y divide-stone-100 dark:divide-zinc-800/80 max-h-[460px] overflow-y-auto">
              {preview.proposedOrder.slice(0, 60).map((item, newIdx) => {
                const moved = item.index !== newIdx;
                const movedUp = item.index > newIdx;
                return (
                  <div
                    key={`${item.trackId}-${item.index}`}
                    className={cn(
                      'px-4 sm:px-5 py-2.5 flex items-center justify-between gap-3 text-xs transition-colors',
                      moved
                        ? 'bg-white dark:bg-zinc-900 hover:bg-stone-50/75 dark:hover:bg-zinc-800/40'
                        : 'bg-stone-50/40 dark:bg-zinc-950/20',
                    )}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="w-6 font-mono text-[11px] tabular-nums text-stone-400 dark:text-zinc-500 text-right shrink-0">
                        {String(newIdx + 1).padStart(2, '0')}
                      </span>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-medium text-[#141413] dark:text-zinc-100 truncate">
                            {item.title}
                          </span>
                          {item.versionType && item.versionType !== 'UNKNOWN' && (
                            <VersionBadge version={item.versionType} />
                          )}
                        </div>
                        <div className="text-[11px] text-stone-500 dark:text-zinc-400 truncate">
                          {item.artists.join(' / ')}
                          {item.album ? ` · ${item.album}` : ''}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2.5 shrink-0 font-mono text-[11px] tabular-nums">
                      {item.releaseDate && (
                        <span className="hidden sm:inline text-stone-400 dark:text-zinc-500">
                          {item.releaseDate}
                        </span>
                      )}
                      {item.durationMs && (
                        <span className="text-stone-400 dark:text-zinc-500">
                          {formatDuration(item.durationMs)}
                        </span>
                      )}
                      {moved ? (
                        <span
                          className={cn(
                            'inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[11px] font-mono',
                            movedUp
                              ? 'bg-[#26664c]/[0.08] text-[#26664c] border-[#26664c]/20 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/60'
                              : 'bg-stone-100 text-stone-600 border-stone-200/80 dark:bg-zinc-800 dark:text-zinc-300 dark:border-zinc-700',
                          )}
                        >
                          <span>#{item.index + 1}</span>
                          <ArrowRight className="size-2.5" />
                          <span>#{newIdx + 1}</span>
                        </span>
                      ) : (
                        <span className="w-[68px] text-center text-stone-300 dark:text-zinc-700">
                          ·
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        ))}

      {/* Mode 2: Version Upgrade Audit (Persisted Background Runs Strip) */}
      {mode === 'upgrade' && upgradeRuns.length > 0 && (
        <div className="rounded-2xl bg-white dark:bg-zinc-900 border border-stone-200/85 dark:border-zinc-800 px-3.5 py-2.5 flex items-center gap-2 overflow-x-auto shadow-[0_1px_3px_rgba(20,20,19,0.02)]">
          <span className="text-[11px] font-medium text-stone-400 dark:text-zinc-500 shrink-0 pr-1">
            {t('playlistPolish.upgradeHistoryLabel')}
          </span>
          {upgradeRuns.map((run) => {
            const active = upgradeResult?.id === run.id;
            return (
              <button
                key={run.id}
                type="button"
                onClick={() => setSelectedUpgradeRunId(run.id ?? null)}
                className={cn(
                  'inline-flex items-center gap-1.5 h-7 px-3 rounded-full text-xs font-medium border transition-all shrink-0 cursor-pointer',
                  active
                    ? 'bg-[#141413] text-white border-[#141413] dark:bg-zinc-100 dark:text-zinc-900 dark:border-zinc-100 shadow-2xs'
                    : 'bg-white dark:bg-zinc-900 text-stone-600 dark:text-zinc-300 border-stone-200/85 dark:border-zinc-800 hover:border-stone-400 dark:hover:border-zinc-600',
                )}
              >
                {run.status === 'RUNNING' ? (
                  <Loader2 className="size-3 animate-spin text-[#c94a22]" />
                ) : (
                  <PlatformLogo platform={run.platform} className="size-3 shrink-0" />
                )}
                <span className="max-w-[140px] truncate">{run.playlistName}</span>
                <span
                  className={cn(
                    'font-mono text-[11px] tabular-nums',
                    active
                      ? 'text-stone-300 dark:text-zinc-600'
                      : 'text-stone-400 dark:text-zinc-500',
                  )}
                >
                  {run.status === 'RUNNING'
                    ? t('playlistPolish.runningTag')
                    : run.status === 'FAILED'
                      ? t('common.failed')
                      : run.findings.length}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {mode === 'upgrade' && upgradeResult && (
        <section className="rounded-2xl bg-white dark:bg-zinc-900 border border-stone-200/85 dark:border-zinc-800 shadow-[0_1px_4px_rgba(20,20,19,0.03)] overflow-hidden">
          {/* Upgrade Result Header */}
          <div className="px-4 sm:px-5 py-3.5 bg-white dark:bg-zinc-900 border-b border-stone-100 dark:border-zinc-800/80 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <span className="size-8 rounded-full bg-stone-50 dark:bg-zinc-800 border border-stone-200/80 dark:border-zinc-700 grid place-items-center shrink-0">
                <PlatformLogo platform={upgradeResult.platform} className="size-4" />
              </span>
              <div className="min-w-0 space-y-0.5">
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-sm font-semibold text-[#141413] dark:text-zinc-100 truncate">
                    {upgradeResult.playlistName}
                  </h3>
                  {upgradeResult.trigger === 'SCHEDULED' && (
                    <span className="px-2 py-0.5 rounded-full bg-stone-100 dark:bg-zinc-800 border border-stone-200/80 dark:border-zinc-700 text-[10.5px] font-medium text-stone-600 dark:text-zinc-300">
                      {t('common.scheduled')}
                    </span>
                  )}
                  {upgradeResult.status === 'RUNNING' && (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200/80 dark:bg-amber-950/50 dark:text-amber-300 text-[11px] font-medium">
                      <Loader2 className="size-3 animate-spin" />
                      {t('playlistPolish.runningTag')}
                    </span>
                  )}
                </div>
                <p className="text-xs font-mono text-stone-500 dark:text-zinc-400 tabular-nums">
                  {t('playlistPolish.upgradeResultStats', {
                    scanned: upgradeResult.scannedCount,
                    total: upgradeResult.totalTracks,
                    found: upgradeResult.findings.length,
                  })}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              {upgradeResult.status !== 'RUNNING' && upgradeResult.findings.length > 0 && (
                <>
                  {selectedFindingIds.size > 0 && (
                    <Button
                      variant="ghost"
                      size="xs"
                      onClick={() => setSelectedFindingIds(new Set())}
                    >
                      {t('common.clearSelection')}
                    </Button>
                  )}
                  <Button
                    variant="primary"
                    size="sm"
                    disabled={applyingUpgrades || selectedFindingIds.size === 0}
                    onClick={() => void handleApplyUpgrades()}
                  >
                    {applyingUpgrades ? (
                      <Loader2 className="size-3.5 animate-spin" />
                    ) : (
                      <Check className="size-3.5" />
                    )}
                    {t('playlistPolish.applyUpgradeBtn', { count: selectedFindingIds.size })}
                  </Button>
                </>
              )}
              {upgradeResult.id && (
                <button
                  type="button"
                  onClick={() => void handleDeleteUpgradeRun(upgradeResult.id!)}
                  title={t('common.delete')}
                  aria-label={t('common.delete')}
                  className="inline-grid place-items-center size-8 rounded-lg text-stone-400 hover:text-rose-600 hover:bg-rose-50 dark:text-zinc-500 dark:hover:text-rose-400 dark:hover:bg-rose-950/40 transition-colors cursor-pointer"
                >
                  <Trash2 className="size-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* Upgrade Result Body */}
          {upgradeResult.status === 'RUNNING' ? (
            <div className="py-12 px-4 text-center space-y-2">
              <Loader2 className="size-6 animate-spin text-[#c94a22] mx-auto" />
              <div className="text-sm font-medium text-[#141413] dark:text-zinc-100">
                {upgradeResult.progressMessage || t('playlistPolish.scanningBtn')}
              </div>
              <div className="text-xs text-stone-500 dark:text-zinc-400">
                {t('playlistPolish.backgroundRunningHint')}
              </div>
            </div>
          ) : upgradeResult.status === 'FAILED' ? (
            <div className="py-8 px-4 text-center text-sm text-rose-600 dark:text-rose-400">
              {upgradeResult.errorMessage || t('common.failed')}
            </div>
          ) : upgradeResult.findings.length === 0 ? (
            <div className="py-10 px-4 text-center text-sm text-[#26664c] dark:text-emerald-400 flex items-center justify-center gap-2">
              <CheckCircle2 className="size-4" />
              {t('playlistPolish.noUpgradeFindings')}
            </div>
          ) : (
            <div className="divide-y divide-stone-100 dark:divide-zinc-800/80">
              {upgradeResult.findings.map((f) => {
                const checked = selectedFindingIds.has(f.id);
                const toggleFinding = () => {
                  setSelectedFindingIds((prev) => {
                    const next = new Set(prev);
                    if (next.has(f.id)) next.delete(f.id);
                    else next.add(f.id);
                    return next;
                  });
                };

                return (
                  <div
                    key={f.id}
                    className={cn(
                      'px-4 sm:px-5 py-4 flex items-start gap-3.5 transition-colors',
                      checked
                        ? 'bg-emerald-50/[0.22] dark:bg-emerald-950/10'
                        : 'bg-white dark:bg-zinc-900 hover:bg-stone-50/70 dark:hover:bg-zinc-800/35',
                    )}
                  >
                    {/* Tactile Checkbox */}
                    <button
                      type="button"
                      role="checkbox"
                      aria-checked={checked}
                      aria-label={f.currentTrack.title}
                      onClick={toggleFinding}
                      className={cn(
                        'mt-0.5 size-[18px] rounded-[5px] border grid place-items-center shrink-0 transition-all cursor-pointer',
                        checked
                          ? 'bg-[#141413] border-[#141413] text-white dark:bg-zinc-100 dark:border-zinc-100 dark:text-zinc-900'
                          : 'bg-white dark:bg-zinc-900 border-stone-300 dark:border-zinc-600 hover:border-stone-500',
                      )}
                    >
                      {checked && <Check className="size-3 stroke-[2.5]" />}
                    </button>

                    <div className="min-w-0 flex-1 space-y-2.5">
                      {/* Strategy Badge + Confidence + Hit Reason */}
                      <div className="flex items-center gap-2 flex-wrap">
                        {renderKindStamp(f.kind)}
                        <span className="px-2 py-0.5 rounded-full bg-stone-50 dark:bg-zinc-800 border border-stone-200/80 dark:border-zinc-700 text-[11px] font-mono tabular-nums text-stone-600 dark:text-zinc-300">
                          {Math.round(f.score * 100)}%
                        </span>
                        <span className="text-xs text-stone-500 dark:text-zinc-400">
                          {f.reason}
                        </span>
                      </div>

                      {/* Before -> After Dual-Sleeve Comparison */}
                      <div
                        onClick={toggleFinding}
                        className="grid grid-cols-1 lg:grid-cols-[1fr_auto_1fr] gap-2.5 items-center cursor-pointer"
                      >
                        {/* Before Track */}
                        <div className="p-3 rounded-xl border border-stone-200/80 dark:border-zinc-800 bg-stone-50/75 dark:bg-zinc-950/60 flex items-center gap-3 min-w-0">
                          <TrackSleeveThumb
                            coverUrl={f.currentTrack.coverUrl}
                            alt={f.currentTrack.title}
                            muted
                          />
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="text-[10px] font-mono uppercase tracking-wider text-stone-400 dark:text-zinc-500">
                                {t('playlistPolish.beforeTrackLabel')}
                              </span>
                              <VersionBadge version={f.currentVersionType} />
                            </div>
                            <div className="text-xs font-semibold text-stone-700 dark:text-zinc-200 truncate">
                              {f.currentTrack.title}
                            </div>
                            <div className="flex items-center gap-1.5 text-[11px] text-stone-500 dark:text-zinc-400 truncate">
                              <span className="truncate">
                                {f.currentTrack.artists.join(' / ')}
                                {f.currentTrack.album ? ` · ${f.currentTrack.album}` : ''}
                              </span>
                              {f.currentTrack.durationMs ? (
                                <span className="font-mono tabular-nums shrink-0 text-stone-400 dark:text-zinc-500">
                                  · {formatDuration(f.currentTrack.durationMs)}
                                </span>
                              ) : null}
                            </div>
                          </div>
                        </div>

                        {/* Center Arrow Rhythm */}
                        <div className="flex justify-center">
                          <span className="size-7 rounded-full bg-white dark:bg-zinc-900 border border-stone-200/85 dark:border-zinc-700 grid place-items-center text-stone-500 dark:text-zinc-400 shadow-2xs">
                            <ArrowRight className="size-3.5 rotate-90 lg:rotate-0" />
                          </span>
                        </div>

                        {/* After Track (Upgraded Target) */}
                        <div className="p-3 rounded-xl border border-[#26664c]/30 border-l-[3px] border-l-[#26664c] dark:border-emerald-800/60 dark:border-l-emerald-500 bg-white dark:bg-zinc-900 flex items-center gap-3 min-w-0 shadow-[0_2px_8px_rgba(38,102,76,0.05)]">
                          <TrackSleeveThumb
                            coverUrl={f.candidateTrack.coverUrl}
                            alt={f.candidateTrack.title}
                          />
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="text-[10px] font-mono uppercase tracking-wider text-[#26664c] dark:text-emerald-400 font-semibold">
                                {t('playlistPolish.afterTrackLabel')}
                              </span>
                              <VersionBadge version={f.candidateVersionType} />
                            </div>
                            <div className="text-xs font-semibold text-[#141413] dark:text-zinc-100 truncate">
                              {f.candidateTrack.title}
                            </div>
                            <div className="flex items-center gap-1.5 text-[11px] text-stone-600 dark:text-zinc-300 truncate">
                              <span className="truncate">
                                {f.candidateTrack.artists.join(' / ')}
                                {f.candidateTrack.album ? ` · ${f.candidateTrack.album}` : ''}
                              </span>
                              {f.candidateTrack.durationMs ? (
                                <span className="font-mono tabular-nums shrink-0 text-[#26664c] dark:text-emerald-400">
                                  · {formatDuration(f.candidateTrack.durationMs)}
                                </span>
                              ) : null}
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
