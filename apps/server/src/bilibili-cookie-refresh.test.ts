import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  BilibiliAdapter,
  computeBilibiliCorrespondPath,
  mergeBilibiliSetCookies,
  normalizeBilibiliRefreshToken,
  parseBilibiliRefreshCsrf,
} from './adapters/bilibili.js';
import type { AccountContext, BilibiliCredentials } from './adapters/base.js';

describe('Bilibili Web Cookie auto-refresh protocol', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('normalizes pasted ac_time_value strings from DevTools console', () => {
    expect(normalizeBilibiliRefreshToken('  "a1b2c3d4e5f6"  ')).toBe('a1b2c3d4e5f6');
    expect(normalizeBilibiliRefreshToken("'deadbeef1234'")).toBe('deadbeef1234');
    expect(normalizeBilibiliRefreshToken('localStorage.ac_time_value = "tok999"')).toBe('tok999');
    expect(normalizeBilibiliRefreshToken('ac_time_value=tok888')).toBe('tok888');
    expect(normalizeBilibiliRefreshToken('   ')).toBeUndefined();
  });

  it('encrypts refresh timestamp into 256-hex-char RSA-OAEP correspondPath', () => {
    const hex = computeBilibiliCorrespondPath(1735000000000);
    expect(hex).toMatch(/^[0-9a-f]{256}$/);
  });

  it('parses refresh_csrf from correspond HTML', () => {
    const html = '<html><body><div id="1-name">0123456789abcdef0123456789abcdef</div></body></html>';
    expect(parseBilibiliRefreshCsrf(html)).toBe('0123456789abcdef0123456789abcdef');
    expect(parseBilibiliRefreshCsrf('<html><body>empty</body></html>')).toBeNull();
  });

  it('merges rotated Set-Cookie auth fields while preserving buvid3 and DedeUserID', () => {
    const merged = mergeBilibiliSetCookies(
      'SESSDATA=old_sess; bili_jct=old_csrf; DedeUserID=42; buvid3=keep_b3',
      [
        'SESSDATA=new_sess_val; Path=/; Domain=.bilibili.com; HttpOnly',
        'bili_jct=new_csrf_val; Path=/; Domain=.bilibili.com',
        'sid=fresh_sid; Path=/',
      ],
    );
    expect(merged).toContain('SESSDATA=new_sess_val');
    expect(merged).toContain('bili_jct=new_csrf_val');
    expect(merged).toContain('DedeUserID=42');
    expect(merged).toContain('buvid3=keep_b3');
    expect(merged).toContain('sid=fresh_sid');
    expect(merged).not.toContain('old_sess');
    expect(merged).not.toContain('old_csrf');
  });

  it('returns false without refreshing when cookie/info says refresh=false', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ code: 0, data: { refresh: false, timestamp: 1735000000000 } }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );

    const onUpdated = vi.fn(async () => {});
    const account: AccountContext<BilibiliCredentials> = {
      id: 'bili-test-1',
      platform: 'bilibili',
      displayName: 'Test Bili',
      storefront: null,
      authMode: 'cookie',
      credentials: {
        mode: 'cookie',
        cookie: 'SESSDATA=s1; bili_jct=c1; DedeUserID=42',
        refreshToken: 'old_rt_001',
      },
      onCredentialsUpdated: onUpdated,
    };

    const adapter = new BilibiliAdapter();
    const rotated = await adapter.ensureFreshCookieIfNeeded(account);
    expect(rotated).toBe(false);
    expect(onUpdated).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('performs full 4-step rotation and confirms using new cookie + old refresh_token', async () => {
    const calls: Array<{ url: string; method: string; cookie: string; body: string }> = [];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      const method = init?.method ?? 'GET';
      const headers = new Headers(init?.headers);
      const cookie = headers.get('Cookie') ?? '';
      const body = typeof init?.body === 'string' ? init.body : '';
      calls.push({ url, method, cookie, body });

      if (url.includes('/x/passport-login/web/cookie/info')) {
        return new Response(
          JSON.stringify({ code: 0, data: { refresh: true, timestamp: 1735000000123 } }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      if (url.includes('/correspond/1/')) {
        return new Response('<div id="1-name">csrf_hex_998877</div>', {
          status: 200,
          headers: { 'content-type': 'text/html' },
        });
      }
      if (url.includes('/x/passport-login/web/cookie/refresh')) {
        const respHeaders = new Headers({ 'content-type': 'application/json' });
        respHeaders.append('set-cookie', 'SESSDATA=rotated_sess; Path=/; HttpOnly');
        respHeaders.append('set-cookie', 'bili_jct=rotated_csrf; Path=/');
        return new Response(
          JSON.stringify({
            code: 0,
            data: { status: 0, message: '', refresh_token: 'new_rt_002' },
          }),
          { status: 200, headers: respHeaders },
        );
      }
      if (url.includes('/x/passport-login/web/confirm/refresh')) {
        return new Response(JSON.stringify({ code: 0, message: '0' }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      throw new Error(`Unexpected fetch URL: ${url}`);
    });

    let persisted: BilibiliCredentials | null = null;
    const account: AccountContext<BilibiliCredentials> = {
      id: 'bili-test-2',
      platform: 'bilibili',
      displayName: 'Test Bili',
      storefront: null,
      authMode: 'cookie',
      credentials: {
        mode: 'cookie',
        cookie: 'SESSDATA=old_sess; bili_jct=old_csrf; DedeUserID=42; buvid3=b3_keep',
        uid: '42',
        buvid3: 'b3_keep',
        refreshToken: 'old_rt_001',
      },
      onCredentialsUpdated: async (updated) => {
        persisted = updated;
      },
    };

    const adapter = new BilibiliAdapter();
    const rotated = await adapter.ensureFreshCookieIfNeeded(account);

    expect(rotated).toBe(true);
    expect(calls).toHaveLength(4);
    expect(calls[2]!.body).toContain('csrf=old_csrf');
    expect(calls[2]!.body).toContain('refresh_csrf=csrf_hex_998877');
    expect(calls[2]!.body).toContain('refresh_token=old_rt_001');

    // Confirm step MUST use NEW cookie + NEW csrf + OLD refresh_token
    expect(calls[3]!.cookie).toContain('SESSDATA=rotated_sess');
    expect(calls[3]!.body).toContain('csrf=rotated_csrf');
    expect(calls[3]!.body).toContain('refresh_token=old_rt_001');

    expect(persisted).not.toBeNull();
    expect(persisted!.cookie).toContain('SESSDATA=rotated_sess');
    expect(persisted!.cookie).toContain('bili_jct=rotated_csrf');
    expect(persisted!.cookie).toContain('buvid3=b3_keep');
    expect(persisted!.refreshToken).toBe('new_rt_002');
    expect(typeof persisted!.cookieRefreshedAt).toBe('number');
  });
});
