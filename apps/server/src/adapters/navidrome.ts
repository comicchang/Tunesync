import crypto from 'node:crypto';
import type { CanonicalTrack, PlaylistSummary } from '@tunesync/shared';
import { toSimplifiedChinese } from '../core/classifier/rules.js';
import {
  chunkArray,
  computeTrackListFingerprint,
  fetchWithRetry,
  type AccountContext,
  type AuthHealth,
  type MusicPlatformAdapter,
  type NavidromeCredentials,
  type SearchQuery,
} from './base.js';

const SUBSONIC_API_VERSION = '1.16.1';
const SUBSONIC_CLIENT = 'Tunesync';

interface SubsonicArtistRef {
  id?: string;
  name?: string;
}

interface SubsonicSong {
  id?: string | number;
  title?: string;
  artist?: string;
  artists?: SubsonicArtistRef[];
  album?: string;
  year?: number | string;
  duration?: number;
  isrc?: string | string[];
  coverArt?: string;
}

interface SubsonicPlaylist {
  id?: string | number;
  name?: string;
  comment?: string;
  songCount?: number;
  public?: boolean;
  owner?: string;
  entry?: SubsonicSong | SubsonicSong[];
}

interface SubsonicResponseBody {
  status?: string;
  version?: string;
  type?: string;
  serverVersion?: string;
  openSubsonic?: boolean;
  error?: {
    code?: number;
    message?: string;
  };
  playlists?: {
    playlist?: SubsonicPlaylist | SubsonicPlaylist[];
  };
  playlist?: SubsonicPlaylist;
  starred2?: {
    song?: SubsonicSong | SubsonicSong[];
  };
  searchResult3?: {
    song?: SubsonicSong | SubsonicSong[];
  };
  scanStatus?: {
    scanning?: boolean;
    count?: number;
  };
}

interface SubsonicEnvelope {
  'subsonic-response'?: SubsonicResponseBody;
}

export const NAVIDROME_STARRED_PLAYLIST_ID = 'navidrome:starred';

export function isNavidromeStarredId(playlistId: string): boolean {
  const lower = playlistId.trim().toLowerCase();
  return lower === NAVIDROME_STARRED_PLAYLIST_ID || lower === 'starred';
}

export function normalizeNavidromeServerUrl(raw: string): string {
  let url = raw.trim().replace(/\/+$/, '');
  if (/\/rest$/i.test(url)) {
    url = url.replace(/\/rest$/i, '');
  }
  return url;
}

function toArray<T>(val: T | T[] | undefined | null): T[] {
  if (!val) return [];
  return Array.isArray(val) ? val : [val];
}

function splitArtistNames(artistText: string): string[] {
  const parts = artistText
    .split(/\s*(?:\/|;|；|、|,|&|feat\.|ft\.)\s*/i)
    .map((s) => s.trim())
    .filter(Boolean);
  return parts.length > 0 ? parts : [artistText.trim()];
}

function extractIsrc(raw: string | string[] | undefined): string | undefined {
  if (!raw) return undefined;
  if (Array.isArray(raw)) {
    const first = raw.find((item) => typeof item === 'string' && item.trim().length > 0);
    return first?.trim();
  }
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

export function mapSubsonicSong(song: SubsonicSong): CanonicalTrack | null {
  const trackId = song.id !== undefined && song.id !== null ? String(song.id).trim() : '';
  const title = typeof song.title === 'string' ? song.title.trim() : '';
  if (!trackId || !title) return null;

  let artists: string[] = [];
  if (Array.isArray(song.artists) && song.artists.length > 0) {
    artists = song.artists
      .map((a) => (typeof a?.name === 'string' ? a.name.trim() : ''))
      .filter(Boolean);
  }
  if (artists.length === 0 && typeof song.artist === 'string' && song.artist.trim()) {
    artists = splitArtistNames(song.artist);
  }

  return {
    platform: 'navidrome',
    trackId,
    title,
    artists,
    album: typeof song.album === 'string' && song.album.trim() ? song.album.trim() : undefined,
    releaseDate: (() => {
      if (typeof song.year === 'number') {
        return Number.isFinite(song.year) && song.year > 0 ? String(song.year) : undefined;
      }
      if (typeof song.year === 'string') {
        const trimmed = song.year.trim();
        const num = Number(trimmed);
        return trimmed && Number.isFinite(num) && num > 0 ? trimmed : undefined;
      }
      return undefined;
    })(),
    durationMs:
      typeof song.duration === 'number' && Number.isFinite(song.duration) && song.duration >= 0
        ? Math.round(song.duration * 1000)
        : undefined,
    isrc: extractIsrc(song.isrc),
  };
}

function mapSubsonicPlaylist(pl: SubsonicPlaylist): PlaylistSummary {
  return {
    id: String(pl.id ?? ''),
    name: String(pl.name ?? ''),
    description: typeof pl.comment === 'string' && pl.comment.trim() ? pl.comment.trim() : undefined,
    trackCount: typeof pl.songCount === 'number' ? pl.songCount : undefined,
    isPublic: typeof pl.public === 'boolean' ? pl.public : undefined,
    ownerName: typeof pl.owner === 'string' && pl.owner.trim() ? pl.owner.trim() : undefined,
    editable: true,
  };
}

class SubsonicApiError extends Error {
  constructor(
    public readonly code: number | undefined,
    message: string,
  ) {
    super(message);
    this.name = 'SubsonicApiError';
  }
}

export class NavidromeAdapter implements MusicPlatformAdapter<NavidromeCredentials> {
  readonly platform = 'navidrome' as const;

  private buildUrl(
    creds: NavidromeCredentials,
    endpoint: string,
    extraParams: Array<[string, string]> = [],
  ): string {
    const baseUrl = normalizeNavidromeServerUrl(creds.serverUrl);
    const params = new URLSearchParams();
    params.set('u', creds.username);
    params.set('v', SUBSONIC_API_VERSION);
    params.set('c', SUBSONIC_CLIENT);
    params.set('f', 'json');

    if (creds.useLegacyAuth) {
      params.set('p', creds.password);
    } else {
      const salt = crypto.randomBytes(6).toString('hex');
      const token = crypto.createHash('md5').update(`${creds.password}${salt}`).digest('hex');
      params.set('s', salt);
      params.set('t', token);
    }

    for (const [key, value] of extraParams) {
      params.append(key, value);
    }

    return `${baseUrl}/rest/${endpoint}.view?${params.toString()}`;
  }

  private async request(
    account: AccountContext<NavidromeCredentials>,
    endpoint: string,
    extraParams: Array<[string, string]> = [],
  ): Promise<SubsonicResponseBody> {
    const creds = account.credentials;
    if (!creds.serverUrl?.trim() || !creds.username?.trim() || !creds.password) {
      throw new SubsonicApiError(40, 'Navidrome 缺少服务器地址、用户名或密码');
    }

    const url = this.buildUrl(creds, endpoint, extraParams);
    const res = await fetchWithRetry(
      url,
      {
        method: 'GET',
        headers: { Accept: 'application/json' },
      },
      { retries: 2, timeoutMs: 15_000 },
    );

    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new SubsonicApiError(
        res.status === 401 || res.status === 403 ? 40 : undefined,
        `Navidrome 请求失败 (HTTP ${res.status}): ${text.slice(0, 160) || res.statusText}`,
      );
    }

    const json = (await res.json()) as SubsonicEnvelope;
    const body = json?.['subsonic-response'];
    if (!body) {
      throw new Error('Navidrome 响应格式无效：缺少 subsonic-response 字段');
    }
    if (body.status !== 'ok') {
      const code = body.error?.code;
      const errMsg = body.error?.message || `Subsonic API 返回失败状态 (${body.status ?? 'unknown'})`;
      throw new SubsonicApiError(code, errMsg);
    }
    return body;
  }

  async checkAuthHealth(account: AccountContext<NavidromeCredentials>): Promise<AuthHealth> {
    try {
      const res = await this.request(account, 'ping');
      const details: string[] = [];
      if (res.type) details.push(res.type);
      if (res.serverVersion) details.push(res.serverVersion);
      else if (res.version) details.push(`API ${res.version}`);
      if (res.openSubsonic) details.push('OpenSubsonic');
      const suffix = details.length > 0 ? ` (${details.join(' / ')})` : '';
      return {
        status: 'ACTIVE',
        message: `Navidrome 连接正常${suffix}`,
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return {
        status: 'EXPIRED',
        message: `Navidrome 连接校验失败：${message}`,
      };
    }
  }

  async listUserPlaylists(account: AccountContext<NavidromeCredentials>): Promise<PlaylistSummary[]> {
    const playlists: PlaylistSummary[] = [];

    // Probe OpenSubsonic Starred Songs (getStarred2) so it appears first alongside normal playlists
    try {
      const starredRes = await this.request(account, 'getStarred2');
      if (starredRes.starred2 !== undefined) {
        const starredSongs = toArray(starredRes.starred2?.song);
        playlists.push({
          id: NAVIDROME_STARRED_PLAYLIST_ID,
          name: '红心歌曲 (Starred Songs)',
          description: 'Navidrome / OpenSubsonic Starred Songs',
          trackCount: starredSongs.length,
          editable: true,
        });
      }
    } catch {
      // Best-effort: skip if server/mock doesn't expose getStarred2
    }

    const res = await this.request(account, 'getPlaylists');
    for (const p of toArray(res.playlists?.playlist)
      .map(mapSubsonicPlaylist)
      .filter((p) => p.id.length > 0)) {
      playlists.push(p);
    }
    return playlists;
  }

  async getPlaylistFingerprint(
    account: AccountContext<NavidromeCredentials>,
    playlistId: string,
  ): Promise<string | null> {
    const tracks = await this.getPlaylistTracks(account, playlistId);
    return computeTrackListFingerprint(tracks.map((t) => t.trackId));
  }

  async getPlaylistTracks(
    account: AccountContext<NavidromeCredentials>,
    playlistId: string,
  ): Promise<CanonicalTrack[]> {
    if (isNavidromeStarredId(playlistId)) {
      const res = await this.request(account, 'getStarred2');
      const entries = toArray(res.starred2?.song);
      return entries.map(mapSubsonicSong).filter((t): t is CanonicalTrack => t !== null);
    }
    const res = await this.request(account, 'getPlaylist', [['id', playlistId]]);
    const entries = toArray(res.playlist?.entry);
    return entries.map(mapSubsonicSong).filter((t): t is CanonicalTrack => t !== null);
  }

  async searchByIsrc(
    _account: AccountContext<NavidromeCredentials>,
    _isrcs: string[],
  ): Promise<Map<string, CanonicalTrack[]>> {
    return new Map();
  }

  private async runSearch3(
    account: AccountContext<NavidromeCredentials>,
    queryText: string,
    limit: number,
  ): Promise<CanonicalTrack[]> {
    const q = queryText.trim();
    if (!q) return [];
    const res = await this.request(account, 'search3', [
      ['query', q],
      ['songCount', String(limit)],
      ['artistCount', '0'],
      ['albumCount', '0'],
    ]);
    return toArray(res.searchResult3?.song)
      .map(mapSubsonicSong)
      .filter((t): t is CanonicalTrack => t !== null);
  }

  async searchTracks(
    account: AccountContext<NavidromeCredentials>,
    query: SearchQuery,
  ): Promise<CanonicalTrack[]> {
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

    appendTracks(await this.runSearch3(account, primaryQuery, limit));

    const simplifiedPrimary = toSimplifiedChinese(primaryQuery);
    if (results.length < 3 && simplifiedPrimary !== primaryQuery) {
      appendTracks(await this.runSearch3(account, simplifiedPrimary, limit));
    }

    const titleOnly = query.title?.trim();
    if (results.length === 0 && titleOnly && titleOnly !== primaryQuery) {
      appendTracks(await this.runSearch3(account, titleOnly, limit));
      const simplifiedTitle = toSimplifiedChinese(titleOnly);
      if (results.length === 0 && simplifiedTitle !== titleOnly) {
        appendTracks(await this.runSearch3(account, simplifiedTitle, limit));
      }
    }

    return results.slice(0, limit);
  }

  async addTracks(
    account: AccountContext<NavidromeCredentials>,
    playlistId: string,
    trackIds: string[],
  ): Promise<void> {
    const cleanIds = trackIds.map((id) => id.trim()).filter(Boolean);
    if (cleanIds.length === 0) return;

    if (isNavidromeStarredId(playlistId)) {
      for (const batch of chunkArray(cleanIds, 50)) {
        const params: Array<[string, string]> = batch.map((id) => ['id', id]);
        await this.request(account, 'star', params);
      }
      return;
    }

    for (const batch of chunkArray(cleanIds, 50)) {
      const params: Array<[string, string]> = [['playlistId', playlistId]];
      for (const id of batch) {
        params.push(['songIdToAdd', id]);
      }
      await this.request(account, 'updatePlaylist', params);
    }
  }

  async removeTracks(
    account: AccountContext<NavidromeCredentials>,
    playlistId: string,
    trackIds: string[],
  ): Promise<void> {
    const removeSet = new Set(trackIds.map((id) => id.trim()).filter(Boolean));
    if (removeSet.size === 0) return;

    if (isNavidromeStarredId(playlistId)) {
      for (const batch of chunkArray([...removeSet], 50)) {
        const params: Array<[string, string]> = batch.map((id) => ['id', id]);
        await this.request(account, 'unstar', params);
      }
      return;
    }

    const res = await this.request(account, 'getPlaylist', [['id', playlistId]]);
    const entries = toArray(res.playlist?.entry);
    const indicesToRemove: number[] = [];
    for (let idx = 0; idx < entries.length; idx++) {
      const songId = entries[idx]?.id !== undefined ? String(entries[idx]!.id) : '';
      if (songId && removeSet.has(songId)) {
        indicesToRemove.push(idx);
      }
    }
    if (indicesToRemove.length === 0) return;

    // Sort descending so removing higher indices first never shifts lower indices
    indicesToRemove.sort((a, b) => b - a);

    for (const batch of chunkArray(indicesToRemove, 50)) {
      const params: Array<[string, string]> = [['playlistId', playlistId]];
      for (const index of batch) {
        params.push(['songIndexToRemove', String(index)]);
      }
      await this.request(account, 'updatePlaylist', params);
    }
  }

  async createPlaylist(
    account: AccountContext<NavidromeCredentials>,
    params: { name: string; description?: string; isPublic?: boolean },
  ): Promise<PlaylistSummary> {
    const name = params.name.trim();
    const res = await this.request(account, 'createPlaylist', [['name', name]]);
    if (res.playlist?.id !== undefined) {
      return mapSubsonicPlaylist(res.playlist);
    }

    // Legacy Subsonic fallback: query playlists and locate the newly created playlist by name
    const all = await this.listUserPlaylists(account);
    const matches = all.filter((p) => p.name === name);
    const found = matches[matches.length - 1];
    if (found) {
      return found;
    }
    throw new Error(`Navidrome 已创建歌单「${name}」，但未能获取新歌单 ID`);
  }

  async triggerLibraryScan(
    account: AccountContext<NavidromeCredentials>,
  ): Promise<{ triggered: boolean; message: string }> {
    const res = await this.request(account, 'startScan');
    let count = res.scanStatus?.count;
    let scanning = Boolean(res.scanStatus?.scanning);

    // Wait briefly for asynchronous scan completion so immediate NOT_FOUND retries see newly added files
    if (!process.env.VITEST) {
      const deadline = Date.now() + 15_000;
      while (Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 350));
        try {
          const statusRes = await this.request(account, 'getScanStatus');
          if (typeof statusRes.scanStatus?.count === 'number') {
            count = statusRes.scanStatus.count;
          }
          scanning = Boolean(statusRes.scanStatus?.scanning);
          if (!scanning) break;
        } catch {
          break;
        }
      }
    }

    const countText = typeof count === 'number' ? `（当前已索引 ${count} 首）` : '';
    const statusLabel = scanning ? '已触发 Navidrome 媒体库扫描（后台扫描中）' : 'Navidrome 媒体库扫描已完成';
    return {
      triggered: true,
      message: `${statusLabel}${countText}`,
    };
  }
}
