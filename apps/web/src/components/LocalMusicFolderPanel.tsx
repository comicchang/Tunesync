import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useState,
} from 'react';
import {
  ArrowUp,
  CheckCircle2,
  ChevronRight,
  Download,
  ExternalLink,
  Folder,
  FolderOpen,
  FolderPlus,
  GitCompareArrows,
  HardDrive,
  ListMusic,
  Loader2,
  Music2,
  RefreshCw,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  BrowseLocalDirectoryDto,
  LocalMusicFolderDto,
  LocalMusicFolderTracksResponseDto,
  MatchPlaylistToLocalFolderResultDto,
  ParsedTransferTrack,
  PlatformAccountDto,
  PlaylistSummary,
} from '@tunesync/shared';
import { api } from '../api';
import { useI18n } from '../lib/i18n';
import { formatDuration, getPlatformLabel } from './Badges';
import {
  AlertBanner,
  Button,
  FormField,
  Input,
  Modal,
  Pill,
  Select,
  Switch,
  cn,
  type SelectOption,
} from './ui';

export interface LocalMusicFolderPanelHandle {
  refresh: () => void;
  openAddModal: () => void;
}

interface LocalMusicFolderPanelProps {
  accounts: PlatformAccountDto[];
  onNotify: (msg: string, isError?: boolean) => void;
  onImportFolderTracks: (folderName: string, tracks: ParsedTransferTrack[]) => void;
  hideInlineActions?: boolean;
  onLoadingChange?: (loading: boolean) => void;
}

function formatSizeBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function downloadTextFile(fileName: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function RackScrew({ className }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'pointer-events-none size-[6px] rounded-full bg-gradient-to-br from-[#F4F6F8] via-[#C9CED6] to-[#989FA9] dark:from-zinc-600 dark:via-zinc-700 dark:to-zinc-900 shadow-[inset_0_1px_1px_rgba(255,255,255,0.85),0_1px_1.5px_rgba(0,0,0,0.3)] dark:shadow-[inset_0_1px_1px_rgba(0,0,0,0.75)] ring-1 ring-black/15 dark:ring-black/50',
        className,
      )}
    />
  );
}

function StudioHddIllustration({
  className,
  spinning = false,
}: {
  className?: string;
  spinning?: boolean;
}) {
  return (
    <svg viewBox="0 0 88 104" fill="none" className={className} aria-hidden="true">
      <defs>
        {/* Outer cast-aluminum housing gradient */}
        <linearGradient id="hdd-shell" x1="8" y1="4" x2="80" y2="96" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#F5F7FA" />
          <stop offset="35%" stopColor="#DFE3E9" />
          <stop offset="72%" stopColor="#C4CBD4" />
          <stop offset="100%" stopColor="#A6AEBA" />
        </linearGradient>
        {/* Inner brushed cover plate */}
        <linearGradient id="hdd-lid" x1="14" y1="10" x2="74" y2="82" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#ECEFF3" />
          <stop offset="50%" stopColor="#D5DBE3" />
          <stop offset="100%" stopColor="#BFC6D1" />
        </linearGradient>
        {/* Mirror-chrome magnetic platter */}
        <radialGradient id="hdd-disc" cx="0" cy="0" r="1" gradientUnits="userSpaceOnUse" gradientTransform="translate(44 41) rotate(45) scale(30)">
          <stop offset="0%" stopColor="#B8C0CB" />
          <stop offset="35%" stopColor="#F8FAFC" />
          <stop offset="58%" stopColor="#CBD2DC" />
          <stop offset="80%" stopColor="#EEF2F6" />
          <stop offset="100%" stopColor="#8E96A3" />
        </radialGradient>
        {/* Specular diagonal reflection across platter */}
        <linearGradient id="hdd-sheen" x1="20" y1="17" x2="68" y2="65" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.85" />
          <stop offset="32%" stopColor="#FFFFFF" stopOpacity="0.05" />
          <stop offset="52%" stopColor="#3B414B" stopOpacity="0.22" />
          <stop offset="76%" stopColor="#FFFFFF" stopOpacity="0.55" />
          <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
        </linearGradient>
        {/* Actuator arm brushed metal */}
        <linearGradient id="hdd-arm" x1="20" y1="68" x2="42" y2="42" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#525864" />
          <stop offset="45%" stopColor="#8A92A0" />
          <stop offset="100%" stopColor="#3D424C" />
        </linearGradient>
        {/* Front dark aluminum lip */}
        <linearGradient id="hdd-front-lip" x1="8" y1="84" x2="80" y2="98" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#4F5560" />
          <stop offset="45%" stopColor="#343840" />
          <stop offset="100%" stopColor="#23262C" />
        </linearGradient>
      </defs>

      {/* Soft contact shadow beneath drive */}
      <rect x="10" y="14" width="68" height="86" rx="9" fill="#0F172A" opacity="0.16" />

      {/* 3D extruded dark chassis base (gives real physical thickness) */}
      <rect x="8" y="10" width="72" height="88" rx="8.5" fill="url(#hdd-front-lip)" stroke="#2A2E36" strokeWidth="1" />

      {/* Main top cast-aluminum chassis */}
      <rect x="8" y="4" width="72" height="83" rx="8" fill="url(#hdd-shell)" stroke="#8E96A2" strokeWidth="1.2" />

      {/* Top edge specular highlight */}
      <path d="M16 5.2H72" stroke="#FFFFFF" strokeOpacity="0.9" strokeWidth="1.2" strokeLinecap="round" />

      {/* Recessed top brushed cover plate */}
      <rect x="13" y="9" width="62" height="71" rx="5.5" fill="url(#hdd-lid)" stroke="#A5ADB9" strokeWidth="0.9" />

      {/* Deep recessed platter well */}
      <circle cx="44" cy="41" r="25.5" fill="#6F7784" opacity="0.35" />
      <circle cx="44" cy="41" r="24.5" fill="url(#hdd-disc)" stroke="#8B93A0" strokeWidth="1.1" />
      <circle cx="44" cy="41" r="24" fill="url(#hdd-sheen)" className={spinning ? 'origin-[44px_41px] animate-spin' : undefined} />

      {/* Fine magnetic data tracks */}
      <circle cx="44" cy="41" r="19.5" stroke="#7E8794" strokeWidth="0.6" strokeOpacity="0.45" />
      <circle cx="44" cy="41" r="15" stroke="#FFFFFF" strokeWidth="0.6" strokeOpacity="0.55" />
      <circle cx="44" cy="41" r="11" stroke="#7E8794" strokeWidth="0.6" strokeOpacity="0.4" />

      {/* Machined center spindle clamp + 6 micro Torx bolts */}
      <circle cx="44" cy="41" r="8.2" fill="#9DA5B2" stroke="#5E6572" strokeWidth="1" />
      <circle cx="44" cy="41" r="6.4" fill="#DCE1E8" stroke="#FFFFFF" strokeWidth="0.7" />
      <circle cx="44" cy="41" r="2.7" fill="#464C57" />
      <circle cx="44" cy="36.3" r="0.85" fill="#525864" />
      <circle cx="48.1" cy="38.6" r="0.85" fill="#525864" />
      <circle cx="48.1" cy="43.4" r="0.85" fill="#525864" />
      <circle cx="44" cy="45.7" r="0.85" fill="#525864" />
      <circle cx="39.9" cy="43.4" r="0.85" fill="#525864" />
      <circle cx="39.9" cy="38.6" r="0.85" fill="#525864" />

      {/* Actuator pivot assembly & tapered read/write arm */}
      <path
        d="M22 66.5 L34.5 47.5 L38.2 49.5 L28 70.5 Z"
        fill="#1E2229"
        opacity="0.22"
        transform="translate(1.2, 1.5)"
      />
      <path
        d="M22 66.5 L34.5 47.5 L38.2 49.5 L28 70.5 Z"
        fill="url(#hdd-arm)"
        stroke="#C9CFD8"
        strokeWidth="0.7"
        strokeLinejoin="round"
      />
      {/* Read/write head tip */}
      <path d="M35.5 48.2 L40.5 42.8 L42 44 L37.3 49.4 Z" fill="#C9522B" />
      {/* Pivot bearing */}
      <circle cx="24.5" cy="67.5" r="6.2" fill="#8C94A1" stroke="#4D535E" strokeWidth="1" />
      <circle cx="24.5" cy="67.5" r="3.2" fill="#E4E8EE" stroke="#6B7280" strokeWidth="0.7" />
      <circle cx="24.5" cy="67.5" r="1.2" fill="#484E58" />

      {/* Bottom-right label strip */}
      <rect x="44" y="66" width="25" height="9" rx="2" fill="#F8FAFC" stroke="#B4BCC8" strokeWidth="0.8" />
      <rect x="47" y="69" width="12" height="1.5" rx="0.75" fill="#646C79" />
      <rect x="47" y="71.8" width="18" height="1.2" rx="0.6" fill="#A6AEBA" />

      {/* 6 chassis cover screws */}
      {(
        [
          [17.5, 13.5],
          [70.5, 13.5],
          [17.5, 45],
          [70.5, 45],
          [17.5, 75.5],
          [70.5, 75.5],
        ] as const
      ).map(([cx, cy], idx) => (
        <g key={idx}>
          <circle cx={cx} cy={cy} r="2.1" fill="#8E96A3" stroke="#5E6572" strokeWidth="0.6" />
          <path d={`M${cx - 1} ${cy}H${cx + 1}`} stroke="#EEF2F6" strokeWidth="0.7" strokeLinecap="round" />
        </g>
      ))}

      {/* Front bezel SATA & power connector slot with gold pins */}
      <rect x="16" y="89.5" width="56" height="5" rx="1.5" fill="#17191E" stroke="#4A505B" strokeWidth="0.7" />
      <rect x="20" y="91.2" width="18" height="1.8" rx="0.6" fill="#C89B3C" />
      <rect x="42" y="91.2" width="24" height="1.8" rx="0.6" fill="#C89B3C" />
    </svg>
  );
}

export const LocalMusicFolderPanel = forwardRef<
  LocalMusicFolderPanelHandle,
  LocalMusicFolderPanelProps
>(function LocalMusicFolderPanel(
  {
    accounts,
    onNotify,
    onImportFolderTracks,
    hideInlineActions = false,
    onLoadingChange,
  },
  ref,
) {
  const { t, isEn } = useI18n();
  const [folders, setFolders] = useState<LocalMusicFolderDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [scanningId, setScanningId] = useState<string | null>(null);

  // Add folder modal + native picker / server directory browser
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [folderPathInput, setFolderPathInput] = useState('');
  const [folderNameInput, setFolderNameInput] = useState('');
  const [adding, setAdding] = useState(false);
  const [pickingNativeDir, setPickingNativeDir] = useState(false);
  const [dirBrowserOpen, setDirBrowserOpen] = useState(false);
  const [dirBrowserLoading, setDirBrowserLoading] = useState(false);
  const [dirBrowserError, setDirBrowserError] = useState<string | null>(null);
  const [dirBrowserData, setDirBrowserData] = useState<BrowseLocalDirectoryDto | null>(null);
  const [dirFilter, setDirFilter] = useState('');

  // Browse tracks modal
  const [browseFolder, setBrowseFolder] = useState<LocalMusicFolderDto | null>(null);
  const [browseQuery, setBrowseQuery] = useState('');
  const [browseLosslessOnly, setBrowseLosslessOnly] = useState(false);
  const [browsePage, setBrowsePage] = useState(1);
  const [browseData, setBrowseData] = useState<LocalMusicFolderTracksResponseDto | null>(null);
  const [browseLoading, setBrowseLoading] = useState(false);

  // Match streaming playlist modal
  const [matchFolder, setMatchFolder] = useState<LocalMusicFolderDto | null>(null);
  const [sourceAccountId, setSourceAccountId] = useState('');
  const [sourcePlaylists, setSourcePlaylists] = useState<PlaylistSummary[]>([]);
  const [loadingSourcePlaylists, setLoadingSourcePlaylists] = useState(false);
  const [sourcePlaylistId, setSourcePlaylistId] = useState('');
  const [pathMode, setPathMode] = useState<'absolute' | 'relative'>('absolute');
  const [matching, setMatching] = useState(false);
  const [matchResult, setMatchResult] = useState<MatchPlaylistToLocalFolderResultDto | null>(null);

  useEffect(() => {
    onLoadingChange?.(loading);
  }, [loading, onLoadingChange]);

  const loadFolders = useCallback(async () => {
    setLoading(true);
    try {
      const list = await api.getLocalFolders();
      setFolders(list);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    void loadFolders();
  }, [loadFolders]);

  useImperativeHandle(
    ref,
    () => ({
      refresh: () => void loadFolders(),
      openAddModal: () => setAddModalOpen(true),
    }),
    [loadFolders],
  );

  useEffect(() => {
    if (!browseFolder) return;
    let cancelled = false;
    setBrowseLoading(true);
    api
      .getLocalFolderTracks(browseFolder.id, {
        q: browseQuery,
        losslessOnly: browseLosslessOnly,
        page: browsePage,
        pageSize: 50,
      })
      .then((res) => {
        if (!cancelled) setBrowseData(res);
      })
      .catch((err) => {
        if (!cancelled) onNotify(err instanceof Error ? err.message : String(err), true);
      })
      .finally(() => {
        if (!cancelled) setBrowseLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [browseFolder, browseQuery, browseLosslessOnly, browsePage, onNotify]);

  useEffect(() => {
    if (!matchFolder || !sourceAccountId) {
      setSourcePlaylists([]);
      return;
    }
    let cancelled = false;
    setLoadingSourcePlaylists(true);
    api
      .getPlaylists(sourceAccountId)
      .then((list) => {
        if (!cancelled) {
          setSourcePlaylists(list);
          setSourcePlaylistId((prev) =>
            list.some((p) => p.id === prev) ? prev : (list[0]?.id ?? ''),
          );
        }
      })
      .catch(() => {
        if (!cancelled) setSourcePlaylists([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingSourcePlaylists(false);
      });
    return () => {
      cancelled = true;
    };
  }, [matchFolder, sourceAccountId]);

  const loadDirectoryBrowser = useCallback(
    async (targetPath?: string, syncInput = false) => {
      setDirBrowserLoading(true);
      setDirBrowserError(null);
      try {
        const data = await api.browseLocalDirectory(targetPath);
        setDirBrowserData(data);
        setDirFilter('');
        if (syncInput) {
          setFolderPathInput(data.currentPath);
        }
        return data;
      } catch (err) {
        setDirBrowserError(err instanceof Error ? err.message : String(err));
        return null;
      } finally {
        setDirBrowserLoading(false);
      }
    },
    [],
  );

  useEffect(() => {
    if (!addModalOpen) {
      setDirBrowserOpen(false);
      setDirBrowserError(null);
      setDirFilter('');
      return;
    }
    let cancelled = false;
    void api
      .browseLocalDirectory(folderPathInput.trim() || undefined)
      .then((data) => {
        if (cancelled) return;
        setDirBrowserData(data);
        if (!data.nativePickerSupported) {
          setDirBrowserOpen(true);
        }
      })
      .catch(() => {
        // user can still type or retry
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [addModalOpen]);

  const handlePickNativeDirectory = async () => {
    setPickingNativeDir(true);
    try {
      const res = await api.pickLocalDirectory(folderPathInput.trim() || dirBrowserData?.currentPath);
      if (!res.supported) {
        setDirBrowserOpen(true);
        if (!dirBrowserData) {
          void loadDirectoryBrowser(folderPathInput.trim() || undefined, false);
        }
        onNotify(t('localFolders.nativePickerFallbackHint'));
        return;
      }
      if (!res.cancelled && res.path) {
        setFolderPathInput(res.path);
        if (dirBrowserOpen) {
          void loadDirectoryBrowser(res.path, false);
        }
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setPickingNativeDir(false);
    }
  };

  const handleToggleDirBrowser = () => {
    if (dirBrowserOpen) {
      setDirBrowserOpen(false);
      return;
    }
    setDirBrowserOpen(true);
    void loadDirectoryBrowser(folderPathInput.trim() || dirBrowserData?.currentPath, false);
  };

  const filteredDirEntries = useMemo(() => {
    if (!dirBrowserData) return [];
    const q = dirFilter.trim().toLowerCase();
    if (!q) return dirBrowserData.entries;
    return dirBrowserData.entries.filter((entry) => entry.name.toLowerCase().includes(q));
  }, [dirBrowserData, dirFilter]);

  const handleAddFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!folderPathInput.trim()) return;
    setAdding(true);
    try {
      const res = await api.addLocalFolder({
        folderPath: folderPathInput.trim(),
        name: folderNameInput.trim() || undefined,
        scanImmediately: true,
      });
      await loadFolders();
      setAddModalOpen(false);
      setFolderPathInput('');
      setFolderNameInput('');
      onNotify(
        t('localFolders.addedMsg', {
          name: res.folder.name,
          tracks: res.folder.trackCount,
          lossless: res.folder.losslessCount,
        }),
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setAdding(false);
    }
  };

  const handleScan = async (folder: LocalMusicFolderDto) => {
    setScanningId(folder.id);
    try {
      const res = await api.scanLocalFolder(folder.id);
      await loadFolders();
      onNotify(
        t('localFolders.scannedMsg', {
          total: res.folder.trackCount,
          updated: res.addedOrUpdated,
          skipped: res.skippedUnchanged,
          ms: res.durationMs,
        }),
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setScanningId(null);
    }
  };

  const handleDelete = async (folder: LocalMusicFolderDto) => {
    if (!confirm(t('localFolders.removeConfirm', { name: folder.name }))) return;
    try {
      await api.deleteLocalFolder(folder.id);
      await loadFolders();
      onNotify(t('localFolders.removedMsg', { name: folder.name }));
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    }
  };

  const handleImportToStreaming = async (folder: LocalMusicFolderDto) => {
    try {
      const res = await api.getLocalFolderTransferTracks(folder.id);
      if (res.tracks.length === 0) {
        onNotify(t('localFolders.emptyDesc'), true);
        return;
      }
      onImportFolderTracks(res.folderName, res.tracks);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    }
  };

  const openMatchModal = (folder: LocalMusicFolderDto) => {
    setMatchFolder(folder);
    setSourceAccountId(accounts[0]?.id ?? '');
    setSourcePlaylistId('');
    setMatchResult(null);
  };

  const handleRunMatch = async () => {
    if (!matchFolder || !sourceAccountId || !sourcePlaylistId) return;
    const chosen = sourcePlaylists.find((p) => p.id === sourcePlaylistId);
    setMatching(true);
    try {
      const res = await api.matchPlaylistToLocalFolder(matchFolder.id, {
        accountId: sourceAccountId,
        playlistId: sourcePlaylistId,
        playlistName: chosen?.name,
        pathMode,
      });
      setMatchResult(res);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setMatching(false);
    }
  };

  const accountOptions: SelectOption[] = useMemo(
    () =>
      accounts.map((a) => ({
        value: a.id,
        label: `${a.displayName} (${getPlatformLabel(a.platform, isEn)})`,
      })),
    [accounts, isEn],
  );

  const playlistOptions: SelectOption[] = useMemo(
    () =>
      sourcePlaylists.map((p) => ({
        value: p.id,
        label: p.trackCount !== undefined ? `${p.name} (${p.trackCount})` : p.name,
      })),
    [sourcePlaylists],
  );

  const pathModeOptions: SelectOption[] = [
    { value: 'absolute', label: t('localFolders.pathAbsolute') },
    { value: 'relative', label: t('localFolders.pathRelative') },
  ];

  const totalTracks = useMemo(
    () => folders.reduce((sum, f) => sum + (f.trackCount ?? 0), 0),
    [folders],
  );
  const totalBytes = useMemo(
    () => folders.reduce((sum, f) => sum + (f.totalSizeBytes ?? 0), 0),
    [folders],
  );

  return (
    <div className="space-y-4 animate-ts-page">
      {/* Compact Header Strip (only shown when mounted standalone) */}
      {!hideInlineActions && (
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-baseline gap-2.5 flex-wrap">
            <h2 className="text-[16px] font-semibold tracking-tight text-stone-900 dark:text-zinc-100">
              {t('localFolders.title')}
            </h2>
            {folders.length > 0 && (
              <span className="text-[12px] font-mono text-stone-500 dark:text-zinc-400 tabular-nums">
                {t('localFolders.rackSummary', {
                  bays: folders.length,
                  tracks: totalTracks.toLocaleString(),
                  size: formatSizeBytes(totalBytes),
                })}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void loadFolders()}
              loading={loading}
            >
              {!loading && <RefreshCw className="size-3.5" />}
              {t('common.refresh')}
            </Button>
            <Button variant="primary" size="sm" onClick={() => setAddModalOpen(true)}>
              <FolderPlus className="size-3.5" />
              {t('localFolders.addBtn')}
            </Button>
          </div>
        </div>
      )}

      {/* =====================================================================
          Scheme 4A · Standalone Studio Anodized 1U Storage Bay Blades
          ===================================================================== */}
      {loading && folders.length === 0 ? (
        <div className="ts-steel-cabinet rounded-2xl border border-[#C3C7CE] dark:border-zinc-700/80 p-8 flex items-center justify-center gap-2 text-xs text-stone-500 dark:text-zinc-400">
          <Loader2 className="size-4 animate-spin" />
          <span>{t('common.loading')}</span>
        </div>
      ) : folders.length === 0 ? (
        <div className="relative rounded-2xl p-[6px] ts-steel-cabinet border border-[#C5C9D0] dark:border-zinc-700/80 shadow-[0_6px_20px_-8px_rgba(15,23,42,0.16),inset_0_1px_0_rgba(255,255,255,0.9)]">
          <div className="relative rounded-[11px] border border-[#D4D8DF] dark:border-zinc-700/80 bg-[#F3F4F6]/85 dark:bg-zinc-900/75 px-6 py-10 flex flex-col items-center text-center gap-3.5">
            <RackScrew className="absolute top-2.5 left-2.5" />
            <RackScrew className="absolute top-2.5 right-2.5" />
            <RackScrew className="absolute bottom-2.5 left-2.5" />
            <RackScrew className="absolute bottom-2.5 right-2.5" />

            <StudioHddIllustration className="w-[68px] h-[80px] opacity-85" />
            <div className="inline-flex items-center gap-2 px-2.5 py-0.5 rounded-md bg-[#E4E6EA] dark:bg-zinc-800 border border-[#C8CCD4] dark:border-zinc-700 text-stone-600 dark:text-zinc-300 font-mono text-[10.5px] tracking-[0.14em]">
              <span className="size-1.5 rounded-full bg-stone-400" />
              <span>BAY 01 · EMPTY</span>
            </div>
            <div className="space-y-1 max-w-md">
              <p className="text-[14.5px] font-semibold text-stone-800 dark:text-zinc-100">
                {t('localFolders.emptyTitle')}
              </p>
              <p className="text-[12.5px] text-stone-500 dark:text-zinc-400">
                {t('localFolders.emptyDesc')}
              </p>
            </div>
            <Button variant="primary" size="sm" onClick={() => setAddModalOpen(true)}>
              <FolderPlus className="size-3.5" />
              {t('localFolders.addBtn')}
            </Button>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {folders.map((folder, idx) => {
            const isScanning = scanningId === folder.id;
            const bayNo = String(idx + 1).padStart(2, '0');
            const losslessPct =
              folder.trackCount > 0
                ? Math.round((folder.losslessCount / folder.trackCount) * 100)
                : 0;

            return (
              <div
                key={folder.id}
                className="relative rounded-2xl p-[5px] ts-steel-cabinet border border-[#C5C9D0] dark:border-zinc-700/85 shadow-[0_6px_18px_-8px_rgba(15,23,42,0.16),0_1px_2px_rgba(0,0,0,0.05),inset_0_1px_0_rgba(255,255,255,0.92)] dark:shadow-[0_8px_24px_-8px_rgba(0,0,0,0.65),inset_0_1px_0_rgba(255,255,255,0.06)] transition-all hover:border-[#B0B6C0] dark:hover:border-zinc-600"
              >
                {/* Inner Brushed Faceplate Blade */}
                <div className="relative rounded-[11px] border border-[#D4D8DF] dark:border-zinc-700/80 bg-gradient-to-b from-[#F7F8FA] via-[#F0F1F4] to-[#E9EBEE] dark:from-zinc-900 dark:via-zinc-900 dark:to-zinc-950 flex flex-col lg:flex-row lg:items-stretch overflow-hidden shadow-[inset_0_1px_0_rgba(255,255,255,0.95)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.05)]">
                  {/* 4 Corner Rack Screws */}
                  <RackScrew className="absolute top-2.5 left-2.5 z-10" />
                  <RackScrew className="absolute top-2.5 right-2.5 z-10" />
                  <RackScrew className="absolute bottom-2.5 left-2.5 z-10" />
                  <RackScrew className="absolute bottom-2.5 right-2.5 z-10" />

                  {/* Left Compartment: Anodized Drive Caddy + Large 3D Silver HDD + Engraved BAY Nameplate */}
                  <div className="relative lg:w-[152px] shrink-0 px-5 py-4 flex flex-row lg:flex-col items-center justify-between lg:justify-center gap-3 bg-gradient-to-b from-[#ECEEF1] to-[#E2E5EA] dark:from-zinc-800/70 dark:to-zinc-900/90 border-b lg:border-b-0 lg:border-r border-[#CFD4DC] dark:border-zinc-700/80 shadow-[inset_-1px_0_0_rgba(255,255,255,0.65)] dark:shadow-none select-none">
                    {/* Inner divider screws */}
                    <RackScrew className="hidden lg:block absolute top-2.5 right-2.5" />
                    <RackScrew className="hidden lg:block absolute bottom-2.5 right-2.5" />

                    <div className="flex items-center lg:flex-col gap-3.5 lg:gap-2">
                      <StudioHddIllustration
                        spinning={isScanning}
                        className="w-[56px] h-[66px] lg:w-[74px] lg:h-[86px] drop-shadow-[0_6px_10px_rgba(15,23,42,0.2)]"
                      />
                      <span className="inline-flex items-center justify-center px-2.5 py-0.5 rounded-md bg-[#E4E6EA] dark:bg-zinc-900 border border-[#C6CBD3] dark:border-zinc-700 shadow-[inset_0_1px_0_rgba(255,255,255,0.85)] dark:shadow-none font-mono text-[10.5px] font-semibold tracking-[0.14em] text-stone-700 dark:text-zinc-300">
                        BAY {bayNo}
                      </span>
                    </div>
                  </div>

                  {/* Center Telemetry Column: Bold Name, Path, Stats, Full-Width Recessed Progress Bar */}
                  <div className="flex-1 min-w-0 px-5 sm:px-6 py-4 sm:py-5 flex flex-col justify-center gap-2">
                    <div className="min-w-0 space-y-0.5">
                      <h3 className="text-[17px] font-bold tracking-tight text-stone-900 dark:text-zinc-100 truncate leading-snug">
                        {folder.name}
                      </h3>
                      <div
                        className="text-[12.5px] font-mono text-stone-500 dark:text-zinc-400 truncate"
                        title={folder.folderPath}
                      >
                        {folder.folderPath}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[13px] font-mono tabular-nums text-stone-800 dark:text-zinc-200 pt-1">
                      <span className="font-semibold">
                        {t('recordRoom.trackCountUnit', { count: folder.trackCount })}
                      </span>
                      <span className="text-stone-400 dark:text-zinc-600">·</span>
                      <span className="font-medium text-stone-700 dark:text-zinc-300">
                        {t('localFolders.losslessRatio', {
                          count: folder.losslessCount,
                          pct: losslessPct,
                        })}
                      </span>
                      <span className="text-stone-400 dark:text-zinc-600">·</span>
                      <span className="text-stone-600 dark:text-zinc-400">
                        {formatSizeBytes(folder.totalSizeBytes)}
                      </span>
                    </div>

                    {/* Full-Width Recessed Copper/Terracotta Progress Bar */}
                    <div
                      aria-hidden="true"
                      className="w-full h-[9px] rounded-full bg-[#D8DCE2] dark:bg-zinc-800 border border-[#C6CBD3] dark:border-zinc-700 shadow-[inset_0_1px_2px_rgba(0,0,0,0.16)] overflow-hidden"
                    >
                      <div
                        className="h-full rounded-full bg-gradient-to-b from-[#CF6A44] via-[#B8502C] to-[#8F3719] shadow-[inset_0_1px_0_rgba(255,215,195,0.45)] border-r border-stone-950/35 transition-all duration-300"
                        style={{
                          width:
                            folder.trackCount > 0
                              ? `${Math.max(losslessPct > 0 ? 4 : 0, Math.min(100, losslessPct))}%`
                              : '0%',
                        }}
                      />
                    </div>
                  </div>

                  {/* Right Aligned 2-Row Hardware Keycap Matrix (Exact Equal Left/Right Edges) */}
                  <div className="px-5 sm:px-6 py-4 lg:py-5 flex flex-col justify-center gap-2 shrink-0 lg:w-[348px] border-t lg:border-t-0 border-[#D4D8DF]/80 dark:border-zinc-800">
                    {/* Top Row: Rescan + Browse Tracks + Delete (full width aligned) */}
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={isScanning}
                        onClick={() => void handleScan(folder)}
                        className="flex-1 h-9 px-3 rounded-xl bg-gradient-to-b from-white to-[#F2F3F5] hover:from-white hover:to-[#EAECEF] dark:from-zinc-800 dark:to-zinc-900 dark:hover:from-zinc-700 dark:hover:to-zinc-800 border border-[#C8CDD5] dark:border-zinc-600 text-[12.5px] font-medium text-stone-800 dark:text-zinc-100 inline-flex items-center justify-center gap-1.5 shadow-[0_1px_2px_rgba(0,0,0,0.06),inset_0_1px_0_rgba(255,255,255,0.95)] dark:shadow-none active:translate-y-[0.5px] transition-all cursor-pointer disabled:opacity-60 whitespace-nowrap"
                      >
                        <RefreshCw className={cn('size-3.5 text-stone-500 dark:text-zinc-400', isScanning && 'animate-spin text-[#D65427]')} />
                        <span>{t('localFolders.scanNow')}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setBrowseFolder(folder);
                          setBrowseQuery('');
                          setBrowseLosslessOnly(false);
                          setBrowsePage(1);
                        }}
                        className="flex-1 h-9 px-3 rounded-xl bg-gradient-to-b from-white to-[#F2F3F5] hover:from-white hover:to-[#EAECEF] dark:from-zinc-800 dark:to-zinc-900 dark:hover:from-zinc-700 dark:hover:to-zinc-800 border border-[#C8CDD5] dark:border-zinc-600 text-[12.5px] font-medium text-stone-800 dark:text-zinc-100 inline-flex items-center justify-center gap-1.5 shadow-[0_1px_2px_rgba(0,0,0,0.06),inset_0_1px_0_rgba(255,255,255,0.95)] dark:shadow-none active:translate-y-[0.5px] transition-all cursor-pointer whitespace-nowrap"
                      >
                        <ListMusic className="size-3.5 text-stone-500 dark:text-zinc-400" />
                        <span>{t('localFolders.browseTracks')}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => void handleDelete(folder)}
                        title={t('localFolders.removeIndex')}
                        aria-label={t('localFolders.removeIndex')}
                        className="size-9 rounded-xl bg-gradient-to-b from-white to-[#F2F3F5] hover:from-rose-50 hover:to-rose-50 dark:from-zinc-800 dark:to-zinc-900 dark:hover:from-rose-950/50 dark:hover:to-rose-950/50 border border-[#C8CDD5] hover:border-rose-300 dark:border-zinc-600 dark:hover:border-rose-800 text-stone-500 hover:text-rose-600 dark:text-zinc-400 dark:hover:text-rose-400 inline-grid place-items-center shrink-0 shadow-[0_1px_2px_rgba(0,0,0,0.06),inset_0_1px_0_rgba(255,255,255,0.95)] dark:shadow-none transition-all cursor-pointer"
                      >
                        <Trash2 className="size-3.5" />
                      </button>
                    </div>

                    {/* Bottom Row: Primary Dark Match M3U8 + Import to Streaming (exact flush alignment) */}
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        disabled={accounts.length === 0 || folder.trackCount === 0}
                        onClick={() => openMatchModal(folder)}
                        className="h-9 px-3 rounded-xl bg-gradient-to-b from-[#2A2D33] to-[#191B1F] hover:from-[#343840] hover:to-[#22252B] dark:from-zinc-100 dark:to-zinc-200 dark:hover:from-white dark:hover:to-zinc-100 text-white dark:text-zinc-950 border border-black/40 dark:border-zinc-300 text-[12.5px] font-semibold inline-flex items-center justify-center gap-1.5 shadow-[0_2px_5px_rgba(0,0,0,0.18),inset_0_1px_0_rgba(255,255,255,0.15)] active:translate-y-[0.5px] transition-all cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap"
                      >
                        <GitCompareArrows className="size-3.5 shrink-0" />
                        <span className="truncate">{t('localFolders.matchM3u8Short')}</span>
                      </button>

                      <button
                        type="button"
                        disabled={folder.trackCount === 0}
                        onClick={() => void handleImportToStreaming(folder)}
                        className="h-9 px-3 rounded-xl bg-gradient-to-b from-white to-[#F2F3F5] hover:from-white hover:to-[#EAECEF] dark:from-zinc-800 dark:to-zinc-900 dark:hover:from-zinc-700 dark:hover:to-zinc-800 border border-[#C8CDD5] dark:border-zinc-600 text-[12.5px] font-medium text-stone-800 dark:text-zinc-100 inline-flex items-center justify-center gap-1.5 shadow-[0_1px_2px_rgba(0,0,0,0.06),inset_0_1px_0_rgba(255,255,255,0.95)] dark:shadow-none active:translate-y-[0.5px] transition-all cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap"
                      >
                        <Upload className="size-3.5 text-stone-500 dark:text-zinc-400 shrink-0" />
                        <span className="truncate">{t('localFolders.importToStreaming')}</span>
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Add Local Folder Modal */}
      <Modal
        open={addModalOpen}
        onClose={() => setAddModalOpen(false)}
        title={t('localFolders.addModalTitle')}
        size={dirBrowserOpen ? 'lg' : 'md'}
      >
        <form onSubmit={handleAddFolder} className="space-y-4">
          <FormField label={t('localFolders.folderPathLabel')}>
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
              <div className="flex-1 min-w-0">
                <Input
                  mono
                  value={folderPathInput}
                  onChange={(e) => setFolderPathInput(e.target.value)}
                  placeholder={t('localFolders.folderPathPh')}
                  required
                />
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {(dirBrowserData === null || dirBrowserData.nativePickerSupported) && (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    loading={pickingNativeDir}
                    onClick={() => void handlePickNativeDirectory()}
                    className="h-9 px-3 whitespace-nowrap"
                  >
                    {!pickingNativeDir && <FolderOpen className="size-3.5" />}
                    {t('localFolders.pickFolderBtn')}
                  </Button>
                )}
                <Button
                  type="button"
                  variant={dirBrowserOpen ? 'primary' : 'secondary'}
                  size="sm"
                  onClick={handleToggleDirBrowser}
                  className="h-9 px-3 whitespace-nowrap"
                >
                  <HardDrive className="size-3.5" />
                  {t('localFolders.browseServerDirBtn')}
                </Button>
              </div>
            </div>
          </FormField>

          {/* Inline Cross-Platform Directory Browser (macOS / Windows / Linux / Docker) */}
          {dirBrowserOpen && (
            <div className="rounded-xl border border-stone-200 dark:border-zinc-800 bg-[#FAF9F6] dark:bg-zinc-950/75 overflow-hidden">
              {/* Quick-Jump Roots (Music, Downloads, Volumes, C:\, D:\, /music...) */}
              {dirBrowserData && dirBrowserData.roots.length > 0 && (
                <div className="px-3 py-2 border-b border-stone-200/80 dark:border-zinc-800 flex items-center gap-1.5 flex-wrap bg-stone-100/60 dark:bg-zinc-900/70">
                  {dirBrowserData.roots.map((root) => {
                    const isCurrent = dirBrowserData.currentPath === root.path;
                    return (
                      <button
                        key={root.path}
                        type="button"
                        onClick={() => void loadDirectoryBrowser(root.path, true)}
                        className={cn(
                          'h-6 px-2 rounded-md text-[11px] font-mono transition-colors cursor-pointer',
                          isCurrent
                            ? 'bg-stone-900 text-white dark:bg-zinc-100 dark:text-zinc-900 font-semibold'
                            : 'bg-white dark:bg-zinc-800 text-stone-600 dark:text-zinc-300 border border-stone-200/80 dark:border-zinc-700 hover:border-stone-400 dark:hover:border-zinc-500',
                        )}
                      >
                        {root.label}
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Current Directory Toolbar + Filter */}
              <div className="px-3 py-2 border-b border-stone-200/80 dark:border-zinc-800 flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-1.5 min-w-0 flex-1">
                  <button
                    type="button"
                    disabled={!dirBrowserData?.parentPath || dirBrowserLoading}
                    onClick={() => {
                      if (dirBrowserData?.parentPath) {
                        void loadDirectoryBrowser(dirBrowserData.parentPath, true);
                      }
                    }}
                    title={t('localFolders.parentDirBtn')}
                    className="size-7 rounded-lg border border-stone-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 inline-grid place-items-center text-stone-600 dark:text-zinc-300 hover:text-stone-900 dark:hover:text-zinc-100 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer shrink-0"
                  >
                    <ArrowUp className="size-3.5" />
                  </button>
                  <span
                    className="text-[11.5px] font-mono text-stone-700 dark:text-zinc-300 truncate"
                    title={dirBrowserData?.currentPath ?? ''}
                  >
                    {dirBrowserData?.currentPath ?? '...'}
                  </span>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {dirBrowserData && dirBrowserData.audioFileCount > 0 && (
                    <span className="inline-flex items-center gap-1 text-[10.5px] font-mono px-2 py-0.5 rounded-full bg-stone-200/70 dark:bg-zinc-800 text-stone-700 dark:text-zinc-300">
                      <Music2 className="size-3 text-[#D65427]" />
                      {t('localFolders.dirAudioCount', { count: dirBrowserData.audioFileCount })}
                    </span>
                  )}
                  <button
                    type="button"
                    disabled={!dirBrowserData}
                    onClick={() => {
                      if (dirBrowserData) {
                        setFolderPathInput(dirBrowserData.currentPath);
                      }
                    }}
                    className="h-7 px-2.5 rounded-lg text-[11px] font-medium bg-stone-900 text-white dark:bg-zinc-100 dark:text-zinc-900 hover:opacity-90 disabled:opacity-40 cursor-pointer transition-opacity"
                  >
                    {t('localFolders.useCurrentDirBtn')}
                  </button>
                </div>
              </div>

              {/* Filter Input (when folder has many subdirectories) */}
              {dirBrowserData && dirBrowserData.entries.length > 8 && (
                <div className="px-3 py-1.5 border-b border-stone-200/70 dark:border-zinc-800/80">
                  <div className="relative">
                    <Search className="size-3 text-stone-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={dirFilter}
                      onChange={(e) => setDirFilter(e.target.value)}
                      placeholder={t('localFolders.filterSubfoldersPh')}
                      className="w-full h-7 pl-7 pr-2.5 rounded-lg text-xs bg-white dark:bg-zinc-900 border border-stone-200 dark:border-zinc-800 text-stone-800 dark:text-zinc-200 placeholder:text-stone-400 focus:outline-none focus:border-stone-400 dark:focus:border-zinc-600"
                    />
                  </div>
                </div>
              )}

              {/* Subdirectory List */}
              <div className="max-h-52 overflow-y-auto divide-y divide-stone-100 dark:divide-zinc-800/70">
                {dirBrowserLoading ? (
                  <div className="py-8 flex items-center justify-center gap-2 text-xs text-stone-400 dark:text-zinc-500">
                    <Loader2 className="size-3.5 animate-spin" />
                    {t('common.loading')}
                  </div>
                ) : dirBrowserError ? (
                  <div className="p-3 text-xs text-rose-600 dark:text-rose-400">
                    {dirBrowserError}
                  </div>
                ) : filteredDirEntries.length === 0 ? (
                  <div className="py-6 text-center text-xs text-stone-400 dark:text-zinc-500">
                    {t('localFolders.noSubfoldersHint')}
                  </div>
                ) : (
                  filteredDirEntries.map((entry) => (
                    <button
                      key={entry.path}
                      type="button"
                      onClick={() => void loadDirectoryBrowser(entry.path, true)}
                      className="w-full px-3 py-2 flex items-center justify-between gap-2 text-left hover:bg-stone-100/80 dark:hover:bg-zinc-800/60 transition-colors cursor-pointer group"
                    >
                      <span className="inline-flex items-center gap-2 min-w-0">
                        <Folder className="size-3.5 text-[#C85A32] dark:text-[#E27B55] shrink-0" />
                        <span className="text-xs font-medium text-stone-800 dark:text-zinc-200 truncate">
                          {entry.name}
                        </span>
                      </span>
                      <ChevronRight className="size-3.5 text-stone-300 dark:text-zinc-600 group-hover:text-stone-500 dark:group-hover:text-zinc-400 shrink-0" />
                    </button>
                  ))
                )}
              </div>
            </div>
          )}

          <FormField label={t('localFolders.folderNameLabel')}>
            <Input
              value={folderNameInput}
              onChange={(e) => setFolderNameInput(e.target.value)}
              placeholder={t('localFolders.folderNamePh')}
            />
          </FormField>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-zinc-800">
            <Button type="button" variant="secondary" onClick={() => setAddModalOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" variant="primary" loading={adding}>
              <CheckCircle2 className="size-3.5" />
              {t('localFolders.addBtn')}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Browse Indexed Tracks Modal */}
      <Modal
        open={Boolean(browseFolder)}
        onClose={() => setBrowseFolder(null)}
        title={
          browseFolder
            ? `${t('localFolders.tracksModalTitle')} · ${browseFolder.name}`
            : t('localFolders.tracksModalTitle')
        }
        size="xl"
      >
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex-1 min-w-[200px] relative">
              <Search className="size-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <Input
                value={browseQuery}
                onChange={(e) => {
                  setBrowseQuery(e.target.value);
                  setBrowsePage(1);
                }}
                placeholder={t('localFolders.searchTracksPh')}
                className="pl-8"
              />
            </div>
            <label className="inline-flex items-center gap-2 text-[12.5px] text-slate-700 dark:text-zinc-300 cursor-pointer">
              <Switch
                checked={browseLosslessOnly}
                onChange={(v) => {
                  setBrowseLosslessOnly(v);
                  setBrowsePage(1);
                }}
              />
              {t('localFolders.losslessOnly')}
            </label>
          </div>

          <div className="max-h-96 overflow-y-auto divide-y divide-slate-100 dark:divide-zinc-800 text-[12.5px] border border-slate-200 dark:border-zinc-800 rounded-xl px-3">
            {browseLoading && !browseData ? (
              <div className="py-8 text-center text-slate-400">...</div>
            ) : (browseData?.tracks ?? []).length === 0 ? (
              <div className="py-8 text-center text-slate-400">0</div>
            ) : (
              (browseData?.tracks ?? []).map((tr) => (
                <div key={tr.id} className="py-2 flex items-center justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="font-medium text-slate-900 dark:text-zinc-100 truncate">
                      {tr.title}
                    </div>
                    <div className="text-[11.5px] text-slate-500 dark:text-zinc-400 truncate">
                      {tr.artists.join(' / ')}
                      {tr.album ? ` · ${tr.album}` : ''}
                      {tr.year ? ` (${tr.year})` : ''}
                    </div>
                    <div className="text-[11px] font-mono text-slate-400 dark:text-zinc-500 truncate">
                      {tr.relativePath}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <Pill tone={tr.lossless ? 'warning' : 'neutral'} mono>
                      {tr.format}
                      {tr.bitDepth && tr.sampleRateHz
                        ? ` ${tr.bitDepth}b/${Math.round(tr.sampleRateHz / 1000)}k`
                        : ''}
                    </Pill>
                    {tr.durationMs && (
                      <span className="font-mono text-[11.5px] text-slate-400">
                        {formatDuration(tr.durationMs)}
                      </span>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </Modal>

      {/* Match Streaming Playlist <-> Local Folder Modal */}
      <Modal
        open={Boolean(matchFolder)}
        onClose={() => setMatchFolder(null)}
        title={
          matchFolder
            ? `${t('localFolders.matchModalTitle')} · ${matchFolder.name}`
            : t('localFolders.matchModalTitle')
        }
        size="xl"
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <FormField label={t('localFolders.sourceAccount')}>
              <Select
                value={sourceAccountId}
                options={accountOptions}
                onChange={(e) => setSourceAccountId(e.target.value)}
              />
            </FormField>
            <FormField label={t('localFolders.sourcePlaylist')}>
              <Select
                value={sourcePlaylistId}
                options={playlistOptions}
                disabled={loadingSourcePlaylists}
                onChange={(e) => setSourcePlaylistId(e.target.value)}
              />
            </FormField>
            <FormField label={t('localFolders.pathMode')}>
              <Select
                value={pathMode}
                options={pathModeOptions}
                onChange={(e) => setPathMode(e.target.value as 'absolute' | 'relative')}
              />
            </FormField>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <Button
              variant="primary"
              size="sm"
              loading={matching}
              disabled={!sourceAccountId || !sourcePlaylistId}
              onClick={() => void handleRunMatch()}
            >
              {!matching && <GitCompareArrows className="size-3.5" />}
              {t('localFolders.runMatchBtn')}
            </Button>

            {matchResult && (
              <div className="flex flex-wrap items-center gap-2">
                {matchResult.matchedCount > 0 && (
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() =>
                      downloadTextFile(
                        matchResult.m3u8FileName,
                        matchResult.m3u8Content,
                        'audio/x-mpegurl; charset=utf-8',
                      )
                    }
                  >
                    <Download className="size-3.5" />
                    {t('localFolders.exportM3u8Btn')}
                  </Button>
                )}
                {matchResult.missingCount > 0 && (
                  <>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() =>
                        downloadTextFile(
                          `${matchResult.sourcePlaylistName}-wishlist.md`,
                          matchResult.wishlistMarkdown,
                          'text/markdown; charset=utf-8',
                        )
                      }
                    >
                      <Download className="size-3.5" />
                      {t('localFolders.exportWishlistMdBtn')}
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() =>
                        downloadTextFile(
                          `${matchResult.sourcePlaylistName}-wishlist.csv`,
                          matchResult.wishlistCsv,
                          'text/csv; charset=utf-8',
                        )
                      }
                    >
                      <Download className="size-3.5" />
                      {t('localFolders.exportWishlistCsvBtn')}
                    </Button>
                  </>
                )}
              </div>
            )}
          </div>

          {matchResult && (
            <div className="space-y-3">
              <AlertBanner
                tone={matchResult.matchRate >= 80 ? 'success' : 'info'}
                title={matchResult.sourcePlaylistName}
                description={t('localFolders.matchSummary', {
                  matched: matchResult.matchedCount,
                  total: matchResult.totalTracks,
                  rate: matchResult.matchRate,
                  missing: matchResult.missingCount,
                })}
              />

              <div className="max-h-96 overflow-y-auto divide-y divide-slate-100 dark:divide-zinc-800 text-[12.5px] border border-slate-200 dark:border-zinc-800 rounded-xl px-3">
                {matchResult.items.map((item) => (
                  <div
                    key={item.index}
                    className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="font-medium text-slate-900 dark:text-zinc-100 truncate">
                        {item.sourceTrack.title}
                      </div>
                      <div className="text-[11.5px] text-slate-500 dark:text-zinc-400 truncate">
                        {item.sourceTrack.artists.join(' / ')}
                      </div>
                      {item.localTrack && (
                        <div className="text-[11px] font-mono text-stone-600 dark:text-zinc-300 truncate">
                          {item.localTrack.relativePath}
                        </div>
                      )}
                      {!item.matched && item.purchaseLinks && (
                        <div className="flex flex-wrap items-center gap-2 pt-1 text-[11.5px]">
                          <span className="text-slate-400">{t('localFolders.storeLinks')}</span>
                          <a
                            href={item.purchaseLinks.bandcamp}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-0.5 text-[#b9481d] dark:text-[#ee8358] hover:underline"
                          >
                            Bandcamp <ExternalLink className="size-2.5" />
                          </a>
                          <a
                            href={item.purchaseLinks.qobuzStore}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-0.5 text-[#b9481d] dark:text-[#ee8358] hover:underline"
                          >
                            Qobuz <ExternalLink className="size-2.5" />
                          </a>
                          <a
                            href={item.purchaseLinks.discogs}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-0.5 text-[#b9481d] dark:text-[#ee8358] hover:underline"
                          >
                            Discogs <ExternalLink className="size-2.5" />
                          </a>
                        </div>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {item.matched && item.localTrack ? (
                        <Pill tone="neutral" mono>
                          {t('localFolders.matchedBadge')} · {item.localTrack.format}
                        </Pill>
                      ) : (
                        <Pill tone="warning">{t('localFolders.missingBadge')}</Pill>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </Modal>
    </div>
  );
});
