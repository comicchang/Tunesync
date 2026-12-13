import type { FastifyInstance } from 'fastify';
import {
  InboxCaptureRequestSchema,
  InboxCommitRequestSchema,
  InboxFilterBucketSchema,
  InboxMatchRequestSchema,
  InboxPatchTracksRequestSchema,
  InboxUpdateItemRequestSchema,
} from '@tunesync/shared';
import { MusicInboxError, type MusicInboxService } from '../core/music-inbox.js';
import { PlaylistTransferError } from '../core/playlist-transfer.js';

function handleInboxError(err: unknown, reply: { code: (n: number) => { send: (body: unknown) => unknown } }) {
  if (err instanceof MusicInboxError || err instanceof PlaylistTransferError) {
    return reply.code(err.statusCode).send({ error: err.message });
  }
  const msg = err instanceof Error ? err.message : String(err);
  return reply.code(500).send({ error: msg });
}

export function registerInboxRoutes(app: FastifyInstance, inboxService: MusicInboxService): void {
  // List inbox items + summary counts
  app.get('/api/inbox', async (req, reply) => {
    try {
      const q = (req.query ?? {}) as Record<string, string | undefined>;
      const bucketParsed = q.bucket ? InboxFilterBucketSchema.safeParse(q.bucket) : null;
      const bucket = bucketParsed?.success ? bucketParsed.data : 'pending';
      const page = q.page ? Number(q.page) : 1;
      const pageSize = q.pageSize ? Number(q.pageSize) : 20;
      return inboxService.listItems({
        bucket,
        q: q.q,
        page: Number.isFinite(page) ? page : 1,
        pageSize: Number.isFinite(pageSize) ? pageSize : 20,
      });
    } catch (err) {
      return handleInboxError(err, reply);
    }
  });

  // Lightweight counts endpoint for sidebar badge
  app.get('/api/inbox/counts', async (_req, reply) => {
    try {
      return inboxService.getCounts();
    } catch (err) {
      return handleInboxError(err, reply);
    }
  });

  // Capture link(s), share copy, plain text tracklist, or structured tracks
  app.post('/api/inbox', async (req, reply) => {
    const parsed = InboxCaptureRequestSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return reply.code(400).send({
        error: parsed.error.issues[0]?.message ?? '收歌请求参数无效',
      });
    }
    try {
      return inboxService.capture(parsed.data);
    } catch (err) {
      return handleInboxError(err, reply);
    }
  });

  // Batch update track selection or archive/restore across cards
  app.patch('/api/inbox/tracks', async (req, reply) => {
    const parsed = InboxPatchTracksRequestSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return reply.code(400).send({
        error: parsed.error.issues[0]?.message ?? '曲目更新参数无效',
      });
    }
    try {
      return inboxService.patchTracks(parsed.data);
    } catch (err) {
      return handleInboxError(err, reply);
    }
  });

  // Clear all processed inbox items
  app.delete('/api/inbox/processed', async (_req, reply) => {
    try {
      return inboxService.clearProcessed();
    } catch (err) {
      return handleInboxError(err, reply);
    }
  });

  // Match selected inbox tracks against target account & playlist
  app.post('/api/inbox/match', async (req, reply) => {
    const parsed = InboxMatchRequestSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return reply.code(400).send({
        error: parsed.error.issues[0]?.message ?? '匹配请求参数无效',
      });
    }
    try {
      return await inboxService.matchTracks(parsed.data);
    } catch (err) {
      return handleInboxError(err, reply);
    }
  });

  // Commit matched inbox tracks into target playlist
  app.post('/api/inbox/commit', async (req, reply) => {
    const parsed = InboxCommitRequestSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return reply.code(400).send({
        error: parsed.error.issues[0]?.message ?? '写入请求参数无效',
      });
    }
    try {
      return await inboxService.commitTracks(parsed.data);
    } catch (err) {
      return handleInboxError(err, reply);
    }
  });

  // Get single inbox item
  app.get('/api/inbox/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    try {
      return inboxService.getItem(id);
    } catch (err) {
      return handleInboxError(err, reply);
    }
  });

  // Update item (title, manual track info, lastViewedIndex, archive/restore)
  app.patch('/api/inbox/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    const parsed = InboxUpdateItemRequestSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return reply.code(400).send({
        error: parsed.error.issues[0]?.message ?? '更新收件箱条目参数无效',
      });
    }
    try {
      return inboxService.updateItem(id, parsed.data);
    } catch (err) {
      return handleInboxError(err, reply);
    }
  });

  // Retry failed / needs_info parse
  app.post('/api/inbox/:id/retry', async (req, reply) => {
    const { id } = req.params as { id: string };
    try {
      return inboxService.retryItem(id);
    } catch (err) {
      return handleInboxError(err, reply);
    }
  });

  // Delete inbox item (never touches remote playlists)
  app.delete('/api/inbox/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    try {
      return inboxService.deleteItem(id);
    } catch (err) {
      return handleInboxError(err, reply);
    }
  });
}
