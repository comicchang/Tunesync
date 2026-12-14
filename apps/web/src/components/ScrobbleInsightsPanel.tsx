import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  Disc3,
  ExternalLink,
  ListMusic,
  Play,
  PlugZap,
  RefreshCw,
  Settings2,
} from 'lucide-react';
import {
  isVideoPlatform,
  type Platform,
  type PlatformAccountDto,
  type PlaylistSummary,
  type ScrobbleOverviewDto,
  type ScrobbleProvider,
  type ScrobbleRange,
  type ScrobbleSettingsDto,
  type ScrobbleSyncPlaylistResultDto,
  type VideoMatchOptions,
} from '@tunesync/shared';
import { api } from '../api';
import { useI18n } from '../lib/i18n';
import { getPlatformLabel } from './Badges';
import { EChartBox, useIsDarkTheme, type TelemetryChartOption } from './EChartBox';
import { InsightsSpectrumEmblem } from './EmptyIllustrations';
import { PlatformLogo } from './PlatformLogos';
import {
  DEFAULT_VIDEO_MATCH_OPTIONS,
  VideoMatchOptionsPanel,
} from './VideoMatchOptionsPanel';
import {
  AlertBanner,
  AudioEqualizer,
  Button,
  EmptyState,
  FormField,
  Input,
  Modal,
  SegmentedControl,
  Select,
  cn,
  type SelectOption,
} from './ui';

interface ScrobbleInsightsPanelProps {
  accounts: PlatformAccountDto[];
  onNotify: (msg: string, isError?: boolean) => void;
}

const CREATE_NEW_PLAYLIST_VALUE = '__create_new__';

function normalizeTrackKey(title: string, artist: string): string {
  const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');
  return `${norm(title)}::${norm(artist)}`;
}

function getMonogram(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return '?';
  return trimmed.charAt(0).toUpperCase();
}

function formatClock(ts: number): string {
  return new Date(ts).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

function formatDateTagIfNotToday(ts: number): string | null {
  const date = new Date(ts);
  const now = new Date();
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();
  if (sameDay) return null;
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${m}-${d}`;
}

const VINYL_LABEL_ACCENTS = [
  'bg-[#d85a2b] text-[#faf8f4]',
  'bg-[#26664c] text-[#faf8f4]',
  'bg-[#c2842a] text-[#faf8f4]',
] as const;

function ArtistMonogramDisc({
  name,
  rankIndex,
  size = 'lg',
}: {
  name: string;
  rankIndex: number;
  size?: 'lg' | 'sm';
}) {
  const initial = getMonogram(name);

  if (size === 'sm') {
    return (
      <span
        aria-hidden="true"
        className="size-7 rounded-full bg-[#faf8f4] dark:bg-zinc-800/90 border border-[#e7e2d8] dark:border-zinc-700 text-[#1c1917] dark:text-zinc-200 grid place-items-center shrink-0 text-[11px] font-mono font-bold select-none"
      >
        {initial}
      </span>
    );
  }

  const labelTone = VINYL_LABEL_ACCENTS[rankIndex] ?? 'bg-stone-800 text-stone-100';

  return (
    <div className="relative size-[92px] sm:size-[100px] shrink-0 select-none" aria-hidden="true">
      {/* Matte grooved 12" vinyl disc with tactile studio center monogram label */}
      <div
        className="size-full rounded-full ts-vinyl-rotor relative shadow-[0_10px_24px_rgba(28,25,23,0.2)] ring-1 ring-black/25 dark:ring-white/10"
        style={{
          background:
            'radial-gradient(circle at 50% 50%, #1c1917 0%, #1c1917 44%, #2c2826 46%, #141312 49%, #262321 64%, #151413 67%, #252220 81%, #131211 84%, #1f1d1b 96%, #100f0e 100%)',
        }}
      >
        <div
          className="absolute inset-0 rounded-full opacity-35 pointer-events-none"
          style={{
            background:
              'conic-gradient(from 40deg, transparent 0deg, rgba(255,255,255,0.28) 26deg, transparent 58deg, transparent 185deg, rgba(255,255,255,0.22) 215deg, transparent 250deg)',
          }}
        />
        <div className="absolute inset-0 grid place-items-center">
          <div
            className={cn(
              'size-[46px] sm:size-[50px] rounded-full ring-2 ring-stone-900/90 shadow-inner grid place-items-center relative',
              labelTone,
            )}
          >
            <span className="text-[17px] font-bold tracking-tight leading-none">{initial}</span>
            <span className="absolute bottom-1.5 size-1 rounded-full bg-black/35" />
          </div>
        </div>
      </div>
    </div>
  );
}

function ScrobbleSkeleton() {
  return (
    <div className="space-y-5 animate-pulse">
      <div className="h-14 rounded-2xl bg-white dark:bg-zinc-900 border border-[#e7e2d8] dark:border-zinc-800" />
      <div className="h-24 rounded-2xl bg-white dark:bg-zinc-900 border border-[#e7e2d8] dark:border-zinc-800" />
      <div className="grid grid-cols-1 lg:grid-cols-[1.22fr_1fr] gap-5">
        <div className="h-96 rounded-2xl bg-white dark:bg-zinc-900 border border-[#e7e2d8] dark:border-zinc-800" />
        <div className="h-96 rounded-2xl bg-white dark:bg-zinc-900 border border-[#e7e2d8] dark:border-zinc-800" />
      </div>
      <div className="grid grid-cols-1 xl:grid-cols-[1.22fr_1fr] gap-5">
        <div className="h-80 rounded-2xl bg-white dark:bg-zinc-900 border border-[#e7e2d8] dark:border-zinc-800" />
        <div className="h-80 rounded-2xl bg-white dark:bg-zinc-900 border border-[#e7e2d8] dark:border-zinc-800" />
      </div>
    </div>
  );
}

export function ScrobbleInsightsPanel({ accounts, onNotify }: ScrobbleInsightsPanelProps) {
  const { t, locale, isEn } = useI18n();
  const isDark = useIsDarkTheme();

  const [settings, setSettings] = useState<ScrobbleSettingsDto | null>(null);
  const [configExpanded, setConfigExpanded] = useState(false);

  const [provider, setProvider] = useState<ScrobbleProvider>('listenbrainz');
  const [lbUsername, setLbUsername] = useState('');
  const [lbToken, setLbToken] = useState('');
  const [lfmUsername, setLfmUsername] = useState('');
  const [lfmApiKey, setLfmApiKey] = useState('');
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);

  const [range, setRange] = useState<ScrobbleRange>('1month');
  const [overview, setOverview] = useState<ScrobbleOverviewDto | null>(null);
  const [loadingOverview, setLoadingOverview] = useState(false);
  const [overviewError, setOverviewError] = useState<string | null>(null);
  const [showAllTracks, setShowAllTracks] = useState(false);

  // Sync playlist modal state
  const [syncModalOpen, setSyncModalOpen] = useState(false);
  const [syncRange, setSyncRange] = useState<ScrobbleRange>('1month');
  const [syncLimit, setSyncLimit] = useState<number>(30);
  const [targetAccountId, setTargetAccountId] = useState('');
  const [targetPlaylists, setTargetPlaylists] = useState<PlaylistSummary[]>([]);
  const [loadingPlaylists, setLoadingPlaylists] = useState(false);
  const [targetPlaylistId, setTargetPlaylistId] = useState(CREATE_NEW_PLAYLIST_VALUE);
  const [newPlaylistName, setNewPlaylistName] = useState('');
  const [videoOptions, setVideoOptions] = useState<VideoMatchOptions>(DEFAULT_VIDEO_MATCH_OPTIONS);
  const [syncRunning, setSyncRunning] = useState(false);
  const [syncResult, setSyncResult] = useState<ScrobbleSyncPlaylistResultDto | null>(null);

  const writableAccounts = useMemo(
    () => accounts.filter((a) => a.authMode !== 'public_only'),
    [accounts],
  );
  const selectedTargetAccount = useMemo(
    () => writableAccounts.find((a) => a.id === targetAccountId),
    [writableAccounts, targetAccountId],
  );

  const loadSettingsAndOverview = useCallback(
    async (selectedRange: ScrobbleRange) => {
      setLoadingOverview(true);
      setOverviewError(null);
      try {
        const s = await api.getScrobbleSettings();
        setSettings(s);
        setProvider(s.provider === 'disabled' ? 'listenbrainz' : s.provider);
        setLbUsername(s.listenbrainzUsername);
        setLfmUsername(s.lastfmUsername);
        if (!s.configured) {
          setConfigExpanded(true);
          setOverview(null);
          return;
        }
        const ov = await api.getScrobbleOverview(selectedRange, 30);
        setOverview(ov);
      } catch (err) {
        setOverviewError(err instanceof Error ? err.message : String(err));
      } finally {
        setLoadingOverview(false);
      }
    },
    [],
  );

  useEffect(() => {
    void loadSettingsAndOverview(range);
  }, [range, loadSettingsAndOverview]);

  useEffect(() => {
    setShowAllTracks(false);
  }, [range]);

  useEffect(() => {
    if (!syncModalOpen || !targetAccountId) {
      setTargetPlaylists([]);
      return;
    }
    let cancelled = false;
    setLoadingPlaylists(true);
    api
      .getPlaylists(targetAccountId)
      .then((list) => {
        if (!cancelled) setTargetPlaylists(list);
      })
      .catch(() => {
        if (!cancelled) setTargetPlaylists([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingPlaylists(false);
      });
    return () => {
      cancelled = true;
    };
  }, [syncModalOpen, targetAccountId]);

  const handleTest = async () => {
    setTesting(true);
    try {
      const res = await api.testScrobbleConnection({
        provider,
        listenbrainzUsername: lbUsername.trim(),
        ...(lbToken.trim() ? { listenbrainzToken: lbToken.trim() } : {}),
        lastfmUsername: lfmUsername.trim(),
        ...(lfmApiKey.trim() ? { lastfmApiKey: lfmApiKey.trim() } : {}),
      });
      onNotify(res.message);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setTesting(false);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const updated = await api.updateScrobbleSettings({
        provider,
        listenbrainzUsername: lbUsername.trim(),
        ...(lbToken.trim() ? { listenbrainzToken: lbToken.trim() } : {}),
        lastfmUsername: lfmUsername.trim(),
        ...(lfmApiKey.trim() ? { lastfmApiKey: lfmApiKey.trim() } : {}),
      });
      setSettings(updated);
      setLbToken('');
      setLfmApiKey('');
      if (updated.configured) {
        setConfigExpanded(false);
        await loadSettingsAndOverview(range);
      } else {
        setOverview(null);
      }
      onNotify(t('scrobble.savedMsg'));
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setSaving(false);
    }
  };

  const openSyncModal = (presetRange: ScrobbleRange, presetLimit: number, presetName: string) => {
    setSyncRange(presetRange);
    setSyncLimit(presetLimit);
    setTargetAccountId(writableAccounts[0]?.id ?? '');
    setTargetPlaylistId(CREATE_NEW_PLAYLIST_VALUE);
    setNewPlaylistName(presetName);
    setVideoOptions(DEFAULT_VIDEO_MATCH_OPTIONS);
    setSyncResult(null);
    setSyncModalOpen(true);
  };

  const handleExecuteSync = async (dryRun: boolean) => {
    if (!targetAccountId) return;
    const isNew = targetPlaylistId === CREATE_NEW_PLAYLIST_VALUE;
    if (isNew && !newPlaylistName.trim()) return;
    if (!isNew && !targetPlaylistId.trim()) return;

    const includeVideo = selectedTargetAccount && isVideoPlatform(selectedTargetAccount.platform);
    setSyncRunning(true);
    try {
      const res = await api.syncScrobblePlaylist({
        range: syncRange,
        limit: syncLimit,
        targetAccountId,
        ...(isNew
          ? { createPlaylistName: newPlaylistName.trim() }
          : { targetPlaylistId: targetPlaylistId.trim() }),
        videoOptions: includeVideo ? videoOptions : null,
        dryRun,
      });
      setSyncResult(res);
      if (!dryRun) {
        onNotify(res.message);
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setSyncRunning(false);
    }
  };

  const rangeOptions = useMemo<Array<{ value: ScrobbleRange; label: string }>>(
    () => [
      { value: '7day', label: t('scrobble.range7d') },
      { value: '1month', label: t('scrobble.range1m') },
      { value: '3month', label: t('scrobble.range3m') },
      { value: '6month', label: t('scrobble.range6m') },
      { value: '12month', label: t('scrobble.range12m') },
      { value: 'overall', label: t('scrobble.rangeAll') },
    ],
    [t],
  );

  // Activity summary & warm Hi-Fi studio ECharts option
  const activityStats = useMemo(() => {
    const series = overview?.activitySeries ?? [];
    if (series.length === 0) {
      return { series, total: 0, avg: 0, peak: null as { label: string; count: number } | null };
    }
    let total = 0;
    let peak: { label: string; count: number } | null = series[0] ?? null;
    for (const pt of series) {
      total += pt.count;
      if (!peak || pt.count > peak.count) {
        peak = pt;
      }
    }
    const avg = Math.round((total / series.length) * 10) / 10;
    return { series, total, avg, peak };
  }, [overview]);

  const activityChartOption = useMemo<TelemetryChartOption | null>(() => {
    const { series, peak, avg } = activityStats;
    if (series.length === 0) return null;

    const gridLineColor = isDark ? 'rgba(63, 63, 70, 0.45)' : '#efede9';
    const axisLabelColor = isDark ? '#71717a' : '#a8a29e';
    const tooltipBg = isDark ? 'rgba(24, 24, 27, 0.96)' : 'rgba(255, 255, 255, 0.98)';
    const tooltipBorder = isDark ? '#27272a' : '#e7e2d8';
    const tooltipText = isDark ? '#f4f4f5' : '#1c1917';
    const mutedColor = isDark ? '#a1a1aa' : '#78716c';
    const barDefault = isDark ? '#3d8f73' : '#26664c';
    const barPeak = isDark ? '#e86b3c' : '#d85a2b';
    const avgStroke = isDark ? '#dda044' : '#c2842a';
    const peakCount = peak?.count ?? 0;

    return {
      animationDuration: 340,
      grid: { top: 18, left: 6, right: 10, bottom: 4, containLabel: true },
      tooltip: {
        trigger: 'axis',
        axisPointer: {
          type: 'shadow',
          shadowStyle: {
            color: isDark ? 'rgba(255, 255, 255, 0.04)' : 'rgba(28, 25, 23, 0.035)',
          },
        },
        backgroundColor: tooltipBg,
        borderColor: tooltipBorder,
        borderWidth: 1,
        padding: [9, 12],
        textStyle: { color: tooltipText, fontSize: 12 },
        formatter: (params: unknown) => {
          const list = Array.isArray(params) ? params : [params];
          const first = list[0] as { dataIndex?: number } | undefined;
          const idx = first?.dataIndex ?? -1;
          const pt = series[idx];
          if (!pt) return '';
          const isPeak = peakCount > 0 && pt.count === peakCount;
          const dotColor = isPeak ? barPeak : barDefault;
          return (
            `<div style="font-family:ui-monospace,SFMono-Regular,monospace;font-weight:600;margin-bottom:4px;">${pt.label}</div>` +
            `<div style="display:flex;align-items:center;justify-content:space-between;gap:14px;font-size:12px;">` +
            `<span style="display:inline-flex;align-items:center;gap:6px;color:${mutedColor};">` +
            `<span style="display:inline-block;width:6px;height:6px;border-radius:9999px;background:${dotColor};"></span>` +
            `${t('scrobble.totalScrobbles')}</span>` +
            `<span style="font-family:ui-monospace,SFMono-Regular,monospace;font-weight:700;">${pt.count.toLocaleString()}</span>` +
            `</div>`
          );
        },
      },
      xAxis: {
        type: 'category',
        data: series.map((s) => s.label),
        axisLine: { lineStyle: { color: gridLineColor } },
        axisTick: { show: false },
        axisLabel: {
          color: axisLabelColor,
          fontSize: 10.5,
          fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
          margin: 10,
        },
      },
      yAxis: {
        type: 'value',
        minInterval: 1,
        splitNumber: 4,
        axisLine: { show: false },
        axisTick: { show: false },
        splitLine: { lineStyle: { color: gridLineColor, type: 'dashed' } },
        axisLabel: {
          color: axisLabelColor,
          fontSize: 10.5,
          fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
        },
      },
      series: [
        {
          type: 'bar',
          barMaxWidth: 22,
          data: series.map((s) => ({
            value: s.count,
            itemStyle: {
              color: peakCount > 0 && s.count === peakCount ? barPeak : barDefault,
              borderRadius: [4, 4, 0, 0],
            },
          })),
          emphasis: {
            itemStyle: {
              color: avgStroke,
            },
          },
          markLine:
            avg > 0
              ? {
                  silent: true,
                  symbol: ['none', 'none'],
                  lineStyle: {
                    color: avgStroke,
                    type: 'dashed',
                    width: 1.2,
                  },
                  label: {
                    show: false,
                  },
                  data: [{ yAxis: avg }],
                }
              : undefined,
        },
      ],
    };
  }, [activityStats, isDark, t]);

  // Lookup map from topTracks so Play Log can accurately mark local library presence
  const trackLibraryLookup = useMemo(() => {
    const map = new Map<string, { inLibrary: boolean; platforms: Platform[] }>();
    for (const tr of overview?.topTracks ?? []) {
      map.set(normalizeTrackKey(tr.title, tr.artist), {
        inLibrary: tr.inLibrary,
        platforms: tr.libraryPlatforms,
      });
    }
    return map;
  }, [overview]);

  const nowPlayingTrack = useMemo(
    () => (overview?.recentTracks ?? []).find((rt) => rt.nowPlaying) ?? null,
    [overview],
  );

  const activeProvider = overview?.provider ?? settings?.provider ?? 'disabled';
  const activeProviderLabel =
    activeProvider === 'listenbrainz'
      ? 'ListenBrainz'
      : activeProvider === 'lastfm'
        ? 'Last.fm'
        : '';
  const activeUsername =
    overview?.username ||
    (settings?.provider === 'listenbrainz'
      ? settings.listenbrainzUsername
      : settings?.lastfmUsername) ||
    '';

  const accountOptions: SelectOption[] = writableAccounts.map((a) => ({
    value: a.id,
    label: `${a.displayName} (${getPlatformLabel(a.platform, isEn)})`,
  }));

  const playlistOptions: SelectOption[] = [
    { value: CREATE_NEW_PLAYLIST_VALUE, label: t('scrobble.syncCreateNew') },
    ...targetPlaylists.map((p) => ({
      value: p.id,
      label: p.trackCount !== undefined ? `${p.name} (${p.trackCount})` : p.name,
    })),
  ];

  const limitOptions: SelectOption[] = [
    { value: '20', label: 'Top 20' },
    { value: '30', label: 'Top 30' },
    { value: '50', label: 'Top 50' },
    { value: '100', label: 'Top 100' },
  ];

  const topArtistsList = useMemo(() => (overview?.topArtists ?? []).slice(0, 10), [overview]);
  const maxArtistPlays = useMemo(
    () => Math.max(1, ...topArtistsList.map((a) => a.playcount)),
    [topArtistsList],
  );

  const allTopTracks = overview?.topTracks ?? [];
  const visibleTopTracks = showAllTracks ? allTopTracks : allTopTracks.slice(0, 10);
  const maxTrackPlays = Math.max(1, ...(allTopTracks.map((x) => x.playcount) ?? [1]));

  const overlapPct = Math.max(0, Math.min(100, overview?.libraryOverlap.overlapRate ?? 0));
  const missingCount = overview?.libraryOverlap.topTracksMissing ?? 0;

  const renderConfigForm = () => (
    <form onSubmit={handleSaveSettings} className="space-y-4">
      <SegmentedControl
        value={provider}
        onChange={setProvider}
        options={[
          { value: 'listenbrainz', label: t('scrobble.providerListenBrainz') },
          { value: 'lastfm', label: t('scrobble.providerLastFm') },
          { value: 'disabled', label: t('scrobble.providerDisabled') },
        ]}
      />

      {provider === 'listenbrainz' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          <FormField label={t('scrobble.lbUsername')}>
            <Input
              value={lbUsername}
              onChange={(e) => setLbUsername(e.target.value)}
              placeholder={t('scrobble.lbUsernamePh')}
              required
            />
          </FormField>
          <FormField label={t('scrobble.lbToken')}>
            <Input
              type="password"
              value={lbToken}
              onChange={(e) => setLbToken(e.target.value)}
              placeholder={
                settings?.hasListenbrainzToken
                  ? t('scrobble.lbTokenSaved')
                  : t('scrobble.lbTokenPh')
              }
            />
          </FormField>
        </div>
      )}

      {provider === 'lastfm' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          <FormField label={t('scrobble.lfmUsername')}>
            <Input
              value={lfmUsername}
              onChange={(e) => setLfmUsername(e.target.value)}
              placeholder={t('scrobble.lfmUsernamePh')}
              required
            />
          </FormField>
          <FormField label={t('scrobble.lfmApiKey')}>
            <Input
              type="password"
              value={lfmApiKey}
              onChange={(e) => setLfmApiKey(e.target.value)}
              placeholder={
                settings?.hasLastfmApiKey
                  ? t('scrobble.lfmApiKeySaved')
                  : t('scrobble.lfmApiKeyPh')
              }
              required={!settings?.hasLastfmApiKey}
            />
          </FormField>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2 pt-1">
        {provider !== 'disabled' && (
          <Button type="button" variant="secondary" loading={testing} onClick={handleTest}>
            {!testing && <PlugZap className="size-3.5" aria-hidden="true" />}
            {t('scrobble.testBtn')}
          </Button>
        )}
        <Button type="submit" variant="primary" loading={saving}>
          {!saving && <CheckCircle2 className="size-3.5" aria-hidden="true" />}
          {t('scrobble.saveBtn')}
        </Button>
      </div>
    </form>
  );

  // Initial load skeleton before settings resolve
  if (!settings && loadingOverview) {
    return <ScrobbleSkeleton />;
  }

  return (
    <div className="space-y-5 animate-ts-page">
      {/* Unconfigured State: Restrained Warm Gallery Onboarding Console */}
      {settings && !settings.configured && (
        <section className="rounded-2xl bg-white dark:bg-zinc-900 border border-[#e7e2d8] dark:border-zinc-800 shadow-[0_2px_12px_rgba(28,25,23,0.03)] overflow-hidden">
          <div className="px-6 py-5 border-b border-[#ece7de] dark:border-zinc-800 bg-[#faf8f4]/75 dark:bg-zinc-950/45 flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1 max-w-2xl">
              <div className="inline-flex items-center gap-2 text-[10.5px] font-mono uppercase tracking-[0.14em] text-[#c2842a] dark:text-[#dda044]">
                <span className="size-1.5 rounded-full bg-[#c2842a] dark:bg-[#dda044]" />
                <span>SCROBBLE · TUNER</span>
              </div>
              <h2 className="text-[17px] font-bold tracking-tight text-[#1c1917] dark:text-zinc-100">
                {t('scrobble.connectTitle')}
              </h2>
              <p className="text-xs leading-relaxed text-stone-500 dark:text-zinc-400">
                {t('scrobble.connectDesc')}
              </p>
            </div>
            <div className="hidden sm:flex items-center gap-1.5 text-[11px] font-mono text-stone-400 dark:text-zinc-500">
              <span>ListenBrainz</span>
              <span>·</span>
              <span>Last.fm</span>
            </div>
          </div>
          <div className="p-6">{renderConfigForm()}</div>
        </section>
      )}

      {/* Configured State: Compact Single-Row Analog Tuner & Control Strip */}
      {settings?.configured && (
        <div className="space-y-3">
          <section className="rounded-2xl bg-white dark:bg-zinc-900 border border-[#e7e2d8] dark:border-zinc-800 shadow-[0_2px_12px_rgba(28,25,23,0.03)] px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5 min-w-0">
              {/* Account Tuner Badge */}
              <div className="inline-flex items-center gap-2 h-8 px-3 rounded-full bg-[#faf8f4] dark:bg-zinc-950/75 border border-[#e7e2d8] dark:border-zinc-800 text-xs max-w-full">
                <span
                  className={cn(
                    'size-2 rounded-full shrink-0',
                    nowPlayingTrack
                      ? 'bg-[#d85a2b] dark:bg-[#e86b3c] animate-pulse'
                      : 'bg-[#26664c] dark:bg-[#4aa37d]',
                  )}
                  aria-hidden="true"
                />
                <span className="font-semibold text-[#1c1917] dark:text-zinc-100 whitespace-nowrap">
                  {activeProviderLabel}
                </span>
                {activeUsername && (
                  <>
                    <span className="text-stone-300 dark:text-zinc-700">·</span>
                    {overview?.profileUrl ? (
                      <a
                        href={overview.profileUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 font-mono text-[11.5px] text-stone-600 dark:text-zinc-300 hover:text-[#d85a2b] dark:hover:text-[#e86b3c] transition-colors truncate focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d85a2b]/30 rounded"
                      >
                        <span className="truncate">{activeUsername}</span>
                        <ExternalLink className="size-3 shrink-0" aria-hidden="true" />
                      </a>
                    ) : (
                      <span className="font-mono text-[11.5px] text-stone-600 dark:text-zinc-300 truncate">
                        {activeUsername}
                      </span>
                    )}
                  </>
                )}
              </div>

              <span
                className="hidden md:inline-block h-4 w-px bg-[#e7e2d8] dark:bg-zinc-800"
                aria-hidden="true"
              />

              {/* Time Range Switcher */}
              <SegmentedControl value={range} onChange={setRange} options={rangeOptions} />
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <Button
                variant="secondary"
                size="sm"
                loading={loadingOverview}
                onClick={() => void loadSettingsAndOverview(range)}
              >
                {!loadingOverview && <RefreshCw className="size-3.5" aria-hidden="true" />}
                {t('common.syncNow')}
              </Button>
              <Button
                variant="secondary"
                size="sm"
                disabled={writableAccounts.length === 0}
                onClick={() =>
                  openSyncModal('1month', 30, t('scrobble.monthlyDefaultName'))
                }
              >
                <Disc3 className="size-3.5 text-[#c2842a] dark:text-[#dda044]" aria-hidden="true" />
                {t('scrobble.presetMonthly')}
              </Button>
              <Button
                variant="primary"
                size="sm"
                disabled={writableAccounts.length === 0}
                onClick={() =>
                  openSyncModal('12month', 50, t('scrobble.yearlyDefaultName'))
                }
              >
                <ListMusic className="size-3.5" aria-hidden="true" />
                {t('scrobble.presetYearly')}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                aria-expanded={configExpanded}
                onClick={() => setConfigExpanded((v) => !v)}
                className={cn(
                  configExpanded &&
                    'bg-stone-100 dark:bg-zinc-800 text-[#1c1917] dark:text-zinc-100',
                )}
              >
                <Settings2 className="size-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">{t('scrobble.editConnection')}</span>
                <ChevronDown
                  className={cn(
                    'size-3.5 transition-transform duration-150',
                    configExpanded && 'rotate-180',
                  )}
                  aria-hidden="true"
                />
              </Button>
            </div>
          </section>

          {/* Collapsible Connection Drawer */}
          {configExpanded && (
            <section className="rounded-2xl bg-white dark:bg-zinc-900 border border-[#e7e2d8] dark:border-zinc-800 shadow-[0_2px_12px_rgba(28,25,23,0.03)] overflow-hidden animate-ts-panel">
              <div className="px-5 py-3.5 border-b border-[#ece7de] dark:border-zinc-800 bg-[#faf8f4]/70 dark:bg-zinc-950/40 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="text-[13.5px] font-bold text-[#1c1917] dark:text-zinc-100">
                    {t('scrobble.connectTitle')}
                  </h3>
                  <p className="text-[11.5px] text-stone-500 dark:text-zinc-400 truncate mt-0.5">
                    {t('scrobble.connectDesc')}
                  </p>
                </div>
                <Button variant="ghost" size="sm" onClick={() => setConfigExpanded(false)}>
                  {t('common.close')}
                </Button>
              </div>
              <div className="p-5">{renderConfigForm()}</div>
            </section>
          )}
        </div>
      )}

      {overviewError && (
        <AlertBanner
          tone="error"
          title={t('scrobble.connectTitle')}
          description={overviewError}
          action={
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void loadSettingsAndOverview(range)}
            >
              {t('common.retry')}
            </Button>
          }
        />
      )}

      {/* Active Scrobble Dashboard */}
      {settings?.configured && loadingOverview && !overview && <ScrobbleSkeleton />}

      {settings?.configured && overview && (
        <>
          {/* 1. Architectural 4-Metric Studio Telemetry Strip (Strict 3-Row Baseline) */}
          <section className="rounded-2xl bg-white dark:bg-zinc-900 border border-[#e7e2d8] dark:border-zinc-800 shadow-[0_2px_12px_rgba(28,25,23,0.03)] grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 overflow-hidden">
            {/* Metric 1: Total Scrobbles */}
            <div className="p-5 border-b sm:border-r xl:border-b-0 border-[#ece7de] dark:border-zinc-800 flex flex-col justify-between gap-2">
              <div className="text-[11.5px] font-medium text-stone-400 dark:text-zinc-500">
                {t('scrobble.totalScrobbles')}
              </div>
              <div className="text-[28px] font-bold font-mono tabular-nums tracking-tight text-[#1c1917] dark:text-zinc-100 leading-none">
                {overview.totalScrobbles.toLocaleString()}
              </div>
              <div className="text-[11.5px] font-mono text-stone-500 dark:text-zinc-400 truncate">
                {activeProviderLabel} · {overview.username}
              </div>
            </div>

            {/* Metric 2: Covered Artists / Tracks */}
            <div className="p-5 border-b xl:border-b-0 xl:border-r border-[#ece7de] dark:border-zinc-800 flex flex-col justify-between gap-2">
              <div className="text-[11.5px] font-medium text-stone-400 dark:text-zinc-500">
                {t('scrobble.coveredArtistsTracks')}
              </div>
              <div className="text-[28px] font-bold font-mono tabular-nums tracking-tight text-[#1c1917] dark:text-zinc-100 leading-none">
                <span>{overview.topArtists.length}</span>
                <span className="text-stone-300 dark:text-zinc-600 mx-1.5 font-normal">/</span>
                <span>{overview.topTracks.length}</span>
              </div>
              <div className="text-[11.5px] text-stone-500 dark:text-zinc-400 truncate">
                {overview.topArtists[0]
                  ? `${t('scrobble.topArtist')}: ${overview.topArtists[0].name} · ${t('scrobble.playsCount', {
                      count: overview.topArtists[0].playcount.toLocaleString(),
                    })}`
                  : '—'}
              </div>
            </div>

            {/* Metric 3: Library Overlap Rate with Bottom 2px Hairline Bar */}
            <div className="relative p-5 border-b sm:border-b-0 sm:border-r border-[#ece7de] dark:border-zinc-800 flex flex-col justify-between gap-2">
              <div className="text-[11.5px] font-medium text-stone-400 dark:text-zinc-500">
                {t('scrobble.libraryOverlap')}
              </div>
              <div className="text-[28px] font-bold font-mono tabular-nums tracking-tight text-[#1c1917] dark:text-zinc-100 leading-none">
                {overlapPct.toFixed(1)}%
              </div>
              <div className="text-[11.5px] font-mono text-stone-500 dark:text-zinc-400 truncate">
                {t('scrobble.overlapMeta', {
                  inLib: overview.libraryOverlap.topTracksInLibrary,
                })}
              </div>
              <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[2px] bg-stone-100 dark:bg-zinc-800">
                <div
                  className="h-full bg-[#26664c] dark:bg-[#3d8f73] transition-all duration-500"
                  style={{ width: `${overlapPct}%` }}
                />
              </div>
            </div>

            {/* Metric 4: Last Sync Status & Gap */}
            <div className="relative p-5 flex flex-col justify-between gap-2">
              <div className="text-[11.5px] font-medium text-stone-400 dark:text-zinc-500">
                {t('scrobble.lastSyncStatus')}
              </div>
              <div className="text-[28px] font-bold font-mono tabular-nums tracking-tight text-[#1c1917] dark:text-zinc-100 leading-none">
                {formatClock(overview.fetchedAt)}
              </div>
              <div className="text-[11.5px] text-stone-500 dark:text-zinc-400 truncate flex items-center gap-1.5">
                {nowPlayingTrack ? (
                  <>
                    <span className="size-1.5 rounded-full bg-[#d85a2b] dark:bg-[#e86b3c] shrink-0 animate-pulse" />
                    <span className="truncate text-[#d85a2b] dark:text-[#e86b3c] font-medium">
                      {t('scrobble.nowPlaying')} · {nowPlayingTrack.title}
                    </span>
                  </>
                ) : missingCount > 0 ? (
                  <span className="font-mono truncate text-[#9a6518] dark:text-[#dda044]">
                    {t('scrobble.missingInLibrary')} {missingCount.toLocaleString()}
                  </span>
                ) : (
                  <span className="font-mono truncate">
                    {new Date(overview.fetchedAt).toLocaleDateString(
                      locale === 'en-US' ? 'en-US' : 'zh-CN',
                    )}
                  </span>
                )}
              </div>
              <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[2px] bg-stone-100 dark:bg-zinc-800">
                <div
                  className={cn(
                    'h-full transition-all duration-500',
                    missingCount > 0 ? 'bg-[#c2842a]' : 'bg-[#1c1917] dark:bg-zinc-200',
                  )}
                  style={{ width: '100%' }}
                />
              </div>
            </div>
          </section>

          {/* 2. Empty State when No Top Tracks / Artists in Range */}
          {overview.topTracks.length === 0 && overview.topArtists.length === 0 ? (
            <section className="rounded-2xl bg-white dark:bg-zinc-900 border border-[#e7e2d8] dark:border-zinc-800 shadow-[0_2px_12px_rgba(28,25,23,0.03)] p-8">
              <EmptyState
                illustration={<InsightsSpectrumEmblem />}
                title={t('scrobble.emptyStatsTitle')}
                description={t('scrobble.emptyStatsDesc')}
              />
            </section>
          ) : (
            <>
              {/* 3. Hero Row: Top Played Artists (Monogram Vinyl Leaderboard) + Listening Activity Trend */}
              <div
                className={cn(
                  'grid grid-cols-1 gap-5 items-stretch',
                  activityChartOption && 'lg:grid-cols-[1.22fr_1fr]',
                )}
              >
                {/* Left: Studio Numbered Top Artists (Monogram Vinyl Discs, NEVER Album Covers) */}
                <section className="rounded-2xl bg-white dark:bg-zinc-900 border border-[#e7e2d8] dark:border-zinc-800 shadow-[0_2px_12px_rgba(28,25,23,0.03)] flex flex-col overflow-hidden">
                  <div className="px-5 py-4 border-b border-[#ece7de] dark:border-zinc-800 flex items-baseline justify-between gap-3">
                    <div>
                      <h3 className="text-[15px] font-bold text-[#1c1917] dark:text-zinc-100">
                        {t('scrobble.topArtistsTitle')}
                      </h3>
                      <p className="text-xs text-stone-400 dark:text-zinc-500 mt-0.5">
                        {t('scrobble.topArtistsDesc')}
                      </p>
                    </div>
                    <span className="text-[11px] font-mono text-stone-400 dark:text-zinc-500 shrink-0 tabular-nums">
                      TOP {topArtistsList.length}
                    </span>
                  </div>

                  <div className="p-5 flex-1 flex flex-col justify-between gap-5">
                    {topArtistsList.length === 0 ? (
                      <p className="text-xs text-stone-400 dark:text-zinc-500 text-center py-12">
                        {t('scrobble.emptyStatsTitle')}
                      </p>
                    ) : (
                      <>
                        {/* Top 3 Featured Artist Monogram Vinyl Discs */}
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                          {topArtistsList.slice(0, 3).map((art, idx) => (
                            <div
                              key={`top3-${art.rank}-${art.name}`}
                              className="group/vinyl relative rounded-2xl bg-[#faf8f4]/90 dark:bg-zinc-950/60 border border-[#e7e2d8]/90 dark:border-zinc-800 pt-5 pb-4 px-4 flex flex-col items-center text-center gap-3 hover:border-stone-300 dark:hover:border-zinc-700 transition-colors"
                            >
                              <span
                                className={cn(
                                  'absolute top-2.5 left-2.5 z-10 h-5 min-w-6 px-1.5 rounded-md text-[10px] font-mono font-bold grid place-items-center tabular-nums',
                                  idx === 0
                                    ? 'bg-[#d85a2b] text-white'
                                    : 'bg-[#1c1917]/90 text-white dark:bg-zinc-100 dark:text-zinc-900',
                                )}
                              >
                                {String(art.rank).padStart(2, '0')}
                              </span>

                              <ArtistMonogramDisc name={art.name} rankIndex={idx} size="lg" />

                              <div className="min-w-0 w-full space-y-1">
                                {art.externalUrl ? (
                                  <a
                                    href={art.externalUrl}
                                    target="_blank"
                                    rel="noreferrer"
                                    title={art.name}
                                    className="block text-[13.5px] font-bold text-[#1c1917] dark:text-zinc-100 hover:text-[#d85a2b] dark:hover:text-[#e86b3c] transition-colors truncate"
                                  >
                                    {art.name}
                                  </a>
                                ) : (
                                  <div
                                    className="text-[13.5px] font-bold text-[#1c1917] dark:text-zinc-100 truncate"
                                    title={art.name}
                                  >
                                    {art.name}
                                  </div>
                                )}

                                <div className="text-xs font-mono font-semibold text-stone-600 dark:text-zinc-300 tabular-nums">
                                  {t('scrobble.playsCount', {
                                    count: art.playcount.toLocaleString(),
                                  })}
                                </div>

                                {art.inLibraryTrackCount > 0 && (
                                  <div className="pt-0.5">
                                    <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10.5px] font-mono font-medium bg-[#26664c]/10 text-[#26664c] dark:bg-[#26664c]/25 dark:text-[#5cc296]">
                                      {t('scrobble.libraryTracksCount', {
                                        count: art.inLibraryTrackCount,
                                      })}
                                    </span>
                                  </div>
                                )}
                              </div>
                            </div>
                          ))}
                        </div>

                        {/* Ranks #04 - #10 Compact Studio Numbered Rows */}
                        {topArtistsList.length > 3 && (
                          <div className="border-t border-[#ece7de] dark:border-zinc-800 pt-3">
                            {topArtistsList.slice(3).map((art, offsetIdx) => {
                              const idx = offsetIdx + 3;
                              const pct = Math.max(8, (art.playcount / maxArtistPlays) * 100);
                              return (
                                <div
                                  key={`${art.rank}-${art.name}`}
                                  className="py-2 flex items-center gap-3 border-b border-[#ece7de]/75 dark:border-zinc-800/70 last:border-b-0"
                                >
                                  <span className="w-5 text-[11px] font-mono tabular-nums text-stone-400 dark:text-zinc-500 shrink-0">
                                    {String(art.rank).padStart(2, '0')}
                                  </span>
                                  <ArtistMonogramDisc name={art.name} rankIndex={idx} size="sm" />
                                  {art.externalUrl ? (
                                    <a
                                      href={art.externalUrl}
                                      target="_blank"
                                      rel="noreferrer"
                                      title={art.name}
                                      className="text-[13px] font-medium text-[#1c1917] dark:text-zinc-100 hover:text-[#d85a2b] dark:hover:text-[#e86b3c] transition-colors truncate w-28 sm:w-32 shrink-0"
                                    >
                                      {art.name}
                                    </a>
                                  ) : (
                                    <span
                                      className="text-[13px] font-medium text-[#1c1917] dark:text-zinc-100 truncate w-28 sm:w-32 shrink-0"
                                      title={art.name}
                                    >
                                      {art.name}
                                    </span>
                                  )}
                                  <div className="flex-1 h-1.5 rounded-full bg-stone-100 dark:bg-zinc-800 overflow-hidden">
                                    <div
                                      className="h-full rounded-full bg-[#1c1917] dark:bg-zinc-200 transition-all duration-500"
                                      style={{ width: `${pct}%` }}
                                    />
                                  </div>
                                  {art.inLibraryTrackCount > 0 && (
                                    <span className="hidden sm:inline-flex items-center px-2 py-0.5 rounded-full text-[10.5px] font-mono bg-[#faf8f4] dark:bg-zinc-800/90 border border-[#e7e2d8] dark:border-zinc-700/80 text-stone-600 dark:text-zinc-300 shrink-0">
                                      {t('scrobble.libraryTracksCount', {
                                        count: art.inLibraryTrackCount,
                                      })}
                                    </span>
                                  )}
                                  <span className="text-xs font-mono font-semibold tabular-nums text-stone-600 dark:text-zinc-300 w-12 text-right shrink-0">
                                    {art.playcount.toLocaleString()}
                                  </span>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </>
                    )}
                  </div>
                </section>

                {/* Right: Listening Activity Trend (Warm Studio ECharts) */}
                {activityChartOption && (
                  <section className="rounded-2xl bg-white dark:bg-zinc-900 border border-[#e7e2d8] dark:border-zinc-800 shadow-[0_2px_12px_rgba(28,25,23,0.03)] flex flex-col overflow-hidden">
                    <div className="px-5 py-4 border-b border-[#ece7de] dark:border-zinc-800 flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <h3 className="text-[15px] font-bold text-[#1c1917] dark:text-zinc-100">
                          {t('scrobble.activityTitle')}
                        </h3>
                        <p className="text-xs text-stone-400 dark:text-zinc-500 mt-0.5">
                          {t('scrobble.activityDesc')}
                        </p>
                      </div>
                      <div className="flex items-center gap-3 text-[11px] text-stone-500 dark:text-zinc-400 pt-0.5">
                        <span className="inline-flex items-center gap-1.5">
                          <span className="size-2 rounded-full bg-[#26664c] dark:bg-[#3d8f73]" />
                          {t('scrobble.activityWindowTotal')}
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                          <span className="size-2 rounded-full bg-[#d85a2b] dark:bg-[#e86b3c]" />
                          {t('scrobble.activityPeak')}
                        </span>
                      </div>
                    </div>

                    <div className="p-5 flex-1 flex flex-col justify-between gap-4">
                      {/* Compact Inline Telemetry Summary */}
                      <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
                        <div>
                          <div className="text-[11px] text-stone-400 dark:text-zinc-500">
                            {t('scrobble.activityWindowTotal')}
                          </div>
                          <div className="text-sm font-bold font-mono tabular-nums text-[#1c1917] dark:text-zinc-100 mt-0.5">
                            {activityStats.total.toLocaleString()}
                          </div>
                        </div>
                        <div>
                          <div className="text-[11px] text-stone-400 dark:text-zinc-500">
                            {t('scrobble.activityAvg')}
                          </div>
                          <div className="text-sm font-bold font-mono tabular-nums text-[#c2842a] dark:text-[#dda044] mt-0.5">
                            {activityStats.avg.toLocaleString()}
                          </div>
                        </div>
                        {activityStats.peak && activityStats.peak.count > 0 && (
                          <div>
                            <div className="text-[11px] text-stone-400 dark:text-zinc-500">
                              {t('scrobble.activityPeak')}
                            </div>
                            <div className="text-sm font-bold font-mono tabular-nums text-[#d85a2b] dark:text-[#e86b3c] mt-0.5">
                              {activityStats.peak.label} ({activityStats.peak.count.toLocaleString()})
                            </div>
                          </div>
                        )}
                      </div>

                      <EChartBox
                        option={activityChartOption}
                        height={252}
                        ariaLabel={t('scrobble.activityTitle')}
                      />

                      <div className="pt-2.5 border-t border-[#ece7de] dark:border-zinc-800 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-stone-400 dark:text-zinc-500">
                        <span>
                          {activeProviderLabel} · {overview.username}
                        </span>
                        <span>
                          {t('insights.generatedAt')}:{' '}
                          {new Date(overview.fetchedAt).toLocaleString(
                            locale === 'en-US' ? 'en-US' : 'zh-CN',
                          )}
                        </span>
                      </div>
                    </div>
                  </section>
                )}
              </div>

              {/* 4. Bottom Row: Top Played Tracks Ledger + Analog Studio Play Log */}
              <div
                className={cn(
                  'grid grid-cols-1 gap-5 items-start',
                  overview.recentTracks.length > 0 && 'xl:grid-cols-[1.22fr_1fr]',
                )}
              >
                {/* Left: Top Played Tracks */}
                <section className="rounded-2xl bg-white dark:bg-zinc-900 border border-[#e7e2d8] dark:border-zinc-800 shadow-[0_2px_12px_rgba(28,25,23,0.03)] overflow-hidden">
                  <div className="px-5 py-4 border-b border-[#ece7de] dark:border-zinc-800 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h3 className="text-[15px] font-bold text-[#1c1917] dark:text-zinc-100">
                        {t('scrobble.topTracksTitle')}
                      </h3>
                      <p className="text-xs text-stone-400 dark:text-zinc-500 mt-0.5">
                        {t('scrobble.topTracksDesc')}
                      </p>
                    </div>
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={writableAccounts.length === 0}
                      onClick={() =>
                        openSyncModal(
                          range,
                          30,
                          range === '12month'
                            ? t('scrobble.yearlyDefaultName')
                            : t('scrobble.monthlyDefaultName'),
                        )
                      }
                    >
                      <ListMusic className="size-3.5" aria-hidden="true" />
                      {t('scrobble.syncCustomBtn')}
                    </Button>
                  </div>

                  <div className="divide-y divide-[#ece7de]/80 dark:divide-zinc-800/80">
                    {visibleTopTracks.map((tr) => {
                      const pct = Math.max(6, Math.round((tr.playcount / maxTrackPlays) * 100));
                      const isFirst = tr.rank === 1;
                      return (
                        <div
                          key={`${tr.rank}-${tr.title}-${tr.artist}`}
                          className="px-5 py-3 hover:bg-[#faf8f4]/70 dark:hover:bg-zinc-800/30 transition-colors space-y-1.5"
                        >
                          <div className="flex items-center justify-between gap-3">
                            <div className="flex items-center gap-3 min-w-0">
                              <span
                                className={cn(
                                  'w-6 text-right font-mono text-[11.5px] tabular-nums shrink-0',
                                  isFirst
                                    ? 'font-bold text-[#d85a2b] dark:text-[#e86b3c]'
                                    : tr.rank <= 3
                                      ? 'font-semibold text-[#1c1917] dark:text-zinc-200'
                                      : 'text-stone-400 dark:text-zinc-500',
                                )}
                              >
                                {String(tr.rank).padStart(2, '0')}
                              </span>
                              <div className="min-w-0">
                                {tr.externalUrl ? (
                                  <a
                                    href={tr.externalUrl}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="block text-[13.5px] font-semibold text-[#1c1917] dark:text-zinc-100 hover:text-[#d85a2b] dark:hover:text-[#e86b3c] transition-colors truncate"
                                  >
                                    {tr.title}
                                  </a>
                                ) : (
                                  <div className="text-[13.5px] font-semibold text-[#1c1917] dark:text-zinc-100 truncate">
                                    {tr.title}
                                  </div>
                                )}
                                <div className="text-[12px] text-stone-500 dark:text-zinc-400 truncate">
                                  {tr.artist}
                                  {tr.album ? ` · ${tr.album}` : ''}
                                </div>
                              </div>
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                              {tr.inLibrary ? (
                                <div className="flex items-center gap-1.5">
                                  {tr.libraryPlatforms.length > 0 && (
                                    <span className="hidden sm:inline-flex items-center -space-x-1">
                                      {tr.libraryPlatforms.slice(0, 3).map((p) => (
                                        <span
                                          key={p}
                                          title={getPlatformLabel(p, isEn)}
                                          className="inline-grid place-items-center size-4.5 rounded-full bg-white dark:bg-zinc-900 ring-1 ring-[#e7e2d8] dark:ring-zinc-700"
                                        >
                                          <PlatformLogo platform={p} className="size-3" />
                                        </span>
                                      ))}
                                    </span>
                                  )}
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-[#26664c]/10 text-[#26664c] dark:bg-[#26664c]/25 dark:text-[#5cc296] whitespace-nowrap">
                                    <span className="size-1.5 rounded-full bg-[#26664c] dark:bg-[#5cc296]" />
                                    {t('scrobble.inLibraryBadge')}
                                  </span>
                                </div>
                              ) : (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-[#c2842a]/12 text-[#9a6518] dark:bg-[#c2842a]/20 dark:text-[#e6b05c] whitespace-nowrap">
                                  <span className="size-1.5 rounded-full bg-[#c2842a] dark:bg-[#e6b05c]" />
                                  {t('scrobble.missingBadge')}
                                </span>
                              )}
                              <span className="font-mono text-[12px] font-semibold tabular-nums text-stone-700 dark:text-zinc-300 w-12 text-right">
                                {tr.playcount.toLocaleString()}
                              </span>
                            </div>
                          </div>

                          <div className="pl-9">
                            <div className="h-[3px] w-full rounded-full bg-stone-100 dark:bg-zinc-800 overflow-hidden">
                              <div
                                className={cn(
                                  'h-full rounded-full transition-all duration-500',
                                  isFirst
                                    ? 'bg-[#d85a2b] dark:bg-[#e86b3c]'
                                    : 'bg-[#1c1917] dark:bg-zinc-200',
                                )}
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {allTopTracks.length > 10 && (
                    <div className="px-5 py-2.5 border-t border-[#ece7de] dark:border-zinc-800 bg-[#faf8f4]/60 dark:bg-zinc-950/35 flex justify-center">
                      <button
                        type="button"
                        onClick={() => setShowAllTracks((v) => !v)}
                        className="text-xs font-medium text-stone-600 dark:text-zinc-400 hover:text-[#1c1917] dark:hover:text-zinc-100 transition-colors py-0.5 px-3 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d85a2b]/30"
                      >
                        {showAllTracks
                          ? t('scrobble.collapseTracks')
                          : t('scrobble.showAllTracks', { count: allTopTracks.length })}
                      </button>
                    </div>
                  )}
                </section>

                {/* Right: Analog Broadcast Studio Play Log */}
                {overview.recentTracks.length > 0 && (
                  <section className="rounded-2xl bg-white dark:bg-zinc-900 border border-[#e7e2d8] dark:border-zinc-800 shadow-[0_2px_12px_rgba(28,25,23,0.03)] overflow-hidden">
                    <div className="px-5 py-4 border-b border-[#ece7de] dark:border-zinc-800 flex items-start justify-between gap-3">
                      <div>
                        <h3 className="text-[15px] font-bold text-[#1c1917] dark:text-zinc-100">
                          {t('scrobble.recentPlaysTitle')}
                        </h3>
                        <p className="text-xs text-stone-400 dark:text-zinc-500 mt-0.5">
                          {t('scrobble.recentPlaysDesc')}
                        </p>
                      </div>
                      {nowPlayingTrack ? (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#d85a2b]/10 dark:bg-[#d85a2b]/20 text-[#d85a2b] dark:text-[#e86b3c] text-[11px] font-mono font-semibold shrink-0">
                          <AudioEqualizer className="size-3" />
                          <span>{t('scrobble.nowPlaying')}</span>
                        </span>
                      ) : (
                        <span className="text-[11px] font-mono text-stone-400 dark:text-zinc-500 tabular-nums shrink-0 pt-0.5">
                          {String(Math.min(15, overview.recentTracks.length)).padStart(2, '0')} LOG
                        </span>
                      )}
                    </div>

                    {/* Studio Ledger Column Header */}
                    <div className="grid grid-cols-[64px_minmax(0,1fr)_auto] items-center gap-3 px-5 py-2 text-[10.5px] font-mono uppercase tracking-wider text-stone-400 dark:text-zinc-500 bg-[#faf8f4]/80 dark:bg-zinc-950/50 border-b border-[#ece7de] dark:border-zinc-800">
                      <span>{t('scrobble.logColTime')}</span>
                      <span>{t('scrobble.logColTrack')}</span>
                      <span className="text-right">{t('scrobble.logColLibrary')}</span>
                    </div>

                    {/* Play Log Entries */}
                    <div className="divide-y divide-[#ece7de]/75 dark:divide-zinc-800/75 max-h-[540px] overflow-y-auto">
                      {overview.recentTracks.slice(0, 15).map((rt, idx) => {
                        const match = trackLibraryLookup.get(
                          normalizeTrackKey(rt.title, rt.artist),
                        );
                        const dateTag =
                          !rt.nowPlaying && rt.playedAt
                            ? formatDateTagIfNotToday(rt.playedAt)
                            : null;

                        return (
                          <div
                            key={`${idx}-${rt.title}-${rt.playedAt ?? 'now'}`}
                            className={cn(
                              'grid grid-cols-[64px_minmax(0,1fr)_auto] items-center gap-3 px-5 py-2.5 transition-colors',
                              rt.nowPlaying
                                ? 'border-l-2 border-l-[#d85a2b] bg-[#d85a2b]/[0.035] dark:bg-[#d85a2b]/[0.07] pl-[18px]'
                                : 'hover:bg-[#faf8f4]/70 dark:hover:bg-zinc-800/30',
                            )}
                          >
                            {/* Time Column */}
                            <div className="font-mono tabular-nums shrink-0 leading-tight">
                              {rt.nowPlaying ? (
                                <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#d85a2b] dark:text-[#e86b3c]">
                                  <AudioEqualizer className="size-3" />
                                  <span>ON</span>
                                </span>
                              ) : rt.playedAt ? (
                                <>
                                  <div className="text-[12px] font-medium text-stone-700 dark:text-zinc-300">
                                    {formatClock(rt.playedAt)}
                                  </div>
                                  {dateTag && (
                                    <div className="text-[10px] text-stone-400 dark:text-zinc-500 mt-0.5">
                                      {dateTag}
                                    </div>
                                  )}
                                </>
                              ) : (
                                <span className="text-[11px] text-stone-400 dark:text-zinc-600">
                                  --:--
                                </span>
                              )}
                            </div>

                            {/* Track & Artist Column */}
                            <div className="min-w-0">
                              <div className="text-[13px] font-medium text-[#1c1917] dark:text-zinc-100 truncate">
                                {rt.title}
                              </div>
                              <div className="text-[11.5px] text-stone-500 dark:text-zinc-400 truncate">
                                {rt.artist}
                                {rt.album ? ` · ${rt.album}` : ''}
                              </div>
                            </div>

                            {/* Local Library Marker Column */}
                            <div className="shrink-0 flex items-center justify-end gap-1.5">
                              {match?.inLibrary ? (
                                <>
                                  {match.platforms.slice(0, 2).map((p) => (
                                    <span
                                      key={p}
                                      title={getPlatformLabel(p, isEn)}
                                      className="hidden sm:inline-grid place-items-center size-4 rounded-full bg-white dark:bg-zinc-900 ring-1 ring-[#e7e2d8] dark:ring-zinc-700"
                                    >
                                      <PlatformLogo platform={p} className="size-2.5" />
                                    </span>
                                  ))}
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-medium bg-[#26664c]/10 text-[#26664c] dark:bg-[#26664c]/25 dark:text-[#5cc296] whitespace-nowrap">
                                    <span className="size-1.5 rounded-full bg-[#26664c] dark:bg-[#5cc296]" />
                                    {t('scrobble.inLibraryBadge')}
                                  </span>
                                </>
                              ) : match && !match.inLibrary ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-medium bg-[#c2842a]/12 text-[#9a6518] dark:bg-[#c2842a]/20 dark:text-[#e6b05c] whitespace-nowrap">
                                  <span className="size-1.5 rounded-full bg-[#c2842a] dark:bg-[#e6b05c]" />
                                  {t('scrobble.missingBadge')}
                                </span>
                              ) : (
                                <span className="font-mono text-[11px] text-stone-300 dark:text-zinc-600 px-1">
                                  —
                                </span>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </section>
                )}
              </div>
            </>
          )}
        </>
      )}

      {/* Sync Listening Chart Playlist Modal */}
      <Modal
        open={syncModalOpen}
        onClose={() => setSyncModalOpen(false)}
        title={t('scrobble.syncModalTitle')}
        size="lg"
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            <FormField label={t('scrobble.syncRange')}>
              <Select
                value={syncRange}
                options={rangeOptions}
                onChange={(e) => setSyncRange(e.target.value as ScrobbleRange)}
              />
            </FormField>
            <FormField label={t('scrobble.syncLimit')}>
              <Select
                value={String(syncLimit)}
                options={limitOptions}
                onChange={(e) => setSyncLimit(Number(e.target.value) || 30)}
              />
            </FormField>
            <FormField label={t('scrobble.syncTargetAccount')}>
              <Select
                value={targetAccountId}
                options={accountOptions}
                onChange={(e) => {
                  setTargetAccountId(e.target.value);
                  setTargetPlaylistId(CREATE_NEW_PLAYLIST_VALUE);
                }}
              />
            </FormField>
            <FormField label={t('scrobble.syncTargetPlaylist')}>
              <Select
                value={targetPlaylistId}
                options={playlistOptions}
                disabled={loadingPlaylists}
                onChange={(e) => setTargetPlaylistId(e.target.value)}
              />
            </FormField>
          </div>

          {targetPlaylistId === CREATE_NEW_PLAYLIST_VALUE && (
            <FormField label={t('scrobble.syncNewPlaylistName')}>
              <Input
                value={newPlaylistName}
                onChange={(e) => setNewPlaylistName(e.target.value)}
                required
              />
            </FormField>
          )}

          {selectedTargetAccount && isVideoPlatform(selectedTargetAccount.platform) && (
            <VideoMatchOptionsPanel
              targetPlatform={selectedTargetAccount.platform}
              value={videoOptions}
              onChange={setVideoOptions}
              targetAccountId={selectedTargetAccount.id}
            />
          )}

          {syncResult && (
            <div className="space-y-2.5">
              <AlertBanner
                tone={syncResult.addedCount > 0 ? 'success' : 'info'}
                title={syncResult.targetPlaylistName}
                description={syncResult.message}
              />
              <div className="max-h-56 overflow-y-auto divide-y divide-[#ece7de] dark:divide-zinc-800 text-[12px] border border-[#e7e2d8] dark:border-zinc-800 bg-[#faf8f4]/50 dark:bg-zinc-950/40 rounded-xl px-3">
                {syncResult.items.map((it) => (
                  <div key={it.rank} className="py-2 flex items-center justify-between gap-2">
                    <div className="min-w-0 truncate">
                      <span className="font-mono text-stone-400 dark:text-zinc-500 mr-1.5 tabular-nums">
                        {String(it.rank).padStart(2, '0')}
                      </span>
                      <span className="font-medium text-[#1c1917] dark:text-zinc-100">
                        {it.title}
                      </span>
                      <span className="text-stone-500 dark:text-zinc-400 ml-1.5">{it.artist}</span>
                    </div>
                    <span
                      className={cn(
                        'inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium whitespace-nowrap shrink-0',
                        it.status === 'MATCHED'
                          ? 'bg-[#26664c]/10 text-[#26664c] dark:bg-[#26664c]/25 dark:text-[#5cc296]'
                          : it.status === 'ALREADY_EXISTS'
                            ? 'bg-stone-100 text-stone-600 dark:bg-zinc-800 dark:text-zinc-300'
                            : 'bg-[#d85a2b]/12 text-[#b8461c] dark:bg-[#d85a2b]/20 dark:text-[#e86b3c]',
                      )}
                    >
                      {it.status === 'MATCHED'
                        ? t('common.synced')
                        : it.status === 'ALREADY_EXISTS'
                          ? t('scrobble.inLibraryBadge')
                          : t('common.notFound')}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-3 border-t border-[#ece7de] dark:border-zinc-800">
            <Button variant="secondary" onClick={() => setSyncModalOpen(false)}>
              {t('common.close')}
            </Button>
            <Button
              variant="secondary"
              loading={syncRunning}
              onClick={() => void handleExecuteSync(true)}
            >
              {t('scrobble.syncDryRunBtn')}
            </Button>
            <Button
              variant="primary"
              loading={syncRunning}
              onClick={() => void handleExecuteSync(false)}
            >
              {!syncRunning && <Play className="size-3.5" aria-hidden="true" />}
              {t('scrobble.syncCommitBtn')}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
