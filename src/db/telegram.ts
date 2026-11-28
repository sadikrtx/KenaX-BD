import fs from 'fs';
import path from 'path';
import type {
  ScheduledTelegramBroadcast,
  TelegramBotSettings,
  TelegramEventType,
  TelegramLog,
  TelegramLogRetentionConfig,
  TelegramPermissionsConfig,
  TelegramRetryQueueItem,
} from '../types/index.ts';
import {
  computeRetryBackoffMs,
  DEFAULT_TELEGRAM_PERMISSIONS,
  maskTelegramDestination,
} from '../lib/telegramAutomationHelpers.ts';

const DEFAULT_DATA_DIR = path.join(process.cwd(), 'data');
const TELEGRAM_SETTINGS_FILENAME = 'server_telegram_settings.json';
const TELEGRAM_LOGS_FILENAME = 'server_telegram_logs.json';
const TELEGRAM_LOG_RETENTION_FILENAME = 'server_telegram_log_config.json';
const TELEGRAM_PERMISSIONS_FILENAME = 'server_telegram_permissions.json';
const TELEGRAM_DEDUPE_FILENAME = 'server_telegram_dedupe.json';
const TELEGRAM_QUIET_QUEUE_FILENAME = 'server_telegram_quiet_queue.json';
const TELEGRAM_RETRY_QUEUE_FILENAME = 'server_telegram_retry_queue.json';
const TELEGRAM_BROADCASTS_FILENAME = 'server_telegram_broadcasts.json';
const TELEGRAM_HEALTH_FILENAME = 'server_telegram_health.json';
const TELEGRAM_UNDO_FILENAME = 'server_telegram_undo_tokens.json';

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
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf-8');
}

function stripLegacyMiniAppFields<T extends Record<string, any>>(obj: T): T {
  const cleaned = { ...obj };
  delete cleaned.telegramMiniAppEnabled;
  delete cleaned.telegramMiniAppButtonTitle;
  delete cleaned.telegramMiniAppAutoFill;
  delete cleaned.telegramMiniAppHaptics;
  delete cleaned.telegramMiniAppThemeSync;
  delete cleaned.telegramMiniAppTrackOrderButton;
  return cleaned;
}

// ---------------------------------------------------------------------------
// 1. TELEGRAM BOT SETTINGS (Migrates stored fields, strips Mini App keys)
// ---------------------------------------------------------------------------

export function getServerTelegramSettings(dataDir = DEFAULT_DATA_DIR): Partial<TelegramBotSettings> | null {
  try {
    ensureDir(dataDir);
    const filePath = path.join(dataDir, TELEGRAM_SETTINGS_FILENAME);
    if (!fs.existsSync(filePath)) return null;
    const raw = fs.readFileSync(filePath, 'utf-8');
    if (!raw.trim()) return null;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') {
      return stripLegacyMiniAppFields(parsed);
    }
  } catch (err) {
    console.warn('[Server Telegram DB] Failed reading settings:', err);
  }
  return null;
}

export function saveServerTelegramSettings(
  settings: Partial<TelegramBotSettings>,
  dataDir = DEFAULT_DATA_DIR
): Partial<TelegramBotSettings> {
  ensureDir(dataDir);
  const existing = getServerTelegramSettings(dataDir) || {};
  const merged = stripLegacyMiniAppFields({
    ...existing,
    ...settings,
    templates: {
      ...(existing.templates || {}),
      ...(settings.templates || {}),
    } as any,
    ...(existing.customerNotifyStatuses || settings.customerNotifyStatuses
      ? {
          customerNotifyStatuses: {
            confirmed: true,
            processing: true,
            picked: true,
            shipped: true,
            delivered: true,
            cancelled: true,
            refunded: true,
            ...(existing.customerNotifyStatuses || {}),
            ...(settings.customerNotifyStatuses || {}),
          },
        }
      : {}),
  }) as Partial<TelegramBotSettings>;
  // Never store a plaintext botToken inside the general settings JSON if empty or masked;
  // Integration Vault is the single source of truth for botToken.
  if (typeof merged.botToken === 'string' && merged.botToken.includes('••')) {
    merged.botToken = '';
  }
  const filePath = path.join(dataDir, TELEGRAM_SETTINGS_FILENAME);
  writeJsonFile(filePath, merged);
  return merged;
}

// ---------------------------------------------------------------------------
// 2. DISPATCH LOGS + RETENTION (Honest lazy expiry + manual delete)
// ---------------------------------------------------------------------------

export const DEFAULT_TELEGRAM_LOG_RETENTION: TelegramLogRetentionConfig = {
  autoDeleteEnabled: false,
  retentionDays: 14,
  lastCleanupAt: null,
  lastDeletedCount: 0,
};

export function getTelegramLogRetentionConfig(dataDir = DEFAULT_DATA_DIR): TelegramLogRetentionConfig {
  const filePath = path.join(dataDir, TELEGRAM_LOG_RETENTION_FILENAME);
  const stored = readJsonFile<Partial<TelegramLogRetentionConfig>>(filePath, {});
  const validDays = [3, 7, 14, 30].includes(Number(stored.retentionDays))
    ? (Number(stored.retentionDays) as 3 | 7 | 14 | 30)
    : 14;
  return {
    autoDeleteEnabled: Boolean(stored.autoDeleteEnabled),
    retentionDays: validDays,
    lastCleanupAt: stored.lastCleanupAt || null,
    lastDeletedCount: Number(stored.lastDeletedCount || 0),
  };
}

export function saveTelegramLogRetentionConfig(
  patch: Partial<TelegramLogRetentionConfig>,
  dataDir = DEFAULT_DATA_DIR
): TelegramLogRetentionConfig {
  const current = getTelegramLogRetentionConfig(dataDir);
  const nextDays = [3, 7, 14, 30].includes(Number(patch.retentionDays))
    ? (Number(patch.retentionDays) as 3 | 7 | 14 | 30)
    : current.retentionDays;
  const next: TelegramLogRetentionConfig = {
    autoDeleteEnabled:
      typeof patch.autoDeleteEnabled === 'boolean'
        ? patch.autoDeleteEnabled
        : current.autoDeleteEnabled,
    retentionDays: nextDays,
    lastCleanupAt: patch.lastCleanupAt !== undefined ? patch.lastCleanupAt : current.lastCleanupAt,
    lastDeletedCount:
      patch.lastDeletedCount !== undefined ? patch.lastDeletedCount : current.lastDeletedCount,
  };
  writeJsonFile(path.join(dataDir, TELEGRAM_LOG_RETENTION_FILENAME), next);
  return next;
}

export function getServerTelegramLogs(limitCount = 200, dataDir = DEFAULT_DATA_DIR): TelegramLog[] {
  try {
    ensureDir(dataDir);
    const filePath = path.join(dataDir, TELEGRAM_LOGS_FILENAME);
    const parsed = readJsonFile<TelegramLog[]>(filePath, []);
    if (Array.isArray(parsed)) {
      return parsed.slice(0, limitCount);
    }
  } catch (err) {
    console.warn('[Server Telegram DB] Failed reading logs:', err);
  }
  return [];
}

export function appendServerTelegramLog(
  log: Omit<TelegramLog, 'id' | 'timestamp'> & { id?: string; timestamp?: string },
  dataDir = DEFAULT_DATA_DIR
): TelegramLog {
  const entry: TelegramLog = {
    id: log.id || `tg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    timestamp: log.timestamp || new Date().toISOString(),
    eventType: log.eventType,
    recipientChatId: maskTelegramDestination(log.recipientChatId),
    maskedDestination: log.maskedDestination || maskTelegramDestination(log.recipientChatId),
    recipientType: log.recipientType,
    recipientName: log.recipientName,
    orderId: log.orderId,
    status: log.status,
    errorMessage: log.errorMessage,
    messagePreview: String(log.messagePreview || '').slice(0, 260),
    isTest: Boolean(log.isTest),
    retryCount: Number(log.retryCount || 0),
    nextRetryAt: log.nextRetryAt || null,
    queuedReason: log.queuedReason,
    pinnedMessageId: log.pinnedMessageId,
  };

  try {
    const existing = getServerTelegramLogs(1000, dataDir);
    const updated = [entry, ...existing.filter((x) => x.id !== entry.id)].slice(0, 500);
    writeJsonFile(path.join(dataDir, TELEGRAM_LOGS_FILENAME), updated);
  } catch (err) {
    console.error('[Server Telegram DB] Failed appending log:', err);
  }
  return entry;
}

export function saveServerTelegramLog(
  log: Omit<TelegramLog, 'id' | 'timestamp'> & { id?: string; timestamp?: string },
  dataDir = DEFAULT_DATA_DIR
): TelegramLog {
  return appendServerTelegramLog(log, dataDir);
}

export async function testServerTelegramBotToken(
  token: string
): Promise<{ success: boolean; bot?: any; error?: string }> {
  const clean = String(token || '').trim();
  if (!clean) return { success: false, error: 'Bot token is required' };
  try {
    const resp = await fetch(`https://api.telegram.org/bot${clean}/getMe`, {
      method: 'GET',
      signal: AbortSignal.timeout(8000),
    });
    const data: any = await resp.json().catch(() => ({}));
    if (resp.ok && data?.ok && data?.result) {
      return { success: true, bot: data.result };
    }
    return { success: false, error: data?.description || `HTTP ${resp.status}` };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Telegram API connection failed' };
  }
}

export function runTelegramLogRetentionCleanup(
  nowMs = Date.now(),
  dataDir = DEFAULT_DATA_DIR
): { deletedCount: number; remainingCount: number; ran: boolean; config: TelegramLogRetentionConfig } {
  const cfg = getTelegramLogRetentionConfig(dataDir);
  const all = getServerTelegramLogs(1000, dataDir);
  if (!cfg.autoDeleteEnabled) {
    return { deletedCount: 0, remainingCount: all.length, ran: false, config: cfg };
  }
  const cutoffMs = nowMs - cfg.retentionDays * 24 * 60 * 60 * 1000;
  const kept = all.filter((entry) => {
    const ts = new Date(entry.timestamp).getTime();
    return !Number.isFinite(ts) || ts >= cutoffMs;
  });
  const deletedCount = all.length - kept.length;
  if (deletedCount > 0) {
    writeJsonFile(path.join(dataDir, TELEGRAM_LOGS_FILENAME), kept);
  }
  const updatedCfg = saveTelegramLogRetentionConfig(
    { lastCleanupAt: new Date(nowMs).toISOString(), lastDeletedCount: deletedCount },
    dataDir
  );
  return { deletedCount, remainingCount: kept.length, ran: true, config: updatedCfg };
}

export function deleteTelegramLogsByIds(ids: string[], dataDir = DEFAULT_DATA_DIR): number {
  const idSet = new Set(ids);
  if (idSet.size === 0) return 0;
  const existing = getServerTelegramLogs(1000, dataDir);
  const kept = existing.filter((x) => !idSet.has(x.id));
  const deleted = existing.length - kept.length;
  writeJsonFile(path.join(dataDir, TELEGRAM_LOGS_FILENAME), kept);
  return deleted;
}

export function clearAllTelegramLogs(dataDir = DEFAULT_DATA_DIR): number {
  const existing = getServerTelegramLogs(1000, dataDir);
  writeJsonFile(path.join(dataDir, TELEGRAM_LOGS_FILENAME), []);
  return existing.length;
}

// ---------------------------------------------------------------------------
// 3. TELEGRAM PERMISSIONS STORE (ALL 10 TOGGLES DEFAULT OFF!)
// ---------------------------------------------------------------------------

export function getTelegramPermissionsFromStore(
  dataDir = DEFAULT_DATA_DIR
): TelegramPermissionsConfig {
  const filePath = path.join(dataDir, TELEGRAM_PERMISSIONS_FILENAME);
  const stored = readJsonFile<Partial<TelegramPermissionsConfig>>(filePath, {});
  return {
    ...DEFAULT_TELEGRAM_PERMISSIONS,
    viewOrders: Boolean(stored.viewOrders),
    viewTodaySales: Boolean(stored.viewTodaySales),
    viewStock: Boolean(stored.viewStock),
    statusConfirm: Boolean(stored.statusConfirm),
    statusPacked: Boolean(stored.statusPacked),
    statusShipped: Boolean(stored.statusShipped),
    statusDeliveredPayment: Boolean(stored.statusDeliveredPayment),
    statusCancel: Boolean(stored.statusCancel),
    channelBroadcast: Boolean(stored.channelBroadcast),
    testSend: Boolean(stored.testSend),
    updatedAt: stored.updatedAt,
    updatedBy: stored.updatedBy,
  };
}

export function saveTelegramPermissionsToStore(
  patch: Partial<TelegramPermissionsConfig>,
  updatedBy = 'Admin',
  dataDir = DEFAULT_DATA_DIR
): TelegramPermissionsConfig {
  const current = getTelegramPermissionsFromStore(dataDir);
  const next: TelegramPermissionsConfig = {
    viewOrders: typeof patch.viewOrders === 'boolean' ? patch.viewOrders : current.viewOrders,
    viewTodaySales:
      typeof patch.viewTodaySales === 'boolean' ? patch.viewTodaySales : current.viewTodaySales,
    viewStock: typeof patch.viewStock === 'boolean' ? patch.viewStock : current.viewStock,
    statusConfirm:
      typeof patch.statusConfirm === 'boolean' ? patch.statusConfirm : current.statusConfirm,
    statusPacked:
      typeof patch.statusPacked === 'boolean' ? patch.statusPacked : current.statusPacked,
    statusShipped:
      typeof patch.statusShipped === 'boolean' ? patch.statusShipped : current.statusShipped,
    statusDeliveredPayment:
      typeof patch.statusDeliveredPayment === 'boolean'
        ? patch.statusDeliveredPayment
        : current.statusDeliveredPayment,
    statusCancel:
      typeof patch.statusCancel === 'boolean' ? patch.statusCancel : current.statusCancel,
    channelBroadcast:
      typeof patch.channelBroadcast === 'boolean'
        ? patch.channelBroadcast
        : current.channelBroadcast,
    testSend: typeof patch.testSend === 'boolean' ? patch.testSend : current.testSend,
    updatedAt: new Date().toISOString(),
    updatedBy,
  };
  writeJsonFile(path.join(dataDir, TELEGRAM_PERMISSIONS_FILENAME), next);
  return next;
}

// ---------------------------------------------------------------------------
// 4. DEDUPE LEDGER (Same orderId + eventType never dispatches twice)
// ---------------------------------------------------------------------------

export function makeTelegramDedupeKey(orderId: string, eventType: string): string {
  return `${String(orderId || '').trim().toUpperCase()}::${String(eventType || '').trim()}`;
}

export function hasTelegramDispatchedOrderEvent(
  orderId: string,
  eventType: string,
  dataDir = DEFAULT_DATA_DIR
): boolean {
  if (!orderId || !eventType) return false;
  const map = readJsonFile<Record<string, string>>(path.join(dataDir, TELEGRAM_DEDUPE_FILENAME), {});
  return Boolean(map[makeTelegramDedupeKey(orderId, eventType)]);
}

export function markTelegramDispatchedOrderEvent(
  orderId: string,
  eventType: string,
  dataDir = DEFAULT_DATA_DIR
): void {
  if (!orderId || !eventType) return;
  const filePath = path.join(dataDir, TELEGRAM_DEDUPE_FILENAME);
  const map = readJsonFile<Record<string, string>>(filePath, {});
  map[makeTelegramDedupeKey(orderId, eventType)] = new Date().toISOString();
  // Keep latest 1000 dedupe keys bounded
  const keys = Object.keys(map);
  if (keys.length > 1000) {
    keys.slice(0, keys.length - 1000).forEach((k) => delete map[k]);
  }
  writeJsonFile(filePath, map);
}

// ---------------------------------------------------------------------------
// 5. CONSECUTIVE FAILURE COUNTER -> ALERT CENTER WARNING
// ---------------------------------------------------------------------------

export interface TelegramHealthState {
  consecutiveFailures: number;
  lastError?: string | null;
  lastFailureAt?: string | null;
  lastSuccessAt?: string | null;
  lastWarningPostedAt?: string | null;
}

export function getTelegramHealthState(dataDir = DEFAULT_DATA_DIR): TelegramHealthState {
  return readJsonFile<TelegramHealthState>(path.join(dataDir, TELEGRAM_HEALTH_FILENAME), {
    consecutiveFailures: 0,
    lastError: null,
    lastFailureAt: null,
    lastSuccessAt: null,
    lastWarningPostedAt: null,
  });
}

export function recordTelegramDispatchOutcome(params: {
  ok: boolean;
  errorMessage?: string;
  threshold?: number;
  onWarningThresholdReached?: (consecutiveCount: number, lastError: string) => void;
  dataDir?: string;
}): { state: TelegramHealthState; warningTriggered: boolean } {
  const dir = params.dataDir || DEFAULT_DATA_DIR;
  const threshold = Math.max(1, Number(params.threshold || 3));
  const current = getTelegramHealthState(dir);
  const nowIso = new Date().toISOString();

  if (params.ok) {
    const next: TelegramHealthState = {
      ...current,
      consecutiveFailures: 0,
      lastError: null,
      lastSuccessAt: nowIso,
    };
    writeJsonFile(path.join(dir, TELEGRAM_HEALTH_FILENAME), next);
    return { state: next, warningTriggered: false };
  }

  const nextCount = current.consecutiveFailures + 1;
  const errText = params.errorMessage || 'Telegram ডিসপ্যাচ ব্যর্থ';
  const shouldWarn = nextCount === threshold || (nextCount > threshold && nextCount % threshold === 0);
  const next: TelegramHealthState = {
    ...current,
    consecutiveFailures: nextCount,
    lastError: errText,
    lastFailureAt: nowIso,
    lastWarningPostedAt: shouldWarn ? nowIso : current.lastWarningPostedAt,
  };
  writeJsonFile(path.join(dir, TELEGRAM_HEALTH_FILENAME), next);

  if (shouldWarn && params.onWarningThresholdReached) {
    params.onWarningThresholdReached(nextCount, errText);
  }
  return { state: next, warningTriggered: shouldWarn };
}

// ---------------------------------------------------------------------------
// 6. QUIET HOURS HELD QUEUE
// ---------------------------------------------------------------------------

export interface HeldQuietTelegramAlert {
  id: string;
  eventType: TelegramEventType;
  recipientChatId: string;
  text: string;
  orderId?: string;
  heldAt: string;
}

export function getQuietTelegramQueue(dataDir = DEFAULT_DATA_DIR): HeldQuietTelegramAlert[] {
  return readJsonFile<HeldQuietTelegramAlert[]>(path.join(dataDir, TELEGRAM_QUIET_QUEUE_FILENAME), []);
}

export function enqueueQuietTelegramAlert(
  item: Omit<HeldQuietTelegramAlert, 'id' | 'heldAt'>,
  dataDir = DEFAULT_DATA_DIR
): HeldQuietTelegramAlert {
  const queue = getQuietTelegramQueue(dataDir);
  const entry: HeldQuietTelegramAlert = {
    ...item,
    id: `quiet_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    heldAt: new Date().toISOString(),
  };
  queue.push(entry);
  writeJsonFile(path.join(dataDir, TELEGRAM_QUIET_QUEUE_FILENAME), queue.slice(-200));
  return entry;
}

export function drainQuietTelegramQueue(dataDir = DEFAULT_DATA_DIR): HeldQuietTelegramAlert[] {
  const queue = getQuietTelegramQueue(dataDir);
  writeJsonFile(path.join(dataDir, TELEGRAM_QUIET_QUEUE_FILENAME), []);
  return queue;
}

// ---------------------------------------------------------------------------
// 7. RETRY QUEUE (2m -> 10m -> 30m Exponential Backoff)
// ---------------------------------------------------------------------------

export function getTelegramRetryQueue(dataDir = DEFAULT_DATA_DIR): TelegramRetryQueueItem[] {
  return readJsonFile<TelegramRetryQueueItem[]>(path.join(dataDir, TELEGRAM_RETRY_QUEUE_FILENAME), []);
}

export function enqueueTelegramRetryItem(
  item: Omit<TelegramRetryQueueItem, 'id' | 'attempts' | 'maxAttempts' | 'nextRetryAt' | 'createdAt'>,
  nowMs = Date.now(),
  dataDir = DEFAULT_DATA_DIR
): TelegramRetryQueueItem {
  const queue = getTelegramRetryQueue(dataDir);
  const entry: TelegramRetryQueueItem = {
    ...item,
    id: `retry_${nowMs}_${Math.random().toString(36).slice(2, 6)}`,
    attempts: 1,
    maxAttempts: 4,
    nextRetryAt: new Date(nowMs + computeRetryBackoffMs(1)).toISOString(),
    createdAt: new Date(nowMs).toISOString(),
  };
  queue.push(entry);
  writeJsonFile(path.join(dataDir, TELEGRAM_RETRY_QUEUE_FILENAME), queue.slice(-200));
  return entry;
}

export function saveTelegramRetryQueue(
  items: TelegramRetryQueueItem[],
  dataDir = DEFAULT_DATA_DIR
): void {
  writeJsonFile(path.join(dataDir, TELEGRAM_RETRY_QUEUE_FILENAME), items);
}

// ---------------------------------------------------------------------------
// 8. SCHEDULED + OWNER-APPROVAL CHANNEL BROADCASTS
// ---------------------------------------------------------------------------

export function getScheduledTelegramBroadcasts(
  dataDir = DEFAULT_DATA_DIR
): ScheduledTelegramBroadcast[] {
  return readJsonFile<ScheduledTelegramBroadcast[]>(
    path.join(dataDir, TELEGRAM_BROADCASTS_FILENAME),
    []
  );
}

export function createTelegramBroadcastDraft(
  draft: Omit<ScheduledTelegramBroadcast, 'id' | 'status' | 'createdAt'>,
  dataDir = DEFAULT_DATA_DIR
): ScheduledTelegramBroadcast {
  const list = getScheduledTelegramBroadcasts(dataDir);
  const entry: ScheduledTelegramBroadcast = {
    ...draft,
    id: `bcast_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    status: 'pending_owner_approval',
    createdAt: new Date().toISOString(),
  };
  list.unshift(entry);
  writeJsonFile(path.join(dataDir, TELEGRAM_BROADCASTS_FILENAME), list.slice(0, 100));
  return entry;
}

export function updateScheduledTelegramBroadcast(
  id: string,
  patch: Partial<ScheduledTelegramBroadcast>,
  dataDir = DEFAULT_DATA_DIR
): ScheduledTelegramBroadcast | null {
  const list = getScheduledTelegramBroadcasts(dataDir);
  const idx = list.findIndex((b) => b.id === id);
  if (idx < 0) return null;
  const updated: ScheduledTelegramBroadcast = { ...list[idx], ...patch };
  list[idx] = updated;
  writeJsonFile(path.join(dataDir, TELEGRAM_BROADCASTS_FILENAME), list);
  return updated;
}

// ---------------------------------------------------------------------------
// 9. OWNER UNDO TOKENS (5-Minute Window, Super Admin Only)
// ---------------------------------------------------------------------------

export interface TelegramUndoTokenRecord {
  token: string;
  orderId: string;
  previousStage: string;
  newStage: string;
  createdByChatId: string;
  expiresAtMs: number;
  used: boolean;
}

export function createTelegramUndoToken(
  params: {
    orderId: string;
    previousStage: string;
    newStage: string;
    createdByChatId: string;
    ttlMs?: number;
  },
  nowMs = Date.now(),
  dataDir = DEFAULT_DATA_DIR
): TelegramUndoTokenRecord {
  const filePath = path.join(dataDir, TELEGRAM_UNDO_FILENAME);
  const list = readJsonFile<TelegramUndoTokenRecord[]>(filePath, []).filter(
    (x) => !x.used && x.expiresAtMs > nowMs
  );
  const rec: TelegramUndoTokenRecord = {
    token: `undo_${nowMs.toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    orderId: params.orderId,
    previousStage: params.previousStage,
    newStage: params.newStage,
    createdByChatId: params.createdByChatId,
    expiresAtMs: nowMs + (params.ttlMs || 5 * 60 * 1000),
    used: false,
  };
  list.push(rec);
  writeJsonFile(filePath, list.slice(-100));
  return rec;
}

export function consumeTelegramUndoToken(
  token: string,
  nowMs = Date.now(),
  dataDir = DEFAULT_DATA_DIR
): { ok: boolean; record?: TelegramUndoTokenRecord; reasonBn?: string } {
  const filePath = path.join(dataDir, TELEGRAM_UNDO_FILENAME);
  const list = readJsonFile<TelegramUndoTokenRecord[]>(filePath, []);
  const idx = list.findIndex((x) => x.token === token);
  if (idx < 0) {
    return { ok: false, reasonBn: 'ফিরিয়ে নেওয়ার সময় শেষ অথবা টোকেন পাওয়া যায়নি।' };
  }
  const rec = list[idx];
  if (rec.used) {
    return { ok: false, reasonBn: 'এই পরিবর্তনটি ইতিমধ্যেই ফিরিয়ে নেওয়া হয়েছে।' };
  }
  if (nowMs > rec.expiresAtMs) {
    return { ok: false, reasonBn: 'ফিরিয়ে নেওয়ার ৫ মিনিটের সময়সীমা শেষ হয়ে গেছে।' };
  }
  list[idx] = { ...rec, used: true };
  writeJsonFile(filePath, list);
  return { ok: true, record: rec };
}

// ---------------------------------------------------------------------------
// 10. SERVER-SIDE RAW TELEGRAM API DISPATCHER (Uses Integration Vault Token!)
// ---------------------------------------------------------------------------

export async function dispatchTelegramMessageFromServer(params: {
  botToken: string;
  chatId: string;
  text: string;
  parseMode?: 'HTML' | 'Markdown';
  replyMarkup?: any;
  photoUrl?: string;
  pinMessage?: boolean;
  fetchImpl?: typeof fetch;
}): Promise<{ ok: boolean; messageId?: number; pinned?: boolean; error?: string }> {
  const { botToken, chatId, text, parseMode = 'HTML', replyMarkup, photoUrl, pinMessage } = params;
  const doFetch = params.fetchImpl || fetch;

  if (!botToken || !chatId) {
    return { ok: false, error: 'Missing botToken or chatId' };
  }

  try {
    let url = `https://api.telegram.org/bot${botToken}/sendMessage`;
    let payload: Record<string, any> = {
      chat_id: chatId,
      text,
      parse_mode: parseMode,
      disable_web_page_preview: true,
    };

    if (photoUrl && /^https?:\/\//i.test(photoUrl)) {
      url = `https://api.telegram.org/bot${botToken}/sendPhoto`;
      payload = {
        chat_id: chatId,
        photo: photoUrl,
        caption: text.slice(0, 1020),
        parse_mode: parseMode,
      };
    }

    if (replyMarkup) {
      payload.reply_markup = replyMarkup;
    }

    const res = await doFetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });

    const data: any = await res.json().catch(() => ({}));
    if (res.ok && data?.ok) {
      const messageId: number | undefined = data.result?.message_id;
      let pinned = false;
      if (pinMessage && messageId) {
        try {
          const pinRes = await doFetch(`https://api.telegram.org/bot${botToken}/pinChatMessage`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              chat_id: chatId,
              message_id: messageId,
              disable_notification: false,
            }),
          });
          const pinJson: any = await pinRes.json().catch(() => ({}));
          pinned = Boolean(pinRes.ok && pinJson?.ok);
        } catch {
          pinned = false;
        }
      }
      return { ok: true, messageId, pinned };
    }
    return { ok: false, error: data?.description || `HTTP ${res.status}` };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Network error calling Telegram API' };
  }
}

export async function dispatchTelegramOrderNotificationFromServer(
  order: any,
  botToken?: string,
  integrationDestinations?: { superAdminChatId?: string; adminChatIds?: string[]; moderatorChatIds?: string[] }
): Promise<{ sent: number; failed: number }> {
  const settings = getServerTelegramSettings();
  const effectiveToken = botToken || settings?.botToken || process.env.TELEGRAM_BOT_TOKEN || '';
  if (!settings || !effectiveToken || !settings.enabled) {
    return { sent: 0, failed: 0 };
  }

  const chatTargets = new Set<string>();
  const superId = integrationDestinations?.superAdminChatId || settings.superAdminChatId;
  const adminIds = integrationDestinations?.adminChatIds || settings.adminChatIds || [];
  const modIds = integrationDestinations?.moderatorChatIds || settings.moderatorChatIds || [];

  if (settings.notifyAdminOnNewOrder) {
    if (superId) chatTargets.add(superId);
    adminIds.forEach((id) => id && chatTargets.add(id));
  }
  if (settings.notifyStaffOnNewOrder) {
    modIds.forEach((id) => id && chatTargets.add(id));
  }

  if (chatTargets.size === 0) return { sent: 0, failed: 0 };

  const orderId = String(order.id || '');
  if (orderId && hasTelegramDispatchedOrderEvent(orderId, 'admin_new_order')) {
    return { sent: 0, failed: 0 };
  }

  const itemsText = Array.isArray(order.items)
    ? order.items
        .map(
          (i: any, idx: number) =>
            `${idx + 1}. ${i.name}${i.selectedVariant ? ` (${i.selectedVariant})` : ''} × ${i.quantity || 1} = ৳${(Number(i.price || 0) * Number(i.quantity || 1)).toLocaleString()}`
        )
        .join('\n')
    : 'N/A';

  const firstPhoto =
    settings.newOrderSendProductPhoto !== false && Array.isArray(order.items)
      ? order.items.map((i: any) => String(i.image || '').trim()).find((u: string) => /^https?:\/\//i.test(u))
      : undefined;

  const message =
    `🛍️ <b>নতুন অর্ডার এসেছে — KenaX BD</b>\n` +
    `━━━━━━━━━━━━━━━━━━\n` +
    `অর্ডার নম্বর: <b>#${orderId}</b>\n` +
    `কাস্টমার: <b>${order.customerName || 'কাস্টমার'}</b>\n` +
    `ফোন: ${order.customerMobile || order.deliveryMobile || 'N/A'}\n` +
    `পণ্য:\n${itemsText}\n` +
    `মোট: <b>৳${Number(order.total || 0).toLocaleString()}</b>`;

  let sent = 0;
  let failed = 0;

  for (const chatId of chatTargets) {
    const res = await dispatchTelegramMessageFromServer({
      botToken: effectiveToken,
      chatId,
      text: message,
      photoUrl: firstPhoto,
    });
    if (res.ok) sent++;
    else failed++;

    appendServerTelegramLog({
      eventType: 'admin_new_order',
      recipientChatId: chatId,
      recipientType: chatId === superId ? 'super_admin' : 'admin',
      orderId,
      status: res.ok ? 'sent' : 'failed',
      errorMessage: res.error,
      messagePreview: message.replace(/<[^>]+>/g, '').slice(0, 180),
    });
  }

  if (sent > 0 && orderId) {
    markTelegramDispatchedOrderEvent(orderId, 'admin_new_order');
  }

  return { sent, failed };
}
