import { cn } from './ui';

interface EmblemProps {
  className?: string;
}

/**
 * #01 Pressed matte vinyl disc with subtle grooves and a spruce verified seal.
 * Used for healthy library & clean audit empty states.
 */
export function HealthyLibraryEmblem({ className }: EmblemProps) {
  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      className={cn('ts-emblem size-16 select-none', className)}
    >
      <circle cx="29" cy="31" r="22" fill="var(--e-vinyl-fill)" stroke="var(--e-vinyl-rim)" strokeWidth="1.2" />
      <circle cx="29" cy="31" r="17.2" stroke="var(--e-vinyl-groove)" strokeWidth="0.95" />
      <circle cx="29" cy="31" r="13.2" stroke="var(--e-vinyl-groove)" strokeWidth="0.95" strokeDasharray="16 6 10 6" />
      <circle cx="29" cy="31" r="7.5" fill="var(--e-label-light)" />
      <circle cx="29" cy="31" r="4.8" stroke="var(--e-stroke)" strokeWidth="0.75" />
      <circle cx="29" cy="31" r="1.8" fill="var(--e-vinyl-fill)" />
      <circle cx="46.5" cy="46.5" r="11.5" fill="var(--e-canvas)" />
      <circle cx="46.5" cy="46.5" r="9" fill="var(--e-success)" />
      <path
        d="M42.6 46.7L45.3 49.4L50.6 44"
        stroke="#ffffff"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/**
 * #02 Crisp concentric acoustic inspection dial for first-time dead-track scan.
 */
export function RadarScanEmblem({ className }: EmblemProps) {
  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      className={cn('ts-emblem size-16 select-none', className)}
    >
      <circle cx="32" cy="32" r="22" fill="var(--e-card)" stroke="var(--e-ink)" strokeWidth="1.55" />
      <circle cx="32" cy="32" r="15" stroke="var(--e-stroke)" strokeWidth="1.15" strokeDasharray="3.5 3.5" />
      <circle cx="32" cy="32" r="8" stroke="var(--e-stroke-strong)" strokeWidth="1.15" />
      <path d="M32 10V14.5M32 49.5V54M10 32H14.5M49.5 32H54" stroke="var(--e-ink)" strokeWidth="1.4" strokeLinecap="round" />
      <path d="M32 32L32 12A20 20 0 0 1 46.14 17.86Z" fill="var(--e-accent)" fillOpacity="0.14" />
      <line x1="32" y1="32" x2="45" y2="19" stroke="var(--e-accent)" strokeWidth="1.95" strokeLinecap="round" />
      <circle cx="45" cy="19" r="2.8" fill="var(--e-accent)" />
      <circle cx="32" cy="32" r="3" fill="var(--e-ink)" />
      <circle cx="32" cy="32" r="1.1" fill="var(--e-card)" />
    </svg>
  );
}

/**
 * #03 Dual contrasting overlapping vinyl discs for Cross-Platform Daily Resonance.
 */
export function DailyMixOverlapEmblem({ className }: EmblemProps) {
  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      className={cn('ts-emblem size-16 select-none', className)}
    >
      <circle cx="40" cy="33" r="16.5" fill="var(--e-card)" stroke="var(--e-ink)" strokeWidth="1.5" />
      <circle cx="40" cy="33" r="11.8" stroke="var(--e-stroke)" strokeWidth="1" />
      <circle cx="40" cy="33" r="5.5" fill="var(--e-surface)" stroke="var(--e-stroke-strong)" strokeWidth="1" />
      <circle cx="40" cy="33" r="1.6" fill="var(--e-ink)" />
      <circle cx="24" cy="31" r="17.5" fill="var(--e-vinyl-fill)" stroke="var(--e-canvas)" strokeWidth="2.2" />
      <circle cx="24" cy="31" r="17" stroke="var(--e-vinyl-rim)" strokeWidth="1" />
      <circle cx="24" cy="31" r="12.8" stroke="var(--e-vinyl-groove)" strokeWidth="0.95" />
      <circle cx="24" cy="31" r="9.3" stroke="var(--e-vinyl-groove)" strokeWidth="0.9" strokeDasharray="10 5" />
      <circle cx="24" cy="31" r="6" fill="var(--e-accent)" />
      <circle cx="24" cy="31" r="1.8" fill="#ffffff" />
    </svg>
  );
}

/**
 * #04 Open U-notch paper record sleeve with a vinyl peeking out for Music Inbox.
 */
export function InboxSleeveEmblem({ className }: EmblemProps) {
  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      className={cn('ts-emblem size-16 select-none', className)}
    >
      <circle cx="32" cy="24.5" r="15.5" fill="var(--e-vinyl-fill)" stroke="var(--e-vinyl-rim)" strokeWidth="1.15" />
      <circle cx="32" cy="24.5" r="11.5" stroke="var(--e-vinyl-groove)" strokeWidth="0.95" />
      <circle cx="32" cy="24.5" r="5.4" fill="var(--e-accent)" />
      <circle cx="32" cy="24.5" r="1.5" fill="#ffffff" />
      <path
        d="M11 32.5C11 30.84 12.34 29.5 14 29.5H24.2C25.2 29.5 26.05 30.15 26.45 31.05C27.45 33.3 29.55 34.8 32 34.8C34.45 34.8 36.55 33.3 37.55 31.05C37.95 30.15 38.8 29.5 39.8 29.5H50C51.66 29.5 53 30.84 53 32.5V51C53 53.21 51.21 55 49 55H15C12.79 55 11 53.21 11 51V32.5Z"
        fill="var(--e-card)"
        stroke="var(--e-ink)"
        strokeWidth="1.55"
        strokeLinejoin="round"
      />
      <line x1="23" y1="43.5" x2="41" y2="43.5" stroke="var(--e-ink)" strokeWidth="1.5" strokeLinecap="round" />
      <line x1="27" y1="48" x2="37" y2="48" stroke="var(--e-stroke-strong)" strokeWidth="1.35" strokeLinecap="round" />
    </svg>
  );
}

/**
 * #05 Stacked archival catalog cards with a spruce approval stamp for Cleared Queue.
 */
export function QueueClearEmblem({ className }: EmblemProps) {
  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      className={cn('ts-emblem size-16 select-none', className)}
    >
      <rect x="17" y="10" width="32" height="38" rx="4.5" fill="var(--e-surface)" stroke="var(--e-stroke-strong)" strokeWidth="1.4" />
      <rect x="13" y="15" width="34" height="39" rx="5" fill="var(--e-card)" stroke="var(--e-ink)" strokeWidth="1.55" />
      <rect x="19" y="23" width="14" height="2.8" rx="1.4" fill="var(--e-ink)" />
      <rect x="19" y="30" width="21" height="2.2" rx="1.1" fill="var(--e-stroke-strong)" />
      <rect x="19" y="36" width="16" height="2.2" rx="1.1" fill="var(--e-stroke)" />
      <rect x="19" y="42" width="11" height="2.2" rx="1.1" fill="var(--e-stroke)" />
      <circle cx="46.5" cy="46.5" r="11" fill="var(--e-canvas)" />
      <circle cx="46.5" cy="46.5" r="8.8" fill="var(--e-success)" />
      <path
        d="M42.8 46.7L45.4 49.3L50.4 44.2"
        stroke="#ffffff"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/**
 * #06 Archival folder with a peeking vinyl record for Local Music Folder.
 */
export function LocalFolderEmblem({ className }: EmblemProps) {
  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      className={cn('ts-emblem size-16 select-none', className)}
    >
      <path
        d="M10 19C10 16.79 11.79 15 14 15H24.2L27.8 19.5H50C52.21 19.5 54 21.29 54 23.5V48C54 50.21 52.21 52 50 52H14C11.79 52 10 50.21 10 48V19Z"
        fill="var(--e-surface)"
        stroke="var(--e-stroke-strong)"
        strokeWidth="1.45"
      />
      <circle cx="40.5" cy="23" r="13" fill="var(--e-vinyl-fill)" stroke="var(--e-vinyl-rim)" strokeWidth="1.15" />
      <circle cx="40.5" cy="23" r="8.8" stroke="var(--e-vinyl-groove)" strokeWidth="0.9" />
      <circle cx="40.5" cy="23" r="4.4" fill="var(--e-accent)" />
      <circle cx="40.5" cy="23" r="1.4" fill="#ffffff" />
      <path
        d="M10 27.5C10 25.84 11.34 24.5 13 24.5H51C52.66 24.5 54 25.84 54 27.5V48C54 50.21 52.21 52 50 52H14C11.79 52 10 50.21 10 48V27.5Z"
        fill="var(--e-card)"
        stroke="var(--e-ink)"
        strokeWidth="1.55"
      />
      <circle cx="17.5" cy="44" r="2.2" fill="var(--e-accent)" />
      <line x1="23.5" y1="44" x2="38" y2="44" stroke="var(--e-ink)" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

/**
 * #07 Staggered dual playlist cards linked by bidirectional sync arcs.
 */
export function SyncRulesEmblem({ className }: EmblemProps) {
  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      className={cn('ts-emblem size-16 select-none', className)}
    >
      <rect x="8" y="11" width="23" height="29" rx="4.5" fill="var(--e-surface)" stroke="var(--e-ink)" strokeWidth="1.45" />
      <circle cx="19.5" cy="21" r="5" fill="var(--e-vinyl-fill)" stroke="var(--e-vinyl-rim)" strokeWidth="0.9" />
      <circle cx="19.5" cy="21" r="1.6" fill="var(--e-label-light)" />
      <line x1="13.5" y1="30.5" x2="25.5" y2="30.5" stroke="var(--e-ink)" strokeWidth="1.45" strokeLinecap="round" />
      <line x1="13.5" y1="34.5" x2="22" y2="34.5" stroke="var(--e-stroke-strong)" strokeWidth="1.3" strokeLinecap="round" />
      <rect x="33" y="24" width="23" height="29" rx="4.5" fill="var(--e-card)" stroke="var(--e-ink)" strokeWidth="1.55" />
      <circle cx="44.5" cy="34" r="5" fill="var(--e-accent)" />
      <circle cx="44.5" cy="34" r="1.6" fill="#ffffff" />
      <line x1="38.5" y1="43.5" x2="50.5" y2="43.5" stroke="var(--e-ink)" strokeWidth="1.45" strokeLinecap="round" />
      <line x1="38.5" y1="47.5" x2="47" y2="47.5" stroke="var(--e-stroke-strong)" strokeWidth="1.3" strokeLinecap="round" />
      <path d="M35.5 14C41.5 14 45.8 16.4 47.4 20.5" stroke="var(--e-accent)" strokeWidth="1.8" strokeLinecap="round" />
      <path d="M44.3 19.9L47.7 21.1L48.7 17.7" stroke="var(--e-accent)" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M28.5 50C22.5 50 18.2 47.6 16.6 43.5" stroke="var(--e-ink)" strokeWidth="1.65" strokeLinecap="round" />
      <path d="M19.7 44.1L16.3 42.9L15.3 46.3" stroke="var(--e-ink)" strokeWidth="1.55" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/**
 * #08 Die-cut 12" vinyl sleeve stack resting on a minimalist gallery shelf line.
 */
export function LibraryShelfEmblem({ className }: EmblemProps) {
  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      className={cn('ts-emblem size-16 select-none', className)}
    >
      <rect x="20" y="10" width="27" height="32" rx="3.5" fill="var(--e-surface)" stroke="var(--e-stroke-strong)" strokeWidth="1.35" />
      <circle cx="43.5" cy="27" r="12" fill="var(--e-vinyl-fill)" stroke="var(--e-vinyl-rim)" strokeWidth="1.1" />
      <circle cx="43.5" cy="27" r="8.2" stroke="var(--e-vinyl-groove)" strokeWidth="0.9" />
      <rect x="12" y="16" width="33" height="34" rx="4" fill="var(--e-card)" stroke="var(--e-ink)" strokeWidth="1.55" />
      <circle cx="28.5" cy="34.5" r="9.5" fill="var(--e-vinyl-fill)" stroke="var(--e-vinyl-rim)" strokeWidth="0.9" />
      <circle cx="28.5" cy="34.5" r="4.2" fill="var(--e-accent)" />
      <circle cx="28.5" cy="34.5" r="1.4" fill="#ffffff" />
      <line x1="17" y1="21.5" x2="25" y2="21.5" stroke="var(--e-ink)" strokeWidth="1.5" strokeLinecap="round" />
      <line x1="9" y1="53.5" x2="55" y2="53.5" stroke="var(--e-ink)" strokeWidth="1.75" strokeLinecap="round" />
    </svg>
  );
}

/**
 * #09 Open camera viewfinder brackets with REC indicator for Video Creator Feed.
 */
export function CreatorBroadcastEmblem({ className }: EmblemProps) {
  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      className={cn('ts-emblem size-16 select-none', className)}
    >
      <rect x="13" y="16" width="38" height="32" rx="4" fill="var(--e-surface)" fillOpacity="0.7" />
      <path d="M10 22V15C10 13.34 11.34 12 13 12H20" stroke="var(--e-ink)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M44 12H51C52.66 12 54 13.34 54 15V22" stroke="var(--e-ink)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M10 42V49C10 50.66 11.34 52 13 52H20" stroke="var(--e-ink)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M44 52H51C52.66 52 54 50.66 54 49V42" stroke="var(--e-ink)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="19" cy="21" r="2.6" fill="var(--e-accent)" />
      <line x1="24" y1="21" x2="31" y2="21" stroke="var(--e-stroke-strong)" strokeWidth="1.4" strokeLinecap="round" />
      <path d="M28 26.5L40 33L28 39.5V26.5Z" fill="var(--e-ink)" stroke="var(--e-ink)" strokeWidth="1.4" strokeLinejoin="round" />
      <line x1="19" y1="44" x2="45" y2="44" stroke="var(--e-stroke)" strokeWidth="1.25" strokeLinecap="round" />
      <line x1="19" y1="44" x2="30" y2="44" stroke="var(--e-accent)" strokeWidth="1.65" strokeLinecap="round" />
    </svg>
  );
}

/**
 * #10 Horizontal tuning band window with vermilion signal cursor for Release Radar.
 */
export function ReleaseRadarEmblem({ className }: EmblemProps) {
  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      className={cn('ts-emblem size-16 select-none', className)}
    >
      <rect x="8" y="20" width="48" height="24" rx="5.5" fill="var(--e-card)" stroke="var(--e-ink)" strokeWidth="1.55" />
      <line x1="13" y1="36.5" x2="51" y2="36.5" stroke="var(--e-stroke)" strokeWidth="1.15" />
      <path
        d="M15.5 36.5V31.5M20.5 36.5V28M25.5 36.5V32.5M30.5 36.5V26.5M35.5 36.5V30.5M40.5 36.5V25.5M45.5 36.5V31M49.5 36.5V33"
        stroke="var(--e-ink)"
        strokeWidth="1.65"
        strokeLinecap="round"
      />
      <line x1="40.5" y1="12.5" x2="40.5" y2="51.5" stroke="var(--e-accent)" strokeWidth="2" strokeLinecap="round" />
      <path d="M37.5 11.5H43.5L40.5 15.2Z" fill="var(--e-accent)" />
      <circle cx="40.5" cy="25.5" r="2.7" fill="var(--e-card)" stroke="var(--e-accent)" strokeWidth="1.8" />
    </svg>
  );
}

/**
 * #11 Frameless vinyl platter with sculpted floating S-tonearm for Daily Discovery.
 */
export function DiscoveryCompassEmblem({ className }: EmblemProps) {
  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      className={cn('ts-emblem size-16 select-none', className)}
    >
      <circle cx="27.5" cy="33" r="20.5" fill="var(--e-vinyl-fill)" stroke="var(--e-vinyl-rim)" strokeWidth="1.2" />
      <circle cx="27.5" cy="33" r="16" stroke="var(--e-vinyl-groove)" strokeWidth="0.95" />
      <circle cx="27.5" cy="33" r="12" stroke="var(--e-vinyl-groove)" strokeWidth="0.9" strokeDasharray="14 6" />
      <circle cx="27.5" cy="33" r="6.8" fill="var(--e-accent)" />
      <circle cx="27.5" cy="33" r="1.8" fill="#ffffff" />
      <circle cx="52" cy="15.5" r="4.6" fill="var(--e-card)" stroke="var(--e-ink)" strokeWidth="1.55" />
      <circle cx="52" cy="15.5" r="1.7" fill="var(--e-ink)" />
      <path d="M52 20.1L50.8 33.8C50.3 38 47.7 41 43.4 42.6" stroke="var(--e-ink)" strokeWidth="2" strokeLinecap="round" />
      <rect
        x="38.2"
        y="40.8"
        width="6.5"
        height="3.5"
        rx="1.2"
        transform="rotate(-24 38.2 40.8)"
        fill="var(--e-card)"
        stroke="var(--e-ink)"
        strokeWidth="1.45"
      />
    </svg>
  );
}

/**
 * #12 Square portrait sleeve with a sliding matte vinyl disc for Artist views.
 */
export function ArtistVinylEmblem({ className }: EmblemProps) {
  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      className={cn('ts-emblem size-16 select-none', className)}
    >
      <circle cx="40.5" cy="32" r="15.5" fill="var(--e-vinyl-fill)" stroke="var(--e-vinyl-rim)" strokeWidth="1.15" />
      <circle cx="40.5" cy="32" r="11.5" stroke="var(--e-vinyl-groove)" strokeWidth="0.95" />
      <circle cx="40.5" cy="32" r="5.5" fill="var(--e-accent)" />
      <circle cx="40.5" cy="32" r="1.5" fill="#ffffff" />
      <rect x="9" y="15" width="33" height="34" rx="4.5" fill="var(--e-card)" stroke="var(--e-ink)" strokeWidth="1.55" />
      <circle cx="25.5" cy="28.5" r="7.5" fill="var(--e-surface)" />
      <circle cx="25.5" cy="26.5" r="2.7" fill="var(--e-ink)" />
      <path d="M20.8 34C21.8 31.6 23.5 30.6 25.5 30.6C27.5 30.6 29.2 31.6 30.2 34" stroke="var(--e-ink)" strokeWidth="1.65" strokeLinecap="round" />
      <line x1="17.5" y1="41.5" x2="33.5" y2="41.5" stroke="var(--e-stroke-strong)" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

/**
 * #13 Clean minimalist analog cassette tape for Ephemeral Archive.
 */
export function EphemeralArchiveEmblem({ className }: EmblemProps) {
  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      className={cn('ts-emblem size-16 select-none', className)}
    >
      <rect x="8" y="16" width="48" height="32" rx="5.5" fill="var(--e-card)" stroke="var(--e-ink)" strokeWidth="1.55" />
      <rect x="13" y="21" width="38" height="3.6" rx="1.8" fill="var(--e-accent)" />
      <rect x="17" y="28.5" width="30" height="9.5" rx="4.75" fill="var(--e-vinyl-fill)" stroke="var(--e-vinyl-rim)" strokeWidth="0.85" />
      <circle cx="23.5" cy="33.25" r="2.7" fill="var(--e-label-light)" />
      <circle cx="40.5" cy="33.25" r="2.7" fill="var(--e-label-light)" />
      <line x1="27.5" y1="33.25" x2="36.5" y2="33.25" stroke="var(--e-vinyl-groove)" strokeWidth="1.2" />
      <path d="M19 48L22 41.5H42L45 48" fill="var(--e-surface)" stroke="var(--e-ink)" strokeWidth="1.45" strokeLinejoin="round" />
      <circle cx="26.5" cy="45" r="1.2" fill="var(--e-ink)" />
      <circle cx="37.5" cy="45" r="1.2" fill="var(--e-ink)" />
    </svg>
  );
}

/**
 * #14 Open 3-channel studio faders without outer box for Smart Dynamic Playlists.
 */
export function SmartFilterEmblem({ className }: EmblemProps) {
  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      className={cn('ts-emblem size-16 select-none', className)}
    >
      <rect x="14.5" y="12" width="3" height="40" rx="1.5" fill="var(--e-track)" />
      <rect x="30.5" y="12" width="3" height="40" rx="1.5" fill="var(--e-track)" />
      <rect x="46.5" y="12" width="3" height="40" rx="1.5" fill="var(--e-track)" />
      <rect x="14.5" y="34" width="3" height="18" rx="1.5" fill="var(--e-ink)" />
      <rect x="30.5" y="23" width="3" height="29" rx="1.5" fill="var(--e-accent)" />
      <rect x="46.5" y="39" width="3" height="13" rx="1.5" fill="var(--e-ink)" />
      <rect x="10.5" y="29.5" width="11" height="6.8" rx="2.2" fill="var(--e-ink)" />
      <line x1="13.5" y1="32.9" x2="18.5" y2="32.9" stroke="var(--e-canvas)" strokeWidth="1.3" strokeLinecap="round" />
      <rect x="26.5" y="19" width="11" height="6.8" rx="2.2" fill="var(--e-accent)" />
      <line x1="29.5" y1="22.4" x2="34.5" y2="22.4" stroke="#ffffff" strokeWidth="1.35" strokeLinecap="round" />
      <rect x="42.5" y="35.5" width="11" height="6.8" rx="2.2" fill="var(--e-card)" stroke="var(--e-ink)" strokeWidth="1.55" />
      <line x1="45.5" y1="38.9" x2="50.5" y2="38.9" stroke="var(--e-ink)" strokeWidth="1.3" strokeLinecap="round" />
    </svg>
  );
}

/**
 * #15 Diagonal 6.35mm audio plugs bridging a vermilion resonance point for Accounts.
 */
export function AccountsLinkEmblem({ className }: EmblemProps) {
  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      className={cn('ts-emblem size-16 select-none', className)}
    >
      <g transform="rotate(-45 32 32)">
        <line x1="7" y1="32" x2="12" y2="32" stroke="var(--e-stroke-strong)" strokeWidth="2" strokeLinecap="round" />
        <rect x="12" y="26.5" width="13.5" height="11" rx="2.8" fill="var(--e-ink)" />
        <line x1="16.5" y1="29.5" x2="16.5" y2="34.5" stroke="var(--e-canvas)" strokeWidth="1.2" strokeLinecap="round" />
        <line x1="25.5" y1="32" x2="29.8" y2="32" stroke="var(--e-ink)" strokeWidth="2.6" strokeLinecap="round" />
        <line x1="52" y1="32" x2="57" y2="32" stroke="var(--e-stroke-strong)" strokeWidth="2" strokeLinecap="round" />
        <rect x="38.5" y="26.5" width="13.5" height="11" rx="2.8" fill="var(--e-card)" stroke="var(--e-ink)" strokeWidth="1.55" />
        <line x1="47.5" y1="29.5" x2="47.5" y2="34.5" stroke="var(--e-ink)" strokeWidth="1.2" strokeLinecap="round" />
        <line x1="34.2" y1="32" x2="38.5" y2="32" stroke="var(--e-ink)" strokeWidth="2.6" strokeLinecap="round" />
      </g>
      <circle cx="32" cy="32" r="2.6" fill="var(--e-accent)" />
      <path d="M23 23A12.5 12.5 0 0 1 28 19.8" stroke="var(--e-accent)" strokeWidth="1.65" strokeLinecap="round" />
      <path d="M41 41A12.5 12.5 0 0 1 36 44.2" stroke="var(--e-accent)" strokeWidth="1.65" strokeLinecap="round" />
    </svg>
  );
}

/**
 * #16 Open vertical timeline spine with active vermilion node for Sync History.
 */
export function HistoryTimelineEmblem({ className }: EmblemProps) {
  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      className={cn('ts-emblem size-16 select-none', className)}
    >
      <line x1="16" y1="15" x2="16" y2="50" stroke="var(--e-stroke-strong)" strokeWidth="1.6" strokeLinecap="round" />
      <circle cx="16" cy="18" r="4.5" fill="var(--e-accent)" />
      <circle cx="16" cy="18" r="1.6" fill="#ffffff" />
      <rect x="25" y="12.5" width="29" height="11" rx="3.5" fill="var(--e-card)" stroke="var(--e-ink)" strokeWidth="1.55" />
      <line x1="30.5" y1="18" x2="48" y2="18" stroke="var(--e-ink)" strokeWidth="1.6" strokeLinecap="round" />
      <circle cx="16" cy="34" r="3.4" fill="var(--e-card)" stroke="var(--e-ink)" strokeWidth="1.6" />
      <rect x="25" y="29" width="24" height="10" rx="3" fill="var(--e-surface)" stroke="var(--e-stroke-strong)" strokeWidth="1.4" />
      <line x1="30.5" y1="34" x2="43" y2="34" stroke="var(--e-ink)" strokeWidth="1.45" strokeLinecap="round" />
      <circle cx="16" cy="48.5" r="2.8" fill="var(--e-stroke-strong)" />
      <line x1="26" y1="48.5" x2="42" y2="48.5" stroke="var(--e-stroke-strong)" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

/**
 * #17 Matte vinyl disc paired with horizontal acoustic telemetry bars for Library & Scrobble Insights.
 */
export function InsightsSpectrumEmblem({ className }: EmblemProps) {
  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      className={cn('ts-emblem size-16 select-none', className)}
    >
      <circle cx="24" cy="32" r="16.5" fill="var(--e-vinyl-fill)" stroke="var(--e-vinyl-rim)" strokeWidth="1.2" />
      <circle cx="24" cy="32" r="12.2" stroke="var(--e-vinyl-groove)" strokeWidth="0.95" />
      <circle cx="24" cy="32" r="8.5" stroke="var(--e-vinyl-groove)" strokeWidth="0.9" strokeDasharray="10 5" />
      <circle cx="24" cy="32" r="5" fill="var(--e-label-light)" />
      <circle cx="24" cy="32" r="1.6" fill="var(--e-vinyl-fill)" />
      <rect x="26" y="13" width="30" height="38" rx="5" fill="var(--e-card)" stroke="var(--e-ink)" strokeWidth="1.55" />
      <rect x="31.5" y="20" width="19" height="3.6" rx="1.8" fill="var(--e-track)" />
      <rect x="31.5" y="20" width="15" height="3.6" rx="1.8" fill="var(--e-accent)" />
      <rect x="31.5" y="28" width="19" height="3.6" rx="1.8" fill="var(--e-track)" />
      <rect x="31.5" y="28" width="18" height="3.6" rx="1.8" fill="var(--e-ink)" />
      <rect x="31.5" y="36" width="19" height="3.6" rx="1.8" fill="var(--e-track)" />
      <rect x="31.5" y="36" width="11.5" height="3.6" rx="1.8" fill="var(--e-ink)" />
      <rect x="31.5" y="43.5" width="19" height="2.4" rx="1.2" fill="var(--e-track)" />
      <rect x="31.5" y="43.5" width="8" height="2.4" rx="1.2" fill="var(--e-stroke-strong)" />
    </svg>
  );
}

/**
 * #18 Filmstrip-header cue sheet for Video Chapter Extraction & Playlist Transfer.
 */
export function ChapterTracklistEmblem({ className }: EmblemProps) {
  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      className={cn('ts-emblem size-16 select-none', className)}
    >
      <rect x="11" y="11" width="42" height="42" rx="5.5" fill="var(--e-card)" stroke="var(--e-ink)" strokeWidth="1.55" />
      <path d="M11 16.5C11 13.46 13.46 11 16.5 11H47.5C50.54 11 53 13.46 53 16.5V21H11V16.5Z" fill="var(--e-ink)" />
      <rect x="16" y="14.7" width="4" height="2.6" rx="0.8" fill="var(--e-canvas)" fillOpacity="0.85" />
      <rect x="24" y="14.7" width="4" height="2.6" rx="0.8" fill="var(--e-canvas)" fillOpacity="0.85" />
      <rect x="32" y="14.7" width="4" height="2.6" rx="0.8" fill="var(--e-canvas)" fillOpacity="0.85" />
      <rect x="40" y="14.7" width="4" height="2.6" rx="0.8" fill="var(--e-canvas)" fillOpacity="0.85" />
      <circle cx="19" cy="29" r="2.3" fill="var(--e-accent)" />
      <line x1="25" y1="29" x2="45" y2="29" stroke="var(--e-ink)" strokeWidth="1.65" strokeLinecap="round" />
      <circle cx="19" cy="37" r="1.9" fill="var(--e-stroke-strong)" />
      <line x1="25" y1="37" x2="41" y2="37" stroke="var(--e-stroke-strong)" strokeWidth="1.5" strokeLinecap="round" />
      <circle cx="19" cy="45" r="1.9" fill="var(--e-stroke)" />
      <line x1="25" y1="45" x2="37" y2="45" stroke="var(--e-stroke)" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

/**
 * #19 Video frame purified into a foreground matte vinyl disc for AI Music Purifier.
 */
export function MusicPurifierEmblem({ className }: EmblemProps) {
  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      className={cn('ts-emblem size-16 select-none', className)}
    >
      <rect x="9" y="12" width="34" height="25" rx="4.5" fill="var(--e-surface)" stroke="var(--e-ink)" strokeWidth="1.45" />
      <path d="M22.5 20.5L29.5 24.5L22.5 28.5V20.5Z" fill="var(--e-stroke-strong)" />
      <circle cx="38" cy="37" r="16" fill="var(--e-vinyl-fill)" stroke="var(--e-canvas)" strokeWidth="2.2" />
      <circle cx="38" cy="37" r="15.4" stroke="var(--e-vinyl-rim)" strokeWidth="1" />
      <circle cx="38" cy="37" r="11.5" stroke="var(--e-vinyl-groove)" strokeWidth="0.95" />
      <circle cx="38" cy="37" r="5.6" fill="var(--e-accent)" />
      <circle cx="38" cy="37" r="1.6" fill="#ffffff" />
      <path d="M51 11.5Q51 16.5 56 16.5Q51 16.5 51 21.5Q51 16.5 46 16.5Q51 16.5 51 11.5Z" fill="var(--e-accent)" />
    </svg>
  );
}

/**
 * #20 Minimalist loupe over quiet vinyl grooves for Search / Empty Lookup states.
 */
export function SearchEmptyEmblem({ className }: EmblemProps) {
  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      className={cn('ts-emblem size-16 select-none', className)}
    >
      <line x1="40.5" y1="40.5" x2="52" y2="52" stroke="var(--e-ink)" strokeWidth="4.5" strokeLinecap="round" />
      <line x1="47.5" y1="47.5" x2="52" y2="52" stroke="var(--e-accent)" strokeWidth="4.5" strokeLinecap="round" />
      <circle cx="28" cy="28" r="17" fill="var(--e-card)" stroke="var(--e-ink)" strokeWidth="1.75" />
      <path d="M18.5 25A10 10 0 0 1 32 18.8" stroke="var(--e-stroke-strong)" strokeWidth="1.35" strokeLinecap="round" />
      <path d="M22.5 34.5A8.5 8.5 0 0 0 36 29.5" stroke="var(--e-stroke)" strokeWidth="1.25" strokeLinecap="round" />
      <circle cx="28" cy="28" r="2.6" fill="var(--e-surface)" stroke="var(--e-stroke-strong)" strokeWidth="1.3" />
    </svg>
  );
}
