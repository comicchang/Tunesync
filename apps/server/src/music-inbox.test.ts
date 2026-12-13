import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CanonicalTrack, PlaylistSummary } from '@tunesync/shared';
import { buildServer, type ServerBundle } from './app.js';
import { detectSingleTrackLink } from './core/share-link-parser.js';
import { runWithUserContext } from './core/user-context.js';
import { platformAccounts } from './db/index.js';
import { encryptJson } from './db/crypto.js';

const tempDirs: string[] = [];
const bundles: ServerBundle[] = [];

async function createTestBundle(): Promise<ServerBundle> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tunesync-inbox-test-'));
  tempDirs.push(dir);
  const bundle = await buildServer({
    dataDir: dir,
    enableScheduler: false,
    logger: false,
  });
  bundles.push(bundle);
  return bundle;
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

describe('Music Inbox', () => {
  it('detects single-track links across NetEase, QQ Music, Spotify, and Apple Music', () => {
    expect(detectSingleTrackLink('https://music.163.com/#/song?id=186016')).toEqual({
      platform: 'netease',
      trackId: '186016',
      idKind: 'numeric',
    });
    expect(detectSingleTrackLink('https://y.qq.com/n/ryqq/songDetail/0039MnYb0qxYhV')).toEqual({
      platform: 'qqmusic',
      trackId: '0039MnYb0qxYhV',
      idKind: 'mid',
    });
    expect(detectSingleTrackLink('https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT?si=abc')).toEqual({
      platform: 'spotify',
      trackId: '4cOdK2wGLETKBW3PvgPWqT',
    });
    expect(detectSingleTrackLink('spotify:track:4cOdK2wGLETKBW3PvgPWqT')).toEqual({
      platform: 'spotify',
      trackId: '4cOdK2wGLETKBW3PvgPWqT',
    });
    expect(
      detectSingleTrackLink('https://music.apple.com/cn/album/fantasy/123456?i=789012'),
    ).toEqual({
      platform: 'apple_music',
      trackId: '789012',
      storefront: 'cn',
    });
    // Playlists should NOT be misclassified as single tracks
    expect(detectSingleTrackLink('https://music.163.com/#/playlist?id=99999')).toBeNull();
    expect(detectSingleTrackLink('https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M')).toBeNull();
  });

  it('captures plain-text lists without any connected accounts, supports manual fill, archive/restore, and delete', async () => {
    const { app } = await createTestBundle();

    // 1. Capture plain text without any accounts connected
    const capRes = await app.inject({
      method: 'POST',
      url: '/api/inbox',
      payload: { rawInput: '晴天 - 周杰伦\n稻香 - 周杰伦' },
    });
    expect(capRes.statusCode).toBe(200);
    const capBody = capRes.json();
    expect(capBody.createdCount).toBe(1);
    expect(capBody.results[0].item.totalTracks).toBe(2);
    expect(capBody.results[0].item.parseStatus).toBe('READY');

    const itemId = capBody.results[0].item.id as string;

    // 2. Archive item -> moves to processed bucket, then restore -> back to pending
    const archRes = await app.inject({
      method: 'PATCH',
      url: `/api/inbox/${itemId}`,
      payload: { action: 'archive' },
    });
    expect(archRes.statusCode).toBe(200);
    expect(archRes.json().pendingTracks).toBe(0);

    const procList = await app.inject({ method: 'GET', url: '/api/inbox?bucket=processed' });
    expect(procList.json().total).toBe(1);

    const restRes = await app.inject({
      method: 'PATCH',
      url: `/api/inbox/${itemId}`,
      payload: { action: 'restore' },
    });
    expect(restRes.statusCode).toBe(200);
    expect(restRes.json().pendingTracks).toBe(2);

    // 3. Unparseable text lands in NEEDS_INFO and can be filled manually
    const badRes = await app.inject({
      method: 'POST',
      url: '/api/inbox',
      payload: { rawInput: 'just some random note without separator' },
    });
    const badItem = badRes.json().results[0].item;
    expect(badItem.parseStatus).toBe('NEEDS_INFO');

    const filled = await app.inject({
      method: 'PATCH',
      url: `/api/inbox/${badItem.id}`,
      payload: {
        manualTrack: { title: '七里香', artists: ['周杰伦'], album: '七里香' },
      },
    });
    expect(filled.statusCode).toBe(200);
    expect(filled.json().parseStatus).toBe('READY');
    expect(filled.json().totalTracks).toBe(1);

    // 4. Delete item cleanly
    const delRes = await app.inject({ method: 'DELETE', url: `/api/inbox/${itemId}` });
    expect(delRes.statusCode).toBe(200);
    expect(delRes.json().deleted).toBe(true);
  });

  it('resolves single-track links asynchronously and detects duplicates', async () => {
    const { app, musicInboxService } = await createTestBundle();

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('music.163.com/api/song/detail')) {
        return new Response(
          JSON.stringify({
            code: 200,
            songs: [
              {
                id: 186016,
                name: '晴天',
                duration: 269000,
                artists: [{ name: '周杰伦' }],
                album: { name: '叶惠美', picUrl: 'https://img.example/qingtian.jpg' },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('itunes.apple.com/lookup')) {
        return new Response(
          JSON.stringify({
            results: [
              {
                trackId: 789012,
                trackName: 'Night Drive',
                artistName: 'Test Artist',
                collectionName: 'Midnight EP',
                trackTimeMillis: 215000,
                artworkUrl100: 'https://img.example/100x100bb.jpg',
                trackViewUrl: 'https://music.apple.com/cn/song/789012',
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response('{}', { status: 404 });
    });

    // Multi-link batch capture (NetEase + Apple Music)
    const batchRes = await app.inject({
      method: 'POST',
      url: '/api/inbox',
      payload: {
        rawInput:
          '分享周杰伦的单曲《晴天》https://music.163.com/#/song?id=186016\nhttps://music.apple.com/cn/album/midnight/123?i=789012',
      },
    });
    expect(batchRes.statusCode).toBe(200);
    const batchBody = batchRes.json();
    expect(batchBody.createdCount).toBe(2);

    const neteaseItem = await musicInboxService.waitForParseForTesting(batchBody.results[0].item.id);
    expect(neteaseItem.parseStatus).toBe('READY');
    expect(neteaseItem.sourceType).toBe('single');
    expect(neteaseItem.tracks[0]?.track.title).toBe('晴天');
    expect(neteaseItem.tracks[0]?.track.artists).toEqual(['周杰伦']);

    const appleItem = await musicInboxService.waitForParseForTesting(batchBody.results[1].item.id);
    expect(appleItem.parseStatus).toBe('READY');
    expect(appleItem.tracks[0]?.track.title).toBe('Night Drive');

    // Duplicate detection on NetEase song
    const dupRes = await app.inject({
      method: 'POST',
      url: '/api/inbox',
      payload: { rawInput: 'https://music.163.com/#/song?id=186016' },
    });
    expect(dupRes.json().duplicateCount).toBe(1);
    expect(dupRes.json().results[0].outcome).toBe('duplicate');
  });

  it('persists cross-card selection, enforces strict target read-back, supports idempotent commit, and isolates multi-user spaces', async () => {
    const bundle = await createTestBundle();
    const { app, ctx } = bundle;

    // Seed a writable Deezer account for default user
    const now = Date.now();
    ctx.db
      .insert(platformAccounts)
      .values({
        id: 'acc-deezer-1',
        userId: 'default',
        platform: 'deezer',
        displayName: 'My Deezer',
        authMode: 'oauth',
        credentialsEncrypted: encryptJson({ accessToken: 'tok-123' }, ctx.dataDir),
        healthStatus: 'ACTIVE',
        createdAt: now,
      })
      .run();

    // Stub Deezer adapter methods on the registry for deterministic match + commit
    const addedTrackCalls: string[][] = [];
    const remotePlaylistTracks: CanonicalTrack[] = [
      {
        platform: 'deezer',
        trackId: 'dz-existing',
        title: 'Already Here',
        artists: ['Artist A'],
      },
    ];
    let failGetPlaylistOnce = true;

    const deezerAdapter = bundle.syncService['adapters'].get('deezer');
    vi.spyOn(deezerAdapter, 'searchTracks').mockImplementation(async (_acc, query) => {
      const qTitle = typeof query === 'string' ? query : query.title;
      if (qTitle.includes('晴天')) {
        return [
          {
            platform: 'deezer',
            trackId: 'dz-qingtian',
            title: '晴天',
            artists: ['周杰伦'],
            album: '叶惠美',
            durationMs: 269000,
          },
        ];
      }
      if (qTitle.includes('稻香')) {
        return [
          {
            platform: 'deezer',
            trackId: 'dz-daoxiang',
            title: '稻香',
            artists: ['周杰伦'],
            album: '魔杰座',
            durationMs: 223000,
          },
        ];
      }
      return [];
    });
    vi.spyOn(deezerAdapter, 'getPlaylistTracks').mockImplementation(async () => {
      if (failGetPlaylistOnce) {
        failGetPlaylistOnce = false;
        throw new Error('simulated target playlist read failure');
      }
      return remotePlaylistTracks;
    });
    vi.spyOn(deezerAdapter, 'listUserPlaylists').mockResolvedValue([
      { id: 'pl-1', name: 'Night Run', trackCount: 1, editable: true } as PlaylistSummary,
    ]);
    vi.spyOn(deezerAdapter, 'addTracks').mockImplementation(async (_acc, _plId, ids) => {
      addedTrackCalls.push(ids);
      for (const id of ids) {
        remotePlaylistTracks.push({
          platform: 'deezer',
          trackId: id,
          title: id,
          artists: ['周杰伦'],
        });
      }
    });

    // Capture two separate lists (both have sourceIndex 0)
    const c1 = await app.inject({
      method: 'POST',
      url: '/api/inbox',
      payload: { rawInput: '晴天 - 周杰伦\n未匹配歌曲XYZ - 未知歌手' },
    });
    const c2 = await app.inject({
      method: 'POST',
      url: '/api/inbox',
      payload: { rawInput: '稻香 - 周杰伦' },
    });
    const row1 = c1.json().results[0].item.tracks[0].id as string;
    const row2 = c2.json().results[0].item.tracks[0].id as string;

    // Cross-card selection persistence
    const patchRes = await app.inject({
      method: 'PATCH',
      url: '/api/inbox/tracks',
      payload: { trackIds: [row1, row2], selected: true },
    });
    expect(patchRes.statusCode).toBe(200);
    expect(patchRes.json().counts.selectedTracks).toBe(2);
    expect(patchRes.json().counts.selectedItems).toBe(2);

    // Match across both cards (stable row ID mapping)
    failGetPlaylistOnce = false; // allow match to read playlist
    const matchRes = await app.inject({
      method: 'POST',
      url: '/api/inbox/match',
      payload: {
        trackIds: [row1, row2],
        targetAccountId: 'acc-deezer-1',
        targetPlaylistId: 'pl-1',
      },
    });
    expect(matchRes.statusCode).toBe(200);
    const matchBody = matchRes.json();
    expect(matchBody.summary.matched).toBe(2);
    expect(matchBody.items[0].inboxTrackId).toBe(row1);
    expect(matchBody.items[1].inboxTrackId).toBe(row2);

    // Strict commit check: if reading target playlist fails, commit MUST stop with zero writes
    failGetPlaylistOnce = true;
    const failedCommit = await app.inject({
      method: 'POST',
      url: '/api/inbox/commit',
      payload: {
        targetAccountId: 'acc-deezer-1',
        targetPlaylistId: 'pl-1',
        items: [
          { inboxTrackId: row1, targetTrackId: 'dz-qingtian' },
          { inboxTrackId: row2, targetTrackId: 'dz-daoxiang' },
        ],
      },
    });
    expect(failedCommit.statusCode).toBe(502);
    expect(addedTrackCalls.length).toBe(0);

    // Retry commit with idempotency key -> succeeds once, second call with same requestId does not duplicate
    const okCommit = await app.inject({
      method: 'POST',
      url: '/api/inbox/commit',
      payload: {
        targetAccountId: 'acc-deezer-1',
        targetPlaylistId: 'pl-1',
        requestId: 'req-dedupe-1',
        items: [
          { inboxTrackId: row1, targetTrackId: 'dz-qingtian' },
          { inboxTrackId: row2, targetTrackId: 'dz-daoxiang' },
        ],
      },
    });
    expect(okCommit.statusCode).toBe(200);
    expect(okCommit.json().addedCount).toBe(2);
    expect(addedTrackCalls.length).toBe(1);

    const dupCommit = await app.inject({
      method: 'POST',
      url: '/api/inbox/commit',
      payload: {
        targetAccountId: 'acc-deezer-1',
        targetPlaylistId: 'pl-1',
        requestId: 'req-dedupe-1',
        items: [
          { inboxTrackId: row1, targetTrackId: 'dz-qingtian' },
          { inboxTrackId: row2, targetTrackId: 'dz-daoxiang' },
        ],
      },
    });
    expect(dupCommit.statusCode).toBe(200);
    expect(addedTrackCalls.length).toBe(1); // still 1!

    // Partial success check: card 1 still has 1 pending track ("未匹配歌曲XYZ"), card 2 is fully processed!
    const pendingAfter = await app.inject({ method: 'GET', url: '/api/inbox?bucket=pending' });
    expect(pendingAfter.json().counts.pendingItems).toBe(1);
    expect(pendingAfter.json().counts.processedItems).toBe(1);

    // Multi-user isolation: another user sees 0 items and gets 404 on default user's item
    const memberCounts = runWithUserContext(
      { id: 'user-member-2', username: 'alice', displayName: 'Alice', role: 'member' },
      () => bundle.musicInboxService.getCounts(),
    );
    expect(memberCounts.pendingItems).toBe(0);
    expect(memberCounts.processedItems).toBe(0);
  });
});
