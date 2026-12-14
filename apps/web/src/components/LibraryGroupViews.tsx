import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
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
 * Tactile grooved vinyl disc with an artist center paper label.
 * Spins smoothly via `.group:hover .ts-vinyl-rotor` when its parent card is hovered.
 */
function ArtistSpinningDisc({
  src,
  name,
}: {
  src?: string | null;
  name: string;
}) {
  const [failed, setFailed] = useState(false);
  const showCover = Boolean(src && !failed);
  const initial = (name.trim().charAt(0) || '?').toUpperCase();

  return (
    <div className="relative size-[66px] shrink-0">
      <div className="ts-vinyl-disc ts-vinyl-rotor w-full h-full grid place-items-center shadow-[0_6px_14px_rgba(0,0,0,0.22)]">
        <div
          className="relative size-[40px] rounded-full overflow-hidden ring-1 ring-black/65 grid place-items-center"
          style={showCover ? undefined : { background: getVinylLabelBackground(name) }}
        >
          {showCover ? (
            <img
              src={src!}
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

export function LibraryArtistsGrid({
  items,
  getPlatformName,
  onSelectArtist,
}: {
  items: LibraryArtistSummaryDto[];
  getPlatformName: (p: Platform) => string;
  onSelectArtist: (artist: string) => void;
}) {
  const { t } = useI18n();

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
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 animate-ts-page">
      {items.map((item) => (
        <button
          key={item.artist}
          type="button"
          onClick={() => onSelectArtist(item.artist)}
          className="text-left group rounded-2xl border border-stone-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-900 hover:border-stone-400/90 dark:hover:border-zinc-600 shadow-[0_2px_10px_rgba(0,0,0,0.025)] hover:shadow-[0_10px_26px_rgba(0,0,0,0.065)] hover:-translate-y-0.5 transition-all duration-200 overflow-hidden flex flex-col cursor-pointer"
        >
          {/* Top Record-Store Divider Header */}
          <div className="relative px-4 pt-4 pb-3.5 border-b border-stone-100 dark:border-zinc-800/80 overflow-hidden">
            {item.coverUrl && (
              <img
                src={item.coverUrl}
                alt=""
                aria-hidden="true"
                loading="lazy"
                decoding="async"
                referrerPolicy="no-referrer"
                className="pointer-events-none absolute inset-0 size-full object-cover opacity-[0.14] dark:opacity-[0.18] blur-2xl scale-125 saturate-125"
              />
            )}
            <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-white/35 via-white/70 to-white dark:from-zinc-900/40 dark:via-zinc-900/75 dark:to-zinc-900" />

            <div className="relative z-10 flex items-center gap-3.5 min-w-0">
              <ArtistSpinningDisc src={item.coverUrl} name={item.artist} />

              <div className="min-w-0 flex-1 space-y-1">
                <div
                  title={item.artist}
                  className="text-[15px] font-bold text-stone-900 dark:text-zinc-100 leading-snug truncate"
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
              <PlatformIconRow platforms={item.platforms} getPlatformName={getPlatformName} />

              <div className="flex items-center gap-2 text-[11px] font-mono tabular-nums">
                {item.starredCount > 0 && (
                  <span className="inline-flex items-center gap-0.5 text-amber-600 dark:text-amber-400 font-medium">
                    <Star className="size-3 fill-current" aria-hidden="true" />
                    {item.starredCount}
                  </span>
                )}
                {item.missingTargetCount > 0 && (
                  <span className="px-1.5 py-0.5 rounded bg-amber-50 dark:bg-amber-950/45 text-amber-700 dark:text-amber-300 text-[10px] font-sans font-medium">
                    {t('library.missingTargetBadge')} {item.missingTargetCount}
                  </span>
                )}
                {item.deadCount > 0 && (
                  <span className="inline-flex items-center gap-0.5 text-rose-600 dark:text-rose-400">
                    <AlertTriangle className="size-3" aria-hidden="true" />
                    {item.deadCount}
                  </span>
                )}
                <ArrowRight
                  className="size-3.5 text-stone-300 dark:text-zinc-600 group-hover:text-stone-700 dark:group-hover:text-zinc-200 group-hover:translate-x-0.5 transition-all"
                  aria-hidden="true"
                />
              </div>
            </div>
          </div>
        </button>
      ))}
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
    const onResize = () => setCols(compute());
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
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
    const el = drawerRefs.current[expandedPos.rowIdx];
    if (el) {
      window.setTimeout(() => {
        el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }, 120);
    }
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
          <div key={`album-row-${rowIdx}`} className="space-y-4">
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
                                <span className="px-1.5 py-0.5 rounded bg-black/55 backdrop-blur-xs text-[9.5px] font-mono text-white/95 leading-none">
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
                                {item.deadCount > 0 && (
                                  <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-rose-600/90 text-white text-[9.5px] font-mono leading-none">
                                    <AlertTriangle className="size-2.5" aria-hidden="true" />
                                    {item.deadCount}
                                  </span>
                                )}
                              </div>
                            </div>

                            <div className="flex justify-end">
                              <span className="px-1.5 py-0.5 rounded bg-black/60 backdrop-blur-xs text-[10px] font-mono text-white/95 leading-none tabular-nums">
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
                  <div className="relative pt-3">
                    {/* Pointer notch aligned directly beneath the clicked vinyl sleeve */}
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute top-[7px] -translate-x-1/2 size-3 rotate-45 bg-stone-50 dark:bg-zinc-950 border-l border-t border-stone-200/90 dark:border-zinc-800 z-10 transition-[left] duration-300 ease-out"
                      style={{ left: `${notchPercent}%` }}
                    />

                    <div
                      key={panelSnapshot.album.album}
                      className="relative rounded-2xl bg-stone-50/90 dark:bg-zinc-950/75 border border-stone-200/90 dark:border-zinc-800 p-5 sm:p-6 shadow-[inset_0_1px_0_rgba(255,255,255,0.85)] dark:shadow-none"
                    >
                      <button
                        type="button"
                        onClick={() => onToggleExpandAlbum(null)}
                        aria-label={t('common.close')}
                        className="absolute top-4 right-4 inline-grid place-items-center size-7 rounded-full text-stone-400 hover:text-stone-900 hover:bg-stone-200/70 dark:text-zinc-500 dark:hover:text-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                      >
                        <X className="size-4" />
                      </button>

                      <div className="flex flex-col md:flex-row gap-6 items-start">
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

                          <div className="min-w-0 flex-1 md:w-full space-y-2 pr-6 md:pr-0">
                            <div>
                              <h3 className="text-[15.5px] font-bold text-stone-900 dark:text-zinc-100 leading-snug line-clamp-2">
                                {panelSnapshot.album.album}
                              </h3>
                              <p className="text-xs text-stone-500 dark:text-zinc-400 mt-0.5 truncate">
                                {panelSnapshot.album.artists.length > 0
                                  ? panelSnapshot.album.artists.join(' / ')
                                  : t('common.unknownArtist')}
                              </p>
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

                        {/* Right Fold: Unfolded Album Tracklist */}
                        <div className="flex-1 min-w-0 w-full md:pr-6 animate-ts-gatefold-body">
                          {loadingExpandedAlbum && isRowOpen && expandedAlbumTracks.length === 0 ? (
                            <div className="py-10 flex items-center justify-center gap-2 text-xs text-stone-400 dark:text-zinc-500">
                              <Loader2 className="size-4 animate-spin" />
                              <span>{t('common.loading')}</span>
                            </div>
                          ) : (
                            <div className="rounded-xl bg-white dark:bg-zinc-900/90 border border-stone-200/80 dark:border-zinc-800 divide-y divide-stone-100 dark:divide-zinc-800/80 max-h-[320px] overflow-y-auto">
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
                                      'group/tr px-3.5 py-2.5 flex items-center gap-3 transition-colors',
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
                )}
              </div>
            </div>
          </div>
        );
      })}
    </section>
  );
}
