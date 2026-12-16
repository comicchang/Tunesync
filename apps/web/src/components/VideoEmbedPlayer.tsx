import { ExternalLink, X } from 'lucide-react';
import { PlatformLogo } from './PlatformLogos';
import { Button, cn } from './ui';
import { useI18n } from '../lib/i18n';
import { toSafeHttpUrl } from '../lib/safe-url';

export interface VideoEmbedTarget {
  platform: 'bilibili' | 'youtube';
  videoId: string;
  title: string;
  creatorName?: string;
  externalUrl?: string;
  partNumber?: number;
  startSec?: number;
  badgeText?: string;
}

export function buildOfficialVideoEmbedUrl(target: {
  platform: 'bilibili' | 'youtube';
  videoId: string;
  partNumber?: number;
  startSec?: number;
}): string {
  if (target.platform === 'bilibili') {
    const id = target.videoId.trim();
    const qs = new URLSearchParams({
      page: String(Math.max(1, target.partNumber ?? 1)),
      high_quality: '1',
      danmaku: '0',
      autoplay: '1',
    });
    if (/^av(\d+)$/i.test(id)) {
      qs.set('aid', id.replace(/^av/i, ''));
    } else {
      qs.set('bvid', id);
    }
    if (target.startSec && target.startSec > 0) {
      qs.set('t', String(Math.floor(target.startSec)));
    }
    return `https://player.bilibili.com/player.html?${qs.toString()}`;
  }

  const qs = new URLSearchParams({
    autoplay: '1',
    rel: '0',
    modestbranding: '1',
  });
  if (target.startSec && target.startSec > 0) {
    qs.set('start', String(Math.floor(target.startSec)));
  }
  return `https://www.youtube-nocookie.com/embed/${encodeURIComponent(target.videoId.trim())}?${qs.toString()}`;
}

export function getOfficialVideoWatchUrl(target: {
  platform: 'bilibili' | 'youtube';
  videoId: string;
  externalUrl?: string;
  partNumber?: number;
  startSec?: number;
}): string {
  const safeExternal = toSafeHttpUrl(target.externalUrl);
  if (safeExternal) return safeExternal;
  if (target.platform === 'bilibili') {
    const base = `https://www.bilibili.com/video/${encodeURIComponent(target.videoId.trim())}`;
    const qs = new URLSearchParams();
    if (target.partNumber && target.partNumber > 1) qs.set('p', String(target.partNumber));
    if (target.startSec && target.startSec > 0) qs.set('t', String(Math.floor(target.startSec)));
    const s = qs.toString();
    return s ? `${base}?${s}` : base;
  }
  const base = `https://www.youtube.com/watch?v=${encodeURIComponent(target.videoId.trim())}`;
  return target.startSec && target.startSec > 0
    ? `${base}&t=${Math.floor(target.startSec)}s`
    : base;
}

export function VideoEmbedPlayer({
  target,
  onClose,
  compact = false,
  frameless = false,
  className,
}: {
  target: VideoEmbedTarget;
  onClose?: () => void;
  compact?: boolean;
  frameless?: boolean;
  className?: string;
}) {
  const { t } = useI18n();
  const embedUrl = buildOfficialVideoEmbedUrl(target);
  const watchUrl = getOfficialVideoWatchUrl(target);

  if (frameless) {
    return (
      <div
        className={cn(
          'group/embed relative w-full bg-black overflow-hidden',
          compact ? 'aspect-[16/8.5] max-h-[300px]' : 'aspect-video',
          className,
        )}
      >
        <iframe
          key={embedUrl}
          src={embedUrl}
          title={target.title}
          className="absolute inset-0 size-full border-0"
          sandbox="allow-scripts allow-same-origin allow-presentation allow-popups"
          referrerPolicy="strict-origin-when-cross-origin"
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
          allowFullScreen
        />
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label={t('common.close')}
            title={t('common.close')}
            className="absolute top-3 right-3 z-10 size-8 rounded-full bg-black/60 hover:bg-black/80 text-white/90 hover:text-white backdrop-blur-md border border-white/15 inline-grid place-items-center opacity-0 group-hover/embed:opacity-100 focus-visible:opacity-100 transition-opacity cursor-pointer"
          >
            <X className="size-4" />
          </button>
        )}
      </div>
    );
  }

  return (
    <div
      className={cn(
        'rounded-xl border border-stone-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-hidden shadow-xs animate-ts-panel',
        className,
      )}
    >
      <div className="px-3.5 py-2 border-b border-stone-100 dark:border-zinc-800 flex items-center justify-between gap-2 bg-white dark:bg-zinc-900">
        <div className="flex items-center gap-2 min-w-0">
          <PlatformLogo platform={target.platform} className="size-4 shrink-0" />
          {target.badgeText && (
            <span className="px-1.5 py-0.5 rounded text-[10.5px] font-mono font-medium bg-stone-100 text-[#c94a22] dark:bg-zinc-800 dark:text-[#e86b3c] shrink-0">
              {target.badgeText}
            </span>
          )}
          <span
            className="text-xs font-medium text-[#141413] dark:text-zinc-100 truncate"
            title={target.title}
          >
            {target.title}
          </span>
          {target.creatorName && (
            <span className="hidden sm:inline text-[11px] text-stone-400 dark:text-zinc-400 truncate shrink-0 max-w-[160px]">
              · {target.creatorName}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <a
            href={watchUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 h-7 px-2 rounded-md text-[11.5px] font-medium text-stone-500 dark:text-zinc-300 hover:text-[#141413] hover:bg-stone-100 dark:hover:bg-zinc-800 transition-colors"
          >
            <ExternalLink className="size-3" aria-hidden="true" />
            <span className="hidden sm:inline">{t('videoLibrary.openVideo')}</span>
          </a>
          {onClose && (
            <Button
              variant="ghost"
              size="xs"
              iconOnly
              onClick={onClose}
              aria-label={t('common.close')}
              title={t('common.close')}
            >
              <X className="size-3.5" />
            </Button>
          )}
        </div>
      </div>

      <div
        className={cn(
          'relative w-full bg-black',
          compact ? 'aspect-[16/8.5] max-h-[300px]' : 'aspect-video',
        )}
      >
        <iframe
          key={embedUrl}
          src={embedUrl}
          title={target.title}
          className="absolute inset-0 size-full border-0"
          sandbox="allow-scripts allow-same-origin allow-presentation allow-popups"
          referrerPolicy="strict-origin-when-cross-origin"
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
          allowFullScreen
        />
      </div>
    </div>
  );
}
