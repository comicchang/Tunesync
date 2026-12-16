import { ExternalLink, Headphones } from 'lucide-react';
import type { CanonicalTrack } from '@tunesync/shared';
import { useI18n } from '../lib/i18n';
import { toSafeAppDeepLink, toSafeHttpUrl } from '../lib/safe-url';
import { getPlatformLabel } from './Badges';
import { cn } from './ui';

export interface ResolvedTrackLinks {
  webUrl: string | null;
  appUrl: string | null;
}

export function getTrackLinks(
  track: CanonicalTrack,
  storefront?: string | null,
): ResolvedTrackLinks {
  const id = track.trackId?.trim();
  const explicitWeb = toSafeHttpUrl(track.externalUrl) ?? null;
  const searchQuery = [track.title, ...track.artists].filter(Boolean).join(' ').trim();

  if (track.platform === 'spotify') {
    const webUrl = explicitWeb || (id ? `https://open.spotify.com/track/${encodeURIComponent(id)}` : null);
    const appUrl = id ? `spotify:track:${encodeURIComponent(id)}` : null;
    return { webUrl, appUrl };
  }

  if (track.platform === 'apple_music') {
    const sf = (storefront || 'cn').toLowerCase();
    const isLibraryOnly = !id || id.startsWith('i.');
    const webUrl =
      explicitWeb ||
      (!isLibraryOnly ? `https://music.apple.com/${sf}/song/${encodeURIComponent(id)}` : null);
    const appUrl = webUrl
      ? toSafeAppDeepLink(webUrl.replace(/^https?:\/\//i, 'music://')) ?? null
      : null;
    return { webUrl, appUrl };
  }

  if (track.platform === 'qqmusic') {
    const webUrl =
      explicitWeb || (id ? `https://y.qq.com/n/ryqq/songDetail/${encodeURIComponent(id)}` : null);
    return { webUrl, appUrl: null };
  }

  if (track.platform === 'netease') {
    const webUrl =
      explicitWeb || (id ? `https://music.163.com/#/song?id=${encodeURIComponent(id)}` : null);
    const appUrl = id ? `orpheus://song/${encodeURIComponent(id)}` : null;
    return { webUrl, appUrl };
  }

  if (track.platform === 'youtube_music') {
    const webUrl =
      explicitWeb || (id ? `https://music.youtube.com/watch?v=${encodeURIComponent(id)}` : null);
    return { webUrl, appUrl: null };
  }

  if (track.platform === 'tidal') {
    const webUrl =
      explicitWeb ||
      (id
        ? `https://listen.tidal.com/track/${encodeURIComponent(id)}`
        : searchQuery
          ? `https://listen.tidal.com/search?q=${encodeURIComponent(searchQuery)}`
          : null);
    const appUrl = id ? `tidal://track/${encodeURIComponent(id)}` : null;
    return { webUrl, appUrl };
  }

  if (track.platform === 'deezer') {
    const webUrl =
      explicitWeb ||
      (id
        ? `https://www.deezer.com/track/${encodeURIComponent(id)}`
        : searchQuery
          ? `https://www.deezer.com/search/${encodeURIComponent(searchQuery)}`
          : null);
    const appUrl = id ? `deezer://www.deezer.com/track/${encodeURIComponent(id)}` : null;
    return { webUrl, appUrl };
  }

  if (track.platform === 'qobuz') {
    const webUrl =
      explicitWeb ||
      (id
        ? `https://open.qobuz.com/track/${encodeURIComponent(id)}`
        : searchQuery
          ? `https://play.qobuz.com/search?q=${encodeURIComponent(searchQuery)}`
          : null);
    return { webUrl, appUrl: null };
  }

  if (track.platform === 'bilibili') {
    const webUrl =
      explicitWeb ||
      (id
        ? `https://www.bilibili.com/video/${encodeURIComponent(id)}`
        : searchQuery
          ? `https://search.bilibili.com/all?keyword=${encodeURIComponent(searchQuery)}`
          : null);
    return { webUrl, appUrl: null };
  }

  if (track.platform === 'youtube') {
    const webUrl =
      explicitWeb ||
      (id
        ? `https://www.youtube.com/watch?v=${encodeURIComponent(id)}`
        : searchQuery
          ? `https://www.youtube.com/results?search_query=${encodeURIComponent(searchQuery)}`
          : null);
    return { webUrl, appUrl: null };
  }

  return { webUrl: explicitWeb, appUrl: null };
}

interface Props {
  track: CanonicalTrack;
  storefront?: string | null;
  compact?: boolean;
  className?: string;
}

export function TrackOpenLinks({ track, storefront, compact = false, className }: Props) {
  const { t, isEn } = useI18n();
  const { webUrl, appUrl } = getTrackLinks(track, storefront);
  if (!webUrl && !appUrl) return null;

  const platformName = getPlatformLabel(track.platform, isEn) ?? track.platform;

  if (compact) {
    return (
      <span
        className={cn('inline-flex items-center gap-1 shrink-0 align-middle', className)}
        onClick={(e) => e.stopPropagation()}
      >
        {appUrl && (
          <a
            href={appUrl}
            title={t('trackLinks.openInDesktopApp', { platformName })}
            aria-label={t('trackLinks.openInDesktopApp', { platformName })}
            className="inline-grid place-items-center size-5 rounded text-slate-400 dark:text-zinc-500 hover:text-[#b9481d] dark:hover:text-[#ee8358] hover:bg-stone-100 dark:hover:bg-zinc-800/50 transition-colors"
          >
            <Headphones className="size-3" aria-hidden="true" />
          </a>
        )}
        {webUrl && (
          <a
            href={webUrl}
            target="_blank"
            rel="noopener noreferrer"
            title={t('trackLinks.openOnWeb', { platformName })}
            aria-label={t('trackLinks.openOnWeb', { platformName })}
            className="inline-grid place-items-center size-5 rounded text-slate-400 dark:text-zinc-500 hover:text-[#b9481d] dark:hover:text-[#ee8358] hover:bg-stone-100 dark:hover:bg-zinc-800/50 transition-colors"
          >
            <ExternalLink className="size-3" aria-hidden="true" />
          </a>
        )}
      </span>
    );
  }

  return (
    <span
      className={cn('inline-flex items-center gap-1 shrink-0', className)}
      onClick={(e) => e.stopPropagation()}
    >
      {appUrl && (
        <a
          href={appUrl}
          title={t('trackLinks.openInAppTo', { platformName })}
          className="inline-flex items-center gap-1 h-7 px-2 rounded-md text-[11.5px] font-medium border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-slate-600 dark:text-zinc-300 hover:text-[#b9481d] dark:hover:text-[#ee8358] hover:border-stone-400 dark:hover:border-zinc-700 hover:bg-stone-100/50 dark:hover:bg-zinc-800/40 transition-colors whitespace-nowrap"
        >
          <Headphones className="size-3 shrink-0" aria-hidden="true" />
          {t('trackLinks.openInApp')}
        </a>
      )}
      {webUrl && (
        <a
          href={webUrl}
          target="_blank"
          rel="noopener noreferrer"
          title={t('trackLinks.openOnWeb', { platformName })}
          className={cn(
            'inline-flex items-center justify-center gap-1 h-7 rounded-md text-[11.5px] font-medium border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-slate-600 dark:text-zinc-300 hover:text-[#b9481d] dark:hover:text-[#ee8358] hover:border-stone-400 dark:hover:border-zinc-700 hover:bg-stone-100/50 dark:hover:bg-zinc-800/40 transition-colors whitespace-nowrap',
            appUrl ? 'w-7 px-0' : 'px-2',
          )}
        >
          <ExternalLink className="size-3 shrink-0" aria-hidden="true" />
          {!appUrl && <span>{t('trackLinks.openOnWeb2')}</span>}
        </a>
      )}
    </span>
  );
}
