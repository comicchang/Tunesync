import type {
  CanonicalTrack,
  MusicBrainzTestResultDto,
  TrackVersionType,
} from '@tunesync/shared';
import { drainResponse, MinIntervalLimiter } from '../../adapters/base.js';
import { artistSimilarity, titleSimilarity } from '../matcher.js';
import { cleanTrackTitle, normalizeComparable } from './rules.js';

const DEFAULT_MUSICBRAINZ_API_BASE = 'https://musicbrainz.org/ws/2';
const MUSICBRAINZ_USER_AGENT = 'Tunesync/1.0 (+https://github.com/listill/Tunesync)';
const REQUEST_TIMEOUT_MS = 8_000;
const CACHE_TTL_MS = 30 * 60 * 1000;
const MAX_CACHE_ENTRIES = 2000;

const mbLimiter = new MinIntervalLimiter(1100, 150);

export interface MusicBrainzRecordingEnrichment {
  recordingMbid: string;
  isrc?: string;
  firstReleaseDate?: string;
  disambiguation?: string;
  versionType?: TrackVersionType;
  confidence: number;
  reason?: string;
}

interface CacheEntry {
  value: MusicBrainzRecordingEnrichment | null;
  expiresAt: number;
}

const lookupCache = new Map<string, CacheEntry>();

export function clearMusicBrainzCache(): void {
  lookupCache.clear();
}

function getMusicBrainzApiBase(): string {
  return (process.env.MUSICBRAINZ_API_BASE || DEFAULT_MUSICBRAINZ_API_BASE).replace(/\/+$/, '');
}

function escapeLucenePhrase(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').trim();
}

function normalizeValidIsrc(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  const cleaned = raw.replace(/[\s-]/g, '').trim().toUpperCase();
  if (/^[A-Z]{2}[A-Z0-9]{3}\d{7}$/.test(cleaned)) {
    return cleaned;
  }
  return undefined;
}

function makeCacheKey(title: string, primaryArtist: string): string {
  return `${normalizeComparable(title)}::${normalizeComparable(primaryArtist)}`;
}

function getCached(key: string): { hit: boolean; value: MusicBrainzRecordingEnrichment | null } {
  const entry = lookupCache.get(key);
  if (!entry) {
    return { hit: false, value: null };
  }
  if (Date.now() > entry.expiresAt) {
    lookupCache.delete(key);
    return { hit: false, value: null };
  }
  return { hit: true, value: entry.value };
}

function setCached(key: string, value: MusicBrainzRecordingEnrichment | null): void {
  if (lookupCache.has(key)) {
    lookupCache.delete(key);
  } else if (lookupCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = lookupCache.keys().next().value;
    if (oldestKey !== undefined) {
      lookupCache.delete(oldestKey);
    }
  }
  lookupCache.set(key, {
    value,
    expiresAt: Date.now() + CACHE_TTL_MS,
  });
}

interface MbArtistCredit {
  name?: string;
  artist?: {
    name?: string;
    'sort-name'?: string;
  };
}

interface MbRelease {
  title?: string;
  date?: string;
  'release-group'?: {
    'primary-type'?: string;
    'secondary-types'?: string[];
  };
}

interface MbTag {
  name?: string;
  count?: number;
}

interface MbRecording {
  id?: string;
  title?: string;
  length?: number;
  disambiguation?: string;
  isrcs?: string[];
  'first-release-date'?: string;
  'artist-credit'?: MbArtistCredit[];
  releases?: MbRelease[];
  tags?: MbTag[];
}

interface MbSearchResponse {
  recordings?: MbRecording[];
}

function extractRecordingArtists(rec: MbRecording): string[] {
  const names = new Set<string>();
  for (const credit of rec['artist-credit'] ?? []) {
    const creditName = credit.name?.trim();
    const artistName = credit.artist?.name?.trim();
    if (creditName) names.add(creditName);
    if (artistName) names.add(artistName);
  }
  return [...names];
}

function durationCloseness(sourceMs: number | undefined, candMs: number | undefined): number {
  if (!sourceMs || !candMs) return 0.7;
  const diffSec = Math.abs(sourceMs - candMs) / 1000;
  if (diffSec <= 5) return 1.0;
  if (diffSec <= 15) return 0.85;
  if (diffSec <= 35) return 0.6;
  return 0.25;
}

function inferMusicBrainzVersion(rec: MbRecording): {
  versionType?: TrackVersionType;
  confidence: number;
  reason?: string;
} {
  const disambig = (rec.disambiguation ?? '').trim();
  const disambigLower = disambig.toLowerCase();
  const tagNames = (rec.tags ?? [])
    .map((t) => (t.name ?? '').trim().toLowerCase())
    .filter(Boolean);
  const releases = rec.releases ?? [];
  const secondaryTypes = releases
    .flatMap((r) => r['release-group']?.['secondary-types'] ?? [])
    .map((t) => t.trim().toLowerCase())
    .filter(Boolean);
  const primaryTypes = releases
    .map((r) => (r['release-group']?.['primary-type'] ?? '').trim().toLowerCase())
    .filter(Boolean);

  const hasLiveDisambig =
    /\b(?:live|concert|in concert|bootleg|tour|session)\b|现场|演唱会|音乐节/i.test(disambig);
  const hasLiveTag = tagNames.some((t) => t === 'live' || t === 'concert' || /\blive\b/.test(t));
  const hasLiveSecondary = secondaryTypes.some((t) => t === 'live');
  if (hasLiveDisambig || hasLiveTag || hasLiveSecondary) {
    const signals = [hasLiveDisambig, hasLiveTag, hasLiveSecondary].filter(Boolean).length;
    return {
      versionType: 'LIVE',
      confidence: signals >= 2 ? 0.92 : 0.9,
      reason: disambig
        ? `MusicBrainz 标注现场版 (${disambig})`
        : 'MusicBrainz 标签/发行类型指示为现场录音 (Live)',
    };
  }

  const hasInstrumentalDisambig =
    /\b(?:instrumental|karaoke|off\s*vocal|backing\s*track)\b|伴奏|纯音乐/i.test(disambig);
  const hasInstrumentalTag = tagNames.some((t) => t === 'instrumental' || t === 'karaoke');
  if (hasInstrumentalDisambig || hasInstrumentalTag) {
    return {
      versionType: 'INSTRUMENTAL',
      confidence: 0.88,
      reason: disambig
        ? `MusicBrainz 标注伴奏/纯音乐 (${disambig})`
        : 'MusicBrainz 标签指示为伴奏/纯音乐',
    };
  }

  const hasRemixDisambig =
    /\b(?:remix|club\s*mix|extended\s*mix|radio\s*edit|mashup|dub\s*mix)\b|混音/i.test(disambig);
  const hasRemixTag = tagNames.some((t) => t === 'remix' || t.includes('remix'));
  const hasRemixSecondary = secondaryTypes.some((t) => t === 'remix' || t === 'dj-mix');
  if (hasRemixDisambig || hasRemixTag || hasRemixSecondary) {
    return {
      versionType: 'REMIX',
      confidence: 0.88,
      reason: disambig
        ? `MusicBrainz 标注 Remix (${disambig})`
        : 'MusicBrainz 标签/发行类型指示为 Remix 版本',
    };
  }

  const hasAcousticDisambig =
    /\b(?:acoustic|unplugged)\b|不插电|木吉他/i.test(disambig);
  const hasAcousticTag = tagNames.some((t) => t === 'acoustic' || t === 'unplugged');
  if (hasAcousticDisambig || hasAcousticTag) {
    return {
      versionType: 'ACOUSTIC',
      confidence: 0.88,
      reason: disambig
        ? `MusicBrainz 标注不插电/原声版 (${disambig})`
        : 'MusicBrainz 标签指示为不插电/原声版',
    };
  }

  const hasExplicitStudioDisambig =
    /\b(?:studio|album\s*version|single\s*version|original|remaster(?:ed)?)\b|录音室|原版/i.test(
      disambigLower,
    );
  if (hasExplicitStudioDisambig) {
    return {
      versionType: 'STUDIO',
      confidence: 0.9,
      reason: `MusicBrainz 标注录音室原版 (${disambig})`,
    };
  }

  const hasStudioRelease = primaryTypes.some(
    (t) => t === 'album' || t === 'single' || t === 'ep',
  );
  if (hasStudioRelease) {
    return {
      versionType: 'STUDIO',
      confidence: 0.86,
      reason: 'MusicBrainz 匹配到正式专辑/单曲录音室发行',
    };
  }

  return {
    versionType: 'STUDIO',
    confidence: 0.82,
    reason: 'MusicBrainz 匹配到录音记录且无现场/混音标注',
  };
}

async function fetchMusicBrainzJson<T>(pathAndQuery: string): Promise<{ ok: boolean; status: number; data?: T; error?: string }> {
  if (!process.env.VITEST) {
    await mbLimiter.wait();
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const url = `${getMusicBrainzApiBase()}${pathAndQuery}`;
    const res = await fetch(url, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        'User-Agent': MUSICBRAINZ_USER_AGENT,
      },
      signal: controller.signal,
    });
    if (!res.ok) {
      await drainResponse(res);
      return { ok: false, status: res.status, error: `HTTP ${res.status}` };
    }
    const data = (await res.json()) as T;
    return { ok: true, status: res.status, data };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      error: err instanceof Error ? err.message : String(err),
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function lookupMusicBrainzRecording(track: {
  title: string;
  artists: string[];
  album?: string;
  durationMs?: number;
}): Promise<MusicBrainzRecordingEnrichment | null> {
  const rawTitle = track.title.trim();
  if (!rawTitle) return null;

  const primaryArtist = (track.artists[0] ?? '').trim();
  const cacheKey = makeCacheKey(rawTitle, primaryArtist);
  const cached = getCached(cacheKey);
  if (cached.hit) {
    return cached.value;
  }

  const queryTitle = cleanTrackTitle(rawTitle) || rawTitle;
  const escapedTitle = escapeLucenePhrase(queryTitle);
  if (!escapedTitle) {
    setCached(cacheKey, null);
    return null;
  }

  const query = primaryArtist
    ? `recording:"${escapedTitle}" AND artist:"${escapeLucenePhrase(primaryArtist)}"`
    : `recording:"${escapedTitle}"`;

  const response = await fetchMusicBrainzJson<MbSearchResponse>(
    `/recording?query=${encodeURIComponent(query)}&fmt=json&limit=5`,
  );

  if (!response.ok || !response.data) {
    return null;
  }

  const recordings = response.data.recordings ?? [];
  if (recordings.length === 0) {
    setCached(cacheKey, null);
    return null;
  }

  const sourcePseudo: CanonicalTrack = {
    platform: 'spotify',
    trackId: 'mb-source',
    title: rawTitle,
    artists: track.artists,
    album: track.album,
    durationMs: track.durationMs,
  };

  let bestRec: MbRecording | null = null;
  let bestScore = -1;

  for (const rec of recordings) {
    if (!rec.id || !rec.title) continue;
    const candArtists = extractRecordingArtists(rec);
    const candPseudo: CanonicalTrack = {
      platform: 'spotify',
      trackId: rec.id,
      title: rec.title,
      artists: candArtists,
      durationMs: typeof rec.length === 'number' ? rec.length : undefined,
    };

    const sTitle = titleSimilarity(sourcePseudo, candPseudo);
    const sArtist =
      track.artists.length > 0 ? artistSimilarity(track.artists, candArtists) : 0.8;

    if (sTitle < 0.72 || sArtist < 0.5) {
      continue;
    }

    const sDur = durationCloseness(track.durationMs, candPseudo.durationMs);
    const hasIsrc = Boolean((rec.isrcs ?? []).some((i) => normalizeValidIsrc(i)));
    const albumBoost =
      track.album &&
      (rec.releases ?? []).some(
        (r) => r.title && normalizeComparable(r.title) === normalizeComparable(track.album!),
      )
        ? 0.02
        : 0;
    const score = 0.5 * sTitle + 0.35 * sArtist + 0.15 * sDur + (hasIsrc ? 0.02 : 0) + albumBoost;

    if (score > bestScore) {
      bestScore = score;
      bestRec = rec;
    }
  }

  if (!bestRec || !bestRec.id) {
    setCached(cacheKey, null);
    return null;
  }

  const isrc = (bestRec.isrcs ?? [])
    .map((raw) => normalizeValidIsrc(raw))
    .find((v): v is string => Boolean(v));
  const firstReleaseDate = bestRec['first-release-date']?.trim() || undefined;
  const disambiguation = bestRec.disambiguation?.trim() || undefined;
  const inferred = inferMusicBrainzVersion(bestRec);

  const result: MusicBrainzRecordingEnrichment = {
    recordingMbid: bestRec.id,
    ...(isrc ? { isrc } : {}),
    ...(firstReleaseDate ? { firstReleaseDate } : {}),
    ...(disambiguation ? { disambiguation } : {}),
    ...(inferred.versionType ? { versionType: inferred.versionType } : {}),
    confidence: inferred.confidence,
    ...(inferred.reason ? { reason: inferred.reason } : {}),
  };

  setCached(cacheKey, result);
  return result;
}

export async function testMusicBrainzConnection(): Promise<MusicBrainzTestResultDto> {
  const started = Date.now();
  const query = 'recording:"Bohemian Rhapsody" AND artist:"Queen"';
  const response = await fetchMusicBrainzJson<MbSearchResponse>(
    `/recording?query=${encodeURIComponent(query)}&fmt=json&limit=1`,
  );
  const latencyMs = Date.now() - started;

  if (!response.ok || !response.data) {
    return {
      ok: false,
      latencyMs,
      message: `无法连接 MusicBrainz 服务 (${response.error || '未知错误'})`,
    };
  }

  const sample = response.data.recordings?.[0];
  const sampleMbid = sample?.id?.trim() || undefined;
  return {
    ok: true,
    latencyMs,
    message: sampleMbid
      ? `连接成功 (${latencyMs}ms)，已检索到示例录音 MBID: ${sampleMbid}`
      : `连接成功 (${latencyMs}ms)，MusicBrainz API 响应正常`,
    ...(sampleMbid ? { sampleMbid } : {}),
  };
}
