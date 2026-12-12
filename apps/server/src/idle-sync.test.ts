import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { buildServer } from './app.js';
import { buildRuleCronExpression, isWithinIdleWindow } from './core/scheduler.js';
import { encryptJson, platformAccounts } from './db/index.js';

function atLocalTime(hour: number, minute: number): Date {
  const d = new Date(2026, 5, 15, hour, minute, 0, 0);
  return d;
}

describe('Off-Peak (Idle) Scheduled Sync Rules', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop()!;
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  function makeDataDir(): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tunesync-idle-sync-'));
    tempDirs.push(dir);
    return dir;
  }

  it('evaluates same-day, cross-midnight, and full-day time windows accurately', () => {
    // Same-day: 00:00 -> 07:00
    expect(isWithinIdleWindow('00:00', '07:00', atLocalTime(0, 0))).toBe(true);
    expect(isWithinIdleWindow('00:00', '07:00', atLocalTime(6, 59))).toBe(true);
    expect(isWithinIdleWindow('00:00', '07:00', atLocalTime(7, 0))).toBe(false);
    expect(isWithinIdleWindow('00:00', '07:00', atLocalTime(14, 30))).toBe(false);

    // Cross-midnight: 23:00 -> 07:00
    expect(isWithinIdleWindow('23:00', '07:00', atLocalTime(22, 59))).toBe(false);
    expect(isWithinIdleWindow('23:00', '07:00', atLocalTime(23, 0))).toBe(true);
    expect(isWithinIdleWindow('23:00', '07:00', atLocalTime(0, 30))).toBe(true);
    expect(isWithinIdleWindow('23:00', '07:00', atLocalTime(6, 59))).toBe(true);
    expect(isWithinIdleWindow('23:00', '07:00', atLocalTime(7, 0))).toBe(false);
    expect(isWithinIdleWindow('23:00', '07:00', atLocalTime(15, 0))).toBe(false);

    // Equal start/end -> full 24h allowed
    expect(isWithinIdleWindow('03:00', '03:00', atLocalTime(15, 0))).toBe(true);
  });

  it('generates cron expressions aligned inside the off-peak window', () => {
    // Normal (disabled)
    expect(buildRuleCronExpression(1440, false, '23:00', '07:00')).toBe('0 3 * * *');
    expect(buildRuleCronExpression(120, false, '23:00', '07:00')).toBe('0 */2 * * *');

    // Daily off-peak anchors at start time
    expect(buildRuleCronExpression(1440, true, '09:15', '18:00')).toBe('15 9 * * *');
    expect(buildRuleCronExpression(1440, true, '23:30', '06:00')).toBe('30 23 * * *');

    // Cross-midnight every 2 hours
    expect(buildRuleCronExpression(120, true, '23:00', '07:00')).toBe('0 1,3,5,23 * * *');

    // Narrow window (3.5h) with 6h interval -> still runs once at window start
    expect(buildRuleCronExpression(360, true, '01:30', '05:00')).toBe('30 1 * * *');

    // Sub-hourly retains cadence (runtime guarded by isWithinIdleWindow)
    expect(buildRuleCronExpression(30, true, '00:00', '07:00')).toBe('*/30 * * * *');
  });

  it('persists off-peak sync settings through rules API and backup export/import', async () => {
    const bundle = await buildServer({ dataDir: makeDataDir(), enableScheduler: false });
    try {
      const now = Date.now();
      bundle.ctx.db
        .insert(platformAccounts)
        .values([
          {
            id: 'acc-src',
            platform: 'qqmusic',
            displayName: 'Source QQ',
            storefront: 'cn',
            authMode: 'public_only',
            credentialsEncrypted: encryptJson({ mode: 'public_only' }, bundle.ctx.dataDir),
            healthStatus: 'ACTIVE',
            createdAt: now,
          },
          {
            id: 'acc-dst',
            platform: 'spotify',
            displayName: 'Target Spotify',
            storefront: 'us',
            authMode: 'pkce',
            credentialsEncrypted: encryptJson(
              { clientId: 'cid', redirectUri: 'http://127.0.0.1:3000/api/auth/spotify/callback' },
              bundle.ctx.dataDir,
            ),
            healthStatus: 'ACTIVE',
            createdAt: now,
          },
        ])
        .run();

      // Reject invalid time format
      const badRes = await bundle.app.inject({
        method: 'POST',
        url: '/api/rules',
        payload: {
          name: 'Bad Time Rule',
          sourceAccountId: 'acc-src',
          sourcePlaylistId: 'pl-1',
          targetAccountId: 'acc-dst',
          targetPlaylistId: 'pl-2',
          idleSyncOnly: true,
          idleStartTime: '25:00',
          idleEndTime: '07:00',
        },
      });
      expect(badRes.statusCode).toBe(400);

      // Create rule with off-peak window
      const createRes = await bundle.app.inject({
        method: 'POST',
        url: '/api/rules',
        payload: {
          name: 'Overnight Ollama Sync',
          sourceAccountId: 'acc-src',
          sourcePlaylistId: 'pl-1',
          targetAccountId: 'acc-dst',
          targetPlaylistId: 'pl-2',
          pollIntervalMinutes: 120,
          idleSyncOnly: true,
          idleStartTime: '23:00',
          idleEndTime: '06:30',
        },
      });
      expect(createRes.statusCode).toBe(201);
      const created = createRes.json();
      expect(created.idleSyncOnly).toBe(true);
      expect(created.idleStartTime).toBe('23:00');
      expect(created.idleEndTime).toBe('06:30');

      // List rules returns off-peak fields
      const listRes = await bundle.app.inject({ method: 'GET', url: '/api/rules' });
      expect(listRes.statusCode).toBe(200);
      expect(listRes.json()[0]).toMatchObject({
        id: created.id,
        idleSyncOnly: true,
        idleStartTime: '23:00',
        idleEndTime: '06:30',
      });

      // Patch rule window
      const patchRes = await bundle.app.inject({
        method: 'PATCH',
        url: `/api/rules/${created.id}`,
        payload: {
          idleSyncOnly: true,
          idleStartTime: '01:00',
          idleEndTime: '05:30',
        },
      });
      expect(patchRes.statusCode).toBe(200);
      expect(patchRes.json()).toMatchObject({
        idleSyncOnly: true,
        idleStartTime: '01:00',
        idleEndTime: '05:30',
      });

      // Export & import backup preserves off-peak fields
      const exportRes = await bundle.app.inject({
        method: 'GET',
        url: '/api/backup/export?includeCredentials=0&includeHistory=0',
      });
      expect(exportRes.statusCode).toBe(200);
      const backup = exportRes.json();
      expect(backup.rules[0]).toMatchObject({
        idleSyncOnly: true,
        idleStartTime: '01:00',
        idleEndTime: '05:30',
      });

      const importRes = await bundle.app.inject({
        method: 'POST',
        url: '/api/backup/import',
        payload: { mode: 'replace', backup },
      });
      expect(importRes.statusCode).toBe(200);

      const afterImportRes = await bundle.app.inject({ method: 'GET', url: '/api/rules' });
      expect(afterImportRes.json()[0]).toMatchObject({
        idleSyncOnly: true,
        idleStartTime: '01:00',
        idleEndTime: '05:30',
      });
    } finally {
      await bundle.app.close();
      bundle.ctx.sqlite.close();
    }
  });
});
