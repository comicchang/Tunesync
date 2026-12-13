import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildServer } from './app.js';
import {
  createSpotifyPkceAuthUrl,
  extractSpotifyPlaylistId,
  SPOTIFY_LIKED_SONGS_PLAYLIST_ID,
  SpotifyAdapter,
  type AccountContext,
  type SpotifyCredentials,
} from './adapters/index.js';
import { encryptJson, platformAccounts } from './db/index.js';

describe('Dynamic OAuth Callback Origin & Manual Callback Completion', () => {
  const tempDirs: string[] = [];
  const origPublicBaseUrl = process.env.PUBLIC_BASE_URL;
  const origSpotifyRedirect = process.env.SPOTIFY_REDIRECT_URI;
  const origTidalRedirect = process.env.TIDAL_REDIRECT_URI;
  const origYouTubeRedirect = process.env.YOUTUBE_REDIRECT_URI;

  afterEach(() => {
    vi.restoreAllMocks();
    if (origPublicBaseUrl === undefined) delete process.env.PUBLIC_BASE_URL;
    else process.env.PUBLIC_BASE_URL = origPublicBaseUrl;
    if (origSpotifyRedirect === undefined) delete process.env.SPOTIFY_REDIRECT_URI;
    else process.env.SPOTIFY_REDIRECT_URI = origSpotifyRedirect;
    if (origTidalRedirect === undefined) delete process.env.TIDAL_REDIRECT_URI;
    else process.env.TIDAL_REDIRECT_URI = origTidalRedirect;
    if (origYouTubeRedirect === undefined) delete process.env.YOUTUBE_REDIRECT_URI;
    else process.env.YOUTUBE_REDIRECT_URI = origYouTubeRedirect;

    while (tempDirs.length > 0) {
      const dir = tempDirs.pop()!;
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  function makeDataDir(): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tunesync-oauth-origin-'));
    tempDirs.push(dir);
    return dir;
  }

  it('infers OAuth callback URLs dynamically from reverse-proxy HTTPS headers, localhost, LAN HTTP, and PUBLIC_BASE_URL', async () => {
    delete process.env.PUBLIC_BASE_URL;
    delete process.env.SPOTIFY_REDIRECT_URI;
    delete process.env.TIDAL_REDIRECT_URI;
    delete process.env.YOUTUBE_REDIRECT_URI;

    const bundle = await buildServer({ dataDir: makeDataDir(), enableScheduler: false });
    try {
      // 1. Public HTTPS behind reverse proxy (Nginx / Caddy / Cloudflare Tunnel)
      const httpsRes = await bundle.app.inject({
        method: 'GET',
        url: '/api/accounts/oauth-config',
        headers: {
          'x-forwarded-proto': 'https',
          'x-forwarded-host': 'music.example.com',
        },
      });
      expect(httpsRes.statusCode).toBe(200);
      expect(httpsRes.json()).toEqual({
        detectedOrigin: 'https://music.example.com',
        publicBaseUrl: null,
        callbacks: {
          spotify: 'https://music.example.com/api/auth/spotify/callback',
          tidal: 'https://music.example.com/api/auth/tidal/callback',
          youtube: 'https://music.example.com/api/auth/youtube/callback',
        },
        overrides: { spotify: false, tidal: false, youtube: false },
      });

      // 2. Local custom port via localhost -> Spotify normalizes localhost to 127.0.0.1
      const localhostRes = await bundle.app.inject({
        method: 'GET',
        url: '/api/accounts/oauth-config',
        headers: { host: 'localhost:8080' },
      });
      expect(localhostRes.statusCode).toBe(200);
      expect(localhostRes.json().callbacks).toEqual({
        spotify: 'http://127.0.0.1:8080/api/auth/spotify/callback',
        tidal: 'http://localhost:8080/api/auth/tidal/callback',
        youtube: 'http://localhost:8080/api/auth/youtube/callback',
      });

      // 3. Plain HTTP LAN IP (Synology / Unraid) -> defaults callbacks to 127.0.0.1:<port> for manual callback completion
      const lanRes = await bundle.app.inject({
        method: 'GET',
        url: '/api/accounts/oauth-config',
        headers: { host: '192.168.1.50:3123' },
      });
      expect(lanRes.statusCode).toBe(200);
      expect(lanRes.json()).toMatchObject({
        detectedOrigin: 'http://192.168.1.50:3123',
        callbacks: {
          spotify: 'http://127.0.0.1:3123/api/auth/spotify/callback',
          tidal: 'http://127.0.0.1:3123/api/auth/tidal/callback',
          youtube: 'http://127.0.0.1:3123/api/auth/youtube/callback',
        },
      });

      // 4. Unified PUBLIC_BASE_URL env override
      process.env.PUBLIC_BASE_URL = 'https://tunesync.mycloud.io/';
      const envRes = await bundle.app.inject({
        method: 'GET',
        url: '/api/accounts/oauth-config',
        headers: { host: '192.168.1.50:3000' },
      });
      expect(envRes.statusCode).toBe(200);
      expect(envRes.json()).toMatchObject({
        detectedOrigin: 'https://tunesync.mycloud.io',
        publicBaseUrl: 'https://tunesync.mycloud.io',
        callbacks: {
          spotify: 'https://tunesync.mycloud.io/api/auth/spotify/callback',
          tidal: 'https://tunesync.mycloud.io/api/auth/tidal/callback',
          youtube: 'https://tunesync.mycloud.io/api/auth/youtube/callback',
        },
      });
    } finally {
      await bundle.app.close();
      bundle.ctx.sqlite.close();
    }
  });

  it('uses dynamic HTTPS callback on Spotify create/reauth and completes OAuth via manual callback URL paste', async () => {
    delete process.env.PUBLIC_BASE_URL;
    delete process.env.SPOTIFY_REDIRECT_URI;

    const bundle = await buildServer({ dataDir: makeDataDir(), enableScheduler: false });
    try {
      // Create Spotify account behind public HTTPS domain without explicit redirectUri
      const createRes = await bundle.app.inject({
        method: 'POST',
        url: '/api/accounts/spotify',
        headers: {
          'x-forwarded-proto': 'https',
          'x-forwarded-host': 'tunesync.example.org',
        },
        payload: {
          displayName: 'My Public Spotify',
          clientId: 'spotify_client_1234567890abcdef',
        },
      });
      expect(createRes.statusCode).toBe(201);
      const created = createRes.json();
      expect(created.redirectUri).toBe('https://tunesync.example.org/api/auth/spotify/callback');
      expect(created.account.oauthRedirectUri).toBe(
        'https://tunesync.example.org/api/auth/spotify/callback',
      );
      const initialAuthUrl = new URL(created.authUrl);
      expect(initialAuthUrl.searchParams.get('redirect_uri')).toBe(
        'https://tunesync.example.org/api/auth/spotify/callback',
      );

      // Re-auth with a loopback redirectUri override (LAN NAS workflow)
      const reauthRes = await bundle.app.inject({
        method: 'GET',
        url: `/api/accounts/${created.account.id}/spotify/auth-url?redirectUri=${encodeURIComponent('http://127.0.0.1:3000/api/auth/spotify/callback')}`,
      });
      expect(reauthRes.statusCode).toBe(200);
      const reauthBody = reauthRes.json();
      expect(reauthBody.redirectUri).toBe('http://127.0.0.1:3000/api/auth/spotify/callback');
      const reauthUrl = new URL(reauthBody.authUrl);
      const state = reauthUrl.searchParams.get('state')!;
      expect(state).toBeTruthy();

      // Mock Spotify token exchange + /v1/me profile check
      const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
        const url = String(input);
        if (url === 'https://accounts.spotify.com/api/token') {
          return new Response(
            JSON.stringify({
              access_token: 'mock_sp_access',
              refresh_token: 'mock_sp_refresh',
              expires_in: 3600,
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        if (url === 'https://api.spotify.com/v1/me') {
          return new Response(
            JSON.stringify({ display_name: 'LAN User', country: 'US' }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        throw new Error(`Unexpected fetch URL: ${url}`);
      });

      // Complete via manual callback URL paste (as a NAS user pasting from 127.0.0.1 address bar)
      const manualRes = await bundle.app.inject({
        method: 'POST',
        url: '/api/auth/spotify/manual-callback',
        payload: {
          callbackUrl: `http://127.0.0.1:3000/api/auth/spotify/callback?code=auth_code_999&state=${encodeURIComponent(state)}`,
        },
      });
      expect(manualRes.statusCode).toBe(200);
      const manualBody = manualRes.json();
      expect(manualBody.ok).toBe(true);
      expect(manualBody.account.healthStatus).toBe('ACTIVE');
      expect(manualBody.account.oauthRedirectUri).toBe(
        'http://127.0.0.1:3000/api/auth/spotify/callback',
      );
      expect(fetchMock).toHaveBeenCalled();
    } finally {
      await bundle.app.close();
      bundle.ctx.sqlite.close();
    }
  });

  it('rejects insecure HTTP Spotify redirect URIs, sanitizes insecure env overrides, and auto-heals legacy accounts on reauth', async () => {
    delete process.env.PUBLIC_BASE_URL;
    delete process.env.SPOTIFY_REDIRECT_URI;

    const dataDir = makeDataDir();
    const bundle = await buildServer({ dataDir, enableScheduler: false });
    try {
      // 1. Explicit http://localhost is rejected with clear redirect_uri: Insecure explanation
      const localhostErr = await bundle.app.inject({
        method: 'POST',
        url: '/api/accounts/spotify',
        payload: {
          displayName: 'Bad Localhost Spotify',
          clientId: 'spotify_client_1234567890abcdef',
          redirectUri: 'http://localhost:3000/api/auth/spotify/callback',
        },
      });
      expect(localhostErr.statusCode).toBe(400);
      expect(localhostErr.json().error).toContain('redirect_uri: Insecure');

      // 2. Explicit plain HTTP LAN IP is rejected with clear guidance
      const lanErr = await bundle.app.inject({
        method: 'POST',
        url: '/api/accounts/spotify',
        payload: {
          displayName: 'Bad LAN Spotify',
          clientId: 'spotify_client_1234567890abcdef',
          redirectUri: 'http://192.168.1.50:3000/api/auth/spotify/callback',
        },
      });
      expect(lanErr.statusCode).toBe(400);
      expect(lanErr.json().error).toContain('redirect_uri: Insecure');

      // 3. Insecure SPOTIFY_REDIRECT_URI env overrides are auto-sanitized instead of breaking Spotify
      process.env.SPOTIFY_REDIRECT_URI = 'http://localhost:3456/api/auth/spotify/callback';
      const envLocalhostRes = await bundle.app.inject({
        method: 'GET',
        url: '/api/accounts/oauth-config',
      });
      expect(envLocalhostRes.json().callbacks.spotify).toBe(
        'http://127.0.0.1:3456/api/auth/spotify/callback',
      );

      process.env.SPOTIFY_REDIRECT_URI = 'http://192.168.1.50:3000/api/auth/spotify/callback';
      const envLanRes = await bundle.app.inject({
        method: 'GET',
        url: '/api/accounts/oauth-config',
        headers: { host: '192.168.1.50:3000' },
      });
      expect(envLanRes.json().callbacks.spotify).toBe(
        'http://127.0.0.1:3000/api/auth/spotify/callback',
      );
      delete process.env.SPOTIFY_REDIRECT_URI;

      // 4. Legacy DB account with saved insecure HTTP LAN redirectUri auto-heals on re-auth
      bundle.ctx.db
        .insert(platformAccounts)
        .values({
          id: 'legacy_sp_lan',
          userId: 'default',
          platform: 'spotify',
          displayName: 'Legacy LAN Spotify',
          storefront: null,
          authMode: 'pkce',
          credentialsEncrypted: encryptJson(
            {
              clientId: 'spotify_client_1234567890abcdef',
              redirectUri: 'http://192.168.1.50:3000/api/auth/spotify/callback',
            },
            dataDir,
          ),
          healthStatus: 'EXPIRED',
          createdAt: Date.now(),
        })
        .run();

      const healedRes = await bundle.app.inject({
        method: 'GET',
        url: '/api/accounts/legacy_sp_lan/spotify/auth-url',
        headers: { host: '192.168.1.50:3000' },
      });
      expect(healedRes.statusCode).toBe(200);
      expect(healedRes.json().redirectUri).toBe('http://127.0.0.1:3000/api/auth/spotify/callback');
      const healedAuthUrl = new URL(healedRes.json().authUrl);
      expect(healedAuthUrl.searchParams.get('redirect_uri')).toBe(
        'http://127.0.0.1:3000/api/auth/spotify/callback',
      );
    } finally {
      await bundle.app.close();
      bundle.ctx.sqlite.close();
    }
  });

  it('supports Spotify Liked Songs (list, read, 2026 /me/library add/remove, and 403 re-auth guidance)', async () => {
    // 1. OAuth PKCE scopes include user-library-read and user-library-modify
    const { authUrl } = createSpotifyPkceAuthUrl(
      'acc_sp',
      'client_id_123',
      'http://127.0.0.1:3000/api/auth/spotify/callback',
    );
    const scopes = (new URL(authUrl).searchParams.get('scope') ?? '').split(' ');
    expect(scopes).toContain('user-library-read');
    expect(scopes).toContain('user-library-modify');

    // 2. Collection URL / alias normalization
    expect(extractSpotifyPlaylistId('https://open.spotify.com/collection/tracks')).toBe(
      SPOTIFY_LIKED_SONGS_PLAYLIST_ID,
    );
    expect(extractSpotifyPlaylistId('spotify:liked_songs')).toBe(SPOTIFY_LIKED_SONGS_PLAYLIST_ID);

    // 3. listUserPlaylists, getPlaylistTracks, addTracks, removeTracks
    const adapter = new SpotifyAdapter();
    const account: AccountContext<SpotifyCredentials> = {
      id: 'acc_sp_liked',
      platform: 'spotify',
      displayName: 'My Spotify',
      storefront: 'US',
      authMode: 'pkce',
      credentials: {
        clientId: 'client_id_123',
        redirectUri: 'http://127.0.0.1:3000/api/auth/spotify/callback',
        accessToken: 'valid_token',
        refreshToken: 'valid_refresh',
        expiresAt: Date.now() + 3600_000,
        market: 'US',
        userId: 'u1',
      },
    };

    const calls: Array<{ method: string; url: string }> = [];
    let simulateForbidden = false;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      const method = (init?.method ?? 'GET').toUpperCase();
      calls.push({ method, url });

      if (url.includes('/v1/me/tracks') && simulateForbidden) {
        return new Response(JSON.stringify({ error: { status: 403, message: 'Insufficient client scope' } }), {
          status: 403,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/v1/me/tracks?limit=1')) {
        return new Response(
          JSON.stringify({
            total: 2,
            items: [{ added_at: '2026-12-13T00:00:00Z', track: { id: 'sp_liked_1' } }],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      if (url.includes('/v1/me/tracks?limit=50')) {
        return new Response(
          JSON.stringify({
            total: 2,
            items: [
              {
                added_at: '2026-12-13T00:00:00Z',
                track: {
                  id: 'sp_liked_1',
                  name: '晴天',
                  artists: [{ name: '周杰伦' }],
                  album: { name: '叶惠美' },
                  duration_ms: 269000,
                },
              },
              {
                added_at: '2026-12-12T00:00:00Z',
                track: {
                  id: 'sp_liked_2',
                  name: '夜曲',
                  artists: [{ name: '周杰伦' }],
                  album: { name: '十一月的萧邦' },
                  duration_ms: 226000,
                },
              },
            ],
            next: null,
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      if (url.includes('/v1/me/playlists')) {
        return new Response(
          JSON.stringify({
            items: [
              {
                id: 'pl_regular_1',
                name: 'My Roadtrip',
                owner: { id: 'u1', display_name: 'Me' },
                tracks: { total: 10 },
              },
            ],
            next: null,
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      if (url.includes('/v1/me/library?uris=')) {
        return new Response('', { status: 200 });
      }
      return new Response('{}', { status: 404 });
    });

    const playlists = await adapter.listUserPlaylists(account);
    expect(playlists[0]).toMatchObject({
      id: SPOTIFY_LIKED_SONGS_PLAYLIST_ID,
      trackCount: 2,
      editable: true,
    });
    expect(playlists[1]?.id).toBe('pl_regular_1');

    const likedTracks = await adapter.getPlaylistTracks(account, SPOTIFY_LIKED_SONGS_PLAYLIST_ID);
    expect(likedTracks.map((t) => `${t.trackId}:${t.title}`)).toEqual([
      'sp_liked_1:晴天',
      'sp_liked_2:夜曲',
    ]);

    await adapter.addTracks(account, SPOTIFY_LIKED_SONGS_PLAYLIST_ID, ['sp_new_1', 'spotify:track:sp_new_2']);
    expect(
      calls.some(
        (c) =>
          c.method === 'PUT' &&
          c.url.includes('/v1/me/library?uris=') &&
          decodeURIComponent(c.url).includes('spotify:track:sp_new_1,spotify:track:sp_new_2'),
      ),
    ).toBe(true);

    await adapter.removeTracks(account, SPOTIFY_LIKED_SONGS_PLAYLIST_ID, ['sp_liked_1']);
    expect(
      calls.some(
        (c) =>
          c.method === 'DELETE' &&
          c.url.includes('/v1/me/library?uris=') &&
          decodeURIComponent(c.url).includes('spotify:track:sp_liked_1'),
      ),
    ).toBe(true);

    // 4. Legacy token missing user-library-read scope returns clear re-auth guidance
    simulateForbidden = true;
    await expect(
      adapter.getPlaylistTracks(account, SPOTIFY_LIKED_SONGS_PLAYLIST_ID),
    ).rejects.toThrow(/重新授权/);
  });
});
