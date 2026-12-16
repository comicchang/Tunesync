import {
  isVideoPlatform,
  type CanonicalTrack,
  type DiscogsFolderDto,
  type DiscogsFoldersRequest,
  type MatchCandidate,
  type ParsedTransferTrack,
  type Platform,
  type TrackVersionType,
  type TransferCommitRequest,
  type TransferCommitResultDto,
  type TransferExportRequest,
  type TransferExportResultDto,
  type TransferMatchItemDto,
  type TransferMatchRequest,
  type TransferMatchResultDto,
  type TransferParseDiscogsRequest,
  type TransferParseFileRequest,
  type TransferParseLinkRequest,
  type TransferParseResultDto,
  type VideoMatchOptions,
} from '@tunesync/shared';
import type { DbContext } from '../db/index.js';
import type { AdapterRegistry } from '../adapters/index.js';
import { isCurrentUserAdmin } from './user-context.js';
import { RateLimitError } from '../adapters/base.js';
import {
  classifyTrackByRules,
  cleanTrackTitle,
  extractTitleVariants,
  isUnwantedSpamCandidate,
  normalizeComparable,
  resolveVersionPolicy,
} from './classifier/rules.js';
import { rerankWithLlm } from './classifier/llm.js';
import { lookupMusicBrainzRecording } from './classifier/musicbrainz.js';
import {
  DiscogsError,
  listDiscogsFolders as fetchDiscogsFolders,
  parseDiscogsSource,
} from './discogs.js';
import {
  areTitlesMutuallyExclusive,
  artistSimilarity,
  hasCjkChars,
  normalizeChineseNumeralsToArabic,
  titleSimilarity,
} from './matcher.js';
import { cleanVideoTrackForMusicSync, evaluateVideoCandidate } from './video-matcher.js';
import {
  parsePlaylistContent,
  serializeToAppleMusicXml,
  serializeToCsv,
  serializeToM3u8,
  serializeToPlainText,
} from './playlist-formats.js';
import {
  canonicalTracksToTransferTracks,
  parseShareLinkPlaylist,
  ShareLinkParseError,
} from './share-link-parser.js';
import type { SyncService } from './sync-engine.js';

export class PlaylistTransferError extends Error {
  constructor(
    message: string,
    public readonly statusCode: 400 | 401 | 403 | 404 | 422 | 429 | 502 = 400,
  ) {
    super(message);
    this.name = 'PlaylistTransferError';
  }
}

function rethrowFatalPlatformError(err: unknown): void {
  if (err instanceof PlaylistTransferError) {
    throw err;
  }
  if (err instanceof RateLimitError) {
    throw new PlaylistTransferError(err.message, 429);
  }
  const status = (err as { status?: unknown; statusCode?: unknown } | null)?.status ??
    (err as { status?: unknown; statusCode?: unknown } | null)?.statusCode;
  const msg = err instanceof Error ? err.message : String(err);
  if (status === 429 || /\bHTTP\s*429\b|限流|rate limit/i.test(msg)) {
    throw new PlaylistTransferError(msg, 429);
  }
  if (status === 401 || /\bHTTP\s*401\b|Unauthorized|认证失败|凭证已过期|Cookie\s*已失效/i.test(msg)) {
    throw new PlaylistTransferError(msg, 401);
  }
  if (status === 403 || /\bHTTP\s*403\b|Forbidden|权限不足/i.test(msg)) {
    throw new PlaylistTransferError(msg, 403);
  }
}

function isConflictingLiveStudioVersion(a: TrackVersionType, b: TrackVersionType): boolean {
  return (a === 'LIVE' && b === 'STUDIO') || (a === 'STUDIO' && b === 'LIVE');
}

function normalizeIsrc(isrc: string | undefined): string {
  return isrc ? isrc.replace(/[\s-]/g, '').trim().toUpperCase() : '';
}

function durationScore(sourceMs: number | undefined, candMs: number | undefined): number {
  if (!sourceMs || !candMs) return 0.7;
  const diffSec = Math.abs(sourceMs - candMs) / 1000;
  if (diffSec <= 4) return 1.0;
  if (diffSec <= 10) return 0.88;
  if (diffSec <= 25) return 0.6;
  return 0.2;
}

function versionPreferenceScore(
  desired: TrackVersionType | 'ANY',
  actual: TrackVersionType,
): number {
  if (desired === 'ANY') return 0.85;
  if (actual === desired) return 1.0;
  if (desired === 'STUDIO' && actual === 'ACOUSTIC') return 0.55;
  if (actual === 'STUDIO' || actual === 'LIVE') return 0.45;
  return 0.15;
}

function toPseudoCanonicalTrack(
  input: ParsedTransferTrack,
  fallbackPlatform: Platform,
): CanonicalTrack {
  return {
    platform: input.sourcePlatform ?? fallbackPlatform,
    trackId: input.sourceTrackId ?? `transfer-${input.index}`,
    title: input.title,
    artists: input.artists,
    ...(input.album ? { album: input.album } : {}),
    ...(input.durationMs ? { durationMs: input.durationMs } : {}),
    ...(input.isrc ? { isrc: input.isrc } : {}),
    ...(input.externalUrl ? { externalUrl: input.externalUrl } : {}),
  };
}

interface IndexedExistingTrack {
  track: CanonicalTrack;
  versionType: TrackVersionType;
}

interface ExistingTrackIndex {
  entries: IndexedExistingTrack[];
  byTrackId: Map<string, CanonicalTrack>;
  byIsrc: Map<string, CanonicalTrack>;
  byNormTitle: Map<string, IndexedExistingTrack[]>;
  byTitleToken: Map<string, IndexedExistingTrack[]>;
}

const TRANSFER_MAX_POSTING_LIST = 400;
const TRANSFER_MAX_SHORTLIST = 120;

function extractTransferTitleIndexKeys(track: CanonicalTrack): {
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
    for (const w of norm.split(' ')) {
      if (w.length >= 2) tokens.add(`w:${w.slice(0, 16)}`);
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
      if (numNorm && numNorm !== norm) addNormKeys(numNorm);
    }
  }

  return {
    exactNorms: [...exactNorms],
    tokens: [...tokens],
  };
}

function buildExistingTrackIndex(existingTracks: CanonicalTrack[]): ExistingTrackIndex {
  const entries: IndexedExistingTrack[] = [];
  const byTrackId = new Map<string, CanonicalTrack>();
  const byIsrc = new Map<string, CanonicalTrack>();
  const byNormTitle = new Map<string, IndexedExistingTrack[]>();
  const byTitleToken = new Map<string, IndexedExistingTrack[]>();

  for (const existing of existingTracks) {
    if (existing.availability === 'UNAVAILABLE') continue;

    if (!byTrackId.has(existing.trackId)) {
      byTrackId.set(existing.trackId, existing);
    }
    const normIsrc = normalizeIsrc(existing.isrc);
    if (normIsrc && !byIsrc.has(normIsrc)) {
      byIsrc.set(normIsrc, existing);
    }

    const entry: IndexedExistingTrack = {
      track: existing,
      versionType: classifyTrackByRules(existing).versionType,
    };
    entries.push(entry);

    const { exactNorms, tokens } = extractTransferTitleIndexKeys(existing);
    for (const norm of exactNorms) {
      let list = byNormTitle.get(norm);
      if (!list) {
        list = [];
        byNormTitle.set(norm, list);
      }
      list.push(entry);
    }
    for (const tok of tokens) {
      let list = byTitleToken.get(tok);
      if (!list) {
        list = [];
        byTitleToken.set(tok, list);
      }
      list.push(entry);
    }
  }

  return {
    entries,
    byTrackId,
    byIsrc,
    byNormTitle,
    byTitleToken,
  };
}

function findMatchingExistingTrack(
  input: ParsedTransferTrack,
  pseudoTrack: CanonicalTrack,
  targetPlatform: Platform,
  index: ExistingTrackIndex,
): CanonicalTrack | null {
  if (input.sourcePlatform === targetPlatform && input.sourceTrackId) {
    const idHit = index.byTrackId.get(input.sourceTrackId);
    if (idHit) return idHit;
  }

  const inputIsrc = normalizeIsrc(input.isrc);
  if (inputIsrc) {
    const isrcHit = index.byIsrc.get(inputIsrc);
    if (isrcHit) return isrcHit;
  }

  if (index.entries.length === 0) return null;

  const inputVersion = classifyTrackByRules(pseudoTrack).versionType;
  const { exactNorms, tokens } = extractTransferTitleIndexKeys(pseudoTrack);

  const candidates: IndexedExistingTrack[] = [];
  const seen = new Set<IndexedExistingTrack>();

  for (const norm of exactNorms) {
    const list = index.byNormTitle.get(norm);
    if (!list) continue;
    for (const entry of list) {
      if (!seen.has(entry)) {
        seen.add(entry);
        candidates.push(entry);
      }
    }
  }

  const tokenHits = new Map<IndexedExistingTrack, number>();
  for (const tok of tokens) {
    const posting = index.byTitleToken.get(tok);
    if (!posting || posting.length > TRANSFER_MAX_POSTING_LIST) continue;
    for (const entry of posting) {
      if (seen.has(entry)) continue;
      tokenHits.set(entry, (tokenHits.get(entry) ?? 0) + 1);
    }
  }
  if (tokenHits.size > 0) {
    const sorted = Array.from(tokenHits.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, TRANSFER_MAX_SHORTLIST);
    for (const [entry] of sorted) {
      candidates.push(entry);
    }
  }

  for (const entry of candidates) {
    if (isConflictingLiveStudioVersion(inputVersion, entry.versionType)) {
      continue;
    }

    const sTitle = titleSimilarity(pseudoTrack, entry.track);
    if (sTitle < 0.85) continue;

    if (input.artists.length === 0) {
      if (sTitle >= 0.95) {
        return entry.track;
      }
    } else {
      const sArtist = artistSimilarity(input.artists, entry.track.artists);
      if (sArtist >= 0.6) {
        return entry.track;
      }
    }
  }

  return null;
}

function sanitizeExportFileName(name: string, ext: string): string {
  const cleaned = name
    .replace(/[\\/:*?"<>|\r\n]+/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);
  const base = cleaned || 'tunesync-playlist';
  return base.toLowerCase().endsWith(`.${ext}`) ? base : `${base}.${ext}`;
}

function isPublicOnlyAccount(platform: Platform, authMode: string): boolean {
  return (
    (platform === 'qqmusic' ||
      platform === 'netease' ||
      platform === 'youtube_music' ||
      platform === 'deezer' ||
      platform === 'bilibili' ||
      platform === 'youtube') &&
    authMode === 'public_only'
  );
}

export class PlaylistTransferService {
  constructor(
    private readonly ctx: DbContext,
    private readonly adapters: AdapterRegistry,
    private readonly syncService: SyncService,
  ) {}

  parseFile(req: TransferParseFileRequest): TransferParseResultDto {
    const parsed = parsePlaylistContent({
      content: req.content,
      fileName: req.fileName,
      format: req.format,
      textOrder: req.textOrder,
      xmlPlaylistName: req.xmlPlaylistName,
    });

    if (parsed.tracks.length === 0) {
      throw new PlaylistTransferError(
        '未从文件内容中解析到任何有效曲目，请检查格式或切换文本顺序后重试',
        400,
      );
    }

    return {
      sourceType: 'file',
      detectedFormat: parsed.detectedFormat,
      detectedPlatform: parsed.detectedFormat === 'xml' ? 'apple_music' : null,
      playlistName: parsed.playlistName,
      tracks: parsed.tracks,
      ...(parsed.availablePlaylists ? { availablePlaylists: parsed.availablePlaylists } : {}),
      warnings: parsed.warnings,
    };
  }

  async parseLink(req: TransferParseLinkRequest): Promise<TransferParseResultDto> {
    try {
      return await parseShareLinkPlaylist(this.ctx, this.syncService, this.adapters, req.url);
    } catch (err) {
      if (err instanceof ShareLinkParseError) {
        throw new PlaylistTransferError(err.message, err.statusCode);
      }
      throw new PlaylistTransferError(
        `解析分享链接失败: ${err instanceof Error ? err.message : String(err)}`,
        502,
      );
    }
  }

  async listDiscogsFolders(req: DiscogsFoldersRequest): Promise<DiscogsFolderDto[]> {
    const saved = isCurrentUserAdmin() ? this.syncService.getDiscogsSettings() : null;
    const username = req.username?.trim() || saved?.username || '';
    const token = req.token?.trim() || saved?.token;
    try {
      return await fetchDiscogsFolders(username, token);
    } catch (err) {
      if (err instanceof DiscogsError) {
        throw new PlaylistTransferError(err.message, err.statusCode);
      }
      throw new PlaylistTransferError(
        `读取 Discogs 收藏夹列表失败: ${err instanceof Error ? err.message : String(err)}`,
        502,
      );
    }
  }

  async parseDiscogs(req: TransferParseDiscogsRequest): Promise<TransferParseResultDto> {
    const saved = isCurrentUserAdmin() ? this.syncService.getDiscogsSettings() : null;
    const effectiveUsername = req.username?.trim() || saved?.username || undefined;
    try {
      return await parseDiscogsSource(
        {
          ...req,
          ...(effectiveUsername ? { username: effectiveUsername } : {}),
        },
        saved?.token,
      );
    } catch (err) {
      if (err instanceof DiscogsError) {
        throw new PlaylistTransferError(err.message, err.statusCode);
      }
      throw new PlaylistTransferError(
        `解析 Discogs 唱片库失败: ${err instanceof Error ? err.message : String(err)}`,
        502,
      );
    }
  }

  async matchTransferTracks(req: TransferMatchRequest): Promise<TransferMatchResultDto> {
    let targetAccount;
    try {
      targetAccount = this.syncService.loadAccountContext(req.targetAccountId);
    } catch {
      throw new PlaylistTransferError('目标平台账号不存在', 404);
    }

    const adapter = this.adapters.get(targetAccount.platform);
    const targetPlaylistId = req.targetPlaylistId?.trim() || null;
    const versionPolicy = req.versionPolicy ?? 'PREFER_STUDIO';
    const aiSettings = this.syncService.getAiSettings();
    const aiEnabled = aiSettings.mode !== 'disabled';
    let aiUsedCount = 0;
    let consecutiveAiFailures = 0;
    const MAX_CONSECUTIVE_AI_FAILURES = 3;

    let existingTracks: CanonicalTrack[] = [];
    const existingTrackIdSet = new Set<string>();
    if (targetPlaylistId) {
      try {
        existingTracks = await adapter.getPlaylistTracks(targetAccount, targetPlaylistId);
        for (const t of existingTracks) {
          if (t.availability !== 'UNAVAILABLE') {
            existingTrackIdSet.add(t.trackId);
          }
        }
      } catch (err) {
        rethrowFatalPlatformError(err);
        existingTracks = [];
      }
    }

    // Pass 1: Detect tracks already in the target playlist BEFORE searching (saves API quota)
    const existingTrackIndex =
      existingTracks.length > 0 ? buildExistingTrackIndex(existingTracks) : null;
    const workingTracks: ParsedTransferTrack[] = req.tracks.map((t) => ({ ...t }));
    const itemSlots: Array<TransferMatchItemDto | null> = new Array(workingTracks.length).fill(null);
    const pendingIndices: number[] = [];

    for (let i = 0; i < workingTracks.length; i++) {
      const input = workingTracks[i]!;
      const pseudoTrack = toPseudoCanonicalTrack(input, targetAccount.platform);

      if (existingTrackIndex) {
        const matchedExisting = findMatchingExistingTrack(
          input,
          pseudoTrack,
          targetAccount.platform,
          existingTrackIndex,
        );
        if (matchedExisting) {
          const cls = classifyTrackByRules(matchedExisting);
          const existingCandidate: MatchCandidate = {
            track: {
              ...matchedExisting,
              versionType: cls.versionType,
              versionConfidence: cls.confidence,
              classifierSource: cls.source,
            },
            score: 1,
            versionType: cls.versionType,
            classifierSource: cls.source,
            reason: '目标歌单中已存在该曲目',
            alreadyInTargetPlaylist: true,
          };
          itemSlots[i] = {
            input,
            status: 'ALREADY_EXISTS',
            selectedCandidate: existingCandidate,
            candidates: [existingCandidate],
            reason: '目标歌单中已存在该曲目，跳过重复搜索与写入',
          };
          continue;
        }
      }

      pendingIndices.push(i);
    }

    // Optional MusicBrainz ISRC enrichment for remaining tracks missing an ISRC
    const mbSettings = this.syncService.getMusicBrainzSettings();
    let musicBrainzEnrichedCount = 0;
    if (mbSettings.enabled && mbSettings.enrichMissingIsrc) {
      for (const idx of pendingIndices) {
        const track = workingTracks[idx]!;
        if (normalizeIsrc(track.isrc)) continue;
        const mbInfo = await lookupMusicBrainzRecording({
          title: track.title,
          artists: track.artists,
          album: track.album,
          durationMs: track.durationMs,
        });
        if (mbInfo?.isrc) {
          track.isrc = mbInfo.isrc;
          musicBrainzEnrichedCount++;
        }
      }
    }

    // Batch prefetch ISRC lookups for remaining tracks that provide an ISRC
    const remainingIsrcs = [
      ...new Set(
        pendingIndices
          .map((idx) => normalizeIsrc(workingTracks[idx]?.isrc))
          .filter(Boolean),
      ),
    ];
    let isrcMap = new Map<string, CanonicalTrack[]>();
    if (remainingIsrcs.length > 0) {
      try {
        isrcMap = await adapter.searchByIsrc(targetAccount, remainingIsrcs);
      } catch (err) {
        rethrowFatalPlatformError(err);
        isrcMap = new Map();
      }
    }

    // Pass 2: Search and score remaining tracks
    for (const idx of pendingIndices) {
      const input = workingTracks[idx]!;
      const pseudoTrack = toPseudoCanonicalTrack(input, targetAccount.platform);
      const sourceCls = classifyTrackByRules(pseudoTrack);
      const { desiredVersion } = resolveVersionPolicy(versionPolicy, sourceCls.versionType);

      const candidateMap = new Map<string, CanonicalTrack>();
      let usedIsrcHit = false;
      const normIsrc = normalizeIsrc(input.isrc);

      if (normIsrc) {
        const isrcHits = isrcMap.get(normIsrc) ?? [];
        for (const hit of isrcHits) {
          if (hit.availability !== 'UNAVAILABLE') {
            candidateMap.set(hit.trackId, hit);
          }
        }
        if (candidateMap.size > 0) {
          usedIsrcHit = true;
        }
      }

      const cleanedTitle = cleanTrackTitle(input.title) || input.title;
      const primaryArtist = input.artists[0] ?? '';
      const rawQuery = `${cleanedTitle} ${primaryArtist}`.trim() || input.title;

      // Only run text search if ISRC did not already yield a clean hit matching desired version
      const isrcHasDesired =
        usedIsrcHit &&
        [...candidateMap.values()].some((cand) => {
          const cls = classifyTrackByRules(cand);
          return desiredVersion === 'ANY' || cls.versionType === desiredVersion;
        });

      const targetIsVideo = isVideoPlatform(targetAccount.platform);
      const effectiveVideoOptions: VideoMatchOptions | undefined = targetIsVideo
        ? {
            contentMode: req.videoOptions?.contentMode ?? 'STUDIO_AUDIO',
            preferOfficialLabels: req.videoOptions?.preferOfficialLabels ?? true,
            preferredCreators: req.videoOptions?.preferredCreators ?? [],
            blockedCreators: req.videoOptions?.blockedCreators ?? [],
            strictCreatorsOnly: req.videoOptions?.strictCreatorsOnly ?? false,
            preferSinglePart: req.videoOptions?.preferSinglePart ?? true,
            minQuality: req.videoOptions?.minQuality ?? 'HD_720P',
          }
        : undefined;

      if (!isrcHasDesired) {
        try {
          const searchResults = await adapter.searchTracks(targetAccount, {
            title: cleanedTitle,
            artists: input.artists,
            rawQuery,
            limit: 10,
            ...(effectiveVideoOptions ? { videoOptions: effectiveVideoOptions } : {}),
          });
          for (const cand of searchResults) {
            if (cand.availability !== 'UNAVAILABLE' && !candidateMap.has(cand.trackId)) {
              candidateMap.set(cand.trackId, cand);
            }
          }
        } catch (err) {
          rethrowFatalPlatformError(err);
          // Proceed with any ISRC candidates collected so far
        }

        if (candidateMap.size === 0 && primaryArtist && cleanedTitle.length >= 2) {
          try {
            const titleOnlyResults = await adapter.searchTracks(targetAccount, {
              title: cleanedTitle,
              artists: [],
              rawQuery: cleanedTitle,
              limit: 10,
              ...(effectiveVideoOptions ? { videoOptions: effectiveVideoOptions } : {}),
            });
            for (const cand of titleOnlyResults) {
              if (cand.availability !== 'UNAVAILABLE' && !candidateMap.has(cand.trackId)) {
                candidateMap.set(cand.trackId, cand);
              }
            }
          } catch (err) {
            rethrowFatalPlatformError(err);
            // Best-effort fallback
          }
        }
      }

      const scoredEntries: Array<{
        candidate: MatchCandidate;
        sTitle: number;
        isrcMatched: boolean;
      }> = [];

      for (const cand of candidateMap.values()) {
        const videoEval = targetIsVideo
          ? evaluateVideoCandidate(pseudoTrack, cand, effectiveVideoOptions)
          : null;
        if (
          videoEval &&
          (videoEval.rejectedByStrictCreators ||
            videoEval.rejectedByBlockedCreator ||
            videoEval.rejectedByDurationMismatch)
        ) {
          continue;
        }

        const cleanedVideoCand = targetIsVideo
          ? cleanVideoTrackForMusicSync(cand, {
              pairedTitle: pseudoTrack.title,
              pairedArtists: pseudoTrack.artists,
            })
          : null;

        const rawCls = classifyTrackByRules(cand);
        const cls =
          targetIsVideo && videoEval?.inferredLive && rawCls.versionType === 'STUDIO'
            ? {
                ...rawCls,
                versionType: 'LIVE' as const,
                reason: '视频标题/标签命中现场演出特征',
              }
            : rawCls;
        const isrcMatched =
          usedIsrcHit && Boolean(normIsrc) && normalizeIsrc(cand.isrc) === normIsrc;

        if (!isrcMatched && isUnwantedSpamCandidate(pseudoTrack, cand, cls.versionType)) {
          continue;
        }

        let sTitle = isrcMatched ? 1.0 : titleSimilarity(pseudoTrack, cand);
        if (!isrcMatched && cleanedVideoCand) {
          sTitle = Math.max(sTitle, titleSimilarity(pseudoTrack, cleanedVideoCand));
        }

        let sArtist =
          input.artists.length > 0 ? artistSimilarity(input.artists, cand.artists) : 0.7;
        if (targetIsVideo && cleanedVideoCand && input.artists.length > 0) {
          sArtist = Math.max(sArtist, artistSimilarity(input.artists, cleanedVideoCand.artists));
          if (sArtist < 0.85) {
            const lowerTitle = cand.title.toLowerCase();
            const foundInTitle = input.artists.some(
              (a) => a.trim().length >= 2 && lowerTitle.includes(a.trim().toLowerCase()),
            );
            if (foundInTitle) {
              sArtist = Math.max(sArtist, 0.94);
            }
          }
        }

        const sDur = durationScore(input.durationMs, cand.durationMs);
        const sVer = versionPreferenceScore(desiredVersion, cls.versionType);

        const artistPenalty =
          !isrcMatched && input.artists.length > 0 && sArtist < 0.35 ? 0.3 : 0;
        const titlePenalty = !isrcMatched && sTitle < 0.45 ? 0.45 : 0;

        let totalScore = Math.max(
          0,
          Math.min(
            1,
            0.38 * sTitle +
              0.32 * sArtist +
              0.15 * sDur +
              0.15 * sVer -
              artistPenalty -
              titlePenalty +
              (videoEval?.delta ?? 0),
          ),
        );
        if (!isrcMatched && sTitle === 0) {
          totalScore = Math.min(totalScore, 0.15);
        }

        const reasonParts: string[] = [];
        if (isrcMatched) {
          reasonParts.push('ISRC 精确命中');
        } else {
          reasonParts.push(
            `标题 ${(sTitle * 100).toFixed(0)}% / 歌手 ${(sArtist * 100).toFixed(0)}%`,
          );
        }
        reasonParts.push(`版本=${cls.versionType}`);
        if (videoEval && videoEval.reasons.length > 0) {
          reasonParts.push(...videoEval.reasons.slice(0, 3));
        }

        const alreadyInTarget = targetPlaylistId
          ? existingTrackIdSet.has(cand.trackId)
          : undefined;

        scoredEntries.push({
          sTitle,
          isrcMatched,
          candidate: {
            track: {
              ...cand,
              versionType: cls.versionType,
              versionConfidence: cls.confidence,
              classifierSource: cls.source,
            },
            score: Number(totalScore.toFixed(3)),
            versionType: cls.versionType,
            classifierSource: cls.source,
            reason: reasonParts.join(' · '),
            ...(alreadyInTarget !== undefined ? { alreadyInTargetPlaylist: alreadyInTarget } : {}),
          },
        });
      }

      scoredEntries.sort((a, b) => b.candidate.score - a.candidate.score);
      const topEntries = scoredEntries.slice(0, 5);
      let topCandidates = topEntries.map((e) => e.candidate);
      let topEntry = topEntries[0];

      const isRuleHighConfidence = Boolean(
        topEntry &&
          (topEntry.candidate.alreadyInTargetPlaylist ||
            topEntry.isrcMatched ||
            topEntry.candidate.score >= 0.88),
      );

      if (
        aiEnabled &&
        consecutiveAiFailures < MAX_CONSECUTIVE_AI_FAILURES &&
        topEntries.length > 0 &&
        !isRuleHighConfidence
      ) {
        const aiResult = await rerankWithLlm({
          settings: aiSettings,
          sourceTrack: pseudoTrack,
          policy: versionPolicy,
          desiredVersion,
          candidates: topCandidates.map((c) => c.track),
        });

        if (!aiResult) {
          consecutiveAiFailures++;
        } else {
          consecutiveAiFailures = 0;
          for (const cv of aiResult.candidateVersions) {
            const cand = topCandidates[cv.index];
            if (!cand) continue;
            cand.versionType = cv.versionType;
            cand.classifierSource = 'LLM';
            cand.track.versionType = cv.versionType;
            cand.track.classifierSource = 'LLM';
            if (cv.isCoverOrKaraoke) {
              cand.score = Math.min(cand.score, 0.2);
              cand.reason = `AI 判定为翻唱/伴奏 · ${cand.reason}`;
            }
          }

          // Capture LLM's selected entry before re-sorting by updated scores
          const pickedEntry =
            aiResult.selectedCandidateIndex >= 0
              ? topEntries[aiResult.selectedCandidateIndex]
              : undefined;

          // Re-sort candidates so runner-ups rise above cover/karaoke-penalized entries
          topEntries.sort((a, b) => b.candidate.score - a.candidate.score);
          topCandidates = topEntries.map((e) => e.candidate);
          topEntry = topEntries[0];

          if (pickedEntry && aiResult.confidence >= 0.7) {
            aiUsedCount++;
            if (
              !pickedEntry.isrcMatched &&
              areTitlesMutuallyExclusive(pseudoTrack, pickedEntry.candidate.track)
            ) {
              itemSlots[idx] = {
                input,
                status: 'NEEDS_REVIEW',
                selectedCandidate: null,
                candidates: topCandidates,
                reason: `AI 候选「${pickedEntry.candidate.track.title}」与源曲目歌名明显不同，已拦截防误匹配`,
                aiReranked: true,
              };
              continue;
            }

            const boostedScore = Number(
              Math.max(pickedEntry.candidate.score, aiResult.confidence).toFixed(3),
            );
            const aiReasonText = aiResult.reason?.trim()
              ? `AI 识别：${aiResult.reason.trim()}`
              : 'AI 识别匹配';

            pickedEntry.candidate.score = boostedScore;
            pickedEntry.candidate.classifierSource = 'LLM';
            pickedEntry.candidate.track.classifierSource = 'LLM';
            pickedEntry.candidate.reason = `${aiReasonText} · ${pickedEntry.candidate.reason}`;

            topEntries.sort((a, b) => b.candidate.score - a.candidate.score);
            topCandidates = topEntries.map((e) => e.candidate);
            topEntry = topEntries[0];

            if (pickedEntry.candidate.alreadyInTargetPlaylist) {
              itemSlots[idx] = {
                input,
                status: 'ALREADY_EXISTS',
                selectedCandidate: pickedEntry.candidate,
                candidates: topCandidates,
                reason: `目标歌单中已存在匹配曲目（${aiReasonText}）`,
                aiReranked: true,
              };
            } else {
              itemSlots[idx] = {
                input,
                status: aiResult.confidence >= 0.75 ? 'MATCHED' : 'NEEDS_REVIEW',
                selectedCandidate: pickedEntry.candidate,
                candidates: topCandidates,
                reason: aiReasonText,
                aiReranked: true,
              };
            }
            continue;
          } else if (aiResult.selectedCandidateIndex === -1 && aiResult.confidence >= 0.75) {
            aiUsedCount++;
            const aiReasonText = aiResult.reason?.trim()
              ? `AI 排除：${aiResult.reason.trim()}`
              : 'AI 排除：候选均不匹配';
            itemSlots[idx] = {
              input,
              status: topEntry && topEntry.candidate.score >= 0.45 ? 'NEEDS_REVIEW' : 'NOT_FOUND',
              selectedCandidate: null,
              candidates: topCandidates,
              reason: aiReasonText,
              aiReranked: true,
            };
            continue;
          }
        }
      }

      if (!topEntry) {
        itemSlots[idx] = {
          input,
          status: 'NOT_FOUND',
          selectedCandidate: null,
          candidates: [],
          reason: '目标平台未找到匹配曲目',
        };
      } else if (topEntry.candidate.alreadyInTargetPlaylist) {
        itemSlots[idx] = {
          input,
          status: 'ALREADY_EXISTS',
          selectedCandidate: topEntry.candidate,
          candidates: topCandidates,
          reason: '匹配结果已存在于目标歌单中',
        };
      } else if (
        topEntry.candidate.score < 0.45 ||
        (!topEntry.isrcMatched && topEntry.sTitle < 0.35)
      ) {
        itemSlots[idx] = {
          input,
          status: 'NOT_FOUND',
          selectedCandidate: null,
          candidates: topCandidates,
          reason: `最高候选匹配度过低 (${Math.round(topEntry.candidate.score * 100)}%)，未自动选中`,
        };
      } else if (topEntry.candidate.score >= 0.72) {
        itemSlots[idx] = {
          input,
          status: 'MATCHED',
          selectedCandidate: topEntry.candidate,
          candidates: topCandidates,
          reason: topEntry.candidate.reason,
        };
      } else {
        itemSlots[idx] = {
          input,
          status: 'NEEDS_REVIEW',
          selectedCandidate: topEntry.candidate,
          candidates: topCandidates,
          reason: `匹配度中等 (${Math.round(topEntry.candidate.score * 100)}%)，建议人工确认版本`,
        };
      }
    }

    const items = itemSlots.filter((item): item is TransferMatchItemDto => item !== null);
    let matched = 0;
    let alreadyExists = 0;
    let needsReview = 0;
    let notFound = 0;

    for (const item of items) {
      if (item.status === 'MATCHED') matched++;
      else if (item.status === 'ALREADY_EXISTS') alreadyExists++;
      else if (item.status === 'NEEDS_REVIEW') needsReview++;
      else notFound++;
    }

    return {
      targetAccountId: targetAccount.id,
      targetPlatform: targetAccount.platform,
      targetPlaylistId,
      aiMode: aiSettings.mode,
      aiUsedCount,
      musicBrainzEnrichedCount,
      summary: {
        total: items.length,
        matched,
        alreadyExists,
        needsReview,
        notFound,
      },
      items,
    };
  }

  async commitTransferTracks(req: TransferCommitRequest): Promise<TransferCommitResultDto> {
    let targetAccount;
    try {
      targetAccount = this.syncService.loadAccountContext(req.targetAccountId);
    } catch {
      throw new PlaylistTransferError('目标平台账号不存在', 404);
    }

    if (isPublicOnlyAccount(targetAccount.platform, targetAccount.authMode)) {
      throw new PlaylistTransferError(
        '当前目标账号为公开只读模式，无法写入歌单，请先在账号管理中配置完整登录凭证',
        400,
      );
    }

    const adapter = this.adapters.get(targetAccount.platform);
    let targetPlaylistId = req.targetPlaylistId?.trim() || '';
    const createPlaylistName = req.createPlaylistName?.trim() || '';

    if (!targetPlaylistId && !createPlaylistName) {
      throw new PlaylistTransferError('请选择已有目标歌单或输入新建歌单名称', 400);
    }

    const uniqueTrackIds = [...new Set(req.trackIds.map((id) => id.trim()).filter(Boolean))];
    if (uniqueTrackIds.length === 0) {
      throw new PlaylistTransferError('待写入曲目列表不能为空', 400);
    }

    let targetPlaylistName = targetPlaylistId;
    let createdPlaylist = false;
    let initialInsertedCount = 0;

    if (!targetPlaylistId && createPlaylistName) {
      if (!adapter.createPlaylist) {
        throw new PlaylistTransferError(
          '当前平台暂不支持自动新建歌单，请先在平台内建好歌单后选择写入已有歌单',
          400,
        );
      }
      const initialBatch = uniqueTrackIds.slice(0, 50);
      const created = await adapter.createPlaylist(targetAccount, {
        name: createPlaylistName,
        initialTrackIds: initialBatch,
      });
      targetPlaylistId = created.id;
      targetPlaylistName = created.name || createPlaylistName;
      createdPlaylist = true;
      if (targetAccount.platform === 'plex') {
        initialInsertedCount = initialBatch.length;
      }
    }

    let existingIds = new Set<string>();
    if (!createdPlaylist) {
      try {
        const existingTracks = await adapter.getPlaylistTracks(targetAccount, targetPlaylistId);
        existingIds = new Set(existingTracks.map((t) => t.trackId));
      } catch {
        existingIds = new Set();
      }
    }

    const toAdd = uniqueTrackIds.filter((id) => !existingIds.has(id));
    const skippedExistingCount = uniqueTrackIds.length - toAdd.length;
    const remainingToAdd =
      createdPlaylist && initialInsertedCount > 0 ? toAdd.slice(initialInsertedCount) : toAdd;

    if (remainingToAdd.length > 0) {
      await adapter.addTracks(targetAccount, targetPlaylistId, remainingToAdd);
    }

    let message: string;
    if (createdPlaylist) {
      message = `已新建歌单「${targetPlaylistName}」并成功写入 ${toAdd.length} 首曲目`;
    } else if (toAdd.length === 0) {
      message = '所选曲目已全部存在于目标歌单中，已跳过重复写入';
    } else if (skippedExistingCount > 0) {
      message = `已成功写入 ${toAdd.length} 首曲目，自动跳过 ${skippedExistingCount} 首目标歌单已存在曲目`;
    } else {
      message = `已成功写入 ${toAdd.length} 首曲目到目标歌单`;
    }

    return {
      targetAccountId: targetAccount.id,
      targetPlatform: targetAccount.platform,
      targetPlaylistId,
      targetPlaylistName,
      addedCount: toAdd.length,
      skippedExistingCount,
      createdPlaylist,
      message,
    };
  }

  async exportPlaylist(req: TransferExportRequest): Promise<TransferExportResultDto> {
    let tracks: ParsedTransferTrack[];
    let playlistName = req.playlistName?.trim() || '';

    if (req.tracks && req.tracks.length > 0) {
      tracks = req.tracks;
      playlistName = playlistName || 'tunesync-playlist';
    } else if (req.accountId?.trim() && req.playlistId?.trim()) {
      let account;
      try {
        account = this.syncService.loadAccountContext(req.accountId.trim());
      } catch {
        throw new PlaylistTransferError('指定的平台账号不存在', 404);
      }
      const adapter = this.adapters.get(account.platform);
      const rawTracks = await adapter.getPlaylistTracks(account, req.playlistId.trim());
      const shouldCleanVideo =
        isVideoPlatform(account.platform) && req.cleanVideoTitles !== false;
      const canonicalTracks = shouldCleanVideo
        ? rawTracks.map((t) => cleanVideoTrackForMusicSync(t))
        : rawTracks;
      tracks = canonicalTracksToTransferTracks(canonicalTracks);
      playlistName = playlistName || `playlist-${req.playlistId.trim()}`;
    } else {
      throw new PlaylistTransferError(
        '请提供待导出的曲目列表，或指定平台账号 (accountId) 与歌单 ID (playlistId)',
        400,
      );
    }

    let content: string;
    let mimeType: string;
    let ext: string;

    if (req.format === 'm3u8') {
      content = serializeToM3u8(tracks, playlistName);
      mimeType = 'audio/x-mpegurl; charset=utf-8';
      ext = 'm3u8';
    } else if (req.format === 'xml') {
      content = serializeToAppleMusicXml(tracks, playlistName);
      mimeType = 'application/xml; charset=utf-8';
      ext = 'xml';
    } else if (req.format === 'csv') {
      content = serializeToCsv(tracks);
      mimeType = 'text/csv; charset=utf-8';
      ext = 'csv';
    } else {
      content = serializeToPlainText(tracks, req.textOrder ?? 'title_artist');
      mimeType = 'text/plain; charset=utf-8';
      ext = 'txt';
    }

    return {
      fileName: sanitizeExportFileName(playlistName, ext),
      mimeType,
      content,
      trackCount: tracks.length,
    };
  }
}
