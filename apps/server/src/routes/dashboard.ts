import type { FastifyInstance } from 'fastify';
import {
  isAllowedCoverProxyUrl,
  type DashboardHomeService,
} from '../core/dashboard-home.js';
import type { DailyDiscoveryService } from '../core/daily-discovery.js';

export function registerDashboardRoutes(
  app: FastifyInstance,
  dashboardHomeService: DashboardHomeService,
  dailyDiscoveryService?: DailyDiscoveryService,
): void {
  app.get('/api/dashboard/home', async (req) => {
    const q = (req.query ?? {}) as {
      shuffle?: string;
      lens?: string;
      excludeLens?: string;
      locale?: string;
    };
    const shuffle = q.shuffle !== undefined ? Number(q.shuffle) : 0;
    const lens = q.lens !== undefined ? Number(q.lens) : 0;
    const locale = q.locale === 'en' ? 'en' : 'zh';
    const home = await dashboardHomeService.getHome({
      shuffle: Number.isFinite(shuffle) ? shuffle : 0,
      lens: Number.isFinite(lens) ? lens : 0,
      excludeLens: q.excludeLens?.trim() || undefined,
      locale,
    });
    if (dailyDiscoveryService && home.passport) {
      try {
        const targets = [
          ...(home.passport.topArtists ?? []),
          ...(home.passport.dailySpotlight?.featuredArtists ?? []),
        ];
        if (targets.length > 0) {
          const avatars = await dailyDiscoveryService.resolveArtistAvatarUrls(
            targets.map((a) => a.name),
          );
          for (const artist of targets) {
            const avatarUrl = avatars.get(artist.name);
            if (avatarUrl) artist.avatarUrl = avatarUrl;
          }
        }
      } catch {
        // Non-fatal: artist components render crisp monogram fallback when unavailable
      }
    }
    return home;
  });

  app.post('/api/dashboard/liner-note', async (req, reply) => {
    const body = (req.body ?? {}) as { forceNext?: boolean; locale?: string };
    try {
      const note = await dashboardHomeService.generateLinerNote({
        forceNext: Boolean(body.forceNext),
        locale: body.locale === 'en' ? 'en' : 'zh',
      });
      return { linerNote: note };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return reply.code(500).send({ error: msg });
    }
  });

  app.get('/api/dashboard/lyric-quote', async (req, reply) => {
    const q = (req.query ?? {}) as { seed?: string; excludeKey?: string };
    const seed = q.seed !== undefined ? Number(q.seed) : 0;
    try {
      const lyricQuote = await dashboardHomeService.getLyricQuote({
        seed: Number.isFinite(seed) ? seed : 0,
        excludeKey: q.excludeKey?.trim() || undefined,
      });
      return { lyricQuote };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return reply.code(500).send({ error: msg });
    }
  });

  app.get('/api/dashboard/intro-quiz', async (req) => {
    const q = (req.query ?? {}) as { round?: string; excludeKey?: string; mode?: string };
    const round = q.round !== undefined ? Number(q.round) : 0;
    const mode = q.mode === 'title' || q.mode === 'artist' ? q.mode : 'mixed';
    const quiz = dashboardHomeService.getIntroQuizRound({
      round: Number.isFinite(round) ? round : 0,
      excludeKey: q.excludeKey?.trim() || undefined,
      mode,
    });
    return { quiz };
  });

  app.get('/api/dashboard/cover-proxy', async (req, reply) => {
    const q = (req.query ?? {}) as { url?: string };
    const rawUrl = q.url?.trim() || '';
    if (!rawUrl || !isAllowedCoverProxyUrl(rawUrl)) {
      return reply.code(400).send({ error: 'Invalid cover URL' });
    }
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 6000);
      const upstream = await fetch(rawUrl, {
        signal: ctrl.signal,
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36',
          Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
        },
      });
      clearTimeout(timer);
      if (!upstream.ok) {
        return reply.code(502).send({ error: `Upstream HTTP ${upstream.status}` });
      }
      const contentType = upstream.headers.get('content-type') || 'image/jpeg';
      if (!contentType.toLowerCase().startsWith('image/')) {
        return reply.code(400).send({ error: 'Upstream did not return an image' });
      }
      const buf = Buffer.from(await upstream.arrayBuffer());
      return reply
        .header('Content-Type', contentType)
        .header('Cache-Control', 'public, max-age=86400')
        .send(buf);
    } catch {
      return reply.code(502).send({ error: 'Failed to proxy cover image' });
    }
  });
}
