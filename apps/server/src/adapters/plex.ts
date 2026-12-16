import type { CanonicalTrack, PlaylistSummary } from '@tunesync/shared';
import { BoundedMap } from '../core/bounded-map.js';
import { toSimplifiedChinese } from '../core/classifier/rules.js';
import {
  chunkArray,
  computeTrackListFingerprint,
  fetchWithRetry,
  type AccountContext,
  type AuthHealth,
  type MusicPlatformAdapter,
  type PlexCredentials,
  type SearchQuery,
} from './base.js';

interface PlexIdentityContainer {
  machineIdentifier?: string;
  friendlyName?: string;
  version?: string;
}

interface PlexDirectory {
  key?: string;
  type?: string;
  title?: string;
}

interface PlexMetadataItem {
  ratingKey?: string | number;
  type?: string;
  title?: string;
  summary?: string;
  leafCount?: number;
  smart?: boolean;
  originalTitle?: string;
  grandparentTitle?: string;
  parentTitle?: string;
  parentYear?: number;
  year?: number;
  duration?: number;
  playlistItemID?: string | number;
  playlistItemId?: string | number;
}

interface PlexHub {
  type?: string;
  Metadata?: PlexMetadataItem[];
}

interface PlexMediaContainer {
  machineIdentifier?: string;
  friendlyName?: string;
  version?: string;
  size?: number;
  totalSize?: number;
  Directory?: PlexDirectory[];
  Metadata?: PlexMetadataItem[];
  Hub?: PlexHub[];
}

export const PLEX_FAVORITES_PLAYLIST_ID = 'plex:favorites';

export function isPlexFavoritesId(playlistId: string): boolean {
  const lower = playlistId.trim().toLowerCase();
  return lower === PLEX_FAVORITES_PLAYLIST_ID || lower === 'favorites';
}

interface PlexResponseEnvelope {
  MediaContainer?: PlexMediaContainer;
}

export function normalizePlexServerUrl(raw: string): string {
  return raw.trim().replace(/\/+$/, '');
}

function buildPlexHeaders(token: string): Record<string, string> {
  return {
    'X-Plex-Token': token.trim(),
    Accept: 'application/json',
    'X-Plex-Client-Identifier': 'tunesync',
    'X-Plex-Product': 'Tunesync',
  };
}

export function mapPlexTrack(item: PlexMetadataItem): CanonicalTrack | null {
  const trackId = item.ratingKey !== undefined && item.ratingKey !== null ? String(item.ratingKey).trim() : '';
  const title = typeof item.title === 'string' ? item.title.trim() : '';
  if (!trackId || !title) return null;

  const artistName = (item.originalTitle || item.grandparentTitle || '').trim();
  const artists = artistName ? [artistName] : [];
  const year = item.parentYear ?? item.year;

  return {
    platform: 'plex',
    trackId,
    title,
    artists,
    album: typeof item.parentTitle === 'string' && item.parentTitle.trim() ? item.parentTitle.trim() : undefined,
    releaseDate: typeof year === 'number' && Number.isFinite(year) ? String(year) : undefined,
    durationMs:
      typeof item.duration === 'number' && Number.isFinite(item.duration) && item.duration >= 0
        ? Math.round(item.duration)
        : undefined,
  };
}

export class PlexAdapter implements MusicPlatformAdapter<PlexCredentials> {
  readonly platform = 'plex' as const;

  private readonly machineIdCache = new BoundedMap<string, string>(64);
  private readonly musicSectionCache = new BoundedMap<string, string>(64);
  private readonly playlistItemCache = new BoundedMap<string, Map<string, string[]>>(128);

  private getBaseAndToken(account: AccountContext<PlexCredentials>): {
    baseUrl: string;
    token: string;
  } {
    const baseUrl = normalizePlexServerUrl(account.credentials.serverUrl ?? '');
    const token = account.credentials.token?.trim() ?? '';
    if (!baseUrl || !token) {
      throw new Error('Plex 缺少服务器地址或 X-Plex-Token');
    }
    return { baseUrl, token };
  }

  private async request(
    account: AccountContext<PlexCredentials>,
    path: string,
    init: RequestInit = {},
  ): Promise<PlexMediaContainer> {
    const { baseUrl, token } = this.getBaseAndToken(account);
    const res = await fetchWithRetry(
      `${baseUrl}${path}`,
      {
        ...init,
        headers: {
          ...buildPlexHeaders(token),
          ...(init.headers as Record<string, string> | undefined),
        },
      },
      { retries: 2, timeoutMs: 15_000 },
    );

    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`Plex 请求失败 (HTTP ${res.status}): ${text.slice(0, 160) || res.statusText}`);
    }

    if (res.status === 204) {
      return {};
    }
    const text = await res.text();
    if (!text.trim()) {
      return {};
    }
    const json = JSON.parse(text) as PlexResponseEnvelope;
    return json?.MediaContainer ?? {};
  }

  private async resolveMachineIdentifier(account: AccountContext<PlexCredentials>): Promise<string> {
    const fromCreds = account.credentials.machineIdentifier?.trim();
    if (fromCreds) return fromCreds;

    const { baseUrl } = this.getBaseAndToken(account);
    const cacheKey = `${account.id}::${baseUrl}`;
    const cached = this.machineIdCache.get(cacheKey);
    if (cached) return cached;

    const mc = (await this.request(account, '/')) as PlexIdentityContainer;
    const machineId = mc.machineIdentifier?.trim();
    if (!machineId) {
      throw new Error('Plex 服务器未返回 machineIdentifier');
    }
    this.machineIdCache.set(cacheKey, machineId);
    return machineId;
  }

  private async resolveMusicSectionId(account: AccountContext<PlexCredentials>): Promise<string> {
    const explicit = account.credentials.musicSectionId?.trim();
    if (explicit) return explicit;

    const { baseUrl } = this.getBaseAndToken(account);
    const cacheKey = `${account.id}::${baseUrl}::${explicit ?? ''}`;
    const cached = this.musicSectionCache.get(cacheKey);
    if (cached) return cached;

    const mc = await this.request(account, '/library/sections');
    const musicDir = (mc.Directory ?? []).find((d) => d.type === 'artist' && d.key);
    if (!musicDir?.key) {
      throw new Error('未在 Plex 媒体库中找到音乐分区 (type=artist)，请手动填写 musicSectionId');
    }
    const key = String(musicDir.key);
    this.musicSectionCache.set(cacheKey, key);
    return key;
  }

  async checkAuthHealth(account: AccountContext<PlexCredentials>): Promise<AuthHealth> {
    try {
      const { baseUrl } = this.getBaseAndToken(account);
      const mc = (await this.request(account, '/')) as PlexIdentityContainer;
      if (!mc.machineIdentifier) {
        return {
          status: 'EXPIRED',
          message: 'Plex 响应缺少 machineIdentifier，请检查服务器地址与 X-Plex-Token',
        };
      }
      this.machineIdCache.set(`${account.id}::${baseUrl}`, mc.machineIdentifier);
      const label = [mc.friendlyName || 'Plex', mc.version].filter(Boolean).join(' ');
      return {
        status: 'ACTIVE',
        message: `Plex 连接正常 (${label})`,
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return {
        status: 'EXPIRED',
        message: `Plex 连接校验失败：${message}`,
      };
    }
  }

  async listUserPlaylists(account: AccountContext<PlexCredentials>): Promise<PlaylistSummary[]> {
    const playlists: PlaylistSummary[] = [];

    // Probe Plex 4-star+ rated tracks (userRating>=8 on Plex's 0-10 scale)
    try {
      const sectionId = await this.resolveMusicSectionId(account);
      if (sectionId) {
        const favMc = await this.request(
          account,
          `/library/sections/${encodeURIComponent(sectionId)}/all?type=10&userRating%3E%3D=8&X-Plex-Container-Start=0&X-Plex-Container-Size=1`,
        );
        const total =
          typeof favMc.totalSize === 'number'
            ? favMc.totalSize
            : typeof favMc.size === 'number'
              ? favMc.size
              : undefined;
        if (total !== undefined) {
          playlists.push({
            id: PLEX_FAVORITES_PLAYLIST_ID,
            name: '高分收藏 (Rated 4★+)',
            description: 'Plex 音乐库 4 星及以上评分曲目（写入时自动评 5 星）',
            trackCount: total,
            editable: true,
          });
        }
      }
    } catch {
      // Best-effort: skip if music section or rating filter unavailable
    }

    const mc = await this.request(account, '/playlists?playlistType=audio');
    for (const p of (mc.Metadata ?? []).filter(
      (item) => item.ratingKey !== undefined && item.ratingKey !== null,
    )) {
      playlists.push({
        id: String(p.ratingKey),
        name: String(p.title ?? ''),
        description: p.summary?.trim() || undefined,
        trackCount: typeof p.leafCount === 'number' ? p.leafCount : undefined,
        editable: !p.smart,
      });
    }
    return playlists;
  }

  async getPlaylistFingerprint(
    account: AccountContext<PlexCredentials>,
    playlistId: string,
  ): Promise<string | null> {
    const tracks = await this.getPlaylistTracks(account, playlistId);
    return computeTrackListFingerprint(tracks.map((t) => t.trackId));
  }

  async getPlaylistTracks(
    account: AccountContext<PlexCredentials>,
    playlistId: string,
  ): Promise<CanonicalTrack[]> {
    if (isPlexFavoritesId(playlistId)) {
      const sectionId = await this.resolveMusicSectionId(account);
      if (!sectionId) return [];
      const mc = await this.request(
        account,
        `/library/sections/${encodeURIComponent(sectionId)}/all?type=10&userRating%3E%3D=8`,
      );
      return (mc.Metadata ?? [])
        .map(mapPlexTrack)
        .filter((t): t is CanonicalTrack => t !== null);
    }

    const mc = await this.request(account, `/playlists/${encodeURIComponent(playlistId)}/items`);
    const itemIdMap = new Map<string, string[]>();
    const tracks: CanonicalTrack[] = [];

    for (const item of mc.Metadata ?? []) {
      const mapped = mapPlexTrack(item);
      if (!mapped) continue;
      tracks.push(mapped);
      const rawPlaylistItemId = item.playlistItemID ?? item.playlistItemId;
      if (rawPlaylistItemId !== undefined && rawPlaylistItemId !== null) {
        const key = String(rawPlaylistItemId).trim();
        if (key) {
          const list = itemIdMap.get(mapped.trackId) ?? [];
          list.push(key);
          itemIdMap.set(mapped.trackId, list);
        }
      }
    }

    this.playlistItemCache.set(`${account.id}:${playlistId}`, itemIdMap);
    return tracks;
  }

  async searchByIsrc(
    _account: AccountContext<PlexCredentials>,
    _isrcs: string[],
  ): Promise<Map<string, CanonicalTrack[]>> {
    return new Map();
  }

  private async runSectionTitleSearch(
    account: AccountContext<PlexCredentials>,
    sectionId: string,
    titleQuery: string,
    limit: number,
  ): Promise<CanonicalTrack[]> {
    const q = titleQuery.trim();
    if (!q) return [];
    const params = new URLSearchParams({
      type: '10',
      title: q,
      'X-Plex-Container-Start': '0',
      'X-Plex-Container-Size': String(limit),
    });
    const mc = await this.request(
      account,
      `/library/sections/${encodeURIComponent(sectionId)}/all?${params.toString()}`,
    );
    return (mc.Metadata ?? [])
      .map(mapPlexTrack)
      .filter((t): t is CanonicalTrack => t !== null);
  }

  private async runHubsSearch(
    account: AccountContext<PlexCredentials>,
    queryText: string,
    limit: number,
  ): Promise<CanonicalTrack[]> {
    const q = queryText.trim();
    if (!q) return [];
    const params = new URLSearchParams({
      query: q,
      limit: String(limit),
    });
    const mc = await this.request(account, `/hubs/search?${params.toString()}`);
    const tracks: CanonicalTrack[] = [];

    for (const hub of mc.Hub ?? []) {
      for (const item of hub.Metadata ?? []) {
        if (item.type && item.type !== 'track') continue;
        if (!item.type && hub.type && hub.type !== 'track') continue;
        const mapped = mapPlexTrack(item);
        if (mapped) tracks.push(mapped);
      }
    }

    for (const item of mc.Metadata ?? []) {
      if (item.type && item.type !== 'track') continue;
      const mapped = mapPlexTrack(item);
      if (mapped) tracks.push(mapped);
    }

    return tracks;
  }

  async searchTracks(
    account: AccountContext<PlexCredentials>,
    query: SearchQuery,
  ): Promise<CanonicalTrack[]> {
    const limit = Math.min(Math.max(query.limit ?? 15, 1), 50);
    const primaryQuery =
      query.rawQuery?.trim() ||
      [query.title, ...query.artists.slice(0, 2)].filter(Boolean).join(' ').trim();
    const titleQuery = query.title?.trim() || primaryQuery;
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

    let sectionId: string | null = null;
    try {
      sectionId = await this.resolveMusicSectionId(account);
    } catch {
      sectionId = null;
    }

    if (sectionId && titleQuery) {
      appendTracks(await this.runSectionTitleSearch(account, sectionId, titleQuery, limit));
      const simplifiedTitle = toSimplifiedChinese(titleQuery);
      if (results.length < 3 && simplifiedTitle !== titleQuery) {
        appendTracks(await this.runSectionTitleSearch(account, sectionId, simplifiedTitle, limit));
      }
    }

    if (results.length < 3) {
      appendTracks(await this.runHubsSearch(account, primaryQuery, limit));
      const simplifiedPrimary = toSimplifiedChinese(primaryQuery);
      if (results.length < 3 && simplifiedPrimary !== primaryQuery) {
        appendTracks(await this.runHubsSearch(account, simplifiedPrimary, limit));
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
    account: AccountContext<PlexCredentials>,
    playlistId: string,
    trackIds: string[],
  ): Promise<void> {
    const cleanIds = trackIds.map((id) => id.trim()).filter(Boolean);
    if (cleanIds.length === 0) return;

    if (isPlexFavoritesId(playlistId)) {
      await this.runWithConcurrency(cleanIds, 6, async (ratingKey) => {
        await this.request(
          account,
          `/:/rate?key=${encodeURIComponent(ratingKey)}&identifier=com.plexapp.plugins.library&rating=10`,
          { method: 'PUT' },
        );
      });
      return;
    }

    const machineId = await this.resolveMachineIdentifier(account);
    for (const batch of chunkArray(cleanIds, 50)) {
      const uri = `server://${machineId}/com.plexapp.plugins.library/library/metadata/${batch.join(',')}`;
      const params = new URLSearchParams({ uri });
      await this.request(
        account,
        `/playlists/${encodeURIComponent(playlistId)}/items?${params.toString()}`,
        { method: 'PUT' },
      );
    }
  }

  async removeTracks(
    account: AccountContext<PlexCredentials>,
    playlistId: string,
    trackIds: string[],
  ): Promise<void> {
    const cleanIds = trackIds.map((id) => id.trim()).filter(Boolean);
    if (cleanIds.length === 0) return;

    if (isPlexFavoritesId(playlistId)) {
      await this.runWithConcurrency(cleanIds, 6, async (ratingKey) => {
        await this.request(
          account,
          `/:/rate?key=${encodeURIComponent(ratingKey)}&identifier=com.plexapp.plugins.library&rating=-1`,
          { method: 'PUT' },
        );
      });
      return;
    }

    await this.getPlaylistTracks(account, playlistId);
    const itemIdMap = this.playlistItemCache.get(`${account.id}:${playlistId}`);
    if (!itemIdMap) return;

    const playlistItemIds: string[] = [];
    const seen = new Set<string>();
    for (const ratingKey of cleanIds) {
      for (const pid of itemIdMap.get(ratingKey) ?? []) {
        if (!seen.has(pid)) {
          seen.add(pid);
          playlistItemIds.push(pid);
        }
      }
    }

    await this.runWithConcurrency(playlistItemIds, 6, async (playlistItemID) => {
      await this.request(
        account,
        `/playlists/${encodeURIComponent(playlistId)}/items/${encodeURIComponent(playlistItemID)}`,
        { method: 'DELETE' },
      );
    });
  }

  async createPlaylist(
    account: AccountContext<PlexCredentials>,
    params: { name: string; description?: string; isPublic?: boolean; initialTrackIds?: string[] },
  ): Promise<PlaylistSummary> {
    const name = params.name.trim();
    const machineId = await this.resolveMachineIdentifier(account);
    const initialIds = (params.initialTrackIds ?? [])
      .map((id) => id.trim())
      .filter(Boolean)
      .slice(0, 50);
    const query = new URLSearchParams({
      type: 'audio',
      title: name,
      smart: '0',
      uri: `server://${machineId}/com.plexapp.plugins.library/library/metadata/${initialIds.join(',')}`,
    });

    try {
      const mc = await this.request(account, `/playlists?${query.toString()}`, { method: 'POST' });
      const created = mc.Metadata?.[0];
      if (created?.ratingKey !== undefined && created?.ratingKey !== null) {
        return {
          id: String(created.ratingKey),
          name: String(created.title ?? name),
          trackCount: typeof created.leafCount === 'number' ? created.leafCount : initialIds.length,
          editable: !created.smart,
        };
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('HTTP 400')) {
        throw new Error(
          `Plex 不允许创建不含初始曲目的空歌单（${name}），请先在 Plex 中创建歌单或选择已有歌单`,
        );
      }
      throw err;
    }

    throw new Error(`Plex 创建歌单「${name}」后未返回歌单信息`);
  }

  async triggerLibraryScan(
    account: AccountContext<PlexCredentials>,
  ): Promise<{ triggered: boolean; message: string }> {
    const sectionId = await this.resolveMusicSectionId(account);
    await this.request(
      account,
      `/library/sections/${encodeURIComponent(sectionId)}/refresh`,
      { method: 'GET' },
    );
    return {
      triggered: true,
      message: `已触发 Plex 音乐库 (Section ${sectionId}) 扫描`,
    };
  }
}
