import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  Calendar,
  ChevronDown,
  Clock,
  ExternalLink,
  Flame,
  LayoutGrid,
  List,
  ListPlus,
  Loader2,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Save,
  SlidersHorizontal,
  Sparkles,
  Volume1,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type {
  DailyMixConfigDto,
  DailyMixGroupDto,
  DailyMixMatchItemDto,
  DailyMixMatchResultDto,
  DailyMixPlatform,
  DailyMixViewDto,
  Platform,
  PlatformAccountDto,
  PlaylistSummary,
} from '@tunesync/shared';
import { api } from '../api';
import { VersionBadge, formatDuration, getPlatformLabel } from './Badges';
import { SearchEmptyEmblem } from './EmptyIllustrations';
import { PlatformLogo } from './PlatformLogos';
import {
  VinylCheckButton,
  VinylSleeveThumb,
  getVinylLabelBackground,
} from './TactileRecordPrimitives';
import {
  AlertBanner,
  Button,
  Card,
  CardBody,
  EmptyState,
  Input,
  Modal,
  Pill,
  SegmentedControl,
  Select,
  Switch,
  TimePicker,
  cn,
} from './ui';
import { useI18n } from '../lib/i18n';

interface DailyMixPanelProps {
  accounts: PlatformAccountDto[];
  onNotify: (msg: string, isError?: boolean) => void;
}

type MixFilter = 'all' | 'overlap' | 'netease' | 'qqmusic';
type MixViewMode = 'grid' | 'list';

const CREATE_NEW_VALUE = '__create_new__';
const VIEW_MODE_STORAGE_KEY = 'tunesync_daily_mix_view_mode';

const FAVORITE_IDS = new Set([
  'liked',
  'loved',
  'lm',
  'll',
  'favorites',
  'favorite',
  '201',
  'me:tracks',
  'liked_songs',
  'liked_tracks',
  'library-songs',
]);

const FAVORITE_NAME_RE =
  /^(\u6211\u559c\u6b22|\u6211\u559c\u6b22\u7684\u97f3\u4e50|\u6211\u559c\u6b22\u7684\u6b4c|\u7ea2\u5fc3\u6b4c\u5355|\u559c\u7231\u6b4c\u66f2|\u8d44\u6599\u5e93\u6b4c\u66f2|\u9ed8\u8ba4\u6536\u85cf\u5939|liked\s*(songs?|tracks?|music)|favou?rite\s*(songs?|tracks?)|favou?rites?|my\s*favou?rites?|library\s*songs?)$/i;

function isFavoritePlaylist(pl: PlaylistSummary): boolean {
  const id = pl.id.trim().toLowerCase();
  if (FAVORITE_IDS.has(id)) return true;
  const name = pl.name.trim();
  return FAVORITE_NAME_RE.test(name) || /\u559c\u6b22\u7684\u97f3\u4e50$/.test(name);
}

function isWritableMusicAccount(acc: PlatformAccountDto): boolean {
  if (acc.platform === 'bilibili' || acc.platform === 'youtube') return false;
  if (acc.authMode === 'public_only') return false;
  return true;
}

function getPlatformTrackUrl(
  platform: Platform,
  trackId: string,
  url?: string,
): string | null {
  if (url) return url;
  if (platform === 'netease') return `https://music.163.com/#/song?id=${trackId}`;
  if (platform === 'qqmusic') return `https://y.qq.com/n/ryqq/songDetail/${trackId}`;
  return null;
}

function formatShortTime(ts: number | null | undefined, locale: string): string {
  if (!ts) return '';
  return new Date(ts).toLocaleTimeString(locale, {
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatDateTime(ts: number | null | undefined, locale: string): string {
  if (!ts) return '';
  return new Date(ts).toLocaleString(locale, {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatMiniTime(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function DailyMixPanel({ accounts, onNotify }: DailyMixPanelProps) {
  const { t, locale, isEn } = useI18n();

  const [loading, setLoading] = useState(true);
  const [config, setConfig] = useState<DailyMixConfigDto | null>(null);
  const [view, setView] = useState<DailyMixViewDto | null>(null);
  const [selectedDate, setSelectedDate] = useState<string>('');
  const [filter, setFilter] = useState<MixFilter>('all');
  const [viewMode, setViewMode] = useState<MixViewMode>(() => {
    try {
      const saved = localStorage.getItem(VIEW_MODE_STORAGE_KEY);
      if (saved === 'grid' || saved === 'list') return saved;
    } catch {
      // ignore
    }
    return 'grid';
  });

  // Config drawer state
  const [showConfig, setShowConfig] = useState(false);
  const [neteaseAccId, setNeteaseAccId] = useState('');
  const [qqmusicAccId, setQqmusicAccId] = useState('');
  const [scheduleEnabled, setScheduleEnabled] = useState(false);
  const [scheduleTime, setScheduleTime] = useState('08:00');
  const [savingConfig, setSavingConfig] = useState(false);

  // Refresh state
  const [refreshingAll, setRefreshingAll] = useState(false);
  const [retryingAccId, setRetryingAccId] = useState<string | null>(null);

  // Selection & expanded details
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(() => new Set());
  const [expandedKeys, setExpandedKeys] = useState<Set<string>>(() => new Set());

  // Audio preview player state (matching LibraryPage & MusicInboxPanel)
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const progressBarRef = useRef<HTMLDivElement | null>(null);
  const volumeBarRef = useRef<HTMLDivElement | null>(null);
  const scrubTimeRef = useRef<number | null>(null);
  const draggingVolumeRef = useRef(false);
  const [playerGroup, setPlayerGroup] = useState<DailyMixGroupDto | null>(null);
  const [playerSource, setPlayerSource] = useState<string | null>(null);
  const [loadingPreviewKey, setLoadingPreviewKey] = useState<string | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [audioTimeMs, setAudioTimeMs] = useState(0);
  const [audioDurationMs, setAudioDurationMs] = useState(30_000);
  const [scrubTimeMs, setScrubTimeMs] = useState<number | null>(null);
  const [volume, setVolume] = useState(0.85);
  const [muted, setMuted] = useState(false);
  const [draggingVolume, setDraggingVolume] = useState(false);
  const previewCacheRef = useRef<Map<string, { url: string; source: string }>>(new Map());

  // Add-to-Playlist modal state
  const [commitModalOpen, setCommitModalOpen] = useState(false);
  const [commitGroupKeys, setCommitGroupKeys] = useState<string[]>([]);
  const [targetAccountId, setTargetAccountId] = useState('');
  const [targetPlaylists, setTargetPlaylists] = useState<PlaylistSummary[]>([]);
  const [loadingTargetPlaylists, setLoadingTargetPlaylists] = useState(false);
  const [targetPlaylistId, setTargetPlaylistId] = useState('');
  const [newPlaylistName, setNewPlaylistName] = useState('');
  const [matching, setMatching] = useState(false);
  const [matchResult, setMatchResult] = useState<DailyMixMatchResultDto | null>(null);
  const [chosenTrackByGroup, setChosenTrackByGroup] = useState<Record<string, string>>({});
  const [committing, setCommitting] = useState(false);

  const eligibleNeteaseAccounts = useMemo(
    () => accounts.filter((a) => a.platform === 'netease' && a.authMode !== 'public_only'),
    [accounts],
  );
  const eligibleQqAccounts = useMemo(
    () => accounts.filter((a) => a.platform === 'qqmusic' && a.authMode !== 'public_only'),
    [accounts],
  );
  const writableAccounts = useMemo(
    () => accounts.filter(isWritableMusicAccount),
    [accounts],
  );

  const applyConfigToForm = useCallback((cfg: DailyMixConfigDto) => {
    setConfig(cfg);
    setNeteaseAccId(cfg.sources.find((s) => s.platform === 'netease')?.accountId ?? '');
    setQqmusicAccId(cfg.sources.find((s) => s.platform === 'qqmusic')?.accountId ?? '');
    setScheduleEnabled(cfg.enabled);
    setScheduleTime(cfg.scheduleTime || '08:00');
  }, []);

  const loadData = useCallback(
    async (dateKey?: string, silent = false) => {
      if (!silent) setLoading(true);
      try {
        const [cfg, mixView] = await Promise.all([
          api.getDailyMixConfig(),
          api.getDailyMix(dateKey || undefined),
        ]);
        applyConfigToForm(cfg);
        setView(mixView);
        setSelectedDate(mixView.dateKey);
        if (cfg.sources.length === 0) {
          setShowConfig(true);
        }
      } catch (err) {
        onNotify(err instanceof Error ? err.message : String(err), true);
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [applyConfigToForm, onNotify],
  );

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    if (writableAccounts.length > 0 && !targetAccountId) {
      setTargetAccountId(writableAccounts[0]!.id);
    }
  }, [writableAccounts, targetAccountId]);

  const handleViewModeChange = (mode: MixViewMode) => {
    setViewMode(mode);
    try {
      localStorage.setItem(VIEW_MODE_STORAGE_KEY, mode);
    } catch {
      // ignore
    }
  };

  const handleDateChange = async (nextDate: string) => {
    setSelectedDate(nextDate);
    setSelectedKeys(new Set());
    try {
      const mixView = await api.getDailyMix(nextDate);
      setView(mixView);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    }
  };

  const handleSaveConfig = async () => {
    setSavingConfig(true);
    try {
      const sources: Array<{ platform: DailyMixPlatform; accountId: string }> = [];
      if (neteaseAccId) sources.push({ platform: 'netease', accountId: neteaseAccId });
      if (qqmusicAccId) sources.push({ platform: 'qqmusic', accountId: qqmusicAccId });
      const browserTz = (() => {
        try {
          return Intl.DateTimeFormat().resolvedOptions().timeZone;
        } catch {
          return undefined;
        }
      })();
      const updated = await api.updateDailyMixConfig({
        enabled: scheduleEnabled,
        scheduleTime,
        ...(browserTz ? { timezone: browserTz } : {}),
        sources,
      });
      applyConfigToForm(updated);
      onNotify(t('dailyMix.configSavedToast'));
      const refreshedView = await api.getDailyMix(selectedDate || undefined);
      setView(refreshedView);
      if (sources.length > 0 && refreshedView.successfulSourcesCount > 0) {
        setShowConfig(false);
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setSavingConfig(false);
    }
  };

  const handleRefresh = async (accountIds?: string[]) => {
    if (accountIds && accountIds.length === 1) {
      setRetryingAccId(accountIds[0]!);
    } else {
      setRefreshingAll(true);
    }
    try {
      const nextView = await api.refreshDailyMix({
        force: true,
        ...(accountIds ? { accountIds } : {}),
      });
      setView(nextView);
      setSelectedDate(nextView.dateKey);
      setSelectedKeys(new Set());
      if (
        nextView.configuredSourcesCount > 0 &&
        nextView.successfulSourcesCount < nextView.configuredSourcesCount
      ) {
        onNotify(
          t('dailyMix.fetchPartialToast', {
            ok: nextView.successfulSourcesCount,
            configured: nextView.configuredSourcesCount,
          }),
          true,
        );
      } else {
        onNotify(
          t('dailyMix.fetchSuccessToast', {
            total: nextView.summary.totalGroups,
            overlap: nextView.summary.overlapCount,
          }),
        );
        setShowConfig(false);
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setRefreshingAll(false);
      setRetryingAccId(null);
    }
  };

  // Filtered groups
  const filterCounts = useMemo(() => {
    const groups = view?.groups ?? [];
    const overlap = view?.comparable ? groups.filter((g) => g.isOverlap).length : 0;
    const neteaseOnly = groups.filter(
      (g) => !g.isOverlap && g.occurrences.some((o) => o.platform === 'netease'),
    ).length;
    const qqOnly = groups.filter(
      (g) => !g.isOverlap && g.occurrences.some((o) => o.platform === 'qqmusic'),
    ).length;
    return {
      all: groups.length,
      overlap,
      netease: neteaseOnly,
      qqmusic: qqOnly,
    };
  }, [view]);

  const visibleGroups = useMemo(() => {
    const groups = view?.groups ?? [];
    if (filter === 'overlap') return groups.filter((g) => g.isOverlap);
    if (filter === 'netease') {
      return groups.filter(
        (g) => !g.isOverlap && g.occurrences.some((o) => o.platform === 'netease'),
      );
    }
    if (filter === 'qqmusic') {
      return groups.filter(
        (g) => !g.isOverlap && g.occurrences.some((o) => o.platform === 'qqmusic'),
      );
    }
    return groups;
  }, [view, filter]);

  const [renderLimit, setRenderLimit] = useState(48);
  const loadMoreRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setRenderLimit(48);
  }, [filter, view?.dateKey, viewMode]);

  const hasMoreGroups = visibleGroups.length > renderLimit;

  useEffect(() => {
    if (!hasMoreGroups) return;
    const sentinel = loadMoreRef.current;
    if (!sentinel || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setRenderLimit((n) => n + 48);
        }
      },
      { rootMargin: '320px' },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [hasMoreGroups, renderLimit]);

  const toggleSelectGroup = (groupKey: string) => {
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(groupKey)) next.delete(groupKey);
      else next.add(groupKey);
      return next;
    });
  };

  const selectAllOverlaps = () => {
    const overlapKeys = (view?.groups ?? []).filter((g) => g.isOverlap).map((g) => g.groupKey);
    setSelectedKeys(new Set(overlapKeys));
  };

  const selectAllVisible = () => {
    const allKeys = visibleGroups.map((g) => g.groupKey);
    const allSelected = allKeys.length > 0 && allKeys.every((k) => selectedKeys.has(k));
    if (allSelected) {
      setSelectedKeys(new Set());
    } else {
      setSelectedKeys(new Set(allKeys));
    }
  };

  const toggleExpandGroup = (groupKey: string) => {
    setExpandedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(groupKey)) next.delete(groupKey);
      else next.add(groupKey);
      return next;
    });
  };

  // Audio preview playback helpers
  const stopAudio = useCallback(() => {
    const audio = audioRef.current;
    if (audio) {
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
    }
    setPlayerGroup(null);
    setPlayerSource(null);
    setIsPlaying(false);
    setAudioTimeMs(0);
  }, []);

  const handlePlayGroup = useCallback(
    async (grp: DailyMixGroupDto) => {
      const audio = audioRef.current;
      if (!audio) return;

      if (playerGroup?.groupKey === grp.groupKey) {
        if (isPlaying) {
          audio.pause();
          setIsPlaying(false);
        } else {
          try {
            await audio.play();
            setIsPlaying(true);
          } catch {
            onNotify(t('common.browserBlockedOrFailed'), true);
          }
        }
        return;
      }

      setLoadingPreviewKey(grp.groupKey);
      try {
        let previewUrl = grp.previewUrl;
        let source = 'CACHE';
        const cached = previewCacheRef.current.get(grp.groupKey);
        if (cached) {
          previewUrl = cached.url;
          source = cached.source;
        } else if (!previewUrl) {
          const res = await api.getLibraryPreview({
            title: grp.title,
            artist: grp.artists[0],
            isrc: grp.isrc,
          });
          if (res.previewUrl) {
            previewUrl = res.previewUrl;
            source = res.source ?? 'DEEZER';
            previewCacheRef.current.set(grp.groupKey, { url: previewUrl, source });
          }
        }

        if (!previewUrl) {
          onNotify(t('library.no30sAudioPreview'), true);
          return;
        }

        const playableUrl = /dzcdn\.net/i.test(previewUrl)
          ? api.getLibraryPreviewStreamUrl(previewUrl)
          : previewUrl;
        audio.src = playableUrl;
        audio.volume = muted ? 0 : volume;
        setPlayerGroup(grp);
        setPlayerSource(source);
        setAudioTimeMs(0);
        setAudioDurationMs(30_000);
        await audio.play();
        setIsPlaying(true);
      } catch {
        setIsPlaying(false);
        onNotify(t('common.browserBlockedOrFailed'), true);
      } finally {
        setLoadingPreviewKey(null);
      }
    },
    [isPlaying, muted, onNotify, playerGroup, t, volume],
  );

  const togglePlayerPlayPause = async () => {
    const audio = audioRef.current;
    if (!audio || !playerGroup) return;
    if (isPlaying) {
      audio.pause();
      setIsPlaying(false);
    } else {
      try {
        await audio.play();
        setIsPlaying(true);
      } catch {
        onNotify(t('common.browserBlockedOrFailed'), true);
      }
    }
  };

  const computeScrubMsFromClientX = (clientX: number): number => {
    const el = progressBarRef.current;
    if (!el || audioDurationMs <= 0) return 0;
    const rect = el.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    return Math.round(ratio * audioDurationMs);
  };

  const seekAudioMs = (ms: number) => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.currentTime = Math.max(0, ms / 1000);
    setAudioTimeMs(ms);
  };

  const computeVolumeFromClientX = (clientX: number): number => {
    const el = volumeBarRef.current;
    if (!el) return volume;
    const rect = el.getBoundingClientRect();
    return Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
  };

  const applyVolumeLevel = (nextVol: number) => {
    const clamped = Math.max(0, Math.min(1, nextVol));
    setVolume(clamped);
    setMuted(clamped === 0);
    if (audioRef.current) {
      audioRef.current.volume = clamped;
    }
  };

  const toggleMute = () => {
    const nextMuted = !muted;
    setMuted(nextMuted);
    if (audioRef.current) {
      audioRef.current.volume = nextMuted ? 0 : volume;
    }
  };

  // Load target playlists when commit modal opens or targetAccountId changes
  useEffect(() => {
    if (!commitModalOpen || !targetAccountId) return;
    let cancelled = false;
    setLoadingTargetPlaylists(true);
    setMatchResult(null);
    api
      .getPlaylists(targetAccountId)
      .then((pls) => {
        if (cancelled) return;
        const writable = pls.filter((p) => p.editable !== false);
        setTargetPlaylists(writable);
        const fav = writable.find(isFavoritePlaylist);
        setTargetPlaylistId(fav?.id ?? writable[0]?.id ?? CREATE_NEW_VALUE);
      })
      .catch((err) => {
        if (cancelled) return;
        setTargetPlaylists([]);
        setTargetPlaylistId(CREATE_NEW_VALUE);
        onNotify(err instanceof Error ? err.message : String(err), true);
      })
      .finally(() => {
        if (!cancelled) setLoadingTargetPlaylists(false);
      });
    return () => {
      cancelled = true;
    };
  }, [commitModalOpen, targetAccountId, onNotify]);

  const openCommitModal = (keys: string[]) => {
    if (keys.length === 0) return;
    setCommitGroupKeys(keys);
    setMatchResult(null);
    setChosenTrackByGroup({});
    setNewPlaylistName('');
    setCommitModalOpen(true);
  };

  const handleRunMatch = async () => {
    if (!targetAccountId || commitGroupKeys.length === 0 || !view) return;
    setMatching(true);
    try {
      const res = await api.matchDailyMix({
        dateKey: view.dateKey,
        groupKeys: commitGroupKeys,
        targetAccountId,
        ...(targetPlaylistId && targetPlaylistId !== CREATE_NEW_VALUE
          ? { targetPlaylistId }
          : {}),
        versionPolicy: 'PREFER_STUDIO',
      });
      setMatchResult(res);
      const nextMap: Record<string, string> = {};
      for (const item of res.items) {
        if (item.status === 'MATCHED' && item.selectedCandidate) {
          nextMap[item.groupKey] = item.selectedCandidate.track.trackId;
        } else if (item.status === 'NEEDS_REVIEW' && item.candidates[0]) {
          nextMap[item.groupKey] = item.candidates[0].track.trackId;
        } else {
          nextMap[item.groupKey] = '';
        }
      }
      setChosenTrackByGroup(nextMap);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setMatching(false);
    }
  };

  const committableTrackIds = useMemo(() => {
    if (!matchResult) return [];
    const ids: string[] = [];
    for (const item of matchResult.items) {
      if (item.status === 'ALREADY_EXISTS') continue;
      const chosen = chosenTrackByGroup[item.groupKey]?.trim();
      if (chosen) ids.push(chosen);
    }
    return [...new Set(ids)];
  }, [matchResult, chosenTrackByGroup]);

  const handleConfirmCommit = async () => {
    if (!targetAccountId || committableTrackIds.length === 0) return;
    setCommitting(true);
    try {
      const res = await api.commitDailyMix({
        targetAccountId,
        ...(targetPlaylistId === CREATE_NEW_VALUE
          ? { createPlaylistName: newPlaylistName.trim() }
          : { targetPlaylistId }),
        trackIds: committableTrackIds,
      });
      onNotify(res.message);
      setCommitModalOpen(false);
      setSelectedKeys(new Set());
      void loadData(view?.dateKey, true);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setCommitting(false);
    }
  };

  const favoritePlaylists = useMemo(
    () => targetPlaylists.filter(isFavoritePlaylist),
    [targetPlaylists],
  );
  const otherPlaylists = useMemo(
    () => targetPlaylists.filter((p) => !isFavoritePlaylist(p)),
    [targetPlaylists],
  );

  const renderSavedPlatformsStack = (platforms: Platform[]) => {
    if (!platforms || platforms.length === 0) return null;
    const unique = [...new Set(platforms)];
    const labelList = unique.map((p) => getPlatformLabel(p, isEn)).join(' / ');
    return (
      <span
        className="inline-flex items-center -space-x-1.5 shrink-0"
        title={t('inbox.savedInLibraryTitle', { platforms: labelList })}
      >
        {unique.slice(0, 4).map((plat) => (
          <span
            key={plat}
            className="size-5 rounded-full bg-white dark:bg-zinc-900 ring-1 ring-slate-200 dark:ring-zinc-700 grid place-items-center shadow-2xs"
          >
            <PlatformLogo platform={plat} className="size-3.5" />
          </span>
        ))}
        {unique.length > 4 && (
          <span className="size-5 rounded-full bg-slate-100 dark:bg-zinc-800 ring-1 ring-slate-200 dark:ring-zinc-700 grid place-items-center text-[9.5px] font-mono text-slate-600 dark:text-zinc-300">
            +{unique.length - 4}
          </span>
        )}
      </span>
    );
  };

  const renderRankBadges = (grp: DailyMixGroupDto) => (
    <div className="flex items-center gap-1.5 flex-wrap">
      {grp.occurrences.map((occ) => (
        <span
          key={`${occ.platform}:${occ.track.trackId}`}
          className={cn(
            'inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[11px] font-medium border',
            occ.platform === 'netease'
              ? 'bg-rose-50/80 dark:bg-rose-950/30 border-rose-200/80 dark:border-rose-900/60 text-rose-700 dark:text-rose-300'
              : 'bg-emerald-50/80 dark:bg-emerald-950/30 border-emerald-200/80 dark:border-emerald-900/60 text-emerald-700 dark:text-emerald-300',
          )}
        >
          <PlatformLogo platform={occ.platform} className="size-3 shrink-0" />
          <span>
            {occ.platform === 'netease'
              ? t('dailyMix.rankBadgeNetease', { rank: occ.rank })
              : t('dailyMix.rankBadgeQqmusic', { rank: occ.rank })}
          </span>
        </span>
      ))}
    </div>
  );

  const displayedAudioTimeMs = scrubTimeMs ?? audioTimeMs;
  const progressPct =
    audioDurationMs > 0
      ? Math.max(0, Math.min(100, (displayedAudioTimeMs / audioDurationMs) * 100))
      : 0;
  const effectiveVolume = muted ? 0 : volume;
  const volumePct = Math.round(effectiveVolume * 100);

  if (loading && !view) {
    return (
      <Card>
        <CardBody className="py-16 flex items-center justify-center gap-2 text-sm text-stone-500 dark:text-zinc-400">
          <Loader2 className="size-4 animate-spin" />
          {t('common.loading')}
        </CardBody>
      </Card>
    );
  }

  const isTodayView = view ? view.dateKey === view.todayDateKey : true;
  const hasFetchedToday = (view?.successfulSourcesCount ?? 0) > 0;
  const configuredCount = view?.configuredSourcesCount ?? config?.sources.length ?? 0;
  const latestFetchedAt = view?.sources.reduce<number>(
    (max, src) => (src.lastSuccessAt && src.lastSuccessAt > max ? src.lastSuccessAt : max),
    0,
  );
  const failedSources = view?.sources.filter((src) => Boolean(src.lastError)) ?? [];
  const neteaseSource = view?.sources.find((s) => s.platform === 'netease') ?? null;
  const qqSource = view?.sources.find((s) => s.platform === 'qqmusic') ?? null;

  const hasResonance = Boolean(view && view.comparable && view.summary.overlapCount > 0);
  const oscWaveClass = refreshingAll ? 'animate-ts-osc-scan' : '';

  const renderChannelNode = (
    slotCode: 'CH 01' | 'CH 02',
    platform: DailyMixPlatform,
    src: DailyMixViewDto['sources'][number] | null,
  ) => {
    if (!src) {
      return (
        <button
          type="button"
          onClick={() => setShowConfig(true)}
          className="w-full rounded-xl bg-[#F4F5F7]/80 hover:bg-[#FAFBFB] dark:bg-zinc-900/55 dark:hover:bg-zinc-900/80 border border-dashed border-[#BFC5CC] hover:border-[#9CA4AE] dark:border-zinc-700 dark:hover:border-zinc-500 px-3.5 py-3 flex items-center gap-3 min-w-0 group/ch cursor-pointer text-left transition-colors"
        >
          <span className="size-10 rounded-[10px] bg-white/80 dark:bg-zinc-800/80 border border-dashed border-[#C7CDD4] dark:border-zinc-700 grid place-items-center shrink-0 opacity-75 group-hover/ch:opacity-100 transition-opacity">
            <PlatformLogo platform={platform} className="size-5" />
          </span>
          <div className="min-w-0 flex-1">
            <div className="text-[12.5px] font-semibold text-[#474D54] dark:text-zinc-300 truncate">
              <span className="font-mono">{slotCode}</span>
              <span className="mx-1.5 text-[#9AA2AA] dark:text-zinc-600">·</span>
              <span>{getPlatformLabel(platform, isEn)}</span>
            </div>
            <div className="text-[11.5px] text-[#7D858E] dark:text-zinc-500 group-hover/ch:text-[#16181A] dark:group-hover/ch:text-zinc-300 transition-colors truncate mt-0.5">
              {t('recordRoom.tunerUnconfiguredSlot')}
            </div>
          </div>
        </button>
      );
    }

    const isRetrying = retryingAccId === src.accountId;

    return (
      <div className="rounded-xl bg-[#F8F9FA]/95 dark:bg-zinc-900/85 border border-[#C8CDD3] dark:border-zinc-700/80 shadow-[inset_0_1px_0_rgba(255,255,255,0.95),0_1px_3px_rgba(18,22,26,0.05)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.05),0_1px_3px_rgba(0,0,0,0.3)] px-3.5 py-3 flex items-center justify-between gap-3 min-w-0">
        <div className="flex items-center gap-3 min-w-0 flex-1">
          <span className="size-10 rounded-[10px] bg-white dark:bg-zinc-800 border border-[#E2E6EA] dark:border-zinc-700 shadow-[0_1px_2px_rgba(0,0,0,0.04)] grid place-items-center shrink-0">
            <PlatformLogo platform={src.platform} className="size-5" />
          </span>

          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 text-[13px] leading-snug min-w-0">
              <span className="font-mono font-semibold tracking-tight text-[#16181A] dark:text-zinc-100 shrink-0">
                {slotCode}
              </span>
              <span className="text-[#9BA2AA] dark:text-zinc-500 shrink-0">·</span>
              <span
                className="font-semibold text-[#16181A] dark:text-zinc-100 truncate"
                title={src.accountName}
              >
                {src.accountName}
              </span>
            </div>
            <div className="mt-0.5 flex items-center gap-1.5">
              <span
                className={cn(
                  'text-[11.5px] font-mono tabular-nums',
                  src.status === 'SUCCESS'
                    ? 'text-[#687078] dark:text-zinc-400'
                    : src.status === 'FAILED'
                      ? 'text-[#C23B2B] dark:text-rose-400 font-medium'
                      : 'text-[#8B929A] dark:text-zinc-500',
                )}
              >
                {src.status === 'SUCCESS'
                  ? t('dailyMix.statusSuccess', { count: src.trackCount })
                  : src.status === 'FAILED'
                    ? t('dailyMix.statusFailed')
                    : t('dailyMix.statusNotFetched')}
              </span>
            </div>
          </div>
        </div>

        {isTodayView && (
          <button
            type="button"
            disabled={refreshingAll || isRetrying}
            onClick={() => void handleRefresh([src.accountId])}
            title={t('dailyMix.retrySourceBtn')}
            aria-label={t('dailyMix.retrySourceBtn')}
            className={cn(
              'size-8 rounded-lg grid place-items-center shrink-0 transition-colors cursor-pointer disabled:opacity-40 focus:outline-none focus-visible:ring-2 focus-visible:ring-stone-400/50',
              src.status === 'FAILED'
                ? 'bg-[#C23B2B]/[0.08] text-[#C23B2B] hover:bg-[#C23B2B]/[0.15] dark:bg-rose-500/15 dark:text-rose-300 dark:hover:bg-rose-500/25'
                : 'text-[#6D747C] hover:text-[#16181A] hover:bg-black/[0.05] dark:text-zinc-400 dark:hover:text-zinc-100 dark:hover:bg-white/[0.08]',
            )}
          >
            <RefreshCw className={cn('size-3.5', isRetrying && 'animate-spin')} />
          </button>
        )}
      </div>
    );
  };

  return (
    <div className={cn('space-y-5', playerGroup && 'pb-24')}>
      {/* Brushed-Silver Braun Stereo Dual-Wave Resonance Oscilloscope Deck */}
      <section className="relative rounded-2xl bg-[linear-gradient(125deg,#ECEEF0_0%,#E2E6E9_34%,#EFF1F3_54%,#D9DDE2_100%)] dark:bg-[linear-gradient(125deg,#26282C_0%,#1F2125_40%,#2A2D32_60%,#1B1D20_100%)] border border-[#C6CBCF] dark:border-zinc-700/80 shadow-[0_12px_28px_-16px_rgba(20,24,28,0.24),0_2px_6px_rgba(20,24,28,0.06),inset_0_1px_0_rgba(255,255,255,0.88),inset_0_-1px_0_rgba(0,0,0,0.08)] dark:shadow-[0_12px_28px_-16px_rgba(0,0,0,0.6),inset_0_1px_0_rgba(255,255,255,0.07)] overflow-hidden">
        {/* Delicate horizontal brushed anodized aluminum texture */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-55 dark:opacity-20"
          style={{
            backgroundImage:
              'repeating-linear-gradient(0deg, rgba(255,255,255,0.28) 0px, rgba(255,255,255,0.28) 1px, rgba(0,0,0,0.015) 1px, rgba(0,0,0,0.015) 2.5px)',
          }}
        />

        {/* Four precision corner machined fasteners */}
        {(
          [
            { pos: 'top-2.5 left-2.5', rot: 'rotate-[14deg]' },
            { pos: 'top-2.5 right-2.5', rot: 'rotate-[48deg]' },
            { pos: 'bottom-2.5 left-2.5', rot: '-rotate-[22deg]' },
            { pos: 'bottom-2.5 right-2.5', rot: 'rotate-[32deg]' },
          ] as const
        ).map((screw) => (
          <span
            key={screw.pos}
            aria-hidden="true"
            className={cn(
              'pointer-events-none absolute z-10 size-2.5 rounded-full bg-[radial-gradient(circle_at_35%_35%,#F4F6F8_0%,#C7CDD4_55%,#A2AAB3_100%)] dark:bg-[radial-gradient(circle_at_35%_35%,#4A4E55_0%,#2A2D32_65%,#191B1E_100%)] shadow-[inset_0_1px_1px_rgba(255,255,255,0.8),0_0.5px_1px_rgba(0,0,0,0.22)] dark:shadow-[inset_0_0.5px_1px_rgba(255,255,255,0.18),0_1px_1px_rgba(0,0,0,0.6)] grid place-items-center',
              screw.pos,
            )}
          >
            <span
              className={cn(
                'relative block size-1.5 opacity-45 dark:opacity-55',
                screw.rot,
              )}
            >
              <span className="absolute inset-x-0 top-1/2 -translate-y-1/2 h-[1px] bg-[#464D54] dark:bg-black" />
              <span className="absolute inset-y-0 left-1/2 -translate-x-1/2 w-[1px] bg-[#464D54] dark:bg-black" />
            </span>
          </span>
        ))}

        {/* Top Faceplate Strip */}
        <div className="relative z-[1] px-6 sm:px-7 pt-5 pb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-black/[0.08] dark:border-white/[0.07] shadow-[0_1px_0_rgba(255,255,255,0.68)] dark:shadow-[0_1px_0_rgba(255,255,255,0.03)]">
          <div className="min-w-0">
            <h2 className="text-[18px] sm:text-[20px] font-bold tracking-[-0.015em] text-[#141618] dark:text-zinc-100 leading-tight">
              {t('dailyMix.title')}
            </h2>
            <div className="mt-1 flex items-center gap-1.5 text-[11.5px] font-mono tabular-nums text-[#596068] dark:text-zinc-400 flex-wrap">
              <span>{view?.dateKey ?? new Date().toISOString().slice(0, 10)}</span>
              {config?.enabled && (
                <>
                  <span className="text-[#9AA2AA] dark:text-zinc-600">·</span>
                  <span>{t('recordRoom.tunerAutoTime', { time: config.scheduleTime })}</span>
                </>
              )}
              {hasFetchedToday && latestFetchedAt ? (
                <>
                  <span className="text-[#9AA2AA] dark:text-zinc-600">·</span>
                  <span>
                    {t('dailyMix.fetchedAtLabel', {
                      time: formatShortTime(latestFetchedAt, locale),
                    })}
                  </span>
                </>
              ) : null}
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0 flex-wrap">
            <button
              type="button"
              onClick={() => setShowConfig((v) => !v)}
              aria-expanded={showConfig}
              className={cn(
                'h-9 inline-flex items-center gap-2 px-3.5 rounded-xl border text-xs font-medium transition-all duration-150 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-stone-500/40',
                showConfig
                  ? 'bg-[#DFE4E9] dark:bg-zinc-700 border-[#B2B9C1] dark:border-zinc-500 text-[#141618] dark:text-white shadow-[inset_0_1px_3px_rgba(16,20,24,0.16)]'
                  : 'bg-[#F7F8F9] hover:bg-white dark:bg-zinc-800/90 dark:hover:bg-zinc-800 border-[#C6CBD1] dark:border-zinc-600/80 text-[#1D2024] dark:text-zinc-100 shadow-[0_1px_2px_rgba(16,20,24,0.06),inset_0_1px_0_rgba(255,255,255,0.95)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]',
              )}
            >
              <SlidersHorizontal className="size-3.5 text-[#596068] dark:text-zinc-400 shrink-0" />
              <span>{t('dailyMix.scheduleConfigToggle')}</span>
              {configuredCount > 0 && (
                <span className="px-1.5 py-0.5 rounded-md bg-[#E6E9ED] dark:bg-zinc-700 text-[10.5px] font-mono font-semibold text-[#474D54] dark:text-zinc-200 leading-none">
                  {configuredCount}
                </span>
              )}
              <ChevronDown
                className={cn(
                  'size-3.5 text-[#6D747C] dark:text-zinc-400 transition-transform duration-200',
                  showConfig && 'rotate-180',
                )}
              />
            </button>

            <button
              type="button"
              disabled={configuredCount === 0 || refreshingAll}
              onClick={() => void handleRefresh()}
              className="h-9 inline-flex items-center gap-1.5 px-4 rounded-xl bg-[#151618] hover:bg-[#232528] active:scale-[0.985] disabled:opacity-45 disabled:cursor-not-allowed text-white border border-[#0B0C0D] text-xs font-semibold shadow-[0_2px_6px_rgba(15,17,20,0.22),inset_0_1px_0_rgba(255,255,255,0.14)] dark:bg-zinc-100 dark:hover:bg-white dark:text-zinc-950 dark:border-white/80 transition-all cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-stone-500/40"
            >
              {refreshingAll ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <RefreshCw className="size-3.5" />
              )}
              <span>
                {refreshingAll
                  ? t('dailyMix.fetchingBtn')
                  : hasFetchedToday && isTodayView
                    ? t('dailyMix.refreshTodayBtn')
                    : t('dailyMix.fetchTodayBtn')}
              </span>
            </button>
          </div>
        </div>

        {/* Lower Instrument Row: CH 01 · Dual-Wave Oscilloscope · CH 02 */}
        <div className="relative z-[1] px-6 sm:px-7 py-5 space-y-3">
          <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_minmax(290px,1.22fr)_minmax(0,1fr)] items-stretch gap-3.5">
            {renderChannelNode('CH 01', 'netease', neteaseSource)}

            {/* Recessed Matte-Obsidian Dual-Wave Resonance Oscilloscope */}
            <div className="relative rounded-xl bg-gradient-to-b from-[#17191C] via-[#121316] to-[#0E0F11] border border-[#0B0C0E] shadow-[inset_0_3px_14px_rgba(0,0,0,0.9),0_1px_0_rgba(255,255,255,0.82)] dark:shadow-[inset_0_3px_14px_rgba(0,0,0,0.92),0_1px_0_rgba(255,255,255,0.06)] overflow-hidden min-h-[76px] flex flex-col justify-between select-none">
              {/* Top subtle CRT glass highlight */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 top-0 h-[44%] bg-gradient-to-b from-white/[0.06] to-transparent"
              />

              {/* Oscilloscope SVG Viewport */}
              <svg
                viewBox="0 0 320 52"
                preserveAspectRatio="none"
                aria-hidden="true"
                className="w-full h-[50px] block"
              >
                <defs>
                  <linearGradient id="ts-osc-fade" x1="0" y1="0" x2="1" y2="0">
                    <stop offset="0%" stopColor="white" stopOpacity="0" />
                    <stop offset="10%" stopColor="white" stopOpacity="1" />
                    <stop offset="90%" stopColor="white" stopOpacity="1" />
                    <stop offset="100%" stopColor="white" stopOpacity="0" />
                  </linearGradient>
                  <mask id="ts-osc-edge-mask">
                    <rect x="0" y="0" width="320" height="52" fill="url(#ts-osc-fade)" />
                  </mask>
                  <filter id="ts-osc-glow-warm" x="-10%" y="-40%" width="120%" height="180%">
                    <feGaussianBlur stdDeviation="2.2" result="blur" />
                    <feMerge>
                      <feMergeNode in="blur" />
                      <feMergeNode in="SourceGraphic" />
                    </feMerge>
                  </filter>
                </defs>

                {/* Hairline Instrument Graticule */}
                <line
                  x1="0"
                  y1="27"
                  x2="320"
                  y2="27"
                  stroke="rgba(255,255,255,0.06)"
                  strokeWidth="0.75"
                />
                <line
                  x1="80"
                  y1="4"
                  x2="80"
                  y2="48"
                  stroke="rgba(255,255,255,0.035)"
                  strokeWidth="0.75"
                />
                <line
                  x1="240"
                  y1="4"
                  x2="240"
                  y2="48"
                  stroke="rgba(255,255,255,0.035)"
                  strokeWidth="0.75"
                />
                <line
                  x1="160"
                  y1="3"
                  x2="160"
                  y2="49"
                  stroke="rgba(255,255,255,0.16)"
                  strokeWidth="0.85"
                />

                {/* Dual-Channel Sine Ribbons */}
                <g mask="url(#ts-osc-edge-mask)">
                  {hasFetchedToday || refreshingAll ? (
                    <g className={oscWaveClass}>
                      {/* Subtle mid-harmonic echo */}
                      <path
                        d="M 0 21 C 29 21 51 33 80 33 C 109 33 131 21 160 21 C 189 21 211 33 240 33 C 269 33 291 21 320 21 C 349 21 371 33 400 33 C 429 33 451 21 480 21"
                        fill="none"
                        stroke="#FFFFFF"
                        strokeOpacity="0.1"
                        strokeWidth="1"
                      />
                      {/* CH 02 Braun Vermilion Wave (symmetric +16px phase around x=160 when resonating) */}
                      <path
                        d={
                          hasResonance || refreshingAll
                            ? 'M -64 39 C -35 39 -13 15 16 15 C 45 15 67 39 96 39 C 125 39 147 15 176 15 C 205 15 227 39 256 39 C 285 39 307 15 336 15 C 365 15 387 39 416 39 C 445 39 467 15 496 15'
                            : 'M 0 36 C 29 36 51 18 80 18 C 109 18 131 36 160 36 C 189 36 211 18 240 18 C 269 18 291 36 320 36 C 349 36 371 18 400 18 C 429 18 451 36 480 36'
                        }
                        fill="none"
                        stroke="#DE5526"
                        strokeOpacity={hasResonance || refreshingAll ? '0.92' : '0.68'}
                        strokeWidth={hasResonance || refreshingAll ? '1.65' : '1.35'}
                        filter="url(#ts-osc-glow-warm)"
                      />
                      {/* CH 01 Alabaster White Wave (symmetric -16px phase around x=160 when resonating) */}
                      <path
                        d={
                          hasResonance || refreshingAll
                            ? 'M -16 15 C 13 15 35 39 64 39 C 93 39 115 15 144 15 C 173 15 195 39 224 39 C 253 39 275 15 304 15 C 333 15 355 39 384 39 C 413 39 435 15 464 15'
                            : 'M 0 18 C 29 18 51 36 80 36 C 109 36 131 18 160 18 C 189 18 211 36 240 36 C 269 36 291 18 320 18 C 349 18 371 36 400 36 C 429 36 451 18 480 18'
                        }
                        fill="none"
                        stroke="#F2F4F7"
                        strokeOpacity="0.92"
                        strokeWidth="1.5"
                      />
                    </g>
                  ) : (
                    /* Standby low-amplitude calm traces */
                    <>
                      <path
                        d="M 0 28 C 40 24 80 31 120 27 C 160 23 200 31 240 27 C 280 24 300 29 320 27"
                        fill="none"
                        stroke="#DE5526"
                        strokeOpacity="0.45"
                        strokeWidth="1.2"
                      />
                      <path
                        d="M 0 26 C 40 30 80 23 120 27 C 160 31 200 23 240 27 C 280 30 300 25 320 27"
                        fill="none"
                        stroke="#D4D8DF"
                        strokeOpacity="0.55"
                        strokeWidth="1.2"
                      />
                    </>
                  )}
                </g>

                {/* Crisp resonance phase lock marker on center crosshair when overlapping */}
                {hasResonance && !refreshingAll && (
                  <g>
                    <circle cx="160" cy="17.3" r="4.2" fill="#DE5526" fillOpacity="0.32" />
                    <circle cx="160" cy="17.3" r="1.9" fill="#F8FAFC" />
                  </g>
                )}
              </svg>

              {/* Recessed Bottom Technical Readout */}
              <div className="relative z-10 px-3 pb-2 pt-0.5 flex items-center justify-center gap-1.5 text-[10.5px] font-mono tabular-nums tracking-[0.08em] text-[#A2A9B2] truncate">
                {refreshingAll ? (
                  <>
                    <span className="text-[#E66738] font-semibold">SYNC</span>
                    <span className="text-white/25">·</span>
                    <span className="text-stone-200">{t('dailyMix.fetchingBtn')}</span>
                  </>
                ) : hasFetchedToday && view ? (
                  <>
                    <span className="text-white/75 font-semibold">SYNC</span>
                    <span className="text-white/25">·</span>
                    <span className="text-stone-200">
                      {t('recordRoom.trackCountUnit', { count: view.groups.length })}
                    </span>
                    {view.comparable && (
                      <>
                        <span className="text-white/25">·</span>
                        <span
                          className={cn(
                            hasResonance ? 'text-[#EC7246] font-semibold' : 'text-[#8D95A0]',
                          )}
                        >
                          {hasResonance
                            ? t('recordRoom.tunerResonance', { count: view.summary.overlapCount })
                            : t('recordRoom.tunerDualSyncZero')}
                        </span>
                      </>
                    )}
                  </>
                ) : (
                  <>
                    <span className="text-white/55 font-semibold">STANDBY</span>
                    <span className="text-white/25">·</span>
                    <span className="text-[#8D95A0]">{t('recordRoom.tunerWaitingSignal')}</span>
                  </>
                )}
              </div>
            </div>

            {renderChannelNode('CH 02', 'qqmusic', qqSource)}
          </div>

          {failedSources.length > 0 && (
            <div className="pt-2.5 border-t border-black/[0.08] dark:border-white/[0.08] space-y-1">
              {failedSources.map((src) => (
                <p
                  key={`${src.platform}:${src.accountId}:err`}
                  className="text-[11.5px] text-[#B83223] dark:text-rose-300 flex items-center gap-1.5 truncate"
                >
                  <AlertTriangle className="size-3.5 shrink-0 text-[#C23B2B] dark:text-rose-400" />
                  <span className="truncate">
                    {src.accountName}: {src.lastError}
                  </span>
                </p>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Collapsible Channels & Schedule Drawer */}
      {showConfig && (
        <Card className="animate-ts-panel">
          <CardBody className="space-y-4 py-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-stone-700 dark:text-zinc-300 flex items-center gap-1.5">
                  <PlatformLogo platform="netease" className="size-3.5" />
                  {t('dailyMix.neteaseSourceLabel')}
                </label>
                <Select
                  size="sm"
                  value={neteaseAccId}
                  onChange={(e) => setNeteaseAccId(e.target.value)}
                >
                  <option value="">{t('dailyMix.notSelectedOption')}</option>
                  {eligibleNeteaseAccounts.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.displayName} ({acc.healthStatus})
                    </option>
                  ))}
                </Select>
                {eligibleNeteaseAccounts.length === 0 && (
                  <p className="text-[11px] text-amber-600 dark:text-amber-400">
                    {t('dailyMix.noEligibleAccountHint')}
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-stone-700 dark:text-zinc-300 flex items-center gap-1.5">
                  <PlatformLogo platform="qqmusic" className="size-3.5" />
                  {t('dailyMix.qqmusicSourceLabel')}
                </label>
                <Select
                  size="sm"
                  value={qqmusicAccId}
                  onChange={(e) => setQqmusicAccId(e.target.value)}
                >
                  <option value="">{t('dailyMix.notSelectedOption')}</option>
                  {eligibleQqAccounts.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.displayName} ({acc.healthStatus})
                    </option>
                  ))}
                </Select>
                {eligibleQqAccounts.length === 0 && (
                  <p className="text-[11px] text-amber-600 dark:text-amber-400">
                    {t('dailyMix.noEligibleAccountHint')}
                  </p>
                )}
              </div>
            </div>

            <div className="flex items-center justify-between gap-3 flex-wrap pt-3 border-t border-stone-200/70 dark:border-zinc-800">
              <div className="flex items-center gap-3 flex-wrap">
                <div className="flex items-center gap-2 text-xs text-stone-700 dark:text-zinc-300">
                  <Switch checked={scheduleEnabled} onChange={setScheduleEnabled} />
                  <span className="font-medium">{t('dailyMix.scheduleEnableLabel')}</span>
                </div>
                {scheduleEnabled && (
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-stone-500 dark:text-zinc-400">
                      {t('dailyMix.scheduleTimeLabel')}
                    </span>
                    <div className="w-[110px]">
                      <TimePicker value={scheduleTime} onChange={setScheduleTime} />
                    </div>
                  </div>
                )}
                {config && (
                  <span className="text-[11.5px] text-stone-500 dark:text-zinc-400 inline-flex items-center gap-1">
                    <Clock className="size-3" />
                    {t('dailyMix.timezoneLabel', { tz: config.timezone })}
                    {config.enabled && config.nextRunAt && (
                      <>
                        {' · '}
                        {t('dailyMix.nextRunLabel', {
                          time: formatDateTime(config.nextRunAt, locale),
                        })}
                      </>
                    )}
                  </span>
                )}
              </div>

              <Button
                variant="primary"
                size="sm"
                loading={savingConfig}
                onClick={() => void handleSaveConfig()}
              >
                {!savingConfig && <Save className="size-3.5" />}
                {savingConfig ? t('dailyMix.savingConfigBtn') : t('dailyMix.saveConfigBtn')}
              </Button>
            </div>
          </CardBody>
        </Card>
      )}

      {/* Honest Comparison Banners */}
      {view && view.configuredSourcesCount >= 2 && !view.comparable && view.successfulSourcesCount > 0 && (
        <AlertBanner
          tone="warning"
          icon={<AlertTriangle className="size-4" />}
          title={t('dailyMix.partialBannerTitle', {
            ok: view.successfulSourcesCount,
            configured: view.configuredSourcesCount,
          })}
        >
          {t('dailyMix.partialBannerDesc')}
        </AlertBanner>
      )}
      {view && view.configuredSourcesCount === 1 && view.successfulSourcesCount === 1 && (
        <AlertBanner tone="info" title={t('dailyMix.singleSourceBanner')} />
      )}
      {view && view.interleavedZeroOverlap && (
        <AlertBanner tone="info" title={t('dailyMix.zeroOverlapBanner')} />
      )}

      {/* Toolbar: Date Picker + Filter Pills + View Mode Toggle */}
      {view && (view.groups.length > 0 || view.availableDates.length > 0) && (
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2.5 flex-wrap">
            {/* History Date Picker */}
            <div className="flex items-center gap-1.5">
              <Calendar className="size-3.5 text-stone-400 shrink-0" />
              <div className="min-w-[180px]">
                <Select
                  size="sm"
                  value={selectedDate || view.dateKey}
                  onChange={(e) => void handleDateChange(e.target.value)}
                >
                  {!view.availableDates.some((d) => d.dateKey === view.todayDateKey) && (
                    <option value={view.todayDateKey}>
                      {view.todayDateKey}
                      {t('dailyMix.todayOptionSuffix')}
                    </option>
                  )}
                  {view.availableDates.map((d) => (
                    <option key={d.dateKey} value={d.dateKey}>
                      {t('dailyMix.dateOptionMeta', {
                        date:
                          d.dateKey === view.todayDateKey
                            ? `${d.dateKey}${t('dailyMix.todayOptionSuffix')}`
                            : d.dateKey,
                        sources: d.sourceCount,
                        tracks: d.totalTracks,
                      })}
                    </option>
                  ))}
                </Select>
              </div>
            </div>

            {/* Filter Pills */}
            <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#efefed] dark:bg-zinc-900 border border-[#e2dfda] dark:border-zinc-800 flex-wrap">
              {(
                [
                  { value: 'all' as MixFilter, label: t('dailyMix.filterAll', { count: filterCounts.all }) },
                  ...(view.comparable
                    ? [
                        {
                          value: 'overlap' as MixFilter,
                          label: t('dailyMix.filterOverlap', { count: filterCounts.overlap }),
                          highlight: filterCounts.overlap > 0,
                        },
                      ]
                    : []),
                  {
                    value: 'netease' as MixFilter,
                    label: t('dailyMix.filterNetease', { count: filterCounts.netease }),
                  },
                  {
                    value: 'qqmusic' as MixFilter,
                    label: t('dailyMix.filterQqmusic', { count: filterCounts.qqmusic }),
                  },
                ] as Array<{ value: MixFilter; label: string; highlight?: boolean }>
              ).map((opt) => {
                const active = filter === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setFilter(opt.value)}
                    className={cn(
                      'inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium transition-colors cursor-pointer',
                      active
                        ? 'bg-white dark:bg-zinc-800 text-stone-900 dark:text-zinc-100 shadow-xs'
                        : opt.highlight
                          ? 'text-amber-700 dark:text-amber-400 hover:text-amber-800 dark:hover:text-amber-300'
                          : 'text-stone-600 dark:text-zinc-400 hover:text-stone-900 dark:hover:text-zinc-200',
                    )}
                  >
                    {opt.value === 'overlap' && <Flame className="size-3 text-amber-500" />}
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {view.comparable && filterCounts.overlap > 0 && (
              <Button variant="secondary" size="xs" onClick={selectAllOverlaps}>
                <Flame className="size-3.5 text-amber-500" />
                {t('dailyMix.selectAllOverlapsBtn', { count: filterCounts.overlap })}
              </Button>
            )}
            {visibleGroups.length > 0 && (
              <Button variant="secondary" size="xs" onClick={selectAllVisible}>
                {t('dailyMix.selectAllVisibleBtn', { count: visibleGroups.length })}
              </Button>
            )}
            <SegmentedControl<MixViewMode>
              value={viewMode}
              onChange={handleViewModeChange}
              options={[
                {
                  value: 'grid',
                  label: (
                    <span className="inline-flex items-center gap-1.5">
                      <LayoutGrid className="size-3.5" />
                      {t('dailyMix.viewGrid')}
                    </span>
                  ),
                },
                {
                  value: 'list',
                  label: (
                    <span className="inline-flex items-center gap-1.5">
                      <List className="size-3.5" />
                      {t('dailyMix.viewList')}
                    </span>
                  ),
                },
              ]}
            />
          </div>
        </div>
      )}

      {/* Main Content Area */}
      {!view || view.configuredSourcesCount === 0 || view.groups.length === 0 ? (
        /* Dual-Column Editorial Broadcast Program Ledger (Standby State) */
        <section className="rounded-2xl bg-white dark:bg-zinc-900/90 border border-stone-200/85 dark:border-zinc-800 overflow-hidden shadow-[0_1px_3px_rgba(24,24,27,0.03)]">
          {/* Dual Channel Ledger Column Header */}
          <div className="grid grid-cols-1 sm:grid-cols-2 divide-y sm:divide-y-0 sm:divide-x divide-stone-100 dark:divide-zinc-800 border-b border-stone-100 dark:border-zinc-800 bg-neutral-50/85 dark:bg-zinc-950/40">
            <div className="px-4 py-2.5 flex items-center justify-between gap-2 text-xs">
              <span className="inline-flex items-center gap-2 font-medium text-stone-700 dark:text-zinc-300">
                <span className="text-[10px] font-mono text-stone-400">CH 01</span>
                <PlatformLogo platform="netease" className="size-3.5" />
                <span>{t('recordRoom.tunerChannelNetease')}</span>
              </span>
              <span className="text-[10.5px] font-mono text-stone-400">
                {neteaseSource ? t('dailyMix.statusNotFetched') : t('recordRoom.tunerUnconfiguredSlot')}
              </span>
            </div>
            <div className="px-4 py-2.5 flex items-center justify-between gap-2 text-xs">
              <span className="inline-flex items-center gap-2 font-medium text-stone-700 dark:text-zinc-300">
                <span className="text-[10px] font-mono text-stone-400">CH 02</span>
                <PlatformLogo platform="qqmusic" className="size-3.5" />
                <span>{t('recordRoom.tunerChannelQqmusic')}</span>
              </span>
              <span className="text-[10.5px] font-mono text-stone-400">
                {qqSource ? t('dailyMix.statusNotFetched') : t('recordRoom.tunerUnconfiguredSlot')}
              </span>
            </div>
          </div>

          {/* Ruled Ledger Backdrop + Centered Editorial Action Card */}
          <div className="relative px-4 sm:px-6 py-12 sm:py-14">
            <div
              aria-hidden="true"
              className="pointer-events-none select-none absolute inset-0 grid grid-cols-1 sm:grid-cols-2 divide-x divide-stone-100 dark:divide-zinc-800/80 opacity-60"
            >
              {[0, 1].map((col) => (
                <div key={col} className="divide-y divide-dashed divide-[#efeae1] dark:divide-zinc-800/60 px-5">
                  {['01', '02', '03', '04', '05'].map((num, idx) => (
                    <div key={num} className="h-11 flex items-center gap-3">
                      <span className="text-[10.5px] font-mono text-stone-300 dark:text-zinc-700 w-5">
                        {num}
                      </span>
                      <span
                        className="h-2 rounded-full bg-stone-200/60 dark:bg-zinc-800/70"
                        style={{ width: `${38 + ((idx * 17 + col * 11) % 34)}%` }}
                      />
                      <span className="ml-auto h-2 w-10 rounded-full bg-stone-200/45 dark:bg-zinc-800/50" />
                    </div>
                  ))}
                </div>
              ))}
            </div>

            <div className="relative z-10 max-w-md mx-auto rounded-2xl bg-white/95 dark:bg-zinc-900/95 backdrop-blur-xs border border-stone-200/85 dark:border-zinc-700/80 px-6 py-6 text-center shadow-[0_10px_28px_rgba(24,24,27,0.06)]">
              <h3 className="text-[15px] font-semibold text-stone-900 dark:text-zinc-100">
                {!view || view.configuredSourcesCount === 0
                  ? t('dailyMix.emptyNotConfiguredTitle')
                  : t('dailyMix.emptyNotFetchedTitle')}
              </h3>
              <p className="text-xs text-stone-500 dark:text-zinc-400 mt-1.5 leading-relaxed">
                {!view || view.configuredSourcesCount === 0
                  ? t('dailyMix.emptyNotConfiguredDesc')
                  : t('dailyMix.emptyNotFetchedDesc')}
              </p>
              <div className="mt-4">
                {!view || view.configuredSourcesCount === 0 ? (
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => setShowConfig(true)}
                    className="rounded-xl px-4"
                  >
                    {t('recordRoom.tunerConfigureChannels')}
                  </Button>
                ) : isTodayView ? (
                  <Button
                    variant="primary"
                    size="sm"
                    loading={refreshingAll}
                    onClick={() => void handleRefresh()}
                    className="rounded-xl px-4"
                  >
                    {!refreshingAll && <RefreshCw className="size-3.5" />}
                    {t('dailyMix.fetchTodayBtn')}
                  </Button>
                ) : null}
              </div>
            </div>
          </div>
        </section>
      ) : visibleGroups.length === 0 ? (
        <EmptyState
          compact
          illustration={<SearchEmptyEmblem className="size-12" />}
          title={t('dailyMix.emptyFilterTitle')}
        />
      ) : viewMode === 'grid' ? (
        /* Open Gallery Vinyl Sleeves Grid (Hover slides out & spins the vinyl disc) */
        <div className="space-y-4 animate-ts-page">
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 gap-x-5 gap-y-7">
          {visibleGroups.slice(0, renderLimit).map((grp) => {
            const checked = selectedKeys.has(grp.groupKey);
            const isActivePlayer = playerGroup?.groupKey === grp.groupKey;
            const isTrackPlaying = isActivePlayer && isPlaying;
            const isLoadingPreview = loadingPreviewKey === grp.groupKey;
            const isExpanded = expandedKeys.has(grp.groupKey);
            const showOverlap = view.comparable && grp.isOverlap;

            return (
              <div key={grp.groupKey} className="group flex flex-col min-w-0">
                {/* Tactile Vinyl Sleeve (click cover directly to hinge open & select, matching LibraryPage) */}
                <div
                  role="button"
                  tabIndex={0}
                  aria-pressed={checked}
                  aria-label={grp.title}
                  onClick={() => toggleSelectGroup(grp.groupKey)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      toggleSelectGroup(grp.groupKey);
                    }
                  }}
                  className={cn(
                    'cursor-pointer select-none focus:outline-none transition-transform duration-300 ease-out',
                    checked ? '-translate-y-1.5' : 'group-hover:-translate-y-1',
                  )}
                >
                  <VinylSleeveThumb
                    size="lg"
                    coverUrl={grp.coverUrl}
                    title={grp.title}
                    seed={`${grp.title}:${grp.artists[0] ?? ''}`}
                    isPlaying={isTrackPlaying}
                    selected={checked}
                    overlay={
                      <div className="pointer-events-none absolute inset-0 z-10 flex flex-col justify-between p-2 bg-gradient-to-t from-black/70 via-black/5 to-black/35">
                        {/* Top Strip: Select + Resonance / Rank + Duration */}
                        <div className="flex items-start justify-between gap-1">
                          <div className="flex items-center gap-1 flex-wrap">
                            <VinylCheckButton
                              checked={checked}
                              selectionActive={selectedKeys.size > 0}
                              onClick={(e) => {
                                e.stopPropagation();
                                toggleSelectGroup(grp.groupKey);
                              }}
                              ariaLabel={t('dailyMix.selectAllVisibleBtn', { count: 1 })}
                              className="pointer-events-auto"
                            />
                            {showOverlap ? (
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#e85d26] text-white text-[10px] font-semibold shadow-xs leading-none">
                                <Flame className="size-2.5" />
                                {grp.platformCount > 2
                                  ? t('dailyMix.overlapCountBadge', { count: grp.platformCount })
                                  : t('dailyMix.overlapBadge')}
                              </span>
                            ) : (
                              <span className="px-1.5 py-0.5 rounded bg-black/75 text-white/95 text-[10px] font-mono leading-none">
                                #{grp.bestRank}
                              </span>
                            )}
                          </div>

                          {grp.durationMs && (
                            <span className="px-1.5 py-0.5 rounded bg-black/75 text-white/95 text-[10px] font-mono leading-none shrink-0">
                              {formatDuration(grp.durationMs)}
                            </span>
                          )}
                        </div>

                        {/* Bottom Strip: Play Button */}
                        <div className="flex items-end justify-end">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void handlePlayGroup(grp);
                            }}
                            aria-label={isTrackPlaying ? t('library.pause') : t('library.play')}
                            className={cn(
                              'pointer-events-auto size-8 rounded-full shadow-md grid place-items-center transition-all duration-150 cursor-pointer',
                              isTrackPlaying
                                ? 'bg-[#c94a22] text-white opacity-100 scale-100'
                                : isActivePlayer || isLoadingPreview
                                  ? 'bg-stone-950/90 text-white opacity-100 scale-100'
                                  : 'bg-stone-950/85 hover:bg-stone-900 text-white opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0',
                            )}
                          >
                            {isLoadingPreview ? (
                              <Loader2 className="size-3.5 animate-spin" />
                            ) : isTrackPlaying ? (
                              <Pause className="size-3.5" />
                            ) : (
                              <Play className="size-3.5 translate-x-[1px]" />
                            )}
                          </button>
                        </div>
                      </div>
                    }
                  />
                </div>

                {/* Clean Spine Metadata underneath the Sleeve */}
                <div className="pt-2.5 pr-5 flex flex-col gap-1.5 flex-1 min-w-0">
                  <div className="min-w-0">
                    <h3
                      className={cn(
                        'text-[13px] font-semibold truncate leading-snug transition-colors',
                        checked || isTrackPlaying
                          ? 'text-[#b9481d] dark:text-[#ee8358]'
                          : 'text-stone-900 dark:text-zinc-100',
                      )}
                      title={grp.title}
                    >
                      {grp.title}
                    </h3>
                    <p
                      className="text-[11.5px] text-stone-500 dark:text-zinc-400 truncate mt-0.5"
                      title={[grp.artists.join(' / '), grp.album].filter(Boolean).join(' · ')}
                    >
                      {grp.artists.join(' / ') || t('common.unknownArtist')}
                    </p>
                  </div>

                  <div className="flex items-center gap-1 flex-wrap">
                    {renderRankBadges(grp)}
                    {grp.versionType !== 'STUDIO' && grp.versionType !== 'UNKNOWN' && (
                      <VersionBadge version={grp.versionType} />
                    )}
                  </div>

                  {showOverlap && grp.matchReason && (
                    <div className="text-[10.5px] text-amber-800 dark:text-amber-300/90 truncate">
                      {t('dailyMix.matchReasonPrefix')}
                      {grp.matchReason}
                    </div>
                  )}

                  <div className="mt-auto pt-1.5 border-t border-dashed border-stone-200/90 dark:border-zinc-800 flex items-center justify-between gap-1.5">
                    <div className="flex items-center gap-1.5 min-w-0">
                      {renderSavedPlatformsStack(grp.savedPlatforms)}
                      {grp.occurrences.length > 1 && (
                        <button
                          type="button"
                          onClick={() => toggleExpandGroup(grp.groupKey)}
                          className="text-[11px] text-stone-500 dark:text-zinc-400 hover:text-stone-900 dark:hover:text-zinc-100 cursor-pointer truncate"
                        >
                          {isExpanded ? t('dailyMix.collapseDetails') : t('dailyMix.expandDetails')}
                        </button>
                      )}
                    </div>

                    <div className="flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => openCommitModal([grp.groupKey])}
                        title={t('dailyMix.addToPlaylistBtn')}
                        className="size-6 rounded-md text-stone-500 dark:text-zinc-400 hover:text-stone-900 dark:hover:text-zinc-100 hover:bg-stone-200/70 dark:hover:bg-zinc-800 grid place-items-center transition-colors cursor-pointer"
                      >
                        <ListPlus className="size-3.5" />
                      </button>
                      {(() => {
                        const first = grp.occurrences[0];
                        const href = first
                          ? getPlatformTrackUrl(
                              first.platform,
                              first.track.trackId,
                              first.track.externalUrl,
                            )
                          : null;
                        if (!href) return null;
                        return (
                          <a
                            href={href}
                            target="_blank"
                            rel="noopener noreferrer"
                            title={t('dailyMix.openSourceLink')}
                            className="size-6 rounded-md text-stone-400 hover:text-stone-700 dark:hover:text-zinc-200 hover:bg-stone-200/70 dark:hover:bg-zinc-800 grid place-items-center transition-colors"
                          >
                            <ExternalLink className="size-3" />
                          </a>
                        );
                      })()}
                    </div>
                  </div>

                  {isExpanded && (
                    <div className="pt-2 mt-0.5 border-t border-dashed border-stone-200/90 dark:border-zinc-800 space-y-1.5 text-[11px]">
                      {grp.occurrences.map((occ) => {
                        const href = getPlatformTrackUrl(
                          occ.platform,
                          occ.track.trackId,
                          occ.track.externalUrl,
                        );
                        return (
                          <div
                            key={`${occ.platform}:${occ.track.trackId}:detail`}
                            className="rounded-lg bg-white dark:bg-zinc-900/90 border border-stone-200/85 dark:border-zinc-800 px-2 py-1.5 space-y-0.5"
                          >
                            <div className="flex items-center justify-between gap-1">
                              <span className="inline-flex items-center gap-1 font-medium text-stone-700 dark:text-zinc-200">
                                <PlatformLogo platform={occ.platform} className="size-3" />
                                #{occ.rank}
                              </span>
                              {href && (
                                <a
                                  href={href}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="text-stone-600 dark:text-zinc-300 hover:text-stone-900 dark:hover:text-zinc-100 hover:underline inline-flex items-center gap-0.5"
                                >
                                  {t('dailyMix.openSourceLink')}
                                  <ExternalLink className="size-2.5" />
                                </a>
                              )}
                            </div>
                            <div className="text-stone-700 dark:text-zinc-300 truncate">
                              {occ.track.title}
                            </div>
                            <div className="text-stone-500 dark:text-zinc-400 truncate">
                              {occ.track.artists.join(' / ')}
                              {occ.track.durationMs
                                ? ` · ${formatDuration(occ.track.durationMs)}`
                                : ''}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
        {hasMoreGroups && (
          <div ref={loadMoreRef} className="pt-2 flex justify-center">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setRenderLimit((n) => n + 48)}
            >
              {t('common.loadMoreTracks', { count: visibleGroups.length - renderLimit })}
            </Button>
          </div>
        )}
        </div>
      ) : (
        /* Clean Studio Tracklist View */
        <div className="rounded-2xl bg-white dark:bg-zinc-900/90 border border-stone-200/85 dark:border-zinc-800 divide-y divide-stone-100 dark:divide-zinc-800/80 overflow-hidden shadow-[0_1px_3px_rgba(24,24,27,0.03)]">
          {visibleGroups.slice(0, renderLimit).map((grp) => {
            const checked = selectedKeys.has(grp.groupKey);
            const isActivePlayer = playerGroup?.groupKey === grp.groupKey;
            const isTrackPlaying = isActivePlayer && isPlaying;
            const isLoadingPreview = loadingPreviewKey === grp.groupKey;
            const isExpanded = expandedKeys.has(grp.groupKey);
            const showOverlap = view.comparable && grp.isOverlap;

            return (
              <div
                key={grp.groupKey}
                className={cn(
                  'transition-colors',
                  showOverlap && 'bg-amber-50/35 dark:bg-amber-950/15',
                  checked && 'bg-neutral-100/80 dark:bg-zinc-800/55',
                )}
              >
                <div className="px-4 py-2.5 flex items-center gap-3 hover:bg-neutral-50/85 dark:hover:bg-zinc-800/40">
                  <VinylCheckButton
                    variant="inline"
                    checked={checked}
                    onClick={() => toggleSelectGroup(grp.groupKey)}
                    ariaLabel={t('dailyMix.selectAllVisibleBtn', { count: 1 })}
                  />

                  <VinylSleeveThumb
                    size="xs"
                    coverUrl={grp.coverUrl}
                    title={grp.title}
                    seed={`${grp.title}:${grp.artists[0] ?? ''}`}
                    isPlaying={isTrackPlaying}
                    overlay={
                      <button
                        type="button"
                        onClick={() => void handlePlayGroup(grp)}
                        aria-label={isTrackPlaying ? t('library.pause') : t('library.play')}
                        className={cn(
                          'absolute inset-0 z-20 bg-black/45 text-white grid place-items-center transition-opacity cursor-pointer',
                          isActivePlayer || isLoadingPreview
                            ? 'opacity-100'
                            : 'opacity-0 group-hover/vinyl:opacity-100',
                        )}
                      >
                        {isLoadingPreview ? (
                          <Loader2 className="size-3.5 animate-spin" />
                        ) : isTrackPlaying ? (
                          <Pause className="size-3.5" />
                        ) : (
                          <Play className="size-3.5 translate-x-[0.5px]" />
                        )}
                      </button>
                    }
                  />

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-[13.5px] font-semibold text-stone-900 dark:text-zinc-100 truncate">
                        {grp.title}
                      </span>
                      {showOverlap && (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10.5px] font-semibold bg-amber-50/90 dark:bg-amber-950/50 border border-amber-200/80 dark:border-amber-800/60 text-amber-800 dark:text-amber-300">
                          <Flame className="size-3 text-amber-600 dark:text-amber-400" />
                          {t('dailyMix.overlapBadge')}
                        </span>
                      )}
                      {grp.versionType !== 'STUDIO' && grp.versionType !== 'UNKNOWN' && (
                        <VersionBadge version={grp.versionType} />
                      )}
                    </div>
                    <div className="text-xs text-stone-500 dark:text-zinc-400 truncate mt-0.5">
                      {[grp.artists.join(' / '), grp.album].filter(Boolean).join(' · ')}
                      {showOverlap && grp.matchReason && (
                        <span className="ml-2 text-amber-700 dark:text-amber-400">
                          · {t('dailyMix.matchReasonPrefix')}
                          {grp.matchReason}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="hidden md:flex items-center justify-end gap-1.5 w-[176px] shrink-0">
                    {grp.occurrences.map((occ) => (
                      <span
                        key={`${occ.platform}:${occ.track.trackId}:list-rank`}
                        className={cn(
                          'inline-flex items-center justify-center gap-1 min-w-[82px] px-2 py-0.5 rounded-md text-[11px] font-medium tabular-nums border',
                          occ.platform === 'netease'
                            ? 'bg-rose-50/80 dark:bg-rose-950/30 border-rose-200/80 dark:border-rose-900/60 text-rose-700 dark:text-rose-300'
                            : 'bg-emerald-50/80 dark:bg-emerald-950/30 border-emerald-200/80 dark:border-emerald-900/60 text-emerald-700 dark:text-emerald-300',
                        )}
                      >
                        <PlatformLogo platform={occ.platform} className="size-3 shrink-0" />
                        <span>
                          {occ.platform === 'netease'
                            ? t('dailyMix.rankBadgeNetease', { rank: occ.rank })
                            : t('dailyMix.rankBadgeQqmusic', { rank: occ.rank })}
                        </span>
                      </span>
                    ))}
                  </div>

                  <div className="hidden sm:flex items-center justify-center w-11 shrink-0">
                    {renderSavedPlatformsStack(grp.savedPlatforms)}
                  </div>

                  <span className="hidden sm:inline-block w-11 text-right text-xs font-mono text-stone-400 dark:text-zinc-500 tabular-nums shrink-0">
                    {grp.durationMs ? formatDuration(grp.durationMs) : ''}
                  </span>

                  <div className="flex items-center justify-end gap-2 shrink-0">
                    {grp.occurrences.length > 1 && (
                      <Button
                        variant="ghost"
                        size="xs"
                        onClick={() => toggleExpandGroup(grp.groupKey)}
                      >
                        {isExpanded ? t('dailyMix.collapseDetails') : t('dailyMix.expandDetails')}
                      </Button>
                    )}
                    <Button
                      variant="secondary"
                      size="xs"
                      onClick={() => openCommitModal([grp.groupKey])}
                    >
                      <ListPlus className="size-3.5" />
                      <span className="hidden sm:inline">{t('dailyMix.addToPlaylistBtn')}</span>
                    </Button>
                  </div>
                </div>

                {isExpanded && (
                  <div className="px-4 pb-3 pl-16 grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                    {grp.occurrences.map((occ) => {
                      const href = getPlatformTrackUrl(
                        occ.platform,
                        occ.track.trackId,
                        occ.track.externalUrl,
                      );
                      return (
                        <div
                          key={`${occ.platform}:${occ.track.trackId}:list-detail`}
                          className="rounded-lg border border-[#e5e0d6] dark:border-zinc-800 bg-white dark:bg-zinc-900 px-3 py-2 flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 font-medium text-stone-800 dark:text-zinc-200">
                              <PlatformLogo platform={occ.platform} className="size-3.5" />
                              <span>
                                {occ.platform === 'netease'
                                  ? t('dailyMix.rankBadgeNetease', { rank: occ.rank })
                                  : t('dailyMix.rankBadgeQqmusic', { rank: occ.rank })}
                              </span>
                              <span className="text-stone-400 font-normal truncate">
                                ({occ.accountName})
                              </span>
                            </div>
                            <div className="text-stone-700 dark:text-zinc-300 truncate mt-0.5">
                              {occ.track.title} · {occ.track.artists.join(' / ')}
                            </div>
                            <div className="text-[11px] text-stone-400 truncate">
                              {[
                                occ.track.album,
                                occ.track.durationMs ? formatDuration(occ.track.durationMs) : '',
                                occ.track.isrc ? `ISRC ${occ.track.isrc}` : '',
                              ]
                                .filter(Boolean)
                                .join(' · ')}
                            </div>
                          </div>
                          {href && (
                            <a
                              href={href}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-stone-600 dark:text-zinc-300 hover:text-stone-900 dark:hover:text-zinc-100 hover:underline text-[11px] inline-flex items-center gap-1 shrink-0"
                            >
                              {t('dailyMix.openSourceLink')}
                              <ExternalLink className="size-3" />
                            </a>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
          {hasMoreGroups && (
            <div ref={loadMoreRef} className="py-3 flex justify-center">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setRenderLimit((n) => n + 48)}
              >
                {t('common.loadMoreTracks', { count: visibleGroups.length - renderLimit })}
              </Button>
            </div>
          )}
        </div>
      )}

      {/* Tactile Hi-Fi Dark Selection Dock */}
      {selectedKeys.size > 0 && (
        <div
          className={cn(
            'ts-hifi-dark-deck sticky z-20 rounded-xl text-stone-100 px-4 py-3 flex items-center justify-between gap-3 flex-wrap',
            playerGroup ? 'bottom-[88px]' : 'bottom-4',
          )}
        >
          <div className="text-xs font-medium flex items-center gap-2">
            <span className="size-2 rounded-full bg-amber-400 shadow-[0_0_6px_rgba(251,191,36,0.85)] shrink-0" />
            <span>{t('dailyMix.selectionSummary', { count: selectedKeys.size })}</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setSelectedKeys(new Set())}
              className="h-7 px-2.5 rounded-lg text-xs font-medium text-stone-200 bg-white/10 hover:bg-white/20 border border-white/15 transition-colors cursor-pointer"
            >
              {t('inbox.clearSelection')}
            </button>
            <Button
              variant="primary"
              size="xs"
              onClick={() => openCommitModal([...selectedKeys])}
              className="bg-amber-400 hover:bg-amber-300 text-stone-950 border-transparent"
            >
              <ListPlus className="size-3.5" />
              {t('dailyMix.addToPlaylistBtn')}
            </Button>
          </div>
        </div>
      )}

      {/* Hidden Persistent Audio Element */}
      <audio
        ref={audioRef}
        preload="auto"
        playsInline
        className="hidden"
        onLoadedMetadata={() => {
          const audio = audioRef.current;
          if (audio && Number.isFinite(audio.duration) && audio.duration > 0) {
            setAudioDurationMs(Math.round(audio.duration * 1000));
          }
        }}
        onTimeUpdate={() => {
          const audio = audioRef.current;
          if (audio && scrubTimeRef.current === null) {
            const nextSecMs = Math.floor(audio.currentTime) * 1000;
            setAudioTimeMs((prev) => (Math.floor(prev / 1000) * 1000 === nextSecMs ? prev : nextSecMs));
          }
        }}
        onEnded={() => {
          setIsPlaying(false);
          setAudioTimeMs(0);
        }}
        onError={() => {
          setIsPlaying(false);
          onNotify(t('common.browserBlockedOrFailed'), true);
        }}
      />

      {/* Portaled Sticky Bottom 30s Hi-Fi Turntable Preview Player */}
      {playerGroup &&
        createPortal(
          <div className="fixed bottom-4 left-4 right-4 lg:left-[268px] z-40 pointer-events-none flex justify-center">
            <div className="ts-hifi-dark-deck pointer-events-auto w-full max-w-4xl rounded-2xl px-4 py-2.5 text-stone-100 flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-4 animate-ts-player">
              <div
                key={playerGroup.groupKey}
                className="flex items-center gap-3 min-w-0 sm:w-64 shrink-0 animate-ts-page"
              >
                {/* Spinning Mini Vinyl Disc */}
                <div
                  className={cn(
                    'ts-vinyl-disc ts-vinyl-rotor w-11 h-11 shrink-0 grid place-items-center border border-white/10',
                    isPlaying && 'ts-vinyl-playing',
                  )}
                >
                  <div
                    className="w-[18px] h-[18px] rounded-full overflow-hidden grid place-items-center relative shadow-[0_0_0_1.5px_#111]"
                    style={
                      playerGroup.coverUrl
                        ? undefined
                        : { background: getVinylLabelBackground(playerGroup.title) }
                    }
                  >
                    {playerGroup.coverUrl && (
                      <img
                        src={playerGroup.coverUrl}
                        alt=""
                        referrerPolicy="no-referrer"
                        className="absolute inset-0 w-full h-full object-cover" loading="lazy" decoding="async"
                      />
                    )}
                    <span className="relative z-10 w-[4px] h-[4px] rounded-full bg-stone-200 ring-1 ring-black/40" />
                  </div>
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="text-[13px] font-semibold text-white truncate">
                      {playerGroup.title}
                    </span>
                    {playerSource && (
                      <span className="text-[9.5px] font-mono uppercase px-1.5 py-0.5 rounded bg-white/10 text-stone-300 shrink-0">
                        {playerSource === 'CACHE' ? t('library.cache') : playerSource}
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-stone-400 truncate">
                    {playerGroup.artists.join(' / ') || t('common.unknownArtist')}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-3 flex-1 min-w-0">
                <button
                  type="button"
                  onClick={() => void togglePlayerPlayPause()}
                  aria-label={isPlaying ? t('library.pause') : t('library.play')}
                  className="size-8 rounded-full bg-gradient-to-b from-stone-100 to-stone-300 text-stone-950 grid place-items-center shrink-0 shadow-[0_2px_6px_rgba(0,0,0,0.45),inset_0_1px_0_#fff] hover:brightness-105 active:scale-95 transition-transform cursor-pointer"
                >
                  {isPlaying ? (
                    <Pause className="size-3.5" />
                  ) : (
                    <Play className="size-3.5 translate-x-[1px]" />
                  )}
                </button>

                <div className="flex items-center gap-2.5 flex-1 min-w-0">
                  <span className="text-[11px] font-mono text-stone-300 tabular-nums w-9 text-right shrink-0">
                    {formatMiniTime(displayedAudioTimeMs)}
                  </span>

                  <div
                    ref={progressBarRef}
                    role="slider"
                    tabIndex={0}
                    aria-label={t('library.previewProgress')}
                    aria-valuemin={0}
                    aria-valuemax={audioDurationMs}
                    aria-valuenow={displayedAudioTimeMs}
                    onPointerDown={(e) => {
                      e.preventDefault();
                      e.currentTarget.setPointerCapture(e.pointerId);
                      const nextMs = computeScrubMsFromClientX(e.clientX);
                      scrubTimeRef.current = nextMs;
                      setScrubTimeMs(nextMs);
                    }}
                    onPointerMove={(e) => {
                      if (scrubTimeRef.current === null) return;
                      const nextMs = computeScrubMsFromClientX(e.clientX);
                      scrubTimeRef.current = nextMs;
                      setScrubTimeMs(nextMs);
                    }}
                    onPointerUp={(e) => {
                      if (scrubTimeRef.current === null) return;
                      const finalMs = computeScrubMsFromClientX(e.clientX);
                      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                        e.currentTarget.releasePointerCapture(e.pointerId);
                      }
                      scrubTimeRef.current = null;
                      setScrubTimeMs(null);
                      seekAudioMs(finalMs);
                    }}
                    onPointerCancel={(e) => {
                      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                        e.currentTarget.releasePointerCapture(e.pointerId);
                      }
                      scrubTimeRef.current = null;
                      setScrubTimeMs(null);
                    }}
                    className="relative py-2.5 flex-1 flex items-center cursor-pointer touch-none select-none group/bar focus-visible:outline-none"
                  >
                    <div className="relative h-1.5 group-hover/bar:h-2 w-full rounded-full bg-[#0f0e0d] border border-[#3a3633] shadow-[inset_0_1px_2px_rgba(0,0,0,0.8)] transition-[height] duration-150">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-amber-600 to-amber-400"
                        style={{ width: `${progressPct}%` }}
                      />
                      <span
                        className={cn(
                          'pointer-events-none absolute top-1/2 -translate-y-1/2 -translate-x-1/2 size-3 rounded-full bg-gradient-to-b from-white to-stone-400 shadow-[0_1px_4px_rgba(0,0,0,0.65)] transition-transform duration-100',
                          scrubTimeMs !== null
                            ? 'scale-120 opacity-100'
                            : 'scale-90 opacity-90 group-hover/bar:scale-110',
                        )}
                        style={{ left: `${progressPct}%` }}
                      />
                    </div>
                  </div>

                  <span className="text-[11px] font-mono text-stone-400 tabular-nums w-9 shrink-0">
                    {formatMiniTime(audioDurationMs)}
                  </span>
                </div>
              </div>

              <div className="flex items-center justify-between sm:justify-end gap-2.5 shrink-0">
                <div className="flex items-center gap-1.5 pr-1 sm:border-r sm:border-white/10 sm:pr-2.5">
                  <button
                    type="button"
                    onClick={toggleMute}
                    aria-label={effectiveVolume === 0 ? t('library.unmute') : t('library.mute')}
                    className="size-7 rounded-lg inline-grid place-items-center text-stone-300 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                  >
                    {effectiveVolume === 0 ? (
                      <VolumeX className="size-4 text-stone-500" />
                    ) : effectiveVolume <= 0.5 ? (
                      <Volume1 className="size-4" />
                    ) : (
                      <Volume2 className="size-4" />
                    )}
                  </button>
                  <div
                    ref={volumeBarRef}
                    role="slider"
                    tabIndex={0}
                    aria-label={t('library.volume')}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={volumePct}
                    onPointerDown={(e) => {
                      e.preventDefault();
                      e.currentTarget.setPointerCapture(e.pointerId);
                      draggingVolumeRef.current = true;
                      setDraggingVolume(true);
                      applyVolumeLevel(computeVolumeFromClientX(e.clientX));
                    }}
                    onPointerMove={(e) => {
                      if (!draggingVolumeRef.current) return;
                      applyVolumeLevel(computeVolumeFromClientX(e.clientX));
                    }}
                    onPointerUp={(e) => {
                      if (!draggingVolumeRef.current) return;
                      applyVolumeLevel(computeVolumeFromClientX(e.clientX));
                      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                        e.currentTarget.releasePointerCapture(e.pointerId);
                      }
                      draggingVolumeRef.current = false;
                      setDraggingVolume(false);
                    }}
                    className="relative py-2 w-16 flex items-center cursor-pointer touch-none select-none group/vol"
                  >
                    <div className="relative h-1.5 w-full rounded-full bg-[#0f0e0d] border border-[#3a3633]">
                      <div
                        className="h-full rounded-full bg-stone-300"
                        style={{ width: `${volumePct}%` }}
                      />
                      <span
                        className={cn(
                          'pointer-events-none absolute top-1/2 -translate-y-1/2 -translate-x-1/2 size-3 rounded-full bg-white shadow-xs transition-opacity',
                          draggingVolume ? 'opacity-100' : 'opacity-0 group-hover/vol:opacity-100',
                        )}
                        style={{ left: `${volumePct}%` }}
                      />
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => openCommitModal([playerGroup.groupKey])}
                  className="h-7 px-2.5 rounded-lg inline-flex items-center gap-1 text-xs font-medium bg-white/12 hover:bg-white/20 text-stone-100 border border-white/15 transition-colors cursor-pointer"
                >
                  <ListPlus className="size-3.5" />
                  {t('dailyMix.addToPlaylistBtn')}
                </button>
                <button
                  type="button"
                  onClick={stopAudio}
                  aria-label={t('common.close')}
                  className="size-7 rounded-lg inline-grid place-items-center text-stone-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                >
                  <X className="size-4" />
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}

      {/* Add-to-Playlist Modal */}
      <Modal
        open={commitModalOpen}
        onClose={() => !committing && setCommitModalOpen(false)}
        title={t('dailyMix.commitModalTitle')}
        description={t('dailyMix.commitModalDesc', { count: commitGroupKeys.length })}
        size="lg"
      >
        <div className="space-y-4">
          {writableAccounts.length === 0 ? (
            <AlertBanner tone="warning" title={t('inbox.noWritableAccounts')} />
          ) : (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-medium text-slate-600 dark:text-zinc-300">
                    {t('inbox.targetAccountLabel')}
                  </label>
                  <Select
                    size="sm"
                    value={targetAccountId}
                    onChange={(e) => {
                      setTargetAccountId(e.target.value);
                      setMatchResult(null);
                    }}
                  >
                    {writableAccounts.map((acc) => (
                      <option key={acc.id} value={acc.id}>
                        {acc.displayName} ({getPlatformLabel(acc.platform, isEn)})
                      </option>
                    ))}
                  </Select>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-medium text-slate-600 dark:text-zinc-300">
                    {t('inbox.targetPlaylistLabel')}
                  </label>
                  {loadingTargetPlaylists ? (
                    <div className="h-9 px-3 rounded-lg border border-slate-200 dark:border-zinc-800 flex items-center text-xs text-slate-400">
                      <Loader2 className="size-3.5 animate-spin mr-1.5" />
                      {t('common.loading')}
                    </div>
                  ) : (
                    <Select
                      size="sm"
                      value={targetPlaylistId}
                      onChange={(e) => {
                        setTargetPlaylistId(e.target.value);
                        setMatchResult(null);
                      }}
                    >
                      {favoritePlaylists.length > 0 && (
                        <optgroup label={t('inbox.favoriteGroupLabel')}>
                          {favoritePlaylists.map((pl) => (
                            <option key={pl.id} value={pl.id}>
                              ★ {pl.name}
                              {typeof pl.trackCount === 'number' ? ` (${pl.trackCount})` : ''}
                            </option>
                          ))}
                        </optgroup>
                      )}
                      {otherPlaylists.length > 0 && (
                        <optgroup label={t('inbox.otherPlaylistsLabel')}>
                          {otherPlaylists.map((pl) => (
                            <option key={pl.id} value={pl.id}>
                              {pl.name}
                              {typeof pl.trackCount === 'number' ? ` (${pl.trackCount})` : ''}
                            </option>
                          ))}
                        </optgroup>
                      )}
                      <option value={CREATE_NEW_VALUE}>{t('inbox.createNewOption')}</option>
                    </Select>
                  )}
                </div>
              </div>

              {targetPlaylistId === CREATE_NEW_VALUE && (
                <Input
                  size="sm"
                  value={newPlaylistName}
                  onChange={(e) => setNewPlaylistName(e.target.value)}
                  placeholder={t('inbox.newPlaylistPlaceholder')}
                />
              )}

              <div className="flex justify-end pt-1">
                <Button
                  variant="secondary"
                  size="sm"
                  loading={matching}
                  disabled={!targetAccountId || loadingTargetPlaylists}
                  onClick={() => void handleRunMatch()}
                >
                  {!matching && <Sparkles className="size-3.5" />}
                  {matching ? t('inbox.matchingBtn') : t('inbox.startMatchBtn')}
                </Button>
              </div>

              {matchResult && (
                <div className="space-y-3 pt-2 border-t border-slate-100 dark:border-zinc-800">
                  <div className="text-xs font-medium text-slate-700 dark:text-zinc-300">
                    {t('inbox.matchSummary', {
                      matched: matchResult.summary.matched,
                      exists: matchResult.summary.alreadyExists,
                      review: matchResult.summary.needsReview,
                      notFound: matchResult.summary.notFound,
                    })}
                  </div>

                  <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 dark:divide-zinc-800 rounded-xl border border-slate-200/80 dark:border-zinc-800">
                    {matchResult.items.map((item: DailyMixMatchItemDto) => {
                      const chosenId = chosenTrackByGroup[item.groupKey] ?? '';
                      const isDirect =
                        item.input.sourcePlatform === matchResult.targetPlatform &&
                        item.selectedCandidate?.score === 1;
                      return (
                        <div key={item.groupKey} className="px-3.5 py-2.5 space-y-1.5 text-xs">
                          <div className="flex items-center justify-between gap-2">
                            <div className="min-w-0 flex items-center gap-1.5 flex-wrap">
                              <span className="font-medium text-slate-900 dark:text-zinc-100">
                                {item.input.title}
                              </span>
                              <span className="text-slate-500 dark:text-zinc-400">
                                {item.input.artists.join(' / ')}
                              </span>
                              {isDirect && (
                                <Pill tone="info">{t('dailyMix.directLinkTag')}</Pill>
                              )}
                            </div>
                            <Pill
                              tone={
                                item.status === 'MATCHED'
                                  ? 'success'
                                  : item.status === 'ALREADY_EXISTS'
                                    ? 'info'
                                    : item.status === 'NEEDS_REVIEW'
                                      ? 'warning'
                                      : 'error'
                              }
                            >
                              {item.status}
                            </Pill>
                          </div>

                          {item.candidates.length > 0 && item.status !== 'ALREADY_EXISTS' && (
                            <div className="flex items-center gap-2">
                              <Select
                                size="sm"
                                value={chosenId}
                                onChange={(e) =>
                                  setChosenTrackByGroup((prev) => ({
                                    ...prev,
                                    [item.groupKey]: e.target.value,
                                  }))
                                }
                              >
                                <option value="">{t('inbox.skipTrackOption')}</option>
                                {item.candidates.slice(0, 5).map((cand) => (
                                  <option key={cand.track.trackId} value={cand.track.trackId}>
                                    {cand.track.title} · {cand.track.artists.join(' / ')} (
                                    {Math.round(cand.score * 100)}%)
                                  </option>
                                ))}
                              </Select>
                              {item.selectedCandidate?.versionType && (
                                <VersionBadge version={item.selectedCandidate.versionType} />
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  <div className="flex justify-end gap-2 pt-1">
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={committing}
                      onClick={() => setCommitModalOpen(false)}
                    >
                      {t('common.cancel')}
                    </Button>
                    <Button
                      variant="primary"
                      size="sm"
                      loading={committing}
                      disabled={
                        committableTrackIds.length === 0 ||
                        (targetPlaylistId === CREATE_NEW_VALUE && !newPlaylistName.trim())
                      }
                      onClick={() => void handleConfirmCommit()}
                    >
                      {!committing && <Plus className="size-3.5" />}
                      {committing
                        ? t('inbox.committingBtn')
                        : t('inbox.confirmCommitBtn', { count: committableTrackIds.length })}
                    </Button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </Modal>
    </div>
  );
}
