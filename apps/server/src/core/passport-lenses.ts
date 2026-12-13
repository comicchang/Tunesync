import type {
  DashboardDecadeKey,
  DashboardEraBucketDto,
  DashboardPassportLensKind,
  DashboardPassportSpotlightDto,
  DashboardTopArtistDto,
  Platform,
  TrackLanguage,
} from '@tunesync/shared';
import { inferTrackLanguage, type EnrichedLibraryEntry } from './library.js';

export interface PassportArtistAgg {
  displayName: string;
  count: number;
  earliestYear?: number;
  platforms: Set<Platform>;
  coverUrl?: string;
  sampleTrackTitle?: string;
}

export interface PassportAlbumAgg {
  albumName: string;
  artistName: string;
  count: number;
  year?: number;
  coverUrl?: string;
  sampleTrackTitle?: string;
}

export interface PassportSpotlightContext {
  userId: string;
  dateKey: string;
  dayOfYear: number;
  lensOffset: number;
  excludeLens?: string;
  totalDurationMs: number;
  entries: EnrichedLibraryEntry[];
  connectedPlatforms: Platform[];
  allRankedArtists: PassportArtistAgg[];
  topArtists: DashboardTopArtistDto[];
  albumMap: Map<string, PassportAlbumAgg>;
  eras: DashboardEraBucketDto[];
  decadeArtists: Record<DashboardDecadeKey, Map<string, PassportArtistAgg>>;
  oldestTrack: { title: string; artist: string; year: number; coverUrl?: string } | null;
  newestYear: number | null;
  studioRatio: number;
  personaTitleZh: string;
  personaTitleEn: string;
  personaBadgesZh: string[];
  personaBadgesEn: string[];
}

export interface BuiltPassportSpotlight {
  spotlight: DashboardPassportSpotlightDto;
  scoreEntry: (entry: EnrichedLibraryEntry) => number;
  focusArtistKey: string | null;
}

const OST_SHOW_RE =
  /(ost|soundtrack|motion picture|original score|电影|电视剧|网剧|动画|番剧|原声|主题曲|插曲|片尾曲|片头曲|我是歌手|歌手\s*\d|中国好声音|好声音|明日之子|声生不息|乐队的夏天|披荆斩棘|乘风破浪|天赐的声音|我们的歌|唱作人|舞台|live\s*show|unplugged)/i;

const FEAT_RE = /\b(feat\.?|ft\.?|featuring)\b|合唱|对唱/i;

const BAND_GROUP_RE =
  /(s\.h\.e|五月天|mayday|beyond|苏打绿|鱼丁糸|告五人|草东没有派对|草东|落日飞车|新裤子|万能青年旅店|旅行团|痛仰|回春丹|逃跑计划|水木年华|羽泉|凤凰传奇|f\.i\.r|飞儿乐团|twins|动力火车|信乐团|草蜢|达明一派|纵贯线|南拳妈妈|房东的猫|好妹妹|康姆士|橘子海|刺猬|五条人|黑豹|唐朝|零点|花儿|乐队|乐团|组合|coldplay|maroon\s*5|imagine\s*dragons|linkin\s*park|queen|beatles|radiohead|oasis|green\s*day|onerepublic|blackpink|bts|newjeans|twice|exo|bigbang|yoasobi|radwimps|one\s*ok\s*rock|official\s*hige|back\s*number|king\s*gnu|mrs\.\s*green|fall\s*out\s*boy|twenty\s*one\s*pilots|arctic\s*monkeys|daft\s*punk|chainsmokers|westlife|backstreet|maroon|band\b|^the\s+)/i;

const NUMBER_TITLE_RE =
  /(\d+|[一二两三四五六七八九十百千万亿零]|one|two|three|four|five|six|seven|eight|nine|ten|hundred|thousand|million)/i;

const COLOR_TITLE_RE =
  /(红|赤|朱|粉|橙|黄|金|绿|青|蓝|靛|紫|黑|白|银|灰|棕|red|blue|black|white|gold|golden|silver|pink|yellow|green|purple|violet|crimson|grey|gray|orange)/i;

const NIGHT_SLOW_RE =
  /(夜|晚|慢|雨|月|星|眠|静|安|孤|独|回忆|想念|告别|眼泪|温柔|night|midnight|slow|rain|moon|quiet|alone|blue|sad|dream|ballad|sleep|tender)/i;

const ALT_VERSION_RE =
  /(acoustic|unplugged|piano|remix|demo|deluxe|orchestral|stripped|version|不插电|吉他版|钢琴版|弦乐版|清唱|重制|混音|现场版)/i;

function stripParensForTitleMetric(raw: string): string {
  return raw
    .replace(/\s*[\(\[（【][^)\]）】]*[\)\]）】]/g, '')
    .replace(/\s*-\s*(live|remaster|acoustic|remix|feat).*$/i, '')
    .trim();
}

function parseReleaseMonth(releaseDate?: string): number | undefined {
  if (!releaseDate) return undefined;
  const m = /^\d{4}-(\d{2})/.exec(releaseDate.trim());
  if (!m) return undefined;
  const mo = Number(m[1]);
  if (mo < 1 || mo > 12) return undefined;
  return mo;
}

type ReleaseSeasonKey = 'spring' | 'summer' | 'autumn' | 'winter';
function monthToSeason(month: number): ReleaseSeasonKey {
  if (month >= 3 && month <= 5) return 'spring';
  if (month >= 6 && month <= 8) return 'summer';
  if (month >= 9 && month <= 11) return 'autumn';
  return 'winter';
}

const SEASON_META: Record<
  ReleaseSeasonKey,
  { nameZh: string; nameEn: string; monthsZh: string; headlineZh: string; headlineEn: string }
> = {
  spring: {
    nameZh: '春季',
    nameEn: 'Spring',
    monthsZh: '3-5 月',
    headlineZh: '诞生在春天的歌单',
    headlineEn: 'Born in Spring (Mar-May)',
  },
  summer: {
    nameZh: '夏季',
    nameEn: 'Summer',
    monthsZh: '6-8 月',
    headlineZh: '盛夏发行的声音记忆',
    headlineEn: 'Summer Releases (Jun-Aug)',
  },
  autumn: {
    nameZh: '秋季',
    nameEn: 'Autumn',
    monthsZh: '9-11 月',
    headlineZh: '秋日唱片发行特辑',
    headlineEn: 'Autumn Drops (Sep-Nov)',
  },
  winter: {
    nameZh: '冬季',
    nameEn: 'Winter',
    monthsZh: '12-2 月',
    headlineZh: '冬日发行的温暖藏曲',
    headlineEn: 'Winter Releases (Dec-Feb)',
  },
};

interface TitleMoodDef {
  id: string;
  labelZh: string;
  labelEn: string;
  headlineZh: string;
  headlineEn: string;
  regex: RegExp;
}

const TITLE_MOODS: TitleMoodDef[] = [
  {
    id: 'night',
    labelZh: '深夜夜色',
    labelEn: 'Midnight & Night',
    headlineZh: '曲名里的「夜色」图鉴',
    headlineEn: 'Songs of the Night',
    regex: /(夜|晚|黑夜|凌晨|午夜|星空|失眠|晚安|night|midnight|dark|moon|dream|insomnia)/i,
  },
  {
    id: 'nature',
    labelZh: '风海星雨',
    labelEn: 'Wind, Sea & Rain',
    headlineZh: '曲名里的「风与海」',
    headlineEn: 'Wind, Rain & Ocean',
    regex: /(雨|风|海|浪|云|天|星|月|光|山|河|树|花|雪|rain|wind|sea|ocean|sky|star|cloud|snow|sun)/i,
  },
  {
    id: 'love',
    labelZh: '情歌坐标',
    labelEn: 'Love & Heart',
    headlineZh: '曲名里的「爱与心事」',
    headlineEn: 'Love & Heartstrings',
    regex: /(爱|恋|心|情|想你|吻|抱|嫁|玫瑰|告白|love|heart|kiss|miss|baby|romance|forever)/i,
  },
  {
    id: 'seasons',
    labelZh: '四季与时光',
    labelEn: 'Seasons & Time',
    headlineZh: '曲名里的「四季时光」',
    headlineEn: 'Seasons & Passing Time',
    regex: /(春|夏|秋|冬|年|岁|时光|时间|青春|回忆|明天|昨天|今天|summer|winter|spring|autumn|time|yesterday|memory|forever)/i,
  },
  {
    id: 'journey',
    labelZh: '远方与旅途',
    labelEn: 'Roads & Horizons',
    headlineZh: '曲名里的「远方旅途」',
    headlineEn: 'Roads & Far Horizons',
    regex: /(路|街|城|飞|走|逃|远方|世界|火车|机场|旅行|北京|上海|香港|东京|巴黎|road|way|city|fly|run|world|home|paris|tokyo|london)/i,
  },
];

const LANG_META: Record<
  Exclude<TrackLanguage, 'other'>,
  { nameZh: string; nameEn: string; headlineZh: string; headlineEn: string }
> = {
  zh: {
    nameZh: '华语',
    nameEn: 'Mandarin',
    headlineZh: '华语旋律收藏档案',
    headlineEn: 'Mandarin Classics Shelf',
  },
  en: {
    nameZh: '欧美英语',
    nameEn: 'English',
    headlineZh: '欧美声浪收藏特辑',
    headlineEn: 'English Pop & Rock Shelf',
  },
  yue: {
    nameZh: '粤语',
    nameEn: 'Cantonese',
    headlineZh: '粤语金曲私藏馆',
    headlineEn: 'Cantopop Archive',
  },
  ja: {
    nameZh: '日语',
    nameEn: 'Japanese',
    headlineZh: '日语声浪收藏特辑',
    headlineEn: 'J-Pop & Anime Sound Shelf',
  },
  ko: {
    nameZh: '韩语',
    nameEn: 'Korean',
    headlineZh: '韩流节奏收藏特辑',
    headlineEn: 'K-Pop & Korean Shelf',
  },
};

function hashSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function seededRandom(seed: number): () => number {
  let state = seed || 1;
  return () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

function shuffleSeeded<T>(items: T[], rand: () => number): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    const tmp = arr[i]!;
    arr[i] = arr[j]!;
    arr[j] = tmp;
  }
  return arr;
}

function parseReleaseYear(releaseDate?: string): number | undefined {
  if (!releaseDate) return undefined;
  const m = /^(\d{4})/.exec(releaseDate.trim());
  if (!m) return undefined;
  const yr = Number(m[1]);
  if (yr < 1920 || yr > 2035) return undefined;
  return yr;
}

function yearToDecade(year: number): DashboardDecadeKey {
  if (year < 1990) return 'before90s';
  if (year < 2000) return '90s';
  if (year < 2010) return '00s';
  if (year < 2020) return '10s';
  return '20s';
}

function decadeLabelZh(d: DashboardDecadeKey): string {
  switch (d) {
    case 'before90s':
      return '80s 及以前';
    case '90s':
      return '90 年代';
    case '00s':
      return '00 年代';
    case '10s':
      return '10 年代';
    case '20s':
      return '20 年代';
  }
}

function decadeLabelEn(d: DashboardDecadeKey): string {
  switch (d) {
    case 'before90s':
      return 'Pre-90s';
    case '90s':
      return '1990s';
    case '00s':
      return '2000s';
    case '10s':
      return '2010s';
    case '20s':
      return '2020s';
  }
}

function formatDurationClock(ms: number): string {
  const totalSec = Math.max(0, Math.round(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function toArtistDto(a: PassportArtistAgg): DashboardTopArtistDto {
  return {
    name: a.displayName,
    trackCount: a.count,
    ...(a.coverUrl ? { coverUrl: a.coverUrl } : {}),
    ...(a.sampleTrackTitle ? { sampleTrackTitle: a.sampleTrackTitle } : {}),
  };
}

function summarizeTopArtistsFromEntries(
  subset: EnrichedLibraryEntry[],
  limit = 3,
): DashboardTopArtistDto[] {
  const map = new Map<
    string,
    { name: string; count: number; coverUrl?: string; sampleTrackTitle?: string }
  >();
  for (const e of subset) {
    const a = e.dto.artists[0]?.trim();
    if (!a) continue;
    const k = a.toLowerCase();
    const cur = map.get(k);
    if (cur) {
      cur.count += 1;
      if (!cur.coverUrl && e.dto.coverUrl) {
        cur.coverUrl = e.dto.coverUrl;
        cur.sampleTrackTitle = e.dto.title;
      }
    } else {
      map.set(k, {
        name: a,
        count: 1,
        ...(e.dto.coverUrl ? { coverUrl: e.dto.coverUrl } : {}),
        sampleTrackTitle: e.dto.title,
      });
    }
  }
  return [...map.values()]
    .sort((a, b) => b.count - a.count)
    .slice(0, limit)
    .map((x) => ({
      name: x.name,
      trackCount: x.count,
      ...(x.coverUrl ? { coverUrl: x.coverUrl } : {}),
      ...(x.sampleTrackTitle ? { sampleTrackTitle: x.sampleTrackTitle } : {}),
    }));
}

function pickRotatingSlice<T>(items: T[], count: number, seed: number): T[] {
  if (items.length <= count) return items;
  const rand = seededRandom(seed);
  return shuffleSeeded(items, rand).slice(0, count);
}

export function buildDailyPassportSpotlight(
  ctx: PassportSpotlightContext,
): BuiltPassportSpotlight {
  const {
    userId,
    dateKey,
    dayOfYear,
    lensOffset,
    excludeLens,
    totalDurationMs,
    entries,
    connectedPlatforms,
    allRankedArtists,
    topArtists,
    albumMap,
    eras,
    decadeArtists,
    oldestTrack,
    newestYear,
    studioRatio,
    personaTitleZh,
    personaTitleEn,
    personaBadgesZh,
    personaBadgesEn,
  } = ctx;

  const totalTracks = entries.length;
  const totalAlbums = albumMap.size;
  const defaultHighlightZh = oldestTrack
    ? `最早藏曲 ${oldestTrack.year} · 《${oldestTrack.title}》`
    : `共收藏 ${totalTracks} 首曲目`;
  const defaultHighlightEn = oldestTrack
    ? `Oldest gem ${oldestTrack.year} · ${oldestTrack.title}`
    : `${totalTracks} collected tracks`;

  // Precompute real library slices for all 20 categories
  const spotlightArtistPool = allRankedArtists.slice(0, Math.min(25, allRankedArtists.length));
  const richEras = eras.filter((e) => e.count >= 2 && e.percentage >= 3);
  const deepAlbums = [...albumMap.values()]
    .filter((a) => a.count >= 3)
    .sort((a, b) => b.count - a.count)
    .slice(0, 20);

  const yearBuckets = new Map<number, EnrichedLibraryEntry[]>();
  const langBuckets = new Map<Exclude<TrackLanguage, 'other'>, EnrichedLibraryEntry[]>();
  const liveEntries: EnrichedLibraryEntry[] = [];
  const longEntries: EnrichedLibraryEntry[] = [];
  const shortEntries: EnrichedLibraryEntry[] = [];
  const starredEntries: EnrichedLibraryEntry[] = [];
  const duetEntries: EnrichedLibraryEntry[] = [];
  const freshEntries: EnrichedLibraryEntry[] = [];
  const ostEntries: EnrichedLibraryEntry[] = [];
  const twoCharEntries: EnrichedLibraryEntry[] = [];
  const longTitleEntries: EnrichedLibraryEntry[] = [];
  const bandEntries: EnrichedLibraryEntry[] = [];
  const altVersionEntries: EnrichedLibraryEntry[] = [];
  const titleTrackAlbumEntries: EnrichedLibraryEntry[] = [];
  const numberTitleEntries: EnrichedLibraryEntry[] = [];
  const colorTitleEntries: EnrichedLibraryEntry[] = [];
  const nightSlowEntries: EnrichedLibraryEntry[] = [];
  const commuteEntries: EnrichedLibraryEntry[] = [];
  const centuryTurnEntries: EnrichedLibraryEntry[] = [];
  const seasonBuckets: Record<ReleaseSeasonKey, EnrichedLibraryEntry[]> = {
    spring: [],
    summer: [],
    autumn: [],
    winter: [],
  };
  let durationSum = 0;
  let durationCount = 0;
  let longestEntry: EnrichedLibraryEntry | null = null;
  let shortestEntry: EnrichedLibraryEntry | null = null;
  let longestTitleEntry: EnrichedLibraryEntry | null = null;

  const currentYear = Number(dateKey.slice(0, 4)) || new Date().getFullYear();
  const freshThreshold = currentYear - 3;

  for (const e of entries) {
    const dto = e.dto;
    const cleanTitle = stripParensForTitleMetric(dto.title);
    const cleanAlbum = dto.album ? stripParensForTitleMetric(dto.album) : '';
    const yr = parseReleaseYear(dto.releaseDate);
    const mo = parseReleaseMonth(dto.releaseDate);
    if (yr) {
      const list = yearBuckets.get(yr);
      if (list) list.push(e);
      else yearBuckets.set(yr, [e]);
      if (yr >= freshThreshold) freshEntries.push(e);
      if (yr >= 1998 && yr <= 2008) centuryTurnEntries.push(e);
    }
    if (mo) {
      seasonBuckets[monthToSeason(mo)].push(e);
    }

    const lang = inferTrackLanguage(dto.title, dto.artists, dto.album);
    if (lang !== 'other') {
      const list = langBuckets.get(lang);
      if (list) list.push(e);
      else langBuckets.set(lang, [e]);
    }

    if (dto.versionType === 'LIVE' || dto.versionType === 'ACOUSTIC') {
      liveEntries.push(e);
    }
    if (
      (dto.versionType && dto.versionType !== 'STUDIO' && dto.versionType !== 'UNKNOWN') ||
      ALT_VERSION_RE.test(dto.title)
    ) {
      altVersionEntries.push(e);
    }
    if (dto.starred) {
      starredEntries.push(e);
    }
    if (dto.artists.length >= 2 || FEAT_RE.test(dto.title)) {
      duetEntries.push(e);
    }
    if (OST_SHOW_RE.test(`${dto.title} ${dto.album ?? ''}`)) {
      ostEntries.push(e);
    }
    if (dto.artists.some((a) => BAND_GROUP_RE.test(a.trim()))) {
      bandEntries.push(e);
    }

    // Two-character CJK classics (e.g. 晴天/江南/泡沫/体面) or single-word concise English titles
    if (
      /^[\u4e00-\u9fff]{2}$/.test(cleanTitle) ||
      (/^[A-Za-z]{3,10}$/.test(cleanTitle) && !cleanTitle.includes(' '))
    ) {
      twoCharEntries.push(e);
    }

    // Poetic long titles
    const hasCjk = /[\u4e00-\u9fff]/.test(cleanTitle);
    if ((hasCjk && cleanTitle.length >= 9) || (!hasCjk && cleanTitle.length >= 24)) {
      longTitleEntries.push(e);
    }
    if (
      cleanTitle.length > 0 &&
      (!longestTitleEntry ||
        cleanTitle.length > stripParensForTitleMetric(longestTitleEntry.dto.title).length)
    ) {
      longestTitleEntry = e;
    }

    // Title track matching album name
    if (
      cleanTitle.length >= 2 &&
      cleanAlbum.length >= 2 &&
      cleanTitle.toLowerCase() === cleanAlbum.toLowerCase()
    ) {
      titleTrackAlbumEntries.push(e);
    }

    if (NUMBER_TITLE_RE.test(cleanTitle)) {
      numberTitleEntries.push(e);
    }
    if (COLOR_TITLE_RE.test(cleanTitle)) {
      colorTitleEntries.push(e);
    }

    if (dto.durationMs && dto.durationMs > 30_000 && dto.durationMs < 1_800_000) {
      durationSum += dto.durationMs;
      durationCount += 1;
      if (dto.durationMs >= 300_000) longEntries.push(e);
      if (dto.durationMs <= 185_000) shortEntries.push(e);
      if (dto.durationMs >= 240_000 && dto.durationMs <= 360_000 && NIGHT_SLOW_RE.test(cleanTitle)) {
        nightSlowEntries.push(e);
      }
      if (dto.durationMs >= 150_000 && dto.durationMs <= 240_000 && dto.versionType === 'STUDIO') {
        commuteEntries.push(e);
      }
      if (!longestEntry || dto.durationMs > (longestEntry.dto.durationMs ?? 0)) {
        longestEntry = e;
      }
      if (!shortestEntry || dto.durationMs < (shortestEntry.dto.durationMs ?? Infinity)) {
        shortestEntry = e;
      }
    }
  }

  const peakYears = [...yearBuckets.entries()]
    .filter(([, list]) => list.length >= 3)
    .sort((a, b) => b[1].length - a[1].length);

  const timeMachineYears = [...yearBuckets.entries()]
    .filter(([, list]) => list.length >= 4)
    .sort((a, b) => a[0] - b[0]);

  const richLanguages = [...langBuckets.entries()]
    .filter(([, list]) => list.length >= 5)
    .sort((a, b) => b[1].length - a[1].length);

  const oneSongArtists = allRankedArtists.filter((a) => a.count === 1);
  const loyalMinTracks = allRankedArtists.some((a) => a.count >= 10) ? 10 : 5;
  const loyalArtists = allRankedArtists.filter((a) => a.count >= loyalMinTracks);
  const midTierArtists = allRankedArtists.slice(
    Math.min(6, Math.max(0, allRankedArtists.length - 3)),
    Math.min(40, allRankedArtists.length),
  );

  const matchedTitleMoods = TITLE_MOODS.map((m) => ({
    mood: m,
    items: entries.filter((e) => m.regex.test(e.dto.title)),
  })).filter((x) => x.items.length >= 4);

  const richSeasons = (Object.entries(seasonBuckets) as Array<[ReleaseSeasonKey, EnrichedLibraryEntry[]]>)
    .filter(([, list]) => list.length >= 5)
    .sort((a, b) => b[1].length - a[1].length);

  // Build available lens pool dynamically from real library richness (up to 32 distinct categories!)
  const rawPool: DashboardPassportLensKind[] = ['nomad_panorama'];
  if (spotlightArtistPool.length >= 3) rawPool.push('artist_focus');
  if (deepAlbums.length >= 1) rawPool.push('album_focus');
  if (richEras.length >= 1) rawPool.push('era_focus');
  if (peakYears.length >= 1) rawPool.push('golden_year');
  if (oldestTrack && newestYear && newestYear - oldestTrack.year >= 5) rawPool.push('vintage_echo');
  if (liveEntries.length >= 3) rawPool.push('live_stage');
  if (richLanguages.length >= 1) rawPool.push('language_focus');
  if (longEntries.length >= 3) rawPool.push('marathon_tracks');
  if (shortEntries.length >= 3) rawPool.push('short_burst');
  if (starredEntries.length >= 2) rawPool.push('starred_vault');
  if (oneSongArtists.length >= 5) rawPool.push('one_hit_wonders');
  if (loyalArtists.length >= 3) rawPool.push('loyal_club');
  if (duetEntries.length >= 3) rawPool.push('duet_collab');
  if (freshEntries.length >= 4) rawPool.push('fresh_arrivals');
  if (midTierArtists.length >= 4) rawPool.push('hidden_middle');
  if (durationCount >= 10 && totalTracks >= 15) rawPool.push('studio_purist');
  if (ostEntries.length >= 3) rawPool.push('ost_soundtrack');
  if (matchedTitleMoods.length >= 1) rawPool.push('title_vibes');
  if (timeMachineYears.length >= 3) rawPool.push('year_time_machine');
  if (twoCharEntries.length >= 5) rawPool.push('two_char_titles');
  if (longTitleEntries.length >= 4) rawPool.push('long_titles');
  if (bandEntries.length >= 4) rawPool.push('band_groups');
  if (altVersionEntries.length >= 3) rawPool.push('alt_versions');
  if (titleTrackAlbumEntries.length >= 3) rawPool.push('title_track_albums');
  if (numberTitleEntries.length >= 4) rawPool.push('number_titles');
  if (colorTitleEntries.length >= 4) rawPool.push('color_palette');
  if (nightSlowEntries.length >= 3) rawPool.push('night_owl_slow');
  if (commuteEntries.length >= 8) rawPool.push('commute_energy');
  if (centuryTurnEntries.length >= 5) rawPool.push('century_turn');
  if (richSeasons.length >= 1) rawPool.push('release_season');
  if (totalDurationMs >= 3_600_000) rawPool.push('marathon_calc');

  // For default daily landing (lensOffset === 0):
  // Shuffle once per year-cycle and index by dayOfYear so consecutive days are GUARANTEED
  // to display a completely different category every single day without accidental back-to-back repeats!
  const cycleId = Math.floor(dayOfYear / Math.max(1, rawPool.length));
  const yearPrefix = dateKey.slice(0, 4);
  const dailyDeck = shuffleSeeded(
    rawPool,
    seededRandom(hashSeed(`passport-deck:${userId}:${yearPrefix}:${cycleId}`)),
  );
  const totalLenses = dailyDeck.length;

  let activeLens: DashboardPassportLensKind;
  let normalizedIdx: number;

  if (lensOffset === 0) {
    normalizedIdx = dayOfYear % totalLenses;
    activeLens = dailyDeck[normalizedIdx] ?? 'nomad_panorama';
  } else {
    // True random jump when clicking "换视角": pick randomly from all categories except the current one
    const candidates =
      excludeLens && dailyDeck.length > 1
        ? dailyDeck.filter((k) => k !== excludeLens)
        : dailyDeck;
    const jumpRand = seededRandom(hashSeed(`passport-jump:${userId}:${dateKey}:${lensOffset}`));
    const picked = candidates[Math.floor(jumpRand() * candidates.length)] ?? dailyDeck[0]!;
    activeLens = picked;
    normalizedIdx = Math.max(0, dailyDeck.indexOf(picked));
  }

  const detailSalt = lensOffset === 0 ? dayOfYear : dayOfYear + Math.abs(Math.floor(lensOffset));
  const detailSeed = hashSeed(`lens-detail:${userId}:${dateKey}:${activeLens}:${detailSalt}`);

  const wrap = (
    partial: Omit<DashboardPassportSpotlightDto, 'kind' | 'editionNumber' | 'lensIndex' | 'totalLenses'>,
    scoreEntry: (entry: EnrichedLibraryEntry) => number,
    focusArtistKey: string | null = null,
  ): BuiltPassportSpotlight => ({
    spotlight: {
      kind: activeLens,
      editionNumber: dayOfYear,
      lensIndex: normalizedIdx + 1,
      totalLenses,
      ...partial,
    },
    scoreEntry,
    focusArtistKey,
  });

  // 1. nomad_panorama
  if (activeLens === 'nomad_panorama') {
    const subVariantsZh = [
      `${connectedPlatforms.length || 1} 个平台共同拼出的私人唱片室`,
      `共收纳 ${totalTracks.toLocaleString()} 首曲目与 ${totalAlbums} 张专辑的跨平台收藏`,
      `横跨 ${connectedPlatforms.length || 1} 个音乐平台，留下 ${allRankedArtists.length} 位歌手的声音`,
    ];
    const subVariantsEn = [
      `Your personal listening room across ${connectedPlatforms.length || 1} platform(s)`,
      `${totalTracks.toLocaleString()} tracks and ${totalAlbums} albums curated across your apps`,
      `${allRankedArtists.length} artists collected across ${connectedPlatforms.length || 1} platform(s)`,
    ];
    return wrap(
      {
        labelZh: '曲库全景',
        labelEn: 'Library Panorama',
        headlineZh: personaTitleZh,
        headlineEn: personaTitleEn,
        sublineZh: subVariantsZh[dayOfYear % subVariantsZh.length]!,
        sublineEn: subVariantsEn[dayOfYear % subVariantsEn.length]!,
        badgesZh: personaBadgesZh.slice(0, 3),
        badgesEn: personaBadgesEn.slice(0, 3),
        featuredArtistsLabelZh: '本命歌手',
        featuredArtistsLabelEn: 'Most Collected',
        featuredArtists: topArtists,
        featuredHighlightZh: defaultHighlightZh,
        featuredHighlightEn: defaultHighlightEn,
      },
      (e) => (e.dto.starred ? 3 : 0),
    );
  }

  // 2. artist_focus
  if (activeLens === 'artist_focus' && spotlightArtistPool.length >= 3) {
    const focusIdx = detailSalt % spotlightArtistPool.length;
    const primary = spotlightArtistPool[focusIdx] ?? spotlightArtistPool[0]!;
    const primaryKey = primary.displayName.toLowerCase();
    const peers = pickRotatingSlice(
      spotlightArtistPool.filter((_, idx) => idx !== focusIdx),
      2,
      detailSeed,
    );
    const featured = [primary, ...peers].slice(0, 3).map(toArtistDto);
    const badgesZh = [`曲库已收 ${primary.count} 首`];
    const badgesEn = [`${primary.count} tracks saved`];
    if (primary.earliestYear) {
      badgesZh.push(`最早收藏 ${primary.earliestYear} 年`);
      badgesEn.push(`Since ${primary.earliestYear}`);
    }
    const sharePct = Math.max(1, Math.round((primary.count / Math.max(1, totalTracks)) * 100));
    badgesZh.push(`占曲库 ${sharePct}%`);
    badgesEn.push(`${sharePct}% of library`);

    return wrap(
      {
        labelZh: '今日焦点歌手',
        labelEn: 'Artist Spotlight',
        headlineZh: `今日焦点 · ${primary.displayName}`,
        headlineEn: `Spotlight: ${primary.displayName}`,
        sublineZh: primary.sampleTrackTitle
          ? `从《${primary.sampleTrackTitle}》到更多私藏，曲库一共收录 ${primary.count} 首 TA 的作品`
          : `你的曲库里一共收藏了 ${primary.count} 首 TA 的作品`,
        sublineEn: primary.sampleTrackTitle
          ? `${primary.count} tracks collected, including "${primary.sampleTrackTitle}"`
          : `${primary.count} tracks collected in your library`,
        badgesZh: badgesZh.slice(0, 3),
        badgesEn: badgesEn.slice(0, 3),
        featuredArtistsLabelZh: '今日轮播阵营',
        featuredArtistsLabelEn: 'Today on Rotation',
        featuredArtists: featured,
        featuredHighlightZh: primary.sampleTrackTitle
          ? `今日代表作 · 《${primary.sampleTrackTitle}》`
          : defaultHighlightZh,
        featuredHighlightEn: primary.sampleTrackTitle
          ? `Featured pick · ${primary.sampleTrackTitle}`
          : defaultHighlightEn,
      },
      (e) => ((e.dto.artists[0] || '').trim().toLowerCase() === primaryKey ? 6 : 0),
      primaryKey,
    );
  }

  // 3. album_focus
  if (activeLens === 'album_focus' && deepAlbums.length >= 1) {
    const picked = deepAlbums[detailSalt % deepAlbums.length] ?? deepAlbums[0]!;
    const pickedKey = `${picked.albumName.toLowerCase()}::${picked.artistName.toLowerCase()}`;
    const others = pickRotatingSlice(
      deepAlbums.filter(
        (a) =>
          `${a.albumName.toLowerCase()}::${a.artistName.toLowerCase()}` !== pickedKey,
      ),
      2,
      detailSeed,
    );
    const featuredAlbums = [picked, ...others].slice(0, 3).map((a) => ({
      name: `《${a.albumName}》`,
      trackCount: a.count,
      ...(a.coverUrl ? { coverUrl: a.coverUrl } : {}),
      ...(a.sampleTrackTitle ? { sampleTrackTitle: a.sampleTrackTitle } : {}),
    }));
    const badgesZh = [`同专收藏 ${picked.count} 首`];
    const badgesEn = [`${picked.count} tracks saved`];
    if (picked.year) {
      badgesZh.push(`${picked.year} 年发行`);
      badgesEn.push(`Released ${picked.year}`);
    }
    badgesZh.push(`曲库共 ${totalAlbums} 张专辑`);
    badgesEn.push(`${totalAlbums} albums total`);

    return wrap(
      {
        labelZh: '今日整专偏爱',
        labelEn: 'Album Deep-Dive',
        headlineZh: `整专偏爱 · 《${picked.albumName}》`,
        headlineEn: `Album Focus: ${picked.albumName}`,
        sublineZh: `${picked.artistName} 的这张唱片，你一口气在曲库里收下了 ${picked.count} 首`,
        sublineEn: `${picked.count} tracks saved from ${picked.artistName}'s "${picked.albumName}"`,
        badgesZh: badgesZh.slice(0, 3),
        badgesEn: badgesEn.slice(0, 3),
        featuredArtistsLabelZh: '曲库最爱整专',
        featuredArtistsLabelEn: 'Most Collected Albums',
        featuredArtists: featuredAlbums,
        featuredHighlightZh: `曲库横跨 ${totalAlbums} 张专辑`,
        featuredHighlightEn: `Spanning ${totalAlbums} albums`,
      },
      (e) => {
        const a = (e.dto.artists[0] || '').trim().toLowerCase();
        const alb = (e.dto.album || '').trim().toLowerCase();
        if (alb && a && `${alb}::${a}` === pickedKey) return 7;
        if (a === picked.artistName.toLowerCase()) return 4;
        return 0;
      },
      picked.artistName.toLowerCase(),
    );
  }

  // 4. era_focus
  if (activeLens === 'era_focus' && richEras.length >= 1) {
    const pickedEra = richEras[detailSalt % richEras.length] ?? richEras[0]!;
    const eraTop = [...decadeArtists[pickedEra.decade].values()]
      .sort((a, b) => b.count - a.count)
      .slice(0, 3)
      .map(toArtistDto);
    const badgesZh = [`${decadeLabelZh(pickedEra.decade)}占 ${pickedEra.percentage}%`, `共 ${pickedEra.count} 首藏曲`];
    const badgesEn = [`${pickedEra.percentage}% of library`, `${pickedEra.count} tracks`];
    if (eraTop[0]) {
      badgesZh.push(`代表歌手 ${eraTop[0].name}`);
      badgesEn.push(`Led by ${eraTop[0].name}`);
    }

    return wrap(
      {
        labelZh: '今日年代切面',
        labelEn: 'Era Spotlight',
        headlineZh: `${decadeLabelZh(pickedEra.decade)}回声档案`,
        headlineEn: `${decadeLabelEn(pickedEra.decade)} Archive`,
        sublineZh: `这一年代占据你曲库的 ${pickedEra.percentage}%，共留存 ${pickedEra.count} 首时代记忆`,
        sublineEn: `${pickedEra.count} tracks from the ${decadeLabelEn(pickedEra.decade)} (${pickedEra.percentage}% of dated library)`,
        badgesZh: badgesZh.slice(0, 3),
        badgesEn: badgesEn.slice(0, 3),
        featuredArtistsLabelZh: `${decadeLabelZh(pickedEra.decade)}主力歌手`,
        featuredArtistsLabelEn: `Top ${decadeLabelEn(pickedEra.decade)} Artists`,
        featuredArtists: eraTop.length > 0 ? eraTop : topArtists,
        featuredHighlightZh: `${decadeLabelZh(pickedEra.decade)}共收 ${pickedEra.count} 首`,
        featuredHighlightEn: `${pickedEra.count} tracks from the ${decadeLabelEn(pickedEra.decade)}`,
      },
      (e) => {
        const yr = parseReleaseYear(e.dto.releaseDate);
        return yr && yearToDecade(yr) === pickedEra.decade ? 6 : 0;
      },
    );
  }

  // 5. golden_year
  if (activeLens === 'golden_year' && peakYears.length >= 1) {
    const topPeakSlice = peakYears.slice(0, Math.min(8, peakYears.length));
    const [peakYear, yearEntries] =
      topPeakSlice[detailSalt % topPeakSlice.length] ?? topPeakSlice[0]!;
    const yearArtists = summarizeTopArtistsFromEntries(yearEntries, 3);
    const yearRank = peakYears.findIndex(([y]) => y === peakYear) + 1;

    return wrap(
      {
        labelZh: '音乐高光年份',
        labelEn: 'Peak Release Year',
        headlineZh: `${peakYear} 年音乐高光特辑`,
        headlineEn: `Peak Year: ${peakYear}`,
        sublineZh: `${peakYear} 年是你曲库藏曲量第 ${yearRank} 名的黄金年份，一共收了 ${yearEntries.length} 首`,
        sublineEn: `#${yearRank} biggest release year in your library with ${yearEntries.length} tracks`,
        badgesZh: [
          `${peakYear} 年收 ${yearEntries.length} 首`,
          `藏曲年份榜 #${yearRank}`,
          ...(yearArtists[0] ? [`当年最爱 ${yearArtists[0].name}`] : []),
        ].slice(0, 3),
        badgesEn: [
          `${yearEntries.length} tracks from ${peakYear}`,
          `Rank #${yearRank} year`,
          ...(yearArtists[0] ? [`Top: ${yearArtists[0].name}`] : []),
        ].slice(0, 3),
        featuredArtistsLabelZh: `${peakYear} 年代表歌手`,
        featuredArtistsLabelEn: `Top Artists of ${peakYear}`,
        featuredArtists: yearArtists.length > 0 ? yearArtists : topArtists,
        featuredHighlightZh: `${peakYear} 年单年占 ${Math.max(1, Math.round((yearEntries.length / Math.max(1, totalTracks)) * 100))}%`,
        featuredHighlightEn: `${peakYear} alone is ${Math.max(1, Math.round((yearEntries.length / Math.max(1, totalTracks)) * 100))}% of library`,
      },
      (e) => (parseReleaseYear(e.dto.releaseDate) === peakYear ? 7 : 0),
    );
  }

  // 6. vintage_echo
  if (activeLens === 'vintage_echo' && oldestTrack && newestYear) {
    const spanYears = Math.max(1, newestYear - oldestTrack.year);
    const veteranArtists = [...allRankedArtists]
      .filter((a) => a.earliestYear && a.count >= 2)
      .sort((a, b) => (a.earliestYear ?? 9999) - (b.earliestYear ?? 9999))
      .slice(0, 6);
    const pickedVets = pickRotatingSlice(veteranArtists, 3, detailSeed).map(toArtistDto);

    return wrap(
      {
        labelZh: '时光跨度特辑',
        labelEn: 'Time Span Edition',
        headlineZh: `跨越 ${spanYears} 年的唱片架`,
        headlineEn: `${spanYears}-Year Musical Timeline`,
        sublineZh: `从 ${oldestTrack.year} 年的《${oldestTrack.title}》一路听到 ${newestYear} 年的新声`,
        sublineEn: `Spanning from "${oldestTrack.title}" (${oldestTrack.year}) to ${newestYear} releases`,
        badgesZh: [`${oldestTrack.year} - ${newestYear}`, `时间跨度 ${spanYears} 年`, `录音室原版 ${studioRatio}%`],
        badgesEn: [`${oldestTrack.year} - ${newestYear}`, `${spanYears}-year span`, `${studioRatio}% Studio`],
        featuredArtistsLabelZh: '时光常青歌手',
        featuredArtistsLabelEn: 'Timeless Artists',
        featuredArtists: pickedVets.length >= 2 ? pickedVets : topArtists,
        featuredHighlightZh: defaultHighlightZh,
        featuredHighlightEn: defaultHighlightEn,
      },
      (e) => {
        const yr = parseReleaseYear(e.dto.releaseDate);
        return yr && yr <= 2005 ? 6 : yr && yr <= 2010 ? 3.5 : 0;
      },
    );
  }

  // 7. live_stage
  if (activeLens === 'live_stage' && liveEntries.length >= 3) {
    const liveArtists = summarizeTopArtistsFromEntries(liveEntries, 3);
    const liveKeys = new Set(liveEntries.map((e) => e.dto.cacheKey));
    const sampleLive = pickRotatingSlice(liveEntries, 1, detailSeed)[0];

    return wrap(
      {
        labelZh: '现场巡演珍藏',
        labelEn: 'Live & Acoustic Stage',
        headlineZh: `现场与不插电珍藏`,
        headlineEn: `Live & Acoustic Sessions`,
        sublineZh: `除了录音室版本，你还在曲库里悄悄留了 ${liveEntries.length} 首 Live 与不插电现场`,
        sublineEn: `${liveEntries.length} live concert and acoustic recordings preserved in your shelf`,
        badgesZh: [
          `${liveEntries.length} 首现场版本`,
          `占曲库 ${Math.max(1, Math.round((liveEntries.length / Math.max(1, totalTracks)) * 100))}%`,
          ...(liveArtists[0] ? [`最爱看 ${liveArtists[0].name} 现场`] : []),
        ].slice(0, 3),
        badgesEn: [
          `${liveEntries.length} live & acoustic cuts`,
          `${Math.max(1, Math.round((liveEntries.length / Math.max(1, totalTracks)) * 100))}% of library`,
          ...(liveArtists[0] ? [`Top live: ${liveArtists[0].name}`] : []),
        ].slice(0, 3),
        featuredArtistsLabelZh: '现场常驻歌手',
        featuredArtistsLabelEn: 'Top Live Performers',
        featuredArtists: liveArtists.length > 0 ? liveArtists : topArtists,
        featuredHighlightZh: sampleLive
          ? `精选现场 · 《${sampleLive.dto.title}》`
          : defaultHighlightZh,
        featuredHighlightEn: sampleLive
          ? `Live cut · ${sampleLive.dto.title}`
          : defaultHighlightEn,
      },
      (e) => (liveKeys.has(e.dto.cacheKey) ? 7 : 0),
    );
  }

  // 8. language_focus
  if (activeLens === 'language_focus' && richLanguages.length >= 1) {
    const [pickedLang, langEntries] =
      richLanguages[detailSalt % richLanguages.length] ?? richLanguages[0]!;
    const meta = LANG_META[pickedLang];
    const langArtists = summarizeTopArtistsFromEntries(langEntries, 3);
    const langPct = Math.max(1, Math.round((langEntries.length / Math.max(1, totalTracks)) * 100));
    const langKeys = new Set(langEntries.map((e) => e.dto.cacheKey));

    return wrap(
      {
        labelZh: `语种风味 · ${meta.nameZh}`,
        labelEn: `Language · ${meta.nameEn}`,
        headlineZh: meta.headlineZh,
        headlineEn: meta.headlineEn,
        sublineZh: `${meta.nameZh}曲目共有 ${langEntries.length} 首，占据你曲库版图的 ${langPct}%`,
        sublineEn: `${langEntries.length} ${meta.nameEn} tracks accounting for ${langPct}% of your collection`,
        badgesZh: [
          `${meta.nameZh} ${langEntries.length} 首`,
          `占比 ${langPct}%`,
          `曲库横跨 ${richLanguages.length} 种语种`,
        ],
        badgesEn: [
          `${langEntries.length} ${meta.nameEn} tracks`,
          `${langPct}% share`,
          `${richLanguages.length} languages`,
        ],
        featuredArtistsLabelZh: `${meta.nameZh}代表歌手`,
        featuredArtistsLabelEn: `Top ${meta.nameEn} Artists`,
        featuredArtists: langArtists.length > 0 ? langArtists : topArtists,
        featuredHighlightZh: `${meta.nameZh}收藏 ${langEntries.length} 首`,
        featuredHighlightEn: `${langEntries.length} ${meta.nameEn} songs`,
      },
      (e) => (langKeys.has(e.dto.cacheKey) ? 6.5 : 0),
    );
  }

  // 9. marathon_tracks
  if (activeLens === 'marathon_tracks' && longEntries.length >= 3) {
    const longArtists = summarizeTopArtistsFromEntries(longEntries, 3);
    const longKeys = new Set(longEntries.map((e) => e.dto.cacheKey));
    const longestLabelZh =
      longestEntry?.dto.durationMs
        ? `最长单曲 ${formatDurationClock(longestEntry.dto.durationMs)} · 《${longestEntry.dto.title}》`
        : defaultHighlightZh;
    const longestLabelEn =
      longestEntry?.dto.durationMs
        ? `Longest ${formatDurationClock(longestEntry.dto.durationMs)} · ${longestEntry.dto.title}`
        : defaultHighlightEn;

    return wrap(
      {
        labelZh: '长歌慢听特辑',
        labelEn: 'Epic Long Tracks',
        headlineZh: '五分钟以上的史诗长曲',
        headlineEn: '5+ Minute Slow Burns',
        sublineZh: `曲库里有 ${longEntries.length} 首超过 5 分钟的长歌，适合深夜把整段前奏和尾奏听完`,
        sublineEn: `${longEntries.length} tracks running over 5 minutes, built for unhurried listening`,
        badgesZh: [
          `${longEntries.length} 首 5 分钟+长曲`,
          ...(longestEntry?.dto.durationMs
            ? [`最长 ${formatDurationClock(longestEntry.dto.durationMs)}`]
            : []),
          ...(longArtists[0] ? [`长曲代表 ${longArtists[0].name}`] : []),
        ].slice(0, 3),
        badgesEn: [
          `${longEntries.length} tracks ≥ 5 min`,
          ...(longestEntry?.dto.durationMs
            ? [`Longest ${formatDurationClock(longestEntry.dto.durationMs)}`]
            : []),
          ...(longArtists[0] ? [`Led by ${longArtists[0].name}`] : []),
        ].slice(0, 3),
        featuredArtistsLabelZh: '长歌常客',
        featuredArtistsLabelEn: 'Long-Form Masters',
        featuredArtists: longArtists.length > 0 ? longArtists : topArtists,
        featuredHighlightZh: longestLabelZh,
        featuredHighlightEn: longestLabelEn,
      },
      (e) => (longKeys.has(e.dto.cacheKey) ? 6.5 : 0),
    );
  }

  // 10. short_burst
  if (activeLens === 'short_burst' && shortEntries.length >= 3) {
    const shortArtists = summarizeTopArtistsFromEntries(shortEntries, 3);
    const shortKeys = new Set(shortEntries.map((e) => e.dto.cacheKey));
    const avgMs = durationCount > 0 ? Math.round(durationSum / durationCount) : 240_000;

    return wrap(
      {
        labelZh: '三分钟上头单曲',
        labelEn: 'Short & Punchy Cuts',
        headlineZh: '三分钟内的浓缩好歌',
        headlineEn: 'Under 3 Minutes, Instant Hooks',
        sublineZh: `这 ${shortEntries.length} 首短小精悍的曲目不超过 3 分钟，直奔副歌毫不拖泥带水`,
        sublineEn: `${shortEntries.length} crisp tracks under 3 minutes that get straight to the hook`,
        badgesZh: [
          `${shortEntries.length} 首 3 分钟内单曲`,
          `全库均长 ${formatDurationClock(avgMs)}`,
          ...(shortestEntry?.dto.durationMs
            ? [`最短 ${formatDurationClock(shortestEntry.dto.durationMs)}`]
            : []),
        ].slice(0, 3),
        badgesEn: [
          `${shortEntries.length} tracks ≤ 3 min`,
          `Library avg ${formatDurationClock(avgMs)}`,
          ...(shortestEntry?.dto.durationMs
            ? [`Shortest ${formatDurationClock(shortestEntry.dto.durationMs)}`]
            : []),
        ].slice(0, 3),
        featuredArtistsLabelZh: '短歌常客',
        featuredArtistsLabelEn: 'Short-Cut Specialists',
        featuredArtists: shortArtists.length > 0 ? shortArtists : topArtists,
        featuredHighlightZh: shortestEntry?.dto.durationMs
          ? `最短藏曲 ${formatDurationClock(shortestEntry.dto.durationMs)} · 《${shortestEntry.dto.title}》`
          : defaultHighlightZh,
        featuredHighlightEn: shortestEntry?.dto.durationMs
          ? `Shortest ${formatDurationClock(shortestEntry.dto.durationMs)} · ${shortestEntry.dto.title}`
          : defaultHighlightEn,
      },
      (e) => (shortKeys.has(e.dto.cacheKey) ? 6.5 : 0),
    );
  }

  // 11. starred_vault
  if (activeLens === 'starred_vault' && starredEntries.length >= 2) {
    const starArtists = summarizeTopArtistsFromEntries(starredEntries, 3);
    const starKeys = new Set(starredEntries.map((e) => e.dto.cacheKey));
    const sampleStar = pickRotatingSlice(starredEntries, 1, detailSeed)[0];

    return wrap(
      {
        labelZh: '星标私藏库',
        labelEn: 'Starred Vault',
        headlineZh: '亲手点亮的星标挚爱',
        headlineEn: 'Hand-Picked Starred Vault',
        sublineZh: `从 ${totalTracks.toLocaleString()} 首曲目里亲手加星的 ${starredEntries.length} 首压箱底私藏`,
        sublineEn: `${starredEntries.length} tracks you explicitly starred out of ${totalTracks.toLocaleString()}`,
        badgesZh: [
          `${starredEntries.length} 首星标挚爱`,
          `精选比例 ${Math.max(1, Math.round((starredEntries.length / Math.max(1, totalTracks)) * 100))}%`,
          ...(starArtists[0] ? [`星标最多 ${starArtists[0].name}`] : []),
        ].slice(0, 3),
        badgesEn: [
          `${starredEntries.length} starred tracks`,
          `Top ${Math.max(1, Math.round((starredEntries.length / Math.max(1, totalTracks)) * 100))}%`,
          ...(starArtists[0] ? [`Most starred: ${starArtists[0].name}`] : []),
        ].slice(0, 3),
        featuredArtistsLabelZh: '星标榜单歌手',
        featuredArtistsLabelEn: 'Most Starred Artists',
        featuredArtists: starArtists.length > 0 ? starArtists : topArtists,
        featuredHighlightZh: sampleStar
          ? `星标珍藏 · 《${sampleStar.dto.title}》`
          : defaultHighlightZh,
        featuredHighlightEn: sampleStar
          ? `Starred gem · ${sampleStar.dto.title}`
          : defaultHighlightEn,
      },
      (e) => (starKeys.has(e.dto.cacheKey) ? 8 : 0),
    );
  }

  // 12. one_hit_wonders
  if (activeLens === 'one_hit_wonders' && oneSongArtists.length >= 5) {
    const oneHitKeys = new Set(oneSongArtists.map((a) => a.displayName.toLowerCase()));
    const picked = pickRotatingSlice(
      oneSongArtists.filter((a) => Boolean(a.coverUrl)).length >= 3
        ? oneSongArtists.filter((a) => Boolean(a.coverUrl))
        : oneSongArtists,
      3,
      detailSeed,
    );
    const featured = picked.map((a) => ({
      name: a.displayName,
      trackCount: 1,
      ...(a.coverUrl ? { coverUrl: a.coverUrl } : {}),
      ...(a.sampleTrackTitle ? { sampleTrackTitle: a.sampleTrackTitle } : {}),
    }));
    const ratio = Math.round((oneSongArtists.length / Math.max(1, allRankedArtists.length)) * 100);

    return wrap(
      {
        labelZh: '一曲定情宝藏',
        labelEn: 'One-Song Gems',
        headlineZh: '只收一首也难忘的宝藏',
        headlineEn: 'One-Song Wonders on Your Shelf',
        sublineZh: `曲库里有 ${oneSongArtists.length} 位歌手，你只收藏了他们唯一的一首歌，却一直舍不得删`,
        sublineEn: `${oneSongArtists.length} artists appear in your library with one unforgettable song`,
        badgesZh: [
          `${oneSongArtists.length} 位一曲定情歌手`,
          `占全部歌手 ${ratio}%`,
          '每日随机点亮 3 位',
        ],
        badgesEn: [
          `${oneSongArtists.length} one-song artists`,
          `${ratio}% of all artists`,
          '3 rotated daily',
        ],
        featuredArtistsLabelZh: '今日偶遇的一曲宝藏',
        featuredArtistsLabelEn: 'Today’s One-Song Picks',
        featuredArtists: featured,
        featuredHighlightZh: picked[0]?.sampleTrackTitle
          ? `今日偶遇 · 《${picked[0].sampleTrackTitle}》`
          : defaultHighlightZh,
        featuredHighlightEn: picked[0]?.sampleTrackTitle
          ? `Today's gem · ${picked[0].sampleTrackTitle}`
          : defaultHighlightEn,
      },
      (e) => (oneHitKeys.has((e.dto.artists[0] || '').trim().toLowerCase()) ? 6 : 0),
    );
  }

  // 13. loyal_club
  if (activeLens === 'loyal_club' && loyalArtists.length >= 3) {
    const loyalTotalTracks = loyalArtists.reduce((acc, a) => acc + a.count, 0);
    const loyalShare = Math.round((loyalTotalTracks / Math.max(1, totalTracks)) * 100);
    const loyalKeys = new Set(loyalArtists.map((a) => a.displayName.toLowerCase()));
    const featured = pickRotatingSlice(loyalArtists, 3, detailSeed)
      .sort((a, b) => b.count - a.count)
      .map(toArtistDto);

    return wrap(
      {
        labelZh: `${loyalMinTracks} 首+ 铁粉榜`,
        labelEn: `${loyalMinTracks}+ Track Club`,
        headlineZh: `${loyalArtists.length} 位核心铁粉阵营`,
        headlineEn: `The ${loyalMinTracks}+ Track Loyalists`,
        sublineZh: `这 ${loyalArtists.length} 位收歌满 ${loyalMinTracks} 首的歌手，合力承包了你整个曲库的 ${loyalShare}%`,
        sublineEn: `${loyalArtists.length} artists with ${loyalMinTracks}+ saved tracks make up ${loyalShare}% of your library`,
        badgesZh: [
          `${loyalArtists.length} 位满 ${loyalMinTracks} 首歌手`,
          `承包 ${loyalShare}% 曲库`,
          `共 ${loyalTotalTracks} 首作品`,
        ],
        badgesEn: [
          `${loyalArtists.length} artists (${loyalMinTracks}+)`,
          `${loyalShare}% of library`,
          `${loyalTotalTracks} tracks total`,
        ],
        featuredArtistsLabelZh: '今日点名核心歌手',
        featuredArtistsLabelEn: 'Club Members on Deck',
        featuredArtists: featured,
        featuredHighlightZh: `${loyalArtists.length} 位歌手占全库 ${loyalShare}%`,
        featuredHighlightEn: `${loyalArtists.length} artists hold ${loyalShare}% of library`,
      },
      (e) => (loyalKeys.has((e.dto.artists[0] || '').trim().toLowerCase()) ? 6 : 0),
    );
  }

  // 14. duet_collab
  if (activeLens === 'duet_collab' && duetEntries.length >= 3) {
    const duetArtists = summarizeTopArtistsFromEntries(duetEntries, 3);
    const duetKeys = new Set(duetEntries.map((e) => e.dto.cacheKey));
    const sampleDuet = pickRotatingSlice(duetEntries, 1, detailSeed)[0];

    return wrap(
      {
        labelZh: '合唱与跨界联动',
        labelEn: 'Duets & Collabs',
        headlineZh: '梦幻联动与双人合唱',
        headlineEn: 'Duets & Crossovers',
        sublineZh: `曲库里藏着 ${duetEntries.length} 首多歌手合作曲目，不同声线碰撞出双倍惊喜`,
        sublineEn: `${duetEntries.length} collaborations and duets bringing multiple voices together`,
        badgesZh: [
          `${duetEntries.length} 首合唱联动`,
          `占曲库 ${Math.max(1, Math.round((duetEntries.length / Math.max(1, totalTracks)) * 100))}%`,
          ...(duetArtists[0] ? [`最常合作 ${duetArtists[0].name}`] : []),
        ].slice(0, 3),
        badgesEn: [
          `${duetEntries.length} collaborations`,
          `${Math.max(1, Math.round((duetEntries.length / Math.max(1, totalTracks)) * 100))}% of library`,
          ...(duetArtists[0] ? [`Most featured: ${duetArtists[0].name}`] : []),
        ].slice(0, 3),
        featuredArtistsLabelZh: '联动高频歌手',
        featuredArtistsLabelEn: 'Top Collaborators',
        featuredArtists: duetArtists.length > 0 ? duetArtists : topArtists,
        featuredHighlightZh: sampleDuet
          ? `精选联动 · 《${sampleDuet.dto.title}》`
          : defaultHighlightZh,
        featuredHighlightEn: sampleDuet
          ? `Featured collab · ${sampleDuet.dto.title}`
          : defaultHighlightEn,
      },
      (e) => (duetKeys.has(e.dto.cacheKey) ? 7 : 0),
    );
  }

  // 15. fresh_arrivals
  if (activeLens === 'fresh_arrivals' && freshEntries.length >= 4) {
    const freshArtists = summarizeTopArtistsFromEntries(freshEntries, 3);
    const freshKeys = new Set(freshEntries.map((e) => e.dto.cacheKey));
    const freshPct = Math.max(1, Math.round((freshEntries.length / Math.max(1, totalTracks)) * 100));

    return wrap(
      {
        labelZh: '近年新声档案',
        labelEn: 'Recent Releases',
        headlineZh: `${freshThreshold}-${currentYear} 新声脉搏`,
        headlineEn: `Fresh Sounds (${freshThreshold}-${currentYear})`,
        sublineZh: `近几年发行的新歌里，你一共收下了 ${freshEntries.length} 首，耳朵始终保持在线`,
        sublineEn: `${freshEntries.length} recent releases from ${freshThreshold}-${currentYear} keeping your shelf current`,
        badgesZh: [
          `近年新声 ${freshEntries.length} 首`,
          `占比 ${freshPct}%`,
          ...(freshArtists[0] ? [`新声最常收 ${freshArtists[0].name}`] : []),
        ].slice(0, 3),
        badgesEn: [
          `${freshEntries.length} recent tracks`,
          `${freshPct}% of library`,
          ...(freshArtists[0] ? [`Top recent: ${freshArtists[0].name}`] : []),
        ].slice(0, 3),
        featuredArtistsLabelZh: '近年常听新声',
        featuredArtistsLabelEn: 'Recent Favorites',
        featuredArtists: freshArtists.length > 0 ? freshArtists : topArtists,
        featuredHighlightZh: `${freshThreshold} 年以来新收 ${freshEntries.length} 首`,
        featuredHighlightEn: `${freshEntries.length} releases since ${freshThreshold}`,
      },
      (e) => (freshKeys.has(e.dto.cacheKey) ? 6.5 : 0),
    );
  }

  // 16. hidden_middle
  if (activeLens === 'hidden_middle' && midTierArtists.length >= 4) {
    const picked = pickRotatingSlice(midTierArtists, 3, detailSeed).map(toArtistDto);
    const pickedKeys = new Set(picked.map((a) => a.name.toLowerCase()));

    return wrap(
      {
        labelZh: '曲库中坚力量',
        labelEn: 'Deep Bench Artists',
        headlineZh: '不止头部本命的中坚阵营',
        headlineEn: 'Beyond Your Top 3',
        sublineZh: `把聚光灯让给排名稍后但同样耐听的 ${midTierArtists.length} 位中坚歌手，每天换一组常客`,
        sublineEn: `Shining a light on ${midTierArtists.length} steady favorites beyond your all-time top spots`,
        badgesZh: [
          `${midTierArtists.length} 位中坚歌手`,
          '避开头部重复审美',
          '每日轮换 3 位',
        ],
        badgesEn: [
          `${midTierArtists.length} deep-bench artists`,
          'Fresh daily rotation',
          '3 highlighted today',
        ],
        featuredArtistsLabelZh: '今日中坚推荐',
        featuredArtistsLabelEn: 'Today’s Deep Bench',
        featuredArtists: picked,
        featuredHighlightZh: picked[0]?.sampleTrackTitle
          ? `中坚佳作 · 《${picked[0].sampleTrackTitle}》`
          : defaultHighlightZh,
        featuredHighlightEn: picked[0]?.sampleTrackTitle
          ? `Deep bench pick · ${picked[0].sampleTrackTitle}`
          : defaultHighlightEn,
      },
      (e) => (pickedKeys.has((e.dto.artists[0] || '').trim().toLowerCase()) ? 7 : 0),
    );
  }

  // 17. studio_purist
  if (activeLens === 'studio_purist' && durationCount >= 10) {
    const avgMs = Math.round(durationSum / durationCount);
    const studioCandidates = pickRotatingSlice(
      allRankedArtists.slice(0, Math.min(12, allRankedArtists.length)),
      3,
      detailSeed,
    )
      .sort((a, b) => b.count - a.count)
      .map(toArtistDto);

    return wrap(
      {
        labelZh: '原版听感图鉴',
        labelEn: 'Studio Fidelity',
        headlineZh: `录音室原版占比 ${studioRatio}%`,
        headlineEn: `${studioRatio}% Studio Fidelity`,
        sublineZh: `平均每首歌 ${formatDurationClock(avgMs)}，你的曲库偏爱耐听完整的专辑录音室版本`,
        sublineEn: `Averaging ${formatDurationClock(avgMs)} per track with a strong preference for studio cuts`,
        badgesZh: [
          `录音室原版 ${studioRatio}%`,
          `平均曲长 ${formatDurationClock(avgMs)}`,
          `${totalAlbums} 张专辑来源`,
        ],
        badgesEn: [
          `${studioRatio}% studio cuts`,
          `Avg length ${formatDurationClock(avgMs)}`,
          `${totalAlbums} albums`,
        ],
        featuredArtistsLabelZh: '唱片耐听代表',
        featuredArtistsLabelEn: 'Album Craft Stalwarts',
        featuredArtists: studioCandidates.length > 0 ? studioCandidates : topArtists,
        featuredHighlightZh: `全库平均单曲时长 ${formatDurationClock(avgMs)}`,
        featuredHighlightEn: `Average track length ${formatDurationClock(avgMs)}`,
      },
      (e) => (e.dto.versionType === 'STUDIO' ? 3 : 0),
    );
  }

  // 18. ost_soundtrack
  if (activeLens === 'ost_soundtrack' && ostEntries.length >= 3) {
    const ostArtists = summarizeTopArtistsFromEntries(ostEntries, 3);
    const ostKeys = new Set(ostEntries.map((e) => e.dto.cacheKey));
    const sampleOst = pickRotatingSlice(ostEntries, 1, detailSeed)[0];

    return wrap(
      {
        labelZh: '影视与舞台原声',
        labelEn: 'OST & Stage Cuts',
        headlineZh: '银幕原声与音综舞台',
        headlineEn: 'Soundtracks & Stage Moments',
        sublineZh: `曲库里收藏了 ${ostEntries.length} 首影视原声、动漫插曲与音综高光舞台，一响起就有画面感`,
        sublineEn: `${ostEntries.length} film soundtracks, theme songs, and iconic TV stage performances`,
        badgesZh: [
          `${ostEntries.length} 首原声与舞台`,
          '自带画面感歌单',
          ...(ostArtists[0] ? [`高频歌手 ${ostArtists[0].name}`] : []),
        ].slice(0, 3),
        badgesEn: [
          `${ostEntries.length} OST & stage cuts`,
          'Cinematic shelf',
          ...(ostArtists[0] ? [`Top voice: ${ostArtists[0].name}`] : []),
        ].slice(0, 3),
        featuredArtistsLabelZh: '原声舞台代表',
        featuredArtistsLabelEn: 'Featured Voices',
        featuredArtists: ostArtists.length > 0 ? ostArtists : topArtists,
        featuredHighlightZh: sampleOst
          ? `画面感一曲 · 《${sampleOst.dto.title}》`
          : defaultHighlightZh,
        featuredHighlightEn: sampleOst
          ? `Cinematic pick · ${sampleOst.dto.title}`
          : defaultHighlightEn,
      },
      (e) => (ostKeys.has(e.dto.cacheKey) ? 8 : 0),
    );
  }

  // 19. title_vibes
  if (activeLens === 'title_vibes' && matchedTitleMoods.length >= 1) {
    const picked =
      matchedTitleMoods[detailSalt % matchedTitleMoods.length] ??
      matchedTitleMoods[0]!;
    const moodArtists = summarizeTopArtistsFromEntries(picked.items, 3);
    const moodKeys = new Set(picked.items.map((e) => e.dto.cacheKey));
    const sampleTrack = pickRotatingSlice(picked.items, 1, detailSeed)[0];

    return wrap(
      {
        labelZh: `歌名意象 · ${picked.mood.labelZh}`,
        labelEn: `Title Motif · ${picked.mood.labelEn}`,
        headlineZh: picked.mood.headlineZh,
        headlineEn: picked.mood.headlineEn,
        sublineZh: `翻遍你的歌名，共有 ${picked.items.length} 首藏着「${picked.mood.labelZh}」的字眼与氛围`,
        sublineEn: `${picked.items.length} titles in your collection echo the "${picked.mood.labelEn}" motif`,
        badgesZh: [
          `命中 ${picked.items.length} 首曲名`,
          `主题：${picked.mood.labelZh}`,
          ...(sampleTrack ? [`含《${sampleTrack.dto.title}》`] : []),
        ].slice(0, 3),
        badgesEn: [
          `${picked.items.length} matching titles`,
          picked.mood.labelEn,
          ...(sampleTrack ? [`incl. "${sampleTrack.dto.title}"`] : []),
        ].slice(0, 3),
        featuredArtistsLabelZh: '同主题高频歌手',
        featuredArtistsLabelEn: 'Artists on Theme',
        featuredArtists: moodArtists.length > 0 ? moodArtists : topArtists,
        featuredHighlightZh: sampleTrack
          ? `意象代表 · 《${sampleTrack.dto.title}》`
          : defaultHighlightZh,
        featuredHighlightEn: sampleTrack
          ? `Motif pick · ${sampleTrack.dto.title}`
          : defaultHighlightEn,
      },
      (e) => (moodKeys.has(e.dto.cacheKey) ? 7.5 : 0),
    );
  }

  // 20. year_time_machine
  if (activeLens === 'year_time_machine' && timeMachineYears.length >= 3) {
    const [pickedYear, yEntries] =
      timeMachineYears[(detailSalt * 3) % timeMachineYears.length] ??
      timeMachineYears[0]!;
    const yArtists = summarizeTopArtistsFromEntries(yEntries, 3);
    const sampleY = pickRotatingSlice(yEntries, 1, detailSeed)[0];

    return wrap(
      {
        labelZh: '单年时光机',
        labelEn: 'Year Time Machine',
        headlineZh: `重回 ${pickedYear} 年唱片店`,
        headlineEn: `Back to ${pickedYear}`,
        sublineZh: `把指针拨回 ${pickedYear} 年，当年发行的作品里有 ${yEntries.length} 首一直留在你歌单里`,
        sublineEn: `Dialing back to ${pickedYear} with ${yEntries.length} songs still spinning in your library`,
        badgesZh: [
          `${pickedYear} 年发行`,
          `收录 ${yEntries.length} 首`,
          ...(yArtists[0] ? [`当年高频 ${yArtists[0].name}`] : []),
        ].slice(0, 3),
        badgesEn: [
          `Released in ${pickedYear}`,
          `${yEntries.length} tracks saved`,
          ...(yArtists[0] ? [`Top: ${yArtists[0].name}`] : []),
        ].slice(0, 3),
        featuredArtistsLabelZh: `${pickedYear} 年唱片架`,
        featuredArtistsLabelEn: `${pickedYear} Crate Picks`,
        featuredArtists: yArtists.length > 0 ? yArtists : topArtists,
        featuredHighlightZh: sampleY
          ? `${pickedYear} 年回忆 · 《${sampleY.dto.title}》`
          : defaultHighlightZh,
        featuredHighlightEn: sampleY
          ? `${pickedYear} memory · ${sampleY.dto.title}`
          : defaultHighlightEn,
      },
      (e) => (parseReleaseYear(e.dto.releaseDate) === pickedYear ? 7.5 : 0),
    );
  }

  // 21. two_char_titles
  if (activeLens === 'two_char_titles' && twoCharEntries.length >= 5) {
    const twoArtists = summarizeTopArtistsFromEntries(twoCharEntries, 3);
    const twoKeys = new Set(twoCharEntries.map((e) => e.dto.cacheKey));
    const samples = pickRotatingSlice(twoCharEntries, 3, detailSeed).map((e) =>
      stripParensForTitleMetric(e.dto.title),
    );
    const twoPct = Math.max(1, Math.round((twoCharEntries.length / Math.max(1, totalTracks)) * 100));

    return wrap(
      {
        labelZh: '极简歌名图鉴',
        labelEn: 'Concise Title Gems',
        headlineZh: '两字金曲与极简歌名',
        headlineEn: 'Short Titles, Lasting Hooks',
        sublineZh: `歌名越短越经典，你曲库里有 ${twoCharEntries.length} 首极简短歌名作品（如《${samples.slice(0, 2).join('》《')}》）`,
        sublineEn: `${twoCharEntries.length} ultra-concise titles in your shelf, including "${samples[0] ?? ''}"`,
        badgesZh: [
          `${twoCharEntries.length} 首极简短歌名`,
          `占曲库 ${twoPct}%`,
          ...(twoArtists[0] ? [`最爱起短名 ${twoArtists[0].name}`] : []),
        ].slice(0, 3),
        badgesEn: [
          `${twoCharEntries.length} concise titles`,
          `${twoPct}% of library`,
          ...(twoArtists[0] ? [`Top: ${twoArtists[0].name}`] : []),
        ].slice(0, 3),
        featuredArtistsLabelZh: '极简歌名大户',
        featuredArtistsLabelEn: 'Masters of Brevity',
        featuredArtists: twoArtists.length > 0 ? twoArtists : topArtists,
        featuredHighlightZh: samples[0] ? `短名代表 · 《${samples[0]}》` : defaultHighlightZh,
        featuredHighlightEn: samples[0] ? `Short pick · ${samples[0]}` : defaultHighlightEn,
      },
      (e) => (twoKeys.has(e.dto.cacheKey) ? 7.5 : 0),
    );
  }

  // 22. long_titles
  if (activeLens === 'long_titles' && longTitleEntries.length >= 4) {
    const ltArtists = summarizeTopArtistsFromEntries(longTitleEntries, 3);
    const ltKeys = new Set(longTitleEntries.map((e) => e.dto.cacheKey));
    const championTitle = longestTitleEntry
      ? stripParensForTitleMetric(longestTitleEntry.dto.title)
      : '';

    return wrap(
      {
        labelZh: '诗意长歌名',
        labelEn: 'Poetic Long Titles',
        headlineZh: '像一句话一样长的歌名',
        headlineEn: 'Titles That Read Like Poetry',
        sublineZh: `曲库里有 ${longTitleEntries.length} 首超长歌名，光看名字就已经自带故事感`,
        sublineEn: `${longTitleEntries.length} long-form titles that read like miniature stories`,
        badgesZh: [
          `${longTitleEntries.length} 首超长歌名`,
          ...(championTitle ? [`最长 ${championTitle.length} 字`] : []),
          ...(ltArtists[0] ? [`代表歌手 ${ltArtists[0].name}`] : []),
        ].slice(0, 3),
        badgesEn: [
          `${longTitleEntries.length} long titles`,
          ...(championTitle ? [`Longest: ${championTitle.length} chars`] : []),
          ...(ltArtists[0] ? [`Top: ${ltArtists[0].name}`] : []),
        ].slice(0, 3),
        featuredArtistsLabelZh: '长歌名高频歌手',
        featuredArtistsLabelEn: 'Long-Title Storytellers',
        featuredArtists: ltArtists.length > 0 ? ltArtists : topArtists,
        featuredHighlightZh: championTitle ? `最长歌名 · 《${championTitle}》` : defaultHighlightZh,
        featuredHighlightEn: championTitle ? `Longest · ${championTitle}` : defaultHighlightEn,
      },
      (e) => (ltKeys.has(e.dto.cacheKey) ? 7.5 : 0),
    );
  }

  // 23. band_groups
  if (activeLens === 'band_groups' && bandEntries.length >= 4) {
    const bandArtists = summarizeTopArtistsFromEntries(bandEntries, 3);
    const bandKeys = new Set(bandEntries.map((e) => e.dto.cacheKey));
    const sampleBand = pickRotatingSlice(bandEntries, 1, detailSeed)[0];

    return wrap(
      {
        labelZh: '乐队与组合声浪',
        labelEn: 'Bands & Groups',
        headlineZh: '乐队与组合能量集合',
        headlineEn: 'Bands, Ensembles & Groups',
        sublineZh: `从吉他鼓点到默契和声，曲库里一共收了 ${bandEntries.length} 首乐队与组合代表作`,
        sublineEn: `${bandEntries.length} tracks powered by bands, rock outfits, and vocal groups`,
        badgesZh: [
          `${bandEntries.length} 首乐队组合作品`,
          `占曲库 ${Math.max(1, Math.round((bandEntries.length / Math.max(1, totalTracks)) * 100))}%`,
          ...(bandArtists[0] ? [`最常收 ${bandArtists[0].name}`] : []),
        ].slice(0, 3),
        badgesEn: [
          `${bandEntries.length} band & group cuts`,
          `${Math.max(1, Math.round((bandEntries.length / Math.max(1, totalTracks)) * 100))}% of library`,
          ...(bandArtists[0] ? [`Top: ${bandArtists[0].name}`] : []),
        ].slice(0, 3),
        featuredArtistsLabelZh: '高频乐队与组合',
        featuredArtistsLabelEn: 'Top Bands & Groups',
        featuredArtists: bandArtists.length > 0 ? bandArtists : topArtists,
        featuredHighlightZh: sampleBand ? `乐队精选 · 《${sampleBand.dto.title}》` : defaultHighlightZh,
        featuredHighlightEn: sampleBand ? `Band cut · ${sampleBand.dto.title}` : defaultHighlightEn,
      },
      (e) => (bandKeys.has(e.dto.cacheKey) ? 8 : 0),
    );
  }

  // 24. alt_versions
  if (activeLens === 'alt_versions' && altVersionEntries.length >= 3) {
    const altArtists = summarizeTopArtistsFromEntries(altVersionEntries, 3);
    const altKeys = new Set(altVersionEntries.map((e) => e.dto.cacheKey));
    const sampleAlt = pickRotatingSlice(altVersionEntries, 1, detailSeed)[0];

    return wrap(
      {
        labelZh: '特别版本收藏癖',
        labelEn: 'Alternate Editions',
        headlineZh: '换一种编曲的特别版本',
        headlineEn: 'Alternate, Acoustic & Special Cuts',
        sublineZh: `除了标准录音室版，你还留了 ${altVersionEntries.length} 首不插电、现场、混音或特别编曲版`,
        sublineEn: `${altVersionEntries.length} alternate takes, acoustic sessions, remixes, and live cuts`,
        badgesZh: [
          `${altVersionEntries.length} 首特别版本`,
          '听同一首歌的不同面',
          ...(altArtists[0] ? [`高频歌手 ${altArtists[0].name}`] : []),
        ].slice(0, 3),
        badgesEn: [
          `${altVersionEntries.length} special editions`,
          'Beyond standard mixes',
          ...(altArtists[0] ? [`Top: ${altArtists[0].name}`] : []),
        ].slice(0, 3),
        featuredArtistsLabelZh: '特别版高频歌手',
        featuredArtistsLabelEn: 'Alternate Cut Favorites',
        featuredArtists: altArtists.length > 0 ? altArtists : topArtists,
        featuredHighlightZh: sampleAlt ? `特别版本 · 《${sampleAlt.dto.title}》` : defaultHighlightZh,
        featuredHighlightEn: sampleAlt ? `Alt cut · ${sampleAlt.dto.title}` : defaultHighlightEn,
      },
      (e) => (altKeys.has(e.dto.cacheKey) ? 7.5 : 0),
    );
  }

  // 25. title_track_albums
  if (activeLens === 'title_track_albums' && titleTrackAlbumEntries.length >= 3) {
    const ttArtists = summarizeTopArtistsFromEntries(titleTrackAlbumEntries, 3);
    const ttKeys = new Set(titleTrackAlbumEntries.map((e) => e.dto.cacheKey));
    const sampleTt = pickRotatingSlice(titleTrackAlbumEntries, 1, detailSeed)[0];

    return wrap(
      {
        labelZh: '专辑同名主打',
        labelEn: 'Title Tracks',
        headlineZh: '与专辑同名的门面主打',
        headlineEn: 'Signature Album Title Tracks',
        sublineZh: `整张专辑最核心的那一首往往和专辑同名，你曲库里收了 ${titleTrackAlbumEntries.length} 首这样的同名主打`,
        sublineEn: `${titleTrackAlbumEntries.length} signature songs that share their exact name with their parent album`,
        badgesZh: [
          `${titleTrackAlbumEntries.length} 首专辑同名主打`,
          '整张唱片的定调之作',
          ...(ttArtists[0] ? [`高频歌手 ${ttArtists[0].name}`] : []),
        ].slice(0, 3),
        badgesEn: [
          `${titleTrackAlbumEntries.length} title tracks`,
          'Album centerpieces',
          ...(ttArtists[0] ? [`Top: ${ttArtists[0].name}`] : []),
        ].slice(0, 3),
        featuredArtistsLabelZh: '同名主打代表',
        featuredArtistsLabelEn: 'Title-Track Icons',
        featuredArtists: ttArtists.length > 0 ? ttArtists : topArtists,
        featuredHighlightZh: sampleTt ? `同名主打 · 《${sampleTt.dto.title}》` : defaultHighlightZh,
        featuredHighlightEn: sampleTt ? `Title track · ${sampleTt.dto.title}` : defaultHighlightEn,
      },
      (e) => (ttKeys.has(e.dto.cacheKey) ? 8 : 0),
    );
  }

  // 26. number_titles
  if (activeLens === 'number_titles' && numberTitleEntries.length >= 4) {
    const numArtists = summarizeTopArtistsFromEntries(numberTitleEntries, 3);
    const numKeys = new Set(numberTitleEntries.map((e) => e.dto.cacheKey));
    const samples = pickRotatingSlice(numberTitleEntries, 2, detailSeed).map((e) =>
      stripParensForTitleMetric(e.dto.title),
    );

    return wrap(
      {
        labelZh: '歌名数字密码',
        labelEn: 'Numbers in Titles',
        headlineZh: '藏在歌名里的数字密码',
        headlineEn: 'Counting Through Your Shelf',
        sublineZh: `从一到万，你曲库里有 ${numberTitleEntries.length} 首歌把数字写进了歌名（如《${samples.join('》《')}》）`,
        sublineEn: `${numberTitleEntries.length} songs with numbers woven straight into their titles`,
        badgesZh: [
          `${numberTitleEntries.length} 首含数字歌名`,
          ...(samples[0] ? [`含《${samples[0]}》`] : []),
          ...(numArtists[0] ? [`高频歌手 ${numArtists[0].name}`] : []),
        ].slice(0, 3),
        badgesEn: [
          `${numberTitleEntries.length} numbered titles`,
          ...(samples[0] ? [`incl. "${samples[0]}"`] : []),
          ...(numArtists[0] ? [`Top: ${numArtists[0].name}`] : []),
        ].slice(0, 3),
        featuredArtistsLabelZh: '数字歌名常客',
        featuredArtistsLabelEn: 'Numeric Title Artists',
        featuredArtists: numArtists.length > 0 ? numArtists : topArtists,
        featuredHighlightZh: samples[0] ? `数字一曲 · 《${samples[0]}》` : defaultHighlightZh,
        featuredHighlightEn: samples[0] ? `Numeric pick · ${samples[0]}` : defaultHighlightEn,
      },
      (e) => (numKeys.has(e.dto.cacheKey) ? 7.5 : 0),
    );
  }

  // 27. color_palette
  if (activeLens === 'color_palette' && colorTitleEntries.length >= 4) {
    const colArtists = summarizeTopArtistsFromEntries(colorTitleEntries, 3);
    const colKeys = new Set(colorTitleEntries.map((e) => e.dto.cacheKey));
    const samples = pickRotatingSlice(colorTitleEntries, 2, detailSeed).map((e) =>
      stripParensForTitleMetric(e.dto.title),
    );

    return wrap(
      {
        labelZh: '曲库色彩盘',
        labelEn: 'Sonic Color Palette',
        headlineZh: '听得见的曲库色彩盘',
        headlineEn: 'Songs Painted in Color',
        sublineZh: `红白黑蓝金绿，共有 ${colorTitleEntries.length} 首歌把颜色写进了歌名（如《${samples.join('》《')}》）`,
        sublineEn: `${colorTitleEntries.length} titles painted with color words across your library`,
        badgesZh: [
          `${colorTitleEntries.length} 首色彩歌名`,
          ...(samples[0] ? [`含《${samples[0]}》`] : []),
          ...(colArtists[0] ? [`高频歌手 ${colArtists[0].name}`] : []),
        ].slice(0, 3),
        badgesEn: [
          `${colorTitleEntries.length} color-titled songs`,
          ...(samples[0] ? [`incl. "${samples[0]}"`] : []),
          ...(colArtists[0] ? [`Top: ${colArtists[0].name}`] : []),
        ].slice(0, 3),
        featuredArtistsLabelZh: '色彩歌名代表',
        featuredArtistsLabelEn: 'Colorful Songwriters',
        featuredArtists: colArtists.length > 0 ? colArtists : topArtists,
        featuredHighlightZh: samples[0] ? `色彩一曲 · 《${samples[0]}》` : defaultHighlightZh,
        featuredHighlightEn: samples[0] ? `Color pick · ${samples[0]}` : defaultHighlightEn,
      },
      (e) => (colKeys.has(e.dto.cacheKey) ? 8 : 0),
    );
  }

  // 28. night_owl_slow
  if (activeLens === 'night_owl_slow' && nightSlowEntries.length >= 3) {
    const nightArtists = summarizeTopArtistsFromEntries(nightSlowEntries, 3);
    const nightKeys = new Set(nightSlowEntries.map((e) => e.dto.cacheKey));
    const sampleNight = pickRotatingSlice(nightSlowEntries, 1, detailSeed)[0];

    return wrap(
      {
        labelZh: '深夜慢歌单',
        labelEn: 'Late-Night Slow Cuts',
        headlineZh: '凌晨耳机里的慢歌私藏',
        headlineEn: 'Midnight Headphone Ballads',
        sublineZh: `从曲库筛出 ${nightSlowEntries.length} 首 4 到 6 分钟的舒缓夜色慢歌，适合关灯单曲循环`,
        sublineEn: `${nightSlowEntries.length} unhurried 4-6 minute ballads tailored for midnight listening`,
        badgesZh: [
          `${nightSlowEntries.length} 首深夜慢歌`,
          '4-6 分钟舒缓节拍',
          ...(nightArtists[0] ? [`深夜陪伴 ${nightArtists[0].name}`] : []),
        ].slice(0, 3),
        badgesEn: [
          `${nightSlowEntries.length} late-night cuts`,
          '4-6 min slow tempo',
          ...(nightArtists[0] ? [`Companion: ${nightArtists[0].name}`] : []),
        ].slice(0, 3),
        featuredArtistsLabelZh: '深夜陪伴歌手',
        featuredArtistsLabelEn: 'Midnight Companions',
        featuredArtists: nightArtists.length > 0 ? nightArtists : topArtists,
        featuredHighlightZh: sampleNight
          ? `深夜一曲 · 《${sampleNight.dto.title}》`
          : defaultHighlightZh,
        featuredHighlightEn: sampleNight
          ? `Midnight pick · ${sampleNight.dto.title}`
          : defaultHighlightEn,
      },
      (e) => (nightKeys.has(e.dto.cacheKey) ? 8 : 0),
    );
  }

  // 29. commute_energy
  if (activeLens === 'commute_energy' && commuteEntries.length >= 8) {
    const commuteArtists = summarizeTopArtistsFromEntries(commuteEntries, 3);
    const commuteKeys = new Set(commuteEntries.map((e) => e.dto.cacheKey));
    const commuteMs = commuteEntries.reduce((acc, e) => acc + (e.dto.durationMs ?? 200_000), 0);
    const commuteTrips = Math.max(1, Math.round(commuteMs / (45 * 60_000)));

    return wrap(
      {
        labelZh: '通勤节奏单',
        labelEn: 'Commute Fuel',
        headlineZh: `够听 ${commuteTrips} 趟不重样通勤路`,
        headlineEn: `${commuteTrips} Commutes Without Repeats`,
        sublineZh: `曲库里有 ${commuteEntries.length} 首节奏利落的 2.5 到 4 分钟原版单曲，足够撑起 ${commuteTrips} 趟 45 分钟通勤`,
        sublineEn: `${commuteEntries.length} crisp 2.5-4 min studio cuts powering ${commuteTrips} full 45-min commutes`,
        badgesZh: [
          `${commuteEntries.length} 首标准节奏单曲`,
          `可听 ${commuteTrips} 趟通勤`,
          '2.5-4 分钟黄金时长',
        ],
        badgesEn: [
          `${commuteEntries.length} brisk studio cuts`,
          `${commuteTrips} × 45m trips`,
          '2.5-4 min sweet spot',
        ],
        featuredArtistsLabelZh: '通勤高频歌手',
        featuredArtistsLabelEn: 'Commute Headliners',
        featuredArtists: commuteArtists.length > 0 ? commuteArtists : topArtists,
        featuredHighlightZh: `够撑 ${commuteTrips} 趟 45 分钟通勤`,
        featuredHighlightEn: `Enough for ${commuteTrips} commutes`,
      },
      (e) => (commuteKeys.has(e.dto.cacheKey) ? 6 : 0),
    );
  }

  // 30. century_turn
  if (activeLens === 'century_turn' && centuryTurnEntries.length >= 5) {
    const ctArtists = summarizeTopArtistsFromEntries(centuryTurnEntries, 3);
    const ctKeys = new Set(centuryTurnEntries.map((e) => e.dto.cacheKey));
    const ctPct = Math.max(1, Math.round((centuryTurnEntries.length / Math.max(1, totalTracks)) * 100));
    const sampleCt = pickRotatingSlice(centuryTurnEntries, 1, detailSeed)[0];

    return wrap(
      {
        labelZh: '世纪之交黄金十年',
        labelEn: '1998-2008 Golden Era',
        headlineZh: '1998-2008 实体唱片黄金十年',
        headlineEn: '1998-2008 Golden Decade',
        sublineZh: `从磁带、CD 到 MP3 的十年爆发期，你至今珍藏着 ${centuryTurnEntries.length} 首那个神仙打架年代的作品`,
        sublineEn: `${centuryTurnEntries.length} classics from the iconic 1998-2008 CD & MP3 era`,
        badgesZh: [
          `黄金十年收 ${centuryTurnEntries.length} 首`,
          `占曲库 ${ctPct}%`,
          ...(ctArtists[0] ? [`年代霸主 ${ctArtists[0].name}`] : []),
        ].slice(0, 3),
        badgesEn: [
          `${centuryTurnEntries.length} tracks (1998-2008)`,
          `${ctPct}% of library`,
          ...(ctArtists[0] ? [`Icon: ${ctArtists[0].name}`] : []),
        ].slice(0, 3),
        featuredArtistsLabelZh: '黄金十年主力',
        featuredArtistsLabelEn: 'Icons of 1998-2008',
        featuredArtists: ctArtists.length > 0 ? ctArtists : topArtists,
        featuredHighlightZh: sampleCt ? `神仙打架 · 《${sampleCt.dto.title}》` : defaultHighlightZh,
        featuredHighlightEn: sampleCt ? `Era classic · ${sampleCt.dto.title}` : defaultHighlightEn,
      },
      (e) => (ctKeys.has(e.dto.cacheKey) ? 7.5 : 0),
    );
  }

  // 31. release_season
  if (activeLens === 'release_season' && richSeasons.length >= 1) {
    const [seasonKey, sEntries] =
      richSeasons[detailSalt % richSeasons.length] ?? richSeasons[0]!;
    const meta = SEASON_META[seasonKey];
    const sArtists = summarizeTopArtistsFromEntries(sEntries, 3);
    const sKeys = new Set(sEntries.map((e) => e.dto.cacheKey));
    const totalSeasonDated = Object.values(seasonBuckets).reduce((acc, list) => acc + list.length, 0);
    const sPct = Math.max(1, Math.round((sEntries.length / Math.max(1, totalSeasonDated)) * 100));

    return wrap(
      {
        labelZh: `发行季节 · ${meta.nameZh}`,
        labelEn: `Release Season · ${meta.nameEn}`,
        headlineZh: meta.headlineZh,
        headlineEn: meta.headlineEn,
        sublineZh: `按发行月份统计，共有 ${sEntries.length} 首藏曲诞生在 ${meta.monthsZh}（占已知月份曲目的 ${sPct}%）`,
        sublineEn: `${sEntries.length} tracks in your shelf originally dropped during ${meta.nameEn} (${sPct}%)`,
        badgesZh: [
          `${meta.nameZh}发行 ${sEntries.length} 首`,
          `月份区间 ${meta.monthsZh}`,
          `季节占比 ${sPct}%`,
        ],
        badgesEn: [
          `${sEntries.length} ${meta.nameEn} drops`,
          `${sPct}% seasonal share`,
          ...(sArtists[0] ? [`Top: ${sArtists[0].name}`] : []),
        ].slice(0, 3),
        featuredArtistsLabelZh: `${meta.nameZh}发片常客`,
        featuredArtistsLabelEn: `Top ${meta.nameEn} Artists`,
        featuredArtists: sArtists.length > 0 ? sArtists : topArtists,
        featuredHighlightZh: `${meta.monthsZh} 共诞生 ${sEntries.length} 首`,
        featuredHighlightEn: `${sEntries.length} ${meta.nameEn} releases`,
      },
      (e) => (sKeys.has(e.dto.cacheKey) ? 7 : 0),
    );
  }

  // 32. marathon_calc
  if (activeLens === 'marathon_calc' && totalDurationMs >= 3_600_000) {
    const totalHours = totalDurationMs / 3_600_000;
    const flights = Math.max(1, Math.round(totalHours / 12));
    const movies = Math.max(1, Math.round(totalHours / 2));
    const marathons = Math.max(1, Math.round(totalHours / 4.2));
    const pickMode = detailSalt % 3;
    const headlineZh =
      pickMode === 0
        ? `够连飞 ${flights} 趟跨洋航班`
        : pickMode === 1
          ? `相当于一口气看 ${movies} 部电影`
          : `够陪跑 ${marathons} 场全程马拉松`;
    const headlineEn =
      pickMode === 0
        ? `Enough for ${flights} Long-Haul Flights`
        : pickMode === 1
          ? `Equal to ${movies} Feature Films`
          : `Soundtrack for ${marathons} Full Marathons`;
    const pickedArtists = pickRotatingSlice(
      allRankedArtists.slice(0, Math.min(12, allRankedArtists.length)),
      3,
      detailSeed,
    )
      .sort((a, b) => b.count - a.count)
      .map(toArtistDto);

    return wrap(
      {
        labelZh: '曲库时长换算',
        labelEn: 'Listening Scale',
        headlineZh,
        headlineEn,
        sublineZh: `你的 ${totalTracks.toLocaleString()} 首曲目累计 ${totalHours.toFixed(1)} 小时，从头播到尾完全不重样`,
        sublineEn: `${totalHours.toFixed(1)} hours of non-stop music across ${totalTracks.toLocaleString()} unique tracks`,
        badgesZh: [
          `总计 ${totalHours.toFixed(1)} 小时`,
          `≈ ${flights} 趟 12h 航班`,
          `≈ ${movies} 部电影时长`,
        ],
        badgesEn: [
          `${totalHours.toFixed(1)} hrs total`,
          `≈ ${flights} flights`,
          `≈ ${movies} movies`,
        ],
        featuredArtistsLabelZh: '长途陪伴主力',
        featuredArtistsLabelEn: 'Journey Headliners',
        featuredArtists: pickedArtists.length > 0 ? pickedArtists : topArtists,
        featuredHighlightZh: `累计播放时长 ${totalHours.toFixed(1)} 小时`,
        featuredHighlightEn: `${totalHours.toFixed(1)} hours total runtime`,
      },
      (e) => (e.dto.durationMs && e.dto.durationMs >= 220_000 ? 3 : 0),
    );
  }

  // Fallback to panorama
  return wrap(
    {
      labelZh: '曲库全景',
      labelEn: 'Library Panorama',
      headlineZh: personaTitleZh,
      headlineEn: personaTitleEn,
      sublineZh: `${connectedPlatforms.length || 1} 个平台共同拼出的私人唱片室`,
      sublineEn: `Your personal listening room across ${connectedPlatforms.length || 1} platform(s)`,
      badgesZh: personaBadgesZh.slice(0, 3),
      badgesEn: personaBadgesEn.slice(0, 3),
      featuredArtistsLabelZh: '本命歌手',
      featuredArtistsLabelEn: 'Most Collected',
      featuredArtists: topArtists,
      featuredHighlightZh: defaultHighlightZh,
      featuredHighlightEn: defaultHighlightEn,
    },
    (e) => (e.dto.starred ? 3 : 0),
  );
}
