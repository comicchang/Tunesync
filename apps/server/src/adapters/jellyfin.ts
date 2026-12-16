import type { CanonicalTrack, PlaylistSummary } from '@tunesync/shared';
import { BoundedMap } from '../core/bounded-map.js';
import { toSimplifiedChinese } from '../core/classifier/rules.js';
import {
  chunkArray,
  computeTrackListFingerprint,
  fetchWithRetry,
  type AccountContext,
  type AuthHealth,
  type JellyfinCredentials,
  type MusicPlatformAdapter,
  type SearchQuery,
} from './base.js';

interface JellyfinUser {
  Id?: string;
  Name?: string;
  Policy?: {
    IsAdministrator?: boolean;
  };
}

interface JellyfinAuthResponse {
  AccessToken?: string;
  User?: JellyfinUser;
}

interface JellyfinSystemInfo {
  ServerName?: string;
  Version?: string;
  ProductName?: string;
}

interface JellyfinItem {
  Id?: string;
  Name?: string;
  PlaylistItemId?: string;
  Artists?: string[];
  ArtistItems?: Array<{ Id?: string; Name?: string }>;
  AlbumArtist?: string;
  Album?: string;
  ProductionYear?: number;
  RunTimeTicks?: number;
  ChildCount?: number;
  Overview?: string;
  ProviderIds?: Record<string, string | undefined>;
}

interface JellyfinItemsResponse {
  Items?: JellyfinItem[];
  TotalRecordCount?: number;
}

export const JELLYFIN_FAVORITES_PLAYLIST_ID = 'jellyfin:favorites';

export function isJellyfinFavoritesId(playlistId: string): boolean {
  const lower = playlistId.trim().toLowerCase();
  return lower === JELLYFIN_FAVORITES_PLAYLIST_ID || lower === 'favorites';
}

export function normalizeJellyfinServerUrl(raw: string): string {
  return raw.trim().replace(/\/+$/, '');
}

function buildMediaBrowserAuthHeader(token?: string): string {
  const base =
    'MediaBrowser Client="Tunesync", Device="Server", DeviceId="tunesync-server", Version="1.0.0"';
  return token ? `${base}, Token="${token}"` : base;
}

function buildAuthHeaders(token: string): Record<string, string> {
  return {
    Authorization: buildMediaBrowserAuthHeader(token),
    'X-Emby-Token': token,
    Accept: 'application/json',
  };
}

function extractJellyfinIsrc(providerIds?: Record<string, string | undefined>): string | undefined {
  if (!providerIds) return undefined;
  for (const [k, v] of Object.entries(providerIds)) {
    if (k.toLowerCase() === 'isrc' && typeof v === 'string' && v.trim()) {
      return v.trim();
    }
  }
  return undefined;
}

export function mapJellyfinAudioItem(item: JellyfinItem): CanonicalTrack | null {
  const trackId = typeof item.Id === 'string' ? item.Id.trim() : '';
  const title = typeof item.Name === 'string' ? item.Name.trim() : '';
  if (!trackId || !title) return null;

  let artists: string[] = [];
  if (Array.isArray(item.Artists) && item.Artists.length > 0) {
    artists = item.Artists.map((a) => a.trim()).filter(Boolean);
  } else if (Array.isArray(item.ArtistItems) && item.ArtistItems.length > 0) {
    artists = item.ArtistItems.map((a) => a.Name?.trim() ?? '').filter(Boolean);
  } else if (typeof item.AlbumArtist === 'string' && item.AlbumArtist.trim()) {
    artists = [item.AlbumArtist.trim()];
  }

  return {
    platform: 'jellyfin',
    trackId,
    title,
    artists,
    album: typeof item.Album === 'string' && item.Album.trim() ? item.Album.trim() : undefined,
    releaseDate:
      typeof item.ProductionYear === 'number' && Number.isFinite(item.ProductionYear)
        ? String(item.ProductionYear)
        : undefined,
    durationMs:
      typeof item.RunTimeTicks === 'number' &&
      Number.isFinite(item.RunTimeTicks) &&
      item.RunTimeTicks >= 0
        ? Math.round(item.RunTimeTicks / 10_000)
        : undefined,
    isrc: extractJellyfinIsrc(item.ProviderIds),
  };
}

export class JellyfinAdapter implements MusicPlatformAdapter<JellyfinCredentials> {
  readonly platform = 'jellyfin' as const;

  // Cache playlistItemId lookup per playlistId -> trackId -> PlaylistItemId[]
  private readonly playlistEntryCache = new BoundedMap<string, Map<string, string[]>>(128);

  private async ensureAuth(
    account: AccountContext<JellyfinCredentials>,
  ): Promise<{ baseUrl: string; token: string; userId: string }> {
    const creds = account.credentials;
    const baseUrl = normalizeJellyfinServerUrl(creds.serverUrl ?? '');
    if (!baseUrl) {
      throw new Error('Jellyfin 缺少服务器地址');
    }

    let token = creds.apiKey?.trim() || '';
    let userId = creds.userId?.trim() || '';
    let mutated = false;

    if (!token) {
      const username = creds.username?.trim();
      const password = creds.password;
      if (!username || !password) {
        throw new Error('Jellyfin 缺少 API Key 或用户名密码');
      }

      const authRes = await fetchWithRetry(
        `${baseUrl}/Users/AuthenticateByName`,
        {
          method: 'POST',
          headers: {
            Authorization: buildMediaBrowserAuthHeader(),
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify({ Username: username, Pw: password }),
        },
        { retries: 1, timeoutMs: 15_000 },
      );

      if (!authRes.ok) {
        const text = await authRes.text().catch(() => '');
        throw new Error(
          `Jellyfin 用户名密码登录失败 (HTTP ${authRes.status}): ${text.slice(0, 160) || authRes.statusText}`,
        );
      }

      const authJson = (await authRes.json()) as JellyfinAuthResponse;
      if (!authJson.AccessToken) {
        throw new Error('Jellyfin 登录响应缺少 AccessToken');
      }
      token = authJson.AccessToken;
      userId = authJson.User?.Id?.trim() || userId;
      mutated = true;
    }

    if (!userId) {
      // Try /Users/Me first (works for non-admin user tokens on real Jellyfin servers)
      try {
        const meRes = await fetchWithRetry(
          `${baseUrl}/Users/Me`,
          {
            method: 'GET',
            headers: buildAuthHeaders(token),
          },
          { retries: 1, timeoutMs: 15_000 },
        );
        if (meRes.ok) {
          const me = (await meRes.json()) as JellyfinUser;
          if (me?.Id?.trim()) {
            userId = me.Id.trim();
            mutated = true;
          }
        } else {
          await meRes.arrayBuffer().catch(() => {});
        }
      } catch {
        // Fall through to admin /Users endpoint
      }
    }

    if (!userId) {
      const usersRes = await fetchWithRetry(
        `${baseUrl}/Users`,
        {
          method: 'GET',
          headers: buildAuthHeaders(token),
        },
        { retries: 2, timeoutMs: 15_000 },
      );

      if (!usersRes.ok) {
        const text = await usersRes.text().catch(() => '');
        throw new Error(
          `Jellyfin 获取用户列表失败 (HTTP ${usersRes.status}): ${text.slice(0, 160) || usersRes.statusText}`,
        );
      }

      const users = (await usersRes.json()) as JellyfinUser[];
      const preferred =
        (Array.isArray(users) ? users.find((u) => u.Policy?.IsAdministrator && u.Id) : undefined) ??
        (Array.isArray(users) ? users.find((u) => Boolean(u.Id)) : undefined);
      if (!preferred?.Id) {
        throw new Error('Jellyfin 服务器未返回可用用户，请手动填写 User ID');
      }
      userId = preferred.Id;
      mutated = true;
    }

    if (mutated) {
      // Never persist plaintext password once exchanged for an AccessToken (apiKey)
      const { password: _discardedPassword, ...restCreds } = creds;
      const updated: JellyfinCredentials = {
        ...restCreds,
        serverUrl: baseUrl,
        apiKey: token,
        userId,
      };
      account.credentials = updated;
      await account.onCredentialsUpdated?.(updated);
    }

    return { baseUrl, token, userId };
  }

  private async requestJson<R>(
    baseUrl: string,
    token: string,
    path: string,
    init: RequestInit = {},
  ): Promise<R> {
    const res = await fetchWithRetry(
      `${baseUrl}${path}`,
      {
        ...init,
        headers: {
          ...buildAuthHeaders(token),
          ...(init.headers as Record<string, string> | undefined),
        },
      },
      { retries: 2, timeoutMs: 15_000 },
    );

    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(
        `Jellyfin 请求失败 (HTTP ${res.status}): ${text.slice(0, 160) || res.statusText}`,
      );
    }

    if (res.status === 204) {
      return undefined as R;
    }
    const text = await res.text();
    if (!text.trim()) {
      return undefined as R;
    }
    return JSON.parse(text) as R;
  }

  async checkAuthHealth(account: AccountContext<JellyfinCredentials>): Promise<AuthHealth> {
    try {
      const { baseUrl, token, userId } = await this.ensureAuth(account);
      let info: JellyfinSystemInfo | undefined;

      // Verify auth via GET /Users/{userId} (works for BOTH admin and non-admin users on real Jellyfin!)
      try {
        await this.requestJson<JellyfinUser>(
          baseUrl,
          token,
          `/Users/${encodeURIComponent(userId)}`,
        );
      } catch (userErr) {
        const userMsg = userErr instanceof Error ? userErr.message : String(userErr);
        // Only fall back to /System/Info on 404 (e.g. minimal mock or custom proxy)
        if (!userMsg.includes('HTTP 404')) {
          throw userErr;
        }
        info = await this.requestJson<JellyfinSystemInfo>(baseUrl, token, '/System/Info');
      }

      // Best-effort server name/version from public endpoint first (never requires Admin)
      if (!info) {
        try {
          info = await this.requestJson<JellyfinSystemInfo>(
            baseUrl,
            token,
            '/System/Info/Public',
          );
        } catch {
          try {
            info = await this.requestJson<JellyfinSystemInfo>(baseUrl, token, '/System/Info');
          } catch {
            info = undefined;
          }
        }
      }

      const label = [info?.ServerName || info?.ProductName || 'Jellyfin', info?.Version]
        .filter(Boolean)
        .join(' ');
      return {
        status: 'ACTIVE',
        message: `Jellyfin 连接正常 (${label})`,
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return {
        status: 'EXPIRED',
        message: `Jellyfin 连接校验失败：${message}`,
      };
    }
  }

  async listUserPlaylists(account: AccountContext<JellyfinCredentials>): Promise<PlaylistSummary[]> {
    const { baseUrl, token, userId } = await this.ensureAuth(account);
    const playlists: PlaylistSummary[] = [];

    // Probe Jellyfin/Emby Favorite Songs (Filters=IsFavorite)
    try {
      const favParams = new URLSearchParams({
        IncludeItemTypes: 'Audio',
        Filters: 'IsFavorite',
        Recursive: 'true',
        Limit: '1',
      });
      const favData = await this.requestJson<JellyfinItemsResponse>(
        baseUrl,
        token,
        `/Users/${encodeURIComponent(userId)}/Items?${favParams.toString()}`,
      );
      if (favData && typeof favData.TotalRecordCount === 'number') {
        playlists.push({
          id: JELLYFIN_FAVORITES_PLAYLIST_ID,
          name: '收藏歌曲 (Favorite Songs)',
          description: 'Jellyfin / Emby Favorite Audio Tracks',
          trackCount: favData.TotalRecordCount,
          editable: true,
        });
      }
    } catch {
      // Best-effort: skip if mock or endpoint unavailable
    }

    const params = new URLSearchParams({
      IncludeItemTypes: 'Playlist',
      Recursive: 'true',
      Fields: 'ChildCount',
    });
    const data = await this.requestJson<JellyfinItemsResponse>(
      baseUrl,
      token,
      `/Users/${encodeURIComponent(userId)}/Items?${params.toString()}`,
    );

    for (const item of (data?.Items ?? []).filter((it) => Boolean(it.Id))) {
      playlists.push({
        id: String(item.Id),
        name: String(item.Name ?? ''),
        description: item.Overview?.trim() || undefined,
        trackCount: typeof item.ChildCount === 'number' ? item.ChildCount : undefined,
        editable: true,
      });
    }

    return playlists;
  }

  async getPlaylistFingerprint(
    account: AccountContext<JellyfinCredentials>,
    playlistId: string,
  ): Promise<string | null> {
    const tracks = await this.getPlaylistTracks(account, playlistId);
    return computeTrackListFingerprint(tracks.map((t) => t.trackId));
  }

  async getPlaylistTracks(
    account: AccountContext<JellyfinCredentials>,
    playlistId: string,
  ): Promise<CanonicalTrack[]> {
    const { baseUrl, token, userId } = await this.ensureAuth(account);

    if (isJellyfinFavoritesId(playlistId)) {
      const pageSize = 200;
      let startIndex = 0;
      const tracks: CanonicalTrack[] = [];
      while (true) {
        const params = new URLSearchParams({
          IncludeItemTypes: 'Audio',
          Filters: 'IsFavorite',
          Recursive: 'true',
          Fields: 'ProviderIds,RunTimeTicks,ProductionYear,Artists,AlbumArtist',
          StartIndex: String(startIndex),
          Limit: String(pageSize),
        });
        const data = await this.requestJson<JellyfinItemsResponse>(
          baseUrl,
          token,
          `/Users/${encodeURIComponent(userId)}/Items?${params.toString()}`,
        );
        const pageItems = data?.Items ?? [];
        if (pageItems.length === 0) break;
        for (const item of pageItems) {
          const mapped = mapJellyfinAudioItem(item);
          if (mapped) tracks.push(mapped);
        }
        startIndex += pageItems.length;
        const total = data?.TotalRecordCount;
        if (typeof total === 'number' && Number.isFinite(total)) {
          if (startIndex >= total) break;
        } else if (pageItems.length < pageSize) {
          break;
        }
        if (startIndex >= 50_000) break;
      }
      return tracks;
    }
    const pageSize = 200;
    let startIndex = 0;
    const allItems: JellyfinItem[] = [];

    while (true) {
      const params = new URLSearchParams({
        UserId: userId,
        Fields: 'ProviderIds,RunTimeTicks,ProductionYear,Artists,AlbumArtist',
        StartIndex: String(startIndex),
        Limit: String(pageSize),
      });
      const data = await this.requestJson<JellyfinItemsResponse>(
        baseUrl,
        token,
        `/Playlists/${encodeURIComponent(playlistId)}/Items?${params.toString()}`,
      );
      const pageItems = data?.Items ?? [];
      if (pageItems.length === 0) break;
      allItems.push(...pageItems);
      startIndex += pageItems.length;

      const total = data?.TotalRecordCount;
      if (typeof total === 'number' && Number.isFinite(total)) {
        if (startIndex >= total) break;
      } else if (pageItems.length < pageSize) {
        break;
      }
      // Guard against buggy servers ignoring StartIndex and repeating the exact same page forever
      if (startIndex >= 50_000) break;
    }

    const entryMap = new Map<string, string[]>();
    const tracks: CanonicalTrack[] = [];

    for (const item of allItems) {
      const mapped = mapJellyfinAudioItem(item);
      if (!mapped) continue;
      tracks.push(mapped);
      const entryId = (item.PlaylistItemId ?? item.Id)?.trim();
      if (entryId) {
        const list = entryMap.get(mapped.trackId) ?? [];
        list.push(entryId);
        entryMap.set(mapped.trackId, list);
      }
    }

    this.playlistEntryCache.set(`${account.id}:${playlistId}`, entryMap);
    return tracks;
  }

  async searchByIsrc(
    _account: AccountContext<JellyfinCredentials>,
    _isrcs: string[],
  ): Promise<Map<string, CanonicalTrack[]>> {
    return new Map();
  }

  private async runAudioSearch(
    baseUrl: string,
    token: string,
    userId: string,
    searchTerm: string,
    limit: number,
  ): Promise<CanonicalTrack[]> {
    const q = searchTerm.trim();
    if (!q) return [];
    const params = new URLSearchParams({
      IncludeItemTypes: 'Audio',
      Recursive: 'true',
      SearchTerm: q,
      Limit: String(limit),
      Fields: 'ProviderIds,RunTimeTicks,ProductionYear,Artists',
    });
    const data = await this.requestJson<JellyfinItemsResponse>(
      baseUrl,
      token,
      `/Users/${encodeURIComponent(userId)}/Items?${params.toString()}`,
    );
    return (data?.Items ?? [])
      .map(mapJellyfinAudioItem)
      .filter((t): t is CanonicalTrack => t !== null);
  }

  async searchTracks(
    account: AccountContext<JellyfinCredentials>,
    query: SearchQuery,
  ): Promise<CanonicalTrack[]> {
    const { baseUrl, token, userId } = await this.ensureAuth(account);
    const limit = Math.min(Math.max(query.limit ?? 15, 1), 50);
    const primaryQuery =
      query.rawQuery?.trim() ||
      [query.title, ...query.artists.slice(0, 2)].filter(Boolean).join(' ').trim();

    if (!primaryQuery) return [];

    const seen = new Set<string>();
    const results: CanonicalTrack[] = [];
    const appendTracks = (tracks: CanonicalTrack[]) => {
      for (const t of tracks) {
        if (seen.has(t.trackId)) continue;
        seen.add(t.trackId);
        results.push(t);
      }
    };

    appendTracks(await this.runAudioSearch(baseUrl, token, userId, primaryQuery, limit));

    const simplifiedPrimary = toSimplifiedChinese(primaryQuery);
    if (results.length < 3 && simplifiedPrimary !== primaryQuery) {
      appendTracks(await this.runAudioSearch(baseUrl, token, userId, simplifiedPrimary, limit));
    }

    const titleOnly = query.title?.trim();
    if (results.length === 0 && titleOnly && titleOnly !== primaryQuery) {
      appendTracks(await this.runAudioSearch(baseUrl, token, userId, titleOnly, limit));
      const simplifiedTitle = toSimplifiedChinese(titleOnly);
      if (results.length === 0 && simplifiedTitle !== titleOnly) {
        appendTracks(await this.runAudioSearch(baseUrl, token, userId, simplifiedTitle, limit));
      }
    }

    return results.slice(0, limit);
  }

  private async runWithConcurrency<T>(
    items: T[],
    concurrency: number,
    worker: (item: T) => Promise<void>,
  ): Promise<void> {
    if (items.length === 0) return;
    let index = 0;
    const workerCount = Math.min(concurrency, items.length);
    await Promise.all(
      Array.from({ length: workerCount }, async () => {
        while (index < items.length) {
          const item = items[index++];
          if (item !== undefined) {
            await worker(item);
          }
        }
      }),
    );
  }

  async addTracks(
    account: AccountContext<JellyfinCredentials>,
    playlistId: string,
    trackIds: string[],
  ): Promise<void> {
    const cleanIds = trackIds.map((id) => id.trim()).filter(Boolean);
    if (cleanIds.length === 0) return;

    const { baseUrl, token, userId } = await this.ensureAuth(account);
    if (isJellyfinFavoritesId(playlistId)) {
      await this.runWithConcurrency(cleanIds, 6, async (trackId) => {
        await this.requestJson<void>(
          baseUrl,
          token,
          `/Users/${encodeURIComponent(userId)}/FavoriteItems/${encodeURIComponent(trackId)}`,
          { method: 'POST' },
        );
      });
      return;
    }

    for (const batch of chunkArray(cleanIds, 50)) {
      const params = new URLSearchParams({
        ids: batch.join(','),
        userId,
      });
      await this.requestJson<void>(
        baseUrl,
        token,
        `/Playlists/${encodeURIComponent(playlistId)}/Items?${params.toString()}`,
        { method: 'POST' },
      );
    }
  }

  async removeTracks(
    account: AccountContext<JellyfinCredentials>,
    playlistId: string,
    trackIds: string[],
  ): Promise<void> {
    const cleanIds = trackIds.map((id) => id.trim()).filter(Boolean);
    if (cleanIds.length === 0) return;

    const { baseUrl, token, userId } = await this.ensureAuth(account);
    if (isJellyfinFavoritesId(playlistId)) {
      await this.runWithConcurrency(cleanIds, 6, async (trackId) => {
        await this.requestJson<void>(
          baseUrl,
          token,
          `/Users/${encodeURIComponent(userId)}/FavoriteItems/${encodeURIComponent(trackId)}`,
          { method: 'DELETE' },
        );
      });
      return;
    }

    await this.getPlaylistTracks(account, playlistId);
    const entryMap = this.playlistEntryCache.get(`${account.id}:${playlistId}`);
    if (!entryMap) return;

    const entryIdsToRemove: string[] = [];
    const seenEntryIds = new Set<string>();
    for (const trackId of cleanIds) {
      const mappedEntries = entryMap.get(trackId) ?? [];
      for (const entryId of mappedEntries) {
        if (!seenEntryIds.has(entryId)) {
          seenEntryIds.add(entryId);
          entryIdsToRemove.push(entryId);
        }
      }
    }

    if (entryIdsToRemove.length === 0) return;

    for (const batch of chunkArray(entryIdsToRemove, 50)) {
      const params = new URLSearchParams({
        entryIds: batch.join(','),
      });
      await this.requestJson<void>(
        baseUrl,
        token,
        `/Playlists/${encodeURIComponent(playlistId)}/Items?${params.toString()}`,
        { method: 'DELETE' },
      );
    }
  }

  async createPlaylist(
    account: AccountContext<JellyfinCredentials>,
    params: { name: string; description?: string; isPublic?: boolean },
  ): Promise<PlaylistSummary> {
    const { baseUrl, token, userId } = await this.ensureAuth(account);
    const name = params.name.trim();
    const created = await this.requestJson<{ Id?: string; id?: string }>(
      baseUrl,
      token,
      '/Playlists',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          Name: name,
          UserId: userId,
          MediaType: 'Audio',
        }),
      },
    );

    const id = created?.Id || created?.id;
    if (!id) {
      throw new Error(`Jellyfin 新建歌单「${name}」失败：响应缺少歌单 ID`);
    }
    return {
      id: String(id),
      name,
      trackCount: 0,
      editable: true,
    };
  }

  async triggerLibraryScan(
    account: AccountContext<JellyfinCredentials>,
  ): Promise<{ triggered: boolean; message: string }> {
    const { baseUrl, token } = await this.ensureAuth(account);
    await this.requestJson<void>(baseUrl, token, '/Library/Refresh', { method: 'POST' });
    return {
      triggered: true,
      message: '已触发 Jellyfin 媒体库扫描',
    };
  }
}
