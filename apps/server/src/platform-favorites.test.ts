import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  APPLE_MUSIC_FAVORITE_SONGS_PLAYLIST_ID,
  APPLE_MUSIC_LIBRARY_SONGS_PLAYLIST_ID,
  AppleMusicAdapter,
  createTidalPkceAuthUrl,
  JELLYFIN_FAVORITES_PLAYLIST_ID,
  JellyfinAdapter,
  NAVIDROME_STARRED_PLAYLIST_ID,
  NavidromeAdapter,
  PLEX_FAVORITES_PLAYLIST_ID,
  PlexAdapter,
  QOBUZ_FAVORITE_TRACKS_PLAYLIST_ID,
  QobuzAdapter,
  TIDAL_FAVORITE_TRACKS_PLAYLIST_ID,
  TidalAdapter,
  type AccountContext,
  type AppleMusicCredentials,
  type JellyfinCredentials,
  type NavidromeCredentials,
  type PlexCredentials,
  type QobuzCredentials,
  type TidalCredentials,
} from './adapters/index.js';

describe('Platform Favorite / Liked Songs Virtual Playlists', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('supports Apple Music Favorite Songs and Library Songs (list, read, add, remove)', async () => {
    const adapter = new AppleMusicAdapter();
    const account: AccountContext<AppleMusicCredentials> = {
      id: 'acc_am',
      platform: 'apple_music',
      displayName: 'My Apple Music',
      storefront: 'cn',
      authMode: 'web_token',
      credentials: {
        authMode: 'web_token',
        developerToken: 'dev_tok',
        mediaUserToken: 'user_tok',
        storefront: 'cn',
        preferredLocale: 'zh-Hans-CN',
      },
    };

    const calls: Array<{ method: string; url: string }> = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      const method = (init?.method ?? 'GET').toUpperCase();
      calls.push({ method, url });

      if (url.includes('/me/library/songs') && url.includes('filter%5BinFavorites%5D=true')) {
        return new Response(
          JSON.stringify({
            meta: { total: 1 },
            data: [
              {
                id: 'i.fav1',
                attributes: {
                  name: '哎呀',
                  artistName: '李荣浩',
                  albumName: '李荣浩',
                  durationInMillis: 295916,
                  inFavorites: true,
                  playParams: { catalogId: '943568901' },
                },
              },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      if (url.includes('/me/library/songs') && url.includes('filter[inFavorites]=true')) {
        return new Response(
          JSON.stringify({
            meta: { total: 1 },
            data: [
              {
                id: 'i.fav1',
                attributes: {
                  name: '哎呀',
                  artistName: '李荣浩',
                  albumName: '李荣浩',
                  durationInMillis: 295916,
                  inFavorites: true,
                  playParams: { catalogId: '943568901' },
                },
              },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      if (url.includes('/me/library/songs')) {
        return new Response(
          JSON.stringify({
            meta: { total: 2 },
            data: [
              {
                id: 'i.lib1',
                attributes: {
                  name: '贝加尔湖畔',
                  artistName: '李健',
                  albumName: '依然',
                  durationInMillis: 245600,
                  playParams: { catalogId: '999001' },
                },
              },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      if (url.includes('/me/library/playlists')) {
        return new Response(
          JSON.stringify({
            data: [{ id: 'p.abc', attributes: { name: 'My Mix', canEdit: true } }],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      if (url.includes('/me/favorites')) {
        const parsedUrl = new URL(url);
        const songIds = (parsedUrl.searchParams.get('ids[songs]') ?? '').split(',').filter(Boolean);
        const libIds = (parsedUrl.searchParams.get('ids[library-songs]') ?? '').split(',').filter(Boolean);
        if (songIds.length + libIds.length !== 1) {
          return new Response(
            JSON.stringify({
              errors: [{ id: 'ERR', code: '40005', status: '400', detail: 'Please provide a single (1) id' }],
            }),
            { status: 400, headers: { 'content-type': 'application/json' } },
          );
        }
        return new Response('', { status: 202 });
      }
      if (url.includes('/me/library?')) {
        return new Response('', { status: 202 });
      }
      return new Response('{}', { status: 404 });
    });

    const playlists = await adapter.listUserPlaylists(account);
    expect(playlists.map((p) => p.id)).toEqual([
      APPLE_MUSIC_FAVORITE_SONGS_PLAYLIST_ID,
      APPLE_MUSIC_LIBRARY_SONGS_PLAYLIST_ID,
      'p.abc',
    ]);
    expect(playlists[0]).toMatchObject({ editable: true, trackCount: 1 });
    expect(playlists[1]).toMatchObject({ editable: true, trackCount: 2 });

    const favTracks = await adapter.getPlaylistTracks(account, APPLE_MUSIC_FAVORITE_SONGS_PLAYLIST_ID);
    expect(favTracks.map((t) => `${t.trackId}:${t.title}`)).toEqual(['943568901:哎呀']);

    const libTracks = await adapter.getPlaylistTracks(account, APPLE_MUSIC_LIBRARY_SONGS_PLAYLIST_ID);
    expect(libTracks.map((t) => `${t.trackId}:${t.title}`)).toEqual(['999001:贝加尔湖畔']);

    // Multi-track favorites add must split into 1 ID per POST /me/favorites request
    await adapter.addTracks(account, APPLE_MUSIC_FAVORITE_SONGS_PLAYLIST_ID, ['123456', '654321', 'i.lib99']);
    const favPostCalls = calls.filter((c) => c.method === 'POST' && c.url.includes('/me/favorites?'));
    expect(favPostCalls).toHaveLength(3);
    expect(decodeURIComponent(favPostCalls[0]!.url)).toContain('ids[songs]=123456');
    expect(decodeURIComponent(favPostCalls[1]!.url)).toContain('ids[songs]=654321');
    expect(decodeURIComponent(favPostCalls[2]!.url)).toContain('ids[library-songs]=i.lib99');

    // Multi-track favorites remove must split into 1 ID per DELETE /me/favorites request
    await adapter.removeTracks(account, APPLE_MUSIC_FAVORITE_SONGS_PLAYLIST_ID, ['123456', 'i.lib99']);
    const favDeleteCalls = calls.filter((c) => c.method === 'DELETE' && c.url.includes('/me/favorites?'));
    expect(favDeleteCalls).toHaveLength(2);
    expect(decodeURIComponent(favDeleteCalls[0]!.url)).toContain('ids[songs]=123456');
    expect(decodeURIComponent(favDeleteCalls[1]!.url)).toContain('ids[library-songs]=i.lib99');

    // /me/library still batches multiple IDs into a single POST request
    await adapter.addTracks(account, APPLE_MUSIC_LIBRARY_SONGS_PLAYLIST_ID, ['789012', '789013']);
    const libPostCalls = calls.filter((c) => c.method === 'POST' && c.url.includes('/me/library?'));
    expect(libPostCalls).toHaveLength(1);
    expect(decodeURIComponent(libPostCalls[0]!.url)).toContain('ids[songs]=789012,789013');

    await expect(
      adapter.removeTracks(account, APPLE_MUSIC_LIBRARY_SONGS_PLAYLIST_ID, ['789012']),
    ).rejects.toThrow(/APPEND_ONLY/);
  });

  it('handles Apple Music /me/favorites storefront equivalent remapping, null fallback, and same-ID guard', async () => {
    const adapter = new AppleMusicAdapter();
    const account: AccountContext<AppleMusicCredentials> = {
      id: 'acc_am_eq',
      platform: 'apple_music',
      displayName: 'Apple Music CN',
      storefront: 'cn',
      authMode: 'cookie',
      credentials: {
        authMode: 'web_token',
        developerToken: 'dev-token',
        mediaUserToken: 'mut-token',
        storefront: 'cn',
        preferredLocale: 'zh-Hans-CN',
      },
    };

    // Case 1: Cross-region SG ID remaps to CN equivalent and succeeds with a single ID
    const remapCalls: string[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      remapCalls.push(url);
      if (url.includes('/me/favorites?') && decodeURIComponent(url).includes('ids[songs]=sg_111')) {
        return new Response(JSON.stringify({ errors: [{ code: '40001', detail: 'Not available' }] }), {
          status: 400,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/catalog/cn/songs?filter[equivalents]=')) {
        return new Response(JSON.stringify({ data: [{ id: 'cn_222' }, { id: 'cn_333' }] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/me/favorites?') && decodeURIComponent(url).includes('ids[songs]=cn_222')) {
        return new Response('', { status: 202 });
      }
      return new Response('{}', { status: 400 });
    });

    await adapter.addTracks(account, APPLE_MUSIC_FAVORITE_SONGS_PLAYLIST_ID, ['sg_111']);
    expect(remapCalls.some((u) => decodeURIComponent(u).includes('ids[songs]=cn_222'))).toBe(true);
    expect(remapCalls.some((u) => decodeURIComponent(u).includes('cn_333'))).toBe(false);

    // Case 2: resolveStorefrontEquivalentIds fails (returns null) -> rethrows original HTTP 400, NOT fake copyright error
    vi.restoreAllMocks();
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes('/me/favorites?')) {
        return new Response('Upstream bad request', { status: 400 });
      }
      if (url.includes('/catalog/cn/songs?filter[equivalents]=')) {
        throw new Error('ECONNRESET');
      }
      return new Response('{}', { status: 500 });
    });

    await expect(
      adapter.addTracks(account, APPLE_MUSIC_FAVORITE_SONGS_PLAYLIST_ID, ['sg_999']),
    ).rejects.toThrow(/HTTP 400/);

    // Case 3: resolveStorefrontEquivalentIds returns identical ID (sameSet) -> does NOT retry duplicate POST
    vi.restoreAllMocks();
    let favPostCount = 0;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes('/me/favorites?')) {
        favPostCount += 1;
        return new Response('Bad request', { status: 400 });
      }
      if (url.includes('/catalog/cn/songs?filter[equivalents]=')) {
        return new Response(JSON.stringify({ data: [{ id: 'cn_777' }] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response('{}', { status: 500 });
    });

    await expect(
      adapter.addTracks(account, APPLE_MUSIC_FAVORITE_SONGS_PLAYLIST_ID, ['cn_777']),
    ).rejects.toThrow(/HTTP 400/);
    expect(favPostCount).toBe(1);
  });

  it('supports Tidal Favorite Tracks (scopes, list, read, add, remove)', async () => {
    const { authUrl } = createTidalPkceAuthUrl(
      'acc_td',
      'td_client',
      'http://127.0.0.1:3000/api/auth/tidal/callback',
    );
    const scopes = (new URL(authUrl).searchParams.get('scope') ?? '').split(' ');
    expect(scopes).toContain('collection.read');
    expect(scopes).toContain('collection.write');

    const adapter = new TidalAdapter();
    const account: AccountContext<TidalCredentials> = {
      id: 'acc_td',
      platform: 'tidal',
      displayName: 'My Tidal',
      storefront: 'HK',
      authMode: 'oauth',
      credentials: {
        mode: 'oauth',
        clientId: 'td_client',
        accessToken: 'td_access',
        refreshToken: 'td_refresh',
        expiresAt: Date.now() + 3600_000,
        userId: '182996190',
        countryCode: 'HK',
      },
    };

    const calls: Array<{ method: string; url: string; body?: string }> = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      const method = (init?.method ?? 'GET').toUpperCase();
      const body = init?.body ? String(init.body) : undefined;
      calls.push({ method, url, body });

      if (url.includes('/userCollectionTracks/182996190/relationships/items')) {
        if (method === 'GET') {
          return new Response(
            JSON.stringify({
              data: [{ id: '9001', type: 'tracks' }],
              included: [
                {
                  id: '9001',
                  type: 'tracks',
                  attributes: { title: '稻香', duration: 'PT3M43S', isrc: 'TWK970800101' },
                  relationships: { artists: { data: [{ id: 'art1', type: 'artists' }] } },
                },
                { id: 'art1', type: 'artists', attributes: { name: '周杰伦' } },
              ],
            }),
            { status: 200, headers: { 'content-type': 'application/vnd.api+json' } },
          );
        }
        return new Response(null, { status: 204 });
      }
      if (url.includes('/playlists?filter')) {
        return new Response(JSON.stringify({ data: [] }), {
          status: 200,
          headers: { 'content-type': 'application/vnd.api+json' },
        });
      }
      return new Response('{}', { status: 404 });
    });

    const playlists = await adapter.listUserPlaylists(account);
    expect(playlists[0]?.id).toBe(TIDAL_FAVORITE_TRACKS_PLAYLIST_ID);

    const tracks = await adapter.getPlaylistTracks(account, TIDAL_FAVORITE_TRACKS_PLAYLIST_ID);
    expect(tracks.map((t) => `${t.trackId}:${t.title}`)).toEqual(['9001:稻香']);

    await adapter.addTracks(account, TIDAL_FAVORITE_TRACKS_PLAYLIST_ID, ['9002']);
    expect(
      calls.some(
        (c) =>
          c.method === 'POST' &&
          c.url.includes('/userCollectionTracks/182996190/relationships/items') &&
          c.body?.includes('"9002"'),
      ),
    ).toBe(true);

    await adapter.removeTracks(account, TIDAL_FAVORITE_TRACKS_PLAYLIST_ID, ['9001']);
    expect(
      calls.some(
        (c) =>
          c.method === 'DELETE' &&
          c.url.includes('/userCollectionTracks/182996190/relationships/items') &&
          c.body?.includes('"9001"'),
      ),
    ).toBe(true);
  });

  it('supports Qobuz Favorite Tracks (list, read, add, remove)', async () => {
    const adapter = new QobuzAdapter();
    const account: AccountContext<QobuzCredentials> = {
      id: 'acc_qb',
      platform: 'qobuz',
      displayName: 'My Qobuz',
      storefront: 'US',
      authMode: 'token',
      credentials: {
        mode: 'token',
        appId: 'app_1',
        userAuthToken: 'tok_1',
      },
    };

    const calls: string[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      calls.push(url);
      if (url.includes('/favorite/getUserFavorites')) {
        return new Response(
          JSON.stringify({
            tracks: {
              total: 1,
              items: [
                {
                  id: 5511,
                  title: '七里香',
                  duration: 299,
                  performer: { name: '周杰伦' },
                  album: { title: '七里香' },
                },
              ],
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      if (url.includes('/playlist/getUserPlaylists')) {
        return new Response(JSON.stringify({ playlists: { total: 0, items: [] } }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/favorite/create') || url.includes('/favorite/delete')) {
        return new Response(JSON.stringify({ status: 'success' }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response('{}', { status: 404 });
    });

    const playlists = await adapter.listUserPlaylists(account);
    expect(playlists[0]).toMatchObject({
      id: QOBUZ_FAVORITE_TRACKS_PLAYLIST_ID,
      trackCount: 1,
      editable: true,
    });

    const tracks = await adapter.getPlaylistTracks(account, QOBUZ_FAVORITE_TRACKS_PLAYLIST_ID);
    expect(tracks.map((t) => `${t.trackId}:${t.title}`)).toEqual(['5511:七里香']);

    await adapter.addTracks(account, QOBUZ_FAVORITE_TRACKS_PLAYLIST_ID, ['5512']);
    expect(calls.some((u) => u.includes('/favorite/create?track_ids=5512'))).toBe(true);

    await adapter.removeTracks(account, QOBUZ_FAVORITE_TRACKS_PLAYLIST_ID, ['5511']);
    expect(calls.some((u) => u.includes('/favorite/delete?track_ids=5511'))).toBe(true);
  });

  it('supports Navidrome Starred, Jellyfin Favorites, and Plex Rated 4+ Favorites', async () => {
    // 1. Navidrome
    const navAdapter = new NavidromeAdapter();
    const navAccount: AccountContext<NavidromeCredentials> = {
      id: 'acc_nav',
      platform: 'navidrome',
      displayName: 'Navidrome',
      storefront: null,
      authMode: 'subsonic_token',
      credentials: { serverUrl: 'http://nav.local:4533', username: 'u', password: 'p' },
    };
    const calls: Array<{ method: string; url: string }> = [];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      const method = (init?.method ?? 'GET').toUpperCase();
      calls.push({ method, url });

      // Navidrome
      if (url.includes('getStarred2.view')) {
        return new Response(
          JSON.stringify({
            'subsonic-response': {
              status: 'ok',
              starred2: { song: [{ id: 'ns1', title: '晴天', artist: '周杰伦', duration: 269 }] },
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      if (url.includes('getPlaylists.view')) {
        return new Response(
          JSON.stringify({ 'subsonic-response': { status: 'ok', playlists: { playlist: [] } } }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      if (url.includes('star.view') || url.includes('unstar.view')) {
        return new Response(JSON.stringify({ 'subsonic-response': { status: 'ok' } }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }

      // Jellyfin
      if (url.includes('jf.local') && url.includes('Filters=IsFavorite')) {
        return new Response(
          JSON.stringify({
            TotalRecordCount: 1,
            Items: [{ Id: 'jf1', Name: '十年', Artists: ['陈奕迅'], RunTimeTicks: 2050000000 }],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      if (url.includes('jf.local') && url.includes('IncludeItemTypes=Playlist')) {
        return new Response(JSON.stringify({ TotalRecordCount: 0, Items: [] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('jf.local') && url.includes('/FavoriteItems/')) {
        return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
      }

      // Plex
      if (url.includes('plex.local') && url.includes('/library/sections/3/all')) {
        return new Response(
          JSON.stringify({
            MediaContainer: {
              totalSize: 1,
              size: 1,
              Metadata: [
                { ratingKey: 'px1', title: '夜曲', grandparentTitle: '周杰伦', duration: 226000 },
              ],
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      if (url.includes('plex.local') && url.includes('/playlists?playlistType=audio')) {
        return new Response(JSON.stringify({ MediaContainer: { Metadata: [] } }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('plex.local') && url.includes('/:/rate')) {
        return new Response('', { status: 200 });
      }
      return new Response('{}', { status: 404 });
    });

    const navPls = await navAdapter.listUserPlaylists(navAccount);
    expect(navPls[0]).toMatchObject({ id: NAVIDROME_STARRED_PLAYLIST_ID, trackCount: 1 });
    const navTracks = await navAdapter.getPlaylistTracks(navAccount, NAVIDROME_STARRED_PLAYLIST_ID);
    expect(navTracks.map((t) => t.trackId)).toEqual(['ns1']);
    await navAdapter.addTracks(navAccount, NAVIDROME_STARRED_PLAYLIST_ID, ['ns2']);
    await navAdapter.removeTracks(navAccount, NAVIDROME_STARRED_PLAYLIST_ID, ['ns1']);
    expect(calls.some((c) => c.url.includes('star.view') && c.url.includes('id=ns2'))).toBe(true);
    expect(calls.some((c) => c.url.includes('unstar.view') && c.url.includes('id=ns1'))).toBe(true);

    // 2. Jellyfin
    const jfAdapter = new JellyfinAdapter();
    const jfAccount: AccountContext<JellyfinCredentials> = {
      id: 'acc_jf',
      platform: 'jellyfin',
      displayName: 'Jellyfin',
      storefront: null,
      authMode: 'api_key',
      credentials: { serverUrl: 'http://jf.local:8096', apiKey: 'k', userId: 'u1' },
    };
    const jfPls = await jfAdapter.listUserPlaylists(jfAccount);
    expect(jfPls[0]).toMatchObject({ id: JELLYFIN_FAVORITES_PLAYLIST_ID, trackCount: 1 });
    const jfTracks = await jfAdapter.getPlaylistTracks(jfAccount, JELLYFIN_FAVORITES_PLAYLIST_ID);
    expect(jfTracks.map((t) => t.trackId)).toEqual(['jf1']);
    await jfAdapter.addTracks(jfAccount, JELLYFIN_FAVORITES_PLAYLIST_ID, ['jf2']);
    await jfAdapter.removeTracks(jfAccount, JELLYFIN_FAVORITES_PLAYLIST_ID, ['jf1']);
    expect(calls.some((c) => c.method === 'POST' && c.url.includes('/FavoriteItems/jf2'))).toBe(true);
    expect(calls.some((c) => c.method === 'DELETE' && c.url.includes('/FavoriteItems/jf1'))).toBe(true);

    // 3. Plex
    const plexAdapter = new PlexAdapter();
    const plexAccount: AccountContext<PlexCredentials> = {
      id: 'acc_px',
      platform: 'plex',
      displayName: 'Plex',
      storefront: null,
      authMode: 'token',
      credentials: {
        serverUrl: 'http://plex.local:32400',
        token: 'ptok',
        musicSectionId: '3',
        machineIdentifier: 'mach-1',
      },
    };
    const plexPls = await plexAdapter.listUserPlaylists(plexAccount);
    expect(plexPls[0]).toMatchObject({ id: PLEX_FAVORITES_PLAYLIST_ID, trackCount: 1 });
    const plexTracks = await plexAdapter.getPlaylistTracks(plexAccount, PLEX_FAVORITES_PLAYLIST_ID);
    expect(plexTracks.map((t) => t.trackId)).toEqual(['px1']);
    await plexAdapter.addTracks(plexAccount, PLEX_FAVORITES_PLAYLIST_ID, ['px2']);
    await plexAdapter.removeTracks(plexAccount, PLEX_FAVORITES_PLAYLIST_ID, ['px1']);
    expect(calls.some((c) => c.method === 'PUT' && c.url.includes('/:/rate?key=px2') && c.url.includes('rating=10'))).toBe(true);
    expect(calls.some((c) => c.method === 'PUT' && c.url.includes('/:/rate?key=px1') && c.url.includes('rating=-1'))).toBe(true);
  });
});
