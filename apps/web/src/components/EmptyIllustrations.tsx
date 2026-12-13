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
        className="stroke-blue-600 dark:stroke-blue-400"
        strokeWidth="1.75"
        strokeLinecap="round"
      />
      <circle cx="45.5" cy="18.5" r="2.75" className="fill-blue-600 dark:fill-blue-400" />
      <circle cx="32" cy="32" r="3" className="fill-slate-700 dark:fill-zinc-200" />
    </svg>
  );
}

/**
 * Two sleek overlapping minimalist vinyl discs with a clean geometric intersection lens.
 * Represents cross-platform daily mixes & overlaps without noisy multi-color dots.
 */
export function DailyMixOverlapEmblem({ className }: EmblemProps) {
  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      className={cn('size-16 select-none', className)}
    >
      <defs>
        <clipPath id="ts-daily-mix-left-clip">
          <circle cx="24" cy="32" r="16.5" />
        </clipPath>
      </defs>
      {/* Left disc base */}
      <circle
        cx="24"
        cy="32"
        r="16.5"
        className="fill-slate-100/90 dark:fill-zinc-800/80 stroke-slate-300 dark:stroke-zinc-600"
        strokeWidth="1.5"
      />
      <circle
        cx="24"
        cy="32"
        r="11.5"
        className="stroke-slate-200 dark:stroke-zinc-700"
        strokeWidth="1"
      />
      <circle
        cx="24"
        cy="32"
        r="3.2"
        className="fill-white dark:fill-zinc-900 stroke-slate-300 dark:stroke-zinc-600"
        strokeWidth="1.25"
      />
      {/* Right disc base */}
      <circle
        cx="40"
        cy="32"
        r="16.5"
        className="fill-white/85 dark:fill-zinc-900/85 stroke-slate-300 dark:stroke-zinc-600"
        strokeWidth="1.5"
      />
      <circle
        cx="40"
        cy="32"
        r="11.5"
        className="stroke-slate-200 dark:stroke-zinc-700"
        strokeWidth="1"
      />
      <circle
        cx="40"
        cy="32"
        r="3.2"
        className="fill-slate-100 dark:fill-zinc-800 stroke-slate-300 dark:stroke-zinc-600"
        strokeWidth="1.25"
      />
      {/* Clean geometric Venn overlap lens in calm blue */}
      <g clipPath="url(#ts-daily-mix-left-clip)">
        <circle
          cx="40"
          cy="32"
          r="16.5"
          className="fill-blue-500/15 dark:fill-blue-400/20"
        />
      </g>
      {/* Crisp overlap lens outline + subtle center rhythm bars */}
      <path
        d="M32 17.6A16.5 16.5 0 0 1 32 46.4A16.5 16.5 0 0 1 32 17.6Z"
        className="stroke-blue-600/70 dark:stroke-blue-400/80"
        strokeWidth="1.4"
      />
      <line
        x1="32"
        y1="27.5"
        x2="32"
        y2="36.5"
        className="stroke-blue-600 dark:stroke-blue-400"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
      <line
        x1="29"
        y1="29.8"
        x2="29"
        y2="34.2"
        className="stroke-blue-500/75 dark:stroke-blue-400/75"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      <line
        x1="35"
        y1="29.8"
        x2="35"
        y2="34.2"
        className="stroke-blue-500/75 dark:stroke-blue-400/75"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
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
        className="stroke-blue-600 dark:stroke-blue-400"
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
