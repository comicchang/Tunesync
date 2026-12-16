const SAFE_HTTP_PROTOCOLS = new Set(['http:', 'https:']);
const SAFE_APP_DEEP_LINK_PROTOCOLS = new Set([
  'http:',
  'https:',
  'spotify:',
  'music:',
  'orpheus:',
  'tidal:',
  'deezer:',
  'qqmusic:',
]);

/**
 * Strictly allows only http(s) URLs to prevent stored XSS via `javascript:` / `data:` URIs.
 */
export function toSafeHttpUrl(raw?: string | null): string | undefined {
  const trimmed = raw?.trim();
  if (!trimmed) return undefined;
  try {
    const parsed = new URL(trimmed);
    if (!SAFE_HTTP_PROTOCOLS.has(parsed.protocol.toLowerCase())) {
      return undefined;
    }
    return parsed.toString();
  } catch {
    return undefined;
  }
}

/**
 * Allows only explicitly allowlisted music desktop deep-link schemes and http(s).
 */
export function toSafeAppDeepLink(raw?: string | null): string | undefined {
  const trimmed = raw?.trim();
  if (!trimmed) return undefined;
  try {
    const parsed = new URL(trimmed);
    if (!SAFE_APP_DEEP_LINK_PROTOCOLS.has(parsed.protocol.toLowerCase())) {
      return undefined;
    }
    return parsed.toString();
  } catch {
    return undefined;
  }
}
