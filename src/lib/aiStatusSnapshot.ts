import { APP_ENV } from './appEnv.ts';
import type { AiProviderKeyStatus } from './chatBotApiClient.ts';

/**
 * Secret-free last-known-good status snapshot for AI provider keys and XADIK handshake.
 * Prevents Hub / Settings / Header badges from flipping Connected <-> Not connected
 * during transient network lag or reload races.
 *
 * SECURITY: NEVER stores API keys, tokens, or secrets — only boolean flags, model names,
 * masked tails (last4), and timestamps.
 */

const AI_KEYS_SNAPSHOT_PREFIX = 'kenax_ai_key_status_snapshot_v1';
const XADIK_SNAPSHOT_PREFIX = 'kenax_xadik_handshake_snapshot_v1';

export interface XadikHandshakeSnapshot {
  checked: boolean;
  enabled: boolean;
  connected: boolean;
  botOnline: boolean;
  widgetId: string;
  xadikConfirmed: boolean;
  remoteStatus: string;
  apiKeyConfigured: boolean;
  apiKeyLast4: string;
  healthChecked: boolean;
  permissionsChecked: boolean;
  lastSyncedAt: string | null;
  lastAttemptedUrl: string;
  lastError: string;
  isActiveBrain?: boolean;
  botName?: string;
  botLogoUrl?: string;
  activeProvider?: string;
  activeModel?: string;
  updatedAt: string;
}

function getStorageKey(prefix: string, env: string = APP_ENV): string {
  return `${prefix}:${env === 'production' ? 'production' : 'test'}`;
}

export function sanitizeProviderKeyStatus(raw: Partial<AiProviderKeyStatus> | null | undefined): AiProviderKeyStatus {
  const configured = Boolean(raw?.configured);
  const maskedRaw = String(raw?.maskedKey || '').trim();
  const safeMasked = maskedRaw.length > 16 ? `••••${maskedRaw.replace(/[^A-Za-z0-9]/g, '').slice(-4)}` : maskedRaw;
  return {
    provider: String(raw?.provider || ''),
    configured,
    maskedKey: safeMasked,
    model: typeof raw?.model === 'string' ? raw.model : undefined,
    baseUrl: typeof raw?.baseUrl === 'string' ? raw.baseUrl : undefined,
    lastTestedAt: typeof raw?.lastTestedAt === 'string' ? raw.lastTestedAt : undefined,
    lastTestOk: typeof raw?.lastTestOk === 'boolean' ? raw.lastTestOk : undefined,
    lastTestMessage: typeof raw?.lastTestMessage === 'string' ? raw.lastTestMessage : undefined,
    updatedAt: typeof raw?.updatedAt === 'string' ? raw.updatedAt : undefined,
    ...(typeof raw?.connected === 'boolean' ? { connected: raw.connected } : {}),
    ...(typeof raw?.hasKey === 'boolean' ? { hasKey: raw.hasKey } : {}),
    ...(typeof raw?.keyStatus === 'string' ? { keyStatus: raw.keyStatus } : {}),
    ...(raw?.cooldownUntil !== undefined ? { cooldownUntil: raw.cooldownUntil } : {}),
    ...(raw?.quotaCooldownUntil !== undefined ? { quotaCooldownUntil: raw.quotaCooldownUntil } : {}),
    ...(typeof raw?.quotaExhausted === 'boolean' ? { quotaExhausted: raw.quotaExhausted } : {}),
    ...(typeof raw?.isActive === 'boolean' ? { isActive: raw.isActive } : {}),
    ...(typeof raw?.isOff === 'boolean' ? { isOff: raw.isOff } : {}),
  };
}

export function readAiKeyStatusSnapshot(env: string = APP_ENV): Record<string, AiProviderKeyStatus> | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(getStorageKey(AI_KEYS_SNAPSHOT_PREFIX, env));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || !parsed.statuses || typeof parsed.statuses !== 'object') {
      return null;
    }
    const clean: Record<string, AiProviderKeyStatus> = {};
    for (const [k, v] of Object.entries(parsed.statuses as Record<string, Partial<AiProviderKeyStatus>>)) {
      if (v && typeof v === 'object') {
        clean[k] = sanitizeProviderKeyStatus({ ...v, provider: v.provider || k });
      }
    }
    return Object.keys(clean).length > 0 ? clean : null;
  } catch {
    return null;
  }
}

export function writeAiKeyStatusSnapshot(
  statuses: Record<string, AiProviderKeyStatus>,
  env: string = APP_ENV
): void {
  if (typeof window === 'undefined' || !statuses || typeof statuses !== 'object') return;
  try {
    const clean: Record<string, AiProviderKeyStatus> = {};
    for (const [k, v] of Object.entries(statuses)) {
      if (v && typeof v === 'object') {
        clean[k] = sanitizeProviderKeyStatus({ ...v, provider: v.provider || k });
      }
    }
    window.localStorage.setItem(
      getStorageKey(AI_KEYS_SNAPSHOT_PREFIX, env),
      JSON.stringify({ updatedAt: new Date().toISOString(), statuses: clean })
    );
  } catch {
    // Ignore storage quota errors
  }
}

export function readXadikHandshakeSnapshot(env: string = APP_ENV): XadikHandshakeSnapshot | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(getStorageKey(XADIK_SNAPSHOT_PREFIX, env));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    return {
      checked: Boolean(parsed.checked),
      enabled: Boolean(parsed.enabled),
      connected: Boolean(parsed.connected),
      botOnline: Boolean(parsed.botOnline),
      widgetId: String(parsed.widgetId || '').trim(),
      xadikConfirmed: Boolean(parsed.xadikConfirmed),
      remoteStatus: String(parsed.remoteStatus || 'not_connected'),
      apiKeyConfigured: Boolean(parsed.apiKeyConfigured),
      apiKeyLast4: String(parsed.apiKeyLast4 || '').replace(/[^A-Za-z0-9]/g, '').slice(-4),
      healthChecked: Boolean(parsed.healthChecked),
      permissionsChecked: Boolean(parsed.permissionsChecked),
      lastSyncedAt: typeof parsed.lastSyncedAt === 'string' ? parsed.lastSyncedAt : null,
      lastAttemptedUrl: String(parsed.lastAttemptedUrl || '').split('?')[0],
      lastError: String(parsed.lastError || ''),
      isActiveBrain: typeof parsed.isActiveBrain === 'boolean' ? parsed.isActiveBrain : undefined,
      botName: typeof parsed.botName === 'string' ? parsed.botName.trim() : undefined,
      botLogoUrl: typeof parsed.botLogoUrl === 'string' ? parsed.botLogoUrl.trim() : undefined,
      activeProvider: typeof parsed.activeProvider === 'string' ? parsed.activeProvider : undefined,
      activeModel: typeof parsed.activeModel === 'string' ? parsed.activeModel : undefined,
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export function writeXadikHandshakeSnapshot(
  snapshot: Omit<XadikHandshakeSnapshot, 'updatedAt'>,
  env: string = APP_ENV
): void {
  if (typeof window === 'undefined') return;
  try {
    // Anti auto-disconnect: a transient poll that fails to re-confirm must
    // never overwrite a connected+confirmed snapshot. Only an explicit
    // disconnected remoteStatus (owner disconnect / merchant disconnect) downgrades.
    const prev = readXadikHandshakeSnapshot(env);
    const nextConfirmed = Boolean(snapshot.connected && snapshot.xadikConfirmed);
    const explicitDisconnect = String(snapshot.remoteStatus || '').toLowerCase() === 'disconnected';
    if (prev?.connected && prev?.xadikConfirmed && !nextConfirmed && !explicitDisconnect) {
      return;
    }
    const clean: XadikHandshakeSnapshot = {
      checked: Boolean(snapshot.checked),
      enabled: Boolean(snapshot.enabled),
      connected: Boolean(snapshot.connected),
      botOnline: Boolean(snapshot.botOnline),
      widgetId: String(snapshot.widgetId || '').trim(),
      xadikConfirmed: Boolean(snapshot.xadikConfirmed),
      remoteStatus: String(snapshot.remoteStatus || 'not_connected'),
      apiKeyConfigured: Boolean(snapshot.apiKeyConfigured),
      apiKeyLast4: String(snapshot.apiKeyLast4 || '').replace(/[^A-Za-z0-9]/g, '').slice(-4),
      healthChecked: Boolean(snapshot.healthChecked),
      permissionsChecked: Boolean(snapshot.permissionsChecked),
      lastSyncedAt: snapshot.lastSyncedAt || null,
      lastAttemptedUrl: String(snapshot.lastAttemptedUrl || '').split('?')[0],
      lastError: String(snapshot.lastError || ''),
      isActiveBrain: snapshot.isActiveBrain,
      botName: typeof snapshot.botName === 'string' ? snapshot.botName.trim() : undefined,
      botLogoUrl: typeof snapshot.botLogoUrl === 'string' ? snapshot.botLogoUrl.trim() : undefined,
      activeProvider: snapshot.activeProvider,
      activeModel: snapshot.activeModel,
      updatedAt: new Date().toISOString(),
    };
    window.localStorage.setItem(getStorageKey(XADIK_SNAPSHOT_PREFIX, env), JSON.stringify(clean));
  } catch {
    // Ignore storage quota errors
  }
}

export function resolveXadikDisplayBotName(
  remoteBotName?: string | null,
  fallbackName = 'XADIK AI'
): string {
  const clean = String(remoteBotName || '').trim();
  if (!clean) return fallbackName;
  return clean.slice(0, 60);
}
