import crypto from 'node:crypto';
import OpenAI from 'openai';
import { and, desc, eq } from 'drizzle-orm';
import type {
  AiSettings,
  DashboardCapsuleTagKind,
  DashboardDecadeKey,
  DashboardEraBucketDto,
  DashboardHomeDto,
  DashboardLightStatusDto,
  DashboardLinerNoteCategory,
  DashboardLinerNoteDto,
  DashboardLinerNoteTrackDto,
  DashboardMosaicCoverDto,
  DashboardPassportDto,
  DashboardPlatformFootprintDto,
  DashboardPulseTrackDto,
  DashboardTimeCapsuleTrackDto,
  DashboardTodayPulseDto,
  DashboardTopArtistDto,
  Platform,
} from '@tunesync/shared';
import {
  dailyDiscoveryRuns,
  dailyDiscoveryTracks,
  dailyLinerNotes,
  platformAccounts,
  releaseRadarRuns,
  syncRules,
  type DbContext,
} from '../db/index.js';
import type { DailyDiscoveryService } from './daily-discovery.js';
import {
  formatDateKeyInTimezone,
  resolveDefaultTimezone,
  type DailyMixService,
} from './daily-mix.js';
import type { DeadTrackMonitorService } from './dead-track-monitor.js';
import { buildLibraryIndex, type EnrichedLibraryEntry } from './library.js';
import type { SyncService } from './sync-engine.js';
import { getCurrentUserId } from './user-context.js';

const MUSIC_PLATFORMS = new Set<Platform>([
  'qqmusic',
  'netease',
  'spotify',
  'apple_music',
  'youtube_music',
  'tidal',
  'deezer',
  'qobuz',
  'navidrome',
  'jellyfin',
  'plex',
]);

const PLATFORM_NAMES_ZH: Partial<Record<Platform, string>> = {
  qqmusic: 'QQ 音乐',
  netease: '网易云音乐',
  spotify: 'Spotify',
  apple_music: 'Apple Music',
  youtube_music: 'YouTube Music',
  tidal: 'Tidal',
  deezer: 'Deezer',
  qobuz: 'Qobuz',
  navidrome: 'Navidrome',
  jellyfin: 'Jellyfin',
  plex: 'Plex',
  bilibili: 'B 站',
  youtube: 'YouTube',
};

const VALID_LINER_CATEGORIES = new Set<DashboardLinerNoteCategory>([
  'inspiration',
  'awards',
  'artist_trivia',
  'album_story',
  'library_memory',
]);

const COVER_PROXY_HOST_SUFFIXES = [
  '.gtimg.cn',
  '.qq.com',
  '.music.126.net',
  '.126.net',
  '.scdn.co',
  '.mzstatic.com',
  '.dzcdn.net',
  '.googleusercontent.com',
  '.ytimg.com',
  '.tidal.com',
  '.qobuz.com',
  '.hdslb.com',
  '.bilivideo.com',
];

export function isAllowedCoverProxyUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
    ) {
      return false;
    }
    return COVER_PROXY_HOST_SUFFIXES.some(
      (suffix) => host === suffix.slice(1) || host.endsWith(suffix),
    );
  } catch {
    return false;
  }
}

function parseReleaseYear(releaseDate?: string): number | undefined {
  if (!releaseDate) return undefined;
  const m = /^(\d{4})/.exec(releaseDate.trim());
  if (!m) return undefined;
  const yr = Number(m[1]);
  if (yr < 1920 || yr > 2035) return undefined;
  return yr;
}

function yearToDecade(year: number): DashboardDecadeKey {
  if (year < 1990) return 'before90s';
  if (year < 2000) return '90s';
  if (year < 2010) return '00s';
  if (year < 2020) return '10s';
  return '20s';
}

function hashSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function seededRandom(seed: number): () => number {
  let state = seed || 1;
  return () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

function pickSeeded<T>(items: T[], rand: () => number): T | null {
  if (items.length === 0) return null;
  const idx = Math.floor(rand() * items.length);
  return items[idx] ?? items[0] ?? null;
}

function extractJsonObject(raw: string): Record<string, unknown> | null {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced?.[1]?.trim() || (() => {
    const start = trimmed.indexOf('{');
    const end = trimmed.lastIndexOf('}');
    return start >= 0 && end > start ? trimmed.slice(start, end + 1) : trimmed;
  })();
  try {
    const parsed = JSON.parse(candidate) as unknown;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function cleanEditorialText(input: string): string {
  return input
    .replace(/—+/g, '，')
    .replace(/\s+/g, ' ')
    .trim();
}

function pickRepresentativeVariant(entry: EnrichedLibraryEntry): {
  platform: Platform;
  trackId: string;
} {
  return {
    platform: entry.dto.platform,
    trackId: entry.dto.trackId,
  };
}

function decadeLabelZh(d: DashboardDecadeKey): string {
  switch (d) {
    case 'before90s':
      return '80s 及以前';
    case '90s':
      return '90 年代';
    case '00s':
      return '00 年代';
    case '10s':
      return '10 年代';
    case '20s':
      return '20 年代';
  }
}

function decadeLabelEn(d: DashboardDecadeKey): string {
  switch (d) {
    case 'before90s':
      return 'Pre-90s';
    case '90s':
      return '1990s';
    case '00s':
      return '2000s';
    case '10s':
      return '2010s';
    case '20s':
      return '2020s';
  }
}

export class DashboardHomeService {
  constructor(
    private readonly ctx: DbContext,
    private readonly syncService: SyncService,
    private readonly dailyMixService: DailyMixService,
    private readonly dailyDiscoveryService: DailyDiscoveryService,
    private readonly deadTrackMonitor: DeadTrackMonitorService,
  ) {}

  private resolveLlmConfig(): AiSettings | null {
    const discoveryAi = this.syncService.getAiSettingsForScope('discovery');
    if (discoveryAi.mode !== 'disabled' && discoveryAi.model?.trim()) {
      return discoveryAi;
    }
    const baseAi = this.syncService.getAiSettings();
    if (baseAi.mode !== 'disabled' && baseAi.model?.trim()) {
      return baseAi;
    }
    return null;
  }

  private getTodayDateKey(userId: string): string {
    try {
      const cfg = this.dailyMixService.getConfig(userId);
      return formatDateKeyInTimezone(new Date(), cfg.timezone);
    } catch {
      return formatDateKeyInTimezone(new Date(), resolveDefaultTimezone());
    }
  }

  private buildPassport(
    userId: string,
    entries: EnrichedLibraryEntry[],
    dateKey: string,
  ): DashboardPassportDto {
    const accounts = this.ctx.db
      .select()
      .from(platformAccounts)
      .where(eq(platformAccounts.userId, userId))
      .all();
    const connectedPlatforms = [
      ...new Set(accounts.map((a) => a.platform as Platform).filter((p) => MUSIC_PLATFORMS.has(p))),
    ];

    let totalDurationMs = 0;
    let multiPlatformGemsCount = 0;
    let classifiedCount = 0;
    let studioCount = 0;

    const artistMap = new Map<
      string,
      { displayName: string; count: number; coverUrl?: string; sampleTrackTitle?: string }
    >();
    const platformCounts = new Map<Platform, number>();
    const decadeCounts: Record<DashboardDecadeKey, number> = {
      before90s: 0,
      '90s': 0,
      '00s': 0,
      '10s': 0,
      '20s': 0,
    };
    let oldestTrack: DashboardPassportDto['oldestTrack'] = null;

    for (const entry of entries) {
      const dto = entry.dto;
      if (dto.durationMs && dto.durationMs > 0 && dto.durationMs < 3_600_000) {
        totalDurationMs += dto.durationMs;
      }
      if (entry.platforms.size >= 3) {
        multiPlatformGemsCount += 1;
      }
      if (dto.versionType && dto.versionType !== 'UNKNOWN') {
        classifiedCount += 1;
        if (dto.versionType === 'STUDIO') studioCount += 1;
      }

      for (const p of entry.platforms) {
        if (!MUSIC_PLATFORMS.has(p)) continue;
        platformCounts.set(p, (platformCounts.get(p) ?? 0) + 1);
      }

      const primaryArtist = dto.artists[0]?.trim();
      if (primaryArtist) {
        const key = primaryArtist.toLowerCase();
        const existing = artistMap.get(key);
        if (existing) {
          existing.count += 1;
          if (!existing.coverUrl && dto.coverUrl) {
            existing.coverUrl = dto.coverUrl;
            existing.sampleTrackTitle = dto.title;
          }
        } else {
          artistMap.set(key, {
            displayName: primaryArtist,
            count: 1,
            ...(dto.coverUrl ? { coverUrl: dto.coverUrl } : {}),
            sampleTrackTitle: dto.title,
          });
        }
      }

      const yr = parseReleaseYear(dto.releaseDate);
      if (yr) {
        decadeCounts[yearToDecade(yr)] += 1;
        if (yr >= 1950 && (!oldestTrack || yr < oldestTrack.year)) {
          oldestTrack = {
            title: dto.title,
            artist: primaryArtist || dto.artists.join(' / ') || 'Unknown',
            year: yr,
            ...(dto.coverUrl ? { coverUrl: dto.coverUrl } : {}),
          };
        }
      }
    }

    const totalPlatformHits = [...platformCounts.values()].reduce((a, b) => a + b, 0);
    const platformFootprint: DashboardPlatformFootprintDto[] = [...platformCounts.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([platform, trackCount]) => ({
        platform,
        trackCount,
        percentage:
          totalPlatformHits > 0 ? Math.round((trackCount / totalPlatformHits) * 100) : 0,
      }));

    const topArtists: DashboardTopArtistDto[] = [...artistMap.values()]
      .sort((a, b) => b.count - a.count)
      .slice(0, 3)
      .map((a) => ({
        name: a.displayName,
        trackCount: a.count,
        ...(a.coverUrl ? { coverUrl: a.coverUrl } : {}),
        ...(a.sampleTrackTitle ? { sampleTrackTitle: a.sampleTrackTitle } : {}),
      }));

    const totalDated = Object.values(decadeCounts).reduce((a, b) => a + b, 0);
    const orderedDecades: DashboardDecadeKey[] = ['before90s', '90s', '00s', '10s', '20s'];
    const eras: DashboardEraBucketDto[] = orderedDecades.map((decade) => ({
      decade,
      count: decadeCounts[decade],
      percentage: totalDated > 0 ? Math.round((decadeCounts[decade] / totalDated) * 100) : 0,
    }));

    let dominantDecade: DashboardDecadeKey | null = null;
    let dominantDecadeCount = 0;
    for (const bucket of eras) {
      if (bucket.count > dominantDecadeCount) {
        dominantDecadeCount = bucket.count;
        dominantDecade = bucket.decade;
      }
    }

    const studioRatio =
      classifiedCount > 0 ? Math.round((studioCount / classifiedCount) * 100) : 100;

    // Derive crisp, human-sounding personality title & badges
    let titleZh = '私藏唱片客厅';
    let titleEn = 'Curated Listening Room';
    if (connectedPlatforms.length >= 4 && entries.length >= 200) {
      titleZh = '跨平台游牧乐迷';
      titleEn = 'Cross-Platform Nomad';
    } else if (dominantDecade === '00s' && totalDated >= 30) {
      titleZh = '千禧旋律收藏家';
      titleEn = '2000s Melody Collector';
    } else if ((dominantDecade === '90s' || dominantDecade === 'before90s') && totalDated >= 30) {
      titleZh = '黄金年代唱片控';
      titleEn = 'Golden Era Crate Digger';
    } else if (dominantDecade === '20s' && totalDated >= 30) {
      titleZh = '新声脉搏捕手';
      titleEn = 'New Wave Listener';
    } else if (entries.length >= 800) {
      titleZh = '深夜唱片店常客';
      titleEn = 'Midnight Crate Digger';
    }

    const badgesZh: string[] = [];
    const badgesEn: string[] = [];
    if (connectedPlatforms.length >= 2) {
      badgesZh.push(`跨 ${connectedPlatforms.length} 平台曲库`);
      badgesEn.push(`${connectedPlatforms.length} Platforms`);
    }
    if (dominantDecade && totalDated >= 10) {
      const pct = eras.find((e) => e.decade === dominantDecade)?.percentage ?? 0;
      if (pct >= 20) {
        badgesZh.push(`${decadeLabelZh(dominantDecade)}浓度 ${pct}%`);
        badgesEn.push(`${pct}% ${decadeLabelEn(dominantDecade)}`);
      }
    }
    if (studioRatio >= 85 && classifiedCount >= 20) {
      badgesZh.push(`录音室原版 ${studioRatio}%`);
      badgesEn.push(`${studioRatio}% Studio`);
    } else if (multiPlatformGemsCount >= 5) {
      badgesZh.push(`${multiPlatformGemsCount} 首多平台真爱`);
      badgesEn.push(`${multiPlatformGemsCount} Multi-Platform Gems`);
    }
    if (topArtists[0] && badgesZh.length < 3) {
      badgesZh.push(`最常收 ${topArtists[0].name}`);
      badgesEn.push(`Top: ${topArtists[0].name}`);
    }

    // Build 12-cover real mosaic wall (diverse artists & unique covers, daily rotating selection)
    const coverCandidates = entries.filter(
      (e) => Boolean(e.dto.coverUrl) && !e.dto.archived,
    );
    const rand = seededRandom(hashSeed(`mosaic:${userId}:${dateKey}`));
    // Score candidates preferring multi-platform & starred tracks, with daily shuffle jitter
    const scoredCovers = coverCandidates
      .map((e) => ({
        entry: e,
        score:
          (e.dto.starred ? 4 : 0) +
          Math.min(3, e.platforms.size) +
          rand() * 3.5,
      }))
      .sort((a, b) => b.score - a.score);

    const mosaicCovers: DashboardMosaicCoverDto[] = [];
    const seenCoverUrls = new Set<string>();
    const seenAlbumKeys = new Set<string>();
    const artistCap = new Map<string, number>();

    for (const { entry } of scoredCovers) {
      if (mosaicCovers.length >= 12) break;
      const cover = entry.dto.coverUrl?.trim();
      if (!cover || seenCoverUrls.has(cover)) continue;
      const albumKey = (entry.dto.album || entry.dto.title).trim().toLowerCase();
      if (seenAlbumKeys.has(albumKey)) continue;
      const primary = (entry.dto.artists[0] || '').trim().toLowerCase();
      const artistUsed = artistCap.get(primary) ?? 0;
      if (primary && artistUsed >= 2 && scoredCovers.length > 24) continue;

      seenCoverUrls.add(cover);
      seenAlbumKeys.add(albumKey);
      if (primary) artistCap.set(primary, artistUsed + 1);

      const rep = pickRepresentativeVariant(entry);
      const yr = parseReleaseYear(entry.dto.releaseDate);
      mosaicCovers.push({
        key: entry.dto.cacheKey,
        title: entry.dto.title,
        artists: entry.dto.artists,
        ...(entry.dto.album ? { album: entry.dto.album } : {}),
        coverUrl: cover,
        ...(entry.dto.previewUrl ? { previewUrl: entry.dto.previewUrl } : {}),
        platform: rep.platform,
        trackId: rep.trackId,
        ...(entry.dto.isrc ? { isrc: entry.dto.isrc } : {}),
        ...(yr ? { releaseYear: yr } : {}),
        platformCount: entry.platforms.size,
      });
    }

    return {
      totalTracks: entries.length,
      totalArtists: artistMap.size,
      totalDurationMs,
      connectedPlatforms,
      platformFootprint,
      topArtists,
      eras,
      dominantDecade,
      oldestTrack,
      multiPlatformGemsCount,
      studioRatio,
      persona: {
        titleZh,
        titleEn,
        badgesZh: badgesZh.slice(0, 3),
        badgesEn: badgesEn.slice(0, 3),
      },
      mosaicCovers,
    };
  }

  private buildTodayPulse(userId: string): DashboardTodayPulseDto {
    // 1. Prefer Official Daily Mix overlaps or fetched today mix
    try {
      const mixView = this.dailyMixService.getDailyMixView(undefined, userId);
      if (mixView.groups.length > 0) {
        const overlaps = mixView.comparable ? mixView.groups.filter((g) => g.isOverlap) : [];
        const useOverlapMode = overlaps.length > 0;
        const picked = (useOverlapMode ? overlaps : mixView.groups).slice(0, 4);
        const tracks: DashboardPulseTrackDto[] = picked.map((grp) => {
          const rep = grp.occurrences[0];
          return {
            key: grp.groupKey,
            title: grp.title,
            artists: grp.artists,
            ...(grp.album ? { album: grp.album } : {}),
            ...(grp.coverUrl ? { coverUrl: grp.coverUrl } : {}),
            ...(grp.previewUrl ? { previewUrl: grp.previewUrl } : {}),
            ...(grp.durationMs ? { durationMs: grp.durationMs } : {}),
            ...(grp.isrc ? { isrc: grp.isrc } : {}),
            platform: rep?.platform ?? 'netease',
            trackId: rep?.track.trackId ?? grp.groupKey,
            ...(grp.matchReason ? { badgeText: grp.matchReason } : {}),
            ranks: grp.occurrences.map((o) => ({ platform: o.platform, rank: o.rank })),
          };
        });
        return {
          mode: useOverlapMode ? 'daily_mix_overlap' : 'daily_mix',
          dateKey: mixView.dateKey,
          overlapCount: overlaps.length,
          totalCount: mixView.summary.totalGroups,
          tracks,
        };
      }
    } catch {
      // fall through
    }

    // 2. Fall back to latest Daily Discovery run
    const latestRun = this.ctx.db
      .select()
      .from(dailyDiscoveryRuns)
      .where(eq(dailyDiscoveryRuns.userId, userId))
      .orderBy(desc(dailyDiscoveryRuns.createdAt))
      .limit(1)
      .get();

    if (latestRun) {
      const ddTracks = this.ctx.db
        .select()
        .from(dailyDiscoveryTracks)
        .where(eq(dailyDiscoveryTracks.runId, latestRun.id))
        .orderBy(dailyDiscoveryTracks.position)
        .limit(4)
        .all();

      if (ddTracks.length > 0) {
        return {
          mode: 'daily_discovery',
          dateKey: latestRun.runDate,
          overlapCount: 0,
          totalCount: latestRun.trackCount || ddTracks.length,
          tracks: ddTracks.map((tr) => {
            let artists: string[] = [];
            try {
              artists = JSON.parse(tr.artistsJson) as string[];
            } catch {
              artists = [];
            }
            let links: Partial<Record<Platform, { trackId?: string }>> = {};
            try {
              links = JSON.parse(tr.platformLinksJson) as Partial<
                Record<Platform, { trackId?: string }>
              >;
            } catch {
              links = {};
            }
            const firstLinkEntry = Object.entries(links)[0];
            const platform = (firstLinkEntry?.[0] as Platform | undefined) ?? 'qqmusic';
            const trackId = firstLinkEntry?.[1]?.trackId ?? tr.id;
            return {
              key: tr.id,
              title: tr.title,
              artists,
              ...(tr.album ? { album: tr.album } : {}),
              ...(tr.coverUrl ? { coverUrl: tr.coverUrl } : {}),
              ...(tr.previewUrl ? { previewUrl: tr.previewUrl } : {}),
              ...(tr.durationMs ? { durationMs: tr.durationMs } : {}),
              ...(tr.isrc ? { isrc: tr.isrc } : {}),
              platform,
              trackId,
              ...(tr.reason ? { badgeText: tr.reason } : {}),
            };
          }),
        };
      }
    }

    return {
      mode: 'empty',
      dateKey: null,
      overlapCount: 0,
      totalCount: 0,
      tracks: [],
    };
  }

  private buildTimeCapsule(
    userId: string,
    entries: EnrichedLibraryEntry[],
    dateKey: string,
    shuffle: number,
  ): DashboardTimeCapsuleTrackDto[] {
    if (entries.length === 0) return [];
    const active = entries.filter((e) => !e.dto.archived);
    const pool = active.filter((e) => Boolean(e.dto.coverUrl));
    const usable = pool.length >= 3 ? pool : active.length > 0 ? active : entries;

    const rand = seededRandom(hashSeed(`capsule:${userId}:${dateKey}:${shuffle}`));
    const chosen: Array<{
      entry: EnrichedLibraryEntry;
      tagKind: DashboardCapsuleTagKind;
      tagMeta?: string;
    }> = [];
    const usedIds = new Set<string>();
    const usedArtists = new Set<string>();

    const tryPickFrom = (
      candidates: EnrichedLibraryEntry[],
      tagKind: DashboardCapsuleTagKind,
      metaFn?: (e: EnrichedLibraryEntry) => string | undefined,
    ): boolean => {
      const filtered = candidates.filter((e) => {
        if (usedIds.has(e.dto.cacheKey)) return false;
        const a = (e.dto.artists[0] || '').trim().toLowerCase();
        if (a && usedArtists.has(a)) return false;
        return true;
      });
      const picked = pickSeeded(filtered, rand);
      if (!picked) return false;
      usedIds.add(picked.dto.cacheKey);
      const a = (picked.dto.artists[0] || '').trim().toLowerCase();
      if (a) usedArtists.add(a);
      chosen.push({ entry: picked, tagKind, tagMeta: metaFn?.(picked) });
      return true;
    };

    // Slot 1: Multi-platform favorite gem
    const multiPlatPool = usable.filter((e) => e.platforms.size >= 2);
    tryPickFrom(multiPlatPool, 'multi_platform', (e) => String(e.platforms.size));

    // Slot 2: Vintage throwback (<= 2014)
    const vintagePool = usable.filter((e) => {
      const yr = parseReleaseYear(e.dto.releaseDate);
      return Boolean(yr && yr <= 2014);
    });
    tryPickFrom(vintagePool, 'vintage', (e) => {
      const yr = parseReleaseYear(e.dto.releaseDate);
      return yr ? String(yr) : undefined;
    });

    // Slot 3: Live/Acoustic gem or starred favorite
    const livePool = usable.filter(
      (e) => e.dto.versionType === 'LIVE' || e.dto.versionType === 'ACOUSTIC',
    );
    if (!tryPickFrom(livePool, 'live_gem')) {
      const starredPool = usable.filter((e) => e.dto.starred);
      tryPickFrom(starredPool, 'artist_favorite');
    }

    // Fill remaining slots up to 3 from general pool
    let guard = 0;
    while (chosen.length < 3 && guard < 12) {
      guard += 1;
      const ok = tryPickFrom(usable, 'deep_cut', (e) => {
        const yr = parseReleaseYear(e.dto.releaseDate);
        return yr ? String(yr) : undefined;
      });
      if (!ok) break;
    }

    return chosen.map(({ entry, tagKind, tagMeta }) => {
      const rep = pickRepresentativeVariant(entry);
      const yr = parseReleaseYear(entry.dto.releaseDate);
      return {
        key: entry.dto.cacheKey,
        title: entry.dto.title,
        artists: entry.dto.artists,
        ...(entry.dto.album ? { album: entry.dto.album } : {}),
        ...(entry.dto.coverUrl ? { coverUrl: entry.dto.coverUrl } : {}),
        ...(entry.dto.previewUrl ? { previewUrl: entry.dto.previewUrl } : {}),
        ...(entry.dto.durationMs ? { durationMs: entry.dto.durationMs } : {}),
        ...(entry.dto.isrc ? { isrc: entry.dto.isrc } : {}),
        platform: rep.platform,
        trackId: rep.trackId,
        platforms: [...entry.platforms],
        ...(yr ? { releaseYear: yr } : {}),
        tagKind,
        ...(tagMeta ? { tagMeta } : {}),
      };
    });
  }

  private pickLinerNoteCandidate(
    userId: string,
    entries: EnrichedLibraryEntry[],
    dateKey: string,
    excludeKeys: Set<string>,
    salt: string,
  ): { entry: EnrichedLibraryEntry; artistTrackCount: number } | null {
    if (entries.length === 0) return null;
    const artistCounts = new Map<string, number>();
    for (const e of entries) {
      const a = (e.dto.artists[0] || '').trim().toLowerCase();
      if (a) artistCounts.set(a, (artistCounts.get(a) ?? 0) + 1);
    }

    const active = entries.filter((e) => !e.dto.archived && e.dto.title.trim() && e.dto.artists.length > 0);
    const basePool = active.length > 0 ? active : entries;

    // Prefer studio tracks with cover art & artists with multiple tracks in library (more recognizable)
    let richPool = basePool.filter(
      (e) =>
        !excludeKeys.has(e.dto.cacheKey) &&
        Boolean(e.dto.coverUrl) &&
        e.dto.versionType !== 'INSTRUMENTAL' &&
        e.dto.versionType !== 'REMIX',
    );
    if (richPool.length === 0) {
      richPool = basePool.filter((e) => !excludeKeys.has(e.dto.cacheKey));
    }
    if (richPool.length === 0) {
      richPool = basePool;
    }

    // Top weighted pool: top 120 tracks ranked by artist familiarity + multi-platform presence
    const ranked = [...richPool].sort((a, b) => {
      const aScore =
        Math.min(12, artistCounts.get((a.dto.artists[0] || '').trim().toLowerCase()) ?? 1) +
        a.platforms.size * 2 +
        (a.dto.album ? 2 : 0) +
        (a.dto.releaseDate ? 2 : 0);
      const bScore =
        Math.min(12, artistCounts.get((b.dto.artists[0] || '').trim().toLowerCase()) ?? 1) +
        b.platforms.size * 2 +
        (b.dto.album ? 2 : 0) +
        (b.dto.releaseDate ? 2 : 0);
      return bScore - aScore;
    });

    const topSlice = ranked.slice(0, Math.min(120, ranked.length));
    const rand = seededRandom(hashSeed(`liner:${userId}:${dateKey}:${salt}`));
    const picked = pickSeeded(topSlice, rand);
    if (!picked) return null;
    const artistTrackCount =
      artistCounts.get((picked.dto.artists[0] || '').trim().toLowerCase()) ?? 1;
    return { entry: picked, artistTrackCount };
  }

  private buildLocalLinerNote(
    entry: EnrichedLibraryEntry,
    artistTrackCount: number,
    dateKey: string,
    locale: 'zh' | 'en',
    aiAvailable: boolean,
  ): DashboardLinerNoteDto {
    const rep = pickRepresentativeVariant(entry);
    const yr = parseReleaseYear(entry.dto.releaseDate);
    const primaryArtist = entry.dto.artists[0] || (locale === 'en' ? 'Unknown Artist' : '未知歌手');
    const platforms = [...entry.platforms];
    const platformLabels = platforms
      .map((p) => (locale === 'en' ? p : PLATFORM_NAMES_ZH[p] || p))
      .slice(0, 4)
      .join(' / ');

    const trackDto: DashboardLinerNoteTrackDto = {
      key: entry.dto.cacheKey,
      title: entry.dto.title,
      artists: entry.dto.artists,
      ...(entry.dto.album ? { album: entry.dto.album } : {}),
      ...(entry.dto.coverUrl ? { coverUrl: entry.dto.coverUrl } : {}),
      ...(entry.dto.previewUrl ? { previewUrl: entry.dto.previewUrl } : {}),
      ...(entry.dto.durationMs ? { durationMs: entry.dto.durationMs } : {}),
      ...(entry.dto.isrc ? { isrc: entry.dto.isrc } : {}),
      platform: rep.platform,
      trackId: rep.trackId,
      ...(yr ? { releaseYear: yr } : {}),
      platforms,
      artistTrackCount,
    };

    const tags: string[] = [];
    if (yr) tags.push(String(yr));
    if (entry.dto.album) tags.push(entry.dto.album);
    if (platforms.length >= 2) {
      tags.push(locale === 'en' ? `${platforms.length} platforms` : `跨 ${platforms.length} 平台收藏`);
    }

    if (locale === 'en') {
      const headline = yr
        ? `From your ${yr} shelf: ${entry.dto.title}`
        : `From your library: ${entry.dto.title}`;
      const parts: string[] = [];
      if (entry.dto.album && yr) {
        parts.push(`Featured on ${primaryArtist}'s "${entry.dto.album}" (${yr}).`);
      } else if (entry.dto.album) {
        parts.push(`Part of ${primaryArtist}'s album "${entry.dto.album}".`);
      } else {
        parts.push(`A track by ${primaryArtist} from your synced music collection.`);
      }
      if (artistTrackCount >= 3) {
        parts.push(`You have collected ${artistTrackCount} tracks by ${primaryArtist} across your library.`);
      }
      if (platforms.length >= 2) {
        parts.push(`Currently saved on ${platforms.length} platforms (${platformLabels}).`);
      }
      return {
        id: `local:${dateKey}:${entry.dto.cacheKey}`,
        dateKey,
        source: 'local',
        aiAvailable,
        needsAiEnrich: aiAvailable,
        category: 'library_memory',
        headline,
        story: parts.join(' '),
        funFact: aiAvailable
          ? null
          : 'Configure an AI model in Settings to unlock daily songwriting stories, awards, and artist trivia.',
        tags: tags.slice(0, 3),
        track: trackDto,
        generatedAt: Date.now(),
      };
    }

    const headline = yr
      ? `${yr} 年唱片架上的一首老朋友`
      : `翻出你曲库里的《${entry.dto.title}》`;
    const parts: string[] = [];
    if (entry.dto.album && yr) {
      parts.push(`这首《${entry.dto.title}》收录在 ${primaryArtist} 于 ${yr} 年发行的专辑《${entry.dto.album}》中。`);
    } else if (entry.dto.album) {
      parts.push(`这首《${entry.dto.title}》收录在 ${primaryArtist} 的《${entry.dto.album}》中。`);
    } else {
      parts.push(`来自 ${primaryArtist} 的这首《${entry.dto.title}》，一直静静躺在你的曲库里。`);
    }
    if (artistTrackCount >= 3) {
      parts.push(`你的曲库一共收藏了 ${artistTrackCount} 首 ${primaryArtist} 的作品。`);
    }
    if (platforms.length >= 2) {
      parts.push(`它同时出现在你的 ${platforms.length} 个平台歌单中（${platformLabels}）。`);
    }

    return {
      id: `local:${dateKey}:${entry.dto.cacheKey}`,
      dateKey,
      source: 'local',
      aiAvailable,
      needsAiEnrich: aiAvailable,
      category: 'library_memory',
      headline,
      story: parts.join(''),
      funFact: aiAvailable
        ? null
        : '在「系统设置」接入 AI 模型后，这里每天会自动为你翻出歌曲创作幕后、获奖记录与歌手趣闻。',
      tags: tags.slice(0, 3),
      track: trackDto,
      generatedAt: Date.now(),
    };
  }

  private mapLinerNoteRow(
    row: typeof dailyLinerNotes.$inferSelect,
    aiAvailable: boolean,
  ): DashboardLinerNoteDto {
    let tags: string[] = [];
    try {
      tags = JSON.parse(row.tagsJson) as string[];
    } catch {
      tags = [];
    }
    let track: DashboardLinerNoteTrackDto;
    try {
      track = JSON.parse(row.trackJson) as DashboardLinerNoteTrackDto;
    } catch {
      track = {
        key: row.trackKey,
        title: row.headline,
        artists: [],
        platform: 'netease',
        trackId: row.trackKey,
        platforms: [],
        artistTrackCount: 1,
      };
    }
    const category = VALID_LINER_CATEGORIES.has(row.category as DashboardLinerNoteCategory)
      ? (row.category as DashboardLinerNoteCategory)
      : 'album_story';
    const source = row.source === 'ai' ? 'ai' : 'local';

    return {
      id: row.id,
      dateKey: row.dateKey,
      source,
      aiAvailable,
      needsAiEnrich: source === 'local' && aiAvailable,
      category,
      headline: row.headline,
      story: row.story,
      funFact: row.funFact ?? null,
      tags,
      track,
      generatedAt: row.createdAt,
    };
  }

  private buildLightStatus(userId: string): DashboardLightStatusDto {
    const pendingItems = this.ctx.sqlite
      .prepare(
        `SELECT i.id, i.title FROM inbox_items i
         WHERE i.user_id = ?
           AND (
             i.parse_status = 'PARSING'
             OR EXISTS (
               SELECT 1 FROM inbox_tracks t
               WHERE t.item_id = i.id AND t.status IN ('PENDING', 'VERIFYING')
             )
           )
         ORDER BY i.created_at DESC`,
      )
      .all(userId) as Array<{ id: string; title: string }>;

    const openDeadRow = this.ctx.sqlite
      .prepare(
        `SELECT COUNT(*) AS cnt FROM dead_track_findings d
         WHERE d.status = 'OPEN'
           AND EXISTS (
             SELECT 1 FROM platform_accounts a
             WHERE a.id = d.account_id AND a.user_id = ?
           )`,
      )
      .get(userId) as { cnt: number } | undefined;

    const latestRadar = this.ctx.db
      .select()
      .from(releaseRadarRuns)
      .where(eq(releaseRadarRuns.userId, userId))
      .orderBy(desc(releaseRadarRuns.scannedAt))
      .limit(1)
      .get();

    const rules = this.ctx.db
      .select({ enabled: syncRules.enabled, pollIntervalMinutes: syncRules.pollIntervalMinutes })
      .from(syncRules)
      .where(eq(syncRules.userId, userId))
      .all();
    const scheduledRulesCount = rules.filter((r) => r.enabled && r.pollIntervalMinutes > 0).length;

    let dailyDiscoveryEnabled = false;
    let dailyDiscoveryTime: string | null = null;
    try {
      const dd = this.dailyDiscoveryService.getConfig();
      dailyDiscoveryEnabled = Boolean(dd.enabled);
      dailyDiscoveryTime = dd.enabled ? dd.scheduleTime || '07:30' : null;
    } catch {
      // ignore
    }

    let dailyMixEnabled = false;
    let dailyMixTime: string | null = null;
    try {
      const dm = this.dailyMixService.getConfig(userId);
      dailyMixEnabled = Boolean(dm.enabled);
      dailyMixTime = dm.enabled ? dm.scheduleTime || '08:00' : null;
    } catch {
      // ignore
    }

    let deadTrackEnabled = false;
    let deadTrackTime: string | null = null;
    try {
      const dt = this.deadTrackMonitor.getSettings();
      deadTrackEnabled = Boolean(dt.enabled);
      deadTrackTime = dt.enabled ? dt.timeOfDay || null : null;
    } catch {
      // ignore
    }

    return {
      pendingInboxItems: pendingItems.length,
      latestInboxTitle: pendingItems[0]?.title ?? null,
      openDeadTracks: openDeadRow?.cnt ?? 0,
      latestRadarTracks: latestRadar?.trackCount ?? 0,
      latestRadarDate: latestRadar?.scannedAt
        ? formatDateKeyInTimezone(new Date(latestRadar.scannedAt), resolveDefaultTimezone())
        : null,
      scheduledRulesCount,
      dailyDiscoveryEnabled,
      dailyDiscoveryTime,
      dailyMixEnabled,
      dailyMixTime,
      deadTrackEnabled,
      deadTrackTime,
    };
  }

  getHome(options: { shuffle?: number; locale?: 'zh' | 'en' } = {}): DashboardHomeDto {
    const userId = getCurrentUserId();
    const locale = options.locale === 'en' ? 'en' : 'zh';
    const shuffle = Number.isFinite(options.shuffle) ? Math.floor(options.shuffle!) : 0;
    const dateKey = this.getTodayDateKey(userId);
    const lib = buildLibraryIndex(this.ctx);
    const entries = lib.entries;
    const aiAvailable = Boolean(this.resolveLlmConfig());

    const passport = this.buildPassport(userId, entries, dateKey);
    const todayPulse = this.buildTodayPulse(userId);
    const timeCapsule = this.buildTimeCapsule(userId, entries, dateKey, shuffle);
    const lightStatus = this.buildLightStatus(userId);

    // Instant cached liner note for today (or fast local preview ready for async AI enrich)
    const cachedRow = this.ctx.db
      .select()
      .from(dailyLinerNotes)
      .where(
        and(
          eq(dailyLinerNotes.userId, userId),
          eq(dailyLinerNotes.dateKey, dateKey),
          eq(dailyLinerNotes.locale, locale),
        ),
      )
      .orderBy(desc(dailyLinerNotes.createdAt))
      .limit(1)
      .get();

    let linerNote: DashboardLinerNoteDto | null = null;
    if (cachedRow) {
      linerNote = this.mapLinerNoteRow(cachedRow, aiAvailable);
    } else if (entries.length > 0) {
      const candidate = this.pickLinerNoteCandidate(userId, entries, dateKey, new Set(), 'today');
      if (candidate) {
        linerNote = this.buildLocalLinerNote(
          candidate.entry,
          candidate.artistTrackCount,
          dateKey,
          locale,
          aiAvailable,
        );
      }
    }

    return {
      generatedAt: Date.now(),
      dateKey,
      passport,
      todayPulse,
      timeCapsule,
      linerNote,
      lightStatus,
    };
  }

  async generateLinerNote(options: {
    forceNext?: boolean;
    locale?: 'zh' | 'en';
  } = {}): Promise<DashboardLinerNoteDto | null> {
    const userId = getCurrentUserId();
    const locale = options.locale === 'en' ? 'en' : 'zh';
    const dateKey = this.getTodayDateKey(userId);
    const aiCfg = this.resolveLlmConfig();
    const aiAvailable = Boolean(aiCfg);

    // If not forcing next song and we already have today's AI note, return cached
    if (!options.forceNext) {
      const existingAi = this.ctx.db
        .select()
        .from(dailyLinerNotes)
        .where(
          and(
            eq(dailyLinerNotes.userId, userId),
            eq(dailyLinerNotes.dateKey, dateKey),
            eq(dailyLinerNotes.locale, locale),
            eq(dailyLinerNotes.source, 'ai'),
          ),
        )
        .orderBy(desc(dailyLinerNotes.createdAt))
        .limit(1)
        .get();
      if (existingAi) {
        return this.mapLinerNoteRow(existingAi, aiAvailable);
      }
    }

    const lib = buildLibraryIndex(this.ctx);
    if (lib.entries.length === 0) return null;

    const recentRows = this.ctx.db
      .select({ trackKey: dailyLinerNotes.trackKey })
      .from(dailyLinerNotes)
      .where(eq(dailyLinerNotes.userId, userId))
      .orderBy(desc(dailyLinerNotes.createdAt))
      .limit(30)
      .all();
    const excludeKeys = options.forceNext
      ? new Set(recentRows.map((r) => r.trackKey))
      : new Set<string>();

    const salt = options.forceNext ? String(Date.now()) : 'today';
    const candidate = this.pickLinerNoteCandidate(
      userId,
      lib.entries,
      dateKey,
      excludeKeys,
      salt,
    );
    if (!candidate) return null;

    const fallbackLocal = this.buildLocalLinerNote(
      candidate.entry,
      candidate.artistTrackCount,
      dateKey,
      locale,
      aiAvailable,
    );

    if (!aiCfg) {
      const id = crypto.randomUUID();
      const now = Date.now();
      this.ctx.db
        .insert(dailyLinerNotes)
        .values({
          id,
          userId,
          dateKey,
          locale,
          trackKey: fallbackLocal.track.key,
          source: 'local',
          category: fallbackLocal.category,
          headline: fallbackLocal.headline,
          story: fallbackLocal.story,
          funFact: fallbackLocal.funFact,
          tagsJson: JSON.stringify(fallbackLocal.tags),
          trackJson: JSON.stringify(fallbackLocal.track),
          createdAt: now,
        })
        .run();
      return { ...fallbackLocal, id, generatedAt: now };
    }

    try {
      const baseURL =
        aiCfg.mode === 'ollama'
          ? aiCfg.baseUrl?.trim() || 'http://127.0.0.1:11434/v1'
          : aiCfg.baseUrl?.trim() || 'https://api.openai.com/v1';
      const apiKey =
        aiCfg.mode === 'ollama'
          ? aiCfg.apiKey?.trim() || 'ollama'
          : aiCfg.apiKey?.trim() || '';

      const client = new OpenAI({
        baseURL,
        apiKey,
        timeout: 25_000,
        maxRetries: 1,
      });

      const tr = fallbackLocal.track;
      const systemPrompt =
        locale === 'en'
          ? [
              'You are a music magazine editor writing concise, charming vinyl liner notes.',
              'Given a song from the listener library, write one engaging, shareable note about its creative inspiration, notable awards/chart milestones, album story, or interesting artist trivia.',
              'Rules:',
              '1. Be grounded in real music history. If a song is lesser-known or you are not sure of specific awards, focus on the artist craft, album era, or musical style instead of guessing award names or years.',
              '2. Keep it warm, vivid, and concise: headline under 9 words, story 45-75 words, funFact 1 punchy sentence, 2-3 short tags.',
              '3. Return strict JSON only with keys: category ("inspiration"|"awards"|"artist_trivia"|"album_story"), headline, story, funFact, tags (string[]).',
            ].join('\n')
          : [
              '你是一位资深音乐杂志编辑，正在为乐迷写一段简短有趣的黑胶唱片内页笔记（适合随手截屏分享给朋友）。',
              '针对用户曲库里的这首歌，挑一个最有趣的切入点来写：创作源泉、获得的真实奖项/榜单里程碑、专辑幕后故事，或者歌手本人的音乐趣闻。',
              '要求：',
              '1. 尊重真实音乐史。如果你不确定某首冷门歌有没有得过奖，不要编造奖项或具体年份，改写这张专辑的音乐背景、编曲特点或这位歌手的真实趣事。',
              '2. 文风克制有质感，像杂志专栏不像客服：headline 不超过 16 个字，story 85-150 字，funFact 一句精悍冷知识（20-45 字），tags 2-3 个短词。不要使用破折号。',
              '3. 仅输出严格 JSON：{"category":"inspiration|awards|artist_trivia|album_story","headline":"...","story":"...","funFact":"...","tags":["..."]}',
            ].join('\n');

      const userPrompt = JSON.stringify({
        title: tr.title,
        artists: tr.artists,
        ...(tr.album ? { album: tr.album } : {}),
        ...(tr.releaseYear ? { releaseYear: tr.releaseYear } : {}),
        savedPlatformsCount: tr.platforms.length,
        artistTracksInUserLibrary: tr.artistTrackCount,
      });

      const completion = await client.chat.completions.create({
        model: aiCfg.model,
        temperature: 0.7,
        max_tokens: 450,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
      });

      const content = completion.choices[0]?.message?.content ?? '';
      const parsed = extractJsonObject(content);
      const headline =
        typeof parsed?.headline === 'string' ? cleanEditorialText(parsed.headline) : '';
      const story = typeof parsed?.story === 'string' ? cleanEditorialText(parsed.story) : '';
      const funFact =
        typeof parsed?.funFact === 'string' && parsed.funFact.trim()
          ? cleanEditorialText(parsed.funFact)
          : null;
      const rawCat = typeof parsed?.category === 'string' ? parsed.category.trim() : '';
      const category: DashboardLinerNoteCategory = VALID_LINER_CATEGORIES.has(
        rawCat as DashboardLinerNoteCategory,
      )
        ? (rawCat as DashboardLinerNoteCategory)
        : 'album_story';
      const tags = Array.isArray(parsed?.tags)
        ? parsed.tags
            .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
            .map((x) => cleanEditorialText(x))
            .slice(0, 3)
        : fallbackLocal.tags;

      if (!headline || !story) {
        return { ...fallbackLocal, needsAiEnrich: false };
      }

      const id = crypto.randomUUID();
      const now = Date.now();
      this.ctx.db
        .insert(dailyLinerNotes)
        .values({
          id,
          userId,
          dateKey,
          locale,
          trackKey: tr.key,
          source: 'ai',
          category,
          headline,
          story,
          funFact,
          tagsJson: JSON.stringify(tags),
          trackJson: JSON.stringify(tr),
          createdAt: now,
        })
        .run();

      return {
        id,
        dateKey,
        source: 'ai',
        aiAvailable: true,
        needsAiEnrich: false,
        category,
        headline,
        story,
        funFact,
        tags,
        track: tr,
        generatedAt: now,
      };
    } catch {
      return { ...fallbackLocal, needsAiEnrich: false };
    }
  }
}
