import { Readable, Transform } from 'node:stream';
import type { ReadableStream as NodeWebReadableStream } from 'node:stream/web';
import type { FastifyInstance } from 'fastify';
import {
  LibraryAddToPlaylistSchema,
  LibraryAuditDismissSchema,
  LibraryAuditQuerySchema,
  LibraryAuditRemoveSchema,
  LibraryAutoTagSchema,
  LibraryBatchOrganizeSchema,
  LibraryGroupQuerySchema,
  LibraryTracksQuerySchema,
  LyricsQuerySchema,
  TrackPreviewQuerySchema,
} from '@tunesync/shared';
import type { DbContext } from '../db/index.js';
import type { AdapterRegistry } from '../adapters/index.js';
import type { SyncService } from '../core/sync-engine.js';
import { fetchWithSafeRedirects } from '../core/ssrf-guard.js';
import type { DailyDiscoveryService } from '../core/daily-discovery.js';
import {
  ALLOWED_PREVIEW_STREAM_HOST_SUFFIXES,
  addLibraryTracksToPlaylist,
  autoTagLibraryTracks,
  getLibraryFilters,
  isAllowedPreviewStreamUrl,
  organizeLibraryTracks,
  queryLibraryAlbums,
  queryLibraryArtists,
  queryLibraryTracks,
  resolveTrackPreview,
} from '../core/library.js';
import {
  dismissLibraryAuditGroups,
  removeLibraryAuditItems,
  restoreLibraryAuditDismissed,
  runLibraryAudit,
} from '../core/library-audit.js';
import { fetchTrackLyrics } from '../core/lyrics.js';
import { runMaybeAsync } from '../core/async-jobs.js';

function cleanQuery(raw: unknown): Record<string, unknown> {
  if (!raw || typeof raw !== 'object') return {};
  const cleaned: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (value === undefined || value === null) continue;
    if (typeof value === 'string' && value.trim() === '') continue;
    cleaned[key] = value;
  }
  return cleaned;
}

export function registerLibraryRoutes(
  app: FastifyInstance,
  ctx: DbContext,
  adapters: AdapterRegistry,
  syncService: SyncService,
  dailyDiscoveryService?: DailyDiscoveryService,
): void {
  app.get('/api/library/tracks', async (req, reply) => {
    const parsed = LibraryTracksQuerySchema.safeParse(cleanQuery(req.query));
    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0]?.message;
      return reply.code(400).send({
        error: firstIssue || '曲库查询参数无效',
        details: parsed.error.flatten(),
      });
    }
    return queryLibraryTracks(ctx, parsed.data);
  });

  app.get('/api/library/filters', async () => {
    return getLibraryFilters(ctx);
  });

  app.get('/api/library/artists', async (req, reply) => {
    const parsed = LibraryGroupQuerySchema.safeParse(cleanQuery(req.query));
    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0]?.message;
      return reply.code(400).send({
        error: firstIssue || '歌手视图查询参数无效',
        details: parsed.error.flatten(),
      });
    }
    const result = queryLibraryArtists(ctx, parsed.data);
    if (dailyDiscoveryService && result.items.length > 0) {
      const avatars = await dailyDiscoveryService.resolveArtistAvatarUrls(
        result.items.map((it) => it.artist),
      );
      for (const item of result.items) {
        const avatarUrl = avatars.get(item.artist);
        if (avatarUrl) item.avatarUrl = avatarUrl;
      }
    }
    return result;
  });

  app.get('/api/library/albums', async (req, reply) => {
    const parsed = LibraryGroupQuerySchema.safeParse(cleanQuery(req.query));
    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0]?.message;
      return reply.code(400).send({
        error: firstIssue || '专辑视图查询参数无效',
        details: parsed.error.flatten(),
      });
    }
    return queryLibraryAlbums(ctx, parsed.data);
  });

  app.post('/api/library/tracks/organize', async (req, reply) => {
    const parsed = LibraryBatchOrganizeSchema.safeParse(req.body);
    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0]?.message;
      return reply.code(400).send({
        error: firstIssue || '曲库整理参数无效',
        details: parsed.error.flatten(),
      });
    }
    return organizeLibraryTracks(ctx, parsed.data);
  });

  app.post('/api/library/tracks/auto-tag', async (req, reply) => {
    const parsed = LibraryAutoTagSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0]?.message;
      return reply.code(400).send({
        error: firstIssue || '自动分类打标参数无效',
        details: parsed.error.flatten(),
      });
    }
    return runMaybeAsync(req, reply, 'library-auto-tag', () =>
      autoTagLibraryTracks(ctx, syncService, parsed.data),
    );
  });

  app.post('/api/library/tracks/add-to-playlist', async (req, reply) => {
    const parsed = LibraryAddToPlaylistSchema.safeParse(req.body);
    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0]?.message;
      return reply.code(400).send({
        error: firstIssue || '加入歌单参数无效',
        details: parsed.error.flatten(),
      });
    }
    return runMaybeAsync(req, reply, 'library-add-to-playlist', () =>
      addLibraryTracksToPlaylist(ctx, adapters, syncService, parsed.data),
    );
  });

  app.get('/api/library/audit', async (req, reply) => {
    const parsed = LibraryAuditQuerySchema.safeParse(cleanQuery(req.query));
    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0]?.message;
      return reply.code(400).send({
        error: firstIssue || '曲库体检参数无效',
        details: parsed.error.flatten(),
      });
    }
    return runMaybeAsync(req, reply, 'library-audit', () =>
      runLibraryAudit(ctx, adapters, syncService, parsed.data),
    );
  });

  app.post('/api/library/audit/remove', async (req, reply) => {
    const parsed = LibraryAuditRemoveSchema.safeParse(req.body);
    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0]?.message;
      return reply.code(400).send({
        error: firstIssue || '清理曲目参数无效',
        details: parsed.error.flatten(),
      });
    }
    try {
      return await removeLibraryAuditItems(ctx, adapters, syncService, parsed.data);
    } catch (err) {
      return reply.code(400).send({
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });

  app.post('/api/library/audit/dismiss', async (req, reply) => {
    const parsed = LibraryAuditDismissSchema.safeParse(req.body);
    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0]?.message;
      return reply.code(400).send({
        error: firstIssue || '忽略体检项参数无效',
        details: parsed.error.flatten(),
      });
    }
    return dismissLibraryAuditGroups(ctx, syncService, parsed.data);
  });

  app.delete('/api/library/audit/dismiss', async (req) => {
    const query = req.query as { groupId?: string };
    const groupId = typeof query?.groupId === 'string' && query.groupId.trim() ? query.groupId.trim() : undefined;
    return restoreLibraryAuditDismissed(ctx, groupId);
  });

  app.get('/api/library/lyrics', async (req, reply) => {
    const parsed = LyricsQuerySchema.safeParse(cleanQuery(req.query));
    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0]?.message;
      return reply.code(400).send({
        error: firstIssue || '歌词查询参数无效',
        details: parsed.error.flatten(),
      });
    }
    return fetchTrackLyrics(ctx, parsed.data);
  });

  app.get('/api/library/preview', async (req, reply) => {
    const parsed = TrackPreviewQuerySchema.safeParse(cleanQuery(req.query));
    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0]?.message;
      return reply.code(400).send({
        error: firstIssue || '试听音频查询参数无效',
        details: parsed.error.flatten(),
      });
    }
    return resolveTrackPreview(ctx, parsed.data);
  });

  app.get('/api/library/preview/stream', async (req, reply) => {
    const queryObj = req.query as Record<string, unknown> | undefined;
    const rawUrl = typeof queryObj?.url === 'string' ? queryObj.url.trim() : '';
    if (!rawUrl || !isAllowedPreviewStreamUrl(rawUrl)) {
      return reply.code(400).send({ error: 'Unsupported preview audio URL' });
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12_000);
    let handedOffToStream = false;
    try {
      const headers: Record<string, string> = {
        Accept: 'audio/*,*/*;q=0.8',
        'User-Agent': 'Tunesync/1.0 (+https://github.com/listill/Tunesync)',
      };
      const rangeHeader = req.headers.range;
      if (typeof rangeHeader === 'string' && rangeHeader.trim()) {
        headers.Range = rangeHeader.trim();
      }

      const isVitestLoopback = Boolean(
        process.env.VITEST && /^https?:\/\/(127\.0\.0\.1|localhost)(:|\/|$)/i.test(rawUrl),
      );
      const { response: upstream } = await fetchWithSafeRedirects(
        rawUrl,
        {
          method: 'GET',
          headers,
          signal: controller.signal,
        },
        isVitestLoopback
          ? { allowHttp: true, allowPrivateLan: true, resolveDns: false, maxRedirects: 3 }
          : {
              allowHttp: false,
              allowPrivateLan: false,
              allowedHostSuffixes: ALLOWED_PREVIEW_STREAM_HOST_SUFFIXES,
              maxRedirects: 3,
            },
      );

      if (!upstream.ok && upstream.status !== 206) {
        await upstream.body?.cancel().catch(() => {});
        return reply.code(502).send({ error: `Upstream preview HTTP ${upstream.status}` });
      }

      const contentType = upstream.headers.get('content-type') || 'audio/mpeg';
      if (!/^(audio\/|application\/octet-stream|video\/mp4)/i.test(contentType)) {
        await upstream.body?.cancel().catch(() => {});
        return reply.code(502).send({ error: 'Upstream preview did not return audio' });
      }

      const MAX_PREVIEW_BYTES = 6 * 1024 * 1024;
      const declaredLength = Number(upstream.headers.get('content-length') ?? '');
      if (Number.isFinite(declaredLength) && declaredLength > MAX_PREVIEW_BYTES) {
        await upstream.body?.cancel().catch(() => {});
        return reply.code(413).send({ error: 'Preview audio too large' });
      }
      if (!upstream.body) {
        return reply.code(502).send({ error: 'Invalid preview audio payload' });
      }

      let streamedBytes = 0;
      const upstreamStream = Readable.fromWeb(
        upstream.body as unknown as NodeWebReadableStream<Uint8Array>,
      );
      const byteLimiter = new Transform({
        transform(chunk: Buffer, _encoding, callback) {
          streamedBytes += chunk.byteLength;
          if (streamedBytes > MAX_PREVIEW_BYTES) {
            controller.abort();
            callback(new Error('PAYLOAD_TOO_LARGE'));
            return;
          }
          callback(null, chunk);
        },
      });

      const cleanupTimer = () => {
        clearTimeout(timer);
      };
      byteLimiter.once('close', cleanupTimer);
      byteLimiter.once('end', cleanupTimer);
      byteLimiter.once('error', cleanupTimer);
      upstreamStream.on('error', (err) => {
        cleanupTimer();
        byteLimiter.destroy(err);
      });
      req.raw.once('close', () => {
        if (!byteLimiter.writableEnded) {
          controller.abort();
          upstreamStream.destroy();
          byteLimiter.destroy();
        }
      });

      upstreamStream.pipe(byteLimiter);

      reply.code(upstream.status === 206 ? 206 : 200);
      reply.header('Content-Type', contentType);
      reply.header('X-Content-Type-Options', 'nosniff');
      if (Number.isFinite(declaredLength) && declaredLength > 0) {
        reply.header('Content-Length', String(declaredLength));
      }
      reply.header('Accept-Ranges', upstream.headers.get('accept-ranges') || 'bytes');
      const contentRange = upstream.headers.get('content-range');
      if (contentRange) {
        reply.header('Content-Range', contentRange);
      }
      reply.header('Cache-Control', 'private, max-age=300');
      handedOffToStream = true;
      return reply.send(byteLimiter);
    } catch (err) {
      if (err instanceof Error && err.message === 'PAYLOAD_TOO_LARGE') {
        return reply.code(413).send({ error: 'Preview audio too large' });
      }
      return reply.code(502).send({ error: 'Failed to fetch upstream preview audio' });
    } finally {
      if (!handedOffToStream) {
        clearTimeout(timer);
      }
    }
  });
}
