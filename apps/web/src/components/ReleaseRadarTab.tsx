import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Ban,
  Bell,
  BookmarkPlus,
  Check,
  ChevronDown,
  Clock,
  LayoutGrid,
  List,
  Loader2,
  MoreHorizontal,
  Pause,
  Pin,
  Play,
  Plus,
  Radio,
  RefreshCw,
  Save,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import type {
  DailyDiscoveryTargetMode,
  Platform,
  PlatformAccountDto,
  PlaylistSummary,
  ReleaseRadarConfigDto,
  ReleaseRadarRunDto,
  ReleaseRadarTrackDto,
} from '@tunesync/shared';
import { api } from '../api';
import { PlatformBadge, formatDuration, getPlatformLabel } from './Badges';
import { PlatformLogo } from './PlatformLogos';
import { VinylCheckButton, VinylSleeveThumb } from './TactileRecordPrimitives';
import {
  Button,
  Card,
  CardBody,
  CardHeader,
  Input,
  Modal,
  Pill,
  Select,
  TimePicker,
  cn,
} from './ui';
import { useI18n, type TranslationKey } from '../lib/i18n';

interface ReleaseRadarTabProps {
  accounts: PlatformAccountDto[];
  onNotify: (msg: string, isError?: boolean) => void;
}

type RadarViewMode = 'gallery' | 'timeline';

const VIEW_MODE_KEY = 'tunesync_release_radar_view_mode';

function isWritableMusicAccount(acc: PlatformAccountDto): boolean {
  if (acc.platform === 'bilibili' || acc.platform === 'youtube') return false;
  if (acc.authMode === 'public_only') return false;
  return true;
}

function getPlatformExternalUrl(platform: Platform, trackId: string, url?: string): string | null {
  if (url) return url;
  if (platform === 'qqmusic') return `https://y.qq.com/n/ryqq/songDetail/${trackId}`;
  if (platform === 'spotify') return `https://open.spotify.com/track/${trackId}`;
  if (platform === 'deezer') return `https://www.deezer.com/track/${trackId}`;
  if (platform === 'netease') return `https://music.163.com/#/song?id=${trackId}`;
  if (platform === 'tidal') return `https://tidal.com/browse/track/${trackId}`;
  if (platform === 'youtube_music') return `https://music.youtube.com/watch?v=${trackId}`;
  return null;
}

function formatDateTime(ts: number): string {
  return new Date(ts).toLocaleString(undefined, {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function daysSinceRelease(releaseDate: string): number | null {
  const parsed = Date.parse(releaseDate);
  if (!Number.isFinite(parsed)) return null;
  const diffDays = Math.floor((Date.now() - parsed) / 86_400_000);
  return Math.max(0, diffDays);
}

const WEEKDAY_OPTIONS: Array<{ value: number; labelKey: TranslationKey }> = [
  { value: 5, labelKey: 'releaseRadar.weekdayFri' },
  { value: 6, labelKey: 'releaseRadar.weekdaySat' },
  { value: 0, labelKey: 'releaseRadar.weekdaySun' },
  { value: 1, labelKey: 'releaseRadar.weekdayMon' },
  { value: 2, labelKey: 'releaseRadar.weekdayTue' },
  { value: 3, labelKey: 'releaseRadar.weekdayWed' },
  { value: 4, labelKey: 'releaseRadar.weekdayThu' },
];

const WINDOW_OPTIONS = [
  { value: 14, labelKey: 'releaseRadar.window14' as TranslationKey },
  { value: 30, labelKey: 'releaseRadar.window30' as TranslationKey },
  { value: 60, labelKey: 'releaseRadar.window60' as TranslationKey },
];

type BinBayId = 'bay0' | 'bay1' | 'bay2';
type BinFilter =
  | { type: 'bay'; bayId: BinBayId }
  | { type: 'release'; releaseKey: string }
  | null;

interface ReleaseGroup {
  key: string;
  album: string;
  artist: string;
  releaseType: ReleaseRadarTrackDto['releaseType'];
  releaseDate: string;
  age: number;
  coverUrl: string | null;
  tracks: ReleaseRadarTrackDto[];
  uncollectedCount: number;
  inLibraryAll: boolean;
  seedArtistPinned: boolean;
}

function getReleaseSleeveKey(tr: ReleaseRadarTrackDto): string {
  return `${(tr.album || tr.title).toLowerCase()}::${(tr.artists[0] ?? '').toLowerCase()}`;
}

function groupTracksIntoReleases(
  tracks: ReleaseRadarTrackDto[],
  fallbackWindowDays: number,
): ReleaseGroup[] {
  const typeRank: Record<ReleaseRadarTrackDto['releaseType'], number> = {
    album: 3,
    ep: 2,
    single: 1,
  };
  const map = new Map<string, ReleaseGroup>();
  for (const tr of tracks) {
    const key = getReleaseSleeveKey(tr);
    const existing = map.get(key);
    const age = daysSinceRelease(tr.releaseDate) ?? fallbackWindowDays;
    if (!existing) {
      map.set(key, {
        key,
        album: tr.album || tr.title,
        artist: tr.artists[0] ?? tr.seedArtist,
        releaseType: tr.releaseType,
        releaseDate: tr.releaseDate,
        age,
        coverUrl: tr.coverUrl ?? null,
        tracks: [tr],
        uncollectedCount: tr.inLibrary ? 0 : 1,
        inLibraryAll: tr.inLibrary,
        seedArtistPinned: Boolean(tr.seedArtistPinned),
      });
    } else {
      existing.tracks.push(tr);
      if (typeRank[tr.releaseType] > typeRank[existing.releaseType]) {
        existing.releaseType = tr.releaseType;
      }
      if (!existing.coverUrl && tr.coverUrl) existing.coverUrl = tr.coverUrl;
      if (age < existing.age) {
        existing.age = age;
        existing.releaseDate = tr.releaseDate;
      }
      if (!tr.inLibrary) {
        existing.uncollectedCount += 1;
        existing.inLibraryAll = false;
      }
      if (tr.seedArtistPinned) existing.seedArtistPinned = true;
    }
  }
  return Array.from(map.values());
}

function getBinBayDefs(windowDays: number): Array<{
  id: BinBayId;
  labelKey: TranslationKey;
  minAge: number;
  maxAge: number;
}> {
  if (windowDays <= 14) {
    return [
      { id: 'bay0', labelKey: 'releaseRadar.binTab3d', minAge: 0, maxAge: 3 },
      { id: 'bay1', labelKey: 'releaseRadar.binTab7d', minAge: 4, maxAge: 7 },
      { id: 'bay2', labelKey: 'releaseRadar.binTab14d', minAge: 8, maxAge: 999 },
    ];
  }
  if (windowDays <= 30) {
    return [
      { id: 'bay0', labelKey: 'releaseRadar.binTab7d', minAge: 0, maxAge: 7 },
      { id: 'bay1', labelKey: 'releaseRadar.binTab14d', minAge: 8, maxAge: 14 },
      { id: 'bay2', labelKey: 'releaseRadar.binTab30d', minAge: 15, maxAge: 999 },
    ];
  }
  return [
    { id: 'bay0', labelKey: 'releaseRadar.binTab7d', minAge: 0, maxAge: 7 },
    { id: 'bay1', labelKey: 'releaseRadar.binTab30d', minAge: 8, maxAge: 30 },
    { id: 'bay2', labelKey: 'releaseRadar.binTab60d', minAge: 31, maxAge: 999 },
  ];
}

/**
 * Tokyo record-store pale-oak & brushed-aluminum slotted new-arrivals display bin:
 * - Clicking a divider tab filters the track list below to that recency band (click again to clear)
 * - Clicking any LP jacket filters the track list below directly to that release (click again to clear)
 * - All sleeves rest level inside the oak slot; hovering parts neighboring jackets horizontally
 */
function RecordShopArrivalsBin({
  tracks,
  windowDays,
  isSweeping,
  binFilter,
  onChangeFilter,
  playingTrackId,
  onTogglePreview,
  onSaveTrack,
  canSave,
  getReleaseTypeLabel,
  t,
}: {
  tracks: ReleaseRadarTrackDto[];
  windowDays: number;
  isSweeping: boolean;
  binFilter: BinFilter;
  onChangeFilter: (next: BinFilter) => void;
  playingTrackId: string | null;
  onTogglePreview: (track: ReleaseRadarTrackDto) => void;
  onSaveTrack: (track: ReleaseRadarTrackDto) => void;
  canSave: boolean;
  getReleaseTypeLabel: (type: ReleaseRadarTrackDto['releaseType']) => string;
  t: (key: TranslationKey, params?: Record<string, string | number>) => string;
}) {
  // Group tracks into distinct releases (Album / EP / Single), newest first
  const sleeves = useMemo(() => {
    const groups = groupTracksIntoReleases(tracks, windowDays);
    groups.sort((a, b) => a.age - b.age);
    return groups;
  }, [tracks, windowDays]);

  const bays = useMemo(
    () =>
      getBinBayDefs(windowDays).map((def) => ({
        ...def,
        items: sleeves.filter((s) => s.age >= def.minAge && s.age <= def.maxAge),
      })),
    [sleeves, windowDays],
  );

  const [hovered, setHovered] = useState<{ bayIdx: number; sIdx: number } | null>(null);

  const formatMmDd = (releaseDate: string) =>
    releaseDate.length >= 10 ? releaseDate.slice(5, 10) : releaseDate;

  const hoveredEntry =
    hovered !== null ? (bays[hovered.bayIdx]?.items[hovered.sIdx] ?? null) : null;

  const selectedReleaseEntry = useMemo(() => {
    if (binFilter?.type !== 'release') return null;
    for (const bay of bays) {
      const found = bay.items.find((it) => it.key === binFilter.releaseKey);
      if (found) return found;
    }
    return null;
  }, [bays, binFilter]);

  const selectedBay =
    binFilter?.type === 'bay' ? (bays.find((b) => b.id === binFilter.bayId) ?? null) : null;

  const placardEntry = hoveredEntry ?? selectedReleaseEntry;

  const handleToggleBay = (bayId: BinBayId) => {
    if (binFilter?.type === 'bay' && binFilter.bayId === bayId) {
      onChangeFilter(null);
    } else {
      onChangeFilter({ type: 'bay', bayId });
    }
  };

  const handleToggleRelease = (releaseKey: string) => {
    if (binFilter?.type === 'release' && binFilter.releaseKey === releaseKey) {
      onChangeFilter(null);
    } else {
      onChangeFilter({ type: 'release', releaseKey });
    }
  };

  return (
    <div className="px-5 sm:px-6 pb-4 select-none">
      {/* Row 1: Raised Record-Shop Plastic Index Divider Tabs */}
      <div className="grid grid-cols-3 gap-2 px-2 sm:px-3 relative z-10 -mb-[1px]">
        {bays.map((bay) => {
          const isBaySelected = binFilter?.type === 'bay' && binFilter.bayId === bay.id;
          const hasSelectedSleeve =
            binFilter?.type === 'release' &&
            bay.items.some((it) => it.key === binFilter.releaseKey);
          const isHighlighted = isBaySelected || hasSelectedSleeve;

          return (
            <button
              key={bay.id}
              type="button"
              onClick={() => handleToggleBay(bay.id)}
              aria-pressed={isBaySelected}
              className={cn(
                'relative h-9 flex items-center justify-center gap-1.5 rounded-t-[10px] border px-2.5 text-[11.5px] sm:text-[12px] transition-colors cursor-pointer focus:outline-none',
                isHighlighted
                  ? 'bg-white dark:bg-zinc-900 border-[#CFCBC3] dark:border-zinc-600 border-b-transparent font-semibold text-[#141413] dark:text-zinc-100 shadow-[0_-2px_6px_rgba(20,18,14,0.03)]'
                  : 'bg-[#F6F5F2] hover:bg-[#FAF9F6] dark:bg-zinc-800/70 dark:hover:bg-zinc-800 border-[#E5E3DD] dark:border-zinc-700/70 border-b-[#D5D3CD] dark:border-b-zinc-700 font-medium text-[#6B6F75] dark:text-zinc-400',
              )}
            >
              <span className="truncate">{t(bay.labelKey)}</span>
              {bay.items.length > 0 && (
                <span
                  className={cn(
                    'text-[10px] font-mono tabular-nums px-1.5 py-0.5 rounded-full leading-none',
                    isHighlighted
                      ? 'bg-[#141413] dark:bg-zinc-200 text-white dark:text-zinc-950'
                      : 'bg-[#ECEAE4] dark:bg-zinc-700/70 text-[#66696F] dark:text-zinc-400',
                  )}
                >
                  {bay.items.length}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Row 2: Light Japanese Pale-Oak Timber Display Bin + Brushed-Aluminum Retaining Rails */}
      <div
        className="relative rounded-[12px] p-[7px] sm:p-[8px] border border-[#D2BFA2] dark:border-[#4F4335] shadow-[0_8px_20px_-14px_rgba(40,30,16,0.28),inset_0_1px_0_rgba(255,255,255,0.65)] dark:shadow-[0_12px_26px_-14px_rgba(0,0,0,0.6),inset_0_1px_0_rgba(255,255,255,0.08)]"
        style={{
          backgroundImage:
            'repeating-linear-gradient(90deg, rgba(120,90,54,0.035) 0px, rgba(120,90,54,0.035) 1px, transparent 1px, transparent 6px), linear-gradient(180deg, #E8DAC3 0%, #DAC7A9 52%, #E4D4BA 100%)',
        }}
      >
        {/* Dark mode smoked-oak frame overlay */}
        <div
          aria-hidden="true"
          className="pointer-events-none hidden dark:block absolute inset-0 rounded-[11px] bg-gradient-to-b from-[#3A3128]/92 via-[#2E261F]/95 to-[#362D24]/92"
        />

        {/* Warm Recessed Light-Oak 3-Bay Display Trough */}
        <div className="relative rounded-[5px] overflow-hidden bg-gradient-to-b from-[#C7B293] via-[#D6C4A7] to-[#DFD0B7] dark:from-[#1D1814] dark:via-[#251F19] dark:to-[#2D261F] shadow-[inset_0_10px_18px_-8px_rgba(64,44,20,0.34)] dark:shadow-[inset_0_8px_16px_rgba(0,0,0,0.6)]">
          {/* Top Brushed-Aluminum Inner Lip */}
          <div
            aria-hidden="true"
            className={cn(
              'pointer-events-none absolute inset-x-0 top-0 h-[5px] bg-gradient-to-b from-[#F4F5F7] via-[#D8DCE0] to-[#B8BFC6] dark:from-zinc-500 dark:via-zinc-600 dark:to-zinc-800 z-10 shadow-[0_1px_3px_rgba(48,34,16,0.18)]',
              isSweeping && 'animate-pulse',
            )}
          />

          {/* Three Balanced Wooden Bays */}
          <div className="relative grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x-[6px] divide-[#D7C3A4] dark:divide-[#382F26] min-h-[112px] sm:min-h-[118px]">
            {bays.map((bay, bayIdx) => {
              const visibleSleeves = bay.items.slice(0, 4);
              const isOtherBayDimmed =
                binFilter?.type === 'bay' && binFilter.bayId !== bay.id;

              return (
                <div
                  key={bay.id}
                  onClick={() => handleToggleBay(bay.id)}
                  className={cn(
                    'relative flex items-end justify-center px-4 sm:px-5 pt-4 pb-[3px] min-h-[112px] sm:min-h-[118px] cursor-pointer transition-opacity duration-200',
                    isOtherBayDimmed && 'opacity-50 hover:opacity-85',
                  )}
                >
                  {/* Subtle shelf-floor ambient shadow */}
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-x-0 bottom-0 h-8 bg-gradient-to-t from-[#5C4428]/18 dark:from-black/35 to-transparent"
                  />

                  {visibleSleeves.length > 0 ? (
                    <div
                      onMouseLeave={() => {
                        setHovered((prev) => (prev?.bayIdx === bayIdx ? null : prev));
                      }}
                      className="relative flex items-end justify-center w-full"
                    >
                      {visibleSleeves.map((entry, sIdx) => {
                        const leadTrack = entry.tracks[0]!;
                        const isSelected =
                          binFilter?.type === 'release' && binFilter.releaseKey === entry.key;
                        const isHovered = hovered?.bayIdx === bayIdx && hovered.sIdx === sIdx;
                        const isPlaying = entry.tracks.some((tr) => tr.id === playingTrackId);
                        const isMultiTrack = entry.tracks.length > 1;

                        const selectedIdxInBay =
                          binFilter?.type === 'release'
                            ? visibleSleeves.findIndex((it) => it.key === binFilter.releaseKey)
                            : -1;
                        const bayHoveredIdx = hovered?.bayIdx === bayIdx ? hovered.sIdx : null;
                        const focalIdx = bayHoveredIdx !== null ? bayHoveredIdx : selectedIdxInBay;
                        const isHoverMode = bayHoveredIdx !== null;

                        // Exact separation math so the side-peeking vinyl disc sits cleanly over the pale-oak background
                        // with ZERO overlap onto neighboring album artwork
                        const count = visibleSleeves.length;
                        const isFocalLast = focalIdx === count - 1;
                        const hasFocalOpen = focalIdx !== -1;

                        let shiftX = 0;
                        if (hasFocalOpen) {
                          const overlapPx = count >= 4 ? 40 : count === 3 ? 28 : count === 2 ? 18 : 0;
                          const focalIsSelected =
                            binFilter?.type === 'release' &&
                            visibleSleeves[focalIdx]?.key === binFilter.releaseKey;
                          const targetClearGap = focalIsSelected ? 40 : 30;
                          const totalRightSpread = overlapPx + targetClearGap;
                          const leftPull = isFocalLast
                            ? focalIsSelected
                              ? 24
                              : 16
                            : Math.min(22, Math.round(totalRightSpread * 0.34));
                          const rightPush = totalRightSpread - leftPull;

                          if (sIdx < focalIdx) {
                            shiftX = -(leftPull + (isFocalLast ? 4 : 4));
                          } else if (sIdx === focalIdx) {
                            shiftX = -leftPull;
                          } else {
                            shiftX = rightPush;
                          }
                        }

                        return (
                          <button
                            key={entry.key}
                            type="button"
                            onMouseEnter={() => setHovered({ bayIdx, sIdx })}
                            onFocus={() => setHovered({ bayIdx, sIdx })}
                            onBlur={() =>
                              setHovered((prev) =>
                                prev?.bayIdx === bayIdx && prev.sIdx === sIdx ? null : prev,
                              )
                            }
                            onClick={(e) => {
                              e.stopPropagation();
                              handleToggleRelease(entry.key);
                            }}
                            aria-pressed={isSelected}
                            title={`${entry.artist} - ${entry.album}`}
                            style={{
                              transform: `translate3d(${shiftX}px, 0px, 0)`,
                            }}
                            className={cn(
                              'group/sleeve relative size-[82px] sm:size-[90px] shrink-0 transition-[transform,opacity] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] cursor-pointer focus:outline-none will-change-transform',
                              count >= 4 && sIdx > 0 && '-ml-[44px] lg:-ml-[40px]',
                              count === 3 && sIdx > 0 && '-ml-[30px] lg:-ml-[28px]',
                              count === 2 && sIdx > 0 && '-ml-[18px]',
                              isHovered
                                ? 'z-[24]'
                                : isSelected
                                  ? 'z-[23]'
                                  : 'z-[20]',
                            )}
                          >
                            {/* Authentic ts-vinyl-disc sliding sideways out of the right opening */}
                            <span
                              aria-hidden="true"
                              className={cn(
                                'pointer-events-none absolute top-1/2 -translate-y-1/2 left-[4px] size-[74px] sm:size-[82px] transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]',
                                isSelected
                                  ? 'translate-x-[34px] opacity-100'
                                  : isHovered
                                    ? 'translate-x-[22px] opacity-100'
                                    : 'translate-x-0 opacity-0',
                              )}
                            >
                              <span
                                className={cn(
                                  'ts-vinyl-disc ts-vinyl-rotor w-full h-full grid place-items-center shadow-[2px_3px_10px_rgba(24,16,8,0.34)]',
                                  isPlaying && 'ts-vinyl-playing',
                                )}
                              >
                                <span
                                  className={cn(
                                    'size-[26px] sm:size-[28px] rounded-full grid place-items-center shadow-[0_0_0_1.5px_#111]',
                                    entry.age <= 7 ? 'bg-[#C94A22]' : 'bg-[#DDD6C8]',
                                  )}
                                >
                                  <span className="size-[4.5px] rounded-full bg-stone-200" />
                                </span>
                              </span>
                            </span>

                            {/* Clean Physical 12" LP Cardboard Jacket Sleeve */}
                            <span
                              className={cn(
                                'relative z-10 block w-full h-full rounded-[3px] overflow-hidden bg-[#ECE9E2] transition-shadow duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]',
                                isSelected
                                  ? 'shadow-[4px_6px_16px_rgba(24,16,8,0.32),-2px_2px_6px_rgba(24,16,8,0.16)] ring-1 ring-black/26'
                                  : isHovered
                                    ? 'shadow-[3px_5px_14px_rgba(28,18,8,0.26),-2px_2px_6px_rgba(24,16,8,0.14)] ring-1 ring-black/22'
                                    : 'shadow-[-3px_3px_8px_rgba(32,22,10,0.24)] ring-1 ring-black/16',
                              )}
                            >
                              {entry.coverUrl ? (
                                <img
                                  src={entry.coverUrl}
                                  alt={entry.album}
                                  loading="lazy"
                                  className="w-full h-full object-cover" decoding="async"
                                />
                              ) : (
                                <div className="w-full h-full bg-gradient-to-br from-[#F4F2EC] to-[#E0DBD0] text-[#1B1A18] p-2 pl-2.5 flex flex-col justify-between text-left">
                                  <span className="text-[8.5px] font-mono uppercase tracking-wider text-[#6E6A62] truncate">
                                    {entry.artist}
                                  </span>
                                  <span className="text-[10px] font-semibold leading-tight line-clamp-2">
                                    {entry.album}
                                  </span>
                                </div>
                              )}

                              {/* Left folded cardboard LP spine crease */}
                              <span
                                aria-hidden="true"
                                className="pointer-events-none absolute inset-y-0 left-0 w-[6px] bg-gradient-to-r from-black/30 via-white/18 to-transparent border-r border-black/18"
                              />
                              {/* Subtle matte paper wrap sheen + right sleeve opening shadow */}
                              <span
                                aria-hidden="true"
                                className="pointer-events-none absolute inset-0 bg-[linear-gradient(135deg,rgba(255,255,255,0.16)_0%,transparent_42%,rgba(0,0,0,0.08)_100%)] ring-1 ring-inset ring-white/15"
                              />
                              <span
                                aria-hidden="true"
                                className="pointer-events-none absolute inset-y-0 right-0 w-[2px] bg-gradient-to-l from-black/24 to-transparent"
                              />

                              {/* Subtle multi-track album/EP indicator dot/count in top-right */}
                              {isMultiTrack && (
                                <span className="absolute top-1 right-1 px-1 py-0.5 rounded-[3px] bg-black/70 text-white text-[8px] font-mono leading-none">
                                  {entry.tracks.length}
                                </span>
                              )}

                              {/* Tiny playing indicator when auditioning this sleeve */}
                              {isPlaying && (
                                <span className="absolute bottom-2 left-2 px-1.5 py-0.5 rounded bg-black/75 text-white text-[8px] font-mono leading-none">
                                  PLAY
                                </span>
                              )}

                              {/* Ensure leadTrack is referenced cleanly if needed */}
                              <span className="sr-only">{leadTrack.title}</span>
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="pb-4 text-[11px] font-mono tracking-wider text-[#7D684E]/75 dark:text-zinc-500/70">
                      {t('releaseRadar.binEmptyBay')}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Bottom Front Brushed-Aluminum Retaining Lip (All sleeves rest level behind it) */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 bottom-0 h-[8px] bg-gradient-to-b from-[#F2F3F5] via-[#D4D8DD] to-[#B9C0C7] dark:from-zinc-500 dark:via-zinc-600 dark:to-zinc-800 z-[25] shadow-[0_-1px_4px_rgba(44,30,14,0.22),inset_0_1px_0_rgba(255,255,255,0.85)]"
          />
        </div>
      </div>

      {/* Fixed-Height Single-Line Shelf Placard Bar (live hover preview + active filter indicator + clear button) */}
      <div className="mt-3 px-0.5 flex items-center justify-between gap-3 min-h-[28px]">
        {placardEntry ? (
          (() => {
            const leadTrack = placardEntry.tracks[0]!;
            const isMultiTrack = placardEntry.tracks.length > 1;
            const displayTitle = isMultiTrack ? placardEntry.album : leadTrack.title;
            return (
              <>
                <div className="flex items-center gap-2 min-w-0 text-[12.5px]">
                  <span
                    className={cn(
                      'px-1.5 py-0.5 rounded-[5px] text-[10.5px] font-mono font-semibold leading-none shrink-0',
                      placardEntry.age <= 7
                        ? 'bg-[#D94E26] text-white'
                        : 'bg-[#181817] dark:bg-zinc-200 text-white dark:text-zinc-950',
                    )}
                  >
                    {formatMmDd(placardEntry.releaseDate)}
                  </span>
                  <span className="font-semibold text-[#141413] dark:text-zinc-100 shrink-0 max-w-[140px] truncate">
                    {placardEntry.artist}
                  </span>
                  <span className="text-[#BDBBB5] dark:text-zinc-600 shrink-0">·</span>
                  <span
                    className="text-[#36373A] dark:text-zinc-300 truncate"
                    title={displayTitle}
                  >
                    {displayTitle}
                  </span>
                  <span className="text-[#BDBBB5] dark:text-zinc-600 shrink-0 hidden sm:inline">·</span>
                  <span className="text-[11.5px] text-[#7A7D82] dark:text-zinc-400 shrink-0 hidden sm:inline">
                    {getReleaseTypeLabel(placardEntry.releaseType)}
                    {isMultiTrack ? ` · ${t('releaseRadar.albumTracksBtn', { count: placardEntry.tracks.length })}` : ''}
                  </span>
                  <span className="text-[#BDBBB5] dark:text-zinc-600 shrink-0 hidden sm:inline">·</span>
                  <span
                    className={cn(
                      'text-[11.5px] font-medium shrink-0 hidden sm:inline',
                      placardEntry.inLibraryAll
                        ? 'text-[#7A7D82] dark:text-zinc-400'
                        : 'text-[#C94A22] dark:text-[#EA7651]',
                    )}
                  >
                    {placardEntry.inLibraryAll
                      ? t('releaseRadar.inLibrary')
                      : t('releaseRadar.uncollectedTag')}
                  </span>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {!isMultiTrack && leadTrack.previewUrl && (
                    <button
                      type="button"
                      onClick={() => onTogglePreview(leadTrack)}
                      aria-label={
                        playingTrackId === leadTrack.id ? t('library.pause') : t('library.play')
                      }
                      className={cn(
                        'h-7 px-2.5 rounded-lg inline-flex items-center gap-1 text-[11.5px] font-medium border transition-colors cursor-pointer',
                        playingTrackId === leadTrack.id
                          ? 'bg-[#151514] border-[#151514] text-white dark:bg-zinc-100 dark:border-zinc-100 dark:text-zinc-950'
                          : 'bg-white dark:bg-zinc-900 border-[#E2E1DC] dark:border-zinc-700 text-[#262624] dark:text-zinc-200 hover:bg-[#F5F4F1] dark:hover:bg-zinc-800',
                      )}
                    >
                      {playingTrackId === leadTrack.id ? (
                        <Pause className="size-3" />
                      ) : (
                        <Play className="size-3 translate-x-[0.5px]" />
                      )}
                      <span>
                        {playingTrackId === leadTrack.id ? t('library.pause') : t('library.play')}
                      </span>
                    </button>
                  )}
                  {!isMultiTrack && canSave && (
                    <button
                      type="button"
                      onClick={() => onSaveTrack(leadTrack)}
                      className="h-7 px-2.5 rounded-lg inline-flex items-center gap-1 text-[11.5px] font-medium bg-white dark:bg-zinc-900 border border-[#E2E1DC] dark:border-zinc-700 text-[#262624] dark:text-zinc-200 hover:bg-[#F5F4F1] dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                    >
                      <BookmarkPlus className="size-3 text-[#6B6E74] dark:text-zinc-400" />
                      <span>{t('releaseRadar.saveBtn')}</span>
                    </button>
                  )}
                  {binFilter && (
                    <button
                      type="button"
                      onClick={() => onChangeFilter(null)}
                      className="h-7 px-2.5 rounded-lg inline-flex items-center gap-1 text-[11.5px] font-medium bg-[#F3F2EE] hover:bg-[#E7E5DF] dark:bg-zinc-800 dark:hover:bg-zinc-700 text-[#45474C] dark:text-zinc-200 transition-colors cursor-pointer"
                    >
                      <X className="size-3" />
                      <span>{t('common.resetFilters')}</span>
                    </button>
                  )}
                </div>
              </>
            );
          })()
        ) : selectedBay ? (
          <>
            <div className="flex items-center gap-2 min-w-0 text-[12px] text-[#36373A] dark:text-zinc-300">
              <span className="font-semibold text-[#141413] dark:text-zinc-100">
                {t(selectedBay.labelKey)}
              </span>
              <span className="text-[#BDBBB5] dark:text-zinc-600">·</span>
              <span className="font-mono tabular-nums text-[#6B6F75] dark:text-zinc-400">
                {t('releaseRadar.statReleases')} {selectedBay.items.length}
              </span>
            </div>
            <button
              type="button"
              onClick={() => onChangeFilter(null)}
              className="h-7 px-2.5 rounded-lg inline-flex items-center gap-1 text-[11.5px] font-medium bg-[#F3F2EE] hover:bg-[#E7E5DF] dark:bg-zinc-800 dark:hover:bg-zinc-700 text-[#45474C] dark:text-zinc-200 transition-colors cursor-pointer shrink-0"
            >
              <X className="size-3" />
              <span>{t('common.resetFilters')}</span>
            </button>
          </>
        ) : (
          <div className="text-[11.5px] text-[#8B8E94] dark:text-zinc-500">
            {t('releaseRadar.binIdleHint')}
          </div>
        )}
      </div>
    </div>
  );
}

export function ReleaseRadarTab({ accounts, onNotify }: ReleaseRadarTabProps) {
  const { t, isEn } = useI18n();
  const [loading, setLoading] = useState(true);
  const [scanning, setScanning] = useState(false);
  const [savingConfig, setSavingConfig] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [onlyNewInLibrary, setOnlyNewInLibrary] = useState(false);
  const [binFilter, setBinFilter] = useState<BinFilter>(null);
  const [expandedAlbumKey, setExpandedAlbumKey] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<RadarViewMode>(() => {
    try {
      const saved = localStorage.getItem(VIEW_MODE_KEY);
      if (saved === 'gallery' || saved === 'timeline') return saved;
    } catch {
      // ignore
    }
    return 'gallery';
  });
  const [openMenuTrackId, setOpenMenuTrackId] = useState<string | null>(null);

  const [config, setConfig] = useState<(ReleaseRadarConfigDto & { nextRunAt: number | null }) | null>(null);
  const [history, setHistory] = useState<ReleaseRadarRunDto[]>([]);
  const [selectedRun, setSelectedRun] = useState<ReleaseRadarRunDto | null>(null);

  // Target creation state
  const [createAccountId, setCreateAccountId] = useState('');
  const [createName, setCreateName] = useState('');
  const [createMode, setCreateMode] = useState<DailyDiscoveryTargetMode>('replace');
  const [creatingTarget, setCreatingTarget] = useState(false);

  // Audio preview
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playingTrackId, setPlayingTrackId] = useState<string | null>(null);

  // Save track modal
  const [saveTrack, setSaveTrack] = useState<ReleaseRadarTrackDto | null>(null);
  const [saveAccountId, setSaveAccountId] = useState('');
  const [savePlaylists, setSavePlaylists] = useState<PlaylistSummary[]>([]);
  const [savePlaylistId, setSavePlaylistId] = useState('');
  const [loadingSavePlaylists, setLoadingSavePlaylists] = useState(false);
  const [savingTrack, setSavingTrack] = useState(false);

  const writableAccounts = useMemo(() => accounts.filter(isWritableMusicAccount), [accounts]);

  useEffect(() => {
    if (!openMenuTrackId) return;
    const handleOutsideClick = () => setOpenMenuTrackId(null);
    window.addEventListener('click', handleOutsideClick);
    return () => window.removeEventListener('click', handleOutsideClick);
  }, [openMenuTrackId]);

  const handleViewModeChange = (next: RadarViewMode) => {
    setViewMode(next);
    try {
      localStorage.setItem(VIEW_MODE_KEY, next);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    if (writableAccounts.length > 0) {
      if (!createAccountId) setCreateAccountId(writableAccounts[0]!.id);
      if (!saveAccountId) setSaveAccountId(writableAccounts[0]!.id);
    }
  }, [writableAccounts, createAccountId, saveAccountId]);

  const stopPreview = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.src = '';
    }
    setPlayingTrackId(null);
  }, []);

  useEffect(() => () => stopPreview(), [stopPreview]);

  const togglePreview = useCallback(
    (track: ReleaseRadarTrackDto) => {
      if (!track.previewUrl) return;
      if (playingTrackId === track.id) {
        stopPreview();
        return;
      }
      if (!audioRef.current) {
        audioRef.current = new Audio();
        audioRef.current.onended = () => setPlayingTrackId(null);
      }
      audioRef.current.src = track.previewUrl;
      void audioRef.current.play().catch(() => setPlayingTrackId(null));
      setPlayingTrackId(track.id);
    },
    [playingTrackId, stopPreview],
  );

  const loadAll = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const [cfgRes, latestRes] = await Promise.all([
        api.getReleaseRadarConfig(),
        api.getReleaseRadarLatest(10),
      ]);
      setConfig(cfgRes);
      setHistory(latestRes.history);
      setSelectedRun((prev) => {
        if (prev) {
          const found = latestRes.history.find((h) => h.id === prev.id);
          if (found) return found;
        }
        return latestRes.latest;
      });
    } catch (err) {
      if (!silent) onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      if (!silent) setLoading(false);
    }
  }, [onNotify]);

  const pollLatest = useCallback(async () => {
    try {
      const latestRes = await api.getReleaseRadarLatest(10);
      setHistory(latestRes.history);
      setSelectedRun((prev) => {
        if (prev) {
          const found = latestRes.history.find((h) => h.id === prev.id);
          if (found) return found;
        }
        return latestRes.latest;
      });
    } catch {
      // ignore transient polling error
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const hasRunningRadar = useMemo(
    () => history.some((h) => h.status === 'RUNNING'),
    [history],
  );

  useEffect(() => {
    if (!hasRunningRadar) return;
    let cancelled = false;
    let timerId: number | null = null;
    const schedule = () => {
      if (cancelled) return;
      timerId = window.setTimeout(async () => {
        if (cancelled) return;
        try {
          if (!document.hidden) {
            await pollLatest();
          }
        } finally {
          schedule();
        }
      }, 2500);
    };
    schedule();
    return () => {
      cancelled = true;
      if (timerId !== null) window.clearTimeout(timerId);
    };
  }, [hasRunningRadar, pollLatest]);

  useEffect(() => {
    if (!saveTrack || !saveAccountId) return;
    let cancelled = false;
    setLoadingSavePlaylists(true);
    api
      .getPlaylists(saveAccountId)
      .then((list) => {
        if (cancelled) return;
        const editable = list.filter((p) => p.editable !== false);
        setSavePlaylists(editable);
        setSavePlaylistId(editable[0]?.id ?? '');
      })
      .catch(() => {
        if (!cancelled) {
          setSavePlaylists([]);
          setSavePlaylistId('');
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingSavePlaylists(false);
      });
    return () => {
      cancelled = true;
    };
  }, [saveTrack, saveAccountId]);

  const handleScan = async (pushToTargets: boolean) => {
    setScanning(true);
    try {
      const started = await api.startReleaseRadarScan({
        windowDays: config?.windowDays,
        artistLimit: config?.artistLimit,
        pushToTargets,
        notify: pushToTargets && Boolean(config?.notifyOnNew),
      });
      setHistory((prev) => [started, ...prev.filter((r) => r.id !== started.id)]);
      setSelectedRun(started);
      onNotify(t('releaseRadar.scanStarted'));
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setScanning(false);
    }
  };

  const handleDeleteRun = async (runId: string) => {
    try {
      await api.deleteReleaseRadarRun(runId);
      setHistory((prev) => {
        const next = prev.filter((r) => r.id !== runId);
        setSelectedRun((cur) => (cur?.id === runId ? (next[0] ?? null) : cur));
        return next;
      });
      onNotify(t('releaseRadar.runDeleted'));
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    }
  };

  const handleDeleteTrack = async (track: ReleaseRadarTrackDto) => {
    if (!selectedRun) return;
    try {
      const updated = await api.deleteReleaseRadarTrack(selectedRun.id, track.id);
      setSelectedRun(updated);
      setHistory((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
      onNotify(t('releaseRadar.trackDeleted', { title: track.title }));
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    }
  };

  const handleBlockSeedArtist = async (track: ReleaseRadarTrackDto) => {
    if (!selectedRun) return;
    const artist = track.seedArtist || track.artists[0];
    if (!artist) return;
    try {
      await api.toggleDailyDiscoveryBlockArtist(artist, true);
      const updated = await api.removeReleaseRadarArtistFromRun(selectedRun.id, artist);
      setSelectedRun(updated);
      setHistory((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
      onNotify(t('releaseRadar.artistBlocked', { artist }));
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    }
  };

  const handleSaveConfig = async (patch?: Partial<ReleaseRadarConfigDto>) => {
    if (!config) return;
    setSavingConfig(true);
    try {
      const payload = patch ?? {
        enabled: config.enabled,
        frequency: config.frequency,
        dayOfWeek: config.dayOfWeek,
        timeOfDay: config.timeOfDay,
        windowDays: config.windowDays,
        artistLimit: config.artistLimit,
        includeSingles: config.includeSingles,
        includeAlbums: config.includeAlbums,
        notifyOnNew: config.notifyOnNew,
        targets: config.targets,
      };
      const updated = await api.updateReleaseRadarConfig(payload);
      setConfig(updated);
      onNotify(t('releaseRadar.configSaved'));
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setSavingConfig(false);
    }
  };

  const handleCreateTarget = async () => {
    if (!createAccountId) return;
    setCreatingTarget(true);
    try {
      const res = await api.createReleaseRadarTarget({
        accountId: createAccountId,
        name: createName.trim() || undefined,
        mode: createMode,
      });
      setConfig((prev) => (prev ? { ...res.config, nextRunAt: prev.nextRunAt } : null));
      setCreateName('');
      onNotify(t('releaseRadar.targetCreated', { name: res.target.playlistName }));
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setCreatingTarget(false);
    }
  };

  const handleRemoveTarget = async (accountId: string, playlistId: string) => {
    if (!config) return;
    await handleSaveConfig({
      targets: config.targets.filter(
        (tg) => !(tg.accountId === accountId && tg.playlistId === playlistId),
      ),
    });
  };

  const handleConfirmSaveTrack = async () => {
    if (!saveTrack || !selectedRun || !saveAccountId || !savePlaylistId) return;
    setSavingTrack(true);
    try {
      const pl = savePlaylists.find((p) => p.id === savePlaylistId);
      const res = await api.saveReleaseRadarTrack(saveTrack.id, {
        runId: selectedRun.id,
        accountId: saveAccountId,
        playlistId: savePlaylistId,
        playlistName: pl?.name,
      });
      setSelectedRun((prev) =>
        prev
          ? {
              ...prev,
              tracks: prev.tracks.map((tr) => (tr.id === saveTrack.id ? res.track : tr)),
            }
          : prev,
      );
      setSaveTrack(null);
      onNotify(t('releaseRadar.savedToPlaylist', { playlist: pl?.name ?? savePlaylistId }));
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setSavingTrack(false);
    }
  };

  const allRunTracks = selectedRun?.tracks ?? [];
  const activeWindowDays = selectedRun?.windowDays ?? config?.windowDays ?? 30;

  useEffect(() => {
    setBinFilter(null);
    setExpandedAlbumKey(null);
  }, [selectedRun?.id, activeWindowDays]);

  const baseTracks = useMemo(() => {
    if (!onlyNewInLibrary) return allRunTracks;
    return allRunTracks.filter((tr) => !tr.inLibrary);
  }, [allRunTracks, onlyNewInLibrary]);

  const visibleTracks = useMemo(() => {
    if (!binFilter) return baseTracks;
    if (binFilter.type === 'release') {
      return baseTracks.filter((tr) => getReleaseSleeveKey(tr) === binFilter.releaseKey);
    }
    const bayDef = getBinBayDefs(activeWindowDays).find((b) => b.id === binFilter.bayId);
    if (!bayDef) return baseTracks;
    return baseTracks.filter((tr) => {
      const age = daysSinceRelease(tr.releaseDate) ?? activeWindowDays;
      return age >= bayDef.minAge && age <= bayDef.maxAge;
    });
  }, [baseTracks, binFilter, activeWindowDays]);

  const uncollectedCount = useMemo(
    () => allRunTracks.filter((tr) => !tr.inLibrary).length,
    [allRunTracks],
  );

  const visibleReleases = useMemo(
    () => groupTracksIntoReleases(visibleTracks, activeWindowDays),
    [visibleTracks, activeWindowDays],
  );

  const releaseBands = useMemo(() => {
    const thisWeek: ReleaseGroup[] = [];
    const earlier: ReleaseGroup[] = [];
    for (const rel of visibleReleases) {
      if (rel.age <= 7) {
        thisWeek.push(rel);
      } else {
        earlier.push(rel);
      }
    }
    return { thisWeek, earlier };
  }, [visibleReleases]);

  const [renderLimit, setRenderLimit] = useState(48);
  const loadMoreRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setRenderLimit(48);
  }, [selectedRun?.id, binFilter, viewMode]);

  const hasMoreVisibleItems =
    viewMode === 'gallery'
      ? visibleReleases.length > renderLimit
      : visibleTracks.length > renderLimit;

  useEffect(() => {
    if (!hasMoreVisibleItems) return;
    const sentinel = loadMoreRef.current;
    if (!sentinel || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setRenderLimit((n) => n + 48);
        }
      },
      { rootMargin: '320px' },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [hasMoreVisibleItems, renderLimit]);

  const focusedMultiTrackAlbum = useMemo(() => {
    if (binFilter?.type === 'release') {
      const matched = visibleReleases.find(
        (rel) => rel.key === binFilter.releaseKey && rel.tracks.length > 1,
      );
      if (matched) return matched;
    }
    if (expandedAlbumKey) {
      return (
        visibleReleases.find((rel) => rel.key === expandedAlbumKey && rel.tracks.length > 1) ?? null
      );
    }
    return null;
  }, [binFilter, expandedAlbumKey, visibleReleases]);

  const getReleaseTypeLabel = (type: ReleaseRadarTrackDto['releaseType']) => {
    if (type === 'album') return t('releaseRadar.typeAlbum');
    if (type === 'ep') return t('releaseRadar.typeEp');
    return t('releaseRadar.typeSingle');
  };

  const getFreshDateLabel = (releaseDate: string) => {
    const age = daysSinceRelease(releaseDate);
    if (age === 0) return t('releaseRadar.todayDropped');
    if (age !== null && age <= 7) return t('releaseRadar.daysAgo', { days: age });
    return releaseDate.length >= 10 ? releaseDate.slice(5) : releaseDate;
  };

  if (loading && !config) {
    return (
      <Card>
        <CardBody className="py-16 flex items-center justify-center gap-2 text-sm text-stone-500 dark:text-zinc-400">
          <Loader2 className="size-4 animate-spin" />
          {t('common.loading')}
        </CardBody>
      </Card>
    );
  }

  const isRunSweeping = scanning || selectedRun?.status === 'RUNNING';

  const renderAlbumLinerSheet = (group: ReleaseGroup, canCollapse: boolean) => {
    const isVeryFresh = group.age <= 7;
    return (
      <section
        key={`liner-${group.key}`}
        className="rounded-2xl bg-white dark:bg-zinc-900/95 border border-[#E4E4E0] dark:border-zinc-800 shadow-[0_8px_24px_-16px_rgba(20,20,18,0.12)] overflow-hidden animate-ts-panel"
      >
        <div className="p-5 sm:p-6 flex flex-col md:flex-row gap-6">
          {/* Left: Album Sleeve & Release Metadata */}
          <div className="flex sm:flex-row md:flex-col items-start gap-4 md:w-[196px] shrink-0">
            <div className="w-[108px] sm:w-[124px] md:w-full">
              <VinylSleeveThumb
                size="lg"
                coverUrl={group.coverUrl}
                title={group.album}
                seed={`${group.album}:${group.artist}`}
                isPlaying={group.tracks.some((tr) => tr.id === playingTrackId)}
              />
            </div>
            <div className="min-w-0 flex-1 md:w-full space-y-1.5">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span
                  className={cn(
                    'px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold leading-none',
                    isVeryFresh
                      ? 'bg-[#D94E26] text-white'
                      : 'bg-[#181817] dark:bg-zinc-200 text-white dark:text-zinc-950',
                  )}
                >
                  {getFreshDateLabel(group.releaseDate)}
                </span>
                <span className="px-1.5 py-0.5 rounded bg-[#F2F1EE] dark:bg-zinc-800 text-[#52545A] dark:text-zinc-300 text-[10px] font-medium leading-none">
                  {getReleaseTypeLabel(group.releaseType)}
                </span>
                <span className="text-[10.5px] font-mono text-stone-400 dark:text-zinc-500">
                  {t('releaseRadar.albumTracksBtn', { count: group.tracks.length })}
                </span>
              </div>
              <h3 className="text-[15px] font-bold text-[#141413] dark:text-zinc-100 leading-snug">
                {group.album}
              </h3>
              <p className="text-xs text-[#6B6E74] dark:text-zinc-400 truncate">{group.artist}</p>
              {canCollapse && (
                <button
                  type="button"
                  onClick={() => setExpandedAlbumKey(null)}
                  className="mt-2 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#F4F3EF] hover:bg-[#E9E7E1] dark:bg-zinc-800 dark:hover:bg-zinc-700 text-[11px] font-medium text-[#45474C] dark:text-zinc-200 transition-colors cursor-pointer"
                >
                  <X className="size-3" />
                  <span>{t('releaseRadar.collapseTracksBtn')}</span>
                </button>
              )}
            </div>
          </div>

          {/* Right: Numbered Album Tracklist */}
          <div className="flex-1 min-w-0 divide-y divide-[#F0EFEA] dark:divide-zinc-800/90 border-t md:border-t-0 md:border-l border-[#EEEDE8] dark:border-zinc-800 pt-3 md:pt-0 md:pl-6">
            {group.tracks.map((tr, idx) => {
              const isPlaying = playingTrackId === tr.id;
              const isSaved = tr.savedToPlaylists.length > 0;
              const isMenuOpen = openMenuTrackId === tr.id;
              const linkEntries = Object.entries(tr.platformLinks ?? {}) as Array<
                [Platform, { trackId: string; url?: string }]
              >;

              return (
                <div
                  key={tr.id}
                  className="py-2.5 first:pt-0 last:pb-0 flex items-center justify-between gap-3 group/row"
                >
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    {tr.previewUrl ? (
                      <button
                        type="button"
                        onClick={() => togglePreview(tr)}
                        aria-label={isPlaying ? t('library.pause') : t('library.play')}
                        className={cn(
                          'size-7 rounded-full grid place-items-center shrink-0 transition-colors cursor-pointer',
                          isPlaying
                            ? 'bg-[#151514] text-white dark:bg-zinc-100 dark:text-zinc-950'
                            : 'bg-[#F5F4F1] hover:bg-[#151514] text-[#55575C] hover:text-white dark:bg-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-100 dark:hover:text-zinc-950',
                        )}
                      >
                        {isPlaying ? (
                          <Pause className="size-3" />
                        ) : (
                          <Play className="size-3 translate-x-[0.5px]" />
                        )}
                      </button>
                    ) : (
                      <span className="w-7 text-center text-[11px] font-mono tabular-nums text-stone-400 dark:text-zinc-500 shrink-0">
                        {String(idx + 1).padStart(2, '0')}
                      </span>
                    )}

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="text-[13px] font-semibold text-[#181817] dark:text-zinc-100 truncate">
                          {tr.title}
                        </span>
                        {tr.inLibrary && (
                          <span className="px-1.5 py-0.5 rounded bg-[#F3F2EE] dark:bg-zinc-800 text-[10px] text-[#66696F] dark:text-zinc-400 shrink-0">
                            {t('releaseRadar.inLibrary')}
                          </span>
                        )}
                      </div>
                      {tr.artists.length > 1 && (
                        <div className="text-[11px] text-stone-400 dark:text-zinc-500 truncate">
                          {tr.artists.join(' / ')}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {tr.durationMs ? (
                      <span className="text-[11px] font-mono tabular-nums text-stone-400 dark:text-zinc-500 hidden sm:inline">
                        {formatDuration(tr.durationMs)}
                      </span>
                    ) : null}

                    <div className="hidden sm:flex items-center gap-1">
                      {linkEntries.slice(0, 2).map(([platform, link]) => {
                        const url = getPlatformExternalUrl(platform, link.trackId, link.url);
                        if (!url) return null;
                        return (
                          <a
                            key={platform}
                            href={url}
                            target="_blank"
                            rel="noreferrer"
                            title={getPlatformLabel(platform, isEn)}
                            className="size-6 rounded-full bg-white dark:bg-zinc-900 border border-stone-200/80 dark:border-zinc-700 grid place-items-center hover:border-stone-400 transition-colors"
                          >
                            <PlatformLogo platform={platform} className="size-3.5" />
                          </a>
                        );
                      })}
                    </div>

                    {writableAccounts.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setSaveTrack(tr)}
                        className={cn(
                          'h-7 px-2.5 rounded-lg inline-flex items-center gap-1 text-[11px] font-medium border transition-colors cursor-pointer',
                          isSaved
                            ? 'bg-stone-100 dark:bg-zinc-800 border-stone-200 dark:border-zinc-700 text-stone-600 dark:text-zinc-300'
                            : 'bg-white dark:bg-zinc-900 border-stone-200/90 dark:border-zinc-700 text-stone-800 dark:text-zinc-200 hover:bg-stone-900 hover:text-white hover:border-stone-900 dark:hover:bg-zinc-100 dark:hover:text-zinc-900',
                        )}
                      >
                        {isSaved ? (
                          <Check className="size-3 text-stone-500 dark:text-zinc-400" />
                        ) : (
                          <BookmarkPlus className="size-3" />
                        )}
                        <span>{isSaved ? t('releaseRadar.savedBtn') : t('releaseRadar.saveBtn')}</span>
                      </button>
                    )}

                    <div className="relative" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        onClick={() => setOpenMenuTrackId(isMenuOpen ? null : tr.id)}
                        aria-label={t('recordRoom.moreTrackActions')}
                        aria-expanded={isMenuOpen}
                        className="size-7 rounded-lg text-stone-400 hover:text-stone-800 dark:hover:text-zinc-200 hover:bg-stone-100 dark:hover:bg-zinc-800 grid place-items-center transition-colors cursor-pointer"
                      >
                        <MoreHorizontal className="size-3.5" />
                      </button>
                      {isMenuOpen && (
                        <div className="absolute right-0 bottom-full mb-1 w-44 rounded-xl bg-white dark:bg-zinc-900 border border-stone-200 dark:border-zinc-700 shadow-lg p-1 z-30 animate-ts-panel">
                          <button
                            type="button"
                            onClick={() => {
                              setOpenMenuTrackId(null);
                              void handleBlockSeedArtist(tr);
                            }}
                            className="w-full px-2.5 py-1.5 rounded-lg text-left text-xs text-stone-700 dark:text-zinc-200 hover:bg-stone-100 dark:hover:bg-zinc-800 flex items-center gap-2 transition-colors cursor-pointer"
                          >
                            <Ban className="size-3.5 text-stone-400 shrink-0" />
                            <span className="truncate">
                              {t('releaseRadar.blockArtistBtn', { artist: tr.seedArtist })}
                            </span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setOpenMenuTrackId(null);
                              void handleDeleteTrack(tr);
                            }}
                            className="w-full px-2.5 py-1.5 rounded-lg text-left text-xs text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 flex items-center gap-2 transition-colors cursor-pointer"
                          >
                            <Trash2 className="size-3.5 shrink-0" />
                            <span>{t('releaseRadar.deleteTrackBtn')}</span>
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>
    );
  };

  const renderReleaseGalleryCard = (group: ReleaseGroup) => {
    if (group.tracks.length === 1) {
      return renderGalleryCard(group.tracks[0]!);
    }

    const isExpanded = expandedAlbumKey === group.key;
    const isVeryFresh = group.age <= 7;
    const isAnyPlaying = group.tracks.some((tr) => tr.id === playingTrackId);
    const firstPlayable = group.tracks.find((tr) => Boolean(tr.previewUrl)) ?? null;

    return (
      <div key={group.key} className="group flex flex-col min-w-0">
        <div
          role="button"
          tabIndex={0}
          onClick={() => setExpandedAlbumKey(isExpanded ? null : group.key)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              setExpandedAlbumKey(isExpanded ? null : group.key);
            }
          }}
          className="cursor-pointer text-left focus:outline-none"
        >
          <VinylSleeveThumb
            size="lg"
            coverUrl={group.coverUrl}
            title={group.album}
            seed={`${group.album}:${group.artist}`}
            isPlaying={isAnyPlaying}
            overlay={
              <div className="absolute inset-0 z-10 flex flex-col justify-between p-2 bg-gradient-to-t from-black/75 via-black/5 to-black/38">
                <div className="flex items-start justify-between gap-1">
                  <span
                    className={cn(
                      'inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold leading-none',
                      isVeryFresh
                        ? 'bg-[#d96236] text-white shadow-xs'
                        : 'bg-black/75 text-stone-100',
                    )}
                  >
                    <span>{getFreshDateLabel(group.releaseDate)}</span>
                    <span className="opacity-65">·</span>
                    <span>{getReleaseTypeLabel(group.releaseType)}</span>
                  </span>

                  <div className="flex items-center gap-1 shrink-0">
                    {group.seedArtistPinned && (
                      <span
                        title={t('releaseRadar.pinnedArtistBadge')}
                        className="size-5 rounded bg-black/75 text-[#f0b464] grid place-items-center"
                      >
                        <Pin className="size-2.5" />
                      </span>
                    )}
                    {group.inLibraryAll && (
                      <span
                        title={t('releaseRadar.inLibrary')}
                        className="size-5 rounded bg-black/75 text-stone-200 grid place-items-center"
                      >
                        <Check className="size-2.5" />
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-end justify-between gap-1">
                  <span className="px-1.5 py-0.5 rounded bg-black/75 text-white text-[10px] font-mono font-semibold leading-none">
                    {t('releaseRadar.albumTracksBtn', { count: group.tracks.length })}
                  </span>

                  {firstPlayable && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        togglePreview(firstPlayable);
                      }}
                      aria-label={isAnyPlaying ? t('library.pause') : t('library.play')}
                      className={cn(
                        'size-8 rounded-full shadow-md grid place-items-center transition-all duration-150 cursor-pointer',
                        isAnyPlaying
                          ? 'bg-[#f4efe4] text-stone-950 opacity-100 scale-100'
                          : 'bg-stone-950/85 hover:bg-stone-900 text-white opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0',
                      )}
                    >
                      {isAnyPlaying ? (
                        <Pause className="size-3.5" />
                      ) : (
                        <Play className="size-3.5 translate-x-[1px]" />
                      )}
                    </button>
                  )}
                </div>
              </div>
            }
          />
        </div>

        <div className="pt-2.5 pr-5 flex flex-col gap-1.5 flex-1 min-w-0">
          <div className="min-w-0">
            <h3
              className="text-[13px] font-semibold text-stone-900 dark:text-zinc-100 truncate leading-snug"
              title={group.album}
            >
              {group.album}
            </h3>
            <p className="text-[11.5px] text-stone-500 dark:text-zinc-400 truncate mt-0.5">
              {group.artist}
            </p>
          </div>

          <div className="mt-auto pt-1.5 border-t border-dashed border-stone-200/90 dark:border-zinc-800 flex items-center justify-between gap-1.5">
            <span className="text-[10.5px] font-mono text-stone-400 dark:text-zinc-500">
              {getReleaseTypeLabel(group.releaseType)} ·{' '}
              {t('releaseRadar.albumTracksBtn', { count: group.tracks.length })}
            </span>
            <button
              type="button"
              onClick={() => setExpandedAlbumKey(isExpanded ? null : group.key)}
              className={cn(
                'h-6 px-2 rounded-md inline-flex items-center gap-1 text-[11px] font-medium border transition-colors cursor-pointer',
                isExpanded
                  ? 'bg-[#151514] border-[#151514] text-white dark:bg-zinc-100 dark:border-zinc-100 dark:text-zinc-950'
                  : 'bg-white dark:bg-zinc-900 border-stone-200/90 dark:border-zinc-700 text-stone-800 dark:text-zinc-200 hover:bg-stone-100 dark:hover:bg-zinc-800',
              )}
            >
              <span>
                {isExpanded
                  ? t('releaseRadar.collapseTracksBtn')
                  : t('releaseRadar.albumTracksBtn', { count: group.tracks.length })}
              </span>
              <ChevronDown
                className={cn('size-3 transition-transform duration-200', isExpanded && 'rotate-180')}
              />
            </button>
          </div>
        </div>
      </div>
    );
  };

  const renderGalleryCard = (tr: ReleaseRadarTrackDto) => {
    const isPlaying = playingTrackId === tr.id;
    const age = daysSinceRelease(tr.releaseDate);
    const isVeryFresh = age !== null && age <= 7;
    const isSaved = tr.savedToPlaylists.length > 0;
    const isMenuOpen = openMenuTrackId === tr.id;
    const linkEntries = Object.entries(tr.platformLinks ?? {}) as Array<
      [Platform, { trackId: string; url?: string }]
    >;

    return (
      <div key={tr.id} className="group flex flex-col min-w-0">
        <VinylSleeveThumb
          size="lg"
          coverUrl={tr.coverUrl}
          title={tr.album || tr.title}
          seed={`${tr.title}:${tr.artists[0] ?? ''}`}
          isPlaying={isPlaying}
          overlay={
            <div className="absolute inset-0 z-10 flex flex-col justify-between p-2 bg-gradient-to-t from-black/72 via-black/5 to-black/38">
              {/* Top strip: Fresh release stamp + Pinned / In-Library mark */}
              <div className="flex items-start justify-between gap-1">
                <span
                  className={cn(
                    'inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold leading-none',
                    isVeryFresh
                      ? 'bg-[#d96236] text-white shadow-xs'
                      : 'bg-black/75 text-stone-100',
                  )}
                >
                  <span>{getFreshDateLabel(tr.releaseDate)}</span>
                  <span className="opacity-65">·</span>
                  <span>{getReleaseTypeLabel(tr.releaseType)}</span>
                </span>

                <div className="flex items-center gap-1 shrink-0">
                  {tr.seedArtistPinned && (
                    <span
                      title={t('releaseRadar.pinnedArtistBadge')}
                      className="size-5 rounded bg-black/75 text-[#f0b464] grid place-items-center"
                    >
                      <Pin className="size-2.5" />
                    </span>
                  )}
                  {tr.inLibrary && (
                    <span
                      title={t('releaseRadar.inLibrary')}
                      className="size-5 rounded bg-black/75 text-stone-200 grid place-items-center"
                    >
                      <Check className="size-2.5" />
                    </span>
                  )}
                </div>
              </div>

              {/* Bottom strip: duration + preview play */}
              <div className="flex items-end justify-between gap-1">
                {tr.durationMs ? (
                  <span className="px-1.5 py-0.5 rounded bg-black/75 text-white/95 text-[10px] font-mono leading-none">
                    {formatDuration(tr.durationMs)}
                  </span>
                ) : (
                  <span />
                )}

                {tr.previewUrl && (
                  <button
                    type="button"
                    onClick={() => togglePreview(tr)}
                    aria-label={isPlaying ? t('library.pause') : t('library.play')}
                    className={cn(
                      'size-8 rounded-full shadow-md grid place-items-center transition-all duration-150 cursor-pointer',
                      isPlaying
                        ? 'bg-[#f4efe4] text-stone-950 opacity-100 scale-100'
                        : 'bg-stone-950/85 hover:bg-stone-900 text-white opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0',
                    )}
                  >
                    {isPlaying ? (
                      <Pause className="size-3.5" />
                    ) : (
                      <Play className="size-3.5 translate-x-[1px]" />
                    )}
                  </button>
                )}
              </div>
            </div>
          }
        />

        {/* Fresh Release Metadata underneath Sleeve */}
        <div className="pt-2.5 pr-5 flex flex-col gap-1.5 flex-1 min-w-0">
          <div className="min-w-0">
            <h3
              className="text-[13px] font-semibold text-stone-900 dark:text-zinc-100 truncate leading-snug"
              title={tr.title}
            >
              {tr.title}
            </h3>
            <p
              className="text-[11.5px] text-stone-500 dark:text-zinc-400 truncate mt-0.5"
              title={[tr.artists.join(' / '), tr.album].filter(Boolean).join(' · ')}
            >
              {tr.artists.join(' / ')}
              {tr.album && tr.album !== tr.title ? ` · ${tr.album}` : ''}
            </p>
          </div>

          {/* Action Row: Platform Logos (left) + Save & Overflow Menu (right) */}
          <div className="mt-auto pt-1.5 border-t border-dashed border-stone-200/90 dark:border-zinc-800 flex items-center justify-between gap-1.5">
            <div className="flex items-center gap-1 min-w-0">
              {linkEntries.slice(0, 3).map(([platform, link]) => {
                const url = getPlatformExternalUrl(platform, link.trackId, link.url);
                if (!url) return null;
                return (
                  <a
                    key={platform}
                    href={url}
                    target="_blank"
                    rel="noreferrer"
                    title={getPlatformLabel(platform, isEn)}
                    className="size-6 rounded-full bg-white dark:bg-zinc-900 border border-stone-200/80 dark:border-zinc-700 grid place-items-center hover:border-stone-400 dark:hover:border-zinc-500 transition-colors shrink-0"
                  >
                    <PlatformLogo platform={platform} className="size-3.5" />
                  </a>
                );
              })}
              {linkEntries.length === 0 && tr.seedArtistTrackCount ? (
                <span className="text-[10.5px] font-mono text-stone-400 dark:text-zinc-500 truncate">
                  {t('releaseRadar.artistDepthBadge', { count: tr.seedArtistTrackCount })}
                </span>
              ) : null}
            </div>

            <div className="flex items-center gap-1 shrink-0">
              {writableAccounts.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSaveTrack(tr)}
                  title={isSaved ? t('releaseRadar.savedBtn') : t('releaseRadar.saveBtn')}
                  className={cn(
                    'h-6 px-2 rounded-md inline-flex items-center gap-1 text-[11px] font-medium border transition-colors cursor-pointer',
                    isSaved
                      ? 'bg-stone-100 dark:bg-zinc-800 border-stone-200 dark:border-zinc-700 text-stone-600 dark:text-zinc-300'
                      : 'bg-white dark:bg-zinc-900 border-stone-200/90 dark:border-zinc-700 text-stone-800 dark:text-zinc-200 hover:bg-stone-900 hover:text-white hover:border-stone-900 dark:hover:bg-zinc-100 dark:hover:text-zinc-900',
                  )}
                >
                  {isSaved ? (
                    <Check className="size-3 text-emerald-600 dark:text-emerald-400" />
                  ) : (
                    <BookmarkPlus className="size-3" />
                  )}
                  <span>{isSaved ? t('releaseRadar.savedBtn') : t('releaseRadar.saveBtn')}</span>
                </button>
              )}

              <div className="relative" onClick={(e) => e.stopPropagation()}>
                <button
                  type="button"
                  onClick={() => setOpenMenuTrackId(isMenuOpen ? null : tr.id)}
                  aria-label={t('recordRoom.moreTrackActions')}
                  aria-expanded={isMenuOpen}
                  className="size-6 rounded-md text-stone-400 hover:text-stone-800 dark:hover:text-zinc-200 hover:bg-stone-200/70 dark:hover:bg-zinc-800 grid place-items-center transition-colors cursor-pointer"
                >
                  <MoreHorizontal className="size-3.5" />
                </button>
                {isMenuOpen && (
                  <div className="absolute right-0 bottom-full mb-1 w-44 rounded-xl bg-white dark:bg-zinc-900 border border-stone-200 dark:border-zinc-700 shadow-lg p-1 z-30 animate-ts-panel">
                    <button
                      type="button"
                      onClick={() => {
                        setOpenMenuTrackId(null);
                        void handleBlockSeedArtist(tr);
                      }}
                      className="w-full px-2.5 py-1.5 rounded-lg text-left text-xs text-stone-700 dark:text-zinc-200 hover:bg-stone-100 dark:hover:bg-zinc-800 flex items-center gap-2 transition-colors cursor-pointer"
                    >
                      <Ban className="size-3.5 text-stone-400 shrink-0" />
                      <span className="truncate">
                        {t('releaseRadar.blockArtistBtn', { artist: tr.seedArtist })}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setOpenMenuTrackId(null);
                        void handleDeleteTrack(tr);
                      }}
                      className="w-full px-2.5 py-1.5 rounded-lg text-left text-xs text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 flex items-center gap-2 transition-colors cursor-pointer"
                    >
                      <Trash2 className="size-3.5 shrink-0" />
                      <span>{t('releaseRadar.deleteTrackBtn')}</span>
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-5">
      {/* Gallery-White Tokyo Record-Store Slotted New-Arrivals Display Card */}
      <section className="rounded-2xl bg-white dark:bg-zinc-900/95 text-[#141413] dark:text-zinc-100 border border-[#E4E4E0] dark:border-zinc-800 shadow-[0_8px_24px_-16px_rgba(20,20,18,0.12),0_1px_3px_rgba(20,20,18,0.04)]">
        {/* Top Clean Architectural Header */}
        <div className="px-5 sm:px-6 pt-5 pb-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3.5">
          <div className="min-w-0 flex-1">
            <h2 className="text-[18px] sm:text-[20px] font-bold tracking-[-0.015em] text-[#141413] dark:text-zinc-100 leading-tight">
              {selectedRun && selectedRun.status === 'COMPLETED'
                ? t('releaseRadar.heroHeadlineCount', {
                    days: selectedRun.windowDays,
                    releases: selectedRun.releaseCount,
                  })
                : t('releaseRadar.latestTitle')}
            </h2>

            <div className="mt-1.5 flex items-center gap-1.5 text-[11.5px] font-mono tabular-nums text-[#6B6F75] dark:text-zinc-400 flex-wrap">
              {selectedRun?.status === 'RUNNING' ? (
                <span className="inline-flex items-center gap-1.5 text-[#C94A22] dark:text-[#EA7651] font-sans font-medium">
                  <Loader2 className="size-3 animate-spin" />
                  {selectedRun.progressMessage || t('releaseRadar.scanning')}
                </span>
              ) : (
                <>
                  <span>
                    {t('releaseRadar.statArtists')}{' '}
                    <strong className="font-semibold text-[#2E3033] dark:text-zinc-200">
                      {selectedRun ? selectedRun.scannedArtists : (config?.artistLimit ?? 30)}
                    </strong>
                  </span>
                  <span className="text-[#C2C4C8] dark:text-zinc-600">·</span>
                  <span>
                    {t('releaseRadar.statUncollected')}{' '}
                    <strong className="font-semibold text-[#2E3033] dark:text-zinc-200">
                      {selectedRun ? uncollectedCount : 0}
                    </strong>
                  </span>
                  {config?.enabled && config.nextRunAt && (
                    <>
                      <span className="text-[#C2C4C8] dark:text-zinc-600">·</span>
                      <span>{t('releaseRadar.nextRun', { time: formatDateTime(config.nextRunAt) })}</span>
                    </>
                  )}
                </>
              )}
            </div>
          </div>

          {/* Right: Crisp Minimalist Controls */}
          <div className="flex flex-col lg:items-end gap-2 shrink-0">
            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={() => setShowSettings((v) => !v)}
                aria-expanded={showSettings}
                className={cn(
                  'h-9 inline-flex items-center gap-2 px-3.5 rounded-xl border text-xs font-medium transition-colors duration-150 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-stone-400/40',
                  showSettings
                    ? 'bg-[#EFECE6] dark:bg-zinc-800 border-[#CFCBC3] dark:border-zinc-600 text-[#141413] dark:text-white shadow-[inset_0_1px_2px_rgba(0,0,0,0.08)]'
                    : 'bg-white dark:bg-zinc-900 border-[#DCDBD7] dark:border-zinc-700 text-[#262624] dark:text-zinc-200 hover:bg-[#F7F7F5] dark:hover:bg-zinc-800',
                )}
              >
                <SlidersHorizontal className="size-3.5 text-[#686B70] dark:text-zinc-400 shrink-0" />
                <span>{t('releaseRadar.scheduleAndTargets')}</span>
                {config?.targets.length ? (
                  <span className="px-1.5 py-0.5 rounded-md bg-[#F0EFEA] dark:bg-zinc-800 text-[10px] font-mono font-semibold text-[#45474C] dark:text-zinc-300 leading-none">
                    {config.targets.length}
                  </span>
                ) : null}
                <ChevronDown
                  className={cn(
                    'size-3.5 text-[#85888E] dark:text-zinc-400 transition-transform duration-200',
                    showSettings && 'rotate-180',
                  )}
                />
              </button>

              <button
                type="button"
                disabled={scanning}
                onClick={() => void handleScan(false)}
                className="h-9 inline-flex items-center gap-1.5 px-3.5 rounded-xl bg-white dark:bg-zinc-900 hover:bg-[#F7F7F5] dark:hover:bg-zinc-800 border border-[#DCDBD7] dark:border-zinc-700 disabled:opacity-45 text-[#262624] dark:text-zinc-200 text-xs font-medium transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-stone-400/40"
              >
                {scanning ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  <Radio className="size-3.5 text-[#686B70] dark:text-zinc-400" />
                )}
                <span>{scanning ? t('releaseRadar.scanning') : t('releaseRadar.scanOnly')}</span>
              </button>

              <button
                type="button"
                disabled={scanning}
                onClick={() => void handleScan(true)}
                className="h-9 inline-flex items-center gap-1.5 px-4 rounded-xl bg-[#151514] hover:bg-[#262624] active:scale-[0.985] disabled:opacity-45 text-white dark:bg-zinc-100 dark:hover:bg-white dark:text-zinc-950 text-xs font-semibold shadow-[0_2px_6px_rgba(18,18,16,0.16)] transition-all cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-stone-400/40"
              >
                {scanning ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="size-3.5" />
                )}
                <span>{t('releaseRadar.scanAndPush')}</span>
              </button>
            </div>

            {selectedRun?.pushedTargets.length ? (
              <div className="flex items-center gap-1.5 flex-wrap">
                {selectedRun.pushedTargets.map((pt) => (
                  <span
                    key={`${pt.accountId}:${pt.playlistId}`}
                    className={cn(
                      'px-2 py-0.5 rounded-md text-[10.5px] font-mono border',
                      pt.status === 'FAILED'
                        ? 'bg-rose-50 border-rose-200 text-rose-700 dark:bg-rose-500/15 dark:border-rose-400/30 dark:text-rose-300'
                        : 'bg-[#F5F4F1] border-[#E4E3DE] text-[#55575C] dark:bg-zinc-800 dark:border-zinc-700 dark:text-zinc-300',
                    )}
                  >
                    {pt.playlistName} +{pt.addedCount}
                  </span>
                ))}
              </div>
            ) : null}
          </div>
        </div>

        {/* Pale-Oak Slotted New-Arrivals Display Bin & Index Divider Tabs */}
        <RecordShopArrivalsBin
          tracks={baseTracks}
          windowDays={activeWindowDays}
          isSweeping={isRunSweeping}
          binFilter={binFilter}
          onChangeFilter={setBinFilter}
          playingTrackId={playingTrackId}
          onTogglePreview={togglePreview}
          onSaveTrack={setSaveTrack}
          canSave={writableAccounts.length > 0}
          getReleaseTypeLabel={getReleaseTypeLabel}
          t={t}
        />

        {/* Bottom Hairline Filter & View Control Rail */}
        <div className="px-5 sm:px-6 py-3 border-t border-[#EEEDE9] dark:border-zinc-800 bg-[#FAFAF8]/70 dark:bg-zinc-900/60 rounded-b-2xl flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-3 flex-wrap">
            {/* Window Range Segmented Buttons */}
            <div className="inline-flex items-center gap-0.5 p-0.5 rounded-lg bg-[#F1F0EC] dark:bg-zinc-800/90 border border-[#E5E4DF] dark:border-zinc-700/80">
              {WINDOW_OPTIONS.map((opt) => {
                const active = (config?.windowDays ?? 30) === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    disabled={scanning || savingConfig}
                    onClick={() => {
                      const windowDays = opt.value;
                      setConfig((prev) => (prev ? { ...prev, windowDays } : prev));
                      void handleSaveConfig({ windowDays });
                    }}
                    className={cn(
                      'px-2.5 py-1 rounded-md text-[11.5px] font-medium transition-colors cursor-pointer disabled:opacity-50',
                      active
                        ? 'bg-white dark:bg-zinc-700 text-[#141413] dark:text-white font-semibold shadow-[0_1px_2px_rgba(0,0,0,0.06)]'
                        : 'text-[#6B6E74] dark:text-zinc-400 hover:text-[#141413] dark:hover:text-zinc-100',
                    )}
                  >
                    {t(opt.labelKey)}
                  </button>
                );
              })}
            </div>

            {/* Artist Limit Selector */}
            <select
              aria-label={t('releaseRadar.statArtists')}
              value={String(config?.artistLimit ?? 30)}
              disabled={scanning || savingConfig}
              onChange={(e) => {
                const artistLimit = Number(e.target.value);
                setConfig((prev) => (prev ? { ...prev, artistLimit } : prev));
                void handleSaveConfig({ artistLimit });
              }}
              className="h-8 px-2.5 rounded-lg bg-white dark:bg-zinc-900 border border-[#E0DFDA] dark:border-zinc-700 text-[11.5px] text-[#2B2C2E] dark:text-zinc-200 focus:outline-none focus:border-[#B5B3AC] cursor-pointer"
            >
              <option value="15">
                {t('releaseRadar.artistLimitOption', { count: 15 })}
              </option>
              <option value="30">
                {t('releaseRadar.artistLimitOption', { count: 30 })}
              </option>
              <option value="50">
                {t('releaseRadar.artistLimitOption', { count: 50 })}
              </option>
            </select>

            {/* Uncollected Only Toggle */}
            <button
              type="button"
              onClick={() => setOnlyNewInLibrary((v) => !v)}
              className="inline-flex items-center gap-2 text-xs text-[#4C4F54] dark:text-zinc-300 hover:text-[#141413] dark:hover:text-white transition-colors cursor-pointer"
            >
              <span
                className={cn(
                  'size-4 rounded-[4px] border grid place-items-center transition-colors',
                  onlyNewInLibrary
                    ? 'bg-[#151514] dark:bg-zinc-100 border-[#151514] dark:border-zinc-100 text-white dark:text-zinc-950'
                    : 'bg-white dark:bg-zinc-900 border-[#D0CFC9] dark:border-zinc-600 text-transparent',
                )}
              >
                <Check className="size-2.5 stroke-[3]" />
              </span>
              <span>{t('releaseRadar.onlyUncollected')}</span>
            </button>
          </div>

          {/* Right: Gallery / Timeline View Switcher */}
          <div className="inline-flex items-center gap-0.5 p-0.5 rounded-lg bg-[#F1F0EC] dark:bg-zinc-800/90 border border-[#E5E4DF] dark:border-zinc-700/80">
            <button
              type="button"
              onClick={() => handleViewModeChange('gallery')}
              className={cn(
                'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11.5px] font-medium transition-colors cursor-pointer',
                viewMode === 'gallery'
                  ? 'bg-white dark:bg-zinc-700 text-[#141413] dark:text-white font-semibold shadow-[0_1px_2px_rgba(0,0,0,0.06)]'
                  : 'text-[#6B6E74] dark:text-zinc-400 hover:text-[#141413] dark:hover:text-zinc-100',
              )}
            >
              <LayoutGrid className="size-3" />
              <span>{t('releaseRadar.viewGallery')}</span>
            </button>
            <button
              type="button"
              onClick={() => handleViewModeChange('timeline')}
              className={cn(
                'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11.5px] font-medium transition-colors cursor-pointer',
                viewMode === 'timeline'
                  ? 'bg-white dark:bg-zinc-700 text-[#141413] dark:text-white font-semibold shadow-[0_1px_2px_rgba(0,0,0,0.06)]'
                  : 'text-[#6B6E74] dark:text-zinc-400 hover:text-[#141413] dark:hover:text-zinc-100',
              )}
            >
              <List className="size-3" />
              <span>{t('releaseRadar.viewTimeline')}</span>
            </button>
          </div>
        </div>
      </section>

      {/* Collapsible Schedule & Push Target Settings */}
      {showSettings && config && (
        <Card className="animate-ts-panel">
          <CardHeader
            icon={<SlidersHorizontal className="size-4 text-stone-600 dark:text-zinc-300" />}
            title={t('releaseRadar.scheduleAndTargets')}
            action={
              config.nextRunAt ? (
                <Pill tone="info">
                  <Clock className="size-3" />
                  {t('releaseRadar.nextRun', { time: formatDateTime(config.nextRunAt) })}
                </Pill>
              ) : undefined
            }
          />
          <CardBody className="space-y-5">
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="flex items-center gap-2 text-sm text-stone-700 dark:text-zinc-200">
                <VinylCheckButton
                  variant="inline"
                  checked={config.enabled}
                  onClick={() => setConfig({ ...config, enabled: !config.enabled })}
                  ariaLabel={t('releaseRadar.enableSchedule')}
                />
                <button
                  type="button"
                  onClick={() => setConfig({ ...config, enabled: !config.enabled })}
                  className="cursor-pointer text-left"
                >
                  {t('releaseRadar.enableSchedule')}
                </button>
              </div>

              <div>
                <div className="text-xs text-stone-500 dark:text-zinc-400 mb-1">
                  {t('releaseRadar.frequency')}
                </div>
                <Select
                  size="sm"
                  value={config.frequency}
                  onChange={(e) =>
                    setConfig({ ...config, frequency: e.target.value as 'daily' | 'weekly' })
                  }
                >
                  <option value="weekly">{t('releaseRadar.frequencyWeekly')}</option>
                  <option value="daily">{t('releaseRadar.frequencyDaily')}</option>
                </Select>
              </div>

              {config.frequency === 'weekly' && (
                <div>
                  <div className="text-xs text-stone-500 dark:text-zinc-400 mb-1">
                    {t('releaseRadar.dayOfWeek')}
                  </div>
                  <Select
                    size="sm"
                    value={String(config.dayOfWeek)}
                    onChange={(e) => setConfig({ ...config, dayOfWeek: Number(e.target.value) })}
                  >
                    {WEEKDAY_OPTIONS.map((w) => (
                      <option key={w.value} value={String(w.value)}>
                        {t(w.labelKey)}
                      </option>
                    ))}
                  </Select>
                </div>
              )}

              <div>
                <div className="text-xs text-stone-500 dark:text-zinc-400 mb-1">
                  {t('releaseRadar.timeOfDay')}
                </div>
                <TimePicker
                  value={config.timeOfDay}
                  onChange={(val) => setConfig({ ...config, timeOfDay: val })}
                />
              </div>
            </div>

            <div className="flex items-center gap-4 flex-wrap">
              <div className="inline-flex items-center gap-2 text-xs text-stone-600 dark:text-zinc-300">
                <VinylCheckButton
                  variant="inline"
                  checked={config.includeSingles}
                  onClick={() => setConfig({ ...config, includeSingles: !config.includeSingles })}
                  ariaLabel={t('releaseRadar.includeSingles')}
                />
                <button
                  type="button"
                  onClick={() => setConfig({ ...config, includeSingles: !config.includeSingles })}
                  className="cursor-pointer"
                >
                  {t('releaseRadar.includeSingles')}
                </button>
              </div>
              <div className="inline-flex items-center gap-2 text-xs text-stone-600 dark:text-zinc-300">
                <VinylCheckButton
                  variant="inline"
                  checked={config.includeAlbums}
                  onClick={() => setConfig({ ...config, includeAlbums: !config.includeAlbums })}
                  ariaLabel={t('releaseRadar.includeAlbums')}
                />
                <button
                  type="button"
                  onClick={() => setConfig({ ...config, includeAlbums: !config.includeAlbums })}
                  className="cursor-pointer"
                >
                  {t('releaseRadar.includeAlbums')}
                </button>
              </div>
              <div className="inline-flex items-center gap-2 text-xs text-stone-600 dark:text-zinc-300">
                <VinylCheckButton
                  variant="inline"
                  checked={config.notifyOnNew}
                  onClick={() => setConfig({ ...config, notifyOnNew: !config.notifyOnNew })}
                  ariaLabel={t('releaseRadar.notifyOnNew')}
                />
                <button
                  type="button"
                  onClick={() => setConfig({ ...config, notifyOnNew: !config.notifyOnNew })}
                  className="inline-flex items-center gap-1 cursor-pointer"
                >
                  <Bell className="size-3.5 text-stone-400" />
                  {t('releaseRadar.notifyOnNew')}
                </button>
              </div>
              <div className="ml-auto">
                <Button
                  variant="primary"
                  size="sm"
                  disabled={savingConfig}
                  onClick={() => void handleSaveConfig()}
                >
                  {savingConfig ? <Loader2 className="size-3.5 animate-spin" /> : <Save className="size-3.5" />}
                  {t('dailyDiscovery.saveConfig')}
                </Button>
              </div>
            </div>

            {/* Push targets */}
            <div className="border-t border-stone-200/70 dark:border-zinc-800 pt-4 space-y-3">
              <div className="text-xs font-medium text-stone-700 dark:text-zinc-300">
                {t('releaseRadar.targetsTitle')}
              </div>
              {config.targets.length > 0 && (
                <div className="space-y-2">
                  {config.targets.map((tg) => (
                    <div
                      key={`${tg.accountId}:${tg.playlistId}`}
                      className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-stone-200 dark:border-zinc-800 bg-stone-50/70 dark:bg-zinc-900/50"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <PlatformBadge platform={tg.platform} />
                        <span className="text-sm font-medium text-stone-800 dark:text-zinc-100 truncate">
                          {tg.playlistName}
                        </span>
                        <Pill tone="neutral">
                          {tg.mode === 'append'
                            ? t('dailyDiscovery.modeAppend')
                            : t('dailyDiscovery.modeReplace')}
                        </Pill>
                      </div>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => void handleRemoveTarget(tg.accountId, tg.playlistId)}
                      >
                        <Trash2 className="size-3.5 text-rose-500" />
                      </Button>
                    </div>
                  ))}
                </div>
              )}

              {writableAccounts.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 items-center">
                  <Select
                    size="sm"
                    value={createAccountId}
                    onChange={(e) => setCreateAccountId(e.target.value)}
                  >
                    {writableAccounts.map((acc) => (
                      <option key={acc.id} value={acc.id}>
                        {acc.displayName} · {getPlatformLabel(acc.platform, isEn)}
                      </option>
                    ))}
                  </Select>
                  <Input
                    value={createName}
                    onChange={(e) => setCreateName(e.target.value)}
                    placeholder={t('releaseRadar.defaultPlaylistName')}
                  />
                  <Select
                    size="sm"
                    value={createMode}
                    onChange={(e) => setCreateMode(e.target.value as DailyDiscoveryTargetMode)}
                  >
                    <option value="replace">{t('dailyDiscovery.modeReplace')}</option>
                    <option value="append">{t('dailyDiscovery.modeAppend')}</option>
                  </Select>
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={creatingTarget || !createAccountId}
                    onClick={() => void handleCreateTarget()}
                  >
                    {creatingTarget ? <Loader2 className="size-3.5 animate-spin" /> : <Plus className="size-3.5" />}
                    {t('releaseRadar.createTargetBtn')}
                  </Button>
                </div>
              )}
            </div>
          </CardBody>
        </Card>
      )}

      {/* History selector strip */}
      {history.length > 0 && (
        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
          <span className="text-[11px] text-stone-400 dark:text-zinc-500 shrink-0 mr-1">
            {t('releaseRadar.historyLabel')}
          </span>
          {history.map((run) => {
            const active = selectedRun?.id === run.id;
            return (
              <div
                key={run.id}
                className={cn(
                  'inline-flex items-center h-7 rounded-full text-[11px] font-medium border transition-colors shrink-0 overflow-hidden',
                  active
                    ? 'bg-stone-900 text-white border-stone-900 dark:bg-zinc-100 dark:text-zinc-900 dark:border-zinc-100 shadow-2xs'
                    : 'bg-white dark:bg-zinc-900 text-stone-600 dark:text-zinc-300 border-stone-200 dark:border-zinc-800 hover:border-stone-400 dark:hover:border-zinc-600',
                )}
              >
                <button
                  type="button"
                  onClick={() => setSelectedRun(run)}
                  className="pl-2.5 pr-1.5 h-full inline-flex items-center gap-1 cursor-pointer font-mono tabular-nums"
                >
                  {run.status === 'RUNNING' && <Loader2 className="size-3 animate-spin" />}
                  <span>
                    {formatDateTime(run.scannedAt)} ·{' '}
                    {run.status === 'RUNNING' ? t('playlistPolish.runningTag') : run.trackCount}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleDeleteRun(run.id)}
                  title={t('common.delete')}
                  aria-label={t('common.delete')}
                  className={cn(
                    'pr-2 pl-0.5 h-full inline-flex items-center cursor-pointer transition-colors',
                    active
                      ? 'text-stone-300 hover:text-white dark:text-zinc-500 dark:hover:text-zinc-900'
                      : 'text-stone-400 hover:text-rose-500',
                  )}
                >
                  <X className="size-2.5" />
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* Main Content Area */}
      {!selectedRun ? (
        /* Clean Archival Coordinate Standby Sheet */
        <section className="rounded-2xl bg-white dark:bg-zinc-900/90 border border-stone-200/85 dark:border-zinc-800 px-6 py-12 text-center shadow-[0_1px_3px_rgba(24,24,27,0.03)]">
          <div className="max-w-md mx-auto space-y-2">
            <h3 className="text-[15px] font-semibold text-stone-900 dark:text-zinc-100">
              {t('releaseRadar.emptyTitle')}
            </h3>
            <p className="text-xs text-stone-500 dark:text-zinc-400 leading-relaxed">
              {t('releaseRadar.emptyDesc')}
            </p>
            <div className="pt-3">
              <Button
                variant="primary"
                size="sm"
                disabled={scanning}
                onClick={() => void handleScan(false)}
                className="rounded-xl px-4"
              >
                {scanning ? <Loader2 className="size-3.5 animate-spin" /> : <Radio className="size-3.5" />}
                {t('releaseRadar.scanOnly')}
              </Button>
            </div>
          </div>
        </section>
      ) : selectedRun.status === 'RUNNING' ? (
        <section className="rounded-2xl bg-white dark:bg-zinc-900/90 border border-stone-200/85 dark:border-zinc-800 px-6 py-12 text-center space-y-2 shadow-[0_1px_3px_rgba(24,24,27,0.03)]">
          <Loader2 className="size-6 animate-spin text-stone-700 dark:text-zinc-300 mx-auto" />
          <div className="text-sm font-medium text-stone-800 dark:text-zinc-100">
            {selectedRun.progressMessage || t('releaseRadar.scanning')}
          </div>
          <div className="text-xs text-stone-500 dark:text-zinc-400">
            {t('playlistPolish.backgroundRunningHint')}
          </div>
        </section>
      ) : selectedRun.status === 'FAILED' ? (
        <section className="rounded-2xl bg-white dark:bg-zinc-900/90 border border-rose-200 dark:border-rose-900/60 px-6 py-8 text-center text-sm text-rose-600 dark:text-rose-400">
          {selectedRun.errorMessage || t('common.failed')}
        </section>
      ) : visibleTracks.length === 0 ? (
        <section className="rounded-2xl bg-white dark:bg-zinc-900/90 border border-stone-200/85 dark:border-zinc-800 px-6 py-10 text-center space-y-1.5 shadow-[0_1px_3px_rgba(24,24,27,0.03)]">
          <h3 className="text-sm font-semibold text-stone-900 dark:text-zinc-100">
            {t('releaseRadar.noTracksTitle')}
          </h3>
          <p className="text-xs text-stone-500 dark:text-zinc-400">
            {t('releaseRadar.noTracksDesc')}
          </p>
        </section>
      ) : viewMode === 'gallery' ? (
        /* Fresh Pressings Vinyl Wall (Grouped by Album/EP/Single Release, with inline Album Liner Tracklist) */
        <div className="space-y-6 animate-ts-page">
          {focusedMultiTrackAlbum &&
            renderAlbumLinerSheet(
              focusedMultiTrackAlbum,
              !(binFilter?.type === 'release' && binFilter.releaseKey === focusedMultiTrackAlbum.key),
            )}

          {!(
            binFilter?.type === 'release' &&
            focusedMultiTrackAlbum &&
            visibleReleases.length === 1
          ) &&
            (releaseBands.thisWeek.length > 0 && releaseBands.earlier.length > 0 ? (
              <>
                <div className="space-y-3.5">
                  <div className="flex items-center gap-2 px-0.5">
                    <span className="ts-kraft-tag px-2 py-0.5 rounded text-[10.5px] font-mono font-semibold">
                      NEW
                    </span>
                    <h3 className="text-xs font-semibold text-stone-800 dark:text-zinc-200">
                      {t('releaseRadar.freshBandThisWeek')}
                    </h3>
                    <span className="text-[11px] font-mono text-stone-400 dark:text-zinc-500">
                      {releaseBands.thisWeek.length}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 gap-x-5 gap-y-7">
                    {releaseBands.thisWeek.slice(0, renderLimit).map(renderReleaseGalleryCard)}
                  </div>
                </div>

                {renderLimit > releaseBands.thisWeek.length && (
                  <div className="space-y-3.5 pt-2 border-t border-dashed border-stone-200 dark:border-zinc-800">
                    <div className="flex items-center gap-2 px-0.5">
                      <h3 className="text-xs font-semibold text-stone-700 dark:text-zinc-300">
                        {t('releaseRadar.freshBandEarlier')}
                      </h3>
                      <span className="text-[11px] font-mono text-stone-400 dark:text-zinc-500">
                        {releaseBands.earlier.length}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 gap-x-5 gap-y-7">
                      {releaseBands.earlier
                        .slice(0, Math.max(0, renderLimit - releaseBands.thisWeek.length))
                        .map(renderReleaseGalleryCard)}
                    </div>
                  </div>
                )}
              </>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 gap-x-5 gap-y-7">
                {visibleReleases.slice(0, renderLimit).map(renderReleaseGalleryCard)}
              </div>
            ))}
          {hasMoreVisibleItems && (
            <div ref={loadMoreRef} className="pt-2 flex justify-center">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setRenderLimit((n) => n + 48)}
              >
                {t('common.loadMoreItems', { count: visibleReleases.length - renderLimit })}
              </Button>
            </div>
          )}
        </div>
      ) : (
        /* Clean Chronological Release Timeline */
        <div className="rounded-2xl bg-white dark:bg-zinc-900/90 border border-stone-200/85 dark:border-zinc-800 divide-y divide-stone-100 dark:divide-zinc-800/80 overflow-hidden shadow-[0_1px_3px_rgba(24,24,27,0.03)] animate-ts-page">
          {visibleTracks.slice(0, renderLimit).map((tr) => {
            const isPlaying = playingTrackId === tr.id;
            const age = daysSinceRelease(tr.releaseDate);
            const isVeryFresh = age !== null && age <= 7;
            const isSaved = tr.savedToPlaylists.length > 0;
            const isMenuOpen = openMenuTrackId === tr.id;
            const linkEntries = Object.entries(tr.platformLinks ?? {}) as Array<
              [Platform, { trackId: string; url?: string }]
            >;

            return (
              <div
                key={tr.id}
                className="group px-4 py-3 flex flex-col sm:flex-row sm:items-center gap-3 hover:bg-neutral-50/85 dark:hover:bg-zinc-800/40 transition-colors"
              >
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  {/* Date stamp column */}
                  <div className="w-14 shrink-0 text-right hidden sm:block">
                    <div
                      className={cn(
                        'text-[11px] font-mono font-semibold tabular-nums',
                        isVeryFresh
                          ? 'text-[#c95127] dark:text-[#f0a450]'
                          : 'text-stone-400 dark:text-zinc-500',
                      )}
                    >
                      {tr.releaseDate.length >= 10 ? tr.releaseDate.slice(5) : tr.releaseDate}
                    </div>
                    <div className="text-[10px] text-stone-400 dark:text-zinc-500">
                      {getReleaseTypeLabel(tr.releaseType)}
                    </div>
                  </div>

                  <VinylSleeveThumb
                    size="xs"
                    coverUrl={tr.coverUrl}
                    title={tr.album || tr.title}
                    seed={`${tr.title}:${tr.artists[0] ?? ''}`}
                    isPlaying={isPlaying}
                    overlay={
                      tr.previewUrl ? (
                        <button
                          type="button"
                          onClick={() => togglePreview(tr)}
                          aria-label={isPlaying ? t('library.pause') : t('library.play')}
                          className={cn(
                            'absolute inset-0 z-20 bg-black/45 text-white grid place-items-center transition-opacity cursor-pointer',
                            isPlaying ? 'opacity-100' : 'opacity-0 group-hover/vinyl:opacity-100',
                          )}
                        >
                          {isPlaying ? (
                            <Pause className="size-3.5" />
                          ) : (
                            <Play className="size-3.5 translate-x-[0.5px]" />
                          )}
                        </button>
                      ) : undefined
                    }
                  />

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-[13.5px] font-semibold text-stone-900 dark:text-zinc-100 truncate">
                        {tr.title}
                      </span>
                      <span className="sm:hidden text-[10.5px] font-mono text-stone-400">
                        {getFreshDateLabel(tr.releaseDate)} · {getReleaseTypeLabel(tr.releaseType)}
                      </span>
                      {tr.seedArtistPinned && (
                        <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-medium bg-neutral-100 dark:bg-zinc-800 border border-stone-200/80 dark:border-zinc-700 text-stone-700 dark:text-zinc-200">
                          <Pin className="size-2.5" />
                          {t('releaseRadar.pinnedArtistBadge')}
                        </span>
                      )}
                      {tr.inLibrary && (
                        <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-medium bg-stone-100 dark:bg-zinc-800 text-stone-600 dark:text-zinc-300">
                          <Check className="size-2.5 text-emerald-600 dark:text-emerald-400" />
                          {t('releaseRadar.inLibrary')}
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-stone-500 dark:text-zinc-400 truncate mt-0.5">
                      {tr.artists.join(' / ')}
                      {tr.album && tr.album !== tr.title ? ` · ${tr.album}` : ''}
                      {tr.durationMs ? ` · ${formatDuration(tr.durationMs)}` : ''}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0 justify-end">
                  <div className="flex items-center gap-1">
                    {linkEntries.map(([platform, link]) => {
                      const url = getPlatformExternalUrl(platform, link.trackId, link.url);
                      if (!url) return null;
                      return (
                        <a
                          key={platform}
                          href={url}
                          target="_blank"
                          rel="noreferrer"
                          title={getPlatformLabel(platform, isEn)}
                          className="size-7 rounded-full bg-white dark:bg-zinc-900 border border-stone-200/80 dark:border-zinc-700 grid place-items-center hover:border-stone-400 dark:hover:border-zinc-500 transition-colors"
                        >
                          <PlatformLogo platform={platform} className="size-3.5" />
                        </a>
                      );
                    })}
                  </div>

                  {writableAccounts.length > 0 && (
                    <Button
                      variant={isSaved ? 'secondary' : 'secondary'}
                      size="xs"
                      onClick={() => setSaveTrack(tr)}
                    >
                      {isSaved ? (
                        <Check className="size-3.5 text-emerald-600 dark:text-emerald-400" />
                      ) : (
                        <BookmarkPlus className="size-3.5" />
                      )}
                      {isSaved ? t('releaseRadar.savedBtn') : t('releaseRadar.saveBtn')}
                    </Button>
                  )}

                  <div className="relative" onClick={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      onClick={() => setOpenMenuTrackId(isMenuOpen ? null : tr.id)}
                      aria-label={t('recordRoom.moreTrackActions')}
                      aria-expanded={isMenuOpen}
                      className="size-7 rounded-lg text-stone-400 hover:text-stone-800 dark:hover:text-zinc-200 hover:bg-stone-100 dark:hover:bg-zinc-800 grid place-items-center transition-colors cursor-pointer"
                    >
                      <MoreHorizontal className="size-4" />
                    </button>
                    {isMenuOpen && (
                      <div className="absolute right-0 top-full mt-1 w-44 rounded-xl bg-white dark:bg-zinc-900 border border-stone-200 dark:border-zinc-700 shadow-lg p-1 z-30 animate-ts-panel">
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenuTrackId(null);
                            void handleBlockSeedArtist(tr);
                          }}
                          className="w-full px-2.5 py-1.5 rounded-lg text-left text-xs text-stone-700 dark:text-zinc-200 hover:bg-stone-100 dark:hover:bg-zinc-800 flex items-center gap-2 transition-colors cursor-pointer"
                        >
                          <Ban className="size-3.5 text-stone-400 shrink-0" />
                          <span className="truncate">
                            {t('releaseRadar.blockArtistBtn', { artist: tr.seedArtist })}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenuTrackId(null);
                            void handleDeleteTrack(tr);
                          }}
                          className="w-full px-2.5 py-1.5 rounded-lg text-left text-xs text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 flex items-center gap-2 transition-colors cursor-pointer"
                        >
                          <Trash2 className="size-3.5 shrink-0" />
                          <span>{t('releaseRadar.deleteTrackBtn')}</span>
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
          {hasMoreVisibleItems && (
            <div ref={loadMoreRef} className="py-3 flex justify-center">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setRenderLimit((n) => n + 48)}
              >
                {t('common.loadMoreTracks', { count: visibleTracks.length - renderLimit })}
              </Button>
            </div>
          )}
        </div>
      )}

      {/* Save track to playlist modal */}
      <Modal
        open={Boolean(saveTrack)}
        onClose={() => setSaveTrack(null)}
        title={t('releaseRadar.saveModalTitle')}
      >
        {saveTrack && (
          <div className="space-y-4">
            <div className="p-3 rounded-xl bg-stone-50 dark:bg-zinc-800/60 border border-stone-200/70 dark:border-zinc-700/60 text-sm">
              <div className="font-medium text-stone-900 dark:text-zinc-100">{saveTrack.title}</div>
              <div className="text-xs text-stone-500 dark:text-zinc-400 mt-0.5">
                {saveTrack.artists.join(' / ')}
                {saveTrack.album ? ` · ${saveTrack.album}` : ''}
              </div>
            </div>

            <div className="space-y-3">
              <div>
                <div className="text-xs text-stone-500 dark:text-zinc-400 mb-1">
                  {t('releaseRadar.targetAccount')}
                </div>
                <Select
                  size="sm"
                  value={saveAccountId}
                  onChange={(e) => setSaveAccountId(e.target.value)}
                >
                  {writableAccounts.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.displayName} · {getPlatformLabel(acc.platform, isEn)}
                    </option>
                  ))}
                </Select>
              </div>

              <div>
                <div className="text-xs text-stone-500 dark:text-zinc-400 mb-1">
                  {t('releaseRadar.targetPlaylist')}
                </div>
                {loadingSavePlaylists ? (
                  <div className="text-xs text-stone-400 py-2 flex items-center gap-1.5">
                    <Loader2 className="size-3.5 animate-spin" />
                    {t('common.loading')}
                  </div>
                ) : (
                  <Select
                    size="sm"
                    value={savePlaylistId}
                    onChange={(e) => setSavePlaylistId(e.target.value)}
                  >
                    {savePlaylists.map((pl) => (
                      <option key={pl.id} value={pl.id}>
                        {pl.name} ({pl.trackCount})
                      </option>
                    ))}
                  </Select>
                )}
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button variant="secondary" size="sm" onClick={() => setSaveTrack(null)}>
                {t('common.cancel')}
              </Button>
              <Button
                variant="primary"
                size="sm"
                disabled={savingTrack || !saveAccountId || !savePlaylistId}
                onClick={() => void handleConfirmSaveTrack()}
              >
                {savingTrack ? <Loader2 className="size-3.5 animate-spin" /> : <BookmarkPlus className="size-3.5" />}
                {t('releaseRadar.confirmSave')}
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
