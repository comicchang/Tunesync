import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Disc3,
  FileText,
  Loader2,
  Pause,
  Play,
  Star,
  Tag,
  X,
} from 'lucide-react';
import type {
  CanonicalTrack,
  LibraryAlbumSummaryDto,
  LibraryArtistSummaryDto,
  LibraryTrackDto,
  Platform,
  TrackDecade,
  TrackVersionType,
} from '@tunesync/shared';
import { formatDuration } from './Badges';
import { ArtistVinylEmblem, LibraryShelfEmblem } from './EmptyIllustrations';
import { PlatformLogo } from './PlatformLogos';
import {
  VinylSleeveThumb,
  getVinylLabelBackground,
} from './TactileRecordPrimitives';
import { TrackOpenLinks } from './TrackOpenLinks';
import { AudioEqualizer, Card, EmptyState, cn } from './ui';
import { useI18n } from '../lib/i18n';

function PlatformIconRow({
  platforms,
  getPlatformName,
}: {
  platforms: Platform[];
  getPlatformName: (p: Platform) => string;
}) {
  const visible = platforms.slice(0, 5);
  const overflow = platforms.length - visible.length;
  return (
    <div className="inline-flex items-center -space-x-1.5 shrink-0">
      {visible.map((p) => (
        <span
          key={p}
          title={getPlatformName(p)}
          className="inline-flex items-center justify-center size-5 rounded-full bg-white dark:bg-zinc-900 ring-2 ring-white dark:ring-zinc-900 border border-stone-200/90 dark:border-zinc-700/90"
        >
          <PlatformLogo platform={p} className="size-3" />
        </span>
      ))}
      {overflow > 0 && (
        <span className="inline-flex items-center justify-center h-5 min-w-5 px-1 rounded-full bg-stone-100 dark:bg-zinc-800 ring-2 ring-white dark:ring-zinc-900 border border-stone-200 dark:border-zinc-700 text-[9.5px] font-mono text-stone-600 dark:text-zinc-300">
          +{overflow}
        </span>
      )}
    </div>
  );
}

/**
 * Tactile grooved vinyl disc with a dedicated real artist portrait center label
 * (never falls back to album cover; falls back cleanly to pressed monogram label).
 * Spins smoothly via `.group:hover .ts-vinyl-rotor` or continuously when `spinning`.
 */
function ArtistSpinningDisc({
  avatarUrl,
  name,
  size = 'md',
  spinning = false,
  highlighted = false,
}: {
  avatarUrl?: string | null;
  name: string;
  size?: 'md' | 'lg';
  spinning?: boolean;
  highlighted?: boolean;
}) {
  const [failed, setFailed] = useState(false);
  const activeSrc = avatarUrl && !failed ? avatarUrl : undefined;
  const initial = (name.trim().charAt(0) || '?').toUpperCase();
  const discDim = size === 'lg' ? 'size-[78px]' : 'size-[66px]';
  const labelDim = size === 'lg' ? 'size-[48px]' : 'size-[40px]';

  return (
    <div className={cn('relative shrink-0', discDim)}>
      <div
        className={cn(
          'ts-vinyl-disc ts-vinyl-rotor w-full h-full grid place-items-center shadow-[0_6px_14px_rgba(0,0,0,0.24)] transition-shadow duration-200',
          spinning && 'ts-vinyl-playing',
          highlighted && 'ring-2 ring-[#d85a2b]/85 shadow-[0_6px_18px_rgba(216,90,43,0.28)]',
        )}
      >
        <div
          className={cn(
            'relative rounded-full overflow-hidden ring-1 ring-black/65 grid place-items-center',
            labelDim,
          )}
          style={activeSrc ? undefined : { background: getVinylLabelBackground(name) }}
        >
          {activeSrc ? (
            <img
              src={activeSrc}
              alt={name}
              loading="lazy"
              decoding="async"
              referrerPolicy="no-referrer"
              onError={() => setFailed(true)}
              className="size-full object-cover"
            />
          ) : (
            <span className="text-[14px] font-bold text-white/95 tracking-tight select-none">
              {initial}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * Smooth horizontal album filter strip inside an expanded Artist Dossier:
 * - Uniform border & font-weight in active/inactive states (0px width shift on click)
 * - Clicking any album pill smoothly scrolls it toward center (revealing neighbors)
 * - Subtle left/right chevron buttons appear automatically whenever overflow exists
 */
function ArtistAlbumFilterStrip({
  totalTracks,
  albums,
  selectedAlbum,
  onSelectAlbum,
}: {
  totalTracks: number;
  albums: Array<{ album: string; coverUrl?: string; count: number }>;
  selectedAlbum: string;
  onSelectAlbum: (album: string) => void;
}) {
  const { t } = useI18n();
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const [canLeft, setCanLeft] = useState(false);
  const [canRight, setCanRight] = useState(false);

  const syncScrollEdges = () => {
    const el = scrollerRef.current;
    if (!el) return;
    setCanLeft(el.scrollLeft > 4);
    setCanRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
  };

  useEffect(() => {
    syncScrollEdges();
    const el = scrollerRef.current;
    if (!el) return;
    const ro = new ResizeObserver(syncScrollEdges);
    ro.observe(el);
    return () => ro.disconnect();
  }, [albums.length]);

  const scrollByStep = (delta: number) => {
    const el = scrollerRef.current;
    if (!el) return;
    el.scrollBy({ left: delta, behavior: 'smooth' });
  };

  const scrollPillIntoComfortZone = (targetEl: HTMLElement) => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    const scrollerRect = scroller.getBoundingClientRect();
    const itemRect = targetEl.getBoundingClientRect();
    const itemCenter = itemRect.left - scrollerRect.left + scroller.scrollLeft + itemRect.width / 2;
    const desiredLeft = Math.max(0, itemCenter - scroller.clientWidth / 2);
    scroller.scrollTo({ left: desiredLeft, behavior: 'smooth' });
  };

  return (
    <div className="relative bg-stone-50/90 dark:bg-zinc-950/65 border-b border-stone-100 dark:border-zinc-800">
      <div
        ref={scrollerRef}
        onScroll={syncScrollEdges}
        onWheel={(e) => {
          const el = scrollerRef.current;
          if (!el || el.scrollWidth <= el.clientWidth) return;
          if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
            e.preventDefault();
            el.scrollLeft += e.deltaY;
          }
        }}
        className="ts-scrollbar-none px-5 py-2.5 flex items-center gap-2 overflow-x-auto"
      >
        <button
          type="button"
          onClick={(e) => {
            onSelectAlbum('');
            scrollPillIntoComfortZone(e.currentTarget);
          }}
          className={cn(
            'inline-flex items-center gap-1.5 h-8 px-3 rounded-xl text-xs font-medium border whitespace-nowrap transition-colors cursor-pointer shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#d85a2b]/30',
            selectedAlbum === ''
              ? 'bg-stone-900 text-white border-stone-900 dark:bg-zinc-100 dark:text-zinc-900 dark:border-zinc-100'
              : 'bg-white dark:bg-zinc-900 text-stone-600 dark:text-zinc-300 border-stone-200/90 dark:border-zinc-800 hover:border-stone-400',
          )}
        >
          <Disc3 className="size-3.5" aria-hidden="true" />
          <span>{t('library.trackCountShort', { count: totalTracks })}</span>
        </button>

        {albums.map((alb) => {
          const active = selectedAlbum === alb.album;
          return (
            <button
              key={alb.album}
              type="button"
              onClick={(e) => {
                onSelectAlbum(active ? '' : alb.album);
                scrollPillIntoComfortZone(e.currentTarget);
              }}
              className={cn(
                'inline-flex items-center gap-2 h-8 pl-1 pr-2.5 rounded-xl text-xs font-medium border whitespace-nowrap transition-colors cursor-pointer shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#d85a2b]/30',
                active
                  ? 'bg-stone-900 text-white border-stone-900 dark:bg-zinc-100 dark:text-zinc-900 dark:border-zinc-100'
                  : 'bg-white dark:bg-zinc-900 text-stone-700 dark:text-zinc-300 border-stone-200/90 dark:border-zinc-800 hover:border-stone-400',
              )}
            >
              <span className="size-6 rounded-lg overflow-hidden bg-stone-200 dark:bg-zinc-800 shrink-0 grid place-items-center">
                {alb.coverUrl ? (
                  <img
                    src={alb.coverUrl}
                    alt=""
                    loading="lazy"
                    referrerPolicy="no-referrer"
                    className="size-full object-cover" decoding="async"
                  />
                ) : (
                  <Disc3 className="size-3 text-stone-400" />
                )}
              </span>
              <span className="max-w-[140px] truncate">{alb.album}</span>
              <span
                className={cn(
                  'text-[10.5px] font-mono tabular-nums',
                  active ? 'opacity-70' : 'text-stone-400 dark:text-zinc-500',
                )}
              >
                {alb.count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Left Scroll Nudge Button */}
      {canLeft && (
        <div className="pointer-events-none absolute inset-y-0 left-0 w-12 bg-gradient-to-r from-stone-50 via-stone-50/85 to-transparent dark:from-zinc-950 dark:via-zinc-950/85 flex items-center pl-2">
          <button
            type="button"
            onClick={() => scrollByStep(-260)}
            aria-label="Scroll left"
            className="pointer-events-auto size-6.5 rounded-full bg-white dark:bg-zinc-800 border border-stone-200/90 dark:border-zinc-700 text-stone-600 dark:text-zinc-300 hover:text-stone-950 dark:hover:text-white shadow-xs grid place-items-center cursor-pointer transition-colors"
          >
            <ChevronLeft className="size-3.5" />
          </button>
        </div>
      )}

      {/* Right Scroll Nudge Button */}
      {canRight && (
        <div className="pointer-events-none absolute inset-y-0 right-0 w-12 bg-gradient-to-l from-stone-50 via-stone-50/85 to-transparent dark:from-zinc-950 dark:via-zinc-950/85 flex items-center justify-end pr-2">
          <button
            type="button"
            onClick={() => scrollByStep(260)}
            aria-label="Scroll right"
            className="pointer-events-auto size-6.5 rounded-full bg-white dark:bg-zinc-800 border border-stone-200/90 dark:border-zinc-700 text-stone-600 dark:text-zinc-300 hover:text-stone-950 dark:hover:text-white shadow-xs grid place-items-center cursor-pointer transition-colors"
          >
            <ChevronRight className="size-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}

/** Matches Tailwind's `grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4`. */
function useArtistGridCols(): number {
  const compute = () => {
    if (typeof window === 'undefined') return 4;
    if (window.matchMedia('(min-width: 1280px)').matches) return 4;
    if (window.matchMedia('(min-width: 1024px)').matches) return 3;
    if (window.matchMedia('(min-width: 640px)').matches) return 2;
    return 1;
  };
  const [cols, setCols] = useState<number>(compute);
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const queries = [
      window.matchMedia('(min-width: 1280px)'),
      window.matchMedia('(min-width: 1024px)'),
      window.matchMedia('(min-width: 640px)'),
    ];
    const onChange = () => setCols(compute());
    for (const mq of queries) mq.addEventListener('change', onChange);
    return () => {
      for (const mq of queries) mq.removeEventListener('change', onChange);
    };
  }, []);
  return cols;
}

export interface LibraryArtistsGridProps {
  items: LibraryArtistSummaryDto[];
  getPlatformName: (p: Platform) => string;
  expandedArtist: LibraryArtistSummaryDto | null;
  expandedArtistTracks: LibraryTrackDto[];
  loadingExpandedArtist: boolean;
  onToggleExpandArtist: (artist: LibraryArtistSummaryDto | null) => void;
  playerTrackKey?: string | null;
  isPlaying?: boolean;
  previewLoadingKey?: string | null;
  onPreviewTrack?: (track: LibraryTrackDto) => void;
  onOpenLyrics?: (track: LibraryTrackDto) => void;
  onToggleStarTrack?: (track: LibraryTrackDto) => void;
  organizing?: boolean;
  getVersionLabel?: (version: TrackVersionType) => string;
  toCanonicalTrack?: (track: LibraryTrackDto) => CanonicalTrack;
}

export function LibraryArtistsGrid({
  items,
  getPlatformName,
  expandedArtist,
  expandedArtistTracks,
  loadingExpandedArtist,
  onToggleExpandArtist,
  playerTrackKey,
  isPlaying = false,
  previewLoadingKey,
  onPreviewTrack,
  onOpenLyrics,
  onToggleStarTrack,
  organizing = false,
  getVersionLabel,
  toCanonicalTrack,
}: LibraryArtistsGridProps) {
  const { t } = useI18n();
  const cols = useArtistGridCols();
  const drawerRefs = useRef<Record<number, HTMLDivElement | null>>({});
  const [cachedRowArtists, setCachedRowArtists] = useState<
    Record<number, { artist: LibraryArtistSummaryDto; colIdx: number }>
  >({});
  const [selectedAlbumFilter, setSelectedAlbumFilter] = useState<string>('');
  const [showAllArtistTracks, setShowAllArtistTracks] = useState(false);

  const rows = useMemo(() => {
    const out: LibraryArtistSummaryDto[][] = [];
    for (let i = 0; i < items.length; i += cols) {
      out.push(items.slice(i, i + cols));
    }
    return out;
  }, [items, cols]);

  const expandedPos = useMemo(() => {
    if (!expandedArtist) return null;
    const idx = items.findIndex((it) => it.artist === expandedArtist.artist);
    if (idx < 0) return null;
    return {
      rowIdx: Math.floor(idx / cols),
      colIdx: idx % cols,
    };
  }, [items, expandedArtist, cols]);

  // Reset per-artist album filter & expand toggle whenever switching expanded artist
  useEffect(() => {
    setSelectedAlbumFilter('');
    setShowAllArtistTracks(false);
  }, [expandedArtist?.artist]);

  useEffect(() => {
    if (!expandedArtist || !expandedPos) return;
    setCachedRowArtists((prev) => ({
      ...prev,
      [expandedPos.rowIdx]: { artist: expandedArtist, colIdx: expandedPos.colIdx },
    }));
  }, [expandedArtist, expandedPos]);

  useEffect(() => {
    if (!expandedArtist) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onToggleExpandArtist(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [expandedArtist, onToggleExpandArtist]);

  const artistAlbums = useMemo(() => {
    const map = new Map<string, { album: string; coverUrl?: string; count: number }>();
    for (const tr of expandedArtistTracks) {
      const alb = tr.album?.trim();
      if (!alb) continue;
      const existing = map.get(alb);
      if (existing) {
        existing.count += 1;
        if (!existing.coverUrl && tr.coverUrl) existing.coverUrl = tr.coverUrl;
      } else {
        map.set(alb, { album: alb, coverUrl: tr.coverUrl, count: 1 });
      }
    }
    return Array.from(map.values()).sort((a, b) => b.count - a.count);
  }, [expandedArtistTracks]);

  const visibleTracks = useMemo(() => {
    if (!selectedAlbumFilter) return expandedArtistTracks;
    return expandedArtistTracks.filter((tr) => (tr.album?.trim() ?? '') === selectedAlbumFilter);
  }, [expandedArtistTracks, selectedAlbumFilter]);

  if (items.length === 0) {
    return (
      <Card padded>
        <EmptyState
          illustration={<ArtistVinylEmblem />}
          title={t('library.emptyArtistsTitle')}
          description={t('library.emptyArtistsDesc')}
        />
      </Card>
    );
  }

  return (
    <div className="space-y-4 animate-ts-page">
      {rows.map((rowItems, rowIdx) => {
        const isRowOpen = expandedPos?.rowIdx === rowIdx && Boolean(expandedArtist);
        const panelSnapshot = isRowOpen
          ? { artist: expandedArtist!, colIdx: expandedPos!.colIdx }
          : cachedRowArtists[rowIdx] ?? null;
        const notchPercent = panelSnapshot
          ? ((panelSnapshot.colIdx + 0.5) / cols) * 100
          : 50;
        const isArtistPlaying = Boolean(
          isPlaying &&
            playerTrackKey &&
            isRowOpen &&
            expandedArtistTracks.some((tr) => tr.cacheKey === playerTrackKey),
        );
        const firstPlayableTrack = visibleTracks[0] ?? expandedArtistTracks[0] ?? null;
        const bannerHeroImg = panelSnapshot?.artist.avatarUrl;

        const displayedTracks =
          selectedAlbumFilter || showAllArtistTracks
            ? visibleTracks
            : visibleTracks.slice(0, 12);
        const hiddenTrackCount = Math.max(0, visibleTracks.length - displayedTracks.length);

        return (
          <div key={`artist-row-${rowIdx}`}>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
              {rowItems.map((item) => {
                const isSelected = expandedArtist?.artist === item.artist;

                return (
                  <button
                    key={item.artist}
                    type="button"
                    aria-expanded={isSelected}
                    onClick={() => onToggleExpandArtist(isSelected ? null : item)}
                    className={cn(
                      'text-left group rounded-2xl border bg-white dark:bg-zinc-900 transition-all duration-200 overflow-hidden flex flex-col cursor-pointer',
                      isSelected
                        ? 'border-[#d85a2b]/75 dark:border-[#e26d3f]/75 shadow-[0_10px_28px_rgba(216,90,43,0.1)] -translate-y-0.5'
                        : 'border-stone-200/90 dark:border-zinc-800 hover:border-stone-400/90 dark:hover:border-zinc-600 shadow-[0_2px_10px_rgba(0,0,0,0.025)] hover:shadow-[0_10px_26px_rgba(0,0,0,0.065)] hover:-translate-y-0.5',
                    )}
                  >
                    {/* Top Record-Store Divider Header */}
                    <div className="relative px-4 pt-4 pb-3.5 border-b border-stone-100 dark:border-zinc-800/80 overflow-hidden">
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_85%_95%_at_18%_0%,rgba(216,90,43,0.08),transparent_68%)] dark:bg-[radial-gradient(ellipse_85%_95%_at_18%_0%,rgba(226,109,63,0.14),transparent_68%)]"
                      />
                      <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-stone-50/60 via-white/75 to-white dark:from-zinc-800/35 dark:via-zinc-900/80 dark:to-zinc-900" />

                      <div className="relative z-10 flex items-center gap-3.5 min-w-0">
                        <ArtistSpinningDisc
                          key={`${item.artist}:${item.avatarUrl ?? ''}`}
                          avatarUrl={item.avatarUrl}
                          name={item.artist}
                          spinning={isSelected}
                          highlighted={isSelected}
                        />

                        <div className="min-w-0 flex-1 space-y-1">
                          <div
                            title={item.artist}
                            className={cn(
                              'text-[15px] font-bold leading-snug truncate transition-colors',
                              isSelected
                                ? 'text-[#b9481d] dark:text-[#ee8358]'
                                : 'text-stone-900 dark:text-zinc-100',
                            )}
                          >
                            {item.artist}
                          </div>
                          <div className="flex items-center gap-1.5 text-[11.5px] font-mono text-stone-500 dark:text-zinc-400 tabular-nums">
                            <span>{t('library.trackCountShort', { count: item.trackCount })}</span>
                            {item.albumCount > 0 && (
                              <>
                                <span className="text-stone-300 dark:text-zinc-700">·</span>
                                <span>{t('library.albumCount', { count: item.albumCount })}</span>
                              </>
                            )}
                          </div>

                          {item.tags.length > 0 && (
                            <div className="flex items-center gap-1 flex-wrap pt-0.5">
                              {item.tags.slice(0, 2).map((tag) => (
                                <span
                                  key={tag}
                                  className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-stone-100/95 dark:bg-zinc-800 text-stone-600 dark:text-zinc-300 text-[10px] leading-none"
                                >
                                  <Tag className="size-2.5 opacity-60" aria-hidden="true" />
                                  {tag}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Bottom Archival Notes & Platform Footer */}
                    <div className="px-4 py-3 flex flex-col gap-3 flex-1 bg-white dark:bg-zinc-900">
                      {item.sampleTracks.length > 0 && (
                        <p className="border-l-2 border-stone-200 dark:border-zinc-700 pl-2.5 text-[11.5px] text-stone-500 dark:text-zinc-400 line-clamp-1">
                          {item.sampleTracks.join(' · ')}
                        </p>
                      )}

                      <div className="mt-auto flex items-center justify-between gap-2 pt-0.5">
                        <PlatformIconRow
                          platforms={item.platforms}
                          getPlatformName={getPlatformName}
                        />

                        <div className="flex items-center gap-2 text-[11px] font-mono tabular-nums">
                          {item.starredCount > 0 && (
                            <span className="inline-flex items-center gap-0.5 text-amber-600 dark:text-amber-400 font-medium">
                              <Star className="size-3 fill-current" aria-hidden="true" />
                              {item.starredCount}
                            </span>
                          )}
                          {item.missingTargetCount > 0 && (
                            <span className="px-1.5 py-0.5 rounded bg-stone-100 dark:bg-zinc-800 text-stone-500 dark:text-zinc-400 text-[10px] font-sans font-medium">
                              {t('library.missingTargetBadge')} {item.missingTargetCount}
                            </span>
                          )}
                          <ChevronDown
                            className={cn(
                              'size-3.5 transition-transform duration-200',
                              isSelected
                                ? 'rotate-180 text-[#b9481d] dark:text-[#ee8358]'
                                : 'text-stone-300 dark:text-zinc-600 group-hover:text-stone-700 dark:group-hover:text-zinc-200',
                            )}
                            aria-hidden="true"
                          />
                        </div>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Smooth Inline Artist Discography Dossier Unfold Drawer */}
            <div
              ref={(el) => {
                drawerRefs.current[rowIdx] = el;
              }}
              data-open={isRowOpen ? 'true' : 'false'}
              className="ts-album-unfold"
            >
              <div className="ts-album-unfold-inner">
                {panelSnapshot && (
                  <div className="relative pt-4 pb-1">
                    {/* Pointer notch aligned straight below the selected artist card */}
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute top-[11px] -translate-x-1/2 size-3 rotate-45 bg-[#1b1a19] border-l border-t border-white/10 z-20 transition-[left] duration-300 ease-out"
                      style={{ left: `${notchPercent}%` }}
                    />

                    <div
                      key={panelSnapshot.artist.artist}
                      className="rounded-2xl overflow-hidden border border-stone-200/90 dark:border-zinc-800 shadow-[0_6px_20px_rgba(0,0,0,0.05)] bg-white dark:bg-zinc-900"
                    >
                      {/* Top Dark Atmospheric Artist Studio Banner */}
                      <div className="relative px-5 sm:px-6 py-5 bg-[#171615] text-white overflow-hidden">
                        {bannerHeroImg && (
                          <img
                            src={bannerHeroImg}
                            alt=""
                            aria-hidden="true"
                            referrerPolicy="no-referrer"
                            className="pointer-events-none absolute inset-0 size-full object-cover opacity-30 blur-3xl scale-125 saturate-125" loading="lazy" decoding="async"
                          />
                        )}
                        <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#171615]/85 via-[#171615]/70 to-[#171615]/90" />

                        <div className="relative z-10 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                          <div className="flex items-center gap-4 min-w-0 animate-ts-gatefold-sleeve">
                            <ArtistSpinningDisc
                              key={`hero:${panelSnapshot.artist.artist}:${panelSnapshot.artist.avatarUrl ?? ''}`}
                              avatarUrl={panelSnapshot.artist.avatarUrl}
                              name={panelSnapshot.artist.artist}
                              size="lg"
                              spinning={isArtistPlaying}
                            />
                            <div className="min-w-0 space-y-1.5">
                              <h3 className="text-lg sm:text-xl font-bold text-white leading-tight truncate">
                                {panelSnapshot.artist.artist}
                              </h3>
                              <div className="flex items-center gap-2 text-xs font-mono text-white/65 flex-wrap">
                                <span>
                                  {t('library.trackCountShort', {
                                    count: panelSnapshot.artist.trackCount,
                                  })}
                                </span>
                                {panelSnapshot.artist.albumCount > 0 && (
                                  <>
                                    <span className="text-white/30">·</span>
                                    <span>
                                      {t('library.albumCount', {
                                        count: panelSnapshot.artist.albumCount,
                                      })}
                                    </span>
                                  </>
                                )}
                              </div>
                              <div className="pt-0.5">
                                <PlatformIconRow
                                  platforms={panelSnapshot.artist.platforms}
                                  getPlatformName={getPlatformName}
                                />
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                            {firstPlayableTrack && onPreviewTrack && (
                              <button
                                type="button"
                                onClick={() => onPreviewTrack(firstPlayableTrack)}
                                className={cn(
                                  'inline-flex items-center gap-1.5 h-8 px-3.5 rounded-full text-xs font-semibold transition-all cursor-pointer',
                                  isArtistPlaying
                                    ? 'bg-amber-400 text-stone-950 hover:bg-amber-300'
                                    : 'bg-white text-stone-950 hover:bg-stone-100',
                                )}
                              >
                                {isArtistPlaying ? (
                                  <Pause className="size-3.5" />
                                ) : (
                                  <Play className="size-3.5 translate-x-[0.5px]" />
                                )}
                                <span>
                                  {isArtistPlaying
                                    ? t('library.pause')
                                    : t('library.preview30s2')}
                                </span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => onToggleExpandArtist(null)}
                              aria-label={t('common.close')}
                              className="inline-grid place-items-center size-8 rounded-full bg-white/10 hover:bg-white/20 text-white/80 hover:text-white transition-colors cursor-pointer"
                            >
                              <X className="size-4" />
                            </button>
                          </div>
                        </div>
                      </div>

                      {/* Horizontal Discography Album Filter Strip (when artist has 2+ albums) */}
                      {artistAlbums.length >= 2 && (
                        <ArtistAlbumFilterStrip
                          totalTracks={expandedArtistTracks.length}
                          albums={artistAlbums}
                          selectedAlbum={selectedAlbumFilter}
                          onSelectAlbum={setSelectedAlbumFilter}
                        />
                      )}

                      {/* Unfolded Artist Tracks Ledger (natural height, zero nested scrollbar) */}
                      <div className="animate-ts-gatefold-body">
                        {loadingExpandedArtist && isRowOpen && expandedArtistTracks.length === 0 ? (
                          <div className="min-h-[180px] flex items-center justify-center gap-2 text-xs text-stone-400 dark:text-zinc-500">
                            <Loader2 className="size-4 animate-spin" />
                            <span>{t('common.loading')}</span>
                          </div>
                        ) : (
                          <>
                            <div>
                              {displayedTracks.map((tr, idx) => {
                              const isCur = playerTrackKey === tr.cacheKey;
                              const isTrPlaying = isCur && isPlaying;
                              const isTrLoading = previewLoadingKey === tr.cacheKey;
                              const trPlatforms = [
                                tr.platform,
                                ...tr.mappedPlatforms.filter((p) => p !== tr.platform),
                              ];
                              const year = tr.releaseDate?.slice(0, 4);

                              return (
                                <div
                                  key={tr.cacheKey}
                                  className={cn(
                                    'group/tr px-4 sm:px-5 py-2.5 flex items-center gap-3 border-b border-stone-100 dark:border-zinc-800/80 last:border-b-0 transition-[background-color] duration-150',
                                    isCur
                                      ? 'bg-stone-50 dark:bg-zinc-800/45'
                                      : 'hover:bg-stone-50/75 dark:hover:bg-zinc-800/30',
                                  )}
                                >
                                  <button
                                    type="button"
                                    disabled={!onPreviewTrack || isTrLoading}
                                    onClick={() => onPreviewTrack?.(tr)}
                                    className="flex items-center gap-3 min-w-0 flex-1 text-left cursor-pointer"
                                  >
                                    <span className="w-6 shrink-0 flex items-center justify-end">
                                      {isTrLoading ? (
                                        <Loader2 className="size-3.5 animate-spin text-stone-400" />
                                      ) : isTrPlaying ? (
                                        <AudioEqualizer playing />
                                      ) : (
                                        <>
                                          <span className="text-[11px] font-mono text-stone-400 dark:text-zinc-500 tabular-nums group-hover/tr:hidden">
                                            {String(idx + 1).padStart(2, '0')}
                                          </span>
                                          <Play className="size-3.5 text-stone-800 dark:text-zinc-100 hidden group-hover/tr:block translate-x-[0.5px]" />
                                        </>
                                      )}
                                    </span>

                                    <span className="size-8 rounded-md overflow-hidden bg-stone-100 dark:bg-zinc-800 border border-stone-200/70 dark:border-zinc-700/70 shrink-0 grid place-items-center">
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
                                        <span
                                          className={cn(
                                            'text-[13px] font-medium truncate',
                                            isCur
                                              ? 'text-[#b9481d] dark:text-[#ee8358] font-semibold'
                                              : 'text-stone-900 dark:text-zinc-100',
                                          )}
                                        >
                                          {tr.title}
                                        </span>
                                        {getVersionLabel &&
                                          tr.versionType &&
                                          tr.versionType !== 'UNKNOWN' &&
                                          tr.versionType !== 'STUDIO' && (
                                            <span className="ts-kraft-tag px-1.5 py-0.5 rounded text-[9.5px] font-medium leading-none shrink-0">
                                              {getVersionLabel(tr.versionType)}
                                            </span>
                                          )}
                                        {year && /^\d{4}$/.test(year) && (
                                          <span className="hidden sm:inline text-[10.5px] font-mono text-stone-400 dark:text-zinc-500 shrink-0 tabular-nums">
                                            {year}
                                          </span>
                                        )}
                                        {tr.isDead && (
                                          <AlertTriangle
                                            className="size-3 text-rose-500 shrink-0"
                                            aria-hidden="true"
                                          />
                                        )}
                                      </div>
                                      {tr.album && (
                                        <div className="text-[11px] text-stone-400 dark:text-zinc-500 truncate">
                                          {tr.album}
                                        </div>
                                      )}
                                    </div>
                                  </button>

                                  <div className="hidden sm:flex items-center shrink-0">
                                    <PlatformIconRow
                                      platforms={trPlatforms}
                                      getPlatformName={getPlatformName}
                                    />
                                  </div>

                                  <span className="text-[11px] font-mono text-stone-400 dark:text-zinc-500 tabular-nums w-10 text-right shrink-0">
                                    {formatDuration(tr.durationMs)}
                                  </span>

                                  <div className="flex items-center gap-0.5 shrink-0">
                                    {onToggleStarTrack && (
                                      <button
                                        type="button"
                                        disabled={organizing}
                                        onClick={() => onToggleStarTrack(tr)}
                                        title={
                                          tr.starred
                                            ? t('library.unstarAction')
                                            : t('library.starAction')
                                        }
                                        className={cn(
                                          'inline-grid place-items-center size-7 rounded-lg transition-colors cursor-pointer',
                                          tr.starred
                                            ? 'text-amber-500 hover:bg-amber-50 dark:hover:bg-amber-950/40'
                                            : 'text-stone-400 hover:text-amber-500 hover:bg-stone-100 dark:text-zinc-500 dark:hover:bg-zinc-800',
                                        )}
                                      >
                                        <Star
                                          className={cn('size-3.5', tr.starred && 'fill-current')}
                                          aria-hidden="true"
                                        />
                                      </button>
                                    )}
                                    {onOpenLyrics && (
                                      <button
                                        type="button"
                                        onClick={() => onOpenLyrics(tr)}
                                        title={t('library.lyrics')}
                                        className="inline-grid place-items-center size-7 rounded-lg text-stone-400 hover:text-stone-900 hover:bg-stone-100 dark:text-zinc-500 dark:hover:text-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                                      >
                                        <FileText className="size-3.5" aria-hidden="true" />
                                      </button>
                                    )}
                                    {toCanonicalTrack && (
                                      <TrackOpenLinks track={toCanonicalTrack(tr)} compact />
                                    )}
                                  </div>
                                </div>
                              );
                            })}
                            </div>
                            {!selectedAlbumFilter && visibleTracks.length > 12 && (
                              <div className="border-t border-stone-100 dark:border-zinc-800/80 bg-stone-50/50 dark:bg-zinc-950/40 px-4 py-2.5 flex justify-center">
                                <button
                                  type="button"
                                  onClick={() => setShowAllArtistTracks((v) => !v)}
                                  className="inline-flex items-center gap-1.5 h-7 px-3 rounded-lg text-xs font-medium text-stone-600 dark:text-zinc-300 hover:text-stone-950 dark:hover:text-white hover:bg-stone-200/60 dark:hover:bg-zinc-800 transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#d85a2b]/30"
                                >
                                  <ChevronDown
                                    className={cn(
                                      'size-3.5 transition-transform duration-200',
                                      showAllArtistTracks && 'rotate-180',
                                    )}
                                  />
                                  <span>
                                    {showAllArtistTracks
                                      ? t('library.collapseTracks')
                                      : t('library.showMoreTracks', { count: hiddenTrackCount })}
                                  </span>
                                </button>
                              </div>
                            )}
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** Matches Tailwind's `grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5`. */
function useAlbumGridCols(): number {
  const compute = () => {
    if (typeof window === 'undefined') return 5;
    if (window.matchMedia('(min-width: 1280px)').matches) return 5;
    if (window.matchMedia('(min-width: 1024px)').matches) return 4;
    if (window.matchMedia('(min-width: 640px)').matches) return 3;
    return 2;
  };
  const [cols, setCols] = useState<number>(compute);
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const queries = [
      window.matchMedia('(min-width: 1280px)'),
      window.matchMedia('(min-width: 1024px)'),
      window.matchMedia('(min-width: 640px)'),
    ];
    const onChange = () => setCols(compute());
    for (const mq of queries) mq.addEventListener('change', onChange);
    return () => {
      for (const mq of queries) mq.removeEventListener('change', onChange);
    };
  }, []);
  return cols;
}

export interface LibraryAlbumsGridProps {
  items: LibraryAlbumSummaryDto[];
  getPlatformName: (p: Platform) => string;
  getDecadeLabel: (decade: TrackDecade) => string;
  expandedAlbum: LibraryAlbumSummaryDto | null;
  expandedAlbumTracks: LibraryTrackDto[];
  loadingExpandedAlbum: boolean;
  onToggleExpandAlbum: (album: LibraryAlbumSummaryDto | null) => void;
  playerTrackKey?: string | null;
  isPlaying?: boolean;
  previewLoadingKey?: string | null;
  onPreviewTrack?: (track: LibraryTrackDto) => void;
  onOpenLyrics?: (track: LibraryTrackDto) => void;
  onToggleStarTrack?: (track: LibraryTrackDto) => void;
  organizing?: boolean;
  getVersionLabel?: (version: TrackVersionType) => string;
  toCanonicalTrack?: (track: LibraryTrackDto) => CanonicalTrack;
}

export function LibraryAlbumsGrid({
  items,
  getPlatformName,
  getDecadeLabel,
  expandedAlbum,
  expandedAlbumTracks,
  loadingExpandedAlbum,
  onToggleExpandAlbum,
  playerTrackKey,
  isPlaying = false,
  previewLoadingKey,
  onPreviewTrack,
  onOpenLyrics,
  onToggleStarTrack,
  organizing = false,
  getVersionLabel,
  toCanonicalTrack,
}: LibraryAlbumsGridProps) {
  const { t } = useI18n();
  const cols = useAlbumGridCols();
  const drawerRefs = useRef<Record<number, HTMLDivElement | null>>({});
  const [cachedRowAlbums, setCachedRowAlbums] = useState<
    Record<number, { album: LibraryAlbumSummaryDto; colIdx: number }>
  >({});

  const rows = useMemo(() => {
    const out: LibraryAlbumSummaryDto[][] = [];
    for (let i = 0; i < items.length; i += cols) {
      out.push(items.slice(i, i + cols));
    }
    return out;
  }, [items, cols]);

  const expandedPos = useMemo(() => {
    if (!expandedAlbum) return null;
    const idx = items.findIndex((it) => it.album === expandedAlbum.album);
    if (idx < 0) return null;
    return {
      rowIdx: Math.floor(idx / cols),
      colIdx: idx % cols,
    };
  }, [items, expandedAlbum, cols]);

  // Preserve the last expanded album per row so closing transitions animate smoothly with content intact
  useEffect(() => {
    if (!expandedAlbum || !expandedPos) return;
    setCachedRowAlbums((prev) => ({
      ...prev,
      [expandedPos.rowIdx]: { album: expandedAlbum, colIdx: expandedPos.colIdx },
    }));
  }, [expandedAlbum, expandedPos]);

  // Allow Esc key to smoothly fold the expanded album panel
  useEffect(() => {
    if (!expandedAlbum) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onToggleExpandAlbum(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [expandedAlbum, onToggleExpandAlbum]);

  if (items.length === 0) {
    return (
      <Card padded>
        <EmptyState
          illustration={<LibraryShelfEmblem />}
          title={t('library.emptyAlbumsTitle')}
          description={t('library.emptyAlbumsDesc')}
        />
      </Card>
    );
  }

  return (
    <section className="rounded-2xl bg-white dark:bg-zinc-900 border border-stone-200/90 dark:border-zinc-800 px-5 sm:px-6 py-6 shadow-[0_2px_12px_rgba(0,0,0,0.03)] animate-ts-page space-y-7">
      {rows.map((rowItems, rowIdx) => {
        const isRowOpen = expandedPos?.rowIdx === rowIdx && Boolean(expandedAlbum);
        const panelSnapshot = isRowOpen
          ? { album: expandedAlbum!, colIdx: expandedPos!.colIdx }
          : cachedRowAlbums[rowIdx] ?? null;
        const notchPercent = panelSnapshot
          ? ((panelSnapshot.colIdx + 0.5) / cols) * 100
          : 50;
        const isAlbumCurrentlyPlaying = Boolean(
          isPlaying &&
            playerTrackKey &&
            isRowOpen &&
            expandedAlbumTracks.some((tr) => tr.cacheKey === playerTrackKey),
        );
        const firstTrack = expandedAlbumTracks[0] ?? null;

        return (
          <div key={`album-row-${rowIdx}`}>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-x-6 gap-y-7">
              {rowItems.map((item) => {
                const isSelected = expandedAlbum?.album === item.album;
                const yearLabel =
                  item.releaseDate?.slice(0, 4) ||
                  (item.decade !== 'unknown' ? getDecadeLabel(item.decade) : '');
                const artistText =
                  item.artists.length > 0 ? item.artists.join(' / ') : t('common.unknownArtist');

                return (
                  <button
                    key={item.album}
                    type="button"
                    aria-expanded={isSelected}
                    onClick={() => onToggleExpandAlbum(isSelected ? null : item)}
                    className="group text-left flex flex-col min-w-0 cursor-pointer focus:outline-none"
                  >
                    {/* Tactile Vinyl Album Sleeve (unfolds 3D gatefold when clicked) */}
                    <div
                      className={cn(
                        'transition-transform duration-300 ease-out',
                        isSelected ? '-translate-y-1.5' : 'group-hover:-translate-y-1',
                      )}
                    >
                      <VinylSleeveThumb
                        size="lg"
                        coverUrl={item.coverUrl}
                        title={item.album}
                        seed={`${item.album}:${item.artists[0] ?? ''}`}
                        selected={isSelected}
                        isPlaying={isSelected && isAlbumCurrentlyPlaying}
                        overlay={
                          <div className="pointer-events-none absolute inset-0 z-10 flex flex-col justify-between p-2">
                            <div className="flex items-start justify-between gap-1">
                              {yearLabel ? (
                                <span className="px-1.5 py-0.5 rounded bg-black/75 text-[9.5px] font-mono text-white/95 leading-none">
                                  {yearLabel}
                                </span>
                              ) : (
                                <span />
                              )}
                              <div className="flex items-center gap-1">
                                {item.starredCount > 0 && (
                                  <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-amber-500/95 text-stone-950 text-[9.5px] font-mono font-semibold leading-none shadow-2xs">
                                    <Star className="size-2.5 fill-current" aria-hidden="true" />
                                    {item.starredCount}
                                  </span>
                                )}
                              </div>
                            </div>

                            <div className="flex justify-end">
                              <span className="px-1.5 py-0.5 rounded bg-black/75 text-[10px] font-mono text-white/95 leading-none tabular-nums">
                                {t('library.trackCountShort', { count: item.trackCount })}
                              </span>
                            </div>
                          </div>
                        }
                      />
                    </div>

                    {/* Gallery Placard Info Below Sleeve */}
                    <div className="pt-3 pr-[18px] space-y-1 min-w-0">
                      <div
                        title={item.album}
                        className={cn(
                          'text-[13.5px] font-semibold leading-snug truncate transition-colors',
                          isSelected
                            ? 'text-[#b9481d] dark:text-amber-300'
                            : 'text-stone-900 dark:text-zinc-100 group-hover:text-stone-950 dark:group-hover:text-white',
                        )}
                      >
                        {item.album}
                      </div>
                      <div
                        title={artistText}
                        className="text-xs text-stone-500 dark:text-zinc-400 truncate"
                      >
                        {artistText}
                      </div>
                      <div className="pt-1 flex items-center justify-between gap-2">
                        <PlatformIconRow
                          platforms={item.platforms}
                          getPlatformName={getPlatformName}
                        />
                        {item.sampleTracks.length > 0 && (
                          <span
                            title={item.sampleTracks.join(' · ')}
                            className="text-[10.5px] text-stone-400 dark:text-zinc-500 truncate min-w-0 opacity-0 group-hover:opacity-100 transition-opacity"
                          >
                            {item.sampleTracks[0]}
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Smooth Inline Gatefold Unfold Drawer Right Beneath This Row */}
            <div
              ref={(el) => {
                drawerRefs.current[rowIdx] = el;
              }}
              data-open={isRowOpen ? 'true' : 'false'}
              className="ts-album-unfold"
            >
              <div className="ts-album-unfold-inner">
                {panelSnapshot && (
                  <div className="relative pt-4 pb-1">
                    {/* Pointer notch aligned directly beneath the clicked vinyl sleeve */}
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute top-[11px] -translate-x-1/2 size-3 rotate-45 bg-stone-50 dark:bg-zinc-950 border-l border-t border-stone-200/90 dark:border-zinc-800 z-10 transition-[left] duration-300 ease-out"
                      style={{ left: `${notchPercent}%` }}
                    />

                    <div
                      key={panelSnapshot.album.album}
                      className="relative rounded-2xl bg-stone-50/90 dark:bg-zinc-950/75 border border-stone-200/90 dark:border-zinc-800 p-5 sm:p-6 shadow-[inset_0_1px_0_rgba(255,255,255,0.85)] dark:shadow-none"
                    >
                      <div className="flex flex-col md:flex-row gap-5 sm:gap-6 items-start">
                        {/* Left Fold: Large Gatefold Vinyl & Album Credits */}
                        <div className="w-full md:w-[216px] shrink-0 flex flex-row md:flex-col items-center md:items-start gap-4 animate-ts-gatefold-sleeve">
                          <div
                            role={firstTrack && onPreviewTrack ? 'button' : undefined}
                            tabIndex={firstTrack && onPreviewTrack ? 0 : undefined}
                            onClick={() => {
                              if (firstTrack && onPreviewTrack) onPreviewTrack(firstTrack);
                            }}
                            onKeyDown={(e) => {
                              if ((e.key === 'Enter' || e.key === ' ') && firstTrack && onPreviewTrack) {
                                e.preventDefault();
                                onPreviewTrack(firstTrack);
                              }
                            }}
                            className="group w-[116px] md:w-[196px] shrink-0 cursor-pointer focus:outline-none"
                          >
                            <VinylSleeveThumb
                              size="lg"
                              coverUrl={panelSnapshot.album.coverUrl}
                              title={panelSnapshot.album.album}
                              seed={`${panelSnapshot.album.album}:${panelSnapshot.album.artists[0] ?? ''}`}
                              isPlaying={isAlbumCurrentlyPlaying}
                            />
                          </div>

                          <div className="min-w-0 flex-1 md:w-full space-y-2">
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <h3 className="text-[15.5px] font-bold text-stone-900 dark:text-zinc-100 leading-snug line-clamp-2">
                                  {panelSnapshot.album.album}
                                </h3>
                                <p className="text-xs text-stone-500 dark:text-zinc-400 mt-0.5 truncate">
                                  {panelSnapshot.album.artists.length > 0
                                    ? panelSnapshot.album.artists.join(' / ')
                                    : t('common.unknownArtist')}
                                </p>
                              </div>
                              <button
                                type="button"
                                onClick={() => onToggleExpandAlbum(null)}
                                aria-label={t('common.close')}
                                className="md:hidden shrink-0 inline-grid place-items-center size-7 rounded-full text-stone-400 hover:text-stone-900 hover:bg-stone-200/70 dark:text-zinc-500 dark:hover:text-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                              >
                                <X className="size-4" />
                              </button>
                            </div>

                            <div className="flex items-center gap-1.5 text-[11px] font-mono text-stone-400 dark:text-zinc-500 flex-wrap">
                              <span>
                                {t('library.trackCountShort', {
                                  count: panelSnapshot.album.trackCount,
                                })}
                              </span>
                              {(panelSnapshot.album.releaseDate?.slice(0, 4) ||
                                panelSnapshot.album.decade !== 'unknown') && (
                                <>
                                  <span>·</span>
                                  <span>
                                    {panelSnapshot.album.releaseDate?.slice(0, 4) ||
                                      getDecadeLabel(panelSnapshot.album.decade)}
                                  </span>
                                </>
                              )}
                            </div>

                            <div className="flex items-center justify-between gap-2 pt-1">
                              <PlatformIconRow
                                platforms={panelSnapshot.album.platforms}
                                getPlatformName={getPlatformName}
                              />
                              {firstTrack && onPreviewTrack && (
                                <button
                                  type="button"
                                  onClick={() => onPreviewTrack(firstTrack)}
                                  className="inline-flex items-center gap-1.5 h-7 px-3 rounded-full bg-stone-900 hover:bg-stone-800 text-white dark:bg-zinc-100 dark:hover:bg-white dark:text-zinc-950 text-[11.5px] font-medium transition-colors cursor-pointer shrink-0"
                                >
                                  {isAlbumCurrentlyPlaying ? (
                                    <Pause className="size-3" />
                                  ) : (
                                    <Play className="size-3 translate-x-[0.5px]" />
                                  )}
                                  <span>
                                    {isAlbumCurrentlyPlaying
                                      ? t('library.pause')
                                      : t('library.preview30s2')}
                                  </span>
                                </button>
                              )}
                            </div>
                          </div>
                        </div>

                        {/* Right Fold: Full-Width Unfolded Album Tracklist (zero wasted right strip) */}
                        <div className="flex-1 min-w-0 w-full animate-ts-gatefold-body">
                          <div className="rounded-xl bg-white dark:bg-zinc-900/90 border border-stone-200/80 dark:border-zinc-800 overflow-hidden">
                            <div className="px-3.5 py-2 border-b border-stone-100 dark:border-zinc-800/80 flex items-center justify-between gap-2">
                              <span className="text-[11px] font-mono text-stone-400 dark:text-zinc-500 tabular-nums">
                                {t('library.trackCountShort', {
                                  count: expandedAlbumTracks.length || panelSnapshot.album.trackCount,
                                })}
                              </span>
                              <button
                                type="button"
                                onClick={() => onToggleExpandAlbum(null)}
                                aria-label={t('common.close')}
                                title={t('common.close')}
                                className="inline-grid place-items-center size-6 rounded-md text-stone-400 hover:text-stone-900 hover:bg-stone-100 dark:text-zinc-500 dark:hover:text-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                              >
                                <X className="size-3.5" />
                              </button>
                            </div>

                            {loadingExpandedAlbum && isRowOpen && expandedAlbumTracks.length === 0 ? (
                              <div className="min-h-[160px] flex items-center justify-center gap-2 text-xs text-stone-400 dark:text-zinc-500">
                                <Loader2 className="size-4 animate-spin" />
                                <span>{t('common.loading')}</span>
                              </div>
                            ) : (
                              <div>
                                {expandedAlbumTracks.map((tr, idx) => {
                                  const isCur = playerTrackKey === tr.cacheKey;
                                  const isTrPlaying = isCur && isPlaying;
                                  const isTrLoading = previewLoadingKey === tr.cacheKey;
                                  const trPlatforms = [
                                    tr.platform,
                                    ...tr.mappedPlatforms.filter((p) => p !== tr.platform),
                                  ];
                                  return (
                                    <div
                                      key={tr.cacheKey}
                                      className={cn(
                                        'group/tr px-3.5 py-2.5 flex items-center gap-3 border-b border-stone-100 dark:border-zinc-800/80 last:border-b-0 transition-[background-color] duration-150',
                                        isCur
                                          ? 'bg-stone-50 dark:bg-zinc-800/45'
                                          : 'hover:bg-stone-50/75 dark:hover:bg-zinc-800/30',
                                      )}
                                    >
                                      <button
                                        type="button"
                                        disabled={!onPreviewTrack || isTrLoading}
                                        onClick={() => onPreviewTrack?.(tr)}
                                        className="flex items-center gap-3 min-w-0 flex-1 text-left cursor-pointer"
                                      >
                                        <span className="w-6 shrink-0 flex items-center justify-end">
                                          {isTrLoading ? (
                                            <Loader2 className="size-3.5 animate-spin text-stone-400" />
                                          ) : isTrPlaying ? (
                                            <AudioEqualizer playing />
                                          ) : (
                                            <>
                                              <span className="text-[11px] font-mono text-stone-400 dark:text-zinc-500 tabular-nums group-hover/tr:hidden">
                                                {String(idx + 1).padStart(2, '0')}
                                              </span>
                                              <Play className="size-3.5 text-stone-800 dark:text-zinc-100 hidden group-hover/tr:block translate-x-[0.5px]" />
                                            </>
                                          )}
                                        </span>

                                        <div className="min-w-0 flex-1">
                                          <div className="flex items-center gap-1.5 min-w-0">
                                            <span
                                              className={cn(
                                                'text-[13px] font-medium truncate',
                                                isCur
                                                  ? 'text-[#b9481d] dark:text-amber-300 font-semibold'
                                                  : 'text-stone-900 dark:text-zinc-100',
                                              )}
                                            >
                                              {tr.title}
                                            </span>
                                            {getVersionLabel &&
                                              tr.versionType &&
                                              tr.versionType !== 'UNKNOWN' &&
                                              tr.versionType !== 'STUDIO' && (
                                                <span className="ts-kraft-tag px-1.5 py-0.5 rounded text-[9.5px] font-medium leading-none shrink-0">
                                                  {getVersionLabel(tr.versionType)}
                                                </span>
                                              )}
                                            {tr.isDead && (
                                              <AlertTriangle
                                                className="size-3 text-rose-500 shrink-0"
                                                aria-hidden="true"
                                              />
                                            )}
                                          </div>
                                          {tr.artists.length > 0 && (
                                            <div className="text-[11px] text-stone-400 dark:text-zinc-500 truncate">
                                              {tr.artists.join(' / ')}
                                            </div>
                                          )}
                                        </div>
                                      </button>

                                      <div className="hidden sm:flex items-center shrink-0">
                                        <PlatformIconRow
                                          platforms={trPlatforms}
                                          getPlatformName={getPlatformName}
                                        />
                                      </div>

                                      <span className="text-[11px] font-mono text-stone-400 dark:text-zinc-500 tabular-nums w-10 text-right shrink-0">
                                        {formatDuration(tr.durationMs)}
                                      </span>

                                      <div className="flex items-center gap-0.5 shrink-0">
                                        {onToggleStarTrack && (
                                          <button
                                            type="button"
                                            disabled={organizing}
                                            onClick={() => onToggleStarTrack(tr)}
                                            title={
                                              tr.starred
                                                ? t('library.unstarAction')
                                                : t('library.starAction')
                                            }
                                            className={cn(
                                              'inline-grid place-items-center size-7 rounded-lg transition-colors cursor-pointer',
                                              tr.starred
                                                ? 'text-amber-500 hover:bg-amber-50 dark:hover:bg-amber-950/40'
                                                : 'text-stone-400 hover:text-amber-500 hover:bg-stone-100 dark:text-zinc-500 dark:hover:bg-zinc-800',
                                            )}
                                          >
                                            <Star
                                              className={cn('size-3.5', tr.starred && 'fill-current')}
                                              aria-hidden="true"
                                            />
                                          </button>
                                        )}
                                        {onOpenLyrics && (
                                          <button
                                            type="button"
                                            onClick={() => onOpenLyrics(tr)}
                                            title={t('library.lyrics')}
                                            className="inline-grid place-items-center size-7 rounded-lg text-stone-400 hover:text-stone-900 hover:bg-stone-100 dark:text-zinc-500 dark:hover:text-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                                          >
                                            <FileText className="size-3.5" aria-hidden="true" />
                                          </button>
                                        )}
                                        {toCanonicalTrack && (
                                          <TrackOpenLinks track={toCanonicalTrack(tr)} compact />
                                        )}
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        );
      })}
    </section>
  );
}
