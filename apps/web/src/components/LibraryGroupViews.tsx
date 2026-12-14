import { useState } from 'react';
import { AlertTriangle, ArrowRight, Star, Tag } from 'lucide-react';
import type {
  LibraryAlbumSummaryDto,
  LibraryArtistSummaryDto,
  Platform,
  TrackDecade,
} from '@tunesync/shared';
import { ArtistVinylEmblem, LibraryShelfEmblem } from './EmptyIllustrations';
import { PlatformLogo } from './PlatformLogos';
import {
  VinylSleeveThumb,
  getVinylLabelBackground,
} from './TactileRecordPrimitives';
import { Card, EmptyState } from './ui';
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
          className="relative size-[36px] rounded-full overflow-hidden ring-1 ring-black/65 grid place-items-center"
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
            <span className="text-[13px] font-bold text-white/95 tracking-tight select-none">
              {initial}
            </span>
          )}
          {/* Center spindle hole */}
          <span className="pointer-events-none absolute size-[6px] rounded-full bg-stone-950/90 ring-1 ring-white/40" />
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
            {/* Subtle blurred cover atmospheric tint */}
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

export function LibraryAlbumsGrid({
  items,
  getPlatformName,
  getDecadeLabel,
  onSelectAlbum,
}: {
  items: LibraryAlbumSummaryDto[];
  getPlatformName: (p: Platform) => string;
  getDecadeLabel: (decade: TrackDecade) => string;
  onSelectAlbum: (album: string) => void;
}) {
  const { t } = useI18n();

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
    <section className="rounded-2xl bg-white dark:bg-zinc-900 border border-stone-200/90 dark:border-zinc-800 px-5 sm:px-6 py-6 shadow-[0_2px_12px_rgba(0,0,0,0.03)] animate-ts-page">
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-x-6 gap-y-8">
        {items.map((item) => {
          const yearLabel =
            item.releaseDate?.slice(0, 4) ||
            (item.decade !== 'unknown' ? getDecadeLabel(item.decade) : '');
          const artistText =
            item.artists.length > 0 ? item.artists.join(' / ') : t('common.unknownArtist');

          return (
            <button
              key={item.album}
              type="button"
              onClick={() => onSelectAlbum(item.album)}
              className="group text-left flex flex-col min-w-0 cursor-pointer focus:outline-none"
            >
              {/* Tactile Vinyl Album Sleeve (clean cover art + hover-spinning peeking vinyl) */}
              <div className="transition-transform duration-200 ease-out group-hover:-translate-y-1">
                <VinylSleeveThumb
                  size="lg"
                  coverUrl={item.coverUrl}
                  title={item.album}
                  seed={`${item.album}:${item.artists[0] ?? ''}`}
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
                  className="text-[13.5px] font-semibold text-stone-900 dark:text-zinc-100 leading-snug truncate group-hover:text-stone-950 dark:group-hover:text-white"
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
                  <PlatformIconRow platforms={item.platforms} getPlatformName={getPlatformName} />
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
    </section>
  );
}
