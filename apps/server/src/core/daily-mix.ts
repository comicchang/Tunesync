import crypto from 'node:crypto';
import { and, desc, eq, lt } from 'drizzle-orm';
import type {
  CanonicalTrack,
  DailyMixCommitRequest,
  DailyMixCommitResultDto,
  DailyMixConfigDto,
  DailyMixDateSummaryDto,
  DailyMixGroupDto,
  DailyMixMatchItemDto,
  DailyMixMatchRequest,
  DailyMixMatchResultDto,
  DailyMixOccurrenceDto,
  DailyMixPlatform,
  DailyMixRefreshRequest,
  DailyMixSourceBindingDto,
  DailyMixSourceStatusDto,
  DailyMixViewDto,
  ParsedTransferTrack,
  Platform,
  TrackVersionType,
  UpdateDailyMixConfigInput,
} from '@tunesync/shared';
import {
  dailyMixConfigs,
  dailyMixSources,
  platformAccounts,
  syncRules,
  type DbContext,
} from '../db/index.js';
import type { AdapterRegistry } from '../adapters/index.js';
import { NETEASE_DAILY_RECOMMEND_PLAYLIST_ID } from '../adapters/netease.js';
import { QQ_DAILY30_PLAYLIST_ID } from '../adapters/qqmusic.js';
import { classifyTrackByRules, cleanTrackTitle } from './classifier/rules.js';
import { artistSimilarity } from './matcher.js';
import type { PlaylistTransferService } from './playlist-transfer.js';
import type { SyncService } from './sync-engine.js';
import { getCurrentUserId, runWithUserContext } from './user-context.js';

const RETENTION_DAYS = 90;
const PLATFORM_TIE_ORDER: Record<DailyMixPlatform, number> = {
  netease: 0,
  qqmusic: 1,
};

export class DailyMixError extends Error {
  constructor(
    message: string,
    public readonly statusCode: 400 | 401 | 403 | 404 | 422 | 502 = 400,
  ) {
    super(message);
    this.name = 'DailyMixError';
  }
}

export function getVirtualDailyMixPlaylistId(platform: DailyMixPlatform): string {
  return platform === 'netease' ? NETEASE_DAILY_RECOMMEND_PLAYLIST_ID : QQ_DAILY30_PLAYLIST_ID;
}

export function resolveDefaultTimezone(): string {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (tz) return tz;
  } catch {
    // ignore
  }
  return 'Asia/Shanghai';
}

export function isValidIanaTimezone(tz: string): boolean {
  try {
    Intl.DateTimeFormat('en-US', { timeZone: tz }).format(new Date());
    return true;
  } catch {
    return false;
  }
}

export function formatDateKeyInTimezone(date: Date, timeZone: string): string {
  const safeTz = isValidIanaTimezone(timeZone) ? timeZone : 'UTC';
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: safeTz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const year = parts.find((p) => p.type === 'year')?.value ?? '1970';
  const month = parts.find((p) => p.type === 'month')?.value ?? '01';
  const day = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${year}-${month}-${day}`;
}

function normalizeIsrc(isrc: string | undefined): string {
  const cleaned = isrc ? isrc.replace(/[\s-]/g, '').trim().toUpperCase() : '';
  return cleaned.length >= 10 ? cleaned : '';
}

function normalizeStrictTitle(title: string): string {
  return cleanTrackTitle(title)
    .toLowerCase()
    .replace(/[\s\-_.,'"!?()[\]{}·•/\\|《》「」『』【】（）]+/g, '')
    .trim();
}

function normalizeSimpleText(input: string): string {
  return input
    .toLowerCase()
    .replace(/[\s\-_.,'"!?()[\]{}·•/\\|]+/g, '')
    .trim();
}

function areVersionsCompatible(a: TrackVersionType, b: TrackVersionType): boolean {
  if (a === b) return true;
  if (a === 'UNKNOWN' || b === 'UNKNOWN') return true;
  // Explicit conflicts must ALWAYS stay separate
  const pair = new Set<TrackVersionType>([a, b]);
  if (pair.has('LIVE') && (pair.has('STUDIO') || pair.has('ACOUSTIC') || pair.has('REMIX') || pair.has('INSTRUMENTAL'))) {
    return false;
  }
  if (pair.has('INSTRUMENTAL') && (pair.has('STUDIO') || pair.has('ACOUSTIC') || pair.has('REMIX'))) {
    return false;
  }
  if (pair.has('REMIX') && (pair.has('STUDIO') || pair.has('ACOUSTIC'))) {
    return false;
  }
  // STUDIO <-> ACOUSTIC kept separate for strict overlap accuracy
  if (pair.has('STUDIO') && pair.has('ACOUSTIC')) {
    return false;
  }
  return false;
}

function evaluateStrictCrossPlatformMatch(
  a: DailyMixOccurrenceDto,
  b: DailyMixOccurrenceDto,
): string | null {
  if (a.platform === b.platform) return null;
  if (!areVersionsCompatible(a.versionType, b.versionType)) return null;

  const isrcA = normalizeIsrc(a.track.isrc);
  const isrcB = normalizeIsrc(b.track.isrc);
  if (isrcA && isrcB) {
    if (isrcA === isrcB) return 'ISRC 编码一致';
    return null;
  }

  const titleA = normalizeStrictTitle(a.track.title);
  const titleB = normalizeStrictTitle(b.track.title);
  if (!titleA || !titleB || titleA !== titleB) return null;

  // Primary artist check + alias support via artistSimilarity
  const primaryA = normalizeSimpleText(a.track.artists[0] ?? '');
  const primaryB = normalizeSimpleText(b.track.artists[0] ?? '');
  const fullArtistSim = artistSimilarity(a.track.artists, b.track.artists);
  const primaryMatch =
    (primaryA.length > 0 && primaryA === primaryB) ||
    artistSimilarity(a.track.artists.slice(0, 1), b.track.artists.slice(0, 1)) >= 0.85;
  if (!primaryMatch || fullArtistSim < 0.72) return null;

  // Co-artist conflict check: if both have multiple artists and low overall overlap, keep separate
  if (a.track.artists.length !== b.track.artists.length && fullArtistSim < 0.78) {
    return null;
  }

  // Duration check: <= 3 seconds when both durations are available
  if (
    typeof a.track.durationMs === 'number' &&
    a.track.durationMs > 0 &&
    typeof b.track.durationMs === 'number' &&
    b.track.durationMs > 0
  ) {
    if (Math.abs(a.track.durationMs - b.track.durationMs) > 3000) {
      return null;
    }
  }

  return '歌名、主艺人、版本与时长一致';
}

export interface DailyMixSourceInput {
  platform: DailyMixPlatform;
  accountId: string;
  accountName: string;
  tracks: CanonicalTrack[];
}

interface SavedPlatformsIndex {
  byIsrc: Map<string, Set<Platform>>;
  byTitleArtist: Map<string, Set<Platform>>;
}

/**
 * Pure, deterministic cross-platform daily mix aggregator.
 * Preserves per-source original rankings, strictly avoids merging conflicting versions (e.g. Studio vs Live),
 * and interleaves zero-overlap days cleanly by original rank.
 */
export function aggregateDailyMixSources(
  sources: DailyMixSourceInput[],
  savedIndex?: SavedPlatformsIndex,
): {
  groups: DailyMixGroupDto[];
  overlapCount: number;
  interleavedZeroOverlap: boolean;
  byPlatform: Partial<Record<DailyMixPlatform, number>>;
} {
  // 1. Deduplicate within each platform by trackId (keeping best 1-based rank)
  const dedupedBySource: DailyMixOccurrenceDto[] = [];
  const byPlatformCounts: Partial<Record<DailyMixPlatform, number>> = {};

  const orderedSources = [...sources].sort(
    (a, b) => PLATFORM_TIE_ORDER[a.platform] - PLATFORM_TIE_ORDER[b.platform],
  );

  for (const src of orderedSources) {
    const seenIds = new Set<string>();
    let rankCounter = 0;
    for (const track of src.tracks) {
      rankCounter += 1;
      const tid = track.trackId.trim();
      if (!tid || seenIds.has(tid)) continue;
      seenIds.add(tid);
      const versionType = classifyTrackByRules(track).versionType;
      dedupedBySource.push({
        platform: src.platform,
        accountId: src.accountId,
        accountName: src.accountName,
        rank: rankCounter,
        track,
        versionType,
      });
    }
    byPlatformCounts[src.platform] = (byPlatformCounts[src.platform] ?? 0) + seenIds.size;
  }

  // 2. Group strictly across distinct platforms; skip ambiguous multi-group hits
  interface WorkingGroup {
    occurrences: DailyMixOccurrenceDto[];
    matchReason: string | null;
  }
  const workingGroups: WorkingGroup[] = [];

  for (const occ of dedupedBySource) {
    const matchingIndices: Array<{ idx: number; reason: string }> = [];
    for (let i = 0; i < workingGroups.length; i++) {
      const grp = workingGroups[i]!;
      // Never merge two entries from the same platform into one group
      if (grp.occurrences.some((existing) => existing.platform === occ.platform)) {
        continue;
      }
      const reason = evaluateStrictCrossPlatformMatch(grp.occurrences[0]!, occ);
      if (reason) {
        matchingIndices.push({ idx: i, reason });
      }
    }

    if (matchingIndices.length === 1) {
      const hit = matchingIndices[0]!;
      const grp = workingGroups[hit.idx]!;
      grp.occurrences.push(occ);
      if (!grp.matchReason) grp.matchReason = hit.reason;
    } else {
      // 0 matches or ambiguous multi-candidate tie -> keep as separate group
      workingGroups.push({ occurrences: [occ], matchReason: null });
    }
  }

  // 3. Hydrate DTOs with representative metadata & saved platforms
  const groups: DailyMixGroupDto[] = workingGroups.map((grp) => {
    const sortedOccs = [...grp.occurrences].sort((a, b) => {
      if (a.rank !== b.rank) return a.rank - b.rank;
      return PLATFORM_TIE_ORDER[a.platform] - PLATFORM_TIE_ORDER[b.platform];
    });
    const rep = sortedOccs[0]!;
    const distinctPlatforms = new Set(sortedOccs.map((o) => o.platform));
    const bestRank = Math.min(...sortedOccs.map((o) => o.rank));
    const coverUrl = sortedOccs.find((o) => o.track.coverUrl)?.track.coverUrl;
    const previewUrl = sortedOccs.find((o) => o.track.previewUrl)?.track.previewUrl;
    const isrc = sortedOccs.find((o) => normalizeIsrc(o.track.isrc))?.track.isrc;
    const album = sortedOccs.find((o) => o.track.album)?.track.album;
    const durationMs = sortedOccs.find((o) => o.track.durationMs)?.track.durationMs;

    const savedSet = new Set<Platform>();
    if (savedIndex) {
      for (const o of sortedOccs) {
        const isrcKey = normalizeIsrc(o.track.isrc);
        if (isrcKey) {
          for (const p of savedIndex.byIsrc.get(isrcKey) ?? []) savedSet.add(p);
        }
        const key = `${normalizeStrictTitle(o.track.title)}::${normalizeSimpleText(o.track.artists[0] ?? '')}`;
        for (const p of savedIndex.byTitleArtist.get(key) ?? []) savedSet.add(p);
      }
    }

    const groupKey = sortedOccs
      .map((o) => `${o.platform}:${o.track.trackId}`)
      .sort()
      .join('|');

    return {
      groupKey,
      title: rep.track.title,
      artists: rep.track.artists,
      ...(album ? { album } : {}),
      ...(durationMs ? { durationMs } : {}),
      ...(isrc ? { isrc } : {}),
      ...(coverUrl ? { coverUrl } : {}),
      ...(previewUrl ? { previewUrl } : {}),
      versionType: rep.versionType,
      platformCount: distinctPlatforms.size,
      isOverlap: distinctPlatforms.size >= 2,
      bestRank,
      matchReason: grp.matchReason,
      occurrences: sortedOccs,
      savedPlatforms: [...savedSet],
    };
  });

  const overlapCount = groups.filter((g) => g.isOverlap).length;
  const interleavedZeroOverlap = overlapCount === 0 && sources.length >= 2;

  // 4. Sort: platformCount DESC (when overlaps exist) -> bestRank ASC -> stable platform order
  groups.sort((a, b) => {
    if (a.platformCount !== b.platformCount) return b.platformCount - a.platformCount;
    if (a.bestRank !== b.bestRank) return a.bestRank - b.bestRank;
    const aPlat = a.occurrences[0]?.platform ?? 'netease';
    const bPlat = b.occurrences[0]?.platform ?? 'netease';
    return PLATFORM_TIE_ORDER[aPlat] - PLATFORM_TIE_ORDER[bPlat];
  });

  return {
    groups,
    overlapCount,
    interleavedZeroOverlap,
    byPlatform: byPlatformCounts,
  };
}

function isPublicOnlyAccount(platform: Platform, authMode: string | null | undefined): boolean {
  return (
    authMode === 'public_only' &&
    (platform === 'qqmusic' ||
      platform === 'netease' ||
      platform === 'youtube_music' ||
      platform === 'deezer' ||
      platform === 'bilibili' ||
      platform === 'youtube')
  );
}

export class DailyMixService {
  private readonly inFlightFetches = new Map<string, Promise<CanonicalTrack[]>>();
  private readonly savedPlatformsCache = new Map<
    string,
    { fingerprint: string; expiresAt: number; value: SavedPlatformsIndex }
  >();

  constructor(
    private readonly ctx: DbContext,
    private readonly adapters: AdapterRegistry,
    private readonly syncService: SyncService,
    private readonly transferService: PlaylistTransferService,
  ) {}

  private runAsUser<T>(userId: string, fn: () => T): T {
    return runWithUserContext(
      {
        id: userId,
        username: userId,
        displayName: userId,
        role: userId === 'default' ? 'admin' : 'member',
      },
      fn,
    );
  }

  private resolveDefaultSourcesForUser(userId: string): DailyMixSourceBindingDto[] {
    const accounts = this.ctx.db
      .select()
      .from(platformAccounts)
      .where(eq(platformAccounts.userId, userId))
      .all();

    const bindings: DailyMixSourceBindingDto[] = [];
    for (const plat of ['netease', 'qqmusic'] as DailyMixPlatform[]) {
      const candidates = accounts
        .filter((a) => a.platform === plat && a.authMode !== 'public_only')
        .sort((a, b) => Number(b.healthStatus === 'ACTIVE') - Number(a.healthStatus === 'ACTIVE'));
      if (candidates[0]) {
        bindings.push({ platform: plat, accountId: candidates[0].id });
      }
    }
    return bindings;
  }

  getConfig(userId = getCurrentUserId()): DailyMixConfigDto {
    const row = this.ctx.db
      .select()
      .from(dailyMixConfigs)
      .where(eq(dailyMixConfigs.userId, userId))
      .get();

    const userAccounts = this.ctx.db
      .select({ id: platformAccounts.id, platform: platformAccounts.platform })
      .from(platformAccounts)
      .where(eq(platformAccounts.userId, userId))
      .all();
    const validAccountMap = new Map(userAccounts.map((a) => [a.id, a.platform]));

    if (!row) {
      return {
        enabled: false,
        scheduleTime: '08:00',
        timezone: resolveDefaultTimezone(),
        sources: this.resolveDefaultSourcesForUser(userId),
        nextRunAt: null,
        updatedAt: Date.now(),
      };
    }

    let parsedSources: DailyMixSourceBindingDto[] = [];
    try {
      const raw = JSON.parse(row.sourceAccountsJson) as DailyMixSourceBindingDto[];
      parsedSources = raw.filter(
        (s) =>
          (s.platform === 'netease' || s.platform === 'qqmusic') &&
          validAccountMap.get(s.accountId) === s.platform,
      );
    } catch {
      parsedSources = [];
    }

    return {
      enabled: Boolean(row.enabled),
      scheduleTime: row.scheduleTime || '08:00',
      timezone: isValidIanaTimezone(row.timezone) ? row.timezone : resolveDefaultTimezone(),
      sources: parsedSources,
      nextRunAt: null,
      updatedAt: row.updatedAt,
    };
  }

  updateConfig(input: UpdateDailyMixConfigInput, userId = getCurrentUserId()): DailyMixConfigDto {
    const current = this.getConfig(userId);
    const now = Date.now();

    const timezone =
      input.timezone !== undefined
        ? isValidIanaTimezone(input.timezone)
          ? input.timezone
          : (() => {
              throw new DailyMixError(`无效的时区标识: ${input.timezone}`, 400);
            })()
        : current.timezone;

    let sources = current.sources;
    if (input.sources !== undefined) {
      // Validate ownership and max 1 account per platform
      const seenPlatforms = new Set<DailyMixPlatform>();
      const nextSources: DailyMixSourceBindingDto[] = [];
      for (const binding of input.sources) {
        if (seenPlatforms.has(binding.platform)) continue;
        const acc = this.ctx.db
          .select()
          .from(platformAccounts)
          .where(
            and(
              eq(platformAccounts.id, binding.accountId),
              eq(platformAccounts.userId, userId),
            ),
          )
          .get();
        if (!acc || acc.platform !== binding.platform) {
          throw new DailyMixError('所选日推来源账号不存在或平台不匹配', 400);
        }
        seenPlatforms.add(binding.platform);
        nextSources.push({ platform: binding.platform, accountId: binding.accountId });
      }
      sources = nextSources;
    }

    const enabled = input.enabled !== undefined ? input.enabled : current.enabled;
    const scheduleTime = input.scheduleTime !== undefined ? input.scheduleTime : current.scheduleTime;

    const existing = this.ctx.db
      .select({ userId: dailyMixConfigs.userId })
      .from(dailyMixConfigs)
      .where(eq(dailyMixConfigs.userId, userId))
      .get();

    if (existing) {
      this.ctx.db
        .update(dailyMixConfigs)
        .set({
          enabled,
          scheduleTime,
          timezone,
          sourceAccountsJson: JSON.stringify(sources),
          updatedAt: now,
        })
        .where(eq(dailyMixConfigs.userId, userId))
        .run();
    } else {
      this.ctx.db
        .insert(dailyMixConfigs)
        .values({
          userId,
          enabled,
          scheduleTime,
          timezone,
          sourceAccountsJson: JSON.stringify(sources),
          updatedAt: now,
        })
        .run();
    }

    return this.getConfig(userId);
  }

  private buildSavedPlatformsIndex(userId: string): SavedPlatformsIndex {
    const byIsrc = new Map<string, Set<Platform>>();
    const byTitleArtist = new Map<string, Set<Platform>>();

    const userRuleIds = this.ctx.db
      .select({ id: syncRules.id })
      .from(syncRules)
      .where(eq(syncRules.userId, userId))
      .all()
      .map((r) => r.id);

    if (userRuleIds.length === 0) {
      this.savedPlatformsCache.delete(userId);
      return { byIsrc, byTitleArtist };
    }

    const placeholders = userRuleIds.map(() => '?').join(',');
    const fpRow = this.ctx.sqlite
      .prepare(
        `SELECT COUNT(*) || ':' || COALESCE(MAX(last_synced_at), 0) AS fp
         FROM sync_track_mappings
         WHERE rule_id IN (${placeholders})`,
      )
      .get(...userRuleIds) as { fp: string } | undefined;
    const fingerprint = `${userRuleIds.join(',')}|${fpRow?.fp ?? '0:0'}`;
    const now = Date.now();
    const cached = this.savedPlatformsCache.get(userId);
    if (cached && cached.expiresAt > now && cached.fingerprint === fingerprint) {
      return cached.value;
    }

    const rows = this.ctx.sqlite
      .prepare(
        `SELECT DISTINCT t.platform, t.title, t.artists_json, t.isrc
         FROM (
           SELECT source_track_key AS track_key
           FROM sync_track_mappings
           WHERE rule_id IN (${placeholders})
           UNION
           SELECT target_track_key AS track_key
           FROM sync_track_mappings
           WHERE rule_id IN (${placeholders}) AND target_track_key IS NOT NULL
         ) k
         JOIN track_catalog_cache t ON t.cache_key = k.track_key`,
      )
      .all(...userRuleIds, ...userRuleIds) as Array<{
      platform: Platform;
      title: string;
      artists_json: string;
      isrc: string | null;
    }>;

    for (const row of rows) {
      const isrcKey = normalizeIsrc(row.isrc ?? undefined);
      if (isrcKey) {
        let set = byIsrc.get(isrcKey);
        if (!set) {
          set = new Set<Platform>();
          byIsrc.set(isrcKey, set);
        }
        set.add(row.platform);
      }
      let artists: string[] = [];
      try {
        artists = JSON.parse(row.artists_json) as string[];
      } catch {
        artists = [];
      }
      const key = `${normalizeStrictTitle(row.title)}::${normalizeSimpleText(artists[0] ?? '')}`;
      if (key.length > 2) {
        let set = byTitleArtist.get(key);
        if (!set) {
          set = new Set<Platform>();
          byTitleArtist.set(key, set);
        }
        set.add(row.platform);
      }
    }

    const result: SavedPlatformsIndex = { byIsrc, byTitleArtist };
    if (this.savedPlatformsCache.size > 64) {
      this.savedPlatformsCache.clear();
    }
    this.savedPlatformsCache.set(userId, {
      fingerprint,
      expiresAt: now + 15_000,
      value: result,
    });
    return result;
  }

  private async fetchDailySourceTracksDeduplicated(
    accountId: string,
    platform: DailyMixPlatform,
  ): Promise<CanonicalTrack[]> {
    const playlistId = getVirtualDailyMixPlaylistId(platform);
    const key = `${accountId}::${playlistId}`;
    const existing = this.inFlightFetches.get(key);
    if (existing) return existing;

    const promise = (async () => {
      const accCtx = this.syncService.loadAccountContext(accountId);
      const adapter = this.adapters.get(platform);
      return adapter.getPlaylistTracks(accCtx, playlistId);
    })();

    this.inFlightFetches.set(key, promise);
    try {
      return await promise;
    } finally {
      this.inFlightFetches.delete(key);
    }
  }

  private pruneOldSnapshots(userId: string, timezone: string): void {
    const cutoff = new Date(Date.now() - RETENTION_DAYS * 24 * 60 * 60 * 1000);
    const cutoffDateKey = formatDateKeyInTimezone(cutoff, timezone);
    this.ctx.db
      .delete(dailyMixSources)
      .where(and(eq(dailyMixSources.userId, userId), lt(dailyMixSources.dateKey, cutoffDateKey)))
      .run();
  }

  async refreshToday(
    req: DailyMixRefreshRequest = {},
    opts: { skipAlreadySucceededToday?: boolean; userId?: string } = {},
  ): Promise<DailyMixViewDto> {
    const userId = opts.userId ?? getCurrentUserId();
    return this.runAsUser(userId, async () => {
      const cfg = this.getConfig(userId);
      const todayKey = formatDateKeyInTimezone(new Date(), cfg.timezone);
      const requestedAccIds =
        req.accountIds && req.accountIds.length > 0 ? new Set(req.accountIds) : null;

      const targets = cfg.sources.filter(
        (s) => !requestedAccIds || requestedAccIds.has(s.accountId),
      );
      if (targets.length === 0) {
        throw new DailyMixError('请先在配置中选择至少一个网易云或 QQ 音乐账号作为日推来源', 400);
      }

      for (const binding of targets) {
        const playlistId = getVirtualDailyMixPlaylistId(binding.platform);
        const accRow = this.ctx.db
          .select()
          .from(platformAccounts)
          .where(
            and(
              eq(platformAccounts.id, binding.accountId),
              eq(platformAccounts.userId, userId),
            ),
          )
          .get();
        if (!accRow) continue;

        const existingSnap = this.ctx.db
          .select()
          .from(dailyMixSources)
          .where(
            and(
              eq(dailyMixSources.userId, userId),
              eq(dailyMixSources.dateKey, todayKey),
              eq(dailyMixSources.accountId, binding.accountId),
              eq(dailyMixSources.playlistId, playlistId),
            ),
          )
          .get();

        if (
          opts.skipAlreadySucceededToday &&
          !req.force &&
          existingSnap?.status === 'SUCCESS' &&
          existingSnap.trackCount > 0
        ) {
          continue;
        }

        const attemptTs = Date.now();
        try {
          const tracks = await this.fetchDailySourceTracksDeduplicated(
            binding.accountId,
            binding.platform,
          );
          if (tracks.length === 0) {
            throw new Error('接口返回空日推列表，请检查账号登录状态或稍后重试');
          }

          const fingerprint = crypto
            .createHash('sha1')
            .update(tracks.map((t) => t.trackId).join(','))
            .digest('hex');

          if (existingSnap) {
            this.ctx.db
              .update(dailyMixSources)
              .set({
                accountName: accRow.displayName,
                status: 'SUCCESS',
                tracksJson: JSON.stringify(tracks),
                fingerprint,
                trackCount: tracks.length,
                lastSuccessAt: attemptTs,
                lastAttemptAt: attemptTs,
                lastError: null,
              })
              .where(eq(dailyMixSources.id, existingSnap.id))
              .run();
          } else {
            this.ctx.db
              .insert(dailyMixSources)
              .values({
                id: crypto.randomUUID(),
                userId,
                dateKey: todayKey,
                platform: binding.platform,
                accountId: binding.accountId,
                accountName: accRow.displayName,
                playlistId,
                status: 'SUCCESS',
                tracksJson: JSON.stringify(tracks),
                fingerprint,
                trackCount: tracks.length,
                lastSuccessAt: attemptTs,
                lastAttemptAt: attemptTs,
                lastError: null,
              })
              .run();
          }
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          if (existingSnap) {
            // Preserve previous successful tracks for today while recording failure reason
            this.ctx.db
              .update(dailyMixSources)
              .set({
                accountName: accRow.displayName,
                status: existingSnap.lastSuccessAt && existingSnap.trackCount > 0 ? 'SUCCESS' : 'FAILED',
                lastAttemptAt: attemptTs,
                lastError: msg,
              })
              .where(eq(dailyMixSources.id, existingSnap.id))
              .run();
          } else {
            this.ctx.db
              .insert(dailyMixSources)
              .values({
                id: crypto.randomUUID(),
                userId,
                dateKey: todayKey,
                platform: binding.platform,
                accountId: binding.accountId,
                accountName: accRow.displayName,
                playlistId,
                status: 'FAILED',
                tracksJson: '[]',
                fingerprint: null,
                trackCount: 0,
                lastSuccessAt: null,
                lastAttemptAt: attemptTs,
                lastError: msg,
              })
              .run();
          }
        }
      }

      this.pruneOldSnapshots(userId, cfg.timezone);
      return this.getDailyMixView(todayKey, userId);
    });
  }

  getDailyMixView(requestedDateKey?: string, userId = getCurrentUserId()): DailyMixViewDto {
    const cfg = this.getConfig(userId);
    const todayDateKey = formatDateKeyInTimezone(new Date(), cfg.timezone);
    const dateKey = requestedDateKey?.trim() || todayDateKey;
    const isToday = dateKey === todayDateKey;

    const rowsForDate = this.ctx.db
      .select()
      .from(dailyMixSources)
      .where(and(eq(dailyMixSources.userId, userId), eq(dailyMixSources.dateKey, dateKey)))
      .all();

    const userAccounts = this.ctx.db
      .select()
      .from(platformAccounts)
      .where(eq(platformAccounts.userId, userId))
      .all();
    const accountNameMap = new Map(userAccounts.map((a) => [a.id, a.displayName]));

    // For today, compare strictly configured sources; for historical dates, compare actual captured rows
    const activeSourcesStatus: DailyMixSourceStatusDto[] = [];
    const aggregationInputs: DailyMixSourceInput[] = [];

    if (isToday) {
      const rowByAcc = new Map(rowsForDate.map((r) => [r.accountId, r]));
      for (const binding of cfg.sources) {
        const snap = rowByAcc.get(binding.accountId);
        const playlistId = getVirtualDailyMixPlaylistId(binding.platform);
        const accountName =
          accountNameMap.get(binding.accountId) ?? snap?.accountName ?? binding.platform;

        if (!snap) {
          activeSourcesStatus.push({
            platform: binding.platform,
            accountId: binding.accountId,
            accountName,
            playlistId,
            status: 'NOT_FETCHED',
            trackCount: 0,
            lastSuccessAt: null,
            lastAttemptAt: null,
            lastError: null,
          });
          continue;
        }

        let tracks: CanonicalTrack[] = [];
        try {
          tracks = JSON.parse(snap.tracksJson) as CanonicalTrack[];
        } catch {
          tracks = [];
        }

        const hasValidData = snap.status === 'SUCCESS' && tracks.length > 0;
        activeSourcesStatus.push({
          platform: binding.platform,
          accountId: binding.accountId,
          accountName,
          playlistId,
          status: hasValidData ? 'SUCCESS' : 'FAILED',
          trackCount: tracks.length,
          lastSuccessAt: snap.lastSuccessAt ?? null,
          lastAttemptAt: snap.lastAttemptAt ?? null,
          lastError: snap.lastError ?? null,
        });

        if (hasValidData) {
          aggregationInputs.push({
            platform: binding.platform,
            accountId: binding.accountId,
            accountName,
            tracks,
          });
        }
      }
    } else {
      for (const snap of rowsForDate) {
        let tracks: CanonicalTrack[] = [];
        try {
          tracks = JSON.parse(snap.tracksJson) as CanonicalTrack[];
        } catch {
          tracks = [];
        }
        const platform = snap.platform as DailyMixPlatform;
        const hasValidData = snap.status === 'SUCCESS' && tracks.length > 0;
        activeSourcesStatus.push({
          platform,
          accountId: snap.accountId,
          accountName: snap.accountName,
          playlistId: snap.playlistId,
          status: hasValidData ? 'SUCCESS' : 'FAILED',
          trackCount: tracks.length,
          lastSuccessAt: snap.lastSuccessAt ?? null,
          lastAttemptAt: snap.lastAttemptAt ?? null,
          lastError: snap.lastError ?? null,
        });
        if (hasValidData) {
          aggregationInputs.push({
            platform,
            accountId: snap.accountId,
            accountName: snap.accountName,
            tracks,
          });
        }
      }
    }

    const savedIndex = this.buildSavedPlatformsIndex(userId);
    const agg = aggregateDailyMixSources(aggregationInputs, savedIndex);

    // Distinct available dates for history picker
    const dateRows = this.ctx.sqlite
      .prepare(
        `SELECT date_key,
                COUNT(DISTINCT CASE WHEN status = 'SUCCESS' AND track_count > 0 THEN account_id END) AS source_count,
                SUM(CASE WHEN status = 'SUCCESS' THEN track_count ELSE 0 END) AS total_tracks
         FROM daily_mix_sources
         WHERE user_id = ?
         GROUP BY date_key
         ORDER BY date_key DESC
         LIMIT 90`,
      )
      .all(userId) as Array<{ date_key: string; source_count: number; total_tracks: number }>;

    const availableDates: DailyMixDateSummaryDto[] = dateRows
      .filter((r) => r.source_count > 0)
      .map((r) => ({
        dateKey: r.date_key,
        sourceCount: r.source_count,
        totalTracks: r.total_tracks,
      }));

    const configuredSourcesCount = isToday ? cfg.sources.length : activeSourcesStatus.length;
    const successfulSourcesCount = aggregationInputs.length;
    const comparable = configuredSourcesCount >= 2 && successfulSourcesCount >= 2;

    return {
      dateKey,
      todayDateKey,
      configuredSourcesCount,
      successfulSourcesCount,
      comparable,
      interleavedZeroOverlap: comparable && agg.interleavedZeroOverlap,
      sources: activeSourcesStatus,
      summary: {
        totalGroups: agg.groups.length,
        overlapCount: comparable ? agg.overlapCount : 0,
        byPlatform: agg.byPlatform,
      },
      groups: agg.groups,
      availableDates,
    };
  }

  async matchSelectedGroups(req: DailyMixMatchRequest): Promise<DailyMixMatchResultDto> {
    const userId = getCurrentUserId();
    const accRow = this.ctx.db
      .select()
      .from(platformAccounts)
      .where(and(eq(platformAccounts.id, req.targetAccountId), eq(platformAccounts.userId, userId)))
      .get();
    if (!accRow) {
      throw new DailyMixError('目标平台账号不存在或无权访问', 404);
    }

    const view = this.getDailyMixView(req.dateKey, userId);
    const groupMap = new Map(view.groups.map((g) => [g.groupKey, g]));
    const selectedGroups = req.groupKeys
      .map((k) => groupMap.get(k))
      .filter((g): g is DailyMixGroupDto => Boolean(g));

    if (selectedGroups.length === 0) {
      throw new DailyMixError('未找到所选日推曲目', 400);
    }

    const targetAccount = this.syncService.loadAccountContext(req.targetAccountId);
    const targetPlatform = targetAccount.platform;

    // Pre-read existing target playlist track IDs if a target playlist is specified
    const existingTargetIds = new Set<string>();
    if (req.targetPlaylistId?.trim()) {
      try {
        const adapter = this.adapters.get(targetPlatform);
        const existingTracks = await adapter.getPlaylistTracks(
          targetAccount,
          req.targetPlaylistId.trim(),
        );
        for (const t of existingTracks) existingTargetIds.add(t.trackId);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        throw new DailyMixError(`读取目标歌单失败，请检查账号状态: ${msg}`, 502);
      }
    }

    const directItems = new Map<string, DailyMixMatchItemDto>();
    const needSearchGroups: DailyMixGroupDto[] = [];

    for (const grp of selectedGroups) {
      const samePlatOcc = grp.occurrences.find((o) => o.platform === targetPlatform);
      if (samePlatOcc) {
        const already = existingTargetIds.has(samePlatOcc.track.trackId);
        const inputTrack: ParsedTransferTrack = {
          index: 0,
          title: grp.title,
          artists: grp.artists,
          ...(grp.album ? { album: grp.album } : {}),
          ...(grp.durationMs ? { durationMs: grp.durationMs } : {}),
          ...(grp.isrc ? { isrc: grp.isrc } : {}),
          sourcePlatform: samePlatOcc.platform,
          sourceTrackId: samePlatOcc.track.trackId,
        };
        const cand = {
          track: samePlatOcc.track,
          score: 1,
          versionType: samePlatOcc.versionType,
          classifierSource: 'RULE' as const,
          reason: '同平台日推原曲直连',
          alreadyInTargetPlaylist: already,
        };
        directItems.set(grp.groupKey, {
          groupKey: grp.groupKey,
          input: inputTrack,
          status: already ? 'ALREADY_EXISTS' : 'MATCHED',
          selectedCandidate: cand,
          candidates: [cand],
          reason: already ? '目标歌单中已存在该曲目' : '同平台日推原曲直连',
        });
      } else {
        needSearchGroups.push(grp);
      }
    }

    const searchedItems = new Map<string, DailyMixMatchItemDto>();
    let aiMode: DailyMixMatchResultDto['aiMode'];

    if (needSearchGroups.length > 0) {
      const batchTracks: ParsedTransferTrack[] = needSearchGroups.map((grp, idx) => ({
        index: idx,
        title: grp.title,
        artists: grp.artists,
        ...(grp.album ? { album: grp.album } : {}),
        ...(grp.durationMs ? { durationMs: grp.durationMs } : {}),
        ...(grp.isrc ? { isrc: grp.isrc } : {}),
        sourcePlatform: grp.occurrences[0]?.platform,
        sourceTrackId: grp.occurrences[0]?.track.trackId,
      }));
      const matchRes = await this.transferService.matchTransferTracks({
        tracks: batchTracks,
        targetAccountId: req.targetAccountId,
        targetPlaylistId: req.targetPlaylistId,
        versionPolicy: req.versionPolicy ?? 'PREFER_STUDIO',
      });
      aiMode = matchRes.aiMode;
      for (const item of matchRes.items) {
        const grp = needSearchGroups[item.input.index];
        if (grp) {
          searchedItems.set(grp.groupKey, {
            ...item,
            groupKey: grp.groupKey,
          });
        }
      }
    }

    const items: DailyMixMatchItemDto[] = [];
    let matched = 0;
    let alreadyExists = 0;
    let needsReview = 0;
    let notFound = 0;

    for (const grp of selectedGroups) {
      const item = directItems.get(grp.groupKey) ?? searchedItems.get(grp.groupKey);
      if (!item) continue;
      items.push(item);
      if (item.status === 'MATCHED') matched++;
      else if (item.status === 'ALREADY_EXISTS') alreadyExists++;
      else if (item.status === 'NEEDS_REVIEW') needsReview++;
      else notFound++;
    }

    return {
      targetAccountId: req.targetAccountId,
      targetPlatform,
      targetPlaylistId: req.targetPlaylistId?.trim() || null,
      aiMode,
      summary: {
        total: items.length,
        matched,
        alreadyExists,
        needsReview,
        notFound,
      },
      items,
    };
  }

  async commitTracks(req: DailyMixCommitRequest): Promise<DailyMixCommitResultDto> {
    const userId = getCurrentUserId();
    const accRow = this.ctx.db
      .select()
      .from(platformAccounts)
      .where(and(eq(platformAccounts.id, req.targetAccountId), eq(platformAccounts.userId, userId)))
      .get();
    if (!accRow) {
      throw new DailyMixError('目标平台账号不存在或无权访问', 404);
    }

    const targetAccount = this.syncService.loadAccountContext(req.targetAccountId);
    if (isPublicOnlyAccount(targetAccount.platform, targetAccount.authMode)) {
      throw new DailyMixError('当前目标账号为公开只读模式，无法写入歌单', 400);
    }

    const adapter = this.adapters.get(targetAccount.platform);
    let targetPlaylistId = req.targetPlaylistId?.trim() || '';
    const createPlaylistName = req.createPlaylistName?.trim() || '';
    if (!targetPlaylistId && !createPlaylistName) {
      throw new DailyMixError('请选择目标歌单或输入新建歌单名称', 400);
    }

    const uniqueTrackIds = [...new Set(req.trackIds.map((id) => id.trim()).filter(Boolean))];
    if (uniqueTrackIds.length === 0) {
      throw new DailyMixError('待写入曲目不能为空', 400);
    }

    let targetPlaylistName = targetPlaylistId;
    let createdPlaylist = false;
    let initialInsertedCount = 0;
    let existingIds = new Set<string>();

    if (!targetPlaylistId && createPlaylistName) {
      if (!adapter.createPlaylist) {
        throw new DailyMixError('当前平台暂不支持自动新建歌单', 400);
      }
      const initialBatch = uniqueTrackIds.slice(0, 50);
      const created = await adapter.createPlaylist(targetAccount, {
        name: createPlaylistName,
        initialTrackIds: initialBatch,
      });
      targetPlaylistId = created.id;
      targetPlaylistName = created.name || createPlaylistName;
      createdPlaylist = true;
      if (targetAccount.platform === 'plex') {
        initialInsertedCount = initialBatch.length;
      }
    } else {
      // Strict pre-read check: stop with zero writes if target playlist cannot be read
      try {
        const existingTracks = await adapter.getPlaylistTracks(targetAccount, targetPlaylistId);
        existingIds = new Set(existingTracks.map((t) => t.trackId));
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        throw new DailyMixError(`读取目标歌单失败，已停止写入以避免重复: ${msg}`, 502);
      }
      try {
        const pls = await adapter.listUserPlaylists(targetAccount);
        const foundPl = pls.find((p) => p.id === targetPlaylistId);
        if (foundPl?.name) targetPlaylistName = foundPl.name;
      } catch {
        // non-fatal
      }
    }

    const toAdd = uniqueTrackIds.filter((id) => !existingIds.has(id));
    const skippedExistingCount = uniqueTrackIds.length - toAdd.length;
    const remainingToAdd =
      createdPlaylist && initialInsertedCount > 0 ? toAdd.slice(initialInsertedCount) : toAdd;

    if (remainingToAdd.length > 0) {
      await adapter.addTracks(targetAccount, targetPlaylistId, remainingToAdd);
    }

    let message: string;
    if (createdPlaylist) {
      message = `已新建歌单「${targetPlaylistName}」并写入 ${toAdd.length} 首日推曲目`;
    } else if (toAdd.length === 0) {
      message = `所选曲目已全部存在于「${targetPlaylistName}」中`;
    } else if (skippedExistingCount > 0) {
      message = `已写入 ${toAdd.length} 首到「${targetPlaylistName}」，跳过 ${skippedExistingCount} 首已存在曲目`;
    } else {
      message = `已成功写入 ${toAdd.length} 首日推曲目到「${targetPlaylistName}」`;
    }

    return {
      targetAccountId: req.targetAccountId,
      targetPlatform: targetAccount.platform,
      targetPlaylistId,
      targetPlaylistName,
      addedCount: toAdd.length,
      skippedExistingCount,
      createdPlaylist,
      message,
    };
  }

  /**
   * Called by SyncScheduler once per scheduled tick for all enabled users.
   */
  async runScheduledForUser(userId: string): Promise<void> {
    const cfg = this.getConfig(userId);
    if (!cfg.enabled || cfg.sources.length === 0) return;
    await this.refreshToday({}, { skipAlreadySucceededToday: true, userId });
  }

  listEnabledScheduleConfigs(): Array<{ userId: string; scheduleTime: string; timezone: string }> {
    const rows = this.ctx.db
      .select()
      .from(dailyMixConfigs)
      .where(eq(dailyMixConfigs.enabled, true))
      .all();
    return rows.map((r) => ({
      userId: r.userId,
      scheduleTime: r.scheduleTime || '08:00',
      timezone: isValidIanaTimezone(r.timezone) ? r.timezone : resolveDefaultTimezone(),
    }));
  }
}
