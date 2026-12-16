import { Cron } from 'croner';
import { eq } from 'drizzle-orm';
import type { AutoBackupSettings } from '@tunesync/shared';
import { smartPlaylistRules, syncRules, type DbContext } from '../db/index.js';
import type { AutoBackupService } from './auto-backup.js';
import type { DailyDiscoveryService } from './daily-discovery.js';
import type { DailyMixService } from './daily-mix.js';
import type { DeadTrackMonitorService } from './dead-track-monitor.js';
import type { ReleaseRadarService } from './release-radar.js';
import type { SmartPlaylistService } from './smart-playlists.js';
import type { SyncService } from './sync-engine.js';
import { DEFAULT_USER_ID, getCurrentUserId, runWithUserContext } from './user-context.js';

export function parseTimeToMinutes(
  hhmm: string | null | undefined,
  fallbackMinutes: number,
): number {
  if (!hhmm) return fallbackMinutes;
  const match = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(hhmm.trim());
  if (!match) return fallbackMinutes;
  return Number(match[1]) * 60 + Number(match[2]);
}

export function isWithinIdleWindow(
  startHHMM: string | null | undefined,
  endHHMM: string | null | undefined,
  now: Date = new Date(),
): boolean {
  const startMin = parseTimeToMinutes(startHHMM, 0);
  const endMin = parseTimeToMinutes(endHHMM, 7 * 60);
  if (startMin === endMin) return true;
  const nowMin = now.getHours() * 60 + now.getMinutes();
  if (startMin < endMin) {
    return nowMin >= startMin && nowMin < endMin;
  }
  // Cross-midnight window (e.g. 23:00 -> 07:00)
  return nowMin >= startMin || nowMin < endMin;
}

export function buildRuleCronExpression(
  pollIntervalMinutes: number,
  idleSyncOnly?: boolean,
  idleStartTime?: string | null,
  idleEndTime?: string | null,
): string {
  if (!idleSyncOnly) {
    return minutesToCron(pollIntervalMinutes);
  }
  const startMin = parseTimeToMinutes(idleStartTime, 0);
  const endMin = parseTimeToMinutes(idleEndTime, 7 * 60);
  if (startMin === endMin) {
    return minutesToCron(pollIntervalMinutes);
  }
  const startH = Math.floor(startMin / 60);
  const startM = startMin % 60;
  const clamped = Math.max(5, Math.min(1440, Math.round(pollIntervalMinutes)));
  if (clamped < 60) {
    return `*/${clamped} * * * *`;
  }
  if (clamped >= 1440) {
    return `${startM} ${startH} * * *`;
  }
  const stepHours = Math.max(1, Math.min(23, Math.round(clamped / 60)));
  const windowMinutes = endMin > startMin ? endMin - startMin : 1440 - startMin + endMin;
  const hours: number[] = [];
  for (let offsetMin = 0; offsetMin < windowMinutes; offsetMin += stepHours * 60) {
    const totalMin = (startMin + offsetMin) % 1440;
    const h = Math.floor(totalMin / 60);
    if (!hours.includes(h)) {
      hours.push(h);
    }
  }
  if (hours.length === 0) {
    hours.push(startH);
  }
  hours.sort((a, b) => a - b);
  return `${startM} ${hours.join(',')} * * *`;
}

function minutesToCron(minutes: number): string {
  if (minutes >= 10080) return '0 4 * * 1';
  const clamped = Math.max(5, Math.min(1440, Math.round(minutes)));
  if (clamped < 60) {
    return `*/${clamped} * * * *`;
  }
  const hours = Math.max(1, Math.min(24, Math.round(clamped / 60)));
  if (hours >= 24) return '0 3 * * *';
  return `0 */${hours} * * *`;
}

function autoBackupToCron(
  settings: Pick<AutoBackupSettings, 'frequency' | 'timeOfDay' | 'dayOfWeek'>,
): string {
  const [hourRaw, minuteRaw] = settings.timeOfDay.split(':');
  const hour = Math.max(0, Math.min(23, Number(hourRaw) || 0));
  const minute = Math.max(0, Math.min(59, Number(minuteRaw) || 0));
  if (settings.frequency === 'weekly') {
    const dow = Math.max(0, Math.min(6, Math.round(settings.dayOfWeek)));
    return `${minute} ${hour} * * ${dow}`;
  }
  return `${minute} ${hour} * * *`;
}

export class SyncScheduler {
  private readonly jobs = new Map<string, Cron>();
  private readonly smartJobs = new Map<string, Cron>();
  private readonly dailyMixJobs = new Map<string, Cron>();
  private readonly deadTrackJobs = new Map<string, Cron>();
  private readonly dailyDiscoveryJobs = new Map<string, Cron>();
  private readonly releaseRadarJobs = new Map<string, Cron>();
  private autoBackupJob: Cron | null = null;
  private qqKeepaliveJob: Cron | null = null;

  constructor(
    private readonly ctx: DbContext,
    private readonly syncService: SyncService,
    private readonly autoBackupService?: AutoBackupService,
    private readonly deadTrackMonitor?: DeadTrackMonitorService,
    private readonly smartPlaylistService?: SmartPlaylistService,
    private readonly dailyDiscoveryService?: DailyDiscoveryService,
    private readonly releaseRadarService?: ReleaseRadarService,
    private readonly dailyMixService?: DailyMixService,
  ) {}

  startAll(): void {
    const rules = this.ctx.db.select().from(syncRules).all();
    for (const rule of rules) {
      if (rule.enabled) {
        this.scheduleRule(rule.id, rule.pollIntervalMinutes, {
          idleSyncOnly: Boolean(rule.idleSyncOnly),
          idleStartTime: rule.idleStartTime,
          idleEndTime: rule.idleEndTime,
        });
      }
    }
    if (this.smartPlaylistService) {
      const smartRules = this.ctx.db.select().from(smartPlaylistRules).all();
      for (const sRule of smartRules) {
        if (sRule.enabled && sRule.pollIntervalMinutes > 0) {
          this.scheduleSmartRule(sRule.id, sRule.pollIntervalMinutes);
        }
      }
    }
    this.reloadAutoBackup();
    this.reloadDeadTrackMonitor();
    this.reloadDailyDiscovery();
    this.reloadReleaseRadar();
    this.rescheduleDailyMix();
    this.startQQMusicKeepalive();
  }

  private startQQMusicKeepalive(): void {
    if (process.env.VITEST) return;
    if (this.qqKeepaliveJob) {
      this.qqKeepaliveJob.stop();
      this.qqKeepaliveJob = null;
    }
    // Proactively renew QQ Music (~72h) & Bilibili (ac_time_value) cookies every 12 hours,
    // and run lightweight SQLite retention pruning + PRAGMA optimize.
    this.qqKeepaliveJob = new Cron('0 */12 * * *', { protect: true }, async () => {
      try {
        await this.syncService.keepaliveQQMusicAccounts();
      } catch (err) {
        console.error('[scheduler] QQ Music cookie keepalive failed:', err);
      }
      try {
        await this.syncService.keepaliveBilibiliAccounts();
      } catch (err) {
        console.error('[scheduler] Bilibili cookie keepalive failed:', err);
      }
      this.runDbMaintenance();
    });
  }

  private runDbMaintenance(): void {
    try {
      const now = Date.now();
      const thirtyDaysAgo = now - 30 * 24 * 60 * 60 * 1000;
      const ninetyDaysAgo = now - 90 * 24 * 60 * 60 * 1000;
      this.ctx.sqlite
        .prepare('DELETE FROM artist_discovery_cache WHERE fetched_at < ?')
        .run(thirtyDaysAgo);
      // Retain at least the latest 100 runs per rule; prune older completed/failed runs beyond 90 days
      this.ctx.sqlite
        .prepare(
          `DELETE FROM sync_runs
           WHERE status != 'RUNNING'
             AND started_at < ?
             AND id NOT IN (
               SELECT id FROM (
                 SELECT id, ROW_NUMBER() OVER (PARTITION BY rule_id ORDER BY started_at DESC) AS rn
                 FROM sync_runs
               ) WHERE rn <= 100
             )`,
        )
        .run(ninetyDaysAgo);
      this.ctx.sqlite.pragma('optimize');
    } catch (err) {
      console.error('[scheduler] DB maintenance failed:', err);
    }
  }

  scheduleRule(
    ruleId: string,
    pollIntervalMinutes: number,
    idleConfig?: { idleSyncOnly?: boolean; idleStartTime?: string | null; idleEndTime?: string | null },
  ): void {
    this.unscheduleRule(ruleId);
    const expr = buildRuleCronExpression(
      pollIntervalMinutes,
      idleConfig?.idleSyncOnly,
      idleConfig?.idleStartTime,
      idleConfig?.idleEndTime,
    );
    const job = new Cron(expr, { protect: true }, async () => {
      try {
        const latest = this.ctx.db.select().from(syncRules).where(eq(syncRules.id, ruleId)).get();
        if (!latest || !latest.enabled) {
          return;
        }
        if (latest.idleSyncOnly && !isWithinIdleWindow(latest.idleStartTime, latest.idleEndTime)) {
          return;
        }
        const ownerId = latest.userId || DEFAULT_USER_ID;
        await runWithUserContext(
          {
            id: ownerId,
            username: ownerId,
            displayName: ownerId,
            role: ownerId === DEFAULT_USER_ID ? 'admin' : 'member',
          },
          () => this.syncService.runSyncRule(ruleId),
        );
      } catch (err) {
        console.error(`[scheduler] Rule ${ruleId} failed:`, err);
      }
    });
    this.jobs.set(ruleId, job);
  }

  reloadRule(ruleId: string): void {
    const rule = this.ctx.db.select().from(syncRules).where(eq(syncRules.id, ruleId)).get();
    if (!rule || !rule.enabled) {
      this.unscheduleRule(ruleId);
      return;
    }
    this.scheduleRule(rule.id, rule.pollIntervalMinutes, {
      idleSyncOnly: Boolean(rule.idleSyncOnly),
      idleStartTime: rule.idleStartTime,
      idleEndTime: rule.idleEndTime,
    });
  }

  unscheduleRule(ruleId: string): void {
    const existing = this.jobs.get(ruleId);
    if (existing) {
      existing.stop();
      this.jobs.delete(ruleId);
    }
  }

  scheduleSmartRule(ruleId: string, pollIntervalMinutes: number): void {
    this.unscheduleSmartRule(ruleId);
    if (!this.smartPlaylistService || pollIntervalMinutes <= 0) {
      return;
    }
    const expr = minutesToCron(pollIntervalMinutes);
    const job = new Cron(expr, { protect: true }, async () => {
      try {
        const latest = this.ctx.db
          .select()
          .from(smartPlaylistRules)
          .where(eq(smartPlaylistRules.id, ruleId))
          .get();
        if (!latest || !latest.enabled) return;
        const ownerId = latest.userId || DEFAULT_USER_ID;
        await runWithUserContext(
          {
            id: ownerId,
            username: ownerId,
            displayName: ownerId,
            role: ownerId === DEFAULT_USER_ID ? 'admin' : 'member',
          },
          () => this.smartPlaylistService?.runRule(ruleId, { dryRun: false }),
        );
      } catch (err) {
        console.error(`[scheduler] Smart playlist rule ${ruleId} failed:`, err);
      }
    });
    this.smartJobs.set(ruleId, job);
  }

  reloadSmartRule(ruleId: string): void {
    const rule = this.ctx.db
      .select()
      .from(smartPlaylistRules)
      .where(eq(smartPlaylistRules.id, ruleId))
      .get();
    if (!rule || !rule.enabled || rule.pollIntervalMinutes <= 0) {
      this.unscheduleSmartRule(ruleId);
      return;
    }
    this.scheduleSmartRule(rule.id, rule.pollIntervalMinutes);
  }

  unscheduleSmartRule(ruleId: string): void {
    const existing = this.smartJobs.get(ruleId);
    if (existing) {
      existing.stop();
      this.smartJobs.delete(ruleId);
    }
  }

  reloadAutoBackup(): void {
    if (this.autoBackupJob) {
      this.autoBackupJob.stop();
      this.autoBackupJob = null;
    }
    if (!this.autoBackupService) {
      return;
    }
    const settings = this.autoBackupService.getSanitizedSettings();
    if (!settings.enabled) {
      return;
    }
    const expr = autoBackupToCron(settings);
    this.autoBackupJob = new Cron(expr, { protect: true }, async () => {
      try {
        await this.autoBackupService?.runAutoBackup('SCHEDULED');
      } catch (err) {
        console.error('[scheduler] Auto-backup failed:', err);
      }
    });
  }

  getNextAutoBackupRunAt(): number | null {
    if (this.autoBackupJob) {
      return this.autoBackupJob.nextRun()?.getTime() ?? null;
    }
    if (!this.autoBackupService) {
      return null;
    }
    const settings = this.autoBackupService.getSanitizedSettings();
    if (!settings.enabled) {
      return null;
    }
    const probe = new Cron(autoBackupToCron(settings), { paused: true });
    const next = probe.nextRun()?.getTime() ?? null;
    probe.stop();
    return next;
  }

  private runAsOwner<T>(userId: string, fn: () => T): T {
    return runWithUserContext(
      {
        id: userId,
        username: userId,
        displayName: userId,
        role: userId === DEFAULT_USER_ID ? 'admin' : 'member',
      },
      fn,
    );
  }

  reloadDeadTrackMonitor(userId = getCurrentUserId()): void {
    const existing = this.deadTrackJobs.get(userId);
    if (existing) {
      existing.stop();
      this.deadTrackJobs.delete(userId);
    }
    if (!this.deadTrackMonitor) {
      return;
    }
    const settings = this.runAsOwner(userId, () => this.deadTrackMonitor!.getSettings(userId));
    if (!settings.enabled) {
      return;
    }
    const expr = autoBackupToCron(settings);
    const job = new Cron(expr, { protect: true }, async () => {
      try {
        await this.runAsOwner(userId, () => this.deadTrackMonitor!.runScan('SCHEDULED'));
      } catch (err) {
        console.error(`[scheduler] Dead-track monitor scan failed for ${userId}:`, err);
      }
    });
    this.deadTrackJobs.set(userId, job);
  }

  getNextDeadTrackScanAt(userId = getCurrentUserId()): number | null {
    const active = this.deadTrackJobs.get(userId);
    if (active) {
      return active.nextRun()?.getTime() ?? null;
    }
    if (!this.deadTrackMonitor) {
      return null;
    }
    const settings = this.runAsOwner(userId, () => this.deadTrackMonitor!.getSettings(userId));
    if (!settings.enabled) {
      return null;
    }
    const probe = new Cron(autoBackupToCron(settings), { paused: true });
    const next = probe.nextRun()?.getTime() ?? null;
    probe.stop();
    return next;
  }

  reloadDailyDiscovery(userId = getCurrentUserId()): void {
    const existing = this.dailyDiscoveryJobs.get(userId);
    if (existing) {
      existing.stop();
      this.dailyDiscoveryJobs.delete(userId);
    }
    if (!this.dailyDiscoveryService) {
      return;
    }
    const cfg = this.runAsOwner(userId, () => this.dailyDiscoveryService!.getConfig());
    if (!cfg.enabled) {
      return;
    }
    const expr = autoBackupToCron({
      frequency: 'daily',
      timeOfDay: cfg.scheduleTime || '07:30',
      dayOfWeek: 0,
    });
    const job = new Cron(expr, { protect: true }, async () => {
      try {
        await this.runAsOwner(userId, () =>
          this.dailyDiscoveryService!.generateDailyMix({ pushToTargets: true }),
        );
      } catch (err) {
        console.error(`[scheduler] Daily discovery run failed for ${userId}:`, err);
      }
    });
    this.dailyDiscoveryJobs.set(userId, job);
  }

  getNextDailyDiscoveryAt(userId = getCurrentUserId()): number | null {
    const active = this.dailyDiscoveryJobs.get(userId);
    if (active) {
      return active.nextRun()?.getTime() ?? null;
    }
    if (!this.dailyDiscoveryService) return null;
    const cfg = this.runAsOwner(userId, () => this.dailyDiscoveryService!.getConfig());
    if (!cfg.enabled) return null;
    const probe = new Cron(
      autoBackupToCron({
        frequency: 'daily',
        timeOfDay: cfg.scheduleTime || '07:30',
        dayOfWeek: 0,
      }),
      { paused: true },
    );
    const next = probe.nextRun()?.getTime() ?? null;
    probe.stop();
    return next;
  }

  reloadReleaseRadar(userId = getCurrentUserId()): void {
    const existing = this.releaseRadarJobs.get(userId);
    if (existing) {
      existing.stop();
      this.releaseRadarJobs.delete(userId);
    }
    if (!this.releaseRadarService) {
      return;
    }
    const cfg = this.runAsOwner(userId, () => this.releaseRadarService!.getConfig());
    if (!cfg.enabled) {
      return;
    }
    const expr = autoBackupToCron({
      frequency: cfg.frequency,
      timeOfDay: cfg.timeOfDay || '09:00',
      dayOfWeek: cfg.dayOfWeek,
    });
    const job = new Cron(expr, { protect: true }, async () => {
      try {
        await this.runAsOwner(userId, () =>
          this.releaseRadarService!.scanNewReleases({
            pushToTargets: true,
            notify: cfg.notifyOnNew,
          }),
        );
      } catch (err) {
        console.error(`[scheduler] Release radar scan failed for ${userId}:`, err);
      }
    });
    this.releaseRadarJobs.set(userId, job);
  }

  getNextReleaseRadarAt(userId = getCurrentUserId()): number | null {
    const active = this.releaseRadarJobs.get(userId);
    if (active) {
      return active.nextRun()?.getTime() ?? null;
    }
    if (!this.releaseRadarService) return null;
    const cfg = this.runAsOwner(userId, () => this.releaseRadarService!.getConfig());
    if (!cfg.enabled) return null;
    const probe = new Cron(
      autoBackupToCron({
        frequency: cfg.frequency,
        timeOfDay: cfg.timeOfDay || '09:00',
        dayOfWeek: cfg.dayOfWeek,
      }),
      { paused: true },
    );
    const next = probe.nextRun()?.getTime() ?? null;
    probe.stop();
    return next;
  }

  rescheduleDailyMix(): void {
    for (const job of this.dailyMixJobs.values()) {
      job.stop();
    }
    this.dailyMixJobs.clear();
    if (!this.dailyMixService) {
      return;
    }
    const configs = this.dailyMixService.listEnabledScheduleConfigs();
    for (const cfg of configs) {
      const expr = autoBackupToCron({
        frequency: 'daily',
        timeOfDay: cfg.scheduleTime || '08:00',
        dayOfWeek: 0,
      });
      const job = new Cron(
        expr,
        { protect: true, timezone: cfg.timezone },
        async () => {
          try {
            await this.dailyMixService?.runScheduledForUser(cfg.userId);
          } catch (err) {
            console.error(`[scheduler] Daily mix refresh failed for user ${cfg.userId}:`, err);
          }
        },
      );
      this.dailyMixJobs.set(cfg.userId, job);
    }
  }

  getDailyMixNextRunAt(userId = getCurrentUserId()): number | null {
    const active = this.dailyMixJobs.get(userId);
    if (active) {
      return active.nextRun()?.getTime() ?? null;
    }
    if (!this.dailyMixService) return null;
    const cfg = this.dailyMixService.getConfig(userId);
    if (!cfg.enabled) return null;
    const probe = new Cron(
      autoBackupToCron({
        frequency: 'daily',
        timeOfDay: cfg.scheduleTime || '08:00',
        dayOfWeek: 0,
      }),
      { paused: true, timezone: cfg.timezone },
    );
    const next = probe.nextRun()?.getTime() ?? null;
    probe.stop();
    return next;
  }

  stopAll(): void {
    for (const job of this.jobs.values()) {
      job.stop();
    }
    this.jobs.clear();
    for (const job of this.smartJobs.values()) {
      job.stop();
    }
    this.smartJobs.clear();
    for (const job of this.dailyMixJobs.values()) {
      job.stop();
    }
    this.dailyMixJobs.clear();
    if (this.autoBackupJob) {
      this.autoBackupJob.stop();
      this.autoBackupJob = null;
    }
    if (this.qqKeepaliveJob) {
      this.qqKeepaliveJob.stop();
      this.qqKeepaliveJob = null;
    }
    for (const job of this.deadTrackJobs.values()) {
      job.stop();
    }
    this.deadTrackJobs.clear();
    for (const job of this.dailyDiscoveryJobs.values()) {
      job.stop();
    }
    this.dailyDiscoveryJobs.clear();
    for (const job of this.releaseRadarJobs.values()) {
      job.stop();
    }
    this.releaseRadarJobs.clear();
  }
}
