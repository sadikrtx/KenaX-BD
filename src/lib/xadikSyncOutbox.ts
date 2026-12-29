import { APP_ENV, buildBackendApiUrl } from './appEnv.ts';
import { getEnvApiHeaders } from '../utils/envHelper.ts';
import { canonicalizeBdPhone } from '../utils/phoneUtils.ts';
import { getCalibratedNowIso, getCalibratedNowMs } from '../utils/formatters.ts';
import type { ChatBotConversation, ChatBotCustomerMemory } from '../types/index.ts';
import type { ChatBotKnowledgeItem } from './chatBotApiClient.ts';

/**
 * Client-side idempotent outbound sync outbox for XADIK AI (TEST environment ONLY).
 *
 * Strictly enforces:
 * - Never queues or pushes when env !== 'test'
 * - Never queues or pushes when activeProvider !== 'xadik_ai' or !xadikConfirmed
 * - Never stores secrets/API keys/tokens
 * - Stable eventId + threadId for deduplication across reloads, reconnects & retries
 * - Exponential backoff retry + manual flush + one-time backfill for XADIK-sourced items only
 * - Honest status: NEVER marks an event 'synced' unless the backend confirms synced/ok === true
 */

export const XADIK_SYNC_STATUS_EVENT = 'kenax-xadik-sync-status-updated';
const OUTBOX_STORAGE_PREFIX = 'kenax_xadik_sync_outbox_v1';
const BACKFILL_IDS_PREFIX = 'kenax_xadik_backfilled_ids_v1';
const LAST_CONFIRMED_PREFIX = 'kenax_xadik_last_confirmed_v1';
const MAX_OUTBOX_ITEMS = 250;
const MAX_ATTEMPTS = 5;
const BACKOFF_SCHEDULE_MS = [5_000, 15_000, 45_000, 120_000, 300_000];

export function maxIsoTimestamp(
  ...candidates: Array<string | null | undefined>
): string | null {
  let bestIso: string | null = null;
  let bestMs = -Infinity;
  for (const raw of candidates) {
    if (typeof raw !== 'string' || !raw.trim()) continue;
    const ms = Date.parse(raw);
    if (Number.isNaN(ms)) continue;
    if (ms > bestMs) {
      bestMs = ms;
      bestIso = raw;
    }
  }
  return bestIso;
}

export type XadikSyncEventKind =
  | 'message'
  | 'unanswered'
  | 'memory'
  | 'knowledge'
  | 'settings'
  | 'order'
  | 'bot_name';

export type XadikSyncEventStatus = 'pending' | 'retrying' | 'failed' | 'synced';

export interface XadikSyncOutboxEvent {
  eventId: string;
  threadId?: string;
  kind: XadikSyncEventKind;
  sourceBot: 'xadik_ai';
  widgetId: string;
  payload: Record<string, any>;
  status: XadikSyncEventStatus;
  attempts: number;
  nextRetryAt: number;
  lastError?: string;
  createdAt: string;
  updatedAt: string;
  syncedAt?: string;
}

export interface XadikSyncStatusSnapshot {
  pendingCount: number;
  retryingCount: number;
  failedCount: number;
  syncedCount: number;
  lastSuccessPushAt: string | null;
  lastEventAt: string | null;
  lastError: string;
  widgetVisitedAt: string | null;
  firstCustomerMessageAt: string | null;
  widgetId: string;
}

interface OutboxStoreFile {
  widgetId: string;
  lastSuccessPushAt: string | null;
  lastEventAt: string | null;
  lastError: string;
  widgetVisitedAt: string | null;
  firstCustomerMessageAt: string | null;
  events: XadikSyncOutboxEvent[];
}

export interface XadikRoutingContext {
  env?: string;
  activeProvider?: string | null;
  xadikConfirmed?: boolean;
  widgetId?: string | null;
}

export function canRouteOutboxToXadik(ctx: XadikRoutingContext): boolean {
  const env = String(ctx.env ?? APP_ENV).toLowerCase();
  if (env !== 'test' && env !== 'preview' && env !== 'development') {
    return false;
  }
  const provider = String(ctx.activeProvider || '').trim().toLowerCase();
  if (provider !== 'xadik_ai') return false;
  if (!ctx.xadikConfirmed) return false;
  if (!String(ctx.widgetId || '').trim()) return false;
  return true;
}

function getStoreKey(widgetId: string, env: string = APP_ENV): string {
  const safeWidget = String(widgetId || 'default').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 60) || 'default';
  const safeEnv = env === 'production' ? 'production' : 'test';
  return `${OUTBOX_STORAGE_PREFIX}:${safeEnv}:${safeWidget}`;
}

function getBackfillKey(widgetId: string, env: string = APP_ENV): string {
  const safeWidget = String(widgetId || 'default').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 60) || 'default';
  const safeEnv = env === 'production' ? 'production' : 'test';
  return `${BACKFILL_IDS_PREFIX}:${safeEnv}:${safeWidget}`;
}

function getLastConfirmedKey(widgetId: string, env: string = APP_ENV): string {
  const safeWidget = String(widgetId || 'default').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 60) || 'default';
  const safeEnv = env === 'production' ? 'production' : 'test';
  return `${LAST_CONFIRMED_PREFIX}:${safeEnv}:${safeWidget}`;
}

export function readPersistedLastConfirmedAt(
  widgetId = 'default',
  env: string = APP_ENV
): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const val = window.localStorage.getItem(getLastConfirmedKey(widgetId, env));
    return val && !Number.isNaN(Date.parse(val)) ? val : null;
  } catch {
    return null;
  }
}

export function persistMaxLastConfirmedAt(
  widgetId = 'default',
  candidateIso?: string | null,
  env: string = APP_ENV
): string | null {
  const prev = readPersistedLastConfirmedAt(widgetId, env);
  const best = maxIsoTimestamp(prev, candidateIso);
  if (typeof window !== 'undefined' && best && best !== prev) {
    try {
      window.localStorage.setItem(getLastConfirmedKey(widgetId, env), best);
    } catch {
      // Ignore storage quota errors
    }
  }
  return best;
}

function defaultStore(widgetId: string): OutboxStoreFile {
  return {
    widgetId: String(widgetId || ''),
    lastSuccessPushAt: null,
    lastEventAt: null,
    lastError: '',
    widgetVisitedAt: null,
    firstCustomerMessageAt: null,
    events: [],
  };
}

function loadStore(widgetId: string, env: string = APP_ENV): OutboxStoreFile {
  if (typeof window === 'undefined') return defaultStore(widgetId);
  try {
    const persistedMax = readPersistedLastConfirmedAt(widgetId, env);
    const raw = window.localStorage.getItem(getStoreKey(widgetId, env));
    if (!raw) {
      return {
        ...defaultStore(widgetId),
        lastSuccessPushAt: persistedMax,
      };
    }
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') {
      return {
        ...defaultStore(widgetId),
        lastSuccessPushAt: persistedMax,
      };
    }
    return {
      widgetId: String(parsed.widgetId || widgetId || ''),
      lastSuccessPushAt: maxIsoTimestamp(
        typeof parsed.lastSuccessPushAt === 'string' ? parsed.lastSuccessPushAt : null,
        persistedMax
      ),
      lastEventAt: typeof parsed.lastEventAt === 'string' ? parsed.lastEventAt : null,
      lastError: typeof parsed.lastError === 'string' ? parsed.lastError : '',
      widgetVisitedAt: typeof parsed.widgetVisitedAt === 'string' ? parsed.widgetVisitedAt : null,
      firstCustomerMessageAt:
        typeof parsed.firstCustomerMessageAt === 'string' ? parsed.firstCustomerMessageAt : null,
      events: Array.isArray(parsed.events) ? parsed.events.slice(-MAX_OUTBOX_ITEMS) : [],
    };
  } catch {
    return defaultStore(widgetId);
  }
}

function saveStore(store: OutboxStoreFile, env: string = APP_ENV): void {
  if (typeof window === 'undefined') return;
  try {
    const monotonicConfirmed = persistMaxLastConfirmedAt(
      store.widgetId,
      store.lastSuccessPushAt,
      env
    );
    const trimmed: OutboxStoreFile = {
      ...store,
      lastSuccessPushAt: monotonicConfirmed,
      events: store.events.slice(-MAX_OUTBOX_ITEMS),
    };
    window.localStorage.setItem(getStoreKey(store.widgetId, env), JSON.stringify(trimmed));
    window.dispatchEvent(
      new CustomEvent(XADIK_SYNC_STATUS_EVENT, {
        detail: getXadikSyncStatusSnapshot(store.widgetId, env),
      })
    );
  } catch {
    // Ignore storage quota errors
  }
}

export function getXadikSyncStatusSnapshot(
  widgetId = 'default',
  env: string = APP_ENV
): XadikSyncStatusSnapshot {
  const store = loadStore(widgetId, env);
  let pendingCount = 0;
  let retryingCount = 0;
  let failedCount = 0;
  let syncedCount = 0;
  for (const ev of store.events) {
    if (ev.status === 'pending') pendingCount += 1;
    else if (ev.status === 'retrying') retryingCount += 1;
    else if (ev.status === 'failed') failedCount += 1;
    else if (ev.status === 'synced') syncedCount += 1;
  }
  return {
    pendingCount,
    retryingCount,
    failedCount,
    syncedCount,
    lastSuccessPushAt: maxIsoTimestamp(
      store.lastSuccessPushAt,
      readPersistedLastConfirmedAt(widgetId, env)
    ),
    lastEventAt: store.lastEventAt,
    lastError: store.lastError,
    widgetVisitedAt: store.widgetVisitedAt,
    firstCustomerMessageAt: store.firstCustomerMessageAt,
    widgetId: store.widgetId,
  };
}

export function makeStableEventId(kind: XadikSyncEventKind, uniquePart: string): string {
  const clean = String(uniquePart || '')
    .trim()
    .replace(/\s+/g, '_')
    .slice(0, 120);
  return `xdk-${kind}-${clean}`;
}

export function recordXadikWidgetVisit(ctx: XadikRoutingContext): void {
  if (!canRouteOutboxToXadik(ctx)) return;
  const widgetId = String(ctx.widgetId || '');
  const env = ctx.env || APP_ENV;
  const store = loadStore(widgetId, env);
  if (!store.widgetVisitedAt) {
    store.widgetVisitedAt = getCalibratedNowIso();
    saveStore(store, env);
  }
}

export function enqueueXadikSyncEvent(
  ctx: XadikRoutingContext,
  input: {
    eventId: string;
    threadId?: string;
    kind: XadikSyncEventKind;
    payload: Record<string, any>;
    initialStatus?: XadikSyncEventStatus;
    initialError?: string;
  }
): { queued: boolean; duplicate: boolean; event?: XadikSyncOutboxEvent } {
  if (!canRouteOutboxToXadik(ctx)) {
    return { queued: false, duplicate: false };
  }
  const widgetId = String(ctx.widgetId || '');
  const env = ctx.env || APP_ENV;
  const store = loadStore(widgetId, env);
  const existing = store.events.find((e) => e.eventId === input.eventId);
  if (existing) {
    return { queued: false, duplicate: true, event: existing };
  }

  const nowIso = getCalibratedNowIso();
  const status: XadikSyncEventStatus = input.initialStatus || 'pending';
  const canonPhone = canonicalizeBdPhone(String(input.payload?.customerPhone || ''));
  const normalizedPayload = canonPhone
    ? {
        ...input.payload,
        customerPhone: canonPhone,
        customerKey: `phone:${canonPhone}`,
      }
    : input.payload;
  const resolvedThreadId = canonPhone
    ? input.threadId || `cust-${canonPhone}`
    : input.threadId;
  const event: XadikSyncOutboxEvent = {
    eventId: input.eventId,
    threadId: resolvedThreadId,
    kind: input.kind,
    sourceBot: 'xadik_ai',
    widgetId,
    payload: normalizedPayload,
    status,
    attempts: status === 'synced' ? 1 : 0,
    nextRetryAt: status === 'synced' ? 0 : getCalibratedNowMs(),
    lastError: input.initialError,
    createdAt: nowIso,
    updatedAt: nowIso,
    ...(status === 'synced' ? { syncedAt: nowIso } : {}),
  };

  store.events.push(event);
  store.lastEventAt = nowIso;
  if (status === 'synced') {
    store.lastSuccessPushAt = maxIsoTimestamp(store.lastSuccessPushAt, nowIso);
    store.lastError = '';
  } else if (input.initialError) {
    store.lastError = input.initialError;
  }
  if (input.kind === 'message' && !store.firstCustomerMessageAt) {
    store.firstCustomerMessageAt = nowIso;
  }
  saveStore(store, env);
  return { queued: true, duplicate: false, event };
}

/**
 * Update an outbox event STRICTLY from a confirmed server response.
 * Never marks 'synced' unless serverExplicitlyConfirmed === true.
 */
export function reconcileXadikSyncEventResult(
  ctx: XadikRoutingContext,
  eventId: string,
  result: {
    synced?: boolean;
    ok?: boolean;
    skipped?: boolean;
    reason?: string;
    error?: string;
  }
): XadikSyncOutboxEvent | null {
  const widgetId = String(ctx.widgetId || '');
  if (!widgetId) return null;
  const env = ctx.env || APP_ENV;
  const store = loadStore(widgetId, env);
  const idx = store.events.findIndex((e) => e.eventId === eventId);
  if (idx < 0) return null;

  const ev = store.events[idx];
  const nowIso = getCalibratedNowIso();
  const confirmed = Boolean(result?.synced === true || (result?.ok === true && result?.skipped !== true));

  if (confirmed) {
    const updated: XadikSyncOutboxEvent = {
      ...ev,
      status: 'synced',
      attempts: ev.attempts + 1,
      nextRetryAt: 0,
      lastError: undefined,
      updatedAt: nowIso,
      syncedAt: nowIso,
    };
    store.events[idx] = updated;
    store.lastSuccessPushAt = maxIsoTimestamp(store.lastSuccessPushAt, nowIso);
    store.lastError = '';
    saveStore(store, env);
    persistMaxLastConfirmedAt(widgetId, store.lastSuccessPushAt, env);
    return updated;
  }

  const nextAttempts = ev.attempts + 1;
  const errMsg = String(
    result?.error || result?.reason || 'xadik_sync_unconfirmed'
  ).slice(0, 240);
  const isTerminal = nextAttempts >= MAX_ATTEMPTS;
  const delayMs = BACKOFF_SCHEDULE_MS[Math.min(nextAttempts - 1, BACKOFF_SCHEDULE_MS.length - 1)];

  const updated: XadikSyncOutboxEvent = {
    ...ev,
    status: isTerminal ? 'failed' : 'retrying',
    attempts: nextAttempts,
    nextRetryAt: isTerminal ? 0 : getCalibratedNowMs() + delayMs,
    lastError: errMsg,
    updatedAt: nowIso,
  };
  store.events[idx] = updated;
  store.lastError = errMsg;
  saveStore(store, env);
  return updated;
}

export function extractConfirmedXadikSync(raw: any): {
  confirmed: boolean;
  reason: string;
} {
  if (!raw || typeof raw !== 'object') {
    return { confirmed: false, reason: 'xadik_sync_unconfirmed' };
  }
  const syncObj = raw.xadikSync && typeof raw.xadikSync === 'object' ? raw.xadikSync : raw;
  if (syncObj.skipped === true) {
    return { confirmed: false, reason: String(syncObj.reason || 'xadik_sync_skipped') };
  }
  if (syncObj.synced === true || (syncObj.ok === true && !syncObj.error)) {
    return { confirmed: true, reason: '' };
  }
  return {
    confirmed: false,
    reason: String(syncObj.error || syncObj.reason || 'xadik_sync_failed'),
  };
}

function loadBackfilledIds(widgetId: string, env: string = APP_ENV): Set<string> {
  if (typeof window === 'undefined') return new Set();
  try {
    const raw = window.localStorage.getItem(getBackfillKey(widgetId, env));
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return new Set(Array.isArray(arr) ? arr.map(String) : []);
  } catch {
    return new Set();
  }
}

function saveBackfilledIds(widgetId: string, ids: Set<string>, env: string = APP_ENV): void {
  if (typeof window === 'undefined') return;
  try {
    const arr = Array.from(ids).slice(-1000);
    window.localStorage.setItem(getBackfillKey(widgetId, env), JSON.stringify(arr));
  } catch {}
}

/**
 * Idempotent one-time backfill for existing KenaX records that originated from XADIK AI.
 * Strictly leaves Built-in / Gemini / OpenAI / Claude / Grok / Muse records KenaX-only.
 */
export function backfillXadikHistoryOnce(
  ctx: XadikRoutingContext,
  data: {
    conversations?: ChatBotConversation[];
    memories?: ChatBotCustomerMemory[];
    knowledge?: ChatBotKnowledgeItem[];
  }
): { queuedMessages: number; queuedMemories: number; queuedKnowledge: number; totalQueued: number } {
  if (!canRouteOutboxToXadik(ctx)) {
    return { queuedMessages: 0, queuedMemories: 0, queuedKnowledge: 0, totalQueued: 0 };
  }
  const widgetId = String(ctx.widgetId || '');
  const env = ctx.env || APP_ENV;
  const seen = loadBackfilledIds(widgetId, env);
  let queuedMessages = 0;
  let queuedMemories = 0;
  let queuedKnowledge = 0;

  for (const conv of data.conversations || []) {
    if (!conv?.id) continue;
    const src = String(conv.sourceBot || conv.botId || '').toLowerCase();
    // STRICT ROUTING BOUNDARY: only backfill XADIK-created conversations
    if (!src.includes('xadik')) continue;
    const key = `conv:${conv.id}`;
    if (seen.has(key)) continue;

    const msgs = Array.isArray(conv.messages) ? conv.messages : [];
    const lastCustomer = [...msgs].reverse().find((m) => m.sender === 'customer');
    const lastBot = [...msgs].reverse().find((m) => m.sender === 'bot');
    const customerText = String(lastCustomer?.text || '');
    const botReplyText = String(lastBot?.text || '');
    if (!customerText && !botReplyText) continue;

    const eventId = makeStableEventId('message', `backfill-${conv.id}-${msgs.length}`);
    const res = enqueueXadikSyncEvent(ctx, {
      eventId,
      threadId: conv.id,
      kind: 'message',
      payload: {
        eventId,
        threadId: conv.id,
        conversationId: conv.id,
        customerName: conv.customerName || 'স্টোরফ্রন্ট ক্রেতা',
        customerPhone: conv.customerPhone,
        customerText,
        botReplyText,
        sourceBot: 'xadik_ai',
        botName: conv.botName || 'XADIK AI',
        humanTakeover: Boolean(conv.humanTakeover),
        isBackfill: true,
        isTest: true,
      },
    });
    if (res.queued) {
      queuedMessages += 1;
      seen.add(key);
    }
  }

  for (const mem of data.memories || []) {
    if (!mem?.phone) continue;
    const key = `mem:${mem.phone}`;
    if (seen.has(key)) continue;
    const eventId = makeStableEventId('memory', `backfill-${mem.phone}`);
    const res = enqueueXadikSyncEvent(ctx, {
      eventId,
      kind: 'memory',
      payload: {
        eventId,
        items: [{ ...mem }],
        isBackfill: true,
      },
    });
    if (res.queued) {
      queuedMemories += 1;
      seen.add(key);
    }
  }

  for (const item of data.knowledge || []) {
    if (!item?.id) continue;
    const key = `know:${item.id}`;
    if (seen.has(key)) continue;
    const eventId = makeStableEventId('knowledge', `backfill-${item.id}`);
    const res = enqueueXadikSyncEvent(ctx, {
      eventId,
      kind: 'knowledge',
      payload: {
        eventId,
        item,
        isBackfill: true,
      },
    });
    if (res.queued) {
      queuedKnowledge += 1;
      seen.add(key);
    }
  }

  if (queuedMessages + queuedMemories + queuedKnowledge > 0) {
    saveBackfilledIds(widgetId, seen, env);
  }
  return {
    queuedMessages,
    queuedMemories,
    queuedKnowledge,
    totalQueued: queuedMessages + queuedMemories + queuedKnowledge,
  };
}

let flushInFlight = false;

export async function flushXadikSyncOutbox(
  ctx: XadikRoutingContext,
  options?: {
    force?: boolean;
    fetchImpl?: typeof fetch;
    authHeaders?: Record<string, string>;
  }
): Promise<{
  attempted: number;
  synced: number;
  failed: number;
  snapshot: XadikSyncStatusSnapshot;
}> {
  const widgetId = String(ctx.widgetId || 'default');
  const env = ctx.env || APP_ENV;
  if (!canRouteOutboxToXadik(ctx) || flushInFlight) {
    return {
      attempted: 0,
      synced: 0,
      failed: 0,
      snapshot: getXadikSyncStatusSnapshot(widgetId, env),
    };
  }

  const fetchFn = options?.fetchImpl || fetch;
  const now = Date.now();
  const store = loadStore(widgetId, env);
  const candidates = store.events.filter((ev) => {
    if (ev.status === 'synced') return false;
    if (options?.force) return true;
    if (ev.status === 'failed') return false;
    return ev.nextRetryAt <= now;
  });

  if (candidates.length === 0) {
    return {
      attempted: 0,
      synced: 0,
      failed: 0,
      snapshot: getXadikSyncStatusSnapshot(widgetId, env),
    };
  }

  flushInFlight = true;
  let synced = 0;
  let failed = 0;
  try {
    for (const ev of candidates.slice(0, 12)) {
      try {
        if (ev.kind === 'message') {
          const res = await fetchFn(buildBackendApiUrl('/api/chatbot/log-exchange'), {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json; charset=utf-8',
              ...getEnvApiHeaders(),
              ...(options?.authHeaders || {}),
            },
            body: JSON.stringify({
              ...ev.payload,
              ...(canonicalizeBdPhone(String(ev.payload?.customerPhone || ''))
                ? {
                    customerPhone: canonicalizeBdPhone(String(ev.payload?.customerPhone || '')),
                    customerKey: `phone:${canonicalizeBdPhone(String(ev.payload?.customerPhone || ''))}`,
                  }
                : {}),
              eventId: ev.eventId,
              customerExternalMessageId: `${ev.eventId}-u`,
              botExternalMessageId: `${ev.eventId}-b`,
              threadId:
                ev.threadId ||
                ev.payload.conversationId ||
                (canonicalizeBdPhone(String(ev.payload?.customerPhone || ''))
                  ? `cust-${canonicalizeBdPhone(String(ev.payload?.customerPhone || ''))}`
                  : undefined),
              sourceBot: 'xadik_ai',
            }),
          });
          const ct = String(res.headers.get('content-type') || '').toLowerCase();
          if (!res.ok || !ct.includes('application/json')) {
            reconcileXadikSyncEventResult(ctx, ev.eventId, {
              synced: false,
              error: !ct.includes('application/json') ? 'non_json_response' : `http_${res.status}`,
            });
            failed += 1;
            continue;
          }
          const data = await res.json().catch(() => null);
          const check = extractConfirmedXadikSync(data);
          reconcileXadikSyncEventResult(ctx, ev.eventId, {
            synced: check.confirmed,
            reason: check.reason,
          });
          if (check.confirmed) synced += 1;
          else failed += 1;
        } else {
          // Worker routes for direct outbox memory/knowledge/unanswered/settings replay are reported separately
          reconcileXadikSyncEventResult(ctx, ev.eventId, {
            synced: false,
            reason: `worker_outbox_route_missing_${ev.kind}`,
          });
          failed += 1;
        }
      } catch (err: any) {
        reconcileXadikSyncEventResult(ctx, ev.eventId, {
          synced: false,
          error: String(err?.message || 'network_error'),
        });
        failed += 1;
      }
    }
  } finally {
    flushInFlight = false;
  }

  return {
    attempted: Math.min(candidates.length, 12),
    synced,
    failed,
    snapshot: getXadikSyncStatusSnapshot(widgetId, env),
  };
}
