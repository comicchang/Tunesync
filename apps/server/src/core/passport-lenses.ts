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
  let durationSum = 0;
  let durationCount = 0;
  let longestEntry: EnrichedLibraryEntry | null = null;
  let shortestEntry: EnrichedLibraryEntry | null = null;

  const currentYear = Number(dateKey.slice(0, 4)) || new Date().getFullYear();
  const freshThreshold = currentYear - 3;

  for (const e of entries) {
    const dto = e.dto;
    const yr = parseReleaseYear(dto.releaseDate);
    if (yr) {
      const list = yearBuckets.get(yr);
      if (list) list.push(e);
      else yearBuckets.set(yr, [e]);
      if (yr >= freshThreshold) freshEntries.push(e);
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
    if (dto.starred) {
      starredEntries.push(e);
    }
    if (dto.artists.length >= 2 || FEAT_RE.test(dto.title)) {
      duetEntries.push(e);
    }
    if (OST_SHOW_RE.test(`${dto.title} ${dto.album ?? ''}`)) {
      ostEntries.push(e);
    }
    if (dto.durationMs && dto.durationMs > 30_000 && dto.durationMs < 1_800_000) {
      durationSum += dto.durationMs;
      durationCount += 1;
      if (dto.durationMs >= 300_000) longEntries.push(e);
      if (dto.durationMs <= 185_000) shortEntries.push(e);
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

  // Build available lens pool dynamically from real library richness (up to 20 categories!)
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

  // Shuffle lens order deterministically per day so every morning opens on a fresh surprise,
  // while clicking "换视角" walks through all available lenses cleanly without early repeats!
  const dailyOrder = shuffleSeeded(
    rawPool,
    seededRandom(hashSeed(`lens-order:${userId}:${dateKey}`)),
  );
  const totalLenses = dailyOrder.length;
  const normalizedIdx =
    ((Math.floor(lensOffset) % totalLenses) + totalLenses) % totalLenses;
  const activeLens = dailyOrder[normalizedIdx] ?? 'nomad_panorama';
  const detailSeed = hashSeed(`lens-detail:${userId}:${dateKey}:${activeLens}:${normalizedIdx}`);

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
    const focusIdx = (dayOfYear + normalizedIdx * 3) % spotlightArtistPool.length;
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
    const picked = deepAlbums[(dayOfYear + normalizedIdx) % deepAlbums.length] ?? deepAlbums[0]!;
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
    const pickedEra = richEras[(dayOfYear + normalizedIdx) % richEras.length] ?? richEras[0]!;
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
      topPeakSlice[(dayOfYear + normalizedIdx) % topPeakSlice.length] ?? topPeakSlice[0]!;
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
      richLanguages[(dayOfYear + normalizedIdx) % richLanguages.length] ?? richLanguages[0]!;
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
      matchedTitleMoods[(dayOfYear + normalizedIdx) % matchedTitleMoods.length] ??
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
      timeMachineYears[(dayOfYear * 3 + normalizedIdx) % timeMachineYears.length] ??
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
