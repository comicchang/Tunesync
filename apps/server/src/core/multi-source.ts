import type {
  CanonicalTrack,
  Platform,
  RuleSourceInput,
  TrackVersionType,
} from '@tunesync/shared';
import {
  classifyTrackByRules,
  extractTitleVariants,
  normalizeComparable,
} from './classifier/rules.js';
import {
  getArtistAliases,
  hasCjkChars,
  normalizeChineseNumeralsToArabic,
  stringSimilarity,
  titleSimilarity,
} from './matcher.js';

export interface MultiSourceBatch {
  source: RuleSourceInput;
  platform: Platform;
  tracks: CanonicalTrack[];
}

export interface MultiSourceDedupOptions {
  equivAdj?: Map<string, Set<string>>;
  cachedIsrcByKey?: Map<string, string>;
  artistAliases?: Record<string, string[]>;
}

export interface MultiSourceBreakdownItem {
  accountId: string;
  platform: Platform;
  playlistId: string;
  playlistName: string | null;
  rawCount: number;
}

export interface MultiSourceDuplicateItem {
  dropped: CanonicalTrack;
  kept: CanonicalTrack;
  reason: string;
}

export interface MultiSourceDedupResult {
  tracks: CanonicalTrack[];
  crossSourceDedupCount: number;
  sourceBreakdown: MultiSourceBreakdownItem[];
  duplicates: MultiSourceDuplicateItem[];
}

const DUET_RE = /(?:合唱版?|对唱版?|\bduet\b)/i;
const VOCAL_VARIANT_RE =
  /(?:女声版|男声版|童声版|戏腔版|民谣版|摇滚版|吉他版|钢琴版|DJ版|粤语版|国语版|英文版|日语版)/i;

function makeTrackKey(platform: Platform, trackId: string): string {
  return `${platform}:${trackId}`;
}

function normalizeIsrc(isrc: string | null | undefined): string | null {
  if (!isrc) return null;
  const cleaned = isrc.trim().toUpperCase().replace(/[\s-]+/g, '');
  return cleaned.length >= 5 ? cleaned : null;
}

function getEffectiveVersionType(track: CanonicalTrack): TrackVersionType {
  if (track.versionType && track.versionType !== 'UNKNOWN') {
    return track.versionType;
  }
  return classifyTrackByRules(track).versionType;
}

function areVersionTypesCompatible(a: TrackVersionType, b: TrackVersionType): boolean {
  if (a === b) return true;
  if (a === 'UNKNOWN' || b === 'UNKNOWN') return true;
  return false;
}

function hasDistinctEditionConflict(a: CanonicalTrack, b: CanonicalTrack): boolean {
  const aText = `${a.title} ${a.subtitle ?? ''} ${a.album ?? ''}`;
  const bText = `${b.title} ${b.subtitle ?? ''} ${b.album ?? ''}`;

  if (DUET_RE.test(aText) !== DUET_RE.test(bText)) {
    return true;
  }

  const aYue = /粤语|粵語|cantonese/i.test(aText);
  const bYue = /粤语|粵語|cantonese/i.test(bText);
  const aGuo = /国语|國語|mandarin/i.test(aText);
  const bGuo = /国语|國語|mandarin/i.test(bText);
  if ((aYue && bGuo) || (aGuo && bYue)) {
    return true;
  }

  const aVar = aText.match(VOCAL_VARIANT_RE)?.[0]?.toLowerCase() ?? null;
  const bVar = bText.match(VOCAL_VARIANT_RE)?.[0]?.toLowerCase() ?? null;
  if (aVar !== bVar) {
    return true;
  }

  return false;
}

function buildCustomAliasLookup(
  artistAliases?: Record<string, string[]>,
): Map<string, Set<string>> {
  const lookup = new Map<string, Set<string>>();
  if (!artistAliases) return lookup;

  for (const [key, values] of Object.entries(artistAliases)) {
    if (!Array.isArray(values)) continue;
    const rawGroup = [key, ...values].map((v) => v.trim()).filter(Boolean);
    const normMembers = rawGroup.map(normalizeComparable).filter(Boolean);
    if (normMembers.length < 2) continue;

    const merged = new Set<string>(normMembers);
    for (const member of normMembers) {
      const existing = lookup.get(member);
      if (existing) {
        for (const item of existing) merged.add(item);
      }
    }
    for (const member of merged) {
      lookup.set(member, merged);
    }
  }

  return lookup;
}

function expandArtistSet(
  artists: string[],
  customAliasLookup: Map<string, Set<string>>,
): Set<string> {
  const expanded = new Set<string>();
  for (const artist of artists) {
    for (const alias of getArtistAliases(artist)) {
      const norm = normalizeComparable(alias);
      if (!norm) continue;
      expanded.add(norm);
      const customGroup = customAliasLookup.get(norm);
      if (customGroup) {
        for (const ca of customGroup) {
          expanded.add(ca);
        }
      }
    }
  }
  return expanded;
}

function computeArtistOverlap(setA: Set<string>, setB: Set<string>): number {
  if (setA.size === 0 || setB.size === 0) return 0;
  for (const a of setA) {
    if (setB.has(a)) return 1.0;
  }
  let best = 0;
  for (const a of setA) {
    for (const b of setB) {
      const sim = stringSimilarity(a, b);
      if (sim > best) best = sim;
    }
  }
  return best;
}

function collectEquivComponent(
  rootKey: string,
  equivAdj?: Map<string, Set<string>>,
): Set<string> {
  const visited = new Set<string>([rootKey]);
  if (!equivAdj || !equivAdj.has(rootKey)) {
    return visited;
  }
  const queue: string[] = [rootKey];
  let head = 0;
  while (head < queue.length) {
    const curr = queue[head++]!;
    const neighbors = equivAdj.get(curr);
    if (!neighbors) continue;
    for (const next of neighbors) {
      if (!visited.has(next)) {
        visited.add(next);
        queue.push(next);
      }
    }
  }
  return visited;
}

function enrichKeptTrack(kept: CanonicalTrack, dropped: CanonicalTrack): void {
  if (!kept.isrc && dropped.isrc) {
    const norm = normalizeIsrc(dropped.isrc);
    if (norm) {
      kept.isrc = dropped.isrc.trim();
    }
  }
  if (dropped.localizedTitles && Object.keys(dropped.localizedTitles).length > 0) {
    const merged: Record<string, string> = { ...(kept.localizedTitles ?? {}) };
    let changed = false;
    for (const [locale, title] of Object.entries(dropped.localizedTitles)) {
      if (title && !merged[locale]) {
        merged[locale] = title;
        changed = true;
      }
    }
    if (changed) {
      kept.localizedTitles = merged;
    }
  }
}

export function parseExtraSources(json: string | null | undefined): RuleSourceInput[] {
  if (!json || typeof json !== 'string') return [];
  const trimmed = json.trim();
  if (!trimmed) return [];

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];

  const result: RuleSourceInput[] = [];
  const seen = new Set<string>();
  for (const item of parsed) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const accountId = typeof rec.accountId === 'string' ? rec.accountId.trim() : '';
    const playlistId = typeof rec.playlistId === 'string' ? rec.playlistId.trim() : '';
    if (!accountId || !playlistId) continue;

    const dedupKey = `${accountId}::${playlistId}`;
    if (seen.has(dedupKey)) continue;
    seen.add(dedupKey);

    const playlistName =
      typeof rec.playlistName === 'string' && rec.playlistName.trim().length > 0
        ? rec.playlistName.trim()
        : null;
    result.push({
      accountId,
      playlistId,
      playlistName,
    });
  }
  return result;
}

export function getRuleSourceSpecs(rule: {
  sourceAccountId: string;
  sourcePlaylistId: string;
  sourcePlaylistName?: string | null;
  extraSourcesJson?: string | null;
}): RuleSourceInput[] {
  const primary: RuleSourceInput = {
    accountId: rule.sourceAccountId,
    playlistId: rule.sourcePlaylistId,
    playlistName: rule.sourcePlaylistName ?? null,
  };
  const specs: RuleSourceInput[] = [primary];
  const seen = new Set<string>([`${primary.accountId.trim()}::${primary.playlistId.trim()}`]);

  for (const extra of parseExtraSources(rule.extraSourcesJson)) {
    const key = `${extra.accountId.trim()}::${extra.playlistId.trim()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    specs.push(extra);
  }
  return specs;
}

const MAX_TITLE_POSTING_LIST = 400;
const MAX_SHORTLIST_CANDIDATES = 120;

function extractMultiSourceTitleIndexKeys(track: CanonicalTrack): {
  exactNorms: string[];
  tokens: string[];
} {
  const variants = [
    ...extractTitleVariants(track.title),
    ...Object.values(track.localizedTitles ?? {}).flatMap(extractTitleVariants),
  ];
  const exactNorms = new Set<string>();
  const tokens = new Set<string>();

  const addNormKeys = (norm: string) => {
    if (!norm) return;
    exactNorms.add(norm);
    const words = norm.split(' ');
    for (const w of words) {
      if (w.length >= 2) {
        tokens.add(`w:${w.slice(0, 16)}`);
      }
    }
    const compact = norm.replace(/\s+/g, '');
    for (let i = 0; i < compact.length - 1 && i < 24; i++) {
      tokens.add(`b:${compact.slice(i, i + 2)}`);
    }
    if (compact.length > 0 && compact.length <= 4 && hasCjkChars(compact)) {
      for (const ch of compact) {
        tokens.add(`c:${ch}`);
      }
    } else if (compact.length === 1) {
      tokens.add(`c:${compact}`);
    }
  };

  for (const v of variants) {
    const norm = normalizeComparable(v);
    addNormKeys(norm);
    if (/[0-9０-９零〇一二两三四五六七八九十百千万]/.test(v)) {
      const numNorm = normalizeComparable(normalizeChineseNumeralsToArabic(v));
      if (numNorm && numNorm !== norm) {
        addNormKeys(numNorm);
      }
    }
  }

  return {
    exactNorms: [...exactNorms],
    tokens: [...tokens],
  };
}

export function deduplicateMultiSourceTracks(
  batches: MultiSourceBatch[],
  options?: MultiSourceDedupOptions,
): MultiSourceDedupResult {
  const equivAdj = options?.equivAdj;
  const cachedIsrcByKey = options?.cachedIsrcByKey;
  const customAliasLookup = buildCustomAliasLookup(options?.artistAliases);

  const sourceBreakdown: MultiSourceBreakdownItem[] = batches.map((b) => ({
    accountId: b.source.accountId,
    platform: b.platform,
    playlistId: b.source.playlistId,
    playlistName: b.source.playlistName ?? null,
    rawCount: b.tracks.length,
  }));

  interface KeptEntry {
    track: CanonicalTrack;
    versionType: TrackVersionType;
    artistSet: Set<string>;
  }

  const keptEntries: KeptEntry[] = [];
  const keptByTrackKey = new Map<string, KeptEntry>();
  const keptByIsrc = new Map<string, KeptEntry>();
  const keptByNormTitle = new Map<string, KeptEntry[]>();
  const keptByTitleToken = new Map<string, KeptEntry[]>();
  const duplicates: MultiSourceDuplicateItem[] = [];

  const indexKeptEntryTitles = (entry: KeptEntry, keys: { exactNorms: string[]; tokens: string[] }) => {
    for (const norm of keys.exactNorms) {
      let list = keptByNormTitle.get(norm);
      if (!list) {
        list = [];
        keptByNormTitle.set(norm, list);
      }
      if (!list.includes(entry)) list.push(entry);
    }
    for (const tok of keys.tokens) {
      let list = keptByTitleToken.get(tok);
      if (!list) {
        list = [];
        keptByTitleToken.set(tok, list);
      }
      if (!list.includes(entry)) list.push(entry);
    }
  };

  for (const batch of batches) {
    for (const rawTrack of batch.tracks) {
      const trackPlatform = rawTrack.platform ?? batch.platform;
      const trackKey = makeTrackKey(trackPlatform, rawTrack.trackId);
      const equivKeys = collectEquivComponent(trackKey, equivAdj);

      // Gather normalized ISRCs from the track itself, cache, and equivalence component
      const candidateIsrcs = new Set<string>();
      const ownIsrc = normalizeIsrc(rawTrack.isrc);
      if (ownIsrc) candidateIsrcs.add(ownIsrc);
      const cachedOwnIsrc = normalizeIsrc(cachedIsrcByKey?.get(trackKey));
      if (cachedOwnIsrc) candidateIsrcs.add(cachedOwnIsrc);
      for (const ek of equivKeys) {
        const eqIsrc = normalizeIsrc(cachedIsrcByKey?.get(ek));
        if (eqIsrc) candidateIsrcs.add(eqIsrc);
      }

      let matchedEntry: KeptEntry | null = null;
      let matchReason = '';

      // 1. Exact `${platform}:${trackId}` match
      const exactKeyHit = keptByTrackKey.get(trackKey);
      if (exactKeyHit) {
        matchedEntry = exactKeyHit;
        matchReason = `同平台曲目 ID 重复（${trackKey}）`;
      }

      // 2. Exact normalized ISRC match
      if (!matchedEntry && candidateIsrcs.size > 0) {
        for (const isrc of candidateIsrcs) {
          const isrcHit = keptByIsrc.get(isrc);
          if (isrcHit) {
            matchedEntry = isrcHit;
            matchReason = `ISRC 编码一致（${isrc}）`;
            break;
          }
        }
      }

      // 3. Confirmed mapping equivalence graph (BFS / direct check)
      if (!matchedEntry && equivKeys.size > 1) {
        for (const ek of equivKeys) {
          const eqHit = keptByTrackKey.get(ek);
          if (eqHit) {
            matchedEntry = eqHit;
            matchReason = `映射等价图已确认为同一曲目（${ek}）`;
            break;
          }
        }
      }

      // 4. Cross-platform normalized metadata match (shortlisted via title index)
      let candVersion: TrackVersionType | undefined;
      let candArtistSet: Set<string> | undefined;
      let titleKeys: { exactNorms: string[]; tokens: string[] } | undefined;

      if (!matchedEntry) {
        candVersion = getEffectiveVersionType(rawTrack);
        candArtistSet = expandArtistSet(rawTrack.artists, customAliasLookup);
        titleKeys = extractMultiSourceTitleIndexKeys(rawTrack);

        if (keptEntries.length > 0) {
          const candidates: KeptEntry[] = [];
          const seenCandidates = new Set<KeptEntry>();

          for (const norm of titleKeys.exactNorms) {
            const exactList = keptByNormTitle.get(norm);
            if (!exactList) continue;
            for (const entry of exactList) {
              if (!seenCandidates.has(entry)) {
                seenCandidates.add(entry);
                candidates.push(entry);
              }
            }
          }

          const tokenHits = new Map<KeptEntry, number>();
          for (const tok of titleKeys.tokens) {
            const posting = keptByTitleToken.get(tok);
            if (!posting || posting.length > MAX_TITLE_POSTING_LIST) continue;
            for (const entry of posting) {
              if (seenCandidates.has(entry)) continue;
              tokenHits.set(entry, (tokenHits.get(entry) ?? 0) + 1);
            }
          }
          if (tokenHits.size > 0) {
            const sortedFuzzy = Array.from(tokenHits.entries())
              .sort((a, b) => b[1] - a[1])
              .slice(0, MAX_SHORTLIST_CANDIDATES);
            for (const [entry] of sortedFuzzy) {
              candidates.push(entry);
            }
          }

          for (const entry of candidates) {
            if (!areVersionTypesCompatible(entry.versionType, candVersion)) {
              continue;
            }
            if (hasDistinctEditionConflict(entry.track, rawTrack)) {
              continue;
            }
            if (
              entry.track.durationMs &&
              rawTrack.durationMs &&
              Math.abs(entry.track.durationMs - rawTrack.durationMs) > 15_000
            ) {
              continue;
            }

            const tSim = titleSimilarity(entry.track, rawTrack);
            if (tSim < 0.85) continue;

            const aSim = computeArtistOverlap(entry.artistSet, candArtistSet);
            if (aSim < 0.65) continue;

            if (tSim >= 0.88 || aSim >= 0.85) {
              matchedEntry = entry;
              matchReason = `跨源元数据一致（标题 ${Math.round(tSim * 100)}% / 歌手 ${Math.round(aSim * 100)}%）`;
              break;
            }
          }
        }
      }

      if (matchedEntry) {
        const hadNewLocalizedTitles = Boolean(
          rawTrack.localizedTitles && Object.keys(rawTrack.localizedTitles).length > 0,
        );
        enrichKeptTrack(matchedEntry.track, rawTrack);
        if (hadNewLocalizedTitles) {
          indexKeptEntryTitles(matchedEntry, extractMultiSourceTitleIndexKeys(matchedEntry.track));
        }
        // Register dropped track's key and ISRCs against the kept entry for subsequent sources
        if (!keptByTrackKey.has(trackKey)) {
          keptByTrackKey.set(trackKey, matchedEntry);
        }
        for (const isrc of candidateIsrcs) {
          if (!keptByIsrc.has(isrc)) {
            keptByIsrc.set(isrc, matchedEntry);
          }
        }
        duplicates.push({
          dropped: rawTrack,
          kept: matchedEntry.track,
          reason: matchReason,
        });
        continue;
      }

      // Keep a shallow copy so enriching ISRC / localizedTitles never mutates caller inputs
      const keptTrack: CanonicalTrack = {
        ...rawTrack,
        platform: trackPlatform,
        localizedTitles: rawTrack.localizedTitles ? { ...rawTrack.localizedTitles } : undefined,
      };
      const entry: KeptEntry = {
        track: keptTrack,
        versionType: candVersion ?? getEffectiveVersionType(rawTrack),
        artistSet: candArtistSet ?? expandArtistSet(rawTrack.artists, customAliasLookup),
      };
      keptEntries.push(entry);
      keptByTrackKey.set(trackKey, entry);
      for (const isrc of candidateIsrcs) {
        if (!keptByIsrc.has(isrc)) {
          keptByIsrc.set(isrc, entry);
        }
      }
      indexKeptEntryTitles(entry, titleKeys ?? extractMultiSourceTitleIndexKeys(keptTrack));
    }
  }

  return {
    tracks: keptEntries.map((e) => e.track),
    crossSourceDedupCount: duplicates.length,
    sourceBreakdown,
    duplicates,
  };
}
