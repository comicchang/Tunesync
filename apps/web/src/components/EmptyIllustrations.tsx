import { useId } from 'react';
import { cn } from './ui';

interface EmblemProps {
  className?: string;
}

/**
 * Shared studio material gradients & subtle grounding shadow for tactile industrial
 * miniature emblems (Braun / Teenage Engineering / record-store hardware language).
 */
function StudioDefs({ uid }: { uid: string }) {
  return (
    <defs>
      {/* Brushed warm aluminum / gallery housing */}
      <linearGradient id={`${uid}-metal`} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#fcfbf8" />
        <stop offset="100%" stopColor="#e6e2d9" />
      </linearGradient>
      {/* Matte charcoal / vinyl body */}
      <linearGradient id={`${uid}-dark`} x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stopColor="#35322f" />
        <stop offset="55%" stopColor="#1d1b1a" />
        <stop offset="100%" stopColor="#121110" />
      </linearGradient>
      {/* Walnut wood */}
      <linearGradient id={`${uid}-wood`} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#c79563" />
        <stop offset="100%" stopColor="#8d5f35" />
      </linearGradient>
      {/* Studio vermilion accent */}
      <linearGradient id={`${uid}-accent`} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#e86a3a" />
        <stop offset="100%" stopColor="#c4471b" />
      </linearGradient>
      {/* Warm ochre gold */}
      <linearGradient id={`${uid}-gold`} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#e5ad55" />
        <stop offset="100%" stopColor="#bf832c" />
      </linearGradient>
      {/* Muted spruce green */}
      <linearGradient id={`${uid}-spruce`} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#3e826b" />
        <stop offset="100%" stopColor="#265948" />
      </linearGradient>
      {/* Cream paper / VU dial */}
      <linearGradient id={`${uid}-paper`} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#fffdf8" />
        <stop offset="100%" stopColor="#f0eadc" />
      </linearGradient>
    </defs>
  );
}

/**
 * #01 Pressed 12" vinyl record with subtle groove sheen and a spruce verified seal.
 * Used for healthy library & clean audit empty states.
 */
export function HealthyLibraryEmblem({ className }: EmblemProps) {
  const uid = useId();
  return (
    <svg
      viewBox="0 0 80 80"
      fill="none"
      aria-hidden="true"
      className={cn('size-20 select-none', className)}
    >
      <StudioDefs uid={uid} />
      <ellipse cx="38" cy="68" rx="23" ry="4.5" fill="#1c1917" fillOpacity="0.1" />
      {/* Grooved Vinyl Disc */}
      <circle cx="37" cy="39" r="26" fill={`url(#${uid}-dark)`} stroke="#44403c" strokeWidth="1" />
      <circle cx="37" cy="39" r="21.5" stroke="#ffffff" strokeOpacity="0.09" strokeWidth="0.9" />
      <circle cx="37" cy="39" r="17.5" stroke="#ffffff" strokeOpacity="0.08" strokeWidth="0.9" />
      <circle cx="37" cy="39" r="13.5" stroke="#ffffff" strokeOpacity="0.08" strokeWidth="0.9" />
      {/* Subtle diagonal specular sheen */}
      <path d="M22 20L32 32M42 46L52 58" stroke="#ffffff" strokeOpacity="0.08" strokeWidth="5" strokeLinecap="round" />
      {/* Cream center label */}
      <circle cx="37" cy="39" r="9.5" fill={`url(#${uid}-paper)`} stroke="#1c1917" strokeWidth="1" />
      <circle cx="37" cy="39" r="6.5" stroke="#d6cfc2" strokeWidth="0.7" />
      <circle cx="37" cy="39" r="2.2" fill="#292524" />
      {/* Spruce verified seal */}
      <circle cx="57" cy="56" r="12.5" fill="#ffffff" className="dark:fill-zinc-900" />
      <circle cx="57" cy="56" r="10.2" fill={`url(#${uid}-spruce)`} />
      <path
        d="M52.5 56.2L55.6 59.3L61.8 53"
        stroke="#ffffff"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/**
 * #02 Compact Hi-Fi inspection dial gauge for first-time dead-track scan.
 */
export function RadarScanEmblem({ className }: EmblemProps) {
  const uid = useId();
  return (
    <svg
      viewBox="0 0 80 80"
      fill="none"
      aria-hidden="true"
      className={cn('size-20 select-none', className)}
    >
      <StudioDefs uid={uid} />
      <ellipse cx="40" cy="69" rx="22" ry="4" fill="#1c1917" fillOpacity="0.1" />
      {/* Brushed aluminum bezel */}
      <circle cx="40" cy="40" r="26" fill={`url(#${uid}-metal)`} stroke="#cbc5b9" strokeWidth="1.2" />
      {/* Charcoal meter face */}
      <circle cx="40" cy="40" r="21.5" fill={`url(#${uid}-dark)`} />
      {/* Precision calibration rings */}
      <circle cx="40" cy="40" r="15.5" stroke="#ffffff" strokeOpacity="0.14" strokeWidth="1" strokeDasharray="2.5 3.5" />
      <circle cx="40" cy="40" r="9" stroke="#ffffff" strokeOpacity="0.12" strokeWidth="0.9" />
      {/* Cardinal tick marks */}
      <path d="M40 20.5V24M40 56V59.5M20.5 40H24M56 40H59.5" stroke="#a8a29e" strokeWidth="1.3" strokeLinecap="round" />
      {/* Warm vermilion calibration needle */}
      <line x1="40" y1="40" x2="52" y2="27.5" stroke={`url(#${uid}-accent)`} strokeWidth="2.2" strokeLinecap="round" />
      <circle cx="52" cy="27.5" r="2.2" fill="#e86a3a" />
      {/* Center pivot cap */}
      <circle cx="40" cy="40" r="4" fill={`url(#${uid}-metal)`} stroke="#1c1917" strokeWidth="1" />
      <circle cx="40" cy="40" r="1.4" fill="#d85a2b" />
    </svg>
  );
}

/**
 * #03 Dual overlapping 7" vinyl pressings for Cross-Platform Daily Resonance.
 */
export function DailyMixOverlapEmblem({ className }: EmblemProps) {
  const uid = useId();
  return (
    <svg
      viewBox="0 0 80 80"
      fill="none"
      aria-hidden="true"
      className={cn('size-20 select-none', className)}
    >
      <StudioDefs uid={uid} />
      <ellipse cx="40" cy="67" rx="26" ry="4.5" fill="#1c1917" fillOpacity="0.1" />
      {/* Back right disc (warm gold label) */}
      <circle cx="50" cy="41" r="20" fill={`url(#${uid}-dark)`} stroke="#44403c" strokeWidth="1" />
      <circle cx="50" cy="41" r="15.5" stroke="#ffffff" strokeOpacity="0.1" strokeWidth="0.8" />
      <circle cx="50" cy="41" r="7.5" fill={`url(#${uid}-gold)`} stroke="#1c1917" strokeWidth="1" />
      <circle cx="50" cy="41" r="2" fill="#1c1917" />
      {/* Front left disc (vermilion label) */}
      <circle cx="30" cy="39" r="21" fill={`url(#${uid}-dark)`} stroke="#57534e" strokeWidth="1.2" />
      <circle cx="30" cy="39" r="16.5" stroke="#ffffff" strokeOpacity="0.1" strokeWidth="0.9" />
      <circle cx="30" cy="39" r="12.5" stroke="#ffffff" strokeOpacity="0.08" strokeWidth="0.9" />
      <circle cx="30" cy="39" r="8" fill={`url(#${uid}-accent)`} stroke="#1c1917" strokeWidth="1" />
      <circle cx="30" cy="39" r="2.2" fill="#fcfbf8" />
    </svg>
  );
}

/**
 * #04 Open record-store sleeve tray with a vinyl peeking out for Music Inbox.
 */
export function InboxSleeveEmblem({ className }: EmblemProps) {
  const uid = useId();
  return (
    <svg
      viewBox="0 0 80 80"
      fill="none"
      aria-hidden="true"
      className={cn('size-20 select-none', className)}
    >
      <StudioDefs uid={uid} />
      <ellipse cx="40" cy="69" rx="25" ry="4" fill="#1c1917" fillOpacity="0.1" />
      {/* Back sleeve lip */}
      <rect x="16" y="25" width="48" height="39" rx="6" fill="#d8d3c8" stroke="#bfb9ac" strokeWidth="1" />
      {/* Peeking vinyl disc */}
      <circle cx="40" cy="31" r="18" fill={`url(#${uid}-dark)`} stroke="#44403c" strokeWidth="1" />
      <circle cx="40" cy="31" r="13.5" stroke="#ffffff" strokeOpacity="0.1" strokeWidth="0.9" />
      <circle cx="40" cy="31" r="6.8" fill={`url(#${uid}-accent)`} />
      <circle cx="40" cy="31" r="1.8" fill="#fcfbf8" />
      {/* Front pocket tray */}
      <path
        d="M14 38C14 35.8 15.8 34 18 34H30.5C31.8 34 32.8 34.8 33.4 35.9C34.7 38.3 37.2 39.8 40 39.8C42.8 39.8 45.3 38.3 46.6 35.9C47.2 34.8 48.2 34 49.5 34H62C64.2 34 66 35.8 66 38V59C66 62.3 63.3 65 60 65H20C16.7 65 14 62.3 14 59V38Z"
        fill={`url(#${uid}-metal)`}
        stroke="#c5bfb2"
        strokeWidth="1.2"
      />
      {/* Embossed label slot */}
      <rect x="29" y="48" width="22" height="7" rx="2" fill={`url(#${uid}-paper)`} stroke="#d1cabd" strokeWidth="0.9" />
      <line x1="34" y1="51.5" x2="46" y2="51.5" stroke="#78716c" strokeWidth="1.3" strokeLinecap="round" />
    </svg>
  );
}

/**
 * #05 Neat archival review cards with a spruce approval stamp for Cleared Queue.
 */
export function QueueClearEmblem({ className }: EmblemProps) {
  const uid = useId();
  return (
    <svg
      viewBox="0 0 80 80"
      fill="none"
      aria-hidden="true"
      className={cn('size-20 select-none', className)}
    >
      <StudioDefs uid={uid} />
      <ellipse cx="40" cy="68" rx="23" ry="4" fill="#1c1917" fillOpacity="0.09" />
      {/* Stacked archival cards */}
      <rect x="22" y="15" width="36" height="44" rx="5" fill="#e7e3da" stroke="#cfc9bc" strokeWidth="1" />
      <rect x="18" y="20" width="44" height="44" rx="6" fill={`url(#${uid}-metal)`} stroke="#c8c2b5" strokeWidth="1.2" />
      {/* Crisp index lines */}
      <rect x="25" y="29" width="16" height="3.2" rx="1.6" fill="#57534e" />
      <rect x="25" y="37" width="26" height="2.4" rx="1.2" fill="#a8a29e" />
      <rect x="25" y="44" width="20" height="2.4" rx="1.2" fill="#c7c2b8" />
      {/* Spruce cleared stamp */}
      <circle cx="56" cy="54" r="12" fill="#ffffff" className="dark:fill-zinc-900" />
      <circle cx="56" cy="54" r="9.8" fill={`url(#${uid}-spruce)`} />
      <path
        d="M51.8 54.2L54.7 57.1L60.4 51.4"
        stroke="#ffffff"
        strokeWidth="2.1"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/**
 * #06 Brushed-aluminum external audio drive with warm status LED for Local Music Folder.
 */
export function LocalFolderEmblem({ className }: EmblemProps) {
  const uid = useId();
  return (
    <svg
      viewBox="0 0 80 80"
      fill="none"
      aria-hidden="true"
      className={cn('size-20 select-none', className)}
    >
      <StudioDefs uid={uid} />
      <ellipse cx="40" cy="67" rx="27" ry="4" fill="#1c1917" fillOpacity="0.1" />
      {/* Rear peeking disc */}
      <circle cx="52" cy="31" r="14" fill={`url(#${uid}-dark)`} stroke="#44403c" strokeWidth="1" />
      <circle cx="52" cy="31" r="5" fill={`url(#${uid}-gold)`} />
      {/* Brushed aluminum enclosure */}
      <path
        d="M14 26C14 23.2 16.2 21 19 21H32.5L37 26.5H61C63.8 26.5 66 28.7 66 31.5V58C66 60.8 63.8 63 61 63H19C16.2 63 14 60.8 14 58V26Z"
        fill={`url(#${uid}-metal)`}
        stroke="#c5bfb2"
        strokeWidth="1.2"
      />
      {/* Recessed front faceplate strip */}
      <rect x="20" y="47" width="40" height="9" rx="3" fill={`url(#${uid}-dark)`} />
      <rect x="25" y="50.5" width="18" height="2" rx="1" fill="#57534e" />
      <circle cx="53.5" cy="51.5" r="2.2" fill={`url(#${uid}-accent)`} />
    </svg>
  );
}

/**
 * #07 Miniature Reel-to-Reel Studio Tape Deck for Cross-Platform Sync Rules.
 */
export function SyncRulesEmblem({ className }: EmblemProps) {
  const uid = useId();
  return (
    <svg
      viewBox="0 0 80 80"
      fill="none"
      aria-hidden="true"
      className={cn('size-20 select-none', className)}
    >
      <StudioDefs uid={uid} />
      <ellipse cx="40" cy="69" rx="28" ry="4" fill="#1c1917" fillOpacity="0.1" />
      {/* Aluminum deck chassis */}
      <rect x="11" y="16" width="58" height="48" rx="9" fill={`url(#${uid}-metal)`} stroke="#c4beb1" strokeWidth="1.3" />
      {/* Lower control fascia */}
      <path d="M11 49H69V55C69 60 65 64 60 64H20C15 64 11 60 11 55V49Z" fill={`url(#${uid}-dark)`} />
      {/* Left & Right Tape Reels */}
      <circle cx="27" cy="33" r="11.5" fill={`url(#${uid}-dark)`} stroke="#57534e" strokeWidth="1" />
      <circle cx="27" cy="33" r="4.2" fill={`url(#${uid}-metal)`} />
      <circle cx="27" cy="33" r="1.4" fill="#1c1917" />
      <circle cx="53" cy="33" r="11.5" fill={`url(#${uid}-dark)`} stroke="#57534e" strokeWidth="1" />
      <circle cx="53" cy="33" r="4.2" fill={`url(#${uid}-metal)`} />
      <circle cx="53" cy="33" r="1.4" fill="#1c1917" />
      {/* Magnetic tape path connecting reels */}
      <path d="M27 44.5H53" stroke="#d85a2b" strokeWidth="1.6" strokeLinecap="round" />
      {/* Transport keys on bottom fascia */}
      <rect x="20" y="54.5" width="9" height="4" rx="1.5" fill="#57534e" />
      <rect x="32" y="54.5" width="9" height="4" rx="1.5" fill="#78716c" />
      <circle cx="57" cy="56.5" r="2.6" fill={`url(#${uid}-accent)`} />
    </svg>
  );
}

/**
 * #08 Miniature walnut vinyl crate holding upright album sleeves for Library / Albums.
 */
export function LibraryShelfEmblem({ className }: EmblemProps) {
  const uid = useId();
  return (
    <svg
      viewBox="0 0 80 80"
      fill="none"
      aria-hidden="true"
      className={cn('size-20 select-none', className)}
    >
      <StudioDefs uid={uid} />
      <ellipse cx="40" cy="69" rx="27" ry="4" fill="#1c1917" fillOpacity="0.11" />
      {/* Back upright sleeves */}
      <rect x="18" y="19" width="24" height="30" rx="3" fill={`url(#${uid}-paper)`} stroke="#cdc6b9" strokeWidth="1.1" />
      <circle cx="48" cy="29" r="12" fill={`url(#${uid}-dark)`} stroke="#44403c" strokeWidth="1" />
      <circle cx="48" cy="29" r="4.4" fill={`url(#${uid}-accent)`} />
      <rect x="30" y="15" width="26" height="34" rx="3.5" fill={`url(#${uid}-dark)`} stroke="#57534e" strokeWidth="1" />
      <rect x="34" y="20" width="12" height="3" rx="1.5" fill="#e5ad55" />
      <rect x="34" y="25" width="16" height="2" rx="1" fill="#a8a29e" fillOpacity="0.7" />
      {/* Front walnut wooden crate */}
      <path
        d="M12 40C12 38.3 13.3 37 15 37H65C66.7 37 68 38.3 68 40V60C68 62.8 65.8 65 63 65H17C14.2 65 12 62.8 12 60V40Z"
        fill={`url(#${uid}-wood)`}
        stroke="#784f2a"
        strokeWidth="1.2"
      />
      {/* Crate slat lines */}
      <line x1="13" y1="47" x2="67" y2="47" stroke="#6f4724" strokeOpacity="0.45" strokeWidth="1" />
      <line x1="13" y1="56" x2="67" y2="56" stroke="#6f4724" strokeOpacity="0.45" strokeWidth="1" />
      {/* Brass nameplate */}
      <rect x="30" y="43" width="20" height="8" rx="2" fill={`url(#${uid}-paper)`} stroke="#784f2a" strokeWidth="0.9" />
      <line x1="34" y1="47" x2="46" y2="47" stroke="#57534e" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  );
}

/**
 * #09 Compact retro broadcast receiver / monitor for Video Creator Feed.
 */
export function CreatorBroadcastEmblem({ className }: EmblemProps) {
  const uid = useId();
  return (
    <svg
      viewBox="0 0 80 80"
      fill="none"
      aria-hidden="true"
      className={cn('size-20 select-none', className)}
    >
      <StudioDefs uid={uid} />
      <ellipse cx="40" cy="69" rx="26" ry="4" fill="#1c1917" fillOpacity="0.1" />
      {/* Metal body */}
      <rect x="12" y="19" width="56" height="44" rx="9" fill={`url(#${uid}-metal)`} stroke="#c4beb1" strokeWidth="1.3" />
      {/* Dark viewfinder screen */}
      <rect x="18" y="25" width="31" height="25" rx="5" fill={`url(#${uid}-dark)`} />
      {/* Play triangle inside viewfinder */}
      <path d="M31 32.5L40 37.5L31 42.5V32.5Z" fill="#faf9f6" />
      {/* Live tally dot */}
      <circle cx="23" cy="29.5" r="2" fill={`url(#${uid}-accent)`} />
      {/* Right speaker grille + rotary dial */}
      <circle cx="58.5" cy="31" r="4.8" fill={`url(#${uid}-dark)`} stroke="#57534e" strokeWidth="1" />
      <line x1="58.5" y1="31" x2="61" y2="28.5" stroke="#e86a3a" strokeWidth="1.4" strokeLinecap="round" />
      <circle cx="56" cy="43" r="1.2" fill="#78716c" />
      <circle cx="61" cy="43" r="1.2" fill="#78716c" />
      <circle cx="56" cy="48" r="1.2" fill="#78716c" />
      <circle cx="61" cy="48" r="1.2" fill="#78716c" />
      {/* Bottom trim bar */}
      <rect x="18" y="54.5" width="44" height="3" rx="1.5" fill="#d6d0c4" />
    </svg>
  );
}

/**
 * #10 Vintage shortwave glass tuning window for Release Radar.
 */
export function ReleaseRadarEmblem({ className }: EmblemProps) {
  const uid = useId();
  return (
    <svg
      viewBox="0 0 80 80"
      fill="none"
      aria-hidden="true"
      className={cn('size-20 select-none', className)}
    >
      <StudioDefs uid={uid} />
      <ellipse cx="40" cy="67" rx="28" ry="4" fill="#1c1917" fillOpacity="0.1" />
      {/* Matte spruce-charcoal receiver chassis */}
      <rect x="10" y="22" width="60" height="38" rx="8" fill={`url(#${uid}-dark)`} stroke="#44403c" strokeWidth="1.2" />
      {/* Recessed glass tuning dial */}
      <rect x="16" y="28" width="34" height="19" rx="4" fill="#101815" stroke="#364a42" strokeWidth="1" />
      {/* Graduation ticks */}
      <path d="M20 40H46" stroke="#4d685e" strokeWidth="1" />
      <path d="M22 36V40M27 37.5V40M32 35V40M37 37.5V40M42 36V40" stroke="#9db5ac" strokeWidth="1.1" strokeLinecap="round" />
      {/* Vermilion tuning cursor needle */}
      <line x1="35" y1="30" x2="35" y2="45" stroke="#e86a3a" strokeWidth="1.8" strokeLinecap="round" />
      {/* Brushed metal flywheel knob */}
      <circle cx="60" cy="41" r="7" fill={`url(#${uid}-metal)`} stroke="#57534e" strokeWidth="1" />
      <circle cx="60" cy="41" r="2" fill="#292524" />
      {/* Bottom status LED */}
      <rect x="16" y="52" width="14" height="2.6" rx="1.3" fill="#3e826b" />
    </svg>
  );
}

/**
 * #11 Top-down minimalist turntable plinth for Daily Discovery.
 */
export function DiscoveryCompassEmblem({ className }: EmblemProps) {
  const uid = useId();
  return (
    <svg
      viewBox="0 0 80 80"
      fill="none"
      aria-hidden="true"
      className={cn('size-20 select-none', className)}
    >
      <StudioDefs uid={uid} />
      <ellipse cx="40" cy="69" rx="28" ry="4" fill="#1c1917" fillOpacity="0.1" />
      {/* Plinth */}
      <rect x="11" y="16" width="58" height="48" rx="9" fill={`url(#${uid}-metal)`} stroke="#c4beb1" strokeWidth="1.3" />
      {/* Turntable platter */}
      <circle cx="34" cy="40" r="18" fill={`url(#${uid}-dark)`} stroke="#57534e" strokeWidth="1" />
      <circle cx="34" cy="40" r="13.5" stroke="#ffffff" strokeOpacity="0.1" strokeWidth="0.8" />
      <circle cx="34" cy="40" r="6.5" fill={`url(#${uid}-accent)`} />
      <circle cx="34" cy="40" r="1.8" fill="#faf9f6" />
      {/* Gimbal & sculpted S-tonearm */}
      <circle cx="59" cy="26" r="4.5" fill={`url(#${uid}-dark)`} stroke="#78716c" strokeWidth="1" />
      <path d="M59 26L56 44C55.5 47 53 49 49.5 50.5" stroke="#57534e" strokeWidth="2.2" strokeLinecap="round" />
      <rect x="46.5" y="48.8" width="5.5" height="3.2" rx="1" transform="rotate(-18 46.5 48.8)" fill="#1c1917" />
      {/* Start/Stop micro button */}
      <circle cx="59" cy="54" r="3.5" fill={`url(#${uid}-dark)`} />
      <circle cx="59" cy="54" r="1.3" fill="#e86a3a" />
    </svg>
  );
}

/**
 * #12 7" single record sleeve & peeking disc for Artist Affinity.
 */
export function ArtistVinylEmblem({ className }: EmblemProps) {
  const uid = useId();
  return (
    <svg
      viewBox="0 0 80 80"
      fill="none"
      aria-hidden="true"
      className={cn('size-20 select-none', className)}
    >
      <StudioDefs uid={uid} />
      <ellipse cx="40" cy="68" rx="25" ry="4" fill="#1c1917" fillOpacity="0.1" />
      {/* Peeking vinyl disc on right */}
      <circle cx="50" cy="40" r="19" fill={`url(#${uid}-dark)`} stroke="#44403c" strokeWidth="1" />
      <circle cx="50" cy="40" r="14.5" stroke="#ffffff" strokeOpacity="0.1" strokeWidth="0.9" />
      <circle cx="50" cy="40" r="6.8" fill={`url(#${uid}-gold)`} />
      {/* Square front paper sleeve */}
      <rect x="13" y="19" width="40" height="42" rx="5" fill={`url(#${uid}-metal)`} stroke="#c4beb1" strokeWidth="1.2" />
      {/* Minimalist artist medallion inside sleeve */}
      <circle cx="33" cy="36" r="9.5" fill={`url(#${uid}-paper)`} stroke="#d4cec2" strokeWidth="1" />
      <circle cx="33" cy="33.2" r="3" fill="#57534e" />
      <path d="M27.8 41.5C28.8 38.8 30.7 37.5 33 37.5C35.3 37.5 37.2 38.8 38.2 41.5" stroke="#57534e" strokeWidth="1.8" strokeLinecap="round" />
      <rect x="23" y="51" width="20" height="2.6" rx="1.3" fill="#a8a29e" />
    </svg>
  );
}

/**
 * #13 Smoked cassette tape with cream paper J-card label for Ephemeral Archive.
 */
export function EphemeralArchiveEmblem({ className }: EmblemProps) {
  const uid = useId();
  return (
    <svg
      viewBox="0 0 80 80"
      fill="none"
      aria-hidden="true"
      className={cn('size-20 select-none', className)}
    >
      <StudioDefs uid={uid} />
      <ellipse cx="40" cy="67" rx="28" ry="4" fill="#1c1917" fillOpacity="0.11" />
      {/* Smoked charcoal cassette shell */}
      <rect x="10" y="21" width="60" height="39" rx="7" fill={`url(#${uid}-dark)`} stroke="#44403c" strokeWidth="1.2" />
      {/* Cream sticker label */}
      <rect x="16" y="26" width="48" height="19" rx="3" fill={`url(#${uid}-paper)`} />
      {/* Vermilion accent stripe */}
      <rect x="16" y="26" width="48" height="4.5" rx="2" fill={`url(#${uid}-accent)`} />
      {/* Window cutout with twin tape reels */}
      <rect x="23" y="34.5" width="34" height="8" rx="4" fill="#232120" />
      <circle cx="30" cy="38.5" r="2.8" fill="#e7e3da" />
      <circle cx="50" cy="38.5" r="2.8" fill="#e7e3da" />
      {/* Bottom trapezoid */}
      <path d="M23 60L26.5 52H53.5L57 60H23Z" fill="#2c2927" stroke="#44403c" strokeWidth="0.9" />
      <circle cx="31" cy="56" r="1.4" fill="#a8a29e" />
      <circle cx="49" cy="56" r="1.4" fill="#a8a29e" />
    </svg>
  );
}

/**
 * #14 Tactile 3-channel brushed-aluminum mixing fader module for Smart Dynamic Playlists.
 */
export function SmartFilterEmblem({ className }: EmblemProps) {
  const uid = useId();
  return (
    <svg
      viewBox="0 0 80 80"
      fill="none"
      aria-hidden="true"
      className={cn('size-20 select-none', className)}
    >
      <StudioDefs uid={uid} />
      <ellipse cx="40" cy="69" rx="27" ry="4" fill="#1c1917" fillOpacity="0.1" />
      {/* Machined aluminum module body */}
      <rect x="12" y="15" width="56" height="49" rx="10" fill={`url(#${uid}-metal)`} stroke="#c4beb1" strokeWidth="1.3" />
      {/* Corner micro-screws */}
      <circle cx="17.5" cy="20.5" r="1.3" fill="#a8a29e" />
      <circle cx="62.5" cy="20.5" r="1.3" fill="#a8a29e" />
      <circle cx="17.5" cy="58.5" r="1.3" fill="#a8a29e" />
      <circle cx="62.5" cy="58.5" r="1.3" fill="#a8a29e" />
      {/* Recessed fader slots */}
      <rect x="24" y="23" width="3.5" height="33" rx="1.75" fill="#292524" fillOpacity="0.18" />
      <rect x="38.25" y="23" width="3.5" height="33" rx="1.75" fill="#292524" fillOpacity="0.18" />
      <rect x="52.5" y="23" width="3.5" height="33" rx="1.75" fill="#292524" fillOpacity="0.18" />
      {/* Active level fills */}
      <rect x="24" y="38" width="3.5" height="18" rx="1.75" fill="#44403c" />
      <rect x="38.25" y="30" width="3.5" height="26" rx="1.75" fill={`url(#${uid}-accent)`} />
      <rect x="52.5" y="44" width="3.5" height="12" rx="1.75" fill="#44403c" />
      {/* Sculpted fader caps */}
      <rect x="20" y="34.5" width="11.5" height="6.5" rx="2" fill={`url(#${uid}-dark)`} />
      <line x1="22.5" y1="37.75" x2="29" y2="37.75" stroke="#faf9f6" strokeWidth="1.2" strokeLinecap="round" />
      <rect x="34.25" y="26.5" width="11.5" height="6.5" rx="2" fill={`url(#${uid}-accent)`} />
      <line x1="36.75" y1="29.75" x2="43.25" y2="29.75" stroke="#ffffff" strokeWidth="1.3" strokeLinecap="round" />
      <rect x="48.5" y="40.5" width="11.5" height="6.5" rx="2" fill={`url(#${uid}-dark)`} />
      <line x1="51" y1="43.75" x2="57.5" y2="43.75" stroke="#faf9f6" strokeWidth="1.2" strokeLinecap="round" />
    </svg>
  );
}

/**
 * #15 Studio dual audio patchbay jacks bridged by a braided vermilion patch cable.
 */
export function AccountsLinkEmblem({ className }: EmblemProps) {
  const uid = useId();
  return (
    <svg
      viewBox="0 0 80 80"
      fill="none"
      aria-hidden="true"
      className={cn('size-20 select-none', className)}
    >
      <StudioDefs uid={uid} />
      <ellipse cx="40" cy="68" rx="27" ry="4" fill="#1c1917" fillOpacity="0.1" />
      {/* Patchbay plate */}
      <rect x="11" y="20" width="58" height="40" rx="9" fill={`url(#${uid}-metal)`} stroke="#c4beb1" strokeWidth="1.3" />
      {/* Left 6.35mm Jack */}
      <circle cx="26" cy="40" r="9.5" fill="#ded9ce" stroke="#b5afa2" strokeWidth="1.1" />
      <circle cx="26" cy="40" r="5.5" fill={`url(#${uid}-dark)`} />
      {/* Right 6.35mm Jack */}
      <circle cx="54" cy="40" r="9.5" fill="#ded9ce" stroke="#b5afa2" strokeWidth="1.1" />
      <circle cx="54" cy="40" r="5.5" fill={`url(#${uid}-dark)`} />
      {/* Vermilion braided patch cable connecting both jacks */}
      <path
        d="M26 40C26 24 54 24 54 40"
        stroke={`url(#${uid}-accent)`}
        strokeWidth="3.6"
        strokeLinecap="round"
      />
      <circle cx="26" cy="40" r="2.6" fill="#fcfbf8" />
      <circle cx="54" cy="40" r="2.6" fill="#fcfbf8" />
    </svg>
  );
}

/**
 * #16 Mechanical studio tape counter for Sync History & Timeline.
 */
export function HistoryTimelineEmblem({ className }: EmblemProps) {
  const uid = useId();
  return (
    <svg
      viewBox="0 0 80 80"
      fill="none"
      aria-hidden="true"
      className={cn('size-20 select-none', className)}
    >
      <StudioDefs uid={uid} />
      <ellipse cx="40" cy="67" rx="27" ry="4" fill="#1c1917" fillOpacity="0.1" />
      {/* Housing */}
      <rect x="10" y="23" width="60" height="35" rx="8" fill={`url(#${uid}-metal)`} stroke="#c4beb1" strokeWidth="1.3" />
      {/* Recessed counter window */}
      <rect x="16" y="29" width="38" height="23" rx="4.5" fill={`url(#${uid}-dark)`} />
      {/* Three mechanical digit drums */}
      <rect x="20" y="33" width="8.5" height="15" rx="2" fill={`url(#${uid}-paper)`} />
      <rect x="30.75" y="33" width="8.5" height="15" rx="2" fill={`url(#${uid}-paper)`} />
      <rect x="41.5" y="33" width="8.5" height="15" rx="2" fill={`url(#${uid}-paper)`} />
      {/* Minimalist drum bars */}
      <rect x="22.5" y="39.5" width="3.5" height="2" rx="1" fill="#57534e" />
      <rect x="33.25" y="37" width="3.5" height="7" rx="1" fill="#1c1917" />
      <rect x="44" y="38.5" width="3.5" height="4" rx="1" fill="#c84d20" />
      {/* Reset push button */}
      <rect x="58" y="34" width="6.5" height="13" rx="3" fill={`url(#${uid}-accent)`} />
    </svg>
  );
}

/**
 * #17 Analog Hi-Fi VU Pointer Meter for Library Insights & Scrobble Analytics.
 */
export function InsightsSpectrumEmblem({ className }: EmblemProps) {
  const uid = useId();
  return (
    <svg
      viewBox="0 0 80 80"
      fill="none"
      aria-hidden="true"
      className={cn('size-20 select-none', className)}
    >
      <StudioDefs uid={uid} />
      <ellipse cx="40" cy="68" rx="28" ry="4" fill="#1c1917" fillOpacity="0.1" />
      {/* Charcoal outer bezel */}
      <rect x="10" y="19" width="60" height="42" rx="8" fill={`url(#${uid}-dark)`} stroke="#44403c" strokeWidth="1.2" />
      {/* Warm cream backlit VU window */}
      <rect x="15" y="24" width="50" height="31" rx="4.5" fill={`url(#${uid}-paper)`} />
      {/* Scale arc (neutral + vermilion peak zone) */}
      <path d="M22 45A22 22 0 0 1 46 31" stroke="#57534e" strokeWidth="1.5" strokeLinecap="round" />
      <path d="M48 31.3A22 22 0 0 1 58 45" stroke="#d85a2b" strokeWidth="2.2" strokeLinecap="round" />
      {/* Needle pivoting from bottom center */}
      <line x1="40" y1="53" x2="50.5" y2="33.5" stroke="#1c1917" strokeWidth="1.8" strokeLinecap="round" />
      <circle cx="40" cy="53" r="3.5" fill="#292524" />
      <circle cx="40" cy="53" r="1.2" fill="#e86a3a" />
    </svg>
  );
}

/**
 * #18 Studio cue-sheet & clapperboard module for Video Chapter Extraction.
 */
export function ChapterTracklistEmblem({ className }: EmblemProps) {
  const uid = useId();
  return (
    <svg
      viewBox="0 0 80 80"
      fill="none"
      aria-hidden="true"
      className={cn('size-20 select-none', className)}
    >
      <StudioDefs uid={uid} />
      <ellipse cx="40" cy="69" rx="26" ry="4" fill="#1c1917" fillOpacity="0.1" />
      {/* Main cue card */}
      <rect x="13" y="18" width="54" height="46" rx="8" fill={`url(#${uid}-metal)`} stroke="#c4beb1" strokeWidth="1.3" />
      {/* Clapper top bar */}
      <path d="M13 26C13 21.6 16.6 18 21 18H59C63.4 18 67 21.6 67 26V31H13V26Z" fill={`url(#${uid}-dark)`} />
      {/* Diagonal clapper stripes */}
      <path d="M24 18L19 31M36 18L31 31M48 18L43 31M60 18L55 31" stroke="#faf9f6" strokeOpacity="0.25" strokeWidth="3" />
      {/* Chapter timestamp rows */}
      <circle cx="22" cy="40" r="2.2" fill={`url(#${uid}-accent)`} />
      <rect x="28" y="38.5" width="28" height="3" rx="1.5" fill="#44403c" />
      <circle cx="22" cy="48.5" r="2" fill="#a8a29e" />
      <rect x="28" y="47" width="22" height="2.8" rx="1.4" fill="#78716c" />
      <circle cx="22" cy="56.5" r="2" fill="#a8a29e" />
      <rect x="28" y="55" width="18" height="2.8" rx="1.4" fill="#a8a29e" />
    </svg>
  );
}

/**
 * #19 Optical studio lens inspecting vinyl grooves for AI Music Purifier.
 */
export function MusicPurifierEmblem({ className }: EmblemProps) {
  const uid = useId();
  return (
    <svg
      viewBox="0 0 80 80"
      fill="none"
      aria-hidden="true"
      className={cn('size-20 select-none', className)}
    >
      <StudioDefs uid={uid} />
      <ellipse cx="40" cy="68" rx="24" ry="4" fill="#1c1917" fillOpacity="0.1" />
      {/* Outer charcoal disc */}
      <circle cx="38" cy="39" r="24" fill={`url(#${uid}-dark)`} stroke="#44403c" strokeWidth="1.2" />
      <circle cx="38" cy="39" r="18" stroke="#ffffff" strokeOpacity="0.11" strokeWidth="1" />
      <circle cx="38" cy="39" r="12" stroke="#ffffff" strokeOpacity="0.11" strokeWidth="1" />
      {/* Pure vermilion acoustic core */}
      <circle cx="38" cy="39" r="6" fill={`url(#${uid}-accent)`} />
      {/* Optical silver loupe resting on bottom-right */}
      <circle cx="52" cy="52" r="10.5" fill={`url(#${uid}-paper)`} fillOpacity="0.92" stroke="#b5afa2" strokeWidth="2" />
      <path d="M47 52H57M52 47V57" stroke="#c84d20" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

/**
 * #20 Minimalist brushed-metal loupe over a quiet record for Search / Empty Lookup.
 */
export function SearchEmptyEmblem({ className }: EmblemProps) {
  const uid = useId();
  return (
    <svg
      viewBox="0 0 80 80"
      fill="none"
      aria-hidden="true"
      className={cn('size-20 select-none', className)}
    >
      <StudioDefs uid={uid} />
      <ellipse cx="38" cy="68" rx="22" ry="4" fill="#1c1917" fillOpacity="0.09" />
      {/* Handle */}
      <line x1="49" y1="49" x2="62" y2="62" stroke={`url(#${uid}-dark)`} strokeWidth="6" strokeLinecap="round" />
      <line x1="57" y1="57" x2="62" y2="62" stroke={`url(#${uid}-accent)`} strokeWidth="6" strokeLinecap="round" />
      {/* Brushed aluminum rim */}
      <circle cx="36" cy="36" r="19" fill={`url(#${uid}-metal)`} stroke="#c4beb1" strokeWidth="1.4" />
      {/* Glass lens interior */}
      <circle cx="36" cy="36" r="14" fill={`url(#${uid}-paper)`} stroke="#d6d0c4" strokeWidth="1" />
      {/* Subtle quiet vinyl arcs inside lens */}
      <path d="M29 33A8.5 8.5 0 0 1 40 28.5" stroke="#a8a29e" strokeWidth="1.4" strokeLinecap="round" />
      <circle cx="36" cy="36" r="2.8" fill="#57534e" />
    </svg>
  );
}
