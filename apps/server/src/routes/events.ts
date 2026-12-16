import type { FastifyInstance } from 'fastify';
import type { AuthManager } from '../core/auth.js';
import { syncEventBus } from '../core/events.js';
import { getCurrentUserId } from '../core/user-context.js';

const MAX_SSE_CONNECTIONS_PER_USER = 16;

export function registerEventRoutes(app: FastifyInstance, authManager?: AuthManager): void {
  const activeClosers = new Set<() => void>();
  const connectionsByUser = new Map<string, Set<() => void>>();

  app.addHook('onClose', (_instance, done) => {
    for (const close of Array.from(activeClosers)) {
      close();
    }
    activeClosers.clear();
    connectionsByUser.clear();
    done();
  });

  app.get('/api/sse', async (req, reply) => {
    const currentUserId = getCurrentUserId();
    const cookieHeader = req.headers.cookie;

    const userSet = connectionsByUser.get(currentUserId) ?? new Set<() => void>();
    if (userSet.size >= MAX_SSE_CONNECTIONS_PER_USER) {
      const oldest = userSet.values().next().value;
      oldest?.();
    }

    reply.hijack();
    reply.raw.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });

    let closed = false;
    let unsubscribe = () => {};
    let timer: ReturnType<typeof setInterval> | null = null;

    const cleanup = () => {
      if (closed) return;
      closed = true;
      if (timer) {
        clearInterval(timer);
        timer = null;
      }
      unsubscribe();
      activeClosers.delete(cleanup);
      const set = connectionsByUser.get(currentUserId);
      if (set) {
        set.delete(cleanup);
        if (set.size === 0) connectionsByUser.delete(currentUserId);
      }
      if (!reply.raw.destroyed && !reply.raw.writableEnded) {
        try {
          reply.raw.end();
        } catch {
          // Ignore already-closed socket errors
        }
      }
    };

    const send = (payload: unknown) => {
      if (closed || reply.raw.destroyed || reply.raw.writableEnded) {
        cleanup();
        return;
      }
      try {
        reply.raw.write(`data: ${JSON.stringify(payload)}\n\n`);
      } catch {
        cleanup();
      }
    };

    activeClosers.add(cleanup);
    userSet.add(cleanup);
    connectionsByUser.set(currentUserId, userSet);

    send({ type: 'heartbeat', message: 'connected', timestamp: Date.now() });

    unsubscribe = syncEventBus.subscribe((event) => {
      send(event);
    }, currentUserId);

    timer = setInterval(() => {
      if (authManager && authManager.isAuthEnabled()) {
        const stillValid = authManager.resolveRequestUser(cookieHeader);
        if (!stillValid || stillValid.id !== currentUserId) {
          cleanup();
          return;
        }
      }
      send({ type: 'heartbeat', timestamp: Date.now() });
    }, 20_000);
    timer.unref?.();

    req.raw.on('close', cleanup);
    reply.raw.on('close', cleanup);
    reply.raw.on('error', cleanup);
  });
}
