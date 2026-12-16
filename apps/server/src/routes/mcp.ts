import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { UpdateMcpSettingsSchema } from '@tunesync/shared';
import { createTunesyncMcpServer } from '../core/mcp-server.js';
import { BoundedMap } from '../core/bounded-map.js';
import type { McpSettingsManager } from '../core/mcp-settings.js';
import { getSystemVersionStatus } from '../core/version.js';

function toWebHeaders(rawHeaders: FastifyRequest['headers']): Headers {
  const headers = new Headers();
  for (const [key, value] of Object.entries(rawHeaders)) {
    if (value === undefined) continue;
    if (Array.isArray(value)) {
      for (const v of value) headers.append(key, v);
    } else {
      headers.set(key, String(value));
    }
  }
  return headers;
}

export function registerMcpAndSystemRoutes(
  app: FastifyInstance,
  mcpSettings: McpSettingsManager,
  internalSecret: string,
): void {
  // Public version & update status endpoint (also used on Login Screen & Sidebar)
  app.get('/api/system/version', async (req) => {
    const query = req.query as { force?: string } | undefined;
    const force = query?.force === '1' || query?.force === 'true';
    return getSystemVersionStatus({ force });
  });

  // MCP Settings management (protected by global /api/* auth gate)
  app.get('/api/settings/mcp', async () => {
    return mcpSettings.getDto();
  });

  app.put('/api/settings/mcp', async (req, reply) => {
    const parsed = UpdateMcpSettingsSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return reply.code(400).send({
        error: parsed.error.issues[0]?.message || 'Invalid MCP settings',
        details: parsed.error.flatten(),
      });
    }
    try {
      return mcpSettings.update(parsed.data);
    } catch (err) {
      return reply.code(400).send({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/settings/mcp/rotate-token', async (_req, reply) => {
    try {
      return mcpSettings.rotateToken();
    } catch (err) {
      return reply.code(400).send({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  // Streamable HTTP MCP Endpoint (POST / GET / DELETE /mcp)
  const mcpFailedAuthByIp = new BoundedMap<string, number[]>(2_000);
  const MCP_AUTH_WINDOW_MS = 15 * 60 * 1000;
  const MCP_AUTH_MAX_FAILURES = 20;

  const handleMcpHttp = async (req: FastifyRequest, reply: FastifyReply) => {
    if (!mcpSettings.isEnabled()) {
      return reply.code(503).send({
        jsonrpc: '2.0',
        error: {
          code: -32001,
          message: 'Tunesync MCP server is disabled. Enable it in Settings -> MCP.',
        },
        id: null,
      });
    }

    const clientIp = req.ip || '127.0.0.1';
    const now = Date.now();
    const recentFailures = (mcpFailedAuthByIp.get(clientIp) ?? []).filter(
      (ts) => now - ts < MCP_AUTH_WINDOW_MS,
    );
    if (recentFailures.length >= MCP_AUTH_MAX_FAILURES) {
      return reply.code(429).send({
        jsonrpc: '2.0',
        error: {
          code: -32003,
          message: 'Too many unauthorized MCP authentication attempts. Try again later.',
        },
        id: null,
      });
    }

    if (!mcpSettings.verifyBearerHeader(req.headers.authorization)) {
      recentFailures.push(now);
      mcpFailedAuthByIp.set(clientIp, recentFailures);
      reply.header('WWW-Authenticate', 'Bearer realm="Tunesync MCP"');
      return reply.code(401).send({
        jsonrpc: '2.0',
        error: {
          code: -32002,
          message: 'Unauthorized: invalid or missing MCP Bearer token.',
        },
        id: null,
      });
    }
    if (recentFailures.length > 0) {
      mcpFailedAuthByIp.delete(clientIp);
    }

    const mcpServer = createTunesyncMcpServer({
      app,
      internalSecret,
      isReadOnly: () => mcpSettings.isReadOnly(),
    });
    const transport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });

    try {
      await mcpServer.connect(transport);

      const host = req.headers.host || '127.0.0.1:3000';
      const proto = (req.headers['x-forwarded-proto'] as string | undefined) || 'http';
      const fullUrl = `${proto}://${host}${req.url}`;
      const headers = toWebHeaders(req.headers);

      // Ensure MCP Streamable HTTP Accept header compatibility for clients that only send application/json
      const existingAccept = headers.get('accept') || '';
      if (!existingAccept.includes('text/event-stream')) {
        headers.set(
          'accept',
          existingAccept ? `${existingAccept}, text/event-stream` : 'application/json, text/event-stream',
        );
      }

      const method = req.method.toUpperCase();
      const hasBody = method !== 'GET' && method !== 'HEAD' && req.body !== undefined;
      const bodyStr = hasBody
        ? typeof req.body === 'string'
          ? req.body
          : JSON.stringify(req.body)
        : undefined;

      const webReq = new Request(fullUrl, {
        method,
        headers,
        body: bodyStr,
      });

      const webRes = await transport.handleRequest(webReq);
      reply.code(webRes.status);
      webRes.headers.forEach((value, key) => {
        if (key.toLowerCase() === 'transfer-encoding') return;
        reply.header(key, value);
      });

      const text = await webRes.text();
      return reply.send(text);
    } catch (err) {
      return reply.code(500).send({
        jsonrpc: '2.0',
        error: {
          code: -32603,
          message: err instanceof Error ? err.message : 'Internal MCP server error',
        },
        id: null,
      });
    } finally {
      await transport.close().catch(() => {});
      await mcpServer.close().catch(() => {});
    }
  };

  app.post('/mcp', handleMcpHttp);
  app.get('/mcp', handleMcpHttp);
  app.delete('/mcp', handleMcpHttp);
}
