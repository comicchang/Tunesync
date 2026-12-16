import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  Clock,
  Disc3,
  Eye,
  Filter,
  Loader2,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Star,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import {
  isVideoPlatform,
  type DurationBucket,
  type LibraryFiltersDto,
  type Platform,
  type PlatformAccountDto,
  type PlaylistSummary,
  type SmartPlaylistFilter,
  type SmartPlaylistPreviewDto,
  type SmartPlaylistRuleDto,
  type SmartPlaylistRunResultDto,
  type SmartPlaylistSort,
  type TrackDecade,
  type TrackLanguage,
  type TrackVersionType,
  type VersionPolicy,
  type VideoMatchOptions,
} from '@tunesync/shared';
import { api } from '../api';
import { useI18n, type TranslationKey } from '../lib/i18n';
import { formatDuration, getPlatformLabel } from './Badges';
import { SmartFilterEmblem } from './EmptyIllustrations';
import { PlatformLogo } from './PlatformLogos';
import {
  DEFAULT_VIDEO_MATCH_OPTIONS,
  VideoMatchOptionsPanel,
} from './VideoMatchOptionsPanel';
import {
  AlertBanner,
  Button,
  EmptyState,
  FormField,
  Input,
  Modal,
  Pill,
  Select,
  Switch,
  cn,
  type SelectOption,
} from './ui';

interface SmartPlaylistsPanelProps {
  accounts: PlatformAccountDto[];
  onNotify: (msg: string, isError?: boolean) => void;
}

const CREATE_NEW_PLAYLIST_VALUE = '__create_new__';

const VERSION_OPTIONS: TrackVersionType[] = [
  'STUDIO',
  'LIVE',
  'ACOUSTIC',
  'REMIX',
  'INSTRUMENTAL',
];

const LANGUAGE_OPTIONS: Array<{ value: TrackLanguage; key: TranslationKey }> = [
  { value: 'zh', key: 'library.langZh' },
  { value: 'yue', key: 'library.langYue' },
  { value: 'en', key: 'library.langEn' },
  { value: 'ja', key: 'library.langJa' },
  { value: 'ko', key: 'library.langKo' },
  { value: 'other', key: 'library.langOther' },
];

const DECADE_OPTIONS: TrackDecade[] = ['pre1980', '1980s', '1990s', '2000s', '2010s', '2020s'];

const DURATION_OPTIONS: Array<{ value: DurationBucket; key: TranslationKey }> = [
  { value: 'short', key: 'smartPlaylists.durationShort' },
  { value: 'medium', key: 'smartPlaylists.durationMedium' },
  { value: 'long', key: 'smartPlaylists.durationLong' },
];

const MAX_TRACK_PRESETS = [30, 50, 100, 200];

function isPublicOnlyAccount(acc?: PlatformAccountDto): boolean {
  if (!acc) return false;
  return acc.authMode === 'public_only';
}

function toggleArrayItem<T>(list: T[] | undefined, item: T): T[] {
  const arr = list ?? [];
  return arr.includes(item) ? arr.filter((x) => x !== item) : [...arr, item];
}

function SmartCrateSleeve({
  covers,
  size = 'md',
}: {
  covers: string[];
  size?: 'md' | 'lg';
}) {
  const isLg = size === 'lg';
  const validCovers = covers.filter(Boolean).slice(0, 4);
  const sleeveCls = isLg ? 'size-[112px]' : 'size-[92px]';
  const discCls = isLg ? 'size-[104px]' : 'size-[84px]';
  const wrapCls = isLg ? 'w-[144px] h-[112px]' : 'w-[118px] h-[92px]';

  return (
    <div className={cn('relative shrink-0 select-none', wrapCls)}>
      {/* Peeking grooved matte vinyl disc that slides & turns on crate hover */}
      <div
        className={cn(
          'absolute top-1/2 -translate-y-1/2 rounded-full transition-transform duration-300 ease-out group-hover/vinyl:translate-x-2',
          isLg ? 'right-0' : 'right-0',
          discCls,
        )}
      >
        <div
          className="size-full rounded-full ts-vinyl-rotor relative shadow-[0_6px_14px_rgba(28,25,23,0.22)] ring-1 ring-black/25"
          style={{
            background:
              'radial-gradient(circle at 50% 50%, #1c1917 0%, #1c1917 33%, #292524 34%, #141312 36%, #262321 52%, #151413 54%, #24211f 70%, #141312 72%, #1f1d1b 88%, #100f0e 100%)',
          }}
        >
          {/* Specular diagonal groove sheen */}
          <div
            className="absolute inset-0 rounded-full opacity-30 pointer-events-none"
            style={{
              background:
                'conic-gradient(from 35deg, transparent 0deg, rgba(255,255,255,0.28) 28deg, transparent 62deg, transparent 180deg, rgba(255,255,255,0.22) 210deg, transparent 245deg)',
            }}
          />
          {/* Vermilion center vinyl label */}
          <div className="absolute inset-0 grid place-items-center">
            <div
              className={cn(
                'rounded-full bg-[#d85a2b] ring-1 ring-black/35 grid place-items-center',
                isLg ? 'size-8' : 'size-7',
              )}
            >
              <div className="size-2 rounded-full bg-stone-100 ring-1 ring-black/25" />
            </div>
          </div>
        </div>
      </div>

      {/* Front tactile record sleeve with 2x2 real album collage */}
      <div
        className={cn(
          'relative z-10 rounded-xl overflow-hidden bg-stone-900 shadow-[0_10px_22px_rgba(28,25,23,0.18)] ring-1 ring-black/15 dark:ring-white/15',
          sleeveCls,
        )}
      >
        {validCovers.length >= 4 ? (
          <div className="grid grid-cols-2 grid-rows-2 size-full gap-px bg-black/25">
            {validCovers.map((url, idx) => (
              <img
                key={`${url}-${idx}`}
                src={url}
                alt=""
                loading="lazy"
                referrerPolicy="no-referrer"
                className="size-full object-cover" decoding="async"
              />
            ))}
          </div>
        ) : validCovers.length >= 1 ? (
          <img
            src={validCovers[0]}
            alt=""
            loading="lazy"
            referrerPolicy="no-referrer"
            className="size-full object-cover" decoding="async"
          />
        ) : (
          <div className="size-full bg-gradient-to-br from-stone-800 via-stone-900 to-zinc-950 grid place-items-center">
            <div className="size-12 rounded-full border border-white/10 grid place-items-center">
              <Disc3 className="size-5 text-stone-400" />
            </div>
          </div>
        )}
        {/* Subtle physical LP jacket spine crease & paper sheen */}
        <div className="pointer-events-none absolute inset-y-0 left-0 w-[3px] bg-gradient-to-r from-white/30 to-transparent" />
        <div className="pointer-events-none absolute inset-0 rounded-xl ring-1 ring-inset ring-white/15" />
      </div>
    </div>
  );
}

export function SmartPlaylistsPanel({ accounts, onNotify }: SmartPlaylistsPanelProps) {
  const { t, isEn } = useI18n();
  const [rules, setRules] = useState<SmartPlaylistRuleDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [libraryFilters, setLibraryFilters] = useState<LibraryFiltersDto | null>(null);

  // Inline crate track preview state
  const [expandedRuleId, setExpandedRuleId] = useState<string | null>(null);
  const [rulePreviewCache, setRulePreviewCache] = useState<
    Record<string, SmartPlaylistPreviewDto>
  >({});
  const [loadingRulePreviewId, setLoadingRulePreviewId] = useState<string | null>(null);

  // Create / Edit modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingRuleId, setEditingRuleId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [filters, setFilters] = useState<SmartPlaylistFilter>({
    excludeDead: true,
    excludeArchived: true,
    maxTracks: 100,
    sort: 'recent',
  });
  const [tagDraft, setTagDraft] = useState('');
  const [artistsDraft, setArtistsDraft] = useState('');

  const [targetAccountId, setTargetAccountId] = useState('');
  const [targetPlaylists, setTargetPlaylists] = useState<PlaylistSummary[]>([]);
  const [loadingPlaylists, setLoadingPlaylists] = useState(false);
  const [targetPlaylistId, setTargetPlaylistId] = useState('');
  const [newPlaylistName, setNewPlaylistName] = useState('');
  const [syncMode, setSyncMode] = useState<'APPEND_ONLY' | 'MIRROR'>('APPEND_ONLY');
  const [versionPolicy, setVersionPolicy] = useState<VersionPolicy>('PREFER_STUDIO');
  const [pollIntervalMinutes, setPollIntervalMinutes] = useState<number>(360);
  const [videoOptions, setVideoOptions] = useState<VideoMatchOptions>(DEFAULT_VIDEO_MATCH_OPTIONS);
  const [saving, setSaving] = useState(false);

  const [preview, setPreview] = useState<SmartPlaylistPreviewDto | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const previewReqRef = useRef(0);

  const [runningRuleId, setRunningRuleId] = useState<string | null>(null);
  const [runModalResult, setRunModalResult] = useState<SmartPlaylistRunResultDto | null>(null);

  const writableAccounts = useMemo(
    () => accounts.filter((a) => !isPublicOnlyAccount(a)),
    [accounts],
  );

  const selectedTargetAccount = useMemo(
    () => writableAccounts.find((a) => a.id === targetAccountId),
    [writableAccounts, targetAccountId],
  );

  const loadRules = useCallback(async () => {
    setLoading(true);
    try {
      const [list, libF] = await Promise.all([
        api.getSmartPlaylists(),
        api.getLibraryFilters().catch(() => null),
      ]);
      setRules(list);
      if (libF) setLibraryFilters(libF);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    void loadRules();
  }, [loadRules]);

  const loadPlaylistsForAccount = useCallback(async (accId: string) => {
    if (!accId) {
      setTargetPlaylists([]);
      return;
    }
    setLoadingPlaylists(true);
    try {
      const list = await api.getPlaylists(accId);
      setTargetPlaylists(list);
    } catch {
      setTargetPlaylists([]);
    } finally {
      setLoadingPlaylists(false);
    }
  }, []);

  useEffect(() => {
    if (modalOpen && targetAccountId) {
      void loadPlaylistsForAccount(targetAccountId);
    }
  }, [modalOpen, targetAccountId, loadPlaylistsForAccount]);

  const buildEffectiveFilters = useCallback(
    (baseFilters: SmartPlaylistFilter, artistsInput: string): SmartPlaylistFilter => {
      const parsedArtists = artistsInput
        .split(/[,，/]/)
        .map((s) => s.trim())
        .filter(Boolean);
      return {
        ...baseFilters,
        artists: parsedArtists.length > 0 ? parsedArtists : undefined,
      };
    },
    [],
  );

  const runLivePreview = useCallback(
    async (f: SmartPlaylistFilter, artistsInput: string) => {
      previewReqRef.current += 1;
      const reqId = previewReqRef.current;
      setPreviewLoading(true);
      try {
        const eff = buildEffectiveFilters(f, artistsInput);
        const res = await api.previewSmartPlaylist(eff, eff.maxTracks ?? 100);
        if (previewReqRef.current === reqId) {
          setPreview(res);
        }
      } catch (err) {
        if (previewReqRef.current === reqId) {
          onNotify(err instanceof Error ? err.message : String(err), true);
        }
      } finally {
        if (previewReqRef.current === reqId) {
          setPreviewLoading(false);
        }
      }
    },
    [buildEffectiveFilters, onNotify],
  );

  // Auto-refresh live preview whenever filter criteria change inside the modal (320ms debounce)
  useEffect(() => {
    if (!modalOpen) return;
    const timer = window.setTimeout(() => {
      void runLivePreview(filters, artistsDraft);
    }, 320);
    return () => window.clearTimeout(timer);
  }, [modalOpen, filters, artistsDraft, runLivePreview]);

  const handleToggleInspectRule = async (rule: SmartPlaylistRuleDto) => {
    if (expandedRuleId === rule.id) {
      setExpandedRuleId(null);
      return;
    }
    setExpandedRuleId(rule.id);
    if (rulePreviewCache[rule.id]) return;

    setLoadingRulePreviewId(rule.id);
    try {
      const res = await api.previewSmartPlaylist(
        rule.filters,
        Math.min(rule.filters.maxTracks ?? 100, 40),
      );
      setRulePreviewCache((prev) => ({ ...prev, [rule.id]: res }));
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setLoadingRulePreviewId((cur) => (cur === rule.id ? null : cur));
    }
  };

  const openCreateModal = (preset?: {
    name: string;
    description: string;
    filters: SmartPlaylistFilter;
    versionPolicy?: VersionPolicy;
    preferVideoAccount?: boolean;
  }) => {
    setEditingRuleId(null);
    const defaultFilters: SmartPlaylistFilter = preset?.filters ?? {
      excludeDead: true,
      excludeArchived: true,
      maxTracks: 100,
      sort: 'recent',
    };
    setName(preset?.name ?? '');
    setDescription(preset?.description ?? '');
    setFilters(defaultFilters);
    setArtistsDraft((defaultFilters.artists ?? []).join(', '));
    setTagDraft('');
    setSyncMode('APPEND_ONLY');
    setVersionPolicy(preset?.versionPolicy ?? 'PREFER_STUDIO');
    setPollIntervalMinutes(360);
    setVideoOptions({
      ...DEFAULT_VIDEO_MATCH_OPTIONS,
      ...(defaultFilters.versionTypes?.includes('LIVE')
        ? {
            contentMode: 'LIVE_PERFORMANCE',
            contentPriorities: ['LIVE_PERFORMANCE'],
          }
        : {}),
    });

    const preferredAcc = preset?.preferVideoAccount
      ? writableAccounts.find((a) => isVideoPlatform(a.platform)) ?? writableAccounts[0]
      : writableAccounts[0];
    setTargetAccountId(preferredAcc?.id ?? '');
    setTargetPlaylistId(CREATE_NEW_PLAYLIST_VALUE);
    setNewPlaylistName(preset?.name ?? '');
    setPreview(null);
    setModalOpen(true);
  };

  const openEditModal = (rule: SmartPlaylistRuleDto) => {
    setEditingRuleId(rule.id);
    setName(rule.name);
    setDescription(rule.description ?? '');
    setFilters(rule.filters);
    setArtistsDraft((rule.filters.artists ?? []).join(', '));
    setTagDraft('');
    setTargetAccountId(rule.targetAccountId);
    setTargetPlaylistId(rule.targetPlaylistId);
    setNewPlaylistName('');
    setSyncMode(rule.syncMode);
    setVersionPolicy(rule.versionPolicy);
    setPollIntervalMinutes(rule.pollIntervalMinutes);
    setVideoOptions(rule.videoOptions ?? DEFAULT_VIDEO_MATCH_OPTIONS);
    setPreview(null);
    setModalOpen(true);
  };

  const handleAddTag = (rawTag: string) => {
    const cleaned = rawTag.trim();
    if (!cleaned) return;
    setFilters((prev) => {
      const existing = prev.tags ?? [];
      if (existing.some((x) => x.toLowerCase() === cleaned.toLowerCase())) return prev;
      return { ...prev, tags: [...existing, cleaned] };
    });
    setTagDraft('');
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !targetAccountId) return;
    const isCreatingNewPl = targetPlaylistId === CREATE_NEW_PLAYLIST_VALUE;
    if (!editingRuleId && isCreatingNewPl && !newPlaylistName.trim()) return;
    if (!isCreatingNewPl && !targetPlaylistId.trim()) return;

    const effFilters = buildEffectiveFilters(filters, artistsDraft);
    const chosenPl = targetPlaylists.find((p) => p.id === targetPlaylistId);
    const includeVideo = selectedTargetAccount && isVideoPlatform(selectedTargetAccount.platform);

    setSaving(true);
    try {
      if (editingRuleId) {
        await api.updateSmartPlaylist(editingRuleId, {
          name: name.trim(),
          description: description.trim() || null,
          filters: effFilters,
          targetAccountId,
          targetPlaylistId: targetPlaylistId.trim(),
          targetPlaylistName: chosenPl?.name ?? null,
          syncMode,
          versionPolicy,
          videoOptions: includeVideo ? videoOptions : null,
          pollIntervalMinutes,
        });
        setRulePreviewCache((prev) => {
          const next = { ...prev };
          delete next[editingRuleId];
          return next;
        });
        await loadRules();
        setModalOpen(false);
        onNotify(t('smartPlaylists.updatedMsg', { name: name.trim() }));
      } else {
        await api.createSmartPlaylist({
          name: name.trim(),
          description: description.trim() || undefined,
          filters: effFilters,
          targetAccountId,
          ...(isCreatingNewPl
            ? { createPlaylistName: newPlaylistName.trim() }
            : {
                targetPlaylistId: targetPlaylistId.trim(),
                targetPlaylistName: chosenPl?.name,
              }),
          syncMode,
          versionPolicy,
          videoOptions: includeVideo ? videoOptions : null,
          pollIntervalMinutes,
          enabled: true,
        });
        await loadRules();
        setModalOpen(false);
        onNotify(t('smartPlaylists.createdMsg', { name: name.trim() }));
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setSaving(false);
    }
  };

  const handleToggleEnabled = async (rule: SmartPlaylistRuleDto) => {
    try {
      await api.updateSmartPlaylist(rule.id, { enabled: !rule.enabled });
      await loadRules();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    }
  };

  const handleDelete = async (rule: SmartPlaylistRuleDto) => {
    if (!confirm(t('smartPlaylists.deleteConfirm', { name: rule.name }))) return;
    try {
      await api.deleteSmartPlaylist(rule.id);
      if (expandedRuleId === rule.id) setExpandedRuleId(null);
      await loadRules();
      onNotify(t('smartPlaylists.deletedMsg', { name: rule.name }));
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    }
  };

  const handleRunRule = async (ruleId: string, dryRun: boolean) => {
    setRunningRuleId(ruleId);
    try {
      const res = await api.runSmartPlaylist(ruleId, dryRun);
      setRunModalResult(res);
      if (!dryRun) {
        await loadRules();
        onNotify(res.message);
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setRunningRuleId(null);
    }
  };

  const accountSelectOptions: SelectOption[] = writableAccounts.map((acc) => ({
    value: acc.id,
    label: `${acc.displayName} (${getPlatformLabel(acc.platform, isEn)})`,
  }));

  const playlistSelectOptions: SelectOption[] = [
    ...(!editingRuleId
      ? [{ value: CREATE_NEW_PLAYLIST_VALUE, label: t('smartPlaylists.createNewOption') }]
      : []),
    ...targetPlaylists.map((p) => ({
      value: p.id,
      label: p.trackCount !== undefined ? `${p.name} (${p.trackCount})` : p.name,
    })),
  ];

  const scheduleOptions: SelectOption[] = [
    { value: '0', label: t('smartPlaylists.scheduleManual') },
    { value: '60', label: t('smartPlaylists.schedule1h') },
    { value: '360', label: t('smartPlaylists.schedule6h') },
    { value: '1440', label: t('smartPlaylists.schedule24h') },
    { value: '10080', label: t('smartPlaylists.scheduleWeekly') },
  ];

  const sortOptions: SelectOption[] = [
    { value: 'recent', label: t('smartPlaylists.sortRecent') },
    { value: 'starred', label: t('smartPlaylists.sortStarred') },
    { value: 'platforms', label: t('smartPlaylists.sortPlatforms') },
    { value: 'title', label: t('smartPlaylists.sortTitle') },
    { value: 'artist', label: t('smartPlaylists.sortArtist') },
    { value: 'duration', label: t('smartPlaylists.sortDuration') },
  ];

  const syncModeOptions: SelectOption[] = [
    { value: 'APPEND_ONLY', label: t('smartPlaylists.modeAppend') },
    { value: 'MIRROR', label: t('smartPlaylists.modeMirror') },
  ];

  const availablePlatforms: Platform[] = useMemo(() => {
    const set = new Set<Platform>();
    for (const acc of accounts) set.add(acc.platform);
    for (const p of libraryFilters?.platforms ?? []) set.add(p.platform);
    return Array.from(set);
  }, [accounts, libraryFilters]);

  const presets = useMemo(
    () => [
      {
        code: '01',
        accentDot: 'bg-[#d85a2b]',
        tags: [t('badges.version.LIVE')],
        title: t('smartPlaylists.presetLive'),
        hint: t('smartPlaylists.presetLiveHint'),
        config: {
          name: t('smartPlaylists.presetLive'),
          description: t('smartPlaylists.descPlaceholder'),
          filters: {
            versionTypes: ['LIVE'] as TrackVersionType[],
            excludeDead: true,
            excludeArchived: true,
            maxTracks: 100,
            sort: 'recent' as SmartPlaylistSort,
          },
          versionPolicy: 'PREFER_LIVE' as VersionPolicy,
          preferVideoAccount: true,
        },
      },
      {
        code: '02',
        accentDot: 'bg-amber-600',
        tags: [t('smartPlaylists.onlyStarred')],
        title: t('smartPlaylists.presetStarred'),
        hint: t('smartPlaylists.presetStarredHint'),
        config: {
          name: t('smartPlaylists.presetStarred'),
          description: '',
          filters: {
            onlyStarred: true,
            excludeDead: true,
            excludeArchived: true,
            maxTracks: 150,
            sort: 'starred' as SmartPlaylistSort,
          },
        },
      },
      {
        code: '03',
        accentDot: 'bg-emerald-700',
        tags: [t('library.langZh'), t('library.langYue'), '1990s'],
        title: t('smartPlaylists.preset90sCanto'),
        hint: t('smartPlaylists.preset90sCantoHint'),
        config: {
          name: t('smartPlaylists.preset90sCanto'),
          description: '',
          filters: {
            languages: ['zh', 'yue'] as TrackLanguage[],
            decades: ['1990s'] as TrackDecade[],
            excludeDead: true,
            excludeArchived: true,
            maxTracks: 120,
            sort: 'recent' as SmartPlaylistSort,
          },
        },
      },
      {
        code: '04',
        accentDot: 'bg-stone-700 dark:bg-zinc-400',
        tags: [t('smartPlaylists.sortPlatforms')],
        title: t('smartPlaylists.presetMultiPlatform'),
        hint: t('smartPlaylists.presetMultiPlatformHint'),
        config: {
          name: t('smartPlaylists.presetMultiPlatform'),
          description: '',
          filters: {
            excludeDead: true,
            excludeArchived: true,
            maxTracks: 80,
            sort: 'platforms' as SmartPlaylistSort,
          },
        },
      },
    ],
    [t],
  );

  const getScheduleShortLabel = (mins: number): string => {
    if (!mins || mins <= 0) return t('smartPlaylists.scheduleManual');
    if (mins <= 60) return t('smartPlaylists.schedule1h');
    if (mins <= 360) return t('smartPlaylists.schedule6h');
    if (mins <= 1440) return t('smartPlaylists.schedule24h');
    return t('smartPlaylists.scheduleWeekly');
  };

  const getLanguageLabel = (lang: TrackLanguage): string => {
    const found = LANGUAGE_OPTIONS.find((item) => item.value === lang);
    return found ? t(found.key) : lang.toUpperCase();
  };

  const formatTotalRuntime = (ms?: number): string | null => {
    if (!ms || ms <= 0) return null;
    const totalMins = Math.max(1, Math.round(ms / 60000));
    const hours = Math.floor(totalMins / 60);
    const mins = totalMins % 60;
    if (hours > 0) {
      return t('smartPlaylists.durationHoursMins', { hours, mins });
    }
    return t('smartPlaylists.durationMinsOnly', { mins });
  };

  const totalCoveredTracks = useMemo(
    () => rules.reduce((sum, r) => sum + (r.matchedCountPreview ?? r.lastMatchedCount ?? 0), 0),
    [rules],
  );

  const isSingleFeatureLayout = rules.length === 1;

  const recipeShelfSection = (
    <section className="space-y-3">
      <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-1 px-0.5">
        <div className="flex items-center gap-2">
          <h3 className="text-[13.5px] font-semibold text-stone-900 dark:text-zinc-100">
            {t('smartPlaylists.recipesSectionTitle')}
          </h3>
          <span className="text-[11px] font-mono text-stone-400 dark:text-zinc-500">01–04</span>
        </div>
        <p className="text-xs text-stone-400 dark:text-zinc-500">
          {t('smartPlaylists.recipesSectionDesc')}
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
        {presets.map((preset) => (
          <button
            key={preset.code}
            type="button"
            disabled={writableAccounts.length === 0}
            onClick={() => openCreateModal(preset.config)}
            className="group text-left rounded-2xl bg-white dark:bg-zinc-900 border border-stone-200/90 dark:border-zinc-800 hover:border-stone-400/90 dark:hover:border-zinc-600 shadow-[0_1px_4px_rgba(0,0,0,0.02)] hover:shadow-[0_8px_22px_rgba(28,25,23,0.06)] hover:-translate-y-0.5 transition-all duration-150 p-4 flex flex-col justify-between gap-3 cursor-pointer disabled:opacity-45 disabled:pointer-events-none"
          >
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="inline-flex items-center gap-2">
                  <span className="size-6 rounded-full bg-stone-900 dark:bg-zinc-800 ring-1 ring-black/15 dark:ring-white/10 grid place-items-center shrink-0">
                    <span className={cn('size-2 rounded-full', preset.accentDot)} />
                  </span>
                  <span className="text-[10.5px] font-mono text-stone-400 dark:text-zinc-500 tracking-wider">
                    RECIPE {preset.code}
                  </span>
                </div>
                <span className="inline-flex items-center gap-0.5 text-[11px] font-medium text-stone-400 group-hover:text-[#c84d20] dark:group-hover:text-[#ee8358] transition-colors">
                  <span>{t('smartPlaylists.useRecipeAction')}</span>
                  <Plus className="size-3" />
                </span>
              </div>

              <div>
                <div className="text-[14px] font-semibold text-stone-900 dark:text-zinc-100 truncate">
                  {preset.title}
                </div>
                <p className="text-[11.5px] text-stone-500 dark:text-zinc-400 line-clamp-1 mt-0.5">
                  {preset.hint}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1 pt-2 border-t border-stone-100 dark:border-zinc-800/80">
              {preset.tags.map((tg) => (
                <span
                  key={tg}
                  className="px-2 py-0.5 rounded-md bg-stone-100/90 dark:bg-zinc-800 text-[10.5px] text-stone-600 dark:text-zinc-300 font-medium"
                >
                  {tg}
                </span>
              ))}
            </div>
          </button>
        ))}
      </div>
    </section>
  );

  return (
    <div className="space-y-6 animate-ts-page">
      {/* Editorial Header Masthead */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 px-0.5">
        <div className="min-w-0 space-y-1">
          <div className="flex items-center gap-2.5 flex-wrap">
            <h2 className="text-[17px] font-bold tracking-tight text-stone-900 dark:text-zinc-100 leading-tight">
              {t('smartPlaylists.title')}
            </h2>
            {rules.length > 0 && (
              <span className="inline-flex items-center gap-1.5 text-xs font-mono text-stone-500 dark:text-zinc-400 tabular-nums">
                <span>{t('smartPlaylists.rulesCount', { count: rules.length })}</span>
                <span className="text-stone-300 dark:text-zinc-600">·</span>
                <span>{t('smartPlaylists.totalTracksCovered', { count: totalCoveredTracks })}</span>
              </span>
            )}
          </div>
          <p className="text-xs text-stone-500 dark:text-zinc-400 leading-relaxed max-w-2xl">
            {t('smartPlaylists.desc')}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void loadRules()}
            loading={loading}
            className="h-8.5 rounded-xl"
          >
            {!loading && <RefreshCw className="size-3.5" />}
            {t('common.refresh')}
          </Button>
          <Button
            variant="primary"
            size="sm"
            disabled={writableAccounts.length === 0}
            onClick={() => openCreateModal()}
            className="h-8.5 px-3.5 rounded-xl"
          >
            <Plus className="size-3.5" />
            {t('smartPlaylists.createBtn')}
          </Button>
        </div>
      </div>

      {/* Active Smart Record Crates */}
      {!loading && rules.length === 0 ? (
        <section className="rounded-2xl bg-white dark:bg-zinc-900 border border-stone-200/90 dark:border-zinc-800 p-8 shadow-[0_2px_12px_rgba(0,0,0,0.025)]">
          <EmptyState
            illustration={<SmartFilterEmblem />}
            title={t('smartPlaylists.emptyTitle')}
            description={t('smartPlaylists.emptyDesc')}
            action={
              <Button
                variant="primary"
                size="sm"
                disabled={writableAccounts.length === 0}
                onClick={() => openCreateModal()}
              >
                <Plus className="size-3.5" />
                {t('smartPlaylists.createBtn')}
              </Button>
            }
          />
        </section>
      ) : (
        <div
          className={cn(
            'grid gap-4 items-start',
            isSingleFeatureLayout ? 'grid-cols-1' : 'grid-cols-1 xl:grid-cols-2',
          )}
        >
          {rules.map((rule) => {
            const busy = runningRuleId === rule.id;
            const isExpanded = expandedRuleId === rule.id;
            const cachedPreview = rulePreviewCache[rule.id];
            const isPreviewLoading = loadingRulePreviewId === rule.id;
            const matchedCount = rule.matchedCountPreview ?? rule.lastMatchedCount;
            const runtimeLabel = formatTotalRuntime(rule.totalDurationMs);
            const sampleTracks = rule.previewTracks ?? [];
            const covers = rule.previewCovers ?? [];
            const hasExplicitFilters = Boolean(
              rule.filters.onlyStarred ||
                (rule.filters.versionTypes?.length ?? 0) > 0 ||
                (rule.filters.tags?.length ?? 0) > 0 ||
                (rule.filters.languages?.length ?? 0) > 0 ||
                (rule.filters.decades?.length ?? 0) > 0 ||
                (rule.filters.artists?.length ?? 0) > 0 ||
                rule.filters.q,
            );

            const filterPills = (
              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                {!hasExplicitFilters ? (
                  <span className="px-2 py-0.5 rounded-md bg-stone-100/90 dark:bg-zinc-800 text-stone-500 dark:text-zinc-400">
                    {t('smartPlaylists.noFiltersAllLibrary')}
                  </span>
                ) : (
                  <>
                    {rule.filters.onlyStarred && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border border-amber-200/70 dark:border-amber-900/50 font-medium">
                        <Star className="size-2.5 fill-current" />
                        {t('smartPlaylists.onlyStarred')}
                      </span>
                    )}
                    {(rule.filters.versionTypes ?? []).map((vt) => (
                      <span
                        key={vt}
                        className="ts-kraft-tag px-2 py-0.5 rounded-md font-medium"
                      >
                        {t(`badges.version.${vt}` as TranslationKey)}
                      </span>
                    ))}
                    {(rule.filters.languages ?? []).map((lang) => (
                      <span
                        key={lang}
                        className="px-2 py-0.5 rounded-md bg-stone-100 dark:bg-zinc-800 text-stone-700 dark:text-zinc-300 font-medium"
                      >
                        {getLanguageLabel(lang)}
                      </span>
                    ))}
                    {(rule.filters.decades ?? []).map((dec) => (
                      <span
                        key={dec}
                        className="px-2 py-0.5 rounded-md bg-stone-100 dark:bg-zinc-800 text-stone-700 dark:text-zinc-300 font-mono"
                      >
                        {dec}
                      </span>
                    ))}
                    {(rule.filters.tags ?? []).map((tag) => (
                      <span
                        key={tag}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-stone-100 dark:bg-zinc-800 text-[#b9481d] dark:text-[#ee8358] font-medium"
                      >
                        <Tag className="size-2.5" />
                        {tag}
                      </span>
                    ))}
                    {(rule.filters.artists ?? []).map((art) => (
                      <span
                        key={art}
                        className="px-2 py-0.5 rounded-md bg-stone-100 dark:bg-zinc-800 text-stone-700 dark:text-zinc-300"
                      >
                        {art}
                      </span>
                    ))}
                    {rule.filters.q && (
                      <span className="px-2 py-0.5 rounded-md bg-stone-100 dark:bg-zinc-800 text-stone-600 dark:text-zinc-300 font-mono">
                        “{rule.filters.q}”
                      </span>
                    )}
                  </>
                )}
              </div>
            );

            const targetPatchStrip = (
              <div className="rounded-xl bg-stone-50/90 dark:bg-zinc-950/60 border border-stone-200/75 dark:border-zinc-800 px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="inline-grid place-items-center size-5.5 rounded-full bg-white dark:bg-zinc-900 border border-stone-200/90 dark:border-zinc-700 shrink-0">
                    <PlatformLogo platform={rule.targetPlatform} className="size-3.5" />
                  </span>
                  <span className="text-stone-500 dark:text-zinc-400 truncate max-w-[120px]">
                    {rule.targetAccountName}
                  </span>
                  <ArrowRight className="size-3 text-stone-300 dark:text-zinc-600 shrink-0" />
                  <span className="font-semibold text-stone-900 dark:text-zinc-100 truncate">
                    {rule.targetPlaylistName || rule.targetPlaylistId}
                  </span>
                </div>

                <div className="flex items-center gap-2 text-[11px] font-mono text-stone-400 dark:text-zinc-500 shrink-0">
                  <span className="inline-flex items-center gap-1">
                    <Clock className="size-3" />
                    {getScheduleShortLabel(rule.pollIntervalMinutes)}
                  </span>
                  {rule.lastStatus === 'SUCCESS' && (
                    <>
                      <span>·</span>
                      <span className="text-stone-600 dark:text-zinc-300">
                        +{rule.lastAddedCount} / {rule.lastMatchedCount}
                      </span>
                    </>
                  )}
                </div>
              </div>
            );

            const footerActions = (
              <div className="flex items-center justify-between gap-2 pt-0.5 flex-wrap">
                <button
                  type="button"
                  onClick={() => void handleToggleInspectRule(rule)}
                  className={cn(
                    'inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-medium border transition-[background-color,color,border-color] cursor-pointer',
                    isExpanded
                      ? 'bg-stone-900 text-white border-stone-900 dark:bg-zinc-100 dark:text-zinc-900 dark:border-zinc-100'
                      : 'bg-white dark:bg-zinc-900 text-stone-600 dark:text-zinc-300 border-stone-200/90 dark:border-zinc-800 hover:border-stone-400',
                  )}
                >
                  <ChevronDown
                    className={cn(
                      'size-3.5 transition-transform duration-200',
                      isExpanded && 'rotate-180',
                    )}
                  />
                  <span>
                    {isExpanded
                      ? t('smartPlaylists.hideTracksBtn')
                      : t('smartPlaylists.viewAllTracks', { count: matchedCount })}
                  </span>
                </button>

                <div className="flex items-center gap-1.5">
                  <Button
                    variant="secondary"
                    size="sm"
                    loading={busy}
                    onClick={() => void handleRunRule(rule.id, true)}
                    className="h-8 rounded-lg"
                  >
                    {!busy && <Eye className="size-3.5" />}
                    {t('smartPlaylists.dryRunBtn')}
                  </Button>
                  <Button
                    variant="primary"
                    size="sm"
                    loading={busy}
                    onClick={() => void handleRunRule(rule.id, false)}
                    className="h-8 rounded-lg"
                  >
                    {!busy && <Play className="size-3.5 fill-current" />}
                    {t('smartPlaylists.runNowBtn')}
                  </Button>
                  <button
                    type="button"
                    onClick={() => openEditModal(rule)}
                    aria-label={t('rules.editRule', { ruleName: rule.name })}
                    title={t('rules.editRule2')}
                    className="inline-grid place-items-center size-8 rounded-lg text-stone-400 hover:text-stone-900 hover:bg-stone-100 dark:text-zinc-500 dark:hover:text-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                  >
                    <Pencil className="size-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDelete(rule)}
                    aria-label={t('rules.deleteRule', { ruleName: rule.name })}
                    title={t('rules.deleteRule2')}
                    className="inline-grid place-items-center size-8 rounded-lg text-stone-400 hover:text-rose-600 hover:bg-rose-50 dark:text-zinc-500 dark:hover:text-rose-400 dark:hover:bg-rose-950/40 transition-colors cursor-pointer"
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                </div>
              </div>
            );

            return (
              <article
                key={rule.id}
                className={cn(
                  'group/vinyl rounded-2xl bg-white dark:bg-zinc-900 border overflow-hidden shadow-[0_2px_14px_rgba(28,25,23,0.04)] hover:shadow-[0_10px_28px_rgba(28,25,23,0.07)] transition-shadow',
                  rule.enabled
                    ? 'border-stone-200/90 dark:border-zinc-800'
                    : 'border-stone-200/70 dark:border-zinc-800/70 opacity-85',
                )}
              >
                {isSingleFeatureLayout ? (
                  /* Full-Width Feature Vinyl Crate Showcase (when 1 active crate) */
                  <div className="grid grid-cols-1 lg:grid-cols-[1.2fr_1fr]">
                    {/* Left Crate Metadata & Controls */}
                    <div className="p-5 sm:p-6 flex flex-col justify-between gap-5">
                      <div className="flex flex-col sm:flex-row items-start gap-5">
                        <SmartCrateSleeve covers={covers} size="lg" />

                        <div className="min-w-0 flex-1 w-full space-y-3">
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0 space-y-1">
                              <div className="flex items-center gap-2 flex-wrap">
                                <h3 className="text-[18px] font-bold tracking-tight text-stone-900 dark:text-zinc-100 truncate">
                                  {rule.name}
                                </h3>
                                <span className="px-2 py-0.5 rounded-md bg-stone-100 dark:bg-zinc-800 text-[10.5px] font-medium text-stone-600 dark:text-zinc-300 leading-none">
                                  {rule.syncMode === 'MIRROR'
                                    ? t('smartPlaylists.modeMirrorShort')
                                    : t('smartPlaylists.modeAppendShort')}
                                </span>
                                {rule.lastStatus === 'FAILED' && (
                                  <span className="px-1.5 py-0.5 rounded bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-300 text-[10.5px] font-medium leading-none">
                                    FAILED
                                  </span>
                                )}
                              </div>
                              <div className="flex items-center gap-2 text-xs font-mono text-stone-500 dark:text-zinc-400 tabular-nums">
                                <span className="font-semibold text-stone-800 dark:text-zinc-200">
                                  {t('smartPlaylists.tracksUnit', { count: matchedCount })}
                                </span>
                                {runtimeLabel && (
                                  <>
                                    <span className="text-stone-300 dark:text-zinc-600">·</span>
                                    <span>{runtimeLabel}</span>
                                  </>
                                )}
                              </div>
                              {rule.description && (
                                <p className="text-xs text-stone-500 dark:text-zinc-400 line-clamp-1 pt-0.5">
                                  {rule.description}
                                </p>
                              )}
                            </div>

                            <Switch
                              size="sm"
                              checked={rule.enabled}
                              onChange={() => void handleToggleEnabled(rule)}
                              ariaLabel={
                                rule.enabled
                                  ? t('rules.clickToPauseScheduled')
                                  : t('rules.clickToEnableScheduled')
                              }
                            />
                          </div>

                          {filterPills}
                        </div>
                      </div>

                      <div className="space-y-3">
                        {targetPatchStrip}
                        {footerActions}
                      </div>
                    </div>

                    {/* Right Recessed Live Liner-Notes Track Preview */}
                    <div className="border-t lg:border-t-0 lg:border-l border-stone-100 dark:border-zinc-800 bg-stone-50/65 dark:bg-zinc-950/45 p-5 sm:p-6 flex flex-col justify-between gap-3">
                      <div className="flex items-center justify-between text-[11px] font-mono text-stone-400 dark:text-zinc-500">
                        <span className="uppercase tracking-wider">
                          {t('smartPlaylists.cratePreviewHeader')}
                        </span>
                        <span className="tabular-nums">
                          {Math.min(sampleTracks.length, 4)} / {matchedCount}
                        </span>
                      </div>

                      {sampleTracks.length === 0 ? (
                        <div className="flex-1 grid place-items-center py-8 text-xs text-stone-400 dark:text-zinc-500">
                          {t('smartPlaylists.previewEmpty')}
                        </div>
                      ) : (
                        <div className="rounded-xl bg-white dark:bg-zinc-900 border border-stone-200/80 dark:border-zinc-800 overflow-hidden">
                          {sampleTracks.slice(0, 4).map((tr, idx) => (
                            <div
                              key={`${tr.title}-${idx}`}
                              className="px-3.5 py-2.5 flex items-center gap-3 border-b border-stone-100 dark:border-zinc-800/80 last:border-b-0"
                            >
                              <span className="text-[10.5px] font-mono text-stone-400 dark:text-zinc-500 w-4 text-right tabular-nums shrink-0">
                                {String(idx + 1).padStart(2, '0')}
                              </span>
                              <span className="size-8 rounded-md overflow-hidden bg-stone-100 dark:bg-zinc-800 ring-1 ring-black/5 shrink-0 grid place-items-center">
                                {tr.coverUrl ? (
                                  <img
                                    src={tr.coverUrl}
                                    alt=""
                                    loading="lazy"
                                    referrerPolicy="no-referrer"
                                    className="size-full object-cover" decoding="async"
                                  />
                                ) : (
                                  <Disc3 className="size-3.5 text-stone-400" />
                                )}
                              </span>
                              <div className="min-w-0 flex-1">
                                <div className="text-xs font-medium text-stone-900 dark:text-zinc-100 truncate">
                                  {tr.title}
                                </div>
                                <div className="text-[11px] text-stone-400 dark:text-zinc-500 truncate">
                                  {tr.artist}
                                  {tr.album ? ` · ${tr.album}` : ''}
                                </div>
                              </div>
                              {tr.durationMs ? (
                                <span className="text-[10.5px] font-mono text-stone-400 dark:text-zinc-500 tabular-nums shrink-0">
                                  {formatDuration(tr.durationMs)}
                                </span>
                              ) : null}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                ) : (
                  /* Balanced 2-Column Tactile Vinyl Crate Card (2+ active crates) */
                  <div className="p-5 space-y-4">
                    <div className="flex items-start gap-4">
                      <SmartCrateSleeve covers={covers} size="md" />

                      <div className="min-w-0 flex-1 space-y-2.5">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 space-y-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <h3 className="text-[15.5px] font-bold text-stone-900 dark:text-zinc-100 truncate">
                                {rule.name}
                              </h3>
                              <span className="px-1.5 py-0.5 rounded bg-stone-100 dark:bg-zinc-800 text-[10.5px] font-medium text-stone-600 dark:text-zinc-300 leading-none">
                                {rule.syncMode === 'MIRROR'
                                  ? t('smartPlaylists.modeMirrorShort')
                                  : t('smartPlaylists.modeAppendShort')}
                              </span>
                              {rule.lastStatus === 'FAILED' && (
                                <span className="px-1.5 py-0.5 rounded bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-300 text-[10.5px] font-medium leading-none">
                                  FAILED
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-1.5 text-[11.5px] font-mono text-stone-500 dark:text-zinc-400 tabular-nums">
                              <span className="font-semibold text-stone-800 dark:text-zinc-200">
                                {t('smartPlaylists.tracksUnit', { count: matchedCount })}
                              </span>
                              {runtimeLabel && (
                                <>
                                  <span className="text-stone-300 dark:text-zinc-600">·</span>
                                  <span>{runtimeLabel}</span>
                                </>
                              )}
                            </div>
                          </div>

                          <Switch
                            size="sm"
                            checked={rule.enabled}
                            onChange={() => void handleToggleEnabled(rule)}
                            ariaLabel={
                              rule.enabled
                                ? t('rules.clickToPauseScheduled')
                                : t('rules.clickToEnableScheduled')
                            }
                          />
                        </div>

                        {filterPills}
                      </div>
                    </div>

                    {/* Inline 3-Track Sample Strip (immediately visible) */}
                    {sampleTracks.length > 0 && !isExpanded && (
                      <div className="rounded-xl bg-stone-50/75 dark:bg-zinc-950/45 border border-stone-200/70 dark:border-zinc-800/80 overflow-hidden">
                        {sampleTracks.slice(0, 3).map((tr, idx) => (
                          <div
                            key={`${tr.title}-${idx}`}
                            className="px-3 py-2 flex items-center gap-2.5 border-b border-stone-100 dark:border-zinc-800/70 last:border-b-0"
                          >
                            <span className="text-[10px] font-mono text-stone-400 dark:text-zinc-500 w-4 text-right tabular-nums shrink-0">
                              {String(idx + 1).padStart(2, '0')}
                            </span>
                            <span className="size-6 rounded overflow-hidden bg-stone-100 dark:bg-zinc-800 shrink-0 grid place-items-center">
                              {tr.coverUrl ? (
                                <img
                                  src={tr.coverUrl}
                                  alt=""
                                  loading="lazy"
                                  referrerPolicy="no-referrer"
                                  className="size-full object-cover" decoding="async"
                                />
                              ) : (
                                <Disc3 className="size-3 text-stone-400" />
                              )}
                            </span>
                            <span className="text-xs font-medium text-stone-800 dark:text-zinc-200 truncate">
                              {tr.title}
                            </span>
                            <span className="text-[11px] text-stone-400 dark:text-zinc-500 truncate flex-1">
                              {tr.artist}
                            </span>
                            {tr.durationMs ? (
                              <span className="text-[10.5px] font-mono text-stone-400 dark:text-zinc-500 tabular-nums shrink-0">
                                {formatDuration(tr.durationMs)}
                              </span>
                            ) : null}
                          </div>
                        ))}
                      </div>
                    )}

                    {targetPatchStrip}
                    {footerActions}
                  </div>
                )}

                {/* Smooth Inline Full Tracklist Drawer */}
                <div data-open={isExpanded ? 'true' : 'false'} className="ts-album-unfold">
                  <div className="ts-album-unfold-inner">
                    <div className="border-t border-stone-100 dark:border-zinc-800 bg-stone-50/75 dark:bg-zinc-950/45 px-5 py-3.5">
                      {isPreviewLoading && !cachedPreview ? (
                        <div className="py-6 flex items-center justify-center gap-2 text-xs text-stone-400 dark:text-zinc-500">
                          <Loader2 className="size-4 animate-spin" />
                          <span>{t('common.loading')}</span>
                        </div>
                      ) : !cachedPreview || cachedPreview.tracks.length === 0 ? (
                        <p className="py-4 text-center text-xs text-stone-400 dark:text-zinc-500">
                          {t('smartPlaylists.previewEmpty')}
                        </p>
                      ) : (
                        <div className="space-y-2.5">
                          <div className="flex items-center justify-between text-[11px] font-mono text-stone-400 dark:text-zinc-500">
                            <span>
                              {t('smartPlaylists.previewSummary', {
                                total: cachedPreview.totalMatched,
                                capped: cachedPreview.cappedCount,
                              })}
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                setRulePreviewCache((prev) => {
                                  const next = { ...prev };
                                  delete next[rule.id];
                                  return next;
                                });
                                void (async () => {
                                  setLoadingRulePreviewId(rule.id);
                                  try {
                                    const res = await api.previewSmartPlaylist(
                                      rule.filters,
                                      Math.min(rule.filters.maxTracks ?? 100, 40),
                                    );
                                    setRulePreviewCache((prev) => ({ ...prev, [rule.id]: res }));
                                  } finally {
                                    setLoadingRulePreviewId(null);
                                  }
                                })();
                              }}
                              className="inline-flex items-center gap-1 hover:text-stone-900 dark:hover:text-zinc-200 cursor-pointer"
                            >
                              <RefreshCw className="size-3" />
                              {t('common.refresh')}
                            </button>
                          </div>

                          <div className="rounded-xl bg-white dark:bg-zinc-900 border border-stone-200/80 dark:border-zinc-800">
                            {cachedPreview.tracks.slice(0, 20).map((tr, idx) => (
                              <div
                                key={tr.cacheKey}
                                className="px-3 py-2 flex items-center gap-2.5 border-b border-stone-100 dark:border-zinc-800/80 last:border-b-0"
                              >
                                <span className="text-[10.5px] font-mono text-stone-400 dark:text-zinc-500 w-5 text-right tabular-nums shrink-0">
                                  {String(idx + 1).padStart(2, '0')}
                                </span>
                                <span className="size-7 rounded-md overflow-hidden bg-stone-100 dark:bg-zinc-800 shrink-0 grid place-items-center">
                                  {tr.coverUrl ? (
                                    <img
                                      src={tr.coverUrl}
                                      alt=""
                                      loading="lazy"
                                      referrerPolicy="no-referrer"
                                      className="size-full object-cover" decoding="async"
                                    />
                                  ) : (
                                    <Disc3 className="size-3.5 text-stone-400" />
                                  )}
                                </span>
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-1.5 min-w-0">
                                    <span className="text-xs font-medium text-stone-900 dark:text-zinc-100 truncate">
                                      {tr.title}
                                    </span>
                                    {tr.versionType &&
                                      tr.versionType !== 'UNKNOWN' &&
                                      tr.versionType !== 'STUDIO' && (
                                        <span className="ts-kraft-tag px-1.5 py-0.5 rounded text-[9.5px] font-medium leading-none shrink-0">
                                          {t(`badges.version.${tr.versionType}` as TranslationKey)}
                                        </span>
                                      )}
                                  </div>
                                  <div className="text-[11px] text-stone-400 dark:text-zinc-500 truncate">
                                    {tr.artists.join(' / ')}
                                    {tr.album ? ` · ${tr.album}` : ''}
                                  </div>
                                </div>
                                <span className="text-[10.5px] font-mono text-stone-400 dark:text-zinc-500 tabular-nums shrink-0">
                                  {formatDuration(tr.durationMs)}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Quick Recipe Starters Shelf (placed cleanly below active crates) */}
      {recipeShelfSection}

      {/* 2-Column Live Recipe Builder Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingRuleId ? t('smartPlaylists.editTitle') : t('smartPlaylists.createTitle')}
        size="xl"
      >
        <form onSubmit={handleSave} className="space-y-5">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* LEFT 7 COLS: Recipe Criteria & Output Settings */}
            <div className="lg:col-span-7 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <FormField label={t('smartPlaylists.nameLabel')}>
                  <Input
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder={t('smartPlaylists.namePlaceholder')}
                    required
                  />
                </FormField>
                <FormField label={t('smartPlaylists.descLabel')}>
                  <Input
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder={t('smartPlaylists.descPlaceholder')}
                  />
                </FormField>
              </div>

              {/* Filter Criteria Workbench */}
              <div className="rounded-xl border border-stone-200/90 dark:border-zinc-800 p-4 space-y-4 bg-stone-50/60 dark:bg-zinc-950/40">
                <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.06em] text-stone-500 dark:text-zinc-400">
                  <Filter className="size-3.5 text-[#c84d20] dark:text-[#ee8358]" />
                  {t('smartPlaylists.filterSection')}
                </div>

                {/* Version Types */}
                <div className="space-y-1.5">
                  <div className="text-xs font-medium text-stone-600 dark:text-zinc-400">
                    {t('smartPlaylists.versionTypes')}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {VERSION_OPTIONS.map((vt) => {
                      const active = (filters.versionTypes ?? []).includes(vt);
                      return (
                        <button
                          key={vt}
                          type="button"
                          onClick={() =>
                            setFilters((prev) => ({
                              ...prev,
                              versionTypes: toggleArrayItem(prev.versionTypes, vt),
                            }))
                          }
                          className={cn(
                            'h-7 px-2.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer',
                            active
                              ? 'bg-stone-900 text-white border-stone-900 dark:bg-zinc-100 dark:text-zinc-900 dark:border-zinc-100'
                              : 'bg-white dark:bg-zinc-900 text-stone-600 dark:text-zinc-300 border-stone-200 dark:border-zinc-700 hover:border-stone-400',
                          )}
                        >
                          {t(`badges.version.${vt}` as TranslationKey)}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Languages & Decades */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div className="space-y-1.5">
                    <div className="text-xs font-medium text-stone-600 dark:text-zinc-400">
                      {t('smartPlaylists.languages')}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {LANGUAGE_OPTIONS.map((opt) => {
                        const active = (filters.languages ?? []).includes(opt.value);
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            onClick={() =>
                              setFilters((prev) => ({
                                ...prev,
                                languages: toggleArrayItem(prev.languages, opt.value),
                              }))
                            }
                            className={cn(
                              'h-7 px-2.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer',
                              active
                                ? 'bg-stone-900 text-white border-stone-900 dark:bg-zinc-100 dark:text-zinc-900 dark:border-zinc-100'
                                : 'bg-white dark:bg-zinc-900 text-stone-600 dark:text-zinc-300 border-stone-200 dark:border-zinc-700 hover:border-stone-400',
                            )}
                          >
                            {t(opt.key)}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <div className="text-xs font-medium text-stone-600 dark:text-zinc-400">
                      {t('smartPlaylists.decades')}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {DECADE_OPTIONS.map((dec) => {
                        const active = (filters.decades ?? []).includes(dec);
                        return (
                          <button
                            key={dec}
                            type="button"
                            onClick={() =>
                              setFilters((prev) => ({
                                ...prev,
                                decades: toggleArrayItem(prev.decades, dec),
                              }))
                            }
                            className={cn(
                              'h-7 px-2.5 rounded-lg text-xs font-medium font-mono border transition-colors cursor-pointer',
                              active
                                ? 'bg-stone-900 text-white border-stone-900 dark:bg-zinc-100 dark:text-zinc-900 dark:border-zinc-100'
                                : 'bg-white dark:bg-zinc-900 text-stone-600 dark:text-zinc-300 border-stone-200 dark:border-zinc-700 hover:border-stone-400',
                            )}
                          >
                            {dec}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* Duration & Source Platforms */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div className="space-y-1.5">
                    <div className="text-xs font-medium text-stone-600 dark:text-zinc-400">
                      {t('smartPlaylists.durationBuckets')}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {DURATION_OPTIONS.map((opt) => {
                        const active = (filters.durationBuckets ?? []).includes(opt.value);
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            onClick={() =>
                              setFilters((prev) => ({
                                ...prev,
                                durationBuckets: toggleArrayItem(prev.durationBuckets, opt.value),
                              }))
                            }
                            className={cn(
                              'h-7 px-2.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer',
                              active
                                ? 'bg-stone-900 text-white border-stone-900 dark:bg-zinc-100 dark:text-zinc-900 dark:border-zinc-100'
                                : 'bg-white dark:bg-zinc-900 text-stone-600 dark:text-zinc-300 border-stone-200 dark:border-zinc-700 hover:border-stone-400',
                            )}
                          >
                            {t(opt.key)}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {availablePlatforms.length > 0 && (
                    <div className="space-y-1.5">
                      <div className="text-xs font-medium text-stone-600 dark:text-zinc-400">
                        {t('smartPlaylists.platforms')}
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {availablePlatforms.map((p) => {
                          const active = (filters.platforms ?? []).includes(p);
                          return (
                            <button
                              key={p}
                              type="button"
                              onClick={() =>
                                setFilters((prev) => ({
                                  ...prev,
                                  platforms: toggleArrayItem(prev.platforms, p),
                                }))
                              }
                              className={cn(
                                'inline-flex items-center gap-1.5 h-7 px-2 rounded-lg text-[11.5px] font-medium border transition-colors cursor-pointer',
                                active
                                  ? 'bg-stone-900 text-white border-stone-900 dark:bg-zinc-100 dark:text-zinc-900 dark:border-zinc-100'
                                  : 'bg-white dark:bg-zinc-900 text-stone-600 dark:text-zinc-300 border-stone-200 dark:border-zinc-700 hover:border-stone-400',
                              )}
                            >
                              <PlatformLogo platform={p} className="size-3.5" />
                              {getPlatformLabel(p, isEn)}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>

                {/* Custom Tags */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-stone-600 dark:text-zinc-400">
                      {t('smartPlaylists.tags')}
                    </span>
                    {(filters.tags?.length ?? 0) > 1 && (
                      <div className="flex items-center gap-1.5 text-[11px]">
                        <button
                          type="button"
                          onClick={() => setFilters((p) => ({ ...p, tagMatchMode: 'any' }))}
                          className={cn(
                            'px-2 py-0.5 rounded-md font-medium cursor-pointer transition-colors',
                            (filters.tagMatchMode ?? 'any') === 'any'
                              ? 'bg-stone-900 text-white dark:bg-zinc-100 dark:text-zinc-900'
                              : 'text-stone-500 dark:text-zinc-400 hover:text-stone-900',
                          )}
                        >
                          {t('smartPlaylists.tagMatchAny')}
                        </button>
                        <button
                          type="button"
                          onClick={() => setFilters((p) => ({ ...p, tagMatchMode: 'all' }))}
                          className={cn(
                            'px-2 py-0.5 rounded-md font-medium cursor-pointer transition-colors',
                            filters.tagMatchMode === 'all'
                              ? 'bg-stone-900 text-white dark:bg-zinc-100 dark:text-zinc-900'
                              : 'text-stone-500 dark:text-zinc-400 hover:text-stone-900',
                          )}
                        >
                          {t('smartPlaylists.tagMatchAll')}
                        </button>
                      </div>
                    )}
                  </div>
                  <div className="flex gap-2">
                    <Input
                      value={tagDraft}
                      onChange={(e) => setTagDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddTag(tagDraft);
                        }
                      }}
                      placeholder={t('smartPlaylists.tagsPlaceholder')}
                    />
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() => handleAddTag(tagDraft)}
                    >
                      <Plus className="size-3.5" />
                    </Button>
                  </div>
                  {(filters.tags?.length ?? 0) > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {(filters.tags ?? []).map((tag) => (
                        <span
                          key={tag}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-xs bg-stone-200/80 text-stone-900 dark:bg-zinc-800 dark:text-zinc-100"
                        >
                          {tag}
                          <button
                            type="button"
                            onClick={() =>
                              setFilters((p) => ({
                                ...p,
                                tags: (p.tags ?? []).filter((x) => x !== tag),
                              }))
                            }
                            className="hover:text-rose-500 cursor-pointer"
                          >
                            <X className="size-3" />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                  {(libraryFilters?.tags?.length ?? 0) > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {(libraryFilters?.tags ?? []).slice(0, 12).map((tItem) => (
                        <button
                          key={tItem.tag}
                          type="button"
                          onClick={() => handleAddTag(tItem.tag)}
                          className="px-2 py-0.5 rounded-md text-[11px] bg-white dark:bg-zinc-900 border border-stone-200 dark:border-zinc-700 text-stone-600 dark:text-zinc-300 hover:border-stone-400 cursor-pointer"
                        >
                          +{tItem.tag} ({tItem.count})
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* Artists, Keyword, Sort, Max Cap */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <FormField label={t('smartPlaylists.artists')}>
                    <Input
                      value={artistsDraft}
                      onChange={(e) => setArtistsDraft(e.target.value)}
                      placeholder={t('smartPlaylists.artistsPlaceholder')}
                    />
                  </FormField>
                  <FormField label={t('smartPlaylists.keyword')}>
                    <Input
                      value={filters.q ?? ''}
                      onChange={(e) =>
                        setFilters((p) => ({ ...p, q: e.target.value || undefined }))
                      }
                      placeholder={t('smartPlaylists.keywordPlaceholder')}
                    />
                  </FormField>
                  <FormField label={t('smartPlaylists.sortOrder')}>
                    <Select
                      value={filters.sort ?? 'recent'}
                      options={sortOptions}
                      onChange={(e) =>
                        setFilters((p) => ({ ...p, sort: e.target.value as SmartPlaylistSort }))
                      }
                    />
                  </FormField>
                  <FormField label={t('smartPlaylists.maxTracks')}>
                    <div className="space-y-1.5">
                      <Input
                        type="number"
                        min={1}
                        max={500}
                        value={filters.maxTracks ?? 100}
                        onChange={(e) =>
                          setFilters((p) => ({
                            ...p,
                            maxTracks: Math.max(1, Math.min(500, Number(e.target.value) || 100)),
                          }))
                        }
                      />
                      <div className="flex items-center gap-1">
                        {MAX_TRACK_PRESETS.map((cap) => (
                          <button
                            key={cap}
                            type="button"
                            onClick={() => setFilters((p) => ({ ...p, maxTracks: cap }))}
                            className={cn(
                              'h-5.5 px-2 rounded text-[10.5px] font-mono tabular-nums transition-colors cursor-pointer',
                              (filters.maxTracks ?? 100) === cap
                                ? 'bg-stone-900 text-white dark:bg-zinc-100 dark:text-zinc-900'
                                : 'bg-stone-200/70 dark:bg-zinc-800 text-stone-600 dark:text-zinc-400 hover:bg-stone-300/70',
                            )}
                          >
                            {cap}
                          </button>
                        ))}
                      </div>
                    </div>
                  </FormField>
                </div>

                {/* Hardware Switches */}
                <div className="flex flex-wrap items-center gap-5 pt-1">
                  <Switch
                    size="sm"
                    labelPosition="right"
                    label={t('smartPlaylists.onlyStarred')}
                    checked={Boolean(filters.onlyStarred)}
                    onChange={(v) => setFilters((p) => ({ ...p, onlyStarred: v }))}
                  />
                  <Switch
                    size="sm"
                    labelPosition="right"
                    label={t('smartPlaylists.excludeDead')}
                    checked={filters.excludeDead !== false}
                    onChange={(v) => setFilters((p) => ({ ...p, excludeDead: v }))}
                  />
                </div>
              </div>

              {/* Target Output Settings */}
              <div className="rounded-xl border border-stone-200/90 dark:border-zinc-800 p-4 space-y-3.5 bg-white dark:bg-zinc-900">
                <div className="text-xs font-semibold uppercase tracking-[0.06em] text-stone-500 dark:text-zinc-400">
                  {t('smartPlaylists.targetSection')}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <FormField label={t('smartPlaylists.targetAccount')}>
                    <Select
                      value={targetAccountId}
                      options={accountSelectOptions}
                      onChange={(e) => {
                        setTargetAccountId(e.target.value);
                        if (!editingRuleId) setTargetPlaylistId(CREATE_NEW_PLAYLIST_VALUE);
                      }}
                    />
                  </FormField>

                  <FormField label={t('smartPlaylists.targetPlaylist')}>
                    <Select
                      value={targetPlaylistId}
                      options={playlistSelectOptions}
                      disabled={loadingPlaylists}
                      onChange={(e) => setTargetPlaylistId(e.target.value)}
                    />
                  </FormField>

                  {!editingRuleId && targetPlaylistId === CREATE_NEW_PLAYLIST_VALUE && (
                    <FormField label={t('smartPlaylists.newPlaylistName')}>
                      <Input
                        value={newPlaylistName}
                        onChange={(e) => setNewPlaylistName(e.target.value)}
                        placeholder={name || t('smartPlaylists.namePlaceholder')}
                        required
                      />
                    </FormField>
                  )}

                  <FormField label={t('smartPlaylists.syncMode')}>
                    <Select
                      value={syncMode}
                      options={syncModeOptions}
                      onChange={(e) => setSyncMode(e.target.value as 'APPEND_ONLY' | 'MIRROR')}
                    />
                  </FormField>

                  <FormField label={t('smartPlaylists.scheduleLabel')}>
                    <Select
                      value={String(pollIntervalMinutes)}
                      options={scheduleOptions}
                      onChange={(e) => setPollIntervalMinutes(Number(e.target.value) || 0)}
                    />
                  </FormField>
                </div>

                {selectedTargetAccount && isVideoPlatform(selectedTargetAccount.platform) && (
                  <VideoMatchOptionsPanel
                    targetPlatform={selectedTargetAccount.platform}
                    value={videoOptions}
                    onChange={setVideoOptions}
                    targetAccountId={selectedTargetAccount.id}
                  />
                )}
              </div>
            </div>

            {/* RIGHT 5 COLS: Sticky Real-Time Match Preview Column */}
            <aside className="lg:col-span-5 lg:sticky lg:top-0 rounded-2xl border border-stone-200/90 dark:border-zinc-800 bg-stone-50/85 dark:bg-zinc-950/65 overflow-hidden">
              <div className="px-4 py-3.5 border-b border-stone-200/75 dark:border-zinc-800 flex items-center justify-between gap-2 bg-white/80 dark:bg-zinc-900/80">
                <div className="space-y-0.5 min-w-0">
                  <div className="text-xs font-semibold text-stone-900 dark:text-zinc-100">
                    {t('smartPlaylists.livePreviewTitle')}
                  </div>
                  <div className="text-[11px] font-mono text-stone-500 dark:text-zinc-400">
                    {preview
                      ? t('smartPlaylists.previewSummary', {
                          total: preview.totalMatched,
                          capped: preview.cappedCount,
                        })
                      : t('common.loading')}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={previewLoading}
                  onClick={() => void runLivePreview(filters, artistsDraft)}
                  title={t('smartPlaylists.previewBtn')}
                  className="inline-grid place-items-center size-7 rounded-lg border border-stone-200/90 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-stone-500 hover:text-stone-900 dark:hover:text-zinc-100 cursor-pointer shrink-0"
                >
                  <RefreshCw className={cn('size-3.5', previewLoading && 'animate-spin')} />
                </button>
              </div>

              <div className="p-3">
                {previewLoading && !preview ? (
                  <div className="py-16 flex flex-col items-center justify-center gap-2 text-xs text-stone-400 dark:text-zinc-500">
                    <Loader2 className="size-5 animate-spin" />
                    <span>{t('common.loading')}</span>
                  </div>
                ) : !preview || preview.tracks.length === 0 ? (
                  <div className="py-14 px-4 text-center text-xs text-stone-400 dark:text-zinc-500 leading-relaxed">
                    {t('smartPlaylists.previewEmpty')}
                  </div>
                ) : (
                  <div
                    className={cn(
                      'rounded-xl bg-white dark:bg-zinc-900 border border-stone-200/80 dark:border-zinc-800 max-h-[520px] overflow-y-auto ts-scrollbar-none transition-opacity',
                      previewLoading && 'opacity-60',
                    )}
                  >
                    {preview.tracks.slice(0, 24).map((tr, idx) => (
                      <div
                        key={tr.cacheKey}
                        className="px-3 py-2 flex items-center gap-2.5 border-b border-stone-100 dark:border-zinc-800/80 last:border-b-0"
                      >
                        <span className="text-[10px] font-mono text-stone-400 dark:text-zinc-500 w-5 text-right tabular-nums shrink-0">
                          {String(idx + 1).padStart(2, '0')}
                        </span>
                        <span className="size-8 rounded-md overflow-hidden bg-stone-100 dark:bg-zinc-800 shrink-0 grid place-items-center">
                          {tr.coverUrl ? (
                            <img
                              src={tr.coverUrl}
                              alt=""
                              loading="lazy"
                              referrerPolicy="no-referrer"
                              className="size-full object-cover" decoding="async"
                            />
                          ) : (
                            <Disc3 className="size-3.5 text-stone-400" />
                          )}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="text-xs font-medium text-stone-900 dark:text-zinc-100 truncate">
                              {tr.title}
                            </span>
                            {tr.versionType &&
                              tr.versionType !== 'UNKNOWN' &&
                              tr.versionType !== 'STUDIO' && (
                                <span className="ts-kraft-tag px-1 py-0.5 rounded text-[9px] font-medium leading-none shrink-0">
                                  {t(`badges.version.${tr.versionType}` as TranslationKey)}
                                </span>
                              )}
                          </div>
                          <div className="text-[11px] text-stone-400 dark:text-zinc-500 truncate">
                            {tr.artists.join(' / ')}
                          </div>
                        </div>
                        <span className="text-[10.5px] font-mono text-stone-400 dark:text-zinc-500 tabular-nums shrink-0">
                          {formatDuration(tr.durationMs)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </aside>
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-stone-100 dark:border-zinc-800">
            <Button type="button" variant="secondary" onClick={() => setModalOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" variant="primary" loading={saving}>
              <CheckCircle2 className="size-3.5" />
              {t('scrobble.saveBtn')}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Run / Dry-Run Result Modal */}
      <Modal
        open={Boolean(runModalResult)}
        onClose={() => setRunModalResult(null)}
        title={
          runModalResult?.dryRun
            ? t('smartPlaylists.dryRunModalTitle')
            : t('smartPlaylists.runModalTitle')
        }
        size="lg"
      >
        {runModalResult && (
          <div className="space-y-4">
            <AlertBanner
              tone={runModalResult.status === 'FAILED' ? 'error' : 'info'}
              title={runModalResult.ruleName}
              description={runModalResult.message}
            />
            <div className="rounded-xl border border-stone-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900 max-h-80 overflow-y-auto text-[12.5px]">
              {runModalResult.items.map((item, idx) => (
                <div
                  key={`${item.sourceCacheKey}-${idx}`}
                  className="px-3.5 py-2.5 flex items-center justify-between gap-3 border-b border-stone-100 dark:border-zinc-800/80 last:border-b-0"
                >
                  <div className="min-w-0 flex-1">
                    <div className="font-medium text-stone-900 dark:text-zinc-100 truncate">
                      {item.title}
                    </div>
                    <div className="text-[11.5px] text-stone-500 dark:text-zinc-400 truncate">
                      {item.artists.join(' / ')}
                      {item.targetTrack ? ` · ${item.targetTrack.title}` : ''}
                    </div>
                  </div>
                  <Pill
                    tone={
                      item.action === 'ADD'
                        ? 'success'
                        : item.action === 'ALREADY_EXISTS'
                          ? 'neutral'
                          : item.action === 'REMOVE'
                            ? 'warning'
                            : 'error'
                    }
                  >
                    {item.action === 'ADD'
                      ? t('smartPlaylists.actionAdd')
                      : item.action === 'ALREADY_EXISTS'
                        ? t('smartPlaylists.actionExists')
                        : item.action === 'REMOVE'
                          ? t('smartPlaylists.actionRemove')
                          : t('smartPlaylists.actionNotFound')}
                  </Pill>
                </div>
              ))}
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-stone-100 dark:border-zinc-800">
              <Button variant="secondary" onClick={() => setRunModalResult(null)}>
                {t('common.close')}
              </Button>
              {runModalResult.dryRun && (
                <Button
                  variant="primary"
                  loading={runningRuleId === runModalResult.ruleId}
                  onClick={() => void handleRunRule(runModalResult.ruleId, false)}
                >
                  <Play className="size-3.5" />
                  {t('smartPlaylists.confirmSyncNow')}
                </Button>
              )}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
