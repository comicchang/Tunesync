import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CanonicalTrack, PlaylistSummary } from '@tunesync/shared';
import { AdapterRegistry } from './adapters/index.js';
import type {
  AccountContext,
  MusicPlatformAdapter,
  PlatformCredentials,
  SearchQuery,
} from './adapters/base.js';
import { buildServer, type ServerBundle } from './app.js';
import {
  aggregateDailyMixSources,
  formatDateKeyInTimezone,
  getVirtualDailyMixPlaylistId,
} from './core/daily-mix.js';
import { runWithUserContext } from './core/user-context.js';
import { platformAccounts } from './db/index.js';
import { encryptJson } from './db/crypto.js';

const tempDirs: string[] = [];
const bundles: ServerBundle[] = [];

function makeTrack(
  platform: CanonicalTrack['platform'],
  id: string,
  title: string,
  artists: string[],
  extra: Partial<CanonicalTrack> = {},
): CanonicalTrack {
  return {
    platform,
    trackId: id,
    title,
    artists,
    album: extra.album ?? 'Test Album',
    durationMs: extra.durationMs ?? 240_000,
    ...extra,
  };
}

function makeMockAdapter(
  platform: 'netease' | 'qqmusic' | 'spotify',
  handlers: {
    getPlaylistTracks?: (acc: AccountContext, playlistId: string) => Promise<CanonicalTrack[]>;
    searchTracks?: (acc: AccountContext, query: SearchQuery) => Promise<CanonicalTrack[]>;
    addTracks?: (acc: AccountContext, playlistId: string, trackIds: string[]) => Promise<void>;
    listUserPlaylists?: (acc: AccountContext) => Promise<PlaylistSummary[]>;
  },
): MusicPlatformAdapter<PlatformCredentials> {
  return {
    platform,
    checkAuthHealth: async () => ({ status: 'ACTIVE', message: 'ok' }),
    listUserPlaylists:
      handlers.listUserPlaylists ??
      (async () => [{ id: 'pl-1', name: 'My Playlist', trackCount: 0, editable: true }]),
    getPlaylistFingerprint: async () => null,
    getPlaylistTracks: handlers.getPlaylistTracks ?? (async () => []),
    searchByIsrc: async () => new Map(),
    searchTracks: handlers.searchTracks ?? (async () => []),
    addTracks: handlers.addTracks ?? (async () => {}),
    removeTracks: async () => {},
  };
}

async function createTestBundle(adapters?: AdapterRegistry): Promise<ServerBundle> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tunesync-daily-mix-test-'));
  tempDirs.push(dir);
  const bundle = await buildServer({
    dataDir: dir,
    adapters,
    enableScheduler: false,
    logger: false,
  });
  bundles.push(bundle);
  return bundle;
}

function insertAccount(
  bundle: ServerBundle,
  id: string,
  platform: 'netease' | 'qqmusic' | 'spotify',
  displayName: string,
  userId = 'default',
): void {
  const now = Date.now();
  bundle.ctx.db
    .insert(platformAccounts)
    .values({
      id,
      userId,
      platform,
      displayName,
      authMode: 'cookie',
      credentialsEncrypted: encryptJson({ cookie: 'mock=1' }, bundle.ctx.dataDir),
      healthStatus: 'ACTIVE',
      createdAt: now,
    })
    .run();
}

afterEach(async () => {
  vi.restoreAllMocks();
  while (bundles.length > 0) {
    const b = bundles.pop();
    if (b) await b.app.close();
  }
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('Daily Mix Aggregator & Overlap Engine', () => {
  it('merges strict cross-platform overlaps by ISRC or title+artist+duration, while keeping Studio vs Live and conflicting ISRCs separate', () => {
    const neteaseTracks: CanonicalTrack[] = [
      // 1. Exact ISRC match with QQ #3
      makeTrack('netease', 'ne-1', '晴天', ['周杰伦'], {
        isrc: 'TW-A45-03-00101',
        durationMs: 269_000,
      }),
      // 2. Studio version (should NOT merge with QQ Live version)
      makeTrack('netease', 'ne-2', '稻香', ['周杰伦'], { durationMs: 223_000 }),
      // 3. Title+artist+duration match without ISRC (diff 1.5s <= 3s)
      makeTrack('netease', 'ne-3', '夜曲', ['周杰伦'], { durationMs: 226_000 }),
      // 4. Conflicting ISRC (should NEVER merge even with same title/artist)
      makeTrack('netease', 'ne-4', '七里香', ['周杰伦'], {
        isrc: 'TWA450400001',
        durationMs: 299_000,
      }),
      // 5. Duplicate within same platform (should dedupe, keep rank 1)
      makeTrack('netease', 'ne-1', '晴天', ['周杰伦'], {
        isrc: 'TW-A45-03-00101',
        durationMs: 269_000,
      }),
    ];

    const qqTracks: CanonicalTrack[] = [
      // 1. Live version of 稻香 -> must NOT merge with Studio 稻香
      makeTrack('qqmusic', 'qq-1', '稻香 (Live)', ['周杰伦'], { durationMs: 223_000 }),
      // 2. Same title/artist as 夜曲, duration diff 1.2s -> SHOULD merge
      makeTrack('qqmusic', 'qq-2', '夜曲', ['周杰伦'], { durationMs: 227_200 }),
      // 3. Exact ISRC match with 晴天
      makeTrack('qqmusic', 'qq-3', '晴天', ['周杰伦'], {
        isrc: 'TWA450300101',
        durationMs: 269_500,
      }),
      // 4. Different ISRC -> must NOT merge
      makeTrack('qqmusic', 'qq-4', '七里香', ['周杰伦'], {
        isrc: 'TWA450499999',
        durationMs: 299_000,
      }),
    ];

    const res = aggregateDailyMixSources([
      { platform: 'netease', accountId: 'acc-ne', accountName: 'NetEase', tracks: neteaseTracks },
      { platform: 'qqmusic', accountId: 'acc-qq', accountName: 'QQ', tracks: qqTracks },
    ]);

    expect(res.overlapCount).toBe(2);
    expect(res.interleavedZeroOverlap).toBe(false);
    expect(res.byPlatform.netease).toBe(4); // duplicate ne-1 deduped
    expect(res.byPlatform.qqmusic).toBe(4);

    // Top 2 groups must be the 2 overlaps sorted by bestRank
    expect(res.groups[0]!.isOverlap).toBe(true);
    expect(res.groups[0]!.title).toBe('晴天');
    expect(res.groups[0]!.matchReason).toBe('ISRC 编码一致');
    expect(res.groups[0]!.occurrences.map((o) => `${o.platform}:${o.rank}`)).toEqual([
      'netease:1',
      'qqmusic:3',
    ]);

    expect(res.groups[1]!.isOverlap).toBe(true);
    expect(res.groups[1]!.title).toBe('夜曲');

    // Studio vs Live remained two distinct non-overlap groups
    const daoxiangGroups = res.groups.filter((g) => g.title.includes('稻香'));
    expect(daoxiangGroups).toHaveLength(2);
    expect(daoxiangGroups.every((g) => !g.isOverlap)).toBe(true);

    // Conflicting ISRCs remained separate
    const qilixiangGroups = res.groups.filter((g) => g.title === '七里香');
    expect(qilixiangGroups).toHaveLength(2);
    expect(qilixiangGroups.every((g) => !g.isOverlap)).toBe(true);
  });

  it('interleaves zero-overlap days cleanly by original rank across platforms', () => {
    const res = aggregateDailyMixSources([
      {
        platform: 'netease',
        accountId: 'acc-ne',
        accountName: 'NE',
        tracks: [
          makeTrack('netease', 'n1', 'Song N1', ['Artist A']),
          makeTrack('netease', 'n2', 'Song N2', ['Artist B']),
        ],
      },
      {
        platform: 'qqmusic',
        accountId: 'acc-qq',
        accountName: 'QQ',
        tracks: [
          makeTrack('qqmusic', 'q1', 'Song Q1', ['Artist C']),
          makeTrack('qqmusic', 'q2', 'Song Q2', ['Artist D']),
        ],
      },
    ]);

    expect(res.overlapCount).toBe(0);
    expect(res.interleavedZeroOverlap).toBe(true);
    expect(res.groups.map((g) => g.title)).toEqual(['Song N1', 'Song Q1', 'Song N2', 'Song Q2']);
  });

  it('formats timezone-aware date keys accurately across midnight boundaries', () => {
    // 2026-05-01T20:30:00Z -> 2026-05-02 in Asia/Shanghai, 2026-05-01 in UTC and America/Los_Angeles
    const instant = new Date('2026-05-01T20:30:00.000Z');
    expect(formatDateKeyInTimezone(instant, 'UTC')).toBe('2026-05-01');
    expect(formatDateKeyInTimezone(instant, 'Asia/Shanghai')).toBe('2026-05-02');
    expect(formatDateKeyInTimezone(instant, 'America/Los_Angeles')).toBe('2026-05-01');
  });

  it('handles partial source failure honestly, recovers on retry, supports direct+cross match, and blocks commit on pre-read failure', async () => {
    let qqShouldFail = true;
    let targetPlaylistReadShouldFail = false;
    const addedCalls: Array<{ playlistId: string; trackIds: string[] }> = [];

    const adapters = new AdapterRegistry({
      netease: makeMockAdapter('netease', {
        getPlaylistTracks: async (_acc, pid) => {
          if (pid === getVirtualDailyMixPlaylistId('netease')) {
            return [
              makeTrack('netease', 'ne-101', '江南', ['林俊杰'], {
                durationMs: 267_000,
                coverUrl: 'https://img.example/ne101.jpg',
              }),
              makeTrack('netease', 'ne-102', '曹操', ['林俊杰'], { durationMs: 242_000 }),
            ];
          }
          if (pid === 'ne-pl-target') {
            if (targetPlaylistReadShouldFail) {
              throw new Error('upstream 503');
            }
            return [makeTrack('netease', 'ne-102', '曹操', ['林俊杰'])];
          }
          return [];
        },
        addTracks: async (_acc, playlistId, trackIds) => {
          addedCalls.push({ playlistId, trackIds });
        },
        listUserPlaylists: async () => [
          { id: 'ne-pl-target', name: '我的红心', trackCount: 1, editable: true },
        ],
      }),
      qqmusic: makeMockAdapter('qqmusic', {
        getPlaylistTracks: async (_acc, pid) => {
          if (pid === getVirtualDailyMixPlaylistId('qqmusic')) {
            if (qqShouldFail) {
              throw new Error('QQ Cookie expired');
            }
            return [
              makeTrack('qqmusic', 'qq-201', '江南', ['林俊杰'], {
                durationMs: 267_500,
                coverUrl: 'https://img.example/qq201.jpg',
              }),
              makeTrack('qqmusic', 'qq-202', '美人鱼', ['林俊杰'], { durationMs: 254_000 }),
            ];
          }
          return [];
        },
      }),
      spotify: makeMockAdapter('spotify', {
        searchTracks: async (_acc, queryTrack) => {
          if (queryTrack.title.includes('江南')) {
            return [
              makeTrack('spotify', 'sp-301', '江南', ['林俊杰'], { durationMs: 267_000 }),
            ];
          }
          return [];
        },
        getPlaylistTracks: async () => [],
        addTracks: async (_acc, playlistId, trackIds) => {
          addedCalls.push({ playlistId, trackIds });
        },
      }),
    });

    const bundle = await createTestBundle(adapters);
    insertAccount(bundle, 'acc-ne', 'netease', '我的网易云');
    insertAccount(bundle, 'acc-qq', 'qqmusic', '我的 QQ 音乐');
    insertAccount(bundle, 'acc-sp', 'spotify', 'My Spotify');

    // 1. Default config auto-picks NetEase + QQ
    const cfgRes = await bundle.app.inject({ method: 'GET', url: '/api/daily-mix/config' });
    expect(cfgRes.statusCode).toBe(200);
    expect(cfgRes.json().sources).toHaveLength(2);

    // 2. First refresh: NetEase succeeds, QQ fails -> comparable MUST be false
    const partialRes = await bundle.app.inject({
      method: 'POST',
      url: '/api/daily-mix/refresh',
      payload: { force: true },
    });
    expect(partialRes.statusCode).toBe(200);
    const partialView = partialRes.json();
    expect(partialView.configuredSourcesCount).toBe(2);
    expect(partialView.successfulSourcesCount).toBe(1);
    expect(partialView.comparable).toBe(false);
    expect(partialView.summary.totalGroups).toBe(2);
    expect(partialView.summary.overlapCount).toBe(0);
    const qqStatus = partialView.sources.find((s: { platform: string }) => s.platform === 'qqmusic');
    expect(qqStatus.status).toBe('FAILED');
    expect(qqStatus.lastError).toContain('QQ Cookie expired');

    // 3. Retry QQ only -> succeeds -> comparable becomes true and 江南 is overlap
    qqShouldFail = false;
    const recoveredRes = await bundle.app.inject({
      method: 'POST',
      url: '/api/daily-mix/refresh',
      payload: { accountIds: ['acc-qq'], force: true },
    });
    expect(recoveredRes.statusCode).toBe(200);
    const fullView = recoveredRes.json();
    expect(fullView.comparable).toBe(true);
    expect(fullView.successfulSourcesCount).toBe(2);
    expect(fullView.summary.overlapCount).toBe(1);
    expect(fullView.groups[0].title).toBe('江南');
    expect(fullView.groups[0].isOverlap).toBe(true);

    // 4. Same-platform match on NetEase: 江南 -> MATCHED (direct ID), 曹操 -> ALREADY_EXISTS
    const groupKeys = [fullView.groups[0].groupKey, fullView.groups[1].groupKey];
    const neGroupKeys = fullView.groups
      .filter((g: { title: string }) => g.title === '江南' || g.title === '曹操')
      .map((g: { groupKey: string }) => g.groupKey);
    expect(groupKeys.length).toBeGreaterThan(0);

    const matchNeRes = await bundle.app.inject({
      method: 'POST',
      url: '/api/daily-mix/match',
      payload: {
        dateKey: fullView.dateKey,
        groupKeys: neGroupKeys,
        targetAccountId: 'acc-ne',
        targetPlaylistId: 'ne-pl-target',
      },
    });
    expect(matchNeRes.statusCode).toBe(200);
    const matchNe = matchNeRes.json();
    expect(matchNe.summary.matched).toBe(1);
    expect(matchNe.summary.alreadyExists).toBe(1);

    // 5. Cross-platform match to Spotify for 江南
    const matchSpRes = await bundle.app.inject({
      method: 'POST',
      url: '/api/daily-mix/match',
      payload: {
        dateKey: fullView.dateKey,
        groupKeys: [fullView.groups[0].groupKey],
        targetAccountId: 'acc-sp',
      },
    });
    expect(matchSpRes.statusCode).toBe(200);
    expect(matchSpRes.json().summary.matched).toBe(1);
    expect(matchSpRes.json().items[0].selectedCandidate.track.trackId).toBe('sp-301');

    // 6. Strict pre-read failure on commit -> 502 and ZERO writes
    targetPlaylistReadShouldFail = true;
    const failCommit = await bundle.app.inject({
      method: 'POST',
      url: '/api/daily-mix/commit',
      payload: {
        targetAccountId: 'acc-ne',
        targetPlaylistId: 'ne-pl-target',
        trackIds: ['ne-101', 'ne-102'],
      },
    });
    expect(failCommit.statusCode).toBe(502);
    expect(addedCalls).toHaveLength(0);

    // 7. Commit succeeds when readable -> skips ne-102 (already exists) and writes only ne-101
    targetPlaylistReadShouldFail = false;
    const okCommit = await bundle.app.inject({
      method: 'POST',
      url: '/api/daily-mix/commit',
      payload: {
        targetAccountId: 'acc-ne',
        targetPlaylistId: 'ne-pl-target',
        trackIds: ['ne-101', 'ne-102'],
      },
    });
    expect(okCommit.statusCode).toBe(200);
    expect(okCommit.json().addedCount).toBe(1);
    expect(okCommit.json().skippedExistingCount).toBe(1);
    expect(addedCalls).toEqual([{ playlistId: 'ne-pl-target', trackIds: ['ne-101'] }]);

    // 8. Multi-user isolation: another user sees empty config & zero snapshots
    const otherUserView = runWithUserContext(
      { id: 'user-b', username: 'bob', displayName: 'Bob', role: 'member' },
      () => bundle.dailyMixService.getDailyMixView(fullView.dateKey),
    );
    expect(otherUserView.groups).toHaveLength(0);
    expect(otherUserView.configuredSourcesCount).toBe(0);
  });
});
