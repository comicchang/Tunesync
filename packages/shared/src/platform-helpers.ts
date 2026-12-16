import type { Platform, VersionPolicy, VideoMatchOptions } from './schemas.js';

export const LOCAL_MEDIA_PLATFORMS = ['navidrome', 'jellyfin', 'plex'] as const;
export type LocalMediaPlatform = (typeof LOCAL_MEDIA_PLATFORMS)[number];

export function isLocalMediaPlatform(platform: Platform): platform is LocalMediaPlatform {
  return platform === 'navidrome' || platform === 'jellyfin' || platform === 'plex';
}

export const VIDEO_PLATFORMS = ['bilibili', 'youtube'] as const;
export type VideoPlatform = (typeof VIDEO_PLATFORMS)[number];

export function isVideoPlatform(platform: Platform): platform is VideoPlatform {
  return platform === 'bilibili' || platform === 'youtube';
}

export const VIDEO_CONTENT_PRIORITIES = [
  'OFFICIAL_MV',
  'STUDIO_AUDIO',
  'LIVE_PERFORMANCE',
] as const;
export type VideoContentPriority = (typeof VIDEO_CONTENT_PRIORITIES)[number];

export const DEFAULT_VIDEO_CONTENT_PRIORITIES: VideoContentPriority[] = [
  'OFFICIAL_MV',
  'STUDIO_AUDIO',
];

/**
 * Resolves the ordered, coexisting video content priorities from VideoMatchOptions.
 * - Explicit `contentPriorities` array takes precedence (deduplicated; empty array = ANY).
 * - Legacy rules without `contentPriorities` derive seamlessly from `contentMode`.
 */
export function resolveVideoContentPriorities(
  options?: Pick<VideoMatchOptions, 'contentMode' | 'contentPriorities'> | null,
): VideoContentPriority[] {
  if (Array.isArray(options?.contentPriorities)) {
    const seen = new Set<VideoContentPriority>();
    const result: VideoContentPriority[] = [];
    for (const p of options.contentPriorities) {
      if (
        (p === 'OFFICIAL_MV' || p === 'STUDIO_AUDIO' || p === 'LIVE_PERFORMANCE') &&
        !seen.has(p)
      ) {
        seen.add(p);
        result.push(p);
      }
    }
    return result;
  }

  const mode = options?.contentMode;
  if (mode === 'ANY') return [];
  if (mode === 'OFFICIAL_MV') return ['OFFICIAL_MV'];
  if (mode === 'LIVE_PERFORMANCE') return ['LIVE_PERFORMANCE'];
  if (mode === 'STUDIO_AUDIO') return ['STUDIO_AUDIO'];
  return [...DEFAULT_VIDEO_CONTENT_PRIORITIES];
}

export const VERSION_PRIORITY_TYPES = [
  'STUDIO',
  'LIVE',
  'ACOUSTIC',
  'REMIX',
  'INSTRUMENTAL',
] as const;
export type VersionPriorityType = (typeof VERSION_PRIORITY_TYPES)[number];

export const DEFAULT_VERSION_PRIORITIES: VersionPriorityType[] = [
  'STUDIO',
  'LIVE',
  'ACOUSTIC',
];

export interface ResolvedVersionPreferences {
  followSourceFirst: boolean;
  priorities: VersionPriorityType[];
  strictOnly: boolean;
  reviewOnFallback: boolean;
}

export function resolveRuleVersionPreferences(input?: {
  versionPolicy?: VersionPolicy | null;
  versionPriorities?: VersionPriorityType[] | null;
  strictVersionOnly?: boolean | null;
  reviewOnVersionFallback?: boolean | null;
}): ResolvedVersionPreferences {
  const policy = input?.versionPolicy ?? 'PREFER_STUDIO';
  const reviewOnFallback = Boolean(input?.reviewOnVersionFallback);

  if (Array.isArray(input?.versionPriorities) && input.versionPriorities.length > 0) {
    const seen = new Set<VersionPriorityType>();
    const priorities: VersionPriorityType[] = [];
    for (const item of input.versionPriorities) {
      if (
        (item === 'STUDIO' ||
          item === 'LIVE' ||
          item === 'ACOUSTIC' ||
          item === 'REMIX' ||
          item === 'INSTRUMENTAL') &&
        !seen.has(item)
      ) {
        seen.add(item);
        priorities.push(item);
      }
    }
    if (priorities.length > 0) {
      return {
        followSourceFirst: policy === 'KEEP_ORIGINAL',
        priorities,
        strictOnly:
          input?.strictVersionOnly !== undefined && input?.strictVersionOnly !== null
            ? Boolean(input.strictVersionOnly)
            : policy === 'STRICT_STUDIO' || policy === 'STRICT_LIVE',
        reviewOnFallback,
      };
    }
  }

  if (policy === 'STRICT_STUDIO') {
    return {
      followSourceFirst: false,
      priorities: ['STUDIO'],
      strictOnly: true,
      reviewOnFallback,
    };
  }
  if (policy === 'STRICT_LIVE') {
    return {
      followSourceFirst: false,
      priorities: ['LIVE'],
      strictOnly: true,
      reviewOnFallback,
    };
  }
  if (policy === 'PREFER_LIVE') {
    return {
      followSourceFirst: false,
      priorities: ['LIVE', 'STUDIO', 'ACOUSTIC'],
      strictOnly: Boolean(input?.strictVersionOnly),
      reviewOnFallback,
    };
  }
  if (policy === 'KEEP_ORIGINAL') {
    return {
      followSourceFirst: true,
      priorities: ['STUDIO', 'LIVE', 'ACOUSTIC'],
      strictOnly: Boolean(input?.strictVersionOnly),
      reviewOnFallback,
    };
  }
  return {
    followSourceFirst: false,
    priorities: ['STUDIO', 'LIVE', 'ACOUSTIC'],
    strictOnly: Boolean(input?.strictVersionOnly),
    reviewOnFallback,
  };
}
