import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowRight,
  BadgeCheck,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Loader2,
  Play,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type {
  PlatformAccountDto,
  PlaylistSummary,
  VersionPolicy,
  VideoCreatorInfoDto,
  VideoCreatorSubscriptionDto,
  VideoCreatorUploadItemDto,
  VideoCreatorUploadsResponseDto,
} from '@tunesync/shared';
import { isVideoPlatform } from '@tunesync/shared';
import { api } from '../api';
import { useI18n, type TranslationKey } from '../lib/i18n';
import { PlatformLogo } from './PlatformLogos';
import { CreatorBroadcastEmblem } from './EmptyIllustrations';
import { formatDuration, getPlatformLabel } from './Badges';
import { VideoEmbedPlayer, type VideoEmbedTarget } from './VideoEmbedPlayer';
import { Button, EmptyState, Select, Switch, cn, type SelectOption } from './ui';

interface CreatorPreset {
  platform: 'bilibili' | 'youtube';
  creatorId: string;
  monogram: string;
  monogramSub?: string;
  nameKey:
    | 'videoLibrary.presetSony'
    | 'videoLibrary.presetWarner'
    | 'videoLibrary.presetUniversal'
    | 'videoLibrary.presetJvr'
    | 'videoLibrary.presetFirstTake'
    | 'videoLibrary.presetOfficialArtist';
}

const CREATOR_FEED_PRESETS: CreatorPreset[] = [
  {
    platform: 'bilibili',
    creatorId: '40966108',
    monogram: 'SONY',
    monogramSub: 'MUSIC',
    nameKey: 'videoLibrary.presetSony',
  },
  {
    platform: 'bilibili',
    creatorId: '17292488',
    monogram: 'W',
    monogramSub: 'WARNER',
    nameKey: 'videoLibrary.presetWarner',
  },
  {
    platform: 'bilibili',
    creatorId: '475398780',
    monogram: 'UMG',
    monogramSub: 'GLOBAL',
    nameKey: 'videoLibrary.presetUniversal',
  },
  {
    platform: 'bilibili',
    creatorId: '165187042',
    monogram: 'JVR',
    monogramSub: 'MUSIC',
    nameKey: 'videoLibrary.presetJvr',
  },
  {
    platform: 'youtube',
    creatorId: 'UC9zY_E8mcAo_Oq772LEZq8Q',
    monogram: 'FIRST',
    monogramSub: 'TAKE',
    nameKey: 'videoLibrary.presetFirstTake',
  },
  {
    platform: 'youtube',
    creatorId: 'UCEdvpU2pFRCVqU6yIPyTpMQ',
    monogram: 'M',
    monogramSub: 'OFFICIAL',
    nameKey: 'videoLibrary.presetOfficialArtist',
  },
];

function resolveUploadThumbUrl(
  platform: 'bilibili' | 'youtube',
  item: VideoCreatorUploadItemDto,
): string | null {
  const raw = item.video.coverUrl?.trim();
  if (raw) {
    if (raw.startsWith('//')) return `https:${raw}`;
    if (raw.startsWith('http://')) return raw.replace(/^http:\/\//, 'https://');
    return raw;
  }
  if (platform === 'youtube' && /^[a-zA-Z0-9_-]{11}$/.test(item.video.trackId)) {
    return `https://i.ytimg.com/vi/${item.video.trackId}/hqdefault.jpg`;
  }
  return null;
}

function formatReadableSchedule(
  cron: string | null | undefined,
  t: (key: TranslationKey) => string,
): string {
  if (!cron) return t('videoLibrary.feedScheduleManualShort');
  const trimmed = cron.trim();
  if (trimmed === '0 */6 * * *') return t('videoLibrary.feedScheduleEvery6hShort');
  if (trimmed === '0 9 * * *') return t('videoLibrary.feedScheduleDailyShort');
  if (trimmed === '0 9 * * 1') return t('videoLibrary.feedScheduleWeeklyShort');
  return trimmed;
}

function formatShortVersionPolicy(
  policy: VersionPolicy,
  t: (key: TranslationKey) => string,
): string {
  if (policy === 'PREFER_LIVE' || policy === 'STRICT_LIVE') {
    return t('videoLibrary.policyPreferLive');
  }
  if (policy === 'PREFER_STUDIO' || policy === 'STRICT_STUDIO') {
    return t('videoLibrary.policyPreferStudio');
  }
  return t('videoLibrary.policyKeepSource');
}

function LightboxVideoCard({
  platform,
  creatorName,
  item,
  onPlay,
  openVideoLabel,
}: {
  platform: 'bilibili' | 'youtube';
  creatorName: string;
  item: VideoCreatorUploadItemDto;
  onPlay: () => void;
  openVideoLabel: string;
}) {
  const thumbUrl = resolveUploadThumbUrl(platform, item);
  const [imgFailed, setImgFailed] = useState(false);

  const artistStr = item.cleanedArtists.join(' / ');
  const extractedLabel = artistStr ? `${item.cleanedTitle} · ${artistStr}` : item.cleanedTitle;

  return (
    <div className="group flex flex-col min-w-0">
      {/* 16:9 MV Video Thumbnail */}
      <div
        role="button"
        tabIndex={0}
        onClick={onPlay}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onPlay();
          }
        }}
        title={item.video.title}
        className="relative aspect-video rounded-xl overflow-hidden bg-gradient-to-br from-[#23262C] via-[#1B1D22] to-[#131518] border border-stone-200/80 dark:border-zinc-800 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#D65427]"
      >
        {thumbUrl && !imgFailed ? (
          <img
            src={thumbUrl}
            alt={item.video.title}
            referrerPolicy="no-referrer"
            loading="lazy"
            onError={() => setImgFailed(true)}
            className="size-full object-cover transition-transform duration-300 group-hover:scale-[1.03]" decoding="async"
          />
        ) : (
          <div className="size-full p-3 flex flex-col justify-between bg-gradient-to-br from-[#262930] to-[#17191E] text-stone-300">
            <span className="text-[10px] font-mono uppercase tracking-wider text-stone-400 truncate">
              {creatorName}
            </span>
            <p className="text-[11.5px] font-medium leading-snug line-clamp-2 text-stone-200">
              {item.video.title}
            </p>
          </div>
        )}

        {/* Subtle bottom vignette */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/55 via-black/10 to-transparent opacity-80 group-hover:opacity-95 transition-opacity"
        />

        {/* Center Play Medallion */}
        <div className="pointer-events-none absolute inset-0 grid place-items-center">
          <span className="size-9 rounded-full bg-black/55 backdrop-blur-xs border border-white/25 text-white grid place-items-center shadow-md transition-all duration-200 group-hover:scale-110 group-hover:bg-[#D65427] group-hover:border-[#EE7C52]">
            <Play className="size-3.5 fill-current ml-0.5" aria-hidden="true" />
          </span>
        </div>

        {/* Top-Right External Link */}
        {item.video.externalUrl && (
          <a
            href={item.video.externalUrl}
            target="_blank"
            rel="noreferrer"
            onClick={(e) => e.stopPropagation()}
            title={openVideoLabel}
            className="absolute top-2 right-2 size-6 rounded-md bg-black/55 hover:bg-black/80 text-white/90 grid place-items-center opacity-0 group-hover:opacity-100 transition-opacity"
          >
            <ExternalLink className="size-3" />
          </a>
        )}

        {/* Bottom-Right Duration Pill */}
        {item.video.durationMs ? (
          <span className="pointer-events-none absolute bottom-2 right-2 px-1.5 py-[2px] rounded bg-black/72 text-white font-mono text-[10.5px] leading-none tabular-nums">
            {formatDuration(item.video.durationMs)}
          </span>
        ) : null}
      </div>

      {/* Extracted Clean Track Tag directly below thumbnail */}
      <div
        className="mt-2 rounded-lg border border-stone-200/85 dark:border-zinc-800 bg-stone-50/85 dark:bg-zinc-950/60 px-2.5 py-1.5 flex items-center gap-1.5 min-w-0"
        title={`${item.video.title}\n→ ${extractedLabel}`}
      >
        <ArrowDown className="size-3 text-[#C94A22] dark:text-[#EE7C52] shrink-0" aria-hidden="true" />
        <span className="text-[12px] font-medium text-stone-800 dark:text-zinc-200 truncate">
          {item.cleanedTitle}
        </span>
        {artistStr && (
          <span className="text-[11.5px] text-stone-500 dark:text-zinc-400 truncate">
            · {artistStr}
          </span>
        )}
      </div>
    </div>
  );
}

export function VideoCreatorFeedPanel({
  accounts,
  onNotify,
  onRefreshGlobal,
}: {
  accounts: PlatformAccountDto[];
  onNotify: (msg: string, isError?: boolean) => void;
  onRefreshGlobal: () => Promise<void> | void;
}) {
  const { t, isEn } = useI18n();

  const videoAccounts = useMemo(
    () => accounts.filter((a) => isVideoPlatform(a.platform)),
    [accounts],
  );
  const musicAccounts = useMemo(
    () => accounts.filter((a) => !isVideoPlatform(a.platform)),
    [accounts],
  );

  const [subscriptions, setSubscriptions] = useState<VideoCreatorSubscriptionDto[]>([]);
  const [loadingSubs, setLoadingSubs] = useState(true);
  const [syncingRuleId, setSyncingRuleId] = useState<string | null>(null);
  const [busyRuleId, setBusyRuleId] = useState<string | null>(null);

  const [sourceAccountId, setSourceAccountId] = useState<string>('');
  const [creatorInput, setCreatorInput] = useState('');
  const [resolving, setResolving] = useState(false);
  const [resolvedCreator, setResolvedCreator] = useState<VideoCreatorInfoDto | null>(null);
  const [uploadsPreview, setUploadsPreview] = useState<VideoCreatorUploadsResponseDto | null>(null);
  const [loadingUploads, setLoadingUploads] = useState(false);
  const [showAllUploads, setShowAllUploads] = useState(false);
  const [musicOnly, setMusicOnly] = useState(true);
  const [limit, setLimit] = useState(20);

  const [targetAccountId, setTargetAccountId] = useState('');
  const [targetPlaylists, setTargetPlaylists] = useState<PlaylistSummary[]>([]);
  const [loadingTargetPlaylists, setLoadingTargetPlaylists] = useState(false);
  const [targetPlaylistId, setTargetPlaylistId] = useState('');
  const [scheduleCron, setScheduleCron] = useState('0 */6 * * *');
  const [versionPolicy, setVersionPolicy] = useState<VersionPolicy>('PREFER_STUDIO');
  const [creating, setCreating] = useState(false);

  const [embedTarget, setEmbedTarget] = useState<VideoEmbedTarget | null>(null);

  const activeSourceAccount = useMemo(
    () => videoAccounts.find((a) => a.id === sourceAccountId) ?? videoAccounts[0] ?? null,
    [videoAccounts, sourceAccountId],
  );
  const activePlatform: 'bilibili' | 'youtube' =
    activeSourceAccount?.platform === 'youtube' ? 'youtube' : 'bilibili';

  const hasBiliAccount = useMemo(
    () => videoAccounts.some((a) => a.platform === 'bilibili'),
    [videoAccounts],
  );
  const hasYtAccount = useMemo(
    () => videoAccounts.some((a) => a.platform === 'youtube'),
    [videoAccounts],
  );
  const accountsOnActivePlatform = useMemo(
    () => videoAccounts.filter((a) => a.platform === activePlatform),
    [videoAccounts, activePlatform],
  );

  useEffect(() => {
    if (!sourceAccountId && videoAccounts.length > 0) {
      setSourceAccountId(videoAccounts[0]!.id);
    }
  }, [sourceAccountId, videoAccounts]);

  useEffect(() => {
    if (!targetAccountId && musicAccounts.length > 0) {
      setTargetAccountId(musicAccounts[0]!.id);
    }
  }, [targetAccountId, musicAccounts]);

  const loadSubscriptions = useCallback(async () => {
    setLoadingSubs(true);
    try {
      const list = await api.getVideoCreatorSubscriptions();
      setSubscriptions(list);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setLoadingSubs(false);
    }
  }, [onNotify]);

  useEffect(() => {
    void loadSubscriptions();
  }, [loadSubscriptions]);

  useEffect(() => {
    if (!targetAccountId) {
      setTargetPlaylists([]);
      setTargetPlaylistId('');
      return;
    }
    let active = true;
    setLoadingTargetPlaylists(true);
    api
      .getPlaylists(targetAccountId)
      .then((list) => {
        if (!active) return;
        const editable = list.filter((p) => p.editable !== false);
        const finalList = editable.length > 0 ? editable : list;
        setTargetPlaylists(finalList);
        if (finalList.length > 0) {
          setTargetPlaylistId((prev) =>
            finalList.some((p) => p.id === prev) ? prev : finalList[0]!.id,
          );
        } else {
          setTargetPlaylistId('');
        }
      })
      .catch(() => {
        if (!active) return;
        setTargetPlaylists([]);
        setTargetPlaylistId('');
      })
      .finally(() => {
        if (active) setLoadingTargetPlaylists(false);
      });
    return () => {
      active = false;
    };
  }, [targetAccountId]);

  const loadCreatorUploadsPreview = useCallback(
    async (
      platform: 'bilibili' | 'youtube',
      creatorId: string,
      accId?: string,
      onlyMusic = true,
      maxCount = 20,
    ) => {
      setLoadingUploads(true);
      try {
        const res = await api.getVideoCreatorUploads({
          platform,
          creatorId,
          accountId: accId,
          musicOnly: onlyMusic,
          limit: maxCount,
        });
        setUploadsPreview(res);
      } catch (err) {
        setUploadsPreview(null);
        onNotify(err instanceof Error ? err.message : String(err), true);
      } finally {
        setLoadingUploads(false);
      }
    },
    [onNotify],
  );

  const switchPlatform = (nextPlat: 'bilibili' | 'youtube') => {
    const acc = videoAccounts.find((a) => a.platform === nextPlat);
    if (!acc) return;
    setSourceAccountId(acc.id);
    if (resolvedCreator && resolvedCreator.platform !== nextPlat) {
      setResolvedCreator(null);
      setUploadsPreview(null);
      setEmbedTarget(null);
    }
  };

  const handleResolveCreator = async (
    overrideInput?: string,
    overridePlatform?: 'bilibili' | 'youtube',
  ) => {
    const query = (overrideInput ?? creatorInput).trim();
    const plat = overridePlatform ?? activePlatform;
    if (!query) return;
    setResolving(true);
    setEmbedTarget(null);
    setShowAllUploads(false);
    try {
      const matchingAcc =
        videoAccounts.find((a) => a.id === sourceAccountId && a.platform === plat) ??
        videoAccounts.find((a) => a.platform === plat);
      if (matchingAcc && matchingAcc.id !== sourceAccountId) {
        setSourceAccountId(matchingAcc.id);
      }
      const info = await api.resolveVideoCreator({
        platform: plat,
        input: query,
        accountId: matchingAcc?.id,
      });
      setResolvedCreator(info);
      await loadCreatorUploadsPreview(plat, info.creatorId, matchingAcc?.id, musicOnly, limit);
    } catch (err) {
      setResolvedCreator(null);
      setUploadsPreview(null);
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setResolving(false);
    }
  };

  const handlePickPreset = async (preset: CreatorPreset) => {
    const presetName = t(preset.nameKey);
    const matchingAcc = videoAccounts.find((a) => a.platform === preset.platform);
    if (matchingAcc) {
      setSourceAccountId(matchingAcc.id);
    }
    setCreatorInput(preset.creatorId);
    setShowAllUploads(false);
    setResolvedCreator({
      platform: preset.platform,
      creatorId: preset.creatorId,
      name: presetName,
      isOfficial: true,
      sourcePlaylistId:
        preset.platform === 'bilibili'
          ? `creator:${preset.creatorId}?musicOnly=${musicOnly ? '1' : '0'}&limit=${limit}`
          : `channel:${preset.creatorId}?limit=${limit}`,
    });
    setEmbedTarget(null);
    await loadCreatorUploadsPreview(
      preset.platform,
      preset.creatorId,
      matchingAcc?.id,
      musicOnly,
      limit,
    );
  };

  const handlePreviewSubscription = async (sub: VideoCreatorSubscriptionDto) => {
    setSourceAccountId(sub.sourceAccountId);
    setCreatorInput(sub.creatorId);
    setMusicOnly(sub.musicOnly);
    setLimit(sub.limit);
    setShowAllUploads(false);
    setEmbedTarget(null);
    setResolvedCreator({
      platform: sub.sourcePlatform,
      creatorId: sub.creatorId,
      name: sub.creatorName,
      sourcePlaylistId: sub.sourcePlaylistId,
    });
    await loadCreatorUploadsPreview(
      sub.sourcePlatform,
      sub.creatorId,
      sub.sourceAccountId,
      sub.musicOnly,
      sub.limit,
    );
  };

  const handleCreateSubscription = async () => {
    if (!resolvedCreator || !activeSourceAccount || !targetAccountId || !targetPlaylistId) return;
    const targetPl = targetPlaylists.find((p) => p.id === targetPlaylistId);
    setCreating(true);
    try {
      await api.createVideoCreatorSubscription({
        sourceAccountId: activeSourceAccount.id,
        creatorId: resolvedCreator.creatorId,
        creatorName: resolvedCreator.name,
        musicOnly: resolvedCreator.platform === 'bilibili' ? musicOnly : false,
        limit,
        targetAccountId,
        targetPlaylistId,
        targetPlaylistName: targetPl?.name,
        versionPolicy,
        scheduleCron: scheduleCron || null,
        enabled: true,
      });
      await Promise.all([loadSubscriptions(), Promise.resolve(onRefreshGlobal())]);
      onNotify(
        t('videoLibrary.feedCreatedSuccess', {
          creator: resolvedCreator.name,
          playlist: targetPl?.name || targetPlaylistId,
        }),
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setCreating(false);
    }
  };

  const handleSyncSubscription = async (sub: VideoCreatorSubscriptionDto) => {
    setSyncingRuleId(sub.ruleId);
    try {
      const run = await api.syncRule(sub.ruleId, true);
      await Promise.all([loadSubscriptions(), Promise.resolve(onRefreshGlobal())]);
      onNotify(
        t('videoLibrary.feedSyncDone', {
          creator: sub.creatorName,
          added: run.addedCount,
          review: run.reviewCount,
        }),
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setSyncingRuleId(null);
    }
  };

  const handleToggleEnabled = async (sub: VideoCreatorSubscriptionDto, nextEnabled: boolean) => {
    setBusyRuleId(sub.ruleId);
    try {
      await api.updateRule(sub.ruleId, { enabled: nextEnabled });
      await Promise.all([loadSubscriptions(), Promise.resolve(onRefreshGlobal())]);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusyRuleId(null);
    }
  };

  const handleDeleteSubscription = async (sub: VideoCreatorSubscriptionDto) => {
    setBusyRuleId(sub.ruleId);
    try {
      await api.deleteRule(sub.ruleId);
      await Promise.all([loadSubscriptions(), Promise.resolve(onRefreshGlobal())]);
      onNotify(t('videoLibrary.feedDeletedSuccess', { creator: sub.creatorName }));
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusyRuleId(null);
    }
  };

  const activePlatformAccountOptions: SelectOption[] = accountsOnActivePlatform.map((acc) => ({
    value: acc.id,
    label: acc.displayName,
  }));

  const targetAccountOptions: SelectOption[] = musicAccounts.map((acc) => ({
    value: acc.id,
    label: acc.displayName,
    icon: <PlatformLogo platform={acc.platform} className="size-3.5" />,
    badge: getPlatformLabel(acc.platform, isEn),
  }));

  const targetPlaylistOptions: SelectOption[] = targetPlaylists.map((pl) => ({
    value: pl.id,
    label: pl.name,
    badge: typeof pl.trackCount === 'number' ? String(pl.trackCount) : undefined,
  }));

  const scheduleOptions: SelectOption[] = [
    { value: '0 */6 * * *', label: t('videoLibrary.feedScheduleEvery6hShort') },
    { value: '0 9 * * *', label: t('videoLibrary.feedScheduleDailyShort') },
    { value: '0 9 * * 1', label: t('videoLibrary.feedScheduleWeeklyShort') },
    { value: '', label: t('videoLibrary.feedScheduleManualShort') },
  ];

  const limitOptions: SelectOption[] = [
    { value: '10', label: t('videoLibrary.feedLimitItems', { count: 10 }) },
    { value: '20', label: t('videoLibrary.feedLimitItems', { count: 20 }) },
    { value: '30', label: t('videoLibrary.feedLimitItems', { count: 30 }) },
    { value: '50', label: t('videoLibrary.feedLimitItems', { count: 50 }) },
  ];

  const versionPolicyOptions: SelectOption[] = [
    { value: 'PREFER_STUDIO', label: t('videoLibrary.policyPreferStudio') },
    { value: 'PREFER_LIVE', label: t('videoLibrary.policyPreferLive') },
    { value: 'KEEP_SOURCE', label: t('videoLibrary.policyKeepSource') },
  ];

  const visiblePresets = CREATOR_FEED_PRESETS.filter(
    (p) => videoAccounts.length === 0 || videoAccounts.some((a) => a.platform === p.platform),
  );

  const previewItems = uploadsPreview?.items ?? [];
  const visiblePreviewItems = showAllUploads ? previewItems.slice(0, 16) : previewItems.slice(0, 4);
  const hiddenPreviewCount = Math.max(0, Math.min(previewItems.length, 16) - 4);

  return (
    <div className="space-y-8 animate-ts-page">
      {/* =====================================================================
          SECTION 01 · Floating Creator Command Bar + Official Label Avatars
          ===================================================================== */}
      {videoAccounts.length === 0 ? (
        <div className="rounded-2xl border border-stone-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-900/70 p-6">
          <EmptyState
            compact
            illustration={<CreatorBroadcastEmblem />}
            title={t('videoLibrary.noAccountTitle')}
            description={t('videoLibrary.feedNeedVideoAccount')}
          />
        </div>
      ) : (
        <section className="space-y-5">
          {/* Floating Pill Search Command Bar (Desktop single pill, Mobile crisp 2-row card) */}
          <div className="max-w-3xl mx-auto">
            <div className="rounded-2xl sm:rounded-full bg-white dark:bg-zinc-900 border border-stone-200/95 dark:border-zinc-800 p-2.5 sm:p-1.5 shadow-[0_6px_24px_-10px_rgba(24,24,27,0.12)] dark:shadow-[0_6px_24px_-10px_rgba(0,0,0,0.6)] flex flex-col sm:flex-row sm:items-center gap-2">
              {/* Row 1 on mobile / Left on desktop: Platform Switcher (+ optional multi-account select) */}
              <div className="flex items-center gap-2 w-full sm:w-auto sm:contents">
                <div
                  className={cn(
                    'p-0.5 rounded-xl sm:rounded-full bg-stone-100/90 dark:bg-zinc-800/90 shrink-0',
                    hasBiliAccount && hasYtAccount
                      ? 'grid grid-cols-2 flex-1 sm:flex-initial sm:inline-flex sm:items-center'
                      : 'inline-flex items-center',
                  )}
                >
                  {hasBiliAccount && (
                    <button
                      type="button"
                      onClick={() => switchPlatform('bilibili')}
                      className={cn(
                        'inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-[10px] sm:rounded-full text-[12px] font-medium transition-all cursor-pointer',
                        activePlatform === 'bilibili'
                          ? 'bg-[#191B1F] dark:bg-zinc-100 text-white dark:text-zinc-950 shadow-xs'
                          : 'text-stone-600 dark:text-zinc-400 hover:text-stone-900 dark:hover:text-zinc-200',
                      )}
                    >
                      <PlatformLogo platform="bilibili" className="size-3.5" />
                      <span>Bilibili</span>
                    </button>
                  )}
                  {hasYtAccount && (
                    <button
                      type="button"
                      onClick={() => switchPlatform('youtube')}
                      className={cn(
                        'inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-[10px] sm:rounded-full text-[12px] font-medium transition-all cursor-pointer',
                        activePlatform === 'youtube'
                          ? 'bg-[#191B1F] dark:bg-zinc-100 text-white dark:text-zinc-950 shadow-xs'
                          : 'text-stone-600 dark:text-zinc-400 hover:text-stone-900 dark:hover:text-zinc-200',
                      )}
                    >
                      <PlatformLogo platform="youtube" className="size-3.5" />
                      <span>YouTube</span>
                    </button>
                  )}
                </div>

                {/* Multi-account switcher on same platform (only shown if > 1) */}
                {accountsOnActivePlatform.length > 1 && (
                  <div className="w-[120px] shrink-0">
                    <Select
                      size="sm"
                      value={activeSourceAccount?.id ?? ''}
                      options={activePlatformAccountOptions}
                      onValueChange={(val) => {
                        setSourceAccountId(val);
                        setResolvedCreator(null);
                        setUploadsPreview(null);
                      }}
                    />
                  </div>
                )}
              </div>

              {/* Row 2 on mobile / Right on desktop: Input + Resolve Button */}
              <div className="flex items-center gap-2 w-full sm:contents">
                <input
                  type="text"
                  value={creatorInput}
                  onChange={(e) => setCreatorInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void handleResolveCreator();
                    }
                  }}
                  placeholder={
                    activePlatform === 'bilibili'
                      ? t('videoLibrary.feedSearchPlaceholderBili')
                      : t('videoLibrary.feedSearchPlaceholderYt')
                  }
                  className="flex-1 min-w-0 h-9 px-3 sm:px-2 rounded-xl sm:rounded-none bg-stone-50/90 dark:bg-zinc-950/70 sm:bg-transparent sm:dark:bg-transparent border border-stone-200/80 dark:border-zinc-800 sm:border-0 text-[13px] sm:text-[13.5px] text-stone-900 dark:text-zinc-100 placeholder:text-stone-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-stone-400 sm:focus:border-0"
                />

                <button
                  type="button"
                  disabled={resolving || !creatorInput.trim()}
                  onClick={() => void handleResolveCreator()}
                  className="h-9 px-3.5 sm:px-4 rounded-xl sm:rounded-full bg-[#191B1F] hover:bg-[#2B2E35] dark:bg-zinc-100 dark:hover:bg-white text-white dark:text-zinc-950 text-[12.5px] font-medium inline-flex items-center gap-1.5 shrink-0 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  {resolving ? (
                    <Loader2 className="size-3.5 animate-spin" />
                  ) : (
                    <Search className="size-3.5" aria-hidden="true" />
                  )}
                  <span>{t('videoLibrary.feedResolveShort')}</span>
                </button>
              </div>
            </div>
          </div>

          {/* Centered Official Label Circular Avatar Row (3-col balanced grid on mobile, centered row on desktop) */}
          {visiblePresets.length > 0 && (
            <div className="grid grid-cols-3 sm:flex sm:items-start sm:justify-center gap-x-2 gap-y-4 sm:gap-6 justify-items-center">
              {visiblePresets.map((preset) => {
                const selected =
                  resolvedCreator?.platform === preset.platform &&
                  resolvedCreator?.creatorId === preset.creatorId;
                const labelName = t(preset.nameKey);

                return (
                  <button
                    key={`${preset.platform}:${preset.creatorId}`}
                    type="button"
                    onClick={() => void handlePickPreset(preset)}
                    className="group flex flex-col items-center gap-2 w-[78px] cursor-pointer focus:outline-none"
                  >
                    <div className="relative">
                      <div
                        className={cn(
                          'size-[52px] rounded-full bg-white dark:bg-zinc-900 border flex flex-col items-center justify-center transition-all duration-150 shadow-[0_2px_10px_-4px_rgba(24,24,27,0.12)] group-hover:-translate-y-0.5',
                          selected
                            ? 'border-[#D65427] ring-2 ring-[#D65427]/90 ring-offset-2 ring-offset-[#FAFAFA] dark:ring-offset-[#111113]'
                            : 'border-stone-200/95 dark:border-zinc-800 group-hover:border-stone-300 dark:group-hover:border-zinc-700',
                        )}
                      >
                        <span
                          className={cn(
                            'font-mono font-extrabold tracking-tight leading-none',
                            preset.monogram.length === 1 ? 'text-[19px]' : 'text-[11px]',
                            selected
                              ? 'text-[#C94A22] dark:text-[#EE7C52]'
                              : 'text-stone-900 dark:text-zinc-100',
                          )}
                        >
                          {preset.monogram}
                        </span>
                        {preset.monogramSub && (
                          <span className="text-[7px] font-mono tracking-[0.14em] text-stone-400 dark:text-zinc-500 mt-0.5 leading-none">
                            {preset.monogramSub}
                          </span>
                        )}
                      </div>

                      {/* Tiny platform badge at bottom-right of circular medallion */}
                      <span className="absolute -bottom-0.5 -right-0.5 size-[19px] rounded-full bg-white dark:bg-zinc-900 border border-stone-200/90 dark:border-zinc-700 grid place-items-center shadow-xs">
                        <PlatformLogo platform={preset.platform} className="size-3" />
                      </span>
                    </div>

                    <span
                      className={cn(
                        'text-[11.5px] leading-tight text-center line-clamp-1 max-w-full transition-colors',
                        selected
                          ? 'font-semibold text-stone-950 dark:text-white'
                          : 'font-medium text-stone-600 dark:text-zinc-400 group-hover:text-stone-900 dark:group-hover:text-zinc-200',
                      )}
                      title={labelName}
                    >
                      {labelName}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {/* =================================================================
              Video-to-Audio Lightbox Card (Expands on Creator Selection)
              ================================================================= */}
          {resolvedCreator && (
            <div className="rounded-2xl border border-stone-200/95 dark:border-zinc-800 bg-white dark:bg-zinc-900/85 shadow-[0_6px_26px_-12px_rgba(24,24,27,0.1)] overflow-hidden animate-ts-panel">
              {/* Lightbox Header Strip */}
              <div className="px-5 py-3.5 border-b border-stone-100 dark:border-zinc-800/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="size-9 rounded-full bg-stone-50 dark:bg-zinc-900 border border-stone-200 dark:border-zinc-700 overflow-hidden grid place-items-center shrink-0">
                    {resolvedCreator.avatarUrl ? (
                      <img
                        src={resolvedCreator.avatarUrl}
                        alt={resolvedCreator.name}
                        referrerPolicy="no-referrer"
                        className="size-full object-cover" loading="lazy" decoding="async"
                      />
                    ) : (
                      <PlatformLogo platform={resolvedCreator.platform} className="size-4.5" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <h3 className="text-[15px] font-semibold text-stone-900 dark:text-zinc-100 truncate">
                        {resolvedCreator.name}
                      </h3>
                      {resolvedCreator.isOfficial && (
                        <BadgeCheck className="size-4 text-sky-500 shrink-0" aria-hidden="true" />
                      )}
                      <span className="text-[11px] font-mono text-stone-400 dark:text-zinc-500">
                        {resolvedCreator.creatorId}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-3 flex-wrap">
                  {resolvedCreator.platform === 'bilibili' && (
                    <div className="inline-flex items-center h-8">
                      <Switch
                        checked={musicOnly}
                        onChange={(checked) => {
                          setMusicOnly(checked);
                          void loadCreatorUploadsPreview(
                            resolvedCreator.platform,
                            resolvedCreator.creatorId,
                            activeSourceAccount?.id,
                            checked,
                            limit,
                          );
                        }}
                        label={t('videoLibrary.feedMusicOnlyShort')}
                        size="sm"
                      />
                    </div>
                  )}

                  <div className="w-[116px]">
                    <Select
                      size="sm"
                      value={String(limit)}
                      options={limitOptions}
                      onValueChange={(val) => {
                        const next = Number(val) || 20;
                        setLimit(next);
                        void loadCreatorUploadsPreview(
                          resolvedCreator.platform,
                          resolvedCreator.creatorId,
                          activeSourceAccount?.id,
                          musicOnly,
                          next,
                        );
                      }}
                    />
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setResolvedCreator(null);
                      setUploadsPreview(null);
                      setEmbedTarget(null);
                    }}
                    aria-label={t('common.close')}
                    className="size-8 rounded-lg grid place-items-center text-stone-400 hover:text-stone-700 dark:hover:text-zinc-200 hover:bg-stone-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                  >
                    <X className="size-4" />
                  </button>
                </div>
              </div>

              {/* Inline Video Player when user clicks a thumbnail */}
              {embedTarget && (
                <div className="px-5 pt-4">
                  <VideoEmbedPlayer
                    target={embedTarget}
                    compact
                    onClose={() => setEmbedTarget(null)}
                  />
                </div>
              )}

              {/* 4-Column 16:9 Video-to-Audio Thumbnail Lightbox */}
              <div className="px-5 py-4 space-y-3">
                {loadingUploads ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                    {[0, 1, 2, 3].map((k) => (
                      <div key={k} className="space-y-2 animate-pulse">
                        <div className="aspect-video rounded-xl bg-stone-200/80 dark:bg-zinc-800" />
                        <div className="h-7 rounded-lg bg-stone-100 dark:bg-zinc-800/70" />
                      </div>
                    ))}
                  </div>
                ) : visiblePreviewItems.length > 0 ? (
                  <>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                      {visiblePreviewItems.map((item) => (
                        <LightboxVideoCard
                          key={item.video.trackId}
                          platform={resolvedCreator.platform}
                          creatorName={resolvedCreator.name}
                          item={item}
                          openVideoLabel={t('videoLibrary.openVideo')}
                          onPlay={() =>
                            setEmbedTarget({
                              platform: resolvedCreator.platform,
                              videoId: item.video.trackId,
                              title: item.video.title,
                              creatorName: item.video.channelName || resolvedCreator.name,
                              externalUrl: item.video.externalUrl,
                            })
                          }
                        />
                      ))}
                    </div>

                    {hiddenPreviewCount > 0 && (
                      <div className="flex justify-center pt-1">
                        <button
                          type="button"
                          onClick={() => setShowAllUploads((prev) => !prev)}
                          className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-[11.5px] font-medium text-stone-500 dark:text-zinc-400 hover:text-stone-900 dark:hover:text-zinc-100 hover:bg-stone-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                        >
                          {showAllUploads ? (
                            <>
                              <ChevronUp className="size-3.5" />
                              <span>{t('videoLibrary.feedShowLessUploads')}</span>
                            </>
                          ) : (
                            <>
                              <ChevronDown className="size-3.5" />
                              <span>
                                {t('videoLibrary.feedShowMoreUploads', {
                                  count: hiddenPreviewCount,
                                })}
                              </span>
                            </>
                          )}
                        </button>
                      </div>
                    )}
                  </>
                ) : null}
              </div>

              {/* Compact Single-Line Bottom Routing Footer (Responsive 2-col grid on mobile) */}
              <div className="px-4 sm:px-5 py-3 bg-stone-50/80 dark:bg-zinc-950/50 border-t border-stone-100 dark:border-zinc-800/80 flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-2.5 sm:gap-3">
                <div className="grid grid-cols-2 sm:flex sm:flex-wrap sm:items-center gap-2 flex-1 min-w-0">
                  <span className="col-span-2 sm:col-span-1 text-[12px] font-medium text-stone-500 dark:text-zinc-400 shrink-0">
                    {t('videoLibrary.feedRouteTo')}
                  </span>

                  <div className="w-full sm:w-[150px]">
                    <Select
                      size="sm"
                      value={targetAccountId}
                      options={targetAccountOptions}
                      placeholder={t('videoLibrary.feedSelectMusicAccount')}
                      onValueChange={setTargetAccountId}
                    />
                  </div>

                  <div className="w-full sm:w-[180px]">
                    <Select
                      size="sm"
                      value={targetPlaylistId}
                      options={targetPlaylistOptions}
                      disabled={loadingTargetPlaylists || targetPlaylistOptions.length === 0}
                      placeholder={
                        loadingTargetPlaylists
                          ? t('common.loading')
                          : t('videoLibrary.feedSelectPlaylist')
                      }
                      onValueChange={setTargetPlaylistId}
                    />
                  </div>

                  <div className="w-full sm:w-[118px]">
                    <Select
                      size="sm"
                      value={scheduleCron}
                      options={scheduleOptions}
                      onValueChange={setScheduleCron}
                    />
                  </div>

                  <div className="w-full sm:w-[132px]">
                    <Select
                      size="sm"
                      value={versionPolicy}
                      options={versionPolicyOptions}
                      onValueChange={(v) => setVersionPolicy(v as VersionPolicy)}
                    />
                  </div>
                </div>

                <button
                  type="button"
                  disabled={
                    creating || !targetAccountId || !targetPlaylistId || musicAccounts.length === 0
                  }
                  onClick={() => void handleCreateSubscription()}
                  className="w-full sm:w-auto h-9 px-4 rounded-xl sm:rounded-full bg-[#191B1F] hover:bg-[#2B2E35] active:translate-y-[1px] dark:bg-zinc-100 dark:hover:bg-white text-white dark:text-zinc-950 text-[12.5px] font-medium inline-flex items-center justify-center gap-1.5 shrink-0 transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  {creating ? (
                    <Loader2 className="size-3.5 animate-spin" />
                  ) : (
                    <Plus className="size-3.5" aria-hidden="true" />
                  )}
                  <span>{t('videoLibrary.feedEnableBtn')}</span>
                </button>
              </div>
            </div>
          )}
        </section>
      )}

      {/* =====================================================================
          SECTION 02 · Studio Backstage Press Pass Wall (Active Subscriptions)
          ===================================================================== */}
      <section className="space-y-3.5">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-baseline gap-2.5">
            <h2 className="text-[16px] font-semibold tracking-tight text-stone-900 dark:text-zinc-100">
              {t('videoLibrary.feedPassWallTitle')}
            </h2>
            <span className="text-[12px] font-mono text-stone-400 dark:text-zinc-500 tabular-nums">
              ({subscriptions.length})
            </span>
          </div>

          <Button
            variant="ghost"
            size="xs"
            loading={loadingSubs}
            onClick={() => void loadSubscriptions()}
          >
            {!loadingSubs && <RefreshCw className="size-3.5" aria-hidden="true" />}
            {t('common.refresh')}
          </Button>
        </div>

        {loadingSubs && subscriptions.length === 0 ? (
          <div className="py-12 flex items-center justify-center gap-2 text-xs text-stone-500 dark:text-zinc-400">
            <Loader2 className="size-4 animate-spin" />
            <span>{t('common.loading')}</span>
          </div>
        ) : subscriptions.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-stone-200/95 dark:border-zinc-800 bg-white/70 dark:bg-zinc-900/40 p-6">
            <EmptyState
              compact
              illustration={<CreatorBroadcastEmblem />}
              title={t('videoLibrary.feedEmptyTitle')}
              description={t('videoLibrary.feedEmptyDesc')}
            />
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {subscriptions.map((sub, idx) => {
              const isSyncing = syncingRuleId === sub.ruleId || Boolean(sub.isRunning);
              const isBusy = busyRuleId === sub.ruleId;
              const channelNo = String(idx + 1).padStart(2, '0');
              const platformCode = sub.sourcePlatform === 'youtube' ? 'YOUTUBE' : 'BILIBILI';

              // Architectural pass header band colors (terracotta / slate-charcoal / warm stone-taupe)
              const headerBandClass =
                sub.sourcePlatform === 'youtube'
                  ? 'bg-[#25282E] dark:bg-[#1F2227] text-stone-100'
                  : idx % 2 === 0
                    ? 'bg-[#C85328] dark:bg-[#B4471F] text-white'
                    : 'bg-[#8F8375] dark:bg-[#6E6459] text-white';

              return (
                <article
                  key={sub.ruleId}
                  className={cn(
                    'group relative rounded-2xl border border-stone-200/95 dark:border-zinc-800 bg-white dark:bg-zinc-900/90 shadow-[0_3px_14px_-5px_rgba(24,24,27,0.09)] hover:shadow-[0_8px_22px_-6px_rgba(24,24,27,0.14)] transition-all overflow-hidden flex flex-col justify-between',
                    !sub.enabled && 'opacity-75',
                  )}
                >
                  {/* Top Colored Pass Band with Die-Cut Oval Lanyard Slot */}
                  <div className={cn('px-4 pt-2.5 pb-2.5 select-none', headerBandClass)}>
                    {/* Punched horizontal oval lanyard slot */}
                    <div
                      aria-hidden="true"
                      className="mx-auto mb-2 w-10 h-[7px] rounded-full bg-[#FAFAFA] dark:bg-[#111113] shadow-[inset_0_1.5px_2px_rgba(0,0,0,0.35)]"
                    />
                    <div className="flex items-center justify-between gap-2 text-[10.5px] font-mono tracking-[0.14em] opacity-90">
                      <span>
                        {platformCode} · CH {channelNo}
                      </span>
                      <span
                        className={cn(
                          'size-1.5 rounded-full',
                          isSyncing
                            ? 'bg-white animate-pulse shadow-[0_0_6px_rgba(255,255,255,0.95)]'
                            : sub.enabled
                              ? 'bg-white/90'
                              : 'bg-white/35',
                        )}
                      />
                    </div>
                  </div>

                  {/* Pass Body */}
                  <div className="p-4 flex-1 space-y-3">
                    <div className="space-y-1.5">
                      <button
                        type="button"
                        onClick={() => void handlePreviewSubscription(sub)}
                        title={t('videoLibrary.feedPreviewPassTip')}
                        className="flex items-center gap-2 min-w-0 max-w-full text-left group/title cursor-pointer focus:outline-none"
                      >
                        <PlatformLogo platform={sub.sourcePlatform} className="size-[18px] shrink-0" />
                        <span className="text-[15.5px] font-semibold text-stone-900 dark:text-zinc-100 group-hover/title:text-[#C94A22] dark:group-hover/title:text-[#EE7C52] truncate transition-colors">
                          {sub.creatorName}
                        </span>
                      </button>

                      <div className="flex items-center gap-1.5 text-[12.5px] text-stone-500 dark:text-zinc-400 min-w-0">
                        <ArrowRight className="size-3 text-[#C94A22] dark:text-[#EE7C52] shrink-0" />
                        <PlatformLogo platform={sub.targetPlatform} className="size-3.5 shrink-0" />
                        <span
                          className="truncate font-medium text-stone-700 dark:text-zinc-300"
                          title={`${sub.targetAccountName}: ${sub.targetPlaylistName || sub.targetPlaylistId}`}
                        >
                          {sub.targetPlaylistName || sub.targetPlaylistId}
                        </span>
                      </div>
                    </div>

                    {/* Metadata Chips */}
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="px-2 py-0.5 rounded-md bg-stone-100 dark:bg-zinc-800 text-[11px] font-medium text-stone-600 dark:text-zinc-300">
                        {formatReadableSchedule(sub.scheduleCron, t)}
                      </span>
                      <span className="px-2 py-0.5 rounded-md bg-stone-100 dark:bg-zinc-800 text-[11px] font-mono text-stone-600 dark:text-zinc-300 tabular-nums">
                        {t('videoLibrary.feedLimitItems', { count: sub.limit })}
                      </span>
                      {sub.sourcePlatform === 'bilibili' && sub.musicOnly && (
                        <span className="px-2 py-0.5 rounded-md bg-stone-100 dark:bg-zinc-800 text-[11px] text-stone-600 dark:text-zinc-300">
                          {t('videoLibrary.feedMusicOnlyShort')}
                        </span>
                      )}
                      {sub.versionPolicy && sub.versionPolicy !== 'PREFER_STUDIO' && (
                        <span className="px-2 py-0.5 rounded-md bg-stone-100 dark:bg-zinc-800 text-[11px] text-stone-600 dark:text-zinc-300">
                          {formatShortVersionPolicy(sub.versionPolicy, t)}
                        </span>
                      )}
                    </div>

                    {sub.lastRunSummary && (
                      <p className="text-[11px] font-mono text-stone-400 dark:text-zinc-500 truncate">
                        {sub.lastRunSummary}
                      </p>
                    )}
                  </div>

                  {/* Pass Footer Controls (Strictly Centered) */}
                  <div className="px-4 py-3 border-t border-stone-100 dark:border-zinc-800/80 flex items-center justify-between gap-2">
                    <div className="inline-flex items-center h-8">
                      <Switch
                        checked={sub.enabled}
                        disabled={isBusy}
                        onChange={(checked) => void handleToggleEnabled(sub, checked)}
                        ariaLabel={t('videoLibrary.feedToggleEnabled')}
                        size="sm"
                      />
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={isSyncing}
                        onClick={() => void handleSyncSubscription(sub)}
                        className="h-8 px-3 rounded-lg bg-white hover:bg-stone-50 dark:bg-zinc-800 dark:hover:bg-zinc-700 border border-stone-200/95 dark:border-zinc-700 text-[12px] font-medium text-stone-800 dark:text-zinc-200 inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-wait"
                      >
                        {isSyncing && (
                          <Loader2 className="size-3 animate-spin text-[#D65427]" />
                        )}
                        <span>{t('videoLibrary.feedFetchNow')}</span>
                      </button>

                      <button
                        type="button"
                        disabled={isBusy || isSyncing}
                        onClick={() => void handleDeleteSubscription(sub)}
                        aria-label={t('common.delete')}
                        title={t('common.delete')}
                        className="size-8 rounded-lg grid place-items-center text-stone-400 dark:text-zinc-500 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 border border-stone-200/80 dark:border-zinc-800 hover:border-rose-200 dark:hover:border-rose-800/70 transition-colors cursor-pointer disabled:opacity-40"
                      >
                        <Trash2 className="size-3.5" />
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
