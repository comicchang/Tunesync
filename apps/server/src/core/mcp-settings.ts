import crypto from 'node:crypto';
import { eq } from 'drizzle-orm';
import type { McpSettingsDto, McpTokenRotateResponseDto, UpdateMcpSettingsInput } from '@tunesync/shared';
import { appSettings, decryptJson, encryptJson, type DbContext } from '../db/index.js';

const MCP_SETTINGS_KEY = 'mcp_settings';
export const MCP_ENDPOINT_PATH = '/mcp';

interface StoredMcpSettings {
  enabled: boolean;
  readOnly: boolean;
  token: string;
  updatedAt: number;
}

function generateMcpToken(): string {
  return `ts_mcp_${crypto.randomBytes(24).toString('hex')}`;
}

function maskToken(token: string | null | undefined): string | null {
  const trimmed = token?.trim();
  if (!trimmed) return null;
  if (trimmed.length <= 12) return `${trimmed.slice(0, 4)}••••`;
  return `${trimmed.slice(0, 10)}••••${trimmed.slice(-4)}`;
}

function parseBoolEnv(val: string | undefined): boolean | undefined {
  if (val === undefined) return undefined;
  const lower = val.trim().toLowerCase();
  if (lower === '1' || lower === 'true' || lower === 'yes') return true;
  if (lower === '0' || lower === 'false' || lower === 'no') return false;
  return undefined;
}

function timingSafeEqualsStr(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export class McpSettingsManager {
  private readonly envTokenOverride?: string;
  private readonly envEnabledOverride?: boolean;
  private readonly envReadOnlyOverride?: boolean;
  private readonly toolCount: number;
  private cachedStored: StoredMcpSettings | null | undefined = undefined;

  constructor(
    private readonly ctx: DbContext,
    toolCount: number,
    options: {
      envToken?: string;
      envEnabled?: boolean;
      envReadOnly?: boolean;
    } = {},
  ) {
    this.toolCount = toolCount;
    const rawEnvToken = (options.envToken ?? process.env.TUNESYNC_MCP_TOKEN)?.trim();
    this.envTokenOverride = rawEnvToken && rawEnvToken.length > 0 ? rawEnvToken : undefined;
    this.envEnabledOverride = options.envEnabled ?? parseBoolEnv(process.env.TUNESYNC_MCP_ENABLED);
    this.envReadOnlyOverride =
      options.envReadOnly ?? parseBoolEnv(process.env.TUNESYNC_MCP_READ_ONLY);
  }

  private loadStored(): StoredMcpSettings | null {
    if (this.cachedStored !== undefined) {
      return this.cachedStored;
    }
    const row = this.ctx.db
      .select()
      .from(appSettings)
      .where(eq(appSettings.key, MCP_SETTINGS_KEY))
      .get();
    if (!row) {
      this.cachedStored = null;
      return null;
    }
    try {
      const parsed = decryptJson<Partial<StoredMcpSettings>>(row.valueEncrypted, this.ctx.dataDir);
      const resolved: StoredMcpSettings = {
        enabled: Boolean(parsed.enabled),
        readOnly: Boolean(parsed.readOnly),
        token: typeof parsed.token === 'string' ? parsed.token : '',
        updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : row.updatedAt,
      };
      this.cachedStored = resolved;
      return resolved;
    } catch {
      this.cachedStored = null;
      return null;
    }
  }

  private saveStored(next: StoredMcpSettings): void {
    const encrypted = encryptJson(next, this.ctx.dataDir);
    this.ctx.db
      .insert(appSettings)
      .values({
        key: MCP_SETTINGS_KEY,
        valueEncrypted: encrypted,
        updatedAt: next.updatedAt,
      })
      .onConflictDoUpdate({
        target: appSettings.key,
        set: {
          valueEncrypted: encrypted,
          updatedAt: next.updatedAt,
        },
      })
      .run();
    this.cachedStored = { ...next };
  }

  isManagedByEnv(): boolean {
    return Boolean(this.envTokenOverride);
  }

  getActiveToken(): string | null {
    if (this.envTokenOverride) return this.envTokenOverride;
    const stored = this.loadStored();
    return stored?.token?.trim() || null;
  }

  isEnabled(): boolean {
    if (this.envEnabledOverride !== undefined) return this.envEnabledOverride;
    if (this.envTokenOverride) return true;
    return this.loadStored()?.enabled ?? false;
  }

  isReadOnly(): boolean {
    if (this.envReadOnlyOverride !== undefined) return this.envReadOnlyOverride;
    return this.loadStored()?.readOnly ?? false;
  }

  getDto(): McpSettingsDto {
    const stored = this.loadStored();
    const token = this.getActiveToken();
    return {
      enabled: this.isEnabled(),
      readOnly: this.isReadOnly(),
      hasToken: Boolean(token),
      tokenPreview: maskToken(token),
      endpointPath: MCP_ENDPOINT_PATH,
      managedByEnv: this.isManagedByEnv(),
      toolCount: this.toolCount,
      updatedAt: stored?.updatedAt ?? null,
    };
  }

  update(input: UpdateMcpSettingsInput): McpSettingsDto {
    const existing = this.loadStored();
    const now = Date.now();
    const nextEnabled = input.enabled ?? existing?.enabled ?? false;
    const nextReadOnly = input.readOnly ?? existing?.readOnly ?? false;
    let nextToken = existing?.token?.trim() || '';

    if (input.token && !this.isManagedByEnv()) {
      nextToken = input.token.trim();
    } else if (nextEnabled && !nextToken && !this.isManagedByEnv()) {
      // Auto-generate a strong token the first time MCP is enabled
      nextToken = generateMcpToken();
    }

    this.saveStored({
      enabled: nextEnabled,
      readOnly: nextReadOnly,
      token: nextToken,
      updatedAt: now,
    });

    return this.getDto();
  }

  rotateToken(): McpTokenRotateResponseDto {
    if (this.isManagedByEnv()) {
      throw new Error('MCP token is managed by TUNESYNC_MCP_TOKEN environment variable');
    }
    const existing = this.loadStored();
    const token = generateMcpToken();
    const now = Date.now();
    this.saveStored({
      enabled: existing?.enabled ?? true,
      readOnly: existing?.readOnly ?? false,
      token,
      updatedAt: now,
    });
    return {
      token,
      settings: this.getDto(),
    };
  }

  verifyBearerHeader(authHeader: string | undefined): boolean {
    const activeToken = this.getActiveToken();
    if (!activeToken || !authHeader) return false;
    const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
    if (!match?.[1]) return false;
    return timingSafeEqualsStr(match[1].trim(), activeToken);
  }
}
