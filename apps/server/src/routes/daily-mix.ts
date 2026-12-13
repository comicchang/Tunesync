import type { FastifyInstance } from 'fastify';
import {
  DailyMixCommitRequestSchema,
  DailyMixMatchRequestSchema,
  DailyMixRefreshRequestSchema,
  UpdateDailyMixConfigSchema,
} from '@tunesync/shared';
import { DailyMixError, type DailyMixService } from '../core/daily-mix.js';
import { PlaylistTransferError } from '../core/playlist-transfer.js';
import type { SyncScheduler } from '../core/scheduler.js';

function handleDailyMixError(
  err: unknown,
  reply: { code: (n: number) => { send: (body: unknown) => unknown } },
) {
  if (err instanceof DailyMixError || err instanceof PlaylistTransferError) {
    return reply.code(err.statusCode).send({ error: err.message });
  }
  const msg = err instanceof Error ? err.message : String(err);
  return reply.code(500).send({ error: msg });
}

export function registerDailyMixRoutes(
  app: FastifyInstance,
  dailyMixService: DailyMixService,
  scheduler: SyncScheduler,
): void {
  app.get('/api/daily-mix/config', async (_req, reply) => {
    try {
      const cfg = dailyMixService.getConfig();
      return {
        ...cfg,
        nextRunAt: scheduler.getDailyMixNextRunAt() ?? null,
      };
    } catch (err) {
      return handleDailyMixError(err, reply);
    }
  });

  app.put('/api/daily-mix/config', async (req, reply) => {
    const parsed = UpdateDailyMixConfigSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return reply.code(400).send({
        error: parsed.error.issues[0]?.message ?? '日推聚合配置参数无效',
      });
    }
    try {
      const updated = dailyMixService.updateConfig(parsed.data);
      scheduler.rescheduleDailyMix();
      return {
        ...updated,
        nextRunAt: scheduler.getDailyMixNextRunAt() ?? null,
      };
    } catch (err) {
      return handleDailyMixError(err, reply);
    }
  });

  app.get('/api/daily-mix', async (req, reply) => {
    try {
      const q = (req.query ?? {}) as { date?: string };
      return dailyMixService.getDailyMixView(q.date);
    } catch (err) {
      return handleDailyMixError(err, reply);
    }
  });

  app.post('/api/daily-mix/refresh', async (req, reply) => {
    const parsed = DailyMixRefreshRequestSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return reply.code(400).send({
        error: parsed.error.issues[0]?.message ?? '刷新日推参数无效',
      });
    }
    try {
      return await dailyMixService.refreshToday(parsed.data);
    } catch (err) {
      return handleDailyMixError(err, reply);
    }
  });

  app.post('/api/daily-mix/match', async (req, reply) => {
    const parsed = DailyMixMatchRequestSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return reply.code(400).send({
        error: parsed.error.issues[0]?.message ?? '日推匹配参数无效',
      });
    }
    try {
      return await dailyMixService.matchSelectedGroups(parsed.data);
    } catch (err) {
      return handleDailyMixError(err, reply);
    }
  });

  app.post('/api/daily-mix/commit', async (req, reply) => {
    const parsed = DailyMixCommitRequestSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return reply.code(400).send({
        error: parsed.error.issues[0]?.message ?? '日推写入参数无效',
      });
    }
    try {
      return await dailyMixService.commitTracks(parsed.data);
    } catch (err) {
      return handleDailyMixError(err, reply);
    }
  });
}
