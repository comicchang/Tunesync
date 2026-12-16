import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  CheckCircle2,
  Headphones,
  RefreshCw,
} from 'lucide-react';
import type {
  InsightsOverviewDto,
  InsightsRange,
  PlatformAccountDto,
  TrackVersionType,
} from '@tunesync/shared';
import { api } from '../api';
import { useI18n, type TranslationKey } from '../lib/i18n';
import { getPlatformLabel } from '../components/Badges';
import { EChartBox, useIsDarkTheme, type TelemetryChartOption } from '../components/EChartBox';
import { InsightsSpectrumEmblem } from '../components/EmptyIllustrations';
import { PlatformLogo } from '../components/PlatformLogos';
import { ScrobbleInsightsPanel } from '../components/ScrobbleInsightsPanel';
import {
  AlertBanner,
  Button,
  EmptyState,
  PageHeader,
  PageTabs,
  SegmentedControl,
  cn,
} from '../components/ui';

interface InsightsPageProps {
  accounts: PlatformAccountDto[];
  onNotify: (msg: string, isError?: boolean) => void;
  embeddedSection?: 'library' | 'scrobble';
}

interface VersionVisualMeta {
  key: TranslationKey;
  shortKey: TranslationKey;
  color: string;
  darkColor: string;
  dotClass: string;
}

const VERSION_VISUALS: Record<TrackVersionType, VersionVisualMeta> = {
  STUDIO: {
    key: 'insights.version.STUDIO',
    shortKey: 'badges.version.STUDIO',
    color: '#1c1917',
    darkColor: '#e4e4e7',
    dotClass: 'bg-stone-900 dark:bg-zinc-200',
  },
  LIVE: {
    key: 'insights.version.LIVE',
    shortKey: 'badges.version.LIVE',
    color: '#d85a2b',
    darkColor: '#e86b3c',
    dotClass: 'bg-[#d85a2b]',
  },
  ACOUSTIC: {
    key: 'insights.version.ACOUSTIC',
    shortKey: 'badges.version.ACOUSTIC',
    color: '#2e6e58',
    darkColor: '#3d8f73',
    dotClass: 'bg-[#2e6e58]',
  },
  REMIX: {
    key: 'insights.version.REMIX',
    shortKey: 'badges.version.REMIX',
    color: '#c2842a',
    darkColor: '#dda044',
    dotClass: 'bg-[#c2842a]',
  },
  INSTRUMENTAL: {
    key: 'insights.version.INSTRUMENTAL',
    shortKey: 'badges.version.INSTRUMENTAL',
    color: '#6b655e',
    darkColor: '#a1a1aa',
    dotClass: 'bg-stone-500 dark:bg-zinc-400',
  },
  UNKNOWN: {
    key: 'insights.version.UNKNOWN',
    shortKey: 'badges.version.UNKNOWN',
    color: '#c7c2ba',
    darkColor: '#52525b',
    dotClass: 'bg-stone-300 dark:bg-zinc-600',
  },
};

function formatDurationHuman(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '0s';
  if (ms < 1000) return `${Math.round(ms)}ms`;
  const totalSec = ms / 1000;
  if (totalSec < 60) {
    return `${totalSec >= 10 ? Math.round(totalSec) : totalSec.toFixed(1)}s`;
  }
  const mins = Math.floor(totalSec / 60);
  const secs = Math.round(totalSec % 60);
  if (mins < 60) {
    return secs > 0 ? `${mins}m ${secs}s` : `${mins}m`;
  }
  const hours = Math.floor(mins / 60);
  const remMins = mins % 60;
  return remMins > 0 ? `${hours}h ${remMins}m` : `${hours}h`;
}

function formatShortDate(isoDate: string): string {
  const parts = isoDate.split('-');
  if (parts.length === 3) {
    return `${parts[1]}-${parts[2]}`;
  }
  return isoDate;
}

function ArtistVinylDisc({
  name,
  imageUrl,
  size = 'lg',
}: {
  name: string;
  imageUrl?: string;
  size?: 'lg' | 'sm';
}) {
  const isLg = size === 'lg';
  const [imgFailed, setImgFailed] = useState(false);
  const showImage = Boolean(imageUrl && !imgFailed);

  if (!isLg) {
    return (
      <span className="size-8 rounded-full overflow-hidden bg-stone-900 dark:bg-zinc-800 ring-1 ring-black/10 dark:ring-white/10 shrink-0 grid place-items-center">
        {showImage ? (
          <img
            src={imageUrl}
            alt={name}
            loading="lazy"
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="size-full object-cover" decoding="async"
          />
        ) : (
          <span className="text-[11px] font-semibold text-stone-300">
            {name.trim().slice(0, 1).toUpperCase()}
          </span>
        )}
      </span>
    );
  }

  return (
    <div className="relative size-[104px] sm:size-[112px] shrink-0 select-none">
      {/* Matte grooved 12" vinyl disc rotating smoothly on hover */}
      <div
        className="size-full rounded-full ts-vinyl-rotor relative shadow-[0_12px_26px_rgba(28,25,23,0.22)] ring-1 ring-black/25 dark:ring-white/10"
        style={{
          background:
            'radial-gradient(circle at 50% 50%, #1c1917 0%, #1c1917 48%, #2c2826 50%, #141312 52%, #262321 66%, #151413 68%, #252220 82%, #131211 84%, #1f1d1b 96%, #100f0e 100%)',
        }}
      >
        {/* Subtle vinyl specular sheen */}
        <div
          className="absolute inset-0 rounded-full opacity-35 pointer-events-none"
          style={{
            background:
              'conic-gradient(from 40deg, transparent 0deg, rgba(255,255,255,0.28) 26deg, transparent 58deg, transparent 185deg, rgba(255,255,255,0.22) 215deg, transparent 250deg)',
          }}
        />
        {/* Clean full circular artist portrait mounted in center (no spindle hole covering face) */}
        <div className="absolute inset-0 grid place-items-center">
          <div className="size-[62px] sm:size-[66px] rounded-full overflow-hidden bg-stone-800 ring-2 ring-stone-900/90 shadow-inner grid place-items-center">
            {showImage ? (
              <img
                src={imageUrl}
                alt={name}
                loading="lazy"
                referrerPolicy="no-referrer"
                onError={() => setImgFailed(true)}
                className="size-full object-cover" decoding="async"
              />
            ) : (
              <span className="text-lg font-bold text-stone-300 select-none">
                {(name.trim().charAt(0) || '?').toUpperCase()}
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function InsightsSkeleton() {
  return (
    <div className="space-y-5 animate-pulse">
      <div className="h-24 rounded-2xl bg-white dark:bg-zinc-900 border border-stone-200/80 dark:border-zinc-800" />
      <div className="grid grid-cols-1 lg:grid-cols-[1.25fr_1fr] gap-5">
        <div className="h-96 rounded-2xl bg-white dark:bg-zinc-900 border border-stone-200/80 dark:border-zinc-800" />
        <div className="h-96 rounded-2xl bg-white dark:bg-zinc-900 border border-stone-200/80 dark:border-zinc-800" />
      </div>
      <div className="h-60 rounded-2xl bg-white dark:bg-zinc-900 border border-stone-200/80 dark:border-zinc-800" />
    </div>
  );
}

export function InsightsPage({ accounts, onNotify, embeddedSection }: InsightsPageProps) {
  const { t, locale, isEn } = useI18n();
  const isDark = useIsDarkTheme();
  const [insightsTab, setInsightsTab] = useState<'library' | 'scrobble'>(() => {
    if (embeddedSection) return embeddedSection;
    try {
      const saved = window.localStorage.getItem('tunesync:insights-tab');
      if (saved === 'library' || saved === 'scrobble') return saved;
    } catch {
      // ignore storage errors
    }
    return 'library';
  });
  const effectiveTab = embeddedSection ?? insightsTab;
  const handleInsightsTabChange = (next: 'library' | 'scrobble') => {
    setInsightsTab(next);
    try {
      window.localStorage.setItem('tunesync:insights-tab', next);
    } catch {
      // ignore storage errors
    }
  };
  const [range, setRange] = useState<InsightsRange>('30d');
  const [trendMetric, setTrendMetric] = useState<'all' | 'added' | 'runs'>('all');
  const [data, setData] = useState<InsightsOverviewDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hoveredVersion, setHoveredVersion] = useState<TrackVersionType | null>(null);

  const insightsSeqRef = useRef(0);

  const loadInsights = useCallback(
    async (targetRange: InsightsRange, isManualRefresh = false) => {
      const seq = ++insightsSeqRef.current;
      if (isManualRefresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setError(null);
      try {
        const res = await api.getInsightsOverview(targetRange);
        if (seq !== insightsSeqRef.current) return;
        setData(res);
        if (isManualRefresh) {
          onNotify(t('insights.libraryInsightsRefreshed'));
        }
      } catch (err) {
        if (seq !== insightsSeqRef.current) return;
        const message = err instanceof Error ? err.message : String(err);
        setError(message);
        if (isManualRefresh) {
          onNotify(t('insights.failedToRefreshInsights', { message }), true);
        }
      } finally {
        if (seq === insightsSeqRef.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [onNotify, t],
  );

  useEffect(() => {
    void loadInsights(range, false);
  }, [range, loadInsights]);

  const rangeOptions = useMemo<Array<{ value: InsightsRange; label: string }>>(
    () => [
      { value: '7d', label: t('insights.n7Days') },
      { value: '30d', label: t('insights.n30Days') },
      { value: 'all', label: t('insights.allTime') },
    ],
    [t],
  );

  const rangeSubtitle = useMemo(() => {
    if (range === '7d') return t('insights.last7Days');
    if (range === '30d') return t('insights.last30Days');
    return t('insights.allTime2');
  }, [range, t]);

  const isEmptyLibrary = Boolean(
    data &&
      data.summary.totalCachedTracks === 0 &&
      data.summary.totalMappings === 0 &&
      data.summary.totalRunsInRange === 0 &&
      data.platformCoverage.length === 0,
  );

  const maxArtistTracks = useMemo(() => {
    if (!data || data.topArtists.length === 0) return 1;
    return Math.max(1, ...data.topArtists.map((a) => a.trackCount));
  }, [data]);

  const activePlatformCoverage = useMemo(
    () =>
      (data?.platformCoverage ?? []).filter(
        (row) => row.cachedTracks > 0 || row.totalMappings > 0 || row.openDeadTracks > 0,
      ),
    [data],
  );

  const inactivePlatforms = useMemo(
    () =>
      (data?.platformCoverage ?? []).filter(
        (row) => row.cachedTracks === 0 && row.totalMappings === 0 && row.openDeadTracks === 0,
      ),
    [data],
  );

  const totalCopyrightGaps = useMemo(() => {
    if (!data) return 0;
    return data.copyrightGaps.reduce((sum, g) => sum + g.totalGap, 0);
  }, [data]);

  const maxGapCount = useMemo(() => {
    if (!data || data.copyrightGaps.length === 0) return 1;
    return Math.max(1, ...data.copyrightGaps.map((g) => g.totalGap));
  }, [data]);

  const totalVersionCount = useMemo(
    () => (data?.versionDistribution ?? []).reduce((sum, item) => sum + item.count, 0),
    [data],
  );

  const activeVersionItem = useMemo(() => {
    if (!data) return null;
    if (hoveredVersion) {
      return data.versionDistribution.find((item) => item.versionType === hoveredVersion) ?? null;
    }
    return data.versionDistribution.find((item) => item.versionType === 'STUDIO') ?? null;
  }, [hoveredVersion, data]);

  // Activity Trend summary metrics & warm-studio ECharts option
  const trendSummary = useMemo(() => {
    const points = data?.activityTrend ?? [];
    const totalAdded = points.reduce((sum, p) => sum + p.addedTracks, 0);
    const totalRuns = points.reduce((sum, p) => sum + p.runs, 0);
    const totalSuccess = points.reduce((sum, p) => sum + p.successRuns, 0);
    const totalFailed = points.reduce((sum, p) => sum + p.failedRuns, 0);

    let peakPoint = points[0] ?? null;
    for (const pt of points) {
      if (peakPoint && pt.addedTracks > peakPoint.addedTracks) {
        peakPoint = pt;
      }
    }

    return {
      points,
      totalAdded,
      totalRuns,
      totalSuccess,
      totalFailed,
      peakPoint,
    };
  }, [data]);

  const trendChartOption = useMemo<TelemetryChartOption>(() => {
    const points = trendSummary.points;
    const dates = points.map((p) => formatShortDate(p.date));
    const addedData = points.map((p) => p.addedTracks);
    const runsData = points.map((p) => p.runs);

    const gridLineColor = isDark ? 'rgba(63, 63, 70, 0.45)' : '#efede9';
    const axisLabelColor = isDark ? '#71717a' : '#a8a29e';
    const pointFill = isDark ? '#18181b' : '#ffffff';
    const tooltipBg = isDark ? 'rgba(24, 24, 27, 0.96)' : 'rgba(255, 255, 255, 0.98)';
    const tooltipBorder = isDark ? '#27272a' : '#e7e5e4';
    const tooltipText = isDark ? '#f4f4f5' : '#1c1917';
    const axisPointerColor = isDark ? 'rgba(161, 161, 170, 0.25)' : 'rgba(120, 113, 108, 0.3)';

    const showAdded = trendMetric === 'all' || trendMetric === 'added';
    const showRuns = trendMetric === 'all' || trendMetric === 'runs';
    const dualAxis = trendMetric === 'all';
    const showEverySymbol = points.length <= 14;

    const primaryStroke = isDark ? '#e4e4e7' : '#1c1917';
    const secondaryStroke = isDark ? '#e86b3c' : '#d85a2b';
    const series: TelemetryChartOption['series'] = [];

    if (showAdded) {
      series.push({
        name: t('insights.addedTracks'),
        type: 'line',
        yAxisIndex: 0,
        data: addedData,
        smooth: 0.25,
        showSymbol: showEverySymbol,
        symbol: 'circle',
        symbolSize: 5,
        itemStyle: {
          color: pointFill,
          borderColor: primaryStroke,
          borderWidth: 1.8,
        },
        emphasis: {
          scale: 1.3,
          itemStyle: {
            color: primaryStroke,
            borderColor: pointFill,
            borderWidth: 2,
          },
        },
        lineStyle: {
          color: primaryStroke,
          width: 2,
        },
        areaStyle: {
          color: {
            type: 'linear',
            x: 0,
            y: 0,
            x2: 0,
            y2: 1,
            colorStops: [
              { offset: 0, color: isDark ? 'rgba(228, 228, 231, 0.14)' : 'rgba(28, 25, 23, 0.09)' },
              { offset: 1, color: isDark ? 'rgba(228, 228, 231, 0.00)' : 'rgba(28, 25, 23, 0.00)' },
            ],
          },
        },
      });
    }

    if (showRuns) {
      series.push({
        name: t('insights.syncRuns'),
        type: 'line',
        yAxisIndex: dualAxis ? 1 : 0,
        data: runsData,
        smooth: 0.25,
        showSymbol: showEverySymbol,
        symbol: 'circle',
        symbolSize: 5,
        itemStyle: {
          color: pointFill,
          borderColor: secondaryStroke,
          borderWidth: 1.8,
        },
        emphasis: {
          scale: 1.3,
          itemStyle: {
            color: secondaryStroke,
            borderColor: pointFill,
            borderWidth: 2,
          },
        },
        lineStyle: {
          color: secondaryStroke,
          width: 1.8,
          type: dualAxis ? 'dashed' : 'solid',
        },
        areaStyle: dualAxis
          ? undefined
          : {
              color: {
                type: 'linear',
                x: 0,
                y: 0,
                x2: 0,
                y2: 1,
                colorStops: [
                  {
                    offset: 0,
                    color: isDark ? 'rgba(232, 107, 60, 0.18)' : 'rgba(216, 90, 43, 0.12)',
                  },
                  {
                    offset: 1,
                    color: isDark ? 'rgba(232, 107, 60, 0.00)' : 'rgba(216, 90, 43, 0.00)',
                  },
                ],
              },
            },
      });
    }

    const addedLabel = t('insights.addedTracks');
    const runsLabel = t('insights.syncRuns');
    const failLabel = t('insights.fail');
    const avgLabel = t('insights.avg2');

    return {
      animationDuration: 340,
      grid: {
        top: 12,
        left: 8,
        right: dualAxis ? 8 : 12,
        bottom: 4,
        containLabel: true,
      },
      tooltip: {
        trigger: 'axis',
        backgroundColor: tooltipBg,
        borderColor: tooltipBorder,
        borderWidth: 1,
        padding: [10, 12],
        textStyle: {
          color: tooltipText,
          fontSize: 12,
        },
        axisPointer: {
          type: 'line',
          lineStyle: {
            color: axisPointerColor,
            width: 1,
            type: 'dashed',
          },
        },
        formatter: (params: unknown) => {
          const list = Array.isArray(params) ? params : [params];
          const first = list[0] as { dataIndex?: number } | undefined;
          const idx = first?.dataIndex ?? -1;
          const pt = points[idx];
          if (!pt) return '';
          const mutedColor = isDark ? '#a1a1aa' : '#78716c';
          const lines = [
            `<div style="font-family:ui-monospace,SFMono-Regular,monospace;font-weight:600;margin-bottom:6px;">${pt.date}</div>`,
          ];
          if (showAdded) {
            lines.push(
              `<div style="display:flex;align-items:center;justify-content:space-between;gap:16px;font-size:12px;">` +
                `<span style="display:inline-flex;align-items:center;gap:6px;color:${mutedColor};">` +
                `<span style="display:inline-block;width:6px;height:6px;border-radius:9999px;background:${primaryStroke};"></span>${addedLabel}</span>` +
                `<span style="font-family:ui-monospace,SFMono-Regular,monospace;font-weight:600;">+${pt.addedTracks.toLocaleString()}</span></div>`,
            );
          }
          if (showRuns) {
            const failNote =
              pt.failedRuns > 0
                ? ` <span style="color:#d85a2b;">(${failLabel} ${pt.failedRuns})</span>`
                : '';
            lines.push(
              `<div style="display:flex;align-items:center;justify-content:space-between;gap:16px;font-size:12px;margin-top:3px;">` +
                `<span style="display:inline-flex;align-items:center;gap:6px;color:${mutedColor};">` +
                `<span style="display:inline-block;width:6px;height:6px;border-radius:9999px;background:${secondaryStroke};"></span>${runsLabel}</span>` +
                `<span style="font-family:ui-monospace,SFMono-Regular,monospace;font-weight:600;">${pt.runs}${failNote}</span></div>`,
            );
          }
          if (pt.avgDurationMs > 0) {
            lines.push(
              `<div style="display:flex;align-items:center;justify-content:space-between;gap:16px;font-size:11.5px;margin-top:5px;padding-top:5px;border-top:1px solid ${tooltipBorder};color:${mutedColor};">` +
                `<span>${avgLabel}</span>` +
                `<span style="font-family:ui-monospace,SFMono-Regular,monospace;">${formatDurationHuman(pt.avgDurationMs)}</span></div>`,
            );
          }
          return lines.join('');
        },
      },
      xAxis: {
        type: 'category',
        boundaryGap: false,
        data: dates,
        axisLine: { lineStyle: { color: gridLineColor } },
        axisTick: { show: false },
        axisLabel: {
          color: axisLabelColor,
          fontSize: 10.5,
          fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
          margin: 10,
        },
      },
      yAxis: dualAxis
        ? [
            {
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
            {
              type: 'value',
              minInterval: 1,
              splitNumber: 4,
              axisLine: { show: false },
              axisTick: { show: false },
              splitLine: { show: false },
              axisLabel: {
                color: axisLabelColor,
                fontSize: 10.5,
                fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
              },
            },
          ]
        : [
            {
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
          ],
      series,
    };
  }, [trendSummary.points, trendMetric, isDark, t]);

  return (
    <div className="space-y-5 animate-ts-page">
      {!embeddedSection ? (
        <>
          <PageHeader
            title={t('insights.libraryInsights')}
            description={t('insights.crossPlatformCatalogCoverage')}
            actions={
              effectiveTab === 'library' ? (
                <Button
                  variant="secondary"
                  size="sm"
                  loading={refreshing}
                  onClick={() => void loadInsights(range, true)}
                >
                  {!refreshing && <RefreshCw className="size-3.5" aria-hidden="true" />}
                  {t('insights.refresh')}
                </Button>
              ) : undefined
            }
          />

          <PageTabs
            value={effectiveTab}
            onChange={handleInsightsTabChange}
            ariaLabel={t('insights.libraryInsights')}
            options={[
              { value: 'library', label: t('insights.tabLibrary'), icon: BarChart3 },
              { value: 'scrobble', label: t('insights.tabScrobble'), icon: Headphones },
            ]}
            right={
              effectiveTab === 'library' ? (
                <SegmentedControl options={rangeOptions} value={range} onChange={setRange} />
              ) : undefined
            }
          />
        </>
      ) : effectiveTab === 'library' ? (
        <div className="flex items-center justify-between gap-3 flex-wrap px-0.5">
          <p className="text-xs text-stone-500 dark:text-zinc-400">
            {t('insights.crossPlatformCatalogCoverage')}
          </p>
          <div className="flex items-center gap-2 flex-wrap">
            <SegmentedControl options={rangeOptions} value={range} onChange={setRange} />
            <Button
              variant="secondary"
              size="sm"
              loading={refreshing}
              onClick={() => void loadInsights(range, true)}
              className="h-8.5 rounded-xl"
            >
              {!refreshing && <RefreshCw className="size-3.5" aria-hidden="true" />}
              {t('insights.refresh')}
            </Button>
          </div>
        </div>
      ) : null}

      {effectiveTab === 'scrobble' ? (
        <ScrobbleInsightsPanel accounts={accounts} onNotify={onNotify} />
      ) : (
        <>
          {error && (
            <AlertBanner
              tone="error"
              title={t('insights.failedToLoadLibrary')}
              description={error}
              action={
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => void loadInsights(range, true)}
                >
                  {t('common.retry')}
                </Button>
              }
            />
          )}

          {loading && !data ? (
            <InsightsSkeleton />
          ) : isEmptyLibrary ? (
            <section className="rounded-2xl bg-white dark:bg-zinc-900 border border-stone-200/90 dark:border-zinc-800 p-8">
              <EmptyState
                illustration={<InsightsSpectrumEmblem />}
                title={t('insights.noLibraryAnalyticsAvailable')}
                description={t('insights.connectYourMusicAccounts')}
                action={
                  <Button
                    variant="secondary"
                    size="sm"
                    loading={refreshing}
                    onClick={() => void loadInsights(range, true)}
                  >
                    {!refreshing && <RefreshCw className="size-3.5" aria-hidden="true" />}
                    {t('insights.refresh')}
                  </Button>
                }
              />
            </section>
          ) : data ? (
            <>
              {/* 1. Architectural 4-Metric Studio Telemetry Strip (Unified 3-Row Baseline) */}
              {(() => {
                const totalCached = data.summary.totalCachedTracks;
                const rawHealthPct =
                  totalCached > 0
                    ? Math.max(
                        0,
                        Math.min(100, ((totalCached - data.summary.openDeadTracks) / totalCached) * 100),
                      )
                    : 100;
                const healthPct =
                  data.summary.openDeadTracks > 0 ? Math.min(99.9, rawHealthPct) : rawHealthPct;
                const matchPct = Math.max(0, Math.min(100, data.summary.overallMatchRate));

                return (
                  <section className="rounded-2xl bg-white dark:bg-zinc-900 border border-stone-200/90 dark:border-zinc-800 shadow-[0_2px_12px_rgba(28,25,23,0.03)] grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 overflow-hidden">
                    <div className="p-5 border-b sm:border-r xl:border-b-0 border-stone-100 dark:border-zinc-800 flex flex-col justify-between gap-2">
                      <div className="text-[11.5px] font-medium text-stone-400 dark:text-zinc-500">
                        {t('insights.cachedLibraryTracks')}
                      </div>
                      <div className="text-[28px] font-bold font-mono tabular-nums tracking-tight text-stone-900 dark:text-zinc-100 leading-none">
                        {totalCached.toLocaleString()}
                      </div>
                      <div className="text-[11.5px] text-stone-500 dark:text-zinc-400 truncate">
                        {t('insights.activeAccountsRules', {
                          summaryActiveAccounts: data.summary.activeAccounts,
                          summaryTotalAccounts: data.summary.totalAccounts,
                          summaryEnabledRules: data.summary.enabledRules,
                          summaryTotalRules: data.summary.totalRules,
                        })}
                      </div>
                    </div>

                    <div className="relative p-5 border-b xl:border-b-0 xl:border-r border-stone-100 dark:border-zinc-800 flex flex-col justify-between gap-2">
                      <div className="text-[11.5px] font-medium text-stone-400 dark:text-zinc-500">
                        {t('insights.overallMatchRate')}
                      </div>
                      <div className="text-[28px] font-bold font-mono tabular-nums tracking-tight text-stone-900 dark:text-zinc-100 leading-none">
                        {matchPct.toFixed(1)}%
                      </div>
                      <div className="text-[11.5px] font-mono text-stone-500 dark:text-zinc-400 truncate">
                        {t('insights.exactDegradedReview', {
                          summarySyncedMappings: data.summary.syncedMappings,
                          summaryDegradedMappings: data.summary.degradedMappings,
                          summaryReviewMappings: data.summary.reviewMappings,
                        })}
                      </div>
                      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[2px] bg-stone-100 dark:bg-zinc-800">
                        <div
                          className="h-full bg-[#26664c] dark:bg-emerald-500 transition-all duration-500"
                          style={{ width: `${matchPct}%` }}
                        />
                      </div>
                    </div>

                    <div className="p-5 border-b sm:border-b-0 sm:border-r border-stone-100 dark:border-zinc-800 flex flex-col justify-between gap-2">
                      <div className="text-[11.5px] font-medium text-stone-400 dark:text-zinc-500">
                        {t('insights.tracksAddedInRange')}
                      </div>
                      <div className="text-[28px] font-bold font-mono tabular-nums tracking-tight text-stone-900 dark:text-zinc-100 leading-none">
                        +{data.summary.totalAddedInRange.toLocaleString()}
                      </div>
                      <div className="text-[11.5px] text-stone-500 dark:text-zinc-400 truncate">
                        {t('insights.runsIn', {
                          summaryTotalRunsInRange: data.summary.totalRunsInRange,
                          rangeSubtitle,
                        })}{' '}
                        · {formatDurationHuman(data.summary.avgRunDurationMs)}
                      </div>
                    </div>

                    <div className="relative p-5 flex flex-col justify-between gap-2">
                      <div className="text-[11.5px] font-medium text-stone-400 dark:text-zinc-500">
                        {t('recordRoom.catalogHealth')}
                      </div>
                      <div className="text-[28px] font-bold font-mono tabular-nums tracking-tight text-stone-900 dark:text-zinc-100 leading-none">
                        {healthPct.toFixed(1)}%
                      </div>
                      <div className="text-[11.5px] font-mono text-stone-500 dark:text-zinc-400 truncate">
                        {t('insights.openDeadTracks', {
                          summaryOpenDeadTracks: data.summary.openDeadTracks,
                        })}
                      </div>
                      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[2px] bg-stone-100 dark:bg-zinc-800">
                        <div
                          className={cn(
                            'h-full transition-all duration-500',
                            data.summary.openDeadTracks > 0
                              ? 'bg-[#c2842a]'
                              : 'bg-stone-900 dark:bg-zinc-200',
                          )}
                          style={{ width: `${healthPct}%` }}
                        />
                      </div>
                    </div>
                  </section>
                );
              })()}

              {/* 2. Hero Two-Column Showcase: Resident Artists Vinyl Wall + Version Purity */}
              <div className="grid grid-cols-1 lg:grid-cols-[1.28fr_1fr] gap-5 items-stretch">
                {/* Left: Resident Artists with REAL Portraits on Vinyl Discs */}
                <section className="rounded-2xl bg-white dark:bg-zinc-900 border border-stone-200/90 dark:border-zinc-800 shadow-[0_2px_12px_rgba(28,25,23,0.03)] flex flex-col overflow-hidden">
                  <div className="px-5 py-4 border-b border-stone-100 dark:border-zinc-800 flex items-baseline justify-between gap-3">
                    <div>
                      <h3 className="text-[15px] font-bold text-stone-900 dark:text-zinc-100">
                        {t('recordRoom.residentArtistsHall')}
                      </h3>
                      <p className="text-xs text-stone-400 dark:text-zinc-500 mt-0.5">
                        {t('insights.rankedByDeduplicatedCached')}
                      </p>
                    </div>
                    <span className="text-[11px] font-mono text-stone-400 dark:text-zinc-500 shrink-0">
                      TOP {data.topArtists.length}
                    </span>
                  </div>

                  <div className="p-5 flex-1 flex flex-col justify-between gap-5">
                    {data.topArtists.length === 0 ? (
                      <p className="text-xs text-stone-400 dark:text-zinc-500 text-center py-12">
                        {t('insights.noArtistDataCached')}
                      </p>
                    ) : (
                      <>
                        {/* Top 3 Featured Artist Vinyl Portraits */}
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                          {data.topArtists.slice(0, 3).map((artist, idx) => (
                            <div
                              key={`top3-${artist.artist}-${idx}`}
                              className="group/vinyl relative rounded-2xl bg-stone-50/85 dark:bg-zinc-950/60 border border-stone-200/75 dark:border-zinc-800 pt-5 pb-4 px-4 flex flex-col items-center text-center gap-3 hover:border-stone-300 dark:hover:border-zinc-700 transition-colors"
                            >
                              <span
                                className={cn(
                                  'absolute top-2.5 left-2.5 z-10 h-5 min-w-6 px-1.5 rounded-md text-[10px] font-mono font-bold grid place-items-center tabular-nums',
                                  idx === 0
                                    ? 'bg-[#d85a2b] text-white'
                                    : 'bg-stone-900/90 text-white dark:bg-zinc-100 dark:text-zinc-900',
                                )}
                              >
                                {String(idx + 1).padStart(2, '0')}
                              </span>
                              <ArtistVinylDisc
                                name={artist.artist}
                                imageUrl={artist.avatarUrl}
                                size="lg"
                              />
                              <div className="min-w-0 w-full space-y-1">
                                <div
                                  className="text-[13.5px] font-bold text-stone-900 dark:text-zinc-100 truncate"
                                  title={artist.artist}
                                >
                                  {artist.artist}
                                </div>
                                <div className="flex items-center justify-center gap-2">
                                  <span className="text-xs font-mono font-semibold text-stone-600 dark:text-zinc-300 tabular-nums">
                                    {t('insights.trk', { artistTrackCount: artist.trackCount })}
                                  </span>
                                  {artist.platforms.length > 0 && (
                                    <span className="inline-flex items-center -space-x-1">
                                      {artist.platforms.slice(0, 4).map((p) => (
                                        <span
                                          key={p}
                                          title={getPlatformLabel(p, isEn)}
                                          className="inline-grid place-items-center size-4 rounded-full bg-white dark:bg-zinc-900 ring-1 ring-stone-200/90 dark:ring-zinc-700"
                                        >
                                          <PlatformLogo platform={p} className="size-2.5" />
                                        </span>
                                      ))}
                                    </span>
                                  )}
                                </div>
                              </div>
                            </div>
                          ))}
                        </div>

                        {/* Ranks #04 - #10 Editorial Rows with Real Mini Portraits */}
                        {data.topArtists.length > 3 && (
                          <div className="border-t border-stone-100 dark:border-zinc-800 pt-3">
                            {data.topArtists.slice(3).map((artist, offsetIdx) => {
                              const idx = offsetIdx + 3;
                              const pct = Math.max(8, (artist.trackCount / maxArtistTracks) * 100);
                              return (
                                <div
                                  key={`${artist.artist}-${idx}`}
                                  className="py-2 flex items-center gap-3 border-b border-stone-100/80 dark:border-zinc-800/70 last:border-b-0"
                                >
                                  <span className="w-5 text-[11px] font-mono tabular-nums text-stone-400 dark:text-zinc-500 shrink-0">
                                    {String(idx + 1).padStart(2, '0')}
                                  </span>
                                  <ArtistVinylDisc
                                    name={artist.artist}
                                    imageUrl={artist.avatarUrl}
                                    size="sm"
                                  />
                                  <span
                                    className="text-[13px] font-medium text-stone-900 dark:text-zinc-100 truncate w-24 sm:w-28 shrink-0"
                                    title={artist.artist}
                                  >
                                    {artist.artist}
                                  </span>
                                  <div className="flex-1 h-1.5 rounded-full bg-stone-100 dark:bg-zinc-800 overflow-hidden">
                                    <div
                                      className="h-full rounded-full bg-stone-900 dark:bg-zinc-200 transition-all duration-500"
                                      style={{ width: `${pct}%` }}
                                    />
                                  </div>
                                  <div className="hidden sm:flex items-center -space-x-1 shrink-0">
                                    {artist.platforms.slice(0, 3).map((platform) => (
                                      <span
                                        key={platform}
                                        title={getPlatformLabel(platform, isEn)}
                                        className="inline-grid place-items-center size-4.5 rounded-full bg-white dark:bg-zinc-900 ring-1 ring-stone-200/90 dark:ring-zinc-700"
                                      >
                                        <PlatformLogo platform={platform} className="size-3" />
                                      </span>
                                    ))}
                                  </div>
                                  <span className="text-xs font-mono tabular-nums text-stone-600 dark:text-zinc-300 w-14 text-right shrink-0">
                                    {t('insights.trk', { artistTrackCount: artist.trackCount })}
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

                {/* Right: Version Purity & Distribution */}
                <section className="rounded-2xl bg-white dark:bg-zinc-900 border border-stone-200/90 dark:border-zinc-800 shadow-[0_2px_12px_rgba(28,25,23,0.03)] flex flex-col overflow-hidden">
                  <div className="px-5 py-4 border-b border-stone-100 dark:border-zinc-800 flex items-baseline justify-between gap-3">
                    <div>
                      <h3 className="text-[15px] font-bold text-stone-900 dark:text-zinc-100">
                        {t('insights.versionDistributionStudioVs')}
                      </h3>
                      <p className="text-xs text-stone-400 dark:text-zinc-500 mt-0.5">
                        {t('insights.shareOfStudioLive')}
                      </p>
                    </div>
                    {activeVersionItem && (
                      <span className="text-xs font-mono font-semibold text-[#c84d20] dark:text-[#ee8358] tabular-nums shrink-0">
                        {t(VERSION_VISUALS[activeVersionItem.versionType].shortKey)} ·{' '}
                        {activeVersionItem.percentage.toFixed(1)}%
                      </span>
                    )}
                  </div>

                  <div className="p-5 flex-1 flex flex-col justify-between gap-5">
                    {totalVersionCount === 0 ? (
                      <p className="text-xs text-stone-400 dark:text-zinc-500 text-center py-12">
                        {t('insights.noVersionClassificationData')}
                      </p>
                    ) : (
                      <>
                        {/* Sleek Tactile Composition Ribbon */}
                        <div className="space-y-2.5">
                          <div className="h-3.5 w-full rounded-full bg-stone-100 dark:bg-zinc-800 overflow-hidden flex gap-0.5 p-0.5">
                            {data.versionDistribution
                              .filter((item) => item.count > 0)
                              .map((item) => {
                                const visual = VERSION_VISUALS[item.versionType];
                                const isHovered = hoveredVersion === item.versionType;
                                return (
                                  <button
                                    key={item.versionType}
                                    type="button"
                                    onMouseEnter={() => setHoveredVersion(item.versionType)}
                                    onMouseLeave={() => setHoveredVersion(null)}
                                    title={`${t(visual.key)}: ${item.count} (${item.percentage.toFixed(1)}%)`}
                                    style={{
                                      width: `${Math.max(3, item.percentage)}%`,
                                      backgroundColor: isDark ? visual.darkColor : visual.color,
                                      opacity: hoveredVersion && !isHovered ? 0.35 : 1,
                                    }}
                                    className="h-full rounded-full transition-opacity cursor-pointer"
                                  />
                                );
                              })}
                          </div>
                        </div>

                        {/* Interactive 2x3 Studio Breakdown Tiles */}
                        <div className="grid grid-cols-2 gap-2.5 flex-1 content-start">
                          {data.versionDistribution.map((item) => {
                            const visual = VERSION_VISUALS[item.versionType];
                            const isHovered = hoveredVersion === item.versionType;
                            const barWidth = item.count > 0 ? Math.max(3, item.percentage) : 0;
                            return (
                              <button
                                key={item.versionType}
                                type="button"
                                onMouseEnter={() => setHoveredVersion(item.versionType)}
                                onMouseLeave={() => setHoveredVersion(null)}
                                onFocus={() => setHoveredVersion(item.versionType)}
                                onBlur={() => setHoveredVersion(null)}
                                className={cn(
                                  'w-full px-3.5 py-3 rounded-xl border text-left transition-[background-color,border-color] space-y-2 cursor-pointer',
                                  isHovered
                                    ? 'border-stone-400 dark:border-zinc-600 bg-stone-50 dark:bg-zinc-800/80'
                                    : 'border-stone-200/75 dark:border-zinc-800 bg-stone-50/40 dark:bg-zinc-950/35 hover:border-stone-300 dark:hover:border-zinc-700',
                                )}
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <div className="flex items-center gap-1.5 min-w-0">
                                    <span
                                      className={cn('size-2 rounded-full shrink-0', visual.dotClass)}
                                    />
                                    <span className="text-xs font-medium text-stone-800 dark:text-zinc-200 truncate">
                                      {t(visual.key)}
                                    </span>
                                  </div>
                                  <span className="text-[11px] font-mono tabular-nums text-stone-400 dark:text-zinc-500 shrink-0">
                                    {item.percentage.toFixed(1)}%
                                  </span>
                                </div>
                                <div className="flex items-end justify-between gap-2">
                                  <span className="text-base font-bold font-mono tabular-nums text-stone-900 dark:text-zinc-100 leading-none">
                                    {item.count.toLocaleString()}
                                  </span>
                                  <div className="w-16 h-1 rounded-full bg-stone-200/80 dark:bg-zinc-800 overflow-hidden mb-0.5">
                                    <div
                                      className="h-full rounded-full transition-all duration-300"
                                      style={{
                                        width: `${barWidth}%`,
                                        backgroundColor: isDark ? visual.darkColor : visual.color,
                                      }}
                                    />
                                  </div>
                                </div>
                              </button>
                            );
                          })}
                        </div>

                        {/* Copyright Gaps Compact Summary Footer (links visually into below section) */}
                        <div className="pt-3 border-t border-stone-100 dark:border-zinc-800 flex items-center justify-between text-xs text-stone-500 dark:text-zinc-400">
                          <span>{t('insights.copyrightGapsDeadTracks')}</span>
                          <span
                            className={cn(
                              'font-mono font-semibold tabular-nums',
                              totalCopyrightGaps > 0
                                ? 'text-[#c84d20] dark:text-[#ee8358]'
                                : 'text-[#26664c] dark:text-emerald-400',
                            )}
                          >
                            {t('insights.total', { gapTotalGap: totalCopyrightGaps })}
                          </span>
                        </div>
                      </>
                    )}
                  </div>
                </section>
              </div>

              {/* 3. Cross-Platform Sync Coverage Ledger (Active Platforms Only, Warm Studio Palette) */}
              <section className="rounded-2xl bg-white dark:bg-zinc-900 border border-stone-200/90 dark:border-zinc-800 shadow-[0_2px_12px_rgba(28,25,23,0.03)] overflow-hidden">
                <div className="px-5 py-4 border-b border-stone-100 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-[15px] font-bold text-stone-900 dark:text-zinc-100">
                      {t('insights.crossPlatformSyncCoverage')}
                    </h3>
                    <p className="text-xs text-stone-400 dark:text-zinc-500 mt-0.5">
                      {t('insights.cachedCatalogSizeAnd')}
                    </p>
                  </div>
                  <div className="hidden md:flex items-center gap-4 text-[11.5px] text-stone-500 dark:text-zinc-400">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="size-2 rounded-full bg-[#26664c] dark:bg-emerald-500" />
                      {t('common.synced')}
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="size-2 rounded-full bg-[#c2842a]" />
                      {t('common.degraded2')}
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="size-2 rounded-full bg-stone-400 dark:bg-zinc-500" />
                      {t('insights.review')}
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="size-2 rounded-full bg-[#d85a2b]" />
                      {t('common.notFound')}
                    </span>
                  </div>
                </div>

                {activePlatformCoverage.length === 0 ? (
                  <p className="text-xs text-stone-400 dark:text-zinc-500 text-center py-8">
                    {t('insights.noPlatformCoverageData')}
                  </p>
                ) : (
                  <div>
                    <div className="hidden md:grid grid-cols-[200px_minmax(160px,1fr)_224px_76px] items-center gap-4 px-5 py-2.5 text-[11px] font-medium text-stone-400 dark:text-zinc-500 bg-stone-50/75 dark:bg-zinc-950/50 border-b border-stone-100 dark:border-zinc-800/80">
                      <span>{t('library.colPlatform')}</span>
                      <span>{t('insights.crossPlatformSyncCoverage')}</span>
                      <div className="grid grid-cols-4 gap-1 text-right">
                        <span className="truncate">{t('insights.synced')}</span>
                        <span className="truncate">{t('common.degraded')}</span>
                        <span className="truncate">{t('common.review')}</span>
                        <span className="truncate">{t('common.notFound')}</span>
                      </div>
                      <span className="text-right">%</span>
                    </div>

                    <div>
                      {activePlatformCoverage.map((row) => {
                        const effective =
                          row.synced + row.degraded + row.needsReview + row.notFound;
                        const syncedPct = effective > 0 ? (row.synced / effective) * 100 : 0;
                        const degradedPct = effective > 0 ? (row.degraded / effective) * 100 : 0;
                        const reviewPct = effective > 0 ? (row.needsReview / effective) * 100 : 0;
                        const notFoundPct = effective > 0 ? (row.notFound / effective) * 100 : 0;

                        return (
                          <div
                            key={row.platform}
                            className="px-5 py-3 border-b border-stone-100 dark:border-zinc-800/80 last:border-b-0 hover:bg-stone-50/70 dark:hover:bg-zinc-800/30 transition-[background-color] flex flex-col gap-2 md:grid md:grid-cols-[200px_minmax(160px,1fr)_224px_76px] md:items-center md:gap-4"
                          >
                            <div className="flex items-center justify-between md:justify-start gap-2.5 min-w-0">
                              <div className="flex items-center gap-2.5 min-w-0">
                                <span className="size-7 rounded-full bg-stone-50 dark:bg-zinc-800 border border-stone-200/80 dark:border-zinc-700 grid place-items-center shrink-0">
                                  <PlatformLogo platform={row.platform} className="size-4" />
                                </span>
                                <div className="min-w-0">
                                  <div className="text-[13px] font-semibold text-stone-900 dark:text-zinc-100 truncate leading-tight">
                                    {getPlatformLabel(row.platform, isEn)}
                                  </div>
                                  <div className="flex items-center gap-1.5 text-[11px] font-mono tabular-nums text-stone-400 dark:text-zinc-500 leading-tight mt-0.5">
                                    <span>
                                      {t('insights.cached', {
                                        cachedTracksToLocaleString: row.cachedTracks.toLocaleString(),
                                      })}
                                    </span>
                                    {row.openDeadTracks > 0 && (
                                      <span className="text-[#c84d20] dark:text-[#ee8358]">
                                        · {t('insights.dead', { rowOpenDeadTracks: row.openDeadTracks })}
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </div>

                              <span className="md:hidden text-sm font-semibold font-mono tabular-nums text-stone-900 dark:text-zinc-100 shrink-0">
                                {effective > 0 ? `${row.matchRate.toFixed(1)}%` : '--'}
                              </span>
                            </div>

                            <div className="min-w-0">
                              {effective > 0 ? (
                                <div
                                  className="h-2 w-full rounded-full bg-stone-100 dark:bg-zinc-800 overflow-hidden flex gap-px"
                                  role="img"
                                  aria-label={`${getPlatformLabel(row.platform, isEn)} ${row.matchRate.toFixed(1)}%`}
                                >
                                  {syncedPct > 0 && (
                                    <div
                                      className="h-full bg-[#26664c] dark:bg-emerald-500 transition-all duration-500"
                                      style={{ width: `${syncedPct}%` }}
                                      title={`${t('common.synced')}: ${row.synced} (${syncedPct.toFixed(1)}%)`}
                                    />
                                  )}
                                  {degradedPct > 0 && (
                                    <div
                                      className="h-full bg-[#c2842a] transition-all duration-500"
                                      style={{ width: `${degradedPct}%` }}
                                      title={`${t('common.degraded2')}: ${row.degraded} (${degradedPct.toFixed(1)}%)`}
                                    />
                                  )}
                                  {reviewPct > 0 && (
                                    <div
                                      className="h-full bg-stone-400 dark:bg-zinc-500 transition-all duration-500"
                                      style={{ width: `${reviewPct}%` }}
                                      title={`${t('insights.needsReview')}: ${row.needsReview} (${reviewPct.toFixed(1)}%)`}
                                    />
                                  )}
                                  {notFoundPct > 0 && (
                                    <div
                                      className="h-full bg-[#d85a2b] transition-all duration-500"
                                      style={{ width: `${notFoundPct}%` }}
                                      title={`${t('common.notFound')}: ${row.notFound} (${notFoundPct.toFixed(1)}%)`}
                                    />
                                  )}
                                </div>
                              ) : (
                                <span className="text-xs text-stone-400 dark:text-zinc-500">
                                  {t('insights.currentlyUsedAsA')}
                                </span>
                              )}
                            </div>

                            <div className="hidden md:grid grid-cols-4 gap-1 text-right text-xs font-mono tabular-nums">
                              {effective > 0 ? (
                                <>
                                  <span
                                    className={
                                      row.synced > 0
                                        ? 'text-stone-800 dark:text-zinc-200 font-medium'
                                        : 'text-stone-300 dark:text-zinc-700'
                                    }
                                  >
                                    {row.synced}
                                  </span>
                                  <span
                                    className={
                                      row.degraded > 0
                                        ? 'text-[#b3741c] dark:text-amber-400 font-medium'
                                        : 'text-stone-300 dark:text-zinc-700'
                                    }
                                  >
                                    {row.degraded}
                                  </span>
                                  <span
                                    className={
                                      row.needsReview > 0
                                        ? 'text-stone-600 dark:text-zinc-400 font-medium'
                                        : 'text-stone-300 dark:text-zinc-700'
                                    }
                                  >
                                    {row.needsReview}
                                  </span>
                                  <span
                                    className={
                                      row.notFound > 0
                                        ? 'text-[#c84d20] dark:text-[#ee8358] font-medium'
                                        : 'text-stone-300 dark:text-zinc-700'
                                    }
                                  >
                                    {row.notFound}
                                  </span>
                                </>
                              ) : (
                                <span className="col-span-4 text-stone-300 dark:text-zinc-700">--</span>
                              )}
                            </div>

                            <div
                              className="hidden md:block text-right font-mono tabular-nums"
                              title={t('insights.mapped', { rowTotalMappings: row.totalMappings })}
                            >
                              <span
                                className={cn(
                                  'text-[13.5px] font-bold',
                                  effective === 0
                                    ? 'text-stone-400 dark:text-zinc-500'
                                    : row.matchRate >= 85
                                      ? 'text-[#26664c] dark:text-emerald-400'
                                      : row.matchRate >= 65
                                        ? 'text-stone-900 dark:text-zinc-100'
                                        : 'text-[#c84d20] dark:text-[#ee8358]',
                                )}
                              >
                                {effective > 0 ? `${row.matchRate.toFixed(1)}%` : '--'}
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {inactivePlatforms.length > 0 && (
                      <div className="px-5 py-2.5 border-t border-stone-100 dark:border-zinc-800 bg-stone-50/55 dark:bg-zinc-950/35 text-[11.5px] text-stone-400 dark:text-zinc-500">
                        {t('insights.inactivePlatformsFooter', {
                          platforms: inactivePlatforms
                            .map((p) => getPlatformLabel(p.platform, isEn))
                            .join(' · '),
                        })}
                      </div>
                    )}
                  </div>
                )}
              </section>

              {/* 4. Bottom Two-Column Editorial Telemetry: Sync Trend + Copyright Gaps */}
              <div className="grid grid-cols-1 xl:grid-cols-[1.35fr_1fr] gap-5 items-stretch">
                {/* Sync Activity & Duration Trend */}
                <section className="rounded-2xl bg-white dark:bg-zinc-900 border border-stone-200/90 dark:border-zinc-800 shadow-[0_2px_12px_rgba(28,25,23,0.03)] flex flex-col overflow-hidden">
                  <div className="px-5 py-4 border-b border-stone-100 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                      <h3 className="text-[15px] font-bold text-stone-900 dark:text-zinc-100">
                        {t('insights.syncActivityDurationTrend')}
                      </h3>
                      <div className="flex items-center gap-3.5 text-xs text-stone-500 dark:text-zinc-400">
                        {(trendMetric === 'all' || trendMetric === 'added') && (
                          <span className="inline-flex items-center gap-1.5">
                            <span className="size-2 rounded-full bg-stone-900 dark:bg-zinc-200" />
                            {t('insights.addedTracks')}
                          </span>
                        )}
                        {(trendMetric === 'all' || trendMetric === 'runs') && (
                          <span className="inline-flex items-center gap-1.5">
                            <span className="size-2 rounded-full bg-[#d85a2b]" />
                            {t('insights.syncRuns')}
                          </span>
                        )}
                      </div>
                    </div>

                    <SegmentedControl
                      value={trendMetric}
                      onChange={(val) => setTrendMetric(val as 'all' | 'added' | 'runs')}
                      options={[
                        { value: 'all', label: t('insights.metricAll') },
                        { value: 'added', label: t('insights.metricAdded') },
                        { value: 'runs', label: t('insights.metricRuns') },
                      ]}
                    />
                  </div>

                  <div className="p-5 flex-1 flex flex-col justify-between gap-4">
                    {trendSummary.points.length === 0 ? (
                      <div className="py-10 text-center text-xs text-stone-400 dark:text-zinc-500">
                        {t('insights.noSyncRunsRecorded')}
                      </div>
                    ) : (
                      <>
                        <div className="flex flex-wrap items-center gap-x-7 gap-y-2">
                          <div>
                            <div className="text-[11px] text-stone-400 dark:text-zinc-500">
                              {t('insights.totalAddedLabel')}
                            </div>
                            <div className="text-sm font-bold font-mono tabular-nums text-stone-900 dark:text-zinc-100 mt-0.5">
                              +{trendSummary.totalAdded.toLocaleString()}
                            </div>
                          </div>
                          <div>
                            <div className="text-[11px] text-stone-400 dark:text-zinc-500">
                              {t('insights.totalRunsLabel')}
                            </div>
                            <div className="text-sm font-bold font-mono tabular-nums text-stone-900 dark:text-zinc-100 mt-0.5">
                              {trendSummary.totalRuns.toLocaleString()}
                            </div>
                          </div>
                          <div>
                            <div className="text-[11px] text-stone-400 dark:text-zinc-500">
                              {t('insights.avgDurationLabel')}
                            </div>
                            <div className="text-sm font-bold font-mono tabular-nums text-stone-900 dark:text-zinc-100 mt-0.5">
                              {formatDurationHuman(data.summary.avgRunDurationMs)}
                            </div>
                          </div>
                          {trendSummary.peakPoint && trendSummary.peakPoint.addedTracks > 0 && (
                            <div>
                              <div className="text-[11px] text-stone-400 dark:text-zinc-500">
                                {t('insights.dailyPeakLabel')}
                              </div>
                              <div className="text-sm font-bold font-mono tabular-nums text-stone-900 dark:text-zinc-100 mt-0.5">
                                {formatShortDate(trendSummary.peakPoint.date)} (+
                                {trendSummary.peakPoint.addedTracks.toLocaleString()})
                              </div>
                            </div>
                          )}
                        </div>

                        <EChartBox
                          option={trendChartOption}
                          height={210}
                          ariaLabel={t('insights.syncActivityTrendChart')}
                        />

                        <div className="pt-2.5 border-t border-stone-100 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-stone-400 dark:text-zinc-500">
                          <span>
                            {t('common.success')}{' '}
                            <span className="text-[#26664c] dark:text-emerald-400 font-semibold">
                              {trendSummary.totalSuccess}
                            </span>{' '}
                            /{' '}
                            {t('common.failed')}{' '}
                            <span
                              className={
                                trendSummary.totalFailed > 0
                                  ? 'text-[#c84d20] dark:text-[#ee8358] font-semibold'
                                  : undefined
                              }
                            >
                              {trendSummary.totalFailed}
                            </span>
                          </span>
                          <span>
                            {t('insights.generatedAt')}:{' '}
                            {new Date(data.generatedAt).toLocaleString(
                              locale === 'en-US' ? 'en-US' : 'zh-CN',
                            )}
                          </span>
                        </div>
                      </>
                    )}
                  </div>
                </section>

                {/* Clean Editorial Copyright Gaps Breakdown (Replaces Hot-Pink ECharts Bar) */}
                <section className="rounded-2xl bg-white dark:bg-zinc-900 border border-stone-200/90 dark:border-zinc-800 shadow-[0_2px_12px_rgba(28,25,23,0.03)] flex flex-col overflow-hidden">
                  <div className="px-5 py-4 border-b border-stone-100 dark:border-zinc-800 flex items-center justify-between gap-3">
                    <div>
                      <h3 className="text-[15px] font-bold text-stone-900 dark:text-zinc-100">
                        {t('insights.copyrightGapsDeadTracks')}
                      </h3>
                      <div className="flex flex-wrap items-center gap-3 mt-1 text-[11px] text-stone-400 dark:text-zinc-500">
                        <span className="inline-flex items-center gap-1.5">
                          <span className="size-2 rounded-full bg-[#d85a2b]" />
                          {t('common.notFound')}
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                          <span className="size-2 rounded-full bg-[#c2842a]" />
                          {t('insights.dead2')}
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                          <span className="size-2 rounded-full bg-stone-700 dark:bg-zinc-400" />
                          {t('common.degraded')}
                        </span>
                      </div>
                    </div>
                    {data.copyrightGaps.length > 0 && (
                      <span className="px-2.5 py-1 rounded-lg bg-stone-100 dark:bg-zinc-800 text-xs font-mono font-semibold text-[#c84d20] dark:text-[#ee8358] tabular-nums shrink-0">
                        {t('insights.total', { gapTotalGap: totalCopyrightGaps })}
                      </span>
                    )}
                  </div>

                  <div className="p-5 flex-1 flex flex-col justify-center">
                    {data.copyrightGaps.length === 0 ? (
                      <div className="flex flex-col items-center justify-center text-center py-8 gap-2">
                        <div className="size-10 rounded-full bg-emerald-50 dark:bg-emerald-950/40 text-[#26664c] dark:text-emerald-400 grid place-items-center">
                          <CheckCircle2 className="size-5" />
                        </div>
                        <p className="text-sm font-semibold text-stone-900 dark:text-zinc-100">
                          {t('insights.allPlatformsHealthyZero')}
                        </p>
                        <p className="text-xs text-stone-400 dark:text-zinc-500 max-w-xs leading-relaxed">
                          {t('insights.noMissingGrayedOut')}
                        </p>
                      </div>
                    ) : (
                      <div className="space-y-4">
                        {data.copyrightGaps.map((gap) => {
                          const totalW = Math.max(6, (gap.totalGap / maxGapCount) * 100);
                          const nfRatio = gap.totalGap > 0 ? (gap.notFoundCount / gap.totalGap) * 100 : 0;
                          const deadRatio = gap.totalGap > 0 ? (gap.openDeadCount / gap.totalGap) * 100 : 0;
                          const degRatio = gap.totalGap > 0 ? (gap.degradedCount / gap.totalGap) * 100 : 0;
                          return (
                            <div key={gap.platform} className="space-y-1.5">
                              <div className="flex items-center justify-between gap-2 text-xs">
                                <div className="flex items-center gap-2 min-w-0">
                                  <PlatformLogo platform={gap.platform} className="size-4 shrink-0" />
                                  <span className="font-semibold text-stone-900 dark:text-zinc-100 truncate">
                                    {getPlatformLabel(gap.platform, isEn)}
                                  </span>
                                </div>
                                <div className="flex items-center gap-2.5 text-[11px] font-mono tabular-nums shrink-0">
                                  {gap.notFoundCount > 0 && (
                                    <span className="text-[#c84d20] dark:text-[#ee8358]">
                                      {t('common.notFound')} {gap.notFoundCount}
                                    </span>
                                  )}
                                  {gap.openDeadCount > 0 && (
                                    <span className="text-[#b3741c] dark:text-amber-400">
                                      {t('insights.dead2')} {gap.openDeadCount}
                                    </span>
                                  )}
                                  {gap.degradedCount > 0 && (
                                    <span className="text-stone-500 dark:text-zinc-400">
                                      {t('common.degraded')} {gap.degradedCount}
                                    </span>
                                  )}
                                  <span className="font-bold text-stone-900 dark:text-zinc-100 w-7 text-right">
                                    {gap.totalGap}
                                  </span>
                                </div>
                              </div>

                              <div className="h-2 w-full rounded-full bg-stone-100 dark:bg-zinc-800 overflow-hidden">
                                <div
                                  className="h-full rounded-full overflow-hidden flex gap-px transition-all duration-500"
                                  style={{ width: `${totalW}%` }}
                                >
                                  {nfRatio > 0 && (
                                    <div
                                      className="h-full bg-[#d85a2b]"
                                      style={{ width: `${nfRatio}%` }}
                                    />
                                  )}
                                  {deadRatio > 0 && (
                                    <div
                                      className="h-full bg-[#c2842a]"
                                      style={{ width: `${deadRatio}%` }}
                                    />
                                  )}
                                  {degRatio > 0 && (
                                    <div
                                      className="h-full bg-stone-700 dark:bg-zinc-400"
                                      style={{ width: `${degRatio}%` }}
                                    />
                                  )}
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </section>
              </div>
            </>
          ) : null}
        </>
      )}
    </div>
  );
}
