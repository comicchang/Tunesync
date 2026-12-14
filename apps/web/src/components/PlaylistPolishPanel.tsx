import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Disc3,
  Loader2,
  RefreshCw,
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

const SORT_OPTIONS: Array<{
  value: PlaylistPolishSortBy;
  labelKey: TranslationKey;
  code: string;
  stampCode: string;
}> = [
  { value: 'artist_asc', labelKey: 'playlistPolish.sortArtistAsc', code: '01', stampCode: 'ARTIST A-Z' },
  { value: 'title_asc', labelKey: 'playlistPolish.sortTitleAsc', code: '02', stampCode: 'TITLE A-Z' },
  { value: 'release_date_desc', labelKey: 'playlistPolish.sortDateDesc', code: '03', stampCode: 'RELEASE NEWEST' },
  { value: 'release_date_asc', labelKey: 'playlistPolish.sortDateAsc', code: '04', stampCode: 'RELEASE OLDEST' },
  { value: 'duration_asc', labelKey: 'playlistPolish.sortDurationAsc', code: '05', stampCode: 'DURATION SHORTEST' },
];

const SIDE_PAGE_SIZE = 30;

function getVinylSideCode(pageIdx: number): string {
  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  if (pageIdx < 26) return letters[pageIdx]!;
  const first = letters[Math.floor(pageIdx / 26) - 1] ?? 'A';
  const second = letters[pageIdx % 26] ?? 'A';
  return `${first}${second}`;
}

function formatTotalRuntime(totalMs: number, isEn: boolean): string {
  if (!totalMs || totalMs <= 0) return '0m';
  const totalMin = Math.round(totalMs / 60000);
  if (totalMin < 60) {
    return isEn ? `${totalMin} MIN` : `${totalMin}m`;
  }
  const hours = totalMin / 60;
  if (hours >= 10) {
    return isEn ? `${hours.toFixed(1)} HOURS` : `${hours.toFixed(1)}h`;
  }
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return isEn ? `${h}H ${m}M` : `${h}h ${m}m`;
}

/** Deterministic Swiss studio 1D barcode SVG for album back-cover imprint */
function MasteringBarcode({ seed }: { seed: string }) {
  const bars = useMemo(() => {
    let hash = 2166136261;
    for (let i = 0; i < seed.length; i += 1) {
      hash ^= seed.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    const widths: number[] = [2, 1, 2]; // start guard
    for (let i = 0; i < 24; i += 1) {
      hash = Math.imul(hash ^ (i * 2654435761), 16777619) >>> 0;
      widths.push((hash % 3) + 1);
    }
    widths.push(2, 1, 2); // end guard
    const rects: Array<{ x: number; w: number }> = [];
    let x = 0;
    for (let i = 0; i < widths.length; i += 1) {
      const w = widths[i]!;
      if (i % 2 === 0) {
        rects.push({ x, w });
      }
      x += w;
    }
    return { rects, totalWidth: x };
  }, [seed]);

  return (
    <svg
      viewBox={`0 0 ${bars.totalWidth} 22`}
      className="h-[22px] w-[96px] text-[#141413] dark:text-zinc-300 opacity-80 shrink-0"
      aria-hidden="true"
    >
      {bars.rects.map((r, i) => (
        <rect key={i} x={r.x} y={0} width={r.w} height={22} fill="currentColor" />
      ))}
    </svg>
  );
}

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
  const [sidePage, setSidePage] = useState(0);
  const previewSeqRef = useRef(0);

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
      const reqSeq = ++previewSeqRef.current;
      setLoadingPreview(true);
      try {
        const res = await api.previewPlaylistPolish({
          accountId,
          playlistId,
          playlistName: currentPlaylist?.name,
          sortBy: overrideSortBy ?? sortBy,
        });
        if (previewSeqRef.current === reqSeq) {
          setPreview(res);
          setSidePage(0);
        }
      } catch (err) {
        if (previewSeqRef.current === reqSeq) {
          onNotify(err instanceof Error ? err.message : String(err), true);
        }
      } finally {
        if (previewSeqRef.current === reqSeq) {
          setLoadingPreview(false);
        }
      }
    },
    [accountId, playlistId, currentPlaylist?.name, sortBy, onNotify],
  );

  // Auto-load cue sheet preview in polish mode whenever playlist or sort rule changes
  useEffect(() => {
    if (mode !== 'polish' || !accountId || !playlistId) return;
    void handleLoadPreview(sortBy);
  }, [mode, accountId, playlistId, sortBy, handleLoadPreview]);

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

  const totalPreviewDurationMs = useMemo(() => {
    if (!preview) return 0;
    return preview.proposedOrder.reduce((sum, item) => sum + (item.durationMs ?? 0), 0);
  }, [preview]);

  const totalSides = useMemo(() => {
    if (!preview || preview.proposedOrder.length === 0) return 1;
    return Math.max(1, Math.ceil(preview.proposedOrder.length / SIDE_PAGE_SIZE));
  }, [preview]);

  const safeSidePage = Math.min(sidePage, totalSides - 1);
  const currentSortMeta = SORT_OPTIONS.find((o) => o.value === sortBy) ?? SORT_OPTIONS[0]!;
  const currentAccount = useMemo(
    () => writableAccounts.find((a) => a.id === accountId) ?? null,
    [writableAccounts, accountId],
  );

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

  /* =========================================================================
     MODE 1 (Scheme C): Album Back-Cover Mastering Cue Sheet + Toggle Control Deck
     ========================================================================= */
  if (mode === 'polish') {
    const sideStart = safeSidePage * SIDE_PAGE_SIZE;
    const sideTracks = preview
      ? preview.proposedOrder.slice(sideStart, sideStart + SIDE_PAGE_SIZE)
      : [];
    const currentSideCode = getVinylSideCode(safeSidePage);
    const showReleaseYear = sortBy === 'release_date_desc' || sortBy === 'release_date_asc';

    // Show a sliding window of up to 6 side tabs for large playlists
    const visibleSideIndices: number[] = [];
    const maxVisibleTabs = 5;
    let startTab = Math.max(0, safeSidePage - 2);
    const endTab = Math.min(totalSides - 1, startTab + maxVisibleTabs - 1);
    startTab = Math.max(0, endTab - maxVisibleTabs + 1);
    for (let i = startTab; i <= endTab; i += 1) {
      visibleSideIndices.push(i);
    }

    return (
      <div className="grid grid-cols-1 lg:grid-cols-[336px_minmax(0,1fr)] xl:grid-cols-[364px_minmax(0,1fr)] gap-4 items-stretch">
        {/* LEFT COLUMN: Tactile Mastering Control Deck */}
        <section className="rounded-[24px] bg-white dark:bg-zinc-900 border border-stone-200/85 dark:border-zinc-800 shadow-[0_4px_20px_rgba(20,20,19,0.03)] p-5 flex flex-col justify-between gap-5">
          <div className="space-y-5">
            {/* 1. Playlist Selection */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10.5px] font-mono uppercase tracking-[0.09em] text-stone-400 dark:text-zinc-500">
                  {t('playlistPolish.cueSelectionHeader')}
                </span>
                <button
                  type="button"
                  disabled={!accountId || !playlistId || loadingPreview}
                  onClick={() => void handleLoadPreview()}
                  title={t('playlistPolish.analyzeBtn')}
                  aria-label={t('playlistPolish.analyzeBtn')}
                  className="size-6 rounded-md grid place-items-center text-stone-400 hover:text-[#141413] hover:bg-stone-100 dark:hover:bg-zinc-800 dark:hover:text-zinc-100 transition-colors cursor-pointer disabled:opacity-40"
                >
                  <RefreshCw className={cn('size-3.5', loadingPreview && 'animate-spin')} />
                </button>
              </div>

              <div className="space-y-2">
                <Select
                  size="sm"
                  value={accountId}
                  options={accountSelectOptions}
                  onValueChange={(val) => {
                    setAccountId(val);
                    setPreview(null);
                  }}
                  aria-label={t('playlistPolish.accountLabel')}
                />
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
                  aria-label={t('playlistPolish.playlistLabel')}
                />
              </div>
            </div>

            {/* 2. Tactile Rocker Switches for Sorting Criteria */}
            <div className="space-y-2">
              <div className="text-[10.5px] font-mono uppercase tracking-[0.09em] text-stone-400 dark:text-zinc-500">
                {t('playlistPolish.cueCriteriaHeader')}
              </div>

              <div className="space-y-2">
                {SORT_OPTIONS.map((opt) => {
                  const active = sortBy === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      disabled={sorting}
                      onClick={() => setSortBy(opt.value)}
                      className={cn(
                        'w-full rounded-xl px-3.5 py-2.5 border flex items-center justify-between gap-3 text-left transition-all cursor-pointer disabled:opacity-50',
                        active
                          ? 'bg-white dark:bg-zinc-800/80 border-stone-300/95 dark:border-zinc-600 shadow-[0_2px_10px_rgba(20,20,19,0.05)]'
                          : 'bg-stone-50/55 dark:bg-zinc-950/30 border-stone-200/70 dark:border-zinc-800/80 hover:border-stone-300 dark:hover:border-zinc-700',
                      )}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        {active ? (
                          <span className="size-1.5 rounded-full bg-[#c94a22] shrink-0" />
                        ) : null}
                        <span
                          className={cn(
                            'font-mono text-[11px] tabular-nums shrink-0',
                            active
                              ? 'text-[#141413] dark:text-zinc-100 font-semibold'
                              : 'text-stone-400 dark:text-zinc-500',
                          )}
                        >
                          {opt.code}
                        </span>
                        <span
                          className={cn(
                            'text-[13px] truncate',
                            active
                              ? 'font-semibold text-[#141413] dark:text-zinc-100'
                              : 'font-medium text-stone-600 dark:text-zinc-400',
                          )}
                        >
                          {t(opt.labelKey)}
                        </span>
                      </div>

                      {/* Physical Rocker Toggle Pill */}
                      <span
                        aria-hidden="true"
                        className={cn(
                          'relative inline-flex h-[20px] w-[36px] shrink-0 items-center rounded-full p-[2px] transition-colors duration-200',
                          active
                            ? 'bg-[#c94a22] shadow-[inset_0_1px_2px_rgba(0,0,0,0.2)]'
                            : 'bg-stone-200/90 dark:bg-zinc-800 shadow-[inset_0_1px_2px_rgba(0,0,0,0.1)]',
                        )}
                      >
                        <span
                          className={cn(
                            'size-[16px] rounded-full bg-white shadow-[0_1px_3px_rgba(0,0,0,0.25)] transition-transform duration-200',
                            active ? 'translate-x-[16px]' : 'translate-x-0',
                          )}
                        />
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* 3. Graph-Paper Summary Counter + Primary Action */}
          <div className="space-y-3 pt-2 border-t border-stone-100 dark:border-zinc-800/80">
            <div
              className="rounded-xl border border-stone-200/85 dark:border-zinc-800 bg-[#fcfcfb] dark:bg-zinc-950/60 px-4 py-3.5 space-y-1.5"
              style={{
                backgroundImage:
                  'linear-gradient(to right, rgba(20,20,19,0.032) 1px, transparent 1px), linear-gradient(to bottom, rgba(20,20,19,0.032) 1px, transparent 1px)',
                backgroundSize: '16px 16px',
              }}
            >
              {preview ? (
                <>
                  <div className="flex items-baseline gap-1.5 flex-wrap">
                    <span
                      className={cn(
                        'font-mono font-bold text-[22px] leading-none tabular-nums',
                        preview.orderChanged
                          ? 'text-[#141413] dark:text-zinc-100'
                          : 'text-[#26664c] dark:text-emerald-400',
                      )}
                    >
                      {changedTrackCount}
                    </span>
                    <span className="font-mono text-sm text-stone-400 dark:text-zinc-500 tabular-nums">
                      / {preview.totalTracks}
                    </span>
                    <span className="text-xs text-stone-600 dark:text-zinc-400 ml-0.5">
                      {preview.orderChanged
                        ? t('playlistPolish.cueOrderMovedLabel')
                        : t('playlistPolish.sortUnchangedHint')}
                    </span>
                  </div>
                  <div className="text-[11px] font-mono text-stone-400 dark:text-zinc-500 flex items-center gap-2 flex-wrap">
                    <span>
                      {t('playlistPolish.cueTotalDuration', {
                        duration: formatTotalRuntime(totalPreviewDurationMs, isEn),
                      })}
                    </span>
                    <span>·</span>
                    <span>{currentSortMeta.stampCode}</span>
                  </div>
                </>
              ) : (
                <div className="text-xs text-stone-400 dark:text-zinc-500 font-mono">
                  {loadingPreview ? t('common.loading') : '— / —'}
                </div>
              )}
            </div>

            {preview && !preview.canModify && (
              <p className="text-[11px] text-[#c94a22] px-1">
                {t('playlistPolish.cueReadOnlyHint')}
              </p>
            )}

            <button
              type="button"
              disabled={sorting || loadingPreview || !preview?.orderChanged || !preview.canModify}
              onClick={() => void handleApplySort()}
              className="w-full h-11 px-4 rounded-xl bg-[#141413] hover:bg-[#c94a22] text-white dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-[#e86b3c] dark:hover:text-white text-[13.5px] font-semibold flex items-center justify-between transition-all cursor-pointer disabled:opacity-40 disabled:hover:bg-[#141413] shadow-[0_2px_10px_rgba(20,20,19,0.12)]"
            >
              <span className="inline-flex items-center gap-2">
                {sorting && <Loader2 className="size-4 animate-spin" />}
                <span>{t('playlistPolish.cueWriteSortBtn')}</span>
              </span>
              <ArrowRight className="size-4" aria-hidden="true" />
            </button>
          </div>
        </section>

        {/* RIGHT COLUMN: Album Back-Cover Mastering Cue Sheet */}
        <section className="rounded-[24px] bg-white dark:bg-zinc-900 border border-stone-200/85 dark:border-zinc-800 shadow-[0_4px_20px_rgba(20,20,19,0.03)] flex flex-col justify-between overflow-hidden min-h-[580px]">
          {loadingPreview && !preview ? (
            <div className="flex-1 grid place-items-center p-12 text-center">
              <div className="space-y-2.5">
                <Loader2 className="size-5 animate-spin text-[#c94a22] mx-auto" />
                <div className="text-xs font-mono text-stone-400 dark:text-zinc-500">
                  {t('common.loading')}
                </div>
              </div>
            </div>
          ) : !preview ? (
            <div className="flex-1 grid place-items-center p-10">
              <EmptyState
                illustration={<SyncRulesEmblem />}
                title={t('playlistPolish.emptySortHintTitle')}
                description={t('playlistPolish.emptySortHintDesc')}
              />
            </div>
          ) : (
            <>
              <div className="flex-1 flex flex-col">
                {/* Cue Sheet Top Archival Stamp & Title Block */}
                <div className="px-6 pt-5 pb-0 space-y-4">
                  <div className="flex items-center justify-between gap-3 text-[10.5px] font-mono uppercase tracking-[0.09em] text-stone-400 dark:text-zinc-500">
                    <span className="truncate">
                      PL-{preview.totalTracks} · {currentSortMeta.stampCode}
                    </span>
                    <span className="hidden sm:inline shrink-0">
                      TUNESYNC · {t('playlistPolish.cueSheetStamp')}
                    </span>
                  </div>

                  <div className="space-y-1.5">
                    <h3 className="text-[24px] sm:text-[26px] font-bold tracking-tight text-[#141413] dark:text-zinc-100 leading-tight truncate">
                      {preview.playlistName || currentPlaylist?.name || t('playlistPolish.sortTitle')}
                    </h3>
                    <div className="flex items-center gap-2 flex-wrap text-[11px] font-mono uppercase tracking-[0.04em] text-stone-500 dark:text-zinc-400">
                      <span className="inline-flex items-center gap-1.5">
                        <PlatformLogo
                          platform={preview.platform ?? currentAccount?.platform ?? 'spotify'}
                          className="size-3.5"
                        />
                        <span>{getPlatformLabel(preview.platform, isEn)}</span>
                      </span>
                      <span className="text-stone-300 dark:text-zinc-700">·</span>
                      <span>
                        {t('playlistPolish.cueTracksCount', { count: preview.totalTracks })}
                      </span>
                      {totalPreviewDurationMs > 0 && (
                        <>
                          <span className="text-stone-300 dark:text-zinc-700">·</span>
                          <span>{formatTotalRuntime(totalPreviewDurationMs, isEn)}</span>
                        </>
                      )}
                      {loadingPreview && (
                        <Loader2 className="size-3 animate-spin text-[#c94a22] ml-1" />
                      )}
                    </div>
                  </div>

                  {/* Side A / Side B / Side C... Pagination Strip */}
                  <div className="border-b border-stone-200/80 dark:border-zinc-800 flex items-center justify-between gap-2 pt-1">
                    <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
                      {visibleSideIndices.map((idx) => {
                        const active = idx === safeSidePage;
                        const sCode = getVinylSideCode(idx);
                        const fromNum = idx * SIDE_PAGE_SIZE + 1;
                        const toNum = Math.min(preview.totalTracks, (idx + 1) * SIDE_PAGE_SIZE);
                        return (
                          <button
                            key={idx}
                            type="button"
                            onClick={() => setSidePage(idx)}
                            className={cn(
                              'relative pb-2.5 px-2.5 text-[11.5px] font-mono whitespace-nowrap transition-colors cursor-pointer',
                              active
                                ? 'font-bold text-[#141413] dark:text-zinc-100'
                                : 'text-stone-400 hover:text-stone-700 dark:text-zinc-500 dark:hover:text-zinc-300',
                            )}
                          >
                            <span>
                              {t('playlistPolish.cueSideLabel', { side: sCode })} (
                              {String(fromNum).padStart(2, '0')}–{String(toNum).padStart(2, '0')})
                            </span>
                            {active && (
                              <span className="absolute bottom-0 inset-x-1 h-[2px] rounded-full bg-[#c94a22]" />
                            )}
                          </button>
                        );
                      })}
                    </div>

                    {totalSides > 1 && (
                      <div className="flex items-center gap-1 pb-2 shrink-0">
                        <button
                          type="button"
                          disabled={safeSidePage <= 0}
                          onClick={() => setSidePage((p) => Math.max(0, p - 1))}
                          aria-label={t('common.prevPage')}
                          className="size-6 rounded-md border border-stone-200/80 dark:border-zinc-800 grid place-items-center text-stone-500 hover:text-[#141413] hover:border-stone-400 disabled:opacity-30 cursor-pointer transition-colors"
                        >
                          <ChevronLeft className="size-3.5" />
                        </button>
                        <span className="text-[10.5px] font-mono tabular-nums text-stone-400 px-1">
                          {safeSidePage + 1}/{totalSides}
                        </span>
                        <button
                          type="button"
                          disabled={safeSidePage >= totalSides - 1}
                          onClick={() => setSidePage((p) => Math.min(totalSides - 1, p + 1))}
                          aria-label={t('common.nextPage')}
                          className="size-6 rounded-md border border-stone-200/80 dark:border-zinc-800 grid place-items-center text-stone-500 hover:text-[#141413] hover:border-stone-400 disabled:opacity-30 cursor-pointer transition-colors"
                        >
                          <ChevronRight className="size-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                {/* Swiss Dot-Leader Mastering Tracklist */}
                <div className="flex-1 px-6 py-2 overflow-y-auto max-h-[430px] divide-y divide-stone-100/90 dark:divide-zinc-800/60">
                  {sideTracks.map((item, localIdx) => {
                    const globalIdx = sideStart + localIdx;
                    const delta = item.index - globalIdx; // positive => moved up
                    const showSpecialVersion =
                      item.versionType &&
                      item.versionType !== 'UNKNOWN' &&
                      item.versionType !== 'STUDIO';

                    return (
                      <div
                        key={`${item.trackId}-${item.index}`}
                        className="py-2.5 flex items-baseline gap-2.5 text-[13px] group/row"
                      >
                        {/* Monospace Track Number */}
                        <span className="w-7 text-right font-mono text-[11.5px] tabular-nums text-stone-400 dark:text-zinc-500 shrink-0">
                          {String(globalIdx + 1).padStart(2, '0')}
                        </span>

                        {/* Title + Artist + Optional Non-Studio Version Tag */}
                        <div className="min-w-0 max-w-[68%] flex items-baseline gap-1.5 truncate">
                          <span className="font-medium text-[#141413] dark:text-zinc-100 truncate">
                            {item.title}
                          </span>
                          <span className="text-stone-400 dark:text-zinc-500 text-[12px] truncate">
                            · {item.artists.join(' / ')}
                          </span>
                          {showSpecialVersion && (
                            <span className="text-[10px] font-mono uppercase text-stone-400 dark:text-zinc-500 shrink-0">
                              [{item.versionType}]
                            </span>
                          )}
                        </div>

                        {/* Authentic Swiss Dotted Leader Line */}
                        <span
                          aria-hidden="true"
                          className="flex-1 min-w-[20px] border-b border-dotted border-stone-300/90 dark:border-zinc-700/80 mb-[3px]"
                        />

                        {/* Right Tabular Telemetry: Year (optional) + Duration + Rank Delta */}
                        <div className="flex items-baseline gap-3 shrink-0 font-mono text-[11.5px] tabular-nums">
                          {showReleaseYear && item.releaseDate && (
                            <span className="hidden sm:inline text-stone-400 dark:text-zinc-500">
                              {item.releaseDate.slice(0, 10)}
                            </span>
                          )}
                          <span className="text-stone-500 dark:text-zinc-400 w-[38px] text-right">
                            {item.durationMs ? formatDuration(item.durationMs) : '--:--'}
                          </span>
                          <span
                            className={cn(
                              'w-[44px] text-right font-semibold',
                              delta > 0
                                ? 'text-[#26664c] dark:text-emerald-400'
                                : delta < 0
                                  ? 'text-stone-400 dark:text-zinc-500 font-normal'
                                  : 'text-stone-300 dark:text-zinc-700 font-normal',
                            )}
                          >
                            {delta > 0 ? `↑${delta}` : delta < 0 ? `↓${Math.abs(delta)}` : '·'}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Bottom Album Back-Cover Archive Imprint + Crisp Barcode */}
              <div className="px-6 py-3.5 border-t border-stone-100 dark:border-zinc-800/80 bg-stone-50/40 dark:bg-zinc-950/30 flex items-center justify-between gap-4">
                <div className="text-[9.5px] font-mono uppercase tracking-[0.1em] text-stone-400 dark:text-zinc-500 truncate">
                  TUNESYNC AUDIO MASTERING ARCHIVE · PL-{preview.totalTracks} · SIDE{' '}
                  {currentSideCode}
                </div>
                <MasteringBarcode seed={`${preview.playlistId}-${preview.totalTracks}-${sortBy}`} />
              </div>
            </>
          )}
        </section>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Crisp Pure-White Target Playlist Picker + Upgrade Strategy Deck */}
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
          </div>
        </div>

        {/* Clean Upgrade Strategy Selector Bar */}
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
      </section>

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
