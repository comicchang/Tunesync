import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Check,
  Disc3,
  ExternalLink,
  Film,
  Loader2,
  Music2,
  Pause,
  Play,
  RefreshCw,
  ScanSearch,
  Scissors,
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

function formatFilmTimecode(durationMs?: number): string {
  if (!durationMs || durationMs <= 0) return '00:00:00';
  const totalSec = Math.round(durationMs / 1000);
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

/** Deterministic SVG audio waveform rendered inside the parallel 35mm audio stem track */
function FilmAudioWaveform({
  seed,
  active,
  muted,
  playing,
}: {
  seed: string;
  active: boolean;
  muted: boolean;
  playing: boolean;
}) {
  const heights = useMemo(() => {
    let h = 2166136261;
    for (let i = 0; i < seed.length; i += 1) {
      h ^= seed.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    const bars: number[] = [];
    const count = 28;
    for (let i = 0; i < count; i += 1) {
      h = Math.imul(h ^ (i * 1597334677), 16777619) >>> 0;
      // Musical envelope: higher energy in middle, gentle taper on ends
      const env = Math.sin(((i + 0.5) / count) * Math.PI);
      const raw = 20 + (h % 80);
      bars.push(Math.max(16, Math.min(96, Math.round(raw * (0.45 + 0.55 * env)))));
    }
    return bars;
  }, [seed]);

  return (
    <svg
      viewBox="0 0 112 20"
      className={cn(
        'h-[16px] flex-1 min-w-[54px] max-w-[116px]',
        active
          ? 'text-white/90'
          : muted
            ? 'text-zinc-600/65'
            : 'text-amber-300/65',
        playing && 'animate-pulse',
      )}
      aria-hidden="true"
      preserveAspectRatio="none"
    >
      {heights.map((pct, i) => {
        const barH = muted ? Math.max(2, (pct / 100) * 5.5) : Math.max(3, (pct / 100) * 16);
        const y = (20 - barH) / 2;
        return (
          <rect
            key={i}
            x={i * 4 + 0.8}
            y={y}
            width={2.1}
            height={barH}
            rx={0.9}
            fill="currentColor"
          />
        );
      })}
    </svg>
  );
}

/** Authentic 35mm cinema sprocket perforation strip */
function FilmSprocketRow({ holes = 8 }: { holes?: number }) {
  return (
    <div aria-hidden="true" className="flex items-center justify-between gap-2 px-1">
      {Array.from({ length: holes }).map((_, i) => (
        <span
          key={i}
          className="w-[12px] h-[7.5px] rounded-[2px] bg-[#252730] border border-black/80 shadow-[inset_0_1px_2px_rgba(0,0,0,0.85),0_0.5px_0_rgba(255,255,255,0.08)]"
        />
      ))}
    </div>
  );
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
    const prevClassification = item.classification;
    const prevSelected = selectedIds.has(item.track.trackId);
    const nextCategory: MusicContentCategory =
      nextVerdict === 'MUSIC'
        ? prevClassification.category === 'other'
          ? 'song'
          : prevClassification.category
        : prevClassification.category;

    // 1. Optimistic instant UI flip (zero blocking spinner!)
    applyLocalOverrides([
      {
        trackKey: key,
        verdict: nextVerdict,
        category: nextCategory,
        reason: prevClassification.reason,
      },
    ]);
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (nextVerdict === 'MUSIC') next.add(item.track.trackId);
      else next.delete(item.track.trackId);
      return next;
    });

    // 2. Persist override quietly in background; roll back cleanly on failure
    setSavingOverrideKeys((prev) => new Set(prev).add(key));
    try {
      const res = await api.overrideMusicPurifier({
        overrides: [
          {
            platform: item.track.platform,
            trackId: item.track.trackId,
            verdict: nextVerdict,
            category: nextCategory,
          },
        ],
      });
      applyLocalOverrides(res.items);
    } catch (err) {
      // Roll back optimistic state on error
      setScanResult((prev) => {
        if (!prev) return prev;
        let musicCount = 0;
        let nonMusicCount = 0;
        let uncertainCount = 0;
        let manualCount = 0;
        const rolledItems = prev.items.map((it) => {
          const cls = it.classification.trackKey === key ? prevClassification : it.classification;
          if (cls.verdict === 'MUSIC') musicCount += 1;
          else if (cls.verdict === 'NON_MUSIC') nonMusicCount += 1;
          else uncertainCount += 1;
          if (cls.source === 'MANUAL') manualCount += 1;
          return it.classification.trackKey === key ? { ...it, classification: prevClassification } : it;
        });
        return {
          ...prev,
          musicCount,
          nonMusicCount,
          uncertainCount,
          manualCount,
          items: rolledItems,
        };
      });
      setSelectedIds((prev) => {
        const next = new Set(prev);
        if (prevSelected) next.add(item.track.trackId);
        else next.delete(item.track.trackId);
        return next;
      });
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
      <section className="rounded-2xl bg-white dark:bg-zinc-900 border border-stone-200/85 dark:border-zinc-800 p-8 shadow-[0_1px_4px_rgba(20,20,19,0.03)]">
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
      {/* 1. Compact Pure-White Top Control Bar (Source Folder + AI Switch + Scan + Extract CTA) */}
      <section className="rounded-2xl bg-white dark:bg-zinc-900 border border-stone-200/85 dark:border-zinc-800 shadow-[0_1px_4px_rgba(20,20,19,0.03)] px-4 py-3 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <div className="w-[176px] shrink-0">
            <Select
              size="sm"
              value={accountId}
              options={accountOptions}
              placeholder={t('purifier.selectAccountPlaceholder')}
              onValueChange={setAccountId}
              aria-label={t('purifier.selectAccount')}
            />
          </div>

          <div className="w-[200px] shrink-0">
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
              aria-label={t('purifier.selectPlaylist')}
            />
          </div>

          {scanResult && (
            <span className="hidden xl:inline-flex items-center gap-1.5 pl-2 ml-0.5 border-l border-stone-200/80 dark:border-zinc-800 text-[11px] font-mono text-stone-400 dark:text-zinc-500">
              <span
                className={cn(
                  'size-1.5 rounded-full',
                  scanResult.aiAvailable ? 'bg-[#141413] dark:bg-zinc-200' : 'bg-[#c94a22]',
                )}
              />
              <span>
                {scanResult.aiAvailable
                  ? t('purifier.aiReady', { model: scanResult.aiModel || 'LLM' })
                  : t('purifier.aiDisabledHint')}
              </span>
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2.5 ml-auto shrink-0">
          <label className="inline-flex items-center gap-2 text-xs font-medium text-stone-600 dark:text-zinc-300 cursor-pointer select-none pr-1">
            <span>{t('purifier.useAiLabel')}</span>
            <Switch
              checked={useAi}
              onChange={setUseAi}
              ariaLabel={t('purifier.useAiLabel')}
            />
          </label>

          <Button
            variant={scanResult ? 'secondary' : 'primary'}
            size="sm"
            loading={scanning}
            disabled={!accountId || !playlistId || loadingPlaylists}
            onClick={() => void runScan(false)}
          >
            {!scanning && <ScanSearch className="size-3.5" aria-hidden="true" />}
            {scanning ? t('purifier.scanning') : t('purifier.scanBtn')}
          </Button>

          {scanResult && (
            <>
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

              <button
                type="button"
                disabled={selectedIds.size === 0 || writableAccounts.length === 0}
                onClick={openExtractModal}
                className="h-8 px-3.5 rounded-lg bg-[#141413] hover:bg-[#c94a22] text-white dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-[#e86b3c] dark:hover:text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-40 shadow-[0_2px_8px_rgba(20,20,19,0.14)]"
              >
                <span>{t('purifier.extractBtn', { count: selectedIds.size })}</span>
                <ArrowRight className="size-3.5" aria-hidden="true" />
              </button>
            </>
          )}
        </div>
      </section>

      {/* 2. Scheme D: 35mm Cinema Filmstrip & Parallel Audio-Stem Separation Editing Table */}
      {!scanResult ? (
        <section className="rounded-[24px] bg-gradient-to-b from-[#17181d] via-[#121317] to-[#0d0e11] border border-white/[0.08] ring-1 ring-black/45 shadow-[0_20px_48px_rgba(14,14,18,0.2)] overflow-hidden text-zinc-200">
          {/* Top Decorative 35mm Sprocket Strip */}
          <div className="px-4 py-2 bg-[#0a0b0e] border-b border-white/[0.06]">
            <FilmSprocketRow holes={24} />
          </div>

          <div className="py-16 px-6 text-center space-y-3">
            <div className="size-12 rounded-2xl bg-white/[0.05] border border-white/[0.09] mx-auto grid place-items-center text-zinc-300">
              {scanning ? (
                <Loader2 className="size-5 animate-spin text-[#f9734c]" />
              ) : (
                <Film className="size-5" aria-hidden="true" />
              )}
            </div>
            <div className="space-y-1 max-w-md mx-auto">
              <h3 className="text-sm font-semibold text-white">
                {scanning ? t('purifier.scanning') : t('purifier.emptyHintTitle')}
              </h3>
              <p className="text-xs text-zinc-400 leading-relaxed">
                {t('purifier.emptyHintDesc')}
              </p>
            </div>
          </div>

          {/* Bottom Decorative 35mm Sprocket Strip */}
          <div className="px-4 py-2 bg-[#0a0b0e] border-t border-white/[0.06]">
            <FilmSprocketRow holes={24} />
          </div>
        </section>
      ) : (
        <div className="space-y-3">
          {/* Dark Recessed 35mm Cinema Lightbox */}
          <section className="rounded-[24px] bg-[#101115] border border-white/[0.09] ring-1 ring-black/50 shadow-[0_20px_48px_rgba(14,14,18,0.22),inset_0_1px_0_rgba(255,255,255,0.08)] overflow-hidden">
            {filteredItems.length === 0 ? (
              <div className="py-16 px-4 text-center text-xs font-mono text-zinc-500">
                {t('purifier.noFilteredItems')}
              </div>
            ) : (
              <div className="p-3 sm:p-4 max-h-[650px] overflow-y-auto">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-y-5 gap-x-0">
                  {filteredItems.map((item, idx) => {
                    const { track, classification } = item;
                    const isSaving = savingOverrideKeys.has(classification.trackKey);
                    const isMusic = classification.verdict === 'MUSIC';
                    const isNonMusic = classification.verdict === 'NON_MUSIC';
                    const isUncertain = classification.verdict === 'UNCERTAIN';
                    const isThisPlaying = playingPreviewKey === classification.trackKey;
                    const categoryLabel = t(getCategoryTranslationKey(classification.category));
                    const frameNo = String(idx + 1).padStart(2, '0');
                    const durationShort =
                      track.durationMs && track.durationMs > 0
                        ? formatDuration(track.durationMs)
                        : '--:--';

                    const handleFlipFrame = () => {
                      if (isSaving) return;
                      void handleToggleItemVerdict(item, isMusic ? 'NON_MUSIC' : 'MUSIC');
                    };

                    const showNamedCategory =
                      classification.category !== 'other' && classification.category !== 'song';

                    return (
                      <article
                        key={classification.trackKey}
                        className="group/cell flex flex-col bg-[#0a0b0e] select-none"
                      >
                        {/* Top 35mm Film Edge: Frame Number + Timecode + Square Sprocket Perforations */}
                        <div className="px-2 pt-1.5 pb-1.5 bg-[#0a0b0e] space-y-1.5 border-t border-white/[0.05]">
                          <div className="flex items-center justify-between text-[9px] font-mono tracking-wider text-amber-200/45 px-1">
                            <span>
                              {frameNo} · {durationShort}
                            </span>
                            <span className="uppercase opacity-75">
                              {classification.source === 'MANUAL'
                                ? 'MANUAL'
                                : classification.source === 'AI'
                                  ? `${Math.round(classification.confidence * 100)}%`
                                  : 'RULE'}
                            </span>
                          </div>
                          <FilmSprocketRow holes={8} />
                        </div>

                        {/* Center 16:9 Cinema Frame (instant optimistic keep/cut + crisp hover affordance) */}
                        <div
                          role="button"
                          tabIndex={0}
                          onClick={handleFlipFrame}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              handleFlipFrame();
                            }
                          }}
                          className="group/frame relative aspect-video mx-[3px] rounded-[4px] overflow-hidden bg-[#15171d] cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#f9734c]"
                        >
                          {/* Video Frame Cover Art */}
                          {track.coverUrl ? (
                            <img
                              src={track.coverUrl}
                              alt={track.title}
                              loading="lazy"
                              referrerPolicy="no-referrer"
                              className={cn(
                                'size-full object-cover transition-all duration-300',
                                isMusic && 'group-hover/cell:scale-[1.03] brightness-95',
                                isNonMusic &&
                                  'grayscale brightness-[0.46] contrast-[0.95] group-hover/cell:brightness-[0.62]',
                                isUncertain &&
                                  'saturate-[0.65] brightness-[0.78] group-hover/cell:brightness-90',
                              )}
                            />
                          ) : (
                            <div className="size-full grid place-items-center bg-gradient-to-br from-[#1b1d24] to-[#111216] text-zinc-600">
                              <Disc3 className="size-8" aria-hidden="true" />
                            </div>
                          )}

                          {/* Bottom Editorial Scrim for Crisp Title Legibility */}
                          <span
                            aria-hidden="true"
                            className="pointer-events-none absolute inset-x-0 bottom-0 h-[62%] bg-gradient-to-t from-black/92 via-black/45 to-transparent"
                          />

                          {/* Animated Thin Diagonal Editorial Splice Line + Clean Top-Left Cut Tag (never blocks faces!) */}
                          {isNonMusic && (
                            <>
                              <svg
                                viewBox="0 0 160 90"
                                preserveAspectRatio="none"
                                aria-hidden="true"
                                className="pointer-events-none absolute inset-0 size-full"
                              >
                                <line
                                  x1="126"
                                  y1="0"
                                  x2="34"
                                  y2="90"
                                  stroke="#d95326"
                                  strokeWidth="1.5"
                                  className="animate-ts-film-splice"
                                />
                              </svg>
                              <span className="pointer-events-none absolute top-2 left-2 inline-flex items-center gap-1 px-2 py-0.5 rounded-[4px] bg-black/78 border border-[#d95326]/55 text-[#ff8b66] text-[10px] font-medium backdrop-blur-xs">
                                <Scissors className="size-2.5 shrink-0" aria-hidden="true" />
                                <span>
                                  {showNamedCategory
                                    ? `${t('purifier.filmCutLabel')} · ${categoryLabel}`
                                    : t('purifier.filmCutLabel')}
                                </span>
                              </span>
                            </>
                          )}

                          {/* Uncertain Frame Corner Indicator */}
                          {isUncertain && (
                            <span className="pointer-events-none absolute top-2 left-2 px-2 py-0.5 rounded-[4px] bg-black/75 border border-amber-400/45 text-[10px] font-medium text-amber-200 backdrop-blur-xs">
                              {t('purifier.filmUncertainLabel')} · {categoryLabel}
                            </span>
                          )}

                          {/* Clear Hover Action Cue Before Clicking (top-left on MUSIC frames, never mysterious!) */}
                          {isMusic && (
                            <span className="pointer-events-none absolute top-2 left-2 inline-flex items-center gap-1 px-2 py-0.5 rounded-[4px] bg-black/75 border border-white/15 text-zinc-100 text-[10px] font-medium backdrop-blur-xs opacity-0 group-hover/cell:opacity-100 transition-opacity duration-150">
                              <Scissors className="size-2.5 text-[#f9734c]" aria-hidden="true" />
                              <span>{t('purifier.filmCutCue')}</span>
                            </span>
                          )}

                          {/* Top-Right Compact Utility Actions (Preview Audio + External Video Link) */}
                          <div className="absolute top-2 right-2 z-10 flex items-center gap-1 opacity-0 group-hover/cell:opacity-100 transition-opacity">
                            {track.previewUrl && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleTogglePreviewAudio(
                                    classification.trackKey,
                                    track.previewUrl,
                                  );
                                }}
                                title={
                                  isThisPlaying
                                    ? t('common.pausePreview')
                                    : t('common.play30sPreview')
                                }
                                className={cn(
                                  'size-6 rounded-full grid place-items-center backdrop-blur-md transition-colors cursor-pointer',
                                  isThisPlaying
                                    ? 'bg-[#c94a22] text-white'
                                    : 'bg-black/65 hover:bg-black/85 text-white border border-white/20',
                                )}
                              >
                                {isThisPlaying ? (
                                  <Pause className="size-2.5 fill-current" />
                                ) : (
                                  <Play className="size-2.5 fill-current ml-0.5" />
                                )}
                              </button>
                            )}
                            {track.externalUrl && (
                              <a
                                href={track.externalUrl}
                                target="_blank"
                                rel="noreferrer"
                                onClick={(e) => e.stopPropagation()}
                                title={track.title}
                                className="size-6 rounded-full bg-black/65 hover:bg-black/85 text-white border border-white/20 grid place-items-center backdrop-blur-md transition-colors"
                              >
                                <ExternalLink className="size-2.5" />
                              </a>
                            )}
                          </div>

                          {/* Bottom Frame Title + Channel */}
                          <div className="pointer-events-none absolute inset-x-0 bottom-0 px-2.5 pb-2 pt-4">
                            <div
                              className={cn(
                                'text-[12px] font-semibold leading-snug truncate drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]',
                                isNonMusic ? 'text-zinc-300/80' : 'text-white',
                              )}
                            >
                              {track.title}
                            </div>
                            <div className="text-[10px] text-zinc-300/75 truncate mt-0.5">
                              {track.channelName || track.artists.join(' / ')}
                            </div>
                          </div>
                        </div>

                        {/* Parallel Audio-Stem Extraction Track Strip Directly Beneath Video Frame */}
                        <div className="px-[3px] pt-[5px] pb-[4px] bg-[#0a0b0e]">
                          <button
                            type="button"
                            onClick={handleFlipFrame}
                            className={cn(
                              'w-full h-[28px] rounded-[4px] px-2 flex items-center justify-between gap-2 transition-all duration-200 cursor-pointer',
                              isMusic
                                ? 'bg-gradient-to-r from-[#c94a22] to-[#db5c30] hover:from-[#d45228] hover:to-[#e36538] text-white shadow-[0_2px_8px_rgba(201,74,34,0.3),inset_0_1px_0_rgba(255,255,255,0.18)]'
                                : isUncertain
                                  ? 'bg-[#1d1c17] hover:bg-[#27241c] border border-dashed border-amber-400/40 text-amber-200'
                                  : 'bg-[#16181f] hover:bg-[#232631] border border-white/[0.06] hover:border-white/[0.16] text-zinc-500 hover:text-zinc-200',
                            )}
                          >
                            <span className="inline-flex items-center gap-1 text-[10.5px] font-medium whitespace-nowrap truncate">
                              {isMusic ? (
                                <>
                                  <Music2 className="size-3 shrink-0" aria-hidden="true" />
                                  <span className="truncate">
                                    {t('purifier.filmKeepAudio')} · {categoryLabel}
                                  </span>
                                </>
                              ) : isUncertain ? (
                                <span className="truncate">
                                  ? {t('purifier.filmUncertainLabel')}
                                </span>
                              ) : (
                                <>
                                  <span className="group-hover/cell:hidden font-mono text-[9.5px] tracking-wider text-zinc-500">
                                    {t('purifier.filmMuteTag')}
                                  </span>
                                  <span className="hidden group-hover/cell:inline-flex items-center gap-1 text-[10.5px] text-zinc-200">
                                    <Music2 className="size-3 text-[#f9734c]" aria-hidden="true" />
                                    <span>{t('purifier.filmRestoreCue')}</span>
                                  </span>
                                </>
                              )}
                            </span>

                            <FilmAudioWaveform
                              seed={classification.trackKey}
                              active={isMusic}
                              muted={isNonMusic}
                              playing={isThisPlaying}
                            />
                          </button>
                        </div>

                        {/* Bottom 35mm Film Edge: Timecode Edge Print + Sprocket Perforations */}
                        <div className="px-2 pt-1 pb-1.5 bg-[#0a0b0e] space-y-1.5 border-b border-white/[0.06]">
                          <div className="flex items-center justify-between text-[8.5px] font-mono tracking-wider text-zinc-500 px-1">
                            <span>A-{frameNo}</span>
                            <span>{formatFilmTimecode(track.durationMs)}</span>
                          </div>
                          <FilmSprocketRow holes={8} />
                        </div>
                      </article>
                    );
                  })}
                </div>
              </div>
            )}
          </section>

          {/* 3. Clean Pure-White Timeline Filter, Search & Batch Footer Bar */}
          <section className="rounded-2xl bg-white dark:bg-zinc-900 border border-stone-200/85 dark:border-zinc-800 shadow-[0_1px_4px_rgba(20,20,19,0.03)] px-4 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2">
              {/* Crisp Segmented Verdict Filter */}
              <div className="inline-flex flex-wrap items-center gap-0.5 p-0.5 rounded-full bg-stone-100/90 dark:bg-zinc-950 border border-stone-200/75 dark:border-zinc-800">
                {(
                  [
                    { value: 'all', label: t('purifier.filterAll', { count: scanResult.total }) },
                    {
                      value: 'MUSIC',
                      label: t('purifier.filmFilterKeep', { count: scanResult.musicCount }),
                    },
                    {
                      value: 'UNCERTAIN',
                      label: t('purifier.filterUncertain', { count: scanResult.uncertainCount }),
                    },
                    {
                      value: 'NON_MUSIC',
                      label: t('purifier.filmFilterCut', { count: scanResult.nonMusicCount }),
                    },
                  ] as Array<{ value: VerdictFilter; label: string }>
                ).map((tab) => {
                  const active = verdictFilter === tab.value;
                  return (
                    <button
                      key={tab.value}
                      type="button"
                      onClick={() => setVerdictFilter(tab.value)}
                      className={cn(
                        'h-7 px-2.5 rounded-full text-xs font-medium cursor-pointer transition-all tabular-nums',
                        active
                          ? 'bg-white dark:bg-zinc-800 text-[#141413] dark:text-zinc-100 shadow-2xs font-semibold'
                          : 'text-stone-500 dark:text-zinc-400 hover:text-[#141413] dark:hover:text-zinc-200',
                      )}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>

              {/* Compact Search Input */}
              <div className="relative w-full sm:w-56">
                <Search
                  className="size-3.5 text-stone-400 dark:text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <Input
                  size="sm"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={t('purifier.searchPlaceholder')}
                  className="pl-8 pr-7 rounded-full"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label={t('library.clearSearch')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-stone-400 hover:text-stone-700 dark:text-zinc-500 dark:hover:text-zinc-300 cursor-pointer"
                  >
                    <X className="size-3" />
                  </button>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3 text-xs">
              <span className="hidden lg:inline text-[11.5px] text-stone-400 dark:text-zinc-500">
                {t('purifier.filmClickHint')}
              </span>
              {scanResult.uncertainCount > 0 && (
                <button
                  type="button"
                  disabled={batchUpdating}
                  onClick={() => {
                    setSelectedIds(
                      new Set(
                        scanResult.items
                          .filter((it) => it.classification.verdict === 'MUSIC')
                          .map((it) => it.track.trackId),
                      ),
                    );
                  }}
                  className="inline-flex items-center gap-1 text-[11.5px] font-medium text-stone-500 hover:text-[#141413] dark:text-zinc-400 dark:hover:text-zinc-100 transition-colors cursor-pointer"
                >
                  <Check className="size-3" />
                  <span>{t('purifier.selectAllMusic', { count: scanResult.musicCount })}</span>
                </button>
              )}
            </div>
          </section>
        </div>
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
                  ? 'bg-[#26664c]/[0.06] dark:bg-emerald-950/25 border-[#26664c]/20 dark:border-emerald-900/50 text-[#26664c] dark:text-emerald-300'
                  : 'bg-stone-50 dark:bg-zinc-900/60 border-stone-200/80 dark:border-zinc-700/60 text-[#b33d18] dark:text-[#f09a75]',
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
