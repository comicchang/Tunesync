import crypto from 'node:crypto';
import type {
  AuthHealthStatus,
  CanonicalTrack,
  Platform,
  PlaylistSummary,
  VideoMatchOptions,
} from '@tunesync/shared';

export interface QQMusicCredentials {
  mode: 'public_only' | 'cookie';
  cookie?: string;
  uin?: string;
}

export interface NetEaseCredentials {
  mode: 'public_only' | 'cookie';
  cookie?: string;
  userId?: string;
}

export interface SpotifyPathfinderConfig {
  endpointUrl: string;
  method: 'POST' | 'GET';
  authorization: string;
  clientToken?: string;
  appPlatform?: string;
  spotifyAppVersion?: string;
  operationName: string;
  sha256Hash: string;
  variablesTemplate: Record<string, unknown>;
}

export interface SpotifyCredentials {
  clientId: string;
  redirectUri: string;
  accessToken?: string;
  refreshToken?: string;
  expiresAt?: number;
  market?: string;
  userId?: string;
  /** Optional Spotify Web Player Pathfinder config parsed from Copy-as-cURL (0 Dev Mode search quota!) */
  webSearchConfig?: SpotifyPathfinderConfig;
  /** Legacy bare token field (deprecated in favor of webSearchConfig) */
  webSearchToken?: string;
}

export interface AppleMusicCredentials {
  authMode: 'web_token' | 'developer_token';
  developerToken: string;
  mediaUserToken: string;
  storefront: string;
  preferredLocale: string;
}

export interface YouTubeMusicCredentials {
  mode: 'public_only' | 'cookie' | 'oauth';
  cookie?: string;
  authUser?: string;
  visitorId?: string;
  pageId?: string;
  clientId?: string;
  clientSecret?: string;
  redirectUri?: string;
  accessToken?: string;
  refreshToken?: string;
  expiresAt?: number;
  channelTitle?: string;
  region?: string;
  language?: string;
}

export interface TidalCredentials {
  mode: 'token' | 'oauth';
  accessToken?: string;
  refreshToken?: string;
  expiresAt?: number;
  clientId?: string;
  redirectUri?: string;
  countryCode?: string;
  userId?: string;
}

export interface DeezerCredentials {
  mode: 'arl' | 'token' | 'public_only';
  arl?: string;
  accessToken?: string;
  userId?: string;
}

export interface QobuzCredentials {
  mode: 'token' | 'login';
  appId: string;
  userAuthToken?: string;
  userId?: string;
  email?: string;
}

export interface NavidromeCredentials {
  serverUrl: string;
  username: string;
  password: string;
  useLegacyAuth?: boolean;
}

export interface JellyfinCredentials {
  serverUrl: string;
  apiKey?: string;
  userId?: string;
  username?: string;
  password?: string;
}

export interface PlexCredentials {
  serverUrl: string;
  token: string;
  musicSectionId?: string;
  machineIdentifier?: string;
}

export interface BilibiliCredentials {
  mode: 'public_only' | 'cookie';
  cookie?: string;
  uid?: string;
  buvid3?: string;
  /** Bilibili web localStorage.ac_time_value used for official cookie auto-refresh */
  refreshToken?: string;
  /** Timestamp (ms) of the last successful automatic cookie rotation */
  cookieRefreshedAt?: number;
}

export interface YouTubeCredentials {
  mode: 'public_only' | 'cookie' | 'oauth';
  cookie?: string;
  authUser?: string;
  visitorId?: string;
  pageId?: string;
  clientId?: string;
  clientSecret?: string;
  redirectUri?: string;
  accessToken?: string;
  refreshToken?: string;
  expiresAt?: number;
  channelTitle?: string;
  region?: string;
  language?: string;
}

export type PlatformCredentials =
  | QQMusicCredentials
  | NetEaseCredentials
  | SpotifyCredentials
  | AppleMusicCredentials
  | YouTubeMusicCredentials
  | TidalCredentials
  | DeezerCredentials
  | QobuzCredentials
  | BilibiliCredentials
  | YouTubeCredentials
  | NavidromeCredentials
  | JellyfinCredentials
  | PlexCredentials;

export interface AccountContext<T extends PlatformCredentials = PlatformCredentials> {
  id: string;
  platform: Platform;
  displayName: string;
  storefront: string | null;
  authMode: string;
  credentials: T;
  onCredentialsUpdated?: (updated: T) => Promise<void>;
  onAuthExpired?: (message: string) => void;
}

export interface AuthHealth {
  status: AuthHealthStatus;
  message: string;
  storefront?: string;
}

export interface SearchQuery {
  title: string;
  artists: string[];
  rawQuery?: string;
  limit?: number;
  localeHints?: string[];
  videoOptions?: VideoMatchOptions;
}

export interface VideoQualityInspection {
  width?: number;
  height?: number;
  hasHd?: boolean;
  partsCount?: number;
}

export interface MusicPlatformAdapter<T extends PlatformCredentials = PlatformCredentials> {
  readonly platform: Platform;

  checkAuthHealth(account: AccountContext<T>): Promise<AuthHealth>;
  getRateLimitRemainingSec?(accountId: string): number;
  inspectVideoQuality?(
    account: AccountContext<T>,
    trackId: string,
  ): Promise<VideoQualityInspection | null>;
  listUserPlaylists(account: AccountContext<T>): Promise<PlaylistSummary[]>;
  listEphemeralPlaylists?(account: AccountContext<T>): Promise<PlaylistSummary[]>;
  getPlaylistFingerprint(account: AccountContext<T>, playlistId: string): Promise<string | null>;
  getPlaylistTracks(account: AccountContext<T>, playlistId: string): Promise<CanonicalTrack[]>;
  searchByIsrc(account: AccountContext<T>, isrcs: string[]): Promise<Map<string, CanonicalTrack[]>>;
  searchTracks(account: AccountContext<T>, query: SearchQuery): Promise<CanonicalTrack[]>;
  addTracks(account: AccountContext<T>, playlistId: string, trackIds: string[]): Promise<void>;
  removeTracks?(account: AccountContext<T>, playlistId: string, trackIds: string[]): Promise<void>;
  createPlaylist?(
    account: AccountContext<T>,
    params: { name: string; description?: string; isPublic?: boolean; initialTrackIds?: string[] },
  ): Promise<PlaylistSummary>;
  triggerLibraryScan?(account: AccountContext<T>): Promise<{ triggered: boolean; message: string }>;
}

export function computeTrackListFingerprint(trackIds: string[]): string {
  return crypto.createHash('sha256').update(trackIds.join('|')).digest('hex').slice(0, 24);
}

export class MinIntervalLimiter {
  private nextSlotAt = 0;

  constructor(
    private readonly minIntervalMs: number,
    private readonly jitterMs = 300,
  ) {}

  async wait(): Promise<void> {
    if (this.minIntervalMs <= 0 && this.jitterMs <= 0) return;
    const now = Date.now();
    const jitter = this.jitterMs > 0 ? Math.floor(Math.random() * this.jitterMs) : 0;
    const scheduledAt = Math.max(now, this.nextSlotAt);
    this.nextSlotAt = scheduledAt + this.minIntervalMs + jitter;
    const waitMs = scheduledAt - now;
    if (waitMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, waitMs));
    }
  }
}

export function chunkArray<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

export class RateLimitError extends Error {
  constructor(
    public readonly platform: Platform,
    public readonly retryAfterSec: number,
    message?: string,
  ) {
    super(
      message ??
        `${platform} 触发限流 (HTTP 429)，需等待约 ${retryAfterSec} 秒后再继续`,
    );
    this.name = 'RateLimitError';
  }
}

function formatFetchError(err: unknown): Error {
  if (!(err instanceof Error)) {
    return new Error(String(err));
  }
  const cause = (err as Error & { cause?: { code?: string; message?: string } }).cause;
  const detail = cause?.code || cause?.message;
  if (detail && !err.message.includes(detail)) {
    return new Error(`${err.message} (${detail})`);
  }
  return err;
}

const RETRYABLE_GATEWAY_STATUSES = new Set([408, 500, 502, 503, 504, 520, 522, 524]);

export async function drainResponse(res: Response): Promise<void> {
  try {
    await res.body?.cancel();
  } catch {
    // ignore stream cancel errors
  }
}

/**
 * Resilient fetch wrapper with per-attempt timeout and jittered exponential backoff
 * for transient network errors (ECONNRESET / UND_ERR_SOCKET / timeout / HTTP 408 & 5xx/52x).
 */
export async function fetchWithRetry(
  input: string | URL,
  init: RequestInit = {},
  options: { retries?: number; timeoutMs?: number; retryDelayMs?: number; retryOn5xx?: boolean } = {},
): Promise<Response> {
  const retries = options.retries ?? 3;
  const timeoutMs = options.timeoutMs ?? 20_000;
  const retryDelayMs = options.retryDelayMs ?? (process.env.VITEST ? 10 : 1000);
  const retryOn5xx = options.retryOn5xx ?? true;

  let lastError: Error | null = null;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const signal = init.signal ?? AbortSignal.timeout(timeoutMs);
      const res = await fetch(input, { ...init, signal });
      if (retryOn5xx && RETRYABLE_GATEWAY_STATUSES.has(res.status) && attempt < retries) {
        // Drain body quietly so undici releases the connection cleanly
        await drainResponse(res);
        const jitter = process.env.VITEST ? 0 : Math.floor(Math.random() * 400);
        await new Promise((r) => setTimeout(r, retryDelayMs * 2 ** attempt + jitter));
        continue;
      }
      return res;
    } catch (err) {
      if (init.signal?.aborted) {
        throw err;
      }
      lastError = formatFetchError(err);
      if (attempt < retries) {
        const jitter = process.env.VITEST ? 0 : Math.floor(Math.random() * 400);
        await new Promise((r) => setTimeout(r, retryDelayMs * 2 ** attempt + jitter));
        continue;
      }
    }
  }
  throw lastError ?? new Error('fetch failed');
}
