import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { and, asc, desc, eq, sql } from 'drizzle-orm';
import type {
  BrowseLocalDirectoryDto,
  CanonicalTrack,
  CreateLocalMusicFolderInput,
  LocalDirectoryEntryDto,
  LocalFolderMatchItemDto,
  LocalMusicFolderDto,
  LocalMusicFolderTracksQuery,
  LocalMusicFolderTracksResponseDto,
  LocalMusicScanResultDto,
  LocalMusicTrackDto,
  MatchPlaylistToLocalFolderInput,
  MatchPlaylistToLocalFolderResultDto,
  ParsedTransferTrack,
  PickLocalDirectoryResultDto,
} from '@tunesync/shared';
import {
  localMusicFolders,
  localMusicTracks,
  type DbContext,
} from '../db/index.js';
import type { AdapterRegistry } from '../adapters/index.js';
import { readAudioFileTagsAsync, SUPPORTED_AUDIO_EXTENSIONS } from './audio-tags.js';
import {
  classifyTrackByRules,
  cleanTrackTitle,
  normalizeComparable,
  toSimplifiedChinese,
} from './classifier/rules.js';
import { artistSimilarity, getArtistAliases, titleSimilarity } from './matcher.js';
import type { SyncService } from './sync-engine.js';
import { getCurrentUserId } from './user-context.js';

export class LocalFolderError extends Error {
  constructor(
    message: string,
    public readonly statusCode: 400 | 403 | 404 | 409 | 500 = 400,
  ) {
    super(message);
    this.name = 'LocalFolderError';
  }
}

const SKIP_DIR_NAMES = new Set([
  '.git',
  '.Trash',
  '.Trashes',
  '@eaDir',
  '#recycle',
  'node_modules',
  '__MACOSX',
  '$RECYCLE.BIN',
  'System Volume Information',
]);

const MAX_SCAN_FILES = 25_000;
const MAX_BROWSE_ENTRIES = 300;
const execFileAsync = promisify(execFile);

function isRunningInContainer(): boolean {
  if (process.env.TUNESYNC_DISABLE_NATIVE_PICKER === '1') return true;
  if (process.platform === 'linux') {
    try {
      if (fs.existsSync('/.dockerenv') || fs.existsSync('/run/.containerenv')) return true;
    } catch {
      // ignore
    }
  }
  return false;
}

function isNativeDirectoryPickerSupported(): boolean {
  if (isRunningInContainer()) return false;
  if (process.platform === 'darwin' || process.platform === 'win32') return true;
  if (process.platform === 'linux') {
    return Boolean(process.env.DISPLAY || process.env.WAYLAND_DISPLAY);
  }
  return false;
}

function isExistingDirectory(dirPath: string): boolean {
  try {
    return fs.statSync(dirPath).isDirectory();
  } catch {
    return false;
  }
}

async function isExistingDirectoryAsync(dirPath: string): Promise<boolean> {
  try {
    return (await fs.promises.stat(dirPath)).isDirectory();
  } catch {
    return false;
  }
}

function buildQuickDirectoryRoots(): Array<{ label: string; path: string }> {
  const roots: Array<{ label: string; path: string }> = [];
  const seen = new Set<string>();
  const addRoot = (label: string, dirPath: string) => {
    if (!dirPath) return;
    const normalized = path.resolve(dirPath);
    if (seen.has(normalized)) return;
    if (!isExistingDirectory(normalized)) return;
    seen.add(normalized);
    roots.push({ label, path: normalized });
  };

  const home = os.homedir();
  if (home) {
    addRoot('Music', path.join(home, 'Music'));
    addRoot('Downloads', path.join(home, 'Downloads'));
    addRoot('Desktop', path.join(home, 'Desktop'));
    addRoot('Home', home);
  }

  if (process.platform === 'darwin') {
    addRoot('Volumes', '/Volumes');
    addRoot('/', '/');
  } else if (process.platform === 'win32') {
    for (let code = 67; code <= 90; code += 1) {
      const letter = String.fromCharCode(code);
      const drivePath = `${letter}:\\`;
      addRoot(`${letter}:`, drivePath);
    }
  } else {
    addRoot('/music', '/music');
    addRoot('/media', '/media');
    addRoot('/mnt', '/mnt');
    addRoot('/data', '/data');
    addRoot('/', '/');
  }

  return roots;
}

function resolveDefaultBrowseDirectory(roots: Array<{ label: string; path: string }>): string {
  const home = os.homedir();
  const candidates = [
    process.platform === 'linux' ? '/music' : '',
    home ? path.join(home, 'Music') : '',
    home,
    roots[0]?.path ?? '',
    process.platform === 'win32' ? 'C:\\' : '/',
  ];
  for (const candidate of candidates) {
    if (candidate && isExistingDirectory(candidate)) {
      return path.resolve(candidate);
    }
  }
  return path.resolve(process.cwd());
}

function safeParseArtists(json: string): string[] {
  try {
    const parsed = JSON.parse(json) as unknown;
    if (Array.isArray(parsed)) {
      return parsed.filter((x): x is string => typeof x === 'string' && x.trim().length > 0);
    }
  } catch {
    // ignore
  }
  return ['Unknown Artist'];
}

function buildPurchaseLinks(title: string, artists: string[]): {
  bandcamp: string;
  qobuzStore: string;
  discogs: string;
} {
  const primaryArtist = artists[0] ?? '';
  const query = encodeURIComponent([primaryArtist, title].filter(Boolean).join(' ').trim());
  return {
    bandcamp: `https://bandcamp.com/search?q=${query}`,
    qobuzStore: `https://www.qobuz.com/us-en/search?q=${query}`,
    discogs: `https://www.discogs.com/search/?q=${query}&type=release`,
  };
}

function escapeCsvCell(val: string): string {
  const safe = /^[\t\r ]*[=+\-@]/.test(val) ? `'${val}` : val;
  if (/[",\r\n]/.test(safe)) return `"${safe.replace(/"/g, '""')}"`;
  return safe;
}

function sanitizeM3u8Text(val: string): string {
  return val.replace(/[\r\n]+/g, ' ').trim();
}

function extractTitleIndexKeys(title: string): string[] {
  const norm = toSimplifiedChinese(cleanTrackTitle(title))
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s\-_()（）【】[\].,!?'"`~·•/\\]+/g, ' ')
    .trim();
  if (!norm) return [];
  const keys = new Set<string>();
  const words = norm.split(' ').filter((w) => w.length >= 2);
  for (const w of words) {
    keys.add(`w:${w.slice(0, 12)}`);
  }
  const compact = norm.replace(/\s+/g, '');
  for (let i = 0; i < compact.length - 1 && keys.size < 24; i += 1) {
    keys.add(`b:${compact.slice(i, i + 2)}`);
  }
  if (keys.size === 0 && compact.length > 0) {
    keys.add(`c:${compact}`);
  }
  return Array.from(keys);
}

function extractArtistIndexKeys(artists: string[]): string[] {
  const keys = new Set<string>();
  for (const artist of artists) {
    for (const alias of getArtistAliases(artist)) {
      const norm = normalizeComparable(alias);
      if (!norm) continue;
      keys.add(`a:${norm.slice(0, 24)}`);
      const words = norm.split(' ').filter((w) => w.length >= 2);
      for (const w of words) {
        keys.add(`aw:${w.slice(0, 12)}`);
      }
      const compact = norm.replace(/\s+/g, '');
      if (compact.length >= 2 && compact.length <= 6) {
        keys.add(`ac:${compact}`);
      }
    }
  }
  return Array.from(keys);
}

function sanitizeFileName(name: string, ext: string): string {
  const cleaned = name
    .replace(/[\\/:*?"<>|\r\n]+/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 100);
  return `${cleaned || 'local-playlist'}.${ext}`;
}

export class LocalMusicFolderService {
  private pickerInFlight: Promise<PickLocalDirectoryResultDto> | null = null;

  constructor(
    private readonly ctx: DbContext,
    private readonly adapters: AdapterRegistry,
    private readonly syncService: SyncService,
  ) {}

  private toFolderDto(row: typeof localMusicFolders.$inferSelect): LocalMusicFolderDto {
    return {
      id: row.id,
      name: row.name,
      folderPath: row.folderPath,
      trackCount: row.trackCount,
      losslessCount: row.losslessCount,
      totalSizeBytes: row.totalSizeBytes,
      lastScannedAt: row.lastScannedAt ?? null,
      lastScanDurationMs: row.lastScanDurationMs ?? null,
      createdAt: row.createdAt,
    };
  }

  private toTrackDto(
    row: typeof localMusicTracks.$inferSelect,
    folderRootPath: string,
  ): LocalMusicTrackDto {
    return {
      id: row.id,
      folderId: row.folderId,
      relativePath: row.relativePath,
      absolutePath: path.join(folderRootPath, row.relativePath),
      fileName: row.fileName,
      format: row.format,
      lossless: Boolean(row.lossless),
      fileSizeBytes: row.fileSizeBytes,
      title: row.title,
      artists: safeParseArtists(row.artistsJson),
      album: row.album ?? null,
      year: row.year ?? null,
      durationMs: row.durationMs ?? null,
      isrc: row.isrc ?? null,
      sampleRateHz: row.sampleRateHz ?? null,
      bitDepth: row.bitDepth ?? null,
      bitrateKbps: row.bitrateKbps ?? null,
      modifiedAtMs: row.modifiedAtMs,
    };
  }

  listFolders(): LocalMusicFolderDto[] {
    const userId = getCurrentUserId();
    const rows = this.ctx.db
      .select()
      .from(localMusicFolders)
      .where(eq(localMusicFolders.userId, userId))
      .orderBy(desc(localMusicFolders.createdAt))
      .all();
    return rows.map((r) => this.toFolderDto(r));
  }

  async addFolder(
    input: CreateLocalMusicFolderInput,
  ): Promise<{ folder: LocalMusicFolderDto; scanResult?: LocalMusicScanResultDto }> {
    const userId = getCurrentUserId();
    const resolvedPath = path.resolve(input.folderPath.trim());
    let stat: fs.Stats;
    try {
      stat = await fs.promises.stat(resolvedPath);
    } catch {
      throw new LocalFolderError(`目录不存在：${resolvedPath}`, 400);
    }
    if (!stat.isDirectory()) {
      throw new LocalFolderError(`路径不是文件夹：${resolvedPath}`, 400);
    }

    const existing = this.ctx.db
      .select()
      .from(localMusicFolders)
      .where(
        and(eq(localMusicFolders.folderPath, resolvedPath), eq(localMusicFolders.userId, userId)),
      )
      .get();
    if (existing) {
      throw new LocalFolderError('该本地音乐目录已添加，可直接点击重新扫描', 409);
    }

    const id = `lfold_${crypto.randomBytes(6).toString('hex')}`;
    const name = input.name?.trim() || path.basename(resolvedPath) || resolvedPath;
    const now = Date.now();

    this.ctx.db
      .insert(localMusicFolders)
      .values({
        id,
        userId,
        name,
        folderPath: resolvedPath,
        trackCount: 0,
        losslessCount: 0,
        totalSizeBytes: 0,
        lastScannedAt: null,
        lastScanDurationMs: null,
        createdAt: now,
      })
      .run();

    if (input.scanImmediately !== false) {
      const scanResult = await this.scanFolder(id);
      return { folder: scanResult.folder, scanResult };
    }

    const row = this.ctx.db
      .select()
      .from(localMusicFolders)
      .where(and(eq(localMusicFolders.id, id), eq(localMusicFolders.userId, userId)))
      .get();
    if (!row) throw new LocalFolderError('创建本地音乐目录失败', 500);
    return { folder: this.toFolderDto(row) };
  }

  deleteFolder(id: string): boolean {
    const userId = getCurrentUserId();
    const existing = this.ctx.db
      .select({ id: localMusicFolders.id })
      .from(localMusicFolders)
      .where(and(eq(localMusicFolders.id, id), eq(localMusicFolders.userId, userId)))
      .get();
    if (!existing) return false;
    this.ctx.db
      .delete(localMusicFolders)
      .where(and(eq(localMusicFolders.id, id), eq(localMusicFolders.userId, userId)))
      .run();
    return true;
  }

  async scanFolder(id: string): Promise<LocalMusicScanResultDto> {
    const userId = getCurrentUserId();
    const folderRow = this.ctx.db
      .select()
      .from(localMusicFolders)
      .where(and(eq(localMusicFolders.id, id), eq(localMusicFolders.userId, userId)))
      .get();
    if (!folderRow) {
      throw new LocalFolderError('本地音乐目录不存在', 404);
    }
    try {
      const folderStat = await fs.promises.stat(folderRow.folderPath);
      if (!folderStat.isDirectory()) {
        throw new LocalFolderError(`目录不可访问或已被移除：${folderRow.folderPath}`, 400);
      }
    } catch (err) {
      if (err instanceof LocalFolderError) throw err;
      throw new LocalFolderError(`目录不可访问或已被移除：${folderRow.folderPath}`, 400);
    }

    const startMs = Date.now();
    const warnings: string[] = [];

    // Load existing index for fast incremental scanning
    const existingRows = this.ctx.db
      .select()
      .from(localMusicTracks)
      .where(eq(localMusicTracks.folderId, id))
      .all();
    const existingByRel = new Map<string, typeof localMusicTracks.$inferSelect>();
    for (const row of existingRows) {
      existingByRel.set(row.relativePath, row);
    }

    const discoveredFiles: Array<{
      absPath: string;
      relPath: string;
      fileName: string;
      size: number;
      mtimeMs: number;
    }> = [];
    const visitedRealDirs = new Set<string>();

    const walk = async (dir: string): Promise<void> => {
      if (discoveredFiles.length >= MAX_SCAN_FILES) return;
      let realDir: string;
      try {
        realDir = await fs.promises.realpath(dir);
      } catch {
        return;
      }
      if (visitedRealDirs.has(realDir)) return;
      visitedRealDirs.add(realDir);

      let entries: fs.Dirent[];
      try {
        entries = await fs.promises.readdir(dir, { withFileTypes: true });
      } catch (err) {
        warnings.push(`跳过无权限目录 ${dir}: ${err instanceof Error ? err.message : String(err)}`);
        return;
      }

      const subDirs: string[] = [];
      for (const entry of entries) {
        if (discoveredFiles.length >= MAX_SCAN_FILES) break;
        if (entry.name.startsWith('.') || SKIP_DIR_NAMES.has(entry.name)) continue;
        const fullPath = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          subDirs.push(fullPath);
        } else if (entry.isFile()) {
          const ext = path.extname(entry.name).toLowerCase();
          if (!SUPPORTED_AUDIO_EXTENSIONS.has(ext)) continue;
          try {
            const st = await fs.promises.stat(fullPath);
            discoveredFiles.push({
              absPath: fullPath,
              relPath: path.relative(folderRow.folderPath, fullPath),
              fileName: entry.name,
              size: st.size,
              mtimeMs: Math.round(st.mtimeMs),
            });
          } catch {
            // ignore unreadable file
          }
        }
      }

      for (const sub of subDirs) {
        if (discoveredFiles.length >= MAX_SCAN_FILES) break;
        await walk(sub);
      }
    };

    await walk(folderRow.folderPath);

    const discoveredRelSet = new Set<string>();
    let addedOrUpdated = 0;
    let skippedUnchanged = 0;
    const now = Date.now();

    const changedFiles: typeof discoveredFiles = [];
    for (const file of discoveredFiles) {
      discoveredRelSet.add(file.relPath);
      const prev = existingByRel.get(file.relPath);
      if (prev && prev.fileSizeBytes === file.size && prev.modifiedAtMs === file.mtimeMs) {
        skippedUnchanged += 1;
        continue;
      }
      changedFiles.push(file);
    }

    const toUpsert: Array<typeof localMusicTracks.$inferInsert> = new Array(changedFiles.length);
    const TAG_READ_CONCURRENCY = 8;
    let cursor = 0;
    const runWorker = async () => {
      while (true) {
        const idx = cursor;
        cursor += 1;
        if (idx >= changedFiles.length) break;
        const file = changedFiles[idx]!;
        const prev = existingByRel.get(file.relPath);
        const tags = await readAudioFileTagsAsync(file.absPath, file.relPath, file.size);
        toUpsert[idx] = {
          id: prev?.id ?? `ltrk_${crypto.randomBytes(7).toString('hex')}`,
          folderId: id,
          relativePath: file.relPath,
          fileName: file.fileName,
          format: tags.format,
          lossless: tags.lossless,
          fileSizeBytes: file.size,
          modifiedAtMs: file.mtimeMs,
          title: tags.title,
          artistsJson: JSON.stringify(tags.artists),
          album: tags.album,
          year: tags.year,
          durationMs: tags.durationMs,
          isrc: tags.isrc,
          sampleRateHz: tags.sampleRateHz,
          bitDepth: tags.bitDepth,
          bitrateKbps: tags.bitrateKbps,
          updatedAt: now,
        };
      }
    };
    const workers = Array.from(
      { length: Math.min(TAG_READ_CONCURRENCY, changedFiles.length) },
      () => runWorker(),
    );
    await Promise.all(workers);
    addedOrUpdated = changedFiles.length;

    const toRemoveIds: string[] = [];
    for (const prev of existingRows) {
      if (!discoveredRelSet.has(prev.relativePath)) {
        toRemoveIds.push(prev.id);
      }
    }

    const commitTx = this.ctx.sqlite.transaction(() => {
      for (const delId of toRemoveIds) {
        this.ctx.db.delete(localMusicTracks).where(eq(localMusicTracks.id, delId)).run();
      }
      for (const item of toUpsert) {
        this.ctx.db
          .insert(localMusicTracks)
          .values(item)
          .onConflictDoUpdate({
            target: [localMusicTracks.folderId, localMusicTracks.relativePath],
            set: {
              fileName: item.fileName,
              format: item.format,
              lossless: item.lossless,
              fileSizeBytes: item.fileSizeBytes,
              modifiedAtMs: item.modifiedAtMs,
              title: item.title,
              artistsJson: item.artistsJson,
              album: item.album,
              year: item.year,
              durationMs: item.durationMs,
              isrc: item.isrc,
              sampleRateHz: item.sampleRateHz,
              bitDepth: item.bitDepth,
              bitrateKbps: item.bitrateKbps,
              updatedAt: item.updatedAt,
            },
          })
          .run();
      }
    });
    commitTx();

    // Recompute folder totals
    const allNow = this.ctx.db
      .select({
        lossless: localMusicTracks.lossless,
        fileSizeBytes: localMusicTracks.fileSizeBytes,
      })
      .from(localMusicTracks)
      .where(eq(localMusicTracks.folderId, id))
      .all();

    const trackCount = allNow.length;
    const losslessCount = allNow.filter((x) => Boolean(x.lossless)).length;
    const totalSizeBytes = allNow.reduce((acc, x) => acc + (x.fileSizeBytes || 0), 0);
    const durationMs = Math.max(1, Date.now() - startMs);

    this.ctx.db
      .update(localMusicFolders)
      .set({
        trackCount,
        losslessCount,
        totalSizeBytes,
        lastScannedAt: Date.now(),
        lastScanDurationMs: durationMs,
      })
      .where(eq(localMusicFolders.id, id))
      .run();

    const updatedFolderRow = this.ctx.db
      .select()
      .from(localMusicFolders)
      .where(eq(localMusicFolders.id, id))
      .get()!;

    return {
      folder: this.toFolderDto(updatedFolderRow),
      scannedFiles: discoveredFiles.length,
      addedOrUpdated,
      skippedUnchanged,
      removedMissing: toRemoveIds.length,
      durationMs,
      warnings,
    };
  }

  listFolderTracks(
    folderId: string,
    query: LocalMusicFolderTracksQuery,
  ): LocalMusicFolderTracksResponseDto {
    const userId = getCurrentUserId();
    const folderRow = this.ctx.db
      .select()
      .from(localMusicFolders)
      .where(and(eq(localMusicFolders.id, folderId), eq(localMusicFolders.userId, userId)))
      .get();
    if (!folderRow) {
      throw new LocalFolderError('本地音乐目录不存在', 404);
    }

    const qLower = query.q?.trim().toLowerCase() || '';
    const page = Math.max(1, query.page ?? 1);
    const pageSize = Math.max(1, Math.min(200, query.pageSize ?? 50));
    const start = (page - 1) * pageSize;

    const whereClause = query.losslessOnly
      ? and(eq(localMusicTracks.folderId, folderId), eq(localMusicTracks.lossless, true))
      : eq(localMusicTracks.folderId, folderId);

    if (!qLower) {
      const totalRow = this.ctx.db
        .select({ count: sql<number>`count(*)` })
        .from(localMusicTracks)
        .where(whereClause)
        .get();
      const total = Number(totalRow?.count ?? 0);
      const pageRows = this.ctx.db
        .select()
        .from(localMusicTracks)
        .where(whereClause)
        .orderBy(asc(localMusicTracks.relativePath))
        .limit(pageSize)
        .offset(start)
        .all();

      return {
        folder: this.toFolderDto(folderRow),
        total,
        page,
        pageSize,
        tracks: pageRows.map((row) => this.toTrackDto(row, folderRow.folderPath)),
      };
    }

    const allRows = this.ctx.db
      .select()
      .from(localMusicTracks)
      .where(whereClause)
      .orderBy(asc(localMusicTracks.relativePath))
      .all();

    const filtered = allRows
      .map((row) => this.toTrackDto(row, folderRow.folderPath))
      .filter((tr) => {
        const hay = `${tr.title} ${tr.artists.join(' ')} ${tr.album ?? ''} ${tr.format} ${tr.relativePath}`.toLowerCase();
        return hay.includes(qLower);
      });

    const total = filtered.length;

    return {
      folder: this.toFolderDto(folderRow),
      total,
      page,
      pageSize,
      tracks: filtered.slice(start, start + pageSize),
    };
  }

  getFolderAsTransferTracks(folderId: string): {
    folderName: string;
    tracks: ParsedTransferTrack[];
  } {
    const userId = getCurrentUserId();
    const folderRow = this.ctx.db
      .select()
      .from(localMusicFolders)
      .where(and(eq(localMusicFolders.id, folderId), eq(localMusicFolders.userId, userId)))
      .get();
    if (!folderRow) {
      throw new LocalFolderError('本地音乐目录不存在', 404);
    }
    const rows = this.ctx.db
      .select()
      .from(localMusicTracks)
      .where(eq(localMusicTracks.folderId, folderId))
      .all();
    const tracks: ParsedTransferTrack[] = rows
      .sort((a, b) => a.relativePath.localeCompare(b.relativePath))
      .map((row, idx) => ({
        index: idx,
        title: row.title,
        artists: safeParseArtists(row.artistsJson),
        ...(row.album ? { album: row.album } : {}),
        ...(row.durationMs ? { durationMs: row.durationMs } : {}),
        ...(row.isrc ? { isrc: row.isrc } : {}),
      }));
    return { folderName: folderRow.name, tracks };
  }

  async matchPlaylistToFolder(
    folderId: string,
    input: MatchPlaylistToLocalFolderInput,
  ): Promise<MatchPlaylistToLocalFolderResultDto> {
    const userId = getCurrentUserId();
    const folderRow = this.ctx.db
      .select()
      .from(localMusicFolders)
      .where(and(eq(localMusicFolders.id, folderId), eq(localMusicFolders.userId, userId)))
      .get();
    if (!folderRow) {
      throw new LocalFolderError('本地音乐目录不存在', 404);
    }

    let sourceAccount;
    try {
      sourceAccount = this.syncService.loadAccountContext(input.accountId);
    } catch {
      throw new LocalFolderError('源平台账号不存在', 404);
    }

    const adapter = this.adapters.get(sourceAccount.platform);
    const sourceTracks = await adapter.getPlaylistTracks(sourceAccount, input.playlistId);

    const localRows = this.ctx.db
      .select()
      .from(localMusicTracks)
      .where(eq(localMusicTracks.folderId, folderId))
      .all();
    const localDtos = localRows.map((r) => this.toTrackDto(r, folderRow.folderPath));

    const localByIsrc = new Map<string, LocalMusicTrackDto[]>();
    const localClassifications = new Map<string, string>();
    for (const loc of localDtos) {
      if (loc.isrc) {
        const key = loc.isrc.toUpperCase();
        const arr = localByIsrc.get(key) ?? [];
        arr.push(loc);
        localByIsrc.set(key, arr);
      }
      const cls = classifyTrackByRules({
        platform: 'navidrome',
        trackId: loc.id,
        title: loc.title,
        artists: loc.artists,
        album: loc.album ?? undefined,
      });
      localClassifications.set(loc.id, cls.versionType);
    }

    const items: LocalFolderMatchItemDto[] = [];
    const m3u8Lines: string[] = [
      '#EXTM3U',
      `#PLAYLIST:${input.playlistName?.trim() || input.playlistId}`,
    ];
    const missingTracks: CanonicalTrack[] = [];

    // Precompute CanonicalTrack wrappers and an inverted title-token index to avoid O(N*M) full scans
    const localCanonicals: CanonicalTrack[] = localDtos.map((loc) => ({
      platform: 'navidrome',
      trackId: loc.id,
      title: loc.title,
      artists: loc.artists,
      ...(loc.album ? { album: loc.album } : {}),
      ...(loc.durationMs ? { durationMs: loc.durationMs } : {}),
      ...(loc.isrc ? { isrc: loc.isrc } : {}),
    }));
    const useInvertedIndex = localDtos.length > 80;
    const titleInvertedIndex = new Map<string, number[]>();
    const artistInvertedIndex = new Map<string, number[]>();
    if (useInvertedIndex) {
      for (let j = 0; j < localDtos.length; j += 1) {
        const loc = localDtos[j]!;
        const titleKeys = extractTitleIndexKeys(loc.title);
        for (const k of titleKeys) {
          let bucket = titleInvertedIndex.get(k);
          if (!bucket) {
            bucket = [];
            titleInvertedIndex.set(k, bucket);
          }
          bucket.push(j);
        }
        const artistKeys = extractArtistIndexKeys(loc.artists);
        for (const k of artistKeys) {
          let bucket = artistInvertedIndex.get(k);
          if (!bucket) {
            bucket = [];
            artistInvertedIndex.set(k, bucket);
          }
          bucket.push(j);
        }
      }
    }

    for (let i = 0; i < sourceTracks.length; i += 1) {
      // Periodically yield to keep HTTP / SSE responsive on large playlists
      if (i > 0 && i % 40 === 0) {
        await new Promise<void>((resolve) => setImmediate(resolve));
      }
      const src = sourceTracks[i]!;
      const srcCls = classifyTrackByRules(src);

      // 1. Exact ISRC hit
      const isrcHits = src.isrc ? localByIsrc.get(src.isrc.toUpperCase()) : undefined;
      if (isrcHits && isrcHits.length > 0) {
        const best = isrcHits.find((x) => x.lossless) ?? isrcHits[0]!;
        items.push({
          index: i,
          sourceTrack: src,
          matched: true,
          matchScore: 1,
          matchReason: `ISRC exact match (${best.format})`,
          localTrack: best,
        });
        const sec = best.durationMs ? Math.round(best.durationMs / 1000) : -1;
        m3u8Lines.push(
          `#EXTINF:${sec},${sanitizeM3u8Text(`${best.artists.join(', ')} - ${best.title}`)}`,
        );
        m3u8Lines.push(
          sanitizeM3u8Text(input.pathMode === 'relative' ? best.relativePath : best.absolutePath),
        );
        continue;
      }

      // 2. Fuzzy title + artist + version + duration match (shortlisted via inverted index on large libraries)
      let candidateIndices: number[] | null = null;
      if (useInvertedIndex) {
        const hitCounts = new Map<number, number>();
        const srcTitleKeys = extractTitleIndexKeys(src.title);
        for (const k of srcTitleKeys) {
          const posting = titleInvertedIndex.get(k);
          if (!posting || posting.length > 600) continue;
          for (const idx of posting) {
            hitCounts.set(idx, (hitCounts.get(idx) ?? 0) + 2);
          }
        }
        const srcArtistKeys = extractArtistIndexKeys(src.artists);
        for (const k of srcArtistKeys) {
          const posting = artistInvertedIndex.get(k);
          if (!posting || posting.length > 600) continue;
          for (const idx of posting) {
            hitCounts.set(idx, (hitCounts.get(idx) ?? 0) + 1);
          }
        }
        if (hitCounts.size > 0) {
          candidateIndices = Array.from(hitCounts.entries())
            .sort((a, b) => b[1] - a[1])
            .slice(0, 150)
            .map(([idx]) => idx);
        } else {
          candidateIndices = [];
        }
      }

      let bestTrack: LocalMusicTrackDto | null = null;
      let bestScore = 0;

      const evalCandidateAt = (j: number) => {
        const loc = localDtos[j]!;
        const locCanonical = localCanonicals[j]!;
        const tSim = titleSimilarity(src, locCanonical);
        if (tSim < 0.72) return;
        const aSim = artistSimilarity(src.artists, loc.artists);
        if (src.artists.length > 0 && aSim < 0.45) return;

        const locVer = localClassifications.get(loc.id) ?? 'UNKNOWN';
        const liveConflict =
          (srcCls.versionType === 'LIVE' && locVer === 'STUDIO') ||
          (srcCls.versionType === 'STUDIO' && locVer === 'LIVE');
        if (liveConflict) return;

        let durBonus = 0;
        if (src.durationMs && loc.durationMs) {
          const diffSec = Math.abs(src.durationMs - loc.durationMs) / 1000;
          if (diffSec <= 5) durBonus = 0.08;
          else if (diffSec > 30) durBonus = -0.15;
        }
        const losslessBonus = loc.lossless ? 0.02 : 0;
        const score = Math.min(1, tSim * 0.62 + aSim * 0.38 + durBonus + losslessBonus);
        if (score > bestScore) {
          bestScore = score;
          bestTrack = loc;
        }
      };

      if (candidateIndices) {
        for (const j of candidateIndices) {
          evalCandidateAt(j);
        }
      } else {
        for (let j = 0; j < localDtos.length; j += 1) {
          evalCandidateAt(j);
        }
      }

      if (bestTrack && bestScore >= 0.78) {
        const matchedTrack: LocalMusicTrackDto = bestTrack;
        items.push({
          index: i,
          sourceTrack: src,
          matched: true,
          matchScore: Math.round(bestScore * 100) / 100,
          matchReason: `Metadata match ${Math.round(bestScore * 100)}% (${matchedTrack.format})`,
          localTrack: matchedTrack,
        });
        const sec = matchedTrack.durationMs ? Math.round(matchedTrack.durationMs / 1000) : -1;
        m3u8Lines.push(
          `#EXTINF:${sec},${sanitizeM3u8Text(`${matchedTrack.artists.join(', ')} - ${matchedTrack.title}`)}`,
        );
        m3u8Lines.push(
          sanitizeM3u8Text(
            input.pathMode === 'relative' ? matchedTrack.relativePath : matchedTrack.absolutePath,
          ),
        );
      } else {
        missingTracks.push(src);
        items.push({
          index: i,
          sourceTrack: src,
          matched: false,
          matchScore: bestTrack ? Math.round(bestScore * 100) / 100 : 0,
          matchReason: 'Not found in local music folder',
          localTrack: null,
          purchaseLinks: buildPurchaseLinks(src.title, src.artists),
        });
      }
    }

    const playlistLabel = input.playlistName?.trim() || input.playlistId;
    const matchedCount = items.filter((x) => x.matched).length;
    const missingCount = missingTracks.length;
    const matchRate =
      sourceTracks.length > 0 ? Math.round((matchedCount / sourceTracks.length) * 1000) / 10 : 0;

    // Generate clean Purchase Wishlist (Markdown & CSV) for missing tracks
    const wishlistMdLines = [
      `# Purchase Wishlist: ${playlistLabel}`,
      '',
      `- Local Folder: \`${folderRow.name}\` (${folderRow.folderPath})`,
      `- Matched Locally: ${matchedCount} / ${sourceTracks.length} (${matchRate}%)`,
      `- Missing Tracks to Acquire: ${missingCount}`,
      '',
      '| # | Title | Artists | Album | ISRC | Stores |',
      '| :--- | :--- | :--- | :--- | :--- | :--- |',
      ...missingTracks.map((tr, idx) => {
        const links = buildPurchaseLinks(tr.title, tr.artists);
        const safe = (s: string) => s.replace(/\|/g, '\\|');
        return `| ${idx + 1} | ${safe(tr.title)} | ${safe(tr.artists.join(' / '))} | ${safe(tr.album ?? '')} | ${tr.isrc ?? ''} | [Bandcamp](${links.bandcamp}) · [Qobuz](${links.qobuzStore}) · [Discogs](${links.discogs}) |`;
      }),
    ];

    const wishlistCsvLines = [
      ['Title', 'Artists', 'Album', 'ISRC', 'Bandcamp', 'Qobuz Store', 'Discogs'].join(','),
      ...missingTracks.map((tr) => {
        const links = buildPurchaseLinks(tr.title, tr.artists);
        return [
          tr.title,
          tr.artists.join('; '),
          tr.album ?? '',
          tr.isrc ?? '',
          links.bandcamp,
          links.qobuzStore,
          links.discogs,
        ]
          .map(escapeCsvCell)
          .join(',');
      }),
    ];

    return {
      folderId: folderRow.id,
      folderName: folderRow.name,
      folderPath: folderRow.folderPath,
      sourceAccountId: sourceAccount.id,
      sourcePlatform: sourceAccount.platform,
      sourcePlaylistId: input.playlistId,
      sourcePlaylistName: playlistLabel,
      totalTracks: sourceTracks.length,
      matchedCount,
      missingCount,
      matchRate,
      items,
      m3u8Content: `${m3u8Lines.join('\n')}\n`,
      m3u8FileName: sanitizeFileName(playlistLabel, 'm3u8'),
      wishlistMarkdown: `${wishlistMdLines.join('\n')}\n`,
      wishlistCsv: `\uFEFF${wishlistCsvLines.join('\n')}\n`,
    };
  }

  browseDirectory(requestedPath?: string): BrowseLocalDirectoryDto {
    const roots = buildQuickDirectoryRoots();
    const raw = requestedPath?.trim() ?? '';
    let targetPath = raw ? path.resolve(raw) : resolveDefaultBrowseDirectory(roots);

    let stat: fs.Stats;
    try {
      stat = fs.statSync(targetPath);
    } catch (err) {
      const code = (err as NodeJS.ErrnoException | null)?.code;
      if (code === 'ENOENT') {
        if (raw) {
          throw new LocalFolderError(`目录不存在：${targetPath}`, 400);
        }
        targetPath = resolveDefaultBrowseDirectory(roots);
        try {
          stat = fs.statSync(targetPath);
        } catch (fallbackErr) {
          throw new LocalFolderError(
            `无法访问目录：${targetPath} (${fallbackErr instanceof Error ? fallbackErr.message : String(fallbackErr)})`,
            403,
          );
        }
      } else {
        throw new LocalFolderError(
          `无法访问目录：${targetPath} (${err instanceof Error ? err.message : String(err)})`,
          403,
        );
      }
    }

    if (!stat.isDirectory()) {
      targetPath = path.dirname(targetPath);
    }

    let dirents: fs.Dirent[];
    try {
      dirents = fs.readdirSync(targetPath, { withFileTypes: true });
    } catch (err) {
      throw new LocalFolderError(
        `没有权限读取目录：${targetPath} (${err instanceof Error ? err.message : String(err)})`,
        403,
      );
    }

    const entries: LocalDirectoryEntryDto[] = [];
    let audioFileCount = 0;

    for (const dirent of dirents) {
      const name = dirent.name;
      if (!name || name.startsWith('.') || SKIP_DIR_NAMES.has(name)) continue;
      const fullPath = path.join(targetPath, name);

      if (dirent.isDirectory()) {
        entries.push({ name, path: fullPath });
        continue;
      }

      if (dirent.isSymbolicLink()) {
        try {
          if (fs.statSync(fullPath).isDirectory()) {
            entries.push({ name, path: fullPath });
            continue;
          }
        } catch {
          // broken or unreadable symlink
          continue;
        }
      }

      if (dirent.isFile()) {
        const ext = path.extname(name).toLowerCase();
        if (SUPPORTED_AUDIO_EXTENSIONS.has(ext)) {
          audioFileCount += 1;
        }
      }
    }

    entries.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));

    const parentCandidate = path.dirname(targetPath);
    const parentPath = parentCandidate && parentCandidate !== targetPath ? parentCandidate : null;

    return {
      platform: process.platform,
      currentPath: targetPath,
      parentPath,
      roots,
      entries: entries.slice(0, MAX_BROWSE_ENTRIES),
      audioFileCount,
      nativePickerSupported: isNativeDirectoryPickerSupported(),
    };
  }

  async pickNativeDirectory(initialPath?: string): Promise<PickLocalDirectoryResultDto> {
    if (!isNativeDirectoryPickerSupported()) {
      return { supported: false, cancelled: false, path: null };
    }
    if (this.pickerInFlight) {
      return this.pickerInFlight;
    }
    this.pickerInFlight = this.runNativeDirectoryPicker(initialPath).finally(() => {
      this.pickerInFlight = null;
    });
    return this.pickerInFlight;
  }

  private async runNativeDirectoryPicker(initialPath?: string): Promise<PickLocalDirectoryResultDto> {

    const trimmedInit = initialPath?.trim();
    const resolvedInit = trimmedInit ? path.resolve(trimmedInit) : '';
    const validInitialDir =
      resolvedInit && (await isExistingDirectoryAsync(resolvedInit)) ? resolvedInit : '';

    const normalizePicked = (raw: string): string | null => {
      const trimmed = raw.trim();
      if (!trimmed) return null;
      if (trimmed === '/' || /^[A-Za-z]:\\$/.test(trimmed)) return trimmed;
      return trimmed.replace(/[\\/]+$/, '');
    };

    if (process.platform === 'darwin') {
      const script = [
        'on run argv',
        '  set initPath to ""',
        '  if (count of argv) > 0 then',
        '    set initPath to item 1 of argv',
        '  end if',
        '  if initPath is not "" then',
        '    try',
        '      set chosenFolder to choose folder with prompt "Tunesync" default location (POSIX file initPath)',
        '    on error errMsg number errNum',
        '      if errNum is -128 then error errMsg number -128',
        '      set chosenFolder to choose folder with prompt "Tunesync"',
        '    end try',
        '  else',
        '    set chosenFolder to choose folder with prompt "Tunesync"',
        '  end if',
        '  return POSIX path of chosenFolder',
        'end run',
      ].join('\n');

      try {
        const args = ['-e', script];
        if (validInitialDir) {
          args.push('--', validInitialDir);
        }
        const { stdout } = await execFileAsync('osascript', args, { timeout: 120_000 });
        const picked = normalizePicked(stdout);
        return { supported: true, cancelled: !picked, path: picked };
      } catch (err) {
        const stderr = String((err as { stderr?: string })?.stderr ?? '');
        const msg = err instanceof Error ? err.message : String(err);
        if (stderr.includes('-128') || /User canceled/i.test(stderr) || /User canceled/i.test(msg)) {
          return { supported: true, cancelled: true, path: null };
        }
        throw new LocalFolderError(`无法打开系统文件夹选择器：${stderr.trim() || msg}`, 500);
      }
    }

    if (process.platform === 'win32') {
      const psScript = [
        '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
        'Add-Type -AssemblyName System.Windows.Forms',
        '$owner = New-Object System.Windows.Forms.Form',
        '$owner.TopMost = $true',
        '$owner.StartPosition = "Manual"',
        '$owner.Location = New-Object System.Drawing.Point(-32000, -32000)',
        '$owner.ShowInTaskbar = $false',
        '$dialog = New-Object System.Windows.Forms.FolderBrowserDialog',
        '$dialog.Description = "Tunesync"',
        '$dialog.ShowNewFolderButton = $false',
        'if ($env:TUNESYNC_INIT_DIR -and (Test-Path -LiteralPath $env:TUNESYNC_INIT_DIR)) { $dialog.SelectedPath = $env:TUNESYNC_INIT_DIR }',
        '$res = $dialog.ShowDialog($owner)',
        '$owner.Dispose()',
        'if ($res -eq [System.Windows.Forms.DialogResult]::OK) { Write-Output $dialog.SelectedPath }',
      ].join('; ');

      try {
        const { stdout } = await execFileAsync(
          'powershell.exe',
          ['-NoProfile', '-NonInteractive', '-STA', '-Command', psScript],
          {
            timeout: 120_000,
            env: {
              ...process.env,
              TUNESYNC_INIT_DIR: validInitialDir,
            },
          },
        );
        const picked = normalizePicked(stdout);
        return { supported: true, cancelled: !picked, path: picked };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        throw new LocalFolderError(`无法打开系统文件夹选择器：${msg}`, 500);
      }
    }

    if (process.platform === 'linux') {
      try {
        const args = ['--file-selection', '--directory', '--title=Tunesync'];
        if (validInitialDir) {
          args.push(`--filename=${validInitialDir.endsWith('/') ? validInitialDir : `${validInitialDir}/`}`);
        }
        const { stdout } = await execFileAsync('zenity', args, { timeout: 120_000 });
        const picked = normalizePicked(stdout);
        return { supported: true, cancelled: !picked, path: picked };
      } catch (err) {
        const code = (err as { code?: number | string })?.code;
        if (code === 1) {
          return { supported: true, cancelled: true, path: null };
        }
        try {
          const { stdout } = await execFileAsync(
            'kdialog',
            ['--getexistingdirectory', validInitialDir || os.homedir()],
            { timeout: 120_000 },
          );
          const picked = normalizePicked(stdout);
          return { supported: true, cancelled: !picked, path: picked };
        } catch (kErr) {
          const kCode = (kErr as { code?: number | string })?.code;
          if (kCode === 1) {
            return { supported: true, cancelled: true, path: null };
          }
          return { supported: false, cancelled: false, path: null };
        }
      }
    }

    return { supported: false, cancelled: false, path: null };
  }
}
