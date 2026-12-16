import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  Clock,
  Copy,
  ExternalLink,
  Headphones,
  Languages,
  Loader2,
  Pause,
  Play,
  RefreshCw,
  X,
} from 'lucide-react';
import type {
  CanonicalTrack,
  LibraryTrackDto,
  LyricsSource,
  TrackLyricsDto,
} from '@tunesync/shared';
import { useI18n } from '../lib/i18n';
import { formatDuration } from './Badges';
import { SearchEmptyEmblem } from './EmptyIllustrations';
import { PlatformLogo } from './PlatformLogos';
import { VinylSleeveThumb } from './TactileRecordPrimitives';
import { getTrackLinks } from './TrackOpenLinks';
import { Button, EmptyState, cn } from './ui';

export interface LyricsSheetModalProps {
  track: LibraryTrackDto | null;
  lyricsData: TrackLyricsDto | null;
  loading: boolean;
  isCurrentTrack: boolean;
  isPlaying: boolean;
  isPreviewLoading: boolean;
  audioTimeMs: number;
  audioDurationMs: number;
  audioRef?: RefObject<HTMLAudioElement | null>;
  showTranslation: boolean;
  onChangeShowTranslation: (next: boolean) => void;
  hasTranslations: boolean;
  canonicalTrack: CanonicalTrack | null;
  platformName: string;
  versionLabel?: string;
  getLyricsSourceLabel: (source: LyricsSource) => string;
  onTogglePreview: (track: LibraryTrackDto) => void;
  onRefresh: (track: LibraryTrackDto) => void;
  onClose: () => void;
}

function formatLrcTimestamp(ms: number): string {
  const safe = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function LyricsSheetModal({
  track,
  lyricsData,
  loading,
  isCurrentTrack,
  isPlaying,
  isPreviewLoading,
  audioTimeMs,
  audioDurationMs,
  audioRef,
  showTranslation,
  onChangeShowTranslation,
  hasTranslations,
  canonicalTrack,
  platformName,
  versionLabel,
  getLyricsSourceLabel,
  onTogglePreview,
  onRefresh,
  onClose,
}: LyricsSheetModalProps) {
  const { t } = useI18n();
  const [showTimestamps, setShowTimestamps] = useState(false);
  const [copied, setCopied] = useState(false);
  const [liveAudioTimeMs, setLiveAudioTimeMs] = useState(audioTimeMs);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    },
    [],
  );

  // Keep local time synced when paused/seeking or switching tracks
  useEffect(() => {
    setLiveAudioTimeMs(audioTimeMs);
  }, [audioTimeMs, track?.cacheKey]);

  // Poll audioRef locally at 5 Hz while modal is open & playing so parent LibraryPage does not re-render
  useEffect(() => {
    if (!track || !isCurrentTrack || !isPlaying || !audioRef) return;
    const syncNow = () => {
      const audio = audioRef.current;
      if (audio) {
        setLiveAudioTimeMs(Math.round(audio.currentTime * 1000));
      }
    };
    syncNow();
    const timer = window.setInterval(syncNow, 200);
    return () => window.clearInterval(timer);
  }, [track, isCurrentTrack, isPlaying, audioRef]);

  // Reset transient copy/timestamp states whenever track changes
  useEffect(() => {
    setCopied(false);
  }, [track?.cacheKey]);

  // Close on Escape and lock body scroll while open
  useEffect(() => {
    if (!track) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKey);
    };
  }, [track, onClose]);

  const copyableText = useMemo(() => {
    if (!lyricsData) return '';
    if (lyricsData.synced && lyricsData.lines.length > 0) {
      return lyricsData.lines
        .map((line) =>
          showTranslation && line.translation
            ? `${line.text}\n${line.translation}`
            : line.text,
        )
        .join('\n');
    }
    if (lyricsData.plainLyrics) {
      return showTranslation && lyricsData.translatedLyrics
        ? `${lyricsData.plainLyrics}\n\n${lyricsData.translatedLyrics}`
        : lyricsData.plainLyrics;
    }
    return '';
  }, [lyricsData, showTranslation]);

  const plainLines = useMemo(() => {
    if (!lyricsData?.plainLyrics) return [];
    return lyricsData.plainLyrics.split(/\r?\n/);
  }, [lyricsData?.plainLyrics]);

  if (!track) return null;

  const isTrackPlaying = isCurrentTrack && isPlaying;
  const releaseYear = track.releaseDate?.slice(0, 4);
  const artistText = track.artists.join(' / ') || t('common.unknownArtist');
  const effectiveAudioTimeMs = isCurrentTrack ? liveAudioTimeMs : 0;
  const progressPct =
    isCurrentTrack && audioDurationMs > 0
      ? Math.max(0, Math.min(100, (effectiveAudioTimeMs / audioDurationMs) * 100))
      : 0;
  const externalLinks = canonicalTrack ? getTrackLinks(canonicalTrack) : { webUrl: null, appUrl: null };

  const handleCopyLyrics = async () => {
    if (!copyableText) return;
    try {
      await navigator.clipboard.writeText(copyableText);
      setCopied(true);
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => {
        copyTimerRef.current = null;
        setCopied(false);
      }, 1800);
    } catch {
      // Clipboard may be unavailable in restricted contexts
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-stone-950/60 backdrop-blur-sm animate-ts-fade"
      role="dialog"
      aria-modal="true"
      aria-label={track.title}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="relative w-full max-w-[900px] h-[86vh] md:h-[min(680px,84vh)] rounded-3xl overflow-hidden bg-[#171615] ring-1 ring-black/25 dark:ring-white/10 shadow-[0_32px_90px_rgba(0,0,0,0.45)] grid grid-cols-1 grid-rows-[auto_1fr] md:grid-cols-12 md:grid-rows-1 animate-ts-modal">
        {/* LEFT STAGE: Atmospheric Vinyl Gatefold Cover & Playback */}
        <div className="relative md:col-span-5 bg-[#171615] text-white flex flex-col justify-between p-6 overflow-hidden">
          {/* Soft Atmospheric Cover Glow */}
          {track.coverUrl && (
            <img
              src={track.coverUrl}
              alt=""
              aria-hidden="true"
              referrerPolicy="no-referrer"
              className="pointer-events-none absolute inset-0 size-full object-cover opacity-35 blur-3xl scale-125 saturate-125" loading="lazy" decoding="async"
            />
          )}
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-black/45 via-[#171615]/70 to-[#111010]/95" />

          {/* Top Quiet Metadata */}
          <div className="relative z-10 flex items-center justify-between gap-2 text-[11px] font-mono text-white/65">
            <span className="inline-flex items-center gap-1.5 min-w-0">
              <span className="inline-flex items-center justify-center size-5 rounded-full bg-white/10 ring-1 ring-white/15 shrink-0">
                <PlatformLogo platform={track.platform} className="size-3" />
              </span>
              <span className="truncate">{platformName}</span>
            </span>
            <div className="flex items-center gap-1.5 shrink-0">
              {versionLabel && (
                <span className="px-1.5 py-0.5 rounded bg-white/10 text-white/85 text-[10px] font-sans">
                  {versionLabel}
                </span>
              )}
              {releaseYear && /^\d{4}$/.test(releaseYear) && <span>{releaseYear}</span>}
            </div>
          </div>

          {/* Center Hero: Vinyl Sleeve + Spinning Disc */}
          <div className="relative z-10 my-5 flex flex-col items-center">
            <button
              type="button"
              onClick={() => onTogglePreview(track)}
              disabled={isPreviewLoading}
              aria-label={isTrackPlaying ? t('common.pausePreview') : t('library.preview30s')}
              className="group relative w-[188px] sm:w-[216px] cursor-pointer focus:outline-none"
            >
              <VinylSleeveThumb
                size="lg"
                coverUrl={track.coverUrl}
                title={track.title}
                seed={`${track.title}:${track.artists[0] ?? ''}`}
                isPlaying={isTrackPlaying}
                overlay={
                  <span
                    className={cn(
                      'absolute inset-0 z-10 flex items-center justify-center bg-black/25 transition-opacity duration-200',
                      isPreviewLoading || isTrackPlaying
                        ? 'opacity-100'
                        : 'opacity-0 group-hover:opacity-100',
                    )}
                  >
                    <span className="size-11 rounded-full bg-black/65 backdrop-blur-sm text-white ring-1 ring-white/25 flex items-center justify-center shadow-lg transition-transform group-hover:scale-105">
                      {isPreviewLoading ? (
                        <Loader2 className="size-5 animate-spin" />
                      ) : isTrackPlaying ? (
                        <Pause className="size-5" />
                      ) : (
                        <Play className="size-5 translate-x-[1px]" />
                      )}
                    </span>
                  </span>
                }
              />
            </button>

            {/* Title & Artist Placard */}
            <div className="mt-5 text-center space-y-1 max-w-full px-1">
              <h2 className="text-[17px] font-bold text-white leading-snug line-clamp-2">
                {track.title}
              </h2>
              <p className="text-xs text-white/70 line-clamp-1">{artistText}</p>
              {track.album && (
                <p className="text-[11px] text-white/45 line-clamp-1">{track.album}</p>
              )}
            </div>

            {/* Slim Live Preview Progress Rail (when active) */}
            <div className="w-full max-w-[240px] mt-4 space-y-1.5">
              <div className="h-1 w-full rounded-full bg-white/15 overflow-hidden">
                <div
                  className={cn(
                    'h-full rounded-full transition-[width] duration-150',
                    isCurrentTrack ? 'bg-amber-400' : 'bg-white/20',
                  )}
                  style={{ width: `${progressPct}%` }}
                />
              </div>
              <div className="flex items-center justify-between text-[10px] font-mono text-white/45 tabular-nums">
                <span>{isCurrentTrack ? formatDuration(effectiveAudioTimeMs) : '0:00'}</span>
                <span>
                  {isCurrentTrack
                    ? formatDuration(audioDurationMs)
                    : track.durationMs
                      ? formatDuration(track.durationMs)
                      : '0:30'}
                </span>
              </div>
            </div>

            {/* Playback & Open External App Actions */}
            <div className="mt-4 flex items-center justify-center gap-2 flex-wrap">
              <button
                type="button"
                disabled={isPreviewLoading}
                onClick={() => onTogglePreview(track)}
                className={cn(
                  'inline-flex items-center gap-1.5 h-8.5 px-4 rounded-full text-xs font-semibold transition-all cursor-pointer disabled:opacity-60',
                  isTrackPlaying
                    ? 'bg-amber-400 text-stone-950 hover:bg-amber-300 shadow-[0_4px_14px_rgba(251,191,36,0.35)]'
                    : 'bg-white text-stone-950 hover:bg-stone-100',
                )}
              >
                {isPreviewLoading ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : isTrackPlaying ? (
                  <Pause className="size-3.5" />
                ) : (
                  <Play className="size-3.5 translate-x-[0.5px]" />
                )}
                <span>
                  {isTrackPlaying ? t('library.pausePreview') : t('library.preview30s2')}
                </span>
              </button>

              {externalLinks.appUrl && (
                <a
                  href={externalLinks.appUrl}
                  title={t('trackLinks.openInDesktopApp', { platformName })}
                  aria-label={t('trackLinks.openInDesktopApp', { platformName })}
                  className="inline-grid place-items-center size-8.5 rounded-full bg-white/10 hover:bg-white/20 text-white/85 hover:text-white ring-1 ring-white/15 backdrop-blur-xs transition-colors"
                >
                  <Headphones className="size-3.5" aria-hidden="true" />
                </a>
              )}
              {externalLinks.webUrl && (
                <a
                  href={externalLinks.webUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  title={t('trackLinks.openOnWeb', { platformName })}
                  aria-label={t('trackLinks.openOnWeb', { platformName })}
                  className="inline-grid place-items-center size-8.5 rounded-full bg-white/10 hover:bg-white/20 text-white/85 hover:text-white ring-1 ring-white/15 backdrop-blur-xs transition-colors"
                >
                  <ExternalLink className="size-3.5" aria-hidden="true" />
                </a>
              )}
            </div>
          </div>

          {/* Bottom Quiet Source & Refresh Line */}
          <div className="relative z-10 pt-3 border-t border-white/10 flex items-center justify-between gap-2 text-[11px] text-white/45">
            <span className="truncate font-mono">
              {lyricsData
                ? `${getLyricsSourceLabel(lyricsData.source)}${lyricsData.synced ? ' · LRC' : ''}`
                : ' '}
            </span>
            <button
              type="button"
              disabled={loading}
              onClick={() => onRefresh(track)}
              title={t('library.refreshLyrics')}
              className="inline-flex items-center gap-1 text-white/60 hover:text-white transition-colors cursor-pointer disabled:opacity-50 shrink-0"
            >
              <RefreshCw className={cn('size-3', loading && 'animate-spin')} aria-hidden="true" />
              <span>{t('library.refreshLyrics')}</span>
            </button>
          </div>
        </div>

        {/* RIGHT SHEET: Clean Editorial Liner-Notes Lyrics Booklet */}
        <div className="md:col-span-7 flex flex-col min-h-0 h-full bg-white dark:bg-zinc-900">
          {/* Clean Booklet Toolbar */}
          <div className="px-6 py-3.5 border-b border-stone-100 dark:border-zinc-800 flex items-center justify-between gap-2 shrink-0">
            <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-stone-400 dark:text-zinc-500 select-none">
              {t('library.lyricsSheetHeading')}
            </span>

            <div className="flex items-center gap-1.5">
              {hasTranslations && (
                <button
                  type="button"
                  onClick={() => onChangeShowTranslation(!showTranslation)}
                  className={cn(
                    'inline-flex items-center gap-1 h-7 px-2.5 rounded-lg text-[11.5px] font-medium transition-colors cursor-pointer',
                    showTranslation
                      ? 'bg-stone-900 text-white dark:bg-zinc-100 dark:text-zinc-900'
                      : 'bg-stone-100 dark:bg-zinc-800 text-stone-500 dark:text-zinc-400 hover:text-stone-900 dark:hover:text-zinc-100',
                  )}
                >
                  <Languages className="size-3" aria-hidden="true" />
                  <span>{t('library.bilingual')}</span>
                </button>
              )}

              {lyricsData?.synced && lyricsData.lines.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowTimestamps((v) => !v)}
                  className={cn(
                    'inline-flex items-center gap-1 h-7 px-2.5 rounded-lg text-[11.5px] font-medium transition-colors cursor-pointer',
                    showTimestamps
                      ? 'bg-stone-900 text-white dark:bg-zinc-100 dark:text-zinc-900'
                      : 'bg-stone-100 dark:bg-zinc-800 text-stone-500 dark:text-zinc-400 hover:text-stone-900 dark:hover:text-zinc-100',
                  )}
                >
                  <Clock className="size-3" aria-hidden="true" />
                  <span>{t('library.lyricsTimestamps')}</span>
                </button>
              )}

              {copyableText && (
                <button
                  type="button"
                  onClick={() => void handleCopyLyrics()}
                  className="inline-flex items-center gap-1 h-7 px-2.5 rounded-lg text-[11.5px] font-medium bg-stone-100 dark:bg-zinc-800 text-stone-600 dark:text-zinc-300 hover:text-stone-950 dark:hover:text-white transition-colors cursor-pointer"
                >
                  {copied ? (
                    <Check className="size-3 text-emerald-600 dark:text-emerald-400" />
                  ) : (
                    <Copy className="size-3" />
                  )}
                  <span>{copied ? t('library.lyricsCopied') : t('library.lyricsCopy')}</span>
                </button>
              )}

              <button
                type="button"
                onClick={onClose}
                aria-label={t('common.close')}
                className="ml-1 inline-grid place-items-center size-7 rounded-full text-stone-400 hover:text-stone-900 hover:bg-stone-100 dark:text-zinc-500 dark:hover:text-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
              >
                <X className="size-4" />
              </button>
            </div>
          </div>

          {/* Scrollable Editorial Lyrics Body with Soft Top/Bottom Feathering */}
          <div className="relative flex-1 min-h-0 flex flex-col">
            <div className="pointer-events-none absolute inset-x-0 top-0 h-6 bg-gradient-to-b from-white dark:from-zinc-900 to-transparent z-10" />
            <div className="pointer-events-none absolute inset-x-0 bottom-0 h-8 bg-gradient-to-t from-white dark:from-zinc-900 to-transparent z-10" />

            <div className="flex-1 overflow-y-auto px-7 sm:px-9 py-7">
              {loading && !lyricsData ? (
                <div className="h-full min-h-[300px] flex flex-col items-center justify-center gap-3">
                  <Loader2 className="size-6 animate-spin text-stone-500 dark:text-zinc-400" />
                  <p className="text-xs text-stone-400 dark:text-zinc-500">
                    {t('library.fetchingSyncedLyricsFrom')}
                  </p>
                </div>
              ) : lyricsData?.instrumental ? (
                <div className="h-full min-h-[300px] flex items-center justify-center">
                  <EmptyState
                    compact
                    illustration={<SearchEmptyEmblem className="size-12" />}
                    title={t('library.instrumentalTrack')}
                    description={t('library.thisTrackIsMarked')}
                  />
                </div>
              ) : lyricsData?.synced && lyricsData.lines.length > 0 ? (
                <div className="space-y-2 pb-6">
                  {lyricsData.lines.map((line, index) => {
                    const prevLine = index > 0 ? lyricsData.lines[index - 1] : null;
                    const isStanzaBreak =
                      prevLine != null && line.timeMs - prevLine.timeMs >= 7500;
                    return (
                      <div
                        key={`${line.timeMs}-${index}`}
                        className={cn(
                          'group/line rounded-xl px-2.5 py-1.5 -mx-2.5 hover:bg-stone-50 dark:hover:bg-zinc-800/45 transition-colors flex items-start gap-3.5',
                          isStanzaBreak && 'mt-5',
                        )}
                      >
                        {showTimestamps && (
                          <span className="text-[11px] font-mono tabular-nums pt-1.5 shrink-0 w-10 text-stone-300 dark:text-zinc-600 group-hover/line:text-stone-500 dark:group-hover/line:text-zinc-400 select-none">
                            {formatLrcTimestamp(line.timeMs)}
                          </span>
                        )}
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <p className="text-[15.5px] sm:text-[16.5px] leading-[1.85] text-stone-800 dark:text-zinc-100">
                            {line.text}
                          </p>
                          {showTranslation && line.translation && (
                            <p className="text-[13px] leading-relaxed text-stone-400 dark:text-zinc-400">
                              {line.translation}
                            </p>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : plainLines.length > 0 ? (
                <div className="space-y-6 pb-6">
                  <div className="space-y-1.5">
                    {plainLines.map((line, idx) =>
                      line.trim() === '' ? (
                        <div key={`gap-${idx}`} className="h-3.5" />
                      ) : (
                        <p
                          key={`pl-${idx}`}
                          className="text-[15.5px] sm:text-[16.5px] leading-[1.85] text-stone-800 dark:text-zinc-100"
                        >
                          {line}
                        </p>
                      ),
                    )}
                  </div>
                  {showTranslation && lyricsData?.translatedLyrics && (
                    <div className="pt-5 border-t border-stone-100 dark:border-zinc-800 space-y-2">
                      <div className="text-[11px] font-semibold uppercase tracking-[0.08em] text-stone-400 dark:text-zinc-500">
                        {t('library.translation')}
                      </div>
                      <div className="space-y-1">
                        {lyricsData.translatedLyrics.split(/\r?\n/).map((line, idx) =>
                          line.trim() === '' ? (
                            <div key={`tgap-${idx}`} className="h-2.5" />
                          ) : (
                            <p
                              key={`tl-${idx}`}
                              className="text-[13.5px] leading-[1.8] text-stone-500 dark:text-zinc-400"
                            >
                              {line}
                            </p>
                          ),
                        )}
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="h-full min-h-[300px] flex items-center justify-center">
                  <EmptyState
                    compact
                    illustration={<SearchEmptyEmblem className="size-12" />}
                    title={t('library.noLyricsFound')}
                    description={t('library.searchedLrclibNeteaseAnd')}
                    action={
                      <Button
                        variant="secondary"
                        size="sm"
                        loading={loading}
                        onClick={() => onRefresh(track)}
                      >
                        {!loading && <RefreshCw className="size-3.5" aria-hidden="true" />}
                        {t('library.retryLookup')}
                      </Button>
                    }
                  />
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
