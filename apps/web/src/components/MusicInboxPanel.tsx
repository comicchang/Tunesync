import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  Inbox,
  ListPlus,
  Loader2,
  Music2,
  Pause,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  Undo2,
  Upload,
} from 'lucide-react';
import {
  isVideoPlatform,
  type InboxCaptureItemResultDto,
  type InboxFilterBucket,
  type InboxItemDto,
  type InboxMatchItemDto,
  type InboxMatchResultDto,
  type InboxSummaryCountsDto,
  type InboxTrackDto,
  type Platform,
  type PlatformAccountDto,
  type PlaylistSummary,
} from '@tunesync/shared';
import { api } from '../api';
import { formatDuration, getPlatformLabel, VersionBadge } from './Badges';
import { PlatformLogo } from './PlatformLogos';
import {
  AlertBanner,
  Button,
  Card,
  CardBody,
  EmptyState,
  Input,
  Modal,
  Pill,
  Select,
  Switch,
  Textarea,
  cn,
} from './ui';
import { useI18n } from '../lib/i18n';

interface MusicInboxPanelProps {
  accounts: PlatformAccountDto[];
  onNotify: (msg: string, isError?: boolean) => void;
  onImmediateImport?: (rawInput: string) => void;
  onCountsChange?: (counts: InboxSummaryCountsDto) => void;
  refreshNonce?: number;
}

const RECENT_TARGETS_KEY = 'tunesync:inbox:recent-targets';
const CREATE_NEW_VALUE = '__CREATE_NEW__';

const FAVORITE_PLAYLIST_IDS = new Set([
  'spotify:liked_songs',
  'apple_music:favorite_songs',
  'apple_music:library_songs',
  'tidal:favorite_tracks',
  'qobuz:favorite_tracks',
  'navidrome:starred',
  'jellyfin:favorites',
  'plex:favorites',
  'deezer:loved',
  'LM',
  'LL',
  'liked',
  'loved',
]);

interface RecentTargetEntry {
  accountId: string;
  playlistId: string;
  playlistName: string;
}

function readRecentTargets(): RecentTargetEntry[] {
  try {
    const raw = window.localStorage.getItem(RECENT_TARGETS_KEY);
    return raw ? (JSON.parse(raw) as RecentTargetEntry[]) : [];
  } catch {
    return [];
  }
}

function saveRecentTarget(entry: RecentTargetEntry): void {
  try {
    const prev = readRecentTargets().filter(
      (x) => !(x.accountId === entry.accountId && x.playlistId === entry.playlistId),
    );
    window.localStorage.setItem(RECENT_TARGETS_KEY, JSON.stringify([entry, ...prev].slice(0, 8)));
  } catch {
    // ignore storage errors
  }
}

function isWritableAccount(acc: PlatformAccountDto): boolean {
  if (isVideoPlatform(acc.platform)) return false;
  if (acc.authMode === 'public_only') return false;
  return true;
}

function isFavoritePlaylist(pl: PlaylistSummary): boolean {
  if (FAVORITE_PLAYLIST_IDS.has(pl.id)) return true;
  return /^(我喜欢|我喜欢的音乐|喜爱的歌曲|收藏的曲目|红心歌曲|liked songs|favorite tracks|favourite tracks|loved tracks)$/i.test(
    pl.name.trim(),
  );
}

function getDateBucket(ts: number): 'today' | 'yesterday' | 'earlier' {
  const now = new Date();
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startYesterday = startToday - 24 * 60 * 60 * 1000;
  if (ts >= startToday) return 'today';
  if (ts >= startYesterday) return 'yesterday';
  return 'earlier';
}

export function MusicInboxPanel({
  accounts,
  onNotify,
  onImmediateImport,
  onCountsChange,
  refreshNonce = 0,
}: MusicInboxPanelProps) {
  const { t, isEn } = useI18n();

  const writableAccounts = useMemo(() => accounts.filter(isWritableAccount), [accounts]);

  // Capture input state
  const [captureInput, setCaptureInput] = useState('');
  const [capturing, setCapturing] = useState(false);
  const [lastCreatedId, setLastCreatedId] = useState<string | null>(null);
  const [duplicateNotice, setDuplicateNotice] = useState<{
    input: string;
    existingItemId: string;
    existingTitle: string;
  } | null>(null);

  // List & filter state
  const [bucket, setBucket] = useState<InboxFilterBucket>('pending');
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [items, setItems] = useState<InboxItemDto[]>([]);
  const [counts, setCounts] = useState<InboxSummaryCountsDto>({
    pendingItems: 0,
    needsInfoItems: 0,
    processedItems: 0,
    selectedTracks: 0,
    selectedItems: 0,
  });
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());
  const [manualOpenId, setManualOpenId] = useState<string | null>(null);
  const [manualTitle, setManualTitle] = useState('');
  const [manualArtist, setManualArtist] = useState('');
  const [manualAlbum, setManualAlbum] = useState('');
  const [savingManual, setSavingManual] = useState(false);

  // Audio preview state (uses lazy /api/library/preview fallback)
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playingTrackId, setPlayingTrackId] = useState<string | null>(null);
  const [loadingPreviewTrackId, setLoadingPreviewTrackId] = useState<string | null>(null);

  // Commit modal state
  const [commitModalOpen, setCommitModalOpen] = useState(false);
  const [commitTrackIds, setCommitTrackIds] = useState<string[]>([]);
  const [targetAccountId, setTargetAccountId] = useState('');
  const [targetPlaylists, setTargetPlaylists] = useState<PlaylistSummary[]>([]);
  const [loadingTargetPlaylists, setLoadingTargetPlaylists] = useState(false);
  const [targetPlaylistId, setTargetPlaylistId] = useState('');
  const [newPlaylistName, setNewPlaylistName] = useState('');
  const [removeAfterCommit, setRemoveAfterCommit] = useState(true);
  const [matching, setMatching] = useState(false);
  const [matchResult, setMatchResult] = useState<InboxMatchResultDto | null>(null);
  const [chosenCandidateByRow, setChosenCandidateByRow] = useState<Record<string, string>>({});
  const [committing, setCommitting] = useState(false);
  const commitReqIdRef = useRef<string>('');

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(searchInput.trim()), 220);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const stopPreview = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.removeAttribute('src');
      audioRef.current.load();
      audioRef.current = null;
    }
    setPlayingTrackId(null);
  }, []);

  useEffect(() => () => stopPreview(), [stopPreview]);

  const loadInbox = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const res = await api.getInbox({
          bucket,
          q: debouncedSearch || undefined,
          page: 1,
          pageSize: 60,
        });
        setItems(res.items);
        setCounts(res.counts);
        onCountsChange?.(res.counts);
      } catch (err) {
        if (!silent) {
          onNotify(err instanceof Error ? err.message : String(err), true);
        }
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [bucket, debouncedSearch, onCountsChange, onNotify],
  );

  useEffect(() => {
    void loadInbox(false);
  }, [loadInbox, refreshNonce]);

  // Auto-poll silently while any visible item is PARSING
  const hasParsingItems = useMemo(
    () => items.some((it) => it.parseStatus === 'PARSING'),
    [items],
  );

  useEffect(() => {
    if (!hasParsingItems) return;
    const timer = window.setInterval(() => {
      void loadInbox(true);
    }, 2000);
    return () => window.clearInterval(timer);
  }, [hasParsingItems, loadInbox]);

  // Default target account for commit modal
  useEffect(() => {
    if (!targetAccountId && writableAccounts.length > 0) {
      const recents = readRecentTargets();
      const recentMatch = recents.find((r) =>
        writableAccounts.some((a) => a.id === r.accountId),
      );
      setTargetAccountId(recentMatch?.accountId ?? writableAccounts[0]!.id);
    }
  }, [targetAccountId, writableAccounts]);

  // Fetch target playlists whenever commit modal opens or targetAccountId changes
  useEffect(() => {
    if (!commitModalOpen || !targetAccountId) return;
    let active = true;
    setLoadingTargetPlaylists(true);
    setMatchResult(null);
    api
      .getPlaylists(targetAccountId)
      .then((list) => {
        if (!active) return;
        const editable = list.filter((p) => p.editable !== false);
        const usable = editable.length > 0 ? editable : list;
        const recents = readRecentTargets().filter((r) => r.accountId === targetAccountId);
        const recentRank = new Map(recents.map((r, idx) => [r.playlistId, idx]));

        const sorted = [...usable].sort((a, b) => {
          const aFav = isFavoritePlaylist(a) ? 0 : 1;
          const bFav = isFavoritePlaylist(b) ? 0 : 1;
          if (aFav !== bFav) return aFav - bFav;
          const aRec = recentRank.get(a.id) ?? 999;
          const bRec = recentRank.get(b.id) ?? 999;
          if (aRec !== bRec) return aRec - bRec;
          return 0;
        });

        setTargetPlaylists(sorted);
        setTargetPlaylistId((prev) => {
          if (prev === CREATE_NEW_VALUE) return prev;
          if (prev && sorted.some((p) => p.id === prev)) return prev;
          return sorted[0]?.id ?? CREATE_NEW_VALUE;
        });
      })
      .catch(() => {
        if (active) setTargetPlaylists([]);
      })
      .finally(() => {
        if (active) setLoadingTargetPlaylists(false);
      });
    return () => {
      active = false;
    };
  }, [commitModalOpen, targetAccountId]);

  const handleCapture = async (forceDuplicate = false, overrideRaw?: string) => {
    const raw = (overrideRaw ?? captureInput).trim();
    if (!raw) return;
    setCapturing(true);
    setDuplicateNotice(null);
    try {
      const res = await api.captureInbox({ rawInput: raw, forceDuplicate });
      if (res.createdCount > 0) {
        if (!overrideRaw) setCaptureInput('');
        const firstCreated = res.results.find((r) => r.outcome === 'created')?.item;
        setLastCreatedId(firstCreated?.id ?? null);
        onNotify(t('inbox.savedToast', { count: res.createdCount }));
        if (bucket !== 'pending') setBucket('pending');
        await loadInbox(true);
      }
      const dup: InboxCaptureItemResultDto | undefined = res.results.find(
        (r) => r.outcome === 'duplicate',
      );
      if (dup && dup.existingItemId) {
        setDuplicateNotice({
          input: dup.input,
          existingItemId: dup.existingItemId,
          existingTitle: dup.existingTitle || dup.input,
        });
        onNotify(t('inbox.duplicateToast', { title: dup.existingTitle || dup.input }));
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setCapturing(false);
    }
  };

  const handleUndoCapture = async () => {
    if (!lastCreatedId) return;
    const id = lastCreatedId;
    setLastCreatedId(null);
    try {
      await api.deleteInboxItem(id);
      await loadInbox(true);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    }
  };

  const handlePreviewTrack = async (trackRow: InboxTrackDto) => {
    if (playingTrackId === trackRow.id) {
      stopPreview();
      return;
    }
    stopPreview();
    setLoadingPreviewTrackId(trackRow.id);
    try {
      const res = await api.getLibraryPreview({
        title: trackRow.track.title,
        artist: trackRow.track.artists[0],
        isrc: trackRow.track.isrc,
      });
      if (!res.previewUrl) {
        onNotify(t('library.no30sAudioPreview'), true);
        return;
      }
      const playableUrl = /dzcdn\.net/i.test(res.previewUrl)
        ? api.getLibraryPreviewStreamUrl(res.previewUrl)
        : res.previewUrl;
      const audio = new Audio(playableUrl);
      audioRef.current = audio;
      audio.onended = () => setPlayingTrackId(null);
      audio.onerror = () => {
        setPlayingTrackId(null);
        onNotify(t('common.browserBlockedOrFailed'), true);
      };
      setPlayingTrackId(trackRow.id);
      await audio.play();
    } catch (err) {
      setPlayingTrackId(null);
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setLoadingPreviewTrackId(null);
    }
  };

  const toggleTrackSelected = async (item: InboxItemDto, tr: InboxTrackDto, nextSelected: boolean) => {
    // Optimistic update
    setItems((prev) =>
      prev.map((it) =>
        it.id === item.id
          ? {
              ...it,
              lastViewedIndex: Math.max(it.lastViewedIndex, tr.sourceIndex + 1),
              tracks: it.tracks.map((row) =>
                row.id === tr.id ? { ...row, selected: nextSelected } : row,
              ),
            }
          : it,
      ),
    );
    try {
      const res = await api.patchInboxTracks({ trackIds: [tr.id], selected: nextSelected });
      setCounts(res.counts);
      onCountsChange?.(res.counts);
      if (item.totalTracks > 1 && tr.sourceIndex + 1 > item.lastViewedIndex) {
        void api.updateInboxItem(item.id, { lastViewedIndex: tr.sourceIndex + 1 }).catch(() => {});
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
      await loadInbox(true);
    }
  };

  const selectPendingInCard = async (item: InboxItemDto, batchLimit = 500) => {
    const pendingRows = item.tracks.filter(
      (tr) => tr.status === 'PENDING' || tr.status === 'VERIFYING',
    );
    const unselected = pendingRows.filter((tr) => !tr.selected).slice(0, batchLimit);
    const targetRows = unselected.length > 0 ? unselected : pendingRows.slice(0, batchLimit);
    const nextSelected = unselected.length > 0;
    if (targetRows.length === 0) return;
    try {
      const res = await api.patchInboxTracks({
        trackIds: targetRows.map((r) => r.id),
        selected: nextSelected,
      });
      setCounts(res.counts);
      onCountsChange?.(res.counts);
      await loadInbox(true);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    }
  };

  const selectedTrackIdsAcrossItems = useMemo(() => {
    const ids: string[] = [];
    for (const it of items) {
      for (const tr of it.tracks) {
        if (tr.selected && (tr.status === 'PENDING' || tr.status === 'VERIFYING')) {
          ids.push(tr.id);
        }
      }
    }
    return ids;
  }, [items]);

  const handleBulkTrackAction = async (
    trackIds: string[],
    patch: { selected?: boolean; action?: 'archive' | 'restore' },
  ) => {
    if (trackIds.length === 0) return;
    try {
      const res = await api.patchInboxTracks({ trackIds, ...patch });
      setCounts(res.counts);
      onCountsChange?.(res.counts);
      await loadInbox(true);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    }
  };

  const handleItemAction = async (itemId: string, action: 'archive' | 'restore') => {
    try {
      await api.updateInboxItem(itemId, { action });
      await loadInbox(true);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    }
  };

  const handleDeleteItem = async (itemId: string) => {
    try {
      await api.deleteInboxItem(itemId);
      if (lastCreatedId === itemId) setLastCreatedId(null);
      await loadInbox(true);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    }
  };

  const handleRetryItem = async (itemId: string) => {
    try {
      await api.retryInboxItem(itemId);
      await loadInbox(true);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    }
  };

  const handleSaveManualTrack = async (itemId: string) => {
    if (!manualTitle.trim() || !manualArtist.trim()) return;
    setSavingManual(true);
    try {
      const artists = manualArtist
        .split(/[/、,，]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      await api.updateInboxItem(itemId, {
        title: manualTitle.trim(),
        manualTrack: {
          title: manualTitle.trim(),
          artists: artists.length > 0 ? artists : [manualArtist.trim()],
          ...(manualAlbum.trim() ? { album: manualAlbum.trim() } : {}),
        },
      });
      setManualOpenId(null);
      setManualTitle('');
      setManualArtist('');
      setManualAlbum('');
      await loadInbox(true);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setSavingManual(false);
    }
  };

  const openCommitModal = (trackIds: string[]) => {
    const capped = trackIds.slice(0, 500);
    if (capped.length === 0) return;
    setCommitTrackIds(capped);
    setMatchResult(null);
    setChosenCandidateByRow({});
    setNewPlaylistName('');
    commitReqIdRef.current = `inbox-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    setCommitModalOpen(true);
  };

  const handleRunMatch = async () => {
    if (!targetAccountId || commitTrackIds.length === 0) return;
    setMatching(true);
    try {
      const res = await api.matchInboxTracks({
        trackIds: commitTrackIds,
        targetAccountId,
        targetPlaylistId:
          targetPlaylistId && targetPlaylistId !== CREATE_NEW_VALUE ? targetPlaylistId : undefined,
        versionPolicy: 'PREFER_STUDIO',
        useAi: true,
        useMusicBrainz: false,
      });
      setMatchResult(res);
      const initialChoices: Record<string, string> = {};
      for (const item of res.items) {
        if (item.selectedCandidate?.track.trackId) {
          initialChoices[item.inboxTrackId] = item.selectedCandidate.track.trackId;
        } else if (item.status === 'ALREADY_EXISTS' && item.candidates[0]?.track.trackId) {
          initialChoices[item.inboxTrackId] = item.candidates[0].track.trackId;
        }
      }
      setChosenCandidateByRow(initialChoices);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setMatching(false);
    }
  };

  const committablePairs = useMemo(() => {
    if (!matchResult) return [];
    const pairs: Array<{ inboxTrackId: string; targetTrackId: string }> = [];
    for (const item of matchResult.items) {
      const chosenId = chosenCandidateByRow[item.inboxTrackId];
      if (chosenId) {
        pairs.push({ inboxTrackId: item.inboxTrackId, targetTrackId: chosenId });
      }
    }
    return pairs;
  }, [matchResult, chosenCandidateByRow]);

  const handleConfirmCommit = async () => {
    if (!targetAccountId || committablePairs.length === 0) return;
    const isCreatingNew = targetPlaylistId === CREATE_NEW_VALUE;
    if (isCreatingNew && !newPlaylistName.trim()) return;
    setCommitting(true);
    try {
      const res = await api.commitInboxTracks({
        targetAccountId,
        targetPlaylistId: isCreatingNew ? undefined : targetPlaylistId,
        createPlaylistName: isCreatingNew ? newPlaylistName.trim() : undefined,
        keepInInbox: !removeAfterCommit,
        requestId: commitReqIdRef.current,
        items: committablePairs,
      });
      saveRecentTarget({
        accountId: targetAccountId,
        playlistId: res.targetPlaylistId,
        playlistName: res.targetPlaylistName,
      });
      onNotify(res.message);
      setCommitModalOpen(false);
      await loadInbox(true);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setCommitting(false);
    }
  };

  const groupedItems = useMemo(() => {
    const groups: Record<'today' | 'yesterday' | 'earlier', InboxItemDto[]> = {
      today: [],
      yesterday: [],
      earlier: [],
    };
    for (const it of items) {
      groups[getDateBucket(it.createdAt)].push(it);
    }
    return groups;
  }, [items]);

  const renderSavedPlatformsStack = (platforms: Platform[]) => {
    if (!platforms || platforms.length === 0) return null;
    const label = platforms.map((p) => getPlatformLabel(p, isEn)).join(' / ');
    return (
      <span
        className="inline-flex items-center -space-x-1.5 shrink-0"
        title={t('inbox.savedInLibraryTitle', { platforms: label })}
      >
        {platforms.slice(0, 4).map((p) => (
          <span
            key={p}
            className="size-5 rounded-full bg-white dark:bg-zinc-900 ring-1 ring-slate-200 dark:ring-zinc-700 grid place-items-center shadow-2xs"
          >
            <PlatformLogo platform={p} className="size-3.5" />
          </span>
        ))}
      </span>
    );
  };

  const renderTrackStatusPill = (tr: InboxTrackDto) => {
    if (tr.status === 'ADDED') {
      return (
        <Pill tone="success">
          {t('inbox.statusAdded')}
          {tr.committedPlaylistName ? ` · ${tr.committedPlaylistName}` : ''}
        </Pill>
      );
    }
    if (tr.status === 'ALREADY_EXISTS') {
      return (
        <Pill tone="info">
          {t('inbox.statusExists')}
          {tr.committedPlaylistName ? ` · ${tr.committedPlaylistName}` : ''}
        </Pill>
      );
    }
    if (tr.status === 'ARCHIVED') return <Pill tone="neutral">{t('inbox.statusArchived')}</Pill>;
    if (tr.status === 'VERIFYING') return <Pill tone="warning">{t('inbox.statusVerifying')}</Pill>;
    if (tr.status === 'COMMITTING') return <Pill tone="info">{t('inbox.statusCommitting')}</Pill>;
    return null;
  };

  const favoritePlaylists = useMemo(
    () => targetPlaylists.filter((p) => isFavoritePlaylist(p)),
    [targetPlaylists],
  );
  const otherPlaylists = useMemo(
    () => targetPlaylists.filter((p) => !isFavoritePlaylist(p)),
    [targetPlaylists],
  );

  return (
    <div className="space-y-5">
      {/* Unified Quick-Capture Input Card */}
      <Card>
        <CardBody className="space-y-3">
          <Textarea
            rows={2}
            value={captureInput}
            onChange={(e) => setCaptureInput(e.target.value)}
            placeholder={t('inbox.capturePlaceholder')}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && captureInput.trim()) {
                e.preventDefault();
                void handleCapture(false);
              }
            }}
          />
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-zinc-400">
              {lastCreatedId && (
                <button
                  type="button"
                  onClick={() => void handleUndoCapture()}
                  className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                >
                  <Undo2 className="size-3.5" />
                  {t('inbox.undoCapture')}
                </button>
              )}
            </div>
            <div className="flex items-center gap-2">
              {onImmediateImport && (
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={!captureInput.trim() || capturing}
                  onClick={() => onImmediateImport(captureInput.trim())}
                >
                  <Upload className="size-3.5" />
                  {t('inbox.importNowBtn')}
                </Button>
              )}
              <Button
                variant="primary"
                size="sm"
                loading={capturing}
                disabled={!captureInput.trim()}
                onClick={() => void handleCapture(false)}
              >
                {!capturing && <Inbox className="size-3.5" />}
                {capturing ? t('inbox.savingBtn') : t('inbox.saveForLaterBtn')}
              </Button>
            </div>
          </div>

          {duplicateNotice && (
            <AlertBanner
              tone="info"
              title={t('inbox.duplicateToast', { title: duplicateNotice.existingTitle })}
              action={
                <div className="flex items-center gap-1.5">
                  <Button
                    variant="secondary"
                    size="xs"
                    onClick={() => {
                      const id = duplicateNotice.existingItemId;
                      setDuplicateNotice(null);
                      void handleItemAction(id, 'restore');
                    }}
                  >
                    {t('inbox.requeueDuplicate')}
                  </Button>
                  <Button
                    variant="ghost"
                    size="xs"
                    onClick={() => {
                      const input = duplicateNotice.input;
                      setDuplicateNotice(null);
                      void handleCapture(true, input);
                    }}
                  >
                    {t('inbox.duplicateKeepBoth')}
                  </Button>
                </div>
              }
            />
          )}
        </CardBody>
      </Card>

      {/* Filter Toolbar */}
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100/90 dark:bg-zinc-900 border border-slate-200/80 dark:border-zinc-800">
          {(
            [
              { value: 'pending' as InboxFilterBucket, label: t('inbox.bucketPending'), count: counts.pendingItems },
              { value: 'needs_info' as InboxFilterBucket, label: t('inbox.bucketNeedsInfo'), count: counts.needsInfoItems },
              { value: 'processed' as InboxFilterBucket, label: t('inbox.bucketProcessed'), count: counts.processedItems },
            ] as const
          ).map((opt) => {
            const active = bucket === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => setBucket(opt.value)}
                className={cn(
                  'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer',
                  active
                    ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-100 shadow-xs ring-1 ring-slate-200/80 dark:ring-zinc-700'
                    : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200',
                )}
              >
                <span>{opt.label}</span>
                {opt.count > 0 && (
                  <span className="px-1.5 py-0.5 rounded-full text-[10.5px] font-mono bg-slate-200/80 dark:bg-zinc-700 text-slate-700 dark:text-zinc-200 leading-none">
                    {opt.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2 flex-1 sm:flex-initial justify-end">
          <div className="relative flex-1 sm:w-60">
            <Search className="size-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <Input
              size="sm"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder={t('inbox.searchPlaceholder')}
              className="pl-8"
            />
          </div>
          {bucket === 'processed' && counts.processedItems > 0 && (
            <Button
              variant="ghost"
              size="sm"
              onClick={async () => {
                try {
                  const res = await api.clearProcessedInbox();
                  onNotify(t('inbox.clearedProcessedToast', { count: res.deletedItems }));
                  await loadInbox(true);
                } catch (err) {
                  onNotify(err instanceof Error ? err.message : String(err), true);
                }
              }}
            >
              <Trash2 className="size-3.5" />
              {t('inbox.clearProcessed')}
            </Button>
          )}
          <Button variant="ghost" size="sm" iconOnly onClick={() => void loadInbox(false)}>
            <RefreshCw className={cn('size-3.5', loading && 'animate-spin')} />
          </Button>
        </div>
      </div>

      {/* Inbox Items List */}
      {loading && items.length === 0 ? (
        <Card>
          <CardBody className="py-12 flex items-center justify-center gap-2 text-xs text-slate-500 dark:text-zinc-400">
            <Loader2 className="size-4 animate-spin" />
            {t('common.loading')}
          </CardBody>
        </Card>
      ) : items.length === 0 ? (
        <Card>
          <CardBody>
            <EmptyState
              icon={<Inbox className="size-5" />}
              title={bucket === 'pending' ? t('inbox.emptyPendingTitle') : t('inbox.emptyBucketTitle')}
              description={bucket === 'pending' ? t('inbox.emptyPendingDesc') : undefined}
            />
          </CardBody>
        </Card>
      ) : (
        <div className="space-y-5">
          {(
            [
              { key: 'today' as const, label: t('inbox.groupToday') },
              { key: 'yesterday' as const, label: t('inbox.groupYesterday') },
              { key: 'earlier' as const, label: t('inbox.groupEarlier') },
            ] as const
          ).map((grp) => {
            const list = groupedItems[grp.key];
            if (list.length === 0) return null;
            return (
              <section key={grp.key} className="space-y-2.5">
                <h3 className="text-xs font-semibold text-slate-500 dark:text-zinc-400 px-1">
                  {grp.label}
                </h3>
                <div className="space-y-2">
                  {list.map((item) => {
                    const isSingle = item.parseStatus === 'READY' && item.totalTracks === 1;
                    const singleRow = isSingle ? item.tracks[0]! : null;
                    const isExpanded = expandedIds.has(item.id);
                    const isManualOpen = manualOpenId === item.id;
                    const isProcessed = item.parseStatus === 'READY' && item.pendingTracks === 0;

                    return (
                      <Card key={item.id} className="overflow-hidden">
                        {/* Card Header / Single Row */}
                        <div className="px-4 py-3 flex items-center justify-between gap-3 flex-wrap sm:flex-nowrap">
                          <div className="flex items-center gap-3 min-w-0 flex-1">
                            {isSingle && singleRow ? (
                              <>
                                {!isProcessed && (
                                  <input
                                    type="checkbox"
                                    checked={singleRow.selected}
                                    onChange={(e) =>
                                      void toggleTrackSelected(item, singleRow, e.target.checked)
                                    }
                                    className="rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer shrink-0"
                                  />
                                )}
                                <button
                                  type="button"
                                  onClick={() => void handlePreviewTrack(singleRow)}
                                  className="size-8 rounded-lg bg-slate-100 dark:bg-zinc-800 hover:bg-blue-50 dark:hover:bg-blue-950/50 text-slate-700 dark:text-zinc-200 grid place-items-center shrink-0 cursor-pointer"
                                  title={t('reviews.playPreview')}
                                >
                                  {loadingPreviewTrackId === singleRow.id ? (
                                    <Loader2 className="size-3.5 animate-spin" />
                                  ) : playingTrackId === singleRow.id ? (
                                    <Pause className="size-3.5 text-blue-600 dark:text-blue-400" />
                                  ) : (
                                    <Play className="size-3.5" />
                                  )}
                                </button>
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-2 flex-wrap">
                                    <span className="text-[13.5px] font-medium text-slate-900 dark:text-zinc-100 truncate">
                                      {singleRow.track.title}
                                    </span>
                                    <span className="text-xs text-slate-500 dark:text-zinc-400 truncate">
                                      {singleRow.track.artists.join(' / ')}
                                    </span>
                                    {singleRow.track.durationMs && (
                                      <span className="text-[11px] font-mono text-slate-400 dark:text-zinc-500">
                                        {formatDuration(singleRow.track.durationMs)}
                                      </span>
                                    )}
                                    {renderTrackStatusPill(singleRow)}
                                  </div>
                                  {singleRow.lastError && (
                                    <p className="text-xs text-rose-600 dark:text-rose-400 mt-0.5 truncate">
                                      {singleRow.lastError}
                                    </p>
                                  )}
                                </div>
                              </>
                            ) : (
                              <>
                                {item.parseStatus === 'READY' && item.totalTracks > 1 ? (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setExpandedIds((prev) => {
                                        const next = new Set(prev);
                                        if (next.has(item.id)) next.delete(item.id);
                                        else next.add(item.id);
                                        return next;
                                      })
                                    }
                                    className="size-7 rounded-lg hover:bg-slate-100 dark:hover:bg-zinc-800 grid place-items-center text-slate-500 shrink-0 cursor-pointer"
                                  >
                                    {isExpanded ? (
                                      <ChevronDown className="size-4" />
                                    ) : (
                                      <ChevronRight className="size-4" />
                                    )}
                                  </button>
                                ) : (
                                  <span className="size-7 rounded-lg bg-slate-100 dark:bg-zinc-800 grid place-items-center text-slate-500 shrink-0">
                                    {item.parseStatus === 'PARSING' ? (
                                      <Loader2 className="size-3.5 animate-spin text-blue-600" />
                                    ) : (
                                      <Music2 className="size-3.5" />
                                    )}
                                  </span>
                                )}
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-2 flex-wrap">
                                    <span className="text-[13.5px] font-medium text-slate-900 dark:text-zinc-100 truncate">
                                      {item.title}
                                    </span>
                                    {item.parseStatus === 'PARSING' && (
                                      <Pill tone="info">{t('inbox.parsingBadge')}</Pill>
                                    )}
                                    {item.parseStatus === 'NEEDS_INFO' && (
                                      <Pill tone="warning">{t('inbox.needsInfoBadge')}</Pill>
                                    )}
                                    {item.totalTracks > 1 && (
                                      <Pill tone="neutral" mono>
                                        {t('inbox.tracksCountBadge', { count: item.totalTracks })}
                                      </Pill>
                                    )}
                                  </div>
                                  {item.parseError && (
                                    <p className="text-xs text-amber-700 dark:text-amber-300 mt-0.5 line-clamp-1">
                                      {item.parseError}
                                    </p>
                                  )}
                                  {item.totalTracks > 1 && (item.selectedTracks > 0 || item.lastViewedIndex > 0) && (
                                    <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
                                      {item.lastViewedIndex > 0
                                        ? t('inbox.selectedProgressHint', {
                                            selected: item.selectedTracks,
                                            pos: item.lastViewedIndex,
                                          })
                                        : t('inbox.selectedOnlyHint', {
                                            selected: item.selectedTracks,
                                          })}
                                    </p>
                                  )}
                                </div>
                              </>
                            )}
                          </div>

                          {/* Right meta & actions */}
                          <div className="flex items-center gap-2 shrink-0 flex-wrap">
                            {isSingle && singleRow && renderSavedPlatformsStack(singleRow.savedPlatforms)}
                            {item.sourcePlatform && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 dark:bg-zinc-800 text-[11.5px] text-slate-600 dark:text-zinc-300">
                                <PlatformLogo platform={item.sourcePlatform} className="size-3.5" />
                                {item.sourcePlatform === 'qishui'
                                  ? t('transfer.qishuiMusic')
                                  : getPlatformLabel(item.sourcePlatform, isEn)}
                              </span>
                            )}
                            {item.sourceUrl && (
                              <a
                                href={item.sourceUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="size-7 rounded-lg inline-grid place-items-center text-slate-400 hover:text-slate-700 dark:hover:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-800"
                              >
                                <ExternalLink className="size-3.5" />
                              </a>
                            )}

                            {item.parseStatus === 'NEEDS_INFO' && (
                              <>
                                <Button
                                  variant="secondary"
                                  size="xs"
                                  onClick={() => {
                                    setManualOpenId(isManualOpen ? null : item.id);
                                    setManualTitle(item.title || '');
                                    setManualArtist('');
                                    setManualAlbum('');
                                  }}
                                >
                                  {t('inbox.manualFillBtn')}
                                </Button>
                                {item.sourceUrl && (
                                  <Button
                                    variant="ghost"
                                    size="xs"
                                    onClick={() => void handleRetryItem(item.id)}
                                  >
                                    <RefreshCw className="size-3" />
                                    {t('inbox.retryParseBtn')}
                                  </Button>
                                )}
                              </>
                            )}

                            {isSingle && singleRow && (
                              <Button
                                variant={isProcessed ? 'secondary' : 'primary'}
                                size="xs"
                                onClick={() => openCommitModal([singleRow.id])}
                              >
                                <ListPlus className="size-3.5" />
                                {t('inbox.addToPlaylistBtn')}
                              </Button>
                            )}

                            {item.parseStatus === 'READY' && item.totalTracks > 1 && (
                              <Button
                                variant="secondary"
                                size="xs"
                                onClick={() =>
                                  setExpandedIds((prev) => {
                                    const next = new Set(prev);
                                    if (next.has(item.id)) next.delete(item.id);
                                    else next.add(item.id);
                                    return next;
                                  })
                                }
                              >
                                {isExpanded ? t('inbox.collapsePickBtn') : t('inbox.expandPickBtn')}
                              </Button>
                            )}

                            {item.parseStatus === 'READY' && (
                              <Button
                                variant="ghost"
                                size="xs"
                                iconOnly
                                title={isProcessed ? t('inbox.restoreBtn') : t('inbox.archiveBtn')}
                                onClick={() =>
                                  void handleItemAction(item.id, isProcessed ? 'restore' : 'archive')
                                }
                              >
                                {isProcessed ? (
                                  <RotateCcw className="size-3.5" />
                                ) : (
                                  <Archive className="size-3.5" />
                                )}
                              </Button>
                            )}

                            <Button
                              variant="ghost"
                              size="xs"
                              iconOnly
                              title={t('common.delete')}
                              onClick={() => void handleDeleteItem(item.id)}
                            >
                              <Trash2 className="size-3.5 text-slate-400 hover:text-rose-500" />
                            </Button>
                          </div>
                        </div>

                        {/* Inline Manual Fill Form for NEEDS_INFO */}
                        {isManualOpen && (
                          <div className="px-4 py-3 border-t border-slate-100 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-950/50">
                            <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                              <Input
                                size="sm"
                                value={manualTitle}
                                onChange={(e) => setManualTitle(e.target.value)}
                                placeholder={t('inbox.manualTitlePlaceholder')}
                              />
                              <Input
                                size="sm"
                                value={manualArtist}
                                onChange={(e) => setManualArtist(e.target.value)}
                                placeholder={t('inbox.manualArtistPlaceholder')}
                              />
                              <Input
                                size="sm"
                                value={manualAlbum}
                                onChange={(e) => setManualAlbum(e.target.value)}
                                placeholder={t('inbox.manualAlbumPlaceholder')}
                              />
                              <Button
                                variant="primary"
                                size="sm"
                                loading={savingManual}
                                disabled={!manualTitle.trim() || !manualArtist.trim()}
                                onClick={() => void handleSaveManualTrack(item.id)}
                              >
                                <Check className="size-3.5" />
                                {t('inbox.saveManualBtn')}
                              </Button>
                            </div>
                          </div>
                        )}

                        {/* Expanded Multi-Track List */}
                        {isExpanded && item.totalTracks > 1 && (
                          <div className="border-t border-slate-100 dark:border-zinc-800 bg-slate-50/40 dark:bg-zinc-950/40">
                            <div className="px-4 py-2 flex items-center justify-between gap-2 border-b border-slate-100 dark:border-zinc-800/80 text-xs">
                              <div className="flex items-center gap-2">
                                <Button
                                  variant="ghost"
                                  size="xs"
                                  onClick={() => void selectPendingInCard(item, 500)}
                                >
                                  {item.pendingTracks > 500
                                    ? t('inbox.selectNextBatch', { count: 500 })
                                    : t('inbox.selectAllPending')}
                                </Button>
                                {item.pendingTracks > 500 && (
                                  <span className="text-[11px] text-slate-400 dark:text-zinc-500">
                                    {t('inbox.batchLimitHint')}
                                  </span>
                                )}
                              </div>
                              {item.selectedTracks > 0 && (
                                <Button
                                  variant="primary"
                                  size="xs"
                                  onClick={() =>
                                    openCommitModal(
                                      item.tracks
                                        .filter((tr) => tr.selected && (tr.status === 'PENDING' || tr.status === 'VERIFYING'))
                                        .map((tr) => tr.id),
                                    )
                                  }
                                >
                                  <ListPlus className="size-3.5" />
                                  {t('inbox.addToPlaylistBtn')} ({item.selectedTracks})
                                </Button>
                              )}
                            </div>

                            <div className="divide-y divide-slate-100 dark:divide-zinc-800/70 max-h-[420px] overflow-y-auto">
                              {item.tracks.map((tr) => {
                                const rowProcessed =
                                  tr.status === 'ADDED' ||
                                  tr.status === 'ALREADY_EXISTS' ||
                                  tr.status === 'ARCHIVED';
                                return (
                                  <div
                                    key={tr.id}
                                    className={cn(
                                      'px-4 py-2 flex items-center justify-between gap-3 text-xs hover:bg-white/70 dark:hover:bg-zinc-900/60',
                                      rowProcessed && 'opacity-60',
                                    )}
                                  >
                                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                                      <input
                                        type="checkbox"
                                        disabled={rowProcessed}
                                        checked={tr.selected}
                                        onChange={(e) =>
                                          void toggleTrackSelected(item, tr, e.target.checked)
                                        }
                                        className="rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer shrink-0"
                                      />
                                      <span className="w-6 font-mono text-[11px] text-slate-400 dark:text-zinc-500 text-right shrink-0">
                                        {tr.sourceIndex + 1}
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() => void handlePreviewTrack(tr)}
                                        className="size-6 rounded-md bg-slate-100 dark:bg-zinc-800 hover:bg-blue-50 dark:hover:bg-blue-950/50 text-slate-600 dark:text-zinc-300 grid place-items-center shrink-0 cursor-pointer"
                                      >
                                        {loadingPreviewTrackId === tr.id ? (
                                          <Loader2 className="size-3 animate-spin" />
                                        ) : playingTrackId === tr.id ? (
                                          <Pause className="size-3 text-blue-600" />
                                        ) : (
                                          <Play className="size-3" />
                                        )}
                                      </button>
                                      <div className="min-w-0 flex-1">
                                        <div className="flex items-center gap-1.5 flex-wrap">
                                          <span className="font-medium text-slate-800 dark:text-zinc-100 truncate">
                                            {tr.track.title}
                                          </span>
                                          <span className="text-slate-500 dark:text-zinc-400 truncate">
                                            {tr.track.artists.join(' / ')}
                                          </span>
                                          {renderTrackStatusPill(tr)}
                                        </div>
                                      </div>
                                    </div>
                                    <div className="flex items-center gap-2 shrink-0">
                                      {renderSavedPlatformsStack(tr.savedPlatforms)}
                                      {tr.track.durationMs && (
                                        <span className="font-mono text-[11px] text-slate-400 dark:text-zinc-500">
                                          {formatDuration(tr.track.durationMs)}
                                        </span>
                                      )}
                                      {tr.track.externalUrl && (
                                        <a
                                          href={tr.track.externalUrl}
                                          target="_blank"
                                          rel="noreferrer"
                                          className="text-slate-400 hover:text-slate-700 dark:hover:text-zinc-200"
                                        >
                                          <ExternalLink className="size-3" />
                                        </a>
                                      )}
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        )}
                      </Card>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      )}

      {/* Sticky Cross-Card Selection Bar */}
      {counts.selectedTracks > 0 && (
        <div className="sticky bottom-4 z-20 rounded-xl bg-slate-900/95 dark:bg-zinc-900/95 text-white border border-slate-700/80 shadow-lg px-4 py-3 flex items-center justify-between gap-3 flex-wrap backdrop-blur-xs">
          <div className="text-xs font-medium flex items-center gap-2">
            <CheckCircle2 className="size-4 text-blue-400 shrink-0" />
            <span>
              {t('inbox.selectionSummary', {
                tracks: counts.selectedTracks,
                items: counts.selectedItems,
              })}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <Button
              variant="ghost"
              size="xs"
              className="text-slate-300 hover:text-white hover:bg-white/10"
              onClick={() => void handleBulkTrackAction(selectedTrackIdsAcrossItems, { selected: false })}
            >
              {t('inbox.clearSelection')}
            </Button>
            <Button
              variant="secondary"
              size="xs"
              onClick={() => void handleBulkTrackAction(selectedTrackIdsAcrossItems, { action: 'archive' })}
            >
              <Archive className="size-3.5" />
              {t('inbox.archiveBtn')}
            </Button>
            <Button
              variant="primary"
              size="xs"
              onClick={() => openCommitModal(selectedTrackIdsAcrossItems)}
            >
              <ListPlus className="size-3.5" />
              {t('inbox.addToPlaylistBtn')}
            </Button>
          </div>
        </div>
      )}

      {/* Add to Target Playlist Modal */}
      <Modal
        open={commitModalOpen}
        onClose={() => !committing && setCommitModalOpen(false)}
        title={t('inbox.commitModalTitle')}
        description={t('inbox.commitModalDesc', { count: commitTrackIds.length })}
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

              <div className="flex items-center justify-between gap-3 flex-wrap pt-1">
                <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-zinc-300">
                  <Switch checked={removeAfterCommit} onChange={setRemoveAfterCommit} />
                  <span>{t('inbox.removeAfterCommitLabel')}</span>
                </div>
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
                    {matchResult.items.map((item: InboxMatchItemDto) => {
                      const chosenId = chosenCandidateByRow[item.inboxTrackId] ?? '';
                      return (
                        <div key={item.inboxTrackId} className="px-3.5 py-2.5 space-y-1.5 text-xs">
                          <div className="flex items-center justify-between gap-2">
                            <div className="min-w-0">
                              <span className="font-medium text-slate-900 dark:text-zinc-100">
                                {item.input.title}
                              </span>
                              <span className="text-slate-500 dark:text-zinc-400 ml-1.5">
                                {item.input.artists.join(' / ')}
                              </span>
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
                                  setChosenCandidateByRow((prev) => ({
                                    ...prev,
                                    [item.inboxTrackId]: e.target.value,
                                  }))
                                }
                              >
                                <option value="">{t('inbox.skipTrackOption')}</option>
                                {item.candidates.slice(0, 5).map((cand) => (
                                  <option key={cand.track.trackId} value={cand.track.trackId}>
                                    {cand.track.title} · {cand.track.artists.join(' / ')} ({Math.round(cand.score * 100)}%)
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
                        committablePairs.length === 0 ||
                        (targetPlaylistId === CREATE_NEW_VALUE && !newPlaylistName.trim())
                      }
                      onClick={() => void handleConfirmCommit()}
                    >
                      {!committing && <Plus className="size-3.5" />}
                      {committing
                        ? t('inbox.committingBtn')
                        : t('inbox.confirmCommitBtn', { count: committablePairs.length })}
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
