import type {
  DashboardLinerNoteCategory,
  DashboardLinerNoteTrackDto,
} from '@tunesync/shared';

export type EditorialLinerAngle = Exclude<DashboardLinerNoteCategory, 'library_memory'>;

export interface MusicEncyclopediaHit {
  angle: EditorialLinerAngle;
  entityKind: 'song' | 'album' | 'artist';
  pageTitle: string;
  extract: string;
  focusedSnippet: string;
  highlightFact: string | null;
  sourceName: string;
  sourceUrl: string;
  wikiLang: 'zh' | 'en';
}

interface CacheEntry {
  hit: MusicEncyclopediaHit | null;
  expiresAt: number;
}

const CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const MAX_CACHE_ENTRIES = 200;
const encyclopediaCache = new Map<string, CacheEntry>();

const WIKI_USER_AGENT = 'Tunesync/1.0 (https://github.com/still-coding/Tunesync; music liner notes)';

const MUSIC_KEYWORDS_ZH = [
  '歌曲',
  '专辑',
  '歌手',
  '乐队',
  '乐团',
  '音乐',
  '唱片',
  '单曲',
  '演唱',
  '作词',
  '作曲',
  '编曲',
  '金曲奖',
  '发行',
  '流行',
  '摇滚',
  '民谣',
  '嘻哈',
  '华语',
  '创作',
];

const MUSIC_KEYWORDS_EN = [
  'song',
  'album',
  'single',
  'singer',
  'band',
  'musician',
  'songwriter',
  'recorded',
  'released',
  'studio',
  'track',
  'discography',
  'grammy',
  'billboard',
  'vocalist',
  'composer',
  'music',
];

const AWARD_PATTERNS =
  /(金曲奖|最佳|奖项|获奖|提名|冠军|榜首|销量|白金|钻石|破亿|排行榜|Billboard|Grammy|Award|Chart|No\.\s*1|#1|certified|platinum|million|won|nominated)/i;

const INSPIRATION_PATTERNS =
  /(灵感|创作|作词|作曲|编曲|写下|背后|歌词|旋律|录制|风格|主题|inspired|written|composed|lyrics|melody|recorded|produced|arranged|concept|meaning|story behind)/i;

const TRIVIA_PATTERNS =
  /(出生|出道|早期|艺名|原名|风格|乐器|影响|趣|合作|成立|主唱|绰号|born|debut|stage name|known for|nickname|influenced|formed|guitar|piano|career|began)/i;

function normalizeForMatch(input: string): string {
  return input
    .toLowerCase()
    .replace(/[《》「」『』【】()（）[\]"'.,!?:;·\-_]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function stripTrackTitleNoise(raw: string): string {
  return raw
    .replace(/\s*[\(\[（【]\s*(live|feat\.?|ft\.?|remaster(?:ed)?|remix|acoustic|demo|ver\.?|version|radio edit|dj|现场|伴奏|纯音乐|翻唱)[^)\]）】]*[\)\]）】]/gi, '')
    .replace(/\s*-\s*(live|remaster(?:ed)?|acoustic|demo|single version).*$/i, '')
    .trim();
}

function cleanWikiText(raw: string): string {
  return raw
    .replace(/={2,}\s*[^=\n]+\s*={2,}/g, '\n')
    .replace(/\[\d+\]/g, '')
    .replace(/—+/g, '，')
    .replace(/–/g, '-')
    .replace(/\r/g, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{2,}/g, '\n')
    .trim();
}

function isCompleteSentence(s: string, locale: 'zh' | 'en'): boolean {
  const trimmed = s.trim();
  if (!trimmed || trimmed.endsWith('...') || trimmed.endsWith('…')) return false;
  return locale === 'zh'
    ? /[。！？）」』"]$/.test(trimmed)
    : /[.!?'")]$/.test(trimmed);
}

function splitSentences(text: string, locale: 'zh' | 'en'): string[] {
  const cleaned = cleanWikiText(text);
  if (!cleaned) return [];
  const rawParts =
    locale === 'zh'
      ? cleaned.split(/(?<=[。！？\n])/)
      : cleaned.split(/(?<=[.!?])\s+|\n+/);
  const filtered = rawParts
    .map((s) => s.trim())
    .filter((s) => s.length >= (locale === 'zh' ? 12 : 25));
  // Drop trailing Wikipedia exchars cut-off fragment if it lacks sentence-ending punctuation
  while (filtered.length > 1 && !isCompleteSentence(filtered[filtered.length - 1]!, locale)) {
    filtered.pop();
  }
  return filtered;
}

function trimToCleanClause(text: string, maxChars: number, locale: 'zh' | 'en'): string {
  if (text.length <= maxChars) return text;
  const sliced = text.slice(0, maxChars);
  const lastStop = Math.max(
    sliced.lastIndexOf('。'),
    sliced.lastIndexOf('！'),
    sliced.lastIndexOf('？'),
    sliced.lastIndexOf('. '),
    sliced.lastIndexOf('! '),
    sliced.lastIndexOf('? '),
  );
  if (lastStop >= Math.floor(maxChars * 0.45)) {
    return sliced.slice(0, lastStop + 1).trim();
  }
  // Fall back to clause boundary (semicolon or comma) and close cleanly with period instead of dangling "..."
  const lastClause = Math.max(
    sliced.lastIndexOf('；'),
    sliced.lastIndexOf('，'),
    sliced.lastIndexOf('; '),
    sliced.lastIndexOf(', '),
  );
  if (lastClause >= Math.floor(maxChars * 0.45)) {
    const base = sliced.slice(0, lastClause).trim();
    return locale === 'zh' ? `${base}。` : `${base}.`;
  }
  return text;
}

function truncateClean(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  const sliced = text.slice(0, maxChars);
  const lastStop = Math.max(
    sliced.lastIndexOf('。'),
    sliced.lastIndexOf('！'),
    sliced.lastIndexOf('？'),
    sliced.lastIndexOf('. '),
    sliced.lastIndexOf('! '),
  );
  if (lastStop >= Math.floor(maxChars * 0.5)) {
    return sliced.slice(0, lastStop + 1).trim();
  }
  return sliced.trim();
}

function setCache(key: string, hit: MusicEncyclopediaHit | null): void {
  if (encyclopediaCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = encyclopediaCache.keys().next().value;
    if (oldestKey) encyclopediaCache.delete(oldestKey);
  }
  encyclopediaCache.set(key, {
    hit,
    expiresAt: Date.now() + CACHE_TTL_MS,
  });
}

function getCache(key: string): { found: boolean; hit: MusicEncyclopediaHit | null } {
  const entry = encyclopediaCache.get(key);
  if (!entry) return { found: false, hit: null };
  if (Date.now() > entry.expiresAt) {
    encyclopediaCache.delete(key);
    return { found: false, hit: null };
  }
  return { found: true, hit: entry.hit };
}

async function fetchJsonWithTimeout<T>(url: string, timeoutMs = 4500): Promise<T | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: {
        'User-Agent': WIKI_USER_AGENT,
        Accept: 'application/json',
      },
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

interface WikiSearchResponse {
  query?: {
    search?: Array<{
      pageid: number;
      title: string;
      snippet?: string;
    }>;
  };
}

interface WikiExtractResponse {
  query?: {
    pages?: Record<
      string,
      {
        pageid?: number;
        title?: string;
        extract?: string;
        fullurl?: string;
      }
    >;
  };
}

function stripHtmlTags(s: string): string {
  return s.replace(/<[^>]+>/g, '').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
}

function scoreWikiCandidate(
  candidate: { title: string; snippet?: string },
  targetEntity: string,
  artistName: string,
  wikiLang: 'zh' | 'en',
): number {
  const normTitle = normalizeForMatch(candidate.title);
  const normTarget = normalizeForMatch(targetEntity);
  const normArtist = normalizeForMatch(artistName);
  const plainSnippet = normalizeForMatch(stripHtmlTags(candidate.snippet || ''));

  if (!normTitle || !normTarget) return -1;
  // Reject disambiguation pages & list/category noise
  if (
    normTitle.includes('消歧义') ||
    normTitle.includes('disambiguation') ||
    normTitle.startsWith('list of ') ||
    normTitle.endsWith('作品列表') ||
    normTitle.endsWith('discography')
  ) {
    return -1;
  }

  let score = 0;
  if (normTitle === normTarget) {
    score += 12;
  } else if (
    normTitle.startsWith(`${normTarget} `) ||
    normTitle.startsWith(`${normTarget}(`) ||
    normTitle.includes(normTarget)
  ) {
    score += 8;
  } else if (normTarget.length >= 4 && normTarget.includes(normTitle) && normTitle.length >= 2) {
    score += 4;
  } else {
    // Reject articles whose title does not actually match the requested song/album/artist
    // (prevents matching an unrelated lyricist/producer bio where the song is only mentioned in passing)
    return -1;
  }

  if (normArtist && (normTitle.includes(normArtist) || plainSnippet.includes(normArtist))) {
    score += 5;
  }

  const keywords = wikiLang === 'zh' ? MUSIC_KEYWORDS_ZH : MUSIC_KEYWORDS_EN;
  const combined = `${candidate.title} ${stripHtmlTags(candidate.snippet || '')}`.toLowerCase();
  let musicHits = 0;
  for (const kw of keywords) {
    if (combined.includes(kw)) musicHits += 1;
  }
  if (musicHits === 0) {
    // Strict guard against non-music Wikipedia pages (e.g. "晴天" weather, "曹操" historical figure)
    return -1;
  }
  score += Math.min(6, musicHits * 2);

  return score;
}

async function queryWikipedia(
  wikiLang: 'zh' | 'en',
  searchQuery: string,
  targetEntity: string,
  artistName: string,
): Promise<{ title: string; extract: string; fullurl: string } | null> {
  const host = wikiLang === 'zh' ? 'zh.wikipedia.org' : 'en.wikipedia.org';
  const variantParam = wikiLang === 'zh' ? '&variant=zh-cn' : '';
  const searchUrl = `https://${host}/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(
    searchQuery,
  )}&srlimit=5&utf8=1&format=json${variantParam}`;

  const searchData = await fetchJsonWithTimeout<WikiSearchResponse>(searchUrl, 4000);
  const candidates = searchData?.query?.search ?? [];
  if (candidates.length === 0) return null;

  let best: { pageid: number; title: string; score: number } | null = null;
  for (const cand of candidates) {
    const sc = scoreWikiCandidate(cand, targetEntity, artistName, wikiLang);
    if (sc >= 6 && (!best || sc > best.score)) {
      best = { pageid: cand.pageid, title: cand.title, score: sc };
    }
  }
  if (!best) return null;

  const extractUrl = `https://${host}/w/api.php?action=query&prop=extracts|info&inprop=url&explaintext=1&exchars=2000&pageids=${best.pageid}&utf8=1&format=json${variantParam}`;
  const extractData = await fetchJsonWithTimeout<WikiExtractResponse>(extractUrl, 4500);
  const page = extractData?.query?.pages?.[String(best.pageid)];
  const rawExtract = page?.extract?.trim();
  if (!rawExtract || rawExtract.length < 40) return null;

  // Final verification on full extract: must look like music content and mention artist (when searching song/album)
  const normExtract = normalizeForMatch(rawExtract);
  const normArtist = normalizeForMatch(artistName);
  const keywords = wikiLang === 'zh' ? MUSIC_KEYWORDS_ZH : MUSIC_KEYWORDS_EN;
  const hasMusicSignal = keywords.some((kw) => rawExtract.toLowerCase().includes(kw));
  if (!hasMusicSignal) return null;
  if (
    normArtist &&
    normalizeForMatch(targetEntity) !== normArtist &&
    !normExtract.includes(normArtist) &&
    !normalizeForMatch(best.title).includes(normArtist)
  ) {
    // Allow if artist name has Latin/Chinese alias differences, as long as extract strongly matches music & target
    const normTarget = normalizeForMatch(targetEntity);
    if (!normExtract.includes(normTarget)) return null;
  }

  return {
    title: page?.title || best.title,
    extract: cleanWikiText(rawExtract),
    fullurl:
      page?.fullurl ||
      `https://${host}/wiki/${encodeURIComponent((page?.title || best.title).replace(/\s+/g, '_'))}`,
  };
}

function pickAngleSentences(
  extract: string,
  angle: EditorialLinerAngle,
  wikiLang: 'zh' | 'en',
): { focusedSnippet: string; highlightFact: string | null } {
  const sentences = splitSentences(extract, wikiLang);
  if (sentences.length === 0) {
    return {
      focusedSnippet: trimToCleanClause(extract, wikiLang === 'zh' ? 240 : 420, wikiLang),
      highlightFact: null,
    };
  }

  const pattern =
    angle === 'awards'
      ? AWARD_PATTERNS
      : angle === 'inspiration'
        ? INSPIRATION_PATTERNS
        : angle === 'artist_trivia'
          ? TRIVIA_PATTERNS
          : INSPIRATION_PATTERNS;

  const matched = sentences.filter((s) => pattern.test(s));
  const sep = wikiLang === 'zh' ? '' : ' ';
  const storyBudget = wikiLang === 'zh' ? 250 : 440;
  const factBudget = wikiLang === 'zh' ? 165 : 290;

  // Assemble story strictly from complete sentences (no mid-sentence "..." cuts)
  const chosen: string[] = [];
  let totalLen = 0;
  const tryAddStory = (s: string) => {
    if (chosen.includes(s)) return;
    if (chosen.length === 0) {
      chosen.push(s);
      totalLen = s.length;
      return;
    }
    if (totalLen + sep.length + s.length <= storyBudget && chosen.length < 3) {
      chosen.push(s);
      totalLen += sep.length + s.length;
    }
  };

  for (const s of sentences.slice(0, 2)) {
    tryAddStory(s);
  }
  for (const m of matched) {
    tryAddStory(m);
  }

  // Pick a distinct complete sentence for "Did you know" that isn't already in the main story
  const unused = sentences.filter((s) => !chosen.includes(s));
  const unusedMatched = matched.filter((s) => !chosen.includes(s));
  const factCandidate =
    unusedMatched.find((s) => s.length <= factBudget) ||
    unused.find((s) => s.length <= factBudget) ||
    unusedMatched[0] ||
    unused[0] ||
    null;

  const focusedSnippet =
    chosen.length === 1 && chosen[0]!.length > storyBudget + 60
      ? trimToCleanClause(chosen[0]!, storyBudget, wikiLang)
      : chosen.join(sep);

  const highlightFact = factCandidate
    ? factCandidate.length <= factBudget + 30
      ? factCandidate
      : trimToCleanClause(factCandidate, factBudget, wikiLang)
    : null;

  return {
    focusedSnippet,
    highlightFact,
  };
}

export async function fetchMusicEncyclopediaContext(
  track: DashboardLinerNoteTrackDto,
  desiredAngle: EditorialLinerAngle,
  locale: 'zh' | 'en',
  options: { allowNetworkInTests?: boolean; allowCrossLanguageFallback?: boolean } = {},
): Promise<MusicEncyclopediaHit | null> {
  if (process.env.VITEST === 'true' && !options.allowNetworkInTests) {
    return null;
  }

  const cleanTitle = stripTrackTitleNoise(track.title);
  const cleanAlbum = track.album ? stripTrackTitleNoise(track.album) : '';
  const primaryArtist = (track.artists[0] || '').trim();
  if (!primaryArtist && !cleanTitle) return null;

  const allowCrossLang = Boolean(options.allowCrossLanguageFallback);
  const cacheKey = `${locale}:${allowCrossLang ? 'x' : 'same'}:${desiredAngle}:${cleanTitle.toLowerCase()}:${cleanAlbum.toLowerCase()}:${primaryArtist.toLowerCase()}`;
  const cached = getCache(cacheKey);
  if (cached.found) return cached.hit;

  // Always search ALL attempts in the user's UI language first;
  // only try cross-language wiki when AI is available to translate & synthesize cleanly.
  const wikiOrder: Array<'zh' | 'en'> = allowCrossLang
    ? locale === 'en'
      ? ['en', 'zh']
      : ['zh', 'en']
    : [locale];

  // Build ordered search attempts tailored to the requested editorial angle
  interface SearchAttempt {
    entityKind: 'song' | 'album' | 'artist';
    targetEntity: string;
    queryZh: string;
    queryEn: string;
    resolvedAngle: EditorialLinerAngle;
  }

  const attempts: SearchAttempt[] = [];
  if (desiredAngle === 'album_story') {
    if (cleanAlbum) {
      attempts.push({
        entityKind: 'album',
        targetEntity: cleanAlbum,
        queryZh: `${cleanAlbum} ${primaryArtist} 专辑`,
        queryEn: `"${cleanAlbum}" ${primaryArtist} album`,
        resolvedAngle: 'album_story',
      });
    }
    attempts.push({
      entityKind: 'song',
      targetEntity: cleanTitle,
      queryZh: `${cleanTitle} ${primaryArtist} 歌曲`,
      queryEn: `"${cleanTitle}" ${primaryArtist} song`,
      resolvedAngle: 'inspiration',
    });
    if (primaryArtist) {
      attempts.push({
        entityKind: 'artist',
        targetEntity: primaryArtist,
        queryZh: `${primaryArtist} 歌手`,
        queryEn: `${primaryArtist} musician`,
        resolvedAngle: 'artist_trivia',
      });
    }
  } else if (desiredAngle === 'inspiration' || desiredAngle === 'awards') {
    attempts.push({
      entityKind: 'song',
      targetEntity: cleanTitle,
      queryZh: `${cleanTitle} ${primaryArtist} 歌曲`,
      queryEn: `"${cleanTitle}" ${primaryArtist} song`,
      resolvedAngle: desiredAngle,
    });
    if (cleanAlbum && normalizeForMatch(cleanAlbum) !== normalizeForMatch(cleanTitle)) {
      attempts.push({
        entityKind: 'album',
        targetEntity: cleanAlbum,
        queryZh: `${cleanAlbum} ${primaryArtist} 专辑`,
        queryEn: `"${cleanAlbum}" ${primaryArtist} album`,
        resolvedAngle: desiredAngle === 'awards' ? 'awards' : 'album_story',
      });
    }
    if (primaryArtist) {
      attempts.push({
        entityKind: 'artist',
        targetEntity: primaryArtist,
        queryZh: `${primaryArtist} 歌手`,
        queryEn: `${primaryArtist} musician`,
        resolvedAngle: desiredAngle === 'awards' ? 'awards' : 'artist_trivia',
      });
    }
  } else {
    // artist_trivia
    if (primaryArtist) {
      attempts.push({
        entityKind: 'artist',
        targetEntity: primaryArtist,
        queryZh: `${primaryArtist} 歌手`,
        queryEn: `${primaryArtist} singer`,
        resolvedAngle: 'artist_trivia',
      });
    }
    if (cleanAlbum) {
      attempts.push({
        entityKind: 'album',
        targetEntity: cleanAlbum,
        queryZh: `${cleanAlbum} ${primaryArtist} 专辑`,
        queryEn: `"${cleanAlbum}" ${primaryArtist} album`,
        resolvedAngle: 'album_story',
      });
    }
    attempts.push({
      entityKind: 'song',
      targetEntity: cleanTitle,
      queryZh: `${cleanTitle} ${primaryArtist} 歌曲`,
      queryEn: `"${cleanTitle}" ${primaryArtist} song`,
      resolvedAngle: 'inspiration',
    });
  }

  // Outer loop by wiki language: exhaust song -> album -> artist in the UI language BEFORE any fallback
  for (const wikiLang of wikiOrder) {
    for (const attempt of attempts) {
      const q = wikiLang === 'zh' ? attempt.queryZh : attempt.queryEn;
      const hit = await queryWikipedia(wikiLang, q, attempt.targetEntity, primaryArtist);
      if (!hit) continue;

      // Refine angle if extract strongly highlights awards
      let finalAngle = attempt.resolvedAngle;
      if (desiredAngle === 'awards' && !AWARD_PATTERNS.test(hit.extract)) {
        finalAngle =
          attempt.entityKind === 'album'
            ? 'album_story'
            : attempt.entityKind === 'artist'
              ? 'artist_trivia'
              : 'inspiration';
      }

      const { focusedSnippet, highlightFact } = pickAngleSentences(
        hit.extract,
        finalAngle,
        wikiLang,
      );

      const result: MusicEncyclopediaHit = {
        angle: finalAngle,
        entityKind: attempt.entityKind,
        pageTitle: hit.title,
        extract: truncateClean(hit.extract, 1100),
        focusedSnippet,
        highlightFact,
        sourceName: wikiLang === 'zh' ? '维基百科' : 'Wikipedia',
        sourceUrl: hit.fullurl,
        wikiLang,
      };
      setCache(cacheKey, result);
      return result;
    }
  }

  setCache(cacheKey, null);
  return null;
}

export function synthesizeWebLinerNote(
  track: DashboardLinerNoteTrackDto,
  hit: MusicEncyclopediaHit,
  locale: 'zh' | 'en',
): {
  category: EditorialLinerAngle;
  headline: string;
  story: string;
  funFact: string | null;
  tags: string[];
  sourceName: string;
  sourceUrl: string;
} {
  const primaryArtist = track.artists[0] || (locale === 'en' ? 'Artist' : '歌手');
  const yr = track.releaseYear;
  const cleanTitle = stripTrackTitleNoise(track.title);
  const cleanAlbum = track.album ? stripTrackTitleNoise(track.album) : '';

  let headline: string;
  if (locale === 'en') {
    if (hit.angle === 'awards') {
      headline = `Milestones behind "${cleanTitle}"`;
    } else if (hit.angle === 'artist_trivia') {
      headline = `Spotlight on ${primaryArtist}`;
    } else if (hit.angle === 'album_story' && cleanAlbum) {
      headline = yr ? `Inside "${cleanAlbum}" (${yr})` : `Album notes: ${cleanAlbum}`;
    } else {
      headline = `The story behind "${cleanTitle}"`;
    }
  } else {
    if (hit.angle === 'awards') {
      headline = `关于《${cleanTitle}》的高光时刻`;
    } else if (hit.angle === 'artist_trivia') {
      headline = `关于 ${primaryArtist} 的音乐侧面`;
    } else if (hit.angle === 'album_story' && cleanAlbum) {
      headline = yr ? `${yr} 年专辑《${cleanAlbum}》档案` : `翻开专辑《${cleanAlbum}》`;
    } else {
      headline = `《${cleanTitle}》的创作幕后`;
    }
  }

  const tags: string[] = [];
  if (yr) tags.push(String(yr));
  if (cleanAlbum) tags.push(cleanAlbum);
  tags.push(hit.sourceName);

  return {
    category: hit.angle,
    headline,
    story: hit.focusedSnippet,
    funFact: hit.highlightFact,
    tags: tags.slice(0, 3),
    sourceName: hit.sourceName,
    sourceUrl: hit.sourceUrl,
  };
}
