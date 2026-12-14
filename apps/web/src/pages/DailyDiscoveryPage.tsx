import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Ban,
  BookmarkCheck,
  BookmarkPlus,
  Calendar,
  Check,
  ChevronDown,
  Clock,
  Disc3,
  EyeOff,
  Loader2,
  MoreHorizontal,
  Pause,
  Pin,
  Play,
  Plus,
  Radio,
  RefreshCw,
  Save,
  Search,
  Settings2,
  Sparkles,
  Star,
  Trash2,
  Users,
  Wand2,
  X,
} from 'lucide-react';
import type {
  AiSettings,
  DailyDiscoveryArtistAffinityDto,
  DailyDiscoveryConfigDto,
  DailyDiscoveryObscurityLevel,
  DailyDiscoveryRunDto,
  DailyDiscoveryTargetMode,
  DailyDiscoveryTrackDto,
  Platform,
  PlatformAccountDto,
  PlaylistSummary,
  ReleaseRadarTrackDto,
  SyncRuleDto,
} from '@tunesync/shared';
import { api } from '../api';
import { AiCuratorTab } from '../components/AiCuratorTab';
import { DailyMixPanel } from '../components/DailyMixPanel';
import { ReleaseRadarTab } from '../components/ReleaseRadarTab';
import {
  ArtistVinylEmblem,
  DiscoveryCompassEmblem,
  SearchEmptyEmblem,
} from '../components/EmptyIllustrations';
import { PlatformBadge, formatDuration, getPlatformLabel } from '../components/Badges';
import { PlatformLogo } from '../components/PlatformLogos';
import { TurntablePlatter, VinylSleeveThumb } from '../components/TactileRecordPrimitives';
import {
  Button,
  Card,
  CardBody,
  CardHeader,
  EmptyState,
  Input,
  Modal,
  Pill,
  SegmentedControl,
  Select,
  TimePicker,
  cn,
} from '../components/ui';
import { useI18n, type TranslationKey } from '../lib/i18n';

export type DailyDiscoverySubTab = 'today' | 'radar' | 'curator' | 'settings';

interface DailyDiscoveryPageProps {
  accounts: PlatformAccountDto[];
  rules: SyncRuleDto[];
  onNotify: (msg: string, isError?: boolean) => void;
  initialTab?: DailyDiscoverySubTab;
  initialTodayView?: 'ai' | 'official';
  initialTabNonce?: number;
}

const FOCUS_TAG_OPTIONS: Array<{ value: string; labelKey: TranslationKey }> = [
  { value: 'mandopop', labelKey: 'dailyDiscovery.focusMandopop' },
  { value: 'cantopop', labelKey: 'dailyDiscovery.focusCantopop' },
  { value: 'western', labelKey: 'dailyDiscovery.focusWestern' },
  { value: 'japanese_acg', labelKey: 'dailyDiscovery.focusJapaneseAcg' },
  { value: 'korean', labelKey: 'dailyDiscovery.focusKorean' },
  { value: 'indie_niche', labelKey: 'dailyDiscovery.focusIndieNiche' },
  { value: 'rock_electronic', labelKey: 'dailyDiscovery.focusRockElectronic' },
  { value: 'instrumental_ost', labelKey: 'dailyDiscovery.focusInstrumentalOst' },
];

const OBSCURITY_OPTIONS: Array<{
  value: DailyDiscoveryObscurityLevel;
  labelKey: TranslationKey;
}> = [
  { value: 'hits', labelKey: 'dailyDiscovery.obscurityHits' },
  { value: 'balanced', labelKey: 'dailyDiscovery.obscurityBalanced' },
  { value: 'deep_cuts', labelKey: 'dailyDiscovery.obscurityDeepCuts' },
];

function formatRunDateTime(ts: number): string {
  return new Date(ts).toLocaleString(undefined, {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

type DiscoveryTab = DailyDiscoverySubTab;

function isWritableMusicAccount(acc: PlatformAccountDto): boolean {
  if (acc.platform === 'bilibili' || acc.platform === 'youtube') return false;
  if (acc.authMode === 'public_only') return false;
  return true;
}

const PROTECTED_FAVORITE_IDS = new Set([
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

const PROTECTED_FAVORITE_NAME_RE =
  /^(\u6211\u559c\u6b22|\u6211\u559c\u6b22\u7684\u97f3\u4e50|\u6211\u559c\u6b22\u7684\u6b4c|\u7ea2\u5fc3\u6b4c\u5355|\u559c\u7231\u6b4c\u66f2|\u8d44\u6599\u5e93\u6b4c\u66f2|\u9ed8\u8ba4\u6536\u85cf\u5939|liked\s*(songs?|tracks?|music|videos?)|favou?rite\s*(songs?|tracks?)|favou?rites?|my\s*favou?rites?|library\s*songs?)$/i;

function isEligibleEmptyTargetPlaylist(pl: PlaylistSummary): boolean {
  if (pl.editable === false) return false;
  if (pl.trackCount !== 0) return false;
  const pid = pl.id.trim().toLowerCase();
  if (PROTECTED_FAVORITE_IDS.has(pid)) return false;
  const name = pl.name.trim();
  if (PROTECTED_FAVORITE_NAME_RE.test(name)) return false;
  if (/\u559c\u6b22\u7684\u97f3\u4e50$/.test(name)) return false;
  return true;
}

function getPlatformExternalUrl(platform: Platform, trackId: string, url?: string): string | null {
  if (url) return url;
  if (platform === 'qqmusic') return `https://y.qq.com/n/ryqq/songDetail/${trackId}`;
  if (platform === 'spotify') return `https://open.spotify.com/track/${trackId}`;
  if (platform === 'deezer') return `https://www.deezer.com/track/${trackId}`;
  if (platform === 'netease') return `https://music.163.com/#/song?id=${trackId}`;
  if (platform === 'tidal') return `https://tidal.com/browse/track/${trackId}`;
  if (platform === 'youtube_music') return `https://music.youtube.com/watch?v=${trackId}`;
  return null;
}

export function DailyDiscoveryPage({
  accounts,
  rules,
  onNotify,
  initialTab,
  initialTodayView,
  initialTabNonce,
}: DailyDiscoveryPageProps) {
  const { t, isEn } = useI18n();
  const [subTab, setSubTab] = useState<DiscoveryTab>(() => initialTab ?? 'today');
  const [todayView, setTodayView] = useState<'ai' | 'official'>(() => initialTodayView ?? 'ai');
  const [prefsSubView, setPrefsSubView] = useState<'strategy' | 'artists'>('strategy');

  useEffect(() => {
    if (initialTab) {
      setSubTab(initialTab);
      if (initialTab === 'settings') {
        setPrefsSubView('strategy');
      }
    }
    if (initialTodayView) {
      setTodayView(initialTodayView);
    }
  }, [initialTab, initialTodayView, initialTabNonce]);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [manualTrackCount, setManualTrackCount] = useState<number>(25);

  const [config, setConfig] = useState<(DailyDiscoveryConfigDto & { nextRunAt: number | null }) | null>(null);
  const [runs, setRuns] = useState<DailyDiscoveryRunDto[]>([]);
  const [selectedRun, setSelectedRun] = useState<DailyDiscoveryRunDto | null>(null);
  const [loadingRunId, setLoadingRunId] = useState<string | null>(null);
  const [artists, setArtists] = useState<DailyDiscoveryArtistAffinityDto[]>([]);
  const [totalLibraryTracks, setTotalLibraryTracks] = useState(0);
  const [aiSettings, setAiSettings] = useState<AiSettings | null>(null);

  // History search
  const [searchInput, setSearchInput] = useState('');
  const [matchedTracks, setMatchedTracks] = useState<DailyDiscoveryTrackDto[] | null>(null);
  const [searchingHistory, setSearchingHistory] = useState(false);

  // Audio preview player
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playingTrackId, setPlayingTrackId] = useState<string | null>(null);
  const [previewProgress, setPreviewProgress] = useState(0);

  // Save-to-playlist modal state
  const [saveTargetTrack, setSaveTargetTrack] = useState<DailyDiscoveryTrackDto | null>(null);
  const [saveAccountId, setSaveAccountId] = useState('');
  const [savePlaylists, setSavePlaylists] = useState<PlaylistSummary[]>([]);
  const [savePlaylistId, setSavePlaylistId] = useState('');
  const [loadingSavePlaylists, setLoadingSavePlaylists] = useState(false);
  const [savingTrack, setSavingTrack] = useState(false);
  const [syncingSavedStatus, setSyncingSavedStatus] = useState(false);

  // Blacklist manual add & quick focus prompt draft
  const [manualBlockArtist, setManualBlockArtist] = useState('');
  const [focusPromptDraft, setFocusPromptDraft] = useState('');
  const [savingPrefs, setSavingPrefs] = useState(false);

  // Settings form state
  const [savingConfig, setSavingConfig] = useState(false);
  const [quickCreateAccountId, setQuickCreateAccountId] = useState('');
  const [quickCreateName, setQuickCreateName] = useState('');
  const [quickCreateMode, setQuickCreateMode] = useState<DailyDiscoveryTargetMode>('replace');
  const [creatingTarget, setCreatingTarget] = useState(false);

  const [bindAccountId, setBindAccountId] = useState('');
  const [bindPlaylists, setBindPlaylists] = useState<PlaylistSummary[]>([]);
  const [bindPlaylistId, setBindPlaylistId] = useState('');
  const [bindMode, setBindMode] = useState<'replace' | 'append'>('replace');
  const [loadingBindPlaylists, setLoadingBindPlaylists] = useState(false);
  const [bindingTarget, setBindingTarget] = useState(false);
  const [savedFilter, setSavedFilter] = useState<'all' | 'saved' | 'unsaved'>('all');
  const [showTuningDrawer, setShowTuningDrawer] = useState(false);
  const [showHistorySearch, setShowHistorySearch] = useState(false);
  const [openTrackMenuId, setOpenTrackMenuId] = useState<string | null>(null);
  const [radarPreviewTracks, setRadarPreviewTracks] = useState<ReleaseRadarTrackDto[]>([]);
  const [radarTotalCount, setRadarTotalCount] = useState(0);

  useEffect(() => {
    if (!openTrackMenuId) return;
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('[data-track-menu]')) return;
      setOpenTrackMenuId(null);
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenTrackMenuId(null);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [openTrackMenuId]);

  useEffect(() => {
    setSavedFilter('all');
  }, [selectedRun?.id]);

  const writableAccounts = useMemo(
    () => accounts.filter(isWritableMusicAccount),
    [accounts],
  );

  useEffect(() => {
    if (writableAccounts.length > 0) {
      if (!quickCreateAccountId) setQuickCreateAccountId(writableAccounts[0]!.id);
      if (!bindAccountId) setBindAccountId(writableAccounts[0]!.id);
      if (!saveAccountId) setSaveAccountId(writableAccounts[0]!.id);
    }
  }, [writableAccounts, quickCreateAccountId, bindAccountId, saveAccountId]);

  const stopPreview = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.src = '';
    }
    setPlayingTrackId(null);
    setPreviewProgress(0);
  }, []);

  useEffect(() => () => stopPreview(), [stopPreview]);

  const togglePreview = useCallback(
    (track: DailyDiscoveryTrackDto, startRatio?: number) => {
      if (!track.previewUrl) return;
      if (playingTrackId === track.id && startRatio === undefined) {
        stopPreview();
        return;
      }
      if (!audioRef.current) {
        audioRef.current = new Audio();
        audioRef.current.onended = () => {
          setPlayingTrackId(null);
          setPreviewProgress(0);
        };
        audioRef.current.ontimeupdate = () => {
          const el = audioRef.current;
          if (!el || !Number.isFinite(el.duration) || el.duration <= 0) return;
          setPreviewProgress(Math.max(0, Math.min(1, el.currentTime / el.duration)));
        };
      }
      const audio = audioRef.current;
      if (playingTrackId === track.id && startRatio !== undefined && Number.isFinite(audio.duration) && audio.duration > 0) {
        audio.currentTime = Math.max(0, Math.min(audio.duration - 0.1, startRatio * audio.duration));
        setPreviewProgress(startRatio);
        if (audio.paused) void audio.play().catch(() => {});
        return;
      }
      audio.src = track.previewUrl;
      setPreviewProgress(startRatio ?? 0);
      if (startRatio !== undefined && startRatio > 0) {
        audio.onloadedmetadata = () => {
          if (Number.isFinite(audio.duration) && audio.duration > 0) {
            audio.currentTime = Math.max(0, Math.min(audio.duration - 0.1, startRatio * audio.duration));
          }
          audio.onloadedmetadata = null;
        };
      } else {
        audio.onloadedmetadata = null;
      }
      void audio.play().catch(() => {
        setPlayingTrackId(null);
        setPreviewProgress(0);
      });
      setPlayingTrackId(track.id);
    },
    [playingTrackId, stopPreview],
  );

  const nudgePreviewByDeg = useCallback((deltaDeg: number) => {
    const audio = audioRef.current;
    if (!audio || !Number.isFinite(audio.duration) || audio.duration <= 0) return;
    const nextSec = Math.max(0, Math.min(audio.duration - 0.1, audio.currentTime + (deltaDeg / 360) * 2.4));
    audio.currentTime = nextSec;
    setPreviewProgress(nextSec / audio.duration);
  }, []);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [cfgRes, histRes, artRes, aiRes, radarRes] = await Promise.all([
        api.getDailyDiscoveryConfig(),
        api.getDailyDiscoveryHistory({ limit: 45 }),
        api.getDailyDiscoveryArtists(80),
        api.getAiSettings().catch(() => null),
        api.getReleaseRadarLatest(1).catch(() => null),
      ]);
      setConfig(cfgRes);
      setFocusPromptDraft(cfgRes.focusPrompt ?? '');
      setManualTrackCount((prev) => (prev === 25 && cfgRes.trackCount ? cfgRes.trackCount : prev));
      if (aiRes) setAiSettings(aiRes);
      if (radarRes?.latest?.tracks) {
        setRadarPreviewTracks(radarRes.latest.tracks.slice(0, 4));
        setRadarTotalCount(radarRes.latest.tracks.length);
      } else {
        setRadarPreviewTracks([]);
        setRadarTotalCount(0);
      }
      setRuns(histRes.runs);
      setSelectedRun((prev) => {
        if (prev) {
          const match = histRes.runs.find((r) => r.id === prev.id);
          if (match?.tracks) return match;
        }
        return histRes.runs[0] ?? null;
      });
      setArtists(artRes.artists);
      setTotalLibraryTracks(artRes.totalLibraryTracks);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  // Load playlists when selecting an account in Save Modal
  useEffect(() => {
    if (!saveTargetTrack || !saveAccountId) return;
    let cancelled = false;
    setLoadingSavePlaylists(true);
    api
      .getPlaylists(saveAccountId)
      .then((list) => {
        if (cancelled) return;
        setSavePlaylists(list);
        setSavePlaylistId(list[0]?.id ?? '');
      })
      .catch(() => {
        if (!cancelled) {
          setSavePlaylists([]);
          setSavePlaylistId('');
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingSavePlaylists(false);
      });
    return () => {
      cancelled = true;
    };
  }, [saveTargetTrack, saveAccountId]);

  // Load eligible empty custom playlists when selecting an account in Bind Existing Target
  useEffect(() => {
    if (subTab !== 'settings' || !bindAccountId) return;
    let cancelled = false;
    setLoadingBindPlaylists(true);
    api
      .getPlaylists(bindAccountId)
      .then((list) => {
        if (cancelled) return;
        const eligible = list.filter(isEligibleEmptyTargetPlaylist);
        setBindPlaylists(eligible);
        setBindPlaylistId(eligible[0]?.id ?? '');
      })
      .catch(() => {
        if (!cancelled) {
          setBindPlaylists([]);
          setBindPlaylistId('');
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingBindPlaylists(false);
      });
    return () => {
      cancelled = true;
    };
  }, [subTab, bindAccountId]);

  const handleSelectRun = async (runId: string) => {
    const existing = runs.find((r) => r.id === runId);
    if (existing?.tracks) {
      setSelectedRun(existing);
      return;
    }
    setLoadingRunId(runId);
    try {
      const full = await api.getDailyDiscoveryRun(runId);
      setSelectedRun(full);
      setRuns((prev) => prev.map((r) => (r.id === runId ? full : r)));
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setLoadingRunId(null);
    }
  };

  const handleDeleteRun = async (run: DailyDiscoveryRunDto) => {
    const label = `${run.runDate} ${new Date(run.createdAt).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}`;
    if (!window.confirm(t('dailyDiscovery.deleteRunConfirm', { date: label }))) return;
    try {
      await api.deleteDailyDiscoveryRun(run.id);
      const nextRuns = runs.filter((r) => r.id !== run.id);
      setRuns(nextRuns);
      if (selectedRun?.id === run.id) {
        const fallback = nextRuns[0] ?? null;
        if (fallback && !fallback.tracks) {
          void handleSelectRun(fallback.id);
        } else {
          setSelectedRun(fallback);
        }
      }
      if (matchedTracks) {
        setMatchedTracks((prev) => (prev ? prev.filter((tr) => tr.runId !== run.id) : null));
      }
      onNotify(t('dailyDiscovery.deleteRunSuccess'));
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    }
  };

  const handleSearchHistory = async (q: string) => {
    const trimmed = q.trim();
    if (!trimmed) {
      setMatchedTracks(null);
      return;
    }
    setSearchingHistory(true);
    try {
      const res = await api.getDailyDiscoveryHistory({ search: trimmed, limit: 45 });
      setMatchedTracks(res.matchedTracks ?? []);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setSearchingHistory(false);
    }
  };

  const handleGenerate = async (pushToTargets: boolean) => {
    setGenerating(true);
    try {
      const newRun = await api.generateDailyDiscovery({
        pushToTargets,
        trackCount: manualTrackCount,
      });
      setRuns((prev) => [newRun, ...prev.filter((r) => r.id !== newRun.id)]);
      setSelectedRun(newRun);
      setMatchedTracks(null);
      setSearchInput('');
      setSubTab('today');
      const refreshedCfg = await api.getDailyDiscoveryConfig();
      setConfig(refreshedCfg);
      onNotify(
        t('dailyDiscovery.generatedSuccess', { summary: newRun.summary }),
        newRun.status === 'FAILED',
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setGenerating(false);
    }
  };

  const handlePinArtist = async (artistName: string, active: boolean) => {
    try {
      const res = await api.toggleDailyDiscoveryPinArtist(artistName, active);
      setConfig((prev) => (prev ? { ...res.config, nextRunAt: prev.nextRunAt } : null));
      const artRes = await api.getDailyDiscoveryArtists(80);
      setArtists(artRes.artists);
      onNotify(
        active
          ? t('dailyDiscovery.artistPinnedMsg', { artist: artistName })
          : t('dailyDiscovery.artistUnpinnedMsg', { artist: artistName }),
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    }
  };

  const handleBlockArtist = async (artistName: string, active: boolean) => {
    try {
      const res = await api.toggleDailyDiscoveryBlockArtist(artistName, active);
      setConfig((prev) => (prev ? { ...res.config, nextRunAt: prev.nextRunAt } : null));
      const artRes = await api.getDailyDiscoveryArtists(80);
      setArtists(artRes.artists);
      onNotify(
        active
          ? t('dailyDiscovery.artistBlockedMsg', { artist: artistName })
          : t('dailyDiscovery.artistUnblockedMsg', { artist: artistName }),
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    }
  };

  const handleDislikeTrack = async (track: DailyDiscoveryTrackDto) => {
    try {
      const res = await api.blockDailyDiscoveryTrack(track.title, track.artists[0] ?? '');
      setConfig((prev) => (prev ? { ...res.config, nextRunAt: prev.nextRunAt } : null));
      onNotify(t('dailyDiscovery.trackBlockedMsg', { title: track.title }));
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    }
  };

  const handleUnblockTrack = async (key: string) => {
    try {
      const res = await api.unblockDailyDiscoveryTrack(key);
      setConfig((prev) => (prev ? { ...res.config, nextRunAt: prev.nextRunAt } : null));
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    }
  };

  const handleSyncSavedStatus = async () => {
    if (!selectedRun || syncingSavedStatus) return;
    setSyncingSavedStatus(true);
    try {
      const res = await api.syncDailyDiscoverySavedStatus(selectedRun.id);
      if (res.run) {
        setSelectedRun(res.run);
        setRuns((prev) => prev.map((r) => (r.id === res.run!.id ? res.run! : r)));
      }
      if (res.newlySavedCount > 0 || res.removedCount > 0) {
        onNotify(
          t('dailyDiscovery.syncSavedUpdated', {
            added: res.newlySavedCount,
            total: res.totalSavedCount,
          }),
        );
      } else {
        onNotify(
          t('dailyDiscovery.syncSavedUpToDate', {
            total: res.totalSavedCount,
          }),
        );
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setSyncingSavedStatus(false);
    }
  };

  const handleConfirmSaveTrack = async () => {
    if (!saveTargetTrack || !saveAccountId || !savePlaylistId) return;
    setSavingTrack(true);
    try {
      const pl = savePlaylists.find((p) => p.id === savePlaylistId);
      const res = await api.saveDailyDiscoveryTrack(saveTargetTrack.id, {
        accountId: saveAccountId,
        playlistId: savePlaylistId,
        playlistName: pl?.name || savePlaylistId,
      });
      const patchTrack = (list: DailyDiscoveryTrackDto[]) =>
        list.map((tr) => (tr.id === res.track.id ? res.track : tr));
      setSelectedRun((prev) =>
        prev && prev.tracks ? { ...prev, tracks: patchTrack(prev.tracks) } : prev,
      );
      setMatchedTracks((prev) => (prev ? patchTrack(prev) : null));
      onNotify(
        t('dailyDiscovery.savedSuccess', {
          title: saveTargetTrack.title,
          playlist: pl?.name || savePlaylistId,
        }),
      );
      setSaveTargetTrack(null);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setSavingTrack(false);
    }
  };

  const patchTastePrefs = async (
    patch: Partial<
      Pick<
        DailyDiscoveryConfigDto,
        | 'focusTags'
        | 'focusPrompt'
        | 'obscurityLevel'
        | 'weeklyRotation'
        | 'rotationThemes'
        | 'sourceRuleIds'
      >
    >,
  ) => {
    if (!config) return;
    const prev = config;
    setConfig({ ...config, ...patch });
    setSavingPrefs(true);
    try {
      const updated = await api.updateDailyDiscoveryConfig(patch);
      setConfig(updated);
      setFocusPromptDraft(updated.focusPrompt ?? '');
      if (patch.focusTags !== undefined || patch.sourceRuleIds !== undefined) {
        const artRes = await api.getDailyDiscoveryArtists(80);
        setArtists(artRes.artists);
      }
    } catch (err) {
      setConfig(prev);
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setSavingPrefs(false);
    }
  };

  const handleSaveConfig = async () => {
    if (!config) return;
    setSavingConfig(true);
    try {
      const updated = await api.updateDailyDiscoveryConfig({
        enabled: config.enabled,
        scheduleTime: config.scheduleTime,
        trackCount: config.trackCount,
        maxPerArtist: config.maxPerArtist,
        cooldownDays: config.cooldownDays,
        exploreRatio: config.exploreRatio,
        minArtistTracks: config.minArtistTracks,
        useAiExplore: config.useAiExplore,
        preferStudioOnly: config.preferStudioOnly,
        focusTags: config.focusTags,
        focusPrompt: focusPromptDraft.trim(),
        obscurityLevel: config.obscurityLevel,
        weeklyRotation: config.weeklyRotation,
        sourceRuleIds: config.sourceRuleIds,
        targets: config.targets,
      });
      setConfig(updated);
      setFocusPromptDraft(updated.focusPrompt ?? '');
      setManualTrackCount(updated.trackCount);
      const artRes = await api.getDailyDiscoveryArtists(80);
      setArtists(artRes.artists);
      onNotify(t('dailyDiscovery.configSaved'));
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setSavingConfig(false);
    }
  };

  const handleQuickCreateTarget = async () => {
    if (!quickCreateAccountId) return;
    setCreatingTarget(true);
    try {
      const res = await api.createDailyDiscoveryTargetPlaylist({
        accountId: quickCreateAccountId,
        name: quickCreateName.trim() || undefined,
        mode: quickCreateMode,
      });
      setConfig((prev) => (prev ? { ...res.config, nextRunAt: prev.nextRunAt } : null));
      setQuickCreateName('');
      onNotify(t('dailyDiscovery.targetCreated', { name: res.target.playlistName }));
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setCreatingTarget(false);
    }
  };

  const handleAddExistingTarget = async () => {
    if (!config || !bindAccountId || !bindPlaylistId) return;
    const pl = bindPlaylists.find((p) => p.id === bindPlaylistId);
    if (!pl) return;
    setBindingTarget(true);
    try {
      const res = await api.bindEmptyDailyDiscoveryTarget({
        accountId: bindAccountId,
        playlistId: pl.id,
        playlistName: pl.name,
        mode: bindMode,
      });
      setConfig((prev) => (prev ? { ...res.config, nextRunAt: prev.nextRunAt } : null));
      onNotify(t('dailyDiscovery.targetBound', { name: res.target.playlistName }));
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBindingTarget(false);
    }
  };

  const handleRemoveTarget = async (accountId: string, playlistId: string) => {
    if (!config) return;
    try {
      const updated = await api.updateDailyDiscoveryConfig({
        targets: config.targets.filter(
          (tg) => !(tg.accountId === accountId && tg.playlistId === playlistId),
        ),
      });
      setConfig(updated);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    }
  };

  const renderSourceBadge = (kind: DailyDiscoveryTrackDto['sourceKind']) => {
    // Only mark non-default exploration / AI tracks with a subtle archival kraft tag
    if (kind === 'FAVORITE_ARTIST') {
      return null;
    }
    if (kind === 'AI_EXPLORE') {
      return (
        <span className="ts-kraft-tag px-1.5 py-0.5 rounded text-[10px] font-medium leading-none shrink-0">
          {t('dailyDiscovery.sourceAi')}
        </span>
      );
    }
    return (
      <span className="ts-kraft-tag px-1.5 py-0.5 rounded text-[10px] font-medium leading-none shrink-0">
        {t('dailyDiscovery.sourceSimilar')}
      </span>
    );
  };

  const renderTrackRow = (tr: DailyDiscoveryTrackDto, showDate = false, sideLabel?: string) => {
    const isPlaying = playingTrackId === tr.id;
    const linkEntries = Object.entries(tr.platformLinks ?? {}) as Array<
      [Platform, { trackId: string; url?: string }]
    >;
    const isSaved = tr.savedToPlaylists.length > 0;
    const savedByPlatform = Array.from(
      tr.savedToPlaylists.reduce((acc, item) => {
        const entry = acc.get(item.platform) ?? {
          platform: item.platform,
          playlists: [] as string[],
          hasAppSync: false,
        };
        if (item.playlistName && !entry.playlists.includes(item.playlistName)) {
          entry.playlists.push(item.playlistName);
        }
        if (item.source === 'app_sync') {
          entry.hasAppSync = true;
        }
        acc.set(item.platform, entry);
        return acc;
      }, new Map<Platform, { platform: Platform; playlists: string[]; hasAppSync: boolean }>()),
    ).map(([, entry]) => entry);
    return (
      <div
        key={tr.id}
        className={cn(
          'group/row px-5 py-3 flex flex-col sm:flex-row sm:items-center gap-3 transition-colors',
          isPlaying
            ? 'bg-[#f6f1e6] dark:bg-amber-950/25'
            : 'hover:bg-[#f8f5ef]/85 dark:hover:bg-zinc-800/40',
        )}
      >
        <div className="flex items-center gap-3.5 min-w-0 flex-1">
          <span
            className={cn(
              'w-7 text-[11px] font-mono font-semibold tabular-nums text-right shrink-0',
              isPlaying ? 'text-amber-700 dark:text-amber-400' : 'text-stone-400 dark:text-zinc-500',
            )}
          >
            {showDate ? tr.runDate.slice(5) : (sideLabel ?? String(tr.position).padStart(2, '0'))}
          </span>
          <VinylSleeveThumb
            size="xs"
            coverUrl={tr.coverUrl}
            title={tr.title}
            seed={`${tr.title}:${tr.artists[0] ?? ''}`}
            isPlaying={isPlaying}
            overlay={
              tr.previewUrl ? (
                <button
                  type="button"
                  onClick={() => togglePreview(tr)}
                  title={isPlaying ? t('dailyDiscovery.stopPreview') : t('dailyDiscovery.playPreview')}
                  className={cn(
                    'absolute inset-0 z-20 flex items-center justify-center bg-black/45 text-white transition-opacity cursor-pointer',
                    isPlaying ? 'opacity-100' : 'opacity-0 group-hover/vinyl:opacity-100',
                  )}
                >
                  {isPlaying ? <Pause className="size-3.5" /> : <Play className="size-3.5 ml-0.5" />}
                </button>
              ) : undefined
            }
          />

          <div className="min-w-0 flex-1 space-y-0.5">
            <div className="flex items-baseline gap-2 min-w-0 flex-wrap">
              <span className="text-[13.5px] font-semibold text-stone-900 dark:text-zinc-100 truncate max-w-[260px]">
                {tr.title}
              </span>
              <span className="text-xs text-stone-500 dark:text-zinc-400 truncate">
                {tr.artists.join(' / ')}
                {tr.album ? ` · ${tr.album}` : ''}
              </span>
              {tr.durationMs ? (
                <span className="text-[11px] font-mono tabular-nums text-stone-400 dark:text-zinc-500 shrink-0">
                  {formatDuration(tr.durationMs)}
                </span>
              ) : null}
              {isPlaying && (
                <span className="ts-kraft-tag px-1.5 py-0.5 rounded text-[10px] font-semibold leading-none shrink-0">
                  {t('recordRoom.needleOn')}
                </span>
              )}
              {renderSourceBadge(tr.sourceKind)}
            </div>
            <p className="text-[11.5px] text-stone-500 dark:text-zinc-400 truncate leading-relaxed">
              {tr.reason}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0 justify-end">
          {/* Quiet compact external platform icon links */}
          {linkEntries.length > 0 && (
            <div className="flex items-center gap-1">
              {linkEntries.map(([plat, link]) => {
                const href = getPlatformExternalUrl(plat, link.trackId, link.url);
                if (!href) return null;
                return (
                  <a
                    key={plat}
                    href={href}
                    target="_blank"
                    rel="noreferrer"
                    title={getPlatformLabel(plat, isEn)}
                    className="size-6 rounded-full inline-grid place-items-center bg-white dark:bg-zinc-900 border border-stone-200/80 dark:border-zinc-700/80 hover:border-stone-400 dark:hover:border-zinc-500 transition-colors"
                  >
                    <PlatformLogo platform={plat} className="size-3.5" />
                  </a>
                );
              })}
            </div>
          )}

          {/* Overlapping saved platform dots when already saved */}
          {savedByPlatform.length > 0 && (
            <div className="flex items-center -space-x-1.5 pl-0.5">
              {savedByPlatform.map((entry) => {
                const platLabel = getPlatformLabel(entry.platform, isEn);
                const plSummary =
                  entry.playlists.length > 0 ? `${platLabel}: ${entry.playlists.join(' / ')}` : platLabel;
                const tooltip = entry.hasAppSync
                  ? `${plSummary} (${t('dailyDiscovery.savedFromAppTitle')})`
                  : plSummary;
                return (
                  <span
                    key={entry.platform}
                    title={tooltip}
                    className="relative inline-flex items-center justify-center size-6 rounded-full bg-white dark:bg-zinc-900 border border-stone-200/90 dark:border-zinc-700/90 ring-2 ring-[#fdfcf9] dark:ring-zinc-900 hover:z-10 hover:scale-110 transition-transform"
                  >
                    <PlatformLogo platform={entry.platform} className="size-3.5" />
                  </span>
                );
              })}
            </div>
          )}

          <Button
            variant={isSaved ? 'ghost' : 'secondary'}
            size="xs"
            onClick={() => setSaveTargetTrack(tr)}
            title={isSaved ? t('dailyDiscovery.savedBtnTitle') : undefined}
            className="h-7 px-2.5"
          >
            {isSaved ? (
              <>
                <BookmarkCheck className="size-3.5 text-emerald-700 dark:text-emerald-400" />
                {t('dailyDiscovery.savedBtnLabel')}
              </>
            ) : (
              <>
                <BookmarkPlus className="size-3.5" />
                {t('dailyDiscovery.saveToPlaylist')}
              </>
            )}
          </Button>

          {/* Quiet Overflow Menu (···) for low-frequency dislike / block actions */}
          <div className="relative" data-track-menu>
            <button
              type="button"
              onClick={() => setOpenTrackMenuId((prev) => (prev === tr.id ? null : tr.id))}
              title={t('recordRoom.moreTrackActions')}
              aria-label={t('recordRoom.moreTrackActions')}
              aria-expanded={openTrackMenuId === tr.id}
              className={cn(
                'size-7 rounded-lg inline-grid place-items-center border transition-colors cursor-pointer',
                openTrackMenuId === tr.id
                  ? 'bg-stone-100 dark:bg-zinc-800 border-stone-200 dark:border-zinc-700 text-stone-900 dark:text-zinc-100'
                  : 'border-transparent text-stone-400 hover:text-stone-700 hover:bg-stone-100/80 dark:text-zinc-500 dark:hover:text-zinc-200 dark:hover:bg-zinc-800',
              )}
            >
              <MoreHorizontal className="size-3.5" />
            </button>

            {openTrackMenuId === tr.id && (
              <div className="absolute right-0 top-full mt-1.5 z-30 w-36 rounded-xl bg-white dark:bg-zinc-900 border border-stone-200/90 dark:border-zinc-700/90 shadow-lg p-1 animate-ts-popover-down">
                <button
                  type="button"
                  onClick={() => {
                    setOpenTrackMenuId(null);
                    void handleDislikeTrack(tr);
                  }}
                  className="w-full px-2.5 py-1.5 rounded-lg text-left text-xs text-stone-700 dark:text-zinc-200 hover:bg-stone-100 dark:hover:bg-zinc-800 flex items-center gap-2 transition-colors cursor-pointer"
                >
                  <EyeOff className="size-3.5 text-stone-400 dark:text-zinc-500 shrink-0" />
                  <span>{t('dailyDiscovery.dislikeTrack')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setOpenTrackMenuId(null);
                    void handleBlockArtist(tr.artists[0] ?? tr.seedArtist, true);
                  }}
                  className="w-full px-2.5 py-1.5 rounded-lg text-left text-xs text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 flex items-center gap-2 transition-colors cursor-pointer"
                >
                  <Ban className="size-3.5 shrink-0" />
                  <span>{t('dailyDiscovery.blockArtist')}</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  };

  const maxAffinity = Math.max(1, ...artists.map((a) => a.affinityScore));
  const manualTrackCountOptions = useMemo(() => {
    const base = [10, 15, 20, 25, 30, 40, 50];
    if (config?.trackCount && !base.includes(config.trackCount)) {
      return [...base, config.trackCount].sort((a, b) => a - b);
    }
    return base;
  }, [config?.trackCount]);

  const activeNavKey =
    subTab === 'today' ? (todayView === 'official' ? 'official' : 'vinyl') : subTab;

  return (
    <div className="space-y-5">
      {/* Unified Single-Row Top Bar: Mode Tabs (left) + Inline Time-Machine (right) */}
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div
          role="tablist"
          aria-label={t('dailyDiscovery.title')}
          className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#efefed] dark:bg-zinc-900 border border-[#e2dfda] dark:border-zinc-800 shadow-[inset_0_1px_2px_rgba(0,0,0,0.04)] max-w-full overflow-x-auto"
        >
          {(
            [
              {
                key: 'vinyl',
                label: t('recordRoom.todayVinyl'),
                icon: Disc3,
                onClick: () => {
                  setSubTab('today');
                  setTodayView('ai');
                },
              },
              {
                key: 'official',
                label: t('dailyMix.modeOfficial'),
                icon: Radio,
                onClick: () => {
                  setSubTab('today');
                  setTodayView('official');
                },
              },
              {
                key: 'radar',
                label: t('dailyDiscovery.tabRadar'),
                icon: Sparkles,
                onClick: () => setSubTab('radar'),
              },
              {
                key: 'curator',
                label: t('dailyDiscovery.tabCurator'),
                icon: Wand2,
                onClick: () => setSubTab('curator'),
              },
              {
                key: 'settings',
                label: t('dailyDiscovery.tabPreferences'),
                icon: Settings2,
                onClick: () => setSubTab('settings'),
              },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = activeNavKey === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={tab.onClick}
                className={cn(
                  'inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-medium whitespace-nowrap transition-all cursor-pointer',
                  active
                    ? 'bg-white dark:bg-zinc-800 text-stone-900 dark:text-zinc-100 font-semibold shadow-xs'
                    : 'text-stone-600 dark:text-zinc-400 hover:text-stone-900 dark:hover:text-zinc-100',
                )}
              >
                <Icon className="size-3.5 shrink-0" aria-hidden="true" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {!loading && subTab === 'today' && todayView === 'ai' && (
          <div className="flex items-center gap-1.5 flex-wrap max-w-full">
            {runs.length > 0 && (() => {
              const dateCounts = new Map<string, number>();
              for (const r of runs) {
                dateCounts.set(r.runDate, (dateCounts.get(r.runDate) ?? 0) + 1);
              }
              const recentRuns = runs.slice(0, 5);
              return (
                <div className="flex items-center gap-1.5 overflow-x-auto max-w-full py-0.5">
                  <span className="text-[11px] text-stone-400 dark:text-zinc-500 mr-0.5 shrink-0 inline-flex items-center gap-1">
                    <Calendar className="size-3" />
                    {t('recordRoom.timeMachine')}
                  </span>
                  {recentRuns.map((r) => {
                    const active = !matchedTracks && selectedRun?.id === r.id;
                    const showTime = (dateCounts.get(r.runDate) ?? 0) > 1;
                    const shortDate = r.runDate.slice(5);
                    const timeStr = showTime
                      ? new Date(r.createdAt).toLocaleTimeString(undefined, {
                          hour: '2-digit',
                          minute: '2-digit',
                        })
                      : '';
                    return (
                      <div
                        key={r.id}
                        className={cn(
                          'inline-flex items-center h-7 rounded-full text-[11px] font-medium whitespace-nowrap border transition-colors shrink-0 overflow-hidden',
                          active
                            ? 'bg-stone-900 text-white border-stone-900 dark:bg-zinc-100 dark:text-zinc-900 dark:border-zinc-100 shadow-2xs'
                            : 'bg-white dark:bg-zinc-900 text-stone-600 dark:text-zinc-300 border-stone-200 dark:border-zinc-800 hover:border-stone-400 dark:hover:border-zinc-600',
                        )}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setMatchedTracks(null);
                            void handleSelectRun(r.id);
                          }}
                          className="inline-flex items-center gap-1 pl-2.5 pr-1.5 h-full leading-none cursor-pointer font-mono tabular-nums"
                        >
                          <span>
                            {shortDate}
                            {timeStr ? ` ${timeStr}` : ''}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleDeleteRun(r);
                          }}
                          title={t('dailyDiscovery.deleteRunTitle')}
                          aria-label={t('dailyDiscovery.deleteRunTitle')}
                          className={cn(
                            'pr-2 pl-0.5 h-full inline-flex items-center justify-center transition-colors cursor-pointer',
                            active
                              ? 'text-stone-300 hover:text-white dark:text-zinc-500 dark:hover:text-zinc-900'
                              : 'text-stone-400 hover:text-rose-600 dark:hover:text-rose-400',
                          )}
                        >
                          <X className="size-2.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              );
            })()}

            <Button
              variant={showHistorySearch || matchedTracks ? 'primary' : 'secondary'}
              size="xs"
              onClick={() => setShowHistorySearch((prev) => !prev)}
              className="h-7 rounded-full px-2.5"
            >
              <Search className="size-3" />
              {t('recordRoom.searchArchive')}
            </Button>
          </div>
        )}
      </div>

      {loading ? (
        <Card>
          <CardBody className="py-16 flex items-center justify-center gap-2 text-sm text-stone-500 dark:text-zinc-400">
            <Loader2 className="size-4 animate-spin" />
            {t('common.loading')}
          </CardBody>
        </Card>
      ) : subTab === 'today' ? (
        <div className="space-y-5">
          {todayView === 'official' ? (
            <DailyMixPanel accounts={accounts} onNotify={onNotify} />
          ) : (() => {
            const allRunTracks = selectedRun?.tracks ?? [];
            const savedCount = allRunTracks.filter((tr) => tr.savedToPlaylists.length > 0).length;
            const unsavedCount = allRunTracks.length - savedCount;
            const visibleTracks =
              savedFilter === 'saved'
                ? allRunTracks.filter((tr) => tr.savedToPlaylists.length > 0)
                : savedFilter === 'unsaved'
                  ? allRunTracks.filter((tr) => tr.savedToPlaylists.length === 0)
                  : allRunTracks;
            const activePlayingTrack = allRunTracks.find((tr) => tr.id === playingTrackId) ?? null;
            const firstPreviewable = allRunTracks.find((tr) => Boolean(tr.previewUrl)) ?? null;
            const platterCover =
              activePlayingTrack?.coverUrl ??
              allRunTracks.find((tr) => Boolean(tr.coverUrl))?.coverUrl ??
              null;
            const totalDurationMs = allRunTracks.reduce((sum, tr) => sum + (tr.durationMs ?? 0), 0);
            const activeTuningCount =
              (config?.focusTags.length ?? 0) +
              (config?.obscurityLevel && config.obscurityLevel !== 'balanced' ? 1 : 0) +
              (config?.focusPrompt?.trim() ? 1 : 0) +
              (config?.weeklyRotation ? 1 : 0);
            const sideSplitIdx = Math.ceil(visibleTracks.length / 2);
            const pushedLabel = selectedRun?.pushedTargets
              .filter((pt) => pt.status !== 'FAILED')
              .map((pt) => `${getPlatformLabel(pt.platform, isEn)}「${pt.playlistName}」`)
              .join(' · ');

            const dynamicRunTitle = (() => {
              if (!selectedRun) return t('dailyDiscovery.title');
              if (selectedRun.vinylTitle?.trim()) return selectedRun.vinylTitle.trim();
              // Dynamic fallback for archived runs created before server vinylTitle existed
              const artistFreq = new Map<string, number>();
              for (const tr of allRunTracks) {
                const primary = tr.artists[0]?.trim();
                if (primary) artistFreq.set(primary, (artistFreq.get(primary) ?? 0) + 1);
              }
              const topArtists = Array.from(artistFreq.entries())
                .sort((a, b) => b[1] - a[1])
                .slice(0, 2)
                .map(([name]) => name);
              const artistLabel = topArtists.join(isEn ? ', ' : '、');
              if (artistLabel) {
                if (selectedRun.exploreArtistCount > selectedRun.familiarArtistCount) {
                  return t('recordRoom.dynamicPressExplore', {
                    artists: artistLabel,
                    count: selectedRun.trackCount,
                  });
                }
                if (selectedRun.themeLabel) {
                  return t('recordRoom.dynamicPressArtistsTheme', {
                    theme: selectedRun.themeLabel,
                    artists: artistLabel,
                    count: selectedRun.trackCount,
                  });
                }
                return t('recordRoom.dynamicPressArtists', {
                  artists: artistLabel,
                  count: selectedRun.trackCount,
                });
              }
              return t('recordRoom.dailyPressTitle', { count: selectedRun.trackCount });
            })();

            return (
            <>
              {/* Expandable History Archive Search Bar */}
              {(showHistorySearch || matchedTracks !== null) && (
                <Card className="animate-ts-panel">
                  <CardBody className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        void handleSearchHistory(searchInput);
                      }}
                      className="flex items-center gap-2 flex-1 max-w-xl"
                    >
                      <div className="relative flex-1">
                        <Search className="size-3.5 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <Input
                          value={searchInput}
                          onChange={(e) => setSearchInput(e.target.value)}
                          placeholder={t('dailyDiscovery.searchHistoryPlaceholder')}
                          className="pl-8 h-8 text-xs"
                        />
                      </div>
                      <Button type="submit" variant="primary" size="sm" disabled={searchingHistory}>
                        {searchingHistory ? <Loader2 className="size-3.5 animate-spin" /> : <Search className="size-3.5" />}
                        {t('recordRoom.searchBtn')}
                      </Button>
                      {matchedTracks !== null && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => {
                            setSearchInput('');
                            setMatchedTracks(null);
                          }}
                        >
                          {t('dailyDiscovery.clearSearch')}
                        </Button>
                      )}
                    </form>
                    {config?.enabled && config.nextRunAt && (
                      <Pill tone="info">
                        <Clock className="size-3" />
                        {t('dailyDiscovery.nextRunAt', { time: formatRunDateTime(config.nextRunAt) })}
                      </Pill>
                    )}
                  </CardBody>
                </Card>
              )}

              {/* HERO: Brushed-Aluminum Turntable Deck (精工黑胶唱片机) */}
              <section className="ts-hifi-deck rounded-2xl p-4 sm:p-5 relative overflow-hidden">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
                  <div className="flex flex-col sm:flex-row sm:items-center gap-5 min-w-0 flex-1">
                    <TurntablePlatter
                      isPlaying={Boolean(playingTrackId)}
                      progress={previewProgress}
                      coverUrl={platterCover}
                      seed={selectedRun?.runDate ?? 'daily-vinyl'}
                      ariaLabel={
                        playingTrackId
                          ? t('dailyDiscovery.stopPreview')
                          : t('dailyDiscovery.playPreview')
                      }
                      onToggle={
                        activePlayingTrack
                          ? () => stopPreview()
                          : firstPreviewable
                            ? () => togglePreview(firstPreviewable)
                            : undefined
                      }
                      onNeedleDrop={(grooveRatio) => {
                        if (activePlayingTrack) {
                          togglePreview(activePlayingTrack, grooveRatio);
                          return;
                        }
                        const previewables = allRunTracks.filter((tr) => Boolean(tr.previewUrl));
                        if (previewables.length > 0) {
                          const idx = Math.min(
                            previewables.length - 1,
                            Math.floor(grooveRatio * previewables.length),
                          );
                          togglePreview(previewables[idx]!);
                        }
                      }}
                      onNeedleLift={() => {
                        if (playingTrackId) stopPreview();
                      }}
                      onScrubDelta={(deltaDeg) => {
                        if (playingTrackId) nudgePreviewByDeg(deltaDeg);
                      }}
                    />

                    <div className="min-w-0 flex-1 space-y-2">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="ts-kraft-tag px-2 py-0.5 rounded text-[10.5px] font-mono font-semibold tracking-wide">
                          SIDE A · {selectedRun?.runDate ?? new Date().toISOString().slice(0, 10)}
                        </span>
                        {selectedRun?.themeLabel && (
                          <span className="px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-white/85 dark:bg-zinc-900/80 border border-stone-200/90 dark:border-zinc-700 text-stone-800 dark:text-zinc-200">
                            {selectedRun.themeLabel}
                          </span>
                        )}
                        {savedCount > 0 && (
                          <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-emerald-50/90 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300">
                            {t('dailyDiscovery.statSaved', { count: savedCount })}
                          </span>
                        )}
                      </div>

                      <h2 className="text-lg sm:text-[21px] font-bold tracking-tight text-stone-900 dark:text-zinc-100 leading-snug">
                        {dynamicRunTitle}
                      </h2>

                      <p className="text-xs text-stone-600 dark:text-zinc-400 leading-relaxed max-w-2xl">
                        {activePlayingTrack ? (
                          <span className="font-medium text-amber-800 dark:text-amber-300">
                            {t('recordRoom.spinningPrefix', {
                              title: activePlayingTrack.title,
                              artists: activePlayingTrack.artists.join(' / '),
                            })}
                          </span>
                        ) : null}
                        {selectedRun?.summary || t('dailyDiscovery.subtitle')}
                      </p>
                    </div>
                  </div>

                  {/* Right Hardware Controls: Strictly 2 equal-height (h-10) buttons */}
                  <div className="flex flex-col lg:items-end gap-2.5 shrink-0">
                    <div className="flex items-center gap-2.5 flex-wrap">
                      {config && (
                        <button
                          type="button"
                          onClick={() => setShowTuningDrawer((prev) => !prev)}
                          aria-expanded={showTuningDrawer}
                          className={cn(
                            'h-10 inline-flex items-center gap-2.5 pl-2.5 pr-3.5 rounded-xl border text-left transition-colors duration-150 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-stone-400/60 dark:focus-visible:ring-zinc-500/60',
                            showTuningDrawer
                              ? 'bg-[#e7e4de] dark:bg-zinc-800 border-stone-400/80 dark:border-zinc-600 text-stone-900 dark:text-zinc-100 shadow-[inset_0_1.5px_3px_rgba(28,25,23,0.12)] dark:shadow-[inset_0_1.5px_4px_rgba(0,0,0,0.45)]'
                              : 'bg-white/85 dark:bg-zinc-900/85 border-stone-300/80 dark:border-zinc-700 text-stone-800 dark:text-zinc-200 hover:bg-white dark:hover:bg-zinc-900 shadow-[inset_0_1px_0_rgba(255,255,255,0.85),0_1px_2px_rgba(28,25,23,0.05)] dark:shadow-none',
                          )}
                        >
                          <span
                            className={cn(
                              'ts-metal-knob w-6 h-6 shrink-0 transition-transform duration-200 ease-out',
                              showTuningDrawer && 'rotate-45',
                            )}
                            aria-hidden="true"
                          />
                          <span className="inline-flex items-center gap-1.5 text-xs font-semibold whitespace-nowrap">
                            {t('recordRoom.tuningDeck')}
                            {activeTuningCount > 0 && (
                              <span className="ts-kraft-tag px-1.5 py-0.5 rounded text-[10px] font-mono leading-none">
                                {activeTuningCount}
                              </span>
                            )}
                            <ChevronDown
                              className={cn(
                                'size-3.5 transition-transform duration-200',
                                showTuningDrawer && 'rotate-180',
                              )}
                            />
                          </span>
                        </button>
                      )}

                      <Button
                        variant="primary"
                        size="md"
                        disabled={generating}
                        onClick={() => void handleGenerate(true)}
                        className="h-10 px-4 rounded-xl text-xs"
                      >
                        {generating ? (
                          <Loader2 className="size-3.5 animate-spin" />
                        ) : (
                          <RefreshCw className="size-3.5" />
                        )}
                        {generating
                          ? t('dailyDiscovery.generating')
                          : runs.length > 0
                            ? t('recordRoom.pressNewVinyl')
                            : t('dailyDiscovery.generateNow')}
                      </Button>
                    </div>

                    {selectedRun && (
                      <div className="flex items-center gap-2 text-[11px] text-stone-500 dark:text-zinc-400 flex-wrap">
                        {pushedLabel && (
                          <>
                            <span className="truncate max-w-[240px]">
                              {t('dailyDiscovery.pushSummary')} {pushedLabel}
                            </span>
                            <span>·</span>
                          </>
                        )}
                        <span className="font-mono tabular-nums">
                          {t('recordRoom.trackCountUnit', { count: selectedRun.trackCount })}
                          {totalDurationMs > 0 ? ` / ${Math.round(totalDurationMs / 60000)} min` : ''}
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              </section>

              {/* Collapsible Tuning Console Drawer (调音台 · 默认折叠) */}
              {config && showTuningDrawer && (
                <Card className="animate-ts-panel">
                  <CardBody className="space-y-3 py-3.5">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-xs font-medium text-stone-500 dark:text-zinc-400 shrink-0">
                        {t('dailyDiscovery.focusLabel')}:
                      </span>
                      <button
                        type="button"
                        disabled={savingPrefs}
                        onClick={() => void patchTastePrefs({ focusTags: [] })}
                        className={cn(
                          'px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors cursor-pointer',
                          config.focusTags.length === 0
                            ? 'bg-stone-900 text-white border-stone-900 dark:bg-zinc-100 dark:text-zinc-900 dark:border-zinc-100 shadow-2xs'
                            : 'bg-white dark:bg-zinc-900 text-stone-700 dark:text-zinc-300 border-stone-200 dark:border-zinc-800 hover:border-stone-400 dark:hover:border-zinc-600',
                        )}
                      >
                        {t('dailyDiscovery.focusBalancedAll')}
                      </button>
                      {FOCUS_TAG_OPTIONS.map((opt) => {
                        const active = config.focusTags.includes(opt.value);
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            disabled={savingPrefs}
                            onClick={() => {
                              const next = active
                                ? config.focusTags.filter((x) => x !== opt.value)
                                : [...config.focusTags, opt.value];
                              void patchTastePrefs({ focusTags: next });
                            }}
                            className={cn(
                              'px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors cursor-pointer',
                              active
                                ? 'bg-stone-900 text-white border-stone-900 dark:bg-zinc-100 dark:text-zinc-900 dark:border-zinc-100 shadow-2xs'
                                : 'bg-white dark:bg-zinc-900 text-stone-700 dark:text-zinc-300 border-stone-200 dark:border-zinc-800 hover:border-stone-400 dark:hover:border-zinc-600',
                            )}
                          >
                            {t(opt.labelKey)}
                          </button>
                        );
                      })}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-2.5 pt-2.5 border-t border-stone-100 dark:border-zinc-800">
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span className="text-xs text-stone-500 dark:text-zinc-400 shrink-0">
                          {t('dailyDiscovery.obscurityLabel')}:
                        </span>
                        <div className="inline-flex items-center rounded-lg border border-stone-200 dark:border-zinc-800 bg-stone-50 dark:bg-zinc-950 p-0.5">
                          {OBSCURITY_OPTIONS.map((opt) => {
                            const active = config.obscurityLevel === opt.value;
                            return (
                              <button
                                key={opt.value}
                                type="button"
                                disabled={savingPrefs}
                                onClick={() => void patchTastePrefs({ obscurityLevel: opt.value })}
                                className={cn(
                                  'px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer',
                                  active
                                    ? 'bg-stone-900 dark:bg-zinc-100 text-white dark:text-zinc-900 shadow-xs'
                                    : 'text-stone-600 dark:text-zinc-400 hover:text-stone-900 dark:hover:text-zinc-200',
                                )}
                              >
                                {t(opt.labelKey)}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          if (focusPromptDraft.trim() !== (config.focusPrompt ?? '')) {
                            void patchTastePrefs({ focusPrompt: focusPromptDraft.trim() });
                          }
                        }}
                        className="flex items-center gap-2 flex-1 min-w-[220px] max-w-md"
                      >
                        <span className="text-xs text-stone-500 dark:text-zinc-400 shrink-0">
                          {t('dailyDiscovery.focusPromptLabel')}:
                        </span>
                        <div className="relative flex-1">
                          <Input
                            value={focusPromptDraft}
                            onChange={(e) => setFocusPromptDraft(e.target.value)}
                            onBlur={() => {
                              if (focusPromptDraft.trim() !== (config.focusPrompt ?? '')) {
                                void patchTastePrefs({ focusPrompt: focusPromptDraft.trim() });
                              }
                            }}
                            placeholder={t('dailyDiscovery.focusPromptPlaceholder')}
                            className={cn('h-8 text-xs', focusPromptDraft && 'pr-7')}
                          />
                          {focusPromptDraft && (
                            <button
                              type="button"
                              onClick={() => {
                                setFocusPromptDraft('');
                                void patchTastePrefs({ focusPrompt: '' });
                              }}
                              className="absolute right-2 top-1/2 -translate-y-1/2 text-stone-400 hover:text-stone-600 dark:hover:text-zinc-200 cursor-pointer"
                            >
                              <X className="size-3.5" />
                            </button>
                          )}
                        </div>
                      </form>

                      {config.sourceRuleIds.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setSubTab('settings')}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium bg-stone-100 dark:bg-zinc-800 text-stone-600 dark:text-zinc-300 hover:text-stone-900 dark:hover:text-zinc-100 cursor-pointer shrink-0"
                        >
                          {t('dailyDiscovery.sourceScopeActiveBadge', {
                            count: config.sourceRuleIds.length,
                          })}
                        </button>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-2.5 border-t border-stone-100 dark:border-zinc-800">
                      <button
                        type="button"
                        disabled={savingPrefs}
                        onClick={() =>
                          void patchTastePrefs({ weeklyRotation: !config.weeklyRotation })
                        }
                        className={cn(
                          'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors cursor-pointer shrink-0',
                          config.weeklyRotation
                            ? 'bg-stone-900 text-white border-stone-900 dark:bg-zinc-100 dark:text-zinc-900 dark:border-zinc-100 shadow-2xs'
                            : 'bg-white dark:bg-zinc-900 text-stone-600 dark:text-zinc-300 border-stone-200 dark:border-zinc-800 hover:border-stone-400 dark:hover:border-zinc-600',
                        )}
                      >
                        <RefreshCw className="size-3" />
                        {t('dailyDiscovery.weeklyRotationBadge')}
                      </button>

                      {config.weeklyRotation && (() => {
                        const selectedThemes = config.rotationThemes ?? [];
                        const rotationThemeOptions: Array<{ id: string; labelKey: TranslationKey }> = [
                          { id: 'hits_catchup', labelKey: 'dailyDiscovery.rotationTheme.hits_catchup' },
                          { id: 'recent_boost', labelKey: 'dailyDiscovery.rotationTheme.recent_boost' },
                          { id: 'deep_cuts', labelKey: 'dailyDiscovery.rotationTheme.deep_cuts' },
                          { id: 'similar_roam', labelKey: 'dailyDiscovery.rotationTheme.similar_roam' },
                          { id: 'cross_genre', labelKey: 'dailyDiscovery.rotationTheme.cross_genre' },
                          { id: 'weekend_mix', labelKey: 'dailyDiscovery.rotationTheme.weekend_mix' },
                          { id: 'nostalgic_gems', labelKey: 'dailyDiscovery.rotationTheme.nostalgic_gems' },
                        ];
                        return (
                          <>
                            <button
                              type="button"
                              disabled={savingPrefs}
                              onClick={() => void patchTastePrefs({ rotationThemes: [] })}
                              className={cn(
                                'px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors cursor-pointer',
                                selectedThemes.length === 0
                                  ? 'bg-stone-100 dark:bg-zinc-800 text-stone-900 dark:text-zinc-100 border-stone-300 dark:border-zinc-600 font-semibold'
                                  : 'bg-white dark:bg-zinc-900 text-stone-600 dark:text-zinc-400 border-stone-200 dark:border-zinc-800 hover:border-stone-400',
                              )}
                            >
                              {t('dailyDiscovery.rotationThemesAll')}
                            </button>
                            {rotationThemeOptions.map((opt) => {
                              const active = selectedThemes.includes(opt.id);
                              return (
                                <button
                                  key={opt.id}
                                  type="button"
                                  disabled={savingPrefs}
                                  onClick={() => {
                                    const next = active
                                      ? selectedThemes.filter((x) => x !== opt.id)
                                      : [...selectedThemes, opt.id];
                                    void patchTastePrefs({ rotationThemes: next });
                                  }}
                                  className={cn(
                                    'px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors cursor-pointer',
                                    active
                                      ? 'bg-stone-100 dark:bg-zinc-800 text-stone-900 dark:text-zinc-100 border-stone-300 dark:border-zinc-600 font-semibold'
                                      : 'bg-white dark:bg-zinc-900 text-stone-600 dark:text-zinc-400 border-stone-200 dark:border-zinc-800 hover:border-stone-400',
                                  )}
                                >
                                  {t(opt.labelKey)}
                                </button>
                              );
                            })}
                          </>
                        );
                      })()}
                    </div>

                    {/* Pressing Options Row inside Tuning Drawer: Track Count + Local Preview */}
                    <div className="flex items-center justify-between gap-3 flex-wrap pt-2.5 border-t border-stone-100 dark:border-zinc-800">
                      <div className="flex items-center gap-2">
                        <span className="text-xs text-stone-500 dark:text-zinc-400">
                          {t('dailyDiscovery.trackCount')}:
                        </span>
                        <div className="w-[96px]">
                          <Select
                            size="sm"
                            value={String(manualTrackCount)}
                            disabled={generating}
                            onChange={(e) => setManualTrackCount(Number(e.target.value))}
                          >
                            {manualTrackCountOptions.map((n) => (
                              <option key={n} value={String(n)}>
                                {t('dailyDiscovery.trackCountOption', { count: n })}
                              </option>
                            ))}
                          </Select>
                        </div>
                      </div>
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={generating}
                        onClick={() => void handleGenerate(false)}
                      >
                        <Sparkles className="size-3.5" />
                        {t('dailyDiscovery.generateLocalOnly')}
                      </Button>
                    </div>
                  </CardBody>
                </Card>
              )}

              {/* Search Matches View OR Main 2-Column Record-Room Layout */}
              {matchedTracks !== null ? (
                <Card>
                  <CardHeader
                    title={t('dailyDiscovery.searchMatchesTitle', { count: matchedTracks.length })}
                    action={
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          setSearchInput('');
                          setMatchedTracks(null);
                        }}
                      >
                        {t('dailyDiscovery.clearSearch')}
                      </Button>
                    }
                  />
                  {matchedTracks.length === 0 ? (
                    <CardBody>
                      <EmptyState
                        illustration={<SearchEmptyEmblem className="size-12" />}
                        title={t('dailyDiscovery.searchMatchesTitle', { count: 0 })}
                        description={t('dailyDiscovery.searchHistoryPlaceholder')}
                      />
                    </CardBody>
                  ) : (
                    <div className="divide-y divide-stone-100 dark:divide-zinc-800">
                      {matchedTracks.map((tr) => renderTrackRow(tr, true))}
                    </div>
                  )}
                </Card>
              ) : !selectedRun ? (
                <Card>
                  <CardBody>
                    <EmptyState
                      illustration={<DiscoveryCompassEmblem />}
                      title={t('dailyDiscovery.emptyTitle')}
                      description={t('dailyDiscovery.emptyDesc')}
                      action={
                        <Button
                          variant="primary"
                          disabled={generating}
                          onClick={() => void handleGenerate(true)}
                        >
                          {generating ? (
                            <Loader2 className="size-4 animate-spin" />
                          ) : (
                            <Sparkles className="size-4" />
                          )}
                          {t('dailyDiscovery.generateNow')}
                        </Button>
                      }
                    />
                  </CardBody>
                </Card>
              ) : (
                <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1.72fr)_minmax(310px,1fr)] gap-5 items-start">
                  {/* Left: Archival Paper Vinyl Liner-Notes Tracklist */}
                  <section className="rounded-2xl bg-[#fdfcf9] dark:bg-zinc-900/90 border border-[#e7e2d9] dark:border-zinc-800 shadow-[0_1px_3px_rgba(28,25,23,0.03)] overflow-hidden">
                    <div className="px-5 py-3.5 border-b border-dashed border-[#e7e2d9] dark:border-zinc-800 flex items-center justify-between gap-3 flex-wrap bg-[#faf8f3]/80 dark:bg-zinc-900/60">
                      <div className="flex items-center gap-2.5 flex-wrap">
                        <span className="text-[13.5px] font-semibold text-stone-900 dark:text-zinc-100">
                          {t('recordRoom.linerTracklist')}
                        </span>
                        <span className="text-[11.5px] font-mono text-stone-400 dark:text-zinc-500">
                          {t('recordRoom.trackCountUnit', { count: allRunTracks.length })}
                        </span>
                        {savedCount > 0 && (
                          <div className="inline-flex items-center rounded-lg border border-stone-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-0.5 gap-0.5">
                            {(
                              [
                                {
                                  key: 'all',
                                  label: t('dailyDiscovery.filterAll', { count: allRunTracks.length }),
                                },
                                {
                                  key: 'unsaved',
                                  label: t('dailyDiscovery.filterUnsaved', { count: unsavedCount }),
                                },
                                {
                                  key: 'saved',
                                  label: t('dailyDiscovery.filterSaved', { count: savedCount }),
                                },
                              ] as const
                            ).map((opt) => {
                              const active = savedFilter === opt.key;
                              return (
                                <button
                                  key={opt.key}
                                  type="button"
                                  onClick={() => setSavedFilter(opt.key)}
                                  className={cn(
                                    'px-2 py-0.5 rounded-md text-[11px] font-medium transition-colors cursor-pointer',
                                    active
                                      ? 'bg-stone-900 dark:bg-zinc-100 text-white dark:text-zinc-900'
                                      : 'text-stone-500 dark:text-zinc-400 hover:text-stone-900 dark:hover:text-zinc-100',
                                  )}
                                >
                                  {opt.label}
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5">
                        <Button
                          variant="secondary"
                          size="xs"
                          disabled={syncingSavedStatus}
                          onClick={() => void handleSyncSavedStatus()}
                          title={t('dailyDiscovery.syncSavedStatusTitle')}
                        >
                          <RefreshCw
                            className={cn('size-3', syncingSavedStatus && 'animate-spin')}
                          />
                          {syncingSavedStatus
                            ? t('dailyDiscovery.syncingSavedStatus')
                            : t('dailyDiscovery.syncSavedStatus')}
                        </Button>
                        <Button
                          variant="ghost"
                          size="xs"
                          onClick={() => void handleDeleteRun(selectedRun)}
                          title={t('dailyDiscovery.deleteRunTitle')}
                          className="text-stone-400 hover:text-rose-600 dark:hover:text-rose-400"
                        >
                          <Trash2 className="size-3.5" />
                        </Button>
                      </div>
                    </div>

                    {loadingRunId === selectedRun.id ? (
                      <CardBody className="py-12 flex items-center justify-center gap-2 text-sm text-stone-500">
                        <Loader2 className="size-4 animate-spin" />
                        {t('common.loading')}
                      </CardBody>
                    ) : visibleTracks.length === 0 ? (
                      <CardBody className="py-10 text-center text-sm text-stone-500 dark:text-zinc-400">
                        {t('dailyDiscovery.filterSavedEmpty')}
                      </CardBody>
                    ) : (
                      <div className="divide-y divide-dashed divide-[#ebe6dd] dark:divide-zinc-800/80">
                        {visibleTracks.map((tr, idx) => {
                          const sideLabel =
                            idx < sideSplitIdx
                              ? `A${idx + 1}`
                              : `B${idx - sideSplitIdx + 1}`;
                          return renderTrackRow(tr, false, sideLabel);
                        })}
                      </div>
                    )}
                  </section>

                  {/* Right: Warm Walnut New-Release Display Shelf (新碟上架 · 实木陈列架) */}
                  <aside className="ts-wood-wall rounded-2xl p-4 sm:p-5 space-y-4 xl:sticky xl:top-5">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="text-[13.5px] font-semibold text-stone-900 dark:text-zinc-100">
                          {t('recordRoom.woodShelfTitle')}
                        </h3>
                        <p className="text-[11px] text-stone-500 dark:text-zinc-400 mt-0.5">
                          {radarTotalCount > 0
                            ? t('recordRoom.woodShelfCount', { count: radarTotalCount })
                            : t('recordRoom.woodShelfEmptyHint')}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setSubTab('radar')}
                        className="text-xs font-medium text-stone-600 dark:text-zinc-300 hover:text-stone-900 dark:hover:text-zinc-100 whitespace-nowrap cursor-pointer"
                      >
                        {t('recordRoom.woodShelfAllLink')}
                      </button>
                    </div>

                    {radarPreviewTracks.length === 0 ? (
                      <div className="py-6 space-y-4 text-center">
                        <div className="text-xs text-stone-500 dark:text-zinc-400">
                          {t('recordRoom.woodShelfEmptyBody')}
                        </div>
                        <div className="ts-wood-shelf" />
                        <Button variant="secondary" size="sm" onClick={() => setSubTab('radar')}>
                          <Radio className="size-3.5" />
                          {t('recordRoom.openReleaseRadar')}
                        </Button>
                      </div>
                    ) : (
                      <div className="space-y-5">
                        {[0, 2].map((startIdx) => {
                          const shelfRow = radarPreviewTracks.slice(startIdx, startIdx + 2);
                          if (shelfRow.length === 0) return null;
                          return (
                            <div key={startIdx}>
                              <div className="grid grid-cols-2 gap-4 px-2">
                                {shelfRow.map((rel) => (
                                  <button
                                    key={rel.id}
                                    type="button"
                                    onClick={() => setSubTab('radar')}
                                    className="flex flex-col items-center text-left group cursor-pointer"
                                  >
                                    <VinylSleeveThumb
                                      size="md"
                                      coverUrl={rel.coverUrl}
                                      title={rel.title}
                                      seed={`${rel.title}:${rel.artists[0] ?? ''}`}
                                      overlay={
                                        <div className="absolute inset-0 z-10 p-2 flex flex-col justify-between bg-gradient-to-t from-black/70 via-black/15 to-transparent">
                                          <span className="ts-kraft-tag self-start text-[9px] font-semibold px-1.5 py-0.5 rounded leading-none">
                                            {rel.releaseDate ? rel.releaseDate.slice(5) : t('recordRoom.newReleaseTag')}
                                          </span>
                                          <div>
                                            <div className="text-[11.5px] font-bold text-white leading-tight line-clamp-1 drop-shadow">
                                              {rel.title}
                                            </div>
                                            <div className="text-[9.5px] text-white/85 truncate mt-0.5">
                                              {rel.artists.join(' / ')}
                                            </div>
                                          </div>
                                        </div>
                                      }
                                    />
                                  </button>
                                ))}
                              </div>
                              <div className="ts-wood-shelf -mt-0.5" />
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </aside>
                </div>
              )}
            </>
            );
          })()}
        </div>
      ) : subTab === 'radar' ? (
        <ReleaseRadarTab accounts={accounts} onNotify={onNotify} />
      ) : subTab === 'curator' ? (
        <AiCuratorTab
          writableAccounts={writableAccounts}
          onNotify={onNotify}
          onBlockTrack={async (title, artist) => {
            try {
              const res = await api.blockDailyDiscoveryTrack(title, artist);
              setConfig((prev) => (prev ? { ...res.config, nextRunAt: prev.nextRunAt } : null));
              onNotify(t('dailyDiscovery.trackBlockedMsg', { title }));
            } catch (err) {
              onNotify(err instanceof Error ? err.message : String(err), true);
            }
          }}
        />
      ) : (
        <div className="space-y-5">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <SegmentedControl<'strategy' | 'artists'>
              value={prefsSubView}
              onChange={setPrefsSubView}
              options={[
                { value: 'strategy', label: t('dailyDiscovery.tabSettings') },
                {
                  value: 'artists',
                  label: `${t('dailyDiscovery.tabArtists')}${artists.length > 0 ? ` (${artists.length})` : ''}`,
                },
              ]}
            />
          </div>

          {prefsSubView === 'artists' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Top Library Artists Affinity List */}
          <Card className="lg:col-span-8">
            <CardHeader
              title={`${t('dailyDiscovery.artistsTitle')} (${artists.length})`}
              description={t('dailyDiscovery.artistsDesc')}
            />
            {artists.length === 0 ? (
              <CardBody>
                <EmptyState
                  illustration={<ArtistVinylEmblem />}
                  title={t('dailyDiscovery.artistsTitle')}
                  description={t('dailyDiscovery.noArtistsYet')}
                />
              </CardBody>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-zinc-800">
                {artists.map((art, idx) => {
                  const pct = Math.min(100, Math.max(6, Math.round((art.affinityScore / maxAffinity) * 100)));
                  return (
                    <div
                      key={`${art.name}-${idx}`}
                      className={cn(
                        'px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3',
                        art.blocked && 'opacity-60 bg-slate-50/50 dark:bg-zinc-950/40',
                      )}
                    >
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-xs font-mono text-slate-400 dark:text-zinc-500 w-5">
                            #{idx + 1}
                          </span>
                          <span className="text-sm font-medium text-slate-900 dark:text-zinc-100">
                            {art.name}
                          </span>
                          <Pill tone="neutral">
                            {t('dailyDiscovery.tracksInLib', { count: art.trackCount })}
                          </Pill>
                          {(art.recentTrackCount ?? 0) > 0 && (
                            <Pill tone="success">
                              {t('dailyDiscovery.recentAddedBadge', {
                                count: art.recentTrackCount ?? 0,
                              })}
                            </Pill>
                          )}
                          {art.starredCount > 0 && (
                            <Pill tone="warning">
                              <Star className="size-3" />
                              {t('dailyDiscovery.starredCount', { count: art.starredCount })}
                            </Pill>
                          )}
                          {art.pinned && (
                            <Pill tone="info">
                              <Pin className="size-3" />
                              {t('dailyDiscovery.pinned')}
                            </Pill>
                          )}
                          {art.blocked && <Pill tone="error">{t('dailyDiscovery.blocked')}</Pill>}
                        </div>
                        <div className="h-1.5 w-full max-w-md rounded-full bg-slate-100 dark:bg-zinc-800 overflow-hidden">
                          <div
                            className={cn(
                              'h-full rounded-full transition-all',
                              art.blocked
                                ? 'bg-stone-300 dark:bg-zinc-700'
                                : art.pinned
                                  ? 'bg-stone-900 dark:bg-zinc-100'
                                  : 'bg-stone-500 dark:bg-zinc-400',
                            )}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                        {art.sampleTitles.length > 0 && (
                          <div className="text-[11px] text-slate-400 dark:text-zinc-500 truncate">
                            {art.sampleTitles.join(' · ')}
                          </div>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <Button
                          variant={art.pinned ? 'primary' : 'secondary'}
                          size="sm"
                          onClick={() => void handlePinArtist(art.name, !art.pinned)}
                        >
                          <Pin className="size-3.5" />
                          {art.pinned ? t('dailyDiscovery.pinned') : t('dailyDiscovery.pin')}
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => void handleBlockArtist(art.name, !art.blocked)}
                          className={
                            art.blocked
                              ? 'text-stone-700 dark:text-zinc-200'
                              : 'text-stone-500 dark:text-zinc-400 hover:text-rose-600 dark:hover:text-rose-400'
                          }
                        >
                          <Ban className="size-3.5" />
                          {art.blocked ? t('dailyDiscovery.unblock') : t('dailyDiscovery.block')}
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </Card>

          {/* Blacklist Sidebar Card */}
          <Card className="lg:col-span-4">
            <CardHeader
              title={t('dailyDiscovery.manualBlockTitle')}
              description={
                totalLibraryTracks > 0
                  ? t('dailyDiscovery.indexedTracks', { count: totalLibraryTracks })
                  : undefined
              }
            />
            <CardBody className="space-y-5">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const name = manualBlockArtist.trim();
                  if (!name) return;
                  setManualBlockArtist('');
                  void handleBlockArtist(name, true);
                }}
                className="flex items-center gap-2"
              >
                <Input
                  value={manualBlockArtist}
                  onChange={(e) => setManualBlockArtist(e.target.value)}
                  placeholder={t('dailyDiscovery.manualBlockPlaceholder')}
                  className="text-xs"
                />
                <Button type="submit" variant="secondary" size="sm" className="shrink-0">
                  <Plus className="size-3.5" />
                  {t('dailyDiscovery.addBlockArtist')}
                </Button>
              </form>

              <div className="space-y-2">
                <div className="text-xs font-medium text-slate-600 dark:text-zinc-300">
                  {t('dailyDiscovery.blockedArtistsLabel', {
                    count: config?.blockedArtists.length ?? 0,
                  })}
                </div>
                {!config || config.blockedArtists.length === 0 ? (
                  <p className="text-xs text-slate-400 dark:text-zinc-500">
                    {t('dailyDiscovery.noBlockedArtists')}
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {config.blockedArtists.map((name) => (
                      <span
                        key={name}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border border-rose-200/80 dark:border-rose-900/50"
                      >
                        <span>{name}</span>
                        <button
                          type="button"
                          onClick={() => void handleBlockArtist(name, false)}
                          className="hover:text-rose-900 dark:hover:text-white cursor-pointer"
                        >
                          <X className="size-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>

              <div className="pt-3 border-t border-slate-100 dark:border-zinc-800 space-y-2">
                <div className="text-xs font-medium text-slate-600 dark:text-zinc-300">
                  {t('dailyDiscovery.blockedTracksLabel', {
                    count: config?.blockedTracks.length ?? 0,
                  })}
                </div>
                {!config || config.blockedTracks.length === 0 ? (
                  <p className="text-xs text-slate-400 dark:text-zinc-500">
                    {t('dailyDiscovery.noBlockedTracks')}
                  </p>
                ) : (
                  <div className="space-y-1.5 max-h-64 overflow-y-auto">
                    {config.blockedTracks.map((bt) => (
                      <div
                        key={bt.key}
                        className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-zinc-950 border border-slate-200/70 dark:border-zinc-800 text-xs"
                      >
                        <span className="truncate text-slate-700 dark:text-zinc-300">
                          {bt.title}
                          {bt.artist ? ` - ${bt.artist}` : ''}
                        </span>
                        <button
                          type="button"
                          onClick={() => void handleUnblockTrack(bt.key)}
                          className="text-slate-400 hover:text-rose-600 cursor-pointer shrink-0"
                        >
                          <X className="size-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </CardBody>
          </Card>
        </div>
          ) : (
        /* Settings & Target Playlists Tab */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Target Playlists Card */}
          <Card className="lg:col-span-6">
            <CardHeader
              title={t('dailyDiscovery.targetsCardTitle')}
              description={t('dailyDiscovery.targetsCardDesc')}
            />
            <CardBody className="space-y-5">
              {writableAccounts.length === 0 ? (
                <p className="text-xs text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/50 rounded-lg p-3">
                  {t('dailyDiscovery.noWritableAccounts')}
                </p>
              ) : (
                <>
                  {/* 1-Click Create Dedicated Playlist */}
                  <div className="p-3.5 rounded-xl bg-stone-50/90 dark:bg-zinc-900/80 border border-stone-200/80 dark:border-zinc-800 space-y-3">
                    <div className="text-xs font-semibold text-stone-900 dark:text-zinc-100">
                      {t('dailyDiscovery.quickCreateTitle')}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <Select
                        value={quickCreateAccountId}
                        onChange={(e) => setQuickCreateAccountId(e.target.value)}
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
                          setQuickCreateMode(e.target.value as DailyDiscoveryTargetMode)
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
                        onChange={(e) => setQuickCreateName(e.target.value)}
                        placeholder={t('dailyDiscovery.quickCreateNamePlaceholder')}
                      />
                      <Button
                        variant="primary"
                        size="sm"
                        disabled={creatingTarget}
                        onClick={() => void handleQuickCreateTarget()}
                        className="shrink-0"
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

                  {/* Or Bind Existing Empty Playlist (0-track custom playlists only) */}
                  <div className="p-3.5 rounded-xl bg-slate-50/70 dark:bg-zinc-950/60 border border-slate-200/80 dark:border-zinc-800 space-y-2.5">
                    <div className="space-y-1">
                      <div className="text-xs font-medium text-slate-700 dark:text-zinc-300">
                        {t('dailyDiscovery.addExistingTarget')}
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-zinc-400 leading-relaxed">
                        {t('dailyDiscovery.addExistingHint')}
                      </p>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <Select
                        value={bindAccountId}
                        onChange={(e) => setBindAccountId(e.target.value)}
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
                        onChange={(e) => setBindPlaylistId(e.target.value)}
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
                      <p className="text-[11px] text-amber-700 dark:text-amber-300 bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200/70 dark:border-amber-900/50 rounded-lg px-2.5 py-2 leading-relaxed">
                        {t('dailyDiscovery.noEligibleEmptyPlaylists')}
                      </p>
                    ) : (
                      <div className="flex items-center justify-between gap-2">
                        <Select
                          value={bindMode}
                          onChange={(e) => setBindMode(e.target.value as 'replace' | 'append')}
                          className="max-w-xs"
                        >
                          <option value="replace">{t('dailyDiscovery.modeReplace')}</option>
                          <option value="append">{t('dailyDiscovery.modeAppend')}</option>
                        </Select>
                        <Button
                          variant="secondary"
                          size="sm"
                          disabled={!bindPlaylistId || bindingTarget}
                          onClick={() => void handleAddExistingTarget()}
                          className="shrink-0"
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
                </>
              )}

              {/* Active Bound Targets */}
              <div className="space-y-2">
                {!config || config.targets.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-zinc-400">
                    {t('dailyDiscovery.noTargets')}
                  </p>
                ) : (
                  config.targets.map((tg) => (
                    <div
                      key={`${tg.accountId}:${tg.playlistId}`}
                      className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-lg border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <PlatformBadge platform={tg.platform} />
                          <span className="text-sm font-medium text-slate-900 dark:text-zinc-100 truncate">
                            {tg.playlistName}
                          </span>
                          {tg.managedByTunesync && (
                            <Pill tone="info">{t('dailyDiscovery.managedBadge')}</Pill>
                          )}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-zinc-400">
                          {tg.accountName || tg.accountId} ·{' '}
                          {tg.mode === 'replace'
                            ? t('dailyDiscovery.modeReplace')
                            : tg.mode === 'daily_new'
                              ? t('dailyDiscovery.modeDailyNew')
                              : t('dailyDiscovery.modeAppend')}
                        </div>
                      </div>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => void handleRemoveTarget(tg.accountId, tg.playlistId)}
                        className="text-slate-400 hover:text-rose-600"
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                    </div>
                  ))
                )}
              </div>
            </CardBody>
          </Card>

          {/* Schedule & Mix Strategy Card */}
          {config && (
            <Card className="lg:col-span-6">
              <CardHeader
                title={t('dailyDiscovery.scheduleCardTitle')}
                action={
                  <Button
                    variant="primary"
                    size="sm"
                    disabled={savingConfig}
                    onClick={() => void handleSaveConfig()}
                  >
                    {savingConfig ? (
                      <Loader2 className="size-3.5 animate-spin" />
                    ) : (
                      <Save className="size-3.5" />
                    )}
                    {t('dailyDiscovery.saveConfig')}
                  </Button>
                }
              />
              <CardBody className="space-y-4">
                <label className="flex items-center gap-2.5 text-sm text-slate-800 dark:text-zinc-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={config.enabled}
                    onChange={(e) => setConfig({ ...config, enabled: e.target.checked })}
                    className="rounded border-stone-300 accent-stone-900 dark:accent-zinc-100"
                  />
                  <span className="font-medium">{t('dailyDiscovery.enableSchedule')}</span>
                </label>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-slate-600 dark:text-zinc-300">
                      {t('dailyDiscovery.scheduleTime')}
                    </label>
                    <TimePicker
                      value={config.scheduleTime}
                      onChange={(val) => setConfig({ ...config, scheduleTime: val })}
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-slate-600 dark:text-zinc-300">
                      {t('dailyDiscovery.trackCount')} ({config.trackCount})
                    </label>
                    <Input
                      type="number"
                      min={5}
                      max={50}
                      value={config.trackCount}
                      onChange={(e) =>
                        setConfig({ ...config, trackCount: Number(e.target.value) || 25 })
                      }
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-slate-600 dark:text-zinc-300">
                      {t('dailyDiscovery.maxPerArtist')} ({config.maxPerArtist})
                    </label>
                    <Input
                      type="number"
                      min={1}
                      max={5}
                      value={config.maxPerArtist}
                      onChange={(e) =>
                        setConfig({ ...config, maxPerArtist: Number(e.target.value) || 2 })
                      }
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-slate-600 dark:text-zinc-300">
                      {t('dailyDiscovery.cooldownDays')} ({config.cooldownDays})
                    </label>
                    <Input
                      type="number"
                      min={1}
                      max={180}
                      value={config.cooldownDays}
                      onChange={(e) =>
                        setConfig({ ...config, cooldownDays: Number(e.target.value) || 30 })
                      }
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-slate-600 dark:text-zinc-300">
                      {t('dailyDiscovery.minArtistTracks')} ({config.minArtistTracks})
                    </label>
                    <Input
                      type="number"
                      min={1}
                      max={20}
                      value={config.minArtistTracks}
                      onChange={(e) =>
                        setConfig({ ...config, minArtistTracks: Number(e.target.value) || 2 })
                      }
                    />
                  </div>
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <label
                        htmlFor="daily-explore-ratio"
                        className="text-xs font-medium text-slate-600 dark:text-zinc-300"
                      >
                        {t('dailyDiscovery.exploreRatio')}
                      </label>
                      <span className="inline-flex items-center px-1.5 py-0.5 rounded-md bg-stone-100 dark:bg-zinc-800 text-stone-800 dark:text-zinc-200 text-[11px] font-mono font-semibold tabular-nums leading-none">
                        {config.exploreRatio}%
                      </span>
                    </div>
                    <div className="h-9 flex flex-col justify-center">
                      <div className="relative h-5 flex items-center">
                        <div className="w-full h-1.5 rounded-full bg-stone-200 dark:bg-zinc-800 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-stone-900 dark:bg-zinc-100 transition-[width] duration-75"
                            style={{
                              width: `${Math.max(0, Math.min(100, (config.exploreRatio / 80) * 100))}%`,
                            }}
                          />
                        </div>
                        <div
                          className="pointer-events-none absolute top-1/2 -translate-y-1/2 -translate-x-1/2 size-4 rounded-full bg-white dark:bg-zinc-900 border-2 border-stone-900 dark:border-zinc-100 shadow-sm transition-[left] duration-75"
                          style={{
                            left: `${Math.max(0, Math.min(100, (config.exploreRatio / 80) * 100))}%`,
                          }}
                        />
                        <input
                          id="daily-explore-ratio"
                          type="range"
                          min={0}
                          max={80}
                          step={5}
                          value={config.exploreRatio}
                          onChange={(e) =>
                            setConfig({ ...config, exploreRatio: Number(e.target.value) })
                          }
                          className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                        />
                      </div>
                      <div className="flex items-center justify-between text-[10px] font-mono text-slate-400 dark:text-zinc-500 leading-none select-none">
                        <span>0%</span>
                        <span>40%</span>
                        <span>80%</span>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="pt-2 border-t border-slate-100 dark:border-zinc-800 space-y-2.5">
                  <div className="space-y-1.5">
                    <label className="flex items-start gap-2.5 text-xs text-slate-700 dark:text-zinc-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={config.useAiExplore}
                        onChange={(e) => setConfig({ ...config, useAiExplore: e.target.checked })}
                        className="mt-0.5 rounded border-stone-300 accent-stone-900 dark:accent-zinc-100"
                      />
                      <span>{t('dailyDiscovery.useAiExplore')}</span>
                    </label>
                    {config.useAiExplore && aiSettings && (
                      <div className="pl-6">
                        {aiSettings.routing?.discovery === 'openai_compatible' &&
                        aiSettings.cloud?.enabled ? (
                          <p className="text-[11px] text-emerald-700 dark:text-emerald-300 bg-emerald-50/80 dark:bg-emerald-950/30 border border-emerald-200/70 dark:border-emerald-900/50 rounded-md px-2.5 py-1.5">
                            {t('dailyDiscovery.aiEngineCloud', {
                              model: aiSettings.cloud.model || aiSettings.model,
                            })}
                          </p>
                        ) : aiSettings.routing?.discovery === 'ollama' &&
                          aiSettings.ollama?.enabled ? (
                          <p className="text-[11px] text-amber-700 dark:text-amber-300 bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200/70 dark:border-amber-900/50 rounded-md px-2.5 py-1.5">
                            {t('dailyDiscovery.aiEngineOllama', {
                              model: aiSettings.ollama.model || aiSettings.model,
                            })}
                          </p>
                        ) : (
                          <p className="text-[11px] text-slate-600 dark:text-zinc-400 bg-slate-50 dark:bg-zinc-950 border border-slate-200/80 dark:border-zinc-800 rounded-md px-2.5 py-1.5">
                            {t('dailyDiscovery.aiEngineUnassigned')}
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                  <label className="flex items-start gap-2.5 text-xs text-slate-700 dark:text-zinc-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={config.preferStudioOnly}
                      onChange={(e) =>
                        setConfig({ ...config, preferStudioOnly: e.target.checked })
                      }
                      className="mt-0.5 rounded border-stone-300 accent-stone-900 dark:accent-zinc-100"
                    />
                    <span>{t('dailyDiscovery.preferStudioOnly')}</span>
                  </label>

                  <label className="flex items-start gap-2.5 text-xs text-slate-700 dark:text-zinc-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={config.weeklyRotation}
                      onChange={(e) =>
                        setConfig({ ...config, weeklyRotation: e.target.checked })
                      }
                      className="mt-0.5 rounded border-stone-300 accent-stone-900 dark:accent-zinc-100"
                    />
                    <span>{t('dailyDiscovery.weeklyRotationDesc')}</span>
                  </label>

                  {rules.length > 0 && (
                    <div className="pt-2 border-t border-slate-100 dark:border-zinc-800 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <div className="text-xs font-medium text-slate-700 dark:text-zinc-300">
                          {t('dailyDiscovery.sourceScopeTitle')}
                        </div>
                        {config.sourceRuleIds.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setConfig({ ...config, sourceRuleIds: [] })}
                            className="text-[11px] text-stone-600 dark:text-zinc-300 hover:text-stone-900 dark:hover:text-zinc-100 hover:underline cursor-pointer"
                          >
                            {t('dailyDiscovery.sourceScopeAll')}
                          </button>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-zinc-400">
                        {t('dailyDiscovery.sourceScopeHint')}
                      </p>
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <button
                          type="button"
                          onClick={() => setConfig({ ...config, sourceRuleIds: [] })}
                          className={cn(
                            'px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors cursor-pointer',
                            config.sourceRuleIds.length === 0
                              ? 'bg-stone-900 text-white border-stone-900 dark:bg-zinc-100 dark:text-zinc-900 dark:border-zinc-100 shadow-2xs'
                              : 'bg-white dark:bg-zinc-900 text-stone-700 dark:text-zinc-300 border-stone-200 dark:border-zinc-800 hover:border-stone-400 dark:hover:border-zinc-600',
                          )}
                        >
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
                                setConfig({ ...config, sourceRuleIds: next });
                              }}
                              className={cn(
                                'px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors cursor-pointer',
                                active
                                  ? 'bg-stone-900 text-white border-stone-900 dark:bg-zinc-100 dark:text-zinc-900 dark:border-zinc-100 shadow-2xs'
                                  : 'bg-white dark:bg-zinc-900 text-stone-700 dark:text-zinc-300 border-stone-200 dark:border-zinc-800 hover:border-stone-400 dark:hover:border-zinc-600',
                              )}
                            >
                              {r.name}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              </CardBody>
            </Card>
          )}
        </div>
          )}
        </div>
      )}

      {/* Save Track to Permanent Playlist Modal */}
      <Modal
        open={Boolean(saveTargetTrack)}
        onClose={() => !savingTrack && setSaveTargetTrack(null)}
        title={t('dailyDiscovery.saveModalTitle')}
      >
        {saveTargetTrack && (
          <div className="space-y-4">
            <p className="text-xs text-slate-600 dark:text-zinc-300">
              {t('dailyDiscovery.saveModalDesc', {
                title: saveTargetTrack.title,
                artist: saveTargetTrack.artists.join(' / '),
              })}
            </p>
            <div className="space-y-3">
              <div className="space-y-1">
                <label className="text-xs font-medium text-slate-600 dark:text-zinc-300">
                  {t('dailyDiscovery.selectTargetAccount')}
                </label>
                <Select
                  value={saveAccountId}
                  onChange={(e) => setSaveAccountId(e.target.value)}
                >
                  {writableAccounts.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.displayName} ({acc.platform})
                    </option>
                  ))}
                </Select>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-slate-600 dark:text-zinc-300">
                  {t('dailyDiscovery.selectTargetPlaylist')}
                </label>
                <Select
                  value={savePlaylistId}
                  disabled={loadingSavePlaylists || savePlaylists.length === 0}
                  onChange={(e) => setSavePlaylistId(e.target.value)}
                >
                  {savePlaylists.map((pl) => (
                    <option key={pl.id} value={pl.id}>
                      {pl.name}
                      {typeof pl.trackCount === 'number' ? ` (${pl.trackCount})` : ''}
                    </option>
                  ))}
                </Select>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button
                variant="secondary"
                size="sm"
                disabled={savingTrack}
                onClick={() => setSaveTargetTrack(null)}
              >
                {t('common.cancel')}
              </Button>
              <Button
                variant="primary"
                size="sm"
                disabled={savingTrack || !savePlaylistId}
                onClick={() => void handleConfirmSaveTrack()}
              >
                {savingTrack ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  <BookmarkPlus className="size-3.5" />
                )}
                {savingTrack ? t('dailyDiscovery.saving') : t('dailyDiscovery.confirmSave')}
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
