import type { CanonicalTrack, TrackVersionType } from '@tunesync/shared';
import { drainResponse } from '../adapters/base.js';
import { classifyTrackByRules, cleanTrackTitle, isUnwantedSpamCandidate } from './classifier/rules.js';
import { getEnglishArtistAlias, hasCjkChars, stringSimilarity } from './matcher.js';

export interface PrematchEnrichment {
  isrc?: string;
  previewUrl?: string;
  englishArtistHint?: string;
  source?: 'deezer' | 'itunes';
}

interface DeezerSearchItem {
  id?: number;
  title?: string;
  duration?: number;
  preview?: string;
  artist?: { name?: string };
  album?: { title?: string };
}

interface ItunesSearchItem {
  trackName?: string;
  artistName?: string;
  collectionName?: string;
  trackTimeMillis?: number;
  previewUrl?: string;
}

function scoreRoughCandidate(
  source: CanonicalTrack,
  candTitle: string,
  candArtist: string,
  candAlbum: string | undefined,
  candDurationMs: number | undefined,
  desiredVersion: TrackVersionType | 'ANY',
  extraAliases: string[],
): number {
  const pseudoTrack: CanonicalTrack = {
    platform: 'spotify',
    trackId: 'tmp',
    title: candTitle,
    artists: [candArtist],
    album: candAlbum,
    durationMs: candDurationMs,
  };
  const cls = classifyTrackByRules(pseudoTrack);
  if (isUnwantedSpamCandidate(source, pseudoTrack, cls.versionType)) return 0;

  const sTitle = stringSimilarity(cleanTrackTitle(source.title), cleanTrackTitle(candTitle));
  let sArtist = 0;
  const allSourceArtists = [...source.artists, ...extraAliases];
  for (const sa of allSourceArtists) {
    sArtist = Math.max(sArtist, stringSimilarity(sa, candArtist));
  }
  const versionBonus = desiredVersion === 'ANY' || cls.versionType === desiredVersion ? 0.2 : 0.05;
  return 0.5 * sTitle + 0.3 * sArtist + versionBonus;
}

async function queryDeezerIsrc(
  source: CanonicalTrack,
  desiredVersion: TrackVersionType | 'ANY',
  extraAliases: string[],
): Promise<PrematchEnrichment | null> {
  const cleanTitle = cleanTrackTitle(source.title);
  const primaryArtist = source.artists[0] ?? '';
  const englishAlias = getEnglishArtistAlias(primaryArtist, extraAliases);
  const artistQuery = englishAlias ?? primaryArtist;
  const queryText = `${cleanTitle} ${artistQuery}`.trim();

  try {
    const res = await fetch(
      `https://api.deezer.com/search?q=${encodeURIComponent(queryText)}&limit=6`,
      { signal: AbortSignal.timeout(4500) },
    );
    if (!res.ok) {
      await drainResponse(res);
      return null;
    }
    const json = (await res.json()) as { data?: DeezerSearchItem[] };
    const items = json.data ?? [];
    if (items.length === 0) return null;

    let bestItem: DeezerSearchItem | null = null;
    let bestScore = 0;
    for (const item of items) {
      if (!item.id || !item.title || !item.artist?.name) continue;
      const score = scoreRoughCandidate(
        source,
        item.title,
        item.artist.name,
        item.album?.title,
        item.duration ? item.duration * 1000 : undefined,
        desiredVersion,
        extraAliases,
      );
      if (score > bestScore) {
        bestScore = score;
        bestItem = item;
      }
    }

    if (!bestItem?.id || bestScore < 0.62) return null;

    // Fetch individual Deezer track to retrieve exact ISRC
    const detailRes = await fetch(`https://api.deezer.com/track/${bestItem.id}`, {
      signal: AbortSignal.timeout(4500),
    });
    if (!detailRes.ok) {
      await drainResponse(detailRes);
      return {
        previewUrl: bestItem.preview || undefined,
        englishArtistHint:
          bestItem.artist?.name && !hasCjkChars(bestItem.artist.name)
            ? bestItem.artist.name
            : undefined,
        source: 'deezer',
      };
    }
    const detail = (await detailRes.json()) as { isrc?: string; preview?: string };
    return {
      isrc: detail.isrc?.trim() || undefined,
      previewUrl: detail.preview || bestItem.preview || undefined,
      englishArtistHint:
        bestItem.artist?.name && !hasCjkChars(bestItem.artist.name)
          ? bestItem.artist.name
          : undefined,
      source: 'deezer',
    };
  } catch {
    return null;
  }
}

async function queryItunesPreview(
  source: CanonicalTrack,
  desiredVersion: TrackVersionType | 'ANY',
  extraAliases: string[],
): Promise<PrematchEnrichment | null> {
  const cleanTitle = cleanTrackTitle(source.title);
  const primaryArtist = source.artists[0] ?? '';
  const queryText = `${cleanTitle} ${primaryArtist}`.trim();

  try {
    const res = await fetch(
      `https://itunes.apple.com/search?term=${encodeURIComponent(queryText)}&country=hk&entity=song&limit=6`,
      { signal: AbortSignal.timeout(4500) },
    );
    if (!res.ok) {
      await drainResponse(res);
      return null;
    }
    const json = (await res.json()) as { results?: ItunesSearchItem[] };
    const items = json.results ?? [];
    if (items.length === 0) return null;

    let bestItem: ItunesSearchItem | null = null;
    let bestScore = 0;
    for (const item of items) {
      if (!item.trackName || !item.artistName) continue;
      const score = scoreRoughCandidate(
        source,
        item.trackName,
        item.artistName,
        item.collectionName,
        item.trackTimeMillis,
        desiredVersion,
        extraAliases,
      );
      if (score > bestScore) {
        bestScore = score;
        bestItem = item;
      }
    }

    if (!bestItem || bestScore < 0.62) return null;
    return {
      previewUrl: bestItem.previewUrl || undefined,
      englishArtistHint:
        bestItem.artistName && !hasCjkChars(bestItem.artistName)
          ? bestItem.artistName
          : undefined,
      source: 'itunes',
    };
  } catch {
    return null;
  }
}

/**
 * Plan 2 Free Pre-Matcher: Uses unauthenticated Deezer + iTunes Search APIs (0 Spotify quota)
 * to discover exact ISRC, English artist hints, and 30-second audio previews before querying Spotify.
 */
export async function prematchFreeMetadata(params: {
  sourceTrack: CanonicalTrack;
  desiredVersion: TrackVersionType | 'ANY';
  extraAliases?: string[];
}): Promise<PrematchEnrichment> {
  const aliases = params.extraAliases ?? [];
  const deezer = await queryDeezerIsrc(params.sourceTrack, params.desiredVersion, aliases);
  if (deezer?.isrc) {
    return deezer;
  }
  const itunes = await queryItunesPreview(params.sourceTrack, params.desiredVersion, aliases);
  return {
    isrc: deezer?.isrc,
    previewUrl: deezer?.previewUrl ?? itunes?.previewUrl,
    englishArtistHint: deezer?.englishArtistHint ?? itunes?.englishArtistHint,
    source: deezer ? 'deezer' : itunes ? 'itunes' : undefined,
  };
}
