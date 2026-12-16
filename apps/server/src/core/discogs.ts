import type {
  DiscogsFolderDto,
  ParsedTransferTrack,
  TransferParseDiscogsRequest,
  TransferParseResultDto,
} from '@tunesync/shared';
import { drainResponse, MinIntervalLimiter } from '../adapters/base.js';

const DEFAULT_DISCOGS_API_BASE = 'https://api.discogs.com';
const DISCOGS_USER_AGENT = 'Tunesync/1.0 (+https://github.com/listill/Tunesync)';
const REQUEST_TIMEOUT_MS = 12_000;

const unauthLimiter = new MinIntervalLimiter(1100, 150);
const authLimiter = new MinIntervalLimiter(350, 80);

export class DiscogsError extends Error {
  constructor(
    message: string,
    public readonly statusCode: 400 | 401 | 403 | 404 | 429 | 502 = 400,
  ) {
    super(message);
    this.name = 'DiscogsError';
  }
}

function getDiscogsApiBase(): string {
  return (process.env.DISCOGS_API_BASE || DEFAULT_DISCOGS_API_BASE).replace(/\/+$/, '');
}

export function stripDiscogsArtistSuffix(name: string): string {
  let result = name.trim();
  result = result.replace(/\*+$/g, '').trim();
  result = result.replace(/\s*\(\d+\)\s*$/g, '').trim();
  result = result.replace(/\*+$/g, '').trim();
  return result;
}

export function parseDiscogsDurationToMs(duration?: string): number | undefined {
  if (!duration) return undefined;
  const trimmed = duration.trim();
  if (!trimmed) return undefined;

  const parts = trimmed.split(':').map((p) => p.trim());
  if (parts.length !== 2 && parts.length !== 3) return undefined;
  if (parts.some((p) => !/^\d+$/.test(p))) return undefined;

  const nums = parts.map((p) => Number.parseInt(p, 10));
  if (nums.some((n) => !Number.isFinite(n) || n < 0)) return undefined;

  let totalSeconds = 0;
  if (nums.length === 2) {
    totalSeconds = nums[0]! * 60 + nums[1]!;
  } else {
    totalSeconds = nums[0]! * 3600 + nums[1]! * 60 + nums[2]!;
  }

  return totalSeconds > 0 ? totalSeconds * 1000 : undefined;
}

export function extractDiscogsId(input: string): { kind: 'release' | 'master'; id: string } | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  if (/^\d+$/.test(trimmed)) {
    return { kind: 'release', id: trimmed };
  }

  const shorthand = trimmed.match(/^\[?([rm])(\d+)\]?$/i);
  if (shorthand?.[1] && shorthand[2]) {
    return {
      kind: shorthand[1].toLowerCase() === 'm' ? 'master' : 'release',
      id: shorthand[2],
    };
  }

  const urlMatch = trimmed.match(/(?:^|\/)(releases?|masters?)\/(\d+)(?:[-/?#]|$)/i);
  if (urlMatch?.[1] && urlMatch[2]) {
    const kind = urlMatch[1].toLowerCase().startsWith('master') ? 'master' : 'release';
    return { kind, id: urlMatch[2] };
  }

  return null;
}

async function fetchDiscogsJson<T>(pathAndQuery: string, token?: string): Promise<T> {
  const cleanToken = token?.trim() || undefined;
  if (!process.env.VITEST) {
    await (cleanToken ? authLimiter.wait() : unauthLimiter.wait());
  }

  const headers: Record<string, string> = {
    Accept: 'application/json',
    'User-Agent': DISCOGS_USER_AGENT,
  };
  if (cleanToken) {
    headers.Authorization = `Discogs token=${cleanToken}`;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const res = await fetch(`${getDiscogsApiBase()}${pathAndQuery}`, {
      method: 'GET',
      headers,
      signal: controller.signal,
    });

    if (res.status === 401 || res.status === 403) {
      await drainResponse(res);
      throw new DiscogsError(
        'Discogs 拒绝访问（私有收藏或权限不足），请填写有效的 Personal Access Token 后重试',
        res.status,
      );
    }
    if (res.status === 404) {
      await drainResponse(res);
      throw new DiscogsError(
        '未找到对应的 Discogs 用户名、收藏夹或唱片条目，请检查输入是否正确',
        404,
      );
    }
    if (res.status === 429) {
      await drainResponse(res);
      throw new DiscogsError(
        '触发 Discogs API 请求频率限制 (HTTP 429)，请稍后再试或配置 Personal Access Token 提高配额',
        429,
      );
    }
    if (!res.ok) {
      await drainResponse(res);
      throw new DiscogsError(`Discogs 接口请求失败 (HTTP ${res.status})`, 502);
    }

    return (await res.json()) as T;
  } catch (err) {
    if (err instanceof DiscogsError) {
      throw err;
    }
    throw new DiscogsError(
      `连接 Discogs 接口失败: ${err instanceof Error ? err.message : String(err)}`,
      502,
    );
  } finally {
    clearTimeout(timer);
  }
}

interface DiscogsArtistEntry {
  name?: string;
  anv?: string;
}

interface DiscogsTrackEntry {
  position?: string;
  type_?: string;
  title?: string;
  duration?: string;
  artists?: DiscogsArtistEntry[];
  sub_tracks?: DiscogsTrackEntry[];
}

interface DiscogsReleaseResponse {
  id?: number;
  title?: string;
  uri?: string;
  artists?: DiscogsArtistEntry[];
  tracklist?: DiscogsTrackEntry[];
  main_release?: number;
}

interface DiscogsPagination {
  page?: number;
  pages?: number;
  items?: number;
}

interface DiscogsCollectionItem {
  id?: number;
  basic_information?: {
    id?: number;
    title?: string;
  };
}

interface DiscogsCollectionResponse {
  pagination?: DiscogsPagination;
  releases?: DiscogsCollectionItem[];
}

interface DiscogsWantlistResponse {
  pagination?: DiscogsPagination;
  wants?: DiscogsCollectionItem[];
}

interface DiscogsFoldersResponse {
  folders?: Array<{
    id?: number;
    name?: string;
    count?: number;
  }>;
}

function cleanArtistList(entries?: DiscogsArtistEntry[]): string[] {
  if (!entries || entries.length === 0) return [];
  const unique = new Set<string>();
  for (const entry of entries) {
    const raw = entry.name?.trim();
    if (!raw) continue;
    const cleaned = stripDiscogsArtistSuffix(raw);
    if (cleaned) {
      unique.add(cleaned);
    }
  }
  return [...unique];
}

function expandReleaseTracklist(
  release: DiscogsReleaseResponse,
  releaseId: string | number,
  startIndex: number,
): ParsedTransferTrack[] {
  const releaseArtists = cleanArtistList(release.artists);
  const albumTitle = release.title?.trim() || undefined;
  const externalUrl = release.uri?.trim() || undefined;
  const output: ParsedTransferTrack[] = [];
  let localCounter = 0;

  const pushTrack = (entry: DiscogsTrackEntry): void => {
    const type = (entry.type_ ?? 'track').toLowerCase();
    if (type === 'heading') return;

    if (type === 'index' && Array.isArray(entry.sub_tracks) && entry.sub_tracks.length > 0) {
      for (const sub of entry.sub_tracks) {
        pushTrack(sub);
      }
      return;
    }

    const title = entry.title?.trim();
    if (!title) return;

    const trackArtists = cleanArtistList(entry.artists);
    const artists = trackArtists.length > 0 ? trackArtists : releaseArtists;
    const pos = entry.position?.trim();
    const durationMs = parseDiscogsDurationToMs(entry.duration);

    output.push({
      index: startIndex + output.length,
      title,
      artists,
      ...(albumTitle ? { album: albumTitle } : {}),
      ...(durationMs !== undefined ? { durationMs } : {}),
      ...(externalUrl ? { externalUrl } : {}),
      sourceTrackId: `discogs:${releaseId}:${pos || localCounter}`,
    });
    localCounter++;
  };

  for (const entry of release.tracklist ?? []) {
    pushTrack(entry);
  }

  return output;
}

export async function listDiscogsFolders(
  username: string,
  token?: string,
): Promise<DiscogsFolderDto[]> {
  const cleanUser = username.trim();
  if (!cleanUser) {
    throw new DiscogsError('请输入 Discogs 用户名', 400);
  }

  const data = await fetchDiscogsJson<DiscogsFoldersResponse>(
    `/users/${encodeURIComponent(cleanUser)}/collection/folders`,
    token,
  );

  return (data.folders ?? []).map((f) => ({
    id: Number(f.id ?? 0),
    name: String(f.name ?? ''),
    count: Number(f.count ?? 0),
  }));
}

export async function parseDiscogsSource(
  req: TransferParseDiscogsRequest,
  fallbackToken?: string,
): Promise<TransferParseResultDto> {
  const effectiveToken = req.token?.trim() || fallbackToken?.trim() || undefined;
  const maxReleases = Math.min(Math.max(req.maxReleases ?? 15, 1), 50);
  const warnings: string[] = [];

  if (req.source === 'release') {
    const rawUrl = req.releaseUrl?.trim() || '';
    const extracted = extractDiscogsId(rawUrl);
    if (!extracted) {
      throw new DiscogsError(
        '请输入有效的 Discogs 唱片链接（如 https://www.discogs.com/release/249504）或 Release / Master ID',
        400,
      );
    }

    let release: DiscogsReleaseResponse;
    let resolvedReleaseId = extracted.id;

    if (extracted.kind === 'master') {
      const master = await fetchDiscogsJson<DiscogsReleaseResponse>(
        `/masters/${encodeURIComponent(extracted.id)}`,
        effectiveToken,
      );
      if (Array.isArray(master.tracklist) && master.tracklist.length > 0) {
        release = master;
        resolvedReleaseId = String(master.id ?? extracted.id);
      } else if (master.main_release) {
        resolvedReleaseId = String(master.main_release);
        release = await fetchDiscogsJson<DiscogsReleaseResponse>(
          `/releases/${encodeURIComponent(resolvedReleaseId)}`,
          effectiveToken,
        );
      } else {
        release = master;
      }
    } else {
      release = await fetchDiscogsJson<DiscogsReleaseResponse>(
        `/releases/${encodeURIComponent(extracted.id)}`,
        effectiveToken,
      );
      resolvedReleaseId = String(release.id ?? extracted.id);
    }

    const tracks = expandReleaseTracklist(release, resolvedReleaseId, 0);
    if (tracks.length === 0) {
      throw new DiscogsError('该 Discogs 唱片条目中未包含可解析的曲目列表', 400);
    }

    const releaseArtists = cleanArtistList(release.artists);
    const title = release.title?.trim() || `Discogs Release ${resolvedReleaseId}`;
    const playlistName =
      releaseArtists.length > 0 && releaseArtists[0]!.toLowerCase() !== 'various'
        ? `${releaseArtists[0]} - ${title}`
        : title;

    return {
      sourceType: 'discogs',
      detectedFormat: 'discogs_release',
      detectedPlatform: 'discogs',
      playlistName,
      resolvedUrl: release.uri?.trim() || rawUrl,
      tracks,
      warnings,
    };
  }

  const username = req.username?.trim() || '';
  if (!username) {
    throw new DiscogsError('请填写 Discogs 用户名，或在系统设置中预先保存默认用户名', 400);
  }

  const releaseIds: number[] = [];
  const seenReleaseIds = new Set<number>();
  let totalItems = 0;

  if (req.source === 'collection') {
    const folderId = req.folderId ?? 0;
    let page = 1;
    let totalPages = 1;

    while (releaseIds.length < maxReleases && page <= totalPages) {
      const data = await fetchDiscogsJson<DiscogsCollectionResponse>(
        `/users/${encodeURIComponent(username)}/collection/folders/${folderId}/releases?per_page=50&page=${page}`,
        effectiveToken,
      );
      totalPages = Math.max(1, Number(data.pagination?.pages ?? 1));
      totalItems = Math.max(totalItems, Number(data.pagination?.items ?? 0));
      const items = data.releases ?? [];
      if (items.length === 0) break;

      for (const item of items) {
        if (releaseIds.length >= maxReleases) break;
        const rid = item.basic_information?.id ?? item.id;
        if (typeof rid === 'number' && Number.isFinite(rid) && !seenReleaseIds.has(rid)) {
          seenReleaseIds.add(rid);
          releaseIds.push(rid);
        }
      }
      page++;
    }
  } else {
    let page = 1;
    let totalPages = 1;

    while (releaseIds.length < maxReleases && page <= totalPages) {
      const data = await fetchDiscogsJson<DiscogsWantlistResponse>(
        `/users/${encodeURIComponent(username)}/wants?per_page=50&page=${page}`,
        effectiveToken,
      );
      totalPages = Math.max(1, Number(data.pagination?.pages ?? 1));
      totalItems = Math.max(totalItems, Number(data.pagination?.items ?? 0));
      const items = data.wants ?? [];
      if (items.length === 0) break;

      for (const item of items) {
        if (releaseIds.length >= maxReleases) break;
        const rid = item.basic_information?.id ?? item.id;
        if (typeof rid === 'number' && Number.isFinite(rid) && !seenReleaseIds.has(rid)) {
          seenReleaseIds.add(rid);
          releaseIds.push(rid);
        }
      }
      page++;
    }
  }

  if (releaseIds.length === 0) {
    throw new DiscogsError(
      req.source === 'collection'
        ? `未在用户 ${username} 的 Discogs 收藏中找到唱片条目`
        : `未在用户 ${username} 的 Discogs 心愿单中找到唱片条目`,
      400,
    );
  }

  if (totalItems > maxReleases) {
    warnings.push(
      `该列表共有 ${totalItems} 张唱片，本次按上限解析前 ${maxReleases} 张唱片曲目`,
    );
  }

  const tracks: ParsedTransferTrack[] = [];
  for (const rid of releaseIds) {
    try {
      const release = await fetchDiscogsJson<DiscogsReleaseResponse>(
        `/releases/${rid}`,
        effectiveToken,
      );
      const expanded = expandReleaseTracklist(release, rid, tracks.length);
      tracks.push(...expanded);
    } catch (err) {
      if (
        err instanceof DiscogsError &&
        (err.statusCode === 401 || err.statusCode === 403 || err.statusCode === 429)
      ) {
        throw err;
      }
      warnings.push(
        `跳过无法读取的 Discogs 唱片 #${rid}: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  if (tracks.length === 0) {
    throw new DiscogsError('所选 Discogs 唱片均未包含可解析的曲目列表', 400);
  }

  const playlistName =
    req.source === 'collection'
      ? req.folderId && req.folderId > 0
        ? `Discogs 收藏夹 #${req.folderId} (${username})`
        : `Discogs 实体唱片收藏 (${username})`
      : `Discogs 心愿单 (${username})`;

  return {
    sourceType: 'discogs',
    detectedFormat: req.source === 'collection' ? 'discogs_collection' : 'discogs_wantlist',
    detectedPlatform: 'discogs',
    playlistName,
    tracks,
    warnings,
  };
}
