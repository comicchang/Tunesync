import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Copy,
  Eye,
  GitCompareArrows,
  GripVertical,
  Loader2,
  Moon,
  Pencil,
  Play,
  RotateCcw,
  Square,
  Trash2,
} from 'lucide-react';
import {
  isLocalMediaPlatform,
  isVideoPlatform,
  resolveRuleVersionPreferences,
  resolveVideoContentPriorities,
  type SyncProgressEvent,
  type SyncRuleDto,
  type SyncRunDto,
} from '@tunesync/shared';
import { getVersionPolicyLabel } from './Badges';
import { PlatformLogo } from './PlatformLogos';
import { Switch, cn } from './ui';
import type { TranslationKey } from '../lib/i18n';

interface ReelToReelRulesDeckProps {
  orderedRules: SyncRuleDto[];
  runs: SyncRunDto[];
  events: SyncProgressEvent[];
  busyRuleIds: ReadonlySet<string>;
  dryRunLoadingId: string | null;
  diffLoadingId: string | null;
  retryingNotFoundRuleId: string | null;
  draggingRuleId: string | null;
  dragOverRuleId: string | null;
  reorderingRules: boolean;
  isEn: boolean;
  locale: string;
  syncModeLabels: Record<SyncRuleDto['syncMode'], { label: string; desc: string }>;
  t: (key: TranslationKey, params?: Record<string, string | number>) => string;
  onDragStartRule: (ruleId: string) => void;
  onDragOverRule: (ruleId: string) => void;
  onDragLeaveRule: (ruleId: string) => void;
  onDropRule: (ruleId: string) => void;
  onDragEndRule: () => void;
  onMoveRuleByOffset: (index: number, delta: -1 | 1) => void;
  onToggleRule: (rule: SyncRuleDto) => void;
  onOpenDiff: (ruleId: string) => void;
  onDryRun: (ruleId: string) => void;
  onRetryNotFound: (rule: SyncRuleDto) => void;
  onSyncRule: (ruleId: string) => void;
  onCancelSyncRule: (ruleId: string) => void;
  onCloneRule: (rule: SyncRuleDto) => void;
  onEditRule: (rule: SyncRuleDto) => void;
  onDeleteRule: (rule: SyncRuleDto) => void;
}

function formatRunTimestamp(ts: number, locale: string): string {
  return new Date(ts).toLocaleString(locale, {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatRunDuration(startedAt: number, finishedAt: number | null): string {
  if (!finishedAt || finishedAt < startedAt) return '...';
  const secs = Math.max(0.1, (finishedAt - startedAt) / 1000);
  if (secs < 60) return `${secs.toFixed(1)}s`;
  const mins = Math.floor(secs / 60);
  const rem = Math.round(secs % 60);
  return `${mins}m ${rem}s`;
}

function normalizeDegDelta(delta: number): number {
  let d = delta;
  while (d > 180) d -= 360;
  while (d < -180) d += 360;
  return d;
}

/**
 * Tactile 3D Revox / Nagra Reel-to-Reel Studio Tape Transport:
 * - Sculpted brushed-aluminum 3-spoke NAB reels connected by real tangential magnetic tape
 * - Pointer-draggable reels with coupled dual-hub rotation, roller motion, VU needle response, and inertial coast-down
 * - Tactile REW / FF manual wind buttons + live pinch-roller engagement when syncing
 * - Twin backlit analog VU meters & recessed brushed-steel read/write headblock
 */
function RevoxTapeTransport({
  ruleId,
  ruleIndex,
  ruleName,
  isMultiSource,
  sourcesCount,
  sourcePlatforms,
  targetPlatform,
  sourceTitle,
  targetTitle,
  sourceTrackCount,
  targetTrackCount,
  syncMode,
  syncModeLabel,
  enabled,
  isSyncing,
  liveProgressPct,
  liveSubtitle,
  parityText,
  parityHasGap,
  onToggleEnabled,
  onSyncNow,
  onCancelSync,
  t,
}: {
  ruleId: string;
  ruleIndex: number;
  ruleName: string;
  isMultiSource: boolean;
  sourcesCount: number;
  sourcePlatforms: SyncRuleDto['sourcePlatform'][];
  targetPlatform: SyncRuleDto['targetPlatform'];
  sourceTitle: string;
  targetTitle: string;
  sourceTrackCount: number | null | undefined;
  targetTrackCount: number | null | undefined;
  syncMode: SyncRuleDto['syncMode'];
  syncModeLabel: string;
  enabled: boolean;
  isSyncing: boolean;
  liveProgressPct: number | null;
  liveSubtitle: string;
  parityText: string;
  parityHasGap: boolean;
  onToggleEnabled: () => void;
  onSyncNow: () => void;
  onCancelSync: () => void;
  t: (key: TranslationKey, params?: Record<string, string | number>) => string;
}) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const leftRotorRef = useRef<SVGGElement | null>(null);
  const rightRotorRef = useRef<SVGGElement | null>(null);
  const leftRollerRef = useRef<SVGGElement | null>(null);
  const rightRollerRef = useRef<SVGGElement | null>(null);
  const vuLeftNeedleRef = useRef<SVGGElement | null>(null);
  const vuRightNeedleRef = useRef<SVGGElement | null>(null);

  const angleRef = useRef<number>(18);
  const velocityRef = useRef<number>(0); // deg/sec
  const vuLRef = useRef<number>(-44);
  const vuRRef = useRef<number>(-44);
  const draggingSideRef = useRef<'left' | 'right' | null>(null);
  const lastPointerDegRef = useRef<number>(0);
  const lastMoveTsRef = useRef<number>(0);
  const windModeRef = useRef<'rew' | 'ff' | null>(null);
  const isSyncingRef = useRef<boolean>(isSyncing);
  isSyncingRef.current = isSyncing;

  const [windMode, setWindMode] = useState<'rew' | 'ff' | null>(null);
  const [draggingReel, setDraggingReel] = useState<'left' | 'right' | null>(null);
  const [tapeCounter, setTapeCounter] = useState<number>(() =>
    Math.min(9999, Math.max(0, targetTrackCount ?? sourceTrackCount ?? 0)),
  );

  useEffect(() => {
    setTapeCounter(Math.min(9999, Math.max(0, targetTrackCount ?? sourceTrackCount ?? 0)));
    // Subtle mechanical load kick when switching to a different rule tape
    velocityRef.current = 115;
  }, [ruleId, sourceTrackCount, targetTrackCount]);

  useEffect(() => {
    windModeRef.current = windMode;
  }, [windMode]);

  // 60fps inertial tape physics + coupled dual-reel / roller rotation + live analog VU meters
  useEffect(() => {
    let rafId = 0;
    let prevTs = performance.now();
    let counterAccum = 0;
    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - prevTs) / 1000));
      prevTs = now;

      if (!draggingSideRef.current) {
        let targetVel = 0;
        if (!reducedMotion) {
          if (windModeRef.current === 'ff') targetVel = 340;
          else if (windModeRef.current === 'rew') targetVel = -340;
          else if (isSyncingRef.current) targetVel = 78;
        }

        if (targetVel !== 0) {
          velocityRef.current += (targetVel - velocityRef.current) * Math.min(1, dt * 6.5);
        } else {
          velocityRef.current *= Math.pow(0.045, dt);
          if (Math.abs(velocityRef.current) < 0.35) {
            velocityRef.current = 0;
          }
        }

        if (velocityRef.current !== 0) {
          const dAngle = velocityRef.current * dt;
          angleRef.current = (angleRef.current + dAngle) % 360;
          counterAccum += dAngle / 42;
          if (Math.abs(counterAccum) >= 1) {
            const step = Math.trunc(counterAccum);
            counterAccum -= step;
            setTapeCounter((prev) => Math.max(0, Math.min(9999, prev + step)));
          }
        }
      }

      // Apply coupled hardware rotation to reels & tension rollers
      const a = angleRef.current;
      const rightAngle = a * 0.94 + 27; // realistic slight diameter phase difference
      const rollerAngle = a * 2.8;

      if (leftRotorRef.current) {
        leftRotorRef.current.setAttribute('transform', `rotate(${a.toFixed(1)} 138 104)`);
      }
      if (rightRotorRef.current) {
        rightRotorRef.current.setAttribute('transform', `rotate(${rightAngle.toFixed(1)} 622 104)`);
      }
      if (leftRollerRef.current) {
        leftRollerRef.current.setAttribute('transform', `rotate(${rollerAngle.toFixed(1)} 250 162)`);
      }
      if (rightRollerRef.current) {
        rightRollerRef.current.setAttribute('transform', `rotate(${rollerAngle.toFixed(1)} 510 162)`);
      }

      // Analog VU meter needle ballistics (gentle harmonic bounce while moving, resting cleanly at -44deg left stop)
      const speedNorm = Math.min(1, Math.abs(velocityRef.current) / 95);
      const tSec = now / 1000;
      const targetVuL =
        speedNorm > 0.04
          ? -40 + speedNorm * (48 + Math.sin(tSec * 9.3) * 12 + Math.sin(tSec * 21.1) * 5)
          : -44;
      const targetVuR =
        speedNorm > 0.04
          ? -40 + speedNorm * (46 + Math.cos(tSec * 8.1) * 13 + Math.sin(tSec * 17.7) * 5)
          : -44;
      vuLRef.current += (targetVuL - vuLRef.current) * Math.min(1, dt * 11);
      vuRRef.current += (targetVuR - vuRRef.current) * Math.min(1, dt * 11);

      if (vuLeftNeedleRef.current) {
        vuLeftNeedleRef.current.setAttribute(
          'transform',
          `rotate(${vuLRef.current.toFixed(1)} 330 76.5)`,
        );
      }
      if (vuRightNeedleRef.current) {
        vuRightNeedleRef.current.setAttribute(
          'transform',
          `rotate(${vuRRef.current.toFixed(1)} 430 76.5)`,
        );
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, []);

  const getPointerAngle = useCallback((clientX: number, clientY: number, side: 'left' | 'right') => {
    const svg = svgRef.current;
    if (!svg) return 0;
    const rect = svg.getBoundingClientRect();
    const cx = rect.left + ((side === 'left' ? 138 : 622) / 760) * rect.width;
    const cy = rect.top + (104 / 216) * rect.height;
    return (Math.atan2(clientY - cy, clientX - cx) * 180) / Math.PI;
  }, []);

  const handleReelPointerDown = (
    e: React.PointerEvent<SVGCircleElement>,
    side: 'left' | 'right',
  ) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    draggingSideRef.current = side;
    setDraggingReel(side);
    setWindMode(null);
    lastPointerDegRef.current = getPointerAngle(e.clientX, e.clientY, side);
    lastMoveTsRef.current = performance.now();
    velocityRef.current = 0;
  };

  const handleReelPointerMove = (
    e: React.PointerEvent<SVGCircleElement>,
    side: 'left' | 'right',
  ) => {
    if (draggingSideRef.current !== side) return;
    const now = performance.now();
    const curDeg = getPointerAngle(e.clientX, e.clientY, side);
    const delta = normalizeDegDelta(curDeg - lastPointerDegRef.current);
    const dt = Math.max(0.008, (now - lastMoveTsRef.current) / 1000);
    lastPointerDegRef.current = curDeg;
    lastMoveTsRef.current = now;
    angleRef.current = (angleRef.current + delta) % 360;
    velocityRef.current = Math.max(-520, Math.min(520, delta / dt));
    if (Math.abs(delta) >= 6) {
      setTapeCounter((prev) => Math.max(0, Math.min(9999, prev + (delta > 0 ? 1 : -1))));
    }
  };

  const handleReelPointerUp = (e: React.PointerEvent<SVGCircleElement>) => {
    if (!draggingSideRef.current) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    draggingSideRef.current = null;
    setDraggingReel(null);
  };

  // Relative ferric tape pack radii based on actual playlist counts
  const maxTracks = Math.max(1, sourceTrackCount ?? 100, targetTrackCount ?? 100);
  const leftPackR =
    sourceTrackCount != null
      ? Math.round(45 + (sourceTrackCount / maxTracks) * 28)
      : 64;
  const rightPackR =
    targetTrackCount != null
      ? Math.round(45 + (targetTrackCount / maxTracks) * 28)
      : 64;

  // Real tangential anchor points on the bottom-inner edges of left & right tape packs
  const leftTapeX = (138 + leftPackR * 0.42).toFixed(1);
  const leftTapeY = (104 + leftPackR * 0.91).toFixed(1);
  const rightTapeX = (622 - rightPackR * 0.42).toFixed(1);
  const rightTapeY = (104 + rightPackR * 0.91).toFixed(1);

  const isEngaged = isSyncing || windMode !== null || draggingReel !== null;
  const tapePathD = `M ${leftTapeX} ${leftTapeY} L 242 171 Q 250 176 260 176 L 500 176 Q 510 176 518 171 L ${rightTapeX} ${rightTapeY}`;

  // Reusable sculpted 3D NAB aluminum flange + 3-tier protruding trident hub renderer
  const renderNabFlange = (cx: number, maskId: string) => (
    <>
      {/* Front aluminum flange casts real depth shadow onto the wound ferric tape pack beneath it */}
      <g filter="url(#ts-revox-flange-shadow)">
        <circle cx={cx} cy="104" r="82" fill="url(#ts-revox-metal-base)" mask={`url(#${maskId})`} />
        {/* Silky blurred anisotropic conical brushed-metal sheen (no sharp polygon edges) */}
        <g mask={`url(#${maskId})`} filter="url(#ts-revox-sheen-blur)" opacity="0.65">
          <path
            d={`M ${cx} 104 L ${cx - 88} 26 L ${cx - 6} 10 Z`}
            fill="rgba(255,255,255,0.78)"
          />
          <path
            d={`M ${cx} 104 L ${cx + 88} 182 L ${cx + 6} 198 Z`}
            fill="rgba(255,255,255,0.68)"
          />
          <path
            d={`M ${cx} 104 L ${cx + 84} 28 L ${cx + 90} 98 Z`}
            fill="rgba(16,19,24,0.48)"
          />
          <path
            d={`M ${cx} 104 L ${cx - 84} 180 L ${cx - 90} 110 Z`}
            fill="rgba(16,19,24,0.48)"
          />
        </g>
        {/* Fine concentric lathe-turned micro-grooves on brushed aluminum flange */}
        <g mask={`url(#${maskId})`} fill="none">
          {[34, 41, 48, 55, 62, 69, 75, 79].map((r, i) => (
            <circle
              key={r}
              cx={cx}
              cy="104"
              r={r}
              stroke={i % 2 === 0 ? 'rgba(255,255,255,0.22)' : 'rgba(18,22,28,0.18)'}
              strokeWidth="0.6"
            />
          ))}
        </g>
        {/* 3D chamfered inner cutout bevel walls (2mm machined aluminum plate thickness) */}
        {[0, 120, 240].map((deg) => (
          <g key={deg} transform={`rotate(${deg} ${cx} 104)`}>
            <path
              d={`M ${cx - 22} 38 A 66 66 0 0 1 ${cx + 22} 38 L ${cx + 11} 72 A 33 33 0 0 0 ${cx - 11} 72 Z`}
              fill="none"
              stroke="rgba(8,10,14,0.72)"
              strokeWidth="1.8"
            />
            <path
              d={`M ${cx - 21} 39.2 A 64.8 64.8 0 0 1 ${cx + 21} 39.2`}
              fill="none"
              stroke="rgba(255,255,255,0.34)"
              strokeWidth="0.7"
            />
          </g>
        ))}
        {/* Directional 3D chamfered outer rim catching overhead studio light */}
        <circle cx={cx} cy="104" r="81.6" fill="none" stroke="url(#ts-revox-rim-bevel)" strokeWidth="2.2" />
        <circle cx={cx} cy="104" r="79.8" fill="none" stroke="rgba(12,14,18,0.42)" strokeWidth="0.9" />
      </g>

      {/* Tier 1: Protruding 3D NAB Outer Hub Collar casting directional shadow onto aluminum flange */}
      <g filter="url(#ts-revox-hub-shadow)">
        <circle cx={cx} cy="104" r="29.5" fill="url(#ts-revox-hub-well)" stroke="rgba(255,255,255,0.26)" strokeWidth="1" />
        <circle cx={cx} cy="104" r="28" fill="none" stroke="rgba(0,0,0,0.55)" strokeWidth="1.2" />
      </g>

      {/* Tier 2: Raised Brushed-Silver NAB Trident Clamping Turret */}
      <g filter="url(#ts-revox-turret-shadow)">
        <circle cx={cx} cy="104" r="22" fill="url(#ts-revox-metal-base)" stroke="url(#ts-revox-rim-bevel)" strokeWidth="1.2" />
        {/* Three machined recessed radial NAB locking slots */}
        {[0, 120, 240].map((deg) => (
          <rect
            key={deg}
            x={cx - 2.3}
            y="85.5"
            width="4.6"
            height="7.5"
            rx="1.2"
            fill="#1B1E23"
            stroke="rgba(255,255,255,0.22)"
            strokeWidth="0.6"
            transform={`rotate(${deg} ${cx} 104)`}
          />
        ))}
      </g>

      {/* Tier 3: Center Clamping Cap & Steel Spindle Pin */}
      <g filter="url(#ts-revox-turret-shadow)">
        <circle cx={cx} cy="104" r="11.5" fill="#1B1D22" stroke="rgba(255,255,255,0.22)" strokeWidth="0.9" />
        <circle cx={cx} cy="104" r="5.6" fill="url(#ts-revox-chrome)" stroke="#0C0D0F" strokeWidth="0.9" />
      </g>
      {[60, 180, 300].map((deg) => (
        <circle
          key={deg}
          cx={cx}
          cy="78.5"
          r="2.1"
          fill="#737984"
          stroke="#191B1F"
          strokeWidth="0.7"
          transform={`rotate(${deg} ${cx} 104)`}
        />
      ))}
    </>
  );

  return (
    /* Outer Milled Brushed-Aluminum & Gunmetal Bezel Chassis Frame */
    <div className="p-[5px] bg-gradient-to-b from-[#666B73] via-[#3A3E44] to-[#23262A] border-b border-black/60 shadow-[inset_0_1px_0_rgba(255,255,255,0.38)] select-none">
      <div className="relative rounded-[11px] bg-gradient-to-b from-[#25272C] via-[#1A1C20] to-[#121316] text-stone-100 shadow-[inset_0_3px_16px_rgba(0,0,0,0.82),inset_0_0_0_1px_rgba(255,255,255,0.08)] overflow-hidden">
        {/* Directional overhead studio lighting + fine anodized powder-coat grain */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_78%_58%_at_50%_-8%,rgba(255,255,255,0.11)_0%,transparent_70%)]"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-[0.16]"
          style={{
            backgroundImage:
              'repeating-linear-gradient(0deg, rgba(255,255,255,0.14) 0px, rgba(255,255,255,0.14) 1px, transparent 1px, transparent 2.5px)',
          }}
        />

        {/* Four precision countersunk corner chassis screws */}
        {(
          [
            { pos: 'top-2.5 left-2.5', rot: 'rotate-[18deg]' },
            { pos: 'top-2.5 right-2.5', rot: 'rotate-[52deg]' },
            { pos: 'bottom-2.5 left-2.5', rot: '-rotate-[24deg]' },
            { pos: 'bottom-2.5 right-2.5', rot: 'rotate-[36deg]' },
          ] as const
        ).map((sc) => (
          <span
            key={sc.pos}
            aria-hidden="true"
            className={cn(
              'pointer-events-none absolute z-20 size-3 rounded-full bg-[radial-gradient(circle_at_30%_30%,#868C96_0%,#41454C_55%,#181A1E_100%)] shadow-[inset_0_0.5px_1px_rgba(255,255,255,0.36),0_1px_2px_rgba(0,0,0,0.85)] grid place-items-center',
              sc.pos,
            )}
          >
            <span className={cn('relative block size-1.5 opacity-75', sc.rot)}>
              <span className="absolute inset-x-0 top-1/2 -translate-y-1/2 h-[1px] bg-black" />
              <span className="absolute inset-y-0 left-1/2 -translate-x-1/2 w-[1px] bg-black" />
            </span>
          </span>
        ))}

        {/* Top Engraved Silkscreen Deck Bar */}
        <div className="relative z-10 px-6 sm:px-7 pt-3.5 pb-1 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="px-1.5 py-0.5 rounded bg-black/45 border border-white/[0.12] text-[10px] font-mono tracking-wider text-stone-300 shrink-0 shadow-[inset_0_1px_3px_rgba(0,0,0,0.75)]">
              CH {String(ruleIndex + 1).padStart(2, '0')}
            </span>
            <h3
              className="text-[15px] sm:text-[16px] font-semibold tracking-tight text-white truncate drop-shadow-[0_1px_1px_rgba(0,0,0,0.8)]"
              title={ruleName}
            >
              {ruleName}
            </h3>
            {isMultiSource && (
              <span className="hidden sm:inline-flex px-1.5 py-0.5 rounded bg-white/[0.07] text-[10px] font-mono text-stone-300 shrink-0">
                {t('rules.multiSource1', { sourcesLength: sourcesCount })}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {/* Mechanical 4-wheel recessed odometer counter */}
            <span className="hidden sm:inline-flex items-center gap-[2px] px-1.5 py-0.5 rounded-[5px] bg-[#090A0C] border border-white/[0.12] shadow-[inset_0_2px_6px_rgba(0,0,0,0.95)]">
              {String(tapeCounter)
                .padStart(4, '0')
                .split('')
                .map((digit, dIdx) => (
                  <span
                    key={dIdx}
                    className="w-[13px] h-[17px] rounded-[2px] bg-gradient-to-b from-[#17181B] via-[#26282D] to-[#121316] text-[10.5px] font-mono font-semibold tabular-nums text-stone-100 grid place-items-center shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]"
                  >
                    {digit}
                  </span>
                ))}
            </span>
            <span
              className={cn(
                'text-[10.5px] font-mono tracking-wider uppercase',
                isSyncing
                  ? 'text-[#F07A50]'
                  : enabled
                    ? 'text-stone-300'
                    : 'text-stone-500',
              )}
            >
              {isSyncing
                ? liveProgressPct != null
                  ? `${liveProgressPct}%`
                  : t('app.syncing')
                : enabled
                  ? t('common.enabled')
                  : t('rules.deckPaused')}
            </span>
            <Switch
              size="sm"
              checked={enabled}
              onChange={onToggleEnabled}
              aria-label={
                enabled
                  ? t('rules.clickToPauseScheduled')
                  : t('rules.clickToEnableScheduled')
              }
            />
          </div>
        </div>

        {/* Unified Photorealistic 3D Revox Reel-to-Reel SVG Transport */}
        <div className="relative z-10 px-3 sm:px-5">
          <svg
            ref={svgRef}
            viewBox="0 0 760 216"
            className="w-full h-auto max-h-[222px] block overflow-visible"
          >
            <defs>
              <linearGradient id="ts-revox-metal-base" x1="12%" y1="4%" x2="88%" y2="96%">
                <stop offset="0%" stopColor="#E6E9EE" />
                <stop offset="30%" stopColor="#B9BFC8" />
                <stop offset="52%" stopColor="#DFE3E8" />
                <stop offset="78%" stopColor="#8E959F" />
                <stop offset="100%" stopColor="#C9CED6" />
              </linearGradient>
              <linearGradient id="ts-revox-cone-light" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="rgba(255,255,255,0.72)" />
                <stop offset="100%" stopColor="rgba(255,255,255,0)" />
              </linearGradient>
              <linearGradient id="ts-revox-cone-dark" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="rgba(16,19,24,0.42)" />
                <stop offset="100%" stopColor="rgba(16,19,24,0)" />
              </linearGradient>
              <radialGradient id="ts-revox-hub-well" cx="40%" cy="35%" r="65%">
                <stop offset="0%" stopColor="#3B3F46" />
                <stop offset="65%" stopColor="#1E2025" />
                <stop offset="100%" stopColor="#111215" />
              </radialGradient>
              <linearGradient id="ts-revox-headplate" x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stopColor="#E3E6EB" />
                <stop offset="14%" stopColor="#CED3DA" />
                <stop offset="56%" stopColor="#B8BEC7" />
                <stop offset="92%" stopColor="#9DA3AD" />
                <stop offset="100%" stopColor="#7C828C" />
              </linearGradient>
              <linearGradient id="ts-revox-chrome" x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="#5D636C" />
                <stop offset="28%" stopColor="#F5F7FA" />
                <stop offset="52%" stopColor="#C4C9D1" />
                <stop offset="78%" stopColor="#8C929C" />
                <stop offset="100%" stopColor="#4F545D" />
              </linearGradient>
              <radialGradient id="ts-revox-tape-pack" cx="50%" cy="50%" r="50%">
                <stop offset="0%" stopColor="#191310" />
                <stop offset="58%" stopColor="#2F231C" />
                <stop offset="86%" stopColor="#231914" />
                <stop offset="100%" stopColor="#110C09" />
              </radialGradient>
              <radialGradient id="ts-revox-reel-shadow" cx="50%" cy="48%" r="50%">
                <stop offset="58%" stopColor="rgba(0,0,0,0.78)" />
                <stop offset="84%" stopColor="rgba(0,0,0,0.34)" />
                <stop offset="100%" stopColor="rgba(0,0,0,0)" />
              </radialGradient>
              <radialGradient id="ts-revox-vu-bulb" cx="50%" cy="92%" r="78%">
                <stop offset="0%" stopColor="#FFF7DF" />
                <stop offset="48%" stopColor="#ECE1C4" />
                <stop offset="100%" stopColor="#C4B694" />
              </radialGradient>
              <linearGradient id="ts-revox-vu-shadow" x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stopColor="rgba(0,0,0,0.42)" />
                <stop offset="26%" stopColor="rgba(0,0,0,0)" />
              </linearGradient>
              <linearGradient id="ts-revox-rim-bevel" x1="15%" y1="10%" x2="85%" y2="90%">
                <stop offset="0%" stopColor="rgba(255,255,255,0.88)" />
                <stop offset="45%" stopColor="rgba(208,213,220,0.35)" />
                <stop offset="100%" stopColor="rgba(16,18,22,0.78)" />
              </linearGradient>
              <filter id="ts-revox-sheen-blur" x="-20%" y="-20%" width="140%" height="140%">
                <feGaussianBlur stdDeviation="7.5" />
              </filter>
              <filter id="ts-revox-flange-shadow" x="-18%" y="-18%" width="136%" height="136%">
                <feDropShadow dx="0" dy="0" stdDeviation="4.2" floodColor="#000000" floodOpacity="0.78" />
              </filter>
              <filter id="ts-revox-hub-shadow" x="-30%" y="-30%" width="160%" height="160%">
                <feDropShadow dx="0" dy="0" stdDeviation="4" floodColor="#000000" floodOpacity="0.82" />
              </filter>
              <filter id="ts-revox-turret-shadow" x="-35%" y="-35%" width="170%" height="170%">
                <feDropShadow dx="0" dy="0" stdDeviation="2.6" floodColor="#000000" floodOpacity="0.76" />
              </filter>
              <filter id="ts-revox-tape-blur" x="-10%" y="-40%" width="120%" height="220%">
                <feGaussianBlur stdDeviation="2.6" />
              </filter>
              <filter id="ts-revox-soft-drop" x="-15%" y="-15%" width="130%" height="145%">
                <feDropShadow dx="0" dy="4" stdDeviation="4" floodColor="#000000" floodOpacity="0.6" />
              </filter>
              <mask id="ts-revox-flange-mask-l">
                <circle cx="138" cy="104" r="82" fill="white" />
                {[0, 120, 240].map((deg) => (
                  <path
                    key={deg}
                    d="M 116 38 A 66 66 0 0 1 160 38 L 149 72 A 33 33 0 0 0 127 72 Z"
                    fill="black"
                    transform={`rotate(${deg} 138 104)`}
                  />
                ))}
              </mask>
              <mask id="ts-revox-flange-mask-r">
                <circle cx="622" cy="104" r="82" fill="white" />
                {[0, 120, 240].map((deg) => (
                  <path
                    key={deg}
                    d="M 600 38 A 66 66 0 0 1 644 38 L 633 72 A 33 33 0 0 0 611 72 Z"
                    fill="black"
                    transform={`rotate(${deg} 622 104)`}
                  />
                ))}
              </mask>
            </defs>

            {/* Recessed circular machined wells under left & right reels */}
            <circle cx="138" cy="104" r="88" fill="#111215" stroke="rgba(255,255,255,0.05)" strokeWidth="1" />
            <circle cx="622" cy="104" r="88" fill="#111215" stroke="rgba(255,255,255,0.05)" strokeWidth="1" />

            {/* Recessed central instrumentation bay */}
            <rect
              x="268"
              y="14"
              width="224"
              height="184"
              rx="12"
              fill="#111316"
              stroke="rgba(255,255,255,0.08)"
              strokeWidth="1"
            />
            <rect
              x="270"
              y="16"
              width="220"
              height="180"
              rx="10"
              fill="none"
              stroke="rgba(0,0,0,0.75)"
              strokeWidth="2"
            />

            {/* Twin Incandescent Backlit Studio Analog VU Meters (L / R — flush aligned to headblock 284..476) */}
            <g aria-hidden="true">
              {[
                { cx: 330, x: 284, ch: 'L' },
                { cx: 430, x: 384, ch: 'R' },
              ].map((vu, idx) => (
                <g key={vu.ch}>
                  {/* Chamfered outer dark-metal bezel */}
                  <rect
                    x={vu.x}
                    y="24"
                    width="92"
                    height="56"
                    rx="7"
                    fill="#090A0C"
                    stroke="rgba(255,255,255,0.14)"
                    strokeWidth="1"
                  />
                  {/* Warm tungsten bulb illuminated dial card */}
                  <rect
                    x={vu.x + 3.5}
                    y="27.5"
                    width="85"
                    height="49"
                    rx="4.5"
                    fill="url(#ts-revox-vu-bulb)"
                    opacity={enabled || isEngaged ? 0.96 : 0.38}
                  />
                  {/* Exact concentric VU arc centered at pivot (cx, 76.5) with radius 35 */}
                  <path
                    d={`M ${(vu.cx - 24.3).toFixed(1)} 51.3 A 35 35 0 0 1 ${(vu.cx + 10.8).toFixed(1)} 43.2`}
                    fill="none"
                    stroke="#2B2722"
                    strokeWidth="1.2"
                  />
                  <path
                    d={`M ${(vu.cx + 11.4).toFixed(1)} 43.4 A 35 35 0 0 1 ${(vu.cx + 24.3).toFixed(1)} 51.3`}
                    fill="none"
                    stroke="#C94A22"
                    strokeWidth="2"
                  />
                  {/* Exact radial scale ticks pivoted around (cx, 76.5) */}
                  {[-44, -22, 0, 18, 44].map((deg) => (
                    <g key={deg} transform={`rotate(${deg} ${vu.cx} 76.5)`}>
                      <line
                        x1={vu.cx}
                        y1="39.5"
                        x2={vu.cx}
                        y2="43.5"
                        stroke={deg >= 18 ? '#C94A22' : '#35312B'}
                        strokeWidth="0.95"
                      />
                    </g>
                  ))}
                  <text
                    x={vu.cx - 29}
                    y="38"
                    fontSize="5.5"
                    fontFamily="ui-monospace, SFMono-Regular, monospace"
                    fill="#5C554B"
                  >
                    -20
                  </text>
                  <text
                    x={vu.cx + 12}
                    y="38"
                    fontSize="5.5"
                    fontFamily="ui-monospace, SFMono-Regular, monospace"
                    fontWeight="700"
                    fill="#C94A22"
                  >
                    0 +3
                  </text>
                  <text
                    x={vu.cx}
                    y="61"
                    textAnchor="middle"
                    fontSize="7"
                    fontFamily="ui-monospace, SFMono-Regular, monospace"
                    fontWeight="700"
                    fill="#5A5349"
                    letterSpacing="0.9"
                  >
                    VU {vu.ch}
                  </text>

                  {/* Spring-damped needle + offset cast shadow pivoted at exact center (cx, 76.5) */}
                  <g
                    ref={idx === 0 ? vuLeftNeedleRef : vuRightNeedleRef}
                    transform={`rotate(-44 ${vu.cx} 76.5)`}
                  >
                    <line
                      x1={vu.cx + 1.6}
                      y1="76.5"
                      x2={vu.cx + 1.6}
                      y2="37.5"
                      stroke="rgba(40,30,16,0.22)"
                      strokeWidth="1.5"
                      strokeLinecap="round"
                    />
                    <line
                      x1={vu.cx}
                      y1="76.5"
                      x2={vu.cx}
                      y2="36.5"
                      stroke="#161513"
                      strokeWidth="1.3"
                      strokeLinecap="round"
                    />
                  </g>

                  {/* Exact centered lower black needle pivot cap */}
                  <path
                    d={`M ${vu.cx - 9.5} 76.5 A 9.5 9.5 0 0 1 ${vu.cx + 9.5} 76.5 Z`}
                    fill="#141518"
                  />
                  {/* Recessed inner glass top shadow + diagonal glass reflection */}
                  <rect
                    x={vu.x + 3.5}
                    y="27.5"
                    width="85"
                    height="49"
                    rx="4.5"
                    fill="url(#ts-revox-vu-shadow)"
                  />
                  <path
                    d={`M ${vu.x + 5} 28 L ${vu.x + 50} 28 L ${vu.x + 28} 76 L ${vu.x + 5} 76 Z`}
                    fill="rgba(255,255,255,0.11)"
                  />
                </g>
              ))}
            </g>

            {/* Deep directional 3D cast shadows beneath both raised aluminum reels */}
            <ellipse cx="144" cy="116" rx="92" ry="90" fill="url(#ts-revox-reel-shadow)" />
            <ellipse cx="628" cy="116" rx="92" ry="90" fill="url(#ts-revox-reel-shadow)" />

            {/* Suspended Ferric Magnetic Tape Cast Shadow onto Deck Plate (creates real 3D hover depth!) */}
            <path
              d={tapePathD}
              fill="none"
              stroke="rgba(0,0,0,0.72)"
              strokeWidth="5.5"
              strokeLinecap="round"
              transform="translate(0 5.5)"
              filter="url(#ts-revox-tape-blur)"
            />

            {/* Continuous Physical Ferric Magnetic Tape Ribbon */}
            <g aria-hidden="true">
              <path
                d={tapePathD}
                fill="none"
                stroke="#2E221B"
                strokeWidth="4.4"
                strokeLinecap="round"
              />
              <path
                d={tapePathD}
                fill="none"
                stroke={isSyncing ? '#E45C2E' : 'rgba(245,228,210,0.34)'}
                strokeWidth={isSyncing ? '1.35' : '0.9'}
                strokeDasharray={isSyncing ? '7 5' : undefined}
                strokeLinecap="round"
              />
            </g>

            {/* Recessed Lower Head Cavity + 3 Symmetrical Domed Chrome Magnetic Heads */}
            <g aria-hidden="true">
              <rect
                x="294"
                y="153"
                width="172"
                height="26"
                rx="6"
                fill="#0B0C0E"
                stroke="rgba(255,255,255,0.06)"
                strokeWidth="0.8"
              />
              {[324, 380, 436].map((hx) => (
                <g key={hx} filter="url(#ts-revox-soft-drop)">
                  <rect
                    x={hx - 13}
                    y="155"
                    width="26"
                    height="19"
                    rx="5"
                    fill="url(#ts-revox-chrome)"
                    stroke="#17191C"
                    strokeWidth="1"
                  />
                  {/* Polished head core laminations & vertical gap slit */}
                  <rect x={hx - 4} y="157" width="8" height="15" rx="1.5" fill="rgba(20,22,26,0.28)" />
                  <line x1={hx} y1="157" x2={hx} y2="173" stroke="#111215" strokeWidth="1.2" />
                </g>
              ))}
            </g>

            {/* Machined Satin Brushed-Aluminum Revox Headblock Plate */}
            <g filter="url(#ts-revox-soft-drop)">
              <rect
                x="284"
                y="90"
                width="192"
                height="67"
                rx="7"
                fill="url(#ts-revox-headplate)"
                stroke="rgba(255,255,255,0.55)"
                strokeWidth="0.9"
              />
              {/* Bottom metallic chamfer shadow lip */}
              <line
                x1="289"
                y1="156"
                x2="471"
                y2="156"
                stroke="rgba(0,0,0,0.45)"
                strokeWidth="1.2"
              />
              {/* Recessed dark-enamel glass display inset */}
              <rect
                x="298"
                y="100"
                width="164"
                height="47"
                rx="5.5"
                fill="#141619"
                stroke="rgba(0,0,0,0.6)"
                strokeWidth="1.2"
              />
              {/* Subtle top glass reflection on display */}
              <rect
                x="300"
                y="101.5"
                width="160"
                height="16"
                rx="4"
                fill="rgba(255,255,255,0.045)"
              />
              {/* Four slotted stainless screws on headblock */}
              {[
                { x: 291, y: 97, r: 22 },
                { x: 469, y: 97, r: -35 },
                { x: 291, y: 150, r: 58 },
                { x: 469, y: 150, r: -14 },
              ].map((s) => (
                <g key={`${s.x}-${s.y}`} transform={`rotate(${s.r} ${s.x} ${s.y})`}>
                  <circle cx={s.x} cy={s.y} r="2.7" fill="#8B919C" stroke="#454950" strokeWidth="0.7" />
                  <line x1={s.x - 1.8} y1={s.y} x2={s.x + 1.8} y2={s.y} stroke="#2E3136" strokeWidth="0.7" />
                </g>
              ))}

              {/* Headblock status readout */}
              <text
                x="380"
                y="120"
                textAnchor="middle"
                fontSize="11"
                fontWeight="600"
                fill="#F4F5F7"
              >
                {syncMode === 'BIDIRECTIONAL' ? '⇄ ' : '→ '}
                {syncModeLabel}
              </text>
              {isSyncing ? (
                <>
                  <rect x="314" y="129" width="132" height="4" rx="2" fill="rgba(255,255,255,0.12)" />
                  <rect
                    x="314"
                    y="129"
                    width={Math.max(18, Math.round(((liveProgressPct ?? 35) / 100) * 132))}
                    height="4"
                    rx="2"
                    fill="#DE5526"
                  />
                  <text
                    x="380"
                    y="142"
                    textAnchor="middle"
                    fontSize="8.8"
                    fontFamily="ui-monospace, SFMono-Regular, monospace"
                    fill="#A5AAB2"
                  >
                    {liveSubtitle.slice(0, 22)}
                  </text>
                </>
              ) : (
                <text
                  x="380"
                  y="138"
                  textAnchor="middle"
                  fontSize="10.5"
                  fontFamily="ui-monospace, SFMono-Regular, monospace"
                  fontWeight={parityHasGap ? '700' : '500'}
                  fill={!enabled ? '#737882' : parityHasGap ? '#F08358' : '#B5BAC2'}
                >
                  {parityText}
                </text>
              )}
            </g>

            {/* Left & Right Symmetrical Precision Machined Stainless Guide Rollers */}
            {[
              { cx: 250, ref: leftRollerRef },
              { cx: 510, ref: rightRollerRef },
            ].map((roller) => (
              <g key={roller.cx} filter="url(#ts-revox-soft-drop)">
                {/* Recessed mounting collar */}
                <circle cx={roller.cx} cy="162" r="14.5" fill="#0F1013" stroke="rgba(255,255,255,0.06)" strokeWidth="0.8" />
                <g ref={roller.ref} transform={`rotate(0 ${roller.cx} 162)`}>
                  <circle
                    cx={roller.cx}
                    cy="162"
                    r="12"
                    fill="url(#ts-revox-metal-base)"
                    stroke="#0F1013"
                    strokeWidth="1"
                  />
                  <circle cx={roller.cx} cy="162" r="7.6" fill="#202328" />
                  <circle cx={roller.cx} cy="162" r="4" fill="url(#ts-revox-chrome)" />
                  <circle cx={roller.cx} cy="156" r="1.15" fill="#D2D6DC" />
                </g>
              </g>
            ))}

            {/* LEFT 3D LATHE-TURNED NAB ALUMINUM MASTER REEL (Pointer-Draggable!) */}
            <g>
              {/* Layered ferric magnetic tape pack wound inside the reel */}
              <circle cx="138" cy="104" r={leftPackR} fill="url(#ts-revox-tape-pack)" />
              {[0.92, 0.84, 0.76, 0.68].map((ratio) => (
                <circle
                  key={ratio}
                  cx="138"
                  cy="104"
                  r={Math.round(leftPackR * ratio)}
                  fill="none"
                  stroke="rgba(255,235,215,0.06)"
                  strokeWidth="0.7"
                />
              ))}
              <g ref={leftRotorRef} transform="rotate(18 138 104)">
                {renderNabFlange(138, 'ts-revox-flange-mask-l')}
              </g>
              <circle
                cx="138"
                cy="104"
                r="84"
                fill="transparent"
                className={cn(
                  'touch-none',
                  draggingReel === 'left' ? 'cursor-grabbing' : 'cursor-grab',
                )}
                onPointerDown={(e) => handleReelPointerDown(e, 'left')}
                onPointerMove={(e) => handleReelPointerMove(e, 'left')}
                onPointerUp={handleReelPointerUp}
                onPointerCancel={handleReelPointerUp}
              />
            </g>

            {/* RIGHT 3D LATHE-TURNED NAB ALUMINUM COPY REEL (Pointer-Draggable!) */}
            <g>
              <circle cx="622" cy="104" r={rightPackR} fill="url(#ts-revox-tape-pack)" />
              {[0.92, 0.84, 0.76, 0.68].map((ratio) => (
                <circle
                  key={ratio}
                  cx="622"
                  cy="104"
                  r={Math.round(rightPackR * ratio)}
                  fill="none"
                  stroke="rgba(255,235,215,0.06)"
                  strokeWidth="0.7"
                />
              ))}
              <g ref={rightRotorRef} transform="rotate(44 622 104)">
                {renderNabFlange(622, 'ts-revox-flange-mask-r')}
              </g>
              <circle
                cx="622"
                cy="104"
                r="84"
                fill="transparent"
                className={cn(
                  'touch-none',
                  draggingReel === 'right' ? 'cursor-grabbing' : 'cursor-grab',
                )}
                onPointerDown={(e) => handleReelPointerDown(e, 'right')}
                onPointerMove={(e) => handleReelPointerMove(e, 'right')}
                onPointerUp={handleReelPointerUp}
                onPointerCancel={handleReelPointerUp}
              />
            </g>
          </svg>
        </div>

        {/* Bottom Silkscreen Channel Plate + Recessed Piano-Key Transport Bay */}
        <div className="relative z-10 px-6 sm:px-7 pt-1 pb-4 grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-3">
          {/* Left: Source silkscreen plate */}
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="size-7 rounded-lg bg-black/40 border border-white/[0.11] shadow-[inset_0_1px_3px_rgba(0,0,0,0.75)] grid place-items-center shrink-0">
              <PlatformLogo platform={sourcePlatforms[0]!} className="size-4" />
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-[10px] font-mono tracking-[0.12em] text-stone-400">
                <span>{isMultiSource ? `SOURCES · ${sourcesCount}` : 'SOURCE'}</span>
                {sourceTrackCount != null && (
                  <>
                    <span className="text-stone-600">·</span>
                    <span className="text-stone-200 tabular-nums">
                      {t('recordRoom.trackCountUnit', { count: sourceTrackCount })}
                    </span>
                  </>
                )}
              </div>
              <div className="text-[12.5px] font-semibold text-stone-100 truncate" title={sourceTitle}>
                {sourceTitle}
              </div>
            </div>
          </div>

          {/* Center: Precision Milled Revox / Braun Recessed Switch Strip */}
          <div className="inline-flex items-center justify-center gap-[3px] p-[3px] rounded-[8px] bg-[#0B0C0E] shadow-[inset_0_2px_5px_rgba(0,0,0,0.95),0_1px_0_rgba(255,255,255,0.08)] shrink-0">
            <button
              type="button"
              onPointerDown={() => setWindMode('rew')}
              onPointerUp={() => setWindMode(null)}
              onPointerLeave={() => setWindMode(null)}
              onPointerCancel={() => setWindMode(null)}
              title="REW"
              aria-label="REW"
              className={cn(
                'relative h-[28px] w-[36px] rounded-[5px] grid place-items-center transition-all duration-100 cursor-pointer focus:outline-none',
                windMode === 'rew'
                  ? 'bg-gradient-to-b from-[#1B1D21] to-[#24272C] text-white shadow-[inset_0_2px_4px_rgba(0,0,0,0.75)] translate-y-[1px]'
                  : 'bg-gradient-to-b from-[#30333A] via-[#26292F] to-[#1D1F24] text-stone-300 hover:text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.14),0_1.5px_0_#070809]',
              )}
            >
              <svg viewBox="0 0 16 12" className="w-3 h-2.5 fill-current" aria-hidden="true">
                <path d="M8 1.5L1.5 6 8 10.5V1.5ZM14.5 1.5L8 6l6.5 4.5V1.5Z" />
              </svg>
            </button>

            <button
              type="button"
              onClick={isSyncing ? onCancelSync : onSyncNow}
              title={isSyncing ? t('rules.stopSync') : t('common.syncNow')}
              aria-label={isSyncing ? t('rules.stopSync') : t('common.syncNow')}
              className={cn(
                'relative h-[28px] px-4 rounded-[5px] inline-flex flex-col items-center justify-center transition-all duration-100 cursor-pointer focus:outline-none',
                isSyncing
                  ? 'bg-gradient-to-b from-[#1F2126] to-[#292C32] text-white shadow-[inset_0_2px_4px_rgba(0,0,0,0.8)] translate-y-[1px]'
                  : 'bg-gradient-to-b from-[#343840] via-[#282B31] to-[#1E2025] text-stone-100 hover:from-[#3C4049] hover:to-[#23262C] shadow-[inset_0_1px_0_rgba(255,255,255,0.16),0_1.5px_0_#070809]',
              )}
            >
              {/* Recessed hairline hardware pilot indicator slit */}
              <span
                aria-hidden="true"
                className={cn(
                  'w-4 h-[2px] rounded-full mb-[3px] transition-colors',
                  isSyncing
                    ? 'bg-[#EC6335] shadow-[0_0_6px_rgba(236,99,53,0.9)]'
                    : 'bg-[#D95528]/75',
                )}
              />
              <span className="inline-flex items-center gap-1.5 text-[10px] font-mono font-semibold tracking-[0.14em] leading-none">
                {isSyncing ? (
                  <svg viewBox="0 0 10 10" className="w-2 h-2 fill-[#EC6335]" aria-hidden="true">
                    <rect x="1.5" y="1.5" width="7" height="7" rx="1" />
                  </svg>
                ) : (
                  <svg viewBox="0 0 10 10" className="w-2 h-2 fill-current" aria-hidden="true">
                    <path d="M2 1.2L8.8 5 2 8.8V1.2Z" />
                  </svg>
                )}
                <span>{isSyncing ? 'STOP' : 'RUN'}</span>
              </span>
            </button>

            <button
              type="button"
              onPointerDown={() => setWindMode('ff')}
              onPointerUp={() => setWindMode(null)}
              onPointerLeave={() => setWindMode(null)}
              onPointerCancel={() => setWindMode(null)}
              title="FF"
              aria-label="FF"
              className={cn(
                'relative h-[28px] w-[36px] rounded-[5px] grid place-items-center transition-all duration-100 cursor-pointer focus:outline-none',
                windMode === 'ff'
                  ? 'bg-gradient-to-b from-[#1B1D21] to-[#24272C] text-white shadow-[inset_0_2px_4px_rgba(0,0,0,0.75)] translate-y-[1px]'
                  : 'bg-gradient-to-b from-[#30333A] via-[#26292F] to-[#1D1F24] text-stone-300 hover:text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.14),0_1.5px_0_#070809]',
              )}
            >
              <svg viewBox="0 0 16 12" className="w-3 h-2.5 fill-current" aria-hidden="true">
                <path d="M1.5 1.5L8 6 1.5 10.5V1.5ZM8 1.5L14.5 6 8 10.5V1.5Z" />
              </svg>
            </button>
          </div>

          {/* Right: Target silkscreen plate */}
          <div className="flex items-center sm:flex-row-reverse gap-2.5 min-w-0 sm:text-right">
            <span className="size-7 rounded-lg bg-black/40 border border-white/[0.11] shadow-[inset_0_1px_3px_rgba(0,0,0,0.75)] grid place-items-center shrink-0">
              <PlatformLogo platform={targetPlatform} className="size-4" />
            </span>
            <div className="min-w-0">
              <div className="flex items-center sm:justify-end gap-1.5 text-[10px] font-mono tracking-[0.12em] text-stone-400">
                <span>TARGET</span>
                {targetTrackCount != null && (
                  <>
                    <span className="text-stone-600">·</span>
                    <span className="text-stone-200 tabular-nums">
                      {t('recordRoom.trackCountUnit', { count: targetTrackCount })}
                    </span>
                  </>
                )}
              </div>
              <div className="text-[12.5px] font-semibold text-stone-100 truncate" title={targetTitle}>
                {targetTitle}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export function ReelToReelRulesDeck({
  orderedRules,
  runs,
  events,
  busyRuleIds,
  dryRunLoadingId,
  diffLoadingId,
  retryingNotFoundRuleId,
  draggingRuleId,
  dragOverRuleId,
  reorderingRules,
  isEn,
  locale,
  syncModeLabels,
  t,
  onDragStartRule,
  onDragOverRule,
  onDragLeaveRule,
  onDropRule,
  onDragEndRule,
  onMoveRuleByOffset,
  onToggleRule,
  onOpenDiff,
  onDryRun,
  onRetryNotFound,
  onSyncRule,
  onCancelSyncRule,
  onCloneRule,
  onEditRule,
  onDeleteRule,
}: ReelToReelRulesDeckProps) {
  const [selectedRuleId, setSelectedRuleId] = useState<string>(() => orderedRules[0]?.id ?? '');
  const [statusFilter, setStatusFilter] = useState<'all' | 'enabled' | 'paused'>('all');

  useEffect(() => {
    if (orderedRules.length === 0) return;
    if (!orderedRules.some((r) => r.id === selectedRuleId)) {
      setSelectedRuleId(orderedRules[0]!.id);
    }
  }, [orderedRules, selectedRuleId]);

  const enabledCount = useMemo(
    () => orderedRules.filter((r) => r.enabled).length,
    [orderedRules],
  );
  const pausedCount = orderedRules.length - enabledCount;

  const filteredRules = useMemo(() => {
    if (statusFilter === 'enabled') return orderedRules.filter((r) => r.enabled);
    if (statusFilter === 'paused') return orderedRules.filter((r) => !r.enabled);
    return orderedRules;
  }, [orderedRules, statusFilter]);

  const selectedRule =
    orderedRules.find((r) => r.id === selectedRuleId) ?? filteredRules[0] ?? orderedRules[0] ?? null;

  const selectedRuleIndex = selectedRule
    ? orderedRules.findIndex((r) => r.id === selectedRule.id)
    : -1;

  const selectedRuleRuns = useMemo(() => {
    if (!selectedRule) return [];
    return runs
      .filter((run) => run.ruleId === selectedRule.id)
      .sort((a, b) => b.startedAt - a.startedAt)
      .slice(0, 4);
  }, [runs, selectedRule]);

  const latestEvent = useMemo(() => {
    if (!selectedRule) return null;
    for (let i = events.length - 1; i >= 0; i--) {
      const ev = events[i]!;
      if (ev.ruleId === selectedRule.id) return ev;
    }
    return null;
  }, [events, selectedRule]);

  if (!selectedRule) return null;

  const isSelectedSyncing =
    busyRuleIds.has(selectedRule.id) || Boolean(selectedRule.isRunning);
  const isSelectedDryRunning = dryRunLoadingId === selectedRule.id;
  const isSelectedDiffLoading = diffLoadingId === selectedRule.id;
  const isSelectedRetrying = retryingNotFoundRuleId === selectedRule.id;
  const isSelectedMultiSource = (selectedRule.sources?.length ?? 1) > 1;
  const selectedSourcePlatforms = isSelectedMultiSource
    ? [...new Set(selectedRule.sources!.map((s) => s.platform))]
    : [selectedRule.sourcePlatform];
  const selectedHasCounts =
    selectedRule.sourceTrackCount != null && selectedRule.targetTrackCount != null;
  const selectedCountGap = selectedHasCounts
    ? selectedRule.sourceTrackCount! - selectedRule.targetTrackCount!
    : null;

  const versionSummary = (() => {
    const resolved = resolveRuleVersionPreferences(selectedRule);
    const hasCustom =
      Array.isArray(selectedRule.versionPriorities) && selectedRule.versionPriorities.length > 0;
    if (!hasCustom) return getVersionPolicyLabel(selectedRule.versionPolicy, isEn);
    const chain = resolved.priorities
      .slice(0, 3)
      .map((p) => t(`rules.versionPriority.short.${p}` as TranslationKey))
      .join(' > ');
    return `${resolved.followSourceFirst ? `${t('rules.versionPriority.badgeFollow')} · ` : ''}${chain}${
      resolved.priorities.length > 3 ? '…' : ''
    }${resolved.strictOnly ? ` (${t('rules.versionPriority.badgeStrict')})` : ''}`;
  })();

  const activeGuards: string[] = [];
  if (selectedRule.skipInstrumental) activeGuards.push(t('rules.skipInstrumental'));
  if (selectedRule.skipRemix) activeGuards.push(t('rules.skipRemix'));
  if (selectedRule.skipNonMusic) activeGuards.push(t('rules.skipNonMusic'));
  if (selectedRule.excludeKeywords?.trim()) activeGuards.push(t('rules.keywordFilter'));
  if (
    (selectedRule.syncMode === 'MIRROR' || selectedRule.syncMode === 'BIDIRECTIONAL') &&
    selectedRule.deleteCircuitRatio != null
  ) {
    activeGuards.push(
      t('rules.breaker', { ruleDeleteCircuitRatio: selectedRule.deleteCircuitRatio }),
    );
  }
  if (isVideoPlatform(selectedRule.targetPlatform) && selectedRule.videoOptions) {
    const priorities = resolveVideoContentPriorities(selectedRule.videoOptions);
    if (priorities.length > 0) {
      activeGuards.push(
        priorities
          .map((p) => t(`rules.videoOptions.modeBadge.${p}` as TranslationKey))
          .join(' > '),
      );
    }
  }

  const liveProgressPct =
    isSelectedSyncing &&
    latestEvent &&
    typeof latestEvent.processed === 'number' &&
    typeof latestEvent.total === 'number' &&
    latestEvent.total > 0
      ? Math.min(100, Math.round((latestEvent.processed / latestEvent.total) * 100))
      : null;

  const sourceTitleDisplay = isSelectedMultiSource
    ? selectedRule.sources!.map((s) => s.playlistName || s.playlistId).join(' + ')
    : selectedRule.sourcePlaylistName || selectedRule.sourcePlaylistId;
  const targetTitleDisplay = selectedRule.targetPlaylistName || selectedRule.targetPlaylistId;

  const latestRun = selectedRuleRuns[0] ?? null;

  const parityText = !selectedRule.enabled
    ? t('rules.deckPaused')
    : selectedHasCounts
      ? selectedCountGap === 0
        ? t('rules.inSync')
        : selectedCountGap! > 0
          ? t('rules.source2', { countGap: selectedCountGap! })
          : t('rules.target2', { absCountGap: Math.abs(selectedCountGap!) })
      : t('rules.everyM', { rulePollIntervalMinutes: selectedRule.pollIntervalMinutes });

  return (
    <div className="grid grid-cols-1 xl:grid-cols-[336px_minmax(0,1fr)] gap-4 items-start">
      {/* Left Column: High-Density Master Patch Selector List */}
      <aside className="rounded-2xl bg-white dark:bg-zinc-900/95 border border-[#E4E4E0] dark:border-zinc-800 shadow-[0_6px_20px_-14px_rgba(20,20,18,0.1)] overflow-hidden">
        <div className="px-4 py-3 border-b border-[#EEEDE9] dark:border-zinc-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <h2 className="text-[13px] font-semibold text-[#141413] dark:text-zinc-100 truncate">
              {t('rules.deckListTitle')}
            </h2>
            <span className="text-[11px] font-mono tabular-nums text-[#7C7F85] dark:text-zinc-400">
              {enabledCount}/{orderedRules.length}
            </span>
          </div>

          {pausedCount > 0 && enabledCount > 0 && (
            <div className="inline-flex items-center gap-0.5 p-0.5 rounded-lg bg-[#F3F2EE] dark:bg-zinc-800 text-[10.5px]">
              {(
                [
                  { id: 'all', label: String(orderedRules.length) },
                  { id: 'enabled', label: `${enabledCount}` },
                  { id: 'paused', label: `${pausedCount}` },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setStatusFilter(opt.id)}
                  className={cn(
                    'px-2 py-0.5 rounded-md font-mono transition-colors cursor-pointer',
                    statusFilter === opt.id
                      ? 'bg-white dark:bg-zinc-700 text-[#141413] dark:text-white font-semibold shadow-2xs'
                      : 'text-[#7A7D82] dark:text-zinc-400 hover:text-[#141413] dark:hover:text-zinc-200',
                  )}
                >
                  {opt.id === 'all'
                    ? t('rules.deckFilterAll')
                    : opt.id === 'enabled'
                      ? `${t('common.enabled')} ${opt.label}`
                      : `${t('rules.deckPaused')} ${opt.label}`}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="p-2 space-y-1 max-h-[620px] overflow-y-auto">
          {filteredRules.map((rule) => {
            const ruleIdx = orderedRules.findIndex((r) => r.id === rule.id);
            const isSelected = rule.id === selectedRule.id;
            const isSyncing = busyRuleIds.has(rule.id) || Boolean(rule.isRunning);
            const isMulti = (rule.sources?.length ?? 1) > 1;
            const srcPlatforms = isMulti
              ? [...new Set(rule.sources!.map((s) => s.platform))]
              : [rule.sourcePlatform];
            const hasCounts = rule.sourceTrackCount != null && rule.targetTrackCount != null;
            const gap = hasCounts ? rule.sourceTrackCount! - rule.targetTrackCount! : null;
            const isDragging = draggingRuleId === rule.id;
            const isDragOver = dragOverRuleId === rule.id && draggingRuleId !== rule.id;

            return (
              <div
                key={rule.id}
                draggable={orderedRules.length > 1 && !reorderingRules && statusFilter === 'all'}
                onDragStart={(e) => {
                  onDragStartRule(rule.id);
                  e.dataTransfer.effectAllowed = 'move';
                  e.dataTransfer.setData('text/plain', rule.id);
                }}
                onDragOver={(e) => {
                  if (!draggingRuleId || draggingRuleId === rule.id) return;
                  e.preventDefault();
                  e.dataTransfer.dropEffect = 'move';
                  onDragOverRule(rule.id);
                }}
                onDragLeave={() => onDragLeaveRule(rule.id)}
                onDrop={(e) => {
                  e.preventDefault();
                  onDropRule(rule.id);
                }}
                onDragEnd={onDragEndRule}
                onClick={() => setSelectedRuleId(rule.id)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setSelectedRuleId(rule.id);
                  }
                }}
                className={cn(
                  'group/item relative rounded-xl px-3 py-2.5 transition-colors cursor-pointer select-none focus:outline-none focus-visible:ring-2 focus-visible:ring-stone-400/50',
                  isSelected
                    ? 'bg-[#F2F1EC] dark:bg-zinc-800/90'
                    : 'hover:bg-[#F8F7F4] dark:hover:bg-zinc-800/45',
                  isDragging && 'opacity-45',
                  isDragOver && 'ring-1 ring-[#C94A22]',
                )}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className={cn(
                      'size-2 rounded-full shrink-0 transition-colors',
                      isSyncing
                        ? 'bg-[#D94E26] animate-pulse'
                        : rule.enabled
                          ? 'bg-[#181817] dark:bg-zinc-200'
                          : 'border border-[#B6B8BC] dark:border-zinc-600 bg-transparent',
                    )}
                  />
                  <span className="text-[10.5px] font-mono tabular-nums text-[#96999E] dark:text-zinc-500 shrink-0">
                    {String(ruleIdx + 1).padStart(2, '0')}
                  </span>
                  <span
                    className={cn(
                      'text-[13px] truncate flex-1',
                      isSelected
                        ? 'font-semibold text-[#141413] dark:text-white'
                        : rule.enabled
                          ? 'font-medium text-[#2A2B2E] dark:text-zinc-200'
                          : 'font-medium text-[#8B8E94] dark:text-zinc-500',
                    )}
                    title={rule.name}
                  >
                    {rule.name}
                  </span>

                  <div
                    className="flex items-center gap-0.5 shrink-0"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {orderedRules.length > 1 && statusFilter === 'all' && (
                      <span className="hidden group-hover/item:inline-flex items-center mr-0.5">
                        <button
                          type="button"
                          disabled={ruleIdx === 0 || reorderingRules}
                          onClick={() => onMoveRuleByOffset(ruleIdx, -1)}
                          aria-label={t('rules.moveUp')}
                          className="p-0.5 rounded text-[#8E9197] hover:text-[#141413] dark:hover:text-zinc-100 disabled:opacity-25 cursor-pointer"
                        >
                          <ChevronUp className="size-3" />
                        </button>
                        <button
                          type="button"
                          disabled={ruleIdx === orderedRules.length - 1 || reorderingRules}
                          onClick={() => onMoveRuleByOffset(ruleIdx, 1)}
                          aria-label={t('rules.moveDown')}
                          className="p-0.5 rounded text-[#8E9197] hover:text-[#141413] dark:hover:text-zinc-100 disabled:opacity-25 cursor-pointer"
                        >
                          <ChevronDown className="size-3" />
                        </button>
                        <GripVertical className="size-3 text-[#C2C4C8] dark:text-zinc-600 cursor-grab" />
                      </span>
                    )}

                    {isSyncing ? (
                      <button
                        type="button"
                        onClick={() => onCancelSyncRule(rule.id)}
                        title={t('rules.stopSync')}
                        aria-label={t('rules.stopSync')}
                        className="size-6 rounded-lg bg-[#D94E26]/12 text-[#C94A22] hover:bg-[#D94E26]/20 grid place-items-center transition-colors cursor-pointer"
                      >
                        <Loader2 className="size-3 animate-spin" />
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onSyncRule(rule.id)}
                        title={t('common.syncNow')}
                        aria-label={t('common.syncNow')}
                        className="size-6 rounded-lg text-[#7A7D82] hover:text-[#141413] hover:bg-black/[0.06] dark:text-zinc-400 dark:hover:text-white dark:hover:bg-white/[0.08] grid place-items-center opacity-0 group-hover/item:opacity-100 transition-all cursor-pointer"
                      >
                        <Play className="size-3 translate-x-[0.5px]" />
                      </button>
                    )}
                  </div>
                </div>

                <div className="mt-1.5 pl-4 flex items-center justify-between gap-2 text-[11px]">
                  <div className="flex items-center gap-1.5 min-w-0 text-[#6F7278] dark:text-zinc-400">
                    <span className="inline-flex items-center gap-0.5 shrink-0">
                      {srcPlatforms.slice(0, 2).map((p) => (
                        <PlatformLogo key={p} platform={p} className="size-3.5" />
                      ))}
                      {srcPlatforms.length > 2 && (
                        <span className="text-[9.5px] font-mono">+{srcPlatforms.length - 2}</span>
                      )}
                    </span>
                    {rule.syncMode === 'BIDIRECTIONAL' ? (
                      <ArrowLeftRight className="size-2.5 text-[#9A9DA2] shrink-0" />
                    ) : (
                      <ArrowRight className="size-2.5 text-[#9A9DA2] shrink-0" />
                    )}
                    <PlatformLogo platform={rule.targetPlatform} className="size-3.5 shrink-0" />
                    <span className="text-[#C8CACD] dark:text-zinc-600">·</span>
                    <span className="font-mono tabular-nums truncate">
                      {t('rules.everyM', { rulePollIntervalMinutes: rule.pollIntervalMinutes })}
                    </span>
                  </div>

                  <div className="shrink-0 font-mono tabular-nums text-[10.5px]">
                    {!rule.enabled ? (
                      <span className="text-[#9A9DA2] dark:text-zinc-500">
                        {t('rules.deckPaused')}
                      </span>
                    ) : hasCounts ? (
                      gap === 0 ? (
                        <span className="text-[#6E7177] dark:text-zinc-400">
                          {rule.sourceTrackCount}/{rule.targetTrackCount}
                        </span>
                      ) : (
                        <span className="text-[#C94A22] dark:text-[#EE8058] font-semibold">
                          {rule.sourceTrackCount}/{rule.targetTrackCount} ({gap! > 0 ? `+${gap}` : gap})
                        </span>
                      )
                    ) : (
                      <span className="text-[#9A9DA2] dark:text-zinc-500">
                        {syncModeLabels[rule.syncMode].label}
                      </span>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </aside>

      {/* Right Main Stage: Tactile 3D Revox Reel-to-Reel Tape Transport + Policy Matrix + Recent Runs */}
      <section className="rounded-2xl bg-white dark:bg-zinc-900/95 border border-[#E4E4E0] dark:border-zinc-800 shadow-[0_10px_28px_-16px_rgba(20,20,18,0.14)] overflow-hidden min-w-0">
        {/* 1. Playable 3D Revox Tape Transport */}
        <RevoxTapeTransport
          ruleId={selectedRule.id}
          ruleIndex={selectedRuleIndex}
          ruleName={selectedRule.name}
          isMultiSource={isSelectedMultiSource}
          sourcesCount={selectedRule.sources?.length ?? 1}
          sourcePlatforms={selectedSourcePlatforms}
          targetPlatform={selectedRule.targetPlatform}
          sourceTitle={sourceTitleDisplay}
          targetTitle={targetTitleDisplay}
          sourceTrackCount={selectedRule.sourceTrackCount}
          targetTrackCount={selectedRule.targetTrackCount}
          syncMode={selectedRule.syncMode}
          syncModeLabel={syncModeLabels[selectedRule.syncMode].label}
          enabled={selectedRule.enabled}
          isSyncing={isSelectedSyncing}
          liveProgressPct={liveProgressPct}
          liveSubtitle={latestEvent?.trackTitle || latestEvent?.message || t('app.syncing')}
          parityText={parityText}
          parityHasGap={Boolean(selectedHasCounts && selectedCountGap !== 0)}
          onToggleEnabled={() => onToggleRule(selectedRule)}
          onSyncNow={() => onSyncRule(selectedRule.id)}
          onCancelSync={() => onCancelSyncRule(selectedRule.id)}
          t={t}
        />

        {/* 2. Full Policy & Spec Matrix */}
        <div className="px-5 sm:px-6 py-3.5 border-b border-[#EEEDE9] dark:border-zinc-800 bg-white dark:bg-zinc-900">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-y-3 gap-x-5">
            <div className="min-w-0">
              <div className="text-[10.5px] text-[#8A8D93] dark:text-zinc-500">
                {t('rules.deckScheduleLabel')}
              </div>
              <div className="mt-0.5 text-[12.5px] font-medium text-[#181817] dark:text-zinc-100 flex items-center gap-1.5 flex-wrap">
                <span className="font-mono tabular-nums">
                  {t('rules.everyM', { rulePollIntervalMinutes: selectedRule.pollIntervalMinutes })}
                </span>
                {selectedRule.idleSyncOnly && (
                  <span className="inline-flex items-center gap-0.5 text-[11px] font-mono text-[#6B6E74] dark:text-zinc-400">
                    <Moon className="size-3" />
                    {selectedRule.idleStartTime || '00:00'}–{selectedRule.idleEndTime || '07:00'}
                  </span>
                )}
              </div>
            </div>

            <div className="min-w-0">
              <div className="text-[10.5px] text-[#8A8D93] dark:text-zinc-500">
                {t('rules.deckVersionLabel')}
              </div>
              <div
                className="mt-0.5 text-[12.5px] font-medium text-[#181817] dark:text-zinc-100 truncate"
                title={versionSummary}
              >
                {versionSummary}
              </div>
            </div>

            <div className="min-w-0">
              <div className="text-[10.5px] text-[#8A8D93] dark:text-zinc-500">
                {t('rules.deckFiltersLabel')}
              </div>
              <div
                className="mt-0.5 text-[12.5px] font-medium text-[#181817] dark:text-zinc-100 truncate"
                title={activeGuards.join(' · ')}
              >
                {activeGuards.length > 0 ? activeGuards.join(' · ') : t('rules.deckDefaultPolicy')}
              </div>
            </div>

            <div className="min-w-0">
              <div className="text-[10.5px] text-[#8A8D93] dark:text-zinc-500">
                {t('rules.deckLastRunLabel')}
              </div>
              <div className="mt-0.5 text-[12.5px] font-mono tabular-nums text-[#181817] dark:text-zinc-100 truncate">
                {latestRun ? (
                  <span className="inline-flex items-center gap-1.5">
                    <span>{formatRunTimestamp(latestRun.startedAt, locale)}</span>
                    <span
                      className={cn(
                        'text-[11px]',
                        latestRun.status === 'FAILED'
                          ? 'text-rose-600 dark:text-rose-400'
                          : latestRun.addedCount > 0
                            ? 'text-[#C94A22] dark:text-[#EE8058]'
                            : 'text-[#6E7177] dark:text-zinc-400',
                      )}
                    >
                      +{latestRun.addedCount}
                    </span>
                  </span>
                ) : (
                  <span className="font-sans text-[#9A9DA2] dark:text-zinc-500">
                    {t('history.noSyncRunsYet')}
                  </span>
                )}
              </div>
            </div>
          </div>

          {selectedRule.notes?.trim() && (
            <div className="mt-2.5 pt-2.5 border-t border-[#F3F2EE] dark:border-zinc-800/80 text-xs text-[#6B6E74] dark:text-zinc-400 truncate">
              {t('rules.notes')}
              {selectedRule.notes}
            </div>
          )}
        </div>

        {/* 3. Studio Transport Action Rail */}
        <div className="px-5 sm:px-6 py-3 border-b border-[#EEEDE9] dark:border-zinc-800 bg-[#FAFAF8]/80 dark:bg-zinc-900/60 flex items-center justify-between gap-2.5 flex-wrap">
          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              disabled={isSelectedDiffLoading}
              onClick={() => onOpenDiff(selectedRule.id)}
              className="h-8 px-3 rounded-lg bg-white dark:bg-zinc-900 hover:bg-[#F3F2EE] dark:hover:bg-zinc-800 border border-[#DFDED9] dark:border-zinc-700 text-xs font-medium text-[#242528] dark:text-zinc-200 inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
            >
              {isSelectedDiffLoading ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <GitCompareArrows className="size-3.5 text-[#686B70] dark:text-zinc-400" />
              )}
              <span>{isSelectedDiffLoading ? t('rules.loading') : t('rules.diff')}</span>
            </button>

            <button
              type="button"
              disabled={isSelectedDryRunning}
              onClick={() => onDryRun(selectedRule.id)}
              className="h-8 px-3 rounded-lg bg-white dark:bg-zinc-900 hover:bg-[#F3F2EE] dark:hover:bg-zinc-800 border border-[#DFDED9] dark:border-zinc-700 text-xs font-medium text-[#242528] dark:text-zinc-200 inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
            >
              {isSelectedDryRunning ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <Eye className="size-3.5 text-[#686B70] dark:text-zinc-400" />
              )}
              <span>{isSelectedDryRunning ? t('rules.previewing') : t('rules.dryRun')}</span>
            </button>

            <button
              type="button"
              disabled={isSelectedSyncing || isSelectedRetrying}
              onClick={() => onRetryNotFound(selectedRule)}
              title={
                isLocalMediaPlatform(selectedRule.targetPlatform)
                  ? t('rules.triggerLocalLibraryScan')
                  : t('rules.bypassRetryCooldownAnd')
              }
              className="h-8 px-3 rounded-lg bg-white dark:bg-zinc-900 hover:bg-[#F3F2EE] dark:hover:bg-zinc-800 border border-[#DFDED9] dark:border-zinc-700 text-xs font-medium text-[#242528] dark:text-zinc-200 inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-45"
            >
              {isSelectedRetrying ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <RotateCcw className="size-3.5 text-[#686B70] dark:text-zinc-400" />
              )}
              <span>{isSelectedRetrying ? t('rules.retrying') : t('rules.backfill')}</span>
            </button>

            <span className="h-4 w-[1px] bg-[#E3E2DD] dark:bg-zinc-700 mx-1 hidden sm:inline-block" />

            <button
              type="button"
              onClick={() => onEditRule(selectedRule)}
              className="h-8 px-2.5 rounded-lg bg-white dark:bg-zinc-900 hover:bg-[#F3F2EE] dark:hover:bg-zinc-800 border border-[#DFDED9] dark:border-zinc-700 text-xs font-medium text-[#242528] dark:text-zinc-200 inline-flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <Pencil className="size-3 text-[#686B70] dark:text-zinc-400" />
              <span>{t('rules.deckEditBtn')}</span>
            </button>

            <button
              type="button"
              onClick={() => onCloneRule(selectedRule)}
              title={t('rules.duplicateAsNewRule')}
              aria-label={t('rules.duplicateRule', { ruleName: selectedRule.name })}
              className="size-8 rounded-lg bg-white dark:bg-zinc-900 hover:bg-[#F3F2EE] dark:hover:bg-zinc-800 border border-[#DFDED9] dark:border-zinc-700 text-[#686B70] hover:text-[#141413] dark:text-zinc-400 dark:hover:text-white grid place-items-center transition-colors cursor-pointer"
            >
              <Copy className="size-3.5" />
            </button>

            <button
              type="button"
              onClick={() => onDeleteRule(selectedRule)}
              title={t('rules.deleteRule2')}
              aria-label={t('rules.deleteRule', { ruleName: selectedRule.name })}
              className="size-8 rounded-lg bg-white dark:bg-zinc-900 hover:bg-rose-50 dark:hover:bg-rose-950/40 border border-[#DFDED9] dark:border-zinc-700 text-[#85888E] hover:text-rose-600 hover:border-rose-200 dark:hover:text-rose-400 grid place-items-center transition-colors cursor-pointer"
            >
              <Trash2 className="size-3.5" />
            </button>
          </div>

          {isSelectedSyncing ? (
            <button
              type="button"
              onClick={() => onCancelSyncRule(selectedRule.id)}
              className="h-8 px-4 rounded-lg bg-[#C94A22] hover:bg-[#B23F1B] text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer"
            >
              <Square className="size-3 fill-current" />
              <span>{t('rules.stopSync')}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onSyncRule(selectedRule.id)}
              className="h-8 px-4 rounded-lg bg-[#151514] hover:bg-[#262624] active:scale-[0.985] dark:bg-zinc-100 dark:hover:bg-white text-white dark:text-zinc-950 text-xs font-semibold inline-flex items-center gap-1.5 shadow-xs transition-all cursor-pointer"
            >
              <Play className="size-3 fill-current" />
              <span>{t('common.syncNow')}</span>
            </button>
          )}
        </div>

        {/* 4. Recent Sync Runs Ledger for Selected Rule */}
        <div className="px-5 sm:px-6 py-3.5 bg-white dark:bg-zinc-900">
          <div className="flex items-center justify-between gap-2 mb-2">
            <h4 className="text-[11.5px] font-semibold text-[#474A50] dark:text-zinc-300">
              {t('rules.deckRecentRunsTitle')}
            </h4>
            {selectedRuleRuns.length > 0 && (
              <span className="text-[10.5px] font-mono text-[#96999E] dark:text-zinc-500">
                {selectedRuleRuns.length}
              </span>
            )}
          </div>

          {selectedRuleRuns.length === 0 ? (
            <p className="text-xs text-[#96999E] dark:text-zinc-500 py-1.5">
              {t('rules.deckNoRunsYet')}
            </p>
          ) : (
            <div className="divide-y divide-[#F2F1ED] dark:divide-zinc-800/80">
              {selectedRuleRuns.map((run) => {
                const isFailed = run.status === 'FAILED';
                const isRunning = run.status === 'RUNNING';
                return (
                  <div
                    key={run.id}
                    className="py-2 flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      <span
                        className={cn(
                          'size-1.5 rounded-full shrink-0',
                          isRunning
                            ? 'bg-[#D94E26] animate-pulse'
                            : isFailed
                              ? 'bg-rose-500'
                              : run.status === 'PARTIAL'
                                ? 'bg-amber-500'
                                : 'bg-[#181817] dark:bg-zinc-300',
                        )}
                      />
                      <span className="font-mono tabular-nums text-[11.5px] text-[#55585E] dark:text-zinc-300 shrink-0">
                        {formatRunTimestamp(run.startedAt, locale)}
                      </span>
                      {run.dryRun && (
                        <span className="px-1.5 py-0.5 rounded bg-[#F3F2EE] dark:bg-zinc-800 text-[10px] font-medium text-[#686B70] dark:text-zinc-400 shrink-0">
                          {t('rules.dryRun')}
                        </span>
                      )}
                      {isFailed && run.errorMessage ? (
                        <span
                          className="text-rose-600 dark:text-rose-400 truncate"
                          title={run.errorMessage}
                        >
                          {run.errorMessage}
                        </span>
                      ) : (
                        <div className="flex items-center gap-2.5 font-mono tabular-nums text-[11px] text-[#6E7177] dark:text-zinc-400 truncate">
                          <span
                            className={cn(
                              run.addedCount > 0 && 'text-[#181817] dark:text-zinc-100 font-semibold',
                            )}
                          >
                            +{run.addedCount} {t('history.added')}
                          </span>
                          {(run.removedCount ?? 0) > 0 && (
                            <span>
                              -{run.removedCount} {t('history.removed')}
                            </span>
                          )}
                          {run.reviewCount > 0 && (
                            <span className="text-[#C94A22] dark:text-[#EE8058]">
                              {run.reviewCount} {t('common.review')}
                            </span>
                          )}
                          {run.notFoundCount > 0 && (
                            <span>
                              {run.notFoundCount} {t('common.notFound')}
                            </span>
                          )}
                        </div>
                      )}
                    </div>

                    <span className="font-mono tabular-nums text-[11px] text-[#96999E] dark:text-zinc-500 shrink-0">
                      {formatRunDuration(run.startedAt, run.finishedAt)}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
