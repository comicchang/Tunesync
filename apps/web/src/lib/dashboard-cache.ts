import type {
  DashboardHomeDto,
  DashboardLinerNoteDto,
  DashboardLyricQuoteDto,
} from '@tunesync/shared';

export interface CachedDashboardHomeEntry {
  home: DashboardHomeDto;
  linerNote: DashboardLinerNoteDto | null;
  lyricQuote?: DashboardLyricQuoteDto | null;
  lyricSeed?: number;
  shuffleSeed: number;
  lensOffset: number;
  lensExclude?: string;
  fetchedAt: number;
  runsSignature: string;
}

export const dashboardHomeCache = new Map<string, CachedDashboardHomeEntry>();
export const enrichedLinerKeys = new Set<string>();

export function clearDashboardHomeCache(): void {
  dashboardHomeCache.clear();
  enrichedLinerKeys.clear();
}
