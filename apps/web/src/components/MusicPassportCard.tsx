import { useMemo, useState } from 'react';
import {
  Disc3,
  Download,
  ExternalLink,
  Headphones,
  Loader2,
  Music2,
  Pause,
  Play,
  ReceiptText,
  RefreshCw,
  Sun,
} from 'lucide-react';
import type {
  DashboardDecadeKey,
  DashboardMosaicCoverDto,
  DashboardPassportDto,
  Platform,
} from '@tunesync/shared';
import { api } from '../api';
import { getPlatformLabel } from './Badges';
import { PlatformLogo } from './PlatformLogos';
import { getTrackLinks } from './TrackOpenLinks';
import { cn } from './ui';
import { useI18n } from '../lib/i18n';

export type PassportTheme = 'paper' | 'vinyl' | 'receipt';
type MosaicClickTarget = Platform | 'preview';

const PASSPORT_THEME_KEY = 'tunesync:passport-theme';
const MOSAIC_CLICK_TARGET_KEY = 'tunesync:mosaic-click-target';

const LAUNCHABLE_PLATFORMS: Platform[] = [
  'spotify',
  'apple_music',
  'netease',
  'qqmusic',
  'tidal',
  'deezer',
  'youtube_music',
  'qobuz',
];

interface MusicPassportCardProps {
  passport: DashboardPassportDto;
  dateKey: string;
  activeTrackKey: string | null;
  loadingTrackKey: string | null;
  isPlaying: boolean;
  onPlayCover: (cover: DashboardMosaicCoverDto) => void;
  onCycleLens?: () => void;
  cyclingLens?: boolean;
  onNotify: (msg: string, isError?: boolean) => void;
}

function formatListeningDuration(
  totalDurationMs: number,
  t: ReturnType<typeof useI18n>['t'],
): string {
  const hours = totalDurationMs / 3_600_000;
  if (hours >= 24) {
    return t('home.listenDays', { days: (hours / 24).toFixed(1) });
  }
  return t('home.listenHours', { hours: Math.max(1, Math.round(hours)) });
}

function getDecadeLabel(
  decade: DashboardDecadeKey,
  t: ReturnType<typeof useI18n>['t'],
): string {
  switch (decade) {
    case 'before90s':
      return t('home.decadeBefore90s');
    case '90s':
      return t('home.decade90s');
    case '00s':
      return t('home.decade00s');
    case '10s':
      return t('home.decade10s');
    case '20s':
      return t('home.decade20s');
  }
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function loadProxiedImage(rawUrl: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    const timer = window.setTimeout(() => {
      img.onload = null;
      img.onerror = null;
      resolve(null);
    }, 4500);
    img.onload = () => {
      window.clearTimeout(timer);
      resolve(img);
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      resolve(null);
    };
    img.src = api.getDashboardCoverProxyUrl(rawUrl);
  });
}

function drawCroppedCover(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  x: number,
  y: number,
  size: number,
  radius: number,
): void {
  ctx.save();
  drawRoundedRect(ctx, x, y, size, size, radius);
  ctx.clip();
  const minSide = Math.min(img.naturalWidth || size, img.naturalHeight || size);
  const sx = ((img.naturalWidth || size) - minSide) / 2;
  const sy = ((img.naturalHeight || size) - minSide) / 2;
  ctx.drawImage(img, sx, sy, minSide, minSide, x, y, size, size);
  ctx.restore();
}

function drawFallbackVinylTile(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  radius: number,
  isDark: boolean,
): void {
  ctx.save();
  drawRoundedRect(ctx, x, y, size, size, radius);
  ctx.fillStyle = isDark ? '#1e2025' : '#ecebe7';
  ctx.fill();
  ctx.strokeStyle = isDark ? 'rgba(255,255,255,0.08)' : 'rgba(28,25,23,0.08)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(x + size / 2, y + size / 2, size * 0.34, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(x + size / 2, y + size / 2, size * 0.12, 0, Math.PI * 2);
  ctx.fillStyle = isDark ? '#2d3038' : '#d6d3cd';
  ctx.fill();
  ctx.restore();
}

function formatTrackClock(ms?: number): string {
  if (!ms || ms <= 0) return '3:45';
  const totalSec = Math.round(ms / 1000);
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function generateBarcodeBars(seed: string): Array<{ x: number; w: number }> {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const bars: Array<{ x: number; w: number }> = [];
  let cursor = 0;
  for (let i = 0; i < 42; i++) {
    h = (Math.imul(1664525, h) + 1013904223) >>> 0;
    const w = (h % 3) + 1;
    bars.push({ x: cursor, w });
    cursor += w + ((h >> 4) % 2) + 1.5;
  }
  return bars;
}

function truncateText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let out = text;
  while (out.length > 1 && ctx.measureText(`${out}...`).width > maxWidth) {
    out = out.slice(0, -1);
  }
  return `${out}...`;
}

export function MusicPassportCard({
  passport,
  dateKey,
  activeTrackKey,
  loadingTrackKey,
  isPlaying,
  onPlayCover,
  onCycleLens,
  cyclingLens = false,
  onNotify,
}: MusicPassportCardProps) {
  const { t, isEn } = useI18n();
  const [theme, setTheme] = useState<PassportTheme>(() => {
    try {
      const saved = window.localStorage.getItem(PASSPORT_THEME_KEY);
      if (saved === 'paper' || saved === 'vinyl' || saved === 'receipt') return saved;
    } catch {
      // ignore
    }
    return 'vinyl';
  });
  const [exporting, setExporting] = useState(false);

  const availableLaunchPlatforms = useMemo(() => {
    const present = new Set<Platform>();
    for (const p of passport.connectedPlatforms) {
      if (LAUNCHABLE_PLATFORMS.includes(p)) present.add(p);
    }
    for (const c of passport.mosaicCovers) {
      if (LAUNCHABLE_PLATFORMS.includes(c.platform)) present.add(c.platform);
      if (c.platformTracks) {
        for (const p of Object.keys(c.platformTracks) as Platform[]) {
          if (LAUNCHABLE_PLATFORMS.includes(p)) present.add(p);
        }
      }
    }
    return LAUNCHABLE_PLATFORMS.filter((p) => present.has(p));
  }, [passport.connectedPlatforms, passport.mosaicCovers]);

  const [clickTarget, setClickTarget] = useState<MosaicClickTarget>(() => {
    try {
      const saved = window.localStorage.getItem(MOSAIC_CLICK_TARGET_KEY);
      if (saved === 'preview' || LAUNCHABLE_PLATFORMS.includes(saved as Platform)) {
        return saved as MosaicClickTarget;
      }
    } catch {
      // ignore
    }
    return availableLaunchPlatforms[0] ?? 'preview';
  });

  const effectiveClickTarget: MosaicClickTarget =
    clickTarget === 'preview'
      ? 'preview'
      : availableLaunchPlatforms.includes(clickTarget)
        ? clickTarget
        : availableLaunchPlatforms[0] ?? 'preview';

  const selectClickTarget = (next: MosaicClickTarget) => {
    setClickTarget(next);
    try {
      window.localStorage.setItem(MOSAIC_CLICK_TARGET_KEY, next);
    } catch {
      // ignore
    }
  };

  const resolveCoverLaunch = (cover: DashboardMosaicCoverDto) => {
    const map = cover.platformTracks ?? { [cover.platform]: cover.trackId };
    let chosenPlatform: Platform | null = null;
    let chosenTrackId: string | null = null;

    if (effectiveClickTarget !== 'preview' && map[effectiveClickTarget]) {
      chosenPlatform = effectiveClickTarget;
      chosenTrackId = map[effectiveClickTarget] ?? null;
    } else {
      for (const p of LAUNCHABLE_PLATFORMS) {
        if (map[p]) {
          chosenPlatform = p;
          chosenTrackId = map[p] ?? null;
          break;
        }
      }
    }
    if (!chosenPlatform || !chosenTrackId) {
      chosenPlatform = cover.platform;
      chosenTrackId = cover.trackId;
    }
    const links = getTrackLinks({
      platform: chosenPlatform,
      trackId: chosenTrackId,
      title: cover.title,
      artists: cover.artists,
      album: cover.album,
    });
    return { platform: chosenPlatform, ...links };
  };

  const handleMosaicCoverClick = (cover: DashboardMosaicCoverDto) => {
    if (effectiveClickTarget === 'preview') {
      onPlayCover(cover);
      return;
    }
    const launch = resolveCoverLaunch(cover);
    if (launch.appUrl) {
      window.location.href = launch.appUrl;
      return;
    }
    if (launch.webUrl) {
      window.open(launch.webUrl, '_blank', 'noopener,noreferrer');
      return;
    }
    onPlayCover(cover);
  };

  const toggleTheme = (next: PassportTheme) => {
    setTheme(next);
    try {
      window.localStorage.setItem(PASSPORT_THEME_KEY, next);
    } catch {
      // ignore
    }
  };

  const isVinyl = theme === 'vinyl';
  const isReceipt = theme === 'receipt';
  const receiptTracks = passport.mosaicCovers.slice(0, 8);
  const barcodeBars = useMemo(
    () => generateBarcodeBars(`${dateKey}:${passport.totalTracks}:${passport.dailySpotlight?.kind ?? 'p'}`),
    [dateKey, passport.dailySpotlight?.kind, passport.totalTracks],
  );
  const spotlight = passport.dailySpotlight;
  const editionTag = spotlight
    ? `NO.${String(spotlight.editionNumber).padStart(3, '0')}`
    : null;
  const spotlightLabel = spotlight ? (isEn ? spotlight.labelEn : spotlight.labelZh) : null;
  const personaTitle = spotlight
    ? isEn
      ? spotlight.headlineEn
      : spotlight.headlineZh
    : isEn
      ? passport.persona.titleEn
      : passport.persona.titleZh;
  const personaSubline = spotlight ? (isEn ? spotlight.sublineEn : spotlight.sublineZh) : null;
  const personaBadges = spotlight
    ? isEn
      ? spotlight.badgesEn
      : spotlight.badgesZh
    : isEn
      ? passport.persona.badgesEn
      : passport.persona.badgesZh;
  const featuredArtistsLabel = spotlight
    ? isEn
      ? spotlight.featuredArtistsLabelEn
      : spotlight.featuredArtistsLabelZh
    : t('home.topArtistsLabel');
  const featuredArtists =
    spotlight && spotlight.featuredArtists.length > 0
      ? spotlight.featuredArtists
      : passport.topArtists;
  const featuredHighlight = spotlight
    ? isEn
      ? spotlight.featuredHighlightEn
      : spotlight.featuredHighlightZh
    : passport.oldestTrack
      ? t('home.oldestTrackMeta', {
          year: passport.oldestTrack.year,
          title: passport.oldestTrack.title,
        })
      : null;
  const listenText = formatListeningDuration(passport.totalDurationMs, t);
  const nonEmptyEras = passport.eras.filter((e) => e.count > 0);
  const maxEraPct = Math.max(1, ...nonEmptyEras.map((e) => e.percentage));

  const handleExportReceiptPng = async () => {
    setExporting(true);
    try {
      const W = 820;
      const trackCount = receiptTracks.length;
      const H = 760 + trackCount * 58;
      const scale = 2;
      const canvas = document.createElement('canvas');
      canvas.width = W * scale;
      canvas.height = H * scale;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas unsupported');
      ctx.scale(scale, scale);

      const sansFont =
        '-apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif';
      const monoFont = '"SFMono-Regular", ui-monospace, Menlo, Consolas, monospace';

      // Outer desk backdrop
      ctx.fillStyle = '#EAE7E0';
      ctx.fillRect(0, 0, W, H);

      // Thermal paper sheet with serrated top & bottom edges
      const rx = 54;
      const rw = W - rx * 2;
      const ry = 44;
      const rh = H - ry * 2;
      const tooth = 14;

      ctx.save();
      ctx.shadowColor = 'rgba(24, 24, 27, 0.14)';
      ctx.shadowBlur = 28;
      ctx.shadowOffsetY = 12;
      ctx.beginPath();
      ctx.moveTo(rx, ry + tooth);
      for (let x = rx; x < rx + rw; x += tooth * 2) {
        ctx.lineTo(Math.min(rx + rw, x + tooth), ry);
        ctx.lineTo(Math.min(rx + rw, x + tooth * 2), ry + tooth);
      }
      ctx.lineTo(rx + rw, ry + rh - tooth);
      for (let x = rx + rw; x > rx; x -= tooth * 2) {
        ctx.lineTo(Math.max(rx, x - tooth), ry + rh);
        ctx.lineTo(Math.max(rx, x - tooth * 2), ry + rh - tooth);
      }
      ctx.closePath();
      ctx.fillStyle = '#FCFBF7';
      ctx.fill();
      ctx.restore();

      const innerX = rx + 48;
      const innerW = rw - 96;
      const rightX = innerX + innerW;

      const drawDashed = (y: number) => {
        ctx.save();
        ctx.strokeStyle = 'rgba(28, 25, 23, 0.22)';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([6, 6]);
        ctx.beginPath();
        ctx.moveTo(innerX, y);
        ctx.lineTo(rightX, y);
        ctx.stroke();
        ctx.restore();
      };

      // Shop title centered
      ctx.fillStyle = '#18181B';
      ctx.font = `700 28px ${monoFont}`;
      ctx.textAlign = 'center';
      ctx.fillText(t('home.receiptShopName'), W / 2, ry + 86);

      ctx.fillStyle = '#57534E';
      ctx.font = `500 14px ${monoFont}`;
      ctx.fillText(
        `${dateKey}  ·  ${editionTag ?? 'NO.001'}${spotlightLabel ? `  ·  ${spotlightLabel}` : ''}`,
        W / 2,
        ry + 118,
      );

      ctx.fillStyle = '#18181B';
      ctx.font = `700 24px ${sansFont}`;
      ctx.fillText(truncateText(ctx, personaTitle, innerW), W / 2, ry + 162);

      if (personaSubline) {
        ctx.fillStyle = '#57534E';
        ctx.font = `400 14px ${sansFont}`;
        ctx.fillText(truncateText(ctx, personaSubline, innerW), W / 2, ry + 190);
      }

      ctx.textAlign = 'left';
      drawDashed(ry + 220);

      // Column headers
      ctx.fillStyle = '#78716C';
      ctx.font = `600 13px ${monoFont}`;
      ctx.fillText(t('home.receiptColQty'), innerX, ry + 248);
      ctx.fillText(t('home.receiptColTrack'), innerX + 54, ry + 248);
      ctx.textAlign = 'right';
      ctx.fillText(t('home.receiptColTime'), rightX, ry + 248);
      ctx.textAlign = 'left';

      drawDashed(ry + 266);

      // Itemized tracks
      let rowY = ry + 306;
      receiptTracks.forEach((tr, idx) => {
        ctx.fillStyle = '#78716C';
        ctx.font = `600 15px ${monoFont}`;
        ctx.fillText(String(idx + 1).padStart(2, '0'), innerX, rowY);

        ctx.fillStyle = '#18181B';
        ctx.font = `600 16px ${sansFont}`;
        ctx.fillText(truncateText(ctx, tr.title, innerW - 140), innerX + 54, rowY);

        ctx.fillStyle = '#78716C';
        ctx.font = `400 13px ${sansFont}`;
        ctx.fillText(truncateText(ctx, tr.artists.join(' / '), innerW - 140), innerX + 54, rowY + 21);

        ctx.textAlign = 'right';
        ctx.fillStyle = '#292524';
        ctx.font = `500 15px ${monoFont}`;
        ctx.fillText(formatTrackClock(tr.durationMs), rightX, rowY);
        ctx.textAlign = 'left';

        rowY += 58;
      });

      drawDashed(rowY + 6);

      // Summary rows
      const drawSummaryRow = (label: string, value: string, y: number, bold = false) => {
        ctx.fillStyle = bold ? '#18181B' : '#57534E';
        ctx.font = `${bold ? 700 : 500} 15px ${monoFont}`;
        ctx.fillText(label, innerX, y);
        ctx.textAlign = 'right';
        ctx.fillStyle = '#18181B';
        ctx.font = `${bold ? 700 : 600} 15px ${bold ? monoFont : sansFont}`;
        ctx.fillText(truncateText(ctx, value, innerW * 0.62), rightX, y);
        ctx.textAlign = 'left';
      };

      let sumY = rowY + 42;
      drawSummaryRow(
        t('home.receiptItemCount'),
        `${passport.totalTracks.toLocaleString()} ${t('home.tracksUnit')} · ${passport.totalArtists.toLocaleString()} ${t('home.artistsUnit')}`,
        sumY,
        true,
      );
      sumY += 34;
      drawSummaryRow(t('home.receiptTotalTime'), listenText, sumY);
      sumY += 34;
      drawSummaryRow(
        t('home.receiptTopArtists'),
        featuredArtists.map((a) => a.name).join(' / ') || '-',
        sumY,
      );

      drawDashed(sumY + 26);

      // Crisp barcode centered
      const totalBarW = barcodeBars.reduce((max, b) => Math.max(max, b.x + b.w), 0) * 2.1;
      const barStartX = (W - totalBarW) / 2;
      const barY = sumY + 52;
      ctx.fillStyle = '#18181B';
      for (const bar of barcodeBars) {
        ctx.fillRect(barStartX + bar.x * 2.1, barY, bar.w * 2.1, 56);
      }

      ctx.textAlign = 'center';
      ctx.fillStyle = '#57534E';
      ctx.font = `500 13px ${monoFont}`;
      ctx.fillText(
        `TS-${dateKey.replace(/-/g, '')}-${String(passport.totalTracks).padStart(4, '0')}`,
        W / 2,
        barY + 78,
      );
      ctx.fillStyle = '#78716C';
      ctx.font = `600 13px ${monoFont}`;
      ctx.fillText(t('home.receiptThanks'), W / 2, barY + 108);

      const link = document.createElement('a');
      link.download = `tunesync-receipt-${dateKey}.png`;
      link.href = canvas.toDataURL('image/png');
      link.click();
      onNotify(t('home.shareReceiptSaved'));
    } catch {
      onNotify(t('home.shareCardFailed'), true);
    } finally {
      setExporting(false);
    }
  };

  const handleExportPng = async () => {
    if (isReceipt) {
      await handleExportReceiptPng();
      return;
    }
    setExporting(true);
    try {
      const W = 1200;
      const H = 740;
      const scale = 2;
      const canvas = document.createElement('canvas');
      canvas.width = W * scale;
      canvas.height = H * scale;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas unsupported');
      ctx.scale(scale, scale);

      const dark = isVinyl;
      const bg = dark ? '#111215' : '#FAF9F5';
      const panelBg = dark ? '#181A1F' : '#F2F0EA';
      const border = dark ? 'rgba(255,255,255,0.10)' : 'rgba(28,25,23,0.10)';
      const fg = dark ? '#F4F4F5' : '#18181B';
      const muted = dark ? '#A1A1AA' : '#57534E';
      const subtle = dark ? '#71717A' : '#78716C';
      const sansFont =
        '-apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif';
      const monoFont = '"SFMono-Regular", ui-monospace, Menlo, Consolas, monospace';

      // Background
      drawRoundedRect(ctx, 0, 0, W, H, 28);
      ctx.fillStyle = bg;
      ctx.fill();
      ctx.strokeStyle = border;
      ctx.lineWidth = 2;
      ctx.stroke();

      // Load covers in parallel via same-origin proxy
      const coversToDraw = passport.mosaicCovers.slice(0, 9);
      const [mosaicImgs, artistImgs] = await Promise.all([
        Promise.all(coversToDraw.map((c) => loadProxiedImage(c.coverUrl))),
        Promise.all(
          featuredArtists.map((a) =>
            a.avatarUrl ? loadProxiedImage(a.avatarUrl) : Promise.resolve(null),
          ),
        ),
      ]);

      // Left column coordinates
      const padX = 56;
      const leftW = 610;

      // Eyebrow + date + daily issue
      ctx.fillStyle = subtle;
      ctx.font = `600 13px ${monoFont}`;
      const eyebrowParts = [
        t('home.passportEyebrow'),
        dateKey,
        ...(editionTag ? [editionTag] : []),
        ...(spotlightLabel ? [spotlightLabel] : []),
      ];
      ctx.fillText(truncateText(ctx, eyebrowParts.join('  ·  '), leftW), padX, 62);

      // Persona title
      ctx.fillStyle = fg;
      ctx.font = `700 42px ${sansFont}`;
      ctx.fillText(truncateText(ctx, personaTitle, leftW), padX, 122);

      // Persona badges
      let bx = padX;
      const by = 144;
      ctx.font = `500 13px ${sansFont}`;
      for (const badge of personaBadges) {
        const tw = ctx.measureText(badge).width;
        const bw = tw + 24;
        drawRoundedRect(ctx, bx, by, bw, 28, 999);
        ctx.fillStyle = panelBg;
        ctx.fill();
        ctx.strokeStyle = border;
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.fillStyle = muted;
        ctx.fillText(badge, bx + 12, by + 18.5);
        bx += bw + 10;
      }

      // Hero numbers
      ctx.fillStyle = fg;
      ctx.font = `700 48px ${monoFont}`;
      const trackStr = passport.totalTracks.toLocaleString();
      ctx.fillText(trackStr, padX, 246);
      const trackNumW = ctx.measureText(trackStr).width;
      ctx.fillStyle = muted;
      ctx.font = `500 16px ${sansFont}`;
      ctx.fillText(t('home.tracksUnit'), padX + trackNumW + 10, 244);

      ctx.fillStyle = muted;
      ctx.font = `500 15px ${sansFont}`;
      ctx.fillText(
        `${listenText}  ·  ${passport.totalArtists.toLocaleString()} ${t('home.artistsUnit')}`,
        padX,
        280,
      );

      // Divider
      ctx.strokeStyle = border;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padX, 310);
      ctx.lineTo(padX + leftW, 310);
      ctx.stroke();

      // Top 3 Featured Artists (Daily Lens)
      ctx.fillStyle = subtle;
      ctx.font = `600 12px ${monoFont}`;
      ctx.fillText(featuredArtistsLabel.toUpperCase(), padX, 342);

      const cardGap = 14;
      const artistCardW = Math.floor((leftW - cardGap * 2) / 3);
      featuredArtists.forEach((artist, idx) => {
        const ax = padX + idx * (artistCardW + cardGap);
        const ay = 358;
        drawRoundedRect(ctx, ax, ay, artistCardW, 74, 14);
        ctx.fillStyle = panelBg;
        ctx.fill();
        ctx.strokeStyle = border;
        ctx.lineWidth = 1;
        ctx.stroke();

        const img = artistImgs[idx];
        if (img) {
          drawCroppedCover(ctx, img, ax + 12, ay + 13, 48, 10);
        } else {
          drawFallbackVinylTile(ctx, ax + 12, ay + 13, 48, 10, dark);
        }

        ctx.fillStyle = fg;
        ctx.font = `600 15px ${sansFont}`;
        ctx.fillText(truncateText(ctx, artist.name, artistCardW - 76), ax + 70, ay + 34);

        ctx.fillStyle = subtle;
        ctx.font = `500 12.5px ${monoFont}`;
        ctx.fillText(
          t('home.artistTrackCount', { count: artist.trackCount }),
          ax + 70,
          ay + 55,
        );
      });

      // Era Spectrum
      ctx.fillStyle = subtle;
      ctx.font = `600 12px ${monoFont}`;
      ctx.fillText(t('home.eraSpectrumLabel').toUpperCase(), padX, 474);

      if (featuredHighlight) {
        ctx.fillStyle = muted;
        ctx.font = `500 12px ${sansFont}`;
        const clipped = truncateText(ctx, featuredHighlight, 320);
        const ow = ctx.measureText(clipped).width;
        ctx.fillText(clipped, padX + leftW - ow, 474);
      }

      const eraBarY = 492;
      const eraBarH = 12;
      drawRoundedRect(ctx, padX, eraBarY, leftW, eraBarH, 6);
      ctx.fillStyle = panelBg;
      ctx.fill();

      const eraShades = dark
        ? ['#52525B', '#71717A', '#A1A1AA', '#D4D4D8', '#F4F4F5']
        : ['#D6D3D1', '#A8A29E', '#78716C', '#44403C', '#1C1917'];
      let cursorX = padX;
      passport.eras.forEach((era, idx) => {
        if (era.percentage <= 0) return;
        const segW = Math.max(4, (era.percentage / 100) * leftW);
        ctx.save();
        drawRoundedRect(ctx, padX, eraBarY, leftW, eraBarH, 6);
        ctx.clip();
        ctx.fillStyle = eraShades[idx % eraShades.length]!;
        ctx.fillRect(cursorX, eraBarY, segW, eraBarH);
        ctx.restore();
        cursorX += segW + 2;
      });

      // Era legend
      let lx = padX;
      const ly = 528;
      ctx.font = `500 12px ${monoFont}`;
      passport.eras.forEach((era, idx) => {
        if (era.count === 0) return;
        ctx.fillStyle = eraShades[idx % eraShades.length]!;
        ctx.beginPath();
        ctx.arc(lx + 4, ly - 4, 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = muted;
        const text = `${getDecadeLabel(era.decade, t)} ${era.percentage}%`;
        ctx.fillText(text, lx + 14, ly);
        lx += ctx.measureText(text).width + 32;
      });

      // Platform footprint footer
      ctx.strokeStyle = border;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padX, 574);
      ctx.lineTo(padX + leftW, 574);
      ctx.stroke();

      ctx.fillStyle = subtle;
      ctx.font = `600 12px ${monoFont}`;
      ctx.fillText(t('home.platformFootprintLabel').toUpperCase(), padX, 608);

      const platSummary = passport.platformFootprint
        .slice(0, 5)
        .map((p) => `${getPlatformLabel(p.platform, isEn)} ${p.trackCount}`)
        .join('  ·  ');
      ctx.fillStyle = fg;
      ctx.font = `500 14px ${sansFont}`;
      ctx.fillText(truncateText(ctx, platSummary || '-', leftW), padX, 638);

      // Subtle bottom signature
      ctx.fillStyle = subtle;
      ctx.font = `500 12px ${monoFont}`;
      ctx.fillText('Tunesync · Cross-Platform Music Home', padX, 692);

      // Right column: 3x3 Real Album Cover Mosaic Wall
      const gridX = 720;
      const gridY = 66;
      const tileGap = 14;
      const tileSize = 132; // 3 * 132 + 2 * 14 = 424 -> right edge 1144

      for (let i = 0; i < 9; i++) {
        const col = i % 3;
        const row = Math.floor(i / 3);
        const tx = gridX + col * (tileSize + tileGap);
        const ty = gridY + row * (tileSize + tileGap);
        const img = mosaicImgs[i];
        if (img) {
          drawCroppedCover(ctx, img, tx, ty, tileSize, 14);
        } else {
          drawFallbackVinylTile(ctx, tx, ty, tileSize, 14, dark);
        }
      }

      // Caption under mosaic
      ctx.fillStyle = subtle;
      ctx.font = `500 12px ${monoFont}`;
      ctx.fillText(
        `${passport.connectedPlatforms.length} ${t('home.platformFootprintLabel')}  ·  ${passport.totalTracks} ${t('home.tracksUnit')}`,
        gridX,
        gridY + 3 * tileSize + 2 * tileGap + 36,
      );

      // Trigger PNG download
      const dataUrl = canvas.toDataURL('image/png');
      const link = document.createElement('a');
      link.download = `tunesync-music-passport-${dateKey}.png`;
      link.href = dataUrl;
      link.click();
      onNotify(t('home.shareCardSaved'));
    } catch {
      onNotify(t('home.shareCardFailed'), true);
    } finally {
      setExporting(false);
    }
  };

  return (
    <section
      className={cn(
        'relative rounded-2xl border overflow-hidden transition-colors duration-200',
        isVinyl
          ? 'bg-[#121316] border-zinc-800 text-zinc-100 shadow-lg'
          : 'bg-[#FAF9F5] dark:bg-zinc-900 border-stone-200/90 dark:border-zinc-800 text-stone-900 dark:text-zinc-100 shadow-xs',
      )}
    >
      <div className="p-5 sm:p-7 space-y-6">
        {/* Top Editorial Bar */}
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2 text-[11px] font-mono tracking-wider uppercase flex-wrap">
            <span
              className={cn(
                'font-semibold',
                isVinyl ? 'text-zinc-300' : 'text-stone-600 dark:text-zinc-300',
              )}
            >
              {t('home.passportEyebrow')}
            </span>
            <span className={isVinyl ? 'text-zinc-600' : 'text-stone-300 dark:text-zinc-600'}>
              /
            </span>
            <span className={isVinyl ? 'text-zinc-400' : 'text-stone-500 dark:text-zinc-400'}>
              {dateKey}
            </span>
            {editionTag && (
              <>
                <span className={isVinyl ? 'text-zinc-600' : 'text-stone-300 dark:text-zinc-600'}>
                  ·
                </span>
                <span className={isVinyl ? 'text-zinc-400' : 'text-stone-500 dark:text-zinc-400'}>
                  {editionTag}
                </span>
              </>
            )}
            {spotlightLabel && (
              <span
                className={cn(
                  'inline-flex items-center px-2 py-0.5 rounded-md text-[10.5px] font-sans normal-case tracking-normal font-medium border',
                  isVinyl
                    ? 'bg-white/[0.06] border-white/10 text-zinc-200'
                    : 'bg-stone-100 dark:bg-zinc-800 border-stone-200/80 dark:border-zinc-700 text-stone-700 dark:text-zinc-200',
                )}
              >
                {spotlightLabel}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {onCycleLens && (
              <button
                type="button"
                disabled={cyclingLens}
                onClick={onCycleLens}
                className={cn(
                  'inline-flex items-center gap-1 h-7 px-2.5 rounded-lg text-[11.5px] font-medium border transition-colors cursor-pointer disabled:opacity-50',
                  isVinyl
                    ? 'bg-zinc-900 border-zinc-800 text-zinc-300 hover:text-zinc-100 hover:bg-zinc-800'
                    : 'bg-stone-100/90 dark:bg-zinc-800/80 border-stone-200/80 dark:border-zinc-700 text-stone-600 dark:text-zinc-300 hover:text-stone-900 dark:hover:text-zinc-100',
                )}
              >
                <RefreshCw className={cn('size-3', cyclingLens && 'animate-spin')} />
                <span>{t('home.passportCycleLens')}</span>
              </button>
            )}
            {/* Theme switcher: Paper vs Vinyl vs Receipt */}
            <div
              className={cn(
                'inline-flex items-center p-0.5 rounded-lg border text-[11.5px]',
                isVinyl
                  ? 'bg-zinc-900 border-zinc-800'
                  : 'bg-stone-100/90 dark:bg-zinc-800/80 border-stone-200/80 dark:border-zinc-700',
              )}
            >
              <button
                type="button"
                onClick={() => toggleTheme('paper')}
                className={cn(
                  'inline-flex items-center gap-1 px-2 py-1 rounded-md font-medium transition-colors cursor-pointer',
                  theme === 'paper'
                    ? 'bg-white dark:bg-zinc-700 text-stone-900 dark:text-zinc-100 shadow-2xs'
                    : isVinyl
                      ? 'text-zinc-400 hover:text-zinc-200'
                      : 'text-stone-500 dark:text-zinc-400 hover:text-stone-900 dark:hover:text-zinc-200',
                )}
              >
                <Sun className="size-3" />
                <span>{t('home.passportStylePaper')}</span>
              </button>
              <button
                type="button"
                onClick={() => toggleTheme('vinyl')}
                className={cn(
                  'inline-flex items-center gap-1 px-2 py-1 rounded-md font-medium transition-colors cursor-pointer',
                  theme === 'vinyl'
                    ? 'bg-zinc-800 text-zinc-100 shadow-2xs'
                    : 'text-stone-500 dark:text-zinc-400 hover:text-stone-900 dark:hover:text-zinc-200',
                )}
              >
                <Disc3 className="size-3" />
                <span>{t('home.passportStyleVinyl')}</span>
              </button>
              <button
                type="button"
                onClick={() => toggleTheme('receipt')}
                className={cn(
                  'inline-flex items-center gap-1 px-2 py-1 rounded-md font-medium transition-colors cursor-pointer',
                  theme === 'receipt'
                    ? 'bg-white dark:bg-zinc-700 text-stone-900 dark:text-zinc-100 shadow-2xs'
                    : isVinyl
                      ? 'text-zinc-400 hover:text-zinc-200'
                      : 'text-stone-500 dark:text-zinc-400 hover:text-stone-900 dark:hover:text-zinc-200',
                )}
              >
                <ReceiptText className="size-3" />
                <span>{t('home.passportStyleReceipt')}</span>
              </button>
            </div>

            <button
              type="button"
              disabled={exporting}
              onClick={() => void handleExportPng()}
              className={cn(
                'inline-flex items-center gap-1.5 h-7 px-3 rounded-lg text-xs font-medium border transition-colors cursor-pointer disabled:opacity-60',
                isVinyl
                  ? 'bg-white text-zinc-900 border-white hover:bg-zinc-200'
                  : 'bg-stone-900 text-white border-stone-900 hover:bg-stone-800 dark:bg-zinc-100 dark:text-zinc-900 dark:border-zinc-100 dark:hover:bg-zinc-200',
              )}
            >
              {exporting ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <Download className="size-3.5" />
              )}
              <span>
                {exporting ? t('home.exportingShareCard') : t('home.saveShareCard')}
              </span>
            </button>
          </div>
        </div>

        {/* Main Editorial Content: Thermal Receipt Mode OR Classic 12-Col Passport Grid */}
        {isReceipt ? (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Left 7 Cols: Vintage Record-Shop Thermal Receipt */}
            <div className="lg:col-span-7 rounded-xl border border-dashed border-stone-300 dark:border-zinc-700 bg-[#FCFBF7] dark:bg-zinc-950/70 p-5 sm:p-6 font-mono text-stone-900 dark:text-zinc-100 space-y-4">
              <div className="text-center space-y-1 pb-3 border-b border-dashed border-stone-300 dark:border-zinc-700">
                <div className="text-sm font-bold tracking-[0.18em] uppercase">
                  {t('home.receiptShopName')}
                </div>
                <div className="text-[11px] text-stone-500 dark:text-zinc-400">
                  {dateKey} · {editionTag ?? 'NO.001'}
                  {spotlightLabel ? ` · ${spotlightLabel}` : ''}
                </div>
                <div className="font-sans text-lg font-semibold pt-1 tracking-tight">
                  {personaTitle}
                </div>
                {personaSubline && (
                  <p className="font-sans text-xs text-stone-500 dark:text-zinc-400">
                    {personaSubline}
                  </p>
                )}
              </div>

              {/* Receipt Column Headers */}
              <div className="flex items-center justify-between text-[11px] text-stone-400 dark:text-zinc-500 uppercase pb-1 border-b border-dashed border-stone-200 dark:border-zinc-800">
                <div className="flex items-center gap-3">
                  <span className="w-6">{t('home.receiptColQty')}</span>
                  <span>{t('home.receiptColTrack')}</span>
                </div>
                <span>{t('home.receiptColTime')}</span>
              </div>

              {/* Itemized Tracks */}
              <div className="divide-y divide-dotted divide-stone-200/90 dark:divide-zinc-800/80">
                {receiptTracks.map((tr, idx) => (
                  <button
                    key={tr.key}
                    type="button"
                    onClick={() => handleMosaicCoverClick(tr)}
                    className="w-full py-2 flex items-center justify-between gap-3 text-left hover:bg-stone-100/80 dark:hover:bg-zinc-800/50 -mx-2 px-2 rounded-md transition-colors cursor-pointer"
                  >
                    <div className="flex items-baseline gap-3 min-w-0">
                      <span className="w-6 text-[11.5px] text-stone-400 dark:text-zinc-500 shrink-0 tabular-nums">
                        {String(idx + 1).padStart(2, '0')}
                      </span>
                      <div className="min-w-0">
                        <div className="font-sans text-[13px] font-medium text-stone-900 dark:text-zinc-100 truncate">
                          {tr.title}
                        </div>
                        <div className="font-sans text-[11px] text-stone-500 dark:text-zinc-400 truncate">
                          {tr.artists.join(' / ')}
                        </div>
                      </div>
                    </div>
                    <span className="text-xs text-stone-600 dark:text-zinc-300 tabular-nums shrink-0">
                      {formatTrackClock(tr.durationMs)}
                    </span>
                  </button>
                ))}
              </div>

              {/* Totals & Barcode Footer */}
              <div className="pt-3 border-t border-dashed border-stone-300 dark:border-zinc-700 space-y-1.5 text-xs">
                <div className="flex items-center justify-between gap-2 font-semibold">
                  <span>{t('home.receiptItemCount')}</span>
                  <span className="tabular-nums">
                    {passport.totalTracks.toLocaleString()} {t('home.tracksUnit')} ·{' '}
                    {passport.totalArtists.toLocaleString()} {t('home.artistsUnit')}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 text-stone-600 dark:text-zinc-400">
                  <span>{t('home.receiptTotalTime')}</span>
                  <span className="font-sans">{listenText}</span>
                </div>
                <div className="flex items-center justify-between gap-2 text-stone-600 dark:text-zinc-400">
                  <span>{t('home.receiptTopArtists')}</span>
                  <span className="font-sans truncate max-w-[260px]">
                    {featuredArtists.map((a) => a.name).join(' / ')}
                  </span>
                </div>
              </div>

              <div className="pt-3 border-t border-dashed border-stone-300 dark:border-zinc-700 flex flex-col items-center gap-1.5">
                <svg
                  viewBox="0 0 180 34"
                  className="h-8 w-44 text-stone-900 dark:text-zinc-100"
                  aria-hidden="true"
                >
                  {barcodeBars.map((b, i) => (
                    <rect
                      key={i}
                      x={b.x}
                      y={0}
                      width={b.w}
                      height={34}
                      fill="currentColor"
                    />
                  ))}
                </svg>
                <div className="text-[10.5px] tracking-widest text-stone-400 dark:text-zinc-500">
                  {t('home.receiptThanks')}
                </div>
              </div>
            </div>

            {/* Right 5 Cols: Matching Cover Wall & Click-to-Open Bar */}
            <div className="lg:col-span-5 space-y-2.5">
              <div className="grid grid-cols-3 gap-2">
                {passport.mosaicCovers.slice(0, 9).map((cover) => {
                  const active = activeTrackKey === cover.key;
                  const loading = loadingTrackKey === cover.key;
                  const launch = resolveCoverLaunch(cover);
                  const launchPlatformLabel = getPlatformLabel(launch.platform, isEn);
                  const isAppMode =
                    effectiveClickTarget !== 'preview' && Boolean(launch.appUrl || launch.webUrl);
                  const tileTitle = isAppMode
                    ? t('home.mosaicOpenInApp', {
                        platform: launchPlatformLabel,
                        title: cover.title,
                      })
                    : `${cover.title} - ${cover.artists.join(' / ')}`;
                  return (
                    <div
                      key={cover.key}
                      className={cn(
                        'group/tile relative aspect-square rounded-xl overflow-hidden ring-1 transition-transform duration-200 hover:scale-[1.03]',
                        active
                          ? 'ring-2 ring-[#d85a2b]/25 shadow-md'
                          : 'ring-stone-200/90 dark:ring-zinc-800 bg-stone-100 dark:bg-zinc-800',
                      )}
                    >
                      <button
                        type="button"
                        onClick={() => handleMosaicCoverClick(cover)}
                        title={tileTitle}
                        className="size-full block cursor-pointer"
                      >
                        <img
                          src={cover.coverUrl}
                          alt={cover.title}
                          loading="lazy"
                          decoding="async"
                          referrerPolicy="no-referrer"
                          className="size-full object-cover"
                        />
                        <span
                          className={cn(
                            'absolute inset-0 bg-black/50 text-white flex items-center justify-center transition-opacity',
                            active || loading
                              ? 'opacity-100'
                              : 'opacity-0 group-hover/tile:opacity-100',
                          )}
                        >
                          {loading ? (
                            <Loader2 className="size-5 animate-spin" />
                          ) : active && isPlaying ? (
                            <Pause className="size-5" />
                          ) : isAppMode ? (
                            <span className="inline-flex items-center gap-1 px-2 py-1 rounded-full bg-black/65 ring-1 ring-white/20">
                              <PlatformLogo platform={launch.platform} className="size-3.5" />
                              <ExternalLink className="size-3 text-white/90" />
                            </span>
                          ) : (
                            <Play className="size-5 translate-x-[1px]" />
                          )}
                        </span>
                      </button>
                    </div>
                  );
                })}
              </div>
              {passport.mosaicCovers.length > 0 && (
                <div className="flex items-center justify-end gap-1.5 flex-wrap">
                  <span className="text-[11px] mr-0.5 text-stone-400 dark:text-zinc-500">
                    {t('home.mosaicClickAction')}
                  </span>
                  {availableLaunchPlatforms.slice(0, 6).map((p) => {
                    const selected = effectiveClickTarget === p;
                    return (
                      <button
                        key={p}
                        type="button"
                        onClick={() => selectClickTarget(p)}
                        title={getPlatformLabel(p, isEn)}
                        className={cn(
                          'size-6 rounded-md grid place-items-center border transition-all cursor-pointer',
                          selected
                            ? 'bg-stone-900/5 dark:bg-white/10 border-stone-400 dark:border-zinc-500 scale-105'
                            : 'bg-white/60 dark:bg-zinc-900 border-stone-200/80 dark:border-zinc-800 opacity-60 hover:opacity-100',
                        )}
                      >
                        <PlatformLogo platform={p} className="size-3.5" />
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    onClick={() => selectClickTarget('preview')}
                    title={t('home.mosaicPreviewBtn')}
                    className={cn(
                      'inline-flex items-center gap-1 h-6 px-2 rounded-md text-[11px] font-medium border transition-colors cursor-pointer',
                      effectiveClickTarget === 'preview'
                        ? 'bg-stone-900 text-white border-stone-900 dark:bg-zinc-100 dark:text-zinc-900 dark:border-zinc-100'
                        : 'bg-white/60 dark:bg-zinc-900 border-stone-200/80 dark:border-zinc-800 text-stone-500 dark:text-zinc-400 hover:text-stone-900 dark:hover:text-zinc-200',
                    )}
                  >
                    <Headphones className="size-3" />
                    <span>{t('home.mosaicPreviewMode')}</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-start">
          {/* Left 7 Cols: Identity, Metrics, Top Artists, Era Spectrum, Platform Footprint */}
          <div className="lg:col-span-7 space-y-6 min-w-0">
            {/* Persona & Daily Spotlight */}
            <div className="space-y-2">
              <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight leading-tight">
                {personaTitle}
              </h2>
              {personaSubline && (
                <p
                  className={cn(
                    'text-[13px] leading-relaxed',
                    isVinyl ? 'text-zinc-400' : 'text-stone-500 dark:text-zinc-400',
                  )}
                >
                  {personaSubline}
                </p>
              )}
              {personaBadges.length > 0 && (
                <div className="flex items-center gap-2 flex-wrap pt-0.5">
                  {personaBadges.map((b) => (
                    <span
                      key={b}
                      className={cn(
                        'inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium border',
                        isVinyl
                          ? 'bg-white/[0.05] border-white/10 text-zinc-300'
                          : 'bg-stone-100/90 dark:bg-zinc-800 border-stone-200/80 dark:border-zinc-700 text-stone-700 dark:text-zinc-300',
                      )}
                    >
                      {b}
                    </span>
                  ))}
                </div>
              )}
            </div>

            {/* Expressive Numbers */}
            <div className="flex items-baseline gap-x-6 gap-y-2 flex-wrap">
              <div className="flex items-baseline gap-1.5">
                <span className="text-3xl sm:text-4xl font-semibold font-mono tabular-nums tracking-tight">
                  {passport.totalTracks.toLocaleString()}
                </span>
                <span
                  className={cn(
                    'text-xs font-medium',
                    isVinyl ? 'text-zinc-400' : 'text-stone-500 dark:text-zinc-400',
                  )}
                >
                  {t('home.tracksUnit')}
                </span>
              </div>

              <div
                className={cn(
                  'text-sm font-medium',
                  isVinyl ? 'text-zinc-300' : 'text-stone-700 dark:text-zinc-300',
                )}
              >
                {listenText}
              </div>

              <div
                className={cn(
                  'text-xs font-mono tabular-nums',
                  isVinyl ? 'text-zinc-400' : 'text-stone-500 dark:text-zinc-400',
                )}
              >
                {passport.totalArtists.toLocaleString()} {t('home.artistsUnit')}
              </div>
            </div>

            {/* Top 3 Featured Artists (Daily Lens) */}
            {featuredArtists.length > 0 && (
              <div
                className={cn(
                  'pt-5 border-t space-y-2.5',
                  isVinyl ? 'border-white/10' : 'border-stone-200/80 dark:border-zinc-800',
                )}
              >
                <div
                  className={cn(
                    'text-[11px] font-mono uppercase tracking-wider',
                    isVinyl ? 'text-zinc-400' : 'text-stone-500 dark:text-zinc-400',
                  )}
                >
                  {featuredArtistsLabel}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  {featuredArtists.map((artist, idx) => (
                    <div
                      key={artist.name}
                      className={cn(
                        'rounded-xl border px-3 py-2.5 flex items-center gap-2.5 min-w-0',
                        isVinyl
                          ? 'bg-white/[0.04] border-white/10'
                          : 'bg-white/80 dark:bg-zinc-950/50 border-stone-200/80 dark:border-zinc-800',
                      )}
                    >
                      <div className="relative size-10 rounded-full overflow-hidden shrink-0 bg-stone-900 dark:bg-zinc-800 ring-1 ring-black/10 dark:ring-white/10">
                        {artist.avatarUrl ? (
                          <img
                            src={artist.avatarUrl}
                            alt={artist.name}
                            loading="lazy"
                            referrerPolicy="no-referrer"
                            className="size-full object-cover"
                          />
                        ) : (
                          <div className="size-full grid place-items-center text-xs font-bold text-stone-300 select-none">
                            {(artist.name.trim().charAt(0) || '?').toUpperCase()}
                          </div>
                        )}
                        <span className="absolute -bottom-0.5 -right-0.5 size-4 rounded-full bg-stone-900/90 ring-1 ring-white/20 text-[9px] font-mono text-white grid place-items-center leading-none">
                          {idx + 1}
                        </span>
                      </div>
                      <div className="min-w-0">
                        <div className="text-[13px] font-semibold truncate">{artist.name}</div>
                        <div
                          className={cn(
                            'text-[11.5px] font-mono tabular-nums',
                            isVinyl ? 'text-zinc-400' : 'text-stone-500 dark:text-zinc-400',
                          )}
                        >
                          {t('home.artistTrackCount', { count: artist.trackCount })}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Era Spectrum Bar + Oldest Track Easter Egg */}
            {nonEmptyEras.length > 0 && (
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span
                    className={cn(
                      'text-[11px] font-mono uppercase tracking-wider',
                      isVinyl ? 'text-zinc-400' : 'text-stone-500 dark:text-zinc-400',
                    )}
                  >
                    {t('home.eraSpectrumLabel')}
                  </span>
                  {featuredHighlight && (
                    <span
                      className={cn(
                        'text-[11.5px] truncate max-w-[260px]',
                        isVinyl ? 'text-zinc-400' : 'text-stone-500 dark:text-zinc-400',
                      )}
                    >
                      {featuredHighlight}
                    </span>
                  )}
                </div>

                {/* Stepped monochrome editorial bar */}
                <div
                  className={cn(
                    'h-2.5 w-full rounded-full overflow-hidden flex gap-0.5 p-0.5',
                    isVinyl ? 'bg-white/[0.06]' : 'bg-stone-200/75 dark:bg-zinc-800',
                  )}
                >
                  {passport.eras.map((era, idx) => {
                    if (era.percentage <= 0) return null;
                    const opacityScale =
                      0.35 + (era.percentage / maxEraPct) * 0.65;
                    return (
                      <div
                        key={era.decade}
                        style={{
                          width: `${era.percentage}%`,
                          opacity: Number(opacityScale.toFixed(2)),
                        }}
                        title={`${getDecadeLabel(era.decade, t)} · ${era.percentage}% (${era.count})`}
                        className={cn(
                          'h-full rounded-full transition-all',
                          isVinyl
                            ? idx === 4
                              ? 'bg-zinc-100'
                              : 'bg-zinc-300'
                            : idx === 4
                              ? 'bg-stone-900 dark:bg-zinc-100'
                              : 'bg-stone-700 dark:bg-zinc-300',
                        )}
                      />
                    );
                  })}
                </div>

                <div className="flex items-center gap-x-4 gap-y-1 flex-wrap text-[11px] font-mono tabular-nums">
                  {nonEmptyEras.map((era) => (
                    <span
                      key={era.decade}
                      className={isVinyl ? 'text-zinc-400' : 'text-stone-500 dark:text-zinc-400'}
                    >
                      {getDecadeLabel(era.decade, t)}{' '}
                      <strong
                        className={
                          isVinyl ? 'text-zinc-200' : 'text-stone-800 dark:text-zinc-200'
                        }
                      >
                        {era.percentage}%
                      </strong>
                    </span>
                  ))}
                </div>
              </div>
            )}

            {/* Platform Footprint */}
            {passport.platformFootprint.length > 0 && (
              <div
                className={cn(
                  'pt-4 border-t flex items-center justify-between gap-3 flex-wrap',
                  isVinyl ? 'border-white/10' : 'border-stone-200/80 dark:border-zinc-800',
                )}
              >
                <span
                  className={cn(
                    'text-[11px] font-mono uppercase tracking-wider shrink-0',
                    isVinyl ? 'text-zinc-400' : 'text-stone-500 dark:text-zinc-400',
                  )}
                >
                  {t('home.platformFootprintLabel')}
                </span>
                <div className="flex items-center gap-2 flex-wrap">
                  {passport.platformFootprint.slice(0, 6).map((pf) => (
                    <span
                      key={pf.platform}
                      className={cn(
                        'inline-flex items-center gap-1.5 px-2 py-1 rounded-lg text-[11.5px] font-mono border',
                        isVinyl
                          ? 'bg-white/[0.04] border-white/10 text-zinc-200'
                          : 'bg-white/80 dark:bg-zinc-950/50 border-stone-200/80 dark:border-zinc-800 text-stone-700 dark:text-zinc-300',
                      )}
                      title={getPlatformLabel(pf.platform as Platform, isEn)}
                    >
                      <PlatformLogo platform={pf.platform} className="size-3.5 shrink-0" />
                      <span>{pf.trackCount.toLocaleString()}</span>
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Right 5 Cols: Real Album Cover Mosaic Wall (One-Click Music App Launch or 30s Preview) */}
          <div className="lg:col-span-5 space-y-2.5">
            <div className="grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-3 xl:grid-cols-4 gap-2">
              {passport.mosaicCovers.slice(0, 12).map((cover) => {
                const active = activeTrackKey === cover.key;
                const loading = loadingTrackKey === cover.key;
                const launch = resolveCoverLaunch(cover);
                const launchPlatformLabel = getPlatformLabel(launch.platform, isEn);
                const isAppMode = effectiveClickTarget !== 'preview' && Boolean(launch.appUrl || launch.webUrl);
                const tileTitle = isAppMode
                  ? t('home.mosaicOpenInApp', {
                      platform: launchPlatformLabel,
                      title: cover.title,
                    })
                  : `${cover.title} - ${cover.artists.join(' / ')}`;
                return (
                  <div
                    key={cover.key}
                    className={cn(
                      'group/tile relative aspect-square rounded-xl overflow-hidden ring-1 transition-transform duration-200 hover:scale-[1.03]',
                      active
                        ? 'ring-2 ring-[#d85a2b]/25 shadow-md'
                        : isVinyl
                          ? 'ring-white/10 bg-zinc-900'
                          : 'ring-stone-200/90 dark:ring-zinc-800 bg-stone-100 dark:bg-zinc-800',
                    )}
                  >
                    <button
                      type="button"
                      onClick={() => handleMosaicCoverClick(cover)}
                      title={tileTitle}
                      className="size-full block cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d85a2b]/30"
                    >
                      <img
                        src={cover.coverUrl}
                        alt={cover.title}
                        loading="lazy"
                        decoding="async"
                        referrerPolicy="no-referrer"
                        className="size-full object-cover"
                      />
                      <span
                        className={cn(
                          'absolute inset-0 bg-black/50 text-white flex flex-col items-center justify-center gap-1 transition-opacity',
                          active || loading
                            ? 'opacity-100'
                            : 'opacity-0 group-hover/tile:opacity-100',
                        )}
                      >
                        {loading ? (
                          <Loader2 className="size-5 animate-spin" />
                        ) : active && isPlaying ? (
                          <Pause className="size-5" />
                        ) : isAppMode ? (
                          <span className="inline-flex items-center gap-1 px-2 py-1 rounded-full bg-black/65 backdrop-blur-xs ring-1 ring-white/20">
                            <PlatformLogo platform={launch.platform} className="size-3.5" />
                            <ExternalLink className="size-3 text-white/90" />
                          </span>
                        ) : (
                          <Play className="size-5 translate-x-[1px]" />
                        )}
                      </span>
                    </button>

                    {/* Quick 30s inline preview corner button when in App-launch mode */}
                    {isAppMode && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onPlayCover(cover);
                        }}
                        title={t('home.mosaicPreviewBtn')}
                        aria-label={t('home.mosaicPreviewBtn')}
                        className={cn(
                          'absolute bottom-1.5 right-1.5 size-6 rounded-full bg-black/70 hover:bg-black/90 text-white ring-1 ring-white/20 grid place-items-center transition-opacity cursor-pointer',
                          active || loading
                            ? 'opacity-100'
                            : 'opacity-0 group-hover/tile:opacity-100',
                        )}
                      >
                        {loading ? (
                          <Loader2 className="size-3 animate-spin" />
                        ) : active && isPlaying ? (
                          <Pause className="size-3" />
                        ) : (
                          <Play className="size-3 translate-x-[0.5px]" />
                        )}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
            {passport.mosaicCovers.length > 0 && (
              <div className="flex items-center justify-end gap-1.5 flex-wrap">
                <span
                  className={cn(
                    'text-[11px] mr-0.5',
                    isVinyl ? 'text-zinc-500' : 'text-stone-400 dark:text-zinc-500',
                  )}
                >
                  {t('home.mosaicClickAction')}
                </span>
                {availableLaunchPlatforms.slice(0, 6).map((p) => {
                  const selected = effectiveClickTarget === p;
                  return (
                    <button
                      key={p}
                      type="button"
                      onClick={() => selectClickTarget(p)}
                      title={getPlatformLabel(p, isEn)}
                      className={cn(
                        'size-6 rounded-md grid place-items-center border transition-all cursor-pointer',
                        selected
                          ? isVinyl
                            ? 'bg-white/15 border-white/30 ring-1 ring-white/25 scale-105'
                            : 'bg-stone-900/5 dark:bg-white/10 border-stone-400 dark:border-zinc-500 scale-105'
                          : isVinyl
                            ? 'bg-white/[0.03] border-white/10 opacity-55 hover:opacity-100'
                            : 'bg-white/60 dark:bg-zinc-900 border-stone-200/80 dark:border-zinc-800 opacity-60 hover:opacity-100',
                      )}
                    >
                      <PlatformLogo platform={p} className="size-3.5" />
                    </button>
                  );
                })}
                <button
                  type="button"
                  onClick={() => selectClickTarget('preview')}
                  title={t('home.mosaicPreviewBtn')}
                  className={cn(
                    'inline-flex items-center gap-1 h-6 px-2 rounded-md text-[11px] font-medium border transition-colors cursor-pointer',
                    effectiveClickTarget === 'preview'
                      ? isVinyl
                        ? 'bg-white/15 border-white/30 text-zinc-100'
                        : 'bg-stone-900 text-white border-stone-900 dark:bg-zinc-100 dark:text-zinc-900 dark:border-zinc-100'
                      : isVinyl
                        ? 'bg-white/[0.03] border-white/10 text-zinc-400 hover:text-zinc-200'
                        : 'bg-white/60 dark:bg-zinc-900 border-stone-200/80 dark:border-zinc-800 text-stone-500 dark:text-zinc-400 hover:text-stone-900 dark:hover:text-zinc-200',
                  )}
                >
                  <Headphones className="size-3" />
                  <span>{t('home.mosaicPreviewMode')}</span>
                </button>
              </div>
            )}
          </div>
        </div>
        )}
      </div>
    </section>
  );
}
