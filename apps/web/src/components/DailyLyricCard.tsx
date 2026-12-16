import { useEffect, useState } from 'react';
import {
  Download,
  ExternalLink,
  Loader2,
  Music2,
  Pause,
  Play,
  Quote,
  RefreshCw,
} from 'lucide-react';
import type { DashboardLyricQuoteDto, Platform } from '@tunesync/shared';
import { api } from '../api';
import { useI18n } from '../lib/i18n';
import { getTrackLinks } from './TrackOpenLinks';
import { cn } from './ui';

interface DailyLyricCardProps {
  lyricQuote: DashboardLyricQuoteDto | null;
  loading: boolean;
  dateKey: string;
  activeTrackKey: string | null;
  loadingTrackKey: string | null;
  isPlaying: boolean;
  onPlayTrack: (track: {
    key: string;
    title: string;
    artists: string[];
    album?: string;
    coverUrl?: string;
    previewUrl?: string;
    isrc?: string;
  }) => void;
  onNextSong: () => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

const LAUNCH_ORDER: Platform[] = [
  'spotify',
  'apple_music',
  'netease',
  'qqmusic',
  'tidal',
  'deezer',
  'youtube_music',
  'qobuz',
];

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function loadProxiedImage(rawUrl: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    const timer = window.setTimeout(() => {
      img.onload = null;
      img.onerror = null;
      resolve(null);
    }, 4500);
    img.onload = () => {
      window.clearTimeout(timer);
      resolve(img);
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      resolve(null);
    };
    img.src = api.getDashboardCoverProxyUrl(rawUrl);
  });
}

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string[] {
  const result: string[] = [];
  let current = '';
  for (const ch of text) {
    const test = current + ch;
    if (ctx.measureText(test).width > maxWidth && current) {
      result.push(current);
      current = ch;
    } else {
      current = test;
    }
  }
  if (current) result.push(current);
  return result;
}

export function DailyLyricCard({
  lyricQuote,
  loading,
  dateKey,
  activeTrackKey,
  loadingTrackKey,
  isPlaying,
  onPlayTrack,
  onNextSong,
  onNotify,
}: DailyLyricCardProps) {
  const { t } = useI18n();
  const [quoteIdx, setQuoteIdx] = useState(0);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    setQuoteIdx(0);
  }, [lyricQuote?.id]);

  const quotes = lyricQuote?.allQuotes?.length
    ? lyricQuote.allQuotes
    : lyricQuote
      ? [{ lines: lyricQuote.lines, translationLines: lyricQuote.translationLines }]
      : [];
  const activeQuote = quotes[quoteIdx % Math.max(1, quotes.length)] ?? null;
  const canCycleLines = quotes.length > 1;

  const handleOpenInApp = () => {
    if (!lyricQuote) return;
    const tr = lyricQuote.track;
    const map = tr.platformTracks ?? { [tr.platform]: tr.trackId };
    let chosenPlatform = tr.platform;
    let chosenId = tr.trackId;
    for (const p of LAUNCH_ORDER) {
      if (map[p]) {
        chosenPlatform = p;
        chosenId = map[p]!;
        break;
      }
    }
    const links = getTrackLinks({
      platform: chosenPlatform,
      trackId: chosenId,
      title: tr.title,
      artists: tr.artists,
      album: tr.album,
    });
    if (links.appUrl) {
      window.location.href = links.appUrl;
    } else if (links.webUrl) {
      window.open(links.webUrl, '_blank', 'noopener,noreferrer');
    }
  };

  const handleExportPng = async () => {
    if (!lyricQuote || !activeQuote) return;
    setExporting(true);
    try {
      const W = 1080;
      const H = 680;
      const scale = 2;
      const canvas = document.createElement('canvas');
      canvas.width = W * scale;
      canvas.height = H * scale;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas unsupported');
      ctx.scale(scale, scale);

      const sansFont =
        '-apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif';
      const serifFont =
        '"Songti SC", "Noto Serif SC", Georgia, "Times New Roman", serif';
      const monoFont = '"SFMono-Regular", ui-monospace, Menlo, Consolas, monospace';

      // Warm archival paper card
      drawRoundedRect(ctx, 0, 0, W, H, 28);
      ctx.fillStyle = '#FAF9F5';
      ctx.fill();
      ctx.strokeStyle = 'rgba(28, 25, 23, 0.12)';
      ctx.lineWidth = 2;
      ctx.stroke();

      // Subtle top eyebrow
      ctx.fillStyle = '#78716C';
      ctx.font = `600 13px ${monoFont}`;
      ctx.fillText(`TUNESYNC · ${t('home.lyricEyebrow').toUpperCase()}  /  ${dateKey}`, 64, 68);

      // Decorative opening quotation mark
      ctx.fillStyle = 'rgba(28, 25, 23, 0.10)';
      ctx.font = `700 112px ${serifFont}`;
      ctx.fillText('“', 56, 196);

      // Poetic lyric lines
      ctx.fillStyle = '#18181B';
      ctx.font = `600 34px ${sansFont}`;
      let cursorY = 230;
      for (const line of activeQuote.lines) {
        const wrapped = wrapCanvasText(ctx, line, W - 140);
        for (const row of wrapped) {
          ctx.fillText(row, 68, cursorY);
          cursorY += 54;
        }
      }

      if (activeQuote.translationLines && activeQuote.translationLines.length > 0) {
        cursorY += 8;
        ctx.fillStyle = '#57534E';
        ctx.font = `400 20px ${sansFont}`;
        for (const tLine of activeQuote.translationLines) {
          const wrapped = wrapCanvasText(ctx, tLine, W - 140);
          for (const row of wrapped) {
            ctx.fillText(row, 68, cursorY);
            cursorY += 32;
          }
        }
      }

      // Bottom divider
      ctx.strokeStyle = 'rgba(28, 25, 23, 0.10)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(64, H - 156);
      ctx.lineTo(W - 64, H - 156);
      ctx.stroke();

      // Cover art + track metadata
      const tr = lyricQuote.track;
      const coverImg = tr.coverUrl ? await loadProxiedImage(tr.coverUrl) : null;
      const coverX = 64;
      const coverY = H - 128;
      const coverSize = 76;
      if (coverImg) {
        ctx.save();
        drawRoundedRect(ctx, coverX, coverY, coverSize, coverSize, 12);
        ctx.clip();
        const minSide = Math.min(coverImg.naturalWidth || 76, coverImg.naturalHeight || 76);
        const sx = ((coverImg.naturalWidth || 76) - minSide) / 2;
        const sy = ((coverImg.naturalHeight || 76) - minSide) / 2;
        ctx.drawImage(coverImg, sx, sy, minSide, minSide, coverX, coverY, coverSize, coverSize);
        ctx.restore();
      } else {
        drawRoundedRect(ctx, coverX, coverY, coverSize, coverSize, 12);
        ctx.fillStyle = '#ECEAE4';
        ctx.fill();
      }

      ctx.fillStyle = '#18181B';
      ctx.font = `600 22px ${sansFont}`;
      ctx.fillText(tr.title, coverX + 96, coverY + 32);

      ctx.fillStyle = '#57534E';
      ctx.font = `400 16px ${sansFont}`;
      const subParts = [
        tr.artists.join(' / '),
        ...(tr.album ? [tr.album] : []),
        ...(tr.releaseYear ? [String(tr.releaseYear)] : []),
      ];
      ctx.fillText(subParts.join(' · '), coverX + 96, coverY + 62);

      // Signature bottom right
      ctx.fillStyle = '#A8A29E';
      ctx.font = `500 12px ${monoFont}`;
      const sig = 'Tunesync · Lyric Bookmark';
      const sigW = ctx.measureText(sig).width;
      ctx.fillText(sig, W - 64 - sigW, coverY + 62);

      const link = document.createElement('a');
      link.download = `tunesync-lyric-${dateKey}.png`;
      link.href = canvas.toDataURL('image/png');
      link.click();
      onNotify(t('home.lyricCardSaved'));
    } catch {
      onNotify(t('home.shareCardFailed'), true);
    } finally {
      setExporting(false);
    }
  };

  const track = lyricQuote?.track;
  const active = Boolean(track && activeTrackKey === track.key);
  const busy = Boolean(track && loadingTrackKey === track.key);

  return (
    <section className="rounded-2xl border border-stone-200/90 dark:border-zinc-800 bg-[#FAF9F5] dark:bg-zinc-900/90 flex flex-col justify-between overflow-hidden shadow-2xs h-full">
      {/* Header */}
      <div className="px-5 py-4 border-b border-stone-200/70 dark:border-zinc-800/80 flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2 min-w-0">
          <Quote className="size-4 text-stone-500 dark:text-zinc-400 shrink-0" />
          <h3 className="text-[14px] font-semibold text-stone-900 dark:text-zinc-100 truncate">
            {t('home.lyricEyebrow')}
          </h3>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {canCycleLines && (
            <button
              type="button"
              onClick={() => setQuoteIdx((prev) => (prev + 1) % quotes.length)}
              className="inline-flex items-center gap-1 h-7 px-2.5 rounded-lg text-xs font-medium text-stone-600 dark:text-zinc-300 bg-white/80 dark:bg-zinc-800/80 border border-stone-200/80 dark:border-zinc-700 hover:text-stone-900 dark:hover:text-zinc-100 transition-colors cursor-pointer"
            >
              {t('home.lyricNextLine')}
            </button>
          )}
          <button
            type="button"
            disabled={loading}
            onClick={onNextSong}
            className="inline-flex items-center gap-1 h-7 px-2.5 rounded-lg text-xs font-medium text-stone-600 dark:text-zinc-300 bg-white/80 dark:bg-zinc-800/80 border border-stone-200/80 dark:border-zinc-700 hover:text-stone-900 dark:hover:text-zinc-100 transition-colors cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={cn('size-3', loading && 'animate-spin')} />
            <span>{t('home.lyricNextSong')}</span>
          </button>
          {lyricQuote && activeQuote && (
            <button
              type="button"
              disabled={exporting}
              onClick={() => void handleExportPng()}
              className="inline-flex items-center gap-1 h-7 px-2.5 rounded-lg text-xs font-medium bg-stone-900 text-white dark:bg-zinc-100 dark:text-zinc-900 hover:opacity-90 transition-opacity cursor-pointer disabled:opacity-50"
            >
              {exporting ? (
                <Loader2 className="size-3 animate-spin" />
              ) : (
                <Download className="size-3" />
              )}
              <span>{t('home.lyricSaveCard')}</span>
            </button>
          )}
        </div>
      </div>

      {/* Body */}
      <div className="px-5 py-6 flex-1 flex flex-col justify-center">
        {loading && !lyricQuote ? (
          <div className="flex items-center justify-center gap-2 py-8 text-xs text-stone-500 dark:text-zinc-400">
            <Loader2 className="size-4 animate-spin" />
            <span>{t('home.lyricLoading')}</span>
          </div>
        ) : !lyricQuote || !activeQuote ? (
          <p className="text-xs text-center text-stone-500 dark:text-zinc-400 py-8 leading-relaxed">
            {t('home.lyricEmpty')}
          </p>
        ) : (
          <blockquote className="space-y-2.5 pl-4 border-l-2 border-stone-300 dark:border-zinc-700">
            <div className="space-y-1.5">
              {activeQuote.lines.map((line, i) => (
                <p
                  key={`${i}:${line}`}
                  className="text-[16px] sm:text-[17px] font-medium text-stone-900 dark:text-zinc-100 leading-relaxed tracking-tight"
                >
                  {line}
                </p>
              ))}
            </div>
            {activeQuote.translationLines && activeQuote.translationLines.length > 0 && (
              <div className="space-y-0.5 pt-0.5">
                {activeQuote.translationLines.map((tLine, i) => (
                  <p
                    key={`t:${i}:${tLine}`}
                    className="text-xs text-stone-500 dark:text-zinc-400 leading-relaxed"
                  >
                    {tLine}
                  </p>
                ))}
              </div>
            )}
          </blockquote>
        )}
      </div>

      {/* Footer Track Bar */}
      {track && (
        <div className="px-5 py-3.5 border-t border-stone-200/70 dark:border-zinc-800/80 bg-white/60 dark:bg-zinc-950/30 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() =>
                onPlayTrack({
                  key: track.key,
                  title: track.title,
                  artists: track.artists,
                  album: track.album,
                  coverUrl: track.coverUrl,
                  previewUrl: track.previewUrl,
                  isrc: track.isrc,
                })
              }
              className="group/l relative size-10 rounded-lg overflow-hidden shrink-0 ring-1 ring-stone-200/90 dark:ring-zinc-700 bg-stone-100 dark:bg-zinc-800 cursor-pointer"
            >
              {track.coverUrl ? (
                <img
                  src={track.coverUrl}
                  alt={track.title}
                  loading="lazy"
                  referrerPolicy="no-referrer"
                  className="size-full object-cover" decoding="async"
                />
              ) : (
                <div className="size-full grid place-items-center text-stone-400">
                  <Music2 className="size-4" />
                </div>
              )}
              <span
                className={cn(
                  'absolute inset-0 bg-black/45 text-white grid place-items-center transition-opacity',
                  active || busy ? 'opacity-100' : 'opacity-0 group-hover/l:opacity-100',
                )}
              >
                {busy ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : active && isPlaying ? (
                  <Pause className="size-3.5" />
                ) : (
                  <Play className="size-3.5 translate-x-[0.5px]" />
                )}
              </span>
            </button>

            <div className="min-w-0">
              <div className="text-[13px] font-medium text-stone-900 dark:text-zinc-100 truncate">
                {track.title}
              </div>
              <div className="text-xs text-stone-500 dark:text-zinc-400 truncate">
                {[
                  track.artists.join(' / '),
                  track.album,
                  track.releaseYear ? String(track.releaseYear) : null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={handleOpenInApp}
            className="inline-flex items-center gap-1 text-xs font-medium text-stone-500 dark:text-zinc-400 hover:text-stone-900 dark:hover:text-zinc-100 transition-colors cursor-pointer shrink-0"
          >
            <ExternalLink className="size-3.5" />
          </button>
        </div>
      )}
    </section>
  );
}
