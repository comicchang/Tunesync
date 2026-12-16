import { Readable } from 'node:stream';
import { promisify } from 'node:util';
import zlib from 'node:zlib';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';

const brotliCompressAsync = promisify(zlib.brotliCompress);
const gzipAsync = promisify(zlib.gzip);

const MIN_COMPRESS_BYTES = 1024;

function isCompressibleContentType(raw: unknown): boolean {
  if (typeof raw !== 'string') return false;
  const mime = raw.split(';')[0]?.trim().toLowerCase() ?? '';
  if (!mime || mime === 'text/event-stream') return false;
  if (mime.startsWith('text/')) return true;
  return (
    mime === 'application/json' ||
    mime === 'application/javascript' ||
    mime === 'application/ecmascript' ||
    mime === 'application/xml' ||
    mime === 'application/xhtml+xml' ||
    mime === 'image/svg+xml' ||
    mime.endsWith('+json') ||
    mime.endsWith('+xml')
  );
}

function pickEncoding(acceptEncodingHeader: string | string[] | undefined): 'br' | 'gzip' | null {
  const raw = Array.isArray(acceptEncodingHeader)
    ? acceptEncodingHeader.join(',')
    : (acceptEncodingHeader ?? '');
  if (!raw) return null;
  const lower = raw.toLowerCase();
  if (/\bbr\b/.test(lower)) return 'br';
  if (/\bgzip\b/.test(lower)) return 'gzip';
  return null;
}

function appendVaryAcceptEncoding(reply: FastifyReply): void {
  const existing = reply.getHeader('vary');
  if (!existing) {
    reply.header('vary', 'Accept-Encoding');
    return;
  }
  const str = Array.isArray(existing) ? existing.join(', ') : String(existing);
  if (!str.toLowerCase().includes('accept-encoding')) {
    reply.header('vary', `${str}, Accept-Encoding`);
  }
}

/**
 * Lightweight zero-dependency Brotli/Gzip response compression for Fastify.
 * Compresses static assets (JS/CSS/HTML/SVG) and JSON API payloads >= 1 KB
 * while skipping SSE, binary downloads, and already-encoded payloads.
 */
export function registerHttpCompression(app: FastifyInstance): void {
  app.addHook('onSend', async (req: FastifyRequest, reply: FastifyReply, payload: unknown) => {
    if (req.method === 'HEAD') return payload;
    if (reply.statusCode < 200 || reply.statusCode === 204 || reply.statusCode === 304) {
      return payload;
    }
    if (payload == null || reply.getHeader('content-encoding')) return payload;
    if (!isCompressibleContentType(reply.getHeader('content-type'))) return payload;

    const encoding = pickEncoding(req.headers['accept-encoding']);
    if (!encoding) return payload;

    if (typeof payload === 'string' || Buffer.isBuffer(payload) || payload instanceof Uint8Array) {
      const buf = typeof payload === 'string' ? Buffer.from(payload, 'utf8') : Buffer.from(payload);
      if (buf.byteLength < MIN_COMPRESS_BYTES) return payload;

      const compressed =
        encoding === 'br'
          ? await brotliCompressAsync(buf, {
              params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 4 },
            })
          : await gzipAsync(buf, { level: 6 });

      appendVaryAcceptEncoding(reply);
      reply.header('content-encoding', encoding);
      reply.header('content-length', String(compressed.byteLength));
      return compressed;
    }

    if (payload instanceof Readable) {
      const rawLen = reply.getHeader('content-length');
      const numericLen = typeof rawLen === 'number' ? rawLen : Number(rawLen);
      if (Number.isFinite(numericLen) && numericLen > 0 && numericLen < MIN_COMPRESS_BYTES) {
        return payload;
      }

      const compressor =
        encoding === 'br'
          ? zlib.createBrotliCompress({
              params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 4 },
            })
          : zlib.createGzip({ level: 6 });

      appendVaryAcceptEncoding(reply);
      reply.removeHeader('content-length');
      reply.header('content-encoding', encoding);
      payload.on('error', (err) => compressor.destroy(err));
      compressor.on('close', () => {
        if (!payload.destroyed) {
          payload.destroy();
        }
      });
      return payload.pipe(compressor);
    }

    return payload;
  });
}
