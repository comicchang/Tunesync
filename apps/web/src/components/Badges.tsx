import type {
  AuthHealthStatus,
  MappingStatus,
  Platform,
  SyncMode,
  SyncRunStatus,
  TrackVersionType,
  VersionPolicy,
} from '@tunesync/shared';
import { useI18n } from '../lib/i18n';
import { translateKey, type TranslationKey } from '../locales';
import { Pill, StatusDot, type SemanticTone } from './ui';
import { PlatformLogo } from './PlatformLogos';

export function getPlatformLabel(platform: Platform, isEn: boolean): string {
  return translateKey(isEn ? 'en-US' : 'zh-CN', `badges.platform.${platform}` as TranslationKey);
}

const SYNC_MODES: SyncMode[] = ['APPEND_ONLY', 'MIRROR', 'BIDIRECTIONAL'];

export function getSyncModeLabels(
  isEn: boolean,
): Record<SyncMode, { label: string; desc: string }> {
  const locale = isEn ? 'en-US' : 'zh-CN';
  return Object.fromEntries(
    SYNC_MODES.map((m) => [
      m,
      {
        label: translateKey(locale, `badges.syncMode.${m}.label` as TranslationKey),
        desc: translateKey(locale, `badges.syncMode.${m}.desc` as TranslationKey),
      },
    ]),
  ) as Record<SyncMode, { label: string; desc: string }>;
}

export function SyncModeBadge({ mode }: { mode: SyncMode }) {
  const { isEn } = useI18n();
  const tone: SemanticTone =
    mode === 'BIDIRECTIONAL' ? 'info' : mode === 'MIRROR' ? 'warning' : 'neutral';
  const label = translateKey(
    isEn ? 'en-US' : 'zh-CN',
    `badges.syncMode.${mode}.label` as TranslationKey,
  );
  return <Pill tone={tone}>{label || mode}</Pill>;
}

export function getVersionPolicyLabel(policy: VersionPolicy, isEn: boolean): string {
  return translateKey(
    isEn ? 'en-US' : 'zh-CN',
    `badges.versionPolicy.${policy}.label` as TranslationKey,
  );
}

const PLATFORM_PILL_STYLES: Record<Platform, string> = {
  qqmusic: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300',
  netease: 'bg-red-50 text-red-700 dark:bg-red-950/50 dark:text-red-300',
  spotify: 'bg-green-50 text-green-700 dark:bg-green-950/50 dark:text-green-300',
  apple_music: 'bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300',
  youtube_music: 'bg-red-50 text-red-700 dark:bg-red-950/50 dark:text-red-300',
  tidal: 'bg-slate-100 text-slate-700 dark:bg-zinc-800 dark:text-zinc-200',
  deezer: 'bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300',
  qobuz: 'bg-sky-50 text-sky-700 dark:bg-sky-950/50 dark:text-sky-300',
  bilibili: 'bg-sky-50 text-sky-700 dark:bg-sky-950/50 dark:text-sky-300',
  youtube: 'bg-red-50 text-red-700 dark:bg-red-950/50 dark:text-red-300',
  navidrome: 'bg-blue-50 text-blue-700 dark:bg-blue-950/50 dark:text-blue-300',
  jellyfin: 'bg-cyan-50 text-cyan-700 dark:bg-cyan-950/50 dark:text-cyan-300',
  plex: 'bg-amber-50 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300',
};

export function PlatformBadge({ platform }: { platform: Platform }) {
  const { isEn } = useI18n();
  return (
    <span
      className={`inline-flex items-center gap-1.5 pl-1 pr-2 py-0.5 text-[11.5px] font-medium rounded-full whitespace-nowrap shrink-0 ${PLATFORM_PILL_STYLES[platform]}`}
    >
      <PlatformLogo platform={platform} className="size-3.5" />
      {getPlatformLabel(platform, isEn)}
    </span>
  );
}

const VERSION_STYLES: Record<
  TrackVersionType,
  { key: TranslationKey; className: string }
> = {
  STUDIO: {
    key: 'badges.version.STUDIO',
    className: 'bg-sky-50 text-sky-700 dark:bg-sky-950/50 dark:text-sky-300',
  },
  LIVE: {
    key: 'badges.version.LIVE',
    className: 'bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300',
  },
  ACOUSTIC: {
    key: 'badges.version.ACOUSTIC',
    className: 'bg-teal-50 text-teal-700 dark:bg-teal-950/50 dark:text-teal-300',
  },
  REMIX: {
    key: 'badges.version.REMIX',
    className: 'bg-cyan-50 text-cyan-700 dark:bg-cyan-950/50 dark:text-cyan-300',
  },
  INSTRUMENTAL: {
    key: 'badges.version.INSTRUMENTAL',
    className: 'bg-slate-100 text-slate-600 dark:bg-zinc-800 dark:text-zinc-300',
  },
  UNKNOWN: {
    key: 'badges.version.UNKNOWN',
    className: 'bg-slate-100 text-slate-500 dark:bg-zinc-800 dark:text-zinc-400',
  },
};

export function VersionBadge({ version }: { version?: TrackVersionType }) {
  const { t } = useI18n();
  const cfg = VERSION_STYLES[version ?? 'UNKNOWN'];
  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 text-[11.5px] font-medium rounded-md whitespace-nowrap shrink-0 ${cfg.className}`}
    >
      {t(cfg.key)}
    </span>
  );
}

export function HealthBadge({ status }: { status: AuthHealthStatus }) {
  const { t } = useI18n();
  const map: Record<AuthHealthStatus, { key: TranslationKey; tone: SemanticTone }> = {
    ACTIVE: { key: 'badges.health.ACTIVE', tone: 'success' },
    EXPIRED: { key: 'badges.health.EXPIRED', tone: 'error' },
    RATE_LIMITED: { key: 'badges.health.RATE_LIMITED', tone: 'warning' },
    UNVERIFIED: { key: 'badges.health.UNVERIFIED', tone: 'neutral' },
  };
  const cfg = map[status];
  return <StatusDot tone={cfg.tone} label={t(cfg.key)} />;
}

export function MappingStatusBadge({ status }: { status: MappingStatus }) {
  const { t } = useI18n();
  const map: Record<MappingStatus, { key: TranslationKey; tone: SemanticTone }> = {
    SYNCED: { key: 'badges.mapping.SYNCED', tone: 'success' },
    DEGRADED: { key: 'badges.mapping.DEGRADED', tone: 'warning' },
    NEEDS_REVIEW: { key: 'badges.mapping.NEEDS_REVIEW', tone: 'info' },
    NOT_FOUND: { key: 'badges.mapping.NOT_FOUND', tone: 'error' },
    IGNORED: { key: 'badges.mapping.IGNORED', tone: 'neutral' },
  };
  const cfg = map[status];
  return <Pill tone={cfg.tone}>{t(cfg.key)}</Pill>;
}

export function RunStatusBadge({
  status,
  className,
}: {
  status: SyncRunStatus;
  className?: string;
}) {
  const { t } = useI18n();
  const map: Record<
    SyncRunStatus,
    { key: TranslationKey; tone: SemanticTone; pulse?: boolean }
  > = {
    SUCCESS: { key: 'badges.run.SUCCESS', tone: 'success' },
    PARTIAL: { key: 'badges.run.PARTIAL', tone: 'warning' },
    FAILED: { key: 'badges.run.FAILED', tone: 'error' },
    RUNNING: { key: 'badges.run.RUNNING', tone: 'info', pulse: true },
  };
  const cfg = map[status];
  return (
    <StatusDot
      tone={cfg.tone}
      pulse={cfg.pulse}
      label={t(cfg.key)}
      className={className}
    />
  );
}

export function formatDuration(ms?: number): string {
  if (!ms || ms <= 0) return '--:--';
  const totalSec = Math.round(ms / 1000);
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}
