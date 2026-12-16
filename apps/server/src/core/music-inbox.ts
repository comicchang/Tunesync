import crypto from 'node:crypto';
import { BoundedMap } from './bounded-map.js';
import { and, desc, eq, inArray } from 'drizzle-orm';
import type {
  InboxCaptureItemResultDto,
  InboxCaptureRequest,
  InboxCaptureResponseDto,
  InboxCommitRequest,
  InboxCommitResultDto,
  InboxFilterBucket,
  InboxItemDto,
  InboxListResponseDto,
  InboxMatchItemDto,
  InboxMatchRequest,
  InboxMatchResultDto,
  InboxParseStatus,
  InboxPatchTracksRequest,
  InboxSourceType,
  InboxSummaryCountsDto,
  InboxTrackDto,
  InboxTrackStatus,
  InboxUpdateItemRequest,
  ParsedTransferTrack,
  Platform,
} from '@tunesync/shared';
import {
  inboxItems,
  inboxTracks,
  platformAccounts,
  syncRules,
  type DbContext,
} from '../db/index.js';
import type { AdapterRegistry } from '../adapters/index.js';
import { cleanTrackTitle } from './classifier/rules.js';
import { parsePlainText } from './playlist-formats.js';
import {
  detectShareLinkPlatform,
  detectSingleTrackLink,
  extractTitleHintFromShareText,
  extractUrlFromShareText,
  parseShareLinkPlaylist,
  parseSingleTrackLink,
  ShareLinkParseError,
} from './share-link-parser.js';
import type { PlaylistTransferService } from './playlist-transfer.js';
import type { SyncService } from './sync-engine.js';
import { getCurrentUserId, runWithUserContext } from './user-context.js';

const PARSE_LEASE_MS = 2 * 60 * 1000;
const MAX_MULTI_LINK_CAPTURE = 10;
const COMMIT_IDEMPOTENCY_TTL_MS = 2 * 60 * 1000;

export class MusicInboxError extends Error {
  constructor(
    message: string,
    public readonly statusCode: 400 | 401 | 403 | 404 | 409 | 422 | 502 = 400,
  ) {
    super(message);
    this.name = 'MusicInboxError';
  }
}

interface ParsedCaptureUnit {
  raw: string;
  url: string | null;
  titleHint: string | null;
}

function normalizeLookupText(input: string): string {
  return cleanTrackTitle(input)
    .toLowerCase()
    .replace(/[\s\-_.,'"!?()[\]{}·•/\\|]+/g, '')
    .trim();
}

function normalizeIsrcKey(isrc: string | undefined): string {
  return isrc ? isrc.replace(/[\s-]/g, '').trim().toUpperCase() : '';
}

function splitMultiLinkInput(rawInput: string): ParsedCaptureUnit[] {
  const trimmed = rawInput.trim();
  if (!trimmed) return [];

  const urlRegex =
    /(?:spotify:(?:playlist|track):[A-Za-z0-9]+|https?:\/\/[^\s\u3000<>"'「」『』《》【】（）()，。！？；：、]+)/gi;
  const allUrls = [...trimmed.matchAll(urlRegex)].map((m) =>
    m[0].replace(/[.,;:!?'"`>\]}）》】」』，。！？；：、]+$/, '').trim(),
  );

  // Zero URLs -> treat entire input as one plain-text tracklist
  if (allUrls.length === 0) {
    return [{ raw: trimmed, url: null, titleHint: extractTitleHintFromShareText(trimmed) }];
  }

  // Single URL -> keep full share copy as one unit (preserves title hint from share message)
  if (allUrls.length === 1) {
    return [
      {
        raw: trimmed,
        url: allUrls[0]!,
        titleHint: extractTitleHintFromShareText(trimmed),
      },
    ];
  }

  // Multiple URLs -> split by lines/segments containing URLs, capped at MAX_MULTI_LINK_CAPTURE
  const lines = trimmed
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const units: ParsedCaptureUnit[] = [];
  const seenUrls = new Set<string>();

  for (const line of lines) {
    const lineUrls = [...line.matchAll(urlRegex)].map((m) =>
      m[0].replace(/[.,;:!?'"`>\]}）》】」』，。！？；：、]+$/, '').trim(),
    );
    if (lineUrls.length === 0) continue;
    if (lineUrls.length === 1) {
      const u = lineUrls[0]!;
      if (seenUrls.has(u)) continue;
      seenUrls.add(u);
      units.push({ raw: line, url: u, titleHint: extractTitleHintFromShareText(line) });
    } else {
      for (const u of lineUrls) {
        if (seenUrls.has(u)) continue;
        seenUrls.add(u);
        units.push({ raw: u, url: u, titleHint: null });
      }
    }
    if (units.length >= MAX_MULTI_LINK_CAPTURE) break;
  }

  if (units.length > 0) return units;

  // Fallback if multiple URLs were on one line without newlines
  for (const u of allUrls.slice(0, MAX_MULTI_LINK_CAPTURE)) {
    if (seenUrls.has(u)) continue;
    seenUrls.add(u);
    units.push({ raw: u, url: u, titleHint: null });
  }
  return units;
}

function buildPreliminaryCanonicalKey(url: string | null): {
  canonicalKey: string | null;
  sourceType: InboxSourceType;
  sourcePlatform: Platform | 'qishui' | null;
} {
  if (!url) {
    return { canonicalKey: null, sourceType: 'text', sourcePlatform: null };
  }
  const single = detectSingleTrackLink(url);
  if (single) {
    return {
      canonicalKey: `${single.platform}:song:${single.trackId}`,
      sourceType: 'single',
      sourcePlatform: single.platform,
    };
  }
  const playlist = detectShareLinkPlatform(url);
  if (playlist) {
    return {
      canonicalKey: `${playlist.platform}:playlist:${playlist.playlistId}`,
      sourceType: 'playlist',
      sourcePlatform: playlist.platform,
    };
  }
  if (/bilibili\.com|b23\.tv|youtube\.com|youtu\.be/i.test(url)) {
    return {
      canonicalKey: `video:${url.trim()}`,
      sourceType: 'video',
      sourcePlatform: /bilibili\.com|b23\.tv/i.test(url) ? 'bilibili' : 'youtube',
    };
  }
  return { canonicalKey: `url:${url.trim()}`, sourceType: 'single', sourcePlatform: null };
}

function derivePlaceholderTitle(unit: ParsedCaptureUnit): string {
  if (unit.titleHint) return unit.titleHint;
  if (unit.url) {
    try {
      const parsed = new URL(unit.url);
      return `${parsed.hostname}${parsed.pathname.slice(0, 32)}`;
    } catch {
      return unit.url.slice(0, 60);
    }
  }
  const firstLine = unit.raw.split(/\r?\n/)[0]?.trim() || '未命名收歌';
  return firstLine.slice(0, 60);
}

function isTrackProcessed(status: InboxTrackStatus): boolean {
  return status === 'ADDED' || status === 'ALREADY_EXISTS' || status === 'ARCHIVED';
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

interface SavedPlatformsLookup {
  byIsrc: Map<string, Set<Platform>>;
  byTitleArtist: Map<string, Set<Platform>>;
  coverByIsrc: Map<string, string>;
  coverByTitleArtist: Map<string, string>;
}

interface InboxItemSummaryRow {
  id: string;
  title: string;
  source_url: string | null;
  parse_status: InboxParseStatus;
  total_tracks: number;
  pending_tracks: number;
  selected_tracks: number;
}

export class MusicInboxService {
  private readonly inFlightParses = new Set<string>();
  private readonly deletedItemIds = new Set<string>();
  private readonly commitCache = new BoundedMap<string, { result: InboxCommitResultDto; expiresAt: number }>(256);
  private readonly savedPlatformsCache = new Map<
    string,
    { fingerprint: string; expiresAt: number; value: SavedPlatformsLookup }
  >();

  constructor(
    private readonly ctx: DbContext,
    private readonly adapters: AdapterRegistry,
    private readonly syncService: SyncService,
    private readonly transferService: PlaylistTransferService,
  ) {}

  /**
   * Recover interrupted PARSING items and stuck COMMITTING tracks after server restart.
   */
  recoverInterruptedTasks(): void {
    const now = Date.now();
    // Move any stuck COMMITTING tracks to VERIFYING so they never auto-duplicate on restart
    this.ctx.sqlite
      .prepare(
        `UPDATE inbox_tracks
         SET status = 'VERIFYING',
             last_error = '服务重启中断了写入，请核对目标歌单后再决定是否重试',
             updated_at = ?
         WHERE status = 'COMMITTING'`,
      )
      .run(now);

    const staleItems = this.ctx.sqlite
      .prepare(
        `SELECT id, user_id FROM inbox_items
         WHERE parse_status = 'PARSING'
           AND (lease_expires_at IS NULL OR lease_expires_at <= ?)`,
      )
      .all(now) as Array<{ id: string; user_id: string }>;

    for (const row of staleItems) {
      this.scheduleParse(row.id, row.user_id);
    }
  }

  private buildSavedPlatformsLookup(userId: string): SavedPlatformsLookup {
    const byIsrc = new Map<string, Set<Platform>>();
    const byTitleArtist = new Map<string, Set<Platform>>();
    const coverByIsrc = new Map<string, string>();
    const coverByTitleArtist = new Map<string, string>();

    // Restrict catalog lookup to platforms / rules belonging to this user
    const userRuleIds = this.ctx.db
      .select({ id: syncRules.id })
      .from(syncRules)
      .where(eq(syncRules.userId, userId))
      .all()
      .map((r) => r.id);

    if (userRuleIds.length === 0) {
      this.savedPlatformsCache.delete(userId);
      return { byIsrc, byTitleArtist, coverByIsrc, coverByTitleArtist };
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
        `SELECT DISTINCT t.platform, t.title, t.artists_json, t.isrc, t.cover_url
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
      cover_url: string | null;
    }>;

    for (const row of rows) {
      const isrcKey = normalizeIsrcKey(row.isrc ?? undefined);
      if (isrcKey) {
        let set = byIsrc.get(isrcKey);
        if (!set) {
          set = new Set<Platform>();
          byIsrc.set(isrcKey, set);
        }
        set.add(row.platform);
        if (row.cover_url && !coverByIsrc.has(isrcKey)) {
          coverByIsrc.set(isrcKey, row.cover_url);
        }
      }

      let artists: string[] = [];
      try {
        artists = JSON.parse(row.artists_json) as string[];
      } catch {
        artists = [];
      }
      const normTitle = normalizeLookupText(row.title);
      const normArtist = normalizeLookupText(artists[0] ?? '');
      if (normTitle) {
        const key = `${normTitle}::${normArtist}`;
        let set = byTitleArtist.get(key);
        if (!set) {
          set = new Set<Platform>();
          byTitleArtist.set(key, set);
        }
        set.add(row.platform);
        if (row.cover_url && !coverByTitleArtist.has(key)) {
          coverByTitleArtist.set(key, row.cover_url);
        }
      }
    }

    const result: SavedPlatformsLookup = { byIsrc, byTitleArtist, coverByIsrc, coverByTitleArtist };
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

  private resolveSavedPlatforms(
    track: ParsedTransferTrack,
    lookup: {
      byIsrc: Map<string, Set<Platform>>;
      byTitleArtist: Map<string, Set<Platform>>;
      coverByIsrc: Map<string, string>;
      coverByTitleArtist: Map<string, string>;
    },
  ): { platforms: Platform[]; fallbackCoverUrl?: string } {
    const found = new Set<Platform>();
    let fallbackCoverUrl: string | undefined;
    const isrcKey = normalizeIsrcKey(track.isrc);
    if (isrcKey) {
      for (const p of lookup.byIsrc.get(isrcKey) ?? []) found.add(p);
      fallbackCoverUrl = lookup.coverByIsrc.get(isrcKey);
    }
    const normTitle = normalizeLookupText(track.title);
    const normArtist = normalizeLookupText(track.artists[0] ?? '');
    if (normTitle) {
      const key = `${normTitle}::${normArtist}`;
      for (const p of lookup.byTitleArtist.get(key) ?? []) found.add(p);
      if (!fallbackCoverUrl) fallbackCoverUrl = lookup.coverByTitleArtist.get(key);
    }
    return { platforms: [...found], fallbackCoverUrl };
  }

  private hydrateItems(
    userId: string,
    itemRows: Array<typeof inboxItems.$inferSelect>,
    includeTracks = true,
  ): InboxItemDto[] {
    if (itemRows.length === 0) return [];
    const itemIds = itemRows.map((r) => r.id);
    const trackRows = this.ctx.db
      .select()
      .from(inboxTracks)
      .where(and(eq(inboxTracks.userId, userId), inArray(inboxTracks.itemId, itemIds)))
      .all()
      .sort((a, b) => a.sourceIndex - b.sourceIndex);

    const lookup = includeTracks ? this.buildSavedPlatformsLookup(userId) : null;
    const byItemId = new Map<string, Array<typeof inboxTracks.$inferSelect>>();
    for (const tr of trackRows) {
      let arr = byItemId.get(tr.itemId);
      if (!arr) {
        arr = [];
        byItemId.set(tr.itemId, arr);
      }
      arr.push(tr);
    }

    return itemRows.map((item) => {
      const rows = byItemId.get(item.id) ?? [];
      let pendingTracks = 0;
      let selectedTracks = 0;
      let processedTracks = 0;

      const tracks: InboxTrackDto[] = [];
      for (const tr of rows) {
        const status = tr.status as InboxTrackStatus;
        if (isTrackProcessed(status)) {
          processedTracks++;
        } else {
          pendingTracks++;
        }
        if (tr.selected && !isTrackProcessed(status)) {
          selectedTracks++;
        }
        if (includeTracks) {
          let parsedTrack: ParsedTransferTrack;
          try {
            parsedTrack = JSON.parse(tr.trackJson) as ParsedTransferTrack;
          } catch {
            parsedTrack = { index: tr.sourceIndex, title: 'Unknown', artists: ['Unknown Artist'] };
          }
          const resolved = lookup ? this.resolveSavedPlatforms(parsedTrack, lookup) : null;
          if (!parsedTrack.coverUrl && resolved?.fallbackCoverUrl) {
            parsedTrack = { ...parsedTrack, coverUrl: resolved.fallbackCoverUrl };
          }
          tracks.push({
            id: tr.id,
            itemId: tr.itemId,
            sourceIndex: tr.sourceIndex,
            track: parsedTrack,
            selected: Boolean(tr.selected),
            status,
            lastError: tr.lastError ?? null,
            committedAccountId: tr.committedAccountId ?? null,
            committedPlaylistId: tr.committedPlaylistId ?? null,
            committedPlaylistName: tr.committedPlaylistName ?? null,
            committedTrackId: tr.committedTrackId ?? null,
            committedAt: tr.committedAt ?? null,
            savedPlatforms: resolved?.platforms ?? [],
            updatedAt: tr.updatedAt,
          });
        }
      }

      return {
        id: item.id,
        sourceType: item.sourceType as InboxSourceType,
        sourcePlatform: (item.sourcePlatform as Platform | 'qishui' | null) ?? null,
        canonicalKey: item.canonicalKey ?? null,
        sourceUrl: item.sourceUrl ?? null,
        title: item.title,
        coverUrl: item.coverUrl ?? null,
        parseStatus: item.parseStatus as InboxParseStatus,
        parseError: item.parseError ?? null,
        lastViewedIndex: item.lastViewedIndex,
        totalTracks: rows.length,
        pendingTracks,
        selectedTracks,
        processedTracks,
        createdAt: item.createdAt,
        updatedAt: item.updatedAt,
        tracks,
      };
    });
  }

  private classifyItemBucket(item: {
    parseStatus: InboxParseStatus;
    totalTracks: number;
    pendingTracks: number;
  }): 'pending' | 'needs_info' | 'processed' {
    if (item.parseStatus === 'NEEDS_INFO') return 'needs_info';
    if (item.parseStatus === 'PARSING') return 'pending';
    if (item.totalTracks === 0) return 'needs_info';
    if (item.pendingTracks > 0) return 'pending';
    return 'processed';
  }

  private summarizeUserItems(userId: string): InboxItemSummaryRow[] {
    return this.ctx.sqlite
      .prepare(
        `SELECT
           i.id,
           i.title,
           i.source_url,
           i.parse_status,
           COUNT(t.id) AS total_tracks,
           COALESCE(SUM(CASE WHEN t.id IS NOT NULL AND t.status NOT IN ('ADDED', 'ALREADY_EXISTS', 'ARCHIVED') THEN 1 ELSE 0 END), 0) AS pending_tracks,
           COALESCE(SUM(CASE WHEN t.id IS NOT NULL AND t.selected = 1 AND t.status NOT IN ('ADDED', 'ALREADY_EXISTS', 'ARCHIVED') THEN 1 ELSE 0 END), 0) AS selected_tracks
         FROM inbox_items i
         LEFT JOIN inbox_tracks t ON t.item_id = i.id AND t.user_id = i.user_id
         WHERE i.user_id = ?
         GROUP BY i.id
         ORDER BY i.created_at DESC`,
      )
      .all(userId) as InboxItemSummaryRow[];
  }

  getCounts(userId = getCurrentUserId()): InboxSummaryCountsDto {
    const summaries = this.summarizeUserItems(userId);

    let pendingItems = 0;
    let needsInfoItems = 0;
    let processedItems = 0;
    let selectedTracks = 0;
    let selectedItems = 0;

    for (const row of summaries) {
      const bucket = this.classifyItemBucket({
        parseStatus: row.parse_status,
        totalTracks: row.total_tracks,
        pendingTracks: row.pending_tracks,
      });
      if (bucket === 'pending') pendingItems++;
      else if (bucket === 'needs_info') needsInfoItems++;
      else processedItems++;

      if (row.selected_tracks > 0) {
        selectedTracks += row.selected_tracks;
        selectedItems++;
      }
    }

    return {
      pendingItems,
      needsInfoItems,
      processedItems,
      selectedTracks,
      selectedItems,
    };
  }

  listItems(params: {
    bucket?: InboxFilterBucket;
    q?: string;
    page?: number;
    pageSize?: number;
  }): InboxListResponseDto {
    const userId = getCurrentUserId();
    const bucket = params.bucket ?? 'pending';
    const page = Math.max(1, params.page ?? 1);
    const pageSize = Math.min(100, Math.max(1, params.pageSize ?? 20));
    const q = (params.q ?? '').trim().toLowerCase();

    const summaries = this.summarizeUserItems(userId);

    let pendingItems = 0;
    let needsInfoItems = 0;
    let processedItems = 0;
    let selectedTracks = 0;
    let selectedItems = 0;

    const bucketMatched: InboxItemSummaryRow[] = [];

    for (const row of summaries) {
      const itemBucket = this.classifyItemBucket({
        parseStatus: row.parse_status,
        totalTracks: row.total_tracks,
        pendingTracks: row.pending_tracks,
      });
      if (itemBucket === 'pending') pendingItems++;
      else if (itemBucket === 'needs_info') needsInfoItems++;
      else processedItems++;

      if (row.selected_tracks > 0) {
        selectedTracks += row.selected_tracks;
        selectedItems++;
      }

      if (bucket === 'all' || itemBucket === bucket) {
        bucketMatched.push(row);
      }
    }

    let matchingIds: string[];
    if (!q) {
      matchingIds = bucketMatched.map((r) => r.id);
    } else {
      const directMatchedIds = new Set<string>();
      const needTrackCheckIds: string[] = [];
      for (const row of bucketMatched) {
        const titleMatch = row.title.toLowerCase().includes(q);
        const urlMatch = (row.source_url ?? '').toLowerCase().includes(q);
        if (titleMatch || urlMatch) {
          directMatchedIds.add(row.id);
        } else if (row.total_tracks > 0) {
          needTrackCheckIds.push(row.id);
        }
      }

      const trackMatchedIds = new Set<string>();
      for (let i = 0; i < needTrackCheckIds.length; i += 400) {
        const chunk = needTrackCheckIds.slice(i, i + 400);
        const placeholders = chunk.map(() => '?').join(',');
        const trackRows = this.ctx.sqlite
          .prepare(
            `SELECT item_id, track_json
             FROM inbox_tracks
             WHERE user_id = ? AND item_id IN (${placeholders})`,
          )
          .all(userId, ...chunk) as Array<{ item_id: string; track_json: string }>;

        for (const tr of trackRows) {
          if (trackMatchedIds.has(tr.item_id)) continue;
          try {
            const parsed = JSON.parse(tr.track_json) as ParsedTransferTrack;
            const matched =
              (parsed.title ?? '').toLowerCase().includes(q) ||
              (parsed.artists ?? []).some((a) => a.toLowerCase().includes(q)) ||
              (parsed.album ?? '').toLowerCase().includes(q);
            if (matched) {
              trackMatchedIds.add(tr.item_id);
            }
          } catch {
            // ignore malformed track JSON
          }
        }
      }

      matchingIds = bucketMatched
        .filter((r) => directMatchedIds.has(r.id) || trackMatchedIds.has(r.id))
        .map((r) => r.id);
    }

    const total = matchingIds.length;
    const offset = (page - 1) * pageSize;
    const pageIds = matchingIds.slice(offset, offset + pageSize);

    let paged: InboxItemDto[] = [];
    if (pageIds.length > 0) {
      const pageRows = this.ctx.db
        .select()
        .from(inboxItems)
        .where(and(eq(inboxItems.userId, userId), inArray(inboxItems.id, pageIds)))
        .all();
      const rowById = new Map(pageRows.map((r) => [r.id, r]));
      const orderedPageRows = pageIds
        .map((id) => rowById.get(id))
        .filter((r): r is typeof inboxItems.$inferSelect => Boolean(r));
      paged = this.hydrateItems(userId, orderedPageRows, true);
    }

    return {
      bucket,
      total,
      page,
      pageSize,
      counts: {
        pendingItems,
        needsInfoItems,
        processedItems,
        selectedTracks,
        selectedItems,
      },
      items: paged,
    };
  }

  getItem(itemId: string): InboxItemDto {
    const userId = getCurrentUserId();
    const row = this.ctx.db
      .select()
      .from(inboxItems)
      .where(and(eq(inboxItems.id, itemId), eq(inboxItems.userId, userId)))
      .get();
    if (!row) {
      throw new MusicInboxError('收件箱条目不存在', 404);
    }
    return this.hydrateItems(userId, [row], true)[0]!;
  }

  capture(req: InboxCaptureRequest): InboxCaptureResponseDto {
    const userId = getCurrentUserId();
    const now = Date.now();

    // Mode A: Structured tracks ("留到稍后" from File / Discogs / Local Folder)
    if (req.tracks && req.tracks.length > 0) {
      const id = crypto.randomUUID();
      const title = req.title?.trim() || `导入暂存 (${req.tracks.length} 首)`;
      const sourceType: InboxSourceType = req.sourceType ?? (req.tracks.length === 1 ? 'single' : 'playlist');

      const safeSourceUrl =
        req.sourceUrl?.trim() && /^https?:\/\//i.test(req.sourceUrl.trim())
          ? req.sourceUrl.trim()
          : null;
      this.ctx.db
        .insert(inboxItems)
        .values({
          id,
          userId,
          sourceType,
          sourcePlatform: req.sourcePlatform ?? null,
          canonicalKey: null,
          rawInput: req.rawInput?.trim() || title,
          sourceUrl: safeSourceUrl,
          title,
          coverUrl: null,
          parseStatus: 'READY',
          parseError: null,
          lastViewedIndex: 0,
          leaseExpiresAt: null,
          createdAt: now,
          updatedAt: now,
        })
        .run();

      const rowsToInsert = req.tracks.map((tr, idx) => {
        const safeExtUrl =
          tr.externalUrl?.trim() && /^https?:\/\//i.test(tr.externalUrl.trim())
            ? tr.externalUrl.trim()
            : undefined;
        return {
          id: crypto.randomUUID(),
          itemId: id,
          userId,
          sourceIndex: idx,
          trackJson: JSON.stringify({
            ...tr,
            index: idx,
            externalUrl: safeExtUrl,
          }),
          selected: false,
          status: 'PENDING',
          lastError: null,
          committedAccountId: null,
          committedPlaylistId: null,
          committedPlaylistName: null,
          committedTrackId: null,
          committedAt: null,
          updatedAt: now,
        };
      });
      if (rowsToInsert.length > 0) {
        this.ctx.db.insert(inboxTracks).values(rowsToInsert).run();
      }

      const item = this.getItem(id);
      return {
        results: [{ outcome: 'created', input: title, item }],
        createdCount: 1,
        duplicateCount: 0,
      };
    }

    const rawInput = (req.rawInput ?? '').trim();
    if (!rawInput) {
      throw new MusicInboxError('请输入歌曲链接、歌单分享或「歌名 - 歌手」清单', 400);
    }

    const units = splitMultiLinkInput(rawInput);
    if (units.length === 0) {
      throw new MusicInboxError('未检测到有效内容', 400);
    }

    const results: InboxCaptureItemResultDto[] = [];
    let createdCount = 0;
    let duplicateCount = 0;

    for (const unit of units) {
      const prelim = buildPreliminaryCanonicalKey(unit.url);

      // Duplicate detection by canonicalKey unless forceDuplicate is explicitly requested
      if (!req.forceDuplicate && prelim.canonicalKey) {
        const existing = this.ctx.db
          .select()
          .from(inboxItems)
          .where(
            and(
              eq(inboxItems.userId, userId),
              eq(inboxItems.canonicalKey, prelim.canonicalKey),
            ),
          )
          .orderBy(desc(inboxItems.createdAt))
          .get();

        if (existing) {
          duplicateCount++;
          results.push({
            outcome: 'duplicate',
            input: unit.url ?? unit.raw,
            existingItemId: existing.id,
            existingTitle: existing.title,
            item: this.hydrateItems(userId, [existing], true)[0],
            message: '收件箱中已存在相同分享',
          });
          continue;
        }
      }

      const id = crypto.randomUUID();

      // Plain text without URL -> parse synchronously right now (zero network latency!)
      if (!unit.url) {
        const parsed = parsePlainText(unit.raw);
        const structuredTracks = parsed.tracks.filter(
          (tr) => tr.title.trim().length > 0 && tr.artists.some((a) => a.trim().length > 0),
        );
        if (structuredTracks.length === 0) {
          this.ctx.db
            .insert(inboxItems)
            .values({
              id,
              userId,
              sourceType: 'manual',
              sourcePlatform: null,
              canonicalKey: null,
              rawInput: unit.raw,
              sourceUrl: null,
              title: derivePlaceholderTitle(unit),
              coverUrl: null,
              parseStatus: 'NEEDS_INFO',
              parseError: '未能从文本中识别出「歌名 - 歌手」，请手动补充歌曲信息',
              lastViewedIndex: 0,
              leaseExpiresAt: null,
              createdAt: now,
              updatedAt: now,
            })
            .run();
        } else {
          const isSingle = structuredTracks.length === 1;
          const title =
            req.title?.trim() ||
            (isSingle
              ? `${structuredTracks[0]!.title} - ${structuredTracks[0]!.artists.join(' / ')}`
              : `文本清单 (${structuredTracks.length} 首)`);
          this.ctx.db
            .insert(inboxItems)
            .values({
              id,
              userId,
              sourceType: isSingle ? 'single' : 'text',
              sourcePlatform: null,
              canonicalKey: null,
              rawInput: unit.raw,
              sourceUrl: null,
              title,
              coverUrl: null,
              parseStatus: 'READY',
              parseError: null,
              lastViewedIndex: 0,
              leaseExpiresAt: null,
              createdAt: now,
              updatedAt: now,
            })
            .run();

          this.ctx.db
            .insert(inboxTracks)
            .values(
              structuredTracks.map((tr, idx) => ({
                id: crypto.randomUUID(),
                itemId: id,
                userId,
                sourceIndex: idx,
                trackJson: JSON.stringify({ ...tr, index: idx }),
                selected: false,
                status: 'PENDING',
                lastError: null,
                committedAccountId: null,
                committedPlaylistId: null,
                committedPlaylistName: null,
                committedTrackId: null,
                committedAt: null,
                updatedAt: now,
              })),
            )
            .run();
        }

        createdCount++;
        results.push({
          outcome: 'created',
          input: unit.raw,
          item: this.getItem(id),
        });
        continue;
      }

      // Link input -> save to SQLite immediately and parse asynchronously
      this.ctx.db
        .insert(inboxItems)
        .values({
          id,
          userId,
          sourceType: prelim.sourceType,
          sourcePlatform: prelim.sourcePlatform,
          canonicalKey: prelim.canonicalKey,
          rawInput: unit.raw,
          sourceUrl: unit.url,
          title: req.title?.trim() || derivePlaceholderTitle(unit),
          coverUrl: null,
          parseStatus: 'PARSING',
          parseError: null,
          lastViewedIndex: 0,
          leaseExpiresAt: now + PARSE_LEASE_MS,
          createdAt: now,
          updatedAt: now,
        })
        .run();

      createdCount++;
      results.push({
        outcome: 'created',
        input: unit.url,
        item: this.getItem(id),
      });

      this.scheduleParse(id, userId);
    }

    return {
      results,
      createdCount,
      duplicateCount,
    };
  }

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

  private scheduleParse(itemId: string, userId: string): void {
    if (this.inFlightParses.has(itemId)) return;
    this.inFlightParses.add(itemId);
    void this.runAsUser(userId, async () => {
      try {
        await this.processParseItem(itemId, userId);
      } catch {
        // Handled inside processParseItem
      } finally {
        this.inFlightParses.delete(itemId);
      }
    });
  }

  async waitForParseForTesting(itemId: string, userId = getCurrentUserId()): Promise<InboxItemDto> {
    await this.runAsUser(userId, async () => {
      await this.processParseItem(itemId, userId);
    });
    return this.runAsUser(userId, () => this.getItem(itemId));
  }

  private isItemStillPresent(itemId: string, userId: string): boolean {
    if (this.deletedItemIds.has(itemId)) return false;
    const exists = this.ctx.db
      .select({ id: inboxItems.id })
      .from(inboxItems)
      .where(and(eq(inboxItems.id, itemId), eq(inboxItems.userId, userId)))
      .get();
    return Boolean(exists);
  }

  private async processParseItem(itemId: string, userId: string): Promise<void> {
    const row = this.ctx.db
      .select()
      .from(inboxItems)
      .where(and(eq(inboxItems.id, itemId), eq(inboxItems.userId, userId)))
      .get();
    if (!row || this.deletedItemIds.has(itemId)) return;

    const now = Date.now();
    this.ctx.db
      .update(inboxItems)
      .set({ leaseExpiresAt: now + PARSE_LEASE_MS, updatedAt: now })
      .where(and(eq(inboxItems.id, itemId), eq(inboxItems.userId, userId)))
      .run();

    const inputText = row.rawInput;
    const fallbackUrl = row.sourceUrl || extractUrlFromShareText(inputText) || null;

    try {
      // 1. Try single-track link resolution first (NetEase / QQ / Spotify / Apple Music)
      const singleRes = await parseSingleTrackLink(this.ctx, this.syncService, inputText);
      if (!this.isItemStillPresent(itemId, userId)) return;

      if (singleRes) {
        const ts = Date.now();
        const canonicalKey = `${singleRes.platform}:song:${singleRes.trackId}`;
        this.ctx.db
          .delete(inboxTracks)
          .where(and(eq(inboxTracks.itemId, itemId), eq(inboxTracks.userId, userId)))
          .run();
        this.ctx.db
          .insert(inboxTracks)
          .values({
            id: crypto.randomUUID(),
            itemId,
            userId,
            sourceIndex: 0,
            trackJson: JSON.stringify(singleRes.track),
            selected: false,
            status: 'PENDING',
            lastError: null,
            committedAccountId: null,
            committedPlaylistId: null,
            committedPlaylistName: null,
            committedTrackId: null,
            committedAt: null,
            updatedAt: ts,
          })
          .run();

        this.ctx.db
          .update(inboxItems)
          .set({
            sourceType: 'single',
            sourcePlatform: singleRes.platform,
            canonicalKey,
            sourceUrl: singleRes.resolvedUrl,
            rawInput: singleRes.resolvedUrl,
            title: singleRes.track.title,
            coverUrl: singleRes.coverUrl ?? null,
            parseStatus: 'READY',
            parseError: singleRes.warnings[0] ?? null,
            leaseExpiresAt: null,
            updatedAt: ts,
          })
          .where(and(eq(inboxItems.id, itemId), eq(inboxItems.userId, userId)))
          .run();
        return;
      }

      // 2. Try playlist / video share link resolution
      const playlistRes = await parseShareLinkPlaylist(
        this.ctx,
        this.syncService,
        this.adapters,
        inputText,
      );
      if (!this.isItemStillPresent(itemId, userId)) return;

      if (playlistRes.tracks.length === 0) {
        this.markNeedsInfo(itemId, userId, fallbackUrl, '已打开该链接，但未读取到任何曲目，请手动补充');
        return;
      }

      const ts = Date.now();
      const isVideo =
        playlistRes.detectedPlatform === 'bilibili' || playlistRes.detectedPlatform === 'youtube';
      const sourceType: InboxSourceType = isVideo
        ? 'video'
        : playlistRes.tracks.length === 1
          ? 'single'
          : 'playlist';
      const detected = playlistRes.resolvedUrl
        ? detectShareLinkPlatform(playlistRes.resolvedUrl)
        : null;
      const canonicalKey = detected
        ? `${detected.platform}:playlist:${detected.playlistId}`
        : playlistRes.resolvedUrl
          ? `url:${playlistRes.resolvedUrl}`
          : row.canonicalKey;

      this.ctx.db
        .delete(inboxTracks)
        .where(and(eq(inboxTracks.itemId, itemId), eq(inboxTracks.userId, userId)))
        .run();

      this.ctx.db
        .insert(inboxTracks)
        .values(
          playlistRes.tracks.map((tr, idx) => ({
            id: crypto.randomUUID(),
            itemId,
            userId,
            sourceIndex: idx,
            trackJson: JSON.stringify({ ...tr, index: idx }),
            selected: false,
            status: 'PENDING',
            lastError: null,
            committedAccountId: null,
            committedPlaylistId: null,
            committedPlaylistName: null,
            committedTrackId: null,
            committedAt: null,
            updatedAt: ts,
          })),
        )
        .run();

      this.ctx.db
        .update(inboxItems)
        .set({
          sourceType,
          sourcePlatform: playlistRes.detectedPlatform ?? row.sourcePlatform,
          canonicalKey: canonicalKey ?? null,
          sourceUrl: playlistRes.resolvedUrl || fallbackUrl,
          rawInput: playlistRes.resolvedUrl || row.rawInput,
          title: playlistRes.playlistName || row.title,
          coverUrl: playlistRes.tracks.find((t) => t.coverUrl)?.coverUrl ?? row.coverUrl ?? null,
          parseStatus: 'READY',
          parseError: null,
          leaseExpiresAt: null,
          updatedAt: ts,
        })
        .where(and(eq(inboxItems.id, itemId), eq(inboxItems.userId, userId)))
        .run();
    } catch (err) {
      if (!this.isItemStillPresent(itemId, userId)) return;
      const rawMsg =
        err instanceof ShareLinkParseError
          ? err.message
          : err instanceof Error
            ? err.message
            : String(err);
      this.markNeedsInfo(itemId, userId, fallbackUrl, rawMsg);
    }
  }

  private markNeedsInfo(
    itemId: string,
    userId: string,
    sourceUrl: string | null,
    errorMessage: string,
  ): void {
    const ts = Date.now();
    this.ctx.db
      .update(inboxItems)
      .set({
        sourceUrl,
        parseStatus: 'NEEDS_INFO',
        parseError: errorMessage,
        leaseExpiresAt: null,
        updatedAt: ts,
      })
      .where(and(eq(inboxItems.id, itemId), eq(inboxItems.userId, userId)))
      .run();
  }

  retryItem(itemId: string): InboxItemDto {
    const userId = getCurrentUserId();
    const row = this.ctx.db
      .select()
      .from(inboxItems)
      .where(and(eq(inboxItems.id, itemId), eq(inboxItems.userId, userId)))
      .get();
    if (!row) {
      throw new MusicInboxError('收件箱条目不存在', 404);
    }
    const now = Date.now();
    this.ctx.db
      .update(inboxItems)
      .set({
        parseStatus: 'PARSING',
        parseError: null,
        leaseExpiresAt: now + PARSE_LEASE_MS,
        updatedAt: now,
      })
      .where(and(eq(inboxItems.id, itemId), eq(inboxItems.userId, userId)))
      .run();

    this.scheduleParse(itemId, userId);
    return this.getItem(itemId);
  }

  updateItem(itemId: string, req: InboxUpdateItemRequest): InboxItemDto {
    const userId = getCurrentUserId();
    const row = this.ctx.db
      .select()
      .from(inboxItems)
      .where(and(eq(inboxItems.id, itemId), eq(inboxItems.userId, userId)))
      .get();
    if (!row) {
      throw new MusicInboxError('收件箱条目不存在', 404);
    }

    const now = Date.now();
    const patch: Partial<typeof inboxItems.$inferInsert> = { updatedAt: now };

    if (req.title !== undefined) {
      patch.title = req.title;
    }
    if (req.sourceUrl !== undefined) {
      patch.sourceUrl = req.sourceUrl || null;
      if (req.sourceUrl) {
        patch.rawInput = req.sourceUrl;
      }
    }
    if (req.lastViewedIndex !== undefined) {
      patch.lastViewedIndex = req.lastViewedIndex;
    }

    // Manual fill for NEEDS_INFO or editing single track metadata
    if (req.manualTrack) {
      const manualTrackData: ParsedTransferTrack = {
        index: 0,
        title: req.manualTrack.title.trim(),
        artists: req.manualTrack.artists.map((a) => a.trim()).filter(Boolean),
        ...(req.manualTrack.album?.trim() ? { album: req.manualTrack.album.trim() } : {}),
        ...(req.manualTrack.sourceUrl?.trim() || row.sourceUrl
          ? { externalUrl: req.manualTrack.sourceUrl?.trim() || row.sourceUrl || undefined }
          : {}),
      };
      this.ctx.db
        .delete(inboxTracks)
        .where(and(eq(inboxTracks.itemId, itemId), eq(inboxTracks.userId, userId)))
        .run();
      this.ctx.db
        .insert(inboxTracks)
        .values({
          id: crypto.randomUUID(),
          itemId,
          userId,
          sourceIndex: 0,
          trackJson: JSON.stringify(manualTrackData),
          selected: false,
          status: 'PENDING',
          lastError: null,
          committedAccountId: null,
          committedPlaylistId: null,
          committedPlaylistName: null,
          committedTrackId: null,
          committedAt: null,
          updatedAt: now,
        })
        .run();

      patch.sourceType = 'single';
      patch.title = req.title?.trim() || manualTrackData.title;
      patch.sourceUrl = req.manualTrack.sourceUrl?.trim() || row.sourceUrl;
      patch.parseStatus = 'READY';
      patch.parseError = null;
      patch.leaseExpiresAt = null;
    }

    this.ctx.db
      .update(inboxItems)
      .set(patch)
      .where(and(eq(inboxItems.id, itemId), eq(inboxItems.userId, userId)))
      .run();

    if (req.action === 'archive') {
      this.ctx.db
        .update(inboxTracks)
        .set({ status: 'ARCHIVED', selected: false, updatedAt: now })
        .where(
          and(
            eq(inboxTracks.itemId, itemId),
            eq(inboxTracks.userId, userId),
            inArray(inboxTracks.status, ['PENDING', 'VERIFYING']),
          ),
        )
        .run();
    } else if (req.action === 'restore') {
      this.ctx.db
        .update(inboxTracks)
        .set({ status: 'PENDING', lastError: null, updatedAt: now })
        .where(
          and(
            eq(inboxTracks.itemId, itemId),
            eq(inboxTracks.userId, userId),
            inArray(inboxTracks.status, ['ARCHIVED', 'ADDED', 'ALREADY_EXISTS']),
          ),
        )
        .run();
    }

    return this.getItem(itemId);
  }

  deleteItem(itemId: string): { deleted: boolean } {
    const userId = getCurrentUserId();
    const row = this.ctx.db
      .select()
      .from(inboxItems)
      .where(and(eq(inboxItems.id, itemId), eq(inboxItems.userId, userId)))
      .get();
    if (!row) {
      throw new MusicInboxError('收件箱条目不存在', 404);
    }

    const committing = this.ctx.db
      .select({ id: inboxTracks.id })
      .from(inboxTracks)
      .where(
        and(
          eq(inboxTracks.itemId, itemId),
          eq(inboxTracks.userId, userId),
          eq(inboxTracks.status, 'COMMITTING'),
        ),
      )
      .get();
    if (committing) {
      throw new MusicInboxError('当前有曲目正在写入目标歌单，请稍候完成后再删除', 409);
    }

    this.deletedItemIds.add(itemId);
    this.ctx.db
      .delete(inboxItems)
      .where(and(eq(inboxItems.id, itemId), eq(inboxItems.userId, userId)))
      .run();

    // Clean up deleted marker after lease window
    setTimeout(() => this.deletedItemIds.delete(itemId), PARSE_LEASE_MS).unref?.();
    return { deleted: true };
  }

  clearProcessed(): { deletedItems: number } {
    const userId = getCurrentUserId();
    const summaries = this.summarizeUserItems(userId);
    const toDelete = summaries
      .filter(
        (row) =>
          this.classifyItemBucket({
            parseStatus: row.parse_status,
            totalTracks: row.total_tracks,
            pendingTracks: row.pending_tracks,
          }) === 'processed',
      )
      .map((row) => row.id);
    if (toDelete.length === 0) return { deletedItems: 0 };

    for (const id of toDelete) {
      if (this.inFlightParses.has(id)) {
        this.deletedItemIds.add(id);
        setTimeout(() => this.deletedItemIds.delete(id), PARSE_LEASE_MS).unref?.();
      }
    }
    this.ctx.db
      .delete(inboxItems)
      .where(and(eq(inboxItems.userId, userId), inArray(inboxItems.id, toDelete)))
      .run();
    return { deletedItems: toDelete.length };
  }

  patchTracks(req: InboxPatchTracksRequest): { updatedCount: number; counts: InboxSummaryCountsDto } {
    const userId = getCurrentUserId();
    const now = Date.now();
    const uniqueIds = [...new Set(req.trackIds)];

    const ownedRows = this.ctx.db
      .select()
      .from(inboxTracks)
      .where(and(eq(inboxTracks.userId, userId), inArray(inboxTracks.id, uniqueIds)))
      .all();
    if (ownedRows.length === 0) {
      return { updatedCount: 0, counts: this.getCounts(userId) };
    }

    const patch: Partial<typeof inboxTracks.$inferInsert> = { updatedAt: now };
    if (req.selected !== undefined) {
      patch.selected = req.selected;
    }
    if (req.action === 'archive') {
      patch.status = 'ARCHIVED';
      patch.selected = false;
    } else if (req.action === 'restore') {
      patch.status = 'PENDING';
      patch.lastError = null;
    }

    const ownedIds = ownedRows.filter((r) => r.status !== 'COMMITTING').map((r) => r.id);
    if (ownedIds.length > 0) {
      this.ctx.db
        .update(inboxTracks)
        .set(patch)
        .where(and(eq(inboxTracks.userId, userId), inArray(inboxTracks.id, ownedIds)))
        .run();
    }

    return {
      updatedCount: ownedIds.length,
      counts: this.getCounts(userId),
    };
  }

  async matchTracks(req: InboxMatchRequest): Promise<InboxMatchResultDto> {
    const userId = getCurrentUserId();
    const acc = this.ctx.db
      .select()
      .from(platformAccounts)
      .where(and(eq(platformAccounts.id, req.targetAccountId), eq(platformAccounts.userId, userId)))
      .get();
    if (!acc) {
      throw new MusicInboxError('目标平台账号不存在或无权访问', 404);
    }

    const uniqueTrackIds = [...new Set(req.trackIds)];
    const rows = this.ctx.db
      .select()
      .from(inboxTracks)
      .where(and(eq(inboxTracks.userId, userId), inArray(inboxTracks.id, uniqueTrackIds)))
      .all();

    if (rows.length === 0) {
      throw new MusicInboxError('未找到可匹配的收件箱曲目', 400);
    }

    // Preserve caller order and map temporary batch index -> stable inboxTrackId
    const rowById = new Map(rows.map((r) => [r.id, r]));
    const orderedRows = uniqueTrackIds
      .map((id) => rowById.get(id))
      .filter((r): r is typeof inboxTracks.$inferSelect => Boolean(r));

    const batchTracks: ParsedTransferTrack[] = orderedRows.map((row, batchIdx) => {
      let parsed: ParsedTransferTrack;
      try {
        parsed = JSON.parse(row.trackJson) as ParsedTransferTrack;
      } catch {
        parsed = { index: batchIdx, title: 'Unknown', artists: ['Unknown Artist'] };
      }
      return { ...parsed, index: batchIdx };
    });

    const transferRes = await this.transferService.matchTransferTracks({
      tracks: batchTracks,
      targetAccountId: req.targetAccountId,
      targetPlaylistId: req.targetPlaylistId,
      versionPolicy: req.versionPolicy ?? 'PREFER_STUDIO',
      videoOptions: req.videoOptions ?? undefined,
    });

    const items: InboxMatchItemDto[] = transferRes.items.map((item) => {
      const originRow = orderedRows[item.input.index];
      return {
        ...item,
        inboxTrackId: originRow?.id ?? '',
        inboxItemId: originRow?.itemId ?? '',
      };
    });

    return {
      ...transferRes,
      items,
    };
  }

  async commitTracks(req: InboxCommitRequest): Promise<InboxCommitResultDto> {
    const userId = getCurrentUserId();
    const now = Date.now();

    // Idempotency guard for accidental double-click submissions
    if (req.requestId) {
      const cacheKey = `${userId}:${req.requestId}`;
      const cached = this.commitCache.get(cacheKey);
      if (cached && cached.expiresAt > now) {
        return cached.result;
      }
    }

    const accRow = this.ctx.db
      .select()
      .from(platformAccounts)
      .where(and(eq(platformAccounts.id, req.targetAccountId), eq(platformAccounts.userId, userId)))
      .get();
    if (!accRow) {
      throw new MusicInboxError('目标平台账号不存在或无权访问', 404);
    }

    const targetAccount = this.syncService.loadAccountContext(req.targetAccountId);
    if (isPublicOnlyAccount(targetAccount.platform, targetAccount.authMode)) {
      throw new MusicInboxError('当前目标账号为公开只读模式，无法写入歌单', 400);
    }

    const adapter = this.adapters.get(targetAccount.platform);
    let targetPlaylistId = req.targetPlaylistId?.trim() || '';
    const createPlaylistName = req.createPlaylistName?.trim() || '';
    if (!targetPlaylistId && !createPlaylistName) {
      throw new MusicInboxError('请选择目标歌单或输入新建歌单名称', 400);
    }

    // Validate ownership of every requested inboxTrackId
    const requestedInboxIds = [...new Set(req.items.map((i) => i.inboxTrackId))];
    const ownedRows = this.ctx.db
      .select()
      .from(inboxTracks)
      .where(and(eq(inboxTracks.userId, userId), inArray(inboxTracks.id, requestedInboxIds)))
      .all();
    if (ownedRows.length === 0) {
      throw new MusicInboxError('未找到可写入的收件箱曲目', 400);
    }
    const ownedSet = new Set(ownedRows.map((r) => r.id));
    const validPairs = req.items.filter((pair) => ownedSet.has(pair.inboxTrackId));
    const uniqueTargetTrackIds = [...new Set(validPairs.map((p) => p.targetTrackId))];

    let targetPlaylistName = targetPlaylistId;
    let createdPlaylist = false;
    let initialInsertedCount = 0;

    // 1. Create playlist if requested, OR strictly read existing target playlist tracks
    let existingIds = new Set<string>();
    if (!targetPlaylistId && createPlaylistName) {
      if (!adapter.createPlaylist) {
        throw new MusicInboxError('当前平台暂不支持自动新建歌单，请先选择已有歌单', 400);
      }
      const initialBatch = uniqueTargetTrackIds.slice(0, 50);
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
      // Strict pre-read: stop if target playlist cannot be read (prevents blind duplicate writes)
      try {
        const existingTracks = await adapter.getPlaylistTracks(targetAccount, targetPlaylistId);
        existingIds = new Set(existingTracks.map((t) => t.trackId));
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        throw new MusicInboxError(`读取目标歌单失败，已停止写入以避免重复: ${msg}`, 502);
      }
      // Best-effort resolve display name
      try {
        const pls = await adapter.listUserPlaylists(targetAccount);
        const matchedPl = pls.find((p) => p.id === targetPlaylistId);
        if (matchedPl?.name) targetPlaylistName = matchedPl.name;
      } catch {
        // non-fatal
      }
    }

    const toAddIds = uniqueTargetTrackIds.filter((id) => !existingIds.has(id));
    const remainingToAdd =
      createdPlaylist && initialInsertedCount > 0 ? toAddIds.slice(initialInsertedCount) : toAddIds;

    // Mark rows COMMITTING before remote write
    const commitRowIds = validPairs.map((p) => p.inboxTrackId);
    this.ctx.db
      .update(inboxTracks)
      .set({ status: 'COMMITTING', lastError: null, updatedAt: Date.now() })
      .where(and(eq(inboxTracks.userId, userId), inArray(inboxTracks.id, commitRowIds)))
      .run();

    let verifyingIds = new Set<string>();
    let confirmedAddedIds = new Set<string>(toAddIds);

    if (remainingToAdd.length > 0) {
      try {
        await adapter.addTracks(targetAccount, targetPlaylistId, remainingToAdd);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        // Tiered verification: only on uncertain timeout/5xx/network failure do we read back target playlist
        const isUncertainFailure =
          /timeout|timed out|abort|50[0-4]|ECONNRESET|ETIMEDOUT|fetch failed/i.test(msg);
        if (isUncertainFailure) {
          try {
            const verifyTracks = await adapter.getPlaylistTracks(targetAccount, targetPlaylistId);
            const verifiedSet = new Set(verifyTracks.map((t) => t.trackId));
            confirmedAddedIds = new Set(toAddIds.filter((id) => verifiedSet.has(id)));
            verifyingIds = new Set(toAddIds.filter((id) => !verifiedSet.has(id)));
          } catch {
            confirmedAddedIds = new Set();
            verifyingIds = new Set(toAddIds);
          }

          if (verifyingIds.size > 0) {
            const ts = Date.now();
            this.ctx.sqlite.transaction(() => {
              for (const pair of validPairs) {
                if (verifyingIds.has(pair.targetTrackId)) {
                  this.ctx.db
                    .update(inboxTracks)
                    .set({
                      status: 'VERIFYING',
                      lastError: `写入响应超时，正在等待核对: ${msg}`,
                      committedAccountId: targetAccount.id,
                      committedPlaylistId: targetPlaylistId,
                      committedPlaylistName: targetPlaylistName,
                      committedTrackId: pair.targetTrackId,
                      updatedAt: ts,
                    })
                    .where(and(eq(inboxTracks.id, pair.inboxTrackId), eq(inboxTracks.userId, userId)))
                    .run();
                }
              }
            })();
          }
        } else {
          // Definitive failure (400/401/403/404): restore rows to PENDING with selection & clear error
          const ts = Date.now();
          this.ctx.db
            .update(inboxTracks)
            .set({ status: 'PENDING', lastError: msg, updatedAt: ts })
            .where(and(eq(inboxTracks.userId, userId), inArray(inboxTracks.id, commitRowIds)))
            .run();
          throw new MusicInboxError(`写入目标歌单失败: ${msg}`, 502);
        }
      }
    }

    // Persist final statuses per stable inboxTrackId
    const doneTs = Date.now();
    let addedTrackRows = 0;
    let existingTrackRows = 0;
    const updatedTrackIds: string[] = [];

    this.ctx.sqlite.transaction(() => {
      for (const pair of validPairs) {
        if (verifyingIds.has(pair.targetTrackId)) {
          updatedTrackIds.push(pair.inboxTrackId);
          continue;
        }

        const wasAlreadyThere = existingIds.has(pair.targetTrackId);
        const wasAdded = confirmedAddedIds.has(pair.targetTrackId);
        if (!wasAlreadyThere && !wasAdded) continue;

        const finalStatus: InboxTrackStatus = req.keepInInbox
          ? 'PENDING'
          : wasAlreadyThere
            ? 'ALREADY_EXISTS'
            : 'ADDED';

        this.ctx.db
          .update(inboxTracks)
          .set({
            status: finalStatus,
            selected: req.keepInInbox ? true : false,
            lastError: null,
            committedAccountId: targetAccount.id,
            committedPlaylistId: targetPlaylistId,
            committedPlaylistName: targetPlaylistName,
            committedTrackId: pair.targetTrackId,
            committedAt: doneTs,
            updatedAt: doneTs,
          })
          .where(and(eq(inboxTracks.id, pair.inboxTrackId), eq(inboxTracks.userId, userId)))
          .run();

        updatedTrackIds.push(pair.inboxTrackId);
        if (wasAlreadyThere) existingTrackRows++;
        else addedTrackRows++;
      }
    })();

    const verifyingCount = verifyingIds.size;
    let message: string;
    if (verifyingCount > 0) {
      message = `已确认写入 ${addedTrackRows} 首，另有 ${verifyingCount} 首写入超时待核对，请稍后确认`;
    } else if (createdPlaylist) {
      message = `已新建歌单「${targetPlaylistName}」并写入 ${addedTrackRows} 首曲目`;
    } else if (addedTrackRows === 0 && existingTrackRows > 0) {
      message = `所选 ${existingTrackRows} 首曲目已存在于「${targetPlaylistName}」，已自动归档处理`;
    } else if (existingTrackRows > 0) {
      message = `已写入 ${addedTrackRows} 首到「${targetPlaylistName}」，跳过 ${existingTrackRows} 首已存在曲目`;
    } else {
      message = `已成功写入 ${addedTrackRows} 首到「${targetPlaylistName}」`;
    }

    const result: InboxCommitResultDto = {
      targetAccountId: targetAccount.id,
      targetPlatform: targetAccount.platform,
      targetPlaylistId,
      targetPlaylistName,
      addedCount: addedTrackRows,
      skippedExistingCount: existingTrackRows,
      verifyingCount,
      createdPlaylist,
      message,
      updatedTrackIds,
    };

    if (req.requestId) {
      this.commitCache.set(`${userId}:${req.requestId}`, {
        result,
        expiresAt: doneTs + COMMIT_IDEMPOTENCY_TTL_MS,
      });
    }

    return result;
  }
}
