import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Ban,
  BookmarkCheck,
  BookmarkPlus,
  Calendar,
  Check,
  Clock,
  Compass,
  Disc3,
  ExternalLink,
  EyeOff,
  Loader2,
  Music2,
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
import {
  Button,
  Card,
  CardBody,
  CardHeader,
  EmptyState,
  Input,
  Modal,
  PageHeader,
  PageTabs,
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
  }, []);

  useEffect(() => () => stopPreview(), [stopPreview]);

  const togglePreview = useCallback(
    (track: DailyDiscoveryTrackDto) => {
      if (!track.previewUrl) return;
      if (playingTrackId === track.id) {
        stopPreview();
        return;
      }
      if (!audioRef.current) {
        audioRef.current = new Audio();
        audioRef.current.onended = () => setPlayingTrackId(null);
      }
      audioRef.current.src = track.previewUrl;
      void audioRef.current.play().catch(() => setPlayingTrackId(null));
      setPlayingTrackId(track.id);
    },
    [playingTrackId, stopPreview],
  );

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [cfgRes, histRes, artRes, aiRes] = await Promise.all([
        api.getDailyDiscoveryConfig(),
        api.getDailyDiscoveryHistory({ limit: 45 }),
        api.getDailyDiscoveryArtists(80),
        api.getAiSettings().catch(() => null),
      ]);
      setConfig(cfgRes);
      setFocusPromptDraft(cfgRes.focusPrompt ?? '');
      setManualTrackCount((prev) => (prev === 25 && cfgRes.trackCount ? cfgRes.trackCount : prev));
      if (aiRes) setAiSettings(aiRes);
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
    if (kind === 'FAVORITE_ARTIST') {
      return <Pill tone="info">{t('dailyDiscovery.sourceFavorite')}</Pill>;
    }
    if (kind === 'AI_EXPLORE') {
      return (
        <Pill tone="warning">
          <Sparkles className="size-3" />
          {t('dailyDiscovery.sourceAi')}
        </Pill>
      );
    }
    return <Pill tone="success">{t('dailyDiscovery.sourceSimilar')}</Pill>;
  };

  const renderTrackRow = (tr: DailyDiscoveryTrackDto, showDate = false) => {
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
        className="px-4 py-3 flex flex-col sm:flex-row sm:items-center gap-3 hover:bg-slate-50/80 dark:hover:bg-zinc-800/40 transition-colors"
      >
        <div className="flex items-center gap-3 min-w-0 flex-1">
          <span className="w-6 text-xs font-mono text-slate-400 dark:text-zinc-500 text-right shrink-0">
            {showDate ? tr.runDate.slice(5) : String(tr.position).padStart(2, '0')}
          </span>
          <div className="relative size-11 rounded-lg overflow-hidden bg-slate-100 dark:bg-zinc-800 border border-slate-200/80 dark:border-zinc-700/80 shrink-0 flex items-center justify-center">
            {tr.coverUrl ? (
              <img
                src={tr.coverUrl}
                alt={tr.title}
                className="size-full object-cover"
                loading="lazy"
              />
            ) : (
              <Music2 className="size-5 text-slate-400 dark:text-zinc-500" />
            )}
            {tr.previewUrl && (
              <button
                type="button"
                onClick={() => togglePreview(tr)}
                title={isPlaying ? t('dailyDiscovery.stopPreview') : t('dailyDiscovery.playPreview')}
                className={cn(
                  'absolute inset-0 flex items-center justify-center bg-black/45 text-white transition-opacity cursor-pointer',
                  isPlaying ? 'opacity-100' : 'opacity-0 hover:opacity-100',
                )}
              >
                {isPlaying ? <Pause className="size-4" /> : <Play className="size-4 ml-0.5" />}
              </button>
            )}
          </div>

          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-sm font-medium text-slate-900 dark:text-zinc-100 truncate">
                {tr.title}
              </span>
              {renderSourceBadge(tr.sourceKind)}
            </div>
            <div className="text-xs text-slate-600 dark:text-zinc-300 flex items-center gap-2 flex-wrap">
              <span className="font-medium">{tr.artists.join(' / ')}</span>
              {tr.album && (
                <>
                  <span className="text-slate-300 dark:text-zinc-600">·</span>
                  <span className="truncate max-w-[240px] text-slate-500 dark:text-zinc-400">
                    {tr.album}
                  </span>
                </>
              )}
              {tr.durationMs ? (
                <>
                  <span className="text-slate-300 dark:text-zinc-600">·</span>
                  <span className="font-mono text-slate-400 dark:text-zinc-500">
                    {formatDuration(tr.durationMs)}
                  </span>
                </>
              ) : null}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-zinc-400 flex items-center gap-2 flex-wrap">
              <span>{tr.reason}</span>
              {linkEntries.map(([plat, link]) => {
                const href = getPlatformExternalUrl(plat, link.trackId, link.url);
                if (!href) return null;
                return (
                  <a
                    key={plat}
                    href={href}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-0.5 text-stone-600 dark:text-zinc-300 hover:text-stone-900 dark:hover:text-zinc-100 hover:underline"
                  >
                    <PlatformBadge platform={plat} />
                    <ExternalLink className="size-2.5" />
                  </a>
                );
              })}
            </div>
          </div>
        </div>

        {savedByPlatform.length > 0 && (
          <div className="flex items-center gap-2 shrink-0 sm:pr-2">
            <span className="text-[11px] text-slate-400 dark:text-zinc-500 whitespace-nowrap">
              {t('dailyDiscovery.savedOnLabel')}
            </span>
            <div className="flex items-center -space-x-1.5">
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
                    className="relative inline-flex items-center justify-center size-6 rounded-full bg-white dark:bg-zinc-900 border border-slate-200/90 dark:border-zinc-700/90 ring-2 ring-white dark:ring-zinc-900 hover:z-10 hover:scale-110 transition-transform"
                  >
                    <PlatformLogo platform={entry.platform} className="size-3.5" />
                  </span>
                );
              })}
            </div>
          </div>
        )}

        <div className="flex items-center gap-1.5 shrink-0 sm:pl-2">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setSaveTargetTrack(tr)}
            title={isSaved ? t('dailyDiscovery.savedBtnTitle') : undefined}
          >
            {isSaved ? (
              <>
                <BookmarkCheck className="size-3.5 text-emerald-600 dark:text-emerald-400" />
                {t('dailyDiscovery.savedBtnLabel')}
              </>
            ) : (
              <>
                <BookmarkPlus className="size-3.5" />
                {t('dailyDiscovery.saveToPlaylist')}
              </>
            )}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => void handleDislikeTrack(tr)}
            title={t('dailyDiscovery.dislikeTrack')}
            className="text-slate-500 dark:text-zinc-400 hover:text-amber-600 dark:hover:text-amber-400"
          >
            <EyeOff className="size-3.5" />
            <span className="hidden xl:inline">{t('dailyDiscovery.dislikeTrack')}</span>
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => void handleBlockArtist(tr.artists[0] ?? tr.seedArtist, true)}
            title={t('dailyDiscovery.blockArtist')}
            className="text-slate-500 dark:text-zinc-400 hover:text-rose-600 dark:hover:text-rose-400"
          >
            <Ban className="size-3.5" />
            <span className="hidden xl:inline">{t('dailyDiscovery.blockArtist')}</span>
          </Button>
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

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('dailyDiscovery.title')}
        description={t('dailyDiscovery.subtitle')}
        actions={
          subTab === 'today' && todayView === 'official' ? undefined : (
            <div className="flex items-center gap-2 flex-wrap">
              <div className="w-[96px] shrink-0" title={t('dailyDiscovery.trackCount')}>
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
              <Button
                variant="secondary"
                size="sm"
                disabled={generating}
                onClick={() => void handleGenerate(false)}
              >
                <Sparkles className="size-3.5" />
                {t('dailyDiscovery.generateLocalOnly')}
              </Button>
              <Button
                variant="primary"
                size="sm"
                disabled={generating}
                onClick={() => void handleGenerate(true)}
              >
                {generating ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="size-3.5" />
                )}
                {generating
                  ? t('dailyDiscovery.generating')
                  : runs.length > 0
                    ? t('dailyDiscovery.refreshToday')
                    : t('dailyDiscovery.generateNow')}
              </Button>
            </div>
          )
        }
      />

      <PageTabs<DiscoveryTab>
        value={subTab}
        onChange={setSubTab}
        ariaLabel={t('dailyDiscovery.title')}
        options={[
          {
            value: 'today',
            label: t('dailyDiscovery.tabToday'),
            icon: Compass,
            badge: runs.length || undefined,
          },
          {
            value: 'radar',
            label: t('dailyDiscovery.tabRadar'),
            icon: Radio,
          },
          {
            value: 'curator',
            label: t('dailyDiscovery.tabCurator'),
            icon: Wand2,
          },
          {
            value: 'settings',
            label: t('dailyDiscovery.tabPreferences'),
            icon: Settings2,
            badge: config?.targets.length || undefined,
          },
        ]}
      />

      {loading ? (
        <Card>
          <CardBody className="py-16 flex items-center justify-center gap-2 text-sm text-slate-500 dark:text-zinc-400">
            <Loader2 className="size-4 animate-spin" />
            {t('common.loading')}
          </CardBody>
        </Card>
      ) : subTab === 'today' ? (
        <div className="space-y-5">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <SegmentedControl<'ai' | 'official'>
              value={todayView}
              onChange={setTodayView}
              options={[
                {
                  value: 'ai',
                  label: (
                    <span className="inline-flex items-center gap-1.5">
                      <Sparkles className="size-3.5" />
                      {t('dailyMix.modeAi')}
                    </span>
                  ),
                },
                {
                  value: 'official',
                  label: (
                    <span className="inline-flex items-center gap-1.5">
                      <Disc3 className="size-3.5" />
                      {t('dailyMix.modeOfficial')}
                    </span>
                  ),
                },
              ]}
            />
          </div>

          {todayView === 'official' ? (
            <DailyMixPanel accounts={accounts} onNotify={onNotify} />
          ) : (
            <>
          {/* Lightweight Stage Taste Direction, Obscurity & Weekly Rotation Bar */}
          {config && (
            <Card>
              <CardBody className="space-y-3 py-3.5">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-xs font-medium text-slate-500 dark:text-zinc-400 shrink-0">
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

                <div className="flex flex-wrap items-center gap-x-4 gap-y-2.5 pt-2.5 border-t border-slate-100 dark:border-zinc-800">
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="text-xs text-slate-500 dark:text-zinc-400 shrink-0">
                      {t('dailyDiscovery.obscurityLabel')}:
                    </span>
                    <div className="inline-flex items-center rounded-lg border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-950 p-0.5">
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
                                ? 'bg-slate-900 dark:bg-zinc-100 text-white dark:text-zinc-900 shadow-xs'
                                : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200',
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
                    <span className="text-xs text-slate-500 dark:text-zinc-400 shrink-0">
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
                          className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-zinc-200 cursor-pointer"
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

                <div className="flex flex-wrap items-center gap-2 pt-2.5 border-t border-slate-100 dark:border-zinc-800">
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
              </CardBody>
            </Card>
          )}

          {/* Archive Date Strip + Global History Search */}
          <Card>
            <CardBody className="space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-xs font-medium text-slate-600 dark:text-zinc-300">
                  <Calendar className="size-4 text-stone-500 dark:text-zinc-400" />
                  <span>{t('dailyDiscovery.historyDates')}</span>
                  {config?.enabled && config.nextRunAt && (
                    <Pill tone="info">
                      <Clock className="size-3" />
                      {t('dailyDiscovery.nextRunAt', { time: formatRunDateTime(config.nextRunAt) })}
                    </Pill>
                  )}
                </div>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void handleSearchHistory(searchInput);
                  }}
                  className="flex items-center gap-2 w-full sm:w-80"
                >
                  <div className="relative flex-1">
                    <Search className="size-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <Input
                      value={searchInput}
                      onChange={(e) => setSearchInput(e.target.value)}
                      placeholder={t('dailyDiscovery.searchHistoryPlaceholder')}
                      className="pl-8 h-8 text-xs"
                    />
                  </div>
                  {matchedTracks && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setSearchInput('');
                        setMatchedTracks(null);
                      }}
                    >
                      <X className="size-3.5" />
                    </Button>
                  )}
                  <Button type="submit" variant="secondary" size="sm" disabled={searchingHistory}>
                    {searchingHistory ? <Loader2 className="size-3.5 animate-spin" /> : <Search className="size-3.5" />}
                  </Button>
                </form>
              </div>

              {runs.length > 0 && (() => {
                const dateCounts = new Map<string, number>();
                for (const r of runs) {
                  dateCounts.set(r.runDate, (dateCounts.get(r.runDate) ?? 0) + 1);
                }
                return (
                  <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                    {runs.map((r) => {
                      const active = !matchedTracks && selectedRun?.id === r.id;
                      const showTime = (dateCounts.get(r.runDate) ?? 0) > 1;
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
                            'inline-flex items-center rounded-lg text-xs font-medium whitespace-nowrap border transition-colors shrink-0 overflow-hidden',
                            active
                              ? 'bg-stone-900 text-white border-stone-900 dark:bg-zinc-100 dark:text-zinc-900 dark:border-zinc-100 shadow-2xs'
                              : 'bg-white dark:bg-zinc-900 text-stone-700 dark:text-zinc-300 border-stone-200 dark:border-zinc-800 hover:border-stone-400 dark:hover:border-zinc-600',
                          )}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setMatchedTracks(null);
                              void handleSelectRun(r.id);
                            }}
                            className="inline-flex items-center gap-1.5 pl-3 pr-2 py-1.5 leading-none cursor-pointer"
                          >
                            <span className="font-mono tabular-nums leading-none">
                              {r.runDate}
                              {timeStr ? ` ${timeStr}` : ''}
                            </span>
                            <span
                              className={cn(
                                'inline-flex items-center justify-center px-1.5 h-4 rounded text-[11px] font-mono tabular-nums leading-none',
                                active
                                  ? 'bg-white/20 dark:bg-zinc-900/15 text-white dark:text-zinc-900'
                                  : 'bg-stone-100 dark:bg-zinc-800 text-stone-500 dark:text-zinc-400',
                              )}
                            >
                              {r.trackCount}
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
                              'pr-2 pl-1 py-1.5 inline-flex items-center justify-center transition-colors cursor-pointer',
                              active
                                ? 'text-stone-300 hover:text-white dark:text-zinc-500 dark:hover:text-zinc-900'
                                : 'text-stone-400 hover:text-rose-600 dark:hover:text-rose-400',
                            )}
                          >
                            <X className="size-3" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                );
              })()}
            </CardBody>
          </Card>

          {/* Search Matches View OR Selected Daily Run View */}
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
                <div className="divide-y divide-slate-100 dark:divide-zinc-800">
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
          ) : (() => {
            const allRunTracks = selectedRun.tracks ?? [];
            const savedCount = allRunTracks.filter((tr) => tr.savedToPlaylists.length > 0).length;
            const unsavedCount = allRunTracks.length - savedCount;
            const visibleTracks =
              savedFilter === 'saved'
                ? allRunTracks.filter((tr) => tr.savedToPlaylists.length > 0)
                : savedFilter === 'unsaved'
                  ? allRunTracks.filter((tr) => tr.savedToPlaylists.length === 0)
                  : allRunTracks;

            const heroCovers = allRunTracks
              .map((tr) => tr.coverUrl)
              .filter((u): u is string => Boolean(u))
              .slice(0, 4);

            return (
            <Card>
              <div className="px-5 py-4 border-b border-stone-200/75 dark:border-zinc-800/80 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div className="flex items-center gap-3.5 min-w-0">
                  {heroCovers.length > 0 && (
                    <div className="hidden sm:flex items-center -space-x-2.5 shrink-0">
                      {heroCovers.map((url, idx) => (
                        <img
                          key={`${url}:${idx}`}
                          src={url}
                          alt=""
                          loading="lazy"
                          referrerPolicy="no-referrer"
                          className="size-10 rounded-lg object-cover ring-2 ring-white dark:ring-zinc-900 shadow-xs bg-stone-100 dark:bg-zinc-800"
                        />
                      ))}
                    </div>
                  )}
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-[11px] font-mono tracking-wide text-stone-400 dark:text-zinc-500">
                        {selectedRun.runDate}
                      </span>
                      {selectedRun.themeLabel && (
                        <>
                          <span className="text-stone-300 dark:text-zinc-700 text-xs">·</span>
                          <span className="text-xs font-medium text-stone-700 dark:text-zinc-200">
                            {selectedRun.themeLabel}
                          </span>
                        </>
                      )}
                      {selectedRun.aiUsed && (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-stone-100 dark:bg-zinc-800 text-[10.5px] font-medium text-stone-600 dark:text-zinc-300">
                          <Sparkles className="size-2.5" />
                          {t('dailyDiscovery.aiBadge')}
                        </span>
                      )}
                    </div>
                    <h2 className="text-[15px] font-semibold text-stone-900 dark:text-zinc-100 truncate">
                      {t('dailyDiscovery.title')}
                    </h2>
                    {selectedRun.summary && (
                      <p className="text-xs text-stone-500 dark:text-zinc-400 leading-relaxed max-w-2xl">
                        {selectedRun.summary}
                      </p>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-1.5 flex-wrap shrink-0">
                  <Pill tone="neutral">
                    {t('dailyDiscovery.statTracks', { count: selectedRun.trackCount })}
                  </Pill>
                  <Pill tone="info">
                    {t('dailyDiscovery.statFamiliar', { count: selectedRun.familiarArtistCount })}
                  </Pill>
                  <Pill tone="success">
                    {t('dailyDiscovery.statExplore', { count: selectedRun.exploreArtistCount })}
                  </Pill>
                  {savedCount > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        setSavedFilter((prev) => (prev === 'saved' ? 'all' : 'saved'))
                      }
                      title={t('dailyDiscovery.filterSavedTip')}
                      aria-pressed={savedFilter === 'saved'}
                      className={cn(
                        'inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11.5px] font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer',
                        savedFilter === 'saved'
                          ? 'bg-stone-900 dark:bg-zinc-100 text-white dark:text-zinc-900'
                          : 'bg-emerald-50/80 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100/80 dark:hover:bg-emerald-900/60',
                      )}
                    >
                      <Check className="size-3" />
                      {t('dailyDiscovery.statSaved', { count: savedCount })}
                    </button>
                  )}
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

              {(selectedRun.pushedTargets.length > 0 || savedCount > 0) && (
                <div className="px-5 py-2.5 bg-slate-50/70 dark:bg-zinc-950/60 border-b border-slate-100 dark:border-zinc-800 flex items-center justify-between gap-3 flex-wrap text-xs">
                  <div className="flex items-center gap-2 flex-wrap">
                    {selectedRun.pushedTargets.length > 0 && (
                      <>
                        <span className="text-slate-500 dark:text-zinc-400">
                          {t('dailyDiscovery.pushSummary')}
                        </span>
                        {selectedRun.pushedTargets.map((pt, idx) => (
                          <span
                            key={`${pt.accountId}:${pt.playlistId}:${idx}`}
                            className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900"
                          >
                            <PlatformBadge platform={pt.platform} />
                            <span className="font-medium text-slate-800 dark:text-zinc-200">
                              {pt.playlistName}
                            </span>
                            {pt.status === 'FAILED' ? (
                              <span className="text-rose-600 dark:text-rose-400" title={pt.error}>
                                {t('dailyDiscovery.pushFailed')}
                              </span>
                            ) : (
                              <span className="text-emerald-600 dark:text-emerald-400 font-mono">
                                {t('dailyDiscovery.pushAdded', { count: pt.addedCount })}
                              </span>
                            )}
                          </span>
                        ))}
                      </>
                    )}
                  </div>

                  {savedCount > 0 && (
                    <div className="inline-flex items-center rounded-lg border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-0.5 gap-0.5">
                      {(
                        [
                          {
                            key: 'all',
                            label: t('dailyDiscovery.filterAll', { count: allRunTracks.length }),
                          },
                          {
                            key: 'saved',
                            label: t('dailyDiscovery.filterSaved', { count: savedCount }),
                          },
                          {
                            key: 'unsaved',
                            label: t('dailyDiscovery.filterUnsaved', { count: unsavedCount }),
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
                              'px-2.5 py-1 rounded-md text-[11.5px] font-medium transition-colors cursor-pointer',
                              active
                                ? 'bg-slate-900 dark:bg-zinc-100 text-white dark:text-zinc-900 shadow-xs'
                                : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-100 hover:bg-slate-100/80 dark:hover:bg-zinc-800/80',
                            )}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {loadingRunId === selectedRun.id ? (
                <CardBody className="py-12 flex items-center justify-center gap-2 text-sm text-slate-500">
                  <Loader2 className="size-4 animate-spin" />
                  {t('common.loading')}
                </CardBody>
              ) : visibleTracks.length === 0 ? (
                <CardBody className="py-10 text-center text-sm text-slate-500 dark:text-zinc-400">
                  {t('dailyDiscovery.filterSavedEmpty')}
                </CardBody>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-zinc-800">
                  {visibleTracks.map((tr) => renderTrackRow(tr, false))}
                </div>
              )}
            </Card>
            );
          })()}
            </>
          )}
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
