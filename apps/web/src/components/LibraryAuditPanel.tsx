import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Check,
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
  TrackVersionType,
} from '@tunesync/shared';
import { api } from '../api';
import { localizeAuditMessage, useI18n, type TranslationKey } from '../lib/i18n';
import { formatDuration, getPlatformLabel } from './Badges';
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
          textClass: 'text-[#c94a22] dark:text-[#ee8358]',
        };
      case 'MAPPING_MISMATCH':
        return {
          label: t('library.audit.catMismatch'),
          textClass: 'text-[#141413] dark:text-zinc-200',
        };
      case 'SUSPECT_COVER_SPAM':
        return {
          label: t('library.audit.catSuspect'),
          textClass: 'text-[#141413] dark:text-zinc-200',
        };
      case 'SIMILAR_VARIANT':
        return {
          label: t('library.audit.catSimilar'),
          textClass: 'text-stone-500 dark:text-zinc-400',
        };
    }
  };

  const getVersionText = (version?: TrackVersionType): string | null => {
    if (!version || version === 'UNKNOWN') return null;
    return t(`badges.version.${version}` as TranslationKey);
  };

  const selectedRemovableCount = useMemo(() => {
    let n = 0;
    for (const k of selectedKeys) {
      if (removableTrackMap.has(k)) n += 1;
    }
    return n;
  }, [selectedKeys, removableTrackMap]);

  const renderTrackDisc = (
    tr: LibraryAuditTrackDto,
    group: LibraryAuditGroupDto,
    opts: { isKeepRole: boolean; hasMixedVersions: boolean; hasDifferentAlbums: boolean },
  ) => {
    const checked = selectedKeys.has(tr.key);
    const cacheKey = `${tr.platform}:${tr.trackId}`;
    const isThisPlaying = activePreviewKey === cacheKey && isPlaying;
    const isThisLoading = previewLoadingKey === cacheKey;

    const showVersion =
      Boolean(tr.versionType && tr.versionType !== 'UNKNOWN') &&
      (opts.hasMixedVersions || tr.versionType !== 'STUDIO');
    const versionText = showVersion ? getVersionText(tr.versionType) : null;
    const showPlatformInline = tr.platform !== group.platform;

    // Suppress redundant "Duplicate copy" noise on exact duplicates already labeled for removal
    const meaningfulFlags = tr.flags
      .filter((raw) => {
        if (group.category === 'EXACT_DUPLICATE' && tr.recommendedAction === 'REMOVE') {
          if (localizeAuditMessage(raw, true).toLowerCase().includes('duplicate')) return false;
        }
        return true;
      })
      .map((f) => localizeAuditMessage(f, isEn));

    return (
      <div
        key={tr.key}
        role={tr.canRemove ? 'button' : undefined}
        tabIndex={tr.canRemove ? 0 : undefined}
        onClick={() => {
          if (tr.canRemove) toggleSelectKey(tr.key);
        }}
        onKeyDown={(e) => {
          if (tr.canRemove && (e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault();
            toggleSelectKey(tr.key);
          }
        }}
        className={cn(
          'group/disc relative rounded-xl border px-3.5 py-3 transition-all duration-150 select-none',
          tr.canRemove && 'cursor-pointer',
          checked
            ? 'border-[#c94a22]/55 bg-[#c94a22]/[0.025] dark:border-[#e86b3c]/50 dark:bg-[#e86b3c]/[0.06]'
            : opts.isKeepRole
              ? 'border-stone-200/70 dark:border-zinc-800 bg-stone-50/55 dark:bg-zinc-950/40 hover:border-stone-300 dark:hover:border-zinc-700'
              : 'border-stone-200/85 dark:border-zinc-800 bg-white dark:bg-zinc-900 hover:border-stone-400/90 dark:hover:border-zinc-600',
        )}
      >
        <div className="flex items-center gap-3.5">
          {/* Tactile Record Sleeve + Subtle 2D Peeking Vinyl Disc */}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onPlayPreview(auditTrackToLibraryDto(tr));
            }}
            className="relative w-[54px] h-[46px] shrink-0 group/sleeve cursor-pointer text-left focus:outline-none"
            title={t('library.play')}
          >
            {/* Matte-black grooved vinyl edge peeking out */}
            <span
              aria-hidden="true"
              className={cn(
                'pointer-events-none absolute right-0 top-[3px] bottom-[3px] aspect-square rounded-full z-[1] transition-transform duration-300 ease-out group-hover/disc:translate-x-[3px] shadow-[0_2px_6px_rgba(20,20,19,0.2)]',
                checked && 'opacity-55',
              )}
              style={{
                background:
                  'radial-gradient(circle at 50% 50%, #27272a 0 22%, #111111 23% 44%, #202022 47%, #121213 51%, #1d1d1f 74%, #101011 100%)',
              }}
            />
            <span className="relative z-[2] block size-[46px] rounded-[7px] overflow-hidden bg-stone-100 dark:bg-zinc-800 ring-1 ring-black/8 dark:ring-white/10 shadow-[0_2px_6px_rgba(20,20,19,0.08)]">
              {tr.coverUrl ? (
                <img
                  src={tr.coverUrl}
                  alt=""
                  referrerPolicy="no-referrer"
                  loading="lazy"
                  className={cn(
                    'size-full object-cover transition-all duration-200',
                    checked && 'grayscale-[65%] opacity-75',
                  )}
                />
              ) : (
                <span className="size-full grid place-items-center text-stone-400 dark:text-zinc-500">
                  <Disc3 className="size-4.5" />
                </span>
              )}
              <span
                className={cn(
                  'absolute inset-0 bg-[#141413]/55 text-white grid place-items-center transition-opacity',
                  isThisPlaying || isThisLoading
                    ? 'opacity-100'
                    : 'opacity-0 group-hover/sleeve:opacity-100',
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
            </span>
          </button>

          {/* Main Typography Block */}
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex items-baseline justify-between gap-2">
              <div className="flex items-baseline gap-1.5 min-w-0">
                <span
                  className={cn(
                    'text-[13.5px] font-semibold truncate transition-colors',
                    checked
                      ? 'text-stone-400 dark:text-zinc-500 line-through decoration-[#c94a22]/65'
                      : 'text-[#141413] dark:text-zinc-100',
                  )}
                >
                  {tr.title}
                </span>
                {versionText && (
                  <span className="text-[10.5px] font-mono text-stone-400 dark:text-zinc-500 shrink-0">
                    {versionText}
                  </span>
                )}
              </div>

              {/* Quiet Editorial Role Cue (No Pill Soup) */}
              <div className="flex items-center gap-2 shrink-0">
                {tr.recommendedAction === 'KEEP' && (
                  <span className="text-[11px] font-medium text-[#26664c] dark:text-emerald-400 whitespace-nowrap">
                    {t('library.audit.actionKeep')}
                  </span>
                )}
                {tr.recommendedAction === 'REMOVE' && (
                  <span className="text-[11px] font-medium text-[#c94a22] dark:text-[#ee8358] whitespace-nowrap">
                    {t('library.audit.actionRemove')}
                  </span>
                )}
                {tr.recommendedAction === 'REVIEW' && (
                  <span className="text-[11px] font-medium text-stone-500 dark:text-zinc-400 whitespace-nowrap">
                    {t('library.audit.actionReview')}
                  </span>
                )}
              </div>
            </div>

            {/* Secondary Line: Artist · Album (highlighted when albums differ) + Duration */}
            <div className="flex items-center justify-between gap-2 text-[12px] text-stone-500 dark:text-zinc-400">
              <div className="flex items-center gap-1.5 min-w-0 truncate">
                {showPlatformInline && (
                  <PlatformLogo platform={tr.platform} className="size-3 shrink-0" />
                )}
                <span className="truncate">{tr.artists.join(' / ')}</span>
                {tr.album && (
                  <>
                    <span className="text-stone-300 dark:text-zinc-600 shrink-0">·</span>
                    <span
                      className={cn(
                        'truncate',
                        opts.hasDifferentAlbums
                          ? 'text-[#141413]/85 dark:text-zinc-200 font-medium'
                          : 'text-stone-400 dark:text-zinc-500',
                      )}
                    >
                      {tr.album}
                    </span>
                  </>
                )}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <div
                  onClick={(e) => e.stopPropagation()}
                  className="opacity-0 group-hover/disc:opacity-100 focus-within:opacity-100 transition-opacity"
                >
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
                {tr.durationMs ? (
                  <span className="font-mono text-[11px] tabular-nums text-stone-400 dark:text-zinc-500">
                    {formatDuration(tr.durationMs)}
                  </span>
                ) : null}
              </div>
            </div>

            {/* Meaningful Diagnostics Only (Plain Editorial Caption, No Warning Boxes) */}
            {meaningfulFlags.length > 0 && (
              <div className="text-[11px] text-[#b33d18] dark:text-[#f09a75] truncate pt-0.5">
                {meaningfulFlags.join(' · ')}
              </div>
            )}
          </div>

          {/* Right-side Minimal Selection Indicator */}
          {tr.canRemove && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                toggleSelectKey(tr.key);
              }}
              aria-label={tr.title}
              aria-pressed={checked}
              className={cn(
                'size-[18px] rounded-[5px] border grid place-items-center shrink-0 transition-all cursor-pointer',
                checked
                  ? 'border-[#c94a22] bg-[#c94a22] text-white shadow-[0_1px_3px_rgba(201,74,34,0.28)]'
                  : opts.isKeepRole
                    ? 'border-stone-300/70 dark:border-zinc-700 bg-white/70 dark:bg-zinc-900 opacity-35 group-hover/disc:opacity-100 hover:border-stone-500'
                    : 'border-stone-300 dark:border-zinc-600 bg-white dark:bg-zinc-900 hover:border-stone-500 dark:hover:border-zinc-400',
              )}
            >
              {checked && <Check className="size-3 stroke-[2.5]" />}
            </button>
          )}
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
                  },
                  {
                    id: 'EXACT_DUPLICATE',
                    label: t('library.audit.catExact'),
                    count: auditData.counts.exactDuplicate,
                  },
                  {
                    id: 'MAPPING_MISMATCH',
                    label: t('library.audit.catMismatch'),
                    count: auditData.counts.mappingMismatch,
                  },
                  {
                    id: 'SUSPECT_COVER_SPAM',
                    label: t('library.audit.catSuspect'),
                    count: auditData.counts.suspectCoverSpam,
                  },
                  {
                    id: 'SIMILAR_VARIANT',
                    label: t('library.audit.catSimilar'),
                    count: auditData.counts.similarVariant,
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
                        ? 'bg-[#141413] text-white border-[#141413] dark:bg-zinc-100 dark:text-zinc-900 dark:border-zinc-100'
                        : 'bg-white dark:bg-zinc-900 text-stone-600 dark:text-zinc-300 border-stone-200/85 dark:border-zinc-800 hover:border-stone-400 dark:hover:border-zinc-600',
                    )}
                  >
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
        /* Unified Editorial Archival Ledger */
        <section className="rounded-2xl border border-stone-200/85 dark:border-zinc-800 bg-white dark:bg-zinc-900 shadow-[0_1px_4px_rgba(20,20,19,0.025)] divide-y divide-stone-100 dark:divide-zinc-800/80 overflow-hidden">
          {visibleGroups.map((group) => {
            const catMeta = getCategoryMeta(group.category);
            const keepTracks = group.tracks.filter((tr) => tr.recommendedAction === 'KEEP');
            const candidateTracks = group.tracks.filter((tr) => tr.recommendedAction !== 'KEEP');
            const isDualDiscComparison = keepTracks.length > 0 && candidateTracks.length > 0;

            const uniqueVersions = new Set(
              group.tracks.map((tr) => tr.versionType).filter((v) => v && v !== 'UNKNOWN'),
            );
            const hasMixedVersions = uniqueVersions.size > 1;
            const uniqueAlbums = new Set(
              group.tracks.map((tr) => (tr.album ?? '').trim().toLowerCase()).filter(Boolean),
            );
            const hasDifferentAlbums = uniqueAlbums.size > 1;
            const discOpts = { hasMixedVersions, hasDifferentAlbums };

            return (
              <article key={group.id} className="px-4 sm:px-5 py-4 space-y-3">
                {/* Quiet Single-Line Editorial Context Bar */}
                <div className="flex items-center justify-between gap-3 flex-wrap">
                  <div className="flex items-center gap-2 min-w-0 text-[12px]">
                    <span className={cn('font-semibold shrink-0', catMeta.textClass)}>
                      {catMeta.label}
                    </span>
                    <span className="text-stone-300 dark:text-zinc-700">·</span>
                    <span className="inline-flex items-center gap-1.5 text-stone-600 dark:text-zinc-300 min-w-0">
                      <PlatformLogo platform={group.platform} className="size-3.5 shrink-0" />
                      <span className="truncate font-medium">
                        {group.playlistName || getPlatformLabel(group.platform, isEn)}
                      </span>
                    </span>
                    {group.category !== 'EXACT_DUPLICATE' && (
                      <>
                        <span className="hidden sm:inline text-stone-300 dark:text-zinc-700">·</span>
                        <span className="hidden sm:inline text-stone-400 dark:text-zinc-500 truncate">
                          {localizeAuditMessage(group.summary, isEn)}
                        </span>
                      </>
                    )}
                  </div>

                  <button
                    type="button"
                    disabled={dismissingGroupId === group.id}
                    onClick={() => void handleDismissGroup(group)}
                    className="inline-flex items-center gap-1 text-[12px] font-medium text-stone-400 hover:text-[#141413] dark:text-zinc-500 dark:hover:text-zinc-200 transition-colors cursor-pointer disabled:opacity-50 shrink-0"
                  >
                    {dismissingGroupId === group.id && (
                      <Loader2 className="size-3 animate-spin" aria-hidden="true" />
                    )}
                    <span>
                      {group.category === 'MAPPING_MISMATCH'
                        ? t('library.audit.confirmNoIssueBtn')
                        : t('library.audit.dismissGroupBtn')}
                    </span>
                  </button>
                </div>

                {/* Pressing Comparison Grid */}
                {isDualDiscComparison ? (
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 items-start">
                    <div className="space-y-2">
                      {keepTracks.map((tr) =>
                        renderTrackDisc(tr, group, { ...discOpts, isKeepRole: true }),
                      )}
                    </div>
                    <div className="space-y-2">
                      {candidateTracks.map((tr) =>
                        renderTrackDisc(tr, group, { ...discOpts, isKeepRole: false }),
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {group.tracks.map((tr) => {
                      if (tr.pairedSource) {
                        const srcVersion = getVersionText(tr.pairedSource.versionType);
                        return (
                          <div
                            key={tr.key}
                            className="grid grid-cols-1 lg:grid-cols-[1fr_auto_1fr] gap-2.5 items-center"
                          >
                            {/* Reference Source Pressing */}
                            <div className="rounded-xl border border-stone-200/70 dark:border-zinc-800 bg-stone-50/55 dark:bg-zinc-950/40 px-3.5 py-3 flex items-center gap-3 min-w-0">
                              <span className="size-10 rounded-lg bg-white dark:bg-zinc-900 border border-stone-200/80 dark:border-zinc-700 grid place-items-center shrink-0">
                                <PlatformLogo
                                  platform={tr.pairedSource.platform}
                                  className="size-4.5"
                                />
                              </span>
                              <div className="min-w-0 flex-1 space-y-0.5">
                                <div className="flex items-baseline justify-between gap-2">
                                  <div className="flex items-baseline gap-1.5 min-w-0">
                                    <span className="text-[13.5px] font-semibold text-[#141413] dark:text-zinc-100 truncate">
                                      {tr.pairedSource.title}
                                    </span>
                                    {srcVersion && tr.pairedSource.versionType !== 'STUDIO' && (
                                      <span className="text-[10.5px] font-mono text-stone-400 dark:text-zinc-500 shrink-0">
                                        {srcVersion}
                                      </span>
                                    )}
                                  </div>
                                  <span className="text-[11px] text-stone-400 dark:text-zinc-500 shrink-0">
                                    {t('library.audit.pairedSourcePrefix')}
                                  </span>
                                </div>
                                <div className="flex items-center justify-between gap-2 text-[12px] text-stone-500 dark:text-zinc-400">
                                  <span className="truncate">
                                    {tr.pairedSource.artists.join(' / ')}
                                  </span>
                                  {tr.pairedSource.durationMs ? (
                                    <span className="font-mono text-[11px] tabular-nums text-stone-400 dark:text-zinc-500 shrink-0">
                                      {formatDuration(tr.pairedSource.durationMs)}
                                    </span>
                                  ) : null}
                                </div>
                              </div>
                            </div>

                            {/* Minimal Arrow Connector */}
                            <div className="hidden lg:flex items-center justify-center text-stone-300 dark:text-zinc-600">
                              <ArrowRight className="size-3.5" />
                            </div>

                            {/* Matched Target Pressing */}
                            <div className="min-w-0">
                              {renderTrackDisc(tr, group, { ...discOpts, isKeepRole: false })}
                            </div>
                          </div>
                        );
                      }
                      return renderTrackDisc(tr, group, {
                        ...discOpts,
                        isKeepRole: tr.recommendedAction === 'KEEP',
                      });
                    })}
                  </div>
                )}
              </article>
            );
          })}
        </section>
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
