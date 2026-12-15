import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Copy,
  Eye,
  FastForward,
  GitCompareArrows,
  GripVertical,
  Loader2,
  Moon,
  Pencil,
  Play,
  Rewind,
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
  const vuLeftNeedleRef = useRef<SVGLineElement | null>(null);
  const vuRightNeedleRef = useRef<SVGLineElement | null>(null);

  const angleRef = useRef<number>(18);
  const velocityRef = useRef<number>(0); // deg/sec
  const vuLRef = useRef<number>(-36);
  const vuRRef = useRef<number>(-36);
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

      // Analog VU meter needle ballistics (gentle harmonic bounce while moving, resting at -36deg when idle)
      const speedNorm = Math.min(1, Math.abs(velocityRef.current) / 95);
      const tSec = now / 1000;
      const targetVuL =
        speedNorm > 0.04
          ? -34 + speedNorm * (36 + Math.sin(tSec * 9.3) * 11 + Math.sin(tSec * 21.1) * 5)
          : -36;
      const targetVuR =
        speedNorm > 0.04
          ? -34 + speedNorm * (34 + Math.cos(tSec * 8.1) * 12 + Math.sin(tSec * 17.7) * 5)
          : -36;
      vuLRef.current += (targetVuL - vuLRef.current) * Math.min(1, dt * 11);
      vuRRef.current += (targetVuR - vuRRef.current) * Math.min(1, dt * 11);

      if (vuLeftNeedleRef.current) {
        vuLeftNeedleRef.current.setAttribute(
          'transform',
          `rotate(${vuLRef.current.toFixed(1)} 338 78)`,
        );
      }
      if (vuRightNeedleRef.current) {
        vuRightNeedleRef.current.setAttribute(
          'transform',
          `rotate(${vuRRef.current.toFixed(1)} 422 78)`,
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
      ? Math.round(44 + (sourceTrackCount / maxTracks) * 28)
      : 62;
  const rightPackR =
    targetTrackCount != null
      ? Math.round(44 + (targetTrackCount / maxTracks) * 28)
      : 62;

  // Real tangential anchor points on the bottom-inner edges of left & right tape packs
  const leftTapeX = (138 + leftPackR * 0.42).toFixed(1);
  const leftTapeY = (104 + leftPackR * 0.91).toFixed(1);
  const rightTapeX = (622 - rightPackR * 0.42).toFixed(1);
  const rightTapeY = (104 + rightPackR * 0.91).toFixed(1);

  const isEngaged = isSyncing || windMode !== null || draggingReel !== null;

  return (
    <div className="relative bg-gradient-to-b from-[#232529] via-[#191B1F] to-[#131417] text-stone-100 border-b border-black/50 shadow-[inset_0_1px_0_rgba(255,255,255,0.09),inset_0_-10px_24px_rgba(0,0,0,0.45)] overflow-hidden select-none">
      {/* Subtle overhead studio spotlight & brushed gunmetal grain */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_75%_60%_at_50%_0%,rgba(255,255,255,0.075)_0%,transparent_72%)]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-[0.14]"
        style={{
          backgroundImage:
            'repeating-linear-gradient(0deg, rgba(255,255,255,0.16) 0px, rgba(255,255,255,0.16) 1px, transparent 1px, transparent 3px)',
        }}
      />

      {/* Four precision machined corner chassis screws */}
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
            'pointer-events-none absolute z-20 size-2.5 rounded-full bg-[radial-gradient(circle_at_35%_35%,#686D76_0%,#34373D_58%,#17191C_100%)] shadow-[inset_0_0.5px_1px_rgba(255,255,255,0.28),0_1px_2px_rgba(0,0,0,0.7)] grid place-items-center',
            sc.pos,
          )}
        >
          <span className={cn('relative block size-1.5 opacity-65', sc.rot)}>
            <span className="absolute inset-x-0 top-1/2 -translate-y-1/2 h-[1px] bg-black" />
            <span className="absolute inset-y-0 left-1/2 -translate-x-1/2 w-[1px] bg-black" />
          </span>
        </span>
      ))}

      {/* Top Engraved Deck Title Bar */}
      <div className="relative z-10 px-6 sm:px-7 pt-3.5 pb-1 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="px-1.5 py-0.5 rounded bg-white/[0.07] border border-white/[0.11] text-[10px] font-mono tracking-wider text-stone-300 shrink-0 shadow-[inset_0_1px_2px_rgba(0,0,0,0.4)]">
            CH {String(ruleIndex + 1).padStart(2, '0')}
          </span>
          <h3
            className="text-[15px] sm:text-[16px] font-semibold tracking-tight text-white truncate"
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
          {/* Mechanical 4-digit odometer tape counter */}
          <span className="hidden sm:inline-flex items-center gap-[1px] px-1.5 py-0.5 rounded bg-[#0C0D0F] border border-white/[0.1] shadow-[inset_0_2px_4px_rgba(0,0,0,0.85)] font-mono text-[10.5px] tabular-nums tracking-[0.16em] text-stone-200">
            {String(tapeCounter).padStart(4, '0')}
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

      {/* Unified Physical 3D Revox Reel-to-Reel SVG Transport */}
      <div className="relative z-10 px-3 sm:px-5">
        <svg
          ref={svgRef}
          viewBox="0 0 760 216"
          className="w-full h-auto max-h-[218px] block overflow-visible"
        >
          <defs>
            <linearGradient id="ts-revox-metal" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#F2F4F7" />
              <stop offset="28%" stopColor="#B8BEC7" />
              <stop offset="52%" stopColor="#ECEFF2" />
              <stop offset="78%" stopColor="#868D97" />
              <stop offset="100%" stopColor="#D3D7DD" />
            </linearGradient>
            <linearGradient id="ts-revox-headplate" x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#DDE1E6" />
              <stop offset="50%" stopColor="#C1C6CE" />
              <stop offset="100%" stopColor="#9FA5AE" />
            </linearGradient>
            <linearGradient id="ts-revox-chrome" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#7A808A" />
              <stop offset="35%" stopColor="#F1F3F6" />
              <stop offset="65%" stopColor="#B5BBC3" />
              <stop offset="100%" stopColor="#6D737C" />
            </linearGradient>
            <radialGradient id="ts-revox-tape-pack" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#1B1512" />
              <stop offset="68%" stopColor="#2D221C" />
              <stop offset="94%" stopColor="#1E1612" />
              <stop offset="100%" stopColor="#120D0A" />
            </radialGradient>
            <radialGradient id="ts-revox-reel-shadow" cx="50%" cy="50%" r="50%">
              <stop offset="62%" stopColor="rgba(0,0,0,0.68)" />
              <stop offset="100%" stopColor="rgba(0,0,0,0)" />
            </radialGradient>
            <linearGradient id="ts-revox-vu-glass" x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#F3EFE4" />
              <stop offset="100%" stopColor="#DDD6C5" />
            </linearGradient>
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

          {/* Subtle recessed brushed-aluminum mounting plate behind center VU & headblock */}
          <rect
            x="272"
            y="18"
            width="216"
            height="174"
            rx="12"
            fill="#141518"
            stroke="rgba(255,255,255,0.08)"
            strokeWidth="1"
          />

          {/* Twin Recessed Warm-Backlit Analog VU Meters (Upper Center) */}
          <g aria-hidden="true">
            {[
              { cx: 338, x: 292, label: 'CH L' },
              { cx: 422, x: 376, label: 'CH R' },
            ].map((vu, idx) => (
              <g key={vu.label}>
                {/* Deep bezel */}
                <rect
                  x={vu.x}
                  y="30"
                  width="76"
                  height="48"
                  rx="6"
                  fill="#0B0C0E"
                  stroke="rgba(255,255,255,0.14)"
                  strokeWidth="1"
                />
                {/* Warm backlit paper dial */}
                <rect
                  x={vu.x + 3}
                  y="33"
                  width="70"
                  height="42"
                  rx="4"
                  fill="url(#ts-revox-vu-glass)"
                  opacity={enabled || isEngaged ? 0.94 : 0.42}
                />
                {/* Calibrated dB arc & overload red zone */}
                <path
                  d={`M ${vu.cx - 25} 58 A 30 30 0 0 1 ${vu.cx + 12} 47`}
                  fill="none"
                  stroke="#2B2926"
                  strokeWidth="1.2"
                />
                <path
                  d={`M ${vu.cx + 13} 47 A 30 30 0 0 1 ${vu.cx + 25} 58`}
                  fill="none"
                  stroke="#C94A22"
                  strokeWidth="1.8"
                />
                {/* Tiny VU tick hairlines */}
                {[-32, -16, 0, 14, 28].map((deg) => (
                  <line
                    key={deg}
                    x1={vu.cx}
                    y1="44"
                    x2={vu.cx}
                    y2="47.5"
                    stroke={deg >= 14 ? '#C94A22' : '#3A3732'}
                    strokeWidth="0.9"
                    transform={`rotate(${deg} ${vu.cx} 76)`}
                  />
                ))}
                <text
                  x={vu.cx}
                  y="66"
                  textAnchor="middle"
                  fontSize="7"
                  fontFamily="ui-monospace, SFMono-Regular, monospace"
                  fontWeight="700"
                  fill="#544F46"
                  letterSpacing="0.8"
                >
                  VU · {idx === 0 ? 'L' : 'R'}
                </text>
                {/* Live spring-damped needle */}
                <line
                  ref={idx === 0 ? vuLeftNeedleRef : vuRightNeedleRef}
                  x1={vu.cx}
                  y1="75"
                  x2={vu.cx}
                  y2="41"
                  stroke="#171614"
                  strokeWidth="1.35"
                  strokeLinecap="round"
                  transform={`rotate(-36 ${vu.cx} 78)`}
                />
                {/* Lower needle pivot shroud */}
                <path
                  d={`M ${vu.cx - 8} 75 A 8 8 0 0 1 ${vu.cx + 8} 75 Z`}
                  fill="#191A1D"
                />
                {/* Top specular glass glint */}
                <rect
                  x={vu.x + 3}
                  y="33"
                  width="70"
                  height="15"
                  rx="3"
                  fill="rgba(255,255,255,0.22)"
                />
              </g>
            ))}
          </g>

          {/* Cast depth shadows under both reels */}
          <circle cx="141" cy="110" r="89" fill="url(#ts-revox-reel-shadow)" />
          <circle cx="625" cy="110" r="89" fill="url(#ts-revox-reel-shadow)" />

          {/* Continuous Physical Ferric Magnetic Tape Path (connected tangentially to BOTH tape packs!) */}
          <g aria-hidden="true">
            <path
              d={`M ${leftTapeX} ${leftTapeY} L 243 172 Q 250 176 260 176 L 500 176 Q 510 176 517 172 L ${rightTapeX} ${rightTapeY}`}
              fill="none"
              stroke="#2C221D"
              strokeWidth="4.2"
              strokeLinecap="round"
            />
            <path
              d={`M ${leftTapeX} ${leftTapeY} L 243 172 Q 250 176 260 176 L 500 176 Q 510 176 517 172 L ${rightTapeX} ${rightTapeY}`}
              fill="none"
              stroke={isSyncing ? '#DE5526' : 'rgba(236,222,208,0.26)'}
              strokeWidth={isSyncing ? '1.3' : '0.9'}
              strokeDasharray={isSyncing ? '6 5' : undefined}
              strokeLinecap="round"
            />
          </g>

          {/* Three Polished Chrome Magnetic Tape Heads along the lower tape path */}
          <g aria-hidden="true">
            {[320, 380, 440].map((hx) => (
              <g key={hx}>
                <rect
                  x={hx - 12}
                  y="156"
                  width="24"
                  height="18"
                  rx="4"
                  fill="url(#ts-revox-chrome)"
                  stroke="#1A1C1F"
                  strokeWidth="1"
                />
                {/* Vertical magnetic gap slit */}
                <line x1={hx} y1="158" x2={hx} y2="173" stroke="#18191B" strokeWidth="1.2" />
              </g>
            ))}

            {/* Capstan Steel Spindle + Articulated Rubber Pinch Roller (snaps UP when engaged!) */}
            <circle cx="472" cy="166" r="4.2" fill="url(#ts-revox-chrome)" stroke="#111214" strokeWidth="1" />
            <g
              className="transition-transform duration-250 ease-out"
              style={{ transform: isEngaged ? 'translateY(-5px)' : 'translateY(0px)' }}
            >
              <circle cx="472" cy="186" r="10.5" fill="#18191B" stroke="#36393F" strokeWidth="1.2" />
              <circle cx="472" cy="186" r="4.6" fill="url(#ts-revox-metal)" />
              <circle cx="472" cy="186" r="1.8" fill="#18191B" />
            </g>
          </g>

          {/* Machined Brushed-Aluminum Revox Headblock Cover Plate */}
          <g>
            <rect
              x="284"
              y="92"
              width="192"
              height="68"
              rx="8"
              fill="url(#ts-revox-headplate)"
              stroke="rgba(255,255,255,0.45)"
              strokeWidth="0.9"
            />
            {/* Recessed inner dark OLED/enamel badge window on headblock */}
            <rect
              x="298"
              y="102"
              width="164"
              height="48"
              rx="6"
              fill="#17191D"
              stroke="rgba(0,0,0,0.45)"
              strokeWidth="1"
            />
            {/* Four corner headblock screws */}
            {[
              [291, 99],
              [469, 99],
              [291, 153],
              [469, 153],
            ].map(([sx, sy]) => (
              <circle
                key={`${sx}-${sy}`}
                cx={sx}
                cy={sy}
                r="2.4"
                fill="#767C86"
                stroke="#43474E"
                strokeWidth="0.7"
              />
            ))}

            {/* Headblock status text */}
            <text
              x="380"
              y="122"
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
                <rect x="314" y="131" width="132" height="4" rx="2" fill="rgba(255,255,255,0.12)" />
                <rect
                  x="314"
                  y="131"
                  width={Math.max(18, Math.round(((liveProgressPct ?? 35) / 100) * 132))}
                  height="4"
                  rx="2"
                  fill="#DE5526"
                />
                <text
                  x="380"
                  y="145"
                  textAnchor="middle"
                  fontSize="9"
                  fontFamily="ui-monospace, SFMono-Regular, monospace"
                  fill="#A5AAB2"
                >
                  {liveSubtitle.slice(0, 22)}
                </text>
              </>
            ) : (
              <text
                x="380"
                y="140"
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

          {/* Left & Right Rotating Stainless Tension Guide Rollers */}
          {[
            { cx: 250, ref: leftRollerRef },
            { cx: 510, ref: rightRollerRef },
          ].map((roller) => (
            <g key={roller.cx} ref={roller.ref} transform={`rotate(0 ${roller.cx} 162)`}>
              <circle
                cx={roller.cx}
                cy="162"
                r="12"
                fill="url(#ts-revox-metal)"
                stroke="#111215"
                strokeWidth="1.2"
              />
              <circle cx={roller.cx} cy="162" r="8.2" fill="#2A2D33" />
              <circle cx={roller.cx} cy="162" r="4" fill="#D2D6DC" />
              {/* Tiny machined radial dot so rotation is visibly smooth */}
              <circle cx={roller.cx} cy="155.5" r="1.2" fill="#B8BEC6" />
            </g>
          ))}

          {/* LEFT SCULPTURAL 3-SPOKE ALUMINUM MASTER REEL (Interactive Pointer-Draggable!) */}
          <g>
            {/* Wound ferric magnetic tape pack */}
            <circle cx="138" cy="104" r={leftPackR} fill="url(#ts-revox-tape-pack)" />
            <circle
              cx="138"
              cy="104"
              r={Math.max(30, leftPackR - 7)}
              fill="none"
              stroke="rgba(255,255,255,0.06)"
              strokeWidth="0.9"
            />
            <g ref={leftRotorRef} transform="rotate(18 138 104)">
              <circle
                cx="138"
                cy="104"
                r="82"
                fill="url(#ts-revox-metal)"
                mask="url(#ts-revox-flange-mask-l)"
              />
              <circle cx="138" cy="104" r="82" fill="none" stroke="rgba(255,255,255,0.5)" strokeWidth="1.2" />
              <circle cx="138" cy="104" r="80.2" fill="none" stroke="rgba(0,0,0,0.4)" strokeWidth="0.9" />
              {/* NAB 3-screw machined hub */}
              <circle cx="138" cy="104" r="28" fill="#212327" stroke="rgba(255,255,255,0.22)" strokeWidth="1.2" />
              <circle cx="138" cy="104" r="19" fill="url(#ts-revox-metal)" />
              <circle cx="138" cy="104" r="8" fill="#121316" stroke="rgba(255,255,255,0.28)" strokeWidth="1" />
              {[30, 150, 270].map((deg) => (
                <circle
                  key={deg}
                  cx="138"
                  cy="80.5"
                  r="2.2"
                  fill="#8F96A0"
                  transform={`rotate(${deg} 138 104)`}
                />
              ))}
            </g>
            {/* Interactive drag target over Left Reel */}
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

          {/* RIGHT SCULPTURAL 3-SPOKE ALUMINUM COPY REEL (Interactive Pointer-Draggable!) */}
          <g>
            <circle cx="622" cy="104" r={rightPackR} fill="url(#ts-revox-tape-pack)" />
            <circle
              cx="622"
              cy="104"
              r={Math.max(30, rightPackR - 7)}
              fill="none"
              stroke="rgba(255,255,255,0.06)"
              strokeWidth="0.9"
            />
            <g ref={rightRotorRef} transform="rotate(44 622 104)">
              <circle
                cx="622"
                cy="104"
                r="82"
                fill="url(#ts-revox-metal)"
                mask="url(#ts-revox-flange-mask-r)"
              />
              <circle cx="622" cy="104" r="82" fill="none" stroke="rgba(255,255,255,0.5)" strokeWidth="1.2" />
              <circle cx="622" cy="104" r="80.2" fill="none" stroke="rgba(0,0,0,0.4)" strokeWidth="0.9" />
              <circle cx="622" cy="104" r="28" fill="#212327" stroke="rgba(255,255,255,0.22)" strokeWidth="1.2" />
              <circle cx="622" cy="104" r="19" fill="url(#ts-revox-metal)" />
              <circle cx="622" cy="104" r="8" fill="#121316" stroke="rgba(255,255,255,0.28)" strokeWidth="1" />
              {[30, 150, 270].map((deg) => (
                <circle
                  key={deg}
                  cx="622"
                  cy="80.5"
                  r="2.2"
                  fill="#8F96A0"
                  transform={`rotate(${deg} 622 104)`}
                />
              ))}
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

      {/* Bottom Silkscreen Channel Plate: Source Spec · Tactile REW/PLAY/FF Keys · Target Spec */}
      <div className="relative z-10 px-6 sm:px-7 pt-1 pb-4 grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-3">
        {/* Left: Source silkscreen label */}
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="size-7 rounded-lg bg-white/[0.06] border border-white/[0.1] grid place-items-center shrink-0">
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

        {/* Center: Tactile Mechanical Hardware Transport Switches (Hold/Click REW · SYNC · FF) */}
        <div className="flex items-center justify-center gap-1.5 shrink-0">
          <button
            type="button"
            onPointerDown={() => setWindMode('rew')}
            onPointerUp={() => setWindMode(null)}
            onPointerLeave={() => setWindMode(null)}
            onPointerCancel={() => setWindMode(null)}
            title="REW"
            aria-label="REW"
            className={cn(
              'h-7 w-9 rounded-md border grid place-items-center transition-all cursor-pointer',
              windMode === 'rew'
                ? 'bg-[#D6DAE0] border-white text-stone-950 shadow-[inset_0_2px_4px_rgba(0,0,0,0.3)] translate-y-[0.5px]'
                : 'bg-gradient-to-b from-[#33363C] to-[#232529] border-white/[0.12] text-stone-300 hover:text-white shadow-[0_2px_4px_rgba(0,0,0,0.45),inset_0_1px_0_rgba(255,255,255,0.12)]',
            )}
          >
            <Rewind className="size-3.5" />
          </button>

          <button
            type="button"
            onClick={isSyncing ? onCancelSync : onSyncNow}
            title={isSyncing ? t('rules.stopSync') : t('common.syncNow')}
            aria-label={isSyncing ? t('rules.stopSync') : t('common.syncNow')}
            className={cn(
              'h-7 px-3 rounded-md border inline-flex items-center gap-1 text-[10.5px] font-mono font-semibold tracking-wider transition-all cursor-pointer',
              isSyncing
                ? 'bg-[#C94A22] border-[#E8734A] text-white shadow-[inset_0_1px_3px_rgba(0,0,0,0.3)]'
                : 'bg-gradient-to-b from-[#3A3E45] to-[#26292E] border-white/[0.15] text-stone-100 hover:from-[#464B54] hover:to-[#2F3339] shadow-[0_2px_5px_rgba(0,0,0,0.5),inset_0_1px_0_rgba(255,255,255,0.16)]',
            )}
          >
            {isSyncing ? (
              <Square className="size-2.5 fill-current" />
            ) : (
              <Play className="size-2.5 fill-current text-[#F07A50]" />
            )}
            <span>{isSyncing ? 'STOP' : 'RUN'}</span>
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
              'h-7 w-9 rounded-md border grid place-items-center transition-all cursor-pointer',
              windMode === 'ff'
                ? 'bg-[#D6DAE0] border-white text-stone-950 shadow-[inset_0_2px_4px_rgba(0,0,0,0.3)] translate-y-[0.5px]'
                : 'bg-gradient-to-b from-[#33363C] to-[#232529] border-white/[0.12] text-stone-300 hover:text-white shadow-[0_2px_4px_rgba(0,0,0,0.45),inset_0_1px_0_rgba(255,255,255,0.12)]',
            )}
          >
            <FastForward className="size-3.5" />
          </button>
        </div>

        {/* Right: Target silkscreen label */}
        <div className="flex items-center sm:flex-row-reverse gap-2.5 min-w-0 sm:text-right">
          <span className="size-7 rounded-lg bg-white/[0.06] border border-white/[0.1] grid place-items-center shrink-0">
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
