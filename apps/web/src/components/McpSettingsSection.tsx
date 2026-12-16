import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Disc3,
  KeyRound,
  ListMusic,
  Lock,
  Plug,
  RefreshCw,
  ShieldAlert,
  Terminal,
  Users,
} from 'lucide-react';
import type { McpSettingsDto } from '@tunesync/shared';
import { api } from '../api';
import { useI18n } from '../lib/i18n';
import {
  AlertBanner,
  Button,
  Card,
  CardBody,
  CardFooter,
  CardHeader,
  SegmentedControl,
  Switch,
  cn,
} from './ui';

type ConfigMode = 'http' | 'stdio';

interface ToolGroupDef {
  id: string;
  labelKey: 'mcp.groupAccounts' | 'mcp.groupSync' | 'mcp.groupReviewDead' | 'mcp.groupLibraryOps';
  icon: typeof Users;
  tools: Array<{ name: string; write?: boolean }>;
}

const MCP_TOOL_GROUPS: ToolGroupDef[] = [
  {
    id: 'accounts',
    labelKey: 'mcp.groupAccounts',
    icon: Users,
    tools: [
      { name: 'list_accounts' },
      { name: 'add_account', write: true },
      { name: 'update_account_credentials', write: true },
      { name: 'check_account_health' },
      { name: 'get_oauth_url' },
      { name: 'list_playlists' },
      { name: 'create_playlist', write: true },
      { name: 'delete_account', write: true },
    ],
  },
  {
    id: 'sync',
    labelKey: 'mcp.groupSync',
    icon: ListMusic,
    tools: [
      { name: 'list_sync_rules' },
      { name: 'create_sync_rule', write: true },
      { name: 'update_sync_rule', write: true },
      { name: 'delete_sync_rule', write: true },
      { name: 'run_sync', write: true },
      { name: 'sync_all_rules', write: true },
      { name: 'cancel_sync', write: true },
      { name: 'list_sync_runs' },
      { name: 'diff_and_deduplicate_rule', write: true },
    ],
  },
  {
    id: 'review-dead',
    labelKey: 'mcp.groupReviewDead',
    icon: ShieldAlert,
    tools: [
      { name: 'list_reviews' },
      { name: 'resolve_review', write: true },
      { name: 'batch_approve_reviews', write: true },
      { name: 'search_account_tracks' },
      { name: 'list_dead_tracks' },
      { name: 'scan_dead_tracks', write: true },
      { name: 'find_dead_track_alternatives' },
      { name: 'replace_or_ignore_dead_track', write: true },
    ],
  },
  {
    id: 'library-ops',
    labelKey: 'mcp.groupLibraryOps',
    icon: Disc3,
    tools: [
      { name: 'get_system_status' },
      { name: 'query_library' },
      { name: 'get_track_lyrics' },
      { name: 'get_insights_overview' },
      { name: 'parse_playlist_source' },
      { name: 'import_tracks_to_playlist', write: true },
      { name: 'export_playlist' },
      { name: 'trigger_auto_backup', write: true },
    ],
  },
];

export function McpSettingsSection({
  onNotify,
}: {
  onNotify: (msg: string, isError?: boolean) => void;
}) {
  const { t } = useI18n();
  const [settings, setSettings] = useState<McpSettingsDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [rotating, setRotating] = useState(false);
  const [freshToken, setFreshToken] = useState<string | null>(null);
  const [configMode, setConfigMode] = useState<ConfigMode>('http');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const loadSettings = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api.getMcpSettings();
      setSettings(data);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  const handleToggle = async (patch: { enabled?: boolean; readOnly?: boolean }) => {
    if (!settings) return;
    const wasNoToken = !settings.hasToken;
    setSaving(true);
    try {
      const updated = await api.updateMcpSettings(patch);
      setSettings(updated);
      // If first-time enable auto-generated a token, immediately rotate once? No, keep it clean:
      // if user wants plaintext token they can click Rotate Token, or if first enable generated one,
      // call rotateToken automatically when enabling from scratch so user can copy immediately!
      if (patch.enabled && wasNoToken && !updated.managedByEnv) {
        const rotated = await api.rotateMcpToken();
        setFreshToken(rotated.token);
        setSettings(rotated.settings);
      }
      onNotify(t('mcp.saved'));
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setSaving(false);
    }
  };

  const handleRotateToken = async () => {
    if (settings?.hasToken && !window.confirm(t('mcp.rotateConfirm'))) {
      return;
    }
    setRotating(true);
    try {
      const res = await api.rotateMcpToken();
      setFreshToken(res.token);
      setSettings(res.settings);
      onNotify(t('mcp.tokenRotated'));
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setRotating(false);
    }
  };

  const copyTimerRef = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    },
    [],
  );

  const copyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => {
        copyTimerRef.current = null;
        setCopiedKey((prev) => (prev === key ? null : prev));
      }, 1800);
    } catch {
      onNotify('Clipboard unavailable', true);
    }
  };

  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'http://127.0.0.1:3000';
  const endpointUrl = `${origin}${settings?.endpointPath ?? '/mcp'}`;
  const tokenPlaceholder = freshToken ?? '<YOUR_TUNESYNC_MCP_TOKEN>';

  const httpConfigSnippet = JSON.stringify(
    {
      mcpServers: {
        tunesync: {
          url: endpointUrl,
          headers: {
            Authorization: `Bearer ${tokenPlaceholder}`,
          },
        },
      },
    },
    null,
    2,
  );

  const stdioConfigSnippet = JSON.stringify(
    {
      mcpServers: {
        tunesync: {
          command: 'node',
          args: ['/path/to/Tunesync/packages/mcp/dist/cli.js'],
          env: {
            TUNESYNC_URL: origin,
            TUNESYNC_MCP_TOKEN: tokenPlaceholder,
          },
        },
      },
    },
    null,
    2,
  );

  const activeSnippet = configMode === 'http' ? httpConfigSnippet : stdioConfigSnippet;

  return (
    <div className="space-y-5">
      <Card>
        <CardHeader
          title={
            <span className="inline-flex items-center gap-2.5 flex-wrap">
              <Plug className="size-4 text-[#b9481d] dark:text-[#ee8358]" aria-hidden="true" />
              <span>{t('mcp.title')}</span>
              {settings && (
                <span className="inline-flex items-center gap-1.5 text-xs font-normal text-stone-500 dark:text-zinc-400">
                  <span
                    className={cn(
                      'size-1.5 rounded-full shrink-0',
                      settings.enabled ? 'bg-emerald-500' : 'bg-neutral-300 dark:bg-zinc-600',
                    )}
                    aria-hidden="true"
                  />
                  <span>
                    {settings.enabled ? t('mcp.enabled') : t('mcp.disabled')}
                    {' · '}
                    {settings.readOnly ? t('mcp.readOnly') : t('mcp.readWrite')}
                  </span>
                </span>
              )}
            </span>
          }
          description={t('mcp.subtitle')}
          action={
            settings ? (
              <span className="text-[11.5px] font-mono text-stone-400 dark:text-zinc-500 shrink-0">
                {t('mcp.toolsSummary', { count: settings.toolCount })}
              </span>
            ) : undefined
          }
        />

        <CardBody className="space-y-5">
          {loading || !settings ? (
            <div className="py-8 flex items-center justify-center gap-2 text-xs text-stone-500 dark:text-zinc-400">
              <RefreshCw className="size-4 animate-spin" />
              <span>{t('common.loading')}</span>
            </div>
          ) : (
            <>
              {settings.managedByEnv && (
                <AlertBanner tone="info">{t('mcp.managedByEnv')}</AlertBanner>
              )}

              {/* Enable & Read-Only Switches */}
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-4 p-3.5 rounded-xl bg-neutral-50 dark:bg-zinc-950/60 border border-stone-200/80 dark:border-zinc-800">
                  <div className="space-y-0.5 min-w-0">
                    <div className="text-[13px] font-medium text-stone-900 dark:text-zinc-100">
                      {t('mcp.enableLabel')}
                    </div>
                    <p className="text-xs text-stone-500 dark:text-zinc-400 leading-relaxed">
                      {t('mcp.enableDesc', { endpoint: settings.endpointPath })}
                    </p>
                  </div>
                  <Switch
                    checked={settings.enabled}
                    disabled={saving}
                    onChange={(next) => void handleToggle({ enabled: next })}
                  />
                </div>

                <div className="flex items-start justify-between gap-4 p-3.5 rounded-xl bg-neutral-50 dark:bg-zinc-950/60 border border-stone-200/80 dark:border-zinc-800">
                  <div className="space-y-0.5 min-w-0">
                    <div className="text-[13px] font-medium text-stone-900 dark:text-zinc-100">
                      {t('mcp.readOnlyLabel')}
                    </div>
                    <p className="text-xs text-stone-500 dark:text-zinc-400 leading-relaxed">
                      {t('mcp.readOnlyDesc')}
                    </p>
                  </div>
                  <Switch
                    checked={settings.readOnly}
                    disabled={saving}
                    onChange={(next) => void handleToggle({ readOnly: next })}
                  />
                </div>
              </div>

              {/* Endpoint & Token */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                <div className="p-3.5 rounded-xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 space-y-2">
                  <div className="text-xs font-medium text-stone-500 dark:text-zinc-400">
                    {t('mcp.endpointUrl')}
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <code className="text-xs font-mono text-stone-900 dark:text-zinc-100 truncate">
                      {endpointUrl}
                    </code>
                    <Button
                      variant="ghost"
                      size="xs"
                      onClick={() => void copyText('endpoint', endpointUrl)}
                    >
                      {copiedKey === 'endpoint' ? (
                        <Check className="size-3.5 text-emerald-600" />
                      ) : (
                        <Copy className="size-3.5" />
                      )}
                      {copiedKey === 'endpoint' ? t('mcp.copied') : t('mcp.copy')}
                    </Button>
                  </div>
                </div>

                <div className="p-3.5 rounded-xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 space-y-2">
                  <div className="text-xs font-medium text-stone-500 dark:text-zinc-400">
                    {t('mcp.bearerToken')}
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <code className="text-xs font-mono text-stone-900 dark:text-zinc-100 truncate">
                      {freshToken ?? settings.tokenPreview ?? t('mcp.tokenNotGenerated')}
                    </code>
                    <div className="flex items-center gap-1 shrink-0">
                      {freshToken && (
                        <Button
                          variant="ghost"
                          size="xs"
                          onClick={() => void copyText('token', freshToken)}
                        >
                          {copiedKey === 'token' ? (
                            <Check className="size-3.5 text-emerald-600" />
                          ) : (
                            <Copy className="size-3.5" />
                          )}
                          {copiedKey === 'token' ? t('mcp.copied') : t('mcp.copy')}
                        </Button>
                      )}
                      {!settings.managedByEnv && (
                        <Button
                          variant="secondary"
                          size="xs"
                          loading={rotating}
                          onClick={() => void handleRotateToken()}
                        >
                          {!rotating && <KeyRound className="size-3" />}
                          {settings.hasToken ? t('mcp.rotateToken') : t('mcp.generateToken')}
                        </Button>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              {freshToken && (
                <AlertBanner tone="warning" title={t('mcp.newTokenBannerTitle')}>
                  <p className="text-xs">{t('mcp.newTokenBannerDesc')}</p>
                </AlertBanner>
              )}
            </>
          )}
        </CardBody>
      </Card>

      {/* Client Config Generator */}
      <Card>
        <CardHeader
          title={
            <span className="inline-flex items-center gap-2">
              <Terminal className="size-4 text-stone-600 dark:text-zinc-400" aria-hidden="true" />
              <span>{t('mcp.clientConfigTitle')}</span>
            </span>
          }
          description={t('mcp.clientConfigDesc')}
          action={
            <SegmentedControl<ConfigMode>
              value={configMode}
              onChange={setConfigMode}
              options={[
                { value: 'http', label: t('mcp.modeHttp') },
                { value: 'stdio', label: t('mcp.modeStdio') },
              ]}
            />
          }
        />
        <CardBody className="space-y-3">
          {configMode === 'stdio' && (
            <p className="text-xs text-stone-500 dark:text-zinc-400">{t('mcp.stdioHint')}</p>
          )}
          <div className="relative rounded-xl bg-zinc-950 text-zinc-100 border border-zinc-800 overflow-hidden">
            <div className="absolute top-2.5 right-2.5">
              <Button
                variant="secondary"
                size="xs"
                onClick={() => void copyText('snippet', activeSnippet)}
              >
                {copiedKey === 'snippet' ? (
                  <Check className="size-3.5 text-emerald-600" />
                ) : (
                  <Copy className="size-3.5" />
                )}
                {copiedKey === 'snippet' ? t('mcp.copied') : t('mcp.copy')}
              </Button>
            </div>
            <pre className="p-4 pr-24 text-xs font-mono leading-relaxed overflow-x-auto">
              <code>{activeSnippet}</code>
            </pre>
          </div>
        </CardBody>
      </Card>

      {/* Compact Live Tool & Permission Matrix */}
      <Card>
        <CardHeader
          title={t('mcp.capabilitiesTitle')}
          description={t('mcp.capabilitiesDesc')}
        />
        <CardBody>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {MCP_TOOL_GROUPS.map((group) => {
              const Icon = group.icon;
              return (
                <div
                  key={group.id}
                  className="p-3.5 rounded-xl border border-stone-200/80 dark:border-zinc-800 bg-neutral-50/60 dark:bg-zinc-950/50 space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="inline-flex items-center gap-2 min-w-0">
                      <span className="size-6 rounded-md bg-white dark:bg-zinc-900 border border-stone-200/80 dark:border-zinc-700/80 grid place-items-center text-stone-600 dark:text-zinc-300 shrink-0">
                        <Icon className="size-3.5" aria-hidden="true" />
                      </span>
                      <span className="text-xs font-semibold text-stone-900 dark:text-zinc-100 truncate">
                        {t(group.labelKey)}
                      </span>
                    </div>
                    <span className="text-[11px] font-mono text-stone-400 dark:text-zinc-500 shrink-0">
                      {t('mcp.toolCountBadge', { count: group.tools.length })}
                    </span>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {group.tools.map((tool) => {
                      const locked = Boolean(settings?.readOnly && tool.write);
                      return (
                        <span
                          key={tool.name}
                          title={locked ? t('mcp.writeBlockedHint') : undefined}
                          className={cn(
                            'inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-mono border leading-snug',
                            locked
                              ? 'bg-neutral-100/70 dark:bg-zinc-900/50 border-stone-200/60 dark:border-zinc-800 text-stone-400 dark:text-zinc-600 line-through'
                              : 'bg-white dark:bg-zinc-900 border-stone-200/90 dark:border-zinc-700/80 text-stone-700 dark:text-zinc-300',
                          )}
                        >
                          {locked && <Lock className="size-2.5 shrink-0" aria-hidden="true" />}
                          {tool.name}
                        </span>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </CardBody>
        <CardFooter className="justify-start gap-2 text-xs text-stone-500 dark:text-zinc-400">
          <Lock className="size-3.5 shrink-0 text-stone-400 dark:text-zinc-500" aria-hidden="true" />
          <span>{t('mcp.securityNote')}</span>
        </CardFooter>
      </Card>
    </div>
  );
}
