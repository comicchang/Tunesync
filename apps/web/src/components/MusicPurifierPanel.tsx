import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AudioLines,
  Ban,
  Check,
  CheckCircle2,
  Disc3,
  ExternalLink,
  HelpCircle,
  ListPlus,
  Music2,
  Pause,
  Play,
  RefreshCw,
  ScanSearch,
  Search,
  X,
} from 'lucide-react';
import type {
  MusicContentCategory,
  MusicContentVerdict,
  MusicPurifyItemDto,
  MusicPurifyScanResponseDto,
  Platform,
  PlatformAccountDto,
  PlaylistSummary,
} from '@tunesync/shared';
import { api } from '../api';
import { formatDuration, getPlatformLabel } from './Badges';
import { MusicPurifierEmblem } from './EmptyIllustrations';
import { PlatformLogo } from './PlatformLogos';
import {
  Button,
  EmptyState,
  FormField,
  Input,
  Modal,
  SegmentedControl,
  Select,
  Switch,
  cn,
  type SelectOption,
} from './ui';
import { useI18n } from '../lib/i18n';

interface Props {
  accounts: PlatformAccountDto[];
  onNotify: (msg: string, isError?: boolean) => void;
  onRefreshGlobal?: () => Promise<void>;
  onNavigateAccounts?: () => void;
}

type VerdictFilter = 'all' | MusicContentVerdict;

const MIXED_MEDIA_PLATFORMS = new Set<Platform>(['youtube', 'youtube_music', 'bilibili']);

function isWritableAccount(acc: PlatformAccountDto): boolean {
  if (acc.authMode === 'public_only') return false;
  return true;
}

function getCategoryTranslationKey(category: MusicContentCategory) {
  return `purifier.cat.${category}` as const;
}

export function MusicPurifierPanel({
  accounts,
  onNotify,
  onRefreshGlobal,
  onNavigateAccounts,
}: Props) {
  const { t, isEn } = useI18n();

  // Prioritize YouTube, YouTube Music, and Bilibili first, then other connected accounts
  const sortedAccounts = useMemo(() => {
    const mixed = accounts.filter((a) => MIXED_MEDIA_PLATFORMS.has(a.platform));
    const others = accounts.filter((a) => !MIXED_MEDIA_PLATFORMS.has(a.platform));
    return [...mixed, ...others];
  }, [accounts]);

  const writableAccounts = useMemo(() => accounts.filter(isWritableAccount), [accounts]);

  const [accountId, setAccountId] = useState<string>('');
  const [playlists, setPlaylists] = useState<PlaylistSummary[]>([]);
  const [loadingPlaylists, setLoadingPlaylists] = useState(false);
  const [playlistId, setPlaylistId] = useState<string>('');
  const [useAi, setUseAi] = useState(true);
  const [scanning, setScanning] = useState(false);
  const [scanResult, setScanResult] = useState<MusicPurifyScanResponseDto | null>(null);

  const [verdictFilter, setVerdictFilter] = useState<VerdictFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [savingOverrideKeys, setSavingOverrideKeys] = useState<Set<string>>(new Set());
  const [batchUpdating, setBatchUpdating] = useState(false);

  // Lightweight inline preview audio state (when previewUrl is available)
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playingPreviewKey, setPlayingPreviewKey] = useState<string | null>(null);

  // Extract standalone playlist modal state
  const [extractOpen, setExtractOpen] = useState(false);
  const [targetAccountId, setTargetAccountId] = useState<string>('');
  const [extractMode, setExtractMode] = useState<'create' | 'existing'>('create');
  const [newPlaylistName, setNewPlaylistName] = useState('');
  const [targetPlaylists, setTargetPlaylists] = useState<PlaylistSummary[]>([]);
  const [loadingTargetPlaylists, setLoadingTargetPlaylists] = useState(false);
  const [targetPlaylistId, setTargetPlaylistId] = useState('');
  const [extracting, setExtracting] = useState(false);

  const playlistsAbortRef = useRef<AbortController | null>(null);

  const stopPreviewAudio = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
      audioRef.current = null;
    }
    setPlayingPreviewKey(null);
  }, []);

  useEffect(() => {
    return () => {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current = null;
      }
    };
  }, []);

  const handleTogglePreviewAudio = useCallback(
    (trackKey: string, previewUrl?: string) => {
      if (!previewUrl) return;
      if (playingPreviewKey === trackKey) {
        stopPreviewAudio();
        return;
      }
      stopPreviewAudio();
      const audio = new Audio(previewUrl);
      audioRef.current = audio;
      setPlayingPreviewKey(trackKey);
      audio.onended = () => {
        setPlayingPreviewKey((cur) => (cur === trackKey ? null : cur));
      };
      audio.onerror = () => {
        setPlayingPreviewKey((cur) => (cur === trackKey ? null : cur));
        onNotify(t('common.audioPreviewIsCurrently'), true);
      };
      audio.play().catch(() => {
        setPlayingPreviewKey((cur) => (cur === trackKey ? null : cur));
        onNotify(t('common.browserBlockedOrFailed'), true);
      });
    },
    [playingPreviewKey, stopPreviewAudio, onNotify, t],
  );

  // Auto-select first YouTube / YT Music / Bilibili account
  useEffect(() => {
    if (sortedAccounts.length === 0) {
      setAccountId('');
      return;
    }
    if (!accountId || !sortedAccounts.some((a) => a.id === accountId)) {
      setAccountId(sortedAccounts[0]!.id);
    }
  }, [sortedAccounts, accountId]);

  const selectedAccount = useMemo(
    () => sortedAccounts.find((a) => a.id === accountId) ?? null,
    [sortedAccounts, accountId],
  );

  // Load source playlists when account changes
  useEffect(() => {
    playlistsAbortRef.current?.abort();
    stopPreviewAudio();
    if (!accountId) {
      setPlaylists([]);
      setPlaylistId('');
      return;
    }
    const ctrl = new AbortController();
    playlistsAbortRef.current = ctrl;
    setLoadingPlaylists(true);
    setScanResult(null);
    setSelectedIds(new Set());

    api
      .getPlaylists(accountId, { signal: ctrl.signal })
      .then((list) => {
        if (ctrl.signal.aborted) return;
        setPlaylists(list);
        if (list.length > 0) {
          // Prefer LM (Liked Music), LL (Liked Videos), WL (Watch Later), or default first
          const preferred =
            list.find((p) => p.id === 'LM' || p.id === 'LL' || p.id === 'WL') ?? list[0]!;
          setPlaylistId(preferred.id);
        } else {
          setPlaylistId('');
        }
      })
      .catch((err) => {
        if (ctrl.signal.aborted) return;
        setPlaylists([]);
        setPlaylistId('');
        onNotify(err instanceof Error ? err.message : String(err), true);
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setLoadingPlaylists(false);
      });

    return () => ctrl.abort();
  }, [accountId, onNotify, stopPreviewAudio]);

  const selectedPlaylist = useMemo(
    () => playlists.find((p) => p.id === playlistId) ?? null,
    [playlists, playlistId],
  );

  const runScan = useCallback(
    async (forceReclassify = false) => {
      if (!accountId || !playlistId) return;
      stopPreviewAudio();
      setScanning(true);
      try {
        const res = await api.scanPlaylistMusicPurifier({
          accountId,
          playlistId,
          playlistName: selectedPlaylist?.name,
          useAi,
          forceReclassify,
        });
        setScanResult(res);
        setVerdictFilter('all');
        setSearchQuery('');
        // Pre-select all verified MUSIC items for one-click extraction
        setSelectedIds(
          new Set(
            res.items
              .filter((it) => it.classification.verdict === 'MUSIC')
              .map((it) => it.track.trackId),
          ),
        );
        onNotify(
          t('purifier.scanSuccess', {
            total: res.total,
            music: res.musicCount,
            nonMusic: res.nonMusicCount,
            uncertain: res.uncertainCount,
          }),
        );
      } catch (err) {
        onNotify(err instanceof Error ? err.message : String(err), true);
      } finally {
        setScanning(false);
      }
    },
    [accountId, playlistId, selectedPlaylist?.name, useAi, onNotify, t, stopPreviewAudio],
  );

  const applyLocalOverrides = useCallback(
    (
      updatedItems: Array<{
        trackKey: string;
        verdict: MusicContentVerdict;
        reason: string;
        category: MusicContentCategory;
      }>,
    ) => {
      setScanResult((prev) => {
        if (!prev) return prev;
        const patchMap = new Map(updatedItems.map((u) => [u.trackKey, u]));
        let musicCount = 0;
        let nonMusicCount = 0;
        let uncertainCount = 0;
        let manualCount = 0;

        const nextItems: MusicPurifyItemDto[] = prev.items.map((item) => {
          const patch = patchMap.get(item.classification.trackKey);
          const nextCls = patch
            ? {
                ...item.classification,
                verdict: patch.verdict,
                category: patch.category,
                reason: patch.reason,
                source: 'MANUAL' as const,
                confidence: 1,
                updatedAt: Date.now(),
              }
            : item.classification;
          if (nextCls.verdict === 'MUSIC') musicCount += 1;
          else if (nextCls.verdict === 'NON_MUSIC') nonMusicCount += 1;
          else uncertainCount += 1;
          if (nextCls.source === 'MANUAL') manualCount += 1;
          return { ...item, classification: nextCls };
        });

        return {
          ...prev,
          musicCount,
          nonMusicCount,
          uncertainCount,
          manualCount,
          items: nextItems,
        };
      });
    },
    [],
  );

  const handleToggleItemVerdict = async (
    item: MusicPurifyItemDto,
    nextVerdict: MusicContentVerdict,
  ) => {
    const key = item.classification.trackKey;
    setSavingOverrideKeys((prev) => new Set(prev).add(key));
    try {
      const res = await api.overrideMusicPurifier({
        overrides: [
          {
            platform: item.track.platform,
            trackId: item.track.trackId,
            verdict: nextVerdict,
            category: nextVerdict === 'MUSIC' ? 'song' : 'other',
          },
        ],
      });
      applyLocalOverrides(res.items);
      // Sync selection checkbox automatically when flipping verdict
      setSelectedIds((prev) => {
        const next = new Set(prev);
        if (nextVerdict === 'MUSIC') next.add(item.track.trackId);
        else next.delete(item.track.trackId);
        return next;
      });
      onNotify(t('purifier.overrideSaved', { count: res.updated }));
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setSavingOverrideKeys((prev) => {
        const next = new Set(prev);
        next.delete(key);
        return next;
      });
    }
  };

  const handleBatchMark = async (nextVerdict: MusicContentVerdict) => {
    if (!scanResult || selectedIds.size === 0) return;
    const targets = scanResult.items.filter((it) => selectedIds.has(it.track.trackId));
    if (targets.length === 0) return;

    setBatchUpdating(true);
    try {
      const res = await api.overrideMusicPurifier({
        overrides: targets.map((it) => ({
          platform: it.track.platform,
          trackId: it.track.trackId,
          verdict: nextVerdict,
          category: nextVerdict === 'MUSIC' ? 'song' : 'other',
        })),
      });
      applyLocalOverrides(res.items);
      if (nextVerdict === 'NON_MUSIC') {
        setSelectedIds(new Set());
      }
      onNotify(t('purifier.overrideSaved', { count: res.updated }));
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBatchUpdating(false);
    }
  };

  const filteredItems = useMemo(() => {
    if (!scanResult) return [];
    const q = searchQuery.trim().toLowerCase();
    return scanResult.items.filter((item) => {
      if (verdictFilter !== 'all' && item.classification.verdict !== verdictFilter) {
        return false;
      }
      if (q) {
        const hay = [
          item.track.title,
          item.track.channelName ?? '',
          ...item.track.artists,
          item.classification.reason,
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [scanResult, verdictFilter, searchQuery]);

  // Open extract modal with smart defaults (same account if writable, else first writable)
  const openExtractModal = () => {
    if (!scanResult || selectedIds.size === 0) return;
    const defaultTarget =
      writableAccounts.find((a) => a.id === scanResult.accountId) ??
      writableAccounts.find((a) => a.platform === scanResult.platform) ??
      writableAccounts[0] ??
      null;
    setTargetAccountId(defaultTarget?.id ?? '');
    setExtractMode('create');
    setNewPlaylistName(
      `${scanResult.playlistName} · ${t('purifier.defaultNewNameSuffix')}`.slice(0, 120),
    );
    setTargetPlaylistId('');
    setExtractOpen(true);
  };

  // Load target playlists when appending to existing playlist
  useEffect(() => {
    if (!extractOpen || !targetAccountId) {
      setTargetPlaylists([]);
      return;
    }
    let active = true;
    setLoadingTargetPlaylists(true);
    api
      .getPlaylists(targetAccountId)
      .then((list) => {
        if (!active) return;
        const editable = list.filter((p) => p.editable !== false && p.id !== 'LL' && p.id !== 'LM');
        setTargetPlaylists(editable.length > 0 ? editable : list);
        if (editable.length > 0) setTargetPlaylistId(editable[0]!.id);
        else if (list.length > 0) setTargetPlaylistId(list[0]!.id);
        else setTargetPlaylistId('');
      })
      .catch(() => {
        if (active) setTargetPlaylists([]);
      })
      .finally(() => {
        if (active) setLoadingTargetPlaylists(false);
      });
    return () => {
      active = false;
    };
  }, [extractOpen, targetAccountId]);

  const targetAccount = useMemo(
    () => writableAccounts.find((a) => a.id === targetAccountId) ?? null,
    [writableAccounts, targetAccountId],
  );
  const isSamePlatformExtract = Boolean(
    scanResult && targetAccount && scanResult.platform === targetAccount.platform,
  );

  const handleConfirmExtract = async () => {
    if (!scanResult || !targetAccountId || selectedIds.size === 0) return;
    setExtracting(true);
    try {
      const selectedTrackList = scanResult.items
        .filter((it) => selectedIds.has(it.track.trackId))
        .map((it) => it.track);
      const res = await api.extractPureMusicPlaylist({
        sourceAccountId: scanResult.accountId,
        sourcePlaylistId: scanResult.playlistId,
        targetAccountId,
        createNewPlaylist: extractMode === 'create',
        ...(extractMode === 'create'
          ? { newPlaylistName: newPlaylistName.trim() }
          : { targetPlaylistId }),
        trackIds: [...selectedIds],
        tracks: selectedTrackList,
      });
      onNotify(res.message);
      setExtractOpen(false);
      await onRefreshGlobal?.();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setExtracting(false);
    }
  };

  const accountOptions: SelectOption[] = useMemo(
    () =>
      sortedAccounts.map((a) => ({
        value: a.id,
        label: a.displayName,
        badge: getPlatformLabel(a.platform, isEn),
        icon: <PlatformLogo platform={a.platform} className="size-4 shrink-0" />,
      })),
    [sortedAccounts, isEn],
  );

  const playlistOptions: SelectOption[] = useMemo(
    () =>
      playlists.map((p) => ({
        value: p.id,
        label: p.name,
        badge: p.trackCount != null ? `${p.trackCount}` : undefined,
      })),
    [playlists],
  );

  const targetAccountOptions: SelectOption[] = useMemo(
    () =>
      writableAccounts.map((a) => ({
        value: a.id,
        label: a.displayName,
        badge: getPlatformLabel(a.platform, isEn),
        icon: <PlatformLogo platform={a.platform} className="size-4 shrink-0" />,
      })),
    [writableAccounts, isEn],
  );

  const targetPlaylistOptions: SelectOption[] = useMemo(
    () =>
      targetPlaylists.map((p) => ({
        value: p.id,
        label: p.name,
        badge: p.trackCount != null ? `${p.trackCount}` : undefined,
      })),
    [targetPlaylists],
  );

  if (sortedAccounts.length === 0) {
    return (
      <section className="rounded-2xl bg-white dark:bg-zinc-900 border border-[#e7e2d8] dark:border-zinc-800 p-8 shadow-[0_2px_12px_rgba(28,25,23,0.03)]">
        <EmptyState
          illustration={<MusicPurifierEmblem />}
          title={t('purifier.noAccountTitle')}
          description={t('purifier.noAccountDesc')}
          action={
            onNavigateAccounts ? (
              <Button variant="primary" size="sm" onClick={onNavigateAccounts}>
                {t('videoLibrary.goConnectAccount')}
              </Button>
            ) : undefined
          }
        />
      </section>
    );
  }

  return (
    <div className="space-y-4">
      {/* Compact Acoustic Screening Control Console */}
      <section className="rounded-2xl bg-white dark:bg-zinc-900 border border-[#e7e2d8] dark:border-zinc-800 shadow-[0_2px_12px_rgba(28,25,23,0.03)] overflow-hidden">
        {/* Top Masthead Strip */}
        <div className="px-4 py-3 bg-[#faf8f4] dark:bg-zinc-950/55 border-b border-[#e7e2d8]/80 dark:border-zinc-800 flex flex-wrap items-start sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0">
            <span className="size-8 rounded-lg bg-white dark:bg-zinc-900 border border-[#e7e2d8] dark:border-zinc-700 text-stone-800 dark:text-zinc-200 grid place-items-center shrink-0 mt-0.5">
              <AudioLines className="size-4" aria-hidden="true" />
            </span>
            <div className="min-w-0 space-y-0.5">
              <h2 className="text-[13.5px] font-semibold text-stone-900 dark:text-zinc-100 leading-tight">
                {t('purifier.bannerTitle')}
              </h2>
              <p className="text-[11.5px] text-stone-500 dark:text-zinc-400 leading-relaxed max-w-3xl">
                {t('purifier.bannerDesc')}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 flex-wrap shrink-0">
            <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-lg bg-white dark:bg-zinc-900 border border-[#e7e2d8] dark:border-zinc-800">
              <Switch
                checked={useAi}
                onChange={setUseAi}
                ariaLabel={t('purifier.useAiLabel')}
              />
              <span className="text-xs font-medium text-stone-700 dark:text-zinc-300">
                {t('purifier.useAiLabel')}
              </span>
            </div>

            {selectedAccount && (
              <div className="inline-flex items-center gap-1.5 text-[11.5px] text-stone-500 dark:text-zinc-400 font-mono tabular-nums">
                <PlatformLogo platform={selectedAccount.platform} className="size-3.5" />
                <span className="font-sans">{getPlatformLabel(selectedAccount.platform, isEn)}</span>
                {selectedPlaylist?.trackCount != null && (
                  <span>· {selectedPlaylist.trackCount}</span>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Source Picker + Scan Action Row */}
        <div className="p-4 space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
            <div className="md:col-span-4 space-y-1.5">
              <div className="text-[11.5px] font-medium text-stone-500 dark:text-zinc-400">
                {t('purifier.selectAccount')}
              </div>
              <Select
                size="sm"
                value={accountId}
                options={accountOptions}
                placeholder={t('purifier.selectAccountPlaceholder')}
                onValueChange={setAccountId}
              />
            </div>

            <div className="md:col-span-5 space-y-1.5">
              <div className="text-[11.5px] font-medium text-stone-500 dark:text-zinc-400">
                {t('purifier.selectPlaylist')}
              </div>
              <Select
                size="sm"
                value={playlistId}
                options={playlistOptions}
                disabled={loadingPlaylists || playlists.length === 0}
                placeholder={
                  loadingPlaylists
                    ? t('purifier.loadingPlaylists')
                    : t('purifier.selectPlaylistPlaceholder')
                }
                onValueChange={(val) => {
                  setPlaylistId(val);
                  setScanResult(null);
                  setSelectedIds(new Set());
                  stopPreviewAudio();
                }}
              />
            </div>

            <div className="md:col-span-3 flex items-center gap-2">
              <Button
                variant="primary"
                size="sm"
                className="flex-1"
                loading={scanning}
                disabled={!accountId || !playlistId || loadingPlaylists}
                onClick={() => void runScan(false)}
              >
                {!scanning && <ScanSearch className="size-3.5" aria-hidden="true" />}
                {scanning ? t('purifier.scanning') : t('purifier.scanBtn')}
              </Button>
              {scanResult && (
                <Button
                  variant="secondary"
                  size="sm"
                  iconOnly
                  disabled={scanning}
                  title={t('purifier.rescanAiBtn')}
                  aria-label={t('purifier.rescanAiBtn')}
                  onClick={() => void runScan(true)}
                >
                  <RefreshCw className="size-3.5" aria-hidden="true" />
                </Button>
              )}
            </div>
          </div>

          {scanResult && (
            <div className="flex flex-wrap items-center gap-2 text-[11.5px]">
              {scanResult.aiAvailable ? (
                <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-[#26664c]/10 text-[#26664c] border border-[#26664c]/25 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/60 font-medium">
                  <span className="size-1.5 rounded-full bg-[#26664c] dark:bg-emerald-400" />
                  {t('purifier.aiReady', { model: scanResult.aiModel || 'LLM' })}
                </span>
              ) : (
                <span className="text-[#8f5e16] dark:text-amber-300">
                  {t('purifier.aiDisabledHint')}
                </span>
              )}
            </div>
          )}
        </div>
      </section>

      {/* Screening Results Workbench */}
      {!scanResult ? (
        <section className="rounded-2xl bg-white dark:bg-zinc-900 border border-[#e7e2d8] dark:border-zinc-800 p-8 shadow-[0_2px_12px_rgba(28,25,23,0.03)]">
          <EmptyState
            illustration={<MusicPurifierEmblem />}
            title={t('purifier.emptyHintTitle')}
            description={t('purifier.emptyHintDesc')}
          />
        </section>
      ) : (
        <section className="rounded-2xl bg-white dark:bg-zinc-900 border border-[#e7e2d8] dark:border-zinc-800 shadow-[0_2px_12px_rgba(28,25,23,0.03)] overflow-hidden">
          {/* Compact Acoustic Filter Rule Bar */}
          <div className="px-4 py-3 bg-[#faf8f4] dark:bg-zinc-950/55 border-b border-[#e7e2d8]/80 dark:border-zinc-800 flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  {
                    value: 'all',
                    label: t('purifier.filterAll', { count: scanResult.total }),
                    dotClass: 'bg-stone-500 dark:bg-zinc-400',
                  },
                  {
                    value: 'MUSIC',
                    label: t('purifier.filterMusic', { count: scanResult.musicCount }),
                    dotClass: 'bg-[#26664c] dark:bg-emerald-400',
                  },
                  {
                    value: 'NON_MUSIC',
                    label: t('purifier.filterNonMusic', { count: scanResult.nonMusicCount }),
                    dotClass: 'bg-[#d85a2b]',
                  },
                  {
                    value: 'UNCERTAIN',
                    label: t('purifier.filterUncertain', { count: scanResult.uncertainCount }),
                    dotClass: 'bg-[#c2842a]',
                  },
                ] as Array<{ value: VerdictFilter; label: string; dotClass: string }>
              ).map((tab) => {
                const active = verdictFilter === tab.value;
                return (
                  <button
                    key={tab.value}
                    type="button"
                    onClick={() => setVerdictFilter(tab.value)}
                    className={cn(
                      'inline-flex items-center gap-1.5 h-7.5 px-2.5 rounded-lg text-xs font-medium border transition-all cursor-pointer tabular-nums',
                      active
                        ? 'bg-[#1c1917] text-white border-[#1c1917] dark:bg-zinc-100 dark:text-zinc-900 dark:border-zinc-100 shadow-[0_1px_4px_rgba(28,25,23,0.14)]'
                        : 'bg-white dark:bg-zinc-900 text-stone-600 dark:text-zinc-300 border-[#e7e2d8] dark:border-zinc-800 hover:border-stone-400 dark:hover:border-zinc-600',
                    )}
                  >
                    <span
                      className={cn(
                        'size-1.5 rounded-full shrink-0',
                        active ? 'bg-[#d85a2b]' : tab.dotClass,
                      )}
                    />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>

            <div className="relative w-full lg:w-72">
              <Search
                className="size-3.5 text-stone-400 dark:text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <Input
                size="sm"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t('purifier.searchPlaceholder')}
                className="pl-8 pr-8"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label={t('library.clearSearch')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-stone-400 hover:text-stone-700 dark:text-zinc-500 dark:hover:text-zinc-300 cursor-pointer"
                >
                  <X className="size-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* Checkable Screening Track List */}
          {filteredItems.length === 0 ? (
            <div className="py-12 px-4 text-center text-xs text-stone-500 dark:text-zinc-400">
              {t('purifier.noFilteredItems')}
            </div>
          ) : (
            <div className="divide-y divide-stone-100 dark:divide-zinc-800/80">
              {filteredItems.map((item) => {
                const { track, classification } = item;
                const checked = selectedIds.has(track.trackId);
                const isSaving = savingOverrideKeys.has(classification.trackKey);
                const isMusic = classification.verdict === 'MUSIC';
                const isNonMusic = classification.verdict === 'NON_MUSIC';
                const isThisPlaying = playingPreviewKey === classification.trackKey;

                const toggleSelect = () => {
                  setSelectedIds((prev) => {
                    const next = new Set(prev);
                    if (next.has(track.trackId)) next.delete(track.trackId);
                    else next.add(track.trackId);
                    return next;
                  });
                };

                return (
                  <div
                    key={classification.trackKey}
                    className={cn(
                      'px-4 py-3 flex flex-col sm:flex-row sm:items-center gap-3 transition-colors border-l-[3px]',
                      isNonMusic
                        ? 'border-l-[#d85a2b]/70 bg-[#d85a2b]/[0.03] dark:bg-[#e86b3c]/[0.06] hover:bg-[#d85a2b]/[0.055]'
                        : isMusic
                          ? 'border-l-[#26664c]/65 dark:border-l-emerald-500/70 bg-white dark:bg-zinc-900 hover:bg-[#faf8f4]/80 dark:hover:bg-zinc-800/40'
                          : 'border-l-[#c2842a]/70 bg-[#c2842a]/[0.025] dark:bg-amber-950/10 hover:bg-[#c2842a]/[0.05]',
                    )}
                  >
                    <div className="flex items-start sm:items-center gap-3 min-w-0 flex-1">
                      {/* Tactile Selection Checkbox */}
                      <button
                        type="button"
                        role="checkbox"
                        aria-checked={checked}
                        aria-label={track.title}
                        onClick={toggleSelect}
                        className={cn(
                          'mt-1 sm:mt-0 size-4.5 rounded-[5px] border grid place-items-center shrink-0 transition-all cursor-pointer',
                          checked
                            ? 'bg-[#1c1917] border-[#1c1917] text-white dark:bg-zinc-100 dark:border-zinc-100 dark:text-zinc-900'
                            : 'bg-white dark:bg-zinc-900 border-stone-300 dark:border-zinc-600 hover:border-stone-500',
                        )}
                      >
                        {checked && <Check className="size-3 stroke-[2.5]" />}
                      </button>

                      {/* Cover Thumbnail + Audio Preview Trigger (if previewUrl available) */}
                      {track.previewUrl ? (
                        <button
                          type="button"
                          onClick={() =>
                            handleTogglePreviewAudio(classification.trackKey, track.previewUrl)
                          }
                          title={
                            isThisPlaying ? t('common.pausePreview') : t('common.play30sPreview')
                          }
                          className="relative size-11 rounded-lg overflow-hidden bg-stone-100 dark:bg-zinc-800 ring-1 ring-black/10 dark:ring-white/10 shrink-0 group cursor-pointer shadow-[0_2px_6px_rgba(28,25,23,0.08)]"
                        >
                          {track.coverUrl ? (
                            <img
                              src={track.coverUrl}
                              alt=""
                              loading="lazy"
                              referrerPolicy="no-referrer"
                              className="size-full object-cover"
                            />
                          ) : (
                            <span className="size-full grid place-items-center text-stone-400 dark:text-zinc-500">
                              <Disc3 className="size-4.5" />
                            </span>
                          )}
                          <span
                            className={cn(
                              'absolute inset-0 bg-[#1c1917]/55 text-white grid place-items-center transition-opacity',
                              isThisPlaying
                                ? 'opacity-100'
                                : 'opacity-0 group-hover:opacity-100',
                            )}
                          >
                            {isThisPlaying ? (
                              <Pause className="size-3.5 fill-current" />
                            ) : (
                              <Play className="size-3.5 fill-current ml-0.5" />
                            )}
                          </span>
                        </button>
                      ) : track.coverUrl ? (
                        <img
                          src={track.coverUrl}
                          alt=""
                          loading="lazy"
                          referrerPolicy="no-referrer"
                          className="size-11 rounded-lg object-cover bg-stone-100 dark:bg-zinc-800 ring-1 ring-black/10 dark:ring-white/10 shrink-0 shadow-[0_2px_6px_rgba(28,25,23,0.06)]"
                        />
                      ) : (
                        <div className="size-11 rounded-lg bg-stone-100 dark:bg-zinc-800 ring-1 ring-black/5 dark:ring-white/10 grid place-items-center text-stone-400 dark:text-zinc-500 shrink-0">
                          <Disc3 className="size-4.5" />
                        </div>
                      )}

                      {/* Track Info & Hit Rule Stamps */}
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          {track.externalUrl ? (
                            <a
                              href={track.externalUrl}
                              target="_blank"
                              rel="noreferrer"
                              className={cn(
                                'text-[13px] font-semibold hover:text-[#b9481d] dark:hover:text-[#ee8358] truncate max-w-full inline-flex items-center gap-1 transition-colors',
                                isNonMusic
                                  ? 'text-stone-500 dark:text-zinc-400 line-through decoration-[#d85a2b]/70'
                                  : 'text-stone-900 dark:text-zinc-100',
                              )}
                            >
                              <span className="truncate">{track.title}</span>
                              <ExternalLink className="size-3 shrink-0 opacity-55" />
                            </a>
                          ) : (
                            <span
                              className={cn(
                                'text-[13px] font-semibold truncate',
                                isNonMusic
                                  ? 'text-stone-500 dark:text-zinc-400 line-through decoration-[#d85a2b]/70'
                                  : 'text-stone-900 dark:text-zinc-100',
                              )}
                            >
                              {track.title}
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-1.5 flex-wrap text-[11px] text-stone-500 dark:text-zinc-400">
                          <span className="truncate max-w-[220px] font-medium text-stone-600 dark:text-zinc-300">
                            {track.channelName || track.artists.join(' / ')}
                          </span>
                          {track.durationMs != null && track.durationMs > 0 && (
                            <span className="font-mono tabular-nums text-stone-400 dark:text-zinc-500">
                              · {formatDuration(track.durationMs)}
                            </span>
                          )}

                          {/* Verdict Stamp */}
                          <span
                            className={cn(
                              'inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-medium border',
                              isMusic
                                ? 'bg-[#26664c]/10 text-[#26664c] border-[#26664c]/25 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/60'
                                : isNonMusic
                                  ? 'bg-[#d85a2b]/10 text-[#b9481d] border-[#d85a2b]/25 dark:bg-[#e86b3c]/15 dark:text-[#f09a75] dark:border-[#e86b3c]/30'
                                  : 'bg-[#c2842a]/12 text-[#8f5e16] border-[#c2842a]/25 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/60',
                            )}
                          >
                            {isMusic ? (
                              <Check className="size-2.5" />
                            ) : isNonMusic ? (
                              <Ban className="size-2.5" />
                            ) : (
                              <HelpCircle className="size-2.5" />
                            )}
                            {isMusic
                              ? t('purifier.verdictMusic')
                              : isNonMusic
                                ? t('purifier.verdictNonMusic')
                                : t('purifier.verdictUncertain')}
                          </span>

                          {/* Hit Rule Category Tag */}
                          <span className="px-2 py-0.5 rounded-md bg-[#faf8f4] dark:bg-zinc-800 border border-[#e7e2d8] dark:border-zinc-700 text-[10.5px] text-stone-600 dark:text-zinc-300 font-medium">
                            {t(getCategoryTranslationKey(classification.category))}
                          </span>

                          {/* Source Tag */}
                          <span
                            className={cn(
                              'px-1.5 py-0.5 rounded-md text-[10.5px] font-mono',
                              classification.source === 'MANUAL'
                                ? 'bg-[#1c1917] text-white dark:bg-zinc-200 dark:text-zinc-900'
                                : 'bg-stone-100 dark:bg-zinc-800/80 text-stone-500 dark:text-zinc-400',
                            )}
                          >
                            {classification.source === 'MANUAL'
                              ? t('purifier.sourceManual')
                              : classification.source === 'AI'
                                ? t('purifier.sourceAi')
                                : t('purifier.sourceRule')}
                          </span>
                        </div>

                        {classification.reason && (
                          <p className="text-[11px] text-stone-500 dark:text-zinc-400 truncate">
                            {classification.reason}
                          </p>
                        )}
                      </div>
                    </div>

                    {/* Right Per-Item Verdict Flip Actions */}
                    <div className="flex items-center gap-1.5 shrink-0 self-end sm:self-center">
                      {!isMusic && (
                        <Button
                          variant="secondary"
                          size="xs"
                          disabled={isSaving}
                          onClick={() => void handleToggleItemVerdict(item, 'MUSIC')}
                        >
                          <Music2 className="size-3 text-[#26664c] dark:text-emerald-400" />
                          {t('purifier.markAsMusic')}
                        </Button>
                      )}
                      {!isNonMusic && (
                        <Button
                          variant="ghost"
                          size="xs"
                          disabled={isSaving}
                          onClick={() => void handleToggleItemVerdict(item, 'NON_MUSIC')}
                        >
                          <Ban className="size-3 text-[#d85a2b]" />
                          {t('purifier.markAsNonMusic')}
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Bottom Batch Processing Action Bar */}
          <div className="sticky bottom-0 z-10 px-4 py-3 bg-[#faf8f4]/95 dark:bg-zinc-950/90 backdrop-blur-xs border-t border-[#e7e2d8] dark:border-zinc-800 flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-stone-800 dark:text-zinc-200 font-mono tabular-nums">
                {t('purifier.selectedSummary', {
                  selected: selectedIds.size,
                  total: scanResult.total,
                })}
              </span>
              <Button
                variant="secondary"
                size="xs"
                onClick={() =>
                  setSelectedIds(
                    new Set(
                      scanResult.items
                        .filter((it) => it.classification.verdict === 'MUSIC')
                        .map((it) => it.track.trackId),
                    ),
                  )
                }
              >
                {t('purifier.selectAllMusic', { count: scanResult.musicCount })}
              </Button>
              {selectedIds.size > 0 && (
                <Button variant="ghost" size="xs" onClick={() => setSelectedIds(new Set())}>
                  {t('purifier.clearSelection')}
                </Button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {selectedIds.size > 0 && (
                <>
                  <Button
                    variant="secondary"
                    size="xs"
                    disabled={batchUpdating}
                    onClick={() => void handleBatchMark('MUSIC')}
                  >
                    <CheckCircle2 className="size-3.5 text-[#26664c] dark:text-emerald-400" />
                    {t('purifier.batchMarkMusic')}
                  </Button>
                  <Button
                    variant="secondary"
                    size="xs"
                    disabled={batchUpdating}
                    onClick={() => void handleBatchMark('NON_MUSIC')}
                  >
                    <Ban className="size-3.5 text-[#d85a2b]" />
                    {t('purifier.batchMarkNonMusic')}
                  </Button>
                </>
              )}
              <Button
                variant="primary"
                size="sm"
                disabled={selectedIds.size === 0 || writableAccounts.length === 0}
                onClick={openExtractModal}
              >
                <ListPlus className="size-3.5" aria-hidden="true" />
                {t('purifier.extractBtn', { count: selectedIds.size })}
              </Button>
            </div>
          </div>
        </section>
      )}

      {/* Extract Standalone Playlist Modal */}
      <Modal
        open={extractOpen}
        onClose={() => !extracting && setExtractOpen(false)}
        title={t('purifier.extractModalTitle')}
        size="md"
        footer={
          <div className="flex items-center justify-end gap-2">
            <Button
              variant="secondary"
              size="sm"
              disabled={extracting}
              onClick={() => setExtractOpen(false)}
            >
              {t('common.cancel')}
            </Button>
            <Button
              variant="primary"
              size="sm"
              loading={extracting}
              disabled={
                !targetAccountId ||
                (extractMode === 'create' ? !newPlaylistName.trim() : !targetPlaylistId)
              }
              onClick={() => void handleConfirmExtract()}
            >
              {extracting
                ? t('purifier.extracting')
                : t('purifier.confirmExtract', { count: selectedIds.size })}
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          <p className="text-xs text-stone-500 dark:text-zinc-400 leading-relaxed">
            {t('purifier.extractModalDesc', { count: selectedIds.size })}
          </p>

          <FormField label={t('purifier.targetAccount')}>
            <Select
              size="sm"
              value={targetAccountId}
              options={targetAccountOptions}
              onValueChange={setTargetAccountId}
            />
          </FormField>

          {targetAccount && (
            <div
              className={cn(
                'px-3.5 py-2.5 rounded-xl text-[11.5px] leading-relaxed border',
                isSamePlatformExtract
                  ? 'bg-[#26664c]/[0.06] dark:bg-emerald-950/25 border-[#26664c]/25 dark:border-emerald-900/50 text-[#26664c] dark:text-emerald-300'
                  : 'bg-[#faf8f4] dark:bg-zinc-900/60 border-[#e7e2d8] dark:border-zinc-700/60 text-[#b9481d] dark:text-[#f09a75]',
              )}
            >
              {isSamePlatformExtract
                ? t('purifier.samePlatformTip')
                : t('purifier.crossPlatformTip')}
            </div>
          )}

          <SegmentedControl<'create' | 'existing'>
            value={extractMode}
            onChange={setExtractMode}
            options={[
              { value: 'create', label: t('purifier.modeCreateNew') },
              { value: 'existing', label: t('purifier.modeExisting') },
            ]}
          />

          {extractMode === 'create' ? (
            <FormField label={t('purifier.newPlaylistName')}>
              <Input
                size="sm"
                value={newPlaylistName}
                onChange={(e) => setNewPlaylistName(e.target.value)}
                placeholder={t('purifier.newPlaylistPlaceholder')}
              />
            </FormField>
          ) : (
            <FormField label={t('purifier.targetPlaylist')}>
              <Select
                size="sm"
                value={targetPlaylistId}
                options={targetPlaylistOptions}
                disabled={loadingTargetPlaylists || targetPlaylists.length === 0}
                placeholder={
                  loadingTargetPlaylists
                    ? t('purifier.loadingPlaylists')
                    : t('purifier.selectPlaylistPlaceholder')
                }
                onValueChange={setTargetPlaylistId}
              />
            </FormField>
          )}
        </div>
      </Modal>
    </div>
  );
}
