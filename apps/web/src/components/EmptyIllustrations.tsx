import { cn } from './ui';

interface EmblemProps {
  className?: string;
}

/**
 * Minimalist vinyl record with concentric grooves and a crisp verified seal.
 * Used for healthy library & clean audit empty states.
 */
export function HealthyLibraryEmblem({ className }: EmblemProps) {
  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      className={cn('size-16 select-none', className)}
    >
      {/* Subtle ambient disc shadow */}
      <circle cx="30" cy="33" r="22" className="fill-slate-100/90 dark:fill-zinc-800/70" />
      {/* Main vinyl disc */}
      <circle
        cx="30"
        cy="31"
        r="21"
        className="fill-white dark:fill-zinc-900 stroke-slate-300 dark:stroke-zinc-600"
        strokeWidth="1.5"
      />
      {/* Delicate vinyl grooves */}
      <circle
        cx="30"
        cy="31"
        r="16.5"
        className="stroke-slate-200/90 dark:stroke-zinc-700/80"
        strokeWidth="1"
        strokeDasharray="18 6 10 6"
      />
      <circle
        cx="30"
        cy="31"
        r="12.5"
        className="stroke-slate-200 dark:stroke-zinc-700"
        strokeWidth="1"
      />
      {/* Center vinyl label */}
      <circle
        cx="30"
        cy="31"
        r="7.25"
        className="fill-slate-100 dark:fill-zinc-800 stroke-slate-300 dark:stroke-zinc-600"
        strokeWidth="1.25"
      />
      {/* Spindle hole */}
      <circle cx="30" cy="31" r="2.2" className="fill-slate-400 dark:fill-zinc-500" />
      {/* Verified seal badge docked cleanly at bottom-right */}
      <circle
        cx="46.5"
        cy="45.5"
        r="10.5"
        className="fill-white dark:fill-zinc-900"
      />
      <circle
        cx="46.5"
        cy="45.5"
        r="8.5"
        className="fill-emerald-600 dark:fill-emerald-500"
      />
      <path
        d="M42.8 45.6L45.3 48.1L50.4 43"
        stroke="white"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/**
 * Minimalist concentric vinyl / scan needle emblem for first-time dead-track scan.
 */
export function RadarScanEmblem({ className }: EmblemProps) {
  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      className={cn('size-16 select-none', className)}
    >
      <circle cx="32" cy="32" r="22" className="fill-slate-100/80 dark:fill-zinc-800/60" />
      <circle
        cx="32"
        cy="32"
        r="21"
        className="fill-white dark:fill-zinc-900 stroke-slate-300 dark:stroke-zinc-600"
        strokeWidth="1.5"
      />
      <circle
        cx="32"
        cy="32"
        r="14.5"
        className="stroke-slate-200 dark:stroke-zinc-700"
        strokeWidth="1.25"
        strokeDasharray="4 4"
      />
      <circle
        cx="32"
        cy="32"
        r="8"
        className="stroke-slate-300 dark:stroke-zinc-600"
        strokeWidth="1.25"
      />
      {/* Scan sweep arm */}
      <path
        d="M32 32L45.5 18.5"
        className="stroke-[#c84d20] dark:stroke-[#ee8358]"
        strokeWidth="1.75"
        strokeLinecap="round"
      />
      <circle cx="45.5" cy="18.5" r="2.75" className="fill-[#c84d20] dark:fill-[#ee8358]" />
      <circle cx="32" cy="32" r="3" className="fill-slate-700 dark:fill-zinc-200" />
    </svg>
  );
}

/**
 * Minimalist daily album sleeve with a vinyl record sliding out to the right.
 * Clean, timeless music-native silhouette for Official Daily Mix & Music Home empty states.
 */
export function DailyMixOverlapEmblem({ className }: EmblemProps) {
  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      className={cn('size-16 select-none', className)}
    >
      {/* Vinyl disc sliding out from behind the right edge of the sleeve */}
      <circle
        cx="41"
        cy="32"
        r="15.5"
        className="fill-slate-100 dark:fill-zinc-800 stroke-slate-300 dark:stroke-zinc-600"
        strokeWidth="1.5"
      />
      <circle
        cx="41"
        cy="32"
        r="11"
        className="stroke-slate-200 dark:stroke-zinc-700"
        strokeWidth="1"
      />
      <circle
        cx="41"
        cy="32"
        r="5.2"
        className="fill-white dark:fill-zinc-900 stroke-slate-300 dark:stroke-zinc-600"
        strokeWidth="1.25"
      />
      <circle cx="41" cy="32" r="1.7" className="fill-slate-400 dark:fill-zinc-500" />

      {/* Front square album sleeve */}
      <rect
        x="10"
        y="15"
        width="32"
        height="34"
        rx="5"
        className="fill-white dark:fill-zinc-900 stroke-slate-300 dark:stroke-zinc-600"
        strokeWidth="1.5"
      />
      {/* Top sleeve header bar (daily edition stripe) */}
      <path
        d="M15 22.5H27"
        className="stroke-slate-300 dark:stroke-zinc-600"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
      {/* Crisp beamed music note glyph */}
      <path
        d="M23 39.5V29.5L32 27.5V37.5"
        className="stroke-slate-700 dark:stroke-zinc-200"
        strokeWidth="1.65"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="20.6" cy="39.5" r="2.4" className="fill-slate-700 dark:fill-zinc-200" />
      <circle cx="29.6" cy="37.5" r="2.4" className="fill-slate-700 dark:fill-zinc-200" />
    </svg>
  );
}

/**
 * Minimalist album sleeve with a vinyl disc peeking from the top for Music Inbox.
 */
export function InboxSleeveEmblem({ className }: EmblemProps) {
  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      className={cn('size-16 select-none', className)}
    >
      {/* Vinyl peeking out behind sleeve */}
      <circle
        cx="32"
        cy="26"
        r="15"
        className="fill-slate-100 dark:fill-zinc-800 stroke-slate-300 dark:stroke-zinc-600"
        strokeWidth="1.5"
      />
      <circle cx="32" cy="26" r="5" className="fill-slate-300 dark:fill-zinc-600" />
      <circle cx="32" cy="26" r="1.8" className="fill-white dark:fill-zinc-900" />
      {/* Front record sleeve */}
      <rect
        x="14"
        y="25"
        width="36"
        height="27"
        rx="5"
        className="fill-white dark:fill-zinc-900 stroke-slate-300 dark:stroke-zinc-600"
        strokeWidth="1.5"
      />
      {/* Sleeve cutout notch & minimal track lines */}
      <path
        d="M26 25C26 28.3 28.7 31 32 31C35.3 31 38 28.3 38 25"
        className="stroke-slate-300 dark:stroke-zinc-600"
        strokeWidth="1.4"
      />
      <line
        x1="22"
        y1="39"
        x2="42"
        y2="39"
        className="stroke-slate-300 dark:stroke-zinc-600"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      <line
        x1="26"
        y1="44"
        x2="38"
        y2="44"
        className="stroke-slate-200 dark:stroke-zinc-700"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

/**
 * Minimalist stacked playlist cards with a crisp done seal for empty review queue.
 */
export function QueueClearEmblem({ className }: EmblemProps) {
  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      className={cn('size-16 select-none', className)}
    >
      {/* Back card */}
      <rect
        x="15"
        y="13"
        width="34"
        height="28"
        rx="5"
        className="fill-slate-100 dark:fill-zinc-800 stroke-slate-200 dark:stroke-zinc-700"
        strokeWidth="1.4"
      />
      {/* Front card */}
      <rect
        x="11"
        y="19"
        width="36"
        height="29"
        rx="5"
        className="fill-white dark:fill-zinc-900 stroke-slate-300 dark:stroke-zinc-600"
        strokeWidth="1.5"
      />
      {/* Mini cover square + track text bars */}
      <rect
        x="17"
        y="26"
        width="10"
        height="10"
        rx="2.5"
        className="fill-slate-100 dark:fill-zinc-800 stroke-slate-300 dark:stroke-zinc-600"
        strokeWidth="1.2"
      />
      <line
        x1="31"
        y1="29"
        x2="41"
        y2="29"
        className="stroke-slate-300 dark:stroke-zinc-600"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
      <line
        x1="31"
        y1="34"
        x2="38"
        y2="34"
        className="stroke-slate-200 dark:stroke-zinc-700"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
      {/* Done seal */}
      <circle cx="46.5" cy="45.5" r="10.5" className="fill-white dark:fill-zinc-900" />
      <circle cx="46.5" cy="45.5" r="8.5" className="fill-emerald-600 dark:fill-emerald-500" />
      <path
        d="M42.8 45.6L45.3 48.1L50.4 43"
        stroke="white"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/**
 * Minimalist audio folder with a vinyl disc peeking from behind for Local Music Folders.
 */
export function LocalFolderEmblem({ className }: EmblemProps) {
  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      className={cn('size-16 select-none', className)}
    >
      {/* Back vinyl peeking out right side */}
      <circle
        cx="41"
        cy="27"
        r="12.5"
        className="fill-slate-100 dark:fill-zinc-800 stroke-slate-300 dark:stroke-zinc-600"
        strokeWidth="1.5"
      />
      <circle cx="41" cy="27" r="4" className="fill-slate-300 dark:fill-zinc-600" />
      <circle cx="41" cy="27" r="1.5" className="fill-white dark:fill-zinc-900" />
      {/* Folder tab & body */}
      <path
        d="M11 22C11 19.8 12.8 18 15 18H25.5L29 22H46C48.2 22 50 23.8 50 26V45C50 47.2 48.2 49 46 49H15C12.8 49 11 47.2 11 45V22Z"
        className="fill-white dark:fill-zinc-900 stroke-slate-300 dark:stroke-zinc-600"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      {/* Subtle soundbar lines on folder */}
      <line
        x1="23"
        y1="38.5"
        x2="23"
        y2="34.5"
        className="stroke-slate-400 dark:stroke-zinc-500"
        strokeWidth="1.75"
        strokeLinecap="round"
      />
      <line
        x1="28"
        y1="39.5"
        x2="28"
        y2="31.5"
        className="stroke-[#c84d20] dark:stroke-[#ee8358]"
        strokeWidth="1.75"
        strokeLinecap="round"
      />
      <line
        x1="33"
        y1="38.5"
        x2="33"
        y2="33.5"
        className="stroke-slate-400 dark:stroke-zinc-500"
        strokeWidth="1.75"
        strokeLinecap="round"
      />
      <line
        x1="38"
        y1="38.5"
        x2="38"
        y2="35.5"
        className="stroke-slate-300 dark:stroke-zinc-600"
        strokeWidth="1.75"
        strokeLinecap="round"
      />
    </svg>
  );
}

/**
 * #01 Overlapping source & target playlist cards with bidirectional sync arcs.
 */
export function SyncRulesEmblem({ className }: EmblemProps) {
  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      className={cn('size-16 select-none', className)}
    >
      <rect
        x="8"
        y="13"
        width="24"
        height="30"
        rx="5"
        className="fill-slate-100 dark:fill-zinc-800 stroke-slate-300 dark:stroke-zinc-600"
        strokeWidth="1.5"
      />
      <rect
        x="13"
        y="19"
        width="8"
        height="8"
        rx="2"
        className="fill-white dark:fill-zinc-900 stroke-slate-300 dark:stroke-zinc-600"
        strokeWidth="1.2"
      />
      <line
        x1="13"
        y1="31.5"
        x2="26"
        y2="31.5"
        className="stroke-slate-500 dark:stroke-zinc-400"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      <line
        x1="13"
        y1="36"
        x2="22"
        y2="36"
        className="stroke-slate-300 dark:stroke-zinc-600"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      <rect
        x="32"
        y="21"
        width="24"
        height="30"
        rx="5"
        className="fill-white dark:fill-zinc-900 stroke-slate-300 dark:stroke-zinc-600"
        strokeWidth="1.5"
      />
      <rect
        x="37"
        y="27"
        width="8"
        height="8"
        rx="2"
        className="fill-slate-100 dark:fill-zinc-800 stroke-slate-300 dark:stroke-zinc-600"
        strokeWidth="1.2"
      />
      <line
        x1="37"
        y1="39.5"
        x2="50"
        y2="39.5"
        className="stroke-slate-700 dark:stroke-zinc-200"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      <line
        x1="37"
        y1="44"
        x2="46"
        y2="44"
        className="stroke-slate-300 dark:stroke-zinc-600"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      <path
        d="M36 14.5C41.5 14.5 45.5 16.5 47 19.5"
        className="stroke-[#c84d20] dark:stroke-[#ee8358]"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
      <path
        d="M44.5 19.5L47.3 20.1L47.8 17.3"
        className="stroke-[#c84d20] dark:stroke-[#ee8358]"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M28 49.5C22.5 49.5 18.5 47.5 17 44.5"
        className="stroke-slate-500 dark:stroke-zinc-400"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      <path
        d="M19.5 44.5L16.7 43.9L16.2 46.7"
        className="stroke-slate-500 dark:stroke-zinc-400"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/**
 * #02 Stacked 12-inch die-cut vinyl sleeves revealing the center label and spindle.
 */
export function LibraryShelfEmblem({ className }: EmblemProps) {
  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      className={cn('size-16 select-none', className)}
    >
      <rect
        x="17"
        y="10"
        width="36"
        height="36"
        rx="6"
        className="fill-slate-100 dark:fill-zinc-800 stroke-slate-200 dark:stroke-zinc-700"
        strokeWidth="1.4"
      />
      <rect
        x="11"
        y="16"
        width="38"
        height="38"
        rx="6"
        className="fill-white dark:fill-zinc-900 stroke-slate-300 dark:stroke-zinc-600"
        strokeWidth="1.5"
      />
      <circle cx="17.5" cy="22.5" r="1.7" className="fill-[#c84d20] dark:fill-[#ee8358]" />
      <line
        x1="22"
        y1="22.5"
        x2="29"
        y2="22.5"
        className="stroke-slate-300 dark:stroke-zinc-600"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      <circle
        cx="30"
        cy="37"
        r="10.5"
        className="fill-slate-100 dark:fill-zinc-800 stroke-slate-300 dark:stroke-zinc-600"
        strokeWidth="1.4"
      />
      <circle
        cx="30"
        cy="37"
        r="6"
        className="fill-white dark:fill-zinc-900 stroke-slate-500 dark:stroke-zinc-400"
        strokeWidth="1.25"
      />
      <circle cx="30" cy="37" r="2" className="fill-slate-700 dark:fill-zinc-200" />
    </svg>
  );
}

/**
 * #03 Widescreen video monitor with left filmstrip ticks and a docked audio-wave seal.
 */
export function CreatorBroadcastEmblem({ className }: EmblemProps) {
  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      className={cn('size-16 select-none', className)}
    >
      <rect
        x="12"
        y="13"
        width="40"
        height="29"
        rx="5.5"
        className="fill-slate-100 dark:fill-zinc-800 stroke-slate-200 dark:stroke-zinc-700"
        strokeWidth="1.4"
      />
      <rect
        x="9"
        y="17"
        width="42"
        height="30"
        rx="5.5"
        className="fill-white dark:fill-zinc-900 stroke-slate-300 dark:stroke-zinc-600"
        strokeWidth="1.5"
      />
      <line
        x1="16.5"
        y1="17.8"
        x2="16.5"
        y2="46.2"
        className="stroke-slate-200 dark:stroke-zinc-700"
        strokeWidth="1.2"
      />
      <line
        x1="12"
        y1="24"
        x2="13.8"
        y2="24"
        className="stroke-slate-300 dark:stroke-zinc-600"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      <line
        x1="12"
        y1="32"
        x2="13.8"
        y2="32"
        className="stroke-slate-300 dark:stroke-zinc-600"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      <line
        x1="12"
        y1="40"
        x2="13.8"
        y2="40"
        className="stroke-slate-300 dark:stroke-zinc-600"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      <path
        d="M29.5 27.4L37.5 32L29.5 36.6V27.4Z"
        className="fill-slate-700 dark:fill-zinc-200 stroke-slate-700 dark:stroke-zinc-200"
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
      <circle cx="47.5" cy="45.5" r="10.5" className="fill-white dark:fill-zinc-900" />
      <circle cx="47.5" cy="45.5" r="8.5" className="fill-[#c84d20] dark:fill-[#ee8358]" />
      <line
        x1="44.2"
        y1="48"
        x2="44.2"
        y2="44.5"
        stroke="white"
        strokeWidth="1.7"
        strokeLinecap="round"
      />
      <line
        x1="47.5"
        y1="49"
        x2="47.5"
        y2="42"
        stroke="white"
        strokeWidth="1.7"
        strokeLinecap="round"
      />
      <line
        x1="50.8"
        y1="48"
        x2="50.8"
        y2="44.5"
        stroke="white"
        strokeWidth="1.7"
        strokeLinecap="round"
      />
    </svg>
  );
}

/**
 * #04 Turntable vinyl radar with tonearm and fresh-release signal pulse.
 */
export function ReleaseRadarEmblem({ className }: EmblemProps) {
  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      className={cn('size-16 select-none', className)}
    >
      <path
        d="M46 13.5C50.8 17.2 54 23 54 29.5"
        className="stroke-slate-300 dark:stroke-zinc-600"
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeDasharray="3 3.5"
      />
      <circle
        cx="30"
        cy="34"
        r="19"
        className="fill-white dark:fill-zinc-900 stroke-slate-300 dark:stroke-zinc-600"
        strokeWidth="1.5"
      />
      <circle
        cx="30"
        cy="34"
        r="13.5"
        className="stroke-slate-200 dark:stroke-zinc-700"
        strokeWidth="1.15"
        strokeDasharray="16 5"
      />
      <circle
        cx="30"
        cy="34"
        r="7"
        className="fill-slate-100 dark:fill-zinc-800 stroke-slate-300 dark:stroke-zinc-600"
        strokeWidth="1.25"
      />
      <circle cx="30" cy="34" r="2.2" className="fill-slate-700 dark:fill-zinc-200" />
      <path
        d="M48 16L38.5 25.5"
        className="stroke-slate-700 dark:stroke-zinc-200"
        strokeWidth="1.75"
        strokeLinecap="round"
      />
      <circle cx="48.5" cy="15.5" r="4.5" className="fill-[#d85a2b]/15 dark:fill-[#ee8358]/20" />
      <circle cx="48.5" cy="15.5" r="2.6" className="fill-[#c84d20] dark:fill-[#ee8358]" />
    </svg>
  );
}

/**
 * #05 Vinyl record compass for Daily Discovery and AI Taste Curator empty states.
 */
export function DiscoveryCompassEmblem({ className }: EmblemProps) {
  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      className={cn('size-16 select-none', className)}
    >
      <circle cx="32" cy="32" r="21" className="fill-slate-100/80 dark:fill-zinc-800/60" />
      <circle
        cx="32"
        cy="32"
        r="19.5"
        className="fill-white dark:fill-zinc-900 stroke-slate-300 dark:stroke-zinc-600"
        strokeWidth="1.5"
      />
      <line
        x1="32"
        y1="15.5"
        x2="32"
        y2="18.2"
        className="stroke-slate-500 dark:stroke-zinc-400"
        strokeWidth="1.4"
        strokeLinecap="round"
      />
      <line
        x1="32"
        y1="45.8"
        x2="32"
        y2="48.5"
        className="stroke-slate-300 dark:stroke-zinc-600"
        strokeWidth="1.4"
        strokeLinecap="round"
      />
      <line
        x1="15.5"
        y1="32"
        x2="18.2"
        y2="32"
        className="stroke-slate-300 dark:stroke-zinc-600"
        strokeWidth="1.4"
        strokeLinecap="round"
      />
      <line
        x1="45.8"
        y1="32"
        x2="48.5"
        y2="32"
        className="stroke-slate-300 dark:stroke-zinc-600"
        strokeWidth="1.4"
        strokeLinecap="round"
      />
      <circle
        cx="32"
        cy="32"
        r="13"
        className="stroke-slate-200 dark:stroke-zinc-700"
        strokeWidth="1"
      />
      <path
        d="M40.5 23.5L35 35L23.5 40.5L29 29L40.5 23.5Z"
        className="fill-slate-100 dark:fill-zinc-800 stroke-slate-500 dark:stroke-zinc-400"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
      <path
        d="M40.5 23.5L35 35L29 29L40.5 23.5Z"
        className="fill-[#c84d20] dark:fill-[#ee8358]"
      />
      <circle cx="32" cy="32" r="2.2" className="fill-white dark:fill-zinc-900" />
    </svg>
  );
}

/**
 * #06 Minimalist artist portrait sleeve with sliding vinyl record.
 */
export function ArtistVinylEmblem({ className }: EmblemProps) {
  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      className={cn('size-16 select-none', className)}
    >
      <circle
        cx="41"
        cy="32"
        r="14.5"
        className="fill-slate-100 dark:fill-zinc-800 stroke-slate-300 dark:stroke-zinc-600"
        strokeWidth="1.5"
      />
      <circle
        cx="41"
        cy="32"
        r="9.5"
        className="stroke-slate-200 dark:stroke-zinc-700"
        strokeWidth="1"
      />
      <circle
        cx="41"
        cy="32"
        r="4.5"
        className="fill-white dark:fill-zinc-900 stroke-slate-300 dark:stroke-zinc-600"
        strokeWidth="1.2"
      />
      <rect
        x="11"
        y="16"
        width="31"
        height="32"
        rx="5"
        className="fill-white dark:fill-zinc-900 stroke-slate-300 dark:stroke-zinc-600"
        strokeWidth="1.5"
      />
      <circle
        cx="26.5"
        cy="27.5"
        r="4.5"
        className="fill-slate-100 dark:fill-zinc-800 stroke-slate-700 dark:stroke-zinc-200"
        strokeWidth="1.5"
      />
      <path
        d="M18.5 41.5C19.5 36.8 22.6 34.5 26.5 34.5C30.4 34.5 33.5 36.8 34.5 41.5"
        className="stroke-slate-700 dark:stroke-zinc-200"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

/**
 * #07 Ephemeral archive box with peeking vinyl and docked clock seal.
 */
export function EphemeralArchiveEmblem({ className }: EmblemProps) {
  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      className={cn('size-16 select-none', className)}
    >
      <circle
        cx="30"
        cy="24"
        r="13"
        className="fill-slate-100 dark:fill-zinc-800 stroke-slate-300 dark:stroke-zinc-600"
        strokeWidth="1.5"
      />
      <circle
        cx="30"
        cy="24"
        r="4.2"
        className="fill-white dark:fill-zinc-900 stroke-slate-300 dark:stroke-zinc-600"
        strokeWidth="1.2"
      />
      <rect
        x="10"
        y="24"
        width="40"
        height="7"
        rx="2.5"
        className="fill-slate-100 dark:fill-zinc-800 stroke-slate-300 dark:stroke-zinc-600"
        strokeWidth="1.5"
      />
      <path
        d="M13 31H47V46C47 48.2 45.2 50 43 50H17C14.8 50 13 48.2 13 46V31Z"
        className="fill-white dark:fill-zinc-900 stroke-slate-300 dark:stroke-zinc-600"
        strokeWidth="1.5"
      />
      <rect
        x="24"
        y="37"
        width="12"
        height="4"
        rx="2"
        className="fill-slate-100 dark:fill-zinc-800 stroke-slate-300 dark:stroke-zinc-600"
        strokeWidth="1.2"
      />
      <circle cx="46.5" cy="45.5" r="10.5" className="fill-white dark:fill-zinc-900" />
      <circle
        cx="46.5"
        cy="45.5"
        r="8.5"
        className="fill-slate-100 dark:fill-zinc-800 stroke-slate-500 dark:stroke-zinc-400"
        strokeWidth="1.5"
      />
      <path
        d="M46.5 41.5V45.8L49.4 47.5"
        className="stroke-slate-700 dark:stroke-zinc-200"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/**
 * #08 Three-channel Hi-Fi fader console for Smart Dynamic Playlists.
 */
export function SmartFilterEmblem({ className }: EmblemProps) {
  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      className={cn('size-16 select-none', className)}
    >
      <rect
        x="11"
        y="13"
        width="42"
        height="38"
        rx="7"
        className="fill-white dark:fill-zinc-900 stroke-slate-300 dark:stroke-zinc-600"
        strokeWidth="1.5"
      />
      <line
        x1="22"
        y1="21"
        x2="22"
        y2="43"
        className="stroke-slate-200 dark:stroke-zinc-700"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <line
        x1="32"
        y1="21"
        x2="32"
        y2="43"
        className="stroke-slate-200 dark:stroke-zinc-700"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <line
        x1="42"
        y1="21"
        x2="42"
        y2="43"
        className="stroke-slate-200 dark:stroke-zinc-700"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <line
        x1="22"
        y1="30"
        x2="22"
        y2="43"
        className="stroke-slate-500 dark:stroke-zinc-400"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <line
        x1="32"
        y1="25"
        x2="32"
        y2="43"
        className="stroke-[#c84d20] dark:stroke-[#ee8358]"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <line
        x1="42"
        y1="35"
        x2="42"
        y2="43"
        className="stroke-slate-500 dark:stroke-zinc-400"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <rect
        x="18.5"
        y="27.5"
        width="7"
        height="4.5"
        rx="1.5"
        className="fill-white dark:fill-zinc-900 stroke-slate-700 dark:stroke-zinc-200"
        strokeWidth="1.5"
      />
      <rect
        x="28.5"
        y="23"
        width="7"
        height="4.5"
        rx="1.5"
        className="fill-[#c84d20] dark:fill-[#ee8358] stroke-[#c84d20] dark:stroke-[#ee8358]"
        strokeWidth="1.2"
      />
      <rect
        x="38.5"
        y="33"
        width="7"
        height="4.5"
        rx="1.5"
        className="fill-white dark:fill-zinc-900 stroke-slate-700 dark:stroke-zinc-200"
        strokeWidth="1.5"
      />
    </svg>
  );
}

/**
 * #09 Diagonal music platform tiles bridged by clean audio patch arcs.
 */
export function AccountsLinkEmblem({ className }: EmblemProps) {
  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      className={cn('size-16 select-none', className)}
    >
      <path
        d="M33 19.5C43 19.5 46.5 23.5 46.5 31"
        className="stroke-slate-300 dark:stroke-zinc-600"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeDasharray="3.5 3.5"
      />
      <path
        d="M31 44.5C21 44.5 17.5 40.5 17.5 33"
        className="stroke-[#c84d20] dark:stroke-[#ee8358]"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
      <rect
        x="10"
        y="10"
        width="23"
        height="23"
        rx="6"
        className="fill-white dark:fill-zinc-900 stroke-slate-300 dark:stroke-zinc-600"
        strokeWidth="1.5"
      />
      <path
        d="M20.5 25V17.5L26 16.2V23.5"
        className="stroke-slate-700 dark:stroke-zinc-200"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="18.7" cy="25" r="1.9" className="fill-slate-700 dark:fill-zinc-200" />
      <circle cx="24.2" cy="23.5" r="1.9" className="fill-slate-700 dark:fill-zinc-200" />
      <rect
        x="31"
        y="31"
        width="23"
        height="23"
        rx="6"
        className="fill-slate-100 dark:fill-zinc-800 stroke-slate-300 dark:stroke-zinc-600"
        strokeWidth="1.5"
      />
      <circle
        cx="42.5"
        cy="42.5"
        r="6.5"
        className="fill-white dark:fill-zinc-900 stroke-slate-500 dark:stroke-zinc-400"
        strokeWidth="1.35"
      />
      <circle cx="42.5" cy="42.5" r="2" className="fill-slate-700 dark:fill-zinc-200" />
      <circle cx="32" cy="32" r="5" className="fill-white dark:fill-zinc-900" />
      <circle cx="32" cy="32" r="3.2" className="fill-[#c84d20] dark:fill-[#ee8358]" />
    </svg>
  );
}

/**
 * #10 Minimalist sync log sheet with timeline nodes.
 */
export function HistoryTimelineEmblem({ className }: EmblemProps) {
  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      className={cn('size-16 select-none', className)}
    >
      <rect
        x="13"
        y="12"
        width="38"
        height="40"
        rx="6"
        className="fill-white dark:fill-zinc-900 stroke-slate-300 dark:stroke-zinc-600"
        strokeWidth="1.5"
      />
      <line
        x1="22.5"
        y1="22"
        x2="22.5"
        y2="42"
        className="stroke-slate-200 dark:stroke-zinc-700"
        strokeWidth="1.4"
      />
      <circle cx="22.5" cy="22" r="2.6" className="fill-[#c84d20] dark:fill-[#ee8358]" />
      <line
        x1="29"
        y1="22"
        x2="43"
        y2="22"
        className="stroke-slate-700 dark:stroke-zinc-200"
        strokeWidth="1.7"
        strokeLinecap="round"
      />
      <circle
        cx="22.5"
        cy="32"
        r="2.3"
        className="fill-white dark:fill-zinc-900 stroke-slate-500 dark:stroke-zinc-400"
        strokeWidth="1.5"
      />
      <line
        x1="29"
        y1="32"
        x2="40"
        y2="32"
        className="stroke-slate-500 dark:stroke-zinc-400"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
      <circle
        cx="22.5"
        cy="42"
        r="2.3"
        className="fill-white dark:fill-zinc-900 stroke-slate-300 dark:stroke-zinc-600"
        strokeWidth="1.5"
      />
      <line
        x1="29"
        y1="42"
        x2="37"
        y2="42"
        className="stroke-slate-300 dark:stroke-zinc-600"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
    </svg>
  );
}

/**
 * #11 Minimalist listening-trend insights card with smooth spline and peak blue node.
 */
export function InsightsSpectrumEmblem({ className }: EmblemProps) {
  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      className={cn('size-16 select-none', className)}
    >
      <rect
        x="10"
        y="13"
        width="44"
        height="38"
        rx="7"
        className="fill-white dark:fill-zinc-900 stroke-slate-300 dark:stroke-zinc-600"
        strokeWidth="1.5"
      />
      <line
        x1="17"
        y1="26"
        x2="47"
        y2="26"
        className="stroke-slate-200 dark:stroke-zinc-700"
        strokeWidth="1"
        strokeDasharray="2.5 3"
      />
      <line
        x1="17"
        y1="35"
        x2="47"
        y2="35"
        className="stroke-slate-200 dark:stroke-zinc-700"
        strokeWidth="1"
        strokeDasharray="2.5 3"
      />
      <line
        x1="17"
        y1="43"
        x2="47"
        y2="43"
        className="stroke-slate-300 dark:stroke-zinc-600"
        strokeWidth="1.3"
        strokeLinecap="round"
      />
      <path
        d="M18 39C22.5 39 24.5 32 29 32C33.5 32 35.5 23 40 23C43 23 44.8 25.5 46 27V43H18V39Z"
        className="fill-[#d85a2b]/15 dark:fill-[#ee8358]/20"
      />
      <path
        d="M18 39C22.5 39 24.5 32 29 32C33.5 32 35.5 23 40 23C43 23 44.8 25.5 46 27"
        className="stroke-slate-700 dark:stroke-zinc-200"
        strokeWidth="1.75"
        strokeLinecap="round"
      />
      <circle
        cx="18"
        cy="39"
        r="2.2"
        className="fill-white dark:fill-zinc-900 stroke-slate-500 dark:stroke-zinc-400"
        strokeWidth="1.5"
      />
      <circle
        cx="29"
        cy="32"
        r="2.2"
        className="fill-white dark:fill-zinc-900 stroke-slate-700 dark:stroke-zinc-200"
        strokeWidth="1.5"
      />
      <circle
        cx="40"
        cy="23"
        r="3"
        className="fill-[#c84d20] dark:fill-[#ee8358] stroke-white dark:stroke-zinc-900"
        strokeWidth="1.4"
      />
    </svg>
  );
}

/**
 * #12 Chapter scrubber and tracklist card for Video Chapters & Playlist Transfer.
 */
export function ChapterTracklistEmblem({ className }: EmblemProps) {
  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      className={cn('size-16 select-none', className)}
    >
      <rect
        x="11"
        y="13"
        width="42"
        height="38"
        rx="6"
        className="fill-white dark:fill-zinc-900 stroke-slate-300 dark:stroke-zinc-600"
        strokeWidth="1.5"
      />
      <line
        x1="17"
        y1="22"
        x2="47"
        y2="22"
        className="stroke-slate-200 dark:stroke-zinc-700"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <line
        x1="17"
        y1="22"
        x2="31"
        y2="22"
        className="stroke-[#c84d20] dark:stroke-[#ee8358]"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <circle cx="24" cy="22" r="2" className="fill-[#c84d20] dark:fill-[#ee8358]" />
      <circle
        cx="37"
        cy="22"
        r="2"
        className="fill-white dark:fill-zinc-900 stroke-slate-500 dark:stroke-zinc-400"
        strokeWidth="1.4"
      />
      <rect
        x="17"
        y="29"
        width="7"
        height="3.5"
        rx="1.2"
        className="fill-slate-100 dark:fill-zinc-800 stroke-slate-300 dark:stroke-zinc-600"
        strokeWidth="1"
      />
      <line
        x1="27.5"
        y1="30.8"
        x2="46"
        y2="30.8"
        className="stroke-slate-700 dark:stroke-zinc-200"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
      <rect
        x="17"
        y="36.5"
        width="7"
        height="3.5"
        rx="1.2"
        className="fill-slate-100 dark:fill-zinc-800 stroke-slate-300 dark:stroke-zinc-600"
        strokeWidth="1"
      />
      <line
        x1="27.5"
        y1="38.3"
        x2="43"
        y2="38.3"
        className="stroke-slate-500 dark:stroke-zinc-400"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
      <rect
        x="17"
        y="44"
        width="7"
        height="3.5"
        rx="1.2"
        className="fill-slate-100 dark:fill-zinc-800 stroke-slate-300 dark:stroke-zinc-600"
        strokeWidth="1"
      />
      <line
        x1="27.5"
        y1="45.8"
        x2="39"
        y2="45.8"
        className="stroke-slate-300 dark:stroke-zinc-600"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
    </svg>
  );
}

/**
 * #13 Layered video-to-music extraction card for Music Purifier.
 */
export function MusicPurifierEmblem({ className }: EmblemProps) {
  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      className={cn('size-16 select-none', className)}
    >
      <rect
        x="9"
        y="12"
        width="32"
        height="25"
        rx="5.5"
        className="fill-slate-100 dark:fill-zinc-800 stroke-slate-300 dark:stroke-zinc-600"
        strokeWidth="1.5"
      />
      <path d="M19.5 20.5L26 24.2L19.5 27.9V20.5Z" className="fill-slate-400 dark:fill-zinc-500" />
      <rect
        x="23"
        y="22"
        width="32"
        height="31"
        rx="6"
        className="fill-white dark:fill-zinc-900 stroke-slate-300 dark:stroke-zinc-600"
        strokeWidth="1.5"
      />
      <path
        d="M36 42.5V32.5L45 30.5V40.5"
        className="stroke-slate-700 dark:stroke-zinc-200"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="33.7" cy="42.5" r="2.4" className="fill-slate-700 dark:fill-zinc-200" />
      <circle cx="42.7" cy="40.5" r="2.4" className="fill-slate-700 dark:fill-zinc-200" />
      <circle cx="49" cy="28" r="2.2" className="fill-[#c84d20] dark:fill-[#ee8358]" />
    </svg>
  );
}

/**
 * #14 Minimalist vinyl magnifier for empty search/filter/lyrics states.
 */
export function SearchEmptyEmblem({ className }: EmblemProps) {
  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      className={cn('size-16 select-none', className)}
    >
      <circle cx="29" cy="29" r="16" className="fill-slate-100/80 dark:fill-zinc-800/60" />
      <circle
        cx="29"
        cy="29"
        r="13.5"
        className="fill-white dark:fill-zinc-900 stroke-slate-300 dark:stroke-zinc-600"
        strokeWidth="1.5"
      />
      <circle
        cx="29"
        cy="29"
        r="8"
        className="stroke-slate-200 dark:stroke-zinc-700"
        strokeWidth="1.15"
        strokeDasharray="9 4"
      />
      <circle cx="29" cy="29" r="2.2" className="fill-slate-400 dark:fill-zinc-500" />
      <path
        d="M39 39L49.5 49.5"
        className="stroke-slate-700 dark:stroke-zinc-200"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
    </svg>
  );
}
