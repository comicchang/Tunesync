import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { eq } from 'drizzle-orm';
import {
  AutoBackupSettingsSchema,
  type AutoBackupRunRecord,
  type AutoBackupSettings,
  type AutoBackupStatusDto,
  type LocalBackupFileDto,
} from '@tunesync/shared';
import { appSettings, decryptJson, encryptJson, type DbContext } from '../db/index.js';
import type { SyncService } from './sync-engine.js';
import { exportBackupData } from './backup.js';
import {
  encryptBackupPayload,
  encryptBackupPayloadAsync,
} from './backup-crypto.js';
import { sameUrlOrigin } from './ssrf-guard.js';
import { dispatchNotification } from './notifier.js';
import {
  BACKUP_FILENAME_REGEX,
  pruneWebdavBackups,
  uploadWebdavFile,
  type WebdavConfig,
} from './webdav.js';

const SETTINGS_KEY = 'auto_backup_settings';
const HISTORY_KEY = 'auto_backup_history';
const MAX_HISTORY_RECORDS = 20;
const SAFE_LOCAL_FILENAME_REGEX = /^[a-zA-Z0-9._-]+\.json$/;

export class LocalBackupFileError extends Error {
  constructor(
    message: string,
    public readonly statusCode: 400 | 404,
  ) {
    super(message);
    this.name = 'LocalBackupFileError';
  }
}

function formatBackupTimestamp(epochSeconds: number): string {
  return new Date(epochSeconds * 1000)
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d+Z$/, '')
    .replace('T', '-');
}

function extractTimestampKey(fileName: string): string {
  const match = BACKUP_FILENAME_REGEX.exec(fileName);
  return match?.[1] ?? '';
}

function formatBytesHuman(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export class AutoBackupService {
  private running = false;
  private lastBackupSecond = 0;

  constructor(
    private readonly ctx: DbContext,
    private readonly syncService: SyncService,
  ) {}

  isRunning(): boolean {
    return this.running;
  }

  getRawSettings(): AutoBackupSettings {
    const defaults = AutoBackupSettingsSchema.parse({});
    const row = this.ctx.db
      .select()
      .from(appSettings)
      .where(eq(appSettings.key, SETTINGS_KEY))
      .get();
    if (!row?.valueEncrypted) {
      return defaults;
    }
    try {
      const decrypted = decryptJson<Partial<AutoBackupSettings>>(
        row.valueEncrypted,
        this.ctx.dataDir,
      );
      const parsed = AutoBackupSettingsSchema.safeParse({
        ...defaults,
        ...decrypted,
        clearWebdavPassword: undefined,
        clearEncryptionPassphrase: undefined,
        hasWebdavPassword: undefined,
        hasEncryptionPassphrase: undefined,
      });
      return parsed.success ? parsed.data : defaults;
    } catch {
      return defaults;
    }
  }

  getSanitizedSettings(): AutoBackupSettings {
    const raw = this.getRawSettings();
    return {
      ...raw,
      webdavPassword: undefined,
      clearWebdavPassword: undefined,
      hasWebdavPassword: Boolean(raw.webdavPassword && raw.webdavPassword.length > 0),
      encryptionPassphrase: undefined,
      clearEncryptionPassphrase: undefined,
      hasEncryptionPassphrase: Boolean(
        raw.encryptionPassphrase && raw.encryptionPassphrase.length > 0,
      ),
    };
  }

  saveSettings(input: AutoBackupSettings): AutoBackupSettings {
    const parsed = AutoBackupSettingsSchema.parse(input);
    const existing = this.getRawSettings();

    const effectiveWebdavPassword = parsed.clearWebdavPassword
      ? undefined
      : parsed.webdavPassword && parsed.webdavPassword.length > 0
        ? parsed.webdavPassword
        : existing.webdavPassword;

    const effectiveEncryptionPassphrase = parsed.clearEncryptionPassphrase
      ? undefined
      : parsed.encryptionPassphrase && parsed.encryptionPassphrase.length > 0
        ? parsed.encryptionPassphrase
        : existing.encryptionPassphrase;

    const toStore: AutoBackupSettings = {
      enabled: parsed.enabled,
      frequency: parsed.frequency,
      timeOfDay: parsed.timeOfDay,
      dayOfWeek: parsed.dayOfWeek,
      includeCredentials: parsed.includeCredentials,
      includeHistory: parsed.includeHistory,
      localEnabled: parsed.localEnabled,
      localDir: parsed.localDir.trim(),
      localRetentionCount: parsed.localRetentionCount,
      webdavEnabled: parsed.webdavEnabled,
      webdavUrl: parsed.webdavUrl.trim(),
      webdavUsername: parsed.webdavUsername.trim(),
      webdavPassword: effectiveWebdavPassword,
      webdavRemoteDir: parsed.webdavRemoteDir.trim(),
      webdavRetentionCount: parsed.webdavRetentionCount,
      encryptionEnabled: parsed.encryptionEnabled,
      encryptionPassphrase: effectiveEncryptionPassphrase,
      notifyOnFailure: parsed.notifyOnFailure,
      notifyOnSuccess: parsed.notifyOnSuccess,
    };

    const valueEncrypted = encryptJson(toStore, this.ctx.dataDir);
    const now = Date.now();
    this.ctx.db
      .insert(appSettings)
      .values({ key: SETTINGS_KEY, valueEncrypted, updatedAt: now })
      .onConflictDoUpdate({
        target: appSettings.key,
        set: { valueEncrypted, updatedAt: now },
      })
      .run();

    return this.getSanitizedSettings();
  }

  getEffectiveWebdavConfig(override?: Partial<AutoBackupSettings>): WebdavConfig {
    const stored = this.getRawSettings();
    const url = (override?.webdavUrl ?? stored.webdavUrl ?? '').trim();
    const username = (override?.webdavUsername ?? stored.webdavUsername ?? '').trim();
    const remoteDir = (override?.webdavRemoteDir ?? stored.webdavRemoteDir ?? '').trim();
    const allowStoredPassword =
      !override?.webdavUrl || sameUrlOrigin(url, stored.webdavUrl);
    const password = override?.clearWebdavPassword
      ? ''
      : override?.webdavPassword && override.webdavPassword.length > 0
        ? override.webdavPassword
        : allowStoredPassword
          ? stored.webdavPassword ?? ''
          : '';

    return { url, username, password, remoteDir };
  }

  getHistory(): AutoBackupRunRecord[] {
    const row = this.ctx.db
      .select()
      .from(appSettings)
      .where(eq(appSettings.key, HISTORY_KEY))
      .get();
    if (!row?.valueEncrypted) {
      return [];
    }
    try {
      const parsed = decryptJson<AutoBackupRunRecord[]>(row.valueEncrypted, this.ctx.dataDir);
      return Array.isArray(parsed) ? parsed.slice(0, MAX_HISTORY_RECORDS) : [];
    } catch {
      return [];
    }
  }

  private appendHistory(record: AutoBackupRunRecord): void {
    const current = this.getHistory();
    const updated = [record, ...current].slice(0, MAX_HISTORY_RECORDS);
    const valueEncrypted = encryptJson(updated, this.ctx.dataDir);
    const now = Date.now();
    this.ctx.db
      .insert(appSettings)
      .values({ key: HISTORY_KEY, valueEncrypted, updatedAt: now })
      .onConflictDoUpdate({
        target: appSettings.key,
        set: { valueEncrypted, updatedAt: now },
      })
      .run();
  }

  resolveLocalDir(settings?: Pick<AutoBackupSettings, 'localDir'>): string {
    const custom = (settings ?? this.getRawSettings()).localDir?.trim();
    if (custom && custom.length > 0) {
      const resolved = path.resolve(custom);
      const lower = resolved.toLowerCase();
      // Prevent writing backups into static web root or critical OS directories
      if (
        lower.endsWith(`${path.sep}web${path.sep}dist`) ||
        lower.includes(`${path.sep}web${path.sep}dist${path.sep}`) ||
        resolved === '/' ||
        resolved === '/etc' ||
        resolved.startsWith('/etc/') ||
        resolved === '/usr' ||
        resolved.startsWith('/usr/') ||
        resolved === '/bin' ||
        resolved.startsWith('/bin/') ||
        resolved === '/sbin' ||
        resolved.startsWith('/sbin/') ||
        resolved === '/System' ||
        resolved.startsWith('/System/')
      ) {
        throw new LocalBackupFileError('不允许将备份目录设置在 Web 静态目录或系统目录下', 400);
      }
      return resolved;
    }
    return path.join(this.ctx.dataDir, 'backups');
  }

  private async resolveSafeLocalFilePathAsync(fileName: string): Promise<string> {
    if (
      typeof fileName !== 'string' ||
      fileName.length === 0 ||
      fileName.includes('/') ||
      fileName.includes('\\') ||
      fileName.includes('..') ||
      fileName.includes('\0') ||
      path.basename(fileName) !== fileName ||
      !fileName.startsWith('tunesync-backup-') ||
      !SAFE_LOCAL_FILENAME_REGEX.test(fileName)
    ) {
      throw new LocalBackupFileError('非法的备份文件名', 400);
    }

    const dir = this.resolveLocalDir();
    let resolvedDir: string;
    try {
      resolvedDir = await fs.promises.realpath(dir);
    } catch {
      resolvedDir = path.resolve(dir);
    }
    const fullPath = path.resolve(resolvedDir, fileName);
    const dirPrefix = resolvedDir.endsWith(path.sep) ? resolvedDir : `${resolvedDir}${path.sep}`;
    if (!fullPath.startsWith(dirPrefix)) {
      throw new LocalBackupFileError('非法的备份文件路径', 400);
    }

    try {
      const lstat = await fs.promises.lstat(fullPath);
      if (lstat.isSymbolicLink() || !lstat.isFile()) {
        throw new LocalBackupFileError('拒绝读取非常规备份文件或符号链接', 400);
      }
      const realFull = await fs.promises.realpath(fullPath);
      if (!realFull.startsWith(dirPrefix)) {
        throw new LocalBackupFileError('非法的备份文件路径', 400);
      }
      return realFull;
    } catch (err) {
      if (err instanceof LocalBackupFileError) throw err;
      return fullPath;
    }
  }

  async listLocalBackupsAsync(
    settings?: Pick<AutoBackupSettings, 'localDir'>,
  ): Promise<LocalBackupFileDto[]> {
    const dir = this.resolveLocalDir(settings);
    let entries: fs.Dirent[];
    try {
      entries = await fs.promises.readdir(dir, { withFileTypes: true });
    } catch {
      return [];
    }

    const candidates = entries.filter(
      (entry) =>
        entry.isFile() &&
        entry.name.startsWith('tunesync-backup-') &&
        SAFE_LOCAL_FILENAME_REGEX.test(entry.name),
    );
    const settled = await Promise.all(
      candidates.map(async (entry): Promise<LocalBackupFileDto | null> => {
        const name = entry.name;
        try {
          const stat = await fs.promises.stat(path.join(dir, name));
          return {
            fileName: name,
            sizeBytes: stat.size,
            modifiedAt: Math.round(stat.mtimeMs),
            encrypted: name.endsWith('.enc.json'),
            includeCredentials: name.startsWith('tunesync-backup-full-'),
          };
        } catch {
          return null;
        }
      }),
    );

    const files = settled.filter((item): item is LocalBackupFileDto => item !== null);
    files.sort((a, b) => {
      const tsA = extractTimestampKey(a.fileName);
      const tsB = extractTimestampKey(b.fileName);
      if (tsA !== tsB) {
        return tsB.localeCompare(tsA);
      }
      if (b.modifiedAt !== a.modifiedAt) {
        return b.modifiedAt - a.modifiedAt;
      }
      return b.fileName.localeCompare(a.fileName);
    });

    return files;
  }

  async readLocalBackupFileAsync(
    fileName: string,
  ): Promise<{ fileName: string; rawText: string; sizeBytes: number }> {
    const fullPath = await this.resolveSafeLocalFilePathAsync(fileName);
    let stat: fs.Stats;
    try {
      stat = await fs.promises.stat(fullPath);
    } catch {
      throw new LocalBackupFileError('本地备份文件不存在', 404);
    }
    const rawText = await fs.promises.readFile(fullPath, 'utf8');
    return {
      fileName,
      rawText,
      sizeBytes: stat.size,
    };
  }

  async createLocalBackupReadStreamAsync(
    fileName: string,
  ): Promise<{ fileName: string; sizeBytes: number; stream: fs.ReadStream }> {
    const fullPath = await this.resolveSafeLocalFilePathAsync(fileName);
    let stat: fs.Stats;
    try {
      stat = await fs.promises.stat(fullPath);
    } catch {
      throw new LocalBackupFileError('本地备份文件不存在', 404);
    }
    return {
      fileName,
      sizeBytes: stat.size,
      stream: fs.createReadStream(fullPath),
    };
  }

  async deleteLocalBackupFileAsync(fileName: string): Promise<LocalBackupFileDto[]> {
    const fullPath = await this.resolveSafeLocalFilePathAsync(fileName);
    try {
      await fs.promises.unlink(fullPath);
    } catch (err) {
      if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') {
        throw new LocalBackupFileError('本地备份文件不存在', 404);
      }
      throw err;
    }
    return this.listLocalBackupsAsync();
  }

  private resolveSafeLocalFilePath(fileName: string): string {
    if (
      typeof fileName !== 'string' ||
      fileName.length === 0 ||
      fileName.includes('/') ||
      fileName.includes('\\') ||
      fileName.includes('..') ||
      fileName.includes('\0') ||
      path.basename(fileName) !== fileName ||
      !fileName.startsWith('tunesync-backup-') ||
      !SAFE_LOCAL_FILENAME_REGEX.test(fileName)
    ) {
      throw new LocalBackupFileError('非法的备份文件名', 400);
    }

    const dir = this.resolveLocalDir();
    const resolvedDir = fs.existsSync(dir) ? fs.realpathSync(dir) : path.resolve(dir);
    const fullPath = path.resolve(resolvedDir, fileName);
    const dirPrefix = resolvedDir.endsWith(path.sep) ? resolvedDir : `${resolvedDir}${path.sep}`;
    if (!fullPath.startsWith(dirPrefix)) {
      throw new LocalBackupFileError('非法的备份文件路径', 400);
    }

    if (fs.existsSync(fullPath)) {
      const lstat = fs.lstatSync(fullPath);
      if (lstat.isSymbolicLink() || !lstat.isFile()) {
        throw new LocalBackupFileError('拒绝读取非常规备份文件或符号链接', 400);
      }
      const realFull = fs.realpathSync(fullPath);
      if (!realFull.startsWith(dirPrefix)) {
        throw new LocalBackupFileError('非法的备份文件路径', 400);
      }
      return realFull;
    }

    return fullPath;
  }

  listLocalBackups(settings?: Pick<AutoBackupSettings, 'localDir'>): LocalBackupFileDto[] {
    const dir = this.resolveLocalDir(settings);
    if (!fs.existsSync(dir)) {
      return [];
    }

    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return [];
    }

    const files: LocalBackupFileDto[] = [];
    for (const entry of entries) {
      if (!entry.isFile()) continue;
      const name = entry.name;
      if (!name.startsWith('tunesync-backup-') || !SAFE_LOCAL_FILENAME_REGEX.test(name)) {
        continue;
      }
      try {
        const stat = fs.statSync(path.join(dir, name));
        files.push({
          fileName: name,
          sizeBytes: stat.size,
          modifiedAt: Math.round(stat.mtimeMs),
          encrypted: name.endsWith('.enc.json'),
          includeCredentials: name.startsWith('tunesync-backup-full-'),
        });
      } catch {
        // Ignore files removed concurrently
      }
    }

    files.sort((a, b) => {
      const tsA = extractTimestampKey(a.fileName);
      const tsB = extractTimestampKey(b.fileName);
      if (tsA !== tsB) {
        return tsB.localeCompare(tsA);
      }
      if (b.modifiedAt !== a.modifiedAt) {
        return b.modifiedAt - a.modifiedAt;
      }
      return b.fileName.localeCompare(a.fileName);
    });

    return files;
  }

  readLocalBackupFile(fileName: string): { fileName: string; rawText: string; sizeBytes: number } {
    const fullPath = this.resolveSafeLocalFilePath(fileName);
    if (!fs.existsSync(fullPath)) {
      throw new LocalBackupFileError('本地备份文件不存在', 404);
    }
    const stat = fs.statSync(fullPath);
    const rawText = fs.readFileSync(fullPath, 'utf8');
    return {
      fileName,
      rawText,
      sizeBytes: stat.size,
    };
  }

  deleteLocalBackupFile(fileName: string): LocalBackupFileDto[] {
    const fullPath = this.resolveSafeLocalFilePath(fileName);
    if (!fs.existsSync(fullPath)) {
      throw new LocalBackupFileError('本地备份文件不存在', 404);
    }
    fs.unlinkSync(fullPath);
    return this.listLocalBackups();
  }

  getStatus(nextRunAt: number | null): AutoBackupStatusDto {
    const settings = this.getSanitizedSettings();
    const history = this.getHistory();
    const resolvedLocalDir = this.resolveLocalDir(settings);
    const localFiles = this.listLocalBackups(settings);

    return {
      settings,
      nextRunAt,
      running: this.running,
      lastRun: history[0] ?? null,
      history,
      localFiles,
      resolvedLocalDir,
    };
  }

  private async generateUniqueBackupFileNameAsync(
    includeCredentials: boolean,
    encrypted: boolean,
    localDir: string | null,
  ): Promise<string> {
    const suffix = includeCredentials ? 'full' : 'safe';
    const encExt = encrypted ? '.enc' : '';
    let stampSec = Math.max(Math.floor(Date.now() / 1000), this.lastBackupSecond + 1);

    let fileName = `tunesync-backup-${suffix}-${formatBackupTimestamp(stampSec)}${encExt}.json`;
    if (localDir) {
      while (true) {
        try {
          await fs.promises.access(path.join(localDir, fileName));
          stampSec += 1;
          fileName = `tunesync-backup-${suffix}-${formatBackupTimestamp(stampSec)}${encExt}.json`;
        } catch {
          break;
        }
      }
    }

    this.lastBackupSecond = stampSec;
    return fileName;
  }

  async runAutoBackup(trigger: 'SCHEDULED' | 'MANUAL'): Promise<AutoBackupRunRecord> {
    if (this.running) {
      throw new Error('已有自动备份任务正在执行中，请稍后再试');
    }

    const settings = this.getRawSettings();

    if (!settings.localEnabled && !settings.webdavEnabled) {
      const msg = '请至少启用「本地滚动备份」或「WebDAV 远程上传」中的一项';
      if (trigger === 'MANUAL') {
        throw new Error(msg);
      }
      const now = Date.now();
      const failedRecord: AutoBackupRunRecord = {
        id: crypto.randomUUID(),
        trigger,
        startedAt: now,
        finishedAt: now,
        status: 'FAILED',
        fileName: '',
        encrypted: settings.encryptionEnabled,
        includeCredentials: settings.includeCredentials,
        sizeBytes: 0,
        localPath: null,
        localPrunedCount: 0,
        webdavUploaded: false,
        webdavRemoteUrl: null,
        webdavPrunedCount: 0,
        errorMessage: msg,
      };
      this.appendHistory(failedRecord);
      await this.maybeNotify(settings, failedRecord);
      return failedRecord;
    }

    if (
      settings.encryptionEnabled &&
      (!settings.encryptionPassphrase || settings.encryptionPassphrase.length < 6)
    ) {
      const msg = '已启用备份文件加密，但尚未配置有效的加密口令（至少 6 位字符）';
      if (trigger === 'MANUAL') {
        throw new Error(msg);
      }
      const now = Date.now();
      const failedRecord: AutoBackupRunRecord = {
        id: crypto.randomUUID(),
        trigger,
        startedAt: now,
        finishedAt: now,
        status: 'FAILED',
        fileName: '',
        encrypted: true,
        includeCredentials: settings.includeCredentials,
        sizeBytes: 0,
        localPath: null,
        localPrunedCount: 0,
        webdavUploaded: false,
        webdavRemoteUrl: null,
        webdavPrunedCount: 0,
        errorMessage: msg,
      };
      this.appendHistory(failedRecord);
      await this.maybeNotify(settings, failedRecord);
      return failedRecord;
    }

    this.running = true;
    const startedAt = Date.now();

    try {
      const payload = exportBackupData(this.ctx, this.syncService, {
        includeCredentials: settings.includeCredentials,
        includeHistory: settings.includeHistory,
      });

      const encrypted = Boolean(settings.encryptionEnabled);
      const outputData = encrypted
        ? await encryptBackupPayloadAsync(payload, settings.encryptionPassphrase!)
        : payload;
      const serialized = JSON.stringify(outputData, null, 2);
      const sizeBytes = Buffer.byteLength(serialized, 'utf8');

      const resolvedLocalDir = settings.localEnabled ? this.resolveLocalDir(settings) : null;
      const fileName = await this.generateUniqueBackupFileNameAsync(
        settings.includeCredentials,
        encrypted,
        resolvedLocalDir,
      );

      let localSucceeded = false;
      let localPath: string | null = null;
      let localPrunedCount = 0;

      let webdavUploaded = false;
      let webdavRemoteUrl: string | null = null;
      let webdavPrunedCount = 0;

      const errors: string[] = [];

      if (settings.localEnabled && resolvedLocalDir) {
        try {
          await fs.promises.mkdir(resolvedLocalDir, { recursive: true });
          const targetPath = path.join(resolvedLocalDir, fileName);
          const tmpPath = path.join(
            resolvedLocalDir,
            `.${fileName}.${crypto.randomBytes(4).toString('hex')}.tmp`,
          );
          const fileMode =
            process.env.UMASK && process.env.UMASK.trim().length > 0 ? 0o640 : 0o600;
          await fs.promises.writeFile(tmpPath, serialized, { encoding: 'utf8', mode: fileMode });
          await fs.promises.rename(tmpPath, targetPath);
          localPath = targetPath;
          localSucceeded = true;

          const allLocal = await this.listLocalBackupsAsync(settings);
          const keep = Math.max(1, settings.localRetentionCount);
          const toDelete = allLocal.slice(keep);
          const dirPrefix = resolvedLocalDir.endsWith(path.sep)
            ? resolvedLocalDir
            : `${resolvedLocalDir}${path.sep}`;
          for (const oldFile of toDelete) {
            try {
              const oldPath = path.resolve(resolvedLocalDir, oldFile.fileName);
              if (oldPath.startsWith(dirPrefix)) {
                await fs.promises.unlink(oldPath);
                localPrunedCount++;
              }
            } catch {
              // Ignore individual prune error
            }
          }
        } catch (err) {
          errors.push(`本地备份失败：${err instanceof Error ? err.message : String(err)}`);
        }
      }

      if (settings.webdavEnabled) {
        try {
          const webdavCfg: WebdavConfig = {
            url: settings.webdavUrl,
            username: settings.webdavUsername,
            password: settings.webdavPassword,
            remoteDir: settings.webdavRemoteDir,
          };
          const uploaded = await uploadWebdavFile(webdavCfg, fileName, serialized);
          webdavUploaded = true;
          webdavRemoteUrl = uploaded.remoteUrl;
          try {
            webdavPrunedCount = await pruneWebdavBackups(webdavCfg, settings.webdavRetentionCount);
          } catch (pruneErr) {
            errors.push(
              `WebDAV 清理旧备份失败：${pruneErr instanceof Error ? pruneErr.message : String(pruneErr)}`,
            );
          }
        } catch (err) {
          errors.push(`WebDAV 上传失败：${err instanceof Error ? err.message : String(err)}`);
        }
      }

      const status: AutoBackupRunRecord['status'] =
        errors.length === 0 ? 'SUCCESS' : localSucceeded || webdavUploaded ? 'PARTIAL' : 'FAILED';

      const record: AutoBackupRunRecord = {
        id: crypto.randomUUID(),
        trigger,
        startedAt,
        finishedAt: Date.now(),
        status,
        fileName,
        encrypted,
        includeCredentials: settings.includeCredentials,
        sizeBytes,
        localPath,
        localPrunedCount,
        webdavUploaded,
        webdavRemoteUrl,
        webdavPrunedCount,
        errorMessage: errors.length > 0 ? errors.join('；') : null,
      };

      this.appendHistory(record);
      await this.maybeNotify(settings, record);
      return record;
    } finally {
      this.running = false;
    }
  }

  private async maybeNotify(
    settings: AutoBackupSettings,
    record: AutoBackupRunRecord,
  ): Promise<void> {
    const shouldNotifyFailure =
      (record.status === 'FAILED' || record.status === 'PARTIAL') && settings.notifyOnFailure;
    const shouldNotifySuccess = record.status === 'SUCCESS' && settings.notifyOnSuccess;

    if (!shouldNotifyFailure && !shouldNotifySuccess) {
      return;
    }

    try {
      const notifSettings = this.syncService.getNotificationSettings();
      const triggerLabel = record.trigger === 'SCHEDULED' ? '定时备份' : '手动备份';
      const targetParts: string[] = [];
      if (record.localPath) {
        targetParts.push(
          `本地已保存${record.localPrunedCount > 0 ? `（清理 ${record.localPrunedCount} 份旧档）` : ''}`,
        );
      }
      if (record.webdavUploaded) {
        targetParts.push(
          `WebDAV 已上传${record.webdavPrunedCount > 0 ? `（清理 ${record.webdavPrunedCount} 份旧档）` : ''}`,
        );
      }

      if (record.status === 'SUCCESS') {
        await dispatchNotification(notifSettings, {
          event: 'sync_finished',
          title: `Tunesync ${triggerLabel}完成`,
          body: `文件：${record.fileName}（${formatBytesHuman(record.sizeBytes)}${record.encrypted ? '，已加密' : ''}）\n结果：${targetParts.join('，') || '已完成'}`,
        });
      } else {
        const statusLabel = record.status === 'PARTIAL' ? '部分失败' : '失败';
        await dispatchNotification(notifSettings, {
          event: 'sync_error',
          title: `Tunesync ${triggerLabel}${statusLabel}`,
          body: `${record.fileName ? `文件：${record.fileName}\n` : ''}${targetParts.length > 0 ? `成功项：${targetParts.join('，')}\n` : ''}错误：${record.errorMessage ?? '未知错误'}`,
        });
      }
    } catch {
      // Never fail backup run due to notification dispatch failure
    }
  }
}
