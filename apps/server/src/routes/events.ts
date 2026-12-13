import type { FastifyInstance } from 'fastify';
import { syncEventBus } from '../core/events.js';
import { getCurrentUserId } from '../core/user-context.js';

export function registerEventRoutes(app: FastifyInstance): void {
  app.get('/api/sse', async (req, reply) => {
    const currentUserId = getCurrentUserId();
    reply.raw.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });

    const send = (payload: unknown) => {
      reply.raw.write(`data: ${JSON.stringify(payload)}\n\n`);
    };

    send({ type: 'heartbeat', message: 'connected', timestamp: Date.now() });

    const unsubscribe = syncEventBus.subscribe((event) => {
      send(event);
    }, currentUserId);

    const timer = setInterval(() => {
      send({ type: 'heartbeat', timestamp: Date.now() });
    }, 20_000);

    req.raw.on('close', () => {
      clearInterval(timer);
      unsubscribe();
    });

    return reply;
  });
}
