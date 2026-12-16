import type { Platform } from './schemas.js';

export type CookieSanitizerPlatform =
  | 'qqmusic'
  | 'netease'
  | 'youtube_music'
  | 'bilibili'
  | 'youtube';

export interface CookieSanitizeResult {
  sanitizedCookie: string;
  keptKeys: string[];
  strippedKeys: string[];
  originalCount: number;
  keptCount: number;
  strippedCount: number;
  bypassed: boolean;
}

const PLATFORM_COOKIE_ALLOWLISTS: Record<CookieSanitizerPlatform, ReadonlySet<string>> = {
  qqmusic: new Set([
    'uin',
    'p_uin',
    'wxuin',
    'qm_keyst',
    'qqmusic_key',
    'p_skey',
    'skey',
    'psrf_qqaccess_token',
    'psrf_qqopenid',
    'psrf_qqrefresh_token',
    'psrf_qqunionid',
    'psrf_musickey_createtime',
    'psrf_access_token_expiresat',
    'music_ignore_pskey',
    'euin',
    'login_type',
    'tmelogintype',
    'wxopenid',
    'wxrefresh_token',
    'wxunionid',
  ]),
  netease: new Set([
    'music_u',
    '__csrf',
    'nmtid',
    'music_a_t',
    'music_r_t',
    'os',
    'appver',
    'wevnsm',
  ]),
  bilibili: new Set([
    'sessdata',
    'bili_jct',
    'dedeuserid',
    'dedeuserid__ckmd5',
    'buvid3',
    'buvid4',
    'b_nut',
    'buvid_fp',
    'bili_ticket',
    'bili_ticket_expires',
    'sid',
    'enable_web_push',
  ]),
  youtube_music: new Set([
    'sapisid',
    'apisid',
    'hsid',
    'ssid',
    'sid',
    'sidcc',
    'login_info',
    'pref',
    'socs',
    'ysc',
    'visitor_info1_live',
    'visitor_privacy_metadata',
    '__secure-1papisid',
    '__secure-3papisid',
    '__secure-1psid',
    '__secure-3psid',
    '__secure-1psidts',
    '__secure-3psidts',
    '__secure-1psidcc',
    '__secure-3psidcc',
  ]),
  youtube: new Set([
    'sapisid',
    'apisid',
    'hsid',
    'ssid',
    'sid',
    'sidcc',
    'login_info',
    'pref',
    'socs',
    'ysc',
    'visitor_info1_live',
    'visitor_privacy_metadata',
    '__secure-1papisid',
    '__secure-3papisid',
    '__secure-1psid',
    '__secure-3psid',
    '__secure-1psidts',
    '__secure-3psidts',
    '__secure-1psidcc',
    '__secure-3psidcc',
  ]),
};

export function isCookieSanitizerPlatform(platform: Platform): platform is CookieSanitizerPlatform {
  return (
    platform === 'qqmusic' ||
    platform === 'netease' ||
    platform === 'youtube_music' ||
    platform === 'bilibili' ||
    platform === 'youtube'
  );
}

/**
 * Extract raw cookie header from either a plain Cookie string or a browser "Copy as cURL" snippet.
 */
export function extractRawCookieFromInput(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) return '';

  // Strip literal "Cookie:" prefix if user pasted header directly
  if (/^cookie\s*:/i.test(trimmed)) {
    return trimmed.replace(/^cookie\s*:/i, '').trim();
  }

  // Handle Copy as cURL (single-line or multiline with backslash continuations)
  if (/^\s*curl\b/i.test(trimmed) || /(?:^|\s)(?:-H|--header|-b|--cookie)\s/i.test(trimmed)) {
    const normalized = trimmed.replace(/\\\r?\n/g, ' ');
    const bFlagMatch =
      normalized.match(/(?:^|\s)(?:-b|--cookie)\s+\$'((?:\\.|[^'\\])*)'/) ??
      normalized.match(/(?:^|\s)(?:-b|--cookie)\s+'([^']*)'/) ??
      normalized.match(/(?:^|\s)(?:-b|--cookie)\s+"((?:\\.|[^"\\])*)"/);
    if (bFlagMatch?.[1]) {
      return bFlagMatch[1].replace(/\\'/g, "'").replace(/\\"/g, '"').trim();
    }

    const hFlagMatch =
      normalized.match(/(?:^|\s)(?:-H|--header)\s+\$'cookie\s*:\s*((?:\\.|[^'\\])*)'/i) ??
      normalized.match(/(?:^|\s)(?:-H|--header)\s+'cookie\s*:\s*([^']*)'/i) ??
      normalized.match(/(?:^|\s)(?:-H|--header)\s+"cookie\s*:\s*((?:\\.|[^"\\])*)"/i);
    if (hFlagMatch?.[1]) {
      return hFlagMatch[1].replace(/\\'/g, "'").replace(/\\"/g, '"').trim();
    }
  }

  return trimmed;
}

/**
 * Minimize a platform Cookie string to strictly the allowlisted fields required for
 * playlist read/write operations, dropping unrelated analytics, tracking, or parent-domain cookies.
 * Never exposes cookie values in keptKeys/strippedKeys.
 */
export function sanitizePlatformCookie(
  platform: Platform,
  rawCookieInput: string,
): CookieSanitizeResult {
  const rawCookie = extractRawCookieFromInput(rawCookieInput).replace(/[\r\n]+/g, ' ').trim();
  if (!rawCookie || !isCookieSanitizerPlatform(platform)) {
    return {
      sanitizedCookie: rawCookie,
      keptKeys: [],
      strippedKeys: [],
      originalCount: 0,
      keptCount: 0,
      strippedCount: 0,
      bypassed: true,
    };
  }

  const allowlist = PLATFORM_COOKIE_ALLOWLISTS[platform];
  const segments = rawCookie
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean);

  const keptPairs: string[] = [];
  const keptKeys: string[] = [];
  const strippedKeys: string[] = [];
  const seenKept = new Set<string>();
  const seenStripped = new Set<string>();

  for (const seg of segments) {
    const eqIdx = seg.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = seg.slice(0, eqIdx).trim();
    const val = seg.slice(eqIdx + 1).trim();
    if (!key) continue;
    const lowerKey = key.toLowerCase();
    if (allowlist.has(lowerKey)) {
      if (!seenKept.has(lowerKey)) {
        seenKept.add(lowerKey);
        keptKeys.push(key);
        keptPairs.push(`${key}=${val}`);
      }
    } else if (!seenStripped.has(lowerKey)) {
      seenStripped.add(lowerKey);
      strippedKeys.push(key);
    }
  }

  const originalCount = keptKeys.length + strippedKeys.length;
  // Safety fallback: if zero allowlisted keys matched, preserve raw input untouched
  if (keptPairs.length === 0) {
    return {
      sanitizedCookie: rawCookie,
      keptKeys: [],
      strippedKeys: [],
      originalCount,
      keptCount: originalCount,
      strippedCount: 0,
      bypassed: true,
    };
  }

  return {
    sanitizedCookie: keptPairs.join('; '),
    keptKeys,
    strippedKeys,
    originalCount,
    keptCount: keptKeys.length,
    strippedCount: strippedKeys.length,
    bypassed: false,
  };
}
