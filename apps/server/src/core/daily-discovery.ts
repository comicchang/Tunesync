import crypto from 'node:crypto';
import { and, desc, eq, gte, inArray } from 'drizzle-orm';
import { getCurrentUserId } from './user-context.js';
import type {
  AiSettings,
  CanonicalTrack,
  DailyDiscoveryArtistAffinityDto,
  DailyDiscoveryBlockedTrackDto,
  DailyDiscoveryConfigDto,
  DailyDiscoveryHistoryResponseDto,
  DailyDiscoveryObscurityLevel,
  DailyDiscoveryPushResultDto,
  DailyDiscoveryRunDto,
  DailyDiscoverySavedRecordDto,
  DailyDiscoverySourceKind,
  DailyDiscoverySyncSavedStatusResultDto,
  DailyDiscoveryTargetDto,
  DailyDiscoveryTargetMode,
  DailyDiscoveryTrackDto,
  DailyDiscoveryTrackLinkDto,
  Platform,
} from '@tunesync/shared';
import {
  AdapterRegistry,
  fetchWithRetry,
  type AccountContext,
  type PlatformCredentials,
  type SpotifyCredentials,
} from '../adapters/index.js';
import {
  artistDiscoveryCache,
  dailyDiscoveryConfigs,
  dailyDiscoveryRuns,
  dailyDiscoveryTracks,
  platformAccounts,
  syncRules,
  syncTrackMappings,
  type DbContext,
} from '../db/index.js';
import { classifyTrackByRules, toSimplifiedChinese } from './classifier/rules.js';
import { buildLibraryIndex } from './library.js';
import { getArtistAliases, hasCjkChars, matchTrackAcrossPlatforms } from './matcher.js';
import { prematchFreeMetadata } from './prematch.js';
import {
  getScrobbleOverview,
  getScrobbleSettingsRaw,
  isScrobbleConfigured,
} from './scrobble.js';
import type { SyncService } from './sync-engine.js';

const DEFAULT_CONFIG_ID = 'default';
const ARTIST_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

const PROTECTED_FAVORITE_IDS = new Set([
  'liked',
  'loved',
  'lm',
  'll',
  'favorites',
  'favorite',
  '201',
  'me:tracks',
  'spotify:liked_songs',
  'apple_music:favorite_songs',
  'apple_music:library_songs',
  'tidal:favorite_tracks',
  'qobuz:favorite_tracks',
  'navidrome:starred',
  'jellyfin:favorites',
  'plex:favorites',
  'liked_songs',
  'liked_tracks',
  'library-songs',
]);

const PROTECTED_FAVORITE_NAME_RE =
  /^(我喜欢|我喜欢的音乐|我喜欢的歌|红心歌单|喜爱歌曲|资料库歌曲|默认收藏夹|liked\s*(songs?|tracks?|music|videos?)|favou?rite\s*(songs?|tracks?)|favou?rites?|my\s*favou?rites?|library\s*songs?)$/i;

export function isProtectedSystemFavoritePlaylist(
  playlistId: string,
  playlistName?: string,
): boolean {
  const pid = playlistId.trim().toLowerCase();
  if (PROTECTED_FAVORITE_IDS.has(pid)) return true;
  const name = (playlistName ?? '').trim();
  if (!name) return false;
  if (PROTECTED_FAVORITE_NAME_RE.test(name)) return true;
  if (/喜欢的音乐$/.test(name)) return true;
  return false;
}
const QQ_USER_AGENT =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36';

export class DailyDiscoveryError extends Error {
  constructor(
    message: string,
    readonly statusCode = 400,
  ) {
    super(message);
    this.name = 'DailyDiscoveryError';
  }
}

export interface DiscoveredArtistTrack {
  title: string;
  subtitle?: string;
  artists: string[];
  album?: string;
  durationMs?: number;
  isrc?: string;
  coverUrl?: string;
  previewUrl?: string;
  rankIndex: number; // 1-based popularity rank for this artist
  platformLinks: Partial<Record<Platform, DailyDiscoveryTrackLinkDto>>;
}

interface AiArtistSuggestion {
  artist: string;
  reason: string;
}

export interface UpdateDailyDiscoveryConfigInput {
  enabled?: boolean;
  scheduleTime?: string;
  trackCount?: number;
  maxPerArtist?: number;
  cooldownDays?: number;
  exploreRatio?: number;
  minArtistTracks?: number;
  useAiExplore?: boolean;
  preferStudioOnly?: boolean;
  focusTags?: string[];
  focusPrompt?: string;
  obscurityLevel?: DailyDiscoveryObscurityLevel;
  weeklyRotation?: boolean;
  rotationThemes?: string[];
  sourceRuleIds?: string[];
  targets?: DailyDiscoveryTargetDto[];
  pinnedArtists?: string[];
  blockedArtists?: string[];
  blockedTracks?: DailyDiscoveryBlockedTrackDto[];
}

const VALID_FOCUS_TAGS: Record<string, string> = {
  mandopop: '华语流行',
  cantopop: '粤语怀旧',
  western: '欧美',
  japanese_acg: '日系 · 动漫 ACG',
  korean: '韩风',
  indie_niche: '独立 · 小众',
  rock_electronic: '摇滚 · 电子',
  instrumental_ost: '纯音乐 · 原声',
};

const JAPANESE_KANA_RE = /[\u3040-\u30ff]/;
const KOREAN_HANGUL_RE = /[\uac00-\ud7af\u1100-\u11ff]/;
const LATIN_WORD_RE = /[A-Za-z]{2,}/;
const JP_ACG_HINT_RE =
  /[\u3040-\u30ff]|yoasobi|yorushika|kenshi\s*yonezu|米津玄师|radwimps|aimer|lisa|ado|zutomayo|vaundy|king\s*gnu|official\s*hige|mrs\.?\s*green|milet|reona|sawano|泽野弘之|久石让|坂本龙一|宇多田光|中岛美嘉|椎名林檎|松任谷|竹内玛莉亚|anime|ost|vocaloid|初音|hatsune/i;
const INDIE_ROCK_HINT_RE =
  /乐队|band|草东|万能青年|落日飞车|告五人|康士坦|回春丹|新裤子|重塑|刺猬|痛仰|二手玫瑰|post[-\s]?rock|shoegaze|indie|synth|electronic|daft|radiohead|tame\s*impala|arctic\s*monkeys|coldplay|muse|linkin/i;

function scoreArtistForFocusTags(
  artistName: string,
  sampleTitles: string[],
  focusTags: string[],
): number {
  if (!focusTags || focusTags.length === 0) return 1.0;
  const text = `${artistName} ${sampleTitles.join(' ')}`;
  const hasKana = JAPANESE_KANA_RE.test(text);
  const hasHangul = KOREAN_HANGUL_RE.test(text);
  const hasCjk = hasCjkChars(artistName) || hasCjkChars(sampleTitles.join(' '));
  const isPureLatin = LATIN_WORD_RE.test(artistName) && !hasCjk && !hasKana && !hasHangul;

  let matched = false;
  for (const tag of focusTags) {
    if (tag === 'mandopop' && hasCjk && !hasKana && !hasHangul) matched = true;
    else if (tag === 'cantopop' && hasCjk && !hasKana && !hasHangul) matched = true;
    else if (tag === 'western' && isPureLatin && !JP_ACG_HINT_RE.test(text)) matched = true;
    else if (tag === 'japanese_acg' && (hasKana || JP_ACG_HINT_RE.test(text))) matched = true;
    else if (tag === 'korean' && hasHangul) matched = true;
    else if (tag === 'indie_niche' && INDIE_ROCK_HINT_RE.test(text)) matched = true;
    else if (tag === 'rock_electronic' && INDIE_ROCK_HINT_RE.test(text)) matched = true;
    else if (
      tag === 'instrumental_ost' &&
      /ost|soundtrack|piano|orchestra|钢琴|原声|交响|久石让|坂本龙一|泽野弘之/i.test(text)
    ) {
      matched = true;
    }
  }
  return matched ? 3.2 : 0.25;
}

interface WeeklyRotationProfile {
  id: string;
  label: string;
  exploreDelta: number;
  obscurityOverride?: DailyDiscoveryObscurityLevel;
  recencyMultiplier: number;
  graphMultiplier: number;
  promptHint?: string;
}

const WEEKLY_ROTATION_PROFILES: WeeklyRotationProfile[] = [
  {
    id: 'hits_catchup',
    label: '精选补漏日',
    exploreDelta: -10,
    obscurityOverride: 'hits',
    recencyMultiplier: 1.0,
    graphMultiplier: 1.0,
  },
  {
    id: 'recent_boost',
    label: '近期新欢放大日',
    exploreDelta: 0,
    recencyMultiplier: 1.8,
    graphMultiplier: 1.1,
    promptHint: '优先围绕用户近期新收藏与近期常听的风格延展推荐',
  },
  {
    id: 'deep_cuts',
    label: '冷门遗珠深挖日',
    exploreDelta: 10,
    obscurityOverride: 'deep_cuts',
    recencyMultiplier: 1.0,
    graphMultiplier: 1.2,
    promptHint: '刻意避开过于泛滥的口水热单，深挖冷门宝藏音乐人与高口碑专辑非主打',
  },
  {
    id: 'similar_roam',
    label: '相似曲风漫游日',
    exploreDelta: 15,
    recencyMultiplier: 1.0,
    graphMultiplier: 1.8,
    promptHint: '围绕相近编曲气质与律动，拓展平时较少听但听感契合的新歌手',
  },
  {
    id: 'cross_genre',
    label: '跨界破圈探索日',
    exploreDelta: 25,
    recencyMultiplier: 1.2,
    graphMultiplier: 1.3,
    promptHint: '大胆跨语种、跨年代破圈，推荐令人耳目一新的高口碑风格与乐队',
  },
  {
    id: 'weekend_mix',
    label: '周末氛围混搭日',
    exploreDelta: 5,
    recencyMultiplier: 1.2,
    graphMultiplier: 1.2,
  },
  {
    id: 'nostalgic_gems',
    label: '宝藏回味日',
    exploreDelta: 0,
    obscurityOverride: 'deep_cuts',
    recencyMultiplier: 1.0,
    graphMultiplier: 1.1,
    promptHint: '偏向耐听、有质感的老歌遗珠与慢热好歌',
  },
];

const VALID_ROTATION_THEME_IDS = new Set(WEEKLY_ROTATION_PROFILES.map((p) => p.id));

function resolveWeeklyTheme(runDate: string, rotationThemes?: string[]): WeeklyRotationProfile {
  const parsed = new Date(`${runDate}T12:00:00`);
  const validDate = Number.isNaN(parsed.getTime()) ? new Date() : parsed;
  const selected = (rotationThemes ?? [])
    .map((id) => WEEKLY_ROTATION_PROFILES.find((p) => p.id === id))
    .filter((p): p is WeeklyRotationProfile => Boolean(p));

  if (selected.length > 0) {
    const dayEpoch = Math.floor(validDate.getTime() / (24 * 60 * 60 * 1000));
    return selected[((dayEpoch % selected.length) + selected.length) % selected.length]!;
  }

  // Default 7-day cycle (Monday=0 .. Sunday=6)
  const day = validDate.getDay();
  const idx = day === 0 ? 6 : day - 1;
  return WEEKLY_ROTATION_PROFILES[idx]!;
}

export function normalizeDiscoveryToken(raw: string): string {
  return toSimplifiedChinese(raw)
    .toLowerCase()
    .replace(/[\(\[（【][^)\]）】]*(?:live|现场|remaster|版|ver\.?|version|feat\.?|ft\.?|bonus|deluxe|radio|edit|mono|stereo|acoust|unplug|纯音乐|伴奏|dj)[^)\]）】]*[\)\]）】]/gi, ' ')
    .replace(/\b(?:feat|ft)\.?\s+.+$/i, ' ')
    .replace(/[^\p{L}\p{N}]+/gu, '')
    .trim();
}

export function normalizeArtistKey(raw: string): string {
  return toSimplifiedChinese(raw)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '')
    .trim();
}

export function makeDiscoveryTrackKey(title: string, primaryArtist: string): string {
  return `${normalizeDiscoveryToken(title)}::${normalizeArtistKey(primaryArtist)}`;
}

export function formatLocalDateStr(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function safeParseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function isReadOnlyAccountRow(platform: string, authMode: string): boolean {
  return (
    authMode === 'public_only' &&
    (platform === 'qqmusic' ||
      platform === 'netease' ||
      platform === 'youtube_music' ||
      platform === 'youtube' ||
      platform === 'bilibili' ||
      platform === 'deezer')
  );
}

/**
 * Weighted sampling without replacement: favors higher-weight items while keeping daily variety.
 */
function weightedSampleWithoutReplacement<T>(
  items: Array<{ item: T; weight: number }>,
  count: number,
  rng: () => number = Math.random,
): T[] {
  const pool = items
    .filter((entry) => Number.isFinite(entry.weight) && entry.weight > 0)
    .map((entry) => ({ ...entry }));
  const picked: T[] = [];

  while (picked.length < count && pool.length > 0) {
    const totalWeight = pool.reduce((sum, e) => sum + e.weight, 0);
    if (totalWeight <= 0) break;
    let r = rng() * totalWeight;
    let chosenIdx = pool.length - 1;
    for (let i = 0; i < pool.length; i++) {
      r -= pool[i]!.weight;
      if (r <= 0) {
        chosenIdx = i;
        break;
      }
    }
    const [chosen] = pool.splice(chosenIdx, 1);
    if (chosen) picked.push(chosen.item);
  }
  return picked;
}

function isEnsembleChorusTrack(artists: string[]): boolean {
  if (artists.length >= 5) return true;
  return artists.some((a) => /^(群星|华语群星|群星合唱|various\s*artists?)$/i.test(a.trim()));
}

function isTrackJunkForDiscovery(
  track: DiscoveredArtistTrack,
  preferStudioOnly: boolean,
  allowInstrumental = false,
): boolean {
  if (isEnsembleChorusTrack(track.artists)) return true;
  const combinedMeta = `${track.title} ${track.subtitle ?? ''} ${track.album ?? ''}`;
  const cls = classifyTrackByRules({
    platform: 'qqmusic',
    trackId: 'probe',
    title: track.title,
    subtitle: track.subtitle,
    artists: track.artists,
    album: track.album,
    durationMs: track.durationMs,
  });
  if (!allowInstrumental && cls.versionType === 'INSTRUMENTAL') return true;
  if (
    /伴奏|卡拉OK|消音|karaoke|backing\s*track|dj版|慢摇|串烧|热播串烧|sped\s*up|slowed|reverb|8d|ringtone|铃声|和声|降调|升调|remix|电音版|试听版|清唱|翻唱/i.test(
      combinedMeta,
    )
  ) {
    return true;
  }
  if (!allowInstrumental && /纯音乐|instrumental|演奏版/i.test(combinedMeta)) {
    return true;
  }
  if (preferStudioOnly) {
    if (cls.versionType === 'LIVE' || cls.versionType === 'REMIX') {
      return true;
    }
    if (
      /尊享会|演唱会|音乐会|巡回|现场版|不插电|\blive\b|\bunplugged\b|\bacoustic\b/i.test(
        combinedMeta,
      )
    ) {
      return true;
    }
  }
  // Skip ultra-short skits/intros (< 65s) or huge DJ mixes (> 12 min)
  if (track.durationMs && (track.durationMs < 65_000 || track.durationMs > 12 * 60 * 1000)) {
    return true;
  }
  return false;
}

function getQQApiBase(): string {
  return (process.env.QQ_DISCOVERY_API_BASE || 'https://u6.y.qq.com').replace(/\/+$/, '');
}

function getQQCApiBase(): string {
  return (process.env.QQ_DISCOVERY_C_BASE || 'https://c.y.qq.com').replace(/\/+$/, '');
}

function getDeezerDiscoveryBase(): string {
  return (process.env.DEEZER_API_BASE || 'https://api.deezer.com').replace(/\/+$/, '');
}

export class DailyDiscoveryService {
  constructor(
    private readonly ctx: DbContext,
    private readonly adapters: AdapterRegistry,
    private readonly syncService: SyncService,
  ) {}

  private ensureConfigRow(): typeof dailyDiscoveryConfigs.$inferSelect {
    const configId = getCurrentUserId();
    let row = this.ctx.db
      .select()
      .from(dailyDiscoveryConfigs)
      .where(eq(dailyDiscoveryConfigs.id, configId))
      .get();
    if (!row) {
      const now = Date.now();
      this.ctx.db
        .insert(dailyDiscoveryConfigs)
        .values({
          id: configId,
          enabled: false,
          scheduleTime: '07:30',
          trackCount: 25,
          maxPerArtist: 2,
          cooldownDays: 30,
          exploreRatio: 25,
          minArtistTracks: 2,
          useAiExplore: true,
          preferStudioOnly: true,
          focusTagsJson: '[]',
          focusPrompt: '',
          obscurityLevel: 'balanced',
          weeklyRotation: false,
          rotationThemesJson: '[]',
          sourceRuleIdsJson: '[]',
          targetsJson: '[]',
          pinnedArtistsJson: '[]',
          blockedArtistsJson: '[]',
          blockedTracksJson: '[]',
          lastRunDate: null,
          lastRunAt: null,
          updatedAt: now,
        })
        .run();
      row = this.ctx.db
        .select()
        .from(dailyDiscoveryConfigs)
        .where(eq(dailyDiscoveryConfigs.id, configId))
        .get()!;
    }
    return row;
  }

  getConfig(): DailyDiscoveryConfigDto {
    const row = this.ensureConfigRow();
    const accountRows = this.ctx.db
      .select()
      .from(platformAccounts)
      .where(eq(platformAccounts.userId, getCurrentUserId()))
      .all();
    const accMap = new Map(accountRows.map((a) => [a.id, a]));

    const rawTargets = safeParseJson<DailyDiscoveryTargetDto[]>(row.targetsJson, []);
    const targets: DailyDiscoveryTargetDto[] = rawTargets
      .filter((t) => accMap.has(t.accountId))
      .map((t) => {
        const acc = accMap.get(t.accountId)!;
        return {
          ...t,
          platform: acc.platform as Platform,
          accountName: acc.displayName,
        };
      });

    return {
      id: row.id,
      enabled: Boolean(row.enabled),
      scheduleTime: row.scheduleTime || '07:30',
      trackCount: row.trackCount,
      maxPerArtist: row.maxPerArtist,
      cooldownDays: row.cooldownDays,
      exploreRatio: row.exploreRatio,
      minArtistTracks: row.minArtistTracks,
      useAiExplore: Boolean(row.useAiExplore),
      preferStudioOnly: Boolean(row.preferStudioOnly),
      focusTags: safeParseJson<string[]>(row.focusTagsJson, []).filter((t) => t in VALID_FOCUS_TAGS),
      focusPrompt: row.focusPrompt ?? '',
      obscurityLevel:
        row.obscurityLevel === 'hits' || row.obscurityLevel === 'deep_cuts'
          ? row.obscurityLevel
          : 'balanced',
      weeklyRotation: Boolean(row.weeklyRotation),
      rotationThemes: safeParseJson<string[]>(row.rotationThemesJson, []).filter((id) =>
        VALID_ROTATION_THEME_IDS.has(id),
      ),
      sourceRuleIds: safeParseJson<string[]>(row.sourceRuleIdsJson, []),
      targets,
      pinnedArtists: safeParseJson<string[]>(row.pinnedArtistsJson, []),
      blockedArtists: safeParseJson<string[]>(row.blockedArtistsJson, []),
      blockedTracks: safeParseJson<DailyDiscoveryBlockedTrackDto[]>(row.blockedTracksJson, []),
      lastRunDate: row.lastRunDate ?? null,
      lastRunAt: row.lastRunAt ?? null,
      updatedAt: row.updatedAt,
    };
  }

  updateConfig(input: UpdateDailyDiscoveryConfigInput): DailyDiscoveryConfigDto {
    const current = this.getConfig();
    const now = Date.now();

    const scheduleTime =
      typeof input.scheduleTime === 'string' && /^\d{2}:\d{2}$/.test(input.scheduleTime.trim())
        ? input.scheduleTime.trim()
        : current.scheduleTime;
    const trackCount =
      typeof input.trackCount === 'number'
        ? Math.max(5, Math.min(50, Math.round(input.trackCount)))
        : current.trackCount;
    const maxPerArtist =
      typeof input.maxPerArtist === 'number'
        ? Math.max(1, Math.min(5, Math.round(input.maxPerArtist)))
        : current.maxPerArtist;
    const cooldownDays =
      typeof input.cooldownDays === 'number'
        ? Math.max(1, Math.min(180, Math.round(input.cooldownDays)))
        : current.cooldownDays;
    const exploreRatio =
      typeof input.exploreRatio === 'number'
        ? Math.max(0, Math.min(80, Math.round(input.exploreRatio)))
        : current.exploreRatio;
    const minArtistTracks =
      typeof input.minArtistTracks === 'number'
        ? Math.max(1, Math.min(20, Math.round(input.minArtistTracks)))
        : current.minArtistTracks;

    let targets = current.targets;
    if (Array.isArray(input.targets)) {
      const accountRows = this.ctx.db
        .select()
        .from(platformAccounts)
        .where(eq(platformAccounts.userId, getCurrentUserId()))
        .all();
      const accMap = new Map(accountRows.map((a) => [a.id, a]));
      const dedup = new Set<string>();
      const cleaned: DailyDiscoveryTargetDto[] = [];
      for (const t of input.targets) {
        const acc = accMap.get(t.accountId);
        if (!acc) continue;
        if (isReadOnlyAccountRow(acc.platform, acc.authMode)) {
          throw new DailyDiscoveryError(
            `账号「${acc.displayName}」为公开只读模式，无法作为每日发现写入目标`,
            403,
          );
        }
        const pid = t.playlistId?.trim();
        if (!pid) continue;
        const pName = t.playlistName?.trim() || pid;
        if (isProtectedSystemFavoritePlaylist(pid, pName)) {
          throw new DailyDiscoveryError(
            `系统收藏夹「${pName}」不支持设为每日发现目标，请新建专属空歌单`,
            400,
          );
        }
        const key = `${t.accountId}:${pid}`;
        if (dedup.has(key)) continue;
        dedup.add(key);
        const mode: DailyDiscoveryTargetMode =
          t.mode === 'append' || t.mode === 'daily_new' ? t.mode : 'replace';
        cleaned.push({
          accountId: t.accountId,
          platform: acc.platform as Platform,
          accountName: acc.displayName,
          playlistId: pid,
          playlistName: pName,
          mode,
          managedByTunesync: Boolean(t.managedByTunesync),
        });
      }
      targets = cleaned;
    }

    const dedupNames = (list: string[]): string[] => {
      const seen = new Set<string>();
      const out: string[] = [];
      for (const raw of list) {
        const trimmed = raw.trim();
        const key = normalizeArtistKey(trimmed);
        if (!trimmed || !key || seen.has(key)) continue;
        seen.add(key);
        out.push(trimmed);
      }
      return out;
    };

    const pinnedArtists = Array.isArray(input.pinnedArtists)
      ? dedupNames(input.pinnedArtists)
      : current.pinnedArtists;
    const blockedArtists = Array.isArray(input.blockedArtists)
      ? dedupNames(input.blockedArtists)
      : current.blockedArtists;

    let blockedTracks = current.blockedTracks;
    if (Array.isArray(input.blockedTracks)) {
      const seen = new Set<string>();
      blockedTracks = [];
      for (const bt of input.blockedTracks) {
        const key = bt.key?.trim() || makeDiscoveryTrackKey(bt.title, bt.artist);
        if (!key || seen.has(key)) continue;
        seen.add(key);
        blockedTracks.push({
          key,
          title: bt.title.trim(),
          artist: bt.artist.trim(),
          blockedAt: bt.blockedAt || now,
        });
      }
    }

    const focusTags = Array.isArray(input.focusTags)
      ? [...new Set(input.focusTags.map((t) => t.trim()).filter((t) => t in VALID_FOCUS_TAGS))]
      : current.focusTags;
    const focusPrompt =
      typeof input.focusPrompt === 'string'
        ? input.focusPrompt.trim().slice(0, 240)
        : current.focusPrompt;
    const obscurityLevel: DailyDiscoveryObscurityLevel =
      input.obscurityLevel === 'hits' ||
      input.obscurityLevel === 'balanced' ||
      input.obscurityLevel === 'deep_cuts'
        ? input.obscurityLevel
        : current.obscurityLevel;
    const weeklyRotation =
      input.weeklyRotation !== undefined ? Boolean(input.weeklyRotation) : current.weeklyRotation;
    const rotationThemes = Array.isArray(input.rotationThemes)
      ? [
          ...new Set(
            input.rotationThemes
              .map((id) => id.trim())
              .filter((id) => VALID_ROTATION_THEME_IDS.has(id)),
          ),
        ]
      : current.rotationThemes ?? [];
    const sourceRuleIds = Array.isArray(input.sourceRuleIds)
      ? [...new Set(input.sourceRuleIds.map((id) => id.trim()).filter(Boolean))]
      : current.sourceRuleIds;

    this.ctx.db
      .update(dailyDiscoveryConfigs)
      .set({
        enabled: input.enabled !== undefined ? Boolean(input.enabled) : current.enabled,
        scheduleTime,
        trackCount,
        maxPerArtist,
        cooldownDays,
        exploreRatio,
        minArtistTracks,
        useAiExplore:
          input.useAiExplore !== undefined ? Boolean(input.useAiExplore) : current.useAiExplore,
        preferStudioOnly:
          input.preferStudioOnly !== undefined
            ? Boolean(input.preferStudioOnly)
            : current.preferStudioOnly,
        focusTagsJson: JSON.stringify(focusTags),
        focusPrompt,
        obscurityLevel,
        weeklyRotation,
        rotationThemesJson: JSON.stringify(rotationThemes),
        sourceRuleIdsJson: JSON.stringify(sourceRuleIds),
        targetsJson: JSON.stringify(targets),
        pinnedArtistsJson: JSON.stringify(pinnedArtists),
        blockedArtistsJson: JSON.stringify(blockedArtists),
        blockedTracksJson: JSON.stringify(blockedTracks),
        updatedAt: now,
      })
      .where(eq(dailyDiscoveryConfigs.id, getCurrentUserId()))
      .run();

    return this.getConfig();
  }

  togglePinnedArtist(artistName: string, pinned: boolean): DailyDiscoveryConfigDto {
    const trimmed = artistName.trim();
    if (!trimmed) throw new DailyDiscoveryError('歌手名称不能为空', 400);
    const key = normalizeArtistKey(trimmed);
    const cfg = this.getConfig();
    const nextPinned = cfg.pinnedArtists.filter((a) => normalizeArtistKey(a) !== key);
    if (pinned) nextPinned.unshift(trimmed);
    // If pinning, automatically unblock that artist
    const nextBlocked = pinned
      ? cfg.blockedArtists.filter((a) => normalizeArtistKey(a) !== key)
      : cfg.blockedArtists;
    return this.updateConfig({ pinnedArtists: nextPinned, blockedArtists: nextBlocked });
  }

  toggleBlockedArtist(artistName: string, blocked: boolean): DailyDiscoveryConfigDto {
    const trimmed = artistName.trim();
    if (!trimmed) throw new DailyDiscoveryError('歌手名称不能为空', 400);
    const key = normalizeArtistKey(trimmed);
    const cfg = this.getConfig();
    const nextBlocked = cfg.blockedArtists.filter((a) => normalizeArtistKey(a) !== key);
    if (blocked) nextBlocked.unshift(trimmed);
    // If blocking, remove from pinned
    const nextPinned = blocked
      ? cfg.pinnedArtists.filter((a) => normalizeArtistKey(a) !== key)
      : cfg.pinnedArtists;
    return this.updateConfig({ blockedArtists: nextBlocked, pinnedArtists: nextPinned });
  }

  blockTrack(title: string, artist: string): DailyDiscoveryConfigDto {
    const t = title.trim();
    const a = artist.trim();
    if (!t) throw new DailyDiscoveryError('曲名不能为空', 400);
    const key = makeDiscoveryTrackKey(t, a);
    const cfg = this.getConfig();
    const filtered = cfg.blockedTracks.filter((bt) => bt.key !== key);
    filtered.unshift({ key, title: t, artist: a, blockedAt: Date.now() });
    return this.updateConfig({ blockedTracks: filtered });
  }

  unblockTrack(key: string): DailyDiscoveryConfigDto {
    const cfg = this.getConfig();
    return this.updateConfig({
      blockedTracks: cfg.blockedTracks.filter((bt) => bt.key !== key),
    });
  }

  /**
   * Computes ranked artist affinity profile directly from the user's cross-platform library,
   * applying logarithmic compression, 30-day recency boost, save-feedback boost,
   * optional source-rule scoping, and active taste focus weighting.
   */
  computeArtistAffinities(limit = 60): {
    artists: DailyDiscoveryArtistAffinityDto[];
    ownedIsrcs: Set<string>;
    ownedPlatformIds: Set<string>;
    ownedTitleArtistKeys: Set<string>;
    ownedTitlesByArtist: Map<string, Set<string>>;
    totalLibraryTracks: number;
  } {
    const cfg = this.getConfig();
    const pinnedSet = new Set(cfg.pinnedArtists.map(normalizeArtistKey));
    const blockedSet = new Set([
      ...cfg.blockedArtists.map(normalizeArtistKey),
      ...this.syncService.getBlockedCoverArtists().map(normalizeArtistKey),
    ]);

    const lib = buildLibraryIndex(this.ctx);
    const ownedIsrcs = new Set<string>();
    const ownedPlatformIds = new Set<string>();
    const ownedTitleArtistKeys = new Set<string>();
    const ownedTitlesByArtist = new Map<string, Set<string>>();

    // Optional source-rule scope + 30-day recency lookup from sync_track_mappings (scoped to current user's owned rules)
    const ownedRuleIds = this.ctx.db
      .select({ id: syncRules.id })
      .from(syncRules)
      .where(eq(syncRules.userId, getCurrentUserId()))
      .all()
      .map((r) => r.id);
    const allMappings =
      ownedRuleIds.length > 0
        ? this.ctx.db
            .select({
              ruleId: syncTrackMappings.ruleId,
              sourceTrackKey: syncTrackMappings.sourceTrackKey,
              targetTrackKey: syncTrackMappings.targetTrackKey,
              lastSyncedAt: syncTrackMappings.lastSyncedAt,
            })
            .from(syncTrackMappings)
            .where(inArray(syncTrackMappings.ruleId, ownedRuleIds))
            .all()
        : [];

    const scopedTrackKeys: Set<string> | null =
      cfg.sourceRuleIds.length > 0 ? new Set<string>() : null;
    const scopeRuleSet = new Set(cfg.sourceRuleIds);

    const now = Date.now();
    const thirtyDaysAgo = now - 30 * 24 * 60 * 60 * 1000;
    let minMappingTs = Number.POSITIVE_INFINITY;
    for (const m of allMappings) {
      if (m.lastSyncedAt > 0 && m.lastSyncedAt < minMappingTs) {
        minMappingTs = m.lastSyncedAt;
      }
      if (scopedTrackKeys && scopeRuleSet.has(m.ruleId)) {
        if (m.sourceTrackKey) scopedTrackKeys.add(m.sourceTrackKey);
        if (m.targetTrackKey) scopedTrackKeys.add(m.targetTrackKey);
      }
    }
    // Ignore initial bulk import timestamps (only boost tracks added >24h after initial sync)
    const recencyCutoff =
      Number.isFinite(minMappingTs)
        ? Math.max(thirtyDaysAgo, minMappingTs + 24 * 60 * 60 * 1000)
        : thirtyDaysAgo;
    const recentTrackKeys = new Set<string>();
    for (const m of allMappings) {
      if (m.lastSyncedAt >= recencyCutoff) {
        if (m.sourceTrackKey) recentTrackKeys.add(m.sourceTrackKey);
        if (m.targetTrackKey) recentTrackKeys.add(m.targetTrackKey);
      }
    }

    // In-app positive feedback: artists user saved from Daily Discovery in last 14 days
    // First reconcile recent discovery tracks against current local library so likes made
    // directly inside music apps also count toward positive taste feedback.
    const fourteenDaysAgo = now - 14 * 24 * 60 * 60 * 1000;
    const savedFeedbackArtists = new Set<string>();
    const recentRunIds = this.ctx.db
      .select({ id: dailyDiscoveryRuns.id })
      .from(dailyDiscoveryRuns)
      .where(
        and(
          eq(dailyDiscoveryRuns.userId, getCurrentUserId()),
          gte(dailyDiscoveryRuns.createdAt, fourteenDaysAgo),
        ),
      )
      .all()
      .map((r) => r.id);
    const recentDiscTrackRows =
      recentRunIds.length > 0
        ? this.ctx.db
            .select()
            .from(dailyDiscoveryTracks)
            .where(inArray(dailyDiscoveryTracks.runId, recentRunIds))
            .all()
        : [];
    const recentDiscTracks = recentDiscTrackRows.map((r) => this.mapTrackRow(r));
    if (recentDiscTracks.length > 0) {
      this.reconcileTracksWithLibrary(recentDiscTracks, lib);
    }
    for (const tr of recentDiscTracks) {
      if (tr.savedToPlaylists.length === 0) continue;
      for (const a of tr.artists) {
        const k = normalizeArtistKey(a);
        if (k) savedFeedbackArtists.add(k);
      }
    }

    const artistAgg = new Map<
      string,
      {
        displayName: string;
        coverUrl?: string;
        coverFromStarred?: boolean;
        trackCount: number;
        starredCount: number;
        recentTrackCount: number;
        platforms: Set<Platform>;
        sampleTitles: string[];
      }
    >();

    for (const entry of lib.entries) {
      const dto = entry.dto;
      if (dto.isrc) ownedIsrcs.add(dto.isrc.trim().toUpperCase());
      let inScope = scopedTrackKeys === null;
      let isRecent = false;
      for (const memberKey of entry.memberKeys) {
        ownedPlatformIds.add(memberKey);
        if (scopedTrackKeys && scopedTrackKeys.has(memberKey)) inScope = true;
        if (recentTrackKeys.has(memberKey)) isRecent = true;
      }
      const normTitle = normalizeDiscoveryToken(dto.title);
      for (const rawArtist of dto.artists) {
        const artistName = rawArtist.trim();
        const aKey = normalizeArtistKey(artistName);
        if (!artistName || !aKey) continue;

        if (normTitle) {
          ownedTitleArtistKeys.add(`${normTitle}::${aKey}`);
          let tSet = ownedTitlesByArtist.get(aKey);
          if (!tSet) {
            tSet = new Set<string>();
            ownedTitlesByArtist.set(aKey, tSet);
          }
          tSet.add(normTitle);
        }

        if (!inScope) continue;

        let agg = artistAgg.get(aKey);
        if (!agg) {
          agg = {
            displayName: artistName,
            trackCount: 0,
            starredCount: 0,
            recentTrackCount: 0,
            platforms: new Set<Platform>(),
            sampleTitles: [],
          };
          artistAgg.set(aKey, agg);
        } else if (hasCjkChars(artistName) && !hasCjkChars(agg.displayName)) {
          // Prefer CJK display name when both CJK and Romanized appear
          agg.displayName = artistName;
        }
        agg.trackCount += 1;
        if (dto.starred) agg.starredCount += 1;
        if (isRecent) agg.recentTrackCount += 1;
        if (dto.coverUrl && (!agg.coverUrl || (dto.starred && !agg.coverFromStarred))) {
          agg.coverUrl = dto.coverUrl;
          agg.coverFromStarred = Boolean(dto.starred);
        }
        for (const plat of entry.platforms) {
          agg.platforms.add(plat);
        }
        if (agg.sampleTitles.length < 4 && !agg.sampleTitles.includes(dto.title)) {
          agg.sampleTitles.push(dto.title);
        }
      }
    }

    // Ensure manually pinned artists are always represented even if not yet in library
    for (const pinnedName of cfg.pinnedArtists) {
      const aKey = normalizeArtistKey(pinnedName);
      if (aKey && !artistAgg.has(aKey)) {
        artistAgg.set(aKey, {
          displayName: pinnedName,
          trackCount: 0,
          starredCount: 0,
          recentTrackCount: 0,
          platforms: new Set<Platform>(),
          sampleTitles: [],
        });
      }
    }

    // Batch-load cached artist portrait URLs & QQ singer mids in a single DB query
    const cachedAvatarByKey = new Map<string, string>();
    const cachedMidByKey = new Map<string, string>();
    const nowMs = Date.now();
    const cacheKeys: string[] = [];
    for (const aKey of artistAgg.keys()) {
      cacheKeys.push(`artist:avatar:${aKey}`, `qq:mid:${aKey}`);
    }
    if (cacheKeys.length > 0) {
      // Chunk IN queries to stay comfortably below SQLite parameter limits
      for (let i = 0; i < cacheKeys.length; i += 400) {
        const chunk = cacheKeys.slice(i, i + 400);
        const rows = this.ctx.db
          .select()
          .from(artistDiscoveryCache)
          .where(inArray(artistDiscoveryCache.cacheKey, chunk))
          .all();
        for (const row of rows) {
          if (nowMs - row.fetchedAt > ARTIST_CACHE_TTL_MS) continue;
          if (row.cacheKey.startsWith('artist:avatar:')) {
            const parsed = safeParseJson<{ url?: string | null } | null>(row.payloadJson, null);
            if (parsed?.url) {
              cachedAvatarByKey.set(row.cacheKey.slice('artist:avatar:'.length), parsed.url);
            }
          } else if (row.cacheKey.startsWith('qq:mid:')) {
            const parsed = safeParseJson<{ mid?: string | null } | null>(row.payloadJson, null);
            if (parsed?.mid) {
              cachedMidByKey.set(row.cacheKey.slice('qq:mid:'.length), parsed.mid);
            }
          }
        }
      }
    }

    const artists: DailyDiscoveryArtistAffinityDto[] = [];
    for (const [aKey, agg] of artistAgg.entries()) {
      const pinned = pinnedSet.has(aKey);
      const blocked = blockedSet.has(aKey);
      // Logarithmic compression prevents 50-track historical giants from monopolizing every day
      const baseScore = Math.log2(1 + agg.trackCount) * 4 + agg.starredCount * 2.5;
      const recencyMult =
        agg.recentTrackCount > 0
          ? Math.min(2.6, 1 + 0.55 * Math.log2(1 + agg.recentTrackCount))
          : 1.0;
      const saveMult = savedFeedbackArtists.has(aKey) ? 1.6 : 1.0;
      const focusMult = scoreArtistForFocusTags(agg.displayName, agg.sampleTitles, cfg.focusTags);
      const affinityScore = Number(
        (baseScore * recencyMult * saveMult * focusMult + (pinned ? 30 : 0)).toFixed(2),
      );
      const cachedMid = cachedMidByKey.get(aKey);
      const avatarUrl =
        cachedAvatarByKey.get(aKey) ??
        (cachedMid ? `https://y.gtimg.cn/music/photo_new/T001R300x300M000${cachedMid}.jpg` : undefined);
      artists.push({
        name: agg.displayName,
        ...(avatarUrl ? { avatarUrl } : {}),
        ...(agg.coverUrl ? { coverUrl: agg.coverUrl } : {}),
        trackCount: agg.trackCount,
        starredCount: agg.starredCount,
        recentTrackCount: agg.recentTrackCount,
        affinityScore,
        platforms: Array.from(agg.platforms),
        sampleTitles: agg.sampleTitles,
        pinned,
        blocked,
      });
    }

    artists.sort((a, b) => {
      if (a.blocked !== b.blocked) return a.blocked ? 1 : -1;
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      if (b.affinityScore !== a.affinityScore) return b.affinityScore - a.affinityScore;
      return b.trackCount - a.trackCount;
    });

    return {
      artists: artists.slice(0, limit),
      ownedIsrcs,
      ownedPlatformIds,
      ownedTitleArtistKeys,
      ownedTitlesByArtist,
      totalLibraryTracks: lib.entries.length,
    };
  }

  /**
   * Resolves real artist portrait URLs (QQ Music T001 singer portraits for CJK artists,
   * Deezer artist picture_medium for global artists) for uncached top artists and persists
   * them in artistDiscoveryCache so subsequent visits are instant.
   */
  async enrichArtistAvatars(
    artists: DailyDiscoveryArtistAffinityDto[],
  ): Promise<DailyDiscoveryArtistAffinityDto[]> {
    if (
      artists.length === 0 ||
      process.env.VITEST ||
      process.env.NODE_ENV === 'test'
    ) {
      return artists;
    }

    const NEGATIVE_AVATAR_TTL_MS = 6 * 60 * 60 * 1000;
    const nowMs = Date.now();
    const candidatesToCheck: Array<{ idx: number; artist: DailyDiscoveryArtistAffinityDto; key: string; cacheKey: string }> = [];
    for (let i = 0; i < artists.length && candidatesToCheck.length < 48; i++) {
      const art = artists[i]!;
      if (art.avatarUrl) continue;
      const aKey = normalizeArtistKey(art.name);
      if (!aKey) continue;
      candidatesToCheck.push({ idx: i, artist: art, key: aKey, cacheKey: `artist:avatar:${aKey}` });
    }
    const avatarCacheMap = new Map<string, typeof artistDiscoveryCache.$inferSelect>();
    if (candidatesToCheck.length > 0) {
      const cacheRows = this.ctx.db
        .select()
        .from(artistDiscoveryCache)
        .where(
          inArray(
            artistDiscoveryCache.cacheKey,
            candidatesToCheck.map((c) => c.cacheKey),
          ),
        )
        .all();
      for (const r of cacheRows) {
        avatarCacheMap.set(r.cacheKey, r);
      }
    }
    const needLookup: Array<{ idx: number; artist: DailyDiscoveryArtistAffinityDto; key: string }> = [];
    for (const c of candidatesToCheck) {
      const row = avatarCacheMap.get(c.cacheKey);
      if (row && nowMs - row.fetchedAt <= ARTIST_CACHE_TTL_MS) {
        const cached = safeParseJson<{ url?: string | null; v?: number } | null>(
          row.payloadJson,
          null,
        );
        if (cached?.url) {
          c.artist.avatarUrl = cached.url;
          continue;
        }
        if (cached && cached.v === 2 && nowMs - row.fetchedAt <= NEGATIVE_AVATAR_TTL_MS) {
          continue;
        }
      }
      needLookup.push({ idx: c.idx, artist: c.artist, key: c.key });
    }

    if (needLookup.length === 0) return artists;

    const deadline = Date.now() + 6_000;
    let cursor = 0;

    const resolveSingle = async (artistName: string, aKey: string): Promise<string | null> => {
      const aliases = Array.from(
        new Set(
          [artistName, ...getArtistAliases(artistName)]
            .map((s) => s.trim())
            .filter(Boolean),
        ),
      );
      const cjkCandidates = aliases.filter((n) => hasCjkChars(n)).slice(0, 2);
      const globalCandidates = aliases.slice(0, 2);
      const isCjk = cjkCandidates.length > 0;

      const tryQQ = async (): Promise<string | null> => {
        for (const candidate of cjkCandidates.length > 0 ? cjkCandidates : globalCandidates.slice(0, 1)) {
          const mid = await this.resolveQQSingerMid(candidate);
          if (mid) {
            return `https://y.gtimg.cn/music/photo_new/T001R300x300M000${mid}.jpg`;
          }
        }
        return null;
      };

      const tryNetEase = async (): Promise<string | null> => {
        for (const candidate of cjkCandidates.length > 0 ? cjkCandidates : globalCandidates.slice(0, 1)) {
          try {
            const url = `https://music.163.com/api/search/get/web?type=100&limit=5&s=${encodeURIComponent(candidate)}`;
            const res = await fetchWithRetry(
              url,
              {
                headers: {
                  Accept: 'application/json',
                  Referer: 'https://music.163.com/',
                  'User-Agent':
                    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36',
                },
              },
              { retries: 0, timeoutMs: 2_500 },
            );
            if (!res.ok) continue;
            const json = (await res.json()) as {
              result?: {
                artists?: Array<{
                  name?: string;
                  alias?: string[];
                  picUrl?: string;
                  img1v1Url?: string;
                }>;
              };
            };
            const list = json?.result?.artists ?? [];
            const wantedKeys = aliases.map((n) => normalizeArtistKey(n)).filter(Boolean);
            const wantedSet = new Set(wantedKeys);
            const best =
              list.find((a) => {
                const nk = normalizeArtistKey(a.name ?? '');
                if (nk && wantedSet.has(nk)) return true;
                return (a.alias ?? []).some((al) => wantedSet.has(normalizeArtistKey(al)));
              }) ??
              list.find((a) => {
                const nk = normalizeArtistKey(a.name ?? '');
                return Boolean(
                  nk &&
                    wantedKeys.some(
                      (wk) => wk.length >= 2 && (nk.includes(wk) || wk.includes(nk)),
                    ),
                );
              });
            const rawPic = best?.picUrl || best?.img1v1Url || '';
            if (
              rawPic &&
              !rawPic.includes('5639395138885805') &&
              !rawPic.includes('default_avatar')
            ) {
              const httpsUrl = rawPic.replace(/^http:\/\//i, 'https://');
              return httpsUrl.includes('?param=') ? httpsUrl : `${httpsUrl}?param=300y300`;
            }
          } catch {
            // continue trying next candidate
          }
        }
        return null;
      };

      const tryDeezer = async (): Promise<string | null> => {
        for (const candidate of globalCandidates) {
          try {
            const url = `${getDeezerDiscoveryBase()}/search/artist?q=${encodeURIComponent(candidate)}&limit=5`;
            const res = await fetchWithRetry(
              url,
              { headers: { Accept: 'application/json' } },
              { retries: 0, timeoutMs: 2_500 },
            );
            if (!res.ok) continue;
            const json = (await res.json()) as {
              data?: Array<{
                name?: string;
                picture_medium?: string;
                picture_big?: string;
                picture?: string;
              }>;
            };
            const items = json?.data ?? [];
            const wanted = normalizeArtistKey(candidate);
            const best =
              items.find((a) => normalizeArtistKey(a.name ?? '') === wanted) ??
              items.find((a) => {
                const k = normalizeArtistKey(a.name ?? '');
                return Boolean(k && wanted.length >= 3 && (k.includes(wanted) || wanted.includes(k)));
              });
            const pic = best?.picture_medium || best?.picture_big || best?.picture || null;
            if (pic && !pic.includes('/images/artist//')) return pic;
          } catch {
            // continue trying next candidate
          }
        }
        return null;
      };

      const found = isCjk
        ? (await tryQQ()) ?? (await tryNetEase()) ?? (await tryDeezer())
        : (await tryDeezer()) ?? (await tryNetEase()) ?? (await tryQQ());
      this.writeCache(`artist:avatar:${aKey}`, { url: found, v: 2 });
      return found;
    };

    const worker = async () => {
      while (cursor < needLookup.length && Date.now() < deadline) {
        const item = needLookup[cursor++]!;
        const url = await resolveSingle(item.artist.name, item.key);
        if (url) {
          item.artist.avatarUrl = url;
        }
      }
    };

    const workers = Array.from({ length: Math.min(8, needLookup.length) }, () => worker());
    await Promise.all(workers);
    return artists;
  }

  /**
   * Resolves cached/live artist portrait URLs for an arbitrary list of artist names
   * (used by Library -> Artists view to share the exact same portrait cache).
   */
  async resolveArtistAvatarUrls(artistNames: string[]): Promise<Map<string, string>> {
    const result = new Map<string, string>();
    if (artistNames.length === 0) return result;

    const uniqueNames = Array.from(
      new Set(artistNames.map((n) => n.trim()).filter(Boolean)),
    );
    const keyByName = new Map<string, string>();
    const cacheKeys: string[] = [];
    for (const name of uniqueNames) {
      const aKey = normalizeArtistKey(name);
      if (!aKey) continue;
      keyByName.set(name, aKey);
      cacheKeys.push(`artist:avatar:${aKey}`, `qq:mid:${aKey}`);
    }

    const cachedAvatarByKey = new Map<string, string | null>();
    const cachedMidByKey = new Map<string, string>();
    const nowMs = Date.now();

    for (let i = 0; i < cacheKeys.length; i += 400) {
      const chunk = cacheKeys.slice(i, i + 400);
      const rows = this.ctx.db
        .select()
        .from(artistDiscoveryCache)
        .where(inArray(artistDiscoveryCache.cacheKey, chunk))
        .all();
      for (const row of rows) {
        if (nowMs - row.fetchedAt > ARTIST_CACHE_TTL_MS) continue;
        if (row.cacheKey.startsWith('artist:avatar:')) {
          const parsed = safeParseJson<{ url?: string | null; v?: number } | null>(
            row.payloadJson,
            null,
          );
          if (parsed?.url) {
            cachedAvatarByKey.set(row.cacheKey.slice('artist:avatar:'.length), parsed.url);
          } else if (
            parsed &&
            parsed.v === 2 &&
            nowMs - row.fetchedAt <= 6 * 60 * 60 * 1000
          ) {
            cachedAvatarByKey.set(row.cacheKey.slice('artist:avatar:'.length), null);
          }
        } else if (row.cacheKey.startsWith('qq:mid:')) {
          const parsed = safeParseJson<{ mid?: string | null } | null>(row.payloadJson, null);
          if (parsed?.mid) {
            cachedMidByKey.set(row.cacheKey.slice('qq:mid:'.length), parsed.mid);
          }
        }
      }
    }

    const toEnrich: DailyDiscoveryArtistAffinityDto[] = [];
    for (const name of uniqueNames) {
      const aKey = keyByName.get(name);
      if (!aKey) continue;
      if (cachedAvatarByKey.has(aKey)) {
        const u = cachedAvatarByKey.get(aKey);
        if (u) result.set(name, u);
        continue;
      }
      const mid = cachedMidByKey.get(aKey);
      if (mid) {
        result.set(name, `https://y.gtimg.cn/music/photo_new/T001R300x300M000${mid}.jpg`);
        continue;
      }
      toEnrich.push({
        name,
        trackCount: 0,
        starredCount: 0,
        affinityScore: 0,
        platforms: [],
        sampleTitles: [],
        pinned: false,
        blocked: false,
      });
    }

    if (toEnrich.length > 0) {
      await this.enrichArtistAvatars(toEnrich);
      for (const item of toEnrich) {
        if (item.avatarUrl) result.set(item.name, item.avatarUrl);
      }
    }

    return result;
  }

  // ---------------------------------------------------------------------------
  // Cached Artist Top Tracks & Similar Artists (QQ Music + Deezer, 0 Last.fm!)
  // ---------------------------------------------------------------------------

  private readCache<T>(cacheKey: string): T | null {
    const row = this.ctx.db
      .select()
      .from(artistDiscoveryCache)
      .where(eq(artistDiscoveryCache.cacheKey, cacheKey))
      .get();
    if (!row) return null;
    if (Date.now() - row.fetchedAt > ARTIST_CACHE_TTL_MS) return null;
    return safeParseJson<T | null>(row.payloadJson, null);
  }

  private writeCache(cacheKey: string, payload: unknown): void {
    const now = Date.now();
    this.ctx.db
      .insert(artistDiscoveryCache)
      .values({
        cacheKey,
        payloadJson: JSON.stringify(payload),
        fetchedAt: now,
      })
      .onConflictDoUpdate({
        target: artistDiscoveryCache.cacheKey,
        set: {
          payloadJson: JSON.stringify(payload),
          fetchedAt: now,
        },
      })
      .run();
  }

  private async resolveQQSingerMid(artistName: string): Promise<string | null> {
    const key = `qq:mid:${normalizeArtistKey(artistName)}`;
    const cached = this.readCache<{ mid: string | null }>(key);
    if (cached) return cached.mid;

    try {
      const url = `${getQQCApiBase()}/splcloud/fcgi-bin/smartbox_new.fcg?key=${encodeURIComponent(toSimplifiedChinese(artistName))}&format=json`;
      const res = await fetchWithRetry(
        url,
        {
          headers: {
            Referer: 'https://y.qq.com/',
            'User-Agent': QQ_USER_AGENT,
          },
        },
        { retries: 1, timeoutMs: 8_000 },
      );
      if (!res.ok) return null;
      const json = (await res.json()) as {
        data?: {
          singer?: {
            itemlist?: Array<{ mid?: string; name?: string }>;
          };
        };
      };
      const items = json?.data?.singer?.itemlist ?? [];
      const wantedKey = normalizeArtistKey(artistName);
      // Prefer exact normalized name match to avoid tribute bands / fan clubs
      const exact = items.find((it) => it.mid && normalizeArtistKey(it.name ?? '') === wantedKey);
      const best =
        exact ??
        items.find((it) => {
          const k = normalizeArtistKey(it.name ?? '');
          return Boolean(it.mid && k && (k === wantedKey || (wantedKey.length >= 3 && k.startsWith(wantedKey) && k.length <= wantedKey.length + 2)));
        });
      const mid = best?.mid?.trim() || null;
      this.writeCache(key, { mid });
      return mid;
    } catch {
      return null;
    }
  }

  private async fetchQQArtistTopTracks(artistName: string, limit = 40): Promise<DiscoveredArtistTrack[]> {
    const cacheKey = `qq:top2:${normalizeArtistKey(artistName)}`;
    const cached = this.readCache<DiscoveredArtistTrack[]>(cacheKey);
    if (cached) return cached;

    const singerMid = await this.resolveQQSingerMid(artistName);
    if (!singerMid) {
      this.writeCache(cacheKey, []);
      return [];
    }

    try {
      const res = await fetchWithRetry(
        `${getQQApiBase()}/cgi-bin/musicu.fcg`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json;charset=utf-8',
            Referer: 'https://y.qq.com/',
            Origin: 'https://y.qq.com',
            'User-Agent': QQ_USER_AGENT,
          },
          body: JSON.stringify({
            comm: { ct: 24, cv: 0, uin: '0', g_tk: 5381, format: 'json' },
            req_0: {
              module: 'music.musichallSong.SongListInter',
              method: 'GetSingerSongList',
              param: { singerMid, begin: 0, num: Math.min(limit, 50), order: 1 },
            },
          }),
        },
        { retries: 1, timeoutMs: 10_000 },
      );
      if (!res.ok) return [];
      const json = (await res.json()) as {
        req_0?: {
          data?: {
            songList?: Array<{
              songInfo?: {
                mid?: string;
                name?: string;
                title?: string;
                subtitle?: string;
                interval?: number;
                isrc?: string;
                status?: number;
                action?: { switch?: number };
                singer?: Array<{ name?: string }>;
                album?: { name?: string; mid?: string };
              };
            }>;
          };
        };
      };
      const rawList = json?.req_0?.data?.songList ?? [];
      const out: DiscoveredArtistTrack[] = [];
      for (let i = 0; i < rawList.length; i++) {
        const info = rawList[i]?.songInfo;
        const mid = info?.mid?.trim();
        // Skip copyright-removed / unavailable tracks
        if (info?.action?.switch === 0 || info?.status === 2) continue;
        // Prefer info.title (which preserves version markers like "(Live)" / "(伴奏)") over bare info.name
        const rawTitle = (info?.title || info?.name || '').trim();
        const subtitle = info?.subtitle?.trim() || undefined;
        if (!mid || !rawTitle) continue;
        const artists = (info?.singer ?? [])
          .map((s) => s.name?.trim())
          .filter((n): n is string => Boolean(n));
        if (artists.length === 0) artists.push(artistName);
        const albumMid = info?.album?.mid?.trim();
        out.push({
          title: rawTitle,
          ...(subtitle ? { subtitle } : {}),
          artists,
          ...(info?.album?.name?.trim() ? { album: info.album.name.trim() } : {}),
          ...(typeof info?.interval === 'number' && info.interval > 0
            ? { durationMs: info.interval * 1000 }
            : {}),
          ...(info?.isrc?.trim() ? { isrc: info.isrc.trim().toUpperCase() } : {}),
          ...(albumMid
            ? { coverUrl: `https://y.gtimg.cn/music/photo_new/T002R300x300M000${albumMid}.jpg` }
            : {}),
          rankIndex: i + 1,
          platformLinks: {
            qqmusic: {
              trackId: mid,
              url: `https://y.qq.com/n/ryqq/songDetail/${mid}`,
            },
          },
        });
      }
      this.writeCache(cacheKey, out);
      return out;
    } catch {
      return [];
    }
  }

  private async fetchQQSimilarArtists(artistName: string): Promise<string[]> {
    const cacheKey = `qq:sim:${normalizeArtistKey(artistName)}`;
    const cached = this.readCache<string[]>(cacheKey);
    if (cached) return cached;

    const singerMid = await this.resolveQQSingerMid(artistName);
    if (!singerMid) {
      this.writeCache(cacheKey, []);
      return [];
    }

    try {
      const url = `${getQQCApiBase()}/v8/fcg-bin/fcg_v8_simsinger.fcg?utf8=1&singer_mid=${encodeURIComponent(singerMid)}&start=0&num=12&format=json`;
      const res = await fetchWithRetry(
        url,
        { headers: { Referer: 'https://y.qq.com/', 'User-Agent': QQ_USER_AGENT } },
        { retries: 1, timeoutMs: 8_000 },
      );
      if (!res.ok) return [];
      const json = (await res.json()) as {
        singers?: { items?: Array<{ name?: string }> };
      };
      const names = (json?.singers?.items ?? [])
        .map((it) => it.name?.trim())
        .filter((n): n is string => Boolean(n));
      this.writeCache(cacheKey, names);
      return names;
    } catch {
      return [];
    }
  }

  private async resolveDeezerArtistId(artistName: string): Promise<number | null> {
    const key = `dz:id:${normalizeArtistKey(artistName)}`;
    const cached = this.readCache<{ id: number | null }>(key);
    if (cached) return cached.id;

    try {
      const url = `${getDeezerDiscoveryBase()}/search/artist?q=${encodeURIComponent(artistName)}&limit=5`;
      const res = await fetchWithRetry(url, { headers: { Accept: 'application/json' } }, { retries: 1, timeoutMs: 8_000 });
      if (!res.ok) return null;
      const json = (await res.json()) as { data?: Array<{ id?: number; name?: string }> };
      const items = json?.data ?? [];
      const wanted = normalizeArtistKey(artistName);
      const exact = items.find((a) => a.id && normalizeArtistKey(a.name ?? '') === wanted);
      const id = exact?.id ?? (items[0]?.id && wanted.length >= 4 && normalizeArtistKey(items[0].name ?? '').includes(wanted) ? items[0].id : null);
      this.writeCache(key, { id });
      return id;
    } catch {
      return null;
    }
  }

  private async fetchDeezerArtistTopTracks(artistName: string, limit = 40): Promise<DiscoveredArtistTrack[]> {
    const cacheKey = `dz:top:${normalizeArtistKey(artistName)}`;
    const cached = this.readCache<DiscoveredArtistTrack[]>(cacheKey);
    if (cached) return cached;

    const artistId = await this.resolveDeezerArtistId(artistName);
    if (!artistId) {
      this.writeCache(cacheKey, []);
      return [];
    }

    try {
      const url = `${getDeezerDiscoveryBase()}/artist/${artistId}/top?limit=${Math.min(limit, 50)}`;
      const res = await fetchWithRetry(url, { headers: { Accept: 'application/json' } }, { retries: 1, timeoutMs: 8_000 });
      if (!res.ok) return [];
      const json = (await res.json()) as {
        data?: Array<{
          id?: number | string;
          title?: string;
          duration?: number;
          isrc?: string;
          link?: string;
          preview?: string;
          artist?: { name?: string };
          contributors?: Array<{ name?: string }>;
          album?: { title?: string; cover_medium?: string; cover?: string };
        }>;
      };
      const out: DiscoveredArtistTrack[] = [];
      for (let i = 0; i < (json?.data ?? []).length; i++) {
        const raw = json.data![i]!;
        const id = raw.id !== undefined && raw.id !== null ? String(raw.id) : '';
        const title = raw.title?.trim() || '';
        if (!id || !title) continue;
        const artists =
          raw.contributors && raw.contributors.length > 0
            ? raw.contributors.map((c) => c.name?.trim()).filter((n): n is string => Boolean(n))
            : raw.artist?.name?.trim()
              ? [raw.artist.name.trim()]
              : [artistName];
        out.push({
          title,
          artists,
          ...(raw.album?.title?.trim() ? { album: raw.album.title.trim() } : {}),
          ...(typeof raw.duration === 'number' && raw.duration > 0
            ? { durationMs: raw.duration * 1000 }
            : {}),
          ...(raw.isrc?.trim() ? { isrc: raw.isrc.trim().toUpperCase() } : {}),
          ...(raw.album?.cover_medium || raw.album?.cover
            ? { coverUrl: raw.album.cover_medium || raw.album.cover }
            : {}),
          ...(raw.preview?.trim() ? { previewUrl: raw.preview.trim() } : {}),
          rankIndex: i + 1,
          platformLinks: {
            deezer: {
              trackId: id,
              url: raw.link?.trim() || `https://www.deezer.com/track/${id}`,
            },
          },
        });
      }
      this.writeCache(cacheKey, out);
      return out;
    } catch {
      return [];
    }
  }

  private async fetchDeezerRelatedArtists(artistName: string): Promise<string[]> {
    const cacheKey = `dz:sim:${normalizeArtistKey(artistName)}`;
    const cached = this.readCache<string[]>(cacheKey);
    if (cached) return cached;

    const artistId = await this.resolveDeezerArtistId(artistName);
    if (!artistId) {
      this.writeCache(cacheKey, []);
      return [];
    }

    try {
      const url = `${getDeezerDiscoveryBase()}/artist/${artistId}/related?limit=12`;
      const res = await fetchWithRetry(url, { headers: { Accept: 'application/json' } }, { retries: 1, timeoutMs: 8_000 });
      if (!res.ok) return [];
      const json = (await res.json()) as { data?: Array<{ name?: string }> };
      const names = (json?.data ?? [])
        .map((a) => a.name?.trim())
        .filter((n): n is string => Boolean(n));
      this.writeCache(cacheKey, names);
      return names;
    } catch {
      return [];
    }
  }

  /**
   * Fetches popular tracks for an artist using QQ Music + Deezer public APIs (zero Last.fm).
   * Merges QQ direct trackIds with Deezer 30s preview URLs & ISRCs where overlapping.
   */
  async fetchArtistTopTracks(
    artistName: string,
    preferQQFirst: boolean,
  ): Promise<DiscoveredArtistTrack[]> {
    const isCjk = hasCjkChars(artistName);
    const merged = new Map<string, DiscoveredArtistTrack>();

    const addList = (list: DiscoveredArtistTrack[]) => {
      for (const t of list) {
        const key = normalizeDiscoveryToken(t.title);
        if (!key) continue;
        const incomingIsJunk = isTrackJunkForDiscovery(t, true);
        const existing = merged.get(key);
        if (!existing) {
          merged.set(key, {
            ...t,
            platformLinks: { ...t.platformLinks },
          });
        } else if (isTrackJunkForDiscovery(existing, true) && !incomingIsJunk) {
          // Never allow an instrumental / remix / live track to shadow the Studio original
          merged.set(key, {
            ...t,
            platformLinks: { ...t.platformLinks },
          });
        } else if (!incomingIsJunk) {
          // NEVER overwrite an existing higher-ranked platformLink (prevents later Live/variant rows from hijacking the #1 Studio mid!)
          for (const [plat, link] of Object.entries(t.platformLinks) as Array<
            [Platform, DailyDiscoveryTrackLinkDto | undefined]
          >) {
            if (link && !existing.platformLinks[plat]) {
              existing.platformLinks[plat] = link;
            }
          }
          if (!existing.previewUrl && t.previewUrl) existing.previewUrl = t.previewUrl;
          if (!existing.coverUrl && t.coverUrl) existing.coverUrl = t.coverUrl;
          if (!existing.isrc && t.isrc) existing.isrc = t.isrc;
          if (!existing.album && t.album) existing.album = t.album;
          if (!existing.durationMs && t.durationMs) existing.durationMs = t.durationMs;
          existing.rankIndex = Math.min(existing.rankIndex, t.rankIndex);
        }
      }
    };

    if (isCjk || preferQQFirst) {
      const qq = await this.fetchQQArtistTopTracks(artistName, 40);
      addList(qq);
      if (qq.length < 10) {
        const dz = await this.fetchDeezerArtistTopTracks(artistName, 30);
        addList(dz);
      }
    } else {
      const dz = await this.fetchDeezerArtistTopTracks(artistName, 40);
      addList(dz);
      if (dz.length < 10) {
        const qq = await this.fetchQQArtistTopTracks(artistName, 30);
        addList(qq);
      }
    }

    return Array.from(merged.values()).sort((a, b) => a.rankIndex - b.rankIndex);
  }

  private async fetchSimilarArtistsGraph(artistName: string): Promise<string[]> {
    const isCjk = hasCjkChars(artistName);
    if (isCjk) {
      const qq = await this.fetchQQSimilarArtists(artistName);
      if (qq.length > 0) return qq;
      return this.fetchDeezerRelatedArtists(artistName);
    }
    const dz = await this.fetchDeezerRelatedArtists(artistName);
    if (dz.length > 0) return dz;
    return this.fetchQQSimilarArtists(artistName);
  }

  private async fetchRecentListeningArtists(): Promise<
    Array<{ artist: string; source: 'spotify' | 'scrobble' }>
  > {
    const out: Array<{ artist: string; source: 'spotify' | 'scrobble' }> = [];
    const seen = new Set<string>();
    const push = (name: string, source: 'spotify' | 'scrobble') => {
      const trimmed = name.trim();
      const key = normalizeArtistKey(trimmed);
      if (!trimmed || !key || seen.has(key)) return;
      seen.add(key);
      out.push({ artist: trimmed, source });
    };

    // 1. Optional Scrobble (free ListenBrainz or Last.fm if already configured)
    try {
      const scrobbleRaw = getScrobbleSettingsRaw(this.ctx);
      if (isScrobbleConfigured(scrobbleRaw)) {
        const overview = await getScrobbleOverview(this.ctx, { range: '1month', limit: 15 });
        for (const a of overview.topArtists.slice(0, 15)) {
          if (a.name) push(a.name, 'scrobble');
        }
      }
    } catch {
      // Optional signal: never fail discovery if scrobble API is unreachable
    }

    // 2. Optional Spotify short-term top artists (if OAuth token includes user-top-read)
    if (!process.env.VITEST || process.env.SPOTIFY_DISCOVERY_API_BASE) {
      try {
        const spRows = this.ctx.db
          .select()
          .from(platformAccounts)
          .where(eq(platformAccounts.platform, 'spotify'))
          .all();
        const spotifyBase = (
          process.env.SPOTIFY_DISCOVERY_API_BASE || 'https://api.spotify.com/v1'
        ).replace(/\/+$/, '');
        for (const row of spRows.slice(0, 1)) {
          if (row.authMode === 'public_only') continue;
          const acc = this.syncService.loadAccountContext(row.id);
          const creds = acc.credentials as SpotifyCredentials;
          if (!creds.accessToken) continue;
          const res = await fetchWithRetry(
            `${spotifyBase}/me/top/artists?time_range=short_term&limit=15`,
            {
              headers: {
                Authorization: `Bearer ${creds.accessToken}`,
                Accept: 'application/json',
              },
            },
            { retries: 0, timeoutMs: 4_000, retryOn5xx: false },
          );
          if (res.ok) {
            const json = (await res.json()) as { items?: Array<{ name?: string }> };
            for (const item of json.items ?? []) {
              if (item.name) push(item.name, 'spotify');
            }
          }
        }
      } catch {
        // Gracefully ignore missing scope (403) or expired token
      }
    }

    return out;
  }

  private async suggestArtistsWithAi(params: {
    aiSettings: AiSettings;
    favoriteArtists: DailyDiscoveryArtistAffinityDto[];
    blockedArtists: string[];
    coldStart: boolean;
    focusTags: string[];
    focusPrompt: string;
    obscurityLevel: DailyDiscoveryObscurityLevel;
    weeklyThemeHint?: string;
    recentListeningArtists?: string[];
  }): Promise<{ artists: AiArtistSuggestion[]; vinylTitle: string | null }> {
    const {
      aiSettings,
      favoriteArtists,
      blockedArtists,
      coldStart,
      focusTags,
      focusPrompt,
      obscurityLevel,
      weeklyThemeHint,
      recentListeningArtists,
    } = params;
    if (aiSettings.mode === 'disabled') return { artists: [], vinylTitle: null };
    const baseUrl = (aiSettings.baseUrl || '').replace(/\/+$/, '');
    const model = aiSettings.model?.trim();
    if (!baseUrl || !model) return { artists: [], vinylTitle: null };

    const topSeedLines = favoriteArtists
      .slice(0, 15)
      .map((a) => `${a.name} (${a.trackCount}首${a.sampleTitles.length ? `: ${a.sampleTitles.slice(0, 2).join('、')}` : ''})`)
      .join('\n');

    const blockedLine = blockedArtists.slice(0, 30).join('、') || '无';
    const focusLabels = focusTags.map((t) => VALID_FOCUS_TAGS[t]).filter(Boolean);
    const extraGuidance: string[] = [];
    if (focusLabels.length > 0) {
      extraGuidance.push(`当前阶段偏好方向：${focusLabels.join('、')}（请重点围绕这些方向推荐歌手）`);
    }
    if (focusPrompt.trim()) {
      extraGuidance.push(`用户补充偏好描述：「${focusPrompt.trim()}」`);
    }
    if (recentListeningArtists && recentListeningArtists.length > 0) {
      extraGuidance.push(`用户近期常听歌手：${recentListeningArtists.slice(0, 10).join('、')}`);
    }
    if (obscurityLevel === 'deep_cuts') {
      extraGuidance.push('热度要求：偏向小众宝藏、独立音乐人、非烂大街的高口碑乐队或细分风格代表，不必局限于头部流量天王');
    } else if (obscurityLevel === 'hits') {
      extraGuidance.push('热度要求：优先大众熟知、代表作流传度高的实力歌手或乐队');
    }
    if (weeklyThemeHint) {
      extraGuidance.push(`今日轮换主题：${weeklyThemeHint}`);
    }
    const guidanceBlock = extraGuidance.length > 0 ? `\n${extraGuidance.join('\n')}` : '';

    const userPrompt = coldStart
      ? `用户目前曲库歌手较少（冷启动场景）。\n已有歌手：${topSeedLines || '暂无'}${guidanceBlock}\n禁止出现的歌手：${blockedLine}\n请推荐 10 位口碑极高、真实存在的实力歌手或乐队，并为今天这张私人黑胶合辑起一个自然、有唱片感、不油腻的中文专辑标题（6到14字，不要带书名号或引号）。\n硬性要求：\n1. 严禁编造歌手名、严禁推荐无名素人/翻唱博主/山寨账号；\n2. 严格输出 JSON 对象：{"vinylTitle":"简短黑胶标题","artists":[{"artist":"歌手名","reason":"不超过18字的简短中文推荐理由"}]}，不要输出任何额外文字或 markdown。`
      : `以下是用户曲库中的代表歌手：\n${topSeedLines}${guidanceBlock}\n禁止出现的歌手（及上面已出现的歌手）：${blockedLine}\n请结合用户曲库品味与上述方向偏好，推荐 10 位契合当下口味、真实存在且尚未出现在上述列表中的歌手或乐队，并为今天这张私人黑胶合辑起一个自然、有唱片感、不油腻的中文专辑标题（6到14字，不要带书名号或引号）。\n硬性要求：\n1. 严禁编造歌手名、严禁推荐无名素人/网络翻唱/山寨账号；\n2. 严格输出 JSON 对象：{"vinylTitle":"简短黑胶标题","artists":[{"artist":"歌手名","reason":"不超过18字的简短中文推荐理由"}]}，不要输出任何额外文字或 markdown。`;

    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (aiSettings.mode === 'openai_compatible' && aiSettings.apiKey?.trim()) {
        headers.Authorization = `Bearer ${aiSettings.apiKey.trim()}`;
      }
      const endpoint = baseUrl.endsWith('/v1')
        ? `${baseUrl}/chat/completions`
        : `${baseUrl}/v1/chat/completions`;
      const res = await fetchWithRetry(
        endpoint,
        {
          method: 'POST',
          headers,
          body: JSON.stringify({
            model,
            temperature: 0.7,
            messages: [
              {
                role: 'system',
                content:
                  'You are a music curator. Return ONLY valid JSON: { "vinylTitle": string, "artists": [{ "artist": string, "reason": string }] }. Never recommend tribute bands, karaoke channels, or blocked artists.',
              },
              { role: 'user', content: userPrompt },
            ],
          }),
        },
        { retries: 0, timeoutMs: 25_000 },
      );
      if (!res.ok) return { artists: [], vinylTitle: null };
      const json = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const content = json?.choices?.[0]?.message?.content?.trim() || '';
      const cleaned = content.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();

      let rawList: Array<{ artist?: string; reason?: string }> = [];
      let vinylTitle: string | null = null;

      try {
        const objMatch = cleaned.match(/\{[\s\S]*\}/);
        const directParsed = JSON.parse(objMatch ? objMatch[0] : cleaned) as
          | { vinylTitle?: unknown; title?: unknown; artists?: Array<{ artist?: string; reason?: string }> }
          | Array<{ artist?: string; reason?: string }>;
        if (Array.isArray(directParsed)) {
          rawList = directParsed;
        } else if (directParsed && typeof directParsed === 'object') {
          if (Array.isArray(directParsed.artists)) {
            rawList = directParsed.artists;
          }
          const candidateTitle = String(directParsed.vinylTitle ?? directParsed.title ?? '')
            .replace(/^["'「『《]+|["'」』》]+$/g, '')
            .trim();
          if (candidateTitle.length >= 2 && candidateTitle.length <= 32) {
            vinylTitle = candidateTitle;
          }
        }
      } catch {
        const arrMatch = cleaned.match(/\[[\s\S]*\]/);
        if (arrMatch) {
          const parsed = JSON.parse(arrMatch[0]) as Array<{ artist?: string; reason?: string }>;
          if (Array.isArray(parsed)) rawList = parsed;
        }
      }

      const artists = rawList
        .map((item) => ({
          artist: String(item?.artist ?? '').trim(),
          reason: String(item?.reason ?? '').trim() || 'AI 相似曲风与节奏推荐',
        }))
        .filter((x) => x.artist.length > 0 && x.artist.length <= 60);
      return { artists, vinylTitle };
    } catch {
      return { artists: [], vinylTitle: null };
    }
  }

  private buildDynamicVinylTitle(params: {
    runDate: string;
    themeId?: string | null;
    themeLabel?: string | null;
    tracks: DailyDiscoveryTrackDto[];
    familiarCount: number;
    exploreCount: number;
  }): string | null {
    const { runDate, themeId, themeLabel, tracks, familiarCount, exploreCount } = params;
    if (tracks.length === 0) return null;

    // Pick top 1-2 representative artists actually featured on this pressing
    const artistCounts = new Map<string, number>();
    for (const tr of tracks) {
      const primary = tr.artists[0]?.trim();
      if (!primary) continue;
      artistCounts.set(primary, (artistCounts.get(primary) ?? 0) + 1);
    }
    const topArtists = Array.from(artistCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 2)
      .map(([name]) => name);
    const leadLabel =
      topArtists.length >= 2
        ? `${topArtists[0]}、${topArtists[1]}`
        : topArtists[0] ?? '';

    const hash = Array.from(runDate).reduce((acc, ch) => acc * 31 + ch.charCodeAt(0), 7);
    const count = tracks.length;

    if (themeId === 'hits_catchup') {
      const variants = [
        leadLabel ? `${leadLabel}等 ${count} 首漏网热单补齐` : `${count} 首人气漏网曲补齐`,
        leadLabel ? `给 ${leadLabel} 补上的 ${count} 首遗漏主打` : `${count} 首熟悉声线的补漏合辑`,
      ];
      return variants[Math.abs(hash) % variants.length]!;
    }
    if (themeId === 'deep_cuts') {
      const variants = [
        leadLabel ? `${leadLabel}的 B 面深潜 · ${count} 首` : `${count} 首专辑 B 面遗珠深潜`,
        leadLabel ? `避开主打：${leadLabel}等 ${count} 首冷门佳作` : `${count} 首低传唱度专辑遗珠`,
      ];
      return variants[Math.abs(hash) % variants.length]!;
    }
    if (themeId === 'recent_boost') {
      return leadLabel
        ? `顺着近期单曲循环：${leadLabel}等 ${count} 首`
        : `围绕近期口味延伸的 ${count} 首新选`;
    }
    if (themeId === 'similar_roam') {
      return leadLabel
        ? `从 ${leadLabel} 出发的 ${count} 首同频漫游`
        : `${count} 首同频声线漫游选辑`;
    }
    if (themeId === 'cross_genre') {
      return leadLabel
        ? `跨界听感实验：${leadLabel}与 ${exploreCount} 首破圈新声`
        : `${count} 首跨风格破圈选辑`;
    }
    if (themeId === 'nostalgic_gems') {
      return leadLabel
        ? `时光倒带：${leadLabel}等 ${count} 首老唱片拾遗`
        : `${count} 首年代老唱片拾遗`;
    }
    if (themeId === 'weekend_mix') {
      return leadLabel
        ? `周末黑胶慢听：${leadLabel}等 ${count} 首`
        : `周末松弛听感 · ${count} 首私享`;
    }

    if (exploreCount > familiarCount && exploreCount > 0) {
      return leadLabel
        ? `${leadLabel}领衔 · ${count} 首破圈新声发现`
        : `${count} 首新声破圈私享唱盘`;
    }
    if (themeLabel && leadLabel) {
      return `${themeLabel}：${leadLabel}等 ${count} 首`;
    }
    return leadLabel ? `${leadLabel}等 ${count} 首私享选辑` : `${count} 首今日私享选辑`;
  }

  // ---------------------------------------------------------------------------
  // Daily Mix Generation + Target Push + Permanent Archive
  // ---------------------------------------------------------------------------

  async generateDailyMix(options?: {
    pushToTargets?: boolean;
    runDate?: string;
    trackCount?: number;
    rng?: () => number;
  }): Promise<DailyDiscoveryRunDto> {
    const cfg = this.getConfig();
    const runDate = options?.runDate || formatLocalDateStr(new Date());
    const pushToTargets = options?.pushToTargets !== false;
    const rng = options?.rng ?? Math.random;

    const affinity = this.computeArtistAffinities(80);
    const recentListening = await this.fetchRecentListeningArtists();
    const recentListeningKeyMap = new Map(
      recentListening.map((r) => [normalizeArtistKey(r.artist), r.source]),
    );
    const blockedArtistKeys = new Set([
      ...cfg.blockedArtists.map(normalizeArtistKey),
      ...this.syncService.getBlockedCoverArtists().map(normalizeArtistKey),
    ]);
    const blockedTrackKeys = new Set(cfg.blockedTracks.map((bt) => bt.key));

    // Cooldown: exclude tracks recommended in the last `cooldownDays` days
    const nowMs = Date.now();
    const cooldownSinceMs = nowMs - cfg.cooldownDays * 24 * 60 * 60 * 1000;
    const recent3dSinceMs = nowMs - 3 * 24 * 60 * 60 * 1000;
    const recentRows = this.ctx.db
      .select()
      .from(dailyDiscoveryTracks)
      .where(gte(dailyDiscoveryTracks.createdAt, cooldownSinceMs))
      .all();
    const cooldownKeys = new Set<string>();
    const cooldownIsrcs = new Set<string>();
    const recent3dArtistCounts = new Map<string, number>();
    for (const r of recentRows) {
      const artists = safeParseJson<string[]>(r.artistsJson, []);
      cooldownKeys.add(makeDiscoveryTrackKey(r.title, artists[0] ?? ''));
      if (r.isrc) cooldownIsrcs.add(r.isrc.trim().toUpperCase());
      if (r.createdAt >= recent3dSinceMs) {
        for (const a of artists) {
          const k = normalizeArtistKey(a);
          if (k) recent3dArtistCounts.set(k, (recent3dArtistCounts.get(k) ?? 0) + 1);
        }
      }
    }

    const weeklyTheme = cfg.weeklyRotation
      ? resolveWeeklyTheme(runDate, cfg.rotationThemes)
      : null;
    const effectiveObscurity: DailyDiscoveryObscurityLevel =
      weeklyTheme?.obscurityOverride ?? cfg.obscurityLevel;
    const allowInstrumental =
      cfg.focusTags.includes('instrumental_ost') ||
      /纯音乐|器乐|钢琴|原声|ost|instrumental/i.test(cfg.focusPrompt);

    const focusLabels = cfg.focusTags.map((t) => VALID_FOCUS_TAGS[t]).filter(Boolean);
    const themeLabelParts: string[] = [];
    if (weeklyTheme) themeLabelParts.push(weeklyTheme.label);
    if (focusLabels.length > 0) themeLabelParts.push(focusLabels.slice(0, 2).join(' · '));
    else if (effectiveObscurity === 'deep_cuts' && !weeklyTheme) themeLabelParts.push('小众深挖');
    const themeLabel = themeLabelParts.length > 0 ? themeLabelParts.join(' · ') : null;

    const eligibleFavorites = affinity.artists.filter(
      (a) => !a.blocked && (a.pinned || a.trackCount >= cfg.minArtistTracks),
    );
    // Fallback if strict minArtistTracks yielded too few artists
    const fallbackFavorites =
      eligibleFavorites.length >= 3
        ? eligibleFavorites
        : affinity.artists.filter((a) => !a.blocked && (a.pinned || a.trackCount >= 1));

    const coldStart = fallbackFavorites.length < 3;
    // If user selected a focus direction that only a few library artists match, boost explore ratio so AI/graph fills it
    const matchedFocusFavoritesCount =
      cfg.focusTags.length > 0
        ? fallbackFavorites.filter(
            (a) => scoreArtistForFocusTags(a.name, a.sampleTitles, cfg.focusTags) > 1,
          ).length
        : fallbackFavorites.length;
    const baseExploreRatio = coldStart
      ? Math.max(cfg.exploreRatio, 70)
      : cfg.focusTags.length > 0 && matchedFocusFavoritesCount < 5
        ? Math.max(cfg.exploreRatio, 45)
        : cfg.exploreRatio;
    const effectiveExploreRatio = Math.max(
      0,
      Math.min(85, baseExploreRatio + (weeklyTheme?.exploreDelta ?? 0)),
    );
    const targetTotal =
      typeof options?.trackCount === 'number' && Number.isFinite(options.trackCount)
        ? Math.max(5, Math.min(50, Math.round(options.trackCount)))
        : cfg.trackCount;
    const exploreSlotsTarget = Math.min(
      targetTotal,
      Math.round((targetTotal * effectiveExploreRatio) / 100),
    );
    const familiarSlotsTarget = Math.max(0, targetTotal - exploreSlotsTarget);

    const hasQQTarget = cfg.targets.some((t) => t.platform === 'qqmusic');
    const selected: Array<{
      track: DiscoveredArtistTrack;
      sourceKind: DailyDiscoverySourceKind;
      seedArtist: string;
      reason: string;
    }> = [];
    const selectedKeys = new Set<string>();
    const selectedIsrcs = new Set<string>();
    const countPerArtist = new Map<string, number>();

    const isAlreadyOwnedOrExcluded = (track: DiscoveredArtistTrack): boolean => {
      if (isTrackJunkForDiscovery(track, cfg.preferStudioOnly, allowInstrumental)) return true;
      for (const a of track.artists) {
        if (blockedArtistKeys.has(normalizeArtistKey(a))) return true;
      }
      const primaryArtist = track.artists[0] ?? '';
      const tKey = makeDiscoveryTrackKey(track.title, primaryArtist);
      if (blockedTrackKeys.has(tKey) || cooldownKeys.has(tKey) || selectedKeys.has(tKey)) {
        return true;
      }
      if (track.isrc) {
        const upIsrc = track.isrc.trim().toUpperCase();
        if (
          affinity.ownedIsrcs.has(upIsrc) ||
          cooldownIsrcs.has(upIsrc) ||
          selectedIsrcs.has(upIsrc)
        ) {
          return true;
        }
      }
      for (const [plat, link] of Object.entries(track.platformLinks)) {
        if (link?.trackId && affinity.ownedPlatformIds.has(`${plat}:${link.trackId}`)) {
          return true;
        }
      }
      const normTitle = normalizeDiscoveryToken(track.title);
      if (!normTitle) return true;
      for (const a of track.artists) {
        const aKey = normalizeArtistKey(a);
        if (affinity.ownedTitleArtistKeys.has(`${normTitle}::${aKey}`)) return true;
        const ownedTitles = affinity.ownedTitlesByArtist.get(aKey);
        if (ownedTitles && ownedTitles.has(normTitle)) return true;
      }
      return false;
    };

    const trySelectFromArtist = async (params: {
      artistName: string;
      sourceKind: DailyDiscoverySourceKind;
      seedArtist: string;
      reasonBuilder: (rank: number) => string;
      maxPick: number;
    }): Promise<number> => {
      const aKey = normalizeArtistKey(params.artistName);
      const alreadyCount = countPerArtist.get(aKey) ?? 0;
      const room = Math.min(params.maxPick, cfg.maxPerArtist - alreadyCount);
      if (room <= 0) return 0;

      const topTracks = await this.fetchArtistTopTracks(params.artistName, hasQQTarget);
      const cleanCatalog = topTracks.filter(
        (t) => !isTrackJunkForDiscovery(t, cfg.preferStudioOnly, allowInstrumental),
      );
      // Guardrail for AI-explored artists: relax slightly in deep_cuts mode so real indie artists pass
      const minAiCatalog = effectiveObscurity === 'deep_cuts' ? 3 : 5;
      if (params.sourceKind === 'AI_EXPLORE' && cleanCatalog.length < minAiCatalog) {
        return 0;
      }
      const maxAiRank = effectiveObscurity === 'deep_cuts' ? 20 : 10;
      const candidates = cleanCatalog.filter((t) => {
        if (params.sourceKind === 'AI_EXPLORE' && t.rankIndex > maxAiRank) return false;
        return !isAlreadyOwnedOrExcluded(t);
      });
      if (candidates.length === 0) return 0;

      // Adapt sampling window & rank decay to obscurityLevel (hits / balanced / deep_cuts)
      const isDeepCuts = effectiveObscurity === 'deep_cuts';
      const isHits = effectiveObscurity === 'hits';
      const windowSlice =
        isDeepCuts && candidates.length >= 10
          ? candidates.slice(3, 50)
          : candidates.slice(
              0,
              params.sourceKind === 'AI_EXPLORE'
                ? isDeepCuts
                  ? 18
                  : 8
                : isHits
                  ? 12
                  : 35,
            );
      const rankExponent = isDeepCuts ? 0.25 : isHits ? 0.9 : 0.65;
      const weighted = windowSlice.map((t, idx) => {
        const baseWeight = 1 / Math.pow(idx + 2, rankExponent);
        const collabMultiplier =
          t.artists.length >= 3
            ? 0.3
            : t.artists.length === 2
              ? 0.85
              : 1.0;
        const primaryMatchBonus =
          t.artists.length >= 2 &&
          normalizeArtistKey(t.artists[0] ?? '') !== aKey &&
          normalizeArtistKey(t.artists[1] ?? '') !== aKey
            ? 0.4
            : 1.0;
        return {
          item: t,
          weight: baseWeight * collabMultiplier * primaryMatchBonus,
        };
      });
      const picked = weightedSampleWithoutReplacement(weighted, room, rng);
      let added = 0;
      for (const t of picked) {
        const primary = t.artists[0] ?? params.artistName;
        const key = makeDiscoveryTrackKey(t.title, primary);
        if (selectedKeys.has(key)) continue;
        selectedKeys.add(key);
        if (t.isrc) selectedIsrcs.add(t.isrc.trim().toUpperCase());
        countPerArtist.set(aKey, (countPerArtist.get(aKey) ?? 0) + 1);
        selected.push({
          track: t,
          sourceKind: params.sourceKind,
          seedArtist: params.seedArtist,
          reason: params.reasonBuilder(t.rankIndex),
        });
        added += 1;
      }
      return added;
    };

    // 1. Familiar favorite artists: apply recent-listening boost, weekly recency multiplier,
    // and 3-day consecutive-artist anti-fatigue decay
    const computeSamplingWeight = (a: DailyDiscoveryArtistAffinityDto): number => {
      const aKey = normalizeArtistKey(a.name);
      let w = Math.sqrt(Math.max(1, a.affinityScore));
      if (a.pinned) w *= 2.2;
      if (recentListeningKeyMap.has(aKey)) {
        w *= 2.2 * (weeklyTheme?.recencyMultiplier ?? 1.0);
      } else if ((a.recentTrackCount ?? 0) > 0 && weeklyTheme && weeklyTheme.recencyMultiplier > 1) {
        w *= weeklyTheme.recencyMultiplier;
      }
      const recent3dCount = recent3dArtistCounts.get(aKey) ?? 0;
      if (recent3dCount > 0 && !a.pinned) {
        w *= Math.pow(0.35, recent3dCount);
      }
      return Math.max(0.05, w);
    };

    if (familiarSlotsTarget > 0 && fallbackFavorites.length > 0) {
      const sampledArtists = weightedSampleWithoutReplacement(
        fallbackFavorites.map((a) => ({
          item: a,
          weight: computeSamplingWeight(a),
        })),
        Math.min(fallbackFavorites.length, Math.max(familiarSlotsTarget + 6, 16)),
        rng,
      );

      for (const artist of sampledArtists) {
        if (selected.length >= familiarSlotsTarget) break;
        const remaining = familiarSlotsTarget - selected.length;
        const pick = Math.min(cfg.maxPerArtist, remaining);
        const aKey = normalizeArtistKey(artist.name);
        const fromRecentListen = recentListeningKeyMap.get(aKey);
        const rankLabel = effectiveObscurity === 'deep_cuts' ? '遗珠' : '热门漏网曲';
        await trySelectFromArtist({
          artistName: artist.name,
          sourceKind: 'FAVORITE_ARTIST',
          seedArtist: artist.name,
          maxPick: pick,
          reasonBuilder: (rank) =>
            artist.pinned
              ? `置顶喜爱歌手「${artist.name}」· ${rankLabel} #${rank}`
              : fromRecentListen
                ? `近期常听「${artist.name}」· ${rankLabel} #${rank}`
                : (artist.recentTrackCount ?? 0) > 0
                  ? `近期新收「${artist.name}」· ${rankLabel} #${rank}`
                  : `曲库已收 ${artist.trackCount} 首「${artist.name}」· ${rankLabel} #${rank}`,
        });
      }
    }

    // 2. Exploration & Cold-Start artists (Recent Listening + AI + QQ/Deezer Similar Artist Graph)
    let aiUsed = false;
    let aiVinylTitle: string | null = null;
    const remainingForExplore = targetTotal - selected.length;
    if (remainingForExplore > 0 && (exploreSlotsTarget > 0 || coldStart || selected.length < targetTotal)) {
      const existingArtistKeys = new Set(fallbackFavorites.map((a) => normalizeArtistKey(a.name)));
      const explorePool: Array<{
        artist: string;
        sourceKind: DailyDiscoverySourceKind;
        seedArtist: string;
        reasonText: string;
        weight: number;
      }> = [];
      const seenExplore = new Set<string>();

      const pushExploreCandidate = (
        artist: string,
        sourceKind: DailyDiscoverySourceKind,
        seedArtist: string,
        reasonText: string,
        weight: number,
      ) => {
        const key = normalizeArtistKey(artist);
        if (!key || blockedArtistKeys.has(key) || seenExplore.has(key)) return;
        if (!coldStart && existingArtistKeys.has(key)) return;
        const recent3dCount = recent3dArtistCounts.get(key) ?? 0;
        const adjustedWeight = recent3dCount > 0 ? weight * Math.pow(0.4, recent3dCount) : weight;
        seenExplore.add(key);
        explorePool.push({ artist, sourceKind, seedArtist, reasonText, weight: adjustedWeight });
      };

      // 2.0 Recent listening artists not yet in library (Spotify short_term / ListenBrainz / Last.fm)
      for (const rl of recentListening) {
        const label = rl.source === 'spotify' ? 'Spotify 近期常听延展' : '近期收听记录延展';
        pushExploreCandidate(
          rl.artist,
          'SIMILAR_GRAPH',
          rl.artist,
          label,
          2.4 * (weeklyTheme?.recencyMultiplier ?? 1.0),
        );
      }

      // 2A. AI style/rhythm/cold-start suggestions (strictly uses the 'discovery' AI scope!)
      if (cfg.useAiExplore) {
        const aiSettings = this.syncService.getAiSettingsForScope('discovery');
        if (aiSettings.mode !== 'disabled') {
          const aiResult = await this.suggestArtistsWithAi({
            aiSettings,
            favoriteArtists: fallbackFavorites,
            blockedArtists: cfg.blockedArtists,
            coldStart,
            focusTags: cfg.focusTags,
            focusPrompt: cfg.focusPrompt,
            obscurityLevel: effectiveObscurity,
            weeklyThemeHint: weeklyTheme?.promptHint,
            recentListeningArtists: recentListening.map((r) => r.artist),
          });
          if (aiResult.vinylTitle) {
            aiVinylTitle = aiResult.vinylTitle;
          }
          if (aiResult.artists.length > 0) {
            aiUsed = true;
            for (const s of aiResult.artists) {
              pushExploreCandidate(s.artist, 'AI_EXPLORE', s.artist, `AI 推荐：${s.reason}`, 2.1);
            }
          }
        }
      }

      // 2B. Free Similar-Artist Graph (QQ fcg_v8_simsinger + Deezer /related)
      const graphSeeds = weightedSampleWithoutReplacement(
        fallbackFavorites.map((a) => ({ item: a, weight: computeSamplingWeight(a) })),
        Math.min(4, fallbackFavorites.length),
        rng,
      );
      for (const seed of graphSeeds) {
        const sims = await this.fetchSimilarArtistsGraph(seed.name);
        for (const simName of sims.slice(0, 6)) {
          pushExploreCandidate(
            simName,
            'SIMILAR_GRAPH',
            seed.name,
            `与「${seed.name}」曲风相近`,
            1.4 * (weeklyTheme?.graphMultiplier ?? 1.0),
          );
        }
      }

      // 2C. Graceful mainstream cold-start fallback if both library & AI are empty
      if (explorePool.length === 0 && coldStart) {
        const defaults = [
          '周杰伦',
          '陈奕迅',
          '林俊杰',
          '五月天',
          '陶喆',
          '孙燕姿',
          'Coldplay',
          'Ed Sheeran',
          'YOASOBI',
          'Taylor Swift',
        ];
        for (const name of defaults) {
          pushExploreCandidate(name, 'AI_EXPLORE', name, '口碑精选热门歌手（冷启动推荐）', 1.0);
        }
      }

      const sampledExplore = weightedSampleWithoutReplacement(
        explorePool.map((e) => ({ item: e, weight: e.weight })),
        Math.min(explorePool.length, remainingForExplore + 6),
        rng,
      );

      for (const exp of sampledExplore) {
        if (selected.length >= targetTotal) break;
        // Cap AI-explored artists to at most 1 track per day for higher variety & safety
        const perArtistCap = exp.sourceKind === 'AI_EXPLORE' ? 1 : 2;
        const maxPick = Math.min(cfg.maxPerArtist, targetTotal - selected.length, perArtistCap);
        await trySelectFromArtist({
          artistName: exp.artist,
          sourceKind: exp.sourceKind,
          seedArtist: exp.seedArtist,
          maxPick,
          reasonBuilder: (rank) => `${exp.reasonText} · 热门曲 #${rank}`,
        });
      }
    }

    // Interleave tracks so the same artist doesn't appear back-to-back
    const interleaved = this.interleaveByArtist(selected);

    // 3. Persist run & track archive in SQLite BEFORE pushing to external targets
    const now = Date.now();
    const runId = `daily_${crypto.randomBytes(8).toString('hex')}`;
    const familiarCount = interleaved.filter((x) => x.sourceKind === 'FAVORITE_ARTIST').length;
    const exploreCount = interleaved.length - familiarCount;

    const insertedTracks: DailyDiscoveryTrackDto[] = interleaved.map((entry, idx) => ({
      id: `dtrk_${crypto.randomBytes(8).toString('hex')}`,
      runId,
      runDate,
      position: idx + 1,
      title: entry.track.title,
      artists: entry.track.artists,
      album: entry.track.album ?? null,
      durationMs: entry.track.durationMs ?? null,
      isrc: entry.track.isrc ?? null,
      coverUrl: entry.track.coverUrl ?? null,
      previewUrl: entry.track.previewUrl ?? null,
      sourceKind: entry.sourceKind,
      seedArtist: entry.seedArtist,
      reason: entry.reason,
      platformLinks: entry.track.platformLinks,
      savedToPlaylists: [],
      createdAt: now,
    }));

    const finalVinylTitle =
      aiVinylTitle ??
      this.buildDynamicVinylTitle({
        runDate,
        themeId: weeklyTheme?.id ?? null,
        themeLabel,
        tracks: insertedTracks,
        familiarCount,
        exploreCount,
      });

    this.ctx.db
      .insert(dailyDiscoveryRuns)
      .values({
        id: runId,
        userId: getCurrentUserId(),
        runDate,
        status: insertedTracks.length > 0 ? 'SUCCESS' : 'FAILED',
        trackCount: insertedTracks.length,
        familiarArtistCount: familiarCount,
        exploreArtistCount: exploreCount,
        aiUsed,
        themeLabel,
        vinylTitle: finalVinylTitle,
        pushedTargetsJson: '[]',
        summary:
          insertedTracks.length > 0
            ? `生成 ${insertedTracks.length} 首（喜爱歌手补漏 ${familiarCount} 首 · 探索发现 ${exploreCount} 首）`
            : '未挖掘到符合条件的候选曲目（请检查歌手黑名单或降低冷却天数）',
        createdAt: now,
      })
      .run();

    this.ctx.sqlite.transaction(() => {
      for (const tr of insertedTracks) {
        this.ctx.db
          .insert(dailyDiscoveryTracks)
          .values({
            id: tr.id,
            runId: tr.runId,
            runDate: tr.runDate,
            position: tr.position,
            title: tr.title,
            artistsJson: JSON.stringify(tr.artists),
            album: tr.album ?? null,
            durationMs: tr.durationMs ?? null,
            isrc: tr.isrc ?? null,
            coverUrl: tr.coverUrl ?? null,
            previewUrl: tr.previewUrl ?? null,
            sourceKind: tr.sourceKind,
            seedArtist: tr.seedArtist,
            reason: tr.reason,
            platformLinksJson: JSON.stringify(tr.platformLinks),
            savedToPlaylistsJson: '[]',
            createdAt: tr.createdAt,
          })
          .run();
      }
    })();

    // 4. Push today's playlist to each configured target app (QQ Music, Spotify, etc.)
    const pushedTargets: DailyDiscoveryPushResultDto[] = [];
    if (pushToTargets && insertedTracks.length > 0 && cfg.targets.length > 0) {
      for (const target of cfg.targets) {
        const pushRes = await this.pushTracksToTarget({
          target,
          tracks: insertedTracks,
          runDate,
          preferStudioOnly: cfg.preferStudioOnly,
        });
        pushedTargets.push(pushRes);
      }

      // Persist enriched platformLinks (e.g. Spotify trackIds resolved during push!)
      for (const tr of insertedTracks) {
        this.ctx.db
          .update(dailyDiscoveryTracks)
          .set({ platformLinksJson: JSON.stringify(tr.platformLinks) })
          .where(eq(dailyDiscoveryTracks.id, tr.id))
          .run();
      }
    }

    const anyPushFailed = pushedTargets.some((p) => p.status === 'FAILED');
    const anyPushSuccess = pushedTargets.some((p) => p.status !== 'FAILED');
    const finalStatus: 'SUCCESS' | 'PARTIAL' | 'FAILED' =
      insertedTracks.length === 0
        ? 'FAILED'
        : anyPushFailed
          ? anyPushSuccess
            ? 'PARTIAL'
            : 'PARTIAL'
          : 'SUCCESS';

    const pushSummaryPart =
      pushedTargets.length > 0
        ? `；已推送 ${pushedTargets.map((p) => `${p.playlistName}(+${p.addedCount})`).join(' / ')}`
        : '';
    const finalSummary =
      insertedTracks.length > 0
        ? `生成 ${insertedTracks.length} 首（喜爱歌手补漏 ${familiarCount} 首 · 探索发现 ${exploreCount} 首）${pushSummaryPart}`
        : '未挖掘到符合条件的候选曲目（请检查歌手黑名单或降低冷却天数）';

    this.ctx.db
      .update(dailyDiscoveryRuns)
      .set({
        status: finalStatus,
        pushedTargetsJson: JSON.stringify(pushedTargets),
        summary: finalSummary,
      })
      .where(eq(dailyDiscoveryRuns.id, runId))
      .run();

    this.ctx.db
      .update(dailyDiscoveryConfigs)
      .set({
        lastRunDate: runDate,
        lastRunAt: Date.now(),
        updatedAt: Date.now(),
      })
      .where(eq(dailyDiscoveryConfigs.id, getCurrentUserId()))
      .run();

    return {
      id: runId,
      runDate,
      status: finalStatus,
      trackCount: insertedTracks.length,
      familiarArtistCount: familiarCount,
      exploreArtistCount: exploreCount,
      aiUsed,
      themeLabel,
      vinylTitle: finalVinylTitle,
      pushedTargets,
      summary: finalSummary,
      createdAt: now,
      tracks: insertedTracks,
    };
  }

  private interleaveByArtist<T extends { track: DiscoveredArtistTrack }>(items: T[]): T[] {
    const remaining = [...items];
    const result: T[] = [];
    let lastArtist = '';

    while (remaining.length > 0) {
      let idx = remaining.findIndex(
        (x) => normalizeArtistKey(x.track.artists[0] ?? '') !== lastArtist,
      );
      if (idx === -1) idx = 0;
      const [picked] = remaining.splice(idx, 1);
      if (picked) {
        result.push(picked);
        lastArtist = normalizeArtistKey(picked.track.artists[0] ?? '');
      }
    }
    return result;
  }

  private async resolveTrackOnAccount(params: {
    track: DailyDiscoveryTrackDto;
    account: AccountContext<PlatformCredentials>;
    preferStudioOnly: boolean;
  }): Promise<DailyDiscoveryTrackLinkDto | null> {
    const { track, account, preferStudioOnly } = params;
    const existingLink = track.platformLinks[account.platform];
    if (existingLink?.trackId) {
      return existingLink;
    }

    const adapter = this.adapters.get(account.platform);
    const sourceTrack: CanonicalTrack = {
      platform: track.platformLinks.qqmusic ? 'qqmusic' : 'deezer',
      trackId:
        track.platformLinks.qqmusic?.trackId ||
        track.platformLinks.deezer?.trackId ||
        track.id,
      title: track.title,
      artists: track.artists,
      ...(track.album ? { album: track.album } : {}),
      ...(track.durationMs ? { durationMs: track.durationMs } : {}),
      ...(track.isrc ? { isrc: track.isrc } : {}),
    };

    const outcome = await matchTrackAcrossPlatforms({
      sourceTrack,
      targetAdapter: adapter,
      targetAccount: account,
      policy: preferStudioOnly ? 'PREFER_STUDIO' : 'KEEP_ORIGINAL',
      aiSettings: {
        mode: 'disabled',
        baseUrl: '',
        model: '',
      },
      blockedArtists: new Set(this.syncService.getBlockedCoverArtists().map(normalizeArtistKey)),
      prematchEnricher:
        account.platform === 'spotify' ? prematchFreeMetadata : undefined,
      quotaSaverMode: account.platform === 'spotify',
    });

    const chosen =
      outcome.selectedCandidate ??
      (outcome.candidates[0] && outcome.candidates[0].score >= 0.78
        ? outcome.candidates[0]
        : null);
    if (!chosen) return null;

    const link: DailyDiscoveryTrackLinkDto = {
      trackId: chosen.track.trackId,
      ...(chosen.track.externalUrl ? { url: chosen.track.externalUrl } : {}),
    };
    track.platformLinks[account.platform] = link;
    return link;
  }

  private async pushTracksToTarget(params: {
    target: DailyDiscoveryTargetDto;
    tracks: DailyDiscoveryTrackDto[];
    runDate: string;
    preferStudioOnly: boolean;
  }): Promise<DailyDiscoveryPushResultDto> {
    const { target, tracks, runDate, preferStudioOnly } = params;
    try {
      const account = this.syncService.loadAccountContext(target.accountId);
      const adapter = this.adapters.get(account.platform);

      const resolvedIds: string[] = [];
      let notFoundCount = 0;

      for (const tr of tracks) {
        try {
          const link = await this.resolveTrackOnAccount({
            track: tr,
            account,
            preferStudioOnly,
          });
          if (link?.trackId) {
            resolvedIds.push(link.trackId);
          } else {
            notFoundCount += 1;
          }
        } catch {
          notFoundCount += 1;
        }
      }

      const uniqueIds = [...new Set(resolvedIds)];
      if (uniqueIds.length === 0) {
        return {
          accountId: target.accountId,
          platform: account.platform,
          playlistId: target.playlistId,
          playlistName: target.playlistName,
          mode: target.mode,
          addedCount: 0,
          removedCount: 0,
          notFoundCount,
          status: 'FAILED',
          error: '目标平台未能匹配到任何候选曲目',
        };
      }

      let activePlaylistId = target.playlistId;
      let activePlaylistName = target.playlistName;
      let removedCount = 0;

      if (target.mode === 'daily_new' && adapter.createPlaylist) {
        const created = await adapter.createPlaylist(account, {
          name: `${target.playlistName || 'Tunesync 每日发现'} · ${runDate}`,
          description: `Generated by Tunesync Daily Discovery (${runDate})`,
          initialTrackIds: uniqueIds,
        });
        return {
          accountId: target.accountId,
          platform: account.platform,
          playlistId: created.id,
          playlistName: created.name,
          mode: 'daily_new',
          addedCount: uniqueIds.length,
          removedCount: 0,
          notFoundCount,
          status: notFoundCount > 0 ? 'PARTIAL' : 'SUCCESS',
        };
      }

      if (isProtectedSystemFavoritePlaylist(activePlaylistId, activePlaylistName)) {
        return {
          accountId: target.accountId,
          platform: account.platform,
          playlistId: activePlaylistId,
          playlistName: activePlaylistName,
          mode: target.mode,
          addedCount: 0,
          removedCount: 0,
          notFoundCount,
          status: 'FAILED',
          error: `系统收藏夹「${activePlaylistName}」不支持设为每日发现目标，请改用专属日推歌单`,
        };
      }

      if (target.mode === 'replace' && typeof adapter.removeTracks === 'function') {
        const existing = await adapter.getPlaylistTracks(account, activePlaylistId);
        // Safety fuse: NEVER wipe any non-managed playlist that contains existing tracks!
        if (existing.length > 0 && target.managedByTunesync) {
          const toRemove = [...new Set(existing.map((t) => t.trackId))];
          await adapter.removeTracks(account, activePlaylistId, toRemove);
          removedCount = toRemove.length;
        } else if (existing.length > 0 && !target.managedByTunesync) {
          return {
            accountId: target.accountId,
            platform: account.platform,
            playlistId: activePlaylistId,
            playlistName: activePlaylistName,
            mode: target.mode,
            addedCount: 0,
            removedCount: 0,
            notFoundCount,
            status: 'FAILED',
            error: `目标歌单「${activePlaylistName}」已有 ${existing.length} 首歌且非托管歌单，请新建或绑定空歌单`,
          };
        }
      }

      await adapter.addTracks(account, activePlaylistId, uniqueIds);

      return {
        accountId: target.accountId,
        platform: account.platform,
        playlistId: activePlaylistId,
        playlistName: activePlaylistName,
        mode: target.mode,
        addedCount: uniqueIds.length,
        removedCount,
        notFoundCount,
        status: notFoundCount > 0 ? 'PARTIAL' : 'SUCCESS',
      };
    } catch (err) {
      return {
        accountId: target.accountId,
        platform: target.platform,
        playlistId: target.playlistId,
        playlistName: target.playlistName,
        mode: target.mode,
        addedCount: 0,
        removedCount: 0,
        notFoundCount: tracks.length,
        status: 'FAILED',
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  /**
   * 1-click helper to create a dedicated managed Daily Discovery playlist on an account (e.g. QQ Music / Spotify).
   */
  async createManagedTargetPlaylist(params: {
    accountId: string;
    name?: string;
    mode?: DailyDiscoveryTargetMode;
  }): Promise<{ target: DailyDiscoveryTargetDto; config: DailyDiscoveryConfigDto }> {
    const account = this.syncService.loadAccountContext(params.accountId);
    const adapter = this.adapters.get(account.platform);
    if (!adapter.createPlaylist) {
      throw new DailyDiscoveryError(`平台 ${account.platform} 暂不支持自动新建歌单`, 400);
    }

    const playlistName = params.name?.trim() || 'Tunesync 每日发现';
    const created = await adapter.createPlaylist(account, {
      name: playlistName,
      description: '由 Tunesync 每日发现自动维护的个性化热门漏网曲歌单',
      isPublic: false,
    });

    const defaultMode: DailyDiscoveryTargetMode =
      params.mode ??
      (typeof adapter.removeTracks === 'function' ? 'replace' : 'daily_new');

    const newTarget: DailyDiscoveryTargetDto = {
      accountId: account.id,
      platform: account.platform,
      accountName: account.displayName,
      playlistId: created.id,
      playlistName: created.name || playlistName,
      mode: defaultMode,
      managedByTunesync: true,
    };

    const cfg = this.getConfig();
    const updated = this.updateConfig({
      targets: [...cfg.targets, newTarget],
    });
    return { target: newTarget, config: updated };
  }

  /**
   * Safely binds an existing user-created playlist ONLY after verifying on the platform
   * that it is NOT a system Favorites/Liked list and currently contains 0 tracks.
   */
  async bindEmptyTargetPlaylist(params: {
    accountId: string;
    playlistId: string;
    playlistName?: string;
    mode?: DailyDiscoveryTargetMode;
  }): Promise<{ target: DailyDiscoveryTargetDto; config: DailyDiscoveryConfigDto }> {
    const account = this.syncService.loadAccountContext(params.accountId);
    const adapter = this.adapters.get(account.platform);
    const playlistId = params.playlistId.trim();
    const playlistName = params.playlistName?.trim() || playlistId;

    if (!playlistId) {
      throw new DailyDiscoveryError('请选择要绑定的空歌单', 400);
    }
    if (isProtectedSystemFavoritePlaylist(playlistId, playlistName)) {
      throw new DailyDiscoveryError(
        `系统收藏夹「${playlistName}」不支持设为每日发现目标，请新建专属日推歌单或选择普通空歌单`,
        400,
      );
    }

    const existingTracks = await adapter.getPlaylistTracks(account, playlistId);
    if (existingTracks.length > 0) {
      throw new DailyDiscoveryError(
        `歌单「${playlistName}」已有 ${existingTracks.length} 首歌，每日发现仅支持绑定空歌单`,
        400,
      );
    }

    const resolvedMode: DailyDiscoveryTargetMode =
      params.mode === 'append' ? 'append' : 'replace';

    const newTarget: DailyDiscoveryTargetDto = {
      accountId: account.id,
      platform: account.platform,
      accountName: account.displayName,
      playlistId,
      playlistName,
      mode: resolvedMode,
      managedByTunesync: true,
    };

    const cfg = this.getConfig();
    const updated = this.updateConfig({
      targets: [...cfg.targets, newTarget],
    });
    return { target: newTarget, config: updated };
  }

  // ---------------------------------------------------------------------------
  // History Archive & One-Click Save to Permanent Playlist
  // ---------------------------------------------------------------------------

  private mapTrackRow(row: typeof dailyDiscoveryTracks.$inferSelect): DailyDiscoveryTrackDto {
    return {
      id: row.id,
      runId: row.runId,
      runDate: row.runDate,
      position: row.position,
      title: row.title,
      artists: safeParseJson<string[]>(row.artistsJson, []),
      album: row.album ?? null,
      durationMs: row.durationMs ?? null,
      isrc: row.isrc ?? null,
      coverUrl: row.coverUrl ?? null,
      previewUrl: row.previewUrl ?? null,
      sourceKind: row.sourceKind as DailyDiscoverySourceKind,
      seedArtist: row.seedArtist,
      reason: row.reason,
      platformLinks: safeParseJson<Partial<Record<Platform, DailyDiscoveryTrackLinkDto>>>(
        row.platformLinksJson,
        {},
      ),
      savedToPlaylists: safeParseJson<DailyDiscoverySavedRecordDto[]>(
        row.savedToPlaylistsJson,
        [],
      ),
      createdAt: row.createdAt,
    };
  }

  private mapRunRow(
    row: typeof dailyDiscoveryRuns.$inferSelect,
    tracks?: DailyDiscoveryTrackDto[],
  ): DailyDiscoveryRunDto {
    return {
      id: row.id,
      runDate: row.runDate,
      status: row.status as 'SUCCESS' | 'PARTIAL' | 'FAILED',
      trackCount: row.trackCount,
      familiarArtistCount: row.familiarArtistCount,
      exploreArtistCount: row.exploreArtistCount,
      aiUsed: Boolean(row.aiUsed),
      themeLabel: row.themeLabel ?? null,
      vinylTitle: row.vinylTitle ?? null,
      pushedTargets: safeParseJson<DailyDiscoveryPushResultDto[]>(row.pushedTargetsJson, []),
      summary: row.summary,
      createdAt: row.createdAt,
      ...(tracks ? { tracks } : {}),
    };
  }

  private buildDiscoveryTargetExclusionSet(): Set<string> {
    const cfg = this.getConfig();
    const excluded = new Set<string>();
    for (const t of cfg.targets) {
      excluded.add(`${t.accountId}:${t.playlistId}`);
    }
    return excluded;
  }

  private reconcileTracksWithLibrary(
    tracks: DailyDiscoveryTrackDto[],
    precomputedLib?: ReturnType<typeof buildLibraryIndex>,
    skipPlaylistKeys?: Set<string>,
  ): { newlySavedCount: number; updatedTrackIds: string[] } {
    if (tracks.length === 0) {
      return { newlySavedCount: 0, updatedTrackIds: [] };
    }
    const lib = precomputedLib ?? buildLibraryIndex(this.ctx);
    if (lib.entries.length === 0) {
      return { newlySavedCount: 0, updatedTrackIds: [] };
    }

    const userId = getCurrentUserId();
    const excludedTargets = this.buildDiscoveryTargetExclusionSet();
    const userRules = this.ctx.db
      .select()
      .from(syncRules)
      .where(eq(syncRules.userId, userId))
      .all();
    const userAccounts = this.ctx.db
      .select()
      .from(platformAccounts)
      .where(eq(platformAccounts.userId, userId))
      .all();
    const accMap = new Map(userAccounts.map((a) => [a.id, a]));
    const ruleMap = new Map(userRules.map((r) => [r.id, r]));

    interface LibPlaylistRef {
      accountId: string;
      platform: Platform;
      playlistId: string;
      playlistName: string;
    }

    const resolveEntryRef = (entry: (typeof lib.entries)[number]): LibPlaylistRef | null => {
      for (const ruleId of entry.ruleIds) {
        const rule = ruleMap.get(ruleId);
        if (!rule) continue;
        const srcKey = `${rule.sourceAccountId}:${rule.sourcePlaylistId}`;
        if (!excludedTargets.has(srcKey)) {
          const srcAcc = accMap.get(rule.sourceAccountId);
          return {
            accountId: rule.sourceAccountId,
            platform: (srcAcc?.platform ?? entry.dto.platform) as Platform,
            playlistId: rule.sourcePlaylistId,
            playlistName: rule.sourcePlaylistName?.trim() || rule.name,
          };
        }
        const dstKey = `${rule.targetAccountId}:${rule.targetPlaylistId}`;
        if (!excludedTargets.has(dstKey)) {
          const dstAcc = accMap.get(rule.targetAccountId);
          return {
            accountId: rule.targetAccountId,
            platform: (dstAcc?.platform ?? entry.dto.platform) as Platform,
            playlistId: rule.targetPlaylistId,
            playlistName: rule.targetPlaylistName?.trim() || rule.name,
          };
        }
      }
      const fallbackRule = entry.dto.rules[0];
      const fallbackAcc = userAccounts.find((a) => a.platform === entry.dto.platform);
      if (fallbackRule || fallbackAcc) {
        return {
          accountId: fallbackAcc?.id ?? `library:${entry.dto.platform}`,
          platform: entry.dto.platform,
          playlistId: fallbackRule?.id ?? 'library',
          playlistName: fallbackRule?.playlistName?.trim() || fallbackRule?.name || '我的曲库',
        };
      }
      return null;
    };

    const byPlatformKey = new Map<string, LibPlaylistRef>();
    const byIsrc = new Map<string, LibPlaylistRef>();
    const byTitleArtist = new Map<string, LibPlaylistRef>();

    for (const entry of lib.entries) {
      const ref = resolveEntryRef(entry);
      if (!ref) continue;
      for (const mk of entry.memberKeys) {
        if (!byPlatformKey.has(mk)) byPlatformKey.set(mk, ref);
      }
      if (entry.dto.isrc) {
        const isrcKey = entry.dto.isrc.trim().toUpperCase();
        if (isrcKey && !byIsrc.has(isrcKey)) byIsrc.set(isrcKey, ref);
      }
      const normTitle = normalizeDiscoveryToken(entry.dto.title);
      if (normTitle) {
        for (const artist of entry.dto.artists) {
          const aKey = normalizeArtistKey(artist);
          if (!aKey) continue;
          const taKey = `${normTitle}::${aKey}`;
          if (!byTitleArtist.has(taKey)) byTitleArtist.set(taKey, ref);
        }
      }
    }

    const now = Date.now();
    let newlySavedCount = 0;
    const updatedTrackIds: string[] = [];

    this.ctx.sqlite.transaction(() => {
      for (const tr of tracks) {
        let matchedRef: LibPlaylistRef | undefined;

        // 1. Exact platform:trackId match
        for (const [plat, link] of Object.entries(tr.platformLinks)) {
          if (!link?.trackId) continue;
          const found = byPlatformKey.get(`${plat}:${link.trackId}`);
          if (found) {
            matchedRef = found;
            break;
          }
        }
        // 2. Exact ISRC match
        if (!matchedRef && tr.isrc) {
          matchedRef = byIsrc.get(tr.isrc.trim().toUpperCase());
        }
        // 3. Normalized title + artist match
        if (!matchedRef) {
          const normTitle = normalizeDiscoveryToken(tr.title);
          if (normTitle) {
            for (const artist of tr.artists) {
              const aKey = normalizeArtistKey(artist);
              if (!aKey) continue;
              const found = byTitleArtist.get(`${normTitle}::${aKey}`);
              if (found) {
                matchedRef = found;
                break;
              }
            }
          }
        }

        if (!matchedRef) continue;
        if (skipPlaylistKeys?.has(`${matchedRef.accountId}:${matchedRef.playlistId}`)) continue;
        const alreadyRecorded = tr.savedToPlaylists.some(
          (s) =>
            (s.accountId === matchedRef!.accountId && s.playlistId === matchedRef!.playlistId) ||
            (s.platform === matchedRef!.platform &&
              s.playlistName.trim().toLowerCase() === matchedRef!.playlistName.trim().toLowerCase()),
        );
        if (alreadyRecorded) continue;

        const nextSaved: DailyDiscoverySavedRecordDto[] = [
          ...tr.savedToPlaylists,
          {
            accountId: matchedRef.accountId,
            platform: matchedRef.platform,
            playlistId: matchedRef.playlistId,
            playlistName: matchedRef.playlistName,
            savedAt: now,
            source: 'app_sync',
          },
        ];
        tr.savedToPlaylists = nextSaved;
        this.ctx.db
          .update(dailyDiscoveryTracks)
          .set({ savedToPlaylistsJson: JSON.stringify(nextSaved) })
          .where(eq(dailyDiscoveryTracks.id, tr.id))
          .run();
        newlySavedCount++;
        updatedTrackIds.push(tr.id);
      }
    })();

    return { newlySavedCount, updatedTrackIds };
  }

  async syncSavedStatusFromApps(params?: {
    runId?: string;
  }): Promise<DailyDiscoverySyncSavedStatusResultDto> {
    const userId = getCurrentUserId();
    const targetRuns = params?.runId
      ? this.ctx.db
          .select()
          .from(dailyDiscoveryRuns)
          .where(and(eq(dailyDiscoveryRuns.id, params.runId), eq(dailyDiscoveryRuns.userId, userId)))
          .all()
      : this.ctx.db
          .select()
          .from(dailyDiscoveryRuns)
          .where(eq(dailyDiscoveryRuns.userId, userId))
          .orderBy(desc(dailyDiscoveryRuns.runDate), desc(dailyDiscoveryRuns.createdAt))
          .limit(7)
          .all();

    if (targetRuns.length === 0) {
      return {
        checkedRuns: 0,
        checkedTracks: 0,
        checkedPlaylists: 0,
        newlySavedCount: 0,
        removedCount: 0,
        totalSavedCount: 0,
        run: null,
      };
    }

    const runIds = targetRuns.map((r) => r.id);
    const trackRows = this.ctx.db
      .select()
      .from(dailyDiscoveryTracks)
      .where(inArray(dailyDiscoveryTracks.runId, runIds))
      .all()
      .sort((a, b) => a.position - b.position);
    const tracks = trackRows.map((r) => this.mapTrackRow(r));

    let newlySavedCount = 0;
    let removedCount = 0;

    // Step 1: Gather live user playlists from music apps (excluding Daily Discovery target playlists)
    const excludedTargets = this.buildDiscoveryTargetExclusionSet();
    const cfg = this.getConfig();
    const userRules = this.ctx.db
      .select()
      .from(syncRules)
      .where(eq(syncRules.userId, userId))
      .all();
    const userAccounts = this.ctx.db
      .select()
      .from(platformAccounts)
      .where(eq(platformAccounts.userId, userId))
      .all();
    const activeAccountsById = new Map(
      userAccounts.filter((a) => a.healthStatus === 'ACTIVE').map((a) => [a.id, a]),
    );

    const playlistsToCheck = new Map<
      string,
      { accountId: string; platform: Platform; playlistId: string; playlistName: string }
    >();

    const addCandidatePlaylist = (
      accountId: string,
      playlistId: string,
      playlistName?: string | null,
    ) => {
      if (playlistsToCheck.size >= 12) return;
      const key = `${accountId}:${playlistId}`;
      if (excludedTargets.has(key) || playlistsToCheck.has(key)) return;
      const acc = activeAccountsById.get(accountId);
      if (!acc) return;
      playlistsToCheck.set(key, {
        accountId,
        platform: acc.platform as Platform,
        playlistId,
        playlistName: playlistName?.trim() || playlistId,
      });
    };

    for (const rule of userRules) {
      addCandidatePlaylist(rule.sourceAccountId, rule.sourcePlaylistId, rule.sourcePlaylistName || rule.name);
      addCandidatePlaylist(rule.targetAccountId, rule.targetPlaylistId, rule.targetPlaylistName || rule.name);
    }

    // Also inspect favorite/liked playlists on accounts configured as Daily Discovery targets
    const targetAccountIds = new Set(cfg.targets.map((t) => t.accountId));
    for (const accountId of targetAccountIds) {
      if (playlistsToCheck.size >= 12) break;
      const accRow = activeAccountsById.get(accountId);
      if (!accRow) continue;
      try {
        const accountCtx = this.syncService.loadAccountContext(accountId);
        const adapter = this.adapters.get(accountCtx.platform);
        const playlists = await adapter.listUserPlaylists(accountCtx);
        const favPlaylists = playlists.filter((p) => {
          if (excludedTargets.has(`${accountId}:${p.id}`)) return false;
          const lowerId = p.id.toLowerCase();
          return (
            PROTECTED_FAVORITE_IDS.has(lowerId) ||
            /我喜欢|喜欢的音乐|favorite\s*tracks|liked\s*songs|loved\s*tracks/i.test(p.name)
          );
        });
        for (const fp of favPlaylists.slice(0, 2)) {
          addCandidatePlaylist(accountId, fp.id, fp.name);
        }
      } catch {
        // Ignore transient playlist listing errors on a single platform
      }
    }

    // Step 3: Fetch live tracks from each candidate playlist and reconcile saved status
    interface LivePlaylistIndex {
      accountId: string;
      platform: Platform;
      playlistId: string;
      playlistName: string;
      trackIds: Set<string>;
      isrcs: Set<string>;
      titleArtistKeys: Set<string>;
    }

    const fetchedPlaylists: LivePlaylistIndex[] = [];
    for (const candidate of playlistsToCheck.values()) {
      try {
        const accountCtx = this.syncService.loadAccountContext(candidate.accountId);
        const adapter = this.adapters.get(accountCtx.platform);
        const liveTracks = await adapter.getPlaylistTracks(accountCtx, candidate.playlistId);
        const trackIds = new Set<string>();
        const isrcs = new Set<string>();
        const titleArtistKeys = new Set<string>();
        for (const lt of liveTracks) {
          if (lt.trackId) trackIds.add(String(lt.trackId));
          if (lt.isrc) isrcs.add(lt.isrc.trim().toUpperCase());
          const normTitle = normalizeDiscoveryToken(lt.title);
          if (normTitle) {
            for (const artist of lt.artists) {
              const aKey = normalizeArtistKey(artist);
              if (aKey) titleArtistKeys.add(`${normTitle}::${aKey}`);
            }
          }
        }
        fetchedPlaylists.push({
          ...candidate,
          trackIds,
          isrcs,
          titleArtistKeys,
        });
      } catch {
        // Skip unreachable playlist without clearing any existing saved flags
      }
    }

    const now = Date.now();
    this.ctx.sqlite.transaction(() => {
      for (const tr of tracks) {
        let modified = false;
        let nextSaved = [...tr.savedToPlaylists];

        for (const pl of fetchedPlaylists) {
          const platformLink = tr.platformLinks[pl.platform];
          let matched = Boolean(platformLink?.trackId && pl.trackIds.has(String(platformLink.trackId)));
          if (!matched && tr.isrc && pl.isrcs.has(tr.isrc.trim().toUpperCase())) {
            matched = true;
          }
          if (!matched) {
            const normTitle = normalizeDiscoveryToken(tr.title);
            if (normTitle) {
              for (const artist of tr.artists) {
                const aKey = normalizeArtistKey(artist);
                if (aKey && pl.titleArtistKeys.has(`${normTitle}::${aKey}`)) {
                  matched = true;
                  break;
                }
              }
            }
          }

          const existingIdx = nextSaved.findIndex(
            (s) => s.accountId === pl.accountId && s.playlistId === pl.playlistId,
          );
          if (matched) {
            if (existingIdx === -1) {
              nextSaved.push({
                accountId: pl.accountId,
                platform: pl.platform,
                playlistId: pl.playlistId,
                playlistName: pl.playlistName,
                savedAt: now,
                source: 'app_sync',
              });
              newlySavedCount++;
              modified = true;
            }
          } else if (existingIdx !== -1 && nextSaved[existingIdx]!.source === 'app_sync') {
            nextSaved = nextSaved.filter((_, idx) => idx !== existingIdx);
            removedCount++;
            modified = true;
          }
        }

        if (modified) {
          tr.savedToPlaylists = nextSaved;
          this.ctx.db
            .update(dailyDiscoveryTracks)
            .set({ savedToPlaylistsJson: JSON.stringify(nextSaved) })
            .where(eq(dailyDiscoveryTracks.id, tr.id))
            .run();
        }
      }
    })();

    // Reconcile remaining playlists (not fetched live above) from local library cache
    const fetchedKeys = new Set(fetchedPlaylists.map((p) => `${p.accountId}:${p.playlistId}`));
    const libRes = this.reconcileTracksWithLibrary(tracks, undefined, fetchedKeys);
    newlySavedCount += libRes.newlySavedCount;

    const totalSavedCount = tracks.filter((t) => t.savedToPlaylists.length > 0).length;
    const updatedRun =
      params?.runId && targetRuns[0]
        ? this.mapRunRow(
            targetRuns[0],
            tracks.filter((t) => t.runId === targetRuns[0]!.id),
          )
        : null;

    return {
      checkedRuns: targetRuns.length,
      checkedTracks: tracks.length,
      checkedPlaylists: fetchedPlaylists.length,
      newlySavedCount,
      removedCount,
      totalSavedCount,
      ...(params?.runId ? { run: updatedRun } : {}),
    };
  }

  getRunById(runId: string): DailyDiscoveryRunDto | null {
    const run = this.ctx.db
      .select()
      .from(dailyDiscoveryRuns)
      .where(and(eq(dailyDiscoveryRuns.id, runId), eq(dailyDiscoveryRuns.userId, getCurrentUserId())))
      .get();
    if (!run) return null;
    const rows = this.ctx.db
      .select()
      .from(dailyDiscoveryTracks)
      .where(eq(dailyDiscoveryTracks.runId, runId))
      .all()
      .sort((a, b) => a.position - b.position);
    const tracks = rows.map((r) => this.mapTrackRow(r));
    this.reconcileTracksWithLibrary(tracks);
    return this.mapRunRow(run, tracks);
  }

  getHistory(params?: { search?: string; limit?: number }): DailyDiscoveryHistoryResponseDto {
    const userId = getCurrentUserId();
    const limit = Math.max(1, Math.min(90, params?.limit ?? 30));

    const totalRow = this.ctx.sqlite
      .prepare('SELECT COUNT(*) AS cnt FROM daily_discovery_runs WHERE user_id = ?')
      .get(userId) as { cnt: number } | undefined;
    const totalRuns = totalRow?.cnt ?? 0;

    const pagedRuns = this.ctx.db
      .select()
      .from(dailyDiscoveryRuns)
      .where(eq(dailyDiscoveryRuns.userId, userId))
      .orderBy(desc(dailyDiscoveryRuns.runDate), desc(dailyDiscoveryRuns.createdAt))
      .limit(limit)
      .all();

    const runs = pagedRuns.map((r, idx) => {
      if (idx === 0) {
        const tRows = this.ctx.db
          .select()
          .from(dailyDiscoveryTracks)
          .where(eq(dailyDiscoveryTracks.runId, r.id))
          .all()
          .sort((a, b) => a.position - b.position);
        const tracks = tRows.map((tr) => this.mapTrackRow(tr));
        this.reconcileTracksWithLibrary(tracks);
        return this.mapRunRow(r, tracks);
      }
      return this.mapRunRow(r);
    });

    const query = params?.search?.trim().toLowerCase();
    let matchedTracks: DailyDiscoveryTrackDto[] | undefined;
    if (query) {
      const simplifiedQ = toSimplifiedChinese(query).toLowerCase();
      const escapeLike = (s: string) => `%${s.replace(/[\\%_]/g, (ch) => `\\${ch}`)}%`;
      const likeRaw = escapeLike(query);
      const likeSimp = escapeLike(simplifiedQ);

      const likeClauses = [
        "t.title LIKE ? ESCAPE '\\'",
        "t.artists_json LIKE ? ESCAPE '\\'",
        "COALESCE(t.album, '') LIKE ? ESCAPE '\\'",
        "t.seed_artist LIKE ? ESCAPE '\\'",
        "t.reason LIKE ? ESCAPE '\\'",
        "t.run_date LIKE ? ESCAPE '\\'",
      ];
      const sqlParams: unknown[] = [userId, likeRaw, likeRaw, likeRaw, likeRaw, likeRaw, likeRaw];
      if (likeSimp !== likeRaw) {
        likeClauses.push(
          "t.title LIKE ? ESCAPE '\\'",
          "t.artists_json LIKE ? ESCAPE '\\'",
          "COALESCE(t.album, '') LIKE ? ESCAPE '\\'",
          "t.seed_artist LIKE ? ESCAPE '\\'",
          "t.reason LIKE ? ESCAPE '\\'",
        );
        sqlParams.push(likeSimp, likeSimp, likeSimp, likeSimp, likeSimp);
      }

      const candidateIdRows = this.ctx.sqlite
        .prepare(
          `SELECT t.id
           FROM daily_discovery_tracks t
           JOIN daily_discovery_runs r ON r.id = t.run_id
           WHERE r.user_id = ?
             AND (${likeClauses.join(' OR ')})
           ORDER BY t.run_date DESC, t.created_at DESC
           LIMIT 200`,
        )
        .all(...sqlParams) as Array<{ id: string }>;

      const candidateIds = candidateIdRows.map((row) => row.id);
      if (candidateIds.length > 0) {
        const fetchedRows = this.ctx.db
          .select()
          .from(dailyDiscoveryTracks)
          .where(inArray(dailyDiscoveryTracks.id, candidateIds))
          .all();
        const rowById = new Map(fetchedRows.map((row) => [row.id, row]));
        matchedTracks = candidateIds
          .map((id) => rowById.get(id))
          .filter((row): row is typeof dailyDiscoveryTracks.$inferSelect => Boolean(row))
          .map((r) => this.mapTrackRow(r))
          .filter((tr) => {
            const hay = toSimplifiedChinese(
              `${tr.title} ${tr.artists.join(' ')} ${tr.album ?? ''} ${tr.seedArtist} ${tr.reason} ${tr.runDate}`,
            ).toLowerCase();
            return hay.includes(simplifiedQ);
          })
          .slice(0, 100);
        if (matchedTracks.length > 0) {
          this.reconcileTracksWithLibrary(matchedTracks);
        }
      } else {
        matchedTracks = [];
      }
    }

    return {
      runs,
      ...(matchedTracks ? { matchedTracks } : {}),
      totalRuns,
    };
  }

  deleteRun(runId: string): boolean {
    const existing = this.ctx.db
      .select({ id: dailyDiscoveryRuns.id })
      .from(dailyDiscoveryRuns)
      .where(and(eq(dailyDiscoveryRuns.id, runId), eq(dailyDiscoveryRuns.userId, getCurrentUserId())))
      .get();
    if (!existing) return false;

    this.ctx.db
      .delete(dailyDiscoveryTracks)
      .where(eq(dailyDiscoveryTracks.runId, runId))
      .run();
    this.ctx.db
      .delete(dailyDiscoveryRuns)
      .where(and(eq(dailyDiscoveryRuns.id, runId), eq(dailyDiscoveryRuns.userId, getCurrentUserId())))
      .run();
    return true;
  }

  async saveTrackToPlaylist(params: {
    trackId: string;
    accountId: string;
    playlistId: string;
    playlistName?: string;
  }): Promise<{
    track: DailyDiscoveryTrackDto;
    matchedPlatformTrackId: string;
  }> {
    const row = this.ctx.db
      .select()
      .from(dailyDiscoveryTracks)
      .where(eq(dailyDiscoveryTracks.id, params.trackId))
      .get();
    if (!row) {
      throw new DailyDiscoveryError('未找到该历史推荐曲目', 404);
    }
    const parentRun = this.ctx.db
      .select({ userId: dailyDiscoveryRuns.userId })
      .from(dailyDiscoveryRuns)
      .where(eq(dailyDiscoveryRuns.id, row.runId))
      .get();
    if (!parentRun || parentRun.userId !== getCurrentUserId()) {
      throw new DailyDiscoveryError('未找到该历史推荐曲目', 404);
    }

    const track = this.mapTrackRow(row);
    const account = this.syncService.loadAccountContext(params.accountId);
    const adapter = this.adapters.get(account.platform);

    const cfg = this.getConfig();
    const link = await this.resolveTrackOnAccount({
      track,
      account,
      preferStudioOnly: cfg.preferStudioOnly,
    });
    if (!link?.trackId) {
      throw new DailyDiscoveryError(
        `在目标平台（${account.displayName}）未找到「${track.title}」的匹配曲目`,
        404,
      );
    }

    await adapter.addTracks(account, params.playlistId, [link.trackId]);

    const savedEntry: DailyDiscoverySavedRecordDto = {
      accountId: account.id,
      platform: account.platform,
      playlistId: params.playlistId,
      playlistName: params.playlistName?.trim() || params.playlistId,
      savedAt: Date.now(),
      source: 'manual',
    };
    const nextSaved = [
      ...track.savedToPlaylists.filter(
        (s) => !(s.accountId === savedEntry.accountId && s.playlistId === savedEntry.playlistId),
      ),
      savedEntry,
    ];
    track.savedToPlaylists = nextSaved;

    this.ctx.db
      .update(dailyDiscoveryTracks)
      .set({
        platformLinksJson: JSON.stringify(track.platformLinks),
        savedToPlaylistsJson: JSON.stringify(nextSaved),
      })
      .where(eq(dailyDiscoveryTracks.id, track.id))
      .run();

    return {
      track,
      matchedPlatformTrackId: link.trackId,
    };
  }
}
