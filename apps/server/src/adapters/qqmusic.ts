import crypto from 'node:crypto';
import { BoundedMap } from '../core/bounded-map.js';
import {
  sanitizePlatformCookie,
  type CanonicalTrack,
  type DeadTrackReason,
  type PlaylistSummary,
} from '@tunesync/shared';
import { toSimplifiedChinese } from '../core/classifier/rules.js';
import {
  chunkArray,
  computeTrackListFingerprint,
  drainResponse,
  fetchWithRetry,
  MinIntervalLimiter,
  RateLimitError,
  type AccountContext,
  type AuthHealth,
  type MusicPlatformAdapter,
  type QQMusicCredentials,
  type SearchQuery,
} from './base.js';
import { syncEventBus } from '../core/events.js';

const QQ_USER_AGENT =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36';

export const QQ_DAILY30_PLAYLIST_ID = 'ephemeral:qq_daily30';

interface QQRecommendFeedCard {
  id?: string | number;
  title?: string;
  sub_title?: string;
  cover?: string;
  jumptype?: number;
  miscellany?: {
    dirid?: string | number;
    dttype?: string;
    rcmd_reason?: string;
  };
}

const ZZC_PART_1_INDEXES = [23, 14, 6, 36, 16, 40, 7, 19];
const ZZC_PART_2_INDEXES = [16, 1, 32, 12, 19, 27, 8, 5];
const ZZC_SCRAMBLE_VALUES = [
  89, 39, 179, 150, 218, 82, 58, 252, 177, 52, 186, 123, 120, 64, 242, 133, 143, 161, 121, 179,
];

export function computeQQMusicZzcSign(body: string): string {
  const hash = crypto.createHash('sha1').update(body).digest('hex').toUpperCase();
  const part1 = ZZC_PART_1_INDEXES.filter((i) => i < hash.length)
    .map((i) => hash[i])
    .join('');
  const part2 = ZZC_PART_2_INDEXES.map((i) => hash[i]).join('');
  const scrambled = Buffer.alloc(20);
  for (let i = 0; i < 20; i++) {
    scrambled[i] = ZZC_SCRAMBLE_VALUES[i]! ^ parseInt(hash.slice(i * 2, i * 2 + 2), 16);
  }
  const b64Part = scrambled.toString('base64').replace(/[\\/+=]/g, '');
  return `zzc${part1}${b64Part}${part2}`.toLowerCase();
}

export function extractQQPlaylistId(input: string): string {
  const trimmed = input.trim();
  if (trimmed === QQ_DAILY30_PLAYLIST_ID) return trimmed;
  if (/^\d+$/.test(trimmed)) return trimmed;
  const match =
    trimmed.match(/playlist\/(\d+)/i) ??
    trimmed.match(/[?&](?:id|disstid|tid)=(\d+)/i) ??
    trimmed.match(/(\d{6,})/);
  return match?.[1] ?? trimmed;
}

function parseCookieField(cookie: string | undefined, key: string): string | undefined {
  if (!cookie) return undefined;
  const regex = new RegExp(`(?:^|;\\s*)${key}=([^;]+)`, 'i');
  const match = cookie.match(regex);
  return match?.[1]?.trim();
}

function mergeQQCookie(
  existingCookie: string | undefined,
  updates: Record<string, string | undefined>,
): string {
  const orderedKeys: string[] = [];
  const entries = new Map<string, { rawKey: string; value: string }>();

  const applyPair = (rawKey: string, value: string | undefined) => {
    const trimmedKey = rawKey.trim();
    const trimmedVal = value?.trim();
    if (!trimmedKey || !trimmedVal) return;
    const lower = trimmedKey.toLowerCase();
    if (!entries.has(lower)) {
      orderedKeys.push(lower);
    }
    entries.set(lower, { rawKey: trimmedKey, value: trimmedVal });
  };

  if (existingCookie) {
    for (const part of existingCookie.split(';')) {
      const idx = part.indexOf('=');
      if (idx <= 0) continue;
      applyPair(part.slice(0, idx), part.slice(idx + 1));
    }
  }

  for (const [k, v] of Object.entries(updates)) {
    applyPair(k, v);
  }

  const rawMerged = orderedKeys
    .map((lower) => {
      const item = entries.get(lower)!;
      return `${item.rawKey}=${item.value}`;
    })
    .join('; ');

  return sanitizePlatformCookie('qqmusic', rawMerged).sanitizedCookie || rawMerged;
}

function extractSetCookiePairs(res: Response): Record<string, string> {
  const result: Record<string, string> = {};
  const headersObj = res.headers as Headers & { getSetCookie?: () => string[] };
  const rawList =
    typeof headersObj.getSetCookie === 'function'
      ? headersObj.getSetCookie()
      : res.headers.get('set-cookie')
        ? [res.headers.get('set-cookie')!]
        : [];
  for (const line of rawList) {
    const firstPart = line.split(';')[0]?.trim();
    if (!firstPart) continue;
    const eqIdx = firstPart.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = firstPart.slice(0, eqIdx).trim();
    const val = firstPart.slice(eqIdx + 1).trim();
    if (key && val) {
      result[key] = val;
    }
  }
  return result;
}

function hasQQRefreshToken(cookie: string | undefined): boolean {
  return Boolean(
    parseCookieField(cookie, 'psrf_qqrefresh_token') ||
      parseCookieField(cookie, 'wxrefresh_token'),
  );
}

function isQQCookieOlderThanHours(cookie: string | undefined, thresholdHours: number): boolean {
  const raw = parseCookieField(cookie, 'psrf_musickey_createtime');
  if (!raw || !/^\d+$/.test(raw)) return false;
  const createdAtSec = Number(raw);
  if (!Number.isFinite(createdAtSec) || createdAtSec < 1_000_000_000) return false;
  return Date.now() / 1000 - createdAtSec >= thresholdHours * 3600;
}

function computeGtk(cookie?: string): number {
  const token =
    parseCookieField(cookie, 'qqmusic_key') ??
    parseCookieField(cookie, 'qm_keyst') ??
    parseCookieField(cookie, 'p_skey') ??
    '';
  let hash = 5381;
  for (let i = 0; i < token.length; i++) {
    hash += (hash << 5) + token.charCodeAt(i);
  }
  return hash & 0x7fffffff;
}

function resolveUin(creds: QQMusicCredentials): string {
  if (creds.uin && /^\d+$/.test(creds.uin.trim())) return creds.uin.trim();
  const fromCookie =
    parseCookieField(creds.cookie, 'uin') ??
    parseCookieField(creds.cookie, 'wxuin') ??
    parseCookieField(creds.cookie, 'p_uin') ??
    '';
  return fromCookie.replace(/^[o0]+/i, '') || '0';
}

interface QQRawSinger {
  name?: string;
}

export interface QQRawSong {
  mid?: string;
  songmid?: string;
  id?: number | string;
  songid?: number | string;
  type?: number;
  songtype?: number;
  name?: string;
  songname?: string;
  title?: string;
  subtitle?: string;
  singer?: QQRawSinger[];
  album?: { name?: string; mid?: string };
  albumname?: string;
  albummid?: string;
  interval?: number;
  isrc?: string;
  time_public?: string;
  status?: number;
  action?: {
    switch?: number;
    msg?: number;
    alert?: number;
  };
  pay?: {
    payplay?: number;
    pay_play?: number;
  };
}

export function mapQQSong(raw: QQRawSong): CanonicalTrack | null {
  const trackId = String(raw.mid ?? raw.songmid ?? raw.id ?? raw.songid ?? '').trim();
  const title = (raw.title ?? raw.name ?? raw.songname ?? '').trim();
  if (!trackId || !title) return null;

  const artists = (raw.singer ?? [])
    .map((s) => s.name?.trim())
    .filter((v): v is string => Boolean(v));
  const albumMid = raw.album?.mid ?? raw.albummid;

  const actionSwitch = raw.action?.switch;
  const actionMsg = raw.action?.msg;
  const payPlay = raw.pay?.payplay ?? raw.pay?.pay_play;

  let availability: 'AVAILABLE' | 'UNAVAILABLE' = 'AVAILABLE';
  let unavailableReason: DeadTrackReason | undefined;
  let unavailableDetail: string | undefined;

  if (actionSwitch === 0) {
    availability = 'UNAVAILABLE';
    unavailableReason = 'COPYRIGHT_REMOVED';
    unavailableDetail = 'QQ 音乐版权下架 (action.switch=0)';
  } else if (actionMsg === 3) {
    availability = 'UNAVAILABLE';
    unavailableReason = 'COPYRIGHT_REMOVED';
    unavailableDetail = 'QQ 音乐版权受限无法播放 (action.msg=3)';
  } else if (actionMsg === 13) {
    availability = 'UNAVAILABLE';
    unavailableReason = 'REGION_RESTRICTED';
    unavailableDetail = 'QQ 音乐地区/版权受限 (action.msg=13)';
  } else if (raw.status === 2) {
    availability = 'UNAVAILABLE';
    unavailableReason = 'COPYRIGHT_REMOVED';
    unavailableDetail = 'QQ 音乐歌曲已下架 (status=2)';
  } else if (typeof actionSwitch === 'number' && (actionSwitch & 1) === 0 && payPlay !== 1) {
    availability = 'UNAVAILABLE';
    unavailableReason = 'COPYRIGHT_REMOVED';
    unavailableDetail = `QQ 音乐当前无播放权限 (action.switch=${actionSwitch})`;
  }

  return {
    platform: 'qqmusic',
    trackId,
    title,
    subtitle: raw.subtitle?.trim() || undefined,
    artists: artists.length > 0 ? artists : ['Unknown Artist'],
    album: raw.album?.name?.trim() || raw.albumname?.trim() || undefined,
    releaseDate: raw.time_public?.trim() || undefined,
    durationMs: typeof raw.interval === 'number' && raw.interval > 0 ? raw.interval * 1000 : undefined,
    isrc: raw.isrc?.trim() || undefined,
    coverUrl: albumMid
      ? `https://y.gtimg.cn/music/photo_new/T002R300x300M000${albumMid}.jpg`
      : undefined,
    externalUrl: `https://y.qq.com/n/ryqq/songDetail/${trackId}`,
    availability,
    ...(unavailableReason ? { unavailableReason } : {}),
    ...(unavailableDetail ? { unavailableDetail } : {}),
  };
}

export class QQMusicAdapter implements MusicPlatformAdapter<QQMusicCredentials> {
  readonly platform = 'qqmusic' as const;
  private readonly limiter = new MinIntervalLimiter(
    process.env.VITEST ? 0 : 1200,
    process.env.VITEST ? 0 : 600,
  );
  private readonly songMetaByMid = new BoundedMap<string, { songId: number; songType: number }>(20_000);
  private readonly dirIdByTid = new BoundedMap<string, number>(2_000);
  private readonly expectedCountByTid = new BoundedMap<string, number>(2_000);
  private readonly playlistTitleById = new BoundedMap<string, string>(2_000);
  private readonly inFlightRefresh = new Map<
    string,
    Promise<{ refreshed: boolean; nick?: string; expiresInSec?: number }>
  >();

  getCachedPlaylistTitle(playlistId: string): string | null {
    const dissid = extractQQPlaylistId(playlistId);
    return this.playlistTitleById.get(dissid) ?? null;
  }

  private cacheRawSongs(songs: QQRawSong[]): void {
    for (const raw of songs) {
      const mid = String(raw.mid ?? raw.songmid ?? '').trim();
      const rawId = Number(raw.id ?? raw.songid ?? 0);
      if (mid && Number.isFinite(rawId) && rawId > 0) {
        const songType = Number(raw.type ?? raw.songtype ?? 0) || 0;
        this.songMetaByMid.set(mid, { songId: rawId, songType });
      }
    }
  }

  private buildHeaders(creds: QQMusicCredentials): Record<string, string> {
    const headers: Record<string, string> = {
      'User-Agent': QQ_USER_AGENT,
      Referer: 'https://y.qq.com/',
      Origin: 'https://y.qq.com',
      Accept: 'application/json, text/plain, */*',
    };
    if (creds.mode === 'cookie' && creds.cookie) {
      headers.Cookie = creds.cookie;
    }
    return headers;
  }

  private async postMusicu<T>(
    creds: QQMusicCredentials,
    payload: Record<string, unknown>,
    signed = false,
    rateLimitAttempt = 0,
    commOverrides?: Record<string, unknown>,
  ): Promise<T> {
    await this.limiter.wait();
    const authst =
      parseCookieField(creds.cookie, 'qm_keyst') ??
      parseCookieField(creds.cookie, 'qqmusic_key') ??
      '';
    const rawLoginType = parseCookieField(creds.cookie, 'tmeLoginType');
    const tmeLoginType =
      rawLoginType && /^\d+$/.test(rawLoginType) ? Number(rawLoginType) : undefined;
    const body = JSON.stringify({
      comm: {
        ct: 24,
        cv: 4747474,
        uin: resolveUin(creds),
        ...(authst ? { authst } : {}),
        ...(tmeLoginType ? { tmeLoginType } : {}),
        g_tk: computeGtk(creds.cookie),
        format: 'json',
        ...(commOverrides ?? {}),
      },
      ...payload,
    });
    const url = signed
      ? `https://u6.y.qq.com/cgi-bin/musics.fcg?sign=${computeQQMusicZzcSign(body)}`
      : 'https://u.y.qq.com/cgi-bin/musicu.fcg';
    const res = await fetchWithRetry(url, {
      method: 'POST',
      headers: {
        ...this.buildHeaders(creds),
        'Content-Type': 'application/json;charset=utf-8',
      },
      body,
    });

    if (res.status === 429) {
      const retryHeader = Number(res.headers.get('retry-after') ?? '');
      await drainResponse(res);
      const sec =
        Number.isFinite(retryHeader) && retryHeader > 0
          ? retryHeader
          : Math.min(4 * Math.pow(2, rateLimitAttempt), 20);
      if (rateLimitAttempt < 2 && sec <= 30) {
        if (!process.env.VITEST) {
          syncEventBus.emit({
            type: 'track_processed',
            message: `QQ 音乐触发限流 (HTTP 429)，等待 ${sec} 秒后自动重试...`,
            timestamp: Date.now(),
          });
        }
        await new Promise((r) => setTimeout(r, process.env.VITEST ? 20 : sec * 1000));
        return this.postMusicu<T>(creds, payload, signed, rateLimitAttempt + 1);
      }
      throw new RateLimitError('qqmusic', sec, `QQ 音乐触发限流 (HTTP 429)，需等待约 ${sec} 秒`);
    }

    if (!res.ok) {
      await drainResponse(res);
      throw new Error(`QQ Music API HTTP ${res.status}`);
    }
    return (await res.json()) as T;
  }

  private async resolveDirId(creds: QQMusicCredentials, playlistId: string): Promise<number> {
    const dissid = extractQQPlaylistId(playlistId);
    const uin = resolveUin(creds);
    const cacheKey = `${uin}:${dissid}`;
    const cached = this.dirIdByTid.get(cacheKey);
    if (cached !== undefined) return cached;

    // Fetch user's created playlists (including "我喜欢" dirid=201) to map 10-digit tid -> numeric dirid
    const gtk = computeGtk(creds.cookie);
    await this.limiter.wait();
    const url = new URL('https://c.y.qq.com/rsc/fcgi-bin/fcg_user_created_diss');
    url.searchParams.set('hostuin', uin);
    url.searchParams.set('sin', '0');
    url.searchParams.set('size', '100');
    url.searchParams.set('r', String(Date.now()));
    url.searchParams.set('g_tk', String(gtk));
    url.searchParams.set('format', 'json');
    url.searchParams.set('inCharset', 'utf8');
    url.searchParams.set('outCharset', 'utf-8');

    const res = await fetchWithRetry(url, { headers: this.buildHeaders(creds) });
    if (!res.ok) {
      await drainResponse(res);
      throw new Error(`查询 QQ 音乐歌单目录 dirId 失败 HTTP ${res.status}`);
    }
    const json = (await res.json()) as {
      code?: number;
      data?: {
        disslist?: Array<{ tid?: number | string; dirid?: number | string }>;
      };
    };
    if (json.code && json.code !== 0) {
      throw new Error(`QQ 音乐目录查询返回错误码 ${json.code}，Cookie 可能已过期`);
    }

    for (const item of json.data?.disslist ?? []) {
      const tid = String(item.tid ?? '').trim();
      const dirid = Number(item.dirid);
      if (tid && tid !== '0' && Number.isFinite(dirid) && dirid > 0) {
        this.dirIdByTid.set(`${uin}:${tid}`, dirid);
      }
    }

    const resolved = this.dirIdByTid.get(cacheKey);
    if (resolved !== undefined) return resolved;

    // Allow passing small integer dirId directly (e.g. 201)
    const numeric = Number(dissid);
    if (Number.isFinite(numeric) && numeric > 0 && numeric <= 10_000) {
      return numeric;
    }

    throw new Error(
      `未在当前 QQ 音乐账号的自建歌单中找到歌单 ${dissid} 的 dirId（仅支持写入本人「我喜欢」或自建歌单）`,
    );
  }

  private async resolveSongInfos(
    creds: QQMusicCredentials,
    trackIds: string[],
  ): Promise<Array<{ songType: number; songId: number }>> {
    const cleanedKeys = trackIds.map((rawId) => rawId.trim()).filter(Boolean);
    if (cleanedKeys.length === 0) return [];

    // Collect unique uncached non-numeric songMids to batch-resolve via CgiGetTrackInfo
    const uncachedMids: string[] = [];
    const seenUncached = new Set<string>();
    for (const key of cleanedKeys) {
      if (/^\d+$/.test(key)) continue;
      if (this.songMetaByMid.has(key) || seenUncached.has(key)) continue;
      seenUncached.add(key);
      uncachedMids.push(key);
    }

    if (uncachedMids.length > 0) {
      for (const batch of chunkArray(uncachedMids, 100)) {
        try {
          const res = await this.postMusicu<{
            req_0?: {
              code?: number;
              data?: { tracks?: QQRawSong[] };
            };
          }>(creds, {
            req_0: {
              module: 'music.trackInfo.UniformRuleCtrl',
              method: 'CgiGetTrackInfo',
              param: {
                mids: batch,
                types: batch.map(() => 0),
              },
            },
          });
          const tracks = res.req_0?.data?.tracks;
          if (Array.isArray(tracks) && tracks.length > 0) {
            this.cacheRawSongs(tracks);
          }
        } catch {
          // Fall back to per-song get_song_detail_yqq below for any missing items
        }
      }
    }

    const result: Array<{ songType: number; songId: number }> = [];
    for (const key of cleanedKeys) {
      if (/^\d+$/.test(key)) {
        result.push({ songType: 0, songId: Number(key) });
        continue;
      }
      const cached = this.songMetaByMid.get(key);
      if (cached) {
        result.push(cached);
        continue;
      }
      // Fallback: look up numeric songId from songMid via get_song_detail_yqq
      const detail = await this.postMusicu<{
        req_0?: {
          code?: number;
          data?: { track_info?: { id?: number; type?: number } };
        };
      }>(creds, {
        req_0: {
          module: 'music.pf_song_detail_svr',
          method: 'get_song_detail_yqq',
          param: { song_mid: key, song_type: 0 },
        },
      });
      const songId = Number(detail.req_0?.data?.track_info?.id ?? 0);
      const songType = Number(detail.req_0?.data?.track_info?.type ?? 0) || 0;
      if (Number.isFinite(songId) && songId > 0) {
        const meta = { songId, songType };
        this.songMetaByMid.set(key, meta);
        result.push(meta);
      }
    }
    return result;
  }

  /**
   * Strict read-only session verification:
   * Unlike fcg_user_created_diss / PlaylistBaseRead.GetPlaylistByUin / RecommendFeed (which silently
   * degrade to public/guest responses when qm_keyst expires), GetLoginUserInfo strictly returns
   * code=1000 whenever the login session is expired and code=0 with user profile when valid.
   */
  private async verifyLoginUserInfo(creds: QQMusicCredentials): Promise<{
    valid: boolean;
    expired: boolean;
    nick?: string;
    code?: number;
  }> {
    const res = await this.postMusicu<{
      code?: number;
      req_0?: {
        code?: number;
        data?: {
          info?: {
            nick?: string;
          };
        };
      };
    }>(creds, {
      req_0: {
        module: 'music.UserInfo.userInfoServer',
        method: 'GetLoginUserInfo',
        param: {},
      },
    });
    const outerCode = res.code ?? 0;
    const reqCode = res.req_0?.code ?? -1;
    if (outerCode === 1000 || reqCode === 1000) {
      return { valid: false, expired: true, code: 1000 };
    }
    if (outerCode === 0 && reqCode === 0) {
      return {
        valid: true,
        expired: false,
        nick: res.req_0?.data?.info?.nick?.trim() || undefined,
        code: 0,
      };
    }
    return { valid: false, expired: false, code: outerCode || reqCode };
  }

  /**
   * Silently renews QQ Music's ~72h qm_keyst / qqmusic_key via music.login.LoginServer.Login (cmd=1)
   * using psrf_qqrefresh_token (QQ login) or wxrefresh_token (WeChat login), then persists the
   * updated cookie through account.onCredentialsUpdated.
   */
  async refreshSessionCookie(
    account: AccountContext<QQMusicCredentials>,
  ): Promise<{ refreshed: boolean; nick?: string; expiresInSec?: number }> {
    const creds = account.credentials;
    if (creds.mode !== 'cookie' || !creds.cookie?.trim()) {
      return { refreshed: false };
    }
    const uin = resolveUin(creds);
    if (uin === '0') {
      return { refreshed: false };
    }

    const authst =
      parseCookieField(creds.cookie, 'qm_keyst') ??
      parseCookieField(creds.cookie, 'qqmusic_key') ??
      '';
    const rawLoginType = parseCookieField(creds.cookie, 'login_type');
    const rawTmeLoginType = parseCookieField(creds.cookie, 'tmeLoginType');
    const qqRefreshToken = parseCookieField(creds.cookie, 'psrf_qqrefresh_token') ?? '';
    const wxRefreshToken = parseCookieField(creds.cookie, 'wxrefresh_token') ?? '';
    const isWx =
      (authst.startsWith('W_X_') || rawLoginType === '2' || rawTmeLoginType === '1') &&
      Boolean(wxRefreshToken);
    const refreshToken = isWx ? wxRefreshToken : qqRefreshToken || wxRefreshToken;
    if (!refreshToken) {
      return { refreshed: false };
    }
    const effectiveIsWx = isWx || (!qqRefreshToken && Boolean(wxRefreshToken));

    const cacheKey = account.id || uin;
    const existing = this.inFlightRefresh.get(cacheKey);
    if (existing) {
      return existing;
    }

    const task = (async () => {
      try {
        await this.limiter.wait();
        const openid = effectiveIsWx
          ? (parseCookieField(creds.cookie, 'wxopenid') ?? '')
          : (parseCookieField(creds.cookie, 'psrf_qqopenid') ?? '');
        const unionid = effectiveIsWx
          ? (parseCookieField(creds.cookie, 'wxunionid') ?? '')
          : (parseCookieField(creds.cookie, 'psrf_qqunionid') ?? '');
        const accessToken = parseCookieField(creds.cookie, 'psrf_qqaccess_token') ?? '';
        const tmeLoginType = effectiveIsWx ? 1 : 2;
        const body = JSON.stringify({
          comm: {
            ct: 24,
            cv: 4747474,
            tmeLoginType,
            uin,
            ...(authst ? { authst } : {}),
            g_tk: computeGtk(creds.cookie),
            format: 'json',
          },
          req_0: {
            module: 'music.login.LoginServer',
            method: 'Login',
            param: {
              cmd: 1,
              refresh_token: refreshToken,
              refresh_key: refreshToken,
              musickey: authst,
              musicid: Number(uin),
              str_musicid: uin,
              openid,
              unionid,
              access_token: accessToken,
              strAppid: effectiveIsWx ? 'wx48db31d50e334801' : '100497308',
            },
          },
        });

        const res = await fetchWithRetry('https://u.y.qq.com/cgi-bin/musicu.fcg', {
          method: 'POST',
          headers: {
            ...this.buildHeaders(creds),
            'Content-Type': 'application/json;charset=utf-8',
          },
          body,
        });
        if (!res.ok) {
          await drainResponse(res);
          return { refreshed: false };
        }

        const setCookieUpdates = extractSetCookiePairs(res);
        const json = (await res.json()) as {
          code?: number;
          req_0?: {
            code?: number;
            data?: {
              musickey?: string;
              musickeyCreateTime?: number;
              keyExpiresIn?: number;
              refresh_token?: string;
              refresh_key?: string;
              access_token?: string;
              openid?: string;
              unionid?: string;
              encryptUin?: string;
              str_musicid?: string;
              nick?: string;
            };
          };
        };

        const data = json.req_0?.data;
        const newKey = data?.musickey?.trim() || setCookieUpdates.qm_keyst || setCookieUpdates.qqmusic_key;
        if ((json.code ?? 0) !== 0 || (json.req_0?.code ?? -1) !== 0 || !newKey) {
          return { refreshed: false };
        }

        const createTime =
          data?.musickeyCreateTime && data.musickeyCreateTime > 1_000_000_000
            ? String(data.musickeyCreateTime)
            : String(Math.floor(Date.now() / 1000));
        const nextRefresh = data?.refresh_token?.trim() || data?.refresh_key?.trim() || undefined;
        const nextCookie = mergeQQCookie(creds.cookie, {
          ...setCookieUpdates,
          qm_keyst: newKey,
          qqmusic_key: newKey,
          psrf_musickey_createtime: createTime,
          ...(effectiveIsWx
            ? {
                wxrefresh_token: nextRefresh,
                wxopenid: data?.openid?.trim() || undefined,
                wxunionid: data?.unionid?.trim() || undefined,
              }
            : {
                psrf_qqrefresh_token: nextRefresh,
                psrf_qqaccess_token: data?.access_token?.trim() || undefined,
                psrf_qqopenid: data?.openid?.trim() || undefined,
                psrf_qqunionid: data?.unionid?.trim() || undefined,
              }),
          euin: data?.encryptUin?.trim() || undefined,
          uin: data?.str_musicid?.trim() || uin,
          tmeLoginType: String(tmeLoginType),
        });

        const updated: QQMusicCredentials = {
          ...creds,
          cookie: nextCookie,
          uin: creds.uin || data?.str_musicid?.trim() || uin,
        };
        account.credentials = updated;
        await account.onCredentialsUpdated?.(updated);

        return {
          refreshed: true,
          nick: data?.nick?.trim() || undefined,
          expiresInSec:
            typeof data?.keyExpiresIn === 'number' && data.keyExpiresIn > 0
              ? data.keyExpiresIn
              : 259200,
        };
      } catch {
        return { refreshed: false };
      } finally {
        this.inFlightRefresh.delete(cacheKey);
      }
    })();

    this.inFlightRefresh.set(cacheKey, task);
    return task;
  }

  /**
   * Proactively renews QQ Music's 72h session key once it reaches thresholdHours (default 48h),
   * preventing unexpected mid-sync code=1000 failures.
   */
  async ensureFreshCookieIfNeeded(
    account: AccountContext<QQMusicCredentials>,
    thresholdHours = 48,
  ): Promise<boolean> {
    const creds = account.credentials;
    if (creds.mode !== 'cookie' || !creds.cookie?.trim()) return false;
    if (!hasQQRefreshToken(creds.cookie)) return false;
    if (!isQQCookieOlderThanHours(creds.cookie, thresholdHours)) return false;
    const { refreshed } = await this.refreshSessionCookie(account);
    return refreshed;
  }

  async checkAuthHealth(account: AccountContext<QQMusicCredentials>): Promise<AuthHealth> {
    const creds = account.credentials;
    if (creds.mode === 'public_only') {
      return {
        status: 'ACTIVE',
        message: '公开歌单模式已就绪（无需 Cookie，仅支持读取公开歌单）',
      };
    }

    if (!creds.cookie?.trim()) {
      return { status: 'EXPIRED', message: '未提供 QQ 音乐 Cookie' };
    }

    const uin = resolveUin(creds);
    if (uin === '0') {
      return {
        status: 'EXPIRED',
        message: '未能从 Cookie 中解析出 uin / wxuin，请确认复制了完整 Cookie',
      };
    }

    const authKey =
      parseCookieField(creds.cookie, 'qm_keyst') ??
      parseCookieField(creds.cookie, 'qqmusic_key');
    if (!authKey) {
      return {
        status: 'EXPIRED',
        message:
          'Cookie 中缺少登录凭证 (qm_keyst / qqmusic_key)，当前仅能读取公开歌单，无法创建或写入歌单。请重新更新完整 QQ 音乐 Cookie。',
      };
    }

    try {
      const canAutoRefresh = hasQQRefreshToken(account.credentials.cookie);
      let probe = await this.verifyLoginUserInfo(account.credentials);
      let autoRenewed = false;

      if (probe.expired) {
        // Attempt silent automatic renewal before reporting EXPIRED
        if (canAutoRefresh) {
          const refreshRes = await this.refreshSessionCookie(account);
          if (refreshRes.refreshed) {
            const recheck = await this.verifyLoginUserInfo(account.credentials);
            if (recheck.valid) {
              probe = recheck;
              autoRenewed = true;
            }
          }
        }
      } else if (probe.valid && canAutoRefresh && isQQCookieOlderThanHours(account.credentials.cookie, 48)) {
        // Proactively rotate keys nearing the 72h boundary during health check
        const refreshRes = await this.refreshSessionCookie(account);
        if (refreshRes.refreshed) {
          autoRenewed = true;
        }
      }

      if (!probe.valid) {
        return {
          status: 'EXPIRED',
          message: canAutoRefresh
            ? `QQ 音乐登录态已过期 (code=${probe.code ?? 1000})，已尝试自动续期但未成功（refresh_token 可能已失效）。请前往「账号管理」重新更新 QQ 音乐 Cookie。`
            : `QQ 音乐登录态已过期 (code=${probe.code ?? 1000})，且当前 Cookie 缺少续期字段 (psrf_qqrefresh_token / wxrefresh_token)。请复制完整的 QQ 音乐 Cookie 更新后即可支持自动续期。`,
        };
      }

      const playlists = await this.listUserPlaylists(account);
      const identityLabel = probe.nick ? `${probe.nick} · uin: ${uin}` : `uin: ${uin}`;
      const renewNote = autoRenewed
        ? '已自动续期'
        : canAutoRefresh
          ? '支持自动续期'
          : '未含续期凭证，约 72 小时后需重新更新';
      return {
        status: 'ACTIVE',
        message: `Cookie 有效（${identityLabel}，可读写 ${playlists.length} 个自建歌单，${renewNote}）`,
      };
    } catch (err) {
      return {
        status: 'EXPIRED',
        message: `QQ 音乐凭证校验失败：${err instanceof Error ? err.message : String(err)}`,
      };
    }
  }

  async listUserPlaylists(account: AccountContext<QQMusicCredentials>): Promise<PlaylistSummary[]> {
    const creds = account.credentials;
    if (creds.mode === 'public_only') {
      return [];
    }

    const uin = resolveUin(creds);
    const gtk = computeGtk(creds.cookie);
    await this.limiter.wait();

    const url = new URL('https://c.y.qq.com/rsc/fcgi-bin/fcg_user_created_diss');
    url.searchParams.set('hostuin', uin);
    url.searchParams.set('sin', '0');
    url.searchParams.set('size', '100');
    url.searchParams.set('r', String(Date.now()));
    url.searchParams.set('g_tk', String(gtk));
    url.searchParams.set('format', 'json');
    url.searchParams.set('inCharset', 'utf8');
    url.searchParams.set('outCharset', 'utf-8');

    const res = await fetchWithRetry(url, { headers: this.buildHeaders(creds) });
    if (!res.ok) {
      await drainResponse(res);
      throw new Error(`获取 QQ 音乐歌单列表失败 HTTP ${res.status}`);
    }
    const json = (await res.json()) as {
      code?: number;
      data?: {
        disslist?: Array<{
          tid?: number | string;
          diss_name?: string;
          song_cnt?: number;
          diss_cover?: string;
        }>;
      };
    };

    if (json.code && json.code !== 0) {
      throw new Error(`QQ 音乐返回错误码 ${json.code}，Cookie 可能已过期`);
    }

    const list = json.data?.disslist ?? [];
    for (const item of list) {
      const tid = String(item.tid ?? '').trim();
      const dirid = Number((item as { dirid?: number | string }).dirid);
      if (tid && tid !== '0' && Number.isFinite(dirid) && dirid > 0) {
        this.dirIdByTid.set(`${uin}:${tid}`, dirid);
      }
      if (tid && tid !== '0' && typeof item.song_cnt === 'number' && item.song_cnt > 0) {
        this.expectedCountByTid.set(`${uin}:${tid}`, item.song_cnt);
      }
    }
    return list
      .filter((item) => item.tid && String(item.tid) !== '0')
      .map((item) => ({
        id: String(item.tid),
        name: item.diss_name ?? `歌单 ${item.tid}`,
        trackCount: item.song_cnt ?? 0,
        coverUrl: item.diss_cover || undefined,
        editable: true,
      }));
  }

  private async fetchRecommendFeedCards(
    creds: QQMusicCredentials,
  ): Promise<Array<{ shelfTitle: string; card: QQRecommendFeedCard }>> {
    const res = await this.postMusicu<{
      req_0?: {
        code?: number;
        data?: {
          v_shelf?: Array<{
            title_template?: string;
            v_niche?: Array<{
              v_card?: QQRecommendFeedCard[];
            }>;
          }>;
        };
      };
    }>(
      creds,
      {
        req_0: {
          module: 'music.recommend.RecommendFeed',
          method: 'get_recommend_feed',
          param: {
            direction: 0,
            page: 1,
            v_cache: [],
            v_uniq: [],
            s_num: 0,
          },
        },
      },
      false,
      0,
      { cv: 0, inCharset: 'utf-8', outCharset: 'utf-8' },
    );

    const out: Array<{ shelfTitle: string; card: QQRecommendFeedCard }> = [];
    for (const shelf of res.req_0?.data?.v_shelf ?? []) {
      const shelfTitle = shelf.title_template?.trim() || '';
      for (const niche of shelf.v_niche ?? []) {
        for (const card of niche.v_card ?? []) {
          out.push({ shelfTitle, card });
        }
      }
    }
    return out;
  }

  private findDaily30Card(
    entries: Array<{ shelfTitle: string; card: QQRecommendFeedCard }>,
  ): { shelfTitle: string; card: QQRecommendFeedCard } | undefined {
    return entries.find(({ card }) => {
      const id = String(card.id ?? '').trim();
      if (!/^\d+$/.test(id)) return false;
      const dirid = String(card.miscellany?.dirid ?? '').trim();
      const title = (card.title ?? '').trim();
      return dirid === '202' || /每日\s*30/i.test(title);
    });
  }

  async listEphemeralPlaylists(
    account: AccountContext<QQMusicCredentials>,
  ): Promise<PlaylistSummary[]> {
    if (account.credentials.mode === 'public_only') return [];
    await this.ensureFreshCookieIfNeeded(account, 48);
    const creds = account.credentials;

    const uin = resolveUin(creds);
    const gtk = computeGtk(creds.cookie);
    const results: PlaylistSummary[] = [];
    const seen = new Set<string>();

    // 1. Personalized "为你打造" recommend feed (Daily 30 & rotating personalized mixes)
    try {
      const feedCards = await this.fetchRecommendFeedCards(creds);
      const daily30 = this.findDaily30Card(feedCards);
      if (daily30) {
        const dynamicDissId = String(daily30.card.id ?? '').trim();
        seen.add(QQ_DAILY30_PLAYLIST_ID);
        if (dynamicDissId) seen.add(dynamicDissId);
        results.push({
          id: QQ_DAILY30_PLAYLIST_ID,
          name: daily30.card.title?.trim() || '每日30首',
          description: 'QQ 音乐每日刷新的个性 30 首推荐歌单，定时增量归档防止次日覆盖',
          coverUrl: daily30.card.cover || undefined,
          trackCount: 30,
          ownerName: 'QQ音乐',
          editable: false,
        });
      }

      for (const { card } of feedCards) {
        const id = String(card.id ?? '').trim();
        const title = card.title?.trim() || '';
        if (!/^\d+$/.test(id) || !title || seen.has(id)) continue;
        if (card.jumptype !== undefined && card.jumptype !== 10014) continue;
        if (
          /每日\s*30|每日推荐|猜你喜欢|新歌雷达|私人雷达|每周推荐|雷达|周推|日推|discovery|radar/i.test(
            title,
          )
        ) {
          seen.add(id);
          results.push({
            id,
            name: title,
            coverUrl: card.cover || undefined,
            ownerName: 'QQ音乐',
            editable: false,
          });
        }
      }
    } catch {
      // Best-effort discovery; fallback to collected playlists below
    }

    // 2. Check user's collected/subscribed playlists (fcg_user_fav_diss) for subscribed official daily/radar playlists
    try {
      await this.limiter.wait();
      const url = new URL('https://c.y.qq.com/fav/fcgi-bin/fcg_get_profile_order_asset.fcg');
      url.searchParams.set('format', 'json');
      url.searchParams.set('inCharset', 'utf8');
      url.searchParams.set('outCharset', 'utf-8');
      url.searchParams.set('ct', '20');
      url.searchParams.set('cid', '205360956');
      url.searchParams.set('userid', uin);
      url.searchParams.set('reqtype', '3');
      url.searchParams.set('sin', '0');
      url.searchParams.set('ein', '50');
      url.searchParams.set('g_tk', String(gtk));

      const res = await fetchWithRetry(url, { headers: this.buildHeaders(creds) });
      if (!res.ok) {
        await drainResponse(res);
      } else {
        const json = (await res.json()) as {
          code?: number;
          data?: {
            cdlist?: Array<{
              dissid?: number | string;
              dissname?: string;
              songnum?: number;
              logo?: string;
              nickname?: string;
            }>;
          };
        };
        for (const item of json.data?.cdlist ?? []) {
          const id = String(item.dissid ?? '').trim();
          const name = item.dissname?.trim() || '';
          if (!id || id === '0' || !name || seen.has(id)) continue;
          if (
            /每日\s*30|每日推荐|猜你喜欢|新歌雷达|私人雷达|每周推荐|雷达|周推|日推|discovery|radar/i.test(
              name,
            )
          ) {
            seen.add(id);
            results.push({
              id,
              name,
              trackCount: typeof item.songnum === 'number' ? item.songnum : undefined,
              coverUrl: item.logo || undefined,
              ownerName: item.nickname || 'QQ音乐',
              editable: false,
            });
          }
        }
      }
    } catch {
      // Best-effort discovery
    }

    return results;
  }

  async getPlaylistFingerprint(
    account: AccountContext<QQMusicCredentials>,
    playlistId: string,
  ): Promise<string | null> {
    const tracks = await this.getPlaylistTracks(account, playlistId);
    return computeTrackListFingerprint(tracks.map((t) => t.trackId));
  }

  private async fetchTracksBySongIds(
    creds: QQMusicCredentials,
    entries: Array<{ id: number; type: number }>,
  ): Promise<QQRawSong[]> {
    const out: QQRawSong[] = [];
    const batchSize = 100;
    for (let i = 0; i < entries.length; i += batchSize) {
      const chunk = entries.slice(i, i + batchSize);
      const res = await this.postMusicu<{
        req_0?: {
          code?: number;
          data?: { tracks?: QQRawSong[] };
        };
      }>(creds, {
        req_0: {
          module: 'music.trackInfo.UniformRuleCtrl',
          method: 'CgiGetTrackInfo',
          param: {
            ids: chunk.map((e) => e.id),
            types: chunk.map((e) => e.type),
          },
        },
      });
      const tracks = res.req_0?.data?.tracks;
      if (Array.isArray(tracks) && tracks.length > 0) {
        out.push(...tracks);
      }
    }
    return out;
  }

  async getPlaylistTracks(
    account: AccountContext<QQMusicCredentials>,
    playlistId: string,
  ): Promise<CanonicalTrack[]> {
    if (playlistId.trim() === QQ_DAILY30_PLAYLIST_ID) {
      if (account.credentials.mode === 'public_only' || !account.credentials.cookie?.trim()) {
        throw new Error('拉取 QQ 音乐「每日30首」需要 Cookie 登录模式');
      }
      const feedCards = await this.fetchRecommendFeedCards(account.credentials);
      const daily30 = this.findDaily30Card(feedCards);
      const resolvedDissId = String(daily30?.card.id ?? '').trim();
      if (!resolvedDissId || !/^\d+$/.test(resolvedDissId)) {
        throw new Error(
          '未能从 QQ 音乐个性推荐流中解析出「每日30首」歌单 ID，请检查 Cookie 是否有效',
        );
      }
      return this.getPlaylistTracks(account, resolvedDissId);
    }

    const dissid = extractQQPlaylistId(playlistId);
    const creds = account.credentials;
    const uin = resolveUin(creds);
    const pageSize = 500;
    const maxPages = 100;
    const expectedCountHint = this.expectedCountByTid.get(`${uin}:${dissid}`) ?? 0;

    const allRawSongs: QQRawSong[] = [];
    const seenKeys = new Set<string>();
    const seenNumericIds = new Set<number>();

    const pushSong = (s: QQRawSong): boolean => {
      const dedupKey = String(s.mid || s.songmid || s.id || s.songid || '').trim();
      const numericId = Number(s.id ?? s.songid ?? 0);
      if (dedupKey && seenKeys.has(dedupKey)) return false;
      if (Number.isFinite(numericId) && numericId > 0 && seenNumericIds.has(numericId)) {
        return false;
      }
      if (dedupKey) seenKeys.add(dedupKey);
      if (Number.isFinite(numericId) && numericId > 0) seenNumericIds.add(numericId);
      allRawSongs.push(s);
      return true;
    };

    let totalSongNum = expectedCountHint;
    let resolvedDirId = this.dirIdByTid.get(`${uin}:${dissid}`) ?? 0;
    let stage1Error: unknown = null;

    // 1. Try modern musicu endpoint with full pagination (supports >1,000 tracks cleanly)
    try {
      let songBegin = 0;

      for (let page = 0; page < maxPages; page++) {
        const musicuRes = await this.postMusicu<{
          req_0?: {
            code?: number;
            data?: {
              total_song_num?: number;
              hasmore?: number;
              dirinfo?: { songnum?: number; dirid?: number; title?: string; dissname?: string };
              songlist?: QQRawSong[];
            };
          };
        }>(creds, {
          req_0: {
            module: 'music.srfDissInfo.aiDissInfo',
            method: 'uniform_get_Dissinfo',
            param: {
              disstid: Number(dissid),
              enc_host_uin: '',
              tag: 1,
              userinfo: 1,
              onlysonglist: page > 0 ? 1 : 0,
              orderlist: 1,
              song_begin: songBegin,
              song_num: pageSize,
            },
          },
        });

        const data = musicuRes.req_0?.data;
        const reportedTotal = Math.max(
          Number(data?.total_song_num ?? 0) || 0,
          Number(data?.dirinfo?.songnum ?? 0) || 0,
        );
        if (reportedTotal > totalSongNum) {
          totalSongNum = reportedTotal;
        }
        const dirIdFromResp = Number(data?.dirinfo?.dirid ?? 0);
        if (Number.isFinite(dirIdFromResp) && dirIdFromResp > 0) {
          resolvedDirId = dirIdFromResp;
        }
        const titleFromDir = (data?.dirinfo?.title || data?.dirinfo?.dissname || '').trim();
        if (titleFromDir) {
          this.playlistTitleById.set(dissid, titleFromDir);
        }

        const pageSongs = data?.songlist;
        if (!Array.isArray(pageSongs) || pageSongs.length === 0) {
          break;
        }

        let addedThisPage = 0;
        for (const s of pageSongs) {
          if (pushSong(s)) addedThisPage += 1;
        }

        songBegin += pageSongs.length;

        // Guard against servers ignoring song_begin and repeating identical songs
        if (addedThisPage === 0) {
          break;
        }
        const hasMore = data?.hasmore === 1;
        if (!hasMore) {
          if (totalSongNum > 0) {
            if (songBegin >= totalSongNum) break;
          } else if (pageSongs.length < pageSize) {
            break;
          }
        }
      }
    } catch (err) {
      stage1Error = err;
    }

    // 2. Truncation rescue & classic fallback:
    // Some QQ Music personal playlists (e.g. "我喜欢" / dirid=201 with >1,000 songs) may truncate
    // uniform_get_Dissinfo at 1,000 tracks. Whenever Stage 1 returned 0 songs, fewer than reported/hinted
    // total, or stopped right on the suspicious 1,000 boundary, consult fcg_ucc_getcdinfo_byids_cp.fcg
    // (which exposes the complete `songids` + `songtypes` list) and hydrate any missing tracks via
    // CgiGetTrackInfo, with CgiGetDiss as an additional continuation fallback.
    const needsRescue =
      allRawSongs.length === 0 ||
      (totalSongNum > 0 && allRawSongs.length < totalSongNum) ||
      allRawSongs.length === 1000;

    if (needsRescue) {
      try {
        let fbBegin = 0;
        let fbTotal = totalSongNum;
        let allSongIdEntries: Array<{ id: number; type: number }> = [];
        const probeOnlyFirstCall = allRawSongs.length > 0;

        for (let page = 0; page < maxPages; page++) {
          await this.limiter.wait();
          const url = new URL('https://c.y.qq.com/qzone/fcg-bin/fcg_ucc_getcdinfo_byids_cp.fcg');
          url.searchParams.set('type', '1');
          url.searchParams.set('json', '1');
          url.searchParams.set('utf8', '1');
          url.searchParams.set('onlysong', '0');
          url.searchParams.set('disstid', dissid);
          url.searchParams.set('song_begin', String(fbBegin));
          url.searchParams.set('song_num', String(probeOnlyFirstCall ? 1 : pageSize));
          url.searchParams.set('format', 'json');
          url.searchParams.set('inCharset', 'utf8');
          url.searchParams.set('outCharset', 'utf-8');

          const res = await fetchWithRetry(url, { headers: this.buildHeaders(creds) });
          if (!res.ok) {
            await drainResponse(res);
            if (allRawSongs.length > 0) break;
            throw new Error(`拉取 QQ 音乐歌单 ${dissid} 失败 HTTP ${res.status}`);
          }
          const json = (await res.json()) as {
            code?: number;
            cdlist?: Array<{
              total_song_num?: number;
              dissname?: string;
              songnum?: number;
              songids?: string;
              songtypes?: string;
              songlist?: QQRawSong[];
            }>;
          };
          if (json.code && json.code !== 0) {
            if (allRawSongs.length > 0) break;
            throw new Error(`QQ 音乐歌单接口返回错误码 ${json.code}`);
          }

          const cd = json.cdlist?.[0];
          const fbTitle = (cd?.dissname || '').trim();
          if (fbTitle) {
            this.playlistTitleById.set(dissid, fbTitle);
          }
          const reportedTotal = Math.max(
            Number(cd?.total_song_num ?? 0) || 0,
            Number(cd?.songnum ?? 0) || 0,
          );
          if (reportedTotal > fbTotal) {
            fbTotal = reportedTotal;
            totalSongNum = Math.max(totalSongNum, reportedTotal);
          }

          if (page === 0 && typeof cd?.songids === 'string' && cd.songids.trim()) {
            const rawIds = cd.songids
              .split(',')
              .map((v) => Number(v.trim()))
              .filter((n) => Number.isFinite(n) && n > 0);
            const rawTypes =
              typeof cd.songtypes === 'string'
                ? cd.songtypes.split(',').map((v) => Number(v.trim()) || 0)
                : [];
            allSongIdEntries = rawIds.map((id, idx) => ({
              id,
              type: rawTypes[idx] ?? 0,
            }));
            if (allSongIdEntries.length > totalSongNum) {
              totalSongNum = allSongIdEntries.length;
              fbTotal = Math.max(fbTotal, allSongIdEntries.length);
            }
          }

          const pageSongs = cd?.songlist ?? [];
          let addedThisPage = 0;
          for (const s of pageSongs) {
            if (pushSong(s)) addedThisPage += 1;
          }

          if (probeOnlyFirstCall) {
            break;
          }
          if (pageSongs.length === 0) break;
          fbBegin += pageSongs.length;
          if (addedThisPage === 0) break;
          if (fbTotal > 0) {
            if (fbBegin >= fbTotal) break;
          } else if (pageSongs.length < pageSize) {
            break;
          }
        }

        // Hydrate any songids beyond what songlist returned (bypasses any 1,000-track songlist cap)
        if (allSongIdEntries.length > 0) {
          const missingEntries = allSongIdEntries.filter((e) => !seenNumericIds.has(e.id));
          if (missingEntries.length > 0) {
            const hydrated = await this.fetchTracksBySongIds(creds, missingEntries);
            for (const s of hydrated) {
              pushSong(s);
            }
          }
        }
      } catch (err) {
        if (allRawSongs.length === 0) {
          throw err;
        }
      }

      // 3. Final continuation fallback via music.srfDissInfo.DissInfo / CgiGetDiss (supports dirid=201)
      if (totalSongNum > 0 && allRawSongs.length < totalSongNum) {
        try {
          let cgiBegin = allRawSongs.length;
          for (let page = 0; page < maxPages; page++) {
            const res = await this.postMusicu<{
              req_0?: {
                code?: number;
                data?: {
                  total_song_num?: number;
                  hasmore?: number;
                  dirinfo?: { songnum?: number };
                  songlist?: QQRawSong[];
                };
              };
            }>(creds, {
              req_0: {
                module: 'music.srfDissInfo.DissInfo',
                method: 'CgiGetDiss',
                param: {
                  disstid: Number(dissid),
                  ...(resolvedDirId > 0 ? { dirid: resolvedDirId } : {}),
                  song_begin: cgiBegin,
                  song_num: 300,
                  tag: true,
                  userinfo: true,
                },
              },
            });
            const data = res.req_0?.data;
            const pageSongs = data?.songlist;
            if (!Array.isArray(pageSongs) || pageSongs.length === 0) break;

            let addedThisPage = 0;
            for (const s of pageSongs) {
              if (pushSong(s)) addedThisPage += 1;
            }
            cgiBegin += pageSongs.length;
            if (addedThisPage === 0) break;
            if (cgiBegin >= totalSongNum && data?.hasmore !== 1) break;
          }
        } catch {
          // Best-effort continuation; preserve already-collected tracks
        }
      }
    }

    if (allRawSongs.length === 0 && stage1Error) {
      throw stage1Error;
    }

    this.cacheRawSongs(allRawSongs);
    return allRawSongs.map(mapQQSong).filter((t): t is CanonicalTrack => t !== null);
  }

  async searchByIsrc(
    _account: AccountContext<QQMusicCredentials>,
    _isrcs: string[],
  ): Promise<Map<string, CanonicalTrack[]>> {
    // QQ Music public search does not reliably expose an ISRC filter
    return new Map();
  }

  async searchTracks(
    account: AccountContext<QQMusicCredentials>,
    query: SearchQuery,
  ): Promise<CanonicalTrack[]> {
    const rawKeyword =
      query.rawQuery?.trim() || `${query.title} ${query.artists.slice(0, 2).join(' ')}`.trim();
    const keyword = toSimplifiedChinese(rawKeyword);
    const limit = Math.min(query.limit ?? 10, 20);

    const res = await this.postMusicu<{
      req_0?: {
        data?: {
          body?: {
            song?: {
              list?: QQRawSong[];
            };
          };
        };
      };
    }>(
      account.credentials,
      {
        req_0: {
          module: 'music.search.SearchCgiService',
          method: 'DoSearchForQQMusicDesktop',
          param: {
            num_per_page: limit,
            page_num: 1,
            query: keyword,
            search_type: 0,
          },
        },
      },
      false,
      0,
      { ct: 19, cv: 1859 },
    );

    const list = res.req_0?.data?.body?.song?.list ?? [];
    this.cacheRawSongs(list);
    return list.map(mapQQSong).filter((t): t is CanonicalTrack => t !== null);
  }

  async addTracks(
    account: AccountContext<QQMusicCredentials>,
    playlistId: string,
    trackIds: string[],
  ): Promise<void> {
    if (account.credentials.mode !== 'cookie' || !account.credentials.cookie) {
      throw new Error('向 QQ 音乐写入歌单需要登录 Cookie，当前账号为仅公开只读模式');
    }
    if (trackIds.length === 0) return;

    await this.ensureFreshCookieIfNeeded(account, 48);
    const dirId = await this.resolveDirId(account.credentials, playlistId);
    const songInfos = await this.resolveSongInfos(account.credentials, trackIds);
    if (songInfos.length === 0) {
      throw new Error('未能解析出有效的 QQ 音乐数字歌曲 ID，无法写入歌单');
    }

    type WriteChunkRes = {
      code?: number;
      req_0?: { code?: number; msg?: string; data?: { retCode?: number; msg?: string } };
    };
    let refreshedOnce = false;

    for (let i = 0; i < songInfos.length; i += 50) {
      const chunk = songInfos.slice(i, i + 50);
      const sendChunk = () =>
        this.postMusicu<WriteChunkRes>(
          account.credentials,
          {
            req_0: {
              module: 'music.musicasset.PlaylistDetailWrite',
              method: 'AddSonglist',
              param: {
                dirId,
                v_songInfo: chunk,
              },
            },
          },
          true,
        );

      let res = await sendChunk();
      let outerCode = res.code ?? 0;
      let reqCode = res.req_0?.code ?? 0;
      let retCode = res.req_0?.data?.retCode ?? 0;
      if ((outerCode === 1000 || reqCode === 1000 || retCode === 1000) && !refreshedOnce) {
        refreshedOnce = true;
        const { refreshed } = await this.refreshSessionCookie(account);
        if (refreshed) {
          res = await sendChunk();
          outerCode = res.code ?? 0;
          reqCode = res.req_0?.code ?? 0;
          retCode = res.req_0?.data?.retCode ?? 0;
        }
      }
      if (outerCode === 1000 || reqCode === 1000 || retCode === 1000) {
        const msg =
          'QQ 音乐登录态已过期 (code=1000)，当前 Cookie 仅能读取公开歌单，无法写入歌单。请前往「账号管理」重新更新 QQ 音乐 Cookie 后重试。';
        account.onAuthExpired?.(msg);
        throw new Error(msg);
      }
      if (outerCode !== 0 || reqCode !== 0 || retCode !== 0) {
        const msg = res.req_0?.data?.msg || res.req_0?.msg || '请检查 QQ 音乐 Cookie 是否过期';
        throw new Error(
          `QQ 音乐写入歌单失败 (code=${outerCode || reqCode}, retCode=${retCode}): ${msg}`,
        );
      }
    }
  }

  async removeTracks(
    account: AccountContext<QQMusicCredentials>,
    playlistId: string,
    trackIds: string[],
  ): Promise<void> {
    if (account.credentials.mode !== 'cookie' || !account.credentials.cookie) {
      throw new Error('从 QQ 音乐移除曲目需要登录 Cookie，当前账号为仅公开只读模式');
    }
    if (trackIds.length === 0) return;

    await this.ensureFreshCookieIfNeeded(account, 48);
    const dirId = await this.resolveDirId(account.credentials, playlistId);
    const songInfos = await this.resolveSongInfos(account.credentials, trackIds);
    if (songInfos.length === 0) return;

    type WriteChunkRes = {
      code?: number;
      req_0?: { code?: number; msg?: string; data?: { retCode?: number; msg?: string } };
    };
    let refreshedOnce = false;

    for (let i = 0; i < songInfos.length; i += 50) {
      const chunk = songInfos.slice(i, i + 50);
      const sendChunk = () =>
        this.postMusicu<WriteChunkRes>(
          account.credentials,
          {
            req_0: {
              module: 'music.musicasset.PlaylistDetailWrite',
              method: 'DelSonglist',
              param: {
                dirId,
                v_songInfo: chunk,
              },
            },
          },
          true,
        );

      let res = await sendChunk();
      let outerCode = res.code ?? 0;
      let reqCode = res.req_0?.code ?? 0;
      let retCode = res.req_0?.data?.retCode ?? 0;
      if ((outerCode === 1000 || reqCode === 1000 || retCode === 1000) && !refreshedOnce) {
        refreshedOnce = true;
        const { refreshed } = await this.refreshSessionCookie(account);
        if (refreshed) {
          res = await sendChunk();
          outerCode = res.code ?? 0;
          reqCode = res.req_0?.code ?? 0;
          retCode = res.req_0?.data?.retCode ?? 0;
        }
      }
      if (outerCode === 1000 || reqCode === 1000 || retCode === 1000) {
        const msg =
          'QQ 音乐登录态已过期 (code=1000)，当前 Cookie 仅能读取公开歌单，无法修改歌单。请前往「账号管理」重新更新 QQ 音乐 Cookie 后重试。';
        account.onAuthExpired?.(msg);
        throw new Error(msg);
      }
      if (outerCode !== 0 || reqCode !== 0 || retCode !== 0) {
        const msg = res.req_0?.data?.msg || res.req_0?.msg || '请检查 QQ 音乐 Cookie 是否过期';
        throw new Error(
          `QQ 音乐移除歌单曲目失败 (code=${outerCode || reqCode}, retCode=${retCode}): ${msg}`,
        );
      }
    }
  }

  async createPlaylist(
    account: AccountContext<QQMusicCredentials>,
    params: { name: string; description?: string; isPublic?: boolean },
  ): Promise<PlaylistSummary> {
    if (account.credentials.mode !== 'cookie' || !account.credentials.cookie) {
      throw new Error('创建 QQ 音乐歌单需要登录 Cookie，当前账号为仅公开只读模式');
    }

    await this.ensureFreshCookieIfNeeded(account, 48);

    const dirName = params.name.trim();
    const dirDesc = params.description?.trim();
    const payload = {
      req_0: {
        module: 'music.musicasset.PlaylistBaseWrite',
        method: 'AddPlaylist',
        param: {
          bFmtUtf8: true,
          dirName,
        },
      },
    };

    type CreateResultFields = {
      dirId?: number;
      dirid?: number;
      tid?: number | string;
    };

    type CreateRes = {
      code?: number;
      req_0?: {
        code?: number;
        msg?: string;
        data?: {
          retCode?: number;
          msg?: string;
          dirId?: number;
          dirid?: number;
          tid?: number | string;
          result?: CreateResultFields;
        };
      };
    };

    const parseCreateRes = (r: CreateRes) => {
      const resultObj = r.req_0?.data?.result;
      const dirId = Number(
        resultObj?.dirId ??
          resultObj?.dirid ??
          r.req_0?.data?.dirId ??
          r.req_0?.data?.dirid ??
          0,
      );
      const tid = String(resultObj?.tid ?? r.req_0?.data?.tid ?? '').trim();
      return {
        outerCode: r.code ?? 0,
        reqCode: r.req_0?.code ?? 0,
        retCode: r.req_0?.data?.retCode ?? 0,
        dirId,
        tid,
      };
    };

    const attemptCreate = async () => {
      let r = await this.postMusicu<CreateRes>(account.credentials, payload, false);
      let p = parseCreateRes(r);
      if (
        p.outerCode === 0 &&
        p.reqCode !== 0 &&
        p.reqCode !== 1000 &&
        p.reqCode !== 80081 &&
        !p.tid &&
        !p.dirId
      ) {
        r = await this.postMusicu<CreateRes>(account.credentials, payload, true);
        p = parseCreateRes(r);
      }
      return { res: r, parsed: p };
    };

    let { res, parsed } = await attemptCreate();

    if (parsed.outerCode === 1000 || parsed.reqCode === 1000 || parsed.retCode === 1000) {
      const { refreshed } = await this.refreshSessionCookie(account);
      if (refreshed) {
        ({ res, parsed } = await attemptCreate());
      }
    }

    if (parsed.outerCode === 1000 || parsed.reqCode === 1000 || parsed.retCode === 1000) {
      const msg =
        'QQ 音乐登录态已过期 (code=1000)，当前 Cookie 仅能读取公开歌单，无法创建或写入歌单。请前往「账号管理」重新更新 QQ 音乐 Cookie 后重试。';
      account.onAuthExpired?.(msg);
      throw new Error(msg);
    }

    const creds = account.credentials;
    const uin = resolveUin(creds);

    // code=80081 means a playlist with the exact same name already exists (and QQ returns its dirId/tid in data.result).
    // Safely reuse it ONLY if it is currently empty (0 tracks, e.g. from an earlier retry); otherwise refuse to avoid overwriting user data.
    if (parsed.reqCode === 80081) {
      const existingId =
        (parsed.tid && parsed.tid !== '0' ? parsed.tid : '') ||
        (Number.isFinite(parsed.dirId) && parsed.dirId > 0 ? String(parsed.dirId) : '');
      let existingSongCount: number | null = null;
      try {
        const listRes = await this.postMusicu<{
          req_0?: {
            code?: number;
            data?: {
              v_playlist?: Array<{
                dirId?: number;
                tid?: number | string;
                dirName?: string;
                songNum?: number;
              }>;
            };
          };
        }>(creds, {
          req_0: {
            module: 'music.musicasset.PlaylistBaseRead',
            method: 'GetPlaylistByUin',
            param: { uin },
          },
        });
        const match = (listRes.req_0?.data?.v_playlist ?? []).find(
          (p) =>
            (existingId && (String(p.tid ?? '') === existingId || String(p.dirId ?? '') === existingId)) ||
            p.dirName === dirName,
        );
        if (match && typeof match.songNum === 'number') {
          existingSongCount = match.songNum;
        }
      } catch {
        // If verification lookup fails, do not assume it's empty
      }

      if (existingId && existingSongCount === 0) {
        if (parsed.tid && parsed.tid !== '0' && Number.isFinite(parsed.dirId) && parsed.dirId > 0) {
          this.dirIdByTid.set(`${uin}:${parsed.tid}`, parsed.dirId);
        }
        return {
          id: existingId,
          name: dirName,
          description: dirDesc,
          trackCount: 0,
          editable: true,
        };
      }

      const countHint =
        existingSongCount !== null && existingSongCount > 0
          ? `（内含 ${existingSongCount} 首歌）`
          : '';
      throw new Error(
        `QQ 音乐已存在同名歌单「${dirName}」${countHint} (code=80081)，请更换歌单名称，或改用下方「绑定已有歌单」。`,
      );
    }

    const id =
      (parsed.tid && parsed.tid !== '0' ? parsed.tid : '') ||
      (Number.isFinite(parsed.dirId) && parsed.dirId > 0 ? String(parsed.dirId) : '');
    if (parsed.outerCode !== 0 || parsed.reqCode !== 0 || parsed.retCode !== 0 || !id) {
      const detail =
        res.req_0?.data?.msg || res.req_0?.msg || '请检查 QQ 音乐 Cookie 是否有效或稍后重试';
      throw new Error(
        `QQ 音乐创建歌单失败 (code=${parsed.outerCode || parsed.reqCode || parsed.retCode}): ${detail}`,
      );
    }

    if (parsed.tid && parsed.tid !== '0' && Number.isFinite(parsed.dirId) && parsed.dirId > 0) {
      this.dirIdByTid.set(`${uin}:${parsed.tid}`, parsed.dirId);
    }

    return {
      id,
      name: dirName,
      description: dirDesc,
      trackCount: 0,
      editable: true,
    };
  }
}
