import dns from 'node:dns/promises';
import net from 'node:net';

function parseIpv4Parts(ip: string): [number, number, number, number] | null {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  const nums = parts.map((p) => (/^\d+$/.test(p) ? Number(p) : Number.NaN));
  if (nums.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null;
  return [nums[0]!, nums[1]!, nums[2]!, nums[3]!];
}

function extractMappedIpv4FromIpv6(ip: string): string | null {
  const lower = ip.toLowerCase().replace(/^\[|\]$/g, '').split('%')[0] ?? '';
  if (lower.startsWith('::ffff:')) {
    const tail = lower.slice(7);
    if (net.isIPv4(tail)) return tail;
    // Hex form ::ffff:7f00:0001
    const hexParts = tail.split(':');
    if (hexParts.length === 2) {
      const hi = Number.parseInt(hexParts[0]!, 16);
      const lo = Number.parseInt(hexParts[1]!, 16);
      if (Number.isFinite(hi) && Number.isFinite(lo)) {
        return `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
      }
    }
  }
  return null;
}

/**
 * Always blocked even for self-hosted LAN services (Ollama, WebDAV, Navidrome, Jellyfin, Plex):
 * cloud metadata services (169.254.169.254, fd00:ec2::254), link-local, and 0.0.0.0/8.
 */
export function isCloudMetadataOrLinkLocalIp(rawIp: string): boolean {
  const ip = rawIp.trim().toLowerCase().replace(/^\[|\]$/g, '').split('%')[0] ?? '';
  const mappedV4 = extractMappedIpv4FromIpv6(ip);
  if (mappedV4) return isCloudMetadataOrLinkLocalIp(mappedV4);

  const v4 = parseIpv4Parts(ip);
  if (v4) {
    const [a, b] = v4;
    if (a === 0) return true; // 0.0.0.0/8
    if (a === 169 && b === 254) return true; // 169.254.0.0/16 (AWS/GCP/Azure metadata + link-local)
    return false;
  }

  if (net.isIPv6(ip)) {
    if (ip === '::') return true;
    if (ip.startsWith('fe8') || ip.startsWith('fe9') || ip.startsWith('fea') || ip.startsWith('feb')) {
      return true; // fe80::/10 link-local
    }
    if (ip === 'fd00:ec2::254') return true; // AWS IPv6 IMDS
    if (ip.startsWith('64:ff9b::')) return true; // NAT64 well-known prefix
  }
  return false;
}

/**
 * Blocks all non-public IPv4 & IPv6 ranges (RFC1918, loopback, CGNAT, link-local,
 * multicast, reserved, ULA, IPv4-mapped IPv6, NAT64).
 */
export function isPrivateOrReservedIp(rawIp: string): boolean {
  const ip = rawIp.trim().toLowerCase().replace(/^\[|\]$/g, '').split('%')[0] ?? '';
  if (isCloudMetadataOrLinkLocalIp(ip)) return true;

  const mappedV4 = extractMappedIpv4FromIpv6(ip);
  if (mappedV4) return isPrivateOrReservedIp(mappedV4);

  const v4 = parseIpv4Parts(ip);
  if (v4) {
    const [a, b] = v4;
    if (a === 10) return true; // 10.0.0.0/8
    if (a === 127) return true; // 127.0.0.0/8 loopback
    if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
    if (a === 192 && b === 168) return true; // 192.168.0.0/16
    if (a >= 224) return true; // 224.0.0.0/4 multicast + 240.0.0.0/4 reserved
    return false;
  }

  if (net.isIPv6(ip)) {
    if (ip === '::1') return true; // loopback
    if (ip.startsWith('fc') || ip.startsWith('fd')) return true; // fc00::/7 ULA
    if (ip.startsWith('ff')) return true; // ff00::/8 multicast
    return false;
  }

  return false;
}

export interface SafeUrlOptions {
  allowHttp?: boolean;
  allowPrivateLan?: boolean;
  allowedHostSuffixes?: readonly string[];
  exactHosts?: readonly string[];
  resolveDns?: boolean;
}

function hostMatchesSuffixes(hostname: string, suffixes: readonly string[]): boolean {
  const lower = hostname.toLowerCase();
  return suffixes.some((suffix) => {
    const s = suffix.toLowerCase();
    return s.startsWith('.') ? lower.endsWith(s) || lower === s.slice(1) : lower === s;
  });
}

export async function assertSafeOutboundUrl(
  rawUrl: string,
  options: SafeUrlOptions = {},
): Promise<URL> {
  const {
    allowHttp = false,
    allowPrivateLan = false,
    allowedHostSuffixes,
    exactHosts,
    resolveDns = true,
  } = options;

  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('无效的目标 URL');
  }

  const allowedProtocols = allowHttp ? ['https:', 'http:'] : ['https:'];
  if (!allowedProtocols.includes(parsed.protocol)) {
    throw new Error('不支持的目标协议');
  }
  if (parsed.username || parsed.password) {
    throw new Error('URL 不允许包含内嵌凭据');
  }

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) {
    throw new Error('无效的目标主机');
  }

  if (exactHosts && exactHosts.length > 0 && !exactHosts.some((h) => h.toLowerCase() === host)) {
    throw new Error('目标主机不在允许范围内');
  }
  if (
    allowedHostSuffixes &&
    allowedHostSuffixes.length > 0 &&
    !hostMatchesSuffixes(host, allowedHostSuffixes)
  ) {
    throw new Error('目标域名不在允许范围内');
  }

  const blockedCheck = allowPrivateLan ? isCloudMetadataOrLinkLocalIp : isPrivateOrReservedIp;

  if (!allowPrivateLan) {
    if (
      host === 'localhost' ||
      host.endsWith('.localhost') ||
      host.endsWith('.local') ||
      host.endsWith('.internal')
    ) {
      throw new Error('禁止访问内网或本地地址');
    }
  } else if (host === 'metadata.google.internal' || host === 'instance-data') {
    throw new Error('禁止访问云元数据地址');
  }

  if (net.isIP(host)) {
    if (blockedCheck(host)) {
      throw new Error('拒绝访问私有或受限网络地址');
    }
    return parsed;
  }

  if (resolveDns) {
    try {
      const records = await dns.lookup(host, { all: true, verbatim: true });
      if (records.length === 0) {
        throw new Error('无法解析目标主机');
      }
      for (const rec of records) {
        if (blockedCheck(rec.address)) {
          throw new Error('拒绝访问私有或受限网络地址');
        }
      }
    } catch (err) {
      if (err instanceof Error && (err.message.includes('受限') || err.message.includes('拒绝访问'))) {
        throw err;
      }
      // Allow DNS lookup errors to surface naturally on fetch when host is unreachable
    }
  }

  return parsed;
}

export async function fetchWithSafeRedirects(
  rawUrl: string,
  init: RequestInit,
  options: SafeUrlOptions & { maxRedirects?: number } = {},
): Promise<{ response: Response; finalUrl: string }> {
  const maxRedirects = options.maxRedirects ?? 3;
  let currentUrl = (await assertSafeOutboundUrl(rawUrl, options)).toString();

  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    const res = await fetch(currentUrl, {
      ...init,
      redirect: 'manual',
    });

    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location');
      await res.body?.cancel().catch(() => {});
      if (!location) {
        return { response: res, finalUrl: currentUrl };
      }
      if (hop === maxRedirects) {
        throw new Error('重定向次数过多');
      }
      const nextUrl = new URL(location, currentUrl).toString();
      currentUrl = (await assertSafeOutboundUrl(nextUrl, options)).toString();
      continue;
    }

    return { response: res, finalUrl: currentUrl };
  }

  throw new Error('重定向次数过多');
}

export async function readResponseBufferWithLimit(
  res: Response,
  maxBytes: number,
  abortController?: AbortController,
): Promise<Buffer> {
  const declaredLength = Number.parseInt(res.headers.get('content-length') || '0', 10);
  if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
    await res.body?.cancel().catch(() => {});
    throw new Error('PAYLOAD_TOO_LARGE');
  }

  if (!res.body) {
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.byteLength > maxBytes) {
      throw new Error('PAYLOAD_TOO_LARGE');
    }
    return buf;
  }

  const reader = res.body.getReader();
  const chunks: Buffer[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        abortController?.abort();
        await reader.cancel().catch(() => {});
        throw new Error('PAYLOAD_TOO_LARGE');
      }
      chunks.push(Buffer.from(value.buffer, value.byteOffset, value.byteLength));
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks, total);
}

export function sameUrlOrigin(a?: string | null, b?: string | null): boolean {
  const sa = a?.trim();
  const sb = b?.trim();
  if (!sa || !sb) return false;
  try {
    return new URL(sa).origin.toLowerCase() === new URL(sb).origin.toLowerCase();
  } catch {
    return false;
  }
}

export function stripQueryAndHash(rawUrl: string): string {
  const parsed = new URL(rawUrl.trim());
  parsed.search = '';
  parsed.hash = '';
  return parsed.toString().replace(/\/+$/, '');
}
