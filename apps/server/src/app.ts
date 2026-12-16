import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Fastify, { type FastifyInstance } from 'fastify';
import cors from '@fastify/cors';
import fastifyStatic from '@fastify/static';
import { createDb, type DbContext } from './db/index.js';
import { AdapterRegistry } from './adapters/index.js';
import { AuthManager } from './core/auth.js';
import { AiCuratorService } from './core/ai-curator.js';
import { AutoBackupService } from './core/auto-backup.js';
import { DailyDiscoveryService } from './core/daily-discovery.js';
import { DailyMixService } from './core/daily-mix.js';
import { DashboardHomeService } from './core/dashboard-home.js';
import { DeadTrackMonitorService } from './core/dead-track-monitor.js';
import { LocalMusicFolderService } from './core/local-folder.js';
import { MCP_TOOL_COUNT } from './core/mcp-server.js';
import { McpSettingsManager } from './core/mcp-settings.js';
import { MusicInboxService } from './core/music-inbox.js';
import { PlaylistPolishService } from './core/playlist-polish.js';
import { PlaylistTransferService } from './core/playlist-transfer.js';
import { ReleaseRadarService } from './core/release-radar.js';
import { SmartPlaylistService } from './core/smart-playlists.js';
import { SyncService } from './core/sync-engine.js';
import { SyncScheduler } from './core/scheduler.js';
import { getAppVersion } from './core/version.js';
import { registerHttpCompression } from './core/http-compress.js';
import { registerAccountRoutes } from './routes/accounts.js';
import { registerAuthRoutes } from './routes/auth.js';
import { registerDailyDiscoveryRoutes } from './routes/daily-discovery.js';
import { registerDailyMixRoutes } from './routes/daily-mix.js';
import { registerDashboardRoutes } from './routes/dashboard.js';
import { registerDeadTrackRoutes } from './routes/dead-tracks.js';
import { registerPlaylistPolishRoutes } from './routes/playlist-polish.js';
import { registerReleaseRadarRoutes } from './routes/release-radar.js';
import { registerRuleRoutes } from './routes/rules.js';
import { registerReviewRoutes } from './routes/reviews.js';
import { registerSettingsRoutes } from './routes/settings.js';
import { registerEventRoutes } from './routes/events.js';
import { registerInboxRoutes } from './routes/inbox.js';
import { registerInsightsRoutes } from './routes/insights.js';
import { registerJobRoutes } from './routes/jobs.js';
import { registerLibraryRoutes } from './routes/library.js';
import { registerLocalFolderRoutes } from './routes/local-folders.js';
import { registerVideoLibraryRoutes } from './routes/video-library.js';
import { registerMcpAndSystemRoutes } from './routes/mcp.js';
import { registerSmartPlaylistRoutes } from './routes/smart-playlists.js';
import { registerTransferRoutes } from './routes/transfer.js';
import { registerUserRoutes } from './routes/users.js';
import { DEFAULT_ADMIN_USER, runWithUserContext } from './core/user-context.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const PUBLIC_API_PATHS = new Set([
  '/api/health',
  '/api/system/version',
  '/api/auth/status',
  '/api/auth/login',
  '/api/auth/logout',
  '/api/auth/spotify/callback',
  '/api/auth/tidal/callback',
  '/api/auth/youtube/callback',
]);

export interface ServerOptions {
  dataDir?: string;
  dbFileName?: string;
  adapters?: AdapterRegistry;
  enableScheduler?: boolean;
  spotifyRedirectUri?: string;
  logger?: boolean;
  envPassword?: string;
  envMcpToken?: string;
  envMcpEnabled?: boolean;
  envMcpReadOnly?: boolean;
}

export interface ServerBundle {
  app: FastifyInstance;
  ctx: DbContext;
  authManager: AuthManager;
  mcpSettings: McpSettingsManager;
  syncService: SyncService;
  scheduler: SyncScheduler;
  autoBackupService: AutoBackupService;
  deadTrackMonitor: DeadTrackMonitorService;
  playlistPolishService: PlaylistPolishService;
  playlistTransferService: PlaylistTransferService;
  musicInboxService: MusicInboxService;
  smartPlaylistService: SmartPlaylistService;
  localFolderService: LocalMusicFolderService;
  dailyDiscoveryService: DailyDiscoveryService;
  dailyMixService: DailyMixService;
  dashboardHomeService: DashboardHomeService;
  aiCuratorService: AiCuratorService;
  releaseRadarService: ReleaseRadarService;
}

export async function buildServer(options: ServerOptions = {}): Promise<ServerBundle> {
  const dataDir =
    options.dataDir ??
    process.env.DATA_DIR ??
    path.resolve(__dirname, '../../../data');
  const ctx = createDb(dataDir, options.dbFileName ?? 'tunesync.db');
  const adapters = options.adapters ?? new AdapterRegistry();
  const authManager = new AuthManager(ctx, options.envPassword);
  const mcpSettings = new McpSettingsManager(ctx, MCP_TOOL_COUNT, {
    envToken: options.envMcpToken,
    envEnabled: options.envMcpEnabled,
    envReadOnly: options.envMcpReadOnly,
  });
  const internalMcpSecret = crypto.randomBytes(32).toString('hex');
  const internalMcpSecretBuf = Buffer.from(internalMcpSecret, 'utf8');
  const syncService = new SyncService(ctx, adapters);
  const autoBackupService = new AutoBackupService(ctx, syncService);
  const playlistPolishService = new PlaylistPolishService(ctx, adapters, syncService);
  const deadTrackMonitor = new DeadTrackMonitorService(
    ctx,
    adapters,
    syncService,
    playlistPolishService,
  );
  const playlistTransferService = new PlaylistTransferService(ctx, adapters, syncService);
  const musicInboxService = new MusicInboxService(
    ctx,
    adapters,
    syncService,
    playlistTransferService,
  );
  const localFolderService = new LocalMusicFolderService(ctx, adapters, syncService);
  const smartPlaylistService = new SmartPlaylistService(
    ctx,
    adapters,
    syncService,
    playlistTransferService,
  );
  const dailyDiscoveryService = new DailyDiscoveryService(ctx, adapters, syncService);
  const dailyMixService = new DailyMixService(
    ctx,
    adapters,
    syncService,
    playlistTransferService,
  );
  const dashboardHomeService = new DashboardHomeService(
    ctx,
    syncService,
    dailyMixService,
    dailyDiscoveryService,
    deadTrackMonitor,
  );
  const aiCuratorService = new AiCuratorService(
    ctx,
    adapters,
    syncService,
    dailyDiscoveryService,
  );
  const releaseRadarService = new ReleaseRadarService(
    ctx,
    adapters,
    syncService,
    dailyDiscoveryService,
  );
  const scheduler = new SyncScheduler(
    ctx,
    syncService,
    autoBackupService,
    deadTrackMonitor,
    smartPlaylistService,
    dailyDiscoveryService,
    releaseRadarService,
    dailyMixService,
  );

  const port = Number(process.env.PORT ?? 3000);
  const explicitSpotifyRedirectUri =
    options.spotifyRedirectUri?.trim() ||
    process.env.SPOTIFY_REDIRECT_URI?.trim() ||
    undefined;

  const trustProxyEnv = process.env.TRUST_PROXY?.trim().toLowerCase();
  const trustProxy: boolean | string =
    trustProxyEnv === 'false' || trustProxyEnv === '0'
      ? false
      : trustProxyEnv === 'true' || trustProxyEnv === '1'
        ? true
        : 'loopback, linklocal, uniquelocal';

  const loggerOption = options.logger
    ? {
        redact: ['req.headers.cookie', 'req.headers.authorization'],
        serializers: {
          req(req: { method?: string; url?: string; hostname?: string; remoteAddress?: string }) {
            const rawUrl = req.url ?? '';
            const scrubbedUrl = rawUrl.startsWith('/api/auth/') && rawUrl.includes('/callback?')
              ? `${rawUrl.split('?')[0]}?[redacted]`
              : rawUrl;
            return {
              method: req.method,
              url: scrubbedUrl,
              hostname: req.hostname,
              remoteAddress: req.remoteAddress,
            };
          },
        },
      }
    : false;

  const app = Fastify({
    logger: loggerOption,
    trustProxy,
    requestTimeout: 0,
    keepAliveTimeout: 65_000,
  });
  app.server.headersTimeout = 66_000;

  const configuredCorsOrigins = new Set(
    (process.env.CORS_ORIGINS ?? '')
      .split(',')
      .map((s) => s.trim().replace(/\/+$/, '').toLowerCase())
      .filter(Boolean),
  );
  if (process.env.PUBLIC_BASE_URL?.trim()) {
    try {
      configuredCorsOrigins.add(new URL(process.env.PUBLIC_BASE_URL.trim()).origin.toLowerCase());
    } catch {
      // Ignore malformed PUBLIC_BASE_URL
    }
  }
  const isDevMode = process.env.NODE_ENV !== 'production';
  const isOriginAllowed = (origin: string, requestHost?: string): boolean => {
    const normalized = origin.trim().replace(/\/+$/, '').toLowerCase();
    if (!normalized) return true;
    if (configuredCorsOrigins.has(normalized)) return true;
    try {
      const parsed = new URL(normalized);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
      if (requestHost && parsed.host.toLowerCase() === requestHost.trim().toLowerCase()) {
        return true;
      }
      if (
        isDevMode &&
        (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1') &&
        (parsed.port === '5173' || parsed.port === '3000' || parsed.port === String(port))
      ) {
        return true;
      }
    } catch {
      return false;
    }
    return false;
  };

  await app.register(cors, {
    credentials: true,
    delegator(req, callback) {
      const origin = typeof req.headers.origin === 'string' ? req.headers.origin : '';
      const host = typeof req.headers.host === 'string' ? req.headers.host : undefined;
      if (!origin || isOriginAllowed(origin, host)) {
        callback(null, { origin: true, credentials: true });
      } else {
        callback(null, { origin: false, credentials: false });
      }
    },
  });
  registerHttpCompression(app);

  // Global password protection + CSRF origin check + multi-user space context gate for /api/*
  app.addHook('onRequest', (req, reply, done) => {
    if (req.method === 'OPTIONS') {
      done();
      return;
    }
    const pathname = req.url.split('?')[0] ?? req.url;
    if (!pathname.startsWith('/api/') || PUBLIC_API_PATHS.has(pathname)) {
      done();
      return;
    }
    // Allow authenticated internal in-process calls dispatched by the built-in MCP server
    const internalHeader = req.headers['x-tunesync-mcp-internal'];
    if (typeof internalHeader === 'string') {
      const candidateBuf = Buffer.from(internalHeader, 'utf8');
      if (
        candidateBuf.length === internalMcpSecretBuf.length &&
        crypto.timingSafeEqual(candidateBuf, internalMcpSecretBuf)
      ) {
        runWithUserContext(DEFAULT_ADMIN_USER, () => done());
        return;
      }
    }
    // CSRF protection: reject cross-origin state-changing requests carrying browser Origin header
    if (
      req.method !== 'GET' &&
      req.method !== 'HEAD' &&
      typeof req.headers.origin === 'string' &&
      req.headers.origin.trim() !== ''
    ) {
      const host = typeof req.headers.host === 'string' ? req.headers.host : undefined;
      if (!isOriginAllowed(req.headers.origin, host)) {
        void reply.code(403).send({
          error: '跨源写请求已被安全策略拦截',
          code: 'CSRF_ORIGIN_BLOCKED',
        });
        return;
      }
    }
    const authUser = authManager.resolveRequestUser(req.headers.cookie);
    if (!authUser) {
      void reply.code(401).send({
        error: '未登录或会话已过期，请先输入访问密码',
        code: 'AUTH_REQUIRED',
      });
      return;
    }

    if (authManager.isMultiUserEnabled() && authUser.role !== 'admin') {
      const isAdminOnly =
        pathname === '/api/users' ||
        pathname.startsWith('/api/users/') ||
        pathname === '/api/auth/multi-user' ||
        pathname === '/api/auth/configure' ||
        pathname === '/api/auth/logout-all' ||
        pathname === '/api/backup' ||
        pathname.startsWith('/api/backup/') ||
        pathname === '/api/mcp' ||
        pathname.startsWith('/api/mcp/') ||
        pathname === '/api/local-folders/browse' ||
        pathname === '/api/local-folders/pick-directory' ||
        (pathname === '/api/local-folders' && req.method === 'POST') ||
        pathname === '/api/settings/mcp' ||
        pathname.startsWith('/api/settings/mcp/') ||
        pathname === '/api/settings/ollama' ||
        pathname.startsWith('/api/settings/ollama/') ||
        pathname === '/api/settings/notifications' ||
        pathname.startsWith('/api/settings/notifications/') ||
        pathname === '/api/settings/auto-backup' ||
        pathname.startsWith('/api/settings/auto-backup/') ||
        pathname === '/api/settings/discogs' ||
        pathname.startsWith('/api/settings/discogs/') ||
        pathname === '/api/settings/musicbrainz' ||
        pathname.startsWith('/api/settings/musicbrainz/') ||
        pathname === '/api/settings/scrobble' ||
        pathname.startsWith('/api/settings/scrobble/') ||
        (pathname.startsWith('/api/settings') && req.method !== 'GET');
      if (isAdminOnly) {
        void reply.code(403).send({
          error: '仅管理员可执行此操作',
          code: 'ADMIN_REQUIRED',
        });
        return;
      }
    }

    runWithUserContext(authUser, () => done());
  });

  app.get('/api/health', async () => ({
    status: 'ok',
    name: 'Tunesync',
    version: getAppVersion(),
    timestamp: Date.now(),
  }));

  registerAuthRoutes(app, authManager);
  registerUserRoutes(app, authManager);
  registerMcpAndSystemRoutes(app, mcpSettings, internalMcpSecret);
  registerAccountRoutes(app, ctx, adapters, syncService, {
    explicitSpotifyRedirectUri,
    defaultPort: port,
  });
  registerRuleRoutes(app, ctx, syncService, scheduler);
  registerReviewRoutes(app, ctx, syncService);
  registerSettingsRoutes(app, ctx, syncService, scheduler, autoBackupService);
  registerDeadTrackRoutes(app, deadTrackMonitor, scheduler);
  registerPlaylistPolishRoutes(app, playlistPolishService);
  registerLibraryRoutes(app, ctx, adapters, syncService, dailyDiscoveryService);
  registerLocalFolderRoutes(app, localFolderService);
  registerVideoLibraryRoutes(
    app,
    ctx,
    adapters,
    syncService,
    scheduler,
    playlistTransferService,
  );
  registerSmartPlaylistRoutes(app, ctx, adapters, syncService, smartPlaylistService, scheduler);
  registerDailyDiscoveryRoutes(app, dailyDiscoveryService, scheduler, aiCuratorService);
  registerDailyMixRoutes(app, dailyMixService, scheduler);
  registerDashboardRoutes(app, dashboardHomeService, dailyDiscoveryService);
  registerReleaseRadarRoutes(app, releaseRadarService, scheduler);
  registerInsightsRoutes(
    app,
    ctx,
    adapters,
    syncService,
    playlistTransferService,
    dailyDiscoveryService,
  );
  registerTransferRoutes(app, playlistTransferService);
  registerInboxRoutes(app, musicInboxService);
  registerJobRoutes(app);
  registerEventRoutes(app, authManager);

  // Serve built local Web UI when present (hashed /assets/* immutable 1y; index.html no-cache)
  const webDistDir = path.resolve(__dirname, '../../web/dist');
  const assetsDirPrefix = path.join(webDistDir, 'assets') + path.sep;
  if (fs.existsSync(webDistDir)) {
    await app.register(fastifyStatic, {
      root: webDistDir,
      prefix: '/',
      preCompressed: true,
      cacheControl: false,
      setHeaders(res, filePath) {
        if (filePath.startsWith(assetsDirPrefix)) {
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        } else {
          res.setHeader('Cache-Control', 'no-cache');
        }
      },
    });

    app.setNotFoundHandler((req, reply) => {
      if (req.url.startsWith('/api/') || req.url === '/mcp' || req.url.startsWith('/mcp?')) {
        return reply.code(404).send({ error: 'Not Found' });
      }
      reply.header('Cache-Control', 'no-cache');
      return reply.sendFile('index.html');
    });
  }

  if (options.enableScheduler !== false) {
    scheduler.startAll();
    musicInboxService.recoverInterruptedTasks();
  }

  app.addHook('onClose', async () => {
    scheduler.stopAll();
    ctx.sqlite.close();
  });

  return {
    app,
    ctx,
    authManager,
    mcpSettings,
    syncService,
    scheduler,
    autoBackupService,
    deadTrackMonitor,
    playlistPolishService,
    playlistTransferService,
    musicInboxService,
    smartPlaylistService,
    localFolderService,
    dailyDiscoveryService,
    dailyMixService,
    dashboardHomeService,
    aiCuratorService,
    releaseRadarService,
  };
}
