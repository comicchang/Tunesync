import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  Calendar,
  Check,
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
  HiFiLedBars,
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

  const shelfRows = useMemo(() => {
    const rows: DailyMixGroupDto[][] = [];
    for (let i = 0; i < visibleGroups.length; i += 5) {
      rows.push(visibleGroups.slice(i, i + 5));
    }
    return rows;
  }, [visibleGroups]);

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

  return (
    <div className={cn('space-y-5', playerGroup && 'pb-24')}>
      {/* Tactile Hi-Fi Dual-Channel Receiver Deck */}
      <section className="ts-hifi-deck rounded-2xl p-4 sm:p-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          {/* Left: Matte-Charcoal Dual-Channel Signal Receiver + Editorial Title */}
          <div className="flex flex-col sm:flex-row sm:items-center gap-4 sm:gap-5 min-w-0 flex-1">
            <div
              className={cn(
                'relative w-full sm:w-[252px] rounded-[14px] shrink-0 select-none',
                'bg-gradient-to-br from-[#282624] to-[#171514] border border-[#3c3834]',
                'shadow-[inset_0_2px_6px_rgba(0,0,0,0.62),0_4px_12px_rgba(28,25,23,0.18)]',
                'px-3 py-2.5 flex flex-col justify-between gap-2',
              )}
            >
              {/* Top Instrument Rail */}
              <div className="flex items-center justify-between text-[9.5px] font-mono tracking-wider text-stone-400">
                <span className="uppercase">DUAL-CH FM</span>
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className={cn(
                      'size-1.5 rounded-full',
                      refreshingAll
                        ? 'bg-amber-400 animate-pulse shadow-[0_0_6px_rgba(251,191,36,0.9)]'
                        : hasFetchedToday
                          ? 'bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.85)]'
                          : 'bg-stone-500',
                    )}
                  />
                  <span
                    className={cn(
                      'font-semibold',
                      refreshingAll
                        ? 'text-amber-300'
                        : hasFetchedToday
                          ? 'text-emerald-300'
                          : 'text-stone-400',
                    )}
                  >
                    {refreshingAll
                      ? t('dailyMix.fetchingBtn')
                      : hasFetchedToday
                        ? t('recordRoom.tunerLive')
                        : t('recordRoom.tunerStandby')}
                  </span>
                </span>
              </div>

              {/* Channel Strips */}
              <div className="space-y-1.5">
                {view && view.sources.length > 0 ? (
                  view.sources.map((src) => {
                    const isRetrying = retryingAccId === src.accountId;
                    const ledClass =
                      isRetrying || refreshingAll
                        ? 'bg-amber-400 animate-pulse shadow-[0_0_6px_rgba(251,191,36,0.85)]'
                        : src.status === 'SUCCESS'
                          ? 'bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.85)]'
                          : src.status === 'FAILED'
                            ? 'bg-rose-400 shadow-[0_0_6px_rgba(251,113,133,0.85)]'
                            : 'bg-stone-500/80';

                    return (
                      <div
                        key={`${src.platform}:${src.accountId}`}
                        className="rounded-lg bg-[#141312]/90 border border-[#33302d] px-2.5 py-1.5 flex items-center justify-between gap-2"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span className={cn('size-1.5 rounded-full shrink-0', ledClass)} />
                          <span className="size-4 rounded bg-white/10 grid place-items-center shrink-0">
                            <PlatformLogo platform={src.platform} className="size-3" />
                          </span>
                          <span
                            className="text-[11.5px] font-medium text-stone-100 truncate"
                            title={src.accountName}
                          >
                            {src.accountName}
                          </span>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <span
                            className={cn(
                              'text-[10.5px] font-mono tabular-nums',
                              src.status === 'SUCCESS'
                                ? 'text-emerald-300'
                                : src.status === 'FAILED'
                                  ? 'text-rose-300'
                                  : 'text-stone-400',
                            )}
                          >
                            {src.status === 'SUCCESS'
                              ? t('dailyMix.statusSuccess', { count: src.trackCount })
                              : src.status === 'FAILED'
                                ? t('dailyMix.statusFailed')
                                : t('dailyMix.statusNotFetched')}
                          </span>
                          {isTodayView && (
                            <button
                              type="button"
                              disabled={refreshingAll || isRetrying}
                              onClick={() => void handleRefresh([src.accountId])}
                              title={t('dailyMix.retrySourceBtn')}
                              aria-label={t('dailyMix.retrySourceBtn')}
                              className={cn(
                                'size-5 rounded-md grid place-items-center transition-colors cursor-pointer disabled:opacity-40',
                                src.status === 'FAILED'
                                  ? 'bg-rose-500/20 text-rose-300 hover:bg-rose-500/35'
                                  : 'text-stone-400 hover:text-stone-100 hover:bg-white/10',
                              )}
                            >
                              <RefreshCw
                                className={cn('size-2.5', isRetrying && 'animate-spin')}
                              />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })
                ) : (
                  (['netease', 'qqmusic'] as DailyMixPlatform[]).map((plat) => (
                    <button
                      key={plat}
                      type="button"
                      onClick={() => setShowConfig(true)}
                      className="w-full rounded-lg bg-[#141312]/70 border border-dashed border-[#3a3633] hover:border-stone-500 px-2.5 py-1.5 flex items-center justify-between gap-2 text-left transition-colors cursor-pointer"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="size-1.5 rounded-full bg-stone-600 shrink-0" />
                        <span className="size-4 rounded bg-white/5 grid place-items-center shrink-0 opacity-70">
                          <PlatformLogo platform={plat} className="size-3" />
                        </span>
                        <span className="text-[11px] text-stone-400 truncate">
                          {getPlatformLabel(plat, isEn)}
                        </span>
                      </div>
                      <span className="text-[10px] font-mono text-stone-500 shrink-0">
                        {t('recordRoom.tunerUnconfiguredSlot')}
                      </span>
                    </button>
                  ))
                )}
              </div>

              {/* Bottom Analog FM Tuning Scale */}
              <div className="pt-1 border-t border-white/5 flex items-center justify-between gap-2">
                <div className="relative flex-1 h-3 flex items-center">
                  <div className="w-full flex items-center justify-between px-0.5 opacity-45">
                    {Array.from({ length: 13 }).map((_, idx) => (
                      <span
                        key={idx}
                        className={cn(
                          'w-[1px] bg-stone-400',
                          idx % 4 === 0 ? 'h-2' : 'h-1',
                        )}
                      />
                    ))}
                  </div>
                  <span
                    className={cn(
                      'absolute top-0 bottom-0 w-[2px] rounded-full transition-all duration-500',
                      view && view.comparable && view.summary.overlapCount > 0
                        ? 'left-[68%] bg-amber-400 shadow-[0_0_6px_rgba(251,191,36,0.9)]'
                        : hasFetchedToday
                          ? 'left-[48%] bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.85)]'
                          : 'left-[22%] bg-amber-500/60',
                    )}
                  />
                </div>
                <span className="text-[9.5px] font-mono tabular-nums text-amber-300/90 shrink-0">
                  {view && view.comparable && view.summary.overlapCount > 0
                    ? t('recordRoom.tunerResonance', { count: view.summary.overlapCount })
                    : 'FM STEREO'}
                </span>
              </div>
            </div>

            {/* Editorial Title & Metadata */}
            <div className="min-w-0 flex-1 space-y-2">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="ts-kraft-tag px-2 py-0.5 rounded text-[10.5px] font-mono font-semibold tracking-wide">
                  FM DAILY · {view?.dateKey ?? new Date().toISOString().slice(0, 10)}
                </span>
                {config?.enabled && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-white/85 dark:bg-zinc-900/80 border border-stone-200/90 dark:border-zinc-700 text-stone-700 dark:text-zinc-300">
                    <Clock className="size-3 text-stone-400" />
                    {t('recordRoom.tunerAutoTime', { time: config.scheduleTime })}
                  </span>
                )}
                {view && view.comparable && view.summary.overlapCount > 0 && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50/95 dark:bg-amber-950/60 border border-amber-300/80 dark:border-amber-700/60 text-amber-800 dark:text-amber-300">
                    <Flame className="size-3 text-amber-500" />
                    {t('recordRoom.tunerResonance', { count: view.summary.overlapCount })}
                  </span>
                )}
              </div>

              <h2 className="text-lg sm:text-[21px] font-bold tracking-tight text-stone-900 dark:text-zinc-100 leading-snug">
                {t('dailyMix.title')}
              </h2>

              <p className="text-xs text-stone-600 dark:text-zinc-400 leading-relaxed max-w-2xl">
                {t('dailyMix.subtitle')}
              </p>

              {failedSources.length > 0 && (
                <div className="space-y-0.5 pt-0.5">
                  {failedSources.map((src) => (
                    <p
                      key={`${src.platform}:${src.accountId}:err`}
                      className="text-[11px] text-rose-600 dark:text-rose-400 flex items-center gap-1.5 truncate"
                    >
                      <AlertTriangle className="size-3 shrink-0" />
                      <span className="truncate">
                        {src.accountName}: {src.lastError}
                      </span>
                    </p>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Right Hardware Controls: Strictly 2 equal-height (h-10) buttons */}
          <div className="flex flex-col lg:items-end gap-2.5 shrink-0">
            <div className="flex items-center gap-2.5 flex-wrap">
              <button
                type="button"
                onClick={() => setShowConfig((v) => !v)}
                aria-expanded={showConfig}
                className={cn(
                  'h-10 inline-flex items-center gap-2.5 pl-2.5 pr-3.5 rounded-xl border text-left transition-colors duration-150 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-stone-400/60 dark:focus-visible:ring-zinc-500/60',
                  showConfig
                    ? 'bg-[#e7e4de] dark:bg-zinc-800 border-stone-400/80 dark:border-zinc-600 text-stone-900 dark:text-zinc-100 shadow-[inset_0_1.5px_3px_rgba(28,25,23,0.12)] dark:shadow-[inset_0_1.5px_4px_rgba(0,0,0,0.45)]'
                    : 'bg-white/85 dark:bg-zinc-900/85 border-stone-300/80 dark:border-zinc-700 text-stone-800 dark:text-zinc-200 hover:bg-white dark:hover:bg-zinc-900 shadow-[inset_0_1px_0_rgba(255,255,255,0.85),0_1px_2px_rgba(28,25,23,0.05)] dark:shadow-none',
                )}
              >
                <span
                  className={cn(
                    'ts-metal-knob w-6 h-6 shrink-0 transition-transform duration-200 ease-out',
                    showConfig && 'rotate-45',
                  )}
                  aria-hidden="true"
                />
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold whitespace-nowrap">
                  {t('dailyMix.scheduleConfigToggle')}
                  {configuredCount > 0 && (
                    <span className="ts-kraft-tag px-1.5 py-0.5 rounded text-[10px] font-mono leading-none">
                      {configuredCount}
                    </span>
                  )}
                  <ChevronDown
                    className={cn(
                      'size-3.5 transition-transform duration-200',
                      showConfig && 'rotate-180',
                    )}
                  />
                </span>
              </button>

              <Button
                variant="primary"
                size="md"
                loading={refreshingAll}
                disabled={configuredCount === 0}
                onClick={() => void handleRefresh()}
                className="h-10 px-4 rounded-xl text-xs"
              >
                {!refreshingAll && <RefreshCw className="size-3.5" />}
                {refreshingAll
                  ? t('dailyMix.fetchingBtn')
                  : hasFetchedToday && isTodayView
                    ? t('dailyMix.refreshTodayBtn')
                    : t('dailyMix.fetchTodayBtn')}
              </Button>
            </div>

            <div className="flex items-center gap-2 text-[11px] text-stone-500 dark:text-zinc-400 font-mono tabular-nums flex-wrap">
              {hasFetchedToday && view ? (
                <>
                  <span>{t('recordRoom.trackCountUnit', { count: view.groups.length })}</span>
                  {latestFetchedAt ? (
                    <>
                      <span>·</span>
                      <span>
                        {t('dailyMix.fetchedAtLabel', {
                          time: formatShortTime(latestFetchedAt, locale),
                        })}
                      </span>
                    </>
                  ) : null}
                </>
              ) : (
                <span>{t('recordRoom.tunerChannelsReady', { count: configuredCount })}</span>
              )}
            </div>
          </div>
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
      {!view || view.configuredSourcesCount === 0 ? (
        <section className="rounded-2xl bg-[#fdfcf9] dark:bg-zinc-900/85 border border-[#e7e2d9] dark:border-zinc-800 px-6 py-12 text-center shadow-2xs">
          {/* Tactile Dual-Vinyl Standby Composition */}
          <div className="relative w-52 mx-auto">
            <div className="flex items-end justify-center gap-5 pb-2.5">
              <div className="relative w-[68px] h-[58px] -rotate-3 transition-transform duration-300 hover:-translate-y-1">
                <div className="ts-vinyl-disc absolute right-0 top-[3px] w-[52px] h-[52px] grid place-items-center">
                  <div className="w-[18px] h-[18px] rounded-full bg-gradient-to-br from-[#c84336] to-[#871f17] grid place-items-center shadow-[0_0_0_1.5px_#111]">
                    <span className="w-[3.5px] h-[3.5px] rounded-full bg-stone-200" />
                  </div>
                </div>
                <div className="ts-sleeve relative z-10 w-[56px] h-[56px] bg-gradient-to-br from-[#42201d] to-[#231211] grid place-items-center">
                  <PlatformLogo platform="netease" className="size-5 opacity-90" />
                </div>
              </div>
              <div className="relative w-[68px] h-[58px] rotate-3 transition-transform duration-300 hover:-translate-y-1">
                <div className="ts-vinyl-disc absolute right-0 top-[3px] w-[52px] h-[52px] grid place-items-center">
                  <div className="w-[18px] h-[18px] rounded-full bg-gradient-to-br from-[#238a52] to-[#114e2e] grid place-items-center shadow-[0_0_0_1.5px_#111]">
                    <span className="w-[3.5px] h-[3.5px] rounded-full bg-stone-200" />
                  </div>
                </div>
                <div className="ts-sleeve relative z-10 w-[56px] h-[56px] bg-gradient-to-br from-[#163726] to-[#0e2217] grid place-items-center">
                  <PlatformLogo platform="qqmusic" className="size-5 opacity-90" />
                </div>
              </div>
            </div>
            <div className="ts-wood-shelf !h-[8px]" />
          </div>

          <h3 className="text-[15px] font-semibold text-stone-900 dark:text-zinc-100 mt-5">
            {t('dailyMix.emptyNotConfiguredTitle')}
          </h3>
          <p className="text-xs text-stone-500 dark:text-zinc-400 max-w-md mx-auto mt-1.5 leading-relaxed">
            {t('dailyMix.emptyNotConfiguredDesc')}
          </p>
          <div className="mt-5">
            <Button
              variant="primary"
              size="sm"
              onClick={() => setShowConfig(true)}
              className="rounded-xl px-4"
            >
              {t('recordRoom.tunerConfigureChannels')}
            </Button>
          </div>
        </section>
      ) : view.groups.length === 0 ? (
        <section className="rounded-2xl bg-[#fdfcf9] dark:bg-zinc-900/85 border border-[#e7e2d9] dark:border-zinc-800 px-6 py-12 text-center shadow-2xs">
          {/* Tactile Dual-Vinyl Standby Composition */}
          <div className="relative w-52 mx-auto">
            <div className="flex items-end justify-center gap-5 pb-2.5">
              <div className="relative w-[68px] h-[58px] -rotate-2 transition-transform duration-300 hover:-translate-y-1">
                <div className="ts-vinyl-disc absolute right-0 top-[3px] w-[52px] h-[52px] grid place-items-center">
                  <div className="w-[18px] h-[18px] rounded-full bg-gradient-to-br from-[#c84336] to-[#871f17] grid place-items-center shadow-[0_0_0_1.5px_#111]">
                    <span className="w-[3.5px] h-[3.5px] rounded-full bg-stone-200" />
                  </div>
                </div>
                <div className="ts-sleeve relative z-10 w-[56px] h-[56px] bg-gradient-to-br from-[#42201d] to-[#231211] grid place-items-center">
                  <PlatformLogo platform="netease" className="size-5 opacity-95" />
                </div>
              </div>
              <div className="relative w-[68px] h-[58px] rotate-2 transition-transform duration-300 hover:-translate-y-1">
                <div className="ts-vinyl-disc absolute right-0 top-[3px] w-[52px] h-[52px] grid place-items-center">
                  <div className="w-[18px] h-[18px] rounded-full bg-gradient-to-br from-[#238a52] to-[#114e2e] grid place-items-center shadow-[0_0_0_1.5px_#111]">
                    <span className="w-[3.5px] h-[3.5px] rounded-full bg-stone-200" />
                  </div>
                </div>
                <div className="ts-sleeve relative z-10 w-[56px] h-[56px] bg-gradient-to-br from-[#163726] to-[#0e2217] grid place-items-center">
                  <PlatformLogo platform="qqmusic" className="size-5 opacity-95" />
                </div>
              </div>
            </div>
            <div className="ts-wood-shelf !h-[8px]" />
          </div>

          <h3 className="text-[15px] font-semibold text-stone-900 dark:text-zinc-100 mt-5">
            {t('dailyMix.emptyNotFetchedTitle')}
          </h3>
          <p className="text-xs text-stone-500 dark:text-zinc-400 max-w-md mx-auto mt-1.5 leading-relaxed">
            {t('dailyMix.emptyNotFetchedDesc')}
          </p>
          {isTodayView && (
            <div className="mt-5">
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
            </div>
          )}
        </section>
      ) : visibleGroups.length === 0 ? (
        <EmptyState
          compact
          illustration={<SearchEmptyEmblem className="size-12" />}
          title={t('dailyMix.emptyFilterTitle')}
        />
      ) : viewMode === 'grid' ? (
        /* Tactile Wooden Vinyl Shelf View */
        <section className="ts-wood-wall rounded-2xl px-4 sm:px-6 py-5 sm:py-6 space-y-7 animate-ts-page">
          {shelfRows.map((rowGroups, rowIdx) => (
            <div key={`mix-shelf-${rowIdx}`}>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-x-5 gap-y-6 px-1 sm:px-2">
                {rowGroups.map((grp) => {
                  const checked = selectedKeys.has(grp.groupKey);
                  const isActivePlayer = playerGroup?.groupKey === grp.groupKey;
                  const isTrackPlaying = isActivePlayer && isPlaying;
                  const isLoadingPreview = loadingPreviewKey === grp.groupKey;
                  const isExpanded = expandedKeys.has(grp.groupKey);
                  const showOverlap = view.comparable && grp.isOverlap;

                  return (
                    <div key={grp.groupKey} className="group flex flex-col min-w-0">
                      <VinylSleeveThumb
                        size="lg"
                        coverUrl={grp.coverUrl}
                        title={grp.title}
                        seed={`${grp.title}:${grp.artists[0] ?? ''}`}
                        isPlaying={isTrackPlaying}
                        className={cn(
                          checked
                            ? 'rounded-lg ring-2 ring-stone-900 dark:ring-zinc-100 ring-offset-2 ring-offset-[#f4f2ee] dark:ring-offset-[#151311]'
                            : showOverlap &&
                                'rounded-lg ring-2 ring-amber-500/70 ring-offset-2 ring-offset-[#f4f2ee] dark:ring-offset-[#151311]',
                        )}
                        overlay={
                          <div className="absolute inset-0 z-10 flex flex-col justify-between p-2 bg-gradient-to-t from-black/75 via-black/10 to-black/35">
                            {/* Top Strip: Select + Overlap/Rank + Duration */}
                            <div className="flex items-start justify-between gap-1">
                              <div className="flex items-center gap-1 flex-wrap">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    toggleSelectGroup(grp.groupKey);
                                  }}
                                  aria-label={t('dailyMix.selectAllVisibleBtn', { count: 1 })}
                                  className={cn(
                                    'h-5 rounded-md flex items-center justify-center backdrop-blur-xs overflow-hidden transition-[width,margin,opacity] duration-150 cursor-pointer shrink-0',
                                    checked
                                      ? 'w-5 bg-stone-900 text-white dark:bg-zinc-100 dark:text-zinc-900 opacity-100'
                                      : selectedKeys.size > 0
                                        ? 'w-5 bg-black/60 text-white/90 opacity-100 hover:bg-stone-900'
                                        : 'w-0 -mr-1 opacity-0 bg-black/55 text-white/90 group-hover:w-5 group-hover:mr-0 group-hover:opacity-100 hover:bg-stone-900',
                                  )}
                                >
                                  <Check
                                    className={cn('size-3 shrink-0', !checked && 'opacity-45')}
                                  />
                                </button>
                                {showOverlap ? (
                                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/95 text-stone-950 text-[10px] font-semibold shadow-xs leading-none">
                                    <Flame className="size-2.5" />
                                    {grp.platformCount > 2
                                      ? t('dailyMix.overlapCountBadge', { count: grp.platformCount })
                                      : t('dailyMix.overlapBadge')}
                                  </span>
                                ) : (
                                  <span className="px-1.5 py-0.5 rounded bg-black/55 text-white/90 text-[10px] font-mono backdrop-blur-xs leading-none">
                                    #{grp.bestRank}
                                  </span>
                                )}
                              </div>

                              {grp.durationMs && (
                                <span className="px-1.5 py-0.5 rounded bg-black/55 text-white/90 text-[10px] font-mono backdrop-blur-xs leading-none shrink-0">
                                  {formatDuration(grp.durationMs)}
                                </span>
                              )}
                            </div>

                            {/* Bottom Strip: Play/Pause Hardware Button */}
                            <div className="flex items-end justify-end">
                              <button
                                type="button"
                                onClick={() => void handlePlayGroup(grp)}
                                aria-label={isTrackPlaying ? t('library.pause') : t('library.play')}
                                className={cn(
                                  'size-8 rounded-full shadow-md backdrop-blur-xs grid place-items-center transition-all duration-150 cursor-pointer',
                                  isTrackPlaying
                                    ? 'bg-amber-500 text-stone-950 opacity-100 scale-100'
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

                      {/* Record Spine Metadata */}
                      <div className="pt-2.5 pr-4 flex flex-col gap-1.5 flex-1 min-w-0">
                        <div className="min-w-0">
                          <h3
                            className="text-[13px] font-semibold text-stone-900 dark:text-zinc-100 truncate leading-snug"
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

                        <div className="mt-auto pt-1.5 flex items-center justify-between gap-1.5">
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
                          <div className="pt-2 mt-1 border-t border-dashed border-stone-300/70 dark:border-zinc-700/70 space-y-1.5 text-[11px]">
                            {grp.occurrences.map((occ) => {
                              const href = getPlatformTrackUrl(
                                occ.platform,
                                occ.track.trackId,
                                occ.track.externalUrl,
                              );
                              return (
                                <div
                                  key={`${occ.platform}:${occ.track.trackId}:detail`}
                                  className="rounded-lg bg-[#fdfcf9] dark:bg-zinc-900/90 border border-[#e5e0d6] dark:border-zinc-800 px-2 py-1.5 space-y-0.5"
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
              <div className="ts-wood-shelf mt-3.5" />
            </div>
          ))}
        </section>
      ) : (
        /* Archival Liner-Notes Tracklist View */
        <div className="rounded-2xl bg-[#fdfcf9] dark:bg-zinc-900/85 border border-[#e5e0d6] dark:border-zinc-800 divide-y divide-dashed divide-[#e7e2d8] dark:divide-zinc-800 overflow-hidden shadow-2xs">
          {visibleGroups.map((grp) => {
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
                  showOverlap && 'bg-amber-50/40 dark:bg-amber-950/15',
                  checked && 'bg-stone-100/80 dark:bg-zinc-800/55',
                )}
              >
                <div className="px-4 py-2.5 flex items-center gap-3 hover:bg-stone-50/80 dark:hover:bg-zinc-800/40">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleSelectGroup(grp.groupKey)}
                    className="size-4 rounded accent-stone-900 dark:accent-zinc-100 cursor-pointer shrink-0"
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
                        <span className="ts-kraft-tag inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10.5px] font-semibold">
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

                  <div className="hidden md:flex items-center gap-2 shrink-0">
                    {renderRankBadges(grp)}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {renderSavedPlatformsStack(grp.savedPlatforms)}
                    {grp.durationMs && (
                      <span className="text-xs font-mono text-stone-400 dark:text-zinc-500 tabular-nums hidden sm:inline">
                        {formatDuration(grp.durationMs)}
                      </span>
                    )}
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
            setAudioTimeMs(Math.round(audio.currentTime * 1000));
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
                    'ts-vinyl-disc w-11 h-11 shrink-0 grid place-items-center border border-white/10',
                    isPlaying && 'animate-ts-vinyl-spin',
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
                        className="absolute inset-0 w-full h-full object-cover"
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
                <div className="hidden md:flex items-center">
                  <HiFiLedBars active={isPlaying} />
                </div>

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
