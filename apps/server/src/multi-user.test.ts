import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  AdapterRegistry,
  type MusicPlatformAdapter,
  type PlatformCredentials,
} from './adapters/index.js';
import { buildServer } from './app.js';
import { AsyncJobManager } from './core/async-jobs.js';
import { syncEventBus } from './core/events.js';
import { runWithUserContext } from './core/user-context.js';
import {
  deadTrackFindings,
  localMusicFolders,
  smartPlaylistRules,
  syncRules,
  syncTrackMappings,
  trackCatalogCache,
} from './db/index.js';

const tempDirs: string[] = [];
const cleanups: Array<() => Promise<void>> = [];

function createTempDataDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tunesync-multi-user-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (cleanups.length > 0) {
    const fn = cleanups.pop()!;
    await fn();
  }
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function extractSessionCookie(setCookieHeader: string | string[] | undefined): string {
  const raw = Array.isArray(setCookieHeader) ? setCookieHeader[0] : setCookieHeader;
  if (!raw) throw new Error('Missing Set-Cookie header');
  return raw.split(';')[0]!;
}

function createMinimalFakeAdapter(platform: 'qqmusic'): MusicPlatformAdapter<PlatformCredentials> {
  return {
    platform,
    async checkAuthHealth() {
      return { status: 'ACTIVE', message: 'ok' };
    },
    async listUserPlaylists() {
      return [];
    },
    async getPlaylistFingerprint() {
      return 'fp';
    },
    async getPlaylistTracks() {
      return [];
    },
    async searchByIsrc() {
      return new Map();
    },
    async searchTracks() {
      return [];
    },
    async addTracks() {},
    async removeTracks() {},
  };
}

describe('Lightweight Multi-User / Household Spaces', () => {
  it('keeps single-user default intact, isolates member spaces, enforces admin guards, and cascades on delete', async () => {
    const dataDir = createTempDataDir();
    const bundle = await buildServer({
      dataDir,
      adapters: new AdapterRegistry({ qqmusic: createMinimalFakeAdapter('qqmusic') }),
      enableScheduler: false,
    });
    cleanups.push(async () => {
      await bundle.app.close();
    });

    // 1. Default single-user mode: multiUserEnabled is false
    const status0 = await bundle.app.inject({ method: 'GET', url: '/api/auth/status' });
    expect(status0.statusCode).toBe(200);
    expect(status0.json().enabled).toBe(false);
    expect(status0.json().multiUserEnabled).toBe(false);

    // Enabling multi-user before password protection fails cleanly
    const earlyEnable = await bundle.app.inject({
      method: 'PUT',
      url: '/api/auth/multi-user',
      payload: { enabled: true },
    });
    expect(earlyEnable.statusCode).toBe(400);

    // 2. Enable admin password + enable multi-user mode
    const enablePwd = await bundle.app.inject({
      method: 'POST',
      url: '/api/auth/configure',
      payload: { action: 'enable', newPassword: 'admin-password-123' },
    });
    expect(enablePwd.statusCode).toBe(200);
    const adminCookie = extractSessionCookie(enablePwd.headers['set-cookie']);

    const enableMulti = await bundle.app.inject({
      method: 'PUT',
      url: '/api/auth/multi-user',
      headers: { cookie: adminCookie },
      payload: { enabled: true },
    });
    expect(enableMulti.statusCode).toBe(200);
    expect(enableMulti.json().status.multiUserEnabled).toBe(true);

    // 3. Admin creates an account & a member 'alice'
    const adminAccRes = await bundle.app.inject({
      method: 'POST',
      url: '/api/accounts/qqmusic',
      headers: { cookie: adminCookie },
      payload: { displayName: 'Admin QQ', mode: 'public_only' },
    });
    expect(adminAccRes.statusCode).toBe(201);
    const adminAccId = adminAccRes.json().id;

    const createAlice = await bundle.app.inject({
      method: 'POST',
      url: '/api/users',
      headers: { cookie: adminCookie },
      payload: {
        username: 'alice',
        displayName: 'Alice',
        password: 'alice-password-123',
        role: 'member',
      },
    });
    expect(createAlice.statusCode).toBe(201);
    const aliceId = createAlice.json().id;

    // 4. Alice logs in and sees an isolated empty space
    const aliceLogin = await bundle.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username: 'alice', password: 'alice-password-123', rememberMe: true },
    });
    expect(aliceLogin.statusCode).toBe(200);
    expect(aliceLogin.json().status.currentUser.username).toBe('alice');
    expect(aliceLogin.json().status.currentUser.role).toBe('member');
    const aliceCookie = extractSessionCookie(aliceLogin.headers['set-cookie']);

    const aliceAccounts0 = await bundle.app.inject({
      method: 'GET',
      url: '/api/accounts',
      headers: { cookie: aliceCookie },
    });
    expect(aliceAccounts0.statusCode).toBe(200);
    expect(aliceAccounts0.json()).toHaveLength(0);

    // Alice cannot delete or access Admin's account
    const crossDelete = await bundle.app.inject({
      method: 'DELETE',
      url: `/api/accounts/${adminAccId}`,
      headers: { cookie: aliceCookie },
    });
    expect(crossDelete.statusCode).toBe(404);

    // Alice cannot call admin-only endpoints
    const forbiddenUsers = await bundle.app.inject({
      method: 'GET',
      url: '/api/users',
      headers: { cookie: aliceCookie },
    });
    expect(forbiddenUsers.statusCode).toBe(403);
    expect(forbiddenUsers.json().code).toBe('ADMIN_REQUIRED');

    const forbiddenSettings = await bundle.app.inject({
      method: 'PUT',
      url: '/api/settings/ai',
      headers: { cookie: aliceCookie },
      payload: { mode: 'disabled' },
    });
    expect(forbiddenSettings.statusCode).toBe(403);

    for (const restrictedPath of [
      '/api/backup/export',
      '/api/settings/notifications',
      '/api/settings/auto-backup',
      '/api/mcp/settings',
    ]) {
      const restrictedRes = await bundle.app.inject({
        method: 'GET',
        url: restrictedPath,
        headers: { cookie: aliceCookie },
      });
      expect(restrictedRes.statusCode).toBe(403);
      expect(restrictedRes.json().code).toBe('ADMIN_REQUIRED');
    }

    // Alice creates her own account; Admin does NOT see Alice's account
    const aliceAccRes = await bundle.app.inject({
      method: 'POST',
      url: '/api/accounts/qqmusic',
      headers: { cookie: aliceCookie },
      payload: { displayName: 'Alice QQ', mode: 'public_only' },
    });
    expect(aliceAccRes.statusCode).toBe(201);

    const aliceAccounts1 = await bundle.app.inject({
      method: 'GET',
      url: '/api/accounts',
      headers: { cookie: aliceCookie },
    });
    expect(aliceAccounts1.json()).toHaveLength(1);
    expect(aliceAccounts1.json()[0].displayName).toBe('Alice QQ');

    const adminAccounts = await bundle.app.inject({
      method: 'GET',
      url: '/api/accounts',
      headers: { cookie: adminCookie },
    });
    expect(adminAccounts.json()).toHaveLength(1);
    expect(adminAccounts.json()[0].displayName).toBe('Admin QQ');

    // 5. Alice changes her own password
    const changePwd = await bundle.app.inject({
      method: 'POST',
      url: '/api/auth/change-my-password',
      headers: { cookie: aliceCookie },
      payload: { currentPassword: 'alice-password-123', newPassword: 'alice-new-password-456' },
    });
    expect(changePwd.statusCode).toBe(200);

    const reLogin = await bundle.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username: 'alice', password: 'alice-new-password-456' },
    });
    expect(reLogin.statusCode).toBe(200);
    const aliceNewCookie = extractSessionCookie(reLogin.headers['set-cookie']);

    // 6. Disabling Alice immediately invalidates her session cookie
    const disableRes = await bundle.app.inject({
      method: 'PATCH',
      url: `/api/users/${aliceId}`,
      headers: { cookie: adminCookie },
      payload: { disabled: true },
    });
    expect(disableRes.statusCode).toBe(200);

    const rejectedAfterDisable = await bundle.app.inject({
      method: 'GET',
      url: '/api/accounts',
      headers: { cookie: aliceNewCookie },
    });
    expect(rejectedAfterDisable.statusCode).toBe(401);

    // 7. Deleting Alice cascades her accounts while preserving Admin's account
    const delAlice = await bundle.app.inject({
      method: 'DELETE',
      url: `/api/users/${aliceId}`,
      headers: { cookie: adminCookie },
    });
    expect(delAlice.statusCode).toBe(200);

    const adminAccountsAfter = await bundle.app.inject({
      method: 'GET',
      url: '/api/accounts',
      headers: { cookie: adminCookie },
    });
    expect(adminAccountsAfter.json()).toHaveLength(1);
    expect(adminAccountsAfter.json()[0].id).toBe(adminAccId);
  });

  it('strictly isolates dead-track monitor, library audit, SSE events, async jobs, smart playlists, local folders, and creator subscriptions across users', async () => {
    const dataDir = createTempDataDir();
    const bundle = await buildServer({
      dataDir,
      adapters: new AdapterRegistry({ qqmusic: createMinimalFakeAdapter('qqmusic') }),
      enableScheduler: false,
    });
    cleanups.push(async () => {
      await bundle.app.close();
    });

    // Enable multi-user & create member alice
    const enablePwd = await bundle.app.inject({
      method: 'POST',
      url: '/api/auth/configure',
      payload: { action: 'enable', newPassword: 'admin-password-123' },
    });
    const adminCookie = extractSessionCookie(enablePwd.headers['set-cookie']);

    await bundle.app.inject({
      method: 'PUT',
      url: '/api/auth/multi-user',
      headers: { cookie: adminCookie },
      payload: { enabled: true },
    });

    const createAlice = await bundle.app.inject({
      method: 'POST',
      url: '/api/users',
      headers: { cookie: adminCookie },
      payload: {
        username: 'alice',
        displayName: 'Alice',
        password: 'alice-password-123',
        role: 'member',
      },
    });
    const aliceId = createAlice.json().id as string;

    const aliceLogin = await bundle.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username: 'alice', password: 'alice-password-123' },
    });
    const aliceCookie = extractSessionCookie(aliceLogin.headers['set-cookie']);

    // Seed Admin-owned account, rule, dead-track finding, smart playlist, local folder, and creator subscription
    const adminAccRes = await bundle.app.inject({
      method: 'POST',
      url: '/api/accounts/qqmusic',
      headers: { cookie: adminCookie },
      payload: { displayName: 'Admin QQ', mode: 'public_only' },
    });
    const adminAccId = adminAccRes.json().id as string;
    const now = Date.now();

    bundle.ctx.db
      .insert(deadTrackFindings)
      .values({
        id: 'dead-admin-1',
        accountId: adminAccId,
        platform: 'qqmusic',
        playlistId: 'pl-admin',
        playlistName: 'Admin Playlist',
        trackId: 'tr-dead-1',
        trackJson: JSON.stringify({
          platform: 'qqmusic',
          trackId: 'tr-dead-1',
          title: 'Admin Secret Song',
          artists: ['Admin Artist'],
        }),
        reason: 'NO_COPYRIGHT',
        status: 'OPEN',
        firstDetectedAt: now,
        lastDetectedAt: now,
      })
      .run();

    bundle.ctx.db
      .insert(syncRules)
      .values({
        id: 'rule-admin-sub',
        userId: 'default',
        name: 'Admin Creator Sub',
        sourceAccountId: adminAccId,
        sourcePlaylistId: 'creator:bilibili:12345',
        sourcePlaylistName: '追更: UP',
        targetAccountId: adminAccId,
        targetPlaylistId: 'pl-admin',
        targetPlaylistName: 'Admin Playlist',
        syncMode: 'APPEND_ONLY',
        versionPolicy: 'PREFER_STUDIO',
        enabled: true,
        pollIntervalMinutes: 60,
        createdAt: now,
      })
      .run();

    bundle.ctx.db
      .insert(trackCatalogCache)
      .values([
        {
          cacheKey: 'qqmusic:dup1',
          platform: 'qqmusic',
          trackId: 'dup1',
          title: 'Same Song',
          artistsJson: JSON.stringify(['Same Artist']),
          versionType: 'STUDIO',
          classifierSource: 'RULE',
          versionConfidence: 0.9,
          updatedAt: now,
        },
        {
          cacheKey: 'qqmusic:dup2',
          platform: 'qqmusic',
          trackId: 'dup2',
          title: 'Same Song',
          artistsJson: JSON.stringify(['Same Artist']),
          versionType: 'STUDIO',
          classifierSource: 'RULE',
          versionConfidence: 0.9,
          updatedAt: now,
        },
      ])
      .run();

    bundle.ctx.db
      .insert(syncTrackMappings)
      .values([
        {
          id: 'm1',
          ruleId: 'rule-admin-sub',
          sourceTrackKey: 'qqmusic:dup1',
          targetTrackKey: 'qqmusic:dup1',
          status: 'SYNCED',
          matchScore: 1,
          lastSyncedAt: now,
        },
        {
          id: 'm2',
          ruleId: 'rule-admin-sub',
          sourceTrackKey: 'qqmusic:dup2',
          targetTrackKey: 'qqmusic:dup2',
          status: 'SYNCED',
          matchScore: 1,
          lastSyncedAt: now,
        },
      ])
      .run();

    bundle.ctx.db
      .insert(smartPlaylistRules)
      .values({
        id: 'smart-admin-1',
        userId: 'default',
        name: 'Admin Smart List',
        filtersJson: '{}',
        targetAccountId: adminAccId,
        targetPlaylistId: 'pl-admin',
        syncMode: 'APPEND_ONLY',
        versionPolicy: 'PREFER_STUDIO',
        pollIntervalMinutes: 0,
        enabled: true,
        createdAt: now,
        updatedAt: now,
      })
      .run();

    bundle.ctx.db
      .insert(localMusicFolders)
      .values({
        id: 'folder-admin-1',
        userId: 'default',
        name: 'Admin NAS',
        folderPath: dataDir,
        trackCount: 10,
        losslessCount: 5,
        totalSizeBytes: 1024,
        createdAt: now,
      })
      .run();

    // Admin enables dead-track schedule
    await bundle.app.inject({
      method: 'PUT',
      url: '/api/dead-tracks/settings',
      headers: { cookie: adminCookie },
      payload: { enabled: true, frequency: 'daily', timeOfDay: '03:00' },
    });

    // 1. Dead-Track Monitor: Admin sees 1 OPEN finding & enabled schedule; Alice sees 0 & disabled
    const adminDeadStatus = await bundle.app.inject({
      method: 'GET',
      url: '/api/dead-tracks/status',
      headers: { cookie: adminCookie },
    });
    expect(adminDeadStatus.json().summary.open).toBe(1);
    expect(adminDeadStatus.json().settings.enabled).toBe(true);

    const aliceDeadStatus = await bundle.app.inject({
      method: 'GET',
      url: '/api/dead-tracks/status',
      headers: { cookie: aliceCookie },
    });
    expect(aliceDeadStatus.json().summary.open).toBe(0);
    expect(aliceDeadStatus.json().settings.enabled).toBe(false);
    expect(aliceDeadStatus.json().nextRunAt).toBeNull();

    const aliceDeadList = await bundle.app.inject({
      method: 'GET',
      url: '/api/dead-tracks',
      headers: { cookie: aliceCookie },
    });
    expect(aliceDeadList.json()).toHaveLength(0);

    // Alice cannot mutate or delete Admin's dead-track finding
    const alicePatchAdminDead = await bundle.app.inject({
      method: 'PATCH',
      url: '/api/dead-tracks/dead-admin-1',
      headers: { cookie: aliceCookie },
      payload: { status: 'IGNORED' },
    });
    expect(alicePatchAdminDead.statusCode).toBe(404);

    // 2. Library Audit: Admin sees duplicate group; Alice sees 0
    const adminAudit = await bundle.app.inject({
      method: 'GET',
      url: '/api/library/audit',
      headers: { cookie: adminCookie },
    });
    expect(adminAudit.json().scannedTrackCount).toBeGreaterThan(0);

    const aliceAudit = await bundle.app.inject({
      method: 'GET',
      url: '/api/library/audit',
      headers: { cookie: aliceCookie },
    });
    expect(aliceAudit.json().scannedTrackCount).toBe(0);
    expect(aliceAudit.json().groups).toHaveLength(0);

    // 3. Smart Playlists, Local Folders, and Creator Subscriptions: Alice sees empty lists
    const aliceSmart = await bundle.app.inject({
      method: 'GET',
      url: '/api/smart-playlists',
      headers: { cookie: aliceCookie },
    });
    expect(aliceSmart.json()).toHaveLength(0);

    const aliceFolders = await bundle.app.inject({
      method: 'GET',
      url: '/api/local-folders',
      headers: { cookie: aliceCookie },
    });
    expect(aliceFolders.json()).toHaveLength(0);

    const aliceSubs = await bundle.app.inject({
      method: 'GET',
      url: '/api/video-library/subscriptions',
      headers: { cookie: aliceCookie },
    });
    expect(aliceSubs.json()).toHaveLength(0);

    // 4. SSE Event Bus strictly scopes live sync events by userId
    const adminEvents: string[] = [];
    const aliceEvents: string[] = [];
    const unsubAdmin = syncEventBus.subscribe(
      (ev) => adminEvents.push(ev.message ?? ''),
      'default',
    );
    const unsubAlice = syncEventBus.subscribe(
      (ev) => aliceEvents.push(ev.message ?? ''),
      aliceId,
    );
    try {
      runWithUserContext(
        { id: 'default', username: 'admin', displayName: 'Admin', role: 'admin' },
        () => {
          syncEventBus.emit({
            type: 'track_processed',
            message: 'Admin Secret Track -> SYNCED',
            timestamp: Date.now(),
          });
        },
      );
      runWithUserContext(
        { id: aliceId, username: 'alice', displayName: 'Alice', role: 'member' },
        () => {
          syncEventBus.emit({
            type: 'track_processed',
            message: 'Alice Track -> SYNCED',
            timestamp: Date.now(),
          });
        },
      );
    } finally {
      unsubAdmin();
      unsubAlice();
    }
    expect(adminEvents).toEqual(['Admin Secret Track -> SYNCED']);
    expect(aliceEvents).toEqual(['Alice Track -> SYNCED']);

    // 5. AsyncJobManager strictly isolates background job polling by userId
    const jobMgr = new AsyncJobManager();
    const adminJob = runWithUserContext(
      { id: 'default', username: 'admin', displayName: 'Admin', role: 'admin' },
      () => jobMgr.start('admin-job', async () => ({ secret: true })),
    );
    expect(jobMgr.get(adminJob.jobId, 'default')).not.toBeNull();
    expect(jobMgr.get(adminJob.jobId, aliceId)).toBeNull();
  });
});
