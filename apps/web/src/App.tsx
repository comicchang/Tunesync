import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeftRight,
  ArrowUpCircle,
  CheckCircle2,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  Compass,
  Disc3,
  Inbox,
  Languages,
  LayoutDashboard,
  ListMusic,
  LogOut,
  Menu,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  RefreshCw,
  Settings,
  ShieldAlert,
  Sun,
  User,
  Users,
  X,
} from 'lucide-react';
import type {
  AiSettings,
  AuthStatusDto,
  DeadTrackMonitorStatusDto,
  NotificationSettings,
  Platform,
  PlatformAccountDto,
  SyncRuleDto,
  SyncRunDto,
  SystemVersionStatusDto,
} from '@tunesync/shared';
import { api, consumePrefetchedAuthStatus } from './api';
import { clearSseEvents, pushSseEvent } from './sse-store';
import { useTheme } from './lib/theme';
import { localizeAlertMessage, useI18n } from './lib/i18n';
import { Button, Modal, PageSuspenseFallback, StatusDot, Textarea, cn } from './components/ui';
import { PlatformLogo } from './components/PlatformLogos';
import { getPlatformLabel } from './components/Badges';
import tunesyncLogoSvg from './assets/tunesync-logo.svg';
import { clearDashboardHomeCache } from './lib/dashboard-cache';
import type { DailyDiscoverySubTab } from './pages/DailyDiscoveryPage';
import type { LibrarySubTab } from './pages/LibraryPage';
import type { RulesSubTab } from './pages/RulesPage';
import type { DeadTracksSubTab } from './pages/DeadTracksPage';

const LoginScreen = lazy(() =>
  import('./components/LoginScreen').then((m) => ({ default: m.LoginScreen })),
);
const DashboardPage = lazy(() =>
  import('./pages/DashboardPage').then((m) => ({ default: m.DashboardPage })),
);
const DailyDiscoveryPage = lazy(() =>
  import('./pages/DailyDiscoveryPage').then((m) => ({ default: m.DailyDiscoveryPage })),
);
const LibraryPage = lazy(() =>
  import('./pages/LibraryPage').then((m) => ({ default: m.LibraryPage })),
);
const AccountsPage = lazy(() =>
  import('./pages/AccountsPage').then((m) => ({ default: m.AccountsPage })),
);
const RulesPage = lazy(() =>
  import('./pages/RulesPage').then((m) => ({ default: m.RulesPage })),
);
const ReviewsPage = lazy(() =>
  import('./pages/ReviewsPage').then((m) => ({ default: m.ReviewsPage })),
);
const DeadTracksPage = lazy(() =>
  import('./pages/DeadTracksPage').then((m) => ({ default: m.DeadTracksPage })),
);
const PlaylistTransferPage = lazy(() =>
  import('./pages/PlaylistTransferPage').then((m) => ({ default: m.PlaylistTransferPage })),
);
const SettingsPage = lazy(() =>
  import('./pages/SettingsPage').then((m) => ({ default: m.SettingsPage })),
);

type Tab =
  | 'dashboard'
  | 'daily-discovery'
  | 'library'
  | 'accounts'
  | 'rules'
  | 'reviews'
  | 'dead-tracks'
  | 'transfer'
  | 'settings';
type SseStatus = 'connecting' | 'connected' | 'stale';

interface NavigateOptions {
  rulesSubTab?: RulesSubTab;
  librarySubTab?: LibrarySubTab;
  deadTracksSubTab?: DeadTracksSubTab;
  dailyDiscoverySubTab?: DailyDiscoverySubTab;
  dailyDiscoveryTodayView?: 'ai' | 'official';
  openDeadTrackSchedule?: boolean;
  transferVideoUrl?: string;
}

interface ResolvedRoute {
  tab: Tab;
  rulesSubTab?: RulesSubTab;
  librarySubTab?: LibrarySubTab;
  dailyDiscoveryTodayView?: 'ai' | 'official';
}

interface NavItem {
  id: Tab;
  label: string;
  icon: typeof LayoutDashboard;
  badge?: number;
  attention?: boolean;
  activeSync?: boolean;
}

interface NavGroup {
  id: string;
  label: string;
  items: NavItem[];
}

const SIDEBAR_STORAGE_KEY = 'tunesync:sidebar-collapsed';

const TAB_PATHS: Record<Tab, string> = {
  dashboard: '/',
  'daily-discovery': '/daily-discovery',
  library: '/library',
  rules: '/rules',
  reviews: '/reviews',
  'dead-tracks': '/dead-tracks',
  transfer: '/transfer',
  accounts: '/accounts',
  settings: '/settings',
};

function resolveRouteFromLocation(pathname: string, search: string): ResolvedRoute {
  const cleanPath = pathname.replace(/\/+$/, '') || '/';
  const params = new URLSearchParams(search);
  const sectionParam = params.get('section');

  if (cleanPath === '/daily-discovery') return { tab: 'daily-discovery' };
  if (cleanPath === '/daily-mix') {
    return { tab: 'daily-discovery', dailyDiscoveryTodayView: 'official' };
  }
  if (cleanPath === '/library') return { tab: 'library' };
  if (cleanPath === '/video-library') return { tab: 'library', librarySubTab: 'videos' };
  if (cleanPath === '/insights') {
    return {
      tab: 'library',
      librarySubTab: sectionParam === 'scrobble' ? 'scrobble' : 'stats',
    };
  }
  if (cleanPath === '/rules') return { tab: 'rules' };
  if (cleanPath === '/history') return { tab: 'rules', rulesSubTab: 'history' };
  if (cleanPath === '/reviews') return { tab: 'reviews' };
  if (cleanPath === '/dead-tracks') return { tab: 'dead-tracks' };
  if (cleanPath === '/transfer' || cleanPath === '/inbox') return { tab: 'transfer' };
  if (cleanPath === '/accounts') return { tab: 'accounts' };
  if (cleanPath === '/settings') return { tab: 'settings' };
  if (cleanPath === '/dashboard') return { tab: 'dashboard' };

  // Backwards compatibility for legacy ?tab=... query links
  const param = params.get('tab');
  if (param === 'history') return { tab: 'rules', rulesSubTab: 'history' };
  if (param === 'video-library') return { tab: 'library', librarySubTab: 'videos' };
  if (param === 'insights') return { tab: 'library', librarySubTab: 'stats' };
  if (param === 'inbox') return { tab: 'transfer' };
  if (
    param === 'dashboard' ||
    param === 'daily-discovery' ||
    param === 'library' ||
    param === 'accounts' ||
    param === 'rules' ||
    param === 'reviews' ||
    param === 'dead-tracks' ||
    param === 'transfer' ||
    param === 'settings'
  ) {
    return { tab: param };
  }
  return { tab: 'dashboard' };
}

function readSidebarCollapsed(): boolean {
  try {
    return window.localStorage.getItem(SIDEBAR_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function App() {
  const initialRoute = resolveRouteFromLocation(window.location.pathname, window.location.search);
  const [tab, setTab] = useState<Tab>(initialRoute.tab);
  const [rulesSubTabTarget, setRulesSubTabTarget] = useState<{
    tab?: RulesSubTab;
    nonce: number;
  }>({ tab: initialRoute.rulesSubTab, nonce: initialRoute.rulesSubTab ? 1 : 0 });
  const [librarySubTabTarget, setLibrarySubTabTarget] = useState<{
    tab?: LibrarySubTab;
    nonce: number;
  }>({ tab: initialRoute.librarySubTab, nonce: initialRoute.librarySubTab ? 1 : 0 });
  const [deadTracksTarget, setDeadTracksTarget] = useState<{
    tab?: DeadTracksSubTab;
    nonce: number;
    scheduleNonce: number;
  }>({ nonce: 0, scheduleNonce: 0 });
  const [dailyDiscoveryTarget, setDailyDiscoveryTarget] = useState<{
    tab?: DailyDiscoverySubTab;
    todayView?: 'ai' | 'official';
    nonce: number;
  }>({
    todayView: initialRoute.dailyDiscoveryTodayView,
    nonce: initialRoute.dailyDiscoveryTodayView ? 1 : 0,
  });
  const [transferVideoTarget, setTransferVideoTarget] = useState<{
    url?: string;
    nonce: number;
  }>({ nonce: 0 });

  const { theme, toggleTheme } = useTheme();
  const { isEn, toggleLocale, t } = useI18n();
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(readSidebarCollapsed);
  const [statusCardExpanded, setStatusCardExpanded] = useState<boolean>(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const [accounts, setAccounts] = useState<PlatformAccountDto[]>([]);
  const [rules, setRules] = useState<SyncRuleDto[]>([]);
  const [runs, setRuns] = useState<SyncRunDto[]>([]);
  const [actionableReviewCount, setActionableReviewCount] = useState<number>(0);
  const [syncTickNonce, setSyncTickNonce] = useState<number>(0);
  const [deadTrackStatus, setDeadTrackStatus] = useState<DeadTrackMonitorStatusDto | null>(null);
  const [inboxPendingCount, setInboxPendingCount] = useState<number>(0);
  const [inboxRefreshNonce, setInboxRefreshNonce] = useState<number>(0);
  const [quickCaptureOpen, setQuickCaptureOpen] = useState(false);
  const [quickCaptureInput, setQuickCaptureInput] = useState('');
  const [quickCapturing, setQuickCapturing] = useState(false);
  const [aiSettings, setAiSettings] = useState<AiSettings | null>(null);
  const [notificationSettings, setNotificationSettings] = useState<NotificationSettings | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [authStatus, setAuthStatus] = useState<AuthStatusDto | null>(null);
  const [versionStatus, setVersionStatus] = useState<SystemVersionStatusDto | null>(null);
  const [busyRuleIds, setBusyRuleIds] = useState<Set<string>>(() => new Set());
  const [syncingAll, setSyncingAll] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [sseStatus, setSseStatus] = useState<SseStatus>('connecting');
  const [toast, setToast] = useState<{ id: number; msg: string; isError: boolean } | null>(null);

  const lastSseAtRef = useRef<number>(0);
  const lastLiveRefreshRef = useRef<number>(0);
  const toastTimerRef = useRef<number | null>(null);
  const toastSeqRef = useRef<number>(0);
  const tRef = useRef(t);
  tRef.current = t;
  const isEnRef = useRef(isEn);
  isEnRef.current = isEn;

  const notify = useCallback((rawMsg: string, isError = false) => {
    const msg = localizeAlertMessage(rawMsg, isEnRef.current);
    const id = ++toastSeqRef.current;
    setToast({ id, msg, isError });
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToast((prev) => (prev?.id === id ? null : prev));
      toastTimerRef.current = null;
    }, 4500);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  const refreshDeadTrackBadge = useCallback(async (nextStatus?: DeadTrackMonitorStatusDto) => {
    if (nextStatus) {
      setDeadTrackStatus(nextStatus);
      return;
    }
    const status = await api.getDeadTrackStatus().catch(() => null);
    if (status) setDeadTrackStatus(status);
  }, []);

  const refreshInFlightRef = useRef<Promise<void> | null>(null);
  const lastFullRefreshAtRef = useRef<number>(0);

  const refreshAll = useCallback(
    async (options: { silent?: boolean } = {}) => {
      if (refreshInFlightRef.current) {
        return refreshInFlightRef.current;
      }
      if (!options.silent) setRefreshing(true);
      const task = (async () => {
        try {
          const [accs, rls, rns, revList, deadStatus, inboxCounts] = await Promise.all([
            api.getAccounts(),
            api.getRules(),
            api.getRuns(),
            api.getReviewsList({ bucket: 'actionable', page: 1, pageSize: 1 }),
            api.getDeadTrackStatus().catch(() => null),
            api.getInboxCounts().catch(() => null),
          ]);
          setAccounts(accs);
          setRules(rls);
          setRuns(rns);
          setActionableReviewCount(revList.counts.actionable);
          setDeadTrackStatus(deadStatus);
          setInboxPendingCount(inboxCounts?.pendingItems ?? 0);
          lastFullRefreshAtRef.current = Date.now();
        } catch (err) {
          if (!options.silent) {
            notify(
              err instanceof Error
                ? err.message
                : tRef.current('app.failedToLoadData'),
              true,
            );
          }
        } finally {
          refreshInFlightRef.current = null;
          if (!options.silent) setRefreshing(false);
        }
      })();
      refreshInFlightRef.current = task;
      return task;
    },
    [notify],
  );

  // Lightweight incremental refresh during live sync ticks (skips accounts/settings/dead-tracks/inbox)
  const refreshSyncLive = useCallback(async () => {
    try {
      const [rls, rns, revList] = await Promise.all([
        api.getRules(),
        api.getRuns(),
        api.getReviewsList({ bucket: 'actionable', page: 1, pageSize: 1 }),
      ]);
      setRules(rls);
      setRuns(rns);
      setActionableReviewCount(revList.counts.actionable);
    } catch {
      // ignore transient live-tick errors
    }
  }, []);

  const isUnlocked = authChecked && (!authStatus?.enabled || authStatus.authenticated);
  const currentUserId = authStatus?.currentUser?.id ?? 'default';

  const clearUserSessionState = useCallback(() => {
    clearDashboardHomeCache();
    setAccounts([]);
    setRules([]);
    setRuns([]);
    setActionableReviewCount(0);
    setDeadTrackStatus(null);
    setInboxPendingCount(0);
    setAiSettings(null);
    setNotificationSettings(null);
    setBusyRuleIds(new Set());
    setSyncingAll(false);
    clearSseEvents();
  }, []);

  useEffect(() => {
    let active = true;
    consumePrefetchedAuthStatus()
      .then((status) => {
        if (!active) return;
        setAuthStatus(status);
        setAuthChecked(true);
      })
      .catch(() => {
        if (!active) return;
        setAuthStatus({
          enabled: false,
          authenticated: true,
          managedByEnv: false,
          hasPassword: false,
        });
        setAuthChecked(true);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    api
      .getSystemVersion()
      .then((status) => {
        if (active) setVersionStatus(status);
      })
      .catch(() => {
        // Non-blocking version check
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const onAuthRequired = () => {
      clearUserSessionState();
      setAuthStatus((prev) => ({
        enabled: true,
        authenticated: false,
        managedByEnv: prev?.managedByEnv ?? false,
        hasPassword: true,
      }));
    };
    window.addEventListener('tunesync:auth-required', onAuthRequired);
    return () => window.removeEventListener('tunesync:auth-required', onAuthRequired);
  }, [clearUserSessionState]);

  useEffect(() => {
    if (!isUnlocked) return;
    refreshAll();
    const params = new URLSearchParams(window.location.search);
    if (params.get('spotify_connected') === '1') {
      notify(tRef.current('app.spotifyPkceAuthorizationSucceeded'));
      setTab('accounts');
      window.history.replaceState({}, '', TAB_PATHS.accounts);
    } else if (params.get('spotify_error')) {
      const errMsg = params.get('spotify_error') ?? '';
      notify(
        tRef.current('app.spotifyAuthorizationFailed', { errMsg }),
        true,
      );
      setTab('accounts');
      window.history.replaceState({}, '', TAB_PATHS.accounts);
    } else if (params.get('tidal_connected') === '1') {
      notify(tRef.current('app.tidalOauth20'));
      setTab('accounts');
      window.history.replaceState({}, '', TAB_PATHS.accounts);
    } else if (params.get('tidal_error')) {
      const errMsg = params.get('tidal_error') ?? '';
      notify(
        tRef.current('app.tidalAuthorizationFailed', { errMsg }),
        true,
      );
      setTab('accounts');
      window.history.replaceState({}, '', TAB_PATHS.accounts);
    } else if (params.get('youtube_connected') === '1') {
      notify(tRef.current('app.youtubeOauthConnected'));
      setTab('accounts');
      window.history.replaceState({}, '', TAB_PATHS.accounts);
    } else if (params.get('youtube_error')) {
      const errMsg = params.get('youtube_error') ?? '';
      notify(
        tRef.current('app.youtubeAuthorizationFailed', { errMsg }),
        true,
      );
      setTab('accounts');
      window.history.replaceState({}, '', TAB_PATHS.accounts);
    } else {
      // Normalize legacy /?tab=xxx or merged routes (/history, /video-library, /insights) to canonical route path
      const resolved = resolveRouteFromLocation(window.location.pathname, window.location.search);
      const canonical = TAB_PATHS[resolved.tab];
      if (window.location.pathname !== canonical || params.has('tab')) {
        window.history.replaceState({}, '', canonical);
      }
    }
  }, [isUnlocked, refreshAll, notify]);

  useEffect(() => {
    const onPopState = () => {
      const resolved = resolveRouteFromLocation(window.location.pathname, window.location.search);
      setTab(resolved.tab);
      if (resolved.rulesSubTab) {
        setRulesSubTabTarget((prev) => ({ tab: resolved.rulesSubTab, nonce: prev.nonce + 1 }));
      }
      if (resolved.librarySubTab) {
        setLibrarySubTabTarget((prev) => ({ tab: resolved.librarySubTab, nonce: prev.nonce + 1 }));
      }
      setMobileNavOpen(false);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // Throttled silent refresh when returning to the browser tab (at most once per 20s)
  useEffect(() => {
    if (!isUnlocked) return;
    const onVisible = () => {
      if (
        document.visibilityState === 'visible' &&
        Date.now() - lastFullRefreshAtRef.current > 20_000
      ) {
        void refreshAll({ silent: true });
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [isUnlocked, refreshAll]);

  useEffect(() => {
    if (!isUnlocked) return;
    clearSseEvents();
    const unsubscribe = api.subscribeProgress((event) => {
      const now = Date.now();
      lastSseAtRef.current = now;
      setSseStatus('connected');
      if (event.type === 'heartbeat') {
        // Only refresh on true SSE reconnects, not on the initial connect right after login
        if (
          event.message === 'connected' &&
          lastFullRefreshAtRef.current > 0 &&
          now - lastFullRefreshAtRef.current > 15_000
        ) {
          void refreshAll({ silent: true });
        }
        return;
      }
      // Append chronologically to external store so high-frequency SSE ticks never re-render App
      pushSseEvent(event);

      if (event.type === 'sync_finished' || event.type === 'sync_error' || event.type === 'sync_started') {
        lastLiveRefreshRef.current = now;
        setSyncTickNonce((n) => n + 1);
        void refreshAll({ silent: true });
      } else if (event.type === 'track_processed' && now - lastLiveRefreshRef.current >= 4000) {
        // Throttled lightweight refresh every 4s during long syncs
        lastLiveRefreshRef.current = now;
        void refreshSyncLive();
      }
    });

    const timer = window.setInterval(() => {
      if (document.hidden) return;
      if (lastSseAtRef.current > 0 && Date.now() - lastSseAtRef.current > 45_000) {
        setSseStatus('stale');
      }
    }, 10_000);

    return () => {
      unsubscribe();
      window.clearInterval(timer);
    };
  }, [isUnlocked, currentUserId, refreshAll, refreshSyncLive]);

  useEffect(() => {
    if (!mobileNavOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMobileNavOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileNavOpen]);

  const toggleSidebar = () => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(SIDEBAR_STORAGE_KEY, next ? '1' : '0');
      } catch {
        // Ignore storage write errors
      }
      return next;
    });
  };

  const handleInboxCountsChange = useCallback(
    (c: { pendingItems: number }) => setInboxPendingCount(c.pendingItems),
    [],
  );
  const handleClearInitialVideoUrl = useCallback(
    () => setTransferVideoTarget((prev) => ({ url: undefined, nonce: prev.nonce })),
    [],
  );
  const handleVersionStatusChange = useCallback((next: SystemVersionStatusDto) => {
    setVersionStatus(next);
  }, []);
  const handleAuthStatusChange = useCallback((next: AuthStatusDto) => {
    setAuthStatus(next);
  }, []);
  const handleAiSettingsSaved = useCallback((saved: AiSettings) => {
    setAiSettings(saved);
  }, []);
  const handleNotifSettingsSaved = useCallback((saved: NotificationSettings) => {
    setNotificationSettings(saved);
  }, []);

  const handleNavigate = useCallback((nextTab: Tab, options?: NavigateOptions) => {
    setTab(nextTab);
    if (options?.rulesSubTab) {
      setRulesSubTabTarget((prev) => ({ tab: options.rulesSubTab, nonce: prev.nonce + 1 }));
    }
    if (options?.librarySubTab) {
      setLibrarySubTabTarget((prev) => ({ tab: options.librarySubTab, nonce: prev.nonce + 1 }));
    }
    if (options?.deadTracksSubTab || options?.openDeadTrackSchedule) {
      setDeadTracksTarget((prev) => ({
        tab: options.deadTracksSubTab ?? prev.tab,
        nonce: options.deadTracksSubTab ? prev.nonce + 1 : prev.nonce,
        scheduleNonce: options.openDeadTrackSchedule ? prev.scheduleNonce + 1 : prev.scheduleNonce,
      }));
    }
    if (options?.dailyDiscoverySubTab || options?.dailyDiscoveryTodayView) {
      setDailyDiscoveryTarget((prev) => ({
        tab: options.dailyDiscoverySubTab ?? prev.tab,
        todayView: options.dailyDiscoveryTodayView ?? prev.todayView,
        nonce: prev.nonce + 1,
      }));
    }
    if (options?.transferVideoUrl) {
      setTransferVideoTarget((prev) => ({
        url: options.transferVideoUrl,
        nonce: prev.nonce + 1,
      }));
    }
    setMobileNavOpen(false);
    const nextPath = TAB_PATHS[nextTab];
    if (window.location.pathname !== nextPath || window.location.search) {
      window.history.pushState({}, '', nextPath);
    }
  }, []);

  const handleLinkClick = useCallback(
    (e: React.MouseEvent<HTMLAnchorElement>, nextTab: Tab) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) {
        return;
      }
      e.preventDefault();
      handleNavigate(nextTab);
    },
    [handleNavigate],
  );

  const handleNavigateAccounts = useCallback(() => {
    handleNavigate('accounts');
  }, [handleNavigate]);

  const handleExtractChapters = useCallback(
    (videoUrl: string) => {
      handleNavigate('transfer', { transferVideoUrl: videoUrl });
    },
    [handleNavigate],
  );

  const handleSyncRule = useCallback(
    async (ruleId: string) => {
      setBusyRuleIds((prev) => {
        if (prev.has(ruleId)) return prev;
        const next = new Set(prev);
        next.add(ruleId);
        return next;
      });
      try {
        const run = await api.syncRule(ruleId, true);
        await refreshAll();
        notify(
          tRef.current('app.syncCompletedSummary', {
            added: run.addedCount,
            removedPart: run.removedCount
              ? tRef.current('app.syncCompletedRemovedPart', { count: run.removedCount })
              : '',
            degraded: run.degradedCount,
            review: run.reviewCount,
            notFound: run.notFoundCount,
          }),
        );
      } catch (err) {
        notify(err instanceof Error ? err.message : String(err), true);
      } finally {
        setBusyRuleIds((prev) => {
          if (!prev.has(ruleId)) return prev;
          const next = new Set(prev);
          next.delete(ruleId);
          return next;
        });
      }
    },
    [notify, refreshAll],
  );

  const handleCancelSyncRule = useCallback(
    async (ruleId: string) => {
      try {
        const res = await api.cancelSyncRule(ruleId);
        notify(res.message);
      } catch (err) {
        notify(err instanceof Error ? err.message : String(err), true);
      }
    },
    [notify],
  );

  const handleSyncAllRules = useCallback(async () => {
    setSyncingAll(true);
    try {
      const res = await api.syncAllRules();
      await refreshAll();
      notify(
        tRef.current('app.batchSyncCompleted', {
          started: res.started,
          skippedPart:
            res.skipped > 0
              ? tRef.current('app.batchSyncSkippedPart', { count: res.skipped })
              : '',
        }),
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setSyncingAll(false);
    }
  }, [notify, refreshAll]);

  const deadTrackOpenCount = deadTrackStatus?.summary.open ?? 0;
  const activeRuleIds = new Set<string>([
    ...rules.filter((r) => r.isRunning).map((r) => r.id),
    ...busyRuleIds,
  ]);
  const runningRunsCount = Math.max(
    runs.filter((r) => r.status === 'RUNNING').length,
    activeRuleIds.size,
  );

  const navGroups: NavGroup[] = [
    {
      id: 'workspace',
      label: t('app.workspace'),
      items: [
        { id: 'dashboard', label: t('common.overview'), icon: LayoutDashboard },
        {
          id: 'rules',
          label: t('app.automationRules'),
          icon: ListMusic,
          badge: runningRunsCount > 0 ? runningRunsCount : rules.length || undefined,
          activeSync: runningRunsCount > 0,
        },
        {
          id: 'reviews',
          label: t('common.reviewQueue'),
          icon: CheckSquare,
          badge: actionableReviewCount || undefined,
          attention: actionableReviewCount > 0,
        },
      ],
    },
    {
      id: 'library',
      label: t('app.library'),
      items: [
        { id: 'library', label: t('common.myLibrary'), icon: Disc3 },
        {
          id: 'dead-tracks',
          label: t('app.deadTracks'),
          icon: ShieldAlert,
          badge: deadTrackOpenCount > 0 ? deadTrackOpenCount : undefined,
          attention: deadTrackOpenCount > 0,
        },
        { id: 'daily-discovery', label: t('app.dailyDiscovery'), icon: Compass },
        {
          id: 'transfer',
          label: t('app.importExport'),
          icon: ArrowLeftRight,
          badge: inboxPendingCount > 0 ? inboxPendingCount : undefined,
        },
      ],
    },
    {
      id: 'config',
      label: t('app.configuration'),
      items: [
        {
          id: 'accounts',
          label: t('common.accounts'),
          icon: Users,
          badge: accounts.length || undefined,
        },
        { id: 'settings', label: t('common.settings'), icon: Settings },
      ],
    },
  ];

  const allNavItems = navGroups.flatMap((g) => g.items);
  const currentNav = allNavItems.find((i) => i.id === tab) ?? allNavItems[0]!;
  const activeAccountsCount = accounts.filter((a) => a.healthStatus === 'ACTIVE').length;

  useEffect(() => {
    document.title = `${currentNav.label} · Tunesync`;
  }, [currentNav.label]);

  const renderNavContent = (collapsed: boolean) => (
    <>
      <div
        className={cn(
          'min-h-14 pt-3 pb-2 flex items-center gap-2.5 shrink-0',
          collapsed ? 'px-3 justify-center' : 'px-4 justify-between',
        )}
      >
        <a
          href={TAB_PATHS.dashboard}
          onClick={(e) => handleLinkClick(e, 'dashboard')}
          className="flex items-center gap-2.5 min-w-0 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d85a2b]/40 rounded-lg"
          title={t('app.tunesyncOverview')}
        >
          <img
            src={tunesyncLogoSvg}
            alt="Tunesync"
            className="size-8 shrink-0 select-none" decoding="async"
          />
          {!collapsed && (
            <span className="min-w-0">
              <span className="block text-[15px] font-semibold tracking-tight text-neutral-900 dark:text-zinc-100 leading-tight truncate">
                Tunesync
              </span>
              <span className="block text-[11px] text-neutral-500 dark:text-zinc-400 truncate mt-0.5">
                {t('app.localCrossPlatformSync')}
              </span>
            </span>
          )}
        </a>

        {!collapsed && mobileNavOpen && (
          <Button
            variant="ghost"
            size="sm"
            iconOnly
            className="lg:hidden"
            onClick={() => setMobileNavOpen(false)}
            aria-label={t('app.closeNavigationMenu')}
          >
            <X className="size-4" />
          </Button>
        )}
      </div>

      <nav
        aria-label={t('app.primaryNavigation')}
        className={cn(
          'flex-1 min-h-0 min-w-0 overflow-y-auto py-2 space-y-5',
          collapsed ? 'px-2.5' : 'px-3',
        )}
      >
        {navGroups.map((group) => (
          <div key={group.id} className="space-y-1">
            {!collapsed && (
              <div className="px-2.5 pb-1 text-[11px] font-medium tracking-wide text-neutral-400 dark:text-zinc-500">
                {group.label}
              </div>
            )}
            <div className="space-y-0.5">
              {group.items.map((item) => {
                const Icon = item.icon;
                const active = tab === item.id;
                return (
                  <a
                    key={item.id}
                    href={TAB_PATHS[item.id]}
                    onClick={(e) => handleLinkClick(e, item.id)}
                    aria-current={active ? 'page' : undefined}
                    title={collapsed ? item.label : undefined}
                    className={cn(
                      'w-full flex items-center rounded-xl text-[13px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900/20 dark:focus-visible:ring-zinc-100/25',
                      collapsed
                        ? 'justify-center p-2 relative'
                        : 'justify-between gap-2.5 px-2.5 py-1.5',
                      active
                        ? 'bg-white dark:bg-zinc-800/90 text-neutral-900 dark:text-zinc-100 shadow-2xs ring-1 ring-neutral-200/80 dark:ring-zinc-700/70'
                        : 'text-neutral-600 dark:text-zinc-400 hover:text-neutral-900 dark:hover:text-zinc-100 hover:bg-neutral-200/55 dark:hover:bg-zinc-800/50',
                    )}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <Icon
                        className={cn(
                          'size-4 shrink-0',
                          active
                            ? 'text-neutral-900 dark:text-zinc-100'
                            : 'text-neutral-400 dark:text-zinc-500',
                        )}
                      />
                      {!collapsed && <span className="truncate">{item.label}</span>}
                    </span>

                    {!collapsed && item.badge !== undefined && (
                      <span
                        className={cn(
                          'text-[10.5px] px-1.5 py-0.5 rounded-full font-mono shrink-0 leading-none inline-flex items-center gap-1',
                          item.activeSync
                            ? 'bg-neutral-900 text-white dark:bg-zinc-100 dark:text-zinc-900'
                            : item.attention
                              ? 'bg-amber-100/80 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                              : 'bg-neutral-200/65 dark:bg-zinc-900/80 text-neutral-500 dark:text-zinc-400',
                        )}
                      >
                        {item.activeSync && (
                          <span
                            className="size-1.5 rounded-full bg-emerald-400 dark:bg-emerald-600 animate-pulse"
                            aria-hidden="true"
                          />
                        )}
                        {item.badge}
                      </span>
                    )}

                    {collapsed && (item.activeSync || item.attention) && (
                      <span
                        className={cn(
                          'absolute top-1.5 right-1.5 size-1.5 rounded-full',
                          item.activeSync ? 'bg-neutral-900 dark:bg-zinc-100 animate-pulse' : 'bg-amber-500',
                        )}
                        aria-hidden="true"
                      />
                    )}
                  </a>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      <div className={cn('p-3 shrink-0', collapsed && 'flex justify-center')}>
        {(() => {
          const enabledRulesCount = rules.filter((r) => r.enabled).length;
          const runningCount = activeRuleIds.size;
          const allHealthy = accounts.length > 0 && activeAccountsCount === accounts.length;
          const statusTone =
            runningCount > 0
              ? 'info'
              : accounts.length === 0
                ? 'neutral'
                : allHealthy
                  ? 'success'
                  : 'warning';
          const statusTitle =
            runningCount > 0
              ? t('app.syncing')
              : accounts.length === 0
                ? t('app.noAccounts')
                : allHealthy
                  ? t('app.engineReady')
                  : t('app.checkCredentials');

          const jewelToneClass =
            statusTone === 'info'
              ? 'ts-braun-jewel-sync animate-pulse'
              : statusTone === 'success'
                ? 'ts-braun-jewel-ready'
                : statusTone === 'warning'
                  ? 'ts-braun-jewel-warn'
                  : 'ts-braun-jewel-idle';

          if (collapsed) {
            return (
              <button
                type="button"
                onClick={() => handleNavigate('accounts')}
                className="ts-braun-module size-10 rounded-xl grid place-items-center cursor-pointer transition-transform active:scale-95"
                title={t('app.accountsActiveRulesEnabled', { statusTitle, activeAccountsCount, accountsLength: accounts.length, enabledRulesCount, rulesLength: rules.length })}
              >
                <span className="ts-braun-jewel-bezel" aria-hidden="true">
                  <span className={cn('ts-braun-jewel', jewelToneClass)} />
                </span>
              </button>
            );
          }

          const platforms: Platform[] = [
            'qqmusic',
            'netease',
            'spotify',
            'apple_music',
            'youtube_music',
            'tidal',
            'deezer',
            'qobuz',
            'bilibili',
            'youtube',
            'navidrome',
            'jellyfin',
            'plex',
          ];

          const connectedPlatforms = platforms.filter((platform) =>
            accounts.some((a) => a.platform === platform),
          );

          return (
            <div className="space-y-2">
              <div className="ts-braun-module rounded-2xl overflow-hidden">
                {/* Corner micro-screws */}
                <span className="ts-braun-screw absolute top-2 left-2 z-10" aria-hidden="true" />
                <span className="ts-braun-screw absolute top-2 right-2 z-10" aria-hidden="true" />
                {statusCardExpanded && (
                  <>
                    <span className="ts-braun-screw absolute bottom-2 left-2 z-10" aria-hidden="true" />
                    <span className="ts-braun-screw absolute bottom-2 right-2 z-10" aria-hidden="true" />
                  </>
                )}

                {/* Subtle Braun micro-grille dots (top-right margin) */}
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute top-[6px] right-4 grid grid-cols-6 gap-[2px] opacity-25 dark:opacity-20"
                >
                  {Array.from({ length: 12 }).map((_, idx) => (
                    <span key={idx} className="size-[1.5px] rounded-full bg-stone-500 dark:bg-zinc-400" />
                  ))}
                </span>

                <button
                  type="button"
                  onClick={() => setStatusCardExpanded((prev) => !prev)}
                  aria-expanded={statusCardExpanded}
                  className={cn(
                    'w-full px-3 flex items-center justify-between gap-2 text-left transition-colors cursor-pointer hover:bg-stone-50/70 dark:hover:bg-white/[0.03]',
                    statusCardExpanded ? 'pt-3.5 pb-2.5' : 'py-3',
                  )}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="ts-braun-jewel-bezel shrink-0" aria-hidden="true">
                      <span className={cn('ts-braun-jewel', jewelToneClass)} />
                    </span>
                    <span className="text-[12.5px] font-semibold tracking-tight text-stone-900 dark:text-zinc-100 truncate">
                      {statusTitle}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span
                      className={cn(
                        'text-[10px] font-mono font-medium px-1.5 py-0.5 rounded-md leading-none border',
                        runningCount > 0
                          ? 'bg-stone-900 text-white border-stone-900 dark:bg-zinc-100 dark:text-zinc-900 dark:border-zinc-100'
                          : 'bg-[#f2f2f0] dark:bg-zinc-900/90 text-stone-600 dark:text-zinc-400 border-stone-200/90 dark:border-zinc-700/80 shadow-[inset_0_1px_1px_rgba(28,25,23,0.04)] dark:shadow-none',
                      )}
                    >
                      {runningCount > 0
                        ? t('app.running', { runningCount })
                        : t('app.rules', { enabledRulesCount, rulesLength: rules.length })}
                    </span>
                    <ChevronDown
                      className={cn(
                        'size-3.5 text-stone-400 dark:text-zinc-400 transition-transform duration-200',
                        statusCardExpanded && 'rotate-180',
                      )}
                      aria-hidden="true"
                    />
                  </div>
                </button>

                {statusCardExpanded && (
                  <div className="px-2.5 pb-3.5">
                    <a
                      href={TAB_PATHS.accounts}
                      onClick={(e) => handleLinkClick(e, 'accounts')}
                      className="ts-braun-bay block w-full text-left rounded-xl p-2.5 space-y-2.5 group cursor-pointer transition-colors"
                      title={t('app.clickToManageConnected')}
                    >
                      <div className="flex items-center justify-between gap-2 px-0.5">
                        <span className="text-[11px] font-medium text-neutral-500 dark:text-zinc-400 group-hover:text-neutral-800 dark:group-hover:text-zinc-200 transition-colors">
                          {t('app.connected')}
                        </span>
                        <span
                          className={cn(
                            'text-[11px] font-mono font-medium tabular-nums shrink-0',
                            allHealthy
                              ? 'text-neutral-700 dark:text-zinc-200'
                              : accounts.length > 0
                                ? 'text-amber-700 dark:text-amber-400'
                                : 'text-neutral-400 dark:text-zinc-500',
                          )}
                        >
                          {accounts.length > 0
                            ? t('app.active', { activeAccountsCount, accountsLength: accounts.length })
                            : t('app.connect')}
                        </span>
                      </div>

                      {connectedPlatforms.length > 0 && (
                        <div className="grid grid-cols-5 gap-1.5">
                          {connectedPlatforms.map((platform) => {
                            const matched = accounts.filter((a) => a.platform === platform);
                            const healthy = matched.every((a) => a.healthStatus === 'ACTIVE');
                            const platformLabel = getPlatformLabel(platform, isEn);
                            const tip = healthy
                              ? t('app.active2', { platformLabel, matchedLength: matched.length })
                              : t('app.credentialIssue', { platformLabel, matchedLength: matched.length });
                            return (
                              <div
                                key={platform}
                                title={tip}
                                className="ts-braun-keycap relative aspect-square rounded-lg grid place-items-center transition-transform duration-150 group-hover:translate-y-[-0.5px]"
                              >
                                <PlatformLogo platform={platform} className="size-[17px]" />
                                {!healthy && (
                                  <span
                                    className="absolute -top-0.5 -right-0.5 size-1.5 rounded-full bg-amber-500 ring-2 ring-white dark:ring-zinc-900"
                                    aria-hidden="true"
                                  />
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </a>

                    {/* Subtle Braun micro-grille dots (bottom-left margin) */}
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute bottom-[6px] left-4 grid grid-cols-6 gap-[2px] opacity-25 dark:opacity-20"
                    >
                      {Array.from({ length: 12 }).map((_, idx) => (
                        <span key={idx} className="size-[1.5px] rounded-full bg-stone-500 dark:bg-zinc-400" />
                      ))}
                    </span>
                  </div>
                )}
              </div>

              {/* Quiet engraved version & license footer anchored below module */}
              <div className="px-1.5 space-y-0.5">
                <div className="flex items-center justify-between gap-2 min-w-0 text-[10.5px]">
                  <button
                    type="button"
                    onClick={() => {
                      try {
                        window.sessionStorage.setItem('tunesync_settings_tab', 'about');
                      } catch {
                        // ignore
                      }
                      handleNavigate('settings');
                    }}
                    className="inline-flex items-center gap-1.5 text-neutral-500 dark:text-zinc-400 hover:text-neutral-900 dark:hover:text-zinc-100 transition-colors cursor-pointer min-w-0 max-w-full"
                    title={t('version.aboutTitle')}
                  >
                    <span className="font-mono truncate">
                      v{versionStatus?.currentVersion ?? '1.0.0-beta.8'}
                    </span>
                    {versionStatus?.hasUpdate && versionStatus.latestVersion && (
                      <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-neutral-900 dark:bg-zinc-100 text-white dark:text-zinc-900 font-medium leading-none shrink-0">
                        <ArrowUpCircle className="size-2.5" aria-hidden="true" />
                        {versionStatus.latestVersion}
                      </span>
                    )}
                  </button>
                </div>
                <div className="text-[10px] leading-tight text-neutral-400 dark:text-zinc-500 truncate">
                  {t('version.sidebarCopyright')}
                </div>
              </div>
            </div>
          );
        })()}
      </div>
    </>
  );

  const handleLogout = async () => {
    try {
      await api.logout();
    } finally {
      setAuthStatus((prev) =>
        prev
          ? { ...prev, authenticated: false, currentUser: undefined }
          : { enabled: true, authenticated: false, managedByEnv: false, hasPassword: true },
      );
      clearUserSessionState();
    }
  };

  if (!authChecked) {
    return (
      <div className="min-h-screen bg-[#FAFAFA] dark:bg-zinc-950 grid place-items-center">
        <div className="flex items-center gap-2.5 text-xs text-stone-500 dark:text-zinc-400">
          <RefreshCw className="size-4 animate-spin text-stone-700 dark:text-zinc-300" />
          <span>{t('app.connectingToTunesync')}</span>
        </div>
      </div>
    );
  }

  if (authStatus?.enabled && !authStatus.authenticated) {
    return (
      <Suspense fallback={<PageSuspenseFallback />}>
        <LoginScreen
          theme={theme}
          authStatus={authStatus}
          versionStatus={versionStatus}
          onToggleTheme={toggleTheme}
          onAuthenticated={(nextStatus) => {
            setAuthStatus(nextStatus);
          }}
        />
      </Suspense>
    );
  }

  return (
    <div className="min-h-screen flex bg-[#F3F3F4] dark:bg-[#0B0B0E] text-stone-700 dark:text-zinc-300">
      {/* Desktop Sidebar */}
      <aside
        className={cn(
          'hidden lg:flex lg:flex-col shrink-0 bg-[#F3F3F4] dark:bg-[#0B0B0E] sticky top-0 h-screen transition-[width] duration-200 ease-out overflow-x-hidden',
          sidebarCollapsed ? 'w-[68px]' : 'w-60 xl:w-64',
        )}
      >
        {renderNavContent(sidebarCollapsed)}
      </aside>

      {/* Mobile Drawer */}
      {mobileNavOpen && (
        <>
          <div
            className="fixed inset-0 z-40 bg-neutral-950/40 backdrop-blur-[2px] lg:hidden animate-ts-backdrop"
            onClick={() => setMobileNavOpen(false)}
            aria-hidden="true"
          />
          <aside
            aria-label={t('app.mobileNavigation')}
            className="fixed inset-y-0 left-0 z-40 w-[264px] max-w-[82%] bg-[#F3F3F4] dark:bg-[#0B0B0E] shadow-2xl flex flex-col lg:hidden animate-ts-drawer"
          >
            {renderNavContent(false)}
          </aside>
        </>
      )}

      {/* Inset Workspace Canvas */}
      <div className="flex-1 min-w-0 min-h-0 flex flex-col bg-[#FAFAFA] dark:bg-[#111113] lg:my-2 lg:mr-2 lg:rounded-2xl lg:ring-1 lg:ring-neutral-200/80 dark:lg:ring-zinc-800/75">
        {/* Sticky Translucent Topbar */}
        <header className="sticky top-0 z-30 min-h-[52px] lg:min-h-14 bg-[#FAFAFA]/90 dark:bg-[#111113]/90 backdrop-blur-md flex items-center justify-between gap-2 px-4 py-2.5 lg:px-8 lg:rounded-t-2xl shrink-0 border-b border-stone-200/70 dark:border-zinc-800/70 lg:border-b-0">
          <div className="flex items-center gap-2 min-w-0">
            <Button
              variant="ghost"
              size="sm"
              iconOnly
              className="lg:hidden"
              onClick={() => setMobileNavOpen(true)}
              aria-label={t('app.openNavigationMenu')}
              title={t('app.openMenu')}
            >
              <Menu className="size-[18px]" />
            </Button>

            <Button
              variant="ghost"
              size="sm"
              iconOnly
              className="hidden lg:inline-flex"
              onClick={toggleSidebar}
              aria-label={
                sidebarCollapsed
                  ? t('app.expandSidebar')
                  : t('app.collapseSidebar')
              }
              title={
                sidebarCollapsed
                  ? t('app.expandSidebar')
                  : t('app.collapseSidebar')
              }
            >
              {sidebarCollapsed ? (
                <PanelLeftOpen className="size-4" />
              ) : (
                <PanelLeftClose className="size-4" />
              )}
            </Button>

            <nav
              aria-label={t('app.breadcrumb')}
              className="flex items-center gap-1.5 min-w-0 text-[13px]"
            >
              <a
                href={TAB_PATHS.dashboard}
                onClick={(e) => handleLinkClick(e, 'dashboard')}
                className="hidden sm:inline text-stone-400 dark:text-zinc-500 hover:text-stone-900 dark:hover:text-zinc-100 transition-colors"
              >
                Tunesync
              </a>
              <ChevronRight className="size-3.5 text-stone-300 dark:text-zinc-600 hidden sm:inline shrink-0" />
              <span className="font-medium text-stone-900 dark:text-zinc-100 truncate">
                {currentNav.label}
              </span>
            </nav>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {versionStatus?.hasUpdate && versionStatus.latestVersion && (
              <button
                type="button"
                onClick={() => {
                  try {
                    window.sessionStorage.setItem('tunesync_settings_tab', 'about');
                  } catch {
                    // ignore
                  }
                  handleNavigate('settings');
                }}
                className="hidden sm:inline-flex items-center gap-1.5 px-2.5 h-8 rounded-lg bg-stone-100 hover:bg-stone-200/80 dark:bg-zinc-800/80 dark:hover:bg-zinc-800 border border-stone-200/90 dark:border-zinc-700/80 text-xs font-medium text-stone-800 dark:text-zinc-200 transition-colors cursor-pointer"
                title={t('version.updateAvailable', { version: versionStatus.latestVersion })}
              >
                <ArrowUpCircle className="size-3.5 shrink-0" aria-hidden="true" />
                <span>{t('version.updateBadge', { version: versionStatus.latestVersion })}</span>
              </button>
            )}

            {sseStatus === 'stale' && (
              <div
                className="inline-flex items-center px-2.5 h-8 rounded-lg bg-amber-50/90 dark:bg-amber-950/40 border border-amber-200/80 dark:border-amber-900/60"
                title={t('app.liveSseStreamDisconnected')}
              >
                <StatusDot
                  tone="warning"
                  pulse
                  label={
                    <span className="text-xs text-amber-700 dark:text-amber-300">
                      {t('app.reconnecting')}
                    </span>
                  }
                />
              </div>
            )}

            <Button
              variant="secondary"
              size="sm"
              onClick={() => setQuickCaptureOpen(true)}
              className="h-8 px-2.5"
              title={t('inbox.quickCaptureDesc')}
            >
              <Plus className="size-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">{t('inbox.quickCaptureBtn')}</span>
            </Button>

            <Button
              variant="ghost"
              size="sm"
              iconOnly
              onClick={() => {
                clearDashboardHomeCache();
                void refreshAll();
              }}
              disabled={refreshing}
              aria-label={t('app.refresh')}
              title={t('app.refresh')}
            >
              <RefreshCw className={cn('size-4', refreshing && 'animate-spin')} />
            </Button>

            <Button
              variant="ghost"
              size="sm"
              onClick={toggleLocale}
              aria-label={t('common.switchLanguageAria')}
              title={t('common.switchLanguageAria')}
              className="h-8 px-2 gap-1.5 text-xs font-medium text-stone-600 dark:text-zinc-300"
            >
              <Languages className="size-3.5 shrink-0" aria-hidden="true" />
              <span>{t('common.langBadge')}</span>
            </Button>

            <Button
              variant="ghost"
              size="sm"
              iconOnly
              onClick={toggleTheme}
              aria-label={
                theme === 'dark'
                  ? t('common.switchToLightMode')
                  : t('common.switchToDarkMode')
              }
              title={
                theme === 'dark'
                  ? t('common.switchToLightMode')
                  : t('common.switchToDarkMode')
              }
            >
              {theme === 'dark' ? <Sun className="size-4" /> : <Moon className="size-4" />}
            </Button>

            {authStatus?.multiUserEnabled && authStatus.currentUser && (
              <span
                className="hidden sm:inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg text-xs font-medium bg-white/90 dark:bg-zinc-800/80 text-stone-700 dark:text-zinc-200 border border-stone-200/85 dark:border-zinc-700/80"
                title={`@${authStatus.currentUser.username}`}
              >
                <User className="size-3.5 text-stone-500 dark:text-zinc-400" />
                <span className="max-w-[100px] truncate">{authStatus.currentUser.displayName}</span>
              </span>
            )}

            {authStatus?.enabled && (
              <Button
                variant="ghost"
                size="sm"
                iconOnly
                onClick={handleLogout}
                aria-label={t('app.lock')}
                title={t('app.lock')}
              >
                <LogOut className="size-4" />
              </Button>
            )}
          </div>
        </header>

        {/* Main Content Area */}
        <main className="px-4 py-5 sm:px-6 lg:px-9 lg:py-7 flex-1 min-h-0">
          <div
            key={`${currentUserId}:${tab}`}
            className="w-full max-w-[90rem] mx-auto space-y-6 lg:space-y-8 animate-ts-page"
          >
            <Suspense fallback={<PageSuspenseFallback />}>
              {tab === 'dashboard' && (
                <DashboardPage
                  currentUserId={currentUserId}
                  accounts={accounts}
                  rules={rules}
                  runs={runs}
                  actionableReviewCount={actionableReviewCount}
                  deadTrackStatus={deadTrackStatus}
                  onSyncRule={handleSyncRule}
                  onCancelSyncRule={handleCancelSyncRule}
                  onSyncAllRules={handleSyncAllRules}
                  syncingAll={syncingAll}
                  onNavigate={handleNavigate}
                  onNotify={notify}
                  busyRuleIds={busyRuleIds}
                />
              )}
              {tab === 'daily-discovery' && (
                <DailyDiscoveryPage
                  accounts={accounts}
                  rules={rules}
                  onNotify={notify}
                  initialTab={dailyDiscoveryTarget.tab}
                  initialTodayView={dailyDiscoveryTarget.todayView}
                  initialTabNonce={dailyDiscoveryTarget.nonce}
                />
              )}
              {tab === 'library' && (
                <LibraryPage
                  accounts={accounts}
                  rules={rules}
                  onNotify={notify}
                  onRefresh={refreshAll}
                  onNavigateAccounts={handleNavigateAccounts}
                  onExtractChapters={handleExtractChapters}
                  initialTab={librarySubTabTarget.tab}
                  initialTabNonce={librarySubTabTarget.nonce}
                />
              )}
              {tab === 'accounts' && (
                <AccountsPage accounts={accounts} onRefresh={refreshAll} onNotify={notify} />
              )}
              {tab === 'rules' && (
                <RulesPage
                  accounts={accounts}
                  rules={rules}
                  runs={runs}
                  onRefresh={refreshAll}
                  onNotify={notify}
                  onSyncRule={handleSyncRule}
                  onCancelSyncRule={handleCancelSyncRule}
                  onSyncAllRules={handleSyncAllRules}
                  syncingAll={syncingAll}
                  busyRuleIds={busyRuleIds}
                  initialTab={rulesSubTabTarget.tab}
                  initialTabNonce={rulesSubTabTarget.nonce}
                />
              )}
              {tab === 'reviews' && (
                <ReviewsPage
                  syncTickNonce={syncTickNonce}
                  rules={rules}
                  onRefresh={refreshAll}
                  onNotify={notify}
                />
              )}
              {tab === 'dead-tracks' && (
                <DeadTracksPage
                  accounts={accounts}
                  rules={rules}
                  initialStatus={deadTrackStatus}
                  onNotify={notify}
                  onRefreshBadge={refreshDeadTrackBadge}
                  onRefreshGlobal={refreshAll}
                  onNavigateAccounts={handleNavigateAccounts}
                  initialTab={deadTracksTarget.tab}
                  initialTabNonce={deadTracksTarget.nonce}
                  openScheduleNonce={deadTracksTarget.scheduleNonce}
                />
              )}
              {tab === 'transfer' && (
                <PlaylistTransferPage
                  accounts={accounts}
                  onNotify={notify}
                  initialVideoUrl={transferVideoTarget.url}
                  initialVideoNonce={transferVideoTarget.nonce}
                  onClearInitialVideoUrl={handleClearInitialVideoUrl}
                  inboxRefreshNonce={inboxRefreshNonce}
                  onInboxCountsChange={handleInboxCountsChange}
                />
              )}
              {tab === 'settings' && (
                <SettingsPage
                  initialSettings={aiSettings}
                  initialNotificationSettings={notificationSettings}
                  authStatus={authStatus}
                  versionStatus={versionStatus}
                  onVersionStatusChange={handleVersionStatusChange}
                  onAuthStatusChange={handleAuthStatusChange}
                  onSaved={handleAiSettingsSaved}
                  onNotificationSaved={handleNotifSettingsSaved}
                  onRefreshAll={refreshAll}
                  onNotify={notify}
                />
              )}
            </Suspense>
          </div>
        </main>
      </div>

      {/* Global Quick Capture to Music Inbox Modal */}
      <Modal
        open={quickCaptureOpen}
        onClose={() => !quickCapturing && setQuickCaptureOpen(false)}
        title={t('inbox.quickCaptureTitle')}
        description={t('inbox.quickCaptureDesc')}
        size="md"
      >
        <div className="space-y-4">
          <Textarea
            rows={3}
            value={quickCaptureInput}
            onChange={(e) => setQuickCaptureInput(e.target.value)}
            placeholder={t('inbox.capturePlaceholder')}
            autoFocus
          />
          <div className="flex items-center justify-between gap-2">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setQuickCaptureOpen(false);
                handleNavigate('transfer');
              }}
            >
              <Inbox className="size-3.5" />
              {t('inbox.openInbox')}
            </Button>
            <div className="flex items-center gap-2">
              <Button
                variant="secondary"
                size="sm"
                disabled={quickCapturing}
                onClick={() => setQuickCaptureOpen(false)}
              >
                {t('common.cancel')}
              </Button>
              <Button
                variant="primary"
                size="sm"
                loading={quickCapturing}
                disabled={!quickCaptureInput.trim()}
                onClick={async () => {
                  const raw = quickCaptureInput.trim();
                  if (!raw) return;
                  setQuickCapturing(true);
                  try {
                    const res = await api.captureInbox({ rawInput: raw });
                    setQuickCaptureInput('');
                    setQuickCaptureOpen(false);
                    setInboxRefreshNonce((n) => n + 1);
                    const freshCounts = await api.getInboxCounts().catch(() => null);
                    if (freshCounts) setInboxPendingCount(freshCounts.pendingItems);
                    if (res.createdCount > 0) {
                      notify(t('inbox.savedToast', { count: res.createdCount }));
                    } else if (res.duplicateCount > 0) {
                      const dup = res.results.find((r) => r.outcome === 'duplicate');
                      notify(t('inbox.duplicateToast', { title: dup?.existingTitle ?? raw }));
                    }
                  } catch (err) {
                    notify(err instanceof Error ? err.message : String(err), true);
                  } finally {
                    setQuickCapturing(false);
                  }
                }}
              >
                {!quickCapturing && <Inbox className="size-3.5" />}
                {quickCapturing ? t('inbox.savingBtn') : t('inbox.saveForLaterBtn')}
              </Button>
            </div>
          </div>
        </div>
      </Modal>

      {/* Floating Toast */}
      {toast && (
        <div
          key={toast.id}
          role={toast.isError ? 'alert' : 'status'}
          aria-live="polite"
          className="fixed top-16 right-4 z-50 max-w-sm w-[calc(100vw-2rem)] sm:w-auto animate-ts-toast"
        >
          <div className="bg-white dark:bg-zinc-900 border border-stone-200/90 dark:border-zinc-700 shadow-lg rounded-2xl px-4 py-3 flex items-center gap-3">
            {toast.isError ? (
              <AlertCircle
                className="size-4 text-rose-600 dark:text-rose-400 shrink-0"
                aria-hidden="true"
              />
            ) : (
              <CheckCircle2
                className="size-4 text-emerald-700 dark:text-emerald-400 shrink-0"
                aria-hidden="true"
              />
            )}
            <span className="text-[13px] font-medium text-stone-900 dark:text-zinc-100 flex-1 min-w-0 break-words">
              {toast.msg}
            </span>
            <Button
              variant="ghost"
              size="xs"
              iconOnly
              onClick={() => setToast(null)}
              aria-label={t('app.dismissNotification')}
            >
              <X className="size-3.5" />
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
