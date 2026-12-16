import crypto from 'node:crypto';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { getCurrentUser, getCurrentUserId, runWithUserContext } from './user-context.js';

export type AsyncJobStatus = 'RUNNING' | 'COMPLETED' | 'FAILED';

export interface AsyncJobRecord<T = unknown> {
  jobId: string;
  userId?: string;
  label: string;
  status: AsyncJobStatus;
  startedAt: number;
  updatedAt: number;
  finishedAt?: number;
  result?: T;
  error?: string;
  errorStatusCode?: number;
}

const JOB_TTL_MS = 15 * 60 * 1000; // 15 minutes
const RUNNING_JOB_MAX_AGE_MS = 2 * 60 * 60 * 1000; // 2 hours
const MAX_STORED_JOBS = 100;

export class AsyncJobManager {
  private readonly jobs = new Map<string, AsyncJobRecord>();
  private readonly pruneTimer: ReturnType<typeof setInterval>;

  constructor() {
    this.pruneTimer = setInterval(() => this.prune(), 5 * 60 * 1000);
    this.pruneTimer.unref?.();
  }

  private prune(now = Date.now()): void {
    for (const [id, job] of this.jobs.entries()) {
      if (job.status !== 'RUNNING' && job.finishedAt && now - job.finishedAt > JOB_TTL_MS) {
        this.jobs.delete(id);
      } else if (job.status === 'RUNNING' && now - job.startedAt > RUNNING_JOB_MAX_AGE_MS) {
        this.jobs.delete(id);
      }
    }
    if (this.jobs.size > MAX_STORED_JOBS) {
      const completed = Array.from(this.jobs.values())
        .filter((j) => j.status !== 'RUNNING')
        .sort((a, b) => (a.finishedAt ?? a.startedAt) - (b.finishedAt ?? b.startedAt));
      const excess = this.jobs.size - MAX_STORED_JOBS;
      for (let i = 0; i < excess && i < completed.length; i += 1) {
        this.jobs.delete(completed[i]!.jobId);
      }
    }
  }

  start<T>(
    label: string,
    fn: () => Promise<T>,
    resolveErrorStatusCode?: (err: unknown) => number,
  ): { jobId: string; status: 'RUNNING'; startedAt: number } {
    const now = Date.now();
    this.prune(now);

    const jobId = crypto.randomUUID();
    const currentUser = getCurrentUser();
    const record: AsyncJobRecord<T> = {
      jobId,
      userId: currentUser.id,
      label,
      status: 'RUNNING',
      startedAt: now,
      updatedAt: now,
    };
    this.jobs.set(jobId, record);

    void Promise.resolve()
      .then(() => runWithUserContext(currentUser, () => fn()))
      .then((result) => {
        const doneAt = Date.now();
        record.status = 'COMPLETED';
        record.result = result;
        record.updatedAt = doneAt;
        record.finishedAt = doneAt;
      })
      .catch((err) => {
        const doneAt = Date.now();
        record.status = 'FAILED';
        record.error = err instanceof Error ? err.message : String(err);
        record.errorStatusCode = resolveErrorStatusCode ? resolveErrorStatusCode(err) : 400;
        record.updatedAt = doneAt;
        record.finishedAt = doneAt;
      });

    return { jobId, status: 'RUNNING', startedAt: now };
  }

  get(jobId: string, expectedUserId?: string): AsyncJobRecord | null {
    this.prune();
    const job = this.jobs.get(jobId) ?? null;
    if (!job) return null;
    if (expectedUserId && job.userId && job.userId !== expectedUserId) {
      return null;
    }
    return job;
  }
}

export const defaultAsyncJobManager = new AsyncJobManager();

export function wantsAsyncJob(req: FastifyRequest): boolean {
  const headerVal = req.headers['x-tunesync-async'];
  if (typeof headerVal === 'string') {
    const normalized = headerVal.trim().toLowerCase();
    if (normalized === '1' || normalized === 'true') return true;
  }
  const query = req.query as Record<string, unknown> | undefined;
  if (query && typeof query === 'object') {
    const qVal = query.async;
    if (qVal === '1' || qVal === 'true' || qVal === true) return true;
  }
  return false;
}

/**
 * Executes a potentially long-running route handler synchronously by default
 * (preserving backwards compatibility for tests, CLI, and MCP calls), or
 * returns HTTP 202 with a pollable `{ jobId }` immediately when the client
 * opts in via `X-Tunesync-Async: 1` (or `?async=1`).
 *
 * This guarantees reverse proxies (Nginx / Cloudflare / Caddy / Synology)
 * never hit 504 Gateway Timeout on large playlists or batch syncs.
 */
export async function runMaybeAsync<T>(
  req: FastifyRequest,
  reply: FastifyReply,
  label: string,
  fn: () => Promise<T>,
  options: {
    manager?: AsyncJobManager;
    getErrorStatusCode?: (err: unknown) => number;
    successStatusCode?: number;
  } = {},
): Promise<unknown> {
  const manager = options.manager ?? defaultAsyncJobManager;
  const resolveStatus = options.getErrorStatusCode ?? (() => 400);

  if (wantsAsyncJob(req)) {
    const started = manager.start(label, fn, resolveStatus);
    return reply.code(202).send(started);
  }

  try {
    const result = await fn();
    if (options.successStatusCode && options.successStatusCode !== 200) {
      return reply.code(options.successStatusCode).send(result);
    }
    return result;
  } catch (err) {
    const statusCode = resolveStatus(err);
    return reply.code(statusCode).send({
      error: err instanceof Error ? err.message : String(err),
    });
  }
}
