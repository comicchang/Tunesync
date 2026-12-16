import { useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ChevronUp,
  ExternalLink,
  GripVertical,
  KeyRound,
  Layers,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Server,
  Trash2,
} from 'lucide-react';
import { isLocalMediaPlatform, type Platform, type PlatformAccountDto } from '@tunesync/shared';
import { api, type UpdateAccountCredentialsPayload } from '../api';
import { getPlatformLabel, PlatformBadge } from '../components/Badges';
import { CookieSanitizePreview } from '../components/CookieSanitizePreview';
import { AccountsLinkEmblem } from '../components/EmptyIllustrations';
import { PlatformLogo } from '../components/PlatformLogos';
import { localizeHealthMessage, useI18n, type TranslationKey } from '../lib/i18n';
import { translateKey } from '../locales';
import {
  CopyChip,
  DeezerArlCookieMockup,
  DeezerPlaylistMockup,
  DeezerTokenGuideMockup,
  DevToolsMockup,
  ModeCard,
  NetEasePlaylistMockup,
  QQPlaylistMockup,
  SpotifyCurlMockup,
  SpotifyDashboardMockup,
  StepWizard,
  TidalDashboardMockup,
  YouTubeMusicPlaylistMockup,
  type WizardStep,
} from '../components/AuthStepGuide';
import {
  AlertBanner,
  Button,
  EmptyState,
  FormField,
  Input,
  Modal,
  Pill,
  SegmentedControl,
  Select,
  Switch,
  Textarea,
  cn,
} from '../components/ui';

interface Props {
  accounts: PlatformAccountDto[];
  onRefresh: () => Promise<void>;
  onNotify: (msg: string, isError?: boolean) => void;
}

function isBrowserLoopbackHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  return lower === '127.0.0.1' || lower === 'localhost' || lower === '::1' || lower === '[::1]';
}

function isBrowserPlainHttpLan(): boolean {
  if (typeof window === 'undefined') return false;
  return window.location.protocol === 'http:' && !isBrowserLoopbackHost(window.location.hostname);
}

function computeBrowserDefaultCallback(platform: 'spotify' | 'tidal' | 'youtube'): string {
  const suffix = `/api/auth/${platform}/callback`;
  if (typeof window === 'undefined') {
    return `http://127.0.0.1:3000${suffix}`;
  }
  const { protocol, hostname, port, origin } = window.location;
  if (protocol === 'https:') {
    return `${origin}${suffix}`;
  }
  if (protocol === 'http:') {
    const lower = hostname.toLowerCase();
    if (lower === '127.0.0.1' || lower === '::1' || lower === '[::1]') {
      return `${origin}${suffix}`;
    }
    if (lower === 'localhost') {
      if (platform === 'spotify') {
        return `http://127.0.0.1${port ? `:${port}` : ''}${suffix}`;
      }
      return `${origin}${suffix}`;
    }
    return `http://127.0.0.1:${port || '3000'}${suffix}`;
  }
  return `http://127.0.0.1:3000${suffix}`;
}

function needsManualOAuthCallback(redirectUri: string): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const target = new URL(redirectUri);
    const current = new URL(window.location.href);
    if (target.origin === current.origin) return false;
    if (
      target.protocol === 'http:' &&
      current.protocol === 'http:' &&
      isBrowserLoopbackHost(target.hostname) &&
      isBrowserLoopbackHost(current.hostname) &&
      (target.port || '80') === (current.port || '80')
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

type OAuthRedirectIssue = 'spotify_localhost' | 'spotify_http' | 'other_http' | null;

function getOAuthRedirectIssue(
  platform: 'spotify' | 'tidal' | 'youtube',
  raw: string,
): OAuthRedirectIssue {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:') return null;
    if (parsed.protocol !== 'http:') return platform === 'spotify' ? 'spotify_http' : 'other_http';
    const host = parsed.hostname.toLowerCase();
    if (platform === 'spotify') {
      if (host === '127.0.0.1' || host === '::1' || host === '[::1]') return null;
      if (host === 'localhost') return 'spotify_localhost';
      return 'spotify_http';
    }
    if (host === '127.0.0.1' || host === 'localhost' || host === '::1' || host === '[::1]') {
      return null;
    }
    return 'other_http';
  } catch {
    return null;
  }
}

function toLoopbackCallbackUrl(
  platform: 'spotify' | 'tidal' | 'youtube',
  raw: string,
  fallback: string,
): string {
  try {
    const parsed = new URL(raw.trim());
    const port = parsed.port || (typeof window !== 'undefined' ? window.location.port : '') || '3000';
    return `http://127.0.0.1:${port}/api/auth/${platform}/callback`;
  } catch {
    return fallback;
  }
}

const TIDAL_COUNTRY_OPTIONS: Array<{ value: string; key: TranslationKey }> = [
  { value: 'US', key: 'accounts.country.US' },
  { value: 'GB', key: 'accounts.country.GB' },
  { value: 'JP', key: 'accounts.country.JP' },
  { value: 'HK', key: 'accounts.country.HK' },
  { value: 'TW', key: 'accounts.country.TW' },
  { value: 'DE', key: 'accounts.country.DE' },
  { value: 'FR', key: 'accounts.country.FR' },
  { value: 'CA', key: 'accounts.country.CA' },
  { value: 'AU', key: 'accounts.country.AU' },
  { value: 'SG', key: 'accounts.country.SG' },
];

const APPLE_STOREFRONT_OPTIONS: Array<{ value: string; key: TranslationKey }> = [
  { value: 'cn', key: 'accounts.storefront.cn' },
  { value: 'us', key: 'accounts.storefront.us' },
  { value: 'hk', key: 'accounts.storefront.hk' },
  { value: 'tw', key: 'accounts.storefront.tw' },
  { value: 'jp', key: 'accounts.storefront.jp' },
  { value: 'gb', key: 'accounts.storefront.gb' },
];

const APPLE_LOCALE_OPTIONS: Array<{ value: string; key: TranslationKey }> = [
  { value: 'zh-Hans-CN', key: 'accounts.appleLocale.zh-Hans-CN' },
  { value: 'zh-Hant-TW', key: 'accounts.appleLocale.zh-Hant-TW' },
  { value: 'en-US', key: 'accounts.appleLocale.en-US' },
  { value: 'ja-JP', key: 'accounts.appleLocale.ja-JP' },
];

const YTM_REGION_OPTIONS: Array<{ value: string; key: TranslationKey }> = [
  { value: 'US', key: 'accounts.ytmRegion.US' },
  { value: 'HK', key: 'accounts.ytmRegion.HK' },
  { value: 'TW', key: 'accounts.ytmRegion.TW' },
  { value: 'JP', key: 'accounts.ytmRegion.JP' },
  { value: 'SG', key: 'accounts.ytmRegion.SG' },
  { value: 'GB', key: 'accounts.ytmRegion.GB' },
  { value: 'KR', key: 'accounts.ytmRegion.KR' },
];

const ONLINE_PLATFORM_CATALOG: Array<{
  id: Platform;
  labelKey: TranslationKey;
  authSummaryKey: TranslationKey;
}> = [
  {
    id: 'spotify',
    labelKey: 'badges.platform.spotify',
    authSummaryKey: 'accounts.authSummary.spotify',
  },
  {
    id: 'qqmusic',
    labelKey: 'badges.platform.qqmusic',
    authSummaryKey: 'accounts.authSummary.qqmusic',
  },
  {
    id: 'netease',
    labelKey: 'badges.platform.netease',
    authSummaryKey: 'accounts.authSummary.netease',
  },
  {
    id: 'apple_music',
    labelKey: 'badges.platform.apple_music',
    authSummaryKey: 'accounts.authSummary.apple_music',
  },
  {
    id: 'youtube_music',
    labelKey: 'badges.platform.youtube_music',
    authSummaryKey: 'accounts.authSummary.youtube_music',
  },
  {
    id: 'tidal',
    labelKey: 'badges.platform.tidal',
    authSummaryKey: 'accounts.authSummary.tidal',
  },
  {
    id: 'deezer',
    labelKey: 'badges.platform.deezer',
    authSummaryKey: 'accounts.authSummary.deezer',
  },
  {
    id: 'qobuz',
    labelKey: 'badges.platform.qobuz',
    authSummaryKey: 'accounts.authSummary.qobuz',
  },
];

const VIDEO_PLATFORM_CATALOG: Array<{
  id: Platform;
  labelKey: TranslationKey;
  authSummaryKey: TranslationKey;
}> = [
  {
    id: 'bilibili',
    labelKey: 'badges.platform.bilibili',
    authSummaryKey: 'accounts.authSummary.bilibili',
  },
  {
    id: 'youtube',
    labelKey: 'badges.platform.youtube',
    authSummaryKey: 'accounts.authSummary.youtube',
  },
];

const LOCAL_PLATFORM_CATALOG: Array<{
  id: Platform;
  labelKey: TranslationKey;
  authSummaryKey: TranslationKey;
}> = [
  {
    id: 'navidrome',
    labelKey: 'badges.platform.navidrome',
    authSummaryKey: 'accounts.authSummary.navidrome',
  },
  {
    id: 'jellyfin',
    labelKey: 'badges.platform.jellyfin',
    authSummaryKey: 'accounts.authSummary.jellyfin',
  },
  {
    id: 'plex',
    labelKey: 'badges.platform.plex',
    authSummaryKey: 'accounts.authSummary.plex',
  },
];

function syncDefaultAccountName(
  prev: string,
  key: TranslationKey,
  nextLocale: 'zh-CN' | 'en-US',
): string {
  const zhDefault = translateKey('zh-CN', key);
  const enDefault = translateKey('en-US', key);
  if (prev === zhDefault || prev === enDefault) {
    return translateKey(nextLocale, key);
  }
  return prev;
}

const ALL_PLATFORM_CATALOG = [
  ...ONLINE_PLATFORM_CATALOG,
  ...VIDEO_PLATFORM_CATALOG,
  ...LOCAL_PLATFORM_CATALOG,
];

export function AccountsPage({ accounts, onRefresh, onNotify }: Props) {
  const { t, isEn, locale } = useI18n();
  const [busSelection, setBusSelection] = useState<'all' | Platform>(() =>
    accounts.length > 0 ? 'all' : 'spotify',
  );
  const [activePlatform, setActivePlatform] = useState<Platform>('spotify');
  const [wizardOpen, setWizardOpen] = useState(true);
  const wizardSectionRef = useRef<HTMLDivElement | null>(null);
  const [stepIndex, setStepIndex] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [checkingId, setCheckingId] = useState<string | null>(null);
  const [checkingAll, setCheckingAll] = useState(false);
  const [retryingAccountId, setRetryingAccountId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [orderedAccounts, setOrderedAccounts] = useState<PlatformAccountDto[]>(accounts);
  const [draggingAccountId, setDraggingAccountId] = useState<string | null>(null);
  const [dragOverAccountId, setDragOverAccountId] = useState<string | null>(null);
  const [reorderingAccounts, setReorderingAccounts] = useState(false);

  useEffect(() => {
    setOrderedAccounts(accounts);
  }, [accounts]);

  const commitAccountOrder = async (nextList: PlatformAccountDto[]) => {
    setOrderedAccounts(nextList);
    setReorderingAccounts(true);
    try {
      await api.reorderAccounts(nextList.map((a) => a.id));
      await onRefresh();
    } catch (err) {
      setOrderedAccounts(accounts);
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setReorderingAccounts(false);
    }
  };

  const moveAccountByIndex = (fromIdx: number, toIdx: number) => {
    if (
      reorderingAccounts ||
      fromIdx === toIdx ||
      fromIdx < 0 ||
      toIdx < 0 ||
      fromIdx >= orderedAccounts.length ||
      toIdx >= orderedAccounts.length
    ) {
      return;
    }
    const next = [...orderedAccounts];
    const [moved] = next.splice(fromIdx, 1);
    if (!moved) return;
    next.splice(toIdx, 0, moved);
    void commitAccountOrder(next);
  };

  // QQ Music form
  const [qqName, setQqName] = useState(() => t('accounts.defaultName.qqmusic'));
  const [qqMode, setQqMode] = useState<'public_only' | 'cookie'>('public_only');
  const [qqCookie, setQqCookie] = useState('');
  const [qqUin, setQqUin] = useState('');

  // NetEase Cloud Music form
  const [neName, setNeName] = useState(() => t('accounts.defaultName.netease'));
  const [neMode, setNeMode] = useState<'public_only' | 'cookie'>('public_only');
  const [neCookie, setNeCookie] = useState('');
  const [neUserId, setNeUserId] = useState('');

  // Apple Music Web Token form
  const [amName, setAmName] = useState(() => t('accounts.defaultName.apple_music'));
  const [amDevToken, setAmDevToken] = useState('');
  const [amUserToken, setAmUserToken] = useState('');
  const [amStorefront, setAmStorefront] = useState('us');
  const [amLocale, setAmLocale] = useState('zh-Hans-CN');

  // YouTube Music form
  const [ytmName, setYtmName] = useState(() => t('accounts.defaultName.youtube_music'));
  const [ytmMode, setYtmMode] = useState<'oauth' | 'cookie' | 'public_only'>('oauth');
  const [ytmCookieOrCurl, setYtmCookieOrCurl] = useState('');
  const [ytmAuthUser, setYtmAuthUser] = useState('0');
  const [ytmClientId, setYtmClientId] = useState('');
  const [ytmClientSecret, setYtmClientSecret] = useState('');
  const [ytmRegion, setYtmRegion] = useState('US');

  // Spotify form
  const [spName, setSpName] = useState(() => t('accounts.defaultName.spotify'));
  const [spClientId, setSpClientId] = useState('');
  const [spEnableWebAccel, setSpEnableWebAccel] = useState(false);
  const [spWebSearchToken, setSpWebSearchToken] = useState('');

  // Dynamic OAuth callback URLs (auto-detected from browser origin or server PUBLIC_BASE_URL / env overrides, editable)
  const [oauthDefaults, setOauthDefaults] = useState<{
    spotify: string;
    tidal: string;
    youtube: string;
  }>(() => ({
    spotify: computeBrowserDefaultCallback('spotify'),
    tidal: computeBrowserDefaultCallback('tidal'),
    youtube: computeBrowserDefaultCallback('youtube'),
  }));
  const [spRedirectUri, setSpRedirectUri] = useState(() =>
    computeBrowserDefaultCallback('spotify'),
  );
  const [tdRedirectUri, setTdRedirectUri] = useState(() =>
    computeBrowserDefaultCallback('tidal'),
  );
  const [ytRedirectUri, setYtRedirectUri] = useState(() =>
    computeBrowserDefaultCallback('youtube'),
  );
  const [manualOAuthModal, setManualOAuthModal] = useState<{
    platform: 'spotify' | 'tidal' | 'youtube';
    platformLabel: string;
    authUrl: string;
    redirectUri: string;
  } | null>(null);
  const [manualCallbackInput, setManualCallbackInput] = useState('');
  const [submittingManualCallback, setSubmittingManualCallback] = useState(false);
  const plainHttpLan = isBrowserPlainHttpLan();
  const spRedirectIssue = getOAuthRedirectIssue('spotify', spRedirectUri || oauthDefaults.spotify);
  const tdRedirectIssue = getOAuthRedirectIssue('tidal', tdRedirectUri || oauthDefaults.tidal);
  const ytRedirectIssue = getOAuthRedirectIssue('youtube', ytRedirectUri || oauthDefaults.youtube);

  useEffect(() => {
    let active = true;
    api
      .getOAuthCallbackConfig()
      .then((cfg) => {
        if (!active) return;
        const nextDefaults = {
          spotify:
            cfg.overrides.spotify || cfg.publicBaseUrl
              ? cfg.callbacks.spotify
              : computeBrowserDefaultCallback('spotify'),
          tidal:
            cfg.overrides.tidal || cfg.publicBaseUrl
              ? cfg.callbacks.tidal
              : computeBrowserDefaultCallback('tidal'),
          youtube:
            cfg.overrides.youtube || cfg.publicBaseUrl
              ? cfg.callbacks.youtube
              : computeBrowserDefaultCallback('youtube'),
        };
        setOauthDefaults(nextDefaults);
        setSpRedirectUri((prev) =>
          prev === computeBrowserDefaultCallback('spotify') ? nextDefaults.spotify : prev,
        );
        setTdRedirectUri((prev) =>
          prev === computeBrowserDefaultCallback('tidal') ? nextDefaults.tidal : prev,
        );
        setYtRedirectUri((prev) =>
          prev === computeBrowserDefaultCallback('youtube') ? nextDefaults.youtube : prev,
        );
      })
      .catch(() => {
        // Ignore; browser-derived defaults remain active
      });
    return () => {
      active = false;
    };
  }, []);

  const launchOAuthFlow = (
    platform: 'spotify' | 'tidal' | 'youtube',
    platformLabel: string,
    authUrl: string,
    effectiveRedirect: string,
  ) => {
    if (needsManualOAuthCallback(effectiveRedirect)) {
      window.open(authUrl, '_blank', 'noopener,noreferrer');
      setManualCallbackInput('');
      setManualOAuthModal({
        platform,
        platformLabel,
        authUrl,
        redirectUri: effectiveRedirect,
      });
      return;
    }
    window.location.href = authUrl;
  };

  const handleSubmitManualOAuthCallback = async () => {
    if (!manualOAuthModal || !manualCallbackInput.trim()) return;
    setSubmittingManualCallback(true);
    try {
      const res = await api.completeManualOAuthCallback(
        manualOAuthModal.platform,
        manualCallbackInput.trim(),
      );
      setManualOAuthModal(null);
      setManualCallbackInput('');
      await onRefresh();
      onNotify(
        t('accounts.oauthManualSuccess', {
          name: res.account.displayName,
        }),
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setSubmittingManualCallback(false);
    }
  };

  // Tidal form
  const [tdName, setTdName] = useState(() => t('accounts.defaultName.tidal'));
  const [tdMode, setTdMode] = useState<'token' | 'oauth'>('token');
  const [tdAccessToken, setTdAccessToken] = useState('');
  const [tdRefreshToken, setTdRefreshToken] = useState('');
  const [tdClientId, setTdClientId] = useState('');
  const [tdCountryCode, setTdCountryCode] = useState('US');

  // Deezer form
  const [dzName, setDzName] = useState(() => t('accounts.defaultName.deezer'));
  const [dzMode, setDzMode] = useState<'arl' | 'public_only' | 'token'>('arl');
  const [dzArl, setDzArl] = useState('');
  const [dzAccessToken, setDzAccessToken] = useState('');

  // Qobuz form
  const [qbName, setQbName] = useState(() => t('accounts.defaultName.qobuz'));
  const [qbMode, setQbMode] = useState<'token' | 'login'>('token');
  const [qbAppId, setQbAppId] = useState('');
  const [qbUserAuthToken, setQbUserAuthToken] = useState('');
  const [qbEmail, setQbEmail] = useState('');
  const [qbPassword, setQbPassword] = useState('');

  // Bilibili form
  const [biliName, setBiliName] = useState(() => t('accounts.defaultName.bilibili'));
  const [biliMode, setBiliMode] = useState<'cookie' | 'public_only'>('cookie');
  const [biliCookieOrCurl, setBiliCookieOrCurl] = useState('');
  const [biliUid, setBiliUid] = useState('');
  const [biliRefreshToken, setBiliRefreshToken] = useState('');

  // YouTube Main Site form
  const [ytName, setYtName] = useState(() => t('accounts.defaultName.youtube'));
  const [ytMode, setYtMode] = useState<'oauth' | 'cookie' | 'public_only'>('oauth');
  const [ytCookieOrCurl, setYtCookieOrCurl] = useState('');
  const [ytAuthUser, setYtAuthUser] = useState('0');
  const [ytClientId, setYtClientId] = useState('');
  const [ytClientSecret, setYtClientSecret] = useState('');
  const [ytRegion, setYtRegion] = useState('US');

  // Navidrome / OpenSubsonic form
  const [ndName, setNdName] = useState(() => t('accounts.defaultName.navidrome'));
  const [ndServerUrl, setNdServerUrl] = useState('');
  const [ndUsername, setNdUsername] = useState('');
  const [ndPassword, setNdPassword] = useState('');
  const [ndLegacyAuth, setNdLegacyAuth] = useState(false);

  // Jellyfin / Emby form
  const [jfName, setJfName] = useState(() => t('accounts.defaultName.jellyfin'));
  const [jfServerUrl, setJfServerUrl] = useState('');
  const [jfAuthMode, setJfAuthMode] = useState<'api_key' | 'password'>('api_key');
  const [jfApiKey, setJfApiKey] = useState('');
  const [jfUserId, setJfUserId] = useState('');
  const [jfUsername, setJfUsername] = useState('');
  const [jfPassword, setJfPassword] = useState('');

  // Plex form
  const [pxName, setPxName] = useState(() => t('accounts.defaultName.plex'));
  const [pxServerUrl, setPxServerUrl] = useState('');
  const [pxToken, setPxToken] = useState('');
  const [pxMusicSectionId, setPxMusicSectionId] = useState('');

  useEffect(() => {
    setQqName((prev) => syncDefaultAccountName(prev, 'accounts.defaultName.qqmusic', locale));
    setNeName((prev) => syncDefaultAccountName(prev, 'accounts.defaultName.netease', locale));
    setAmName((prev) => syncDefaultAccountName(prev, 'accounts.defaultName.apple_music', locale));
    setYtmName((prev) => syncDefaultAccountName(prev, 'accounts.defaultName.youtube_music', locale));
    setSpName((prev) => syncDefaultAccountName(prev, 'accounts.defaultName.spotify', locale));
    setTdName((prev) => syncDefaultAccountName(prev, 'accounts.defaultName.tidal', locale));
    setDzName((prev) => syncDefaultAccountName(prev, 'accounts.defaultName.deezer', locale));
    setQbName((prev) => syncDefaultAccountName(prev, 'accounts.defaultName.qobuz', locale));
    setBiliName((prev) => syncDefaultAccountName(prev, 'accounts.defaultName.bilibili', locale));
    setYtName((prev) => syncDefaultAccountName(prev, 'accounts.defaultName.youtube', locale));
    setNdName((prev) => syncDefaultAccountName(prev, 'accounts.defaultName.navidrome', locale));
    setJfName((prev) => syncDefaultAccountName(prev, 'accounts.defaultName.jellyfin', locale));
    setPxName((prev) => syncDefaultAccountName(prev, 'accounts.defaultName.plex', locale));
  }, [locale]);

  // Modal for updating Spotify Web Search Token on an existing account
  const [webTokenModalAcc, setWebTokenModalAcc] = useState<PlatformAccountDto | null>(null);
  const [modalStep, setModalStep] = useState(0);
  const [modalWebToken, setModalWebToken] = useState('');
  const [savingWebToken, setSavingWebToken] = useState(false);

  // Modal for in-place credential / displayName update on any existing account
  const [editModalAcc, setEditModalAcc] = useState<PlatformAccountDto | null>(null);
  const [editName, setEditName] = useState('');
  const [editMode, setEditMode] = useState<'public_only' | 'cookie' | 'oauth'>('cookie');
  const [editCookie, setEditCookie] = useState('');
  const [editExtraId, setEditExtraId] = useState('');
  const [editRegion, setEditRegion] = useState('US');
  const [editLocale, setEditLocale] = useState('zh-Hans-CN');
  const [editDevToken, setEditDevToken] = useState('');
  const [editUserToken, setEditUserToken] = useState('');
  const [editClientId, setEditClientId] = useState('');
  const [editClientSecret, setEditClientSecret] = useState('');
  const [editRedirectUri, setEditRedirectUri] = useState('');
  const [editServerUrl, setEditServerUrl] = useState('');
  const [editUsername, setEditUsername] = useState('');
  const [editPassword, setEditPassword] = useState('');
  const [editUseLegacyAuth, setEditUseLegacyAuth] = useState(false);
  const [editUseLegacyAuthDirty, setEditUseLegacyAuthDirty] = useState(false);
  const [editJellyfinAuthMode, setEditJellyfinAuthMode] = useState<'api_key' | 'password'>(
    'api_key',
  );
  const [editApiKey, setEditApiKey] = useState('');
  const [editToken, setEditToken] = useState('');
  const [editMusicSectionId, setEditMusicSectionId] = useState('');
  const [editAccessToken, setEditAccessToken] = useState('');
  const [editRefreshToken, setEditRefreshToken] = useState('');
  const [editCountryCode, setEditCountryCode] = useState('US');
  const [editDeezerMode, setEditDeezerMode] = useState<'arl' | 'public_only' | 'token'>('arl');
  const [editArl, setEditArl] = useState('');
  const [editQobuzMode, setEditQobuzMode] = useState<'token' | 'login'>('token');
  const [editAppId, setEditAppId] = useState('');
  const [editUserAuthToken, setEditUserAuthToken] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  const openEditModal = (acc: PlatformAccountDto) => {
    setEditModalAcc(acc);
    setEditName(acc.displayName);
    setEditMode(
      acc.authMode === 'public_only'
        ? 'public_only'
        : acc.authMode === 'oauth' &&
            (acc.platform === 'youtube' || acc.platform === 'youtube_music')
          ? 'oauth'
          : 'cookie',
    );
    setEditCookie('');
    setEditExtraId(
      acc.platform === 'youtube_music' || acc.platform === 'youtube' ? '0' : '',
    );
    setEditRegion(
      acc.platform === 'apple_music'
        ? (acc.storefront || 'cn').toLowerCase()
        : (acc.storefront || 'US').toUpperCase(),
    );
    setEditLocale('zh-Hans-CN');
    setEditDevToken('');
    setEditUserToken('');
    setEditClientId('');
    setEditClientSecret('');
    setEditRedirectUri(
      acc.oauthRedirectUri ||
        (acc.platform === 'spotify'
          ? oauthDefaults.spotify
          : acc.platform === 'tidal'
            ? oauthDefaults.tidal
            : acc.platform === 'youtube' || acc.platform === 'youtube_music'
              ? oauthDefaults.youtube
              : ''),
    );
    setEditServerUrl(acc.serverUrl ?? '');
    setEditUsername('');
    setEditPassword('');
    setEditUseLegacyAuth(acc.authMode.toLowerCase().includes('legacy'));
    setEditUseLegacyAuthDirty(false);
    setEditJellyfinAuthMode(
      acc.authMode === 'user_password' || acc.authMode === 'password' ? 'password' : 'api_key',
    );
    setEditApiKey('');
    setEditToken('');
    setEditMusicSectionId('');
    setEditAccessToken('');
    setEditRefreshToken('');
    setEditCountryCode((acc.storefront || 'US').toUpperCase());
    setEditDeezerMode(
      acc.authMode === 'public_only'
        ? 'public_only'
        : acc.authMode === 'token'
          ? 'token'
          : 'arl',
    );
    setEditArl('');
    setEditQobuzMode('token');
    setEditAppId('');
    setEditUserAuthToken('');
    setEditEmail('');
  };

  const handleSaveAccountEdit = async () => {
    if (!editModalAcc) return;
    setSavingEdit(true);
    try {
      const payload: UpdateAccountCredentialsPayload = {
        displayName: editName.trim() || editModalAcc.displayName,
      };
      if (editModalAcc.platform === 'qqmusic') {
        payload.mode = editMode;
        if (editMode === 'cookie' && editCookie.trim()) payload.cookie = editCookie.trim();
        if (editMode === 'cookie' && editExtraId.trim()) payload.uin = editExtraId.trim();
      } else if (editModalAcc.platform === 'netease') {
        payload.mode = editMode;
        if (editMode === 'cookie' && editCookie.trim()) payload.cookie = editCookie.trim();
        if (editMode === 'cookie' && editExtraId.trim()) payload.userId = editExtraId.trim();
      } else if (editModalAcc.platform === 'youtube_music') {
        payload.mode = editMode;
        payload.region = editRegion;
        if (editMode === 'oauth') {
          if (editClientId.trim()) payload.clientId = editClientId.trim();
          if (editClientSecret.trim()) payload.clientSecret = editClientSecret.trim();
          payload.redirectUri = editRedirectUri.trim() || oauthDefaults.youtube;
        }
        if (editMode === 'cookie' && editCookie.trim()) payload.cookieOrCurl = editCookie.trim();
        if (editMode === 'cookie' && editExtraId.trim()) payload.authUser = editExtraId.trim();
      } else if (editModalAcc.platform === 'apple_music') {
        payload.storefront = editRegion.toLowerCase();
        payload.preferredLocale = editLocale;
        if (editDevToken.trim()) payload.developerToken = editDevToken.trim();
        if (editUserToken.trim()) payload.mediaUserToken = editUserToken.trim();
      } else if (editModalAcc.platform === 'spotify') {
        if (editClientId.trim()) payload.clientId = editClientId.trim();
        if (editRedirectUri.trim()) payload.redirectUri = editRedirectUri.trim();
      } else if (editModalAcc.platform === 'navidrome') {
        if (editServerUrl.trim()) payload.serverUrl = editServerUrl.trim();
        if (editUsername.trim()) payload.username = editUsername.trim();
        if (editPassword) payload.password = editPassword;
        if (editUseLegacyAuthDirty) payload.useLegacyAuth = editUseLegacyAuth;
      } else if (editModalAcc.platform === 'jellyfin') {
        if (editServerUrl.trim()) payload.serverUrl = editServerUrl.trim();
        if (editJellyfinAuthMode === 'api_key') {
          if (editApiKey.trim()) payload.apiKey = editApiKey.trim();
          if (editExtraId.trim()) payload.userId = editExtraId.trim();
        } else {
          if (editUsername.trim()) payload.username = editUsername.trim();
          if (editPassword) payload.password = editPassword;
        }
      } else if (editModalAcc.platform === 'plex') {
        if (editServerUrl.trim()) payload.serverUrl = editServerUrl.trim();
        if (editToken.trim()) payload.token = editToken.trim();
        if (editMusicSectionId.trim()) payload.musicSectionId = editMusicSectionId.trim();
      } else if (editModalAcc.platform === 'tidal') {
        payload.countryCode = editCountryCode.toUpperCase();
        if (editAccessToken.trim()) payload.accessToken = editAccessToken.trim();
        if (editRefreshToken.trim()) payload.refreshToken = editRefreshToken.trim();
        if (editClientId.trim()) payload.clientId = editClientId.trim();
        if (editModalAcc.authMode === 'oauth' && editRedirectUri.trim()) {
          payload.redirectUri = editRedirectUri.trim();
        }
      } else if (editModalAcc.platform === 'deezer') {
        payload.mode = editDeezerMode;
        if (editDeezerMode === 'arl' && editArl.trim()) {
          payload.arl = editArl.trim();
        } else if (editDeezerMode === 'token' && editAccessToken.trim()) {
          payload.accessToken = editAccessToken.trim();
        }
      } else if (editModalAcc.platform === 'qobuz') {
        if (editAppId.trim()) payload.appId = editAppId.trim();
        if (editQobuzMode === 'token') {
          if (editUserAuthToken.trim()) {
            payload.mode = 'token';
            payload.userAuthToken = editUserAuthToken.trim();
          }
        } else if (editEmail.trim() && editPassword) {
          payload.mode = 'login';
          payload.email = editEmail.trim();
          payload.password = editPassword;
        }
      } else if (editModalAcc.platform === 'bilibili') {
        payload.mode = editMode;
        if (editMode === 'cookie' && editCookie.trim()) payload.cookieOrCurl = editCookie.trim();
        if (editMode === 'cookie' && editRefreshToken.trim()) {
          payload.refreshToken = editRefreshToken.trim();
        }
        if (editExtraId.trim()) payload.uid = editExtraId.trim();
      } else if (editModalAcc.platform === 'youtube') {
        payload.mode = editMode;
        payload.region = editRegion;
        if (editMode === 'oauth') {
          if (editClientId.trim()) payload.clientId = editClientId.trim();
          if (editClientSecret.trim()) payload.clientSecret = editClientSecret.trim();
          payload.redirectUri = editRedirectUri.trim() || oauthDefaults.youtube;
        }
        if (editMode === 'cookie' && editCookie.trim()) payload.cookieOrCurl = editCookie.trim();
        if (editMode === 'cookie' && editExtraId.trim()) payload.authUser = editExtraId.trim();
      }

      const updated = await api.updateAccountCredentials(editModalAcc.id, payload);
      setEditModalAcc(null);
      await onRefresh();
      const healthy = updated.healthStatus === 'ACTIVE';
      onNotify(
        t('accounts.updatedAccount', {
          name: updated.displayName,
          detail: localizeHealthMessage(updated.healthMessage, isEn) || updated.healthStatus,
        }),
        !healthy,
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setSavingEdit(false);
    }
  };

  const switchPlatform = (next: Platform) => {
    setBusSelection(next);
    setActivePlatform(next);
    setWizardOpen(true);
    setStepIndex(0);
  };

  const handleCheckAll = async () => {
    if (checkingAll || orderedAccounts.length === 0) return;
    setCheckingAll(true);
    let healthyCount = 0;
    try {
      for (const acc of orderedAccounts) {
        setCheckingId(acc.id);
        try {
          const updated = await api.checkAccount(acc.id);
          if (updated.healthStatus === 'ACTIVE') healthyCount += 1;
        } catch {
          // continue checking remaining accounts
        }
      }
      await onRefresh();
      onNotify(
        t('accounts.busCheckAllDone', {
          healthy: healthyCount,
          total: orderedAccounts.length,
        }),
        healthyCount < orderedAccounts.length,
      );
    } finally {
      setCheckingId(null);
      setCheckingAll(false);
    }
  };

  const handleAddQQ = async () => {
    setSubmitting(true);
    try {
      await api.createQQAccount({
        displayName: qqName.trim() || t('accounts.myQqMusic'),
        mode: qqMode,
        cookie: qqMode === 'cookie' ? qqCookie : undefined,
        uin: qqMode === 'cookie' ? qqUin : undefined,
      });
      setQqCookie('');
      setStepIndex(0);
      await onRefresh();
      onNotify(t('accounts.qqMusicAccountAdded'));
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setSubmitting(false);
    }
  };

  const handleAddNetEase = async () => {
    setSubmitting(true);
    try {
      await api.createNetEaseAccount({
        displayName: neName.trim() || t('accounts.myNeteaseMusic'),
        mode: neMode,
        cookie: neMode === 'cookie' ? neCookie : undefined,
        userId: neMode === 'cookie' ? neUserId : undefined,
      });
      setNeCookie('');
      setStepIndex(0);
      await onRefresh();
      onNotify(t('accounts.neteaseMusicAccountAdded'));
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setSubmitting(false);
    }
  };

  const handleAddAM = async () => {
    setSubmitting(true);
    try {
      await api.createAppleMusicAccount({
        displayName: amName.trim() || t('accounts.myAppleMusic'),
        authMode: 'web_token',
        developerToken: amDevToken,
        mediaUserToken: amUserToken,
        storefront: amStorefront,
        preferredLocale: amLocale,
      });
      setAmDevToken('');
      setAmUserToken('');
      setStepIndex(0);
      await onRefresh();
      onNotify(
        t('accounts.appleMusicAccountAdded'),
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setSubmitting(false);
    }
  };

  const handleAddYouTubeMusic = async () => {
    setSubmitting(true);
    try {
      const effectiveYtRedirect = ytRedirectUri.trim() || oauthDefaults.youtube;
      const res = await api.createYouTubeMusicAccount({
        displayName: ytmName.trim() || t('accounts.myYoutubeMusic'),
        mode: ytmMode,
        cookieOrCurl: ytmMode === 'cookie' ? ytmCookieOrCurl : undefined,
        authUser: ytmMode === 'cookie' ? ytmAuthUser.trim() || '0' : undefined,
        clientId: ytmMode === 'oauth' ? ytmClientId.trim() : undefined,
        clientSecret: ytmMode === 'oauth' ? ytmClientSecret.trim() || undefined : undefined,
        redirectUri: ytmMode === 'oauth' ? effectiveYtRedirect : undefined,
        region: ytmRegion,
        language: isEn ? 'en-US' : 'zh-CN',
      });
      if ('authUrl' in res && res.authUrl) {
        await onRefresh();
        launchOAuthFlow(
          'youtube',
          'YouTube Music',
          res.authUrl,
          res.redirectUri || effectiveYtRedirect,
        );
        return;
      }
      setYtmCookieOrCurl('');
      setStepIndex(0);
      await onRefresh();
      onNotify(t('accounts.youtubeMusicAccountAdded'));
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setSubmitting(false);
    }
  };

  const handleAddSpotify = async () => {
    setSubmitting(true);
    try {
      const effectiveSpRedirect = spRedirectUri.trim() || oauthDefaults.spotify;
      const res = await api.createSpotifyAccount({
        displayName: spName.trim() || t('accounts.mySpotify'),
        clientId: spClientId,
        redirectUri: effectiveSpRedirect,
        webSearchToken: spEnableWebAccel ? spWebSearchToken.trim() || undefined : undefined,
      });
      await onRefresh();
      launchOAuthFlow('spotify', 'Spotify', res.authUrl, res.redirectUri || effectiveSpRedirect);
      setSubmitting(false);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
      setSubmitting(false);
    }
  };

  const handleAddNavidrome = async () => {
    setSubmitting(true);
    try {
      const created = await api.connectNavidrome({
        displayName: ndName.trim() || undefined,
        serverUrl: ndServerUrl.trim(),
        username: ndUsername.trim(),
        password: ndPassword,
        useLegacyAuth: ndLegacyAuth,
      });
      setNdPassword('');
      await onRefresh();
      onNotify(
        t('accounts.connectedPlatformAccount', {
          platform: 'Navidrome',
          name: created.displayName,
          detail: localizeHealthMessage(created.healthMessage, isEn) || created.healthStatus,
        }),
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setSubmitting(false);
    }
  };

  const handleAddJellyfin = async () => {
    setSubmitting(true);
    try {
      const created = await api.connectJellyfin({
        displayName: jfName.trim() || undefined,
        serverUrl: jfServerUrl.trim(),
        apiKey: jfAuthMode === 'api_key' ? jfApiKey.trim() : undefined,
        userId: jfAuthMode === 'api_key' && jfUserId.trim() ? jfUserId.trim() : undefined,
        username: jfAuthMode === 'password' ? jfUsername.trim() : undefined,
        password: jfAuthMode === 'password' ? jfPassword : undefined,
      });
      setJfApiKey('');
      setJfPassword('');
      await onRefresh();
      onNotify(
        t('accounts.connectedPlatformAccount', {
          platform: 'Jellyfin',
          name: created.displayName,
          detail: localizeHealthMessage(created.healthMessage, isEn) || created.healthStatus,
        }),
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setSubmitting(false);
    }
  };

  const handleAddPlex = async () => {
    setSubmitting(true);
    try {
      const created = await api.connectPlex({
        displayName: pxName.trim() || undefined,
        serverUrl: pxServerUrl.trim(),
        token: pxToken.trim(),
        musicSectionId: pxMusicSectionId.trim() || undefined,
      });
      setPxToken('');
      await onRefresh();
      onNotify(
        t('accounts.connectedPlatformAccount', {
          platform: 'Plex',
          name: created.displayName,
          detail: localizeHealthMessage(created.healthMessage, isEn) || created.healthStatus,
        }),
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setSubmitting(false);
    }
  };

  const handleAddBilibili = async () => {
    setSubmitting(true);
    try {
      const created = await api.connectBilibili({
        displayName: biliName.trim() || undefined,
        mode: biliMode,
        cookieOrCurl: biliMode === 'cookie' ? biliCookieOrCurl.trim() : undefined,
        uid: biliUid.trim() || undefined,
        refreshToken:
          biliMode === 'cookie' && biliRefreshToken.trim()
            ? biliRefreshToken.trim()
            : undefined,
      });
      setBiliCookieOrCurl('');
      setBiliRefreshToken('');
      setStepIndex(0);
      await onRefresh();
      const healthy = created.healthStatus === 'ACTIVE';
      onNotify(
        t(
          healthy ? 'accounts.connectedPlatformAccount' : 'accounts.savedPlatformAccountNeedsCheck',
          {
            platform: 'Bilibili',
            name: created.displayName,
            detail: localizeHealthMessage(created.healthMessage, isEn) || created.healthStatus,
          },
        ),
        !healthy,
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setSubmitting(false);
    }
  };

  const handleAddYouTube = async () => {
    setSubmitting(true);
    try {
      const effectiveYtRedirect = ytRedirectUri.trim() || oauthDefaults.youtube;
      const res = await api.connectYouTube({
        displayName: ytName.trim() || undefined,
        mode: ytMode,
        cookieOrCurl: ytMode === 'cookie' ? ytCookieOrCurl.trim() : undefined,
        authUser: ytAuthUser.trim() || '0',
        clientId: ytMode === 'oauth' ? ytClientId.trim() : undefined,
        clientSecret: ytMode === 'oauth' ? ytClientSecret.trim() || undefined : undefined,
        redirectUri: ytMode === 'oauth' ? effectiveYtRedirect : undefined,
        region: ytRegion,
        language: isEn ? 'en-US' : 'zh-CN',
      });
      if ('authUrl' in res && res.authUrl) {
        await onRefresh();
        launchOAuthFlow('youtube', 'YouTube', res.authUrl, res.redirectUri || effectiveYtRedirect);
        return;
      }
      const created = res as PlatformAccountDto;
      setYtCookieOrCurl('');
      setStepIndex(0);
      await onRefresh();
      const healthy = created.healthStatus === 'ACTIVE';
      onNotify(
        t(
          healthy ? 'accounts.connectedPlatformAccount' : 'accounts.savedPlatformAccountNeedsCheck',
          {
            platform: 'YouTube',
            name: created.displayName,
            detail: localizeHealthMessage(created.healthMessage, isEn) || created.healthStatus,
          },
        ),
        !healthy,
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setSubmitting(false);
    }
  };

  const handleAddTidal = async () => {
    setSubmitting(true);
    try {
      const effectiveTdRedirect = tdRedirectUri.trim() || oauthDefaults.tidal;
      const res = await api.connectTidal({
        displayName: tdName.trim() || undefined,
        mode: tdMode,
        accessToken: tdMode === 'token' ? tdAccessToken.trim() : undefined,
        refreshToken:
          tdMode === 'token' && tdRefreshToken.trim() ? tdRefreshToken.trim() : undefined,
        clientId: tdMode === 'oauth' ? tdClientId.trim() : undefined,
        redirectUri: tdMode === 'oauth' ? effectiveTdRedirect : undefined,
        countryCode: tdCountryCode,
      });
      if ('authUrl' in res && res.authUrl) {
        await onRefresh();
        launchOAuthFlow('tidal', 'Tidal', res.authUrl, res.redirectUri || effectiveTdRedirect);
        setSubmitting(false);
        return;
      }
      const created = 'account' in res ? res.account : res;
      setTdAccessToken('');
      setTdRefreshToken('');
      setStepIndex(0);
      await onRefresh();
      onNotify(
        t('accounts.connectedPlatformAccount', {
          platform: 'Tidal',
          name: created.displayName,
          detail: localizeHealthMessage(created.healthMessage, isEn) || created.healthStatus,
        }),
      );
      setSubmitting(false);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
      setSubmitting(false);
    }
  };

  const handleAddDeezer = async () => {
    setSubmitting(true);
    try {
      const created = await api.connectDeezer({
        displayName: dzName.trim() || undefined,
        mode: dzMode,
        arl: dzMode === 'arl' ? dzArl.trim() : undefined,
        accessToken: dzMode === 'token' ? dzAccessToken.trim() : undefined,
      });
      setDzArl('');
      setDzAccessToken('');
      setStepIndex(0);
      await onRefresh();
      onNotify(
        t('accounts.connectedPlatformAccount', {
          platform: 'Deezer',
          name: created.displayName,
          detail: localizeHealthMessage(created.healthMessage, isEn) || created.healthStatus,
        }),
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setSubmitting(false);
    }
  };

  const handleAddQobuz = async () => {
    setSubmitting(true);
    try {
      const created = await api.connectQobuz({
        displayName: qbName.trim() || undefined,
        mode: qbMode,
        appId: qbAppId.trim(),
        userAuthToken: qbMode === 'token' ? qbUserAuthToken.trim() : undefined,
        email: qbMode === 'login' ? qbEmail.trim() : undefined,
        password: qbMode === 'login' ? qbPassword : undefined,
      });
      setQbUserAuthToken('');
      setQbPassword('');
      setStepIndex(0);
      await onRefresh();
      onNotify(
        t('accounts.connectedPlatformAccount', {
          platform: 'Qobuz',
          name: created.displayName,
          detail: localizeHealthMessage(created.healthMessage, isEn) || created.healthStatus,
        }),
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setSubmitting(false);
    }
  };

  const handleRetryAccountNotFound = async (acc: PlatformAccountDto) => {
    setRetryingAccountId(acc.id);
    try {
      const res = await api.retryAccountNotFound(acc.id, { triggerLibraryScan: true });
      await onRefresh();
      onNotify(res.message);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setRetryingAccountId(null);
    }
  };

  const handleSaveModalWebToken = async (tokenValue: string) => {
    if (!webTokenModalAcc) return;
    setSavingWebToken(true);
    try {
      const res = await api.updateSpotifyWebToken(webTokenModalAcc.id, tokenValue);
      await onRefresh();
      onNotify(res.message, !res.valid);
      if (res.valid) {
        setWebTokenModalAcc(null);
        setModalWebToken('');
        setModalStep(0);
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setSavingWebToken(false);
    }
  };

  const handleReauthSpotify = async (acc: PlatformAccountDto) => {
    try {
      const savedRedirect = acc.oauthRedirectUri?.trim();
      const targetRedirect =
        savedRedirect && !getOAuthRedirectIssue('spotify', savedRedirect)
          ? savedRedirect
          : oauthDefaults.spotify;
      const res = await api.getSpotifyAuthUrl(acc.id, targetRedirect);
      launchOAuthFlow('spotify', 'Spotify', res.authUrl, res.redirectUri || targetRedirect);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    }
  };

  const handleReauthTidal = async (acc: PlatformAccountDto) => {
    try {
      const savedRedirect = acc.oauthRedirectUri?.trim();
      const targetRedirect =
        savedRedirect && !getOAuthRedirectIssue('tidal', savedRedirect)
          ? savedRedirect
          : oauthDefaults.tidal;
      const res = await api.getTidalAuthUrl(acc.id, targetRedirect);
      launchOAuthFlow('tidal', 'Tidal', res.authUrl, res.redirectUri || targetRedirect);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    }
  };

  const handleReauthYouTube = async (acc: PlatformAccountDto) => {
    try {
      const savedRedirect = acc.oauthRedirectUri?.trim();
      const targetRedirect =
        savedRedirect && !getOAuthRedirectIssue('youtube', savedRedirect)
          ? savedRedirect
          : oauthDefaults.youtube;
      const res = await api.getYouTubeAuthUrl(acc.id, targetRedirect);
      launchOAuthFlow(
        'youtube',
        acc.platform === 'youtube_music' ? 'YouTube Music' : 'YouTube',
        res.authUrl,
        res.redirectUri || targetRedirect,
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    }
  };

  const handleCheck = async (id: string) => {
    setCheckingId(id);
    try {
      const updated = await api.checkAccount(id);
      await onRefresh();
      onNotify(
        `${updated.displayName}${isEn ? ': ' : '：'}${localizeHealthMessage(updated.healthMessage, isEn) || updated.healthStatus}`,
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setCheckingId(null);
    }
  };

  const handleDelete = async (id: string, name: string) => {
    if (
      !confirm(
        t('accounts.deleteAccountAndAll', { name }),
      )
    )
      return;
    setDeletingId(id);
    try {
      await api.deleteAccount(id);
      await onRefresh();
      onNotify(t('accounts.deletedAccount', { name }));
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setDeletingId(null);
    }
  };

  // ==================== BUILD STEPS PER PLATFORM ====================
  const buildSpotifySteps = (): WizardStep[] => [
    {
      key: 'sp-mode',
      shortTitle: t('accounts.selectMode'),
      title: t('accounts.chooseSpotifySearchStrategy'),
      subtitle: t('accounts.playlistWritesAlwaysUse'),
      body: (
        <div className="space-y-3">
          <ModeCard
            title={t('accounts.standardQuotaSaver')}
            tag={t('accounts.recommended')}
            selected={!spEnableWebAccel}
            onClick={() => setSpEnableWebAccel(false)}
            bullets={[
              {
                label: t('accounts.bestFor'),
                text: t('accounts.dailyIncrementalSyncA'),
              },
              {
                label: t('accounts.how'),
                text: t('accounts.freeDeezerItunesPre'),
              },
              {
                label: t('accounts.upkeep'),
                text: t('accounts.autoRefreshingOauthZero'),
              },
            ]}
          />
          <ModeCard
            title={t('accounts.webSearchAcceleration')}
            tag={t('accounts.bulkMigration')}
            selected={spEnableWebAccel}
            onClick={() => setSpEnableWebAccel(true)}
            bullets={[
              {
                label: t('accounts.bestFor'),
                text: t('accounts.initialBulkMigrationOf'),
              },
              {
                label: t('accounts.how'),
                text: t('accounts.searchesViaWebQuota'),
              },
              {
                label: t('accounts.expiry'),
                text: t('accounts.valid1HourAuto'),
              },
            ]}
          />
        </div>
      ),
    },
    {
      key: 'sp-dashboard',
      shortTitle: t('accounts.createApp'),
      title: t('accounts.createAPersonalApp'),
      subtitle: t('accounts.openTheDeveloperDashboard'),
      body: (
        <div className="space-y-3">
          <div className="flex items-center gap-2 flex-wrap text-xs text-slate-500 dark:text-zinc-400">
            <a
              href="https://developer.spotify.com/dashboard"
              target="_blank"
              rel="noreferrer"
              className="text-[#b9481d] dark:text-[#ee8358] hover:underline font-medium"
            >
              {t('accounts.openSpotifyDashboard')}
            </a>
            <span>{t('accounts.redirectUri')}</span>
            <CopyChip value={spRedirectUri || oauthDefaults.spotify} />
          </div>
          <FormField
            label={t('accounts.oauthCallbackUrlLabel')}
            htmlFor="sp-redirect-uri"
            help={t('accounts.oauthCallbackUrlHelp')}
            action={
              spRedirectUri !== oauthDefaults.spotify ? (
                <button
                  type="button"
                  onClick={() => setSpRedirectUri(oauthDefaults.spotify)}
                  className="text-[11px] font-medium text-[#b9481d] dark:text-[#ee8358] hover:underline cursor-pointer"
                >
                  {t('accounts.oauthCallbackReset')}
                </button>
              ) : undefined
            }
          >
            <Input
              id="sp-redirect-uri"
              mono
              value={spRedirectUri}
              onChange={(e) => setSpRedirectUri(e.target.value)}
              placeholder={oauthDefaults.spotify}
            />
          </FormField>
          {spRedirectIssue && (
            <div className="rounded-lg border border-rose-200 dark:border-rose-900/70 bg-rose-50/80 dark:bg-rose-950/40 px-3 py-2 text-[11.5px] leading-relaxed text-rose-800 dark:text-rose-200 flex items-start justify-between gap-2.5">
              <span>
                {spRedirectIssue === 'spotify_localhost'
                  ? t('accounts.oauthInsecureSpotifyLocalhost')
                  : t('accounts.oauthInsecureSpotifyHttp')}
              </span>
              <button
                type="button"
                onClick={() =>
                  setSpRedirectUri(
                    toLoopbackCallbackUrl('spotify', spRedirectUri, oauthDefaults.spotify),
                  )
                }
                className="shrink-0 px-2 py-1 rounded-md bg-white dark:bg-zinc-900 border border-rose-200 dark:border-rose-800 text-[11px] font-medium text-rose-700 dark:text-rose-300 hover:bg-rose-100/70 dark:hover:bg-rose-900/50 cursor-pointer"
              >
                {t('accounts.oauthCallbackUseLoopback')}
              </button>
            </div>
          )}
          {!spRedirectIssue && plainHttpLan && spRedirectUri.startsWith('http://127.0.0.1') && (
            <div className="rounded-lg border border-amber-200/80 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/30 px-3 py-2 text-[11.5px] leading-relaxed text-amber-900 dark:text-amber-200">
              {t('accounts.oauthLanHttpNotice')}
            </div>
          )}
          <SpotifyDashboardMockup redirectUri={spRedirectUri || oauthDefaults.spotify} />
        </div>
      ),
    },
    ...(spEnableWebAccel
      ? [
          {
            key: 'sp-web-token',
            shortTitle: t('accounts.searchCurl'),
            title: t('accounts.copyAnyQueryRequest'),
            subtitle: t('accounts.signInAtOpen'),
            body: (
              <div className="space-y-3">
                <div className="flex items-center gap-2 flex-wrap text-xs text-slate-500 dark:text-zinc-400">
                  <a
                    href="https://open.spotify.com/search"
                    target="_blank"
                    rel="noreferrer"
                    className="text-[#b9481d] dark:text-[#ee8358] hover:underline font-medium"
                  >
                    {t('accounts.openOpenSpotifyCom')}
                  </a>
                  <span>{t('accounts.filter')}</span>
                  <CopyChip value="pathfinder" />
                </div>
                <SpotifyCurlMockup />
                <FormField
                  label={t('accounts.pasteFullCopyAs')}
                  htmlFor="sp-web-token"
                  help={t('accounts.automaticallyExtractsAuthorizationClient')}
                >
                  <Textarea
                    id="sp-web-token"
                    mono
                    rows={3}
                    value={spWebSearchToken}
                    onChange={(e) => setSpWebSearchToken(e.target.value)}
                    placeholder="curl 'https://api-partner.spotify.com/pathfinder/v2/query' -H 'authorization: Bearer ...' --data-raw '{...}'"
                  />
                </FormField>
              </div>
            ),
          } satisfies WizardStep,
        ]
      : []),
    {
      key: 'sp-finish',
      shortTitle: t('accounts.authorize'),
      title: t('accounts.enterClientIdAnd'),
      subtitle: t('accounts.onlyThe32Char'),
      body: (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <FormField label={t('accounts.accountLabel')} htmlFor="sp-name">
            <Input
              id="sp-name"
              value={spName}
              onChange={(e) => setSpName(e.target.value)}
              required
            />
          </FormField>
          <FormField label="Spotify App Client ID" htmlFor="sp-client-id">
            <Input
              id="sp-client-id"
              mono
              value={spClientId}
              onChange={(e) => setSpClientId(e.target.value)}
              required
              placeholder={t('accounts.paste32CharClient')}
            />
          </FormField>
        </div>
      ),
    },
  ];

  const buildQqSteps = (): WizardStep[] => [
    {
      key: 'qq-mode',
      shortTitle: t('accounts.selectMode'),
      title: t('accounts.chooseQqMusicConnection'),
      subtitle: t('accounts.choosePublicModeOn'),
      body: (
        <div className="space-y-3">
          <ModeCard
            title={t('accounts.publicPlaylistsMode')}
            tag={t('accounts.noLogin')}
            selected={qqMode === 'public_only'}
            onClick={() => setQqMode('public_only')}
            bullets={[
              {
                label: t('accounts.bestFor'),
                text: t('accounts.readingPublicQqPlaylists'),
              },
              {
                label: t('accounts.pros'),
                text: t('accounts.noLoginRequiredNever'),
              },
              {
                label: t('accounts.limits'),
                text: t('accounts.publicPlaylistsOnlyRead'),
              },
            ]}
          />
          <ModeCard
            title={t('accounts.cookieLoginMode')}
            tag={t('accounts.readWrite')}
            selected={qqMode === 'cookie'}
            onClick={() => setQqMode('cookie')}
            bullets={[
              {
                label: t('accounts.bestFor'),
                text: t('accounts.privatePlaylistsLikedSongs'),
              },
              {
                label: t('accounts.pros'),
                text: t('accounts.automaticallyListsAllPersonal'),
              },
              {
                label: t('accounts.expiry'),
                text: t('accounts.validForWeeksPaste'),
              },
            ]}
          />
        </div>
      ),
    },
    ...(qqMode === 'public_only'
      ? [
          {
            key: 'qq-pub-finish',
            shortTitle: t('accounts.saveAccount'),
            title: t('accounts.savePublicPlaylistAccount'),
            subtitle: t('accounts.afterSavingGoTo'),
            body: (
              <div className="space-y-4">
                <QQPlaylistMockup />
                <FormField label={t('accounts.accountLabel')} htmlFor="qq-name-pub">
                  <Input
                    id="qq-name-pub"
                    value={qqName}
                    onChange={(e) => setQqName(e.target.value)}
                    required
                  />
                </FormField>
              </div>
            ),
          } satisfies WizardStep,
        ]
      : [
          {
            key: 'qq-cookie-guide',
            shortTitle: t('accounts.getCookie'),
            title: t('accounts.copyCookieFromQq'),
            subtitle: t('accounts.signInAtY'),
            body: (
              <div className="space-y-3">
                <div className="flex items-center gap-2 flex-wrap text-xs text-slate-500 dark:text-zinc-400">
                  <a
                    href="https://y.qq.com"
                    target="_blank"
                    rel="noreferrer"
                    className="text-[#b9481d] dark:text-[#ee8358] hover:underline font-medium"
                  >
                    {t('accounts.openYQqCom')}
                  </a>
                  <span>{t('accounts.filter')}</span>
                  <CopyChip value="y.qq.com" />
                </div>
                <DevToolsMockup
                  siteUrl="https://y.qq.com/n/ryqq/profile"
                  filterKeyword="y.qq.com"
                  requestName="musicu.fcg"
                  headers={[
                    {
                      name: 'Cookie',
                      preview: 'uin=o123456789; qm_keyst=Q_H_L_...; qqmusic_key=...',
                    },
                  ]}
                />
              </div>
            ),
          } satisfies WizardStep,
          {
            key: 'qq-cookie-finish',
            shortTitle: t('accounts.pasteVerify'),
            title: t('accounts.pasteCookieAndVerify'),
            subtitle: t('accounts.automaticallyExtractsUinAnd'),
            body: (
              <div className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <FormField label={t('accounts.accountLabel')} htmlFor="qq-name">
                    <Input
                      id="qq-name"
                      value={qqName}
                      onChange={(e) => setQqName(e.target.value)}
                      required
                    />
                  </FormField>
                  <FormField label={t('accounts.qqIdUinOptional')} htmlFor="qq-uin">
                    <Input
                      id="qq-uin"
                      mono
                      value={qqUin}
                      onChange={(e) => setQqUin(e.target.value)}
                      placeholder={t('accounts.leaveBlankToAuto')}
                    />
                  </FormField>
                </div>
                <FormField label={t('accounts.fullCookie')} htmlFor="qq-cookie">
                  <Textarea
                    id="qq-cookie"
                    mono
                    rows={3}
                    value={qqCookie}
                    onChange={(e) => setQqCookie(e.target.value)}
                    required
                    placeholder="uin=...; qm_keyst=...;"
                  />
                </FormField>
                <CookieSanitizePreview platform="qqmusic" rawInput={qqCookie} />
              </div>
            ),
          } satisfies WizardStep,
        ]),
  ];

  const buildNeteaseSteps = (): WizardStep[] => [
    {
      key: 'ne-mode',
      shortTitle: t('accounts.selectMode'),
      title: t('accounts.chooseNeteaseMusicConnection'),
      subtitle: t('accounts.choosePublicModeOn2'),
      body: (
        <div className="space-y-3">
          <ModeCard
            title={t('accounts.publicPlaylistsMode')}
            tag={t('accounts.noLogin')}
            selected={neMode === 'public_only'}
            onClick={() => setNeMode('public_only')}
            bullets={[
              {
                label: t('accounts.bestFor'),
                text: t('accounts.readingPublicNeteasePlaylists'),
              },
              {
                label: t('accounts.pros'),
                text: t('accounts.noLoginRequiredNever2'),
              },
              {
                label: t('accounts.limits'),
                text: t('accounts.publicPlaylistsOnlyRead'),
              },
            ]}
          />
          <ModeCard
            title={t('accounts.cookieLoginMode')}
            tag={t('accounts.readWrite')}
            selected={neMode === 'cookie'}
            onClick={() => setNeMode('cookie')}
            bullets={[
              {
                label: t('accounts.bestFor'),
                text: t('accounts.privatePlaylistsLikedMusic'),
              },
              {
                label: t('accounts.pros'),
                text: t('accounts.listsAllCreatedSaved'),
              },
              {
                label: t('accounts.expiry'),
                text: t('accounts.musicUStaysValid'),
              },
            ]}
          />
        </div>
      ),
    },
    ...(neMode === 'public_only'
      ? [
          {
            key: 'ne-pub-finish',
            shortTitle: t('accounts.saveAccount'),
            title: t('accounts.savePublicNeteaseAccount'),
            subtitle: t('accounts.afterSavingGoTo2'),
            body: (
              <div className="space-y-4">
                <NetEasePlaylistMockup />
                <FormField label={t('accounts.accountLabel')} htmlFor="ne-name-pub">
                  <Input
                    id="ne-name-pub"
                    value={neName}
                    onChange={(e) => setNeName(e.target.value)}
                    required
                  />
                </FormField>
              </div>
            ),
          } satisfies WizardStep,
        ]
      : [
          {
            key: 'ne-cookie-guide',
            shortTitle: t('accounts.getCookie'),
            title: t('accounts.copyCookieFromNetease'),
            subtitle: t('accounts.signInAtMusic'),
            body: (
              <div className="space-y-3">
                <div className="flex items-center gap-2 flex-wrap text-xs text-slate-500 dark:text-zinc-400">
                  <a
                    href="https://music.163.com"
                    target="_blank"
                    rel="noreferrer"
                    className="text-[#b9481d] dark:text-[#ee8358] hover:underline font-medium"
                  >
                    {t('accounts.openMusic163Com')}
                  </a>
                  <span>{t('accounts.filter')}</span>
                  <CopyChip value="weapi" />
                </div>
                <DevToolsMockup
                  siteUrl="https://music.163.com/#/my/"
                  filterKeyword="weapi"
                  requestName="user/playlist?csrf_token=..."
                  headers={[
                    {
                      name: 'Cookie',
                      preview: 'MUSIC_U=00A1B2C3...; __csrf=9f8e7d6c...;',
                    },
                  ]}
                />
              </div>
            ),
          } satisfies WizardStep,
          {
            key: 'ne-cookie-finish',
            shortTitle: t('accounts.pasteVerify'),
            title: t('accounts.pasteCookieAndVerify'),
            subtitle: t('accounts.automaticallyDetectsUidAnd'),
            body: (
              <div className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <FormField label={t('accounts.accountLabel')} htmlFor="ne-name">
                    <Input
                      id="ne-name"
                      value={neName}
                      onChange={(e) => setNeName(e.target.value)}
                      required
                    />
                  </FormField>
                  <FormField label={t('accounts.userUidOptional')} htmlFor="ne-uid">
                    <Input
                      id="ne-uid"
                      mono
                      value={neUserId}
                      onChange={(e) => setNeUserId(e.target.value)}
                      placeholder={t('accounts.leaveBlankToAuto2')}
                    />
                  </FormField>
                </div>
                <FormField
                  label={t('accounts.fullCookieMustInclude')}
                  htmlFor="ne-cookie"
                  help={t('accounts.includeCsrfForReliable')}
                >
                  <Textarea
                    id="ne-cookie"
                    mono
                    rows={3}
                    value={neCookie}
                    onChange={(e) => setNeCookie(e.target.value)}
                    required
                    placeholder="MUSIC_U=...; __csrf=...;"
                  />
                </FormField>
                <CookieSanitizePreview platform="netease" rawInput={neCookie} />
              </div>
            ),
          } satisfies WizardStep,
        ]),
  ];

  const buildAppleSteps = (): WizardStep[] => [
    {
      key: 'am-mode',
      shortTitle: t('accounts.overview'),
      title: t('accounts.appleMusicBrowserWeb'),
      subtitle: t('accounts.no99AppleDeveloper'),
      body: (
        <ModeCard
          title={t('accounts.browserWebTokenWorks')}
          tag={t('accounts.recommended2')}
          selected
          bullets={[
            {
              label: t('accounts.bestFor'),
              text: t('accounts.readingAndSyncingPlaylists'),
            },
            {
              label: t('accounts.pros'),
              text: t('accounts.supports25TrackBatch'),
            },
            {
              label: t('accounts.expiry'),
              text: t('accounts.tokensUsuallyLastWeeks'),
            },
          ]}
        />
      ),
    },
    {
      key: 'am-guide',
      shortTitle: t('accounts.grabTokens'),
      title: t('accounts.copyTwoRequestHeaders'),
      subtitle: t('accounts.signInOnApple'),
      body: (
        <div className="space-y-3">
          <div className="flex items-center gap-2 flex-wrap text-xs text-slate-500 dark:text-zinc-400">
            <a
              href="https://music.apple.com"
              target="_blank"
              rel="noreferrer"
              className="text-[#b9481d] dark:text-[#ee8358] hover:underline font-medium"
            >
              {t('accounts.openMusicAppleCom')}
            </a>
            <span>{t('accounts.filter')}</span>
            <CopyChip value="api.music.apple.com" />
          </div>
          <DevToolsMockup
            siteUrl="https://music.apple.com/library/playlists"
            filterKeyword="api.music.apple.com"
            requestName="playlists?limit=100"
            headers={[
              {
                name: 'Authorization',
                preview: 'Bearer eyJhbGciOiJFUzI1NiIsInR5cCI6IkpXVCIs...',
              },
              {
                name: 'Media-User-Token',
                preview: t('accounts.atzaIwebiaSomeBrowsers'),
              },
            ]}
          />
        </div>
      ),
    },
    {
      key: 'am-finish',
      shortTitle: t('accounts.pasteVerify'),
      title: t('accounts.selectStorefrontAndPaste'),
      subtitle: t('accounts.forOverseasStorefrontsWith'),
      body: (
        <div className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <FormField label={t('accounts.accountLabel')} htmlFor="am-name">
              <Input
                id="am-name"
                value={amName}
                onChange={(e) => setAmName(e.target.value)}
                required
              />
            </FormField>
            <FormField label={t('accounts.storefrontRegion')} htmlFor="am-storefront">
              <Select
                id="am-storefront"
                value={amStorefront}
                onChange={(e) => setAmStorefront(e.target.value)}
              >
                {APPLE_STOREFRONT_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {t(opt.key)}
                  </option>
                ))}
              </Select>
            </FormField>
            <FormField label={t('accounts.preferredLanguageLParam')} htmlFor="am-locale">
              <Select
                id="am-locale"
                value={amLocale}
                onChange={(e) => setAmLocale(e.target.value)}
              >
                {APPLE_LOCALE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {t(opt.key)}
                  </option>
                ))}
              </Select>
            </FormField>
          </div>
          <FormField label="Authorization Bearer Token" htmlFor="am-dev-token">
            <Textarea
              id="am-dev-token"
              mono
              rows={2}
              value={amDevToken}
              onChange={(e) => setAmDevToken(e.target.value)}
              required
              placeholder="Bearer eyJhbGciOiJFUzI1NiIs..."
            />
          </FormField>
          <FormField label="Media-User-Token / Music-User-Token" htmlFor="am-user-token">
            <Textarea
              id="am-user-token"
              mono
              rows={2}
              value={amUserToken}
              onChange={(e) => setAmUserToken(e.target.value)}
              required
              placeholder="Atza|..."
            />
          </FormField>
        </div>
      ),
    },
  ];

  const buildYoutubeMusicSteps = (): WizardStep[] => [
    {
      key: 'ytm-mode',
      shortTitle: t('accounts.selectMode'),
      title: t('accounts.chooseYoutubeMusicConnection'),
      subtitle: t('accounts.noGoogleCloudApi'),
      body: (
        <div className="space-y-3">
          <ModeCard
            title={t('accounts.ytOauthModeTitle')}
            tag={t('accounts.recommended3')}
            selected={ytmMode === 'oauth'}
            onClick={() => setYtmMode('oauth')}
            bullets={[
              { label: t('accounts.bestFor'), text: t('accounts.ytOauthBestFor') },
              { label: t('accounts.pros'), text: t('accounts.ytOauthPros') },
              { label: t('accounts.limits'), text: t('accounts.ytOauthLimit') },
            ]}
          />
          <ModeCard
            title={t('accounts.cookieCurlLoginMode')}
            tag={t('accounts.readWrite')}
            selected={ytmMode === 'cookie'}
            onClick={() => setYtmMode('cookie')}
            bullets={[
              {
                label: t('accounts.bestFor'),
                text: t('accounts.personalPrivatePlaylistsLiked'),
              },
              {
                label: t('accounts.pros'),
                text: t('accounts.autoComputesSapisidhashSignatures'),
              },
              {
                label: t('accounts.easy'),
                text: t('accounts.pasteCopyAsCurl'),
              },
            ]}
          />
          <ModeCard
            title={t('accounts.publicPlaylistsMode')}
            tag={t('accounts.noLoginReadOnly')}
            selected={ytmMode === 'public_only'}
            onClick={() => setYtmMode('public_only')}
            bullets={[
              {
                label: t('accounts.bestFor'),
                text: t('accounts.readingAnyPublicYoutube'),
              },
              {
                label: t('accounts.pros'),
                text: t('accounts.noLoginRequiredNever2'),
              },
              {
                label: t('accounts.limits'),
                text: t('accounts.publicPlaylistsOnlyCannot'),
              },
            ]}
          />
        </div>
      ),
    },
    ...(ytmMode === 'oauth'
      ? [
          {
            key: 'ytm-oauth-guide',
            shortTitle: t('accounts.ytOauthGuideStepTitle'),
            title: t('accounts.ytOauthGuideStepTitle'),
            subtitle: t('accounts.ytOauthGuideStepSubtitle'),
            body: (
              <div className="space-y-3 text-xs text-slate-600 dark:text-zinc-300">
                <ol className="list-decimal pl-5 space-y-2 leading-relaxed">
                  <li>{t('accounts.ytOauthGuide1')}</li>
                  <li>
                    <div>{t('accounts.ytOauthGuide2')}</div>
                    <div className="mt-1.5 space-y-2">
                      <CopyChip value={ytRedirectUri || oauthDefaults.youtube} />
                      <FormField
                        label={t('accounts.oauthCallbackUrlLabel')}
                        htmlFor="ytm-redirect-uri"
                        help={t('accounts.oauthCallbackUrlHelp')}
                        action={
                          ytRedirectUri !== oauthDefaults.youtube ? (
                            <button
                              type="button"
                              onClick={() => setYtRedirectUri(oauthDefaults.youtube)}
                              className="text-[11px] font-medium text-[#b9481d] dark:text-[#ee8358] hover:underline cursor-pointer"
                            >
                              {t('accounts.oauthCallbackReset')}
                            </button>
                          ) : undefined
                        }
                      >
                        <Input
                          id="ytm-redirect-uri"
                          mono
                          value={ytRedirectUri}
                          onChange={(e) => setYtRedirectUri(e.target.value)}
                          placeholder={oauthDefaults.youtube}
                        />
                      </FormField>
                      {ytRedirectIssue && (
                        <div className="rounded-lg border border-rose-200 dark:border-rose-900/70 bg-rose-50/80 dark:bg-rose-950/40 px-3 py-2 text-[11.5px] leading-relaxed text-rose-800 dark:text-rose-200 flex items-start justify-between gap-2.5">
                          <span>{t('accounts.oauthInsecureOtherHttp')}</span>
                          <button
                            type="button"
                            onClick={() =>
                              setYtRedirectUri(
                                toLoopbackCallbackUrl('youtube', ytRedirectUri, oauthDefaults.youtube),
                              )
                            }
                            className="shrink-0 px-2 py-1 rounded-md bg-white dark:bg-zinc-900 border border-rose-200 dark:border-rose-800 text-[11px] font-medium text-rose-700 dark:text-rose-300 hover:bg-rose-100/70 dark:hover:bg-rose-900/50 cursor-pointer"
                          >
                            {t('accounts.oauthCallbackUseLoopback')}
                          </button>
                        </div>
                      )}
                      {!ytRedirectIssue && plainHttpLan && ytRedirectUri.startsWith('http://127.0.0.1') && (
                        <div className="rounded-lg border border-amber-200/80 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/30 px-3 py-2 text-[11.5px] leading-relaxed text-amber-900 dark:text-amber-200">
                          {t('accounts.oauthLanHttpNotice')}
                        </div>
                      )}
                    </div>
                  </li>
                  <li>{t('accounts.ytOauthGuide3')}</li>
                </ol>
              </div>
            ),
          } satisfies WizardStep,
          {
            key: 'ytm-oauth-finish',
            shortTitle: t('accounts.complete'),
            title: t('accounts.ytOauthFinishTitle'),
            subtitle: t('accounts.ytOauthFinishSubtitle'),
            body: (
              <div className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <FormField label={t('accounts.accountLabel')} htmlFor="ytm-name-oauth">
                    <Input
                      id="ytm-name-oauth"
                      value={ytmName}
                      onChange={(e) => setYtmName(e.target.value)}
                      required
                    />
                  </FormField>
                  <FormField label={t('accounts.catalogRegionGl')} htmlFor="ytm-region-oauth">
                    <Select
                      id="ytm-region-oauth"
                      value={ytmRegion}
                      onChange={(e) => setYtmRegion(e.target.value)}
                    >
                      {YTM_REGION_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {t(opt.key)}
                        </option>
                      ))}
                    </Select>
                  </FormField>
                </div>
                <FormField label={t('accounts.ytOauthClientIdLabel')} htmlFor="ytm-oauth-cid">
                  <Input
                    id="ytm-oauth-cid"
                    mono
                    value={ytmClientId}
                    onChange={(e) => setYtmClientId(e.target.value)}
                    placeholder="1234567890-xxxx.apps.googleusercontent.com"
                    required
                  />
                </FormField>
                <FormField label={t('accounts.ytOauthClientSecretLabel')} htmlFor="ytm-oauth-secret">
                  <Input
                    id="ytm-oauth-secret"
                    mono
                    type="password"
                    value={ytmClientSecret}
                    onChange={(e) => setYtmClientSecret(e.target.value)}
                    placeholder="GOCSPX-..."
                  />
                </FormField>
              </div>
            ),
          } satisfies WizardStep,
        ]
      : ytmMode === 'public_only'
      ? [
          {
            key: 'ytm-pub-finish',
            shortTitle: t('accounts.saveAccount'),
            title: t('accounts.savePublicYoutubeMusic'),
            subtitle: t('accounts.afterSavingGoTo3'),
            body: (
              <div className="space-y-4">
                <YouTubeMusicPlaylistMockup />
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <FormField label={t('accounts.accountLabel')} htmlFor="ytm-name-pub">
                    <Input
                      id="ytm-name-pub"
                      value={ytmName}
                      onChange={(e) => setYtmName(e.target.value)}
                      required
                    />
                  </FormField>
                  <FormField label={t('accounts.catalogRegionGl')} htmlFor="ytm-region-pub">
                    <Select
                      id="ytm-region-pub"
                      value={ytmRegion}
                      onChange={(e) => setYtmRegion(e.target.value)}
                    >
                      {YTM_REGION_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {t(opt.key)}
                        </option>
                      ))}
                    </Select>
                  </FormField>
                </div>
              </div>
            ),
          } satisfies WizardStep,
        ]
      : [
          {
            key: 'ytm-cookie-guide',
            shortTitle: t('accounts.copyCurlCookie'),
            title: t('accounts.copyRequestCopyAs'),
            subtitle: t('accounts.signInAtMusic2'),
            body: (
              <div className="space-y-3">
                <div className="flex items-center gap-2 flex-wrap text-xs text-slate-500 dark:text-zinc-400">
                  <a
                    href="https://music.youtube.com/library/playlists"
                    target="_blank"
                    rel="noreferrer"
                    className="text-[#b9481d] dark:text-[#ee8358] hover:underline font-medium"
                  >
                    {t('accounts.openMusicYoutubeCom')}
                  </a>
                  <span>{t('accounts.filter')}</span>
                  <CopyChip value="youtubei/v1/browse" />
                </div>
                <DevToolsMockup
                  siteUrl="https://music.youtube.com/library/playlists"
                  filterKeyword="youtubei/v1/browse"
                  requestName="browse?prettyPrint=false"
                  headers={[
                    {
                      name: 'Cookie',
                      preview: 'SAPISID=AbCdEf123...; __Secure-3PAPISID=AbCdEf123...; SID=...;',
                    },
                    {
                      name: 'X-Goog-AuthUser',
                      preview: '0',
                    },
                  ]}
                />
              </div>
            ),
          } satisfies WizardStep,
          {
            key: 'ytm-cookie-finish',
            shortTitle: t('accounts.pasteVerify'),
            title: t('accounts.pasteCurlOrCookie'),
            subtitle: t('accounts.automaticallyExtractsSapisidX'),
            body: (
              <div className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <FormField label={t('accounts.accountLabel')} htmlFor="ytm-name">
                    <Input
                      id="ytm-name"
                      value={ytmName}
                      onChange={(e) => setYtmName(e.target.value)}
                      required
                    />
                  </FormField>
                  <FormField label={t('accounts.catalogRegionGl')} htmlFor="ytm-region">
                    <Select
                      id="ytm-region"
                      value={ytmRegion}
                      onChange={(e) => setYtmRegion(e.target.value)}
                    >
                      {YTM_REGION_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {t(opt.key)}
                        </option>
                      ))}
                    </Select>
                  </FormField>
                  <FormField
                    label={t('accounts.googleAuthuserIndex')}
                    htmlFor="ytm-authuser"
                    help={t('accounts.changeTo12')}
                  >
                    <Input
                      id="ytm-authuser"
                      mono
                      value={ytmAuthUser}
                      onChange={(e) => setYtmAuthUser(e.target.value)}
                      placeholder="0"
                    />
                  </FormField>
                </div>
                <FormField
                  label={t('accounts.copyAsCurlOr')}
                  htmlFor="ytm-cookie"
                  help={t('accounts.pastingCopyAsCurl')}
                >
                  <Textarea
                    id="ytm-cookie"
                    mono
                    rows={4}
                    value={ytmCookieOrCurl}
                    onChange={(e) => setYtmCookieOrCurl(e.target.value)}
                    required
                    placeholder={t('accounts.curlHttpsMusicYoutube')}
                  />
                </FormField>
                <CookieSanitizePreview platform="youtube_music" rawInput={ytmCookieOrCurl} />
                <div className="rounded-lg border border-amber-200/80 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/30 px-3 py-2 text-xs text-amber-900 dark:text-amber-200 space-y-1">
                  <div className="font-medium">{t('accounts.ytIncognitoTipTitle')}</div>
                  <p className="text-[11.5px] leading-relaxed opacity-90">
                    {t('accounts.ytIncognitoTipBody')}
                  </p>
                </div>
              </div>
            ),
          } satisfies WizardStep,
        ]),
  ];

  const buildBilibiliSteps = (): WizardStep[] => [
    {
      key: 'bili-mode',
      shortTitle: t('accounts.selectMode'),
      title: t('accounts.biliChooseMode'),
      subtitle: t('accounts.biliModeSubtitle'),
      body: (
        <div className="space-y-3">
          <ModeCard
            title={t('accounts.biliCookieModeTitle')}
            tag={t('accounts.recommended3')}
            selected={biliMode === 'cookie'}
            onClick={() => setBiliMode('cookie')}
            bullets={[
              { label: t('accounts.bestFor'), text: t('accounts.biliCookieBestFor') },
              { label: t('accounts.pros'), text: t('accounts.biliCookiePros') },
            ]}
          />
          <ModeCard
            title={t('accounts.publicPlaylistOnly')}
            tag={t('accounts.readOnlyTag')}
            selected={biliMode === 'public_only'}
            onClick={() => setBiliMode('public_only')}
            bullets={[
              { label: t('accounts.bestFor'), text: t('accounts.biliPublicBestFor') },
              { label: t('accounts.limitation'), text: t('accounts.biliPublicLimitation') },
            ]}
          />
        </div>
      ),
    },
    ...(biliMode === 'public_only'
      ? [
          {
            key: 'bili-public-finish',
            shortTitle: t('accounts.complete'),
            title: t('accounts.biliPublicFinishTitle'),
            subtitle: t('accounts.biliPublicFinishSubtitle'),
            body: (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <FormField label={t('accounts.accountLabel')} htmlFor="bili-pub-name">
                  <Input
                    id="bili-pub-name"
                    value={biliName}
                    onChange={(e) => setBiliName(e.target.value)}
                    required
                  />
                </FormField>
                <FormField
                  label={t('accounts.biliUidLabel')}
                  htmlFor="bili-pub-uid"
                  help={t('accounts.biliUidHelp')}
                >
                  <Input
                    id="bili-pub-uid"
                    mono
                    value={biliUid}
                    onChange={(e) => setBiliUid(e.target.value)}
                    placeholder="12345678"
                  />
                </FormField>
              </div>
            ),
          } satisfies WizardStep,
        ]
      : [
          {
            key: 'bili-cookie-guide',
            shortTitle: t('accounts.copyCurlCookie'),
            title: t('accounts.biliGuideTitle'),
            subtitle: t('accounts.biliGuideSubtitle'),
            body: (
              <div className="space-y-3">
                <div className="flex items-center gap-2 flex-wrap text-xs text-slate-500 dark:text-zinc-400">
                  <a
                    href="https://www.bilibili.com"
                    target="_blank"
                    rel="noreferrer"
                    className="text-[#b9481d] dark:text-[#ee8358] hover:underline font-medium"
                  >
                    {t('accounts.openBilibiliCom')}
                  </a>
                  <span>{t('accounts.filter')}</span>
                  <CopyChip value="x/web-interface/nav" />
                </div>
                <DevToolsMockup
                  siteUrl="https://www.bilibili.com"
                  filterKeyword="x/web-interface/nav"
                  requestName="nav"
                  headers={[
                    {
                      name: 'Cookie',
                      preview: 'SESSDATA=...; bili_jct=...; DedeUserID=...; buvid3=...',
                    },
                  ]}
                />
              </div>
            ),
          } satisfies WizardStep,
          {
            key: 'bili-cookie-finish',
            shortTitle: t('accounts.pasteVerify'),
            title: t('accounts.biliPasteTitle'),
            subtitle: t('accounts.biliPasteSubtitle'),
            body: (
              <div className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <FormField label={t('accounts.accountLabel')} htmlFor="bili-name">
                    <Input
                      id="bili-name"
                      value={biliName}
                      onChange={(e) => setBiliName(e.target.value)}
                      required
                    />
                  </FormField>
                  <FormField
                    label={t('accounts.biliUidOptionalLabel')}
                    htmlFor="bili-uid"
                    help={t('accounts.biliUidAutoExtract')}
                  >
                    <Input
                      id="bili-uid"
                      mono
                      value={biliUid}
                      onChange={(e) => setBiliUid(e.target.value)}
                      placeholder="12345678"
                    />
                  </FormField>
                </div>
                <FormField
                  label={t('accounts.copyAsCurlOr')}
                  htmlFor="bili-cookie"
                  help={t('accounts.biliCookieHelp')}
                >
                  <Textarea
                    id="bili-cookie"
                    mono
                    rows={4}
                    value={biliCookieOrCurl}
                    onChange={(e) => setBiliCookieOrCurl(e.target.value)}
                    required
                    placeholder="SESSDATA=...; bili_jct=...; DedeUserID=...; buvid3=..."
                  />
                </FormField>
                <CookieSanitizePreview platform="bilibili" rawInput={biliCookieOrCurl} />
                <FormField label={t('accounts.biliRefreshTokenLabel')} htmlFor="bili-refresh-token">
                  <Input
                    id="bili-refresh-token"
                    mono
                    value={biliRefreshToken}
                    onChange={(e) => setBiliRefreshToken(e.target.value)}
                    placeholder={t('accounts.biliRefreshTokenPh')}
                  />
                  <div className="mt-1.5 flex items-center gap-1.5 flex-wrap text-[11.5px] text-slate-500 dark:text-zinc-400">
                    <span>{t('accounts.biliRefreshTokenHelpPrefix')}</span>
                    <CopyChip value="localStorage.ac_time_value" />
                  </div>
                </FormField>
              </div>
            ),
          } satisfies WizardStep,
        ]),
  ];

  const buildYoutubeSteps = (): WizardStep[] => [
    {
      key: 'yt-mode',
      shortTitle: t('accounts.selectMode'),
      title: t('accounts.ytChooseMode'),
      subtitle: t('accounts.ytModeSubtitle'),
      body: (
        <div className="space-y-3">
          <ModeCard
            title={t('accounts.ytOauthModeTitle')}
            tag={t('accounts.recommended3')}
            selected={ytMode === 'oauth'}
            onClick={() => setYtMode('oauth')}
            bullets={[
              { label: t('accounts.bestFor'), text: t('accounts.ytOauthBestFor') },
              { label: t('accounts.pros'), text: t('accounts.ytOauthPros') },
              { label: t('accounts.limitation'), text: t('accounts.ytOauthLimit') },
            ]}
          />
          <ModeCard
            title={t('accounts.ytCookieModeTitle')}
            tag={t('accounts.readWrite')}
            selected={ytMode === 'cookie'}
            onClick={() => setYtMode('cookie')}
            bullets={[
              { label: t('accounts.bestFor'), text: t('accounts.ytCookieBestFor') },
              { label: t('accounts.pros'), text: t('accounts.ytCookiePros') },
            ]}
          />
          <ModeCard
            title={t('accounts.publicPlaylistOnly')}
            tag={t('accounts.readOnlyTag')}
            selected={ytMode === 'public_only'}
            onClick={() => setYtMode('public_only')}
            bullets={[
              { label: t('accounts.bestFor'), text: t('accounts.ytPublicBestFor') },
              { label: t('accounts.limitation'), text: t('accounts.ytPublicLimitation') },
            ]}
          />
        </div>
      ),
    },
    ...(ytMode === 'oauth'
      ? [
          {
            key: 'yt-oauth-guide',
            shortTitle: t('accounts.ytOauthGuideStepTitle'),
            title: t('accounts.ytOauthGuideStepTitle'),
            subtitle: t('accounts.ytOauthGuideStepSubtitle'),
            body: (
              <div className="space-y-3 text-xs text-slate-600 dark:text-zinc-300">
                <ol className="list-decimal pl-5 space-y-2 leading-relaxed">
                  <li>{t('accounts.ytOauthGuide1')}</li>
                  <li>
                    <div>{t('accounts.ytOauthGuide2')}</div>
                    <div className="mt-1.5 space-y-2">
                      <CopyChip value={ytRedirectUri || oauthDefaults.youtube} />
                      <FormField
                        label={t('accounts.oauthCallbackUrlLabel')}
                        htmlFor="ytm-redirect-uri"
                        help={t('accounts.oauthCallbackUrlHelp')}
                        action={
                          ytRedirectUri !== oauthDefaults.youtube ? (
                            <button
                              type="button"
                              onClick={() => setYtRedirectUri(oauthDefaults.youtube)}
                              className="text-[11px] font-medium text-[#b9481d] dark:text-[#ee8358] hover:underline cursor-pointer"
                            >
                              {t('accounts.oauthCallbackReset')}
                            </button>
                          ) : undefined
                        }
                      >
                        <Input
                          id="ytm-redirect-uri"
                          mono
                          value={ytRedirectUri}
                          onChange={(e) => setYtRedirectUri(e.target.value)}
                          placeholder={oauthDefaults.youtube}
                        />
                      </FormField>
                      {ytRedirectIssue && (
                        <div className="rounded-lg border border-rose-200 dark:border-rose-900/70 bg-rose-50/80 dark:bg-rose-950/40 px-3 py-2 text-[11.5px] leading-relaxed text-rose-800 dark:text-rose-200 flex items-start justify-between gap-2.5">
                          <span>{t('accounts.oauthInsecureOtherHttp')}</span>
                          <button
                            type="button"
                            onClick={() =>
                              setYtRedirectUri(
                                toLoopbackCallbackUrl('youtube', ytRedirectUri, oauthDefaults.youtube),
                              )
                            }
                            className="shrink-0 px-2 py-1 rounded-md bg-white dark:bg-zinc-900 border border-rose-200 dark:border-rose-800 text-[11px] font-medium text-rose-700 dark:text-rose-300 hover:bg-rose-100/70 dark:hover:bg-rose-900/50 cursor-pointer"
                          >
                            {t('accounts.oauthCallbackUseLoopback')}
                          </button>
                        </div>
                      )}
                      {!ytRedirectIssue && plainHttpLan && ytRedirectUri.startsWith('http://127.0.0.1') && (
                        <div className="rounded-lg border border-amber-200/80 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/30 px-3 py-2 text-[11.5px] leading-relaxed text-amber-900 dark:text-amber-200">
                          {t('accounts.oauthLanHttpNotice')}
                        </div>
                      )}
                    </div>
                  </li>
                  <li>{t('accounts.ytOauthGuide3')}</li>
                </ol>
              </div>
            ),
          } satisfies WizardStep,
          {
            key: 'yt-oauth-finish',
            shortTitle: t('accounts.complete'),
            title: t('accounts.ytOauthFinishTitle'),
            subtitle: t('accounts.ytOauthFinishSubtitle'),
            body: (
              <div className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <FormField label={t('accounts.accountLabel')} htmlFor="yt-oauth-name">
                    <Input
                      id="yt-oauth-name"
                      value={ytName}
                      onChange={(e) => setYtName(e.target.value)}
                      required
                    />
                  </FormField>
                  <FormField label={t('accounts.catalogRegionGl')} htmlFor="yt-oauth-region">
                    <Select
                      id="yt-oauth-region"
                      value={ytRegion}
                      onChange={(e) => setYtRegion(e.target.value)}
                    >
                      {YTM_REGION_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {t(opt.key)}
                        </option>
                      ))}
                    </Select>
                  </FormField>
                </div>
                <FormField label={t('accounts.ytOauthClientIdLabel')} htmlFor="yt-oauth-cid">
                  <Input
                    id="yt-oauth-cid"
                    mono
                    value={ytClientId}
                    onChange={(e) => setYtClientId(e.target.value)}
                    placeholder="1234567890-xxxx.apps.googleusercontent.com"
                    required
                  />
                </FormField>
                <FormField label={t('accounts.ytOauthClientSecretLabel')} htmlFor="yt-oauth-secret">
                  <Input
                    id="yt-oauth-secret"
                    mono
                    type="password"
                    value={ytClientSecret}
                    onChange={(e) => setYtClientSecret(e.target.value)}
                    placeholder="GOCSPX-..."
                  />
                </FormField>
              </div>
            ),
          } satisfies WizardStep,
        ]
      : ytMode === 'public_only'
      ? [
          {
            key: 'yt-public-finish',
            shortTitle: t('accounts.complete'),
            title: t('accounts.ytPublicFinishTitle'),
            subtitle: t('accounts.ytPublicFinishSubtitle'),
            body: (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <FormField label={t('accounts.accountLabel')} htmlFor="yt-pub-name">
                  <Input
                    id="yt-pub-name"
                    value={ytName}
                    onChange={(e) => setYtName(e.target.value)}
                    required
                  />
                </FormField>
                <FormField label={t('accounts.catalogRegionGl')} htmlFor="yt-pub-region">
                  <Select
                    id="yt-pub-region"
                    value={ytRegion}
                    onChange={(e) => setYtRegion(e.target.value)}
                  >
                    {YTM_REGION_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {t(opt.key)}
                      </option>
                    ))}
                  </Select>
                </FormField>
              </div>
            ),
          } satisfies WizardStep,
        ]
      : [
          {
            key: 'yt-cookie-guide',
            shortTitle: t('accounts.copyCurlCookie'),
            title: t('accounts.ytGuideTitle'),
            subtitle: t('accounts.ytGuideSubtitle'),
            body: (
              <div className="space-y-3">
                <div className="flex items-center gap-2 flex-wrap text-xs text-slate-500 dark:text-zinc-400">
                  <a
                    href="https://www.youtube.com/feed/playlists"
                    target="_blank"
                    rel="noreferrer"
                    className="text-[#b9481d] dark:text-[#ee8358] hover:underline font-medium"
                  >
                    {t('accounts.openYoutubeCom')}
                  </a>
                  <span>{t('accounts.filter')}</span>
                  <CopyChip value="youtubei/v1/browse" />
                </div>
                <DevToolsMockup
                  siteUrl="https://www.youtube.com/feed/playlists"
                  filterKeyword="youtubei/v1/browse"
                  requestName="browse?prettyPrint=false"
                  headers={[
                    {
                      name: 'Cookie',
                      preview: 'SAPISID=AbCdEf123...; __Secure-3PAPISID=AbCdEf123...; SID=...;',
                    },
                    {
                      name: 'X-Goog-AuthUser',
                      preview: '0',
                    },
                  ]}
                />
              </div>
            ),
          } satisfies WizardStep,
          {
            key: 'yt-cookie-finish',
            shortTitle: t('accounts.pasteVerify'),
            title: t('accounts.ytPasteTitle'),
            subtitle: t('accounts.automaticallyExtractsSapisidX'),
            body: (
              <div className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <FormField label={t('accounts.accountLabel')} htmlFor="yt-name">
                    <Input
                      id="yt-name"
                      value={ytName}
                      onChange={(e) => setYtName(e.target.value)}
                      required
                    />
                  </FormField>
                  <FormField label={t('accounts.catalogRegionGl')} htmlFor="yt-region">
                    <Select
                      id="yt-region"
                      value={ytRegion}
                      onChange={(e) => setYtRegion(e.target.value)}
                    >
                      {YTM_REGION_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {t(opt.key)}
                        </option>
                      ))}
                    </Select>
                  </FormField>
                  <FormField
                    label={t('accounts.googleAuthuserIndex')}
                    htmlFor="yt-authuser"
                    help={t('accounts.changeTo12')}
                  >
                    <Input
                      id="yt-authuser"
                      mono
                      value={ytAuthUser}
                      onChange={(e) => setYtAuthUser(e.target.value)}
                      placeholder="0"
                    />
                  </FormField>
                </div>
                <FormField
                  label={t('accounts.copyAsCurlOr')}
                  htmlFor="yt-cookie"
                  help={t('accounts.pastingCopyAsCurl')}
                >
                  <Textarea
                    id="yt-cookie"
                    mono
                    rows={4}
                    value={ytCookieOrCurl}
                    onChange={(e) => setYtCookieOrCurl(e.target.value)}
                    required
                    placeholder="curl 'https://www.youtube.com/youtubei/v1/browse' -H 'cookie: SAPISID=...'"
                  />
                </FormField>
                <CookieSanitizePreview platform="youtube" rawInput={ytCookieOrCurl} />
                <div className="rounded-lg border border-amber-200/80 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/30 px-3 py-2 text-xs text-amber-900 dark:text-amber-200 space-y-1">
                  <div className="font-medium">{t('accounts.ytIncognitoTipTitle')}</div>
                  <p className="text-[11.5px] leading-relaxed opacity-90">
                    {t('accounts.ytIncognitoTipBody')}
                  </p>
                </div>
              </div>
            ),
          } satisfies WizardStep,
        ]),
  ];

  const buildTidalSteps = (): WizardStep[] => [
    {
      key: 'td-mode',
      shortTitle: t('accounts.selectMode'),
      title: t('accounts.chooseTidalConnectionMode'),
      subtitle: t('accounts.supportsOpenapiV2Batch'),
      body: (
        <div className="space-y-3">
          <ModeCard
            title={t('accounts.quickAccessToken')}
            tag={t('accounts.recommended3')}
            selected={tdMode === 'token'}
            onClick={() => setTdMode('token')}
            bullets={[
              {
                label: t('accounts.bestFor'),
                text: t('accounts.skipDeveloperPortalSetup'),
              },
              {
                label: t('accounts.pros'),
                text: t('accounts.connectIn10Seconds'),
              },
              {
                label: t('accounts.refresh'),
                text: t('accounts.optionallyAddARefresh'),
              },
            ]}
          />
          <ModeCard
            title={t('accounts.oauth20Pkce')}
            tag={t('accounts.autoRefresh')}
            selected={tdMode === 'oauth'}
            onClick={() => setTdMode('oauth')}
            bullets={[
              {
                label: t('accounts.bestFor'),
                text: t('accounts.createAPersonalApp2'),
              },
              {
                label: t('accounts.pros'),
                text: t('accounts.automaticallyRefreshesTokensFor'),
              },
              {
                label: t('accounts.note'),
                text: t('accounts.redirectUriAndRequired'),
              },
            ]}
          />
        </div>
      ),
    },
    ...(tdMode === 'token'
      ? [
          {
            key: 'td-token-guide',
            shortTitle: t('accounts.grabToken'),
            title: t('accounts.copyBearerAccessToken'),
            subtitle: t('accounts.signInAtListen'),
            body: (
              <div className="space-y-3">
                <div className="flex items-center gap-2 flex-wrap text-xs text-slate-500 dark:text-zinc-400">
                  <a
                    href="https://listen.tidal.com"
                    target="_blank"
                    rel="noreferrer"
                    className="text-[#b9481d] dark:text-[#ee8358] hover:underline font-medium"
                  >
                    {t('accounts.openListenTidalCom')}
                  </a>
                  <span>{t('accounts.filter')}</span>
                  <CopyChip value="tidal.com" />
                </div>
                <DevToolsMockup
                  siteUrl="https://listen.tidal.com/my-collection/playlists"
                  filterKeyword="tidal.com"
                  requestName="playlists?countryCode=US"
                  headers={[
                    {
                      name: 'Authorization',
                      preview: t('accounts.bearerEyjrawqioiCopyFull'),
                    },
                  ]}
                />
              </div>
            ),
          } satisfies WizardStep,
          {
            key: 'td-token-finish',
            shortTitle: t('accounts.pasteVerify'),
            title: t('accounts.pasteTidalAccessToken'),
            subtitle: t('accounts.selectTheCountryCode'),
            body: (
              <div className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <FormField
                    label={t('accounts.accountLabelOptional')}
                    htmlFor="td-name"
                    help={t('accounts.leaveBlankToUse')}
                  >
                    <Input
                      id="td-name"
                      value={tdName}
                      onChange={(e) => setTdName(e.target.value)}
                      placeholder={t('accounts.myTidal')}
                    />
                  </FormField>
                  <FormField
                    label={t('accounts.catalogRegionCountryCode')}
                    htmlFor="td-country"
                    help={t('accounts.mustMatchYourTidal')}
                  >
                    <Select
                      id="td-country"
                      value={tdCountryCode}
                      onChange={(e) => setTdCountryCode(e.target.value)}
                    >
                      {TIDAL_COUNTRY_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {t(opt.key)}
                        </option>
                      ))}
                    </Select>
                  </FormField>
                </div>

                <FormField
                  label="Tidal Access Token"
                  htmlFor="td-access-token"
                  help={t('accounts.pasteTheAuthorizationValue')}
                >
                  <Textarea
                    id="td-access-token"
                    mono
                    rows={3}
                    value={tdAccessToken}
                    onChange={(e) => setTdAccessToken(e.target.value)}
                    placeholder={t('accounts.eyjrawqioiOrBearerEyjrawqioi')}
                    required
                  />
                </FormField>

                <FormField
                  label={t('accounts.refreshTokenOptional')}
                  htmlFor="td-refresh-token"
                  help={t('accounts.optionalEnablesAutomaticToken')}
                >
                  <Input
                    id="td-refresh-token"
                    type="password"
                    mono
                    value={tdRefreshToken}
                    onChange={(e) => setTdRefreshToken(e.target.value)}
                    placeholder={t('accounts.optionalForAutoRefresh')}
                  />
                </FormField>
              </div>
            ),
          } satisfies WizardStep,
        ]
      : [
          {
            key: 'td-oauth-guide',
            shortTitle: t('accounts.configureApp'),
            title: t('accounts.createAndConfigureAn'),
            subtitle: t('accounts.afterCreatingYourApp'),
            body: (
              <div className="space-y-3">
                <div className="flex items-center gap-2 flex-wrap text-xs text-slate-500 dark:text-zinc-400">
                  <a
                    href="https://developer.tidal.com/dashboard"
                    target="_blank"
                    rel="noreferrer"
                    className="text-[#b9481d] dark:text-[#ee8358] hover:underline font-medium"
                  >
                    {t('accounts.openTidalDeveloperDashboard')}
                  </a>
                  <span>{t('accounts.redirectUri')}</span>
                  <CopyChip value={tdRedirectUri || oauthDefaults.tidal} />
                </div>
                <FormField
                  label={t('accounts.oauthCallbackUrlLabel')}
                  htmlFor="td-redirect-uri"
                  help={t('accounts.oauthCallbackUrlHelp')}
                  action={
                    tdRedirectUri !== oauthDefaults.tidal ? (
                      <button
                        type="button"
                        onClick={() => setTdRedirectUri(oauthDefaults.tidal)}
                        className="text-[11px] font-medium text-[#b9481d] dark:text-[#ee8358] hover:underline cursor-pointer"
                      >
                        {t('accounts.oauthCallbackReset')}
                      </button>
                    ) : undefined
                  }
                >
                  <Input
                    id="td-redirect-uri"
                    mono
                    value={tdRedirectUri}
                    onChange={(e) => setTdRedirectUri(e.target.value)}
                    placeholder={oauthDefaults.tidal}
                  />
                </FormField>
                {tdRedirectIssue && (
                  <div className="rounded-lg border border-rose-200 dark:border-rose-900/70 bg-rose-50/80 dark:bg-rose-950/40 px-3 py-2 text-[11.5px] leading-relaxed text-rose-800 dark:text-rose-200 flex items-start justify-between gap-2.5">
                    <span>{t('accounts.oauthInsecureOtherHttp')}</span>
                    <button
                      type="button"
                      onClick={() =>
                        setTdRedirectUri(
                          toLoopbackCallbackUrl('tidal', tdRedirectUri, oauthDefaults.tidal),
                        )
                      }
                      className="shrink-0 px-2 py-1 rounded-md bg-white dark:bg-zinc-900 border border-rose-200 dark:border-rose-800 text-[11px] font-medium text-rose-700 dark:text-rose-300 hover:bg-rose-100/70 dark:hover:bg-rose-900/50 cursor-pointer"
                    >
                      {t('accounts.oauthCallbackUseLoopback')}
                    </button>
                  </div>
                )}
                {!tdRedirectIssue && plainHttpLan && tdRedirectUri.startsWith('http://127.0.0.1') && (
                  <div className="rounded-lg border border-amber-200/80 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/30 px-3 py-2 text-[11.5px] leading-relaxed text-amber-900 dark:text-amber-200">
                    {t('accounts.oauthLanHttpNotice')}
                  </div>
                )}
                <TidalDashboardMockup redirectUri={tdRedirectUri || oauthDefaults.tidal} />
                <div className="text-[11.5px] text-slate-500 dark:text-zinc-400 leading-relaxed">
                  {t('accounts.tipIfAuthorizationShows')}
                </div>
              </div>
            ),
          } satisfies WizardStep,
          {
            key: 'td-oauth-finish',
            shortTitle: t('accounts.authorize'),
            title: t('accounts.enterClientIdAnd2'),
            subtitle: t('accounts.onlyClientIdIs'),
            body: (
              <div className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <FormField
                    label={t('accounts.accountLabelOptional')}
                    htmlFor="td-name-oauth"
                    help={t('accounts.leaveBlankToUse')}
                  >
                    <Input
                      id="td-name-oauth"
                      value={tdName}
                      onChange={(e) => setTdName(e.target.value)}
                      placeholder={t('accounts.myTidal')}
                    />
                  </FormField>
                  <FormField
                    label={t('accounts.catalogRegionCountryCode')}
                    htmlFor="td-country-oauth"
                    help={t('accounts.mustMatchYourTidal')}
                  >
                    <Select
                      id="td-country-oauth"
                      value={tdCountryCode}
                      onChange={(e) => setTdCountryCode(e.target.value)}
                    >
                      {TIDAL_COUNTRY_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {t(opt.key)}
                        </option>
                      ))}
                    </Select>
                  </FormField>
                </div>

                <FormField
                  label="Tidal App Client ID"
                  htmlFor="td-client-id"
                  help={t('accounts.copyTheClientId')}
                >
                  <Input
                    id="td-client-id"
                    mono
                    value={tdClientId}
                    onChange={(e) => setTdClientId(e.target.value)}
                    placeholder={t('accounts.pasteTidalClientId')}
                    required
                  />
                </FormField>
              </div>
            ),
          } satisfies WizardStep,
        ]),
  ];

  const buildDeezerSteps = (): WizardStep[] => [
    {
      key: 'dz-mode',
      shortTitle: t('accounts.selectMode'),
      title: t('accounts.chooseDeezerConnectionMode'),
      subtitle: t('accounts.deezerHasPausedNew'),
      body: (
        <div className="space-y-3">
          <div className="space-y-3">
            <ModeCard
              title={t('accounts.arlCookieMode')}
              tag={t('accounts.recommendedRW')}
              selected={dzMode === 'arl'}
              onClick={() => setDzMode('arl')}
              bullets={[
                {
                  label: t('accounts.bestFor'),
                  text: t('accounts.readingPrivatePlaylistsCreating'),
                },
                {
                  label: t('accounts.pros'),
                  text: t('accounts.noDeveloperAppOr'),
                },
                {
                  label: t('accounts.search'),
                  text: t('accounts.combinesFreeDeezerIsrc'),
                },
              ]}
            />
            <ModeCard
              title={t('accounts.publicPlaylistsMode')}
              tag={t('accounts.noLoginReadOnly')}
              selected={dzMode === 'public_only'}
              onClick={() => setDzMode('public_only')}
              bullets={[
                {
                  label: t('accounts.bestFor'),
                  text: t('accounts.readingAnyPublicDeezer'),
                },
                {
                  label: t('accounts.pros'),
                  text: t('accounts.noLoginRequiredNever3'),
                },
                {
                  label: t('accounts.limits'),
                  text: t('accounts.publicPlaylistsOnlyDoes'),
                },
              ]}
            />
          </div>
          <div className="flex items-center justify-between gap-2 text-[11.5px] text-slate-500 dark:text-zinc-400 px-0.5">
            <span>{t('accounts.haveALegacyDeezer')}</span>
            <button
              type="button"
              onClick={() => setDzMode(dzMode === 'token' ? 'arl' : 'token')}
              className="text-[#b9481d] dark:text-[#ee8358] hover:underline font-medium cursor-pointer"
            >
              {dzMode === 'token'
                ? t('accounts.backToArlCookie')
                : t('accounts.switchToLegacyAccess')}
            </button>
          </div>
        </div>
      ),
    },
    ...(dzMode === 'public_only'
      ? [
          {
            key: 'dz-pub-finish',
            shortTitle: t('accounts.saveAccount'),
            title: t('accounts.savePublicDeezerAccount'),
            subtitle: t('accounts.afterSavingGoTo4'),
            body: (
              <div className="space-y-4">
                <DeezerPlaylistMockup />
                <FormField
                  label={t('accounts.accountLabelOptional')}
                  htmlFor="dz-name-pub"
                  help={t('accounts.leaveBlankToDefault')}
                >
                  <Input
                    id="dz-name-pub"
                    value={dzName}
                    onChange={(e) => setDzName(e.target.value)}
                    placeholder={t('accounts.myDeezerPublicRead')}
                  />
                </FormField>
              </div>
            ),
          } satisfies WizardStep,
        ]
      : dzMode === 'arl'
        ? [
            {
              key: 'dz-arl-guide',
              shortTitle: t('accounts.copyArl'),
              title: t('accounts.copyTheArlCookie'),
              subtitle: t('accounts.signInAtDeezer'),
              body: (
                <div className="space-y-3">
                  <div className="flex items-center gap-2 flex-wrap text-xs text-slate-500 dark:text-zinc-400">
                    <a
                      href="https://www.deezer.com"
                      target="_blank"
                      rel="noreferrer"
                      className="text-[#b9481d] dark:text-[#ee8358] hover:underline font-medium"
                    >
                      {t('accounts.openDeezerCom')}
                    </a>
                    <span>{t('accounts.cookieName')}</span>
                    <CopyChip value="arl" />
                  </div>
                  <DeezerArlCookieMockup />
                </div>
              ),
            } satisfies WizardStep,
            {
              key: 'dz-arl-finish',
              shortTitle: t('accounts.pasteVerify'),
              title: t('accounts.pasteDeezerArlCookie'),
              subtitle: t('accounts.pasteThe192Char'),
              body: (
                <div className="space-y-3">
                  <FormField
                    label={t('accounts.accountLabelOptional')}
                    htmlFor="dz-name-arl"
                    help={t('accounts.leaveBlankToDefault2')}
                  >
                    <Input
                      id="dz-name-arl"
                      value={dzName}
                      onChange={(e) => setDzName(e.target.value)}
                      placeholder={t('accounts.myDeezer')}
                    />
                  </FormField>
                  <FormField
                    label="Deezer arl Cookie"
                    htmlFor="dz-arl-input"
                    help={t('accounts.storedLocallyWithAes')}
                  >
                    <Textarea
                      id="dz-arl-input"
                      mono
                      rows={3}
                      value={dzArl}
                      onChange={(e) => setDzArl(e.target.value)}
                      placeholder={t('accounts.pasteArlValue192')}
                      required
                    />
                  </FormField>
                </div>
              ),
            } satisfies WizardStep,
          ]
        : [
            {
              key: 'dz-token-guide',
              shortTitle: t('accounts.legacyToken'),
              title: t('accounts.useAnExistingDeezer'),
              subtitle: t('accounts.noteDeezerHasPaused'),
              body: (
                <div className="space-y-3">
                  <DeezerTokenGuideMockup />
                </div>
              ),
            } satisfies WizardStep,
            {
              key: 'dz-token-finish',
              shortTitle: t('accounts.pasteVerify'),
              title: t('accounts.pasteDeezerAccessToken'),
              subtitle: t('accounts.verifiesYourProfileVia'),
              body: (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <FormField
                    label="Deezer Access Token"
                    htmlFor="dz-access-token"
                    help={t('accounts.requiresManageLibraryAnd')}
                  >
                    <Input
                      id="dz-access-token"
                      type="password"
                      mono
                      value={dzAccessToken}
                      onChange={(e) => setDzAccessToken(e.target.value)}
                      placeholder={t('accounts.pasteDeezerAccessToken2')}
                      required
                    />
                  </FormField>
                  <FormField
                    label={t('accounts.accountLabelOptional')}
                    htmlFor="dz-name"
                    help={t('accounts.leaveBlankToUse2')}
                  >
                    <Input
                      id="dz-name"
                      value={dzName}
                      onChange={(e) => setDzName(e.target.value)}
                      placeholder={t('accounts.myDeezer')}
                    />
                  </FormField>
                </div>
              ),
            } satisfies WizardStep,
          ]),
  ];

  const buildQobuzSteps = (): WizardStep[] => [
    {
      key: 'qb-mode',
      shortTitle: t('accounts.selectMode'),
      title: t('accounts.chooseQobuzAuthenticationMethod'),
      subtitle: t('accounts.supportsQobuzApiV0'),
      body: (
        <div className="space-y-3">
          <ModeCard
            title={t('accounts.userAuthTokenMode')}
            tag={t('common.recommended')}
            selected={qbMode === 'token'}
            onClick={() => setQbMode('token')}
            bullets={[
              {
                label: t('accounts.bestFor'),
                text: t('accounts.grabXAppId'),
              },
              {
                label: t('accounts.pros'),
                text: t('accounts.noPasswordRequiredInstant'),
              },
              {
                label: t('accounts.expiry'),
                text: t('accounts.tiedToYourWeb'),
              },
            ]}
          />
          <ModeCard
            title={t('accounts.emailPasswordLogin')}
            tag={t('accounts.quickLogin')}
            selected={qbMode === 'login'}
            onClick={() => setQbMode('login')}
            bullets={[
              {
                label: t('accounts.bestFor'),
                text: t('accounts.onlyGrabXApp'),
              },
              {
                label: t('accounts.security'),
                text: t('accounts.passwordIsUsedOnce'),
              },
              {
                label: t('accounts.pros'),
                text: t('accounts.skipCopyingLongAuth'),
              },
            ]}
          />
        </div>
      ),
    },
    {
      key: 'qb-guide',
      shortTitle: t('accounts.grabHeaders'),
      title:
        qbMode === 'token'
          ? t('accounts.copyXAppId')
          : t('accounts.copyXAppId2'),
      subtitle: t('accounts.signInAtQobuz'),
      body: (
        <div className="space-y-3">
          <div className="flex items-center gap-2 flex-wrap text-xs text-slate-500 dark:text-zinc-400">
            <a
              href="https://play.qobuz.com"
              target="_blank"
              rel="noreferrer"
              className="text-[#b9481d] dark:text-[#ee8358] hover:underline font-medium"
            >
              {t('accounts.openPlayQobuzCom')}
            </a>
            <span>{t('accounts.filter')}</span>
            <CopyChip value="api.json/0.2" />
          </div>
          <DevToolsMockup
            siteUrl="https://play.qobuz.com/user/library/playlists"
            filterKeyword="api.json/0.2"
            requestName="playlist/getUserPlaylists"
            headers={
              qbMode === 'token'
                ? [
                    {
                      name: 'X-App-Id',
                      preview: t('accounts.n798273057NumericAppId'),
                    },
                    {
                      name: 'X-User-Auth-Token',
                      preview: t('accounts.abcdef123456ActiveUserSession'),
                    },
                  ]
                : [
                    {
                      name: 'X-App-Id',
                      preview: t('accounts.n798273057NumericAppId'),
                    },
                  ]
            }
          />
        </div>
      ),
    },
    {
      key: 'qb-finish',
      shortTitle: t('accounts.enterVerify'),
      title:
        qbMode === 'token'
          ? t('accounts.enterAppIdAnd')
          : t('accounts.enterAppIdAnd2'),
      subtitle:
        qbMode === 'token'
          ? t('accounts.verifiesYourSessionVia')
          : t('accounts.yourPasswordIsOnly'),
      body: (
        <div className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <FormField
              label="Qobuz App ID"
              htmlFor="qb-app-id"
              help={t('accounts.numericIdCopiedFrom')}
            >
              <Input
                id="qb-app-id"
                mono
                value={qbAppId}
                onChange={(e) => setQbAppId(e.target.value)}
                placeholder={t('accounts.eG798273057')}
                required
              />
            </FormField>
            <FormField
              label={t('accounts.accountLabelOptional')}
              htmlFor="qb-name"
              help={t('accounts.leaveBlankToUse3')}
            >
              <Input
                id="qb-name"
                value={qbName}
                onChange={(e) => setQbName(e.target.value)}
                placeholder={t('accounts.myQobuz')}
              />
            </FormField>
          </div>

          {qbMode === 'token' ? (
            <FormField
              label="User Auth Token"
              htmlFor="qb-user-token"
              help={t('accounts.copiedFromTheX')}
            >
              <Input
                id="qb-user-token"
                type="password"
                mono
                value={qbUserAuthToken}
                onChange={(e) => setQbUserAuthToken(e.target.value)}
                placeholder={t('accounts.pasteXUserAuth')}
                required
              />
            </FormField>
          ) : (
            <div className="space-y-3">
              <AlertBanner
                tone="warning"
                title={t('accounts.passwordIsUsedOnce2')}
                description={t('accounts.tunesyncOnlyUsesYour')}
              />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <FormField label={t('accounts.qobuzEmail')} htmlFor="qb-email">
                  <Input
                    id="qb-email"
                    type="email"
                    value={qbEmail}
                    onChange={(e) => setQbEmail(e.target.value)}
                    placeholder="name@example.com"
                    required
                  />
                </FormField>
                <FormField label={t('accounts.qobuzPassword')} htmlFor="qb-password">
                  <Input
                    id="qb-password"
                    type="password"
                    value={qbPassword}
                    onChange={(e) => setQbPassword(e.target.value)}
                    placeholder={t('accounts.enterPasswordOneTime')}
                    required
                  />
                </FormField>
              </div>
            </div>
          )}
        </div>
      ),
    },
  ];

  // Modal steps for existing Spotify account Web Search Pathfinder cURL
  const buildModalSteps = (): WizardStep[] => [
    {
      key: 'modal-guide',
      shortTitle: t('accounts.copyCurl'),
      title: t('accounts.copyAnyQueryRequest2'),
      subtitle: t('accounts.signInOnSpotify'),
      body: (
        <div className="space-y-3">
          <div className="flex items-center gap-2 flex-wrap text-xs text-slate-500 dark:text-zinc-400">
            <a
              href="https://open.spotify.com/search"
              target="_blank"
              rel="noreferrer"
              className="text-[#b9481d] dark:text-[#ee8358] hover:underline font-medium"
            >
              {t('accounts.openOpenSpotifyCom')}
            </a>
            <span>{t('accounts.filter')}</span>
            <CopyChip value="pathfinder" />
          </div>
          <SpotifyCurlMockup />
        </div>
      ),
    },
    {
      key: 'modal-paste',
      shortTitle: t('accounts.pasteVerify2'),
      title: t('accounts.pasteFullCopyAs2'),
      subtitle: t('accounts.automaticallyExtractsAuthorizationClient2'),
      body: (
        <FormField label={t('accounts.spotifyPathfinderSearchCurl')} htmlFor="modal-sp-web-token">
          <Textarea
            id="modal-sp-web-token"
            mono
            rows={4}
            value={modalWebToken}
            onChange={(e) => setModalWebToken(e.target.value)}
            placeholder="curl 'https://api-partner.spotify.com/pathfinder/v2/query' -H 'authorization: Bearer ...' -H 'client-token: ...' --data-raw '{...}'"
          />
        </FormField>
      ),
    },
  ];

  const activePlatformMeta =
    ALL_PLATFORM_CATALOG.find((item) => item.id === activePlatform) ?? ONLINE_PLATFORM_CATALOG[0]!;
  const platformAccounts = orderedAccounts.filter((a) => a.platform === activePlatform);
  const activeAccountsTotal = orderedAccounts.filter((a) => a.healthStatus === 'ACTIVE').length;
  const anyAccountNeedsAttention = orderedAccounts.some((a) => a.healthStatus !== 'ACTIVE');
  const firstUnconnectedPlatform =
    ALL_PLATFORM_CATALOG.find((item) => !orderedAccounts.some((a) => a.platform === item.id))?.id ??
    'spotify';

  const busGroups: Array<{
    id: string;
    label: string;
    items: typeof ONLINE_PLATFORM_CATALOG;
  }> = [
    { id: 'streaming', label: t('accounts.busGroupStreaming'), items: ONLINE_PLATFORM_CATALOG },
    { id: 'video', label: t('accounts.busGroupVideo'), items: VIDEO_PLATFORM_CATALOG },
    { id: 'local', label: t('accounts.busGroupLocal'), items: LOCAL_PLATFORM_CATALOG },
  ];

  const focusWizard = () => {
    setWizardOpen(true);
    window.requestAnimationFrame(() => {
      wizardSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
  };

  const renderAccountRow = (acc: PlatformAccountDto, idx: number, allowDrag: boolean) => {
    const platformLabel = getPlatformLabel(acc.platform, isEn);
    const isHealthy = acc.healthStatus === 'ACTIVE';
    const isDragging = allowDrag && draggingAccountId === acc.id;
    const isDragOver = allowDrag && dragOverAccountId === acc.id && draggingAccountId !== acc.id;
    const localizedHealth = acc.healthMessage ? localizeHealthMessage(acc.healthMessage, isEn) : '';

    return (
      <div
        key={acc.id}
        draggable={allowDrag && orderedAccounts.length > 1 && !reorderingAccounts}
        onDragStart={
          allowDrag
            ? (e) => {
                setDraggingAccountId(acc.id);
                e.dataTransfer.effectAllowed = 'move';
                e.dataTransfer.setData('text/plain', acc.id);
              }
            : undefined
        }
        onDragOver={
          allowDrag
            ? (e) => {
                if (!draggingAccountId || draggingAccountId === acc.id) return;
                e.preventDefault();
                e.dataTransfer.dropEffect = 'move';
                if (dragOverAccountId !== acc.id) setDragOverAccountId(acc.id);
              }
            : undefined
        }
        onDragLeave={
          allowDrag
            ? () => {
                if (dragOverAccountId === acc.id) setDragOverAccountId(null);
              }
            : undefined
        }
        onDrop={
          allowDrag
            ? (e) => {
                e.preventDefault();
                const srcId = draggingAccountId || e.dataTransfer.getData('text/plain');
                setDraggingAccountId(null);
                setDragOverAccountId(null);
                if (!srcId || srcId === acc.id) return;
                const fromIdx = orderedAccounts.findIndex((a) => a.id === srcId);
                const toIdx = orderedAccounts.findIndex((a) => a.id === acc.id);
                moveAccountByIndex(fromIdx, toIdx);
              }
            : undefined
        }
        onDragEnd={
          allowDrag
            ? () => {
                setDraggingAccountId(null);
                setDragOverAccountId(null);
              }
            : undefined
        }
        className={cn(
          'rounded-xl border border-stone-200/85 dark:border-zinc-800 bg-white dark:bg-zinc-900/90 px-4 py-3.5 space-y-2.5 transition-all',
          isDragging && 'opacity-50 bg-neutral-50 dark:bg-zinc-900',
          isDragOver &&
            'ring-2 ring-inset ring-stone-900/25 dark:ring-zinc-200/35 bg-neutral-50/90 dark:bg-zinc-800/35',
        )}
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start sm:items-center gap-3 min-w-0 flex-1">
            {allowDrag && orderedAccounts.length > 1 && (
              <span
                className="mt-1 sm:mt-0 text-stone-300 hover:text-stone-500 dark:text-zinc-600 dark:hover:text-zinc-400 cursor-grab active:cursor-grabbing shrink-0"
                title={t('accounts.dragToReorder')}
              >
                <GripVertical className="size-4" />
              </span>
            )}
            <div className="size-10 rounded-xl bg-neutral-50 dark:bg-zinc-950 border border-stone-200/80 dark:border-zinc-800 grid place-items-center shrink-0">
              <PlatformLogo platform={acc.platform} className="size-5" />
            </div>
            <div className="min-w-0 flex-1 space-y-0.5">
              <div className="flex items-center gap-2 flex-wrap min-w-0">
                <span className="text-[13.5px] font-semibold text-stone-900 dark:text-zinc-100 truncate">
                  {acc.displayName}
                </span>
                {allowDrag && (
                  <span className="text-[11px] text-stone-400 dark:text-zinc-500 shrink-0">
                    {platformLabel}
                  </span>
                )}
                {acc.storefront && (
                  <span className="px-1.5 py-0.5 rounded-md text-[10px] font-mono font-medium leading-none bg-neutral-100 dark:bg-zinc-800 text-stone-600 dark:text-zinc-300 border border-stone-200/80 dark:border-zinc-700 shrink-0">
                    {acc.storefront.toUpperCase()}
                  </span>
                )}
                {acc.platform === 'bilibili' && acc.hasRefreshToken && (
                  <Pill tone="neutral" mono>
                    {t('accounts.biliAutoRenewBadge')}
                  </Pill>
                )}
              </div>

              <div className="flex items-center gap-1.5 text-xs min-w-0">
                <span
                  className={cn(
                    'size-1.5 rounded-full shrink-0',
                    isHealthy
                      ? 'bg-[#6ea698] dark:bg-[#7fb8aa]'
                      : 'bg-amber-500 dark:bg-amber-400',
                  )}
                  aria-hidden="true"
                />
                <span
                  className={cn(
                    'truncate',
                    isHealthy
                      ? 'text-stone-500 dark:text-zinc-400'
                      : 'text-amber-700 dark:text-amber-300 font-medium',
                  )}
                  title={localizedHealth || undefined}
                >
                  {localizedHealth ||
                    (isHealthy ? t('accounts.busStatusHealthy') : t('accounts.busStatusAttention'))}
                </span>
              </div>

              {acc.serverUrl && (
                <p
                  className="text-[11px] font-mono text-stone-400 dark:text-zinc-500 truncate"
                  title={acc.serverUrl}
                >
                  {acc.serverUrl}
                </p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap sm:justify-end shrink-0">
            {allowDrag && orderedAccounts.length > 1 && (
              <div className="inline-flex items-center mr-0.5">
                <Button
                  variant="ghost"
                  size="xs"
                  iconOnly
                  disabled={idx === 0 || reorderingAccounts}
                  onClick={() => moveAccountByIndex(idx, idx - 1)}
                  title={t('accounts.moveUp')}
                  aria-label={t('accounts.moveUp')}
                >
                  <ArrowUp className="size-3.5" />
                </Button>
                <Button
                  variant="ghost"
                  size="xs"
                  iconOnly
                  disabled={idx === orderedAccounts.length - 1 || reorderingAccounts}
                  onClick={() => moveAccountByIndex(idx, idx + 1)}
                  title={t('accounts.moveDown')}
                  aria-label={t('accounts.moveDown')}
                >
                  <ArrowDown className="size-3.5" />
                </Button>
              </div>
            )}

            <Button
              variant="secondary"
              size="xs"
              loading={checkingId === acc.id}
              onClick={() => handleCheck(acc.id)}
            >
              {checkingId !== acc.id && <RefreshCw className="size-3" />}
              {t('accounts.check')}
            </Button>

            <Button
              variant="secondary"
              size="xs"
              onClick={() => openEditModal(acc)}
              className={
                !isHealthy && acc.platform !== 'spotify'
                  ? 'border-amber-300/90 bg-amber-50/80 text-amber-800 hover:bg-amber-100/80 dark:border-amber-800/70 dark:bg-amber-950/50 dark:text-amber-300'
                  : undefined
              }
            >
              {acc.platform === 'spotify' ? (
                <Pencil className="size-3" />
              ) : (
                <KeyRound className="size-3" />
              )}
              {acc.platform === 'spotify' ? t('accounts.editLabel') : t('accounts.credentials')}
            </Button>

            {isLocalMediaPlatform(acc.platform) && (
              <Button
                variant="secondary"
                size="xs"
                loading={retryingAccountId === acc.id}
                onClick={() => handleRetryAccountNotFound(acc)}
                title={t('accounts.triggerALocalLibrary')}
              >
                {retryingAccountId !== acc.id && <RotateCcw className="size-3" />}
                {retryingAccountId === acc.id
                  ? t('accounts.scanningRetrying')
                  : t('accounts.scanRetryMissing')}
              </Button>
            )}

            {acc.platform === 'spotify' && (
              <Button
                variant="secondary"
                size="xs"
                onClick={() => handleReauthSpotify(acc)}
                className={
                  !isHealthy
                    ? 'border-amber-300/90 bg-amber-50/80 text-amber-800 hover:bg-amber-100/80 dark:border-amber-800/70 dark:bg-amber-950/50 dark:text-amber-300'
                    : undefined
                }
              >
                <KeyRound className="size-3" />
                {t('accounts.reAuthOauth')}
              </Button>
            )}

            {acc.platform === 'tidal' && acc.authMode === 'oauth' && (
              <Button
                variant="secondary"
                size="xs"
                onClick={() => handleReauthTidal(acc)}
                className={
                  !isHealthy
                    ? 'border-amber-300/90 bg-amber-50/80 text-amber-800 hover:bg-amber-100/80 dark:border-amber-800/70 dark:bg-amber-950/50 dark:text-amber-300'
                    : undefined
                }
              >
                <KeyRound className="size-3" />
                {t('accounts.reAuthOauth')}
              </Button>
            )}

            {(acc.platform === 'youtube' || acc.platform === 'youtube_music') &&
              acc.authMode === 'oauth' && (
                <Button
                  variant="secondary"
                  size="xs"
                  onClick={() => handleReauthYouTube(acc)}
                  className={
                    !isHealthy
                      ? 'border-amber-300/90 bg-amber-50/80 text-amber-800 hover:bg-amber-100/80 dark:border-amber-800/70 dark:bg-amber-950/50 dark:text-amber-300'
                      : undefined
                  }
                >
                  <KeyRound className="size-3" />
                  {t('accounts.reAuthGoogle')}
                </Button>
              )}

            <Button
              variant="ghost"
              size="xs"
              loading={deletingId === acc.id}
              onClick={() => handleDelete(acc.id, acc.displayName)}
              className="text-stone-400 dark:text-zinc-500 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50/80 dark:hover:bg-rose-950/40"
            >
              {deletingId !== acc.id && <Trash2 className="size-3" />}
              {t('common.delete')}
            </Button>
          </div>
        </div>

        {/* Spotify Search Strategy Compact Bar */}
        {acc.platform === 'spotify' && (
          <div className="rounded-lg bg-neutral-50/90 dark:bg-zinc-950 border border-stone-200/75 dark:border-zinc-800 px-3 py-2 flex items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-stone-500 dark:text-zinc-400 shrink-0">
                {t('accounts.searchMode')}
              </span>
              <span className="font-medium text-stone-900 dark:text-zinc-100 truncate">
                {acc.hasWebSearchToken
                  ? t('accounts.webAccelerationActive')
                  : t('accounts.quotaSaverPreMatch')}
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                setWebTokenModalAcc(acc);
                setModalWebToken('');
                setModalStep(0);
              }}
              className="text-xs font-medium text-[#b9481d] dark:text-[#ee8358] hover:underline shrink-0 cursor-pointer"
            >
              {acc.hasWebSearchToken ? t('accounts.updateToken') : t('accounts.enableBoost')}
            </button>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-5">
      <div className="rounded-2xl border border-stone-200/85 dark:border-zinc-800 bg-white dark:bg-zinc-900/95 shadow-[0_1px_3px_rgba(24,24,27,0.03)] overflow-hidden flex flex-col lg:flex-row min-h-[680px]">
        {/* Left: Master Platform Bus */}
        <aside className="w-full lg:w-[262px] xl:w-[276px] shrink-0 bg-[#FAFAFA]/85 dark:bg-zinc-950/60 border-b lg:border-b-0 lg:border-r border-stone-200/80 dark:border-zinc-800 flex flex-col">
          {/* Bus Header */}
          <div className="px-4 pt-4 pb-3 border-b border-stone-200/70 dark:border-zinc-800/80 flex items-center justify-between gap-2">
            <span className="text-[13px] font-semibold tracking-tight text-stone-900 dark:text-zinc-100">
              {t('accounts.busTitle')}
            </span>
            <span className="text-[11px] font-mono tabular-nums text-stone-400 dark:text-zinc-500">
              {activeAccountsTotal}/{orderedAccounts.length}
            </span>
          </div>

          {/* Mobile Horizontal Platform Strip (< lg) */}
          <div className="flex lg:hidden items-center gap-1.5 overflow-x-auto px-3 py-2.5 border-b border-stone-100 dark:border-zinc-800/80">
            <button
              type="button"
              onClick={() => setBusSelection('all')}
              className={cn(
                'inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer',
                busSelection === 'all'
                  ? 'bg-neutral-200/80 dark:bg-zinc-800 text-stone-900 dark:text-zinc-100 font-semibold'
                  : 'text-stone-600 dark:text-zinc-400 hover:bg-neutral-100 dark:hover:bg-zinc-800/50',
              )}
            >
              <Layers className="size-3.5 shrink-0" />
              <span>{t('accounts.busAllConnected')}</span>
              <span className="text-[10.5px] font-mono tabular-nums px-1.5 py-0.5 rounded-md bg-white/80 dark:bg-zinc-900 text-stone-600 dark:text-zinc-300">
                {orderedAccounts.length}
              </span>
            </button>
            {ALL_PLATFORM_CATALOG.map((item) => {
              const selected = busSelection === item.id;
              const count = orderedAccounts.filter((a) => a.platform === item.id).length;
              const hasIssue = orderedAccounts.some(
                (a) => a.platform === item.id && a.healthStatus !== 'ACTIVE',
              );
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => switchPlatform(item.id)}
                  className={cn(
                    'inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer',
                    selected
                      ? 'bg-neutral-200/80 dark:bg-zinc-800 text-stone-900 dark:text-zinc-100 font-semibold'
                      : 'text-stone-600 dark:text-zinc-400 hover:bg-neutral-100 dark:hover:bg-zinc-800/50',
                  )}
                >
                  <PlatformLogo platform={item.id} className="size-3.5 shrink-0" />
                  <span>{t(item.labelKey)}</span>
                  {hasIssue && <span className="size-1.5 rounded-full bg-amber-500 shrink-0" />}
                  {count > 0 && (
                    <span className="text-[10.5px] font-mono tabular-nums text-stone-500 dark:text-zinc-400">
                      {count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* Desktop Vertical Grouped Bus (lg+) */}
          <div className="hidden lg:flex lg:flex-col flex-1 min-h-0 overflow-y-auto p-2.5 space-y-4">
            {/* Pinned All Connected Row */}
            <button
              type="button"
              onClick={() => setBusSelection('all')}
              className={cn(
                'w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl text-[13px] transition-colors cursor-pointer',
                busSelection === 'all'
                  ? 'bg-neutral-200/75 dark:bg-zinc-800 text-stone-900 dark:text-zinc-100 font-semibold'
                  : 'text-stone-600 dark:text-zinc-400 hover:bg-neutral-100/90 dark:hover:bg-zinc-800/50 hover:text-stone-900 dark:hover:text-zinc-100 font-medium',
              )}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <span className="size-6 rounded-lg bg-white dark:bg-zinc-900 border border-stone-200/80 dark:border-zinc-700/80 grid place-items-center shrink-0">
                  <Layers className="size-3.5 text-stone-600 dark:text-zinc-300" />
                </span>
                <span className="truncate">{t('accounts.busAllConnected')}</span>
              </span>
              <span className="inline-flex items-center gap-1.5 shrink-0">
                {anyAccountNeedsAttention && (
                  <span className="size-1.5 rounded-full bg-amber-500" aria-hidden="true" />
                )}
                <span
                  className={cn(
                    'min-w-[20px] h-5 px-1.5 rounded-md text-[11px] font-mono tabular-nums inline-flex items-center justify-center',
                    busSelection === 'all'
                      ? 'bg-white dark:bg-zinc-900 text-stone-800 dark:text-zinc-200'
                      : 'bg-neutral-200/60 dark:bg-zinc-800/80 text-stone-500 dark:text-zinc-400',
                  )}
                >
                  {orderedAccounts.length}
                </span>
              </span>
            </button>

            {busGroups.map((group) => (
              <div key={group.id} className="space-y-1">
                <div className="px-2.5 pb-0.5 text-[11px] font-medium tracking-wide text-stone-400 dark:text-zinc-500">
                  {group.label}
                </div>
                <div className="space-y-0.5">
                  {group.items.map((item) => {
                    const selected = busSelection === item.id;
                    const connectedForPlatform = orderedAccounts.filter(
                      (a) => a.platform === item.id,
                    );
                    const count = connectedForPlatform.length;
                    const hasIssue = connectedForPlatform.some((a) => a.healthStatus !== 'ACTIVE');

                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => switchPlatform(item.id)}
                        className={cn(
                          'w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl text-[13px] transition-colors cursor-pointer',
                          selected
                            ? 'bg-neutral-200/75 dark:bg-zinc-800 text-stone-900 dark:text-zinc-100 font-semibold'
                            : 'text-stone-600 dark:text-zinc-400 hover:bg-neutral-100/90 dark:hover:bg-zinc-800/50 hover:text-stone-900 dark:hover:text-zinc-100 font-medium',
                        )}
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <span className="size-6 rounded-lg bg-white dark:bg-zinc-900 border border-stone-200/80 dark:border-zinc-700/80 grid place-items-center shrink-0">
                            <PlatformLogo platform={item.id} className="size-3.5" />
                          </span>
                          <span className="truncate">{t(item.labelKey)}</span>
                        </span>

                        <span className="inline-flex items-center gap-1.5 shrink-0">
                          {hasIssue && (
                            <span
                              className="size-1.5 rounded-full bg-amber-500"
                              aria-hidden="true"
                            />
                          )}
                          {count > 0 && (
                            <span
                              className={cn(
                                'min-w-[20px] h-5 px-1.5 rounded-md text-[11px] font-mono tabular-nums inline-flex items-center justify-center',
                                selected
                                  ? 'bg-white dark:bg-zinc-900 text-stone-800 dark:text-zinc-200'
                                  : 'bg-neutral-200/55 dark:bg-zinc-800/80 text-stone-500 dark:text-zinc-400',
                              )}
                            >
                              {count}
                            </span>
                          )}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </aside>

        {/* Right: Detail & Connect Deck */}
        <section className="flex-1 min-w-0 p-5 sm:p-6 space-y-6">
          {busSelection === 'all' ? (
            <>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-5 border-b border-stone-200/75 dark:border-zinc-800">
                <div className="min-w-0 space-y-1">
                  <h2 className="text-lg font-semibold tracking-tight text-stone-900 dark:text-zinc-100">
                    {t('accounts.busAllConnected')}
                  </h2>
                  <p className="text-xs text-stone-500 dark:text-zinc-400">
                    {t('accounts.busAllDesc', { count: orderedAccounts.length })}
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0 flex-wrap">
                  {orderedAccounts.length > 0 && (
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      loading={checkingAll}
                      onClick={() => void handleCheckAll()}
                    >
                      {!checkingAll && <RefreshCw className="size-3.5" />}
                      {checkingAll ? t('accounts.busCheckingAll') : t('accounts.busCheckAll')}
                    </Button>
                  )}
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    onClick={() => switchPlatform(firstUnconnectedPlatform)}
                  >
                    <Plus className="size-3.5" />
                    {t('accounts.busAddNewPlatform')}
                  </Button>
                </div>
              </div>

              {orderedAccounts.length === 0 ? (
                <EmptyState
                  illustration={<AccountsLinkEmblem className="size-12" />}
                  title={t('accounts.noConnectedAccounts')}
                  description={t('accounts.followTheSetupWizard')}
                  action={
                    <Button
                      type="button"
                      variant="primary"
                      size="sm"
                      onClick={() => switchPlatform('spotify')}
                    >
                      <Plus className="size-3.5" />
                      {t('accounts.busAddNewPlatform')}
                    </Button>
                  }
                />
              ) : (
                <div className="space-y-3">
                  {orderedAccounts.map((acc, idx) => renderAccountRow(acc, idx, true))}
                </div>
              )}
            </>
          ) : (
            <>
              {/* Platform Workspace Header */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-stone-200/75 dark:border-zinc-800">
                <div className="flex items-center gap-3.5 min-w-0">
                  <span className="size-11 rounded-xl bg-neutral-50 dark:bg-zinc-950 border border-stone-200/85 dark:border-zinc-800 grid place-items-center shrink-0 shadow-2xs">
                    <PlatformLogo platform={activePlatform} className="size-6" />
                  </span>
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h2 className="text-lg font-semibold tracking-tight text-stone-900 dark:text-zinc-100 truncate">
                        {t(activePlatformMeta.labelKey)}
                      </h2>
                      {isLocalMediaPlatform(activePlatform) && (
                        <Pill tone="neutral">{t('accounts.nasLosslessSelfHosted')}</Pill>
                      )}
                    </div>
                    <p className="text-xs text-stone-500 dark:text-zinc-400">
                      {t(activePlatformMeta.authSummaryKey)}
                    </p>
                  </div>
                </div>

                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={focusWizard}
                  className="shrink-0 self-start sm:self-center"
                >
                  <Plus className="size-3.5" />
                  {t('accounts.busAddAccountForPlatform')}
                </Button>
              </div>

              {/* Section 1: Connected Accounts for Selected Platform */}
              {platformAccounts.length > 0 && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-xs font-semibold tracking-wide text-stone-700 dark:text-zinc-300">
                      {t('accounts.busPlatformConnectedSection', {
                        count: platformAccounts.length,
                      })}
                    </h3>
                  </div>
                  <div className="space-y-2.5">
                    {platformAccounts.map((acc, idx) => renderAccountRow(acc, idx, false))}
                  </div>
                </div>
              )}

              {/* Section 2: Embedded Platform Setup Wizard */}
              {(wizardOpen || platformAccounts.length === 0) && (
                <div
                  ref={wizardSectionRef}
                  className={cn(
                    'space-y-4',
                    platformAccounts.length > 0 &&
                      'pt-5 border-t border-stone-200/75 dark:border-zinc-800',
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-[13px] font-semibold text-stone-900 dark:text-zinc-100">
                      {t('accounts.busWizardHeading', {
                        platform: t(activePlatformMeta.labelKey),
                      })}
                    </h3>
                    {platformAccounts.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setWizardOpen(false)}
                        className="inline-flex items-center gap-1 text-xs text-stone-500 hover:text-stone-900 dark:text-zinc-400 dark:hover:text-zinc-100 transition-colors cursor-pointer"
                      >
                        <ChevronUp className="size-3.5" />
                        {t('accounts.busCollapseWizard')}
                      </button>
                    )}
                  </div>

                  <div>
            {activePlatform === 'spotify' && (
              <StepWizard
                steps={buildSpotifySteps()}
                currentStep={stepIndex}
                onStepChange={setStepIndex}
                finalAction={
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    loading={submitting}
                    disabled={!spClientId.trim() || Boolean(spRedirectIssue)}
                    onClick={handleAddSpotify}
                  >
                    {!submitting && <ExternalLink className="size-3.5" />}
                    {submitting
                      ? t('accounts.creatingAuthUrl')
                      : t('accounts.saveAuthorizeSpotify')}
                  </Button>
                }
              />
            )}

            {activePlatform === 'qqmusic' && (
              <StepWizard
                steps={buildQqSteps()}
                currentStep={stepIndex}
                onStepChange={setStepIndex}
                finalAction={
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    loading={submitting}
                    disabled={qqMode === 'cookie' && !qqCookie.trim()}
                    onClick={handleAddQQ}
                  >
                    {submitting
                      ? t('accounts.verifying')
                      : t('accounts.saveVerifyQqMusic')}
                  </Button>
                }
              />
            )}

            {activePlatform === 'netease' && (
              <StepWizard
                steps={buildNeteaseSteps()}
                currentStep={stepIndex}
                onStepChange={setStepIndex}
                finalAction={
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    loading={submitting}
                    disabled={neMode === 'cookie' && !neCookie.trim()}
                    onClick={handleAddNetEase}
                  >
                    {submitting
                      ? t('accounts.verifying')
                      : t('accounts.saveVerifyNeteaseMusic')}
                  </Button>
                }
              />
            )}

            {activePlatform === 'apple_music' && (
              <StepWizard
                steps={buildAppleSteps()}
                currentStep={stepIndex}
                onStepChange={setStepIndex}
                finalAction={
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    loading={submitting}
                    disabled={!amDevToken.trim() || !amUserToken.trim()}
                    onClick={handleAddAM}
                  >
                    {submitting
                      ? t('accounts.verifying')
                      : t('accounts.importVerifyAppleMusic')}
                  </Button>
                }
              />
            )}

            {activePlatform === 'youtube_music' && (
              <StepWizard
                steps={buildYoutubeMusicSteps()}
                currentStep={stepIndex}
                onStepChange={setStepIndex}
                finalAction={
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    loading={submitting}
                    disabled={
                      (ytmMode === 'cookie' && !ytmCookieOrCurl.trim()) ||
                      (ytmMode === 'oauth' && !ytmClientId.trim())
                    }
                    onClick={handleAddYouTubeMusic}
                  >
                    {ytmMode === 'oauth' && !submitting && <ExternalLink className="size-3.5" />}
                    {submitting
                      ? ytmMode === 'oauth'
                        ? t('accounts.creatingAuthUrl')
                        : t('accounts.verifying')
                      : ytmMode === 'oauth'
                        ? t('accounts.saveAuthorizeGoogle')
                        : t('accounts.saveVerifyYoutubeMusic')}
                  </Button>
                }
              />
            )}

            {activePlatform === 'tidal' && (
              <StepWizard
                steps={buildTidalSteps()}
                currentStep={stepIndex}
                onStepChange={setStepIndex}
                finalAction={
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    loading={submitting}
                    disabled={
                      tdMode === 'token' ? !tdAccessToken.trim() : !tdClientId.trim()
                    }
                    onClick={handleAddTidal}
                  >
                    {tdMode === 'oauth' && !submitting && <ExternalLink className="size-3.5" />}
                    {submitting
                      ? tdMode === 'oauth'
                        ? t('accounts.creatingAuthUrl')
                        : t('accounts.verifying')
                      : tdMode === 'oauth'
                        ? t('accounts.saveAuthorizeTidal')
                        : t('accounts.saveVerifyTidal')}
                  </Button>
                }
              />
            )}

            {activePlatform === 'deezer' && (
              <StepWizard
                steps={buildDeezerSteps()}
                currentStep={stepIndex}
                onStepChange={setStepIndex}
                finalAction={
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    loading={submitting}
                    disabled={
                      (dzMode === 'arl' && !dzArl.trim()) ||
                      (dzMode === 'token' && !dzAccessToken.trim())
                    }
                    onClick={handleAddDeezer}
                  >
                    {submitting
                      ? t('accounts.verifying')
                      : t('accounts.saveVerifyDeezer')}
                  </Button>
                }
              />
            )}

            {activePlatform === 'qobuz' && (
              <StepWizard
                steps={buildQobuzSteps()}
                currentStep={stepIndex}
                onStepChange={setStepIndex}
                finalAction={
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    loading={submitting}
                    disabled={
                      !qbAppId.trim() ||
                      (qbMode === 'token'
                        ? !qbUserAuthToken.trim()
                        : !qbEmail.trim() || !qbPassword)
                    }
                    onClick={handleAddQobuz}
                  >
                    {submitting
                      ? t('accounts.verifying')
                      : t('accounts.saveVerifyQobuz')}
                  </Button>
                }
              />
            )}

            {activePlatform === 'bilibili' && (
              <StepWizard
                steps={buildBilibiliSteps()}
                currentStep={stepIndex}
                onStepChange={setStepIndex}
                finalAction={
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    loading={submitting}
                    disabled={biliMode === 'cookie' && !biliCookieOrCurl.trim()}
                    onClick={handleAddBilibili}
                  >
                    {submitting
                      ? t('accounts.verifying')
                      : t('accounts.saveVerifyBilibili')}
                  </Button>
                }
              />
            )}

            {activePlatform === 'youtube' && (
              <StepWizard
                steps={buildYoutubeSteps()}
                currentStep={stepIndex}
                onStepChange={setStepIndex}
                finalAction={
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    loading={submitting}
                    disabled={
                      (ytMode === 'cookie' && !ytCookieOrCurl.trim()) ||
                      (ytMode === 'oauth' && !ytClientId.trim())
                    }
                    onClick={handleAddYouTube}
                  >
                    {ytMode === 'oauth' && !submitting && <ExternalLink className="size-3.5" />}
                    {submitting
                      ? ytMode === 'oauth'
                        ? t('accounts.creatingAuthUrl')
                        : t('accounts.verifying')
                      : ytMode === 'oauth'
                        ? t('accounts.saveAuthorizeGoogle')
                        : t('accounts.saveVerifyYoutube')}
                  </Button>
                }
              />
            )}

            {activePlatform === 'navidrome' && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleAddNavidrome();
                }}
                className="space-y-4"
              >
                <AlertBanner
                  tone="info"
                  icon={<Server className="size-4" />}
                  title={t('accounts.compatibleWithNavidromeGonic')}
                  description={t('accounts.connectsDirectlyToYour')}
                />

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <FormField
                    label={t('accounts.serverUrl')}
                    htmlFor="nd-server-url"
                    help={t('accounts.includeProtocolAndPort')}
                  >
                    <Input
                      id="nd-server-url"
                      mono
                      value={ndServerUrl}
                      onChange={(e) => setNdServerUrl(e.target.value)}
                      placeholder="http://192.168.1.x:4533"
                      required
                    />
                  </FormField>

                  <FormField
                    label={t('accounts.accountLabelOptional')}
                    htmlFor="nd-name"
                    help={t('accounts.leaveBlankToGenerate')}
                  >
                    <Input
                      id="nd-name"
                      value={ndName}
                      onChange={(e) => setNdName(e.target.value)}
                      placeholder={t('accounts.myNavidrome')}
                    />
                  </FormField>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <FormField label={t('common.username')} htmlFor="nd-username">
                    <Input
                      id="nd-username"
                      value={ndUsername}
                      onChange={(e) => setNdUsername(e.target.value)}
                      placeholder="admin"
                      required
                    />
                  </FormField>

                  <FormField
                    label={t('accounts.password')}
                    htmlFor="nd-password"
                    help={t('accounts.usesSaltedMd5Token')}
                  >
                    <Input
                      id="nd-password"
                      type="password"
                      value={ndPassword}
                      onChange={(e) => setNdPassword(e.target.value)}
                      placeholder={t('accounts.enterPassword')}
                      required
                    />
                  </FormField>
                </div>

                <div className="rounded-xl border border-stone-200/85 dark:border-zinc-800 bg-neutral-50/80 dark:bg-zinc-950 px-3.5 py-2.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-stone-800 dark:text-zinc-200">
                      {t('accounts.useLegacyPlaintextAuth')}
                    </div>
                    <div className="text-[11px] text-stone-500 dark:text-zinc-400">
                      {t('accounts.modernNavidromeAndGonic')}
                    </div>
                  </div>
                  <Switch
                    checked={ndLegacyAuth}
                    onChange={setNdLegacyAuth}
                    ariaLabel={t('accounts.useLegacyPlaintextAuth2')}
                  />
                </div>

                <div className="flex justify-end pt-1">
                  <Button
                    type="submit"
                    variant="primary"
                    size="sm"
                    loading={submitting}
                    disabled={!ndServerUrl.trim() || !ndUsername.trim() || !ndPassword}
                  >
                    {submitting
                      ? t('accounts.testingConnection')
                      : t('accounts.saveVerifyNavidrome')}
                  </Button>
                </div>
              </form>
            )}

            {activePlatform === 'jellyfin' && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleAddJellyfin();
                }}
                className="space-y-4"
              >
                <AlertBanner
                  tone="info"
                  icon={<Server className="size-4" />}
                  title={t('accounts.compatibleWithJellyfinAnd')}
                  description={t('accounts.signInViaDashboard')}
                />

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <FormField
                    label={t('accounts.serverUrl')}
                    htmlFor="jf-server-url"
                    help={t('accounts.includeProtocolAndPort2')}
                  >
                    <Input
                      id="jf-server-url"
                      mono
                      value={jfServerUrl}
                      onChange={(e) => setJfServerUrl(e.target.value)}
                      placeholder="http://192.168.1.x:8096"
                      required
                    />
                  </FormField>

                  <FormField
                    label={t('accounts.accountLabelOptional')}
                    htmlFor="jf-name"
                    help={t('accounts.leaveBlankToUse4')}
                  >
                    <Input
                      id="jf-name"
                      value={jfName}
                      onChange={(e) => setJfName(e.target.value)}
                      placeholder={t('accounts.myJellyfin')}
                    />
                  </FormField>
                </div>

                <div className="flex items-center justify-between gap-3 flex-wrap">
                  <span className="text-xs font-medium text-stone-700 dark:text-zinc-300">
                    {t('accounts.authMethod')}
                  </span>
                  <SegmentedControl
                    value={jfAuthMode}
                    onChange={setJfAuthMode}
                    options={[
                      { value: 'api_key', label: t('accounts.apiKeyRecommended') },
                      { value: 'password', label: t('accounts.usernamePassword') },
                    ]}
                  />
                </div>

                {jfAuthMode === 'api_key' ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <FormField
                      label="API Key"
                      htmlFor="jf-apikey"
                      help={t('accounts.createAndCopyFrom')}
                    >
                      <Input
                        id="jf-apikey"
                        type="password"
                        mono
                        value={jfApiKey}
                        onChange={(e) => setJfApiKey(e.target.value)}
                        placeholder={t('accounts.paste32CharApi')}
                        required
                      />
                    </FormField>

                    <FormField
                      label={t('accounts.userIdOptional')}
                      htmlFor="jf-userid"
                      help={t('accounts.leaveBlankToAuto3')}
                    >
                      <Input
                        id="jf-userid"
                        mono
                        value={jfUserId}
                        onChange={(e) => setJfUserId(e.target.value)}
                        placeholder={t('accounts.autoDetectIfBlank')}
                      />
                    </FormField>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <FormField label={t('common.username')} htmlFor="jf-username">
                      <Input
                        id="jf-username"
                        value={jfUsername}
                        onChange={(e) => setJfUsername(e.target.value)}
                        placeholder={t('accounts.jellyfinUsername')}
                        required
                      />
                    </FormField>

                    <FormField label={t('accounts.password')} htmlFor="jf-password">
                      <Input
                        id="jf-password"
                        type="password"
                        value={jfPassword}
                        onChange={(e) => setJfPassword(e.target.value)}
                        placeholder={t('accounts.enterPassword')}
                        required
                      />
                    </FormField>
                  </div>
                )}

                <div className="flex justify-end pt-1">
                  <Button
                    type="submit"
                    variant="primary"
                    size="sm"
                    loading={submitting}
                    disabled={
                      !jfServerUrl.trim() ||
                      (jfAuthMode === 'api_key'
                        ? !jfApiKey.trim()
                        : !jfUsername.trim() || !jfPassword)
                    }
                  >
                    {submitting
                      ? t('accounts.testingConnection')
                      : t('accounts.saveVerifyJellyfin')}
                  </Button>
                </div>
              </form>
            )}

            {activePlatform === 'plex' && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleAddPlex();
                }}
                className="space-y-4"
              >
                <AlertBanner
                  tone="info"
                  icon={<Server className="size-4" />}
                  title={t('accounts.connectPlexMediaServer')}
                  description={t('accounts.connectsDirectlyToYour2')}
                />

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <FormField
                    label={t('accounts.serverUrl')}
                    htmlFor="px-server-url"
                    help={t('accounts.includeProtocolAndPort3')}
                  >
                    <Input
                      id="px-server-url"
                      mono
                      value={pxServerUrl}
                      onChange={(e) => setPxServerUrl(e.target.value)}
                      placeholder="http://192.168.1.x:32400"
                      required
                    />
                  </FormField>

                  <FormField
                    label={t('accounts.accountLabelOptional')}
                    htmlFor="px-name"
                    help={t('accounts.leaveBlankToUse5')}
                  >
                    <Input
                      id="px-name"
                      value={pxName}
                      onChange={(e) => setPxName(e.target.value)}
                      placeholder={t('accounts.myPlex')}
                    />
                  </FormField>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <FormField
                    label="X-Plex-Token"
                    htmlFor="px-token"
                    help={t('accounts.howToFindOpen')}
                  >
                    <Input
                      id="px-token"
                      type="password"
                      mono
                      value={pxToken}
                      onChange={(e) => setPxToken(e.target.value)}
                      placeholder={t('accounts.enterXPlexToken')}
                      required
                    />
                  </FormField>

                  <FormField
                    label={t('accounts.musicSectionIdOptional')}
                    htmlFor="px-section-id"
                    help={t('accounts.leaveBlankToAuto4')}
                  >
                    <Input
                      id="px-section-id"
                      mono
                      value={pxMusicSectionId}
                      onChange={(e) => setPxMusicSectionId(e.target.value)}
                      placeholder={t('accounts.autoDetectIfBlank')}
                    />
                  </FormField>
                </div>

                <div className="flex justify-end pt-1">
                  <Button
                    type="submit"
                    variant="primary"
                    size="sm"
                    loading={submitting}
                    disabled={!pxServerUrl.trim() || !pxToken.trim()}
                  >
                    {submitting
                      ? t('accounts.testingConnection')
                      : t('accounts.saveVerifyPlex')}
                  </Button>
                </div>
              </form>
            )}
                  </div>
                </div>
              )}
            </>
          )}
        </section>
      </div>

      {/* Modal: In-Place Credential & Metadata Update */}
      <Modal
        open={Boolean(editModalAcc)}
        onClose={() => setEditModalAcc(null)}
        title={t('accounts.updateCredentials', { editModalAccDisplayName: editModalAcc?.displayName ?? '' })}
        description={t('accounts.updatingCredentialsInPlace')}
        size="lg"
      >
        {editModalAcc && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleSaveAccountEdit();
            }}
            className="space-y-4"
          >
            <div className="rounded-lg bg-neutral-50 dark:bg-zinc-950 border border-stone-200/85 dark:border-zinc-800 px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs text-stone-600 dark:text-zinc-400">
              <span>
                {t('accounts.leaveCredentialFieldsBlank')}
              </span>
              <PlatformBadge platform={editModalAcc.platform} />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <FormField label={t('accounts.accountLabel')} htmlFor="edit-acc-name">
                <Input
                  id="edit-acc-name"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  required
                />
              </FormField>

              {(editModalAcc.platform === 'qqmusic' ||
                editModalAcc.platform === 'netease' ||
                editModalAcc.platform === 'youtube_music') && (
                <FormField label={t('accounts.connectionMode')} htmlFor="edit-acc-mode">
                  <Select
                    id="edit-acc-mode"
                    value={editMode}
                    onChange={(e) =>
                      setEditMode(e.target.value as 'public_only' | 'cookie' | 'oauth')
                    }
                  >
                    {editModalAcc.platform === 'youtube_music' && (
                      <option value="oauth">{t('accounts.ytEditOauthMode')}</option>
                    )}
                    <option value="cookie">
                      {t('accounts.cookieReadWriteMode')}
                    </option>
                    <option value="public_only">
                      {t('accounts.publicPlaylistsReadOnly')}
                    </option>
                  </Select>
                </FormField>
              )}

              {editModalAcc.platform === 'apple_music' && (
                <FormField label={t('accounts.storefrontRegion')} htmlFor="edit-am-storefront">
                  <Select
                    id="edit-am-storefront"
                    value={editRegion}
                    onChange={(e) => setEditRegion(e.target.value)}
                  >
                    {APPLE_STOREFRONT_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {t(opt.key)}
                      </option>
                    ))}
                  </Select>
                </FormField>
              )}

              {editModalAcc.platform === 'spotify' && (
                <FormField
                  label={t('accounts.spotifyClientIdOptional')}
                  htmlFor="edit-sp-client"
                  help={t('accounts.leaveBlankToKeep')}
                >
                  <Input
                    id="edit-sp-client"
                    mono
                    value={editClientId}
                    onChange={(e) => setEditClientId(e.target.value)}
                    placeholder={t('accounts.leaveBlankToKeep2')}
                  />
                </FormField>
              )}
            </div>

            {editModalAcc.platform === 'spotify' && (
              <div className="space-y-2">
                <FormField
                  label={t('accounts.oauthCallbackUrlLabel')}
                  htmlFor="edit-sp-redirect"
                  help={t('accounts.oauthCallbackUrlHelp')}
                  action={
                    editRedirectUri !== oauthDefaults.spotify ? (
                      <button
                        type="button"
                        onClick={() => setEditRedirectUri(oauthDefaults.spotify)}
                        className="text-[11px] font-medium text-[#b9481d] dark:text-[#ee8358] hover:underline cursor-pointer"
                      >
                        {t('accounts.oauthCallbackReset')}
                      </button>
                    ) : undefined
                  }
                >
                  <Input
                    id="edit-sp-redirect"
                    mono
                    value={editRedirectUri}
                    onChange={(e) => setEditRedirectUri(e.target.value)}
                    placeholder={oauthDefaults.spotify}
                  />
                </FormField>
                <CopyChip value={editRedirectUri || oauthDefaults.spotify} />
              </div>
            )}

            {editModalAcc.platform === 'qqmusic' && editMode === 'cookie' && (
              <>
                <FormField
                  label={t('accounts.newQqMusicCookie')}
                  htmlFor="edit-qq-cookie"
                  help={t('accounts.mustIncludeUinAnd')}
                >
                  <Textarea
                    id="edit-qq-cookie"
                    mono
                    rows={3}
                    value={editCookie}
                    onChange={(e) => setEditCookie(e.target.value)}
                    placeholder={t('accounts.leaveBlankToKeep3')}
                  />
                </FormField>
                <CookieSanitizePreview platform="qqmusic" rawInput={editCookie} />
                <FormField label={t('accounts.qqIdUinOptional')} htmlFor="edit-qq-uin">
                  <Input
                    id="edit-qq-uin"
                    mono
                    value={editExtraId}
                    onChange={(e) => setEditExtraId(e.target.value)}
                    placeholder={t('accounts.leaveBlankToAuto')}
                  />
                </FormField>
              </>
            )}

            {editModalAcc.platform === 'netease' && editMode === 'cookie' && (
              <>
                <FormField
                  label={t('accounts.newNeteaseCookieBlank')}
                  htmlFor="edit-ne-cookie"
                  help={t('accounts.mustIncludeMusicU')}
                >
                  <Textarea
                    id="edit-ne-cookie"
                    mono
                    rows={3}
                    value={editCookie}
                    onChange={(e) => setEditCookie(e.target.value)}
                    placeholder={t('accounts.leaveBlankToKeep4')}
                  />
                </FormField>
                <CookieSanitizePreview platform="netease" rawInput={editCookie} />
                <FormField label={t('accounts.userUidOptional')} htmlFor="edit-ne-uid">
                  <Input
                    id="edit-ne-uid"
                    mono
                    value={editExtraId}
                    onChange={(e) => setEditExtraId(e.target.value)}
                    placeholder={t('accounts.leaveBlankToAuto2')}
                  />
                </FormField>
              </>
            )}

            {editModalAcc.platform === 'youtube_music' && (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <FormField label={t('accounts.catalogRegionGl')} htmlFor="edit-ytm-region">
                    <Select
                      id="edit-ytm-region"
                      value={editRegion}
                      onChange={(e) => setEditRegion(e.target.value)}
                    >
                      {YTM_REGION_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {t(opt.key)}
                        </option>
                      ))}
                    </Select>
                  </FormField>
                  {editMode === 'cookie' && (
                    <FormField
                      label={t('accounts.googleAuthuserIndexX')}
                      htmlFor="edit-ytm-authuser"
                    >
                      <Input
                        id="edit-ytm-authuser"
                        mono
                        value={editExtraId}
                        onChange={(e) => setEditExtraId(e.target.value)}
                        placeholder="0"
                      />
                    </FormField>
                  )}
                </div>
                {editMode === 'cookie' && (
                  <FormField
                    label={t('accounts.newCopyAsCurl')}
                    htmlFor="edit-ytm-cookie"
                    help={t('accounts.mustIncludeSapisidCopy')}
                  >
                    <Textarea
                      id="edit-ytm-cookie"
                      mono
                      rows={3}
                      value={editCookie}
                      onChange={(e) => setEditCookie(e.target.value)}
                      placeholder={t('accounts.leaveBlankToKeep5')}
                    />
                  </FormField>
                )}
                {editMode === 'oauth' && (
                  <div className="space-y-3">
                    <div className="text-[11.5px] text-slate-500 dark:text-zinc-400 space-y-1.5">
                      <div>{t('accounts.ytEditOauthHint')}</div>
                      <CopyChip value={editRedirectUri || oauthDefaults.youtube} />
                    </div>
                    <FormField
                      label={t('accounts.oauthCallbackUrlLabel')}
                      htmlFor="edit-yt-redirect"
                      help={t('accounts.oauthCallbackUrlHelp')}
                      action={
                        editRedirectUri !== oauthDefaults.youtube ? (
                          <button
                            type="button"
                            onClick={() => setEditRedirectUri(oauthDefaults.youtube)}
                            className="text-[11px] font-medium text-[#b9481d] dark:text-[#ee8358] hover:underline cursor-pointer"
                          >
                            {t('accounts.oauthCallbackReset')}
                          </button>
                        ) : undefined
                      }
                    >
                      <Input
                        id="edit-yt-redirect"
                        mono
                        value={editRedirectUri}
                        onChange={(e) => setEditRedirectUri(e.target.value)}
                        placeholder={oauthDefaults.youtube}
                      />
                    </FormField>
                    <FormField label={t('accounts.ytOauthClientIdLabel')} htmlFor="edit-ytm-cid">
                      <Input
                        id="edit-ytm-cid"
                        mono
                        value={editClientId}
                        onChange={(e) => setEditClientId(e.target.value)}
                        placeholder="1234567890-xxxx.apps.googleusercontent.com"
                      />
                    </FormField>
                    <FormField
                      label={t('accounts.ytOauthClientSecretLabel')}
                      htmlFor="edit-ytm-secret"
                    >
                      <Input
                        id="edit-ytm-secret"
                        mono
                        type="password"
                        value={editClientSecret}
                        onChange={(e) => setEditClientSecret(e.target.value)}
                        placeholder="GOCSPX-..."
                      />
                    </FormField>
                  </div>
                )}
                {editMode === 'cookie' && (
                  <CookieSanitizePreview platform="youtube_music" rawInput={editCookie} />
                )}
                {editMode === 'cookie' && (
                  <div className="rounded-lg border border-amber-200/80 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/30 px-3 py-2 text-xs text-amber-900 dark:text-amber-200 space-y-1">
                    <div className="font-medium">{t('accounts.ytIncognitoTipTitle')}</div>
                    <p className="text-[11.5px] leading-relaxed opacity-90">
                      {t('accounts.ytIncognitoTipBody')}
                    </p>
                  </div>
                )}
              </>
            )}

            {editModalAcc.platform === 'apple_music' && (
              <>
                <FormField label={t('accounts.preferredLanguageLParam')} htmlFor="edit-am-locale">
                  <Select
                    id="edit-am-locale"
                    value={editLocale}
                    onChange={(e) => setEditLocale(e.target.value)}
                  >
                    {APPLE_LOCALE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {t(opt.key)}
                      </option>
                    ))}
                  </Select>
                </FormField>
                <FormField
                  label={t('accounts.newAuthorizationBearerToken')}
                  htmlFor="edit-am-dev"
                >
                  <Textarea
                    id="edit-am-dev"
                    mono
                    rows={2}
                    value={editDevToken}
                    onChange={(e) => setEditDevToken(e.target.value)}
                    placeholder={t('accounts.leaveBlankToKeep6')}
                  />
                </FormField>
                <FormField
                  label={t('accounts.newMediaUserToken')}
                  htmlFor="edit-am-user"
                >
                  <Textarea
                    id="edit-am-user"
                    mono
                    rows={2}
                    value={editUserToken}
                    onChange={(e) => setEditUserToken(e.target.value)}
                    placeholder={t('accounts.leaveBlankToKeep7')}
                  />
                </FormField>
              </>
            )}

            {editModalAcc.platform === 'navidrome' && (
              <>
                <FormField
                  label={t('accounts.serverUrlBlankTo')}
                  htmlFor="edit-nd-url"
                >
                  <Input
                    id="edit-nd-url"
                    mono
                    value={editServerUrl}
                    onChange={(e) => setEditServerUrl(e.target.value)}
                    placeholder="http://192.168.1.x:4533"
                  />
                </FormField>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <FormField
                    label={t('accounts.newUsernameBlankTo')}
                    htmlFor="edit-nd-user"
                  >
                    <Input
                      id="edit-nd-user"
                      value={editUsername}
                      onChange={(e) => setEditUsername(e.target.value)}
                      placeholder={t('accounts.leaveBlankToKeep8')}
                    />
                  </FormField>
                  <FormField
                    label={t('accounts.newPasswordBlankTo')}
                    htmlFor="edit-nd-pwd"
                  >
                    <Input
                      id="edit-nd-pwd"
                      type="password"
                      value={editPassword}
                      onChange={(e) => setEditPassword(e.target.value)}
                      placeholder={t('accounts.leaveBlankToKeep8')}
                    />
                  </FormField>
                </div>
                <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-950 px-3.5 py-2.5 flex items-center justify-between gap-3">
                  <span className="text-xs text-slate-700 dark:text-zinc-300">
                    {t('accounts.useLegacyPlaintextAuth')}
                  </span>
                  <Switch
                    checked={editUseLegacyAuth}
                    onChange={(next) => {
                      setEditUseLegacyAuth(next);
                      setEditUseLegacyAuthDirty(true);
                    }}
                    ariaLabel={t('accounts.useLegacyPlaintextAuth2')}
                  />
                </div>
              </>
            )}

            {editModalAcc.platform === 'jellyfin' && (
              <>
                <FormField
                  label={t('accounts.serverUrlBlankTo')}
                  htmlFor="edit-jf-url"
                >
                  <Input
                    id="edit-jf-url"
                    mono
                    value={editServerUrl}
                    onChange={(e) => setEditServerUrl(e.target.value)}
                    placeholder="http://192.168.1.x:8096"
                  />
                </FormField>
                <div className="flex items-center justify-between gap-3 flex-wrap">
                  <span className="text-xs font-medium text-stone-700 dark:text-zinc-300">
                    {t('accounts.authMethod')}
                  </span>
                  <SegmentedControl
                    value={editJellyfinAuthMode}
                    onChange={setEditJellyfinAuthMode}
                    options={[
                      { value: 'api_key', label: t('accounts.apiKeyRecommended') },
                      { value: 'password', label: t('accounts.usernamePassword') },
                    ]}
                  />
                </div>
                {editJellyfinAuthMode === 'api_key' ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <FormField
                      label={t('accounts.newApiKeyBlank')}
                      htmlFor="edit-jf-apikey"
                    >
                      <Input
                        id="edit-jf-apikey"
                        type="password"
                        mono
                        value={editApiKey}
                        onChange={(e) => setEditApiKey(e.target.value)}
                        placeholder={t('accounts.leaveBlankToKeep8')}
                      />
                    </FormField>
                    <FormField
                      label={t('accounts.newUserIdOptional')}
                      htmlFor="edit-jf-userid"
                    >
                      <Input
                        id="edit-jf-userid"
                        mono
                        value={editExtraId}
                        onChange={(e) => setEditExtraId(e.target.value)}
                        placeholder={t('accounts.leaveBlankToKeep8')}
                      />
                    </FormField>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <FormField
                      label={t('accounts.newUsernameBlankTo')}
                      htmlFor="edit-jf-user"
                    >
                      <Input
                        id="edit-jf-user"
                        value={editUsername}
                        onChange={(e) => setEditUsername(e.target.value)}
                        placeholder={t('accounts.leaveBlankToKeep8')}
                      />
                    </FormField>
                    <FormField
                      label={t('accounts.newPasswordBlankTo')}
                      htmlFor="edit-jf-pwd"
                    >
                      <Input
                        id="edit-jf-pwd"
                        type="password"
                        value={editPassword}
                        onChange={(e) => setEditPassword(e.target.value)}
                        placeholder={t('accounts.leaveBlankToKeep8')}
                      />
                    </FormField>
                  </div>
                )}
              </>
            )}

            {editModalAcc.platform === 'plex' && (
              <>
                <FormField
                  label={t('accounts.serverUrlBlankTo')}
                  htmlFor="edit-px-url"
                >
                  <Input
                    id="edit-px-url"
                    mono
                    value={editServerUrl}
                    onChange={(e) => setEditServerUrl(e.target.value)}
                    placeholder="http://192.168.1.x:32400"
                  />
                </FormField>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <FormField
                    label={t('accounts.newXPlexToken')}
                    htmlFor="edit-px-token"
                  >
                    <Input
                      id="edit-px-token"
                      type="password"
                      mono
                      value={editToken}
                      onChange={(e) => setEditToken(e.target.value)}
                      placeholder={t('accounts.leaveBlankToKeep8')}
                    />
                  </FormField>
                  <FormField
                    label={t('accounts.musicSectionIdOptional2')}
                    htmlFor="edit-px-section"
                  >
                    <Input
                      id="edit-px-section"
                      mono
                      value={editMusicSectionId}
                      onChange={(e) => setEditMusicSectionId(e.target.value)}
                      placeholder={t('accounts.leaveBlankToKeep8')}
                    />
                  </FormField>
                </div>
              </>
            )}

            {editModalAcc.platform === 'tidal' && (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <FormField label={t('accounts.catalogRegionCountryCode')} htmlFor="edit-td-country">
                    <Select
                      id="edit-td-country"
                      value={editCountryCode}
                      onChange={(e) => setEditCountryCode(e.target.value)}
                    >
                      {TIDAL_COUNTRY_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {t(opt.key)}
                        </option>
                      ))}
                    </Select>
                  </FormField>
                  <FormField
                    label={t('accounts.newClientIdOptional')}
                    htmlFor="edit-td-client"
                  >
                    <Input
                      id="edit-td-client"
                      mono
                      value={editClientId}
                      onChange={(e) => setEditClientId(e.target.value)}
                      placeholder={t('accounts.leaveBlankToKeep8')}
                    />
                  </FormField>
                </div>
                <FormField
                  label={t('accounts.newTidalAccessToken')}
                  htmlFor="edit-td-access"
                >
                  <Textarea
                    id="edit-td-access"
                    mono
                    rows={3}
                    value={editAccessToken}
                    onChange={(e) => setEditAccessToken(e.target.value)}
                    placeholder={t('accounts.leaveBlankToKeep9')}
                  />
                </FormField>
                <FormField
                  label={t('accounts.newRefreshTokenOptional')}
                  htmlFor="edit-td-refresh"
                >
                  <Input
                    id="edit-td-refresh"
                    type="password"
                    mono
                    value={editRefreshToken}
                    onChange={(e) => setEditRefreshToken(e.target.value)}
                    placeholder={t('accounts.leaveBlankToKeep8')}
                  />
                </FormField>
                {editModalAcc.authMode === 'oauth' && (
                  <div className="space-y-2">
                    <FormField
                      label={t('accounts.oauthCallbackUrlLabel')}
                      htmlFor="edit-td-redirect"
                      help={t('accounts.oauthCallbackUrlHelp')}
                      action={
                        editRedirectUri !== oauthDefaults.tidal ? (
                          <button
                            type="button"
                            onClick={() => setEditRedirectUri(oauthDefaults.tidal)}
                            className="text-[11px] font-medium text-[#b9481d] dark:text-[#ee8358] hover:underline cursor-pointer"
                          >
                            {t('accounts.oauthCallbackReset')}
                          </button>
                        ) : undefined
                      }
                    >
                      <Input
                        id="edit-td-redirect"
                        mono
                        value={editRedirectUri}
                        onChange={(e) => setEditRedirectUri(e.target.value)}
                        placeholder={oauthDefaults.tidal}
                      />
                    </FormField>
                    <CopyChip value={editRedirectUri || oauthDefaults.tidal} />
                  </div>
                )}
              </>
            )}

            {editModalAcc.platform === 'deezer' && (
              <>
                <div className="flex items-center justify-between gap-3 flex-wrap">
                  <span className="text-xs font-medium text-slate-700 dark:text-zinc-300">
                    {t('accounts.connectionMode')}
                  </span>
                  <SegmentedControl
                    value={editDeezerMode}
                    onChange={setEditDeezerMode}
                    options={[
                      { value: 'arl', label: t('accounts.arlCookieRecommended') },
                      { value: 'public_only', label: t('accounts.publicReadOnly') },
                      { value: 'token', label: t('accounts.legacyToken') },
                    ]}
                  />
                </div>
                {editDeezerMode === 'arl' && (
                  <FormField
                    label={t('accounts.newDeezerArlCookie')}
                    htmlFor="edit-dz-arl"
                  >
                    <Textarea
                      id="edit-dz-arl"
                      mono
                      rows={3}
                      value={editArl}
                      onChange={(e) => setEditArl(e.target.value)}
                      placeholder={t('accounts.leaveBlankToKeep10')}
                    />
                  </FormField>
                )}
                {editDeezerMode === 'token' && (
                  <FormField
                    label={t('accounts.newDeezerAccessToken')}
                    htmlFor="edit-dz-token"
                  >
                    <Input
                      id="edit-dz-token"
                      type="password"
                      mono
                      value={editAccessToken}
                      onChange={(e) => setEditAccessToken(e.target.value)}
                      placeholder={t('accounts.leaveBlankToKeep11')}
                    />
                  </FormField>
                )}
              </>
            )}

            {editModalAcc.platform === 'qobuz' && (
              <>
                <FormField
                  label={t('accounts.newQobuzAppId')}
                  htmlFor="edit-qb-appid"
                >
                  <Input
                    id="edit-qb-appid"
                    mono
                    value={editAppId}
                    onChange={(e) => setEditAppId(e.target.value)}
                    placeholder={t('accounts.leaveBlankToKeep8')}
                  />
                </FormField>
                <div className="flex items-center justify-between gap-3 flex-wrap">
                  <span className="text-xs font-medium text-slate-700 dark:text-zinc-300">
                    {t('accounts.credentialUpdateMethod')}
                  </span>
                  <SegmentedControl
                    value={editQobuzMode}
                    onChange={setEditQobuzMode}
                    options={[
                      { value: 'token', label: t('accounts.updateUserAuthToken') },
                      { value: 'login', label: t('accounts.signInWithEmail') },
                    ]}
                  />
                </div>
                {editQobuzMode === 'token' ? (
                  <FormField
                    label={t('accounts.newUserAuthToken')}
                    htmlFor="edit-qb-token"
                  >
                    <Input
                      id="edit-qb-token"
                      type="password"
                      mono
                      value={editUserAuthToken}
                      onChange={(e) => setEditUserAuthToken(e.target.value)}
                      placeholder={t('accounts.leaveBlankToKeep8')}
                    />
                  </FormField>
                ) : (
                  <div className="space-y-2.5">
                    <p className="text-xs text-amber-700 dark:text-amber-300">
                      {t('accounts.passwordIsOnlySent')}
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <FormField label={t('accounts.qobuzEmail2')} htmlFor="edit-qb-email">
                        <Input
                          id="edit-qb-email"
                          type="email"
                          value={editEmail}
                          onChange={(e) => setEditEmail(e.target.value)}
                          placeholder="name@example.com"
                        />
                      </FormField>
                      <FormField label={t('accounts.qobuzPassword')} htmlFor="edit-qb-pwd">
                        <Input
                          id="edit-qb-pwd"
                          type="password"
                          value={editPassword}
                          onChange={(e) => setEditPassword(e.target.value)}
                          placeholder={t('accounts.enterPasswordToExchange')}
                        />
                      </FormField>
                    </div>
                  </div>
                )}
              </>
            )}

            {editModalAcc.platform === 'bilibili' && (
              <>
                <div className="flex items-center justify-between gap-3 flex-wrap">
                  <span className="text-xs font-medium text-slate-700 dark:text-zinc-300">
                    {t('accounts.authMode')}
                  </span>
                  <SegmentedControl
                    value={editMode}
                    onChange={setEditMode}
                    options={[
                      { value: 'cookie', label: t('accounts.biliCookieModeTitle') },
                      { value: 'public_only', label: t('accounts.publicPlaylistOnly') },
                    ]}
                  />
                </div>
                {editMode === 'cookie' && (
                  <FormField
                    label={t('accounts.newCookieCurlOptional')}
                    htmlFor="edit-bili-cookie"
                    help={t('accounts.biliCookieHelp')}
                  >
                    <Textarea
                      id="edit-bili-cookie"
                      mono
                      rows={4}
                      value={editCookie}
                      onChange={(e) => setEditCookie(e.target.value)}
                      placeholder={t('accounts.leaveBlankToKeep8')}
                    />
                  </FormField>
                )}
                {editMode === 'cookie' && (
                  <CookieSanitizePreview platform="bilibili" rawInput={editCookie} />
                )}
                {editMode === 'cookie' && (
                  <FormField
                    label={t('accounts.biliRefreshTokenLabel')}
                    htmlFor="edit-bili-refresh-token"
                  >
                    <Input
                      id="edit-bili-refresh-token"
                      mono
                      value={editRefreshToken}
                      onChange={(e) => setEditRefreshToken(e.target.value)}
                      placeholder={
                        editModalAcc.hasRefreshToken
                          ? t('accounts.biliRefreshTokenActive')
                          : t('accounts.biliRefreshTokenPh')
                      }
                    />
                    <div className="mt-1.5 flex items-center gap-1.5 flex-wrap text-[11.5px] text-slate-500 dark:text-zinc-400">
                      <span>{t('accounts.biliRefreshTokenHelpPrefix')}</span>
                      <CopyChip value="localStorage.ac_time_value" />
                    </div>
                  </FormField>
                )}
                <FormField label={t('accounts.biliUidOptionalLabel')} htmlFor="edit-bili-uid">
                  <Input
                    id="edit-bili-uid"
                    mono
                    value={editExtraId}
                    onChange={(e) => setEditExtraId(e.target.value)}
                    placeholder={t('accounts.leaveBlankToKeep8')}
                  />
                </FormField>
              </>
            )}

            {editModalAcc.platform === 'youtube' && (
              <>
                <div className="flex items-center justify-between gap-3 flex-wrap">
                  <span className="text-xs font-medium text-slate-700 dark:text-zinc-300">
                    {t('accounts.authMode')}
                  </span>
                  <SegmentedControl
                    value={editMode}
                    onChange={setEditMode}
                    options={[
                      { value: 'oauth', label: t('accounts.ytEditOauthMode') },
                      { value: 'cookie', label: t('accounts.ytCookieModeTitle') },
                      { value: 'public_only', label: t('accounts.publicPlaylistOnly') },
                    ]}
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <FormField label={t('accounts.catalogRegionGl')} htmlFor="edit-yt-region">
                    <Select
                      id="edit-yt-region"
                      value={editRegion}
                      onChange={(e) => setEditRegion(e.target.value)}
                    >
                      {YTM_REGION_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {t(opt.key)}
                        </option>
                      ))}
                    </Select>
                  </FormField>
                  {editMode === 'cookie' && (
                    <FormField label={t('accounts.googleAuthuserIndex')} htmlFor="edit-yt-authuser">
                      <Input
                        id="edit-yt-authuser"
                        mono
                        value={editExtraId}
                        onChange={(e) => setEditExtraId(e.target.value)}
                        placeholder="0"
                      />
                    </FormField>
                  )}
                </div>
                {editMode === 'cookie' && (
                  <FormField
                    label={t('accounts.newCookieCurlOptional')}
                    htmlFor="edit-yt-cookie"
                    help={t('accounts.pastingCopyAsCurl')}
                  >
                    <Textarea
                      id="edit-yt-cookie"
                      mono
                      rows={4}
                      value={editCookie}
                      onChange={(e) => setEditCookie(e.target.value)}
                      placeholder={t('accounts.leaveBlankToKeep8')}
                    />
                  </FormField>
                )}
                {editMode === 'oauth' && (
                  <div className="space-y-3">
                    <div className="text-[11.5px] text-slate-500 dark:text-zinc-400 space-y-1.5">
                      <div>{t('accounts.ytEditOauthHint')}</div>
                      <CopyChip value={editRedirectUri || oauthDefaults.youtube} />
                    </div>
                    <FormField
                      label={t('accounts.oauthCallbackUrlLabel')}
                      htmlFor="edit-yt-redirect"
                      help={t('accounts.oauthCallbackUrlHelp')}
                      action={
                        editRedirectUri !== oauthDefaults.youtube ? (
                          <button
                            type="button"
                            onClick={() => setEditRedirectUri(oauthDefaults.youtube)}
                            className="text-[11px] font-medium text-[#b9481d] dark:text-[#ee8358] hover:underline cursor-pointer"
                          >
                            {t('accounts.oauthCallbackReset')}
                          </button>
                        ) : undefined
                      }
                    >
                      <Input
                        id="edit-yt-redirect"
                        mono
                        value={editRedirectUri}
                        onChange={(e) => setEditRedirectUri(e.target.value)}
                        placeholder={oauthDefaults.youtube}
                      />
                    </FormField>
                    <FormField label={t('accounts.ytOauthClientIdLabel')} htmlFor="edit-yt-cid">
                      <Input
                        id="edit-yt-cid"
                        mono
                        value={editClientId}
                        onChange={(e) => setEditClientId(e.target.value)}
                        placeholder="1234567890-xxxx.apps.googleusercontent.com"
                      />
                    </FormField>
                    <FormField
                      label={t('accounts.ytOauthClientSecretLabel')}
                      htmlFor="edit-yt-secret"
                    >
                      <Input
                        id="edit-yt-secret"
                        mono
                        type="password"
                        value={editClientSecret}
                        onChange={(e) => setEditClientSecret(e.target.value)}
                        placeholder="GOCSPX-..."
                      />
                    </FormField>
                  </div>
                )}
                {editMode === 'cookie' && (
                  <CookieSanitizePreview platform="youtube" rawInput={editCookie} />
                )}
                {editMode === 'cookie' && (
                  <div className="rounded-lg border border-amber-200/80 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/30 px-3 py-2 text-xs text-amber-900 dark:text-amber-200 space-y-1">
                    <div className="font-medium">{t('accounts.ytIncognitoTipTitle')}</div>
                    <p className="text-[11.5px] leading-relaxed opacity-90">
                      {t('accounts.ytIncognitoTipBody')}
                    </p>
                  </div>
                )}
              </>
            )}

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200 dark:border-zinc-800">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={savingEdit}
                onClick={() => setEditModalAcc(null)}
              >
                {t('common.cancel')}
              </Button>
              <Button type="submit" variant="primary" size="sm" loading={savingEdit}>
                {savingEdit ? t('accounts.verifyingSaving') : t('accounts.saveReVerify')}
              </Button>
            </div>
          </form>
        )}
      </Modal>

      {/* Modal: 2-Step Wizard for Existing Spotify Account Web Search Token */}
      <Modal
        open={Boolean(webTokenModalAcc)}
        onClose={() => setWebTokenModalAcc(null)}
        title={t('accounts.spotifyWebSearchAcceleration', { webTokenModalAccDisplayName: webTokenModalAcc?.displayName ?? '' })}
        description={t('accounts.idealForInitialLarge')}
        size="lg"
      >
        {webTokenModalAcc && (
        <div className="space-y-4">
          <StepWizard
            steps={buildModalSteps()}
            currentStep={modalStep}
            onStepChange={setModalStep}
            finalAction={
              <div className="flex items-center gap-2">
                {webTokenModalAcc?.hasWebSearchToken && (
                  <Button
                    type="button"
                    variant="danger-soft"
                    size="sm"
                    loading={savingWebToken}
                    onClick={() => handleSaveModalWebToken('')}
                  >
                    {t('accounts.clearBoostToken')}
                  </Button>
                )}
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  loading={savingWebToken}
                  disabled={!modalWebToken.trim()}
                  onClick={() => handleSaveModalWebToken(modalWebToken)}
                >
                  {t('accounts.verifySave')}
                </Button>
              </div>
            }
          />
        </div>
        )}
      </Modal>
      {/* Modal: Manual OAuth Callback Completion (LAN HTTP / cross-origin callbacks) */}
      <Modal
        open={Boolean(manualOAuthModal)}
        onClose={() => {
          if (!submittingManualCallback) setManualOAuthModal(null);
        }}
        title={t('accounts.oauthManualModalTitle', {
          platform: manualOAuthModal?.platformLabel ?? '',
        })}
        size="md"
      >
        {manualOAuthModal && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleSubmitManualOAuthCallback();
            }}
            className="space-y-4"
          >
            <p className="text-xs leading-relaxed text-slate-600 dark:text-zinc-300">
              {t('accounts.oauthManualModalDesc', {
                redirectUri: manualOAuthModal.redirectUri,
              })}
            </p>
            <div>
              <a
                href={manualOAuthModal.authUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[#b9481d] dark:text-[#ee8358] hover:underline"
              >
                <ExternalLink className="size-3.5" />
                {t('accounts.oauthManualOpenAgain')}
              </a>
            </div>
            <FormField
              label={t('accounts.oauthManualInputLabel')}
              htmlFor="manual-oauth-callback-url"
            >
              <Textarea
                id="manual-oauth-callback-url"
                mono
                rows={3}
                value={manualCallbackInput}
                onChange={(e) => setManualCallbackInput(e.target.value)}
                placeholder={t('accounts.oauthManualInputPlaceholder')}
                required
              />
            </FormField>
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200 dark:border-zinc-800">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={submittingManualCallback}
                onClick={() => setManualOAuthModal(null)}
              >
                {t('common.cancel')}
              </Button>
              <Button
                type="submit"
                variant="primary"
                size="sm"
                loading={submittingManualCallback}
                disabled={!manualCallbackInput.trim()}
              >
                {submittingManualCallback
                  ? t('accounts.oauthManualSubmitting')
                  : t('accounts.oauthManualSubmit')}
              </Button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
