import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  Disc3,
  Loader2,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  ScanSearch,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type {
  LibraryAuditCategory,
  LibraryAuditGroupDto,
  LibraryAuditRemoveItem,
  LibraryAuditResponseDto,
  LibraryAuditScope,
  LibraryAuditTrackDto,
  LibraryFiltersDto,
  LibraryTrackDto,
  Platform,
  PlatformAccountDto,
  PlaylistSummary,
  SyncRuleDto,
} from '@tunesync/shared';
import { api } from '../api';
import { localizeAuditMessage, useI18n } from '../lib/i18n';
import { formatDuration, getPlatformLabel, VersionBadge } from './Badges';
import { HealthyLibraryEmblem, LibraryShelfEmblem } from './EmptyIllustrations';
import { PlatformLogo } from './PlatformLogos';
import { TrackOpenLinks } from './TrackOpenLinks';
import {
  Button,
  EmptyState,
  Input,
  Modal,
  SegmentedControl,
  Select,
  Switch,
  cn,
  type SelectOption,
} from './ui';

interface Props {
  accounts: PlatformAccountDto[];
  rules: SyncRuleDto[];
  filtersMeta: LibraryFiltersDto | null;
  activePreviewKey: string | null;
  previewLoadingKey: string | null;
  isPlaying: boolean;
  onPlayPreview: (track: LibraryTrackDto) => void;
  onNotify: (msg: string, isError?: boolean) => void;
  onLibraryChanged?: () => Promise<void> | void;
}

type CategoryFilter = 'ALL' | LibraryAuditCategory;

function auditTrackToLibraryDto(t: LibraryAuditTrackDto): LibraryTrackDto {
  return {
    cacheKey: `${t.platform}:${t.trackId}`,
    platform: t.platform,
    trackId: t.trackId,
    title: t.title,
    artists: t.artists,
    album: t.album,
    durationMs: t.durationMs,
    isrc: t.isrc,
    previewUrl: t.previewUrl,
    coverUrl: t.coverUrl,
    externalUrl: t.externalUrl,
    versionType: t.versionType,
    classifierSource: 'RULE',
    versionConfidence: 0.9,
    updatedAt: Date.now(),
    isDead: false,
    deadReason: null,
    rules: t.ruleId
      ? [{ id: t.ruleId, name: t.ruleName ?? '', playlistName: t.playlistName ?? null }]
      : [],
    mappedPlatforms: [t.platform],
    mappings: [],
    otherVersions: [],
    tags: [],
    starred: false,
    archived: false,
    language: 'other',
    decade: 'unknown',
  };
}

export function LibraryAuditPanel({
  accounts,
  rules,
  filtersMeta,
  activePreviewKey,
  previewLoadingKey,
  isPlaying,
  onPlayPreview,
  onNotify,
  onLibraryChanged,
}: Props) {
  const { t, isEn } = useI18n();
  const [scope, setScope] = useState<LibraryAuditScope>('library_cache');
  const [platformFilter, setPlatformFilter] = useState<string>('');
  const [ruleFilter, setRuleFilter] = useState<string>('');
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('ALL');
  const [searchInput, setSearchInput] = useState('');

  // Live playlist scan state
  const [liveAccountId, setLiveAccountId] = useState<string>('');
  const [livePlaylists, setLivePlaylists] = useState<PlaylistSummary[]>([]);
  const [loadingLivePlaylists, setLoadingLivePlaylists] = useState(false);
  const [livePlaylistId, setLivePlaylistId] = useState<string>('');

  // Audit result & selection state
  const [auditData, setAuditData] = useState<LibraryAuditResponseDto | null>(null);
  const [loading, setLoading] = useState(false);
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(() => new Set());
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [resetMappings, setResetMappings] = useState(true);
  const [removing, setRemoving] = useState(false);
  const [dismissingGroupId, setDismissingGroupId] = useState<string | null>(null);
  const [restoringDismissed, setRestoringDismissed] = useState(false);

  // Accounts sorted so accounts referenced by sync rules appear first
  const sortedAccounts = useMemo(() => {
    const inRule = new Set<string>();
    for (const r of rules) {
      inRule.add(r.targetAccountId);
      inRule.add(r.sourceAccountId);
    }
    return [...accounts].sort((a, b) => Number(inRule.has(b.id)) - Number(inRule.has(a.id)));
  }, [accounts, rules]);

  useEffect(() => {
    if (!liveAccountId && sortedAccounts.length > 0) {
      setLiveAccountId(sortedAccounts[0]!.id);
    }
  }, [liveAccountId, sortedAccounts]);

  const rulePlaylistIdsForLiveAcc = useMemo(() => {
    const ids = new Set<string>();
    if (!liveAccountId) return ids;
    for (const r of rules) {
      if (r.targetAccountId === liveAccountId) ids.add(r.targetPlaylistId);
      if (r.sourceAccountId === liveAccountId) ids.add(r.sourcePlaylistId);
      for (const s of r.extraSources ?? []) {
        if (s.accountId === liveAccountId) ids.add(s.playlistId);
      }
    }
    return ids;
  }, [rules, liveAccountId]);

  const rulePlaylistIdsRef = useRef<Set<string>>(rulePlaylistIdsForLiveAcc);
  rulePlaylistIdsRef.current = rulePlaylistIdsForLiveAcc;

  const sortedLivePlaylists = useMemo(() => {
    if (rulePlaylistIdsForLiveAcc.size === 0) return livePlaylists;
    return [...livePlaylists].sort(
      (a, b) =>
        Number(rulePlaylistIdsForLiveAcc.has(b.id)) - Number(rulePlaylistIdsForLiveAcc.has(a.id)),
    );
  }, [livePlaylists, rulePlaylistIdsForLiveAcc]);

  // Fetch playlists when user switches to live playlist scope or changes account
  useEffect(() => {
    if (scope !== 'live_playlist' || !liveAccountId) return;
    let cancelled = false;
    setLoadingLivePlaylists(true);
    api
      .getPlaylists(liveAccountId)
      .then((list) => {
        if (cancelled) return;
        setLivePlaylists(list);
        const ruleIds = rulePlaylistIdsRef.current;
        const preferred = list.find((p) => ruleIds.has(p.id))?.id ?? list[0]?.id ?? '';
        setLivePlaylistId((prev) => (prev && list.some((p) => p.id === prev) ? prev : preferred));
      })
      .catch((err) => {
        if (cancelled) return;
        setLivePlaylists([]);
        onNotify(err instanceof Error ? err.message : String(err), true);
      })
      .finally(() => {
        if (!cancelled) setLoadingLivePlaylists(false);
      });
    return () => {
      cancelled = true;
    };
  }, [scope, liveAccountId, onNotify]);

  const activeLivePlaylist = useMemo(
    () => sortedLivePlaylists.find((p) => p.id === livePlaylistId) ?? null,
    [sortedLivePlaylists, livePlaylistId],
  );

  const runScan = useCallback(
    async (opts?: { overrideScope?: LibraryAuditScope }) => {
      const targetScope = opts?.overrideScope ?? scope;
      if (targetScope === 'live_playlist' && (!liveAccountId || !livePlaylistId)) {
        return;
      }
      setLoading(true);
      try {
        const res = await api.getLibraryAudit(
          targetScope === 'live_playlist'
            ? {
                scope: 'live_playlist',
                accountId: liveAccountId,
                playlistId: livePlaylistId,
                playlistName: activeLivePlaylist?.name,
              }
            : {
                scope: 'library_cache',
                platform: (platformFilter || undefined) as Platform | undefined,
                ruleId: ruleFilter || undefined,
              },
        );
        setAuditData(res);
        setSelectedKeys(new Set());
      } catch (err) {
        onNotify(err instanceof Error ? err.message : String(err), true);
      } finally {
        setLoading(false);
      }
    },
    [
      scope,
      liveAccountId,
      livePlaylistId,
      activeLivePlaylist?.name,
      platformFilter,
      ruleFilter,
      onNotify,
    ],
  );

  // Auto-run fast library cache audit whenever cache filters change
  useEffect(() => {
    if (scope === 'library_cache') {
      void runScan({ overrideScope: 'library_cache' });
    }
  }, [scope, platformFilter, ruleFilter, runScan]);

  // Client-side search + category filtering over fetched audit result for instant responsiveness
  const visibleGroups = useMemo(() => {
    if (!auditData) return [];
    const q = searchInput.trim().toLowerCase();
    return auditData.groups.filter((g) => {
      if (categoryFilter !== 'ALL' && g.category !== categoryFilter) return false;
      if (!q) return true;
      if (
        g.title.toLowerCase().includes(q) ||
        g.summary.toLowerCase().includes(q) ||
        localizeAuditMessage(g.summary, isEn).toLowerCase().includes(q) ||
        (g.playlistName ?? '').toLowerCase().includes(q)
      ) {
        return true;
      }
      return g.tracks.some(
        (tr) =>
          tr.title.toLowerCase().includes(q) ||
          tr.artists.some((a) => a.toLowerCase().includes(q)) ||
          (tr.album ?? '').toLowerCase().includes(q) ||
          (tr.pairedSource?.title ?? '').toLowerCase().includes(q),
      );
    });
  }, [auditData, categoryFilter, searchInput, isEn]);

  // Lookup removable tracks by key
  const removableTrackMap = useMemo(() => {
    const map = new Map<string, LibraryAuditTrackDto>();
    for (const g of visibleGroups) {
      for (const tr of g.tracks) {
        if (tr.canRemove && tr.accountId && tr.playlistId) {
          map.set(tr.key, tr);
        }
      }
    }
    return map;
  }, [visibleGroups]);

  const suggestedRemovableKeys = useMemo(() => {
    const keys: string[] = [];
    for (const [k, tr] of removableTrackMap.entries()) {
      if (tr.recommendedAction === 'REMOVE') {
        keys.push(k);
      }
    }
    return keys;
  }, [removableTrackMap]);

  const toggleSelectKey = (key: string) => {
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const handleSelectAllSuggested = () => {
    setSelectedKeys(new Set(suggestedRemovableKeys));
  };

  const handleClearSelection = () => {
    setSelectedKeys(new Set());
  };

  const handleConfirmRemove = async () => {
    const items: LibraryAuditRemoveItem[] = [];
    for (const key of selectedKeys) {
      const tr = removableTrackMap.get(key);
      if (!tr || !tr.accountId || !tr.playlistId) continue;
      items.push({
        accountId: tr.accountId,
        playlistId: tr.playlistId,
        platform: tr.platform,
        trackId: tr.trackId,
        ruleId: tr.ruleId,
        mappingId: tr.mappingId,
      });
    }
    if (items.length === 0) return;

    setRemoving(true);
    try {
      const res = await api.removeLibraryAuditItems({ items, resetMappings });
      setConfirmOpen(false);
      await runScan();
      await onLibraryChanged?.();
      if (res.failedItems.length > 0) {
        onNotify(
          t('library.audit.removePartialToast', {
            removed: res.removedCount,
            failed: res.failedItems.length,
            error: res.failedItems[0]?.error ?? '',
          }),
          true,
        );
      } else {
        onNotify(
          t('library.audit.removeSuccessToast', {
            removed: res.removedCount,
            reset: res.resetMappingsCount,
          }),
        );
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setRemoving(false);
    }
  };

  const handleDismissGroup = async (group: LibraryAuditGroupDto) => {
    setDismissingGroupId(group.id);
    try {
      const tr = group.tracks[0];
      const hasArtistMismatchFlag =
        group.category === 'MAPPING_MISMATCH' &&
        Boolean(tr?.flags.some((f) => localizeAuditMessage(f, true).startsWith('Artist mismatch')));
      const srcArtist = tr?.pairedSource?.artists[0]?.trim();
      const tgtArtist = tr?.artists[0]?.trim();
      const learnArtistAlias =
        hasArtistMismatchFlag && srcArtist && tgtArtist && srcArtist !== tgtArtist
          ? { sourceArtist: srcArtist, targetArtist: tgtArtist }
          : undefined;

      const res = await api.dismissLibraryAuditGroups({
        groupIds: [group.id],
        ...(learnArtistAlias ? { learnArtistAlias } : {}),
      });
      setSelectedKeys((prev) => {
        const next = new Set(prev);
        for (const tItem of group.tracks) next.delete(tItem.key);
        return next;
      });
      await runScan();
      if (res.learnedAlias && learnArtistAlias) {
        onNotify(
          t('library.audit.confirmedAndLearnedToast', {
            source: learnArtistAlias.sourceArtist,
            target: learnArtistAlias.targetArtist,
          }),
        );
      } else {
        onNotify(
          group.category === 'MAPPING_MISMATCH'
            ? t('library.audit.confirmedNoIssueToast')
            : t('library.audit.dismissedToast'),
        );
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setDismissingGroupId(null);
    }
  };

  const handleRestoreAllDismissed = async () => {
    setRestoringDismissed(true);
    try {
      await api.restoreLibraryAuditDismissed();
      await runScan();
      onNotify(t('library.audit.restoredDismissedToast'));
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setRestoringDismissed(false);
    }
  };

  const platformOptions: SelectOption[] = useMemo(() => {
    const opts: SelectOption[] = [{ value: '', label: t('common.allPlatforms') }];
    for (const p of filtersMeta?.platforms ?? []) {
      opts.push({
        value: p.platform,
        label: getPlatformLabel(p.platform, isEn),
        icon: <PlatformLogo platform={p.platform} className="size-3.5" />,
        badge: String(p.count),
      });
    }
    return opts;
  }, [filtersMeta, isEn, t]);

  const ruleOptions: SelectOption[] = useMemo(() => {
    const opts: SelectOption[] = [{ value: '', label: t('library.allRulesPlaylists') }];
    for (const r of filtersMeta?.rules ?? []) {
      opts.push({
        value: r.id,
        label: r.name,
        icon: <PlatformLogo platform={r.targetPlatform} className="size-3.5" />,
        badge: String(r.trackCount),
      });
    }
    return opts;
  }, [filtersMeta, t]);

  const liveAccountOptions: SelectOption[] = useMemo(
    () =>
      sortedAccounts.map((acc) => ({
        value: acc.id,
        label: acc.displayName,
        icon: <PlatformLogo platform={acc.platform} className="size-4" />,
      })),
    [sortedAccounts],
  );

  const livePlaylistOptions: SelectOption[] = useMemo(
    () =>
      sortedLivePlaylists.map((pl) => {
        const inRule = rulePlaylistIdsForLiveAcc.has(pl.id);
        const countStr = typeof pl.trackCount === 'number' ? String(pl.trackCount) : undefined;
        const badge = inRule
          ? countStr
            ? `${t('library.audit.inRuleBadge')} · ${countStr}`
            : t('library.audit.inRuleBadge')
          : countStr;
        return { value: pl.id, label: pl.name, badge };
      }),
    [sortedLivePlaylists, rulePlaylistIdsForLiveAcc, t],
  );

  const getCategoryMeta = (cat: LibraryAuditCategory) => {
    switch (cat) {
      case 'EXACT_DUPLICATE':
        return {
          label: t('library.audit.catExact'),
          dotClass: 'bg-[#c94a22]',
          badgeClass:
            'bg-[#c94a22]/[0.08] text-[#b33d18] border-[#c94a22]/20 dark:bg-[#e86b3c]/15 dark:text-[#f09a75] dark:border-[#e86b3c]/30',
        };
      case 'MAPPING_MISMATCH':
        return {
          label: t('library.audit.catMismatch'),
          dotClass: 'bg-amber-600 dark:bg-amber-400',
          badgeClass:
            'bg-amber-50 text-amber-800 border-amber-200/80 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800/60',
        };
      case 'SUSPECT_COVER_SPAM':
        return {
          label: t('library.audit.catSuspect'),
          dotClass: 'bg-amber-600 dark:bg-amber-400',
          badgeClass:
            'bg-amber-50 text-amber-800 border-amber-200/80 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800/60',
        };
      case 'SIMILAR_VARIANT':
        return {
          label: t('library.audit.catSimilar'),
          dotClass: 'bg-stone-500 dark:bg-zinc-400',
          badgeClass:
            'bg-stone-50 text-stone-700 border-stone-200/80 dark:bg-zinc-800 dark:text-zinc-300 dark:border-zinc-700',
        };
    }
  };

  const selectedRemovableCount = useMemo(() => {
    let n = 0;
    for (const k of selectedKeys) {
      if (removableTrackMap.has(k)) n += 1;
    }
    return n;
  }, [selectedKeys, removableTrackMap]);

  const renderTrackDisc = (tr: LibraryAuditTrackDto, isKeepRole: boolean) => {
    const checked = selectedKeys.has(tr.key);
    const cacheKey = `${tr.platform}:${tr.trackId}`;
    const isThisPlaying = activePreviewKey === cacheKey && isPlaying;
    const isThisLoading = previewLoadingKey === cacheKey;

    return (
      <div
        key={tr.key}
        className={cn(
          'p-3.5 sm:p-4 transition-colors relative',
          checked
            ? 'bg-[#c94a22]/[0.045] dark:bg-[#e86b3c]/10'
            : isKeepRole
              ? 'bg-emerald-50/[0.28] dark:bg-emerald-950/10'
              : 'bg-white dark:bg-zinc-900 hover:bg-stone-50/75 dark:hover:bg-zinc-800/35',
        )}
      >
        <div className="flex items-start gap-3">
          {/* Tactile Selection Checkbox */}
          <button
            type="button"
            disabled={!tr.canRemove}
            onClick={() => toggleSelectKey(tr.key)}
            title={tr.canRemove ? undefined : t('library.audit.readOnlyCannotRemove')}
            aria-label={tr.title}
            className={cn(
              'mt-1 size-[18px] rounded-[5px] border grid place-items-center shrink-0 transition-all',
              !tr.canRemove
                ? 'border-stone-200 dark:border-zinc-800 bg-stone-50 dark:bg-zinc-800/50 cursor-not-allowed opacity-45'
                : checked
                  ? 'border-[#c94a22] bg-[#c94a22] text-white shadow-[0_1px_3px_rgba(201,74,34,0.28)] cursor-pointer'
                  : 'border-stone-300 dark:border-zinc-600 bg-white dark:bg-zinc-900 hover:border-stone-500 dark:hover:border-zinc-400 cursor-pointer',
            )}
          >
            {checked && <Check className="size-3 stroke-[2.5]" />}
          </button>

          {/* Record Sleeve Cover + Preview Trigger */}
          <button
            type="button"
            onClick={() => onPlayPreview(auditTrackToLibraryDto(tr))}
            className="relative size-11 rounded-lg overflow-hidden bg-stone-100 dark:bg-zinc-800 ring-1 ring-black/8 dark:ring-white/10 shrink-0 group cursor-pointer shadow-[0_2px_6px_rgba(20,20,19,0.06)]"
            title={t('library.play')}
          >
            {tr.coverUrl ? (
              <img
                src={tr.coverUrl}
                alt=""
                referrerPolicy="no-referrer"
                loading="lazy"
                className="size-full object-cover"
              />
            ) : (
              <div className="size-full grid place-items-center text-stone-400 dark:text-zinc-500">
                <Disc3 className="size-4.5" />
              </div>
            )}
            <span
              className={cn(
                'absolute inset-0 bg-[#141413]/55 text-white grid place-items-center transition-opacity',
                isThisPlaying || isThisLoading
                  ? 'opacity-100'
                  : 'opacity-0 group-hover:opacity-100',
              )}
            >
              {isThisLoading ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : isThisPlaying ? (
                <Pause className="size-3.5 fill-current" />
              ) : (
                <Play className="size-3.5 fill-current ml-0.5" />
              )}
            </span>
          </button>

          {/* Main Track Metadata */}
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-[13px] font-semibold text-[#141413] dark:text-zinc-100 truncate">
                {tr.title}
              </span>
              {tr.versionType && tr.versionType !== 'UNKNOWN' && (
                <VersionBadge version={tr.versionType} />
              )}
              {tr.recommendedAction === 'KEEP' && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-[#26664c]/[0.08] text-[#26664c] border border-[#26664c]/20 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/60">
                  <span className="size-1.5 rounded-full bg-[#26664c] dark:bg-emerald-400" />
                  {t('library.audit.actionKeep')}
                </span>
              )}
              {tr.recommendedAction === 'REMOVE' && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-[#c94a22]/[0.08] text-[#b33d18] border border-[#c94a22]/20 dark:bg-[#e86b3c]/15 dark:text-[#f09a75] dark:border-[#e86b3c]/30">
                  <span className="size-1.5 rounded-full bg-[#c94a22] dark:bg-[#e86b3c]" />
                  {t('library.audit.actionRemove')}
                </span>
              )}
              {tr.recommendedAction === 'REVIEW' && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-amber-50 text-amber-800 border border-amber-200/80 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/60">
                  <span className="size-1.5 rounded-full bg-amber-600 dark:bg-amber-400" />
                  {t('library.audit.actionReview')}
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5 text-xs text-stone-500 dark:text-zinc-400 flex-wrap">
              <span className="inline-flex items-center gap-1 text-[11px] text-stone-600 dark:text-zinc-300 bg-stone-50 dark:bg-zinc-800/80 border border-stone-200/80 dark:border-zinc-700/70 rounded-full px-2 py-0.5 shrink-0">
                <PlatformLogo platform={tr.platform} className="size-3" />
                <span>{getPlatformLabel(tr.platform, isEn)}</span>
              </span>
              <span className="truncate font-medium text-stone-700 dark:text-zinc-300">
                {tr.artists.join(' / ')}
              </span>
              {tr.album && (
                <span className="truncate text-stone-400 dark:text-zinc-500">· {tr.album}</span>
              )}
              {tr.durationMs ? (
                <span className="font-mono text-[11px] tabular-nums text-stone-500 dark:text-zinc-400 shrink-0">
                  · {formatDuration(tr.durationMs)}
                </span>
              ) : null}
              {tr.isrc && (
                <span className="font-mono text-[10.5px] text-stone-400 dark:text-zinc-500">
                  · {tr.isrc}
                </span>
              )}
            </div>

            {tr.flags.length > 0 && (
              <div className="flex items-center gap-1.5 flex-wrap pt-1">
                {tr.flags.map((flag, i) => (
                  <span
                    key={i}
                    className="inline-flex items-center gap-1 rounded-full bg-amber-50/90 dark:bg-amber-950/40 border border-amber-200/80 dark:border-amber-800/60 px-2.5 py-0.5 text-[11px] text-amber-800 dark:text-amber-200"
                  >
                    <AlertTriangle className="size-3 shrink-0" aria-hidden="true" />
                    {localizeAuditMessage(flag, isEn)}
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Quick External Links */}
          <div className="shrink-0">
            <TrackOpenLinks
              compact
              track={{
                platform: tr.platform,
                trackId: tr.trackId,
                title: tr.title,
                artists: tr.artists,
                externalUrl: tr.externalUrl,
              }}
            />
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-4">
      {/* Crisp Pure-White Audit Control Deck */}
      <section className="rounded-2xl bg-white dark:bg-zinc-900 border border-stone-200/85 dark:border-zinc-800 shadow-[0_1px_4px_rgba(20,20,19,0.03)] overflow-hidden">
        {/* Top Row: Scope Switch + Summary Telemetry + Scan Action */}
        <div className="px-4 sm:px-5 py-3.5 border-b border-stone-100 dark:border-zinc-800/80 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-3">
            <SegmentedControl
              value={scope}
              onChange={(next) => {
                setScope(next);
                setCategoryFilter('ALL');
                setSelectedKeys(new Set());
                if (next === 'live_playlist') {
                  setAuditData(null);
                }
              }}
              options={[
                { value: 'library_cache', label: t('library.audit.scopeCache') },
                { value: 'live_playlist', label: t('library.audit.scopeLive') },
              ]}
            />

            {auditData && (
              <div className="flex flex-wrap items-center gap-2 text-[11.5px] font-mono text-stone-500 dark:text-zinc-400 tabular-nums">
                <span>
                  {t('library.audit.scannedStat', {
                    tracks: auditData.scannedTrackCount,
                    groups: auditData.counts.totalGroups,
                    suggested: auditData.counts.suggestedRemoveCount,
                  })}
                </span>
                {(auditData.dismissedCount ?? 0) > 0 && (
                  <>
                    <span className="text-stone-300 dark:text-zinc-700">·</span>
                    <span>
                      {t('library.audit.dismissedCountLabel', {
                        count: auditData.dismissedCount ?? 0,
                      })}
                    </span>
                    <button
                      type="button"
                      disabled={restoringDismissed}
                      onClick={() => void handleRestoreAllDismissed()}
                      className="inline-flex items-center gap-1 text-[#c94a22] dark:text-[#ee8358] hover:underline font-sans font-medium cursor-pointer disabled:opacity-50"
                    >
                      <RotateCcw className="size-3" />
                      {t('library.audit.restoreDismissedBtn')}
                    </button>
                  </>
                )}
              </div>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {scope === 'live_playlist' ? (
              <Button
                variant="primary"
                size="sm"
                loading={loading}
                disabled={!liveAccountId || !livePlaylistId}
                onClick={() => void runScan({ overrideScope: 'live_playlist' })}
              >
                {!loading && <ScanSearch className="size-3.5" aria-hidden="true" />}
                {t('library.audit.startLiveScan')}
              </Button>
            ) : (
              <Button
                variant="secondary"
                size="sm"
                loading={loading}
                onClick={() => void runScan({ overrideScope: 'library_cache' })}
              >
                {!loading && <RefreshCw className="size-3.5" aria-hidden="true" />}
                {t('library.audit.rescan')}
              </Button>
            )}
          </div>
        </div>

        {/* Middle Row: Scope Selectors + Search */}
        <div className="px-4 sm:px-5 py-3 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2.5 items-center">
          {scope === 'library_cache' ? (
            <>
              <div className="lg:col-span-3">
                <Select
                  size="sm"
                  value={platformFilter}
                  options={platformOptions}
                  placeholder={t('common.allPlatforms')}
                  onValueChange={setPlatformFilter}
                />
              </div>
              <div className="lg:col-span-4">
                <Select
                  size="sm"
                  value={ruleFilter}
                  options={ruleOptions}
                  placeholder={t('library.allRulesPlaylists')}
                  onValueChange={setRuleFilter}
                />
              </div>
            </>
          ) : (
            <>
              <div className="lg:col-span-3">
                <Select
                  size="sm"
                  value={liveAccountId}
                  options={liveAccountOptions}
                  placeholder={t('library.audit.selectAccount')}
                  onValueChange={(val) => {
                    setLiveAccountId(val);
                    setLivePlaylistId('');
                    setAuditData(null);
                  }}
                />
              </div>
              <div className="lg:col-span-4">
                <Select
                  size="sm"
                  value={livePlaylistId}
                  disabled={loadingLivePlaylists || livePlaylists.length === 0}
                  options={
                    livePlaylists.length > 0
                      ? livePlaylistOptions
                      : [
                          {
                            value: '',
                            label: loadingLivePlaylists
                              ? t('library.audit.loadingPlaylists')
                              : t('library.audit.noPlaylists'),
                          },
                        ]
                  }
                  placeholder={t('library.audit.selectPlaylist')}
                  onValueChange={setLivePlaylistId}
                />
              </div>
            </>
          )}

          <div className="sm:col-span-2 lg:col-span-5 relative">
            <Search
              className="size-3.5 text-stone-400 dark:text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <Input
              size="sm"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder={t('library.audit.searchPlaceholder')}
              className="pl-8 pr-8 rounded-full"
            />
            {searchInput && (
              <button
                type="button"
                onClick={() => setSearchInput('')}
                aria-label={t('library.clearSearch')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-stone-400 hover:text-stone-700 dark:text-zinc-500 dark:hover:text-zinc-300 cursor-pointer"
              >
                <X className="size-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Bottom Filter & Quick Batch Row */}
        {auditData && (
          <div className="px-4 sm:px-5 py-2.5 border-t border-stone-100 dark:border-zinc-800/80 flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  {
                    id: 'ALL',
                    label: t('library.audit.catAll'),
                    count: auditData.counts.totalGroups,
                    dotClass: 'bg-stone-400 dark:bg-zinc-400',
                  },
                  {
                    id: 'EXACT_DUPLICATE',
                    label: t('library.audit.catExact'),
                    count: auditData.counts.exactDuplicate,
                    dotClass: 'bg-[#c94a22]',
                  },
                  {
                    id: 'MAPPING_MISMATCH',
                    label: t('library.audit.catMismatch'),
                    count: auditData.counts.mappingMismatch,
                    dotClass: 'bg-amber-600 dark:bg-amber-400',
                  },
                  {
                    id: 'SUSPECT_COVER_SPAM',
                    label: t('library.audit.catSuspect'),
                    count: auditData.counts.suspectCoverSpam,
                    dotClass: 'bg-amber-600 dark:bg-amber-400',
                  },
                  {
                    id: 'SIMILAR_VARIANT',
                    label: t('library.audit.catSimilar'),
                    count: auditData.counts.similarVariant,
                    dotClass: 'bg-stone-500 dark:bg-zinc-400',
                  },
                ] as const
              ).map((tab) => {
                const active = categoryFilter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setCategoryFilter(tab.id)}
                    className={cn(
                      'inline-flex items-center gap-1.5 h-7.5 px-3 rounded-full text-xs font-medium transition-all cursor-pointer border',
                      active
                        ? 'bg-[#141413] text-white border-[#141413] dark:bg-zinc-100 dark:text-zinc-900 dark:border-zinc-100 shadow-[0_1px_4px_rgba(20,20,19,0.14)]'
                        : 'bg-white dark:bg-zinc-900 text-stone-600 dark:text-zinc-300 border-stone-200/85 dark:border-zinc-800 hover:border-stone-400 dark:hover:border-zinc-600',
                    )}
                  >
                    <span
                      className={cn(
                        'size-1.5 rounded-full shrink-0',
                        active ? 'bg-[#c94a22]' : tab.dotClass,
                      )}
                    />
                    <span>{tab.label}</span>
                    <span
                      className={cn(
                        'font-mono text-[11px] tabular-nums',
                        active
                          ? 'text-stone-300 dark:text-zinc-500'
                          : 'text-stone-400 dark:text-zinc-500',
                      )}
                    >
                      {tab.count}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {suggestedRemovableKeys.length > 0 && (
                <Button variant="secondary" size="xs" onClick={handleSelectAllSuggested}>
                  <Check className="size-3.5 text-[#26664c] dark:text-emerald-400" aria-hidden="true" />
                  {t('library.audit.selectAllSuggested', { count: suggestedRemovableKeys.length })}
                </Button>
              )}
              {selectedRemovableCount > 0 && (
                <>
                  <Button variant="ghost" size="xs" onClick={handleClearSelection}>
                    {t('library.audit.clearSelection')}
                  </Button>
                  <Button variant="danger" size="xs" onClick={() => setConfirmOpen(true)}>
                    <Trash2 className="size-3.5" aria-hidden="true" />
                    {t('library.audit.removeSelectedBtn', { count: selectedRemovableCount })}
                  </Button>
                </>
              )}
            </div>
          </div>
        )}
      </section>

      {/* Content Area */}
      {loading ? (
        <section className="rounded-2xl bg-white dark:bg-zinc-900 border border-stone-200/85 dark:border-zinc-800 p-12">
          <div className="flex flex-col items-center justify-center gap-2.5 text-stone-500 dark:text-zinc-400">
            <Loader2 className="size-6 animate-spin text-[#c94a22]" />
            <span className="text-xs">{t('library.audit.loading')}</span>
          </div>
        </section>
      ) : !auditData && scope === 'live_playlist' ? (
        <section className="rounded-2xl bg-white dark:bg-zinc-900 border border-stone-200/85 dark:border-zinc-800 p-8">
          <EmptyState
            illustration={<LibraryShelfEmblem />}
            title={t('library.audit.emptyNeedPlaylistTitle')}
            description={t('library.audit.emptyNeedPlaylistDesc')}
            action={
              <Button
                variant="primary"
                size="sm"
                disabled={!liveAccountId || !livePlaylistId}
                onClick={() => void runScan({ overrideScope: 'live_playlist' })}
              >
                <ScanSearch className="size-3.5" aria-hidden="true" />
                {t('library.audit.startLiveScan')}
              </Button>
            }
          />
        </section>
      ) : visibleGroups.length === 0 ? (
        <section className="rounded-2xl bg-white dark:bg-zinc-900 border border-stone-200/85 dark:border-zinc-800 p-8">
          <EmptyState
            illustration={<HealthyLibraryEmblem />}
            title={t('library.audit.emptyCleanTitle')}
            description={t('library.audit.emptyCleanDesc')}
          />
        </section>
      ) : (
        <div className="space-y-3.5">
          {visibleGroups.map((group) => {
            const catMeta = getCategoryMeta(group.category);
            const keepTracks = group.tracks.filter((tr) => tr.recommendedAction === 'KEEP');
            const candidateTracks = group.tracks.filter((tr) => tr.recommendedAction !== 'KEEP');
            const isDualDiscComparison = keepTracks.length > 0 && candidateTracks.length > 0;

            return (
              <article
                key={group.id}
                className="rounded-2xl border border-stone-200/85 dark:border-zinc-800 bg-white dark:bg-zinc-900 shadow-[0_1px_4px_rgba(20,20,19,0.025)] overflow-hidden"
              >
                {/* Clean Gallery Inspection Card Header */}
                <div className="px-4 sm:px-5 py-3 bg-white dark:bg-zinc-900 border-b border-stone-100 dark:border-zinc-800/80 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className={cn(
                        'inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border text-[11px] font-medium shrink-0',
                        catMeta.badgeClass,
                      )}
                    >
                      <span className={cn('size-1.5 rounded-full shrink-0', catMeta.dotClass)} />
                      {catMeta.label}
                    </span>
                    <span className="inline-grid place-items-center size-5.5 rounded-full bg-stone-50 dark:bg-zinc-800 border border-stone-200/80 dark:border-zinc-700 shrink-0">
                      <PlatformLogo platform={group.platform} className="size-3.5" />
                    </span>
                    <span className="text-[13px] font-semibold text-[#141413] dark:text-zinc-100 truncate">
                      {group.title}
                    </span>
                    {group.playlistName && (
                      <span className="text-[11.5px] text-stone-500 dark:text-zinc-400 truncate">
                        · {group.playlistName}
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-2.5 flex-wrap">
                    <span className="text-[11.5px] text-stone-500 dark:text-zinc-400">
                      {localizeAuditMessage(group.summary, isEn)}
                    </span>
                    <Button
                      variant="secondary"
                      size="xs"
                      loading={dismissingGroupId === group.id}
                      onClick={() => void handleDismissGroup(group)}
                    >
                      {dismissingGroupId !== group.id && (
                        <CheckCircle2
                          className="size-3.5 text-[#26664c] dark:text-emerald-400"
                          aria-hidden="true"
                        />
                      )}
                      {group.category === 'MAPPING_MISMATCH'
                        ? t('library.audit.confirmNoIssueBtn')
                        : t('library.audit.dismissGroupBtn')}
                    </Button>
                  </div>
                </div>

                {/* Dual-Disc Body */}
                {isDualDiscComparison ? (
                  <div className="grid grid-cols-1 lg:grid-cols-[1fr_1.08fr] divide-y lg:divide-y-0 lg:divide-x divide-stone-100 dark:divide-zinc-800">
                    {/* Left Disc: Master / Recommended Keep */}
                    <div className="divide-y divide-stone-100 dark:divide-zinc-800/80 border-l-[3px] border-l-[#26664c] dark:border-l-emerald-500">
                      {keepTracks.map((tr) => renderTrackDisc(tr, true))}
                    </div>

                    {/* Right Disc: Candidate Duplicates to Clean */}
                    <div className="divide-y divide-stone-100 dark:divide-zinc-800/80">
                      {candidateTracks.map((tr) => renderTrackDisc(tr, false))}
                    </div>
                  </div>
                ) : (
                  <div className="divide-y divide-stone-100 dark:divide-zinc-800/80">
                    {group.tracks.map((tr) => {
                      if (tr.pairedSource) {
                        return (
                          <div
                            key={tr.key}
                            className="grid grid-cols-1 lg:grid-cols-[0.88fr_auto_1.12fr] items-stretch"
                          >
                            {/* Reference Source Disc */}
                            <div className="p-3.5 sm:p-4 bg-stone-50/70 dark:bg-zinc-950/50 border-b lg:border-b-0 lg:border-r border-stone-100 dark:border-zinc-800 flex items-center gap-3">
                              <span className="size-10 rounded-lg bg-white dark:bg-zinc-900 border border-stone-200/80 dark:border-zinc-700 grid place-items-center shrink-0">
                                <PlatformLogo
                                  platform={tr.pairedSource.platform}
                                  className="size-4.5"
                                />
                              </span>
                              <div className="min-w-0 flex-1 space-y-0.5">
                                <div className="text-[10.5px] font-medium text-stone-400 dark:text-zinc-500">
                                  {t('library.audit.pairedSourcePrefix')}
                                </div>
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="text-[13px] font-semibold text-[#141413] dark:text-zinc-100 truncate">
                                    {tr.pairedSource.title}
                                  </span>
                                  {tr.pairedSource.versionType &&
                                    tr.pairedSource.versionType !== 'UNKNOWN' && (
                                      <VersionBadge version={tr.pairedSource.versionType} />
                                    )}
                                </div>
                                <div className="flex items-center gap-1.5 text-xs text-stone-500 dark:text-zinc-400 flex-wrap">
                                  <span className="truncate">
                                    {tr.pairedSource.artists.join(' / ')}
                                  </span>
                                  {tr.pairedSource.durationMs ? (
                                    <span className="font-mono text-[11px] tabular-nums text-stone-400 dark:text-zinc-500">
                                      · {formatDuration(tr.pairedSource.durationMs)}
                                    </span>
                                  ) : null}
                                </div>
                              </div>
                            </div>

                            {/* Center Comparison Connector */}
                            <div className="hidden lg:flex items-center justify-center px-2.5 bg-stone-50/40 dark:bg-zinc-950/30 border-r border-stone-100 dark:border-zinc-800">
                              <span className="size-6 rounded-full bg-white dark:bg-zinc-900 border border-stone-200/85 dark:border-zinc-700 grid place-items-center text-stone-400 dark:text-zinc-500">
                                <ArrowRight className="size-3" />
                              </span>
                            </div>

                            {/* Matched Target Disc */}
                            <div className="min-w-0">{renderTrackDisc(tr, false)}</div>
                          </div>
                        );
                      }
                      return renderTrackDisc(tr, tr.recommendedAction === 'KEEP');
                    })}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {/* Docked Batch Cleanup Action Strip */}
      {selectedRemovableCount > 0 && (
        <div className="sticky bottom-3 z-20 rounded-full bg-[#141413] dark:bg-zinc-100 text-white dark:text-zinc-900 px-5 py-2.5 shadow-[0_12px_28px_rgba(20,20,19,0.22)] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-xs font-medium tabular-nums">
            <span className="size-2 rounded-full bg-[#c94a22]" />
            <span>
              {t('library.audit.removeSelectedBtn', { count: selectedRemovableCount })}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleClearSelection}
              className="h-7.5 px-2.5 rounded-full text-xs font-medium text-stone-300 hover:text-white dark:text-zinc-600 dark:hover:text-zinc-900 transition-colors cursor-pointer"
            >
              {t('library.audit.clearSelection')}
            </button>
            <Button variant="danger" size="xs" onClick={() => setConfirmOpen(true)}>
              <Trash2 className="size-3.5" aria-hidden="true" />
              {t('library.audit.confirmRemoveBtn')}
            </Button>
          </div>
        </div>
      )}

      {/* Removal Confirmation Modal */}
      <Modal
        open={confirmOpen}
        onClose={() => !removing && setConfirmOpen(false)}
        title={t('library.audit.confirmRemoveTitle')}
        description={t('library.audit.confirmRemoveDesc', { count: selectedRemovableCount })}
      >
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-3 rounded-xl bg-stone-50/80 dark:bg-zinc-950/70 border border-stone-200/80 dark:border-zinc-800 px-3.5 py-3">
            <div className="min-w-0 space-y-0.5">
              <div className="text-xs font-semibold text-[#141413] dark:text-zinc-100">
                {t('library.audit.resetMappingsLabel')}
              </div>
              <div className="text-[11px] text-stone-500 dark:text-zinc-400">
                {t('library.audit.resetMappingsDesc')}
              </div>
            </div>
            <Switch
              checked={resetMappings}
              onChange={setResetMappings}
              ariaLabel={t('library.audit.resetMappingsLabel')}
            />
          </div>

          <div className="flex items-center justify-end gap-2">
            <Button
              variant="secondary"
              size="sm"
              disabled={removing}
              onClick={() => setConfirmOpen(false)}
            >
              {t('common.cancel')}
            </Button>
            <Button
              variant="danger"
              size="sm"
              loading={removing}
              onClick={() => void handleConfirmRemove()}
            >
              {!removing && <Trash2 className="size-3.5" aria-hidden="true" />}
              {t('library.audit.confirmRemoveBtn')}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
