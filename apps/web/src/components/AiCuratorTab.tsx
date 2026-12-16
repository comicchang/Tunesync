import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Ban,
  ChevronDown,
  ChevronUp,
  Heart,
  Loader2,
  MoreHorizontal,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Settings,
  Shuffle,
  SlidersHorizontal,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  AiCuratedDroppedReason,
  AiCuratedPlaylistDto,
  AiCuratedTrackDto,
  AiCuratorFiltersDto,
  AiCuratorLibraryBlend,
  AiCuratorStatusDto,
  AiCuratorVersionPref,
  Platform,
  PlatformAccountDto,
  PlaylistSummary,
} from '@tunesync/shared';
import { api } from '../api';
import { useI18n, type TranslationKey } from '../lib/i18n';
import {
  AlertBanner,
  Button,
  Card,
  CardBody,
  cn,
  Input,
  Modal,
  Pill,
  Select,
} from './ui';
import { formatDuration, getPlatformLabel, PlatformBadge } from './Badges';
import { PlatformLogo } from './PlatformLogos';
import { VinylCheckButton, VinylSleeveThumb } from './TactileRecordPrimitives';

interface AiCuratorTabProps {
  writableAccounts: PlatformAccountDto[];
  onNotify: (msg: string, isError?: boolean) => void;
  onBlockTrack: (title: string, artist: string) => Promise<void>;
}

interface ChipOption {
  value: string;
  labelKey: TranslationKey;
}

type PresetKey = 'millennium' | 'latenight' | 'anime' | 'gameost' | 'live' | 'gufeng';

interface InspirationPreset {
  key: PresetKey;
  code: string;
  surfaceGradient: string;
  accentDot: string;
  titleKey: TranslationKey;
  descKey: TranslationKey;
  promptKey: TranslationKey;
  languages: string[];
  eras: string[];
  genres: string[];
  moods: string[];
  versionPref: AiCuratorVersionPref;
  libraryBlend: AiCuratorLibraryBlend;
}

const CURATOR_FILTERS_STORAGE_KEY = 'tunesync_ai_curator_filters_v1';

const LANGUAGE_CHIPS: ChipOption[] = [
  { value: 'Mandopop', labelKey: 'aiCurator.langMandarin' },
  { value: 'Cantopop', labelKey: 'aiCurator.langCantonese' },
  { value: 'Hokkien / Taiwanese', labelKey: 'aiCurator.langHokkien' },
  { value: 'Western', labelKey: 'aiCurator.langWestern' },
  { value: 'Japanese / J-Pop', labelKey: 'aiCurator.langJapanese' },
  { value: 'Korean / K-Pop', labelKey: 'aiCurator.langKorean' },
  { value: 'European / World', labelKey: 'aiCurator.langEuropean' },
];

const ERA_CHIPS: ChipOption[] = [
  { value: '1970s & Earlier', labelKey: 'aiCurator.era70s' },
  { value: '1980s', labelKey: 'aiCurator.era80s' },
  { value: '1990s', labelKey: 'aiCurator.era90s' },
  { value: '2000s', labelKey: 'aiCurator.era2000s' },
  { value: '2010s', labelKey: 'aiCurator.era2010s' },
  { value: '2020s', labelKey: 'aiCurator.era2020s' },
  { value: 'Latest Releases (Past 1 Year)', labelKey: 'aiCurator.eraLatest' },
];

const GENRE_CHIPS: ChipOption[] = [
  { value: 'Pop', labelKey: 'aiCurator.genrePop' },
  { value: 'Rock', labelKey: 'aiCurator.genreRock' },
  { value: 'Folk', labelKey: 'aiCurator.genreFolk' },
  { value: 'R&B / Soul', labelKey: 'aiCurator.genreRnb' },
  { value: 'Guofeng / Traditional Chinese', labelKey: 'aiCurator.genreGufeng' },
  { value: 'Anime OP / ED & Insert Songs', labelKey: 'aiCurator.genreAnime' },
  { value: 'Game OST & Soundtrack', labelKey: 'aiCurator.genreGameOst' },
  { value: 'Vocaloid / Doujin / Utaite', labelKey: 'aiCurator.genreVocaloid' },
  { value: 'Film & Drama OST', labelKey: 'aiCurator.genreFilmOst' },
  { value: 'Indie Band / Alt-Rock', labelKey: 'aiCurator.genreIndieBand' },
  { value: 'Post-Rock / Shoegaze / Dream Pop', labelKey: 'aiCurator.genrePostRock' },
  { value: 'Jazz / City Pop', labelKey: 'aiCurator.genreCitypop' },
  { value: 'Electronic / Synthwave / EDM', labelKey: 'aiCurator.genreElectronic' },
  { value: 'Lo-Fi / Chillhop / Easy Listening', labelKey: 'aiCurator.genreLofi' },
  { value: 'Hip-Hop / Rap', labelKey: 'aiCurator.genreHiphop' },
  { value: 'Classical / New Age / Piano', labelKey: 'aiCurator.genreClassical' },
  { value: 'Instrumental', labelKey: 'aiCurator.genreInstrumental' },
];

const MOOD_CHIPS: ChipOption[] = [
  { value: 'Late Night Solitude', labelKey: 'aiCurator.moodLateNight' },
  { value: 'Road Trip / Commute', labelKey: 'aiCurator.moodDrive' },
  { value: 'Deep Focus / Study', labelKey: 'aiCurator.moodFocus' },
  { value: 'Workout / High Energy', labelKey: 'aiCurator.moodWorkout' },
  { value: 'Chill / Tipsy Relax', labelKey: 'aiCurator.moodChill' },
  { value: 'Nostalgic / Healing', labelKey: 'aiCurator.moodNostalgia' },
  { value: 'Retro Groove', labelKey: 'aiCurator.moodGroove' },
  { value: 'Rainy Day / Melancholy', labelKey: 'aiCurator.moodRainy' },
  { value: 'Anime Hype / Epic Battle', labelKey: 'aiCurator.moodAnimeHype' },
  { value: 'Morning Energy / Upbeat', labelKey: 'aiCurator.moodMorning' },
];

const INSPIRATION_PRESETS: InspirationPreset[] = [
  {
    key: 'millennium',
    code: '01',
    surfaceGradient: 'linear-gradient(135deg, #3c2618 0%, #6d3f22 60%, #9b5c30 100%)',
    accentDot: '#f0b27a',
    titleKey: 'aiCurator.presetMillennium',
    descKey: 'aiCurator.presetMillenniumDesc',
    promptKey: 'aiCurator.sparkPrompt4',
    languages: ['Mandopop'],
    eras: ['2000s'],
    genres: ['Pop', 'R&B / Soul'],
    moods: ['Nostalgic / Healing'],
    versionPref: 'STUDIO',
    libraryBlend: 'balanced',
  },
  {
    key: 'latenight',
    code: '02',
    surfaceGradient: 'linear-gradient(135deg, #172031 0%, #24344d 60%, #3a4f70 100%)',
    accentDot: '#9bb8df',
    titleKey: 'aiCurator.presetLateNight',
    descKey: 'aiCurator.presetLateNightDesc',
    promptKey: 'aiCurator.sparkPrompt2',
    languages: ['Mandopop', 'Japanese / J-Pop', 'Western'],
    eras: ['1990s', '2000s', '2020s'],
    genres: ['Jazz / City Pop', 'R&B / Soul'],
    moods: ['Late Night Solitude', 'Chill / Tipsy Relax'],
    versionPref: 'STUDIO',
    libraryBlend: 'adventurous',
  },
  {
    key: 'anime',
    code: '03',
    surfaceGradient: 'linear-gradient(135deg, #182a3b 0%, #244a6b 60%, #356c96 100%)',
    accentDot: '#8ec7ee',
    titleKey: 'aiCurator.presetAnime',
    descKey: 'aiCurator.presetAnimeDesc',
    promptKey: 'aiCurator.sparkPrompt8',
    languages: ['Japanese / J-Pop'],
    eras: ['2000s', '2010s', '2020s'],
    genres: ['Anime OP / ED & Insert Songs', 'Rock'],
    moods: ['Anime Hype / Epic Battle', 'Nostalgic / Healing'],
    versionPref: 'STUDIO',
    libraryBlend: 'balanced',
  },
  {
    key: 'gameost',
    code: '04',
    surfaceGradient: 'linear-gradient(135deg, #182924 0%, #254239 60%, #376154 100%)',
    accentDot: '#94cbb8',
    titleKey: 'aiCurator.presetGameOst',
    descKey: 'aiCurator.presetGameOstDesc',
    promptKey: 'aiCurator.sparkPrompt5',
    languages: ['Japanese / J-Pop', 'Western'],
    eras: ['2010s', '2020s'],
    genres: ['Game OST & Soundtrack', 'Classical / New Age / Piano', 'Instrumental'],
    moods: ['Deep Focus / Study', 'Anime Hype / Epic Battle'],
    versionPref: 'STUDIO',
    libraryBlend: 'adventurous',
  },
  {
    key: 'live',
    code: '05',
    surfaceGradient: 'linear-gradient(135deg, #32181c 0%, #5c262f 60%, #873a46 100%)',
    accentDot: '#ef9ca7',
    titleKey: 'aiCurator.presetHighLive',
    descKey: 'aiCurator.presetHighLiveDesc',
    promptKey: 'aiCurator.sparkPrompt3',
    languages: ['Mandopop', 'Western'],
    eras: [],
    genres: ['Rock', 'Pop', 'Indie Band / Alt-Rock'],
    moods: ['Workout / High Energy'],
    versionPref: 'LIVE',
    libraryBlend: 'balanced',
  },
  {
    key: 'gufeng',
    code: '06',
    surfaceGradient: 'linear-gradient(135deg, #182c2c 0%, #244948 60%, #356c6a 100%)',
    accentDot: '#96d3cf',
    titleKey: 'aiCurator.presetGufeng',
    descKey: 'aiCurator.presetGufengDesc',
    promptKey: 'aiCurator.sparkPrompt6',
    languages: ['Mandopop'],
    eras: ['2010s', '2020s'],
    genres: ['Guofeng / Traditional Chinese', 'Film & Drama OST'],
    moods: ['Nostalgic / Healing'],
    versionPref: 'STUDIO',
    libraryBlend: 'balanced',
  },
];

const SPARK_IDEAS: Array<{
  promptKey: TranslationKey;
  languages: string[];
  eras: string[];
  genres: string[];
  moods: string[];
  versionPref: AiCuratorVersionPref;
}> = [
  {
    promptKey: 'aiCurator.sparkPrompt1',
    languages: ['Cantopop'],
    eras: ['1990s'],
    genres: ['Pop', 'Jazz / City Pop'],
    moods: ['Rainy Day / Melancholy', 'Late Night Solitude'],
    versionPref: 'STUDIO',
  },
  {
    promptKey: 'aiCurator.sparkPrompt2',
    languages: ['Japanese / J-Pop'],
    eras: ['1980s', '1990s'],
    genres: ['Jazz / City Pop', 'Lo-Fi / Chillhop / Easy Listening'],
    moods: ['Chill / Tipsy Relax', 'Retro Groove'],
    versionPref: 'STUDIO',
  },
  {
    promptKey: 'aiCurator.sparkPrompt3',
    languages: ['Western', 'Mandopop'],
    eras: ['2010s', '2020s'],
    genres: ['Electronic / Synthwave / EDM', 'Indie Band / Alt-Rock'],
    moods: ['Workout / High Energy', 'Road Trip / Commute'],
    versionPref: 'STUDIO',
  },
  {
    promptKey: 'aiCurator.sparkPrompt4',
    languages: ['Mandopop'],
    eras: ['2000s'],
    genres: ['Pop', 'R&B / Soul'],
    moods: ['Nostalgic / Healing'],
    versionPref: 'STUDIO',
  },
  {
    promptKey: 'aiCurator.sparkPrompt5',
    languages: ['Japanese / J-Pop', 'Western'],
    eras: ['2010s', '2020s'],
    genres: ['Post-Rock / Shoegaze / Dream Pop', 'Film & Drama OST', 'Instrumental'],
    moods: ['Deep Focus / Study'],
    versionPref: 'STUDIO',
  },
  {
    promptKey: 'aiCurator.sparkPrompt6',
    languages: ['Mandopop', 'Western'],
    eras: ['2000s', '2010s'],
    genres: ['Folk', 'R&B / Soul'],
    moods: ['Chill / Tipsy Relax', 'Late Night Solitude'],
    versionPref: 'ACOUSTIC',
  },
  {
    promptKey: 'aiCurator.sparkPrompt7',
    languages: ['Western'],
    eras: ['2010s', '2020s'],
    genres: ['Indie Band / Alt-Rock', 'Electronic / Synthwave / EDM'],
    moods: ['Road Trip / Commute', 'Morning Energy / Upbeat'],
    versionPref: 'STUDIO',
  },
  {
    promptKey: 'aiCurator.sparkPrompt8',
    languages: ['Japanese / J-Pop'],
    eras: ['2000s', '2010s', '2020s'],
    genres: ['Anime OP / ED & Insert Songs', 'Game OST & Soundtrack'],
    moods: ['Anime Hype / Epic Battle'],
    versionPref: 'STUDIO',
  },
];

const ALL_CHIP_LABEL_MAP = new Map<string, TranslationKey>(
  [...LANGUAGE_CHIPS, ...ERA_CHIPS, ...GENRE_CHIPS, ...MOOD_CHIPS].map((c) => [c.value, c.labelKey]),
);

function loadSavedCuratorFilters(): Partial<AiCuratorFiltersDto> | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(CURATOR_FILTERS_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<AiCuratorFiltersDto>;
    if (parsed.languages?.includes('Instrumental')) {
      parsed.languages = parsed.languages.filter((x) => x !== 'Instrumental');
      const nextGenres = parsed.genres ? [...parsed.genres] : [];
      if (!nextGenres.includes('Instrumental')) nextGenres.push('Instrumental');
      parsed.genres = nextGenres;
    }
    return parsed;
  } catch {
    return null;
  }
}

const VERSION_OPTIONS: Array<{ value: AiCuratorVersionPref; labelKey: TranslationKey }> = [
  { value: 'STUDIO', labelKey: 'aiCurator.verStudio' },
  { value: 'LIVE', labelKey: 'aiCurator.verLive' },
  { value: 'DJ_REMIX', labelKey: 'aiCurator.verDjRemix' },
  { value: 'ACOUSTIC', labelKey: 'aiCurator.verAcoustic' },
  { value: 'ANY', labelKey: 'aiCurator.verAny' },
];

const BLEND_OPTIONS: Array<{ value: AiCuratorLibraryBlend; labelKey: TranslationKey }> = [
  { value: 'close', labelKey: 'aiCurator.blendClose' },
  { value: 'balanced', labelKey: 'aiCurator.blendBalanced' },
  { value: 'adventurous', labelKey: 'aiCurator.blendAdventurous' },
];

function getTrackExternalUrl(platform: Platform, trackId: string, url?: string): string | null {
  if (url) return url;
  if (platform === 'qqmusic') return `https://y.qq.com/n/ryqq/songDetail/${trackId}`;
  if (platform === 'spotify') return `https://open.spotify.com/track/${trackId}`;
  if (platform === 'deezer') return `https://www.deezer.com/track/${trackId}`;
  if (platform === 'netease') return `https://music.163.com/#/song?id=${trackId}`;
  return null;
}

/**
 * Tactile smoked-shell audio cassette with handwritten paper sticker label
 * and two rotating 6-tooth tape reels (spins while recording or previewing).
 */
function MixtapeCassette({
  title,
  sideMeta,
  spinning,
  accentColor = '#d4553b',
  onToggle,
}: {
  title: string;
  sideMeta: string;
  spinning: boolean;
  accentColor?: string;
  onToggle?: () => void;
}) {
  return (
    <div
      role={onToggle ? 'button' : undefined}
      tabIndex={onToggle ? 0 : undefined}
      onClick={onToggle}
      onKeyDown={
        onToggle
          ? (e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onToggle();
              }
            }
          : undefined
      }
      className={cn(
        'group/tape relative w-[184px] h-[114px] rounded-[11px] shrink-0 select-none bg-gradient-to-b from-[#2b2927] via-[#211f1d] to-[#171615] border border-[#3d3935] shadow-[0_8px_18px_rgba(24,20,16,0.22),inset_0_1px_0_rgba(255,255,255,0.12)] p-2 flex flex-col justify-between',
        onToggle && 'cursor-pointer transition-transform duration-200 hover:scale-[1.02] active:scale-[0.99]',
      )}
    >
      {/* Corner micro screws */}
      <span className="absolute top-1.5 left-1.5 size-1 rounded-full bg-stone-600/70" aria-hidden="true" />
      <span className="absolute top-1.5 right-1.5 size-1 rounded-full bg-stone-600/70" aria-hidden="true" />
      <span className="absolute bottom-1.5 left-1.5 size-1 rounded-full bg-stone-600/70" aria-hidden="true" />
      <span className="absolute bottom-1.5 right-1.5 size-1 rounded-full bg-stone-600/70" aria-hidden="true" />

      {/* Crisp ivory studio cassette J-card sticker */}
      <div className="rounded-[5px] bg-[#faf9f6] border border-[#e3e1dc] overflow-hidden shadow-2xs">
        <div className="h-[3.5px] w-full" style={{ backgroundColor: accentColor }} />
        <div className="px-2 py-1">
          <div className="text-[10.5px] font-bold text-stone-900 truncate leading-tight" title={title}>
            {title}
          </div>
          <div className="text-[8.5px] font-mono text-stone-500 uppercase tracking-wider mt-0.5 truncate">
            {sideMeta}
          </div>
        </div>
      </div>

      {/* Central recessed transparent magnetic tape window with spinning reels */}
      <div className="mx-2 h-[34px] rounded-[6px] bg-[#121110] border border-[#383430] shadow-[inset_0_2px_6px_rgba(0,0,0,0.85)] px-3 flex items-center justify-between relative overflow-hidden">
        {/* Magnetic ribbon band connecting reels */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-7 top-1/2 -translate-y-1/2 h-[14px] bg-[#2a221d] border-y border-[#4a3b30]/40"
        />

        {[0, 1].map((idx) => (
          <div
            key={idx}
            className="relative z-10 size-[24px] rounded-full bg-[#24211f] border border-[#524c47] grid place-items-center"
          >
            <svg
              viewBox="0 0 24 24"
              className={cn(
                'size-[18px] ts-vinyl-rotor',
                spinning && 'ts-vinyl-playing',
              )}
              aria-hidden="true"
            >
              <circle cx="12" cy="12" r="7.5" fill="none" stroke="#d6cfc2" strokeWidth="1.2" />
              {[0, 60, 120, 180, 240, 300].map((deg) => (
                <rect
                  key={deg}
                  x="11.1"
                  y="5.2"
                  width="1.8"
                  height="3.2"
                  rx="0.5"
                  fill="#e7e1d5"
                  transform={`rotate(${deg} 12 12)`}
                />
              ))}
              <circle cx="12" cy="12" r="3" fill="#141312" />
            </svg>
          </div>
        ))}
      </div>

      {/* Bottom trapezoidal cassette head cutout */}
      <div className="mx-auto w-[96px] h-[9px] rounded-t-[4px] bg-[#141312] border-t border-x border-[#35312e] flex items-center justify-around px-3">
        <span className="size-1 rounded-full bg-stone-700" />
        <span className="w-3 h-[2px] rounded-full bg-stone-700" />
        <span className="size-1 rounded-full bg-stone-700" />
      </div>
    </div>
  );
}

export function AiCuratorTab({
  writableAccounts,
  onNotify,
  onBlockTrack,
}: AiCuratorTabProps) {
  const { t, isEn } = useI18n();
  const goToSettings = () => {
    window.history.pushState({}, '', '/settings');
    window.dispatchEvent(new PopStateEvent('popstate'));
  };

  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState<AiCuratorStatusDto | null>(null);
  const [history, setHistory] = useState<AiCuratedPlaylistDto[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showFineTune, setShowFineTune] = useState(false);
  const [showExportPanel, setShowExportPanel] = useState(false);
  const [activePresetKey, setActivePresetKey] = useState<PresetKey | null>(null);
  const [sparkCursor, setSparkCursor] = useState(0);
  const [openTrackMenuId, setOpenTrackMenuId] = useState<string | null>(null);

  // Dimension filters (auto-restored from localStorage)
  const initialSaved = useMemo(() => loadSavedCuratorFilters(), []);
  const [languages, setLanguages] = useState<string[]>(
    () => initialSaved?.languages ?? ['Mandopop'],
  );
  const [eras, setEras] = useState<string[]>(() => initialSaved?.eras ?? ['2000s', '2010s']);
  const [genres, setGenres] = useState<string[]>(
    () => initialSaved?.genres ?? ['Pop', 'R&B / Soul'],
  );
  const [moods, setMoods] = useState<string[]>(
    () => initialSaved?.moods ?? ['Nostalgic / Healing'],
  );
  const [versionPref, setVersionPref] = useState<AiCuratorVersionPref>(
    () => initialSaved?.versionPref ?? 'STUDIO',
  );
  const [libraryBlend, setLibraryBlend] = useState<AiCuratorLibraryBlend>(
    () => initialSaved?.libraryBlend ?? 'balanced',
  );
  const [trackCount, setTrackCount] = useState<number>(() => initialSaved?.trackCount ?? 20);
  const [excludeLibrary, setExcludeLibrary] = useState<boolean>(
    () => initialSaved?.excludeLibrary ?? true,
  );
  const [customPrompt, setCustomPrompt] = useState<string>(
    () => initialSaved?.customPrompt ?? '',
  );
  const [verifyPlatforms, setVerifyPlatforms] = useState<Platform[]>(
    () => initialSaved?.verifyPlatforms ?? [],
  );
  const [generating, setGenerating] = useState(false);

  useEffect(() => {
    if (!openTrackMenuId) return;
    const close = () => setOpenTrackMenuId(null);
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, [openTrackMenuId]);

  const availableVerifyPlatforms = useMemo<Platform[]>(() => {
    const out: Platform[] = [];
    const seen = new Set<Platform>();
    const push = (p: Platform) => {
      if (!seen.has(p)) {
        seen.add(p);
        out.push(p);
      }
    };
    const priorityOrder: Platform[] = [
      'qqmusic',
      'netease',
      'spotify',
      'apple_music',
      'youtube_music',
      'tidal',
      'qobuz',
      'deezer',
      'navidrome',
      'jellyfin',
      'plex',
    ];
    const connectedSet = new Set(writableAccounts.map((a) => a.platform));
    for (const p of priorityOrder) {
      if (connectedSet.has(p)) push(p);
    }
    push('qqmusic');
    push('deezer');
    return out;
  }, [writableAccounts]);

  useEffect(() => {
    if (verifyPlatforms.length > 0) return;
    const connectedMain = availableVerifyPlatforms.filter(
      (p) => p !== 'deezer' && writableAccounts.some((a) => a.platform === p),
    );
    if (connectedMain.length > 0) {
      setVerifyPlatforms(connectedMain.slice(0, 2));
    } else {
      setVerifyPlatforms(['qqmusic']);
    }
  }, [availableVerifyPlatforms, writableAccounts, verifyPlatforms.length]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const payload: AiCuratorFiltersDto = {
        languages,
        eras,
        genres,
        moods,
        versionPref,
        libraryBlend,
        excludeLibrary,
        trackCount,
        verifyPlatforms,
        ...(customPrompt.trim() ? { customPrompt: customPrompt.trim() } : {}),
      };
      window.localStorage.setItem(CURATOR_FILTERS_STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // ignore storage quota errors
    }
  }, [
    languages,
    eras,
    genres,
    moods,
    versionPref,
    libraryBlend,
    excludeLibrary,
    trackCount,
    verifyPlatforms,
    customPrompt,
  ]);

  // Full playlist multi-platform export
  const [exportAccountIds, setExportAccountIds] = useState<string[]>([]);
  const [exportName, setExportName] = useState('');
  const [exporting, setExporting] = useState(false);
  const [showDroppedDetails, setShowDroppedDetails] = useState(false);

  // Single-track save modal
  const [saveTrack, setSaveTrack] = useState<AiCuratedTrackDto | null>(null);
  const [saveAccountId, setSaveAccountId] = useState('');
  const [savePlaylists, setSavePlaylists] = useState<PlaylistSummary[]>([]);
  const [savePlaylistId, setSavePlaylistId] = useState('');
  const [loadingSavePlaylists, setLoadingSavePlaylists] = useState(false);
  const [savingSingle, setSavingSingle] = useState(false);

  // Preview audio
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playingTrackId, setPlayingTrackId] = useState<string | null>(null);

  useEffect(() => {
    if (writableAccounts.length > 0) {
      setExportAccountIds((prev) => {
        const valid = prev.filter((id) => writableAccounts.some((a) => a.id === id));
        return valid.length > 0 ? valid : [writableAccounts[0]!.id];
      });
      if (!saveAccountId) setSaveAccountId(writableAccounts[0]!.id);
    }
  }, [writableAccounts, saveAccountId]);

  const stopPreview = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.src = '';
    }
    setPlayingTrackId(null);
  }, []);

  useEffect(() => () => stopPreview(), [stopPreview]);

  const togglePreview = useCallback(
    (tr: AiCuratedTrackDto) => {
      if (!tr.previewUrl) return;
      if (playingTrackId === tr.id) {
        stopPreview();
        return;
      }
      if (!audioRef.current) {
        audioRef.current = new Audio();
        audioRef.current.onended = () => setPlayingTrackId(null);
      }
      audioRef.current.src = tr.previewUrl;
      void audioRef.current.play().catch(() => setPlayingTrackId(null));
      setPlayingTrackId(tr.id);
    },
    [playingTrackId, stopPreview],
  );

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [st, hist] = await Promise.all([
        api.getAiCuratorStatus(),
        api.getAiCuratorHistory(30),
      ]);
      setStatus(st);
      setHistory(hist.playlists);
      setSelectedId((prev) => prev ?? hist.playlists[0]?.id ?? null);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const hasGenerating = useMemo(
    () => history.some((p) => p.status === 'GENERATING'),
    [history],
  );
  const prevStatusMapRef = useRef<Map<string, string>>(new Map());

  useEffect(() => {
    const nextMap = new Map<string, string>();
    for (const pl of history) {
      const st = pl.status ?? 'READY';
      const prevSt = prevStatusMapRef.current.get(pl.id);
      if (prevSt === 'GENERATING' && st === 'READY') {
        onNotify(
          t('aiCurator.generatedSuccess', {
            title: pl.title,
            count: pl.verifiedCount,
          }),
        );
      } else if (prevSt === 'GENERATING' && st === 'FAILED') {
        onNotify(pl.errorMessage || t('aiCurator.failedCardTitle'), true);
      }
      nextMap.set(pl.id, st);
    }
    prevStatusMapRef.current = nextMap;
  }, [history, onNotify, t]);

  useEffect(() => {
    if (!hasGenerating) return;
    let cancelled = false;
    let timerId: number | null = null;
    const schedule = () => {
      if (cancelled) return;
      timerId = window.setTimeout(async () => {
        if (cancelled) return;
        try {
          if (!document.hidden) {
            const hist = await api.getAiCuratorHistory(30);
            if (!cancelled) {
              setHistory(hist.playlists);
            }
          }
        } catch {
          // keep polling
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
  }, [hasGenerating]);

  const selectedPlaylist = useMemo(
    () => history.find((p) => p.id === selectedId) ?? history[0] ?? null,
    [history, selectedId],
  );
  const firstPreviewableCuratedTrack = useMemo(
    () => selectedPlaylist?.tracks.find((tr) => Boolean(tr.previewUrl)) ?? null,
    [selectedPlaylist],
  );

  useEffect(() => {
    if (selectedPlaylist) {
      setExportName(selectedPlaylist.title);
      setShowDroppedDetails(false);
      setShowExportPanel(false);
    }
  }, [selectedPlaylist?.id, selectedPlaylist?.title]);

  useEffect(() => {
    if (!saveTrack || !saveAccountId) return;
    let cancelled = false;
    setLoadingSavePlaylists(true);
    api
      .getPlaylists(saveAccountId)
      .then((list) => {
        if (cancelled) return;
        setSavePlaylists(list);
        setSavePlaylistId(list[0]?.id ?? '');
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

  const toggleChip = (list: string[], setter: (v: string[]) => void, value: string) => {
    setActivePresetKey(null);
    setter(list.includes(value) ? list.filter((x) => x !== value) : [...list, value]);
  };

  const applyPresetCard = (preset: InspirationPreset) => {
    setActivePresetKey(preset.key);
    setLanguages(preset.languages);
    setEras(preset.eras);
    setGenres(preset.genres);
    setMoods(preset.moods);
    setVersionPref(preset.versionPref);
    setLibraryBlend(preset.libraryBlend);
    setCustomPrompt(t(preset.promptKey));
  };

  const handleSparkRandomIdea = () => {
    const nextIdx = (sparkCursor + 1 + Math.floor(Math.random() * 2)) % SPARK_IDEAS.length;
    setSparkCursor(nextIdx);
    const idea = SPARK_IDEAS[nextIdx]!;
    setActivePresetKey(null);
    setLanguages(idea.languages);
    setEras(idea.eras);
    setGenres(idea.genres);
    setMoods(idea.moods);
    setVersionPref(idea.versionPref);
    setCustomPrompt(t(idea.promptKey));
  };

  const applySavedFiltersToStudio = (filters: AiCuratorFiltersDto, notify = false) => {
    const rawLangs = filters.languages ?? [];
    const hadLegacyInstrumental = rawLangs.includes('Instrumental');
    const nextLangs = rawLangs.filter((x) => x !== 'Instrumental');
    const nextGenres = [...(filters.genres ?? [])];
    if (hadLegacyInstrumental && !nextGenres.includes('Instrumental')) {
      nextGenres.push('Instrumental');
    }
    setActivePresetKey(null);
    setLanguages(nextLangs);
    setEras(filters.eras ?? []);
    setGenres(nextGenres);
    setMoods(filters.moods ?? []);
    setVersionPref(filters.versionPref ?? 'STUDIO');
    setLibraryBlend(filters.libraryBlend ?? 'balanced');
    setExcludeLibrary(filters.excludeLibrary !== false);
    setTrackCount(filters.trackCount ?? 20);
    setCustomPrompt(filters.customPrompt ?? '');
    if (filters.verifyPlatforms && filters.verifyPlatforms.length > 0) {
      setVerifyPlatforms(filters.verifyPlatforms);
    }
    if (notify) {
      setShowFineTune(true);
      onNotify(t('aiCurator.filtersLoadedToast'));
    }
  };

  const toggleVerifyPlatform = (plat: Platform) => {
    setVerifyPlatforms((prev) => {
      if (prev.includes(plat)) {
        return prev.length > 1 ? prev.filter((p) => p !== plat) : prev;
      }
      return [...prev, plat];
    });
  };

  const startGeneration = async (
    overrideFilters?: AiCuratorFiltersDto,
    excludeCuratedId?: string,
  ) => {
    setGenerating(true);
    try {
      const f = overrideFilters ?? {
        languages,
        eras,
        genres,
        moods,
        versionPref,
        libraryBlend,
        excludeLibrary,
        trackCount,
        verifyPlatforms,
        customPrompt: customPrompt.trim() || undefined,
      };
      const pending = await api.startAiCuratedPlaylist({
        ...f,
        verifyPlatforms:
          f.verifyPlatforms && f.verifyPlatforms.length > 0 ? f.verifyPlatforms : verifyPlatforms,
        ...(excludeCuratedId ? { excludeCuratedId } : {}),
      });
      setHistory((prev) => [pending, ...prev.filter((p) => p.id !== pending.id)]);
      setSelectedId(pending.id);
      setShowFineTune(false);
      onNotify(t('aiCurator.startedBackground'));
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setGenerating(false);
    }
  };

  const handleGenerate = async () => {
    await startGeneration();
  };

  const handleAnotherBatch = async (playlist: AiCuratedPlaylistDto) => {
    applySavedFiltersToStudio(playlist.filters, false);
    await startGeneration(
      playlist.filters,
      playlist.status === 'FAILED' ? undefined : playlist.id,
    );
  };

  const toggleExportAccount = (accountId: string) => {
    setExportAccountIds((prev) =>
      prev.includes(accountId) ? prev.filter((id) => id !== accountId) : [...prev, accountId],
    );
  };

  const handleExport = async () => {
    if (!selectedPlaylist || exportAccountIds.length === 0) return;
    setExporting(true);
    try {
      const res = await api.exportAiCuratedPlaylist(selectedPlaylist.id, {
        accountIds: exportAccountIds,
        playlistName: exportName.trim() || selectedPlaylist.title,
      });
      setHistory((prev) =>
        prev.map((p) => (p.id === res.playlist.id ? res.playlist : p)),
      );
      if (res.failed.length > 0) {
        const detail = res.failed.map((f) => `${f.accountName}: ${f.error}`).join(' / ');
        onNotify(
          t('aiCurator.exportedBatchPartial', {
            ok: res.records.length,
            fail: res.failed.length,
            detail,
          }),
          true,
        );
      } else if (res.records.length === 1) {
        const rec = res.records[0]!;
        onNotify(
          t('aiCurator.exportedSuccess', {
            name: rec.playlistName,
            added: rec.addedCount,
          }),
        );
      } else {
        const summary = res.records
          .map((r) => `${r.accountName || r.platform} (${r.addedCount})`)
          .join(', ');
        onNotify(
          t('aiCurator.exportedBatchSuccess', {
            count: res.records.length,
            summary,
          }),
        );
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setExporting(false);
    }
  };

  const handleDeletePlaylist = async (id: string) => {
    if (!window.confirm(t('aiCurator.deleteConfirm'))) return;
    try {
      await api.deleteAiCuratedPlaylist(id);
      setHistory((prev) => {
        const next = prev.filter((p) => p.id !== id);
        if (selectedId === id) {
          setSelectedId(next[0]?.id ?? null);
        }
        return next;
      });
      onNotify(t('aiCurator.deletedSuccess'));
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    }
  };

  const handleSaveSingleTrack = async () => {
    if (!selectedPlaylist || !saveTrack || !saveAccountId || !savePlaylistId) return;
    const pl = savePlaylists.find((p) => p.id === savePlaylistId);
    setSavingSingle(true);
    try {
      const res = await api.saveAiCuratedTrack(selectedPlaylist.id, saveTrack.id, {
        accountId: saveAccountId,
        playlistId: savePlaylistId,
        playlistName: pl?.name,
      });
      onNotify(t('aiCurator.saveSingleSuccess', { name: res.playlistName }));
      setSaveTrack(null);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setSavingSingle(false);
    }
  };

  const renderChipGroup = (
    label: string,
    options: ChipOption[],
    selected: string[],
    setter: (v: string[]) => void,
  ) => (
    <div className="space-y-1.5">
      <div className="text-xs font-medium text-stone-600 dark:text-zinc-400">{label}</div>
      <div className="flex items-center gap-1.5 flex-wrap">
        {options.map((opt) => {
          const active = selected.includes(opt.value);
          return (
            <button
              key={opt.value}
              type="button"
              onClick={() => toggleChip(selected, setter, opt.value)}
              className={cn(
                'px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors cursor-pointer',
                active
                  ? 'bg-stone-900 text-white border-stone-900 dark:bg-zinc-100 dark:text-zinc-900 dark:border-zinc-100 shadow-2xs'
                  : 'bg-white dark:bg-zinc-900 text-stone-700 dark:text-zinc-300 border-stone-200 dark:border-zinc-800 hover:border-stone-400 dark:hover:border-zinc-600',
              )}
            >
              {t(opt.labelKey)}
            </button>
          );
        })}
      </div>
    </div>
  );

  const renderUsedFilters = (f: AiCuratorFiltersDto) => {
    const rawTags = [
      ...(f.languages ?? []),
      ...(f.eras ?? []),
      ...(f.genres ?? []),
      ...(f.moods ?? []),
    ];
    if (rawTags.length === 0 && !f.customPrompt && !(f.verifyPlatforms?.length)) {
      return null;
    }
    return (
      <div className="flex items-center gap-1.5 flex-wrap text-[11px]">
        <span className="font-medium text-stone-500 dark:text-zinc-400">
          {t('aiCurator.usedFiltersLabel')}:
        </span>
        {rawTags.map((tag) => {
          const key = ALL_CHIP_LABEL_MAP.get(tag);
          return (
            <span
              key={tag}
              className="px-2 py-0.5 rounded-md bg-white dark:bg-zinc-900 border border-[#e5dfd4] dark:border-zinc-800 text-stone-600 dark:text-zinc-300"
            >
              {key ? t(key) : tag}
            </span>
          );
        })}
        {f.verifyPlatforms?.map((plat) => (
          <PlatformBadge key={plat} platform={plat} />
        ))}
        {f.customPrompt && (
          <span className="px-2 py-0.5 rounded-md bg-stone-100 dark:bg-zinc-800 border border-stone-200/80 dark:border-zinc-700 text-stone-700 dark:text-zinc-200">
            "{f.customPrompt}"
          </span>
        )}
      </div>
    );
  };

  if (loading) {
    return (
      <Card>
        <CardBody className="py-12 flex items-center justify-center gap-2 text-sm text-stone-500">
          <Loader2 className="size-4 animate-spin" />
          {t('common.loading')}
        </CardBody>
      </Card>
    );
  }

  const activeTags: Array<{
    key: string;
    label: string;
    onRemove: () => void;
  }> = [
    ...languages.map((v) => ({
      key: `lang:${v}`,
      label: t(ALL_CHIP_LABEL_MAP.get(v) ?? 'aiCurator.langMandarin'),
      onRemove: () => toggleChip(languages, setLanguages, v),
    })),
    ...eras.map((v) => ({
      key: `era:${v}`,
      label: t(ALL_CHIP_LABEL_MAP.get(v) ?? 'aiCurator.era2000s'),
      onRemove: () => toggleChip(eras, setEras, v),
    })),
    ...genres.map((v) => ({
      key: `genre:${v}`,
      label: t(ALL_CHIP_LABEL_MAP.get(v) ?? 'aiCurator.genrePop'),
      onRemove: () => toggleChip(genres, setGenres, v),
    })),
    ...moods.map((v) => ({
      key: `mood:${v}`,
      label: t(ALL_CHIP_LABEL_MAP.get(v) ?? 'aiCurator.moodLateNight'),
      onRemove: () => toggleChip(moods, setMoods, v),
    })),
  ];

  const cassetteSpinning = Boolean(
    selectedPlaylist &&
      (selectedPlaylist.status === 'GENERATING' ||
        selectedPlaylist.tracks.some((tr) => tr.id === playingTrackId)),
  );

  return (
    <div className="space-y-5">
      {/* Cloud LLM Gate (only shown when cloud LLM is not enabled) */}
      {status && !status.cloudReady && (
        <AlertBanner
          tone="warning"
          title={t('aiCurator.cloudRequiredTitle')}
          description={t('aiCurator.cloudRequiredDesc')}
          action={
            <Button variant="primary" size="sm" onClick={goToSettings}>
              <Settings className="size-3.5" />
              {t('aiCurator.goToSettings')}
            </Button>
          }
        />
      )}

      {/* Crisp Gallery Mixtape Inspiration Deck (Zero muddy beige, zero tag soup) */}
      <section className="rounded-2xl bg-white dark:bg-zinc-900 border border-stone-200/90 dark:border-zinc-800 shadow-[0_2px_14px_rgba(0,0,0,0.03)] p-4 sm:p-5 space-y-4">
        {/* Compact Studio Header + Single-Line Command Input */}
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2 text-[11px] text-stone-500 dark:text-zinc-400 flex-wrap">
              <span className="font-mono font-semibold tracking-wider text-stone-800 dark:text-zinc-200 uppercase">
                {t('aiCurator.atelierEyebrow')}
              </span>
              {status?.cloudReady && status.cloudModel && (
                <>
                  <span className="text-stone-300 dark:text-zinc-700">/</span>
                  <span className="font-mono">{status.cloudModel}</span>
                </>
              )}
              {status && (
                <>
                  <span className="text-stone-300 dark:text-zinc-700">/</span>
                  <span>
                    {t('aiCurator.dnaSummary', {
                      count: status.totalLibraryTracks,
                      lang: status.languageSummary,
                    })}
                  </span>
                </>
              )}
            </div>

            <div className="flex items-center gap-1.5">
              {verifyPlatforms.map((plat) => (
                <span
                  key={plat}
                  title={getPlatformLabel(plat, isEn)}
                  className="size-6 rounded-md bg-stone-50 dark:bg-zinc-800/80 border border-stone-200/80 dark:border-zinc-700/80 grid place-items-center"
                >
                  <PlatformLogo platform={plat} className="size-3.5" />
                </span>
              ))}
            </div>
          </div>

          {/* Sleek Single-Row Studio Prompt & REC Bar */}
          <div className="flex flex-col md:flex-row md:items-center gap-2">
            <div className="relative flex-1 min-w-0 flex items-center rounded-xl bg-stone-50/90 dark:bg-zinc-950/70 border border-stone-200/90 dark:border-zinc-800 focus-within:border-stone-400 dark:focus-within:border-zinc-600 focus-within:bg-white dark:focus-within:bg-zinc-950 transition-colors">
              <input
                type="text"
                value={customPrompt}
                onChange={(e) => setCustomPrompt(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !generating && status?.cloudReady) {
                    e.preventDefault();
                    void handleGenerate();
                  }
                }}
                placeholder={t('aiCurator.customPromptPlaceholder')}
                className="w-full h-10 pl-3.5 pr-24 bg-transparent text-[13px] text-stone-900 dark:text-zinc-100 placeholder:text-stone-400 dark:placeholder:text-zinc-500 focus:outline-none"
              />
              <button
                type="button"
                onClick={handleSparkRandomIdea}
                className="absolute right-1.5 h-7 px-2.5 rounded-lg bg-white dark:bg-zinc-900 hover:bg-stone-100 dark:hover:bg-zinc-800 border border-stone-200/90 dark:border-zinc-700 text-stone-700 dark:text-zinc-300 text-[11px] font-medium inline-flex items-center gap-1 transition-colors cursor-pointer"
              >
                <Shuffle className="size-3 text-[#d4553b]" />
                <span>{t('aiCurator.shuffleInspirationBtn')}</span>
              </button>
            </div>

            <div className="flex items-center gap-2 shrink-0 flex-wrap">
              <button
                type="button"
                onClick={() => setShowFineTune((v) => !v)}
                aria-expanded={showFineTune}
                className={cn(
                  'h-10 inline-flex items-center gap-1.5 px-3 rounded-xl border text-xs font-medium transition-colors cursor-pointer focus:outline-none',
                  showFineTune
                    ? 'bg-stone-200/80 dark:bg-zinc-800 border-stone-400/70 dark:border-zinc-600 text-stone-900 dark:text-zinc-100'
                    : 'bg-white dark:bg-zinc-900 border-stone-200 dark:border-zinc-700 text-stone-700 dark:text-zinc-300 hover:border-stone-400',
                )}
              >
                <SlidersHorizontal className="size-3.5 text-stone-500 dark:text-zinc-400" />
                <span>{t('aiCurator.tuneFiltersBtn')}</span>
                {activeTags.length > 0 && (
                  <span className="px-1.5 py-0.5 rounded bg-stone-100 dark:bg-zinc-800 text-[10px] font-mono text-stone-600 dark:text-zinc-300 leading-none">
                    {activeTags.length}
                  </span>
                )}
                <ChevronDown
                  className={cn(
                    'size-3.5 text-stone-400 transition-transform duration-200',
                    showFineTune && 'rotate-180',
                  )}
                />
              </button>

              <button
                type="button"
                disabled={generating || !status?.cloudReady}
                onClick={() => void handleGenerate()}
                className="h-10 inline-flex items-center gap-2 px-4 rounded-xl bg-stone-900 hover:bg-stone-800 dark:bg-zinc-100 dark:hover:bg-white text-white dark:text-zinc-950 text-xs font-semibold shadow-xs active:scale-[0.985] disabled:opacity-45 disabled:cursor-not-allowed transition-all cursor-pointer"
              >
                {generating ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  <span className="size-2 rounded-full bg-[#e0523c] shrink-0" aria-hidden="true" />
                )}
                <span>{generating ? t('aiCurator.generating') : t('aiCurator.generateMixtapeBtn')}</span>
              </button>
            </div>
          </div>
        </div>

        {/* 6 Atmospheric Editorial Mood Swatch Cards (Clean 2-line max, rich moody tones) */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
          {INSPIRATION_PRESETS.map((preset) => {
            const active = activePresetKey === preset.key;
            return (
              <button
                key={preset.key}
                type="button"
                onClick={() => applyPresetCard(preset)}
                style={{ background: preset.surfaceGradient }}
                className={cn(
                  'group relative rounded-xl px-3 py-2.5 text-left text-white overflow-hidden transition-all duration-150 cursor-pointer focus:outline-none',
                  'shadow-[inset_0_1px_0_rgba(255,255,255,0.14)]',
                  active
                    ? 'ring-2 ring-stone-900 dark:ring-zinc-100 ring-offset-2 ring-offset-white dark:ring-offset-zinc-900 -translate-y-0.5'
                    : 'hover:-translate-y-0.5 hover:brightness-110',
                )}
              >
                {/* Subtle cassette-foil sheen */}
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 bg-gradient-to-tr from-black/25 via-transparent to-white/10"
                />
                <div className="relative z-10 space-y-1">
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[9.5px] font-mono tracking-wider text-white/60">
                      SIDE {preset.code}
                    </span>
                    <span
                      className="size-1.5 rounded-full"
                      style={{ backgroundColor: preset.accentDot }}
                    />
                  </div>
                  <div className="text-[12.5px] font-semibold text-white truncate leading-snug">
                    {t(preset.titleKey)}
                  </div>
                  <div className="text-[10.5px] text-white/75 truncate leading-none">
                    {t(preset.descKey)}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Collapsible Full Dimension Fine-Tuning Drawer (All tags & controls cleanly housed here) */}
      {showFineTune && (
        <Card className="animate-ts-panel">
          <CardBody className="space-y-4 py-4">
            {/* Active Tag Summary + Clear + Track Count */}
            <div className="flex items-center justify-between gap-3 flex-wrap pb-3 border-b border-stone-100 dark:border-zinc-800">
              <div className="flex items-center gap-1.5 flex-wrap min-w-0 flex-1">
                {activeTags.length > 0 ? (
                  <>
                    {activeTags.map((tag) => (
                      <span
                        key={tag.key}
                        className="inline-flex items-center gap-1 pl-2 pr-1.5 py-0.5 rounded-md bg-stone-100 dark:bg-zinc-800 text-[11px] font-medium text-stone-700 dark:text-zinc-300"
                      >
                        <span>{tag.label}</span>
                        <button
                          type="button"
                          onClick={tag.onRemove}
                          aria-label={t('common.delete')}
                          className="text-stone-400 hover:text-stone-900 dark:hover:text-zinc-100 cursor-pointer"
                        >
                          <X className="size-2.5" />
                        </button>
                      </span>
                    ))}
                    <button
                      type="button"
                      onClick={() => {
                        setActivePresetKey(null);
                        setLanguages([]);
                        setEras([]);
                        setGenres([]);
                        setMoods([]);
                        setCustomPrompt('');
                      }}
                      className="text-[11px] text-stone-400 hover:text-stone-700 dark:hover:text-zinc-200 px-1.5 py-0.5 cursor-pointer"
                    >
                      {t('aiCurator.clearAll')}
                    </button>
                  </>
                ) : (
                  <span className="text-xs text-stone-400 dark:text-zinc-500">
                    {t('aiCurator.selectedCount', { count: 0 })}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <span className="text-xs text-stone-500 dark:text-zinc-400">
                  {t('aiCurator.trackCountLabel')}
                </span>
                <div className="inline-flex items-center gap-0.5 p-0.5 rounded-lg bg-stone-100 dark:bg-zinc-900 border border-stone-200 dark:border-zinc-800">
                  {[12, 15, 20, 30].map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => setTrackCount(n)}
                      className={cn(
                        'px-2 py-0.5 rounded-md text-[11px] font-mono transition-colors cursor-pointer',
                        trackCount === n
                          ? 'bg-white dark:bg-zinc-800 text-stone-900 dark:text-zinc-100 font-semibold shadow-2xs'
                          : 'text-stone-500 dark:text-zinc-400 hover:text-stone-800 dark:hover:text-zinc-200',
                      )}
                    >
                      {n}
                    </button>
                  ))}
                </div>
              </div>
            </div>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {renderChipGroup(t('aiCurator.dimLanguages'), LANGUAGE_CHIPS, languages, setLanguages)}
              {renderChipGroup(t('aiCurator.dimEras'), ERA_CHIPS, eras, setEras)}
            </div>

            {renderChipGroup(t('aiCurator.dimGenres'), GENRE_CHIPS, genres, setGenres)}
            {renderChipGroup(t('aiCurator.dimMoods'), MOOD_CHIPS, moods, setMoods)}

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-3 border-t border-stone-200/70 dark:border-zinc-800">
              <div className="space-y-1.5">
                <div className="text-xs font-medium text-stone-600 dark:text-zinc-400">
                  {t('aiCurator.dimVersion')}
                </div>
                <div className="flex items-center gap-1.5 flex-wrap">
                  {VERSION_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setVersionPref(opt.value)}
                      className={cn(
                        'px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors cursor-pointer',
                        versionPref === opt.value
                          ? 'bg-stone-900 dark:bg-zinc-100 text-white dark:text-zinc-900 border-stone-900 dark:border-zinc-100'
                          : 'bg-white dark:bg-zinc-900 text-stone-700 dark:text-zinc-300 border-stone-200 dark:border-zinc-800 hover:border-stone-400',
                      )}
                    >
                      {t(opt.labelKey)}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="text-xs font-medium text-stone-600 dark:text-zinc-400">
                  {t('aiCurator.dimBlend')}
                </div>
                <div className="flex items-center gap-1.5 flex-wrap">
                  {BLEND_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setLibraryBlend(opt.value)}
                      className={cn(
                        'px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors cursor-pointer',
                        libraryBlend === opt.value
                          ? 'bg-stone-900 dark:bg-zinc-100 text-white dark:text-zinc-900 border-stone-900 dark:border-zinc-100'
                          : 'bg-white dark:bg-zinc-900 text-stone-700 dark:text-zinc-300 border-stone-200 dark:border-zinc-800 hover:border-stone-400',
                      )}
                    >
                      {t(opt.labelKey)}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="pt-3 border-t border-stone-200/70 dark:border-zinc-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-1.5">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-xs font-medium text-stone-600 dark:text-zinc-400">
                    {t('aiCurator.dimVerifyPlatforms')}
                  </span>
                  <span className="text-[11px] text-stone-400 dark:text-zinc-500">
                    {t('aiCurator.verifyPlatformsHint')}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 flex-wrap">
                  {availableVerifyPlatforms.map((plat) => {
                    const checked = verifyPlatforms.includes(plat);
                    return (
                      <button
                        key={plat}
                        type="button"
                        onClick={() => toggleVerifyPlatform(plat)}
                        className={cn(
                          'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors cursor-pointer',
                          checked
                            ? 'bg-stone-900 text-white border-stone-900 dark:bg-zinc-100 dark:text-zinc-900 dark:border-zinc-100 shadow-2xs'
                            : 'bg-white dark:bg-zinc-900 text-stone-700 dark:text-zinc-300 border-stone-200 dark:border-zinc-800 hover:border-stone-400 dark:hover:border-zinc-600',
                        )}
                      >
                        <PlatformLogo platform={plat} className="size-3.5" />
                        <span>{getPlatformLabel(plat, isEn)}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex items-center gap-2 text-xs text-stone-600 dark:text-zinc-300 shrink-0">
                <VinylCheckButton
                  variant="inline"
                  checked={excludeLibrary}
                  onClick={() => setExcludeLibrary((v) => !v)}
                  ariaLabel={t('aiCurator.excludeLibrary')}
                />
                <button
                  type="button"
                  onClick={() => setExcludeLibrary((v) => !v)}
                  className="cursor-pointer"
                >
                  {t('aiCurator.excludeLibrary')}
                </button>
              </div>
            </div>
          </CardBody>
        </Card>
      )}

      {/* Selected Curated Mixtape Case & Liner Tracklist */}
      {!selectedPlaylist ? (
        <section className="rounded-2xl bg-white dark:bg-zinc-900 border border-stone-200/90 dark:border-zinc-800 px-6 py-11 flex flex-col sm:flex-row items-center justify-center gap-6 shadow-[0_2px_12px_rgba(0,0,0,0.03)]">
          <MixtapeCassette
            title={t('aiCurator.pendingTitle')}
            sideMeta="SIDE A · READY"
            spinning={false}
          />
          <div className="max-w-sm text-center sm:text-left space-y-1.5">
            <h3 className="text-[15px] font-semibold text-stone-900 dark:text-zinc-100">
              {t('aiCurator.emptyTitle')}
            </h3>
            <p className="text-xs text-stone-500 dark:text-zinc-400 leading-relaxed">
              {t('aiCurator.emptyDesc')}
            </p>
          </div>
        </section>
      ) : (
        <section className="rounded-2xl bg-white dark:bg-zinc-900 border border-stone-200/90 dark:border-zinc-800 overflow-hidden shadow-[0_2px_12px_rgba(0,0,0,0.03)]">
          {/* Integrated History Tab Strip (only when multiple tapes exist) */}
          {history.length > 1 && (
            <div className="px-5 py-2.5 bg-stone-50/75 dark:bg-zinc-950/45 border-b border-stone-100 dark:border-zinc-800 flex items-center gap-1.5 overflow-x-auto">
              <span className="text-[11px] font-medium text-stone-400 dark:text-zinc-500 shrink-0 mr-1.5">
                {t('aiCurator.historyTitle')}
              </span>
              {history.map((pl) => {
                const active = selectedPlaylist?.id === pl.id;
                const isGen = pl.status === 'GENERATING';
                const isFail = pl.status === 'FAILED';
                return (
                  <button
                    key={pl.id}
                    type="button"
                    onClick={() => setSelectedId(pl.id)}
                    className={cn(
                      'inline-flex items-center gap-1.5 h-7 px-2.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors cursor-pointer shrink-0',
                      active
                        ? 'bg-white dark:bg-zinc-800 text-stone-900 dark:text-zinc-100 font-semibold shadow-2xs ring-1 ring-stone-200/90 dark:ring-zinc-700'
                        : isFail
                          ? 'bg-rose-50/70 dark:bg-rose-950/25 text-rose-600 dark:text-rose-300 ring-1 ring-rose-200/80 dark:ring-rose-900/50 hover:bg-rose-100/70'
                          : 'text-stone-500 dark:text-zinc-400 hover:text-stone-900 dark:hover:text-zinc-100 hover:bg-stone-200/45 dark:hover:bg-zinc-800/60',
                    )}
                  >
                    {isGen && <Loader2 className="size-3 animate-spin shrink-0" />}
                    <span className="max-w-[180px] truncate">
                      {pl.title || t('aiCurator.pendingTitle')}
                    </span>
                    {!isGen && (
                      <span className="text-[10.5px] font-mono text-stone-400 dark:text-zinc-500">
                        · {isFail ? t('aiCurator.statusFailed') : pl.verifiedCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}

          {/* Cassette Showcase Header */}
          <div className="p-5 border-b border-stone-100 dark:border-zinc-800 flex flex-col lg:flex-row lg:items-center justify-between gap-5">
            <div className="flex flex-col sm:flex-row sm:items-center gap-5 min-w-0 flex-1">
              <MixtapeCassette
                title={selectedPlaylist.title || t('aiCurator.pendingTitle')}
                sideMeta={
                  selectedPlaylist.status === 'GENERATING'
                    ? 'RECORDING...'
                    : `SIDE A · ${selectedPlaylist.verifiedCount} TRACKS`
                }
                spinning={cassetteSpinning}
                onToggle={
                  firstPreviewableCuratedTrack
                    ? () => togglePreview(firstPreviewableCuratedTrack)
                    : undefined
                }
              />

              <div className="min-w-0 flex-1 space-y-2">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="px-2 py-0.5 rounded bg-stone-100 dark:bg-zinc-800 text-[10px] font-mono font-semibold text-stone-600 dark:text-zinc-300">
                    {selectedPlaylist.modelName}
                  </span>
                  {selectedPlaylist.status === 'FAILED' ? (
                    <Pill tone="error">{t('aiCurator.statusFailed')}</Pill>
                  ) : selectedPlaylist.status !== 'GENERATING' ? (
                    <span className="text-[11px] font-mono text-stone-500 dark:text-zinc-400">
                      {t('aiCurator.verifiedBadge', { count: selectedPlaylist.verifiedCount })}
                    </span>
                  ) : null}
                  {selectedPlaylist.droppedUnverifiedCount > 0 && (
                    <button
                      type="button"
                      onClick={() => setShowDroppedDetails((v) => !v)}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium bg-stone-100 dark:bg-zinc-800 text-stone-600 dark:text-zinc-300 hover:bg-stone-200 dark:hover:bg-zinc-700 transition-colors cursor-pointer"
                    >
                      <span>
                        {t('aiCurator.droppedBadge', {
                          count: selectedPlaylist.droppedUnverifiedCount,
                        })}
                      </span>
                      {showDroppedDetails ? (
                        <ChevronUp className="size-3" />
                      ) : (
                        <ChevronDown className="size-3" />
                      )}
                    </button>
                  )}
                </div>

                <h3 className="text-lg font-bold text-stone-900 dark:text-zinc-100 leading-snug">
                  {selectedPlaylist.title || t('aiCurator.pendingTitle')}
                </h3>

                {selectedPlaylist.description && (
                  <p className="text-xs text-stone-600 dark:text-zinc-400 leading-relaxed max-w-2xl">
                    {selectedPlaylist.description}
                  </p>
                )}

                {selectedPlaylist.tasteAnalysis && (
                  <p className="text-xs text-stone-600 dark:text-zinc-300 leading-relaxed pl-3 border-l-2 border-stone-300 dark:border-zinc-700">
                    <span className="font-semibold text-stone-800 dark:text-zinc-100">
                      {t('aiCurator.tasteAnalysisLabel')}:{' '}
                    </span>
                    {selectedPlaylist.tasteAnalysis}
                  </p>
                )}
              </div>
            </div>

            {/* Mixtape Actions */}
            <div className="flex items-center gap-2 flex-wrap shrink-0 lg:self-start">
              {selectedPlaylist.status !== 'GENERATING' && (
                <>
                  {writableAccounts.length > 0 && selectedPlaylist.status !== 'FAILED' && (
                    <Button
                      variant={showExportPanel ? 'primary' : 'secondary'}
                      size="xs"
                      onClick={() => setShowExportPanel((v) => !v)}
                    >
                      <Upload className="size-3" />
                      {t('aiCurator.exportDrawerToggle')}
                    </Button>
                  )}
                  <Button
                    variant="secondary"
                    size="xs"
                    onClick={() => applySavedFiltersToStudio(selectedPlaylist.filters, true)}
                  >
                    <SlidersHorizontal className="size-3" />
                    {t('aiCurator.loadFiltersBtn')}
                  </Button>
                  <Button
                    variant="primary"
                    size="xs"
                    disabled={generating || !status?.cloudReady}
                    onClick={() => void handleAnotherBatch(selectedPlaylist)}
                  >
                    <RefreshCw className={cn('size-3', generating && 'animate-spin')} />
                    {selectedPlaylist.status === 'FAILED'
                      ? t('aiCurator.retryBtn')
                      : t('aiCurator.anotherBatchBtn')}
                  </Button>
                </>
              )}
              <Button
                variant="ghost"
                size="xs"
                onClick={() => void handleDeletePlaylist(selectedPlaylist.id)}
                className="text-stone-400 hover:text-rose-600"
              >
                <Trash2 className="size-3.5" />
              </Button>
            </div>
          </div>

          {selectedPlaylist.status === 'GENERATING' ? (
            <div>
              {(() => {
                const used = renderUsedFilters(selectedPlaylist.filters);
                if (!used) return null;
                return (
                  <div className="px-5 py-3 bg-stone-50/70 dark:bg-zinc-950/50 border-b border-stone-100 dark:border-zinc-800">
                    {used}
                  </div>
                );
              })()}
              <div className="py-12 px-5 flex items-center justify-center gap-3">
                <Loader2 className="size-4 animate-spin text-stone-700 dark:text-zinc-300" />
                <span className="text-sm font-medium text-stone-700 dark:text-zinc-200">
                  {selectedPlaylist.progressMessage || t('aiCurator.generatingCardTitle')}
                </span>
              </div>
            </div>
          ) : selectedPlaylist.status === 'FAILED' ? (
            <div className="p-5">
              <AlertBanner
                tone="error"
                title={t('aiCurator.failedCardTitle')}
                description={selectedPlaylist.errorMessage || t('aiCurator.failedCardTitle')}
              />
            </div>
          ) : (
            <>
              {/* Expandable Filtered Candidates Details Panel */}
              {showDroppedDetails && selectedPlaylist.droppedUnverifiedCount > 0 && (
                <div className="px-5 py-3.5 bg-amber-50/50 dark:bg-amber-950/15 border-b border-amber-200/70 dark:border-amber-900/40 space-y-2.5 animate-ts-panel">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-xs font-semibold text-amber-900 dark:text-amber-200">
                      {t('aiCurator.droppedPanelTitle', {
                        count:
                          selectedPlaylist.droppedCandidates?.length ||
                          selectedPlaylist.droppedUnverifiedCount,
                      })}
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowDroppedDetails(false)}
                      className="text-stone-400 hover:text-stone-600 dark:hover:text-zinc-200 cursor-pointer"
                    >
                      <X className="size-3.5" />
                    </button>
                  </div>
                  {!selectedPlaylist.droppedCandidates ||
                  selectedPlaylist.droppedCandidates.length === 0 ? (
                    <p className="text-xs text-stone-600 dark:text-zinc-400">
                      {t('aiCurator.droppedLegacyHint')}
                    </p>
                  ) : (
                    <div className="max-h-60 overflow-y-auto divide-y divide-amber-200/40 dark:divide-amber-900/30 rounded-lg border border-amber-200/60 dark:border-amber-900/40 bg-white/80 dark:bg-zinc-900/80">
                      {selectedPlaylist.droppedCandidates.map((item, idx) => {
                        const reasonTone: Record<
                          AiCuratedDroppedReason,
                          'error' | 'warning' | 'info' | 'neutral'
                        > = {
                          COPYRIGHT_UNAVAILABLE: 'error',
                          NOT_FOUND: 'warning',
                          VERSION_MISMATCH: 'warning',
                          IN_LIBRARY: 'info',
                          BLOCKED: 'neutral',
                          DUPLICATE_OR_CAP: 'neutral',
                        };
                        const reasonLabelKey: Record<AiCuratedDroppedReason, TranslationKey> = {
                          COPYRIGHT_UNAVAILABLE: 'aiCurator.dropReasonCopyright',
                          NOT_FOUND: 'aiCurator.dropReasonNotFound',
                          VERSION_MISMATCH: 'aiCurator.dropReasonVersion',
                          IN_LIBRARY: 'aiCurator.dropReasonInLibrary',
                          BLOCKED: 'aiCurator.dropReasonBlocked',
                          DUPLICATE_OR_CAP: 'aiCurator.dropReasonRecentDup',
                        };
                        return (
                          <div
                            key={`${item.title}:${item.artist}:${idx}`}
                            className="px-3 py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 text-xs"
                          >
                            <div className="min-w-0 flex items-center gap-2 flex-wrap">
                              <span className="font-medium text-stone-800 dark:text-zinc-200">
                                {item.title}
                              </span>
                              <span className="text-stone-500 dark:text-zinc-400">{item.artist}</span>
                              <Pill tone={reasonTone[item.reason] ?? 'neutral'}>
                                {t(reasonLabelKey[item.reason] ?? 'aiCurator.dropReasonNotFound')}
                              </Pill>
                            </div>
                            <span className="text-[11px] text-stone-500 dark:text-zinc-400 sm:text-right">
                              {item.detail}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* Collapsible Export Drawer + Exported Badges */}
              {(showExportPanel || selectedPlaylist.exportedTargets.length > 0) && (
                <div className="px-5 py-3.5 bg-stone-50/75 dark:bg-zinc-950/50 border-b border-stone-100 dark:border-zinc-800 space-y-3 animate-ts-panel">
                  {showExportPanel && writableAccounts.length > 0 && (
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div className="text-xs font-medium text-stone-700 dark:text-zinc-300">
                          {t('aiCurator.exportBarTitle')}
                        </div>
                        {writableAccounts.length > 1 && (
                          <button
                            type="button"
                            onClick={() => {
                              if (exportAccountIds.length === writableAccounts.length) {
                                setExportAccountIds([writableAccounts[0]!.id]);
                              } else {
                                setExportAccountIds(writableAccounts.map((a) => a.id));
                              }
                            }}
                            className="text-xs font-medium text-stone-700 dark:text-zinc-300 hover:underline cursor-pointer"
                          >
                            {exportAccountIds.length === writableAccounts.length
                              ? t('aiCurator.exportUnselectAll')
                              : t('aiCurator.exportSelectAll')}
                          </button>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5 flex-wrap">
                        {writableAccounts.map((acc) => {
                          const checked = exportAccountIds.includes(acc.id);
                          const platLabel = getPlatformLabel(acc.platform, isEn);
                          const showDisplayName =
                            acc.displayName.trim().toLowerCase() !== platLabel.trim().toLowerCase();
                          return (
                            <button
                              key={acc.id}
                              type="button"
                              onClick={() => toggleExportAccount(acc.id)}
                              className={cn(
                                'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors cursor-pointer',
                                checked
                                  ? 'bg-stone-900 text-white border-stone-900 dark:bg-zinc-100 dark:text-zinc-900 dark:border-zinc-100 shadow-2xs'
                                  : 'bg-white dark:bg-zinc-900 text-stone-700 dark:text-zinc-300 border-stone-200 dark:border-zinc-800 hover:border-stone-400',
                              )}
                            >
                              <PlatformLogo platform={acc.platform} className="size-3.5" />
                              <span>{platLabel}</span>
                              {showDisplayName && (
                                <span className="text-[11px] opacity-65">{acc.displayName}</span>
                              )}
                            </button>
                          );
                        })}
                      </div>

                      <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap">
                        <Input
                          value={exportName}
                          onChange={(e) => setExportName(e.target.value)}
                          placeholder={t('aiCurator.exportNamePlaceholder')}
                          className="flex-1 min-w-[200px]"
                        />
                        <Button
                          variant="primary"
                          size="sm"
                          disabled={exporting || exportAccountIds.length === 0}
                          onClick={() => void handleExport()}
                          className="shrink-0"
                        >
                          {exporting ? (
                            <Loader2 className="size-3.5 animate-spin" />
                          ) : (
                            <Plus className="size-3.5" />
                          )}
                          {exporting
                            ? t('aiCurator.exporting')
                            : exportAccountIds.length > 1
                              ? t('aiCurator.exportBtnCount', { count: exportAccountIds.length })
                              : t('aiCurator.exportBtn')}
                        </Button>
                      </div>
                    </div>
                  )}

                  {selectedPlaylist.exportedTargets.length > 0 && (
                    <div className="flex items-center gap-2 flex-wrap text-xs">
                      {selectedPlaylist.exportedTargets.map((ex, idx) => (
                        <span
                          key={`${ex.accountId}:${ex.playlistId}:${idx}`}
                          className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border border-stone-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-stone-700 dark:text-zinc-300"
                        >
                          <PlatformBadge platform={ex.platform} />
                          <span>
                            {t('aiCurator.exportedBadge', {
                              name: ex.playlistName,
                              count: ex.addedCount,
                            })}
                          </span>
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Used Filter Summary Bar */}
              {(() => {
                const used = renderUsedFilters(selectedPlaylist.filters);
                if (!used) return null;
                return (
                  <div className="px-5 py-2.5 bg-stone-50/55 dark:bg-zinc-950/35 border-b border-stone-100 dark:border-zinc-800">
                    {used}
                  </div>
                );
              })()}

              {/* Liner-Notes Verified Tracklist */}
              <div className="divide-y divide-stone-100 dark:divide-zinc-800">
                {selectedPlaylist.tracks.map((tr) => {
                  const isPlaying = playingTrackId === tr.id;
                  const isMenuOpen = openTrackMenuId === tr.id;
                  const links = Object.entries(tr.platformLinks ?? {}) as Array<
                    [Platform, { trackId: string; url?: string }]
                  >;
                  return (
                    <div
                      key={tr.id}
                      className="group px-4 py-3 flex flex-col sm:flex-row sm:items-center gap-3 hover:bg-stone-50/90 dark:hover:bg-zinc-800/40 transition-colors"
                    >
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        <span className="w-6 text-[11px] font-mono font-semibold text-stone-400 dark:text-zinc-500 text-right tabular-nums shrink-0">
                          {String(tr.position).padStart(2, '0')}
                        </span>

                        <VinylSleeveThumb
                          size="xs"
                          coverUrl={tr.coverUrl}
                          title={tr.title}
                          seed={`${tr.title}:${tr.artists[0] ?? ''}`}
                          isPlaying={isPlaying}
                          overlay={
                            tr.previewUrl ? (
                              <button
                                type="button"
                                onClick={() => togglePreview(tr)}
                                title={
                                  isPlaying
                                    ? t('dailyDiscovery.stopPreview')
                                    : t('dailyDiscovery.playPreview')
                                }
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

                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-[13.5px] font-semibold text-stone-900 dark:text-zinc-100 truncate">
                              {tr.title}
                            </span>
                            {tr.eraTag && (
                              <span className="text-[10.5px] font-mono text-stone-400 dark:text-zinc-500">
                                {tr.eraTag}
                              </span>
                            )}
                            {tr.genreTag && (
                              <span className="px-1.5 py-0.5 rounded bg-stone-100 dark:bg-zinc-800 text-[10.5px] text-stone-600 dark:text-zinc-300">
                                {tr.genreTag}
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-stone-500 dark:text-zinc-400 truncate">
                            {tr.artists.join(' / ')}
                            {tr.album ? ` · ${tr.album}` : ''}
                            {tr.durationMs ? ` · ${formatDuration(tr.durationMs)}` : ''}
                          </div>
                          {tr.reason && (
                            <p className="text-[11px] text-stone-500/90 dark:text-zinc-400 leading-relaxed">
                              {tr.reason}
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0 justify-end">
                        <div className="flex items-center gap-1">
                          {links.map(([plat, info]) => {
                            const href = getTrackExternalUrl(plat, info.trackId, info.url);
                            if (!href) return null;
                            return (
                              <a
                                key={plat}
                                href={href}
                                target="_blank"
                                rel="noreferrer"
                                title={getPlatformLabel(plat, isEn)}
                                className="size-7 rounded-full bg-white dark:bg-zinc-900 border border-stone-200/80 dark:border-zinc-700 grid place-items-center hover:border-stone-400 dark:hover:border-zinc-500 transition-colors"
                              >
                                <PlatformLogo platform={plat} className="size-3.5" />
                              </a>
                            );
                          })}
                        </div>

                        <Button
                          variant="secondary"
                          size="xs"
                          disabled={writableAccounts.length === 0}
                          onClick={() => setSaveTrack(tr)}
                        >
                          <Heart className="size-3.5" />
                          {t('dailyDiscovery.saveToPlaylist')}
                        </Button>

                        <div className="relative" onClick={(e) => e.stopPropagation()}>
                          <button
                            type="button"
                            onClick={() => setOpenTrackMenuId(isMenuOpen ? null : tr.id)}
                            aria-label={t('recordRoom.moreTrackActions')}
                            aria-expanded={isMenuOpen}
                            className="size-7 rounded-lg text-stone-400 hover:text-stone-800 dark:hover:text-zinc-200 hover:bg-stone-100 dark:hover:bg-zinc-800 grid place-items-center transition-colors cursor-pointer"
                          >
                            <MoreHorizontal className="size-4" />
                          </button>
                          {isMenuOpen && (
                            <div className="absolute right-0 top-full mt-1 w-36 rounded-xl bg-white dark:bg-zinc-900 border border-stone-200 dark:border-zinc-700 shadow-lg p-1 z-30 animate-ts-panel">
                              <button
                                type="button"
                                onClick={() => {
                                  setOpenTrackMenuId(null);
                                  void onBlockTrack(tr.title, tr.artists[0] ?? '');
                                }}
                                className="w-full px-2.5 py-1.5 rounded-lg text-left text-xs text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 flex items-center gap-2 transition-colors cursor-pointer"
                              >
                                <Ban className="size-3.5 shrink-0" />
                                <span>{t('dailyDiscovery.dislikeTrack')}</span>
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </section>
      )}

      {/* Save Single Curated Track Modal */}
      <Modal
        open={Boolean(saveTrack)}
        onClose={() => setSaveTrack(null)}
        title={t('dailyDiscovery.saveModalTitle')}
      >
        {saveTrack && (
          <div className="space-y-4">
            <div className="p-3 rounded-xl bg-stone-50 dark:bg-zinc-950 border border-stone-200 dark:border-zinc-800">
              <div className="text-sm font-semibold text-stone-900 dark:text-zinc-100">
                {saveTrack.title}
              </div>
              <div className="text-xs text-stone-500 dark:text-zinc-400 mt-0.5">
                {saveTrack.artists.join(' / ')}
              </div>
            </div>

            <div className="space-y-3">
              <div className="space-y-1">
                <label className="text-xs font-medium text-stone-600 dark:text-zinc-300">
                  {t('dailyDiscovery.selectTargetAccount')}
                </label>
                <Select
                  value={saveAccountId}
                  onChange={(e) => setSaveAccountId(e.target.value)}
                >
                  {writableAccounts.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.displayName} ({acc.platform})
                    </option>
                  ))}
                </Select>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-medium text-stone-600 dark:text-zinc-300">
                  {t('dailyDiscovery.selectTargetPlaylist')}
                </label>
                <Select
                  value={savePlaylistId}
                  disabled={loadingSavePlaylists || savePlaylists.length === 0}
                  onChange={(e) => setSavePlaylistId(e.target.value)}
                >
                  {savePlaylists.map((pl) => (
                    <option key={pl.id} value={pl.id}>
                      {pl.name}
                      {typeof pl.trackCount === 'number' ? ` (${pl.trackCount})` : ''}
                    </option>
                  ))}
                </Select>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button variant="ghost" size="sm" onClick={() => setSaveTrack(null)}>
                {t('common.cancel')}
              </Button>
              <Button
                variant="primary"
                size="sm"
                disabled={savingSingle || !saveAccountId || !savePlaylistId}
                onClick={() => void handleSaveSingleTrack()}
              >
                {savingSingle ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  <Heart className="size-3.5" />
                )}
                {savingSingle ? t('dailyDiscovery.saving') : t('dailyDiscovery.confirmSave')}
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
