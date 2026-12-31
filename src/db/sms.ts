import fs from 'fs';
import path from 'path';
import type {
  SMSBalanceSnapshot,
  SMSLog,
  SMSLogRetentionConfig,
  SMSPermissionsConfig,
  SMSServiceProvider,
  SMSSettings,
} from '../types/index.ts';
import {
  buildMigratedSmsPermissionsFromSettings,
  DEFAULT_SMS_PERMISSIONS,
  getSmsProviderMeta,
  maskSmsPhoneNumber,
  normalizeBDPhoneComparable,
  OWNER_AUTHORIZED_ALERT_MOBILE,
} from '../lib/smsAutomationHelpers.ts';

const DEFAULT_DATA_DIR = path.join(process.cwd(), 'data');
const SMS_SETTINGS_FILENAME = 'server_sms_settings.json';
const SMS_LOGS_FILENAME = 'server_sms_logs.json';
const SMS_LOG_RETENTION_FILENAME = 'server_sms_log_retention.json';
const SMS_PERMISSIONS_FILENAME = 'server_sms_permissions.json';
const SMS_DEDUPE_FILENAME = 'server_sms_dedupe.json';
const SMS_QUIET_QUEUE_FILENAME = 'server_sms_quiet_queue.json';
const SMS_BALANCE_FILENAME = 'server_sms_balance.json';

function ensureDir(dir: string) {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

function readJsonFile<T>(filePath: string, fallback: T): T {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    const raw = fs.readFileSync(filePath, 'utf-8');
    if (!raw.trim()) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJsonFile(filePath: string, data: unknown): void {
  ensureDir(path.dirname(filePath));
  const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf-8');
  fs.renameSync(tmp, filePath);
}

// ---------------------------------------------------------------------------
// 1. SMS SETTINGS STORE (Migrates triggers/templates, never stores raw secrets)
// ---------------------------------------------------------------------------

export function getServerSmsSettings(dataDir = DEFAULT_DATA_DIR): Partial<SMSSettings> {
  const filePath = path.join(dataDir, SMS_SETTINGS_FILENAME);
  const raw = readJsonFile<Partial<SMSSettings>>(filePath, {});
  const cleaned: Partial<SMSSettings> = { ...raw };
  // Never leak or store raw API keys in general settings JSON — Integration Vault is sole source of truth
  delete cleaned.apiKey;
  delete cleaned.apiSecret;
  // Auto-correct legacy template alert number ('01712345678') to owner-authorized number
  if (!cleaned.adminAlertMobile || cleaned.adminAlertMobile === '01712345678') {
    cleaned.adminAlertMobile = OWNER_AUTHORIZED_ALERT_MOBILE;
  }
  return cleaned;
}

export function saveServerSmsSettings(
  patch: Partial<SMSSettings>,
  dataDir = DEFAULT_DATA_DIR
): Partial<SMSSettings> {
  const existing = getServerSmsSettings(dataDir);
  const merged: Partial<SMSSettings> = {
    ...existing,
    ...patch,
    templates: {
      ...(existing.templates || {}),
      ...(patch.templates || {}),
    } as SMSSettings['templates'],
    triggerTemplateMap: {
      ...(existing.triggerTemplateMap || {}),
      ...(patch.triggerTemplateMap || {}),
    },
  };
  delete merged.apiKey;
  delete merged.apiSecret;
  if (!merged.adminAlertMobile || merged.adminAlertMobile === '01712345678') {
    merged.adminAlertMobile = OWNER_AUTHORIZED_ALERT_MOBILE;
  }
  writeJsonFile(path.join(dataDir, SMS_SETTINGS_FILENAME), merged);
  return merged;
}

// ---------------------------------------------------------------------------
// 2. SMS PERMISSIONS STORE (§1 — Real Enforcement, Migrated on First Init)
// ---------------------------------------------------------------------------

export function getSmsPermissionsFromStore(dataDir = DEFAULT_DATA_DIR): SMSPermissionsConfig {
  const filePath = path.join(dataDir, SMS_PERMISSIONS_FILENAME);
  if (!fs.existsSync(filePath)) {
    const existingSettings = getServerSmsSettings(dataDir);
    const hasSavedSettings = Object.keys(existingSettings).some(
      (k) => k.startsWith('notify')
    );
    const initial = hasSavedSettings
      ? buildMigratedSmsPermissionsFromSettings(existingSettings)
      : { ...DEFAULT_SMS_PERMISSIONS };
    return initial;
  }
  const saved = readJsonFile<Partial<SMSPermissionsConfig>>(filePath, {});
  return {
    ...DEFAULT_SMS_PERMISSIONS,
    ...saved,
  };
}

export function saveSmsPermissionsToStore(
  patch: Partial<SMSPermissionsConfig>,
  dataDir = DEFAULT_DATA_DIR
): SMSPermissionsConfig {
  const current = getSmsPermissionsFromStore(dataDir);
  const next: SMSPermissionsConfig = {
    ...current,
    ...patch,
  };
  writeJsonFile(path.join(dataDir, SMS_PERMISSIONS_FILENAME), next);
  return next;
}

// ---------------------------------------------------------------------------
// 3. SMS DELIVERY LOGS + RETENTION (Honest Lazy Cleanup on Read/Write)
// ---------------------------------------------------------------------------

export const DEFAULT_SMS_RETENTION_CONFIG: SMSLogRetentionConfig = {
  autoDeleteEnabled: false,
  retentionDays: 30,
  lastCleanupAt: null,
};

export function getSmsLogRetentionConfig(dataDir = DEFAULT_DATA_DIR): SMSLogRetentionConfig {
  const saved = readJsonFile<Partial<SMSLogRetentionConfig>>(
    path.join(dataDir, SMS_LOG_RETENTION_FILENAME),
    {}
  );
  const days = [7, 14, 30, 60].includes(Number(saved.retentionDays))
    ? (Number(saved.retentionDays) as 7 | 14 | 30 | 60)
    : 30;
  return {
    autoDeleteEnabled: Boolean(saved.autoDeleteEnabled),
    retentionDays: days,
    lastCleanupAt: saved.lastCleanupAt || null,
  };
}

export function saveSmsLogRetentionConfig(
  patch: Partial<SMSLogRetentionConfig>,
  dataDir = DEFAULT_DATA_DIR
): SMSLogRetentionConfig {
  const curr = getSmsLogRetentionConfig(dataDir);
  const days = [7, 14, 30, 60].includes(Number(patch.retentionDays))
    ? (Number(patch.retentionDays) as 7 | 14 | 30 | 60)
    : curr.retentionDays;
  const next: SMSLogRetentionConfig = {
    autoDeleteEnabled:
      patch.autoDeleteEnabled !== undefined
        ? Boolean(patch.autoDeleteEnabled)
        : curr.autoDeleteEnabled,
    retentionDays: days,
    lastCleanupAt: patch.lastCleanupAt !== undefined ? patch.lastCleanupAt : curr.lastCleanupAt,
  };
  writeJsonFile(path.join(dataDir, SMS_LOG_RETENTION_FILENAME), next);
  return next;
}

export function runSmsLogRetentionCleanup(
  dataDir = DEFAULT_DATA_DIR,
  now = new Date()
): { deletedCount: number; remainingCount: number; config: SMSLogRetentionConfig } {
  const config = getSmsLogRetentionConfig(dataDir);
  const logs = readJsonFile<SMSLog[]>(path.join(dataDir, SMS_LOGS_FILENAME), []);
  if (!config.autoDeleteEnabled) {
    return { deletedCount: 0, remainingCount: logs.length, config };
  }
  const cutoffMs = now.getTime() - config.retentionDays * 24 * 60 * 60 * 1000;
  const kept = logs.filter((entry) => {
    const ts = new Date(entry.timestamp).getTime();
    if (!Number.isFinite(ts)) return true;
    return ts >= cutoffMs;
  });
  const deletedCount = logs.length - kept.length;
  if (deletedCount > 0) {
    writeJsonFile(path.join(dataDir, SMS_LOGS_FILENAME), kept);
  }
  const updatedConfig = saveSmsLogRetentionConfig(
    { lastCleanupAt: now.toISOString() },
    dataDir
  );
  return { deletedCount, remainingCount: kept.length, config: updatedConfig };
}

export function getServerSmsLogs(dataDir = DEFAULT_DATA_DIR): SMSLog[] {
  // Honest lazy cleanup when retention is enabled
  const config = getSmsLogRetentionConfig(dataDir);
  if (config.autoDeleteEnabled) {
    runSmsLogRetentionCleanup(dataDir);
  }
  const logs = readJsonFile<SMSLog[]>(path.join(dataDir, SMS_LOGS_FILENAME), []);
  return Array.isArray(logs)
    ? logs.map((l) => ({
        ...l,
        maskedPhone: l.maskedPhone || maskSmsPhoneNumber(l.recipientPhone),
      }))
    : [];
}

export function appendServerSmsLog(
  entry: SMSLog,
  dataDir = DEFAULT_DATA_DIR
): SMSLog {
  const logs = readJsonFile<SMSLog[]>(path.join(dataDir, SMS_LOGS_FILENAME), []);
  const normalizedPhone = normalizeBDPhoneComparable(entry.recipientPhone) || entry.recipientPhone;
  const record: SMSLog = {
    ...entry,
    recipientPhone: normalizedPhone,
    maskedPhone: entry.maskedPhone || maskSmsPhoneNumber(normalizedPhone),
    timestamp: entry.timestamp || new Date().toISOString(),
  };
  const next = [record, ...logs].slice(0, 1000);
  writeJsonFile(path.join(dataDir, SMS_LOGS_FILENAME), next);
  return record;
}

export function deleteSmsLogsByIds(ids: string[], dataDir = DEFAULT_DATA_DIR): number {
  const idSet = new Set(ids.filter(Boolean));
  if (idSet.size === 0) return 0;
  const logs = readJsonFile<SMSLog[]>(path.join(dataDir, SMS_LOGS_FILENAME), []);
  const kept = logs.filter((l) => !idSet.has(l.id));
  const deleted = logs.length - kept.length;
  writeJsonFile(path.join(dataDir, SMS_LOGS_FILENAME), kept);
  return deleted;
}

export function clearAllSmsLogs(dataDir = DEFAULT_DATA_DIR): number {
  const logs = readJsonFile<SMSLog[]>(path.join(dataDir, SMS_LOGS_FILENAME), []);
  const count = logs.length;
  writeJsonFile(path.join(dataDir, SMS_LOGS_FILENAME), []);
  return count;
}

// ---------------------------------------------------------------------------
// 4. DEDUPE STORE (o): Same Order + Same Event Never Sends Twice
// ---------------------------------------------------------------------------

interface DedupeEntry {
  key: string;
  sentAt: string;
}

export function buildSmsDedupeKey(orderId: string, eventType: string, isAdminAlert?: boolean): string {
  const roleTag = isAdminAlert ? 'admin' : 'customer';
  return `${String(orderId).trim()}::${String(eventType).trim()}::${roleTag}`;
}

export function hasSmsDispatchedOrderEvent(
  orderId: string,
  eventType: string,
  isAdminAlert = false,
  dataDir = DEFAULT_DATA_DIR
): boolean {
  if (!orderId) return false;
  const key = buildSmsDedupeKey(orderId, eventType, isAdminAlert);
  const items = readJsonFile<DedupeEntry[]>(path.join(dataDir, SMS_DEDUPE_FILENAME), []);
  return items.some((i) => i.key === key);
}

export function markSmsDispatchedOrderEvent(
  orderId: string,
  eventType: string,
  isAdminAlert = false,
  dataDir = DEFAULT_DATA_DIR
): void {
  if (!orderId) return;
  const key = buildSmsDedupeKey(orderId, eventType, isAdminAlert);
  const items = readJsonFile<DedupeEntry[]>(path.join(dataDir, SMS_DEDUPE_FILENAME), []);
  if (items.some((i) => i.key === key)) return;
  const next = [{ key, sentAt: new Date().toISOString() }, ...items].slice(0, 2000);
  writeJsonFile(path.join(dataDir, SMS_DEDUPE_FILENAME), next);
}

// ---------------------------------------------------------------------------
// 5. CUSTOMER QUIET HOURS QUEUE (r)
// ---------------------------------------------------------------------------

export interface SMSQuietQueueItem {
  id: string;
  to: string;
  recipientName?: string;
  orderId?: string;
  eventType: SMSLog['eventType'];
  templateLabelBn?: string;
  message: string;
  queuedAt: string;
}

export function getSmsQuietQueue(dataDir = DEFAULT_DATA_DIR): SMSQuietQueueItem[] {
  return readJsonFile<SMSQuietQueueItem[]>(path.join(dataDir, SMS_QUIET_QUEUE_FILENAME), []);
}

export function enqueueSmsQuietItem(
  item: Omit<SMSQuietQueueItem, 'id' | 'queuedAt'>,
  dataDir = DEFAULT_DATA_DIR
): SMSQuietQueueItem {
  const queue = getSmsQuietQueue(dataDir);
  const entry: SMSQuietQueueItem = {
    ...item,
    id: `smsq_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    queuedAt: new Date().toISOString(),
  };
  writeJsonFile(path.join(dataDir, SMS_QUIET_QUEUE_FILENAME), [...queue, entry].slice(-500));
  return entry;
}

export function drainSmsQuietQueue(dataDir = DEFAULT_DATA_DIR): SMSQuietQueueItem[] {
  const queue = getSmsQuietQueue(dataDir);
  writeJsonFile(path.join(dataDir, SMS_QUIET_QUEUE_FILENAME), []);
  return queue;
}

// ---------------------------------------------------------------------------
// 6. REAL BALANCE SNAPSHOT STORE + PROVIDER API FETCH (t) — NEVER FABRICATES!
// ---------------------------------------------------------------------------

export function getStoredSmsBalanceSnapshot(
  dataDir = DEFAULT_DATA_DIR
): SMSBalanceSnapshot | null {
  const filePath = path.join(dataDir, SMS_BALANCE_FILENAME);
  if (!fs.existsSync(filePath)) return null;
  return readJsonFile<SMSBalanceSnapshot | null>(filePath, null);
}

export function saveStoredSmsBalanceSnapshot(
  snapshot: SMSBalanceSnapshot | null,
  dataDir = DEFAULT_DATA_DIR
): SMSBalanceSnapshot | null {
  const filePath = path.join(dataDir, SMS_BALANCE_FILENAME);
  if (!snapshot) {
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    return null;
  }
  writeJsonFile(filePath, snapshot);
  return snapshot;
}

function parseNumericBalance(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (typeof raw === 'string') {
    const cleaned = raw.replace(/[^\d.-]/g, '');
    if (!cleaned) return null;
    const n = Number(cleaned);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

// ---------------------------------------------------------------------------
// 6b. SENDX BD HARD ALLOWLIST + SANDBOX DETECTION (Strictly https://sendxbd.web.app)
// ---------------------------------------------------------------------------

export const SENDX_API_BASE = 'https://sendxbd.web.app';

export function buildSendxSafeUrl(apiPath: string): string {
  const raw = String(apiPath || '').trim();
  if (!raw.startsWith('/api/v1/') || raw.includes('://') || raw.includes('\\') || raw.startsWith('//')) {
    throw new Error('অবৈধ SendX BD এন্ডপয়েন্ট।');
  }
  const url = new URL(raw, SENDX_API_BASE);
  if (url.origin !== SENDX_API_BASE || !url.pathname.startsWith('/api/v1/')) {
    throw new Error('অবৈধ SendX BD এন্ডপয়েন্ট।');
  }
  return url.toString();
}

export function detectSendxSandboxMode(apiKey?: string | null, payload?: any): boolean {
  const root = payload?.data && typeof payload.data === 'object' ? payload.data : payload;
  if (
    payload?.sandbox === true ||
    payload?.is_sandbox === true ||
    payload?.simulated === true ||
    root?.sandbox === true ||
    root?.is_sandbox === true ||
    root?.simulated === true
  ) {
    return true;
  }
  const modeStr = String(
    payload?.mode ??
      payload?.environment ??
      payload?.status ??
      root?.mode ??
      root?.environment ??
      root?.status ??
      ''
  )
    .trim()
    .toLowerCase();
  if (modeStr === 'sandbox' || modeStr === 'test' || modeStr === 'simulated') {
    return true;
  }
  const keyLower = String(apiKey || '').trim().toLowerCase();
  if (
    keyLower.startsWith('sx_test_') ||
    keyLower.startsWith('sendx_test_') ||
    keyLower.startsWith('sk_test_') ||
    keyLower.startsWith('sandbox_') ||
    keyLower.startsWith('test_')
  ) {
    return true;
  }
  return false;
}

export async function fetchSendxSenderIds(params: {
  apiKey: string;
  fetchImpl?: typeof fetch;
}): Promise<{ ok: boolean; senderIds: string[]; errorBn?: string }> {
  const doFetch = params.fetchImpl || fetch;
  const key = String(params.apiKey || '').trim();
  if (!key) {
    return { ok: false, senderIds: [], errorBn: 'SendX BD API Key পাওয়া যায়নি।' };
  }
  try {
    const resp = await doFetch(buildSendxSafeUrl('/api/v1/sender-ids'), {
      method: 'GET',
      headers: { Authorization: `Bearer ${key}`, Accept: 'application/json' },
      signal: AbortSignal.timeout(8000),
    });
    const json: any = await resp.json().catch(() => null);
    if (!resp.ok || json?.ok === false || json?.success === false) {
      return {
        ok: false,
        senderIds: [],
        errorBn: json?.message || json?.error || `Sender ID তালিকা আনা যায়নি (HTTP ${resp.status})।`,
      };
    }
    const rawList = Array.isArray(json)
      ? json
      : Array.isArray(json?.sender_ids)
        ? json.sender_ids
        : Array.isArray(json?.senderIds)
          ? json.senderIds
          : Array.isArray(json?.data)
            ? json.data
            : Array.isArray(json?.data?.sender_ids)
              ? json.data.sender_ids
              : [];
    const senderIds = rawList
      .map((entry: any) =>
        typeof entry === 'string'
          ? entry.trim()
          : String(entry?.sender_id || entry?.senderId || entry?.id || entry?.name || '').trim()
      )
      .filter(Boolean);
    return { ok: true, senderIds };
  } catch (err: any) {
    return { ok: false, senderIds: [], errorBn: err?.message || 'SendX BD Sender ID যাচাই ব্যর্থ হয়েছে।' };
  }
}

export async function fetchSendxSmsStatus(params: {
  apiKey: string;
  messageId: string;
  fetchImpl?: typeof fetch;
}): Promise<{ ok: boolean; status?: string; raw?: any; errorBn?: string }> {
  const doFetch = params.fetchImpl || fetch;
  const key = String(params.apiKey || '').trim();
  const safeId = String(params.messageId || '').trim();
  if (!key || !safeId) {
    return { ok: false, errorBn: 'API Key এবং messageId প্রয়োজন।' };
  }
  try {
    const resp = await doFetch(
      buildSendxSafeUrl(`/api/v1/sms/status/${encodeURIComponent(safeId)}`),
      {
        method: 'GET',
        headers: { Authorization: `Bearer ${key}`, Accept: 'application/json' },
        signal: AbortSignal.timeout(8000),
      }
    );
    const json: any = await resp.json().catch(() => null);
    if (!resp.ok || json?.ok === false || json?.success === false) {
      return {
        ok: false,
        errorBn: json?.message || json?.error || `স্ট্যাটাস যাচাই ব্যর্থ (HTTP ${resp.status})।`,
      };
    }
    const root = json?.data && typeof json.data === 'object' ? json.data : json;
    return {
      ok: true,
      status: String(root?.status || json?.status || '').trim() || undefined,
      raw: json,
    };
  } catch (err: any) {
    return { ok: false, errorBn: err?.message || 'SendX BD স্ট্যাটাস যাচাই ব্যর্থ হয়েছে।' };
  }
}

export async function testSendxWebhook(params: {
  apiKey: string;
  webhookUrl?: string;
  fetchImpl?: typeof fetch;
}): Promise<{ ok: boolean; messageBn: string; raw?: any }> {
  const doFetch = params.fetchImpl || fetch;
  const key = String(params.apiKey || '').trim();
  if (!key) {
    return { ok: false, messageBn: 'SendX BD API Key পাওয়া যায়নি।' };
  }
  try {
    const resp = await doFetch(buildSendxSafeUrl('/api/v1/webhook/test'), {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(
        params.webhookUrl ? { url: String(params.webhookUrl).trim() } : {}
      ),
      signal: AbortSignal.timeout(8000),
    });
    const json: any = await resp.json().catch(() => null);
    if (!resp.ok || json?.ok === false || json?.success === false) {
      return {
        ok: false,
        messageBn: json?.message || json?.error || `ওয়েবহুক টেস্ট ব্যর্থ (HTTP ${resp.status})।`,
        raw: json,
      };
    }
    return {
      ok: true,
      messageBn: json?.message || 'SendX BD ওয়েবহুক টেস্ট সফল হয়েছে।',
      raw: json,
    };
  } catch (err: any) {
    return { ok: false, messageBn: err?.message || 'SendX BD ওয়েবহুক টেস্ট ব্যর্থ হয়েছে।' };
  }
}

export async function fetchProviderRealBalance(params: {
  provider: SMSServiceProvider | string;
  apiKey: string;
  apiSecret?: string;
  apiUrl?: string;
  perSmsRateBdt?: number | null;
  fetchImpl?: typeof fetch;
}): Promise<{
  ok: boolean;
  snapshot: SMSBalanceSnapshot;
  errorBn?: string;
}> {
  const doFetch = params.fetchImpl || fetch;
  const meta = getSmsProviderMeta(params.provider);
  const nowIso = new Date().toISOString();
  const rate =
    typeof params.perSmsRateBdt === 'number' && params.perSmsRateBdt > 0
      ? params.perSmsRateBdt
      : null;

  const baseSnapshot: SMSBalanceSnapshot = {
    provider: meta.id,
    providerNameBn: meta.nameBn,
    supportsBalanceApi: meta.supportsBalanceApi,
    balanceBdt: null,
    perSmsRateBdt: rate,
    estimatedSmsRemaining: null,
    lastCheckedAt: nowIso,
    rechargeGuideBn: meta.rechargeGuideBn,
    rechargeUrl: meta.rechargeUrl,
  };

  if (!meta.supportsBalanceApi) {
    return {
      ok: true,
      snapshot: {
        ...baseSnapshot,
        supportsBalanceApi: false,
        balanceBdt: null,
        estimatedSmsRemaining: null,
      },
    };
  }

  const key = String(params.apiKey || '').trim();
  if (!key) {
    return {
      ok: false,
      snapshot: baseSnapshot,
      errorBn: 'SMS API Key পাওয়া যায়নি।',
    };
  }

  try {
    let parsedBalance: number | null = null;
    let rawText = '';

    if (meta.id === 'sendx_bd') {
      const resp = await doFetch(buildSendxSafeUrl('/api/v1/balance'), {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${key}`,
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(8000),
      });
      const json: any = await resp.json().catch(() => null);
      rawText = json ? JSON.stringify(json) : await resp.text().catch(() => '');
      const root = json?.data && typeof json.data === 'object' ? json.data : json;
      const explicitFail =
        json?.ok === false ||
        json?.success === false ||
        Boolean(json?.error && !root?.balance && root?.balance !== 0);

      if (!resp.ok || explicitFail) {
        const errText =
          (typeof json?.error === 'string' ? json.error : json?.error?.message) ||
          json?.message ||
          (resp.status === 401 || resp.status === 403
            ? 'SendX BD API Key সঠিক নয় বা বাতিল হয়েছে।'
            : `SendX BD যাচাই ব্যর্থ হয়েছে (HTTP ${resp.status})।`);
        return {
          ok: false,
          snapshot: {
            ...baseSnapshot,
            integrationId: 'sendx_bd',
            lastError: errText,
          },
          errorBn: errText,
        };
      }

      if (!json || typeof json !== 'object') {
        return {
          ok: false,
          snapshot: {
            ...baseSnapshot,
            integrationId: 'sendx_bd',
            lastError: 'SendX BD থেকে অপ্রত্যাশিত উত্তর এসেছে।',
          },
          errorBn: 'SendX BD ব্যালেন্স API থেকে সঠিক JSON উত্তর পাওয়া যায়নি।',
        };
      }

      const rawBal =
        root?.balance ??
        root?.balance_bdt ??
        root?.wallet_balance ??
        root?.credit ??
        root?.credits ??
        json?.balance ??
        json?.balance_bdt;
      parsedBalance = rawBal !== undefined ? parseNumericBalance(rawBal) : null;

      const rawRem =
        root?.remaining_sms ??
        root?.sms_remaining ??
        root?.remaining ??
        root?.credits_remaining ??
        json?.remaining_sms ??
        json?.sms_remaining;
      const parsedRemaining = rawRem !== undefined ? parseNumericBalance(rawRem) : null;

      const isSandbox = detectSendxSandboxMode(key, json) || detectSendxSandboxMode(key, root);

      const rawOnline =
        root?.gateway_online ??
        root?.device_online ??
        root?.phone_online ??
        root?.online ??
        json?.gateway_online ??
        json?.device_online ??
        json?.phone_online;
      const gatewayOnline = typeof rawOnline === 'boolean' ? rawOnline : null;

      const deviceLabelRaw =
        root?.gateway_device ??
        root?.device_name ??
        root?.device_label ??
        json?.gateway_device ??
        json?.device_name;
      const gatewayDeviceLabel =
        typeof deviceLabelRaw === 'string' && deviceLabelRaw.trim()
          ? deviceLabelRaw.trim().slice(0, 80)
          : null;

      const planRaw = root?.plan_name ?? root?.plan ?? json?.plan_name ?? json?.plan;
      const planName =
        typeof planRaw === 'string' && planRaw.trim()
          ? planRaw.trim().slice(0, 60)
          : null;

      const estimatedSmsRemaining =
        parsedRemaining !== null
          ? Math.max(0, Math.floor(parsedRemaining))
          : parsedBalance !== null && rate !== null && rate > 0
            ? Math.max(0, Math.floor(parsedBalance / rate))
            : null;

      // Require at least one valid balance/credit/status field so an unrelated 200 HTML/JSON never fakes Connected.
      const hasRecognizedField =
        parsedBalance !== null ||
        parsedRemaining !== null ||
        json?.ok === true ||
        json?.success === true ||
        typeof rawOnline === 'boolean' ||
        isSandbox;

      if (!hasRecognizedField) {
        return {
          ok: false,
          snapshot: {
            ...baseSnapshot,
            integrationId: 'sendx_bd',
            lastError: 'SendX BD উত্তরটি যাচাই করা যায়নি।',
          },
          errorBn: 'SendX BD API উত্তরটি সঠিক নয় — কোনো তথ্য সংযুক্ত হিসেবে সেভ হয়নি।',
        };
      }

      return {
        ok: true,
        snapshot: {
          ...baseSnapshot,
          integrationId: 'sendx_bd',
          supportsBalanceApi: true,
          balanceBdt: parsedBalance,
          remainingSms: parsedRemaining !== null ? Math.max(0, Math.floor(parsedRemaining)) : null,
          estimatedSmsRemaining,
          isSandbox,
          gatewayOnline,
          gatewayDeviceLabel,
          planName,
          rawResponse: rawText.slice(0, 140),
        },
      };
    }

    if (meta.id === 'greenweb') {
      const resp = await doFetch(
        `https://api.greenweb.com.bd/g_api.php?token=${encodeURIComponent(key)}&balance&json`,
        { method: 'GET', signal: AbortSignal.timeout(8000) }
      );
      rawText = await resp.text().catch(() => '');
      if (!resp.ok || rawText.toLowerCase().includes('invalid token')) {
        return {
          ok: false,
          snapshot: baseSnapshot,
          errorBn: 'Greenweb BD API টোকেন সঠিক নয় বা ব্যালেন্স যাচাই ব্যর্থ হয়েছে।',
        };
      }
      try {
        const json = JSON.parse(rawText);
        parsedBalance = parseNumericBalance(json?.balance ?? json?.[0]?.balance ?? rawText);
      } catch {
        parsedBalance = parseNumericBalance(rawText);
      }
    } else if (meta.id === 'bulksmsbd') {
      const resp = await doFetch(
        `http://bulksmsbd.net/api/getBalanceApi?api_key=${encodeURIComponent(key)}`,
        { method: 'GET', signal: AbortSignal.timeout(8000) }
      );
      const json: any = await resp.json().catch(() => ({}));
      rawText = JSON.stringify(json);
      if (!resp.ok || (json?.balance === undefined && json?.response_code !== 202)) {
        return {
          ok: false,
          snapshot: baseSnapshot,
          errorBn: json?.error_message || 'Bulk SMS BD ব্যালেন্স যাচাই ব্যর্থ হয়েছে।',
        };
      }
      parsedBalance = parseNumericBalance(json?.balance);
    } else if (meta.id === 'mimsms') {
      const resp = await doFetch(
        `https://api.mimsms.com/api/SmsSending/balanceCheck?ApiKey=${encodeURIComponent(key)}`,
        { method: 'GET', signal: AbortSignal.timeout(8000) }
      );
      const json: any = await resp.json().catch(() => ({}));
      rawText = JSON.stringify(json);
      if (!resp.ok || (json?.statusCode !== '200' && json?.balance === undefined && json?.responseResult === undefined)) {
        return {
          ok: false,
          snapshot: baseSnapshot,
          errorBn: json?.responseResult || 'MiMSMS BD ব্যালেন্স যাচাই ব্যর্থ হয়েছে।',
        };
      }
      parsedBalance = parseNumericBalance(json?.balance ?? json?.responseResult);
    }

    const estimatedSmsRemaining =
      parsedBalance !== null && rate !== null && rate > 0
        ? Math.max(0, Math.floor(parsedBalance / rate))
        : null;

    return {
      ok: true,
      snapshot: {
        ...baseSnapshot,
        supportsBalanceApi: true,
        balanceBdt: parsedBalance,
        estimatedSmsRemaining,
        rawResponse: rawText.slice(0, 120),
      },
    };
  } catch (err: any) {
    return {
      ok: false,
      snapshot: baseSnapshot,
      errorBn: err?.message || 'গেটওয়ে ব্যালেন্স সার্ভারের সাথে সংযোগ ব্যর্থ হয়েছে।',
    };
  }
}

// ---------------------------------------------------------------------------
// 7. RAW SERVER-SIDE PROVIDER SMS SENDER (All keys strictly server-side!)
// ---------------------------------------------------------------------------

export async function sendRawProviderSms(params: {
  provider: SMSServiceProvider | string;
  apiKey: string;
  apiSecret?: string;
  senderId: string;
  apiUrl?: string;
  to: string;
  message: string;
  category?: string;
  idempotencyKey?: string;
  fetchImpl?: typeof fetch;
}): Promise<{
  ok: boolean;
  gatewayResponse: string;
  errorReasonBn?: string;
  externalMessageId?: string;
  isSandbox?: boolean;
}> {
  const doFetch = params.fetchImpl || fetch;
  const provider = String(params.provider || 'greenweb').toLowerCase();
  const key = String(params.apiKey || '').trim();
  const secret = String(params.apiSecret || '').trim();
  const sender = String(params.senderId || '').trim();
  const resolvedUrl = String(params.apiUrl || '').trim();

  const localPhone = normalizeBDPhoneComparable(params.to);
  const formattedPhone = localPhone.startsWith('01')
    ? `88${localPhone}`
    : String(params.to).replace(/\D/g, '');

  if (!formattedPhone) {
    return { ok: false, gatewayResponse: '', errorReasonBn: 'সঠিক মোবাইল নম্বর দেওয়া হয়নি।' };
  }
  if (!key && !resolvedUrl) {
    return {
      ok: false,
      gatewayResponse: '',
      errorReasonBn: 'SMS Gateway API Key বা এন্ডপয়েন্ট কনফিগার করা হয়নি।',
    };
  }

  try {
    if (provider === 'sendx_bd') {
      if (!key) {
        return { ok: false, gatewayResponse: '', errorReasonBn: 'SendX BD API Key কনফিগার করা হয়নি।' };
      }
      const recipientForSendx = localPhone.startsWith('01') ? localPhone : formattedPhone;
      const bodyPayload: Record<string, string> = {
        to: recipientForSendx,
        message: params.message,
      };
      if (sender && sender !== 'KenaX BD') {
        bodyPayload.sender_id = sender;
      }
      if (params.category) {
        bodyPayload.category = String(params.category);
      }
      if (params.idempotencyKey) {
        bodyPayload.idempotency_key = String(params.idempotencyKey);
      }

      const r = await doFetch(buildSendxSafeUrl('/api/v1/sms/send'), {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${key}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify(bodyPayload),
        signal: AbortSignal.timeout(10000),
      });
      const json: any = await r.json().catch(() => null);
      const txt = json ? JSON.stringify(json) : await r.text().catch(() => '');
      const root = json?.data && typeof json.data === 'object' ? json.data : json;
      const explicitFail =
        json?.ok === false ||
        json?.success === false ||
        String(root?.status || json?.status || '').toLowerCase() === 'failed' ||
        String(root?.status || json?.status || '').toLowerCase() === 'error';
      const ok = r.ok && !explicitFail;
      const externalMessageId =
        String(
          root?.messageId ??
            root?.message_id ??
            root?.id ??
            json?.messageId ??
            json?.message_id ??
            json?.id ??
            ''
        ).trim() || undefined;
      const isSandbox = detectSendxSandboxMode(key, json) || detectSendxSandboxMode(key, root);
      const errMsg =
        (typeof json?.error === 'string' ? json.error : json?.error?.message) ||
        json?.message ||
        txt.slice(0, 140) ||
        `SendX BD HTTP ${r.status}`;

      return {
        ok,
        gatewayResponse: txt.slice(0, 180),
        errorReasonBn: ok ? undefined : errMsg,
        externalMessageId,
        isSandbox,
      };
    }

    if (provider === 'greenweb') {
      const u = new URL(resolvedUrl || 'https://api.greenweb.com.bd/api.php');
      u.searchParams.set('token', key);
      u.searchParams.set('to', formattedPhone);
      u.searchParams.set('message', params.message);
      const r = await doFetch(u.toString(), { method: 'GET', signal: AbortSignal.timeout(8000) });
      const txt = await r.text().catch(() => '');
      const lower = txt.toLowerCase();
      const ok =
        r.ok &&
        !lower.includes('error') &&
        !lower.includes('invalid') &&
        !lower.includes('insufficient');
      return {
        ok,
        gatewayResponse: txt.slice(0, 180),
        errorReasonBn: ok ? undefined : txt.slice(0, 140) || `Greenweb HTTP ${r.status}`,
      };
    }

    if (provider === 'bulksmsbd') {
      const u = new URL(resolvedUrl || 'http://bulksmsbd.net/api/smsapi');
      u.searchParams.set('api_key', key);
      u.searchParams.set('type', 'text');
      u.searchParams.set('number', formattedPhone);
      u.searchParams.set('senderid', sender);
      u.searchParams.set('message', params.message);
      const r = await doFetch(u.toString(), { method: 'GET', signal: AbortSignal.timeout(8000) });
      const json: any = await r.json().catch(() => ({}));
      const txt = JSON.stringify(json);
      const ok = r.ok && (json?.response_code === 202 || String(json?.success_message || '').length > 0);
      return {
        ok,
        gatewayResponse: txt.slice(0, 180),
        errorReasonBn: ok ? undefined : json?.error_message || `Bulk SMS BD HTTP ${r.status}`,
      };
    }

    if (provider === 'mimsms') {
      const endpoint = resolvedUrl || 'https://api.mimsms.com/api/SmsSending/SMS';
      const r = await doFetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ApiKey: key,
          SenderName: sender,
          TransactionType: 'T',
          MobileNumber: formattedPhone,
          Message: params.message,
        }),
        signal: AbortSignal.timeout(8000),
      });
      const json: any = await r.json().catch(() => ({}));
      const ok = r.ok && (json?.statusCode === '200' || json?.status === 'Success');
      return {
        ok,
        gatewayResponse: JSON.stringify(json).slice(0, 180),
        errorReasonBn: ok ? undefined : json?.responseResult || `MiMSMS HTTP ${r.status}`,
      };
    }

    if (provider === 'reve') {
      const u = new URL(resolvedUrl || 'https://smpp.revesms.com:7790/sendtext');
      u.searchParams.set('apikey', key);
      if (secret) u.searchParams.set('secretkey', secret);
      u.searchParams.set('callerID', sender);
      u.searchParams.set('toUser', formattedPhone);
      u.searchParams.set('messageContent', params.message);
      const r = await doFetch(u.toString(), { method: 'GET', signal: AbortSignal.timeout(8000) });
      const txt = await r.text().catch(() => '');
      const ok = r.ok && (txt.includes('"Status":"0"') || txt.toLowerCase().includes('acceptd') || !txt.toLowerCase().includes('error'));
      return {
        ok,
        gatewayResponse: txt.slice(0, 180),
        errorReasonBn: ok ? undefined : txt.slice(0, 140) || `REVE SMS HTTP ${r.status}`,
      };
    }

    // Custom gateway
    if (!resolvedUrl) {
      return { ok: false, gatewayResponse: '', errorReasonBn: 'কাস্টম গেটওয়ে URL সেট করা নেই।' };
    }
    const r = await doFetch(resolvedUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(key ? { Authorization: `Bearer ${key}`, 'X-API-Key': key } : {}),
      },
      body: JSON.stringify({
        to: formattedPhone,
        senderId: sender,
        message: params.message,
      }),
      signal: AbortSignal.timeout(8000),
    });
    const txt = await r.text().catch(() => '');
    return {
      ok: r.ok,
      gatewayResponse: txt.slice(0, 180),
      errorReasonBn: r.ok ? undefined : txt.slice(0, 140) || `Custom Gateway HTTP ${r.status}`,
    };
  } catch (err: any) {
    return {
      ok: false,
      gatewayResponse: '',
      errorReasonBn: err?.message || 'SMS গেটওয়ে নেটওয়ার্ক ত্রুটি।',
    };
  }
}
