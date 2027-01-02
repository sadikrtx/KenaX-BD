import { buildStaffAuthHeaders, fetchStoreSyncEventsFromFirestore } from './firebase';
import { getEnvApiHeaders, isPreviewEnvironment } from '../utils/envHelper';
import { buildBackendApiUrl } from './appEnv.ts';
import { runClientIntegrationTest } from './integrationHealthTester';
import { toFriendlyCommentErrorBn } from './commentInboxHelpers';
import {
  calibrateServerClock,
  getCalibratedNowIso,
  getCalibratedNowMs,
  getServerClockOffsetMs,
} from '../utils/formatters';
import {
  addUnifiedStaffReply,
  applyUnifiedXadikStateSyncEvent,
  cacheInboxSnapshot,
  clearUnifiedBotConversations,
  deleteUnifiedBotConversation,
  deleteUnifiedBotConversationsByPhone,
  flagUnifiedHumanRequest,
  getUnifiedConversationById,
  isJsonContentResponse,
  markUnifiedConversationRead,
  mergeConversationsWithUnified,
  mergeDuplicateCustomerMemories,
  pickPreferredStaffName,
  purgeUnifiedBotTestConversations,
  readCachedInboxSnapshot,
  reconcileUnifiedConversationFromServer,
  setUnifiedCustomerBlocked,
  setUnifiedHumanTakeover,
  setUnifiedTypingState,
  updateUnifiedStaffMessageDelivery,
  type ChatInboxFilterCounts,
} from './chatBotUnifiedSync';
import {
  TYPING_THROTTLE_MS,
} from './chatTypingAndPresence.ts';
import {
  sanitizeMessageButtons,
  validateStaffButtonsDraft,
} from './chatButtonSets.ts';
import { applyPersistentReadState } from './chatReadState';
import { normalizeConversationProfilePicture, resolveConversationProfilePicture } from './chatProfilePicture.ts';
import {
  extractFreshRecentThreads,
  mergeFreshThreadsIntoInbox,
  type InboxFreshnessMeta,
} from './inboxFreshMerge.ts';
import {
  maxIsoTimestamp,
  persistMaxLastConfirmedAt,
  XADIK_SYNC_STATUS_EVENT,
} from './xadikSyncOutbox';
import { readXadikHandshakeSnapshot, writeXadikHandshakeSnapshot } from './aiStatusSnapshot';
import { disconnectXadikStore } from './integrationsApiClient';
import { canonicalizeBdPhone } from '../utils/phoneUtils';
import type {
  AiBrainConfig,
  AiBrainConnectionMethod,
  AiBrainProvider,
  ChatBotConversation,
  ChatBotCustomerMemory,
  ChatBotDailyAggregate,
  ChatBotRetentionConfig,
  ChatBotRule,
  ChatBotRuleStat,
  ChatBotSavedQA,
  ChatBotSessionMemory,
  ChatBotUnansweredItem,
  ChatMessageButtonItem,
  ChatProductCardSnapshot,
  CommentKeywordMatchType,
  CommentKeywordRule,
  ChatOfferCardSnapshot,
  MessageQuoteSnapshot,
  Product,
  SiteSettings,
} from '../types';

export const AI_BRAINS_UPDATED_EVENT = 'kenax-ai-brains-updated';

export const DEFAULT_CHATBOT_FETCH_TIMEOUT_MS = 10_000;
export const STAFF_REPLY_TIMEOUT_MS = 25_000;
export const HANDLER_ACTION_TIMEOUT_MS = 20_000;
export const STAFF_PRODUCT_CARD_ENDPOINT = '/api/admin/chatbot/staff-product-card';
export const STAFF_OFFER_CARD_ENDPOINT = '/api/admin/chatbot/staff-offer-card';
export const STAFF_ORDER_FORM_ENDPOINT = '/api/admin/chatbot/staff-order-form';
export const STAFF_BUTTONS_ENDPOINT = '/api/admin/chatbot/staff-buttons';
export const MAX_STAFF_PRODUCT_CARDS = 6;
export type StaffProductCardChannel = 'messenger' | 'website' | 'whatsapp';

export function isStaffProductCardChannelSupported(
  channel?: string | null
): channel is StaffProductCardChannel {
  return channel === 'messenger' || channel === 'website' || channel === 'whatsapp';
}

export class HttpStatusError extends Error {
  status?: number;
  conversation?: ChatBotConversation | null;

  constructor(message: string, status?: number, conversation?: ChatBotConversation | null) {
    super(message);
    this.name = 'HttpStatusError';
    if (typeof status === 'number' && Number.isFinite(status)) this.status = status;
    if (conversation) this.conversation = conversation;
    Object.setPrototypeOf(this, HttpStatusError.prototype);
  }
}

function createHttpStatusError(
  message: string,
  status?: number,
  conversation?: ChatBotConversation | null
): HttpStatusError {
  return new HttpStatusError(message, status, conversation);
}

let clockCalibrationPromise: Promise<number> | null = null;
let lastClockCalibrationAt = 0;

export async function ensureServerClockCalibrated(force = false): Promise<number> {
  if (typeof window === 'undefined') return 0;
  const now = Date.now();
  if (!force && lastClockCalibrationAt > 0 && now - lastClockCalibrationAt < 60_000) {
    return getServerClockOffsetMs();
  }
  if (clockCalibrationPromise) return clockCalibrationPromise;
  clockCalibrationPromise = (async () => {
    let calibrated = false;
    try {
      // 1. Same-origin /api/health (JSON timestamp/serverTime + Date header on Express/local preview)
      const sameOriginHealth = await fetch('/api/health', {
        cache: 'no-store',
        headers: { Accept: 'application/json', ...getEnvApiHeaders() },
      }).catch(() => null);
      if (sameOriginHealth) {
        const hdr = sameOriginHealth.headers.get('date');
        if (hdr) {
          calibrateServerClock(hdr);
          calibrated = true;
        }
        if (sameOriginHealth.ok && isJsonContentResponse(sameOriginHealth)) {
          const data = await sameOriginHealth.json().catch(() => null);
          if (data?.serverTime || data?.timestamp) {
            calibrateServerClock(data.serverTime || data.timestamp);
            calibrated = true;
          }
        }
      }

      // 2. Same-origin HEAD /?_clk=... (HTTP Date header is always readable on Firebase Hosting & Cloud Run without CORS)
      if (!calibrated) {
        const headRes = await fetch(`/?_clk=${Date.now()}`, {
          method: 'HEAD',
          cache: 'no-store',
        }).catch(() => null);
        const headDate = headRes?.headers.get('date');
        if (headDate) {
          calibrateServerClock(headDate);
          calibrated = true;
        }
      }

      // 3. Fallback: configured backend origin /api/health
      if (!calibrated) {
        const backendUrl = buildBackendApiUrl('/api/health');
        if (backendUrl !== '/api/health') {
          const res = await fetch(backendUrl, {
            cache: 'no-store',
            headers: { Accept: 'application/json', ...getEnvApiHeaders() },
          }).catch(() => null);
          if (res) {
            const dateHeader = res.headers.get('date');
            if (dateHeader) {
              calibrateServerClock(dateHeader);
              calibrated = true;
            }
            if (res.ok && isJsonContentResponse(res)) {
              const data = await res.json().catch(() => null);
              if (data?.serverTime || data?.timestamp) {
                calibrateServerClock(data.serverTime || data.timestamp);
                calibrated = true;
              }
            }
          }
        }
      }

      if (calibrated) {
        lastClockCalibrationAt = Date.now();
      }
    } catch {
      // Do not suppress retry when calibration fails
    } finally {
      clockCalibrationPromise = null;
    }
    return getServerClockOffsetMs();
  })();
  return clockCalibrationPromise;
}

function calibrateFromResponse(res: Response, jsonBody?: any): void {
  try {
    if (jsonBody?.serverTime || jsonBody?.timestamp) {
      calibrateServerClock(jsonBody.serverTime || jsonBody.timestamp);
      return;
    }
    const dateHdr = res.headers.get('date');
    if (dateHdr) {
      calibrateServerClock(dateHdr);
    }
  } catch {
    // Ignore invalid headers
  }
}

function ensureUtf8JsonHeaders(init?: RequestInit): Headers | undefined {
  if (!init?.headers && typeof init?.body !== 'string') return undefined;
  const headers = new Headers(init?.headers || {});
  if (typeof init?.body === 'string') {
    const ct = headers.get('content-type') || headers.get('Content-Type') || '';
    if (!ct) {
      headers.set('Content-Type', 'application/json; charset=utf-8');
    } else if (/application\/json/i.test(ct) && !/charset=/i.test(ct)) {
      headers.set('Content-Type', `${ct}; charset=utf-8`);
    }
  }
  return headers;
}

const backendFetch = async (
  input: string,
  init?: RequestInit,
  timeoutMs = DEFAULT_CHATBOT_FETCH_TIMEOUT_MS,
  skip401Retry = false
): Promise<Response> => {
  const url = input.startsWith('/api/') ? buildBackendApiUrl(input) : input;
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer =
    controller && timeoutMs > 0
      ? setTimeout(() => {
          controller.abort();
        }, timeoutMs)
      : null;
  const headers = ensureUtf8JsonHeaders(init);
  try {
    const doFetch = (hdrs: Headers | undefined) =>
      fetch(url, {
        ...init,
        ...(hdrs ? { headers: hdrs } : {}),
        ...(controller && !init?.signal ? { signal: controller.signal } : {}),
      });
    let res = await doFetch(headers);
    // Stale/not-yet-hydrated bearer recovery: an admin GET the Worker
    // rejects with 401 retries ONCE with a force-refreshed Firebase ID
    // token (buildStaffAuthHeaders also waits for auth hydration). This is
    // what lets the knowledge panel recover by itself instead of showing
    // data-not-loaded until a manual retry. Idempotent GET/HEAD only —
    // writes never replay blindly unless routed through staffAuthedBackendFetch.
    const method = String(init?.method || 'GET').toUpperCase();
    if (
      !skip401Retry &&
      res.status === 401 &&
      (method === 'GET' || method === 'HEAD') &&
      input.startsWith('/api/admin/') &&
      headers?.get('Authorization')
    ) {
      try {
        const fresh = await buildStaffAuthHeaders({}, true);
        const freshAuth = fresh['Authorization'] || '';
        const sentAuth = headers?.get('Authorization') || '';
        if (freshAuth && freshAuth !== sentAuth) {
          try { await res.body?.cancel(); } catch {}
          const retryHeaders = new Headers(headers || init?.headers || {});
          retryHeaders.set('Authorization', freshAuth);
          res = await doFetch(retryHeaders);
        }
      } catch {
        // Keep the original 401 response for the caller to surface.
      }
    }
    calibrateFromResponse(res);
    return res;
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      throw new Error('সার্ভার থেকে উত্তর আসতে দেরি হচ্ছে (টাইমআউট)। আবার চেষ্টা করুন।');
    }
    throw err;
  } finally {
    if (timer) clearTimeout(timer);
  }
};

const RAW_AUTH_ERROR_PATTERN =
  /missing_bearer|invalid_bearer|missing_token|bearer\s*(?:token|header)?\s*(?:missing|invalid)|jwt\s*(?:missing|expired|invalid)|unauthorized/i;

/**
 * Redact technical auth tokens/codes (e.g. `missing_bearer`) before showing
 * any error message to the owner. Logs raw reason for diagnostics.
 */
export function sanitizeChatbotAuthErrorMessage(
  raw: unknown,
  fallbackBn = 'পাঠানো যায়নি, আবার চেষ্টা করুন'
): string {
  const text = String(raw ?? '').trim();
  if (!text) return fallbackBn;
  if (RAW_AUTH_ERROR_PATTERN.test(text)) {
    console.warn('[chatbot-auth] request rejected:', text);
    return fallbackBn;
  }
  return text;
}

function toPlainHeadersRecord(headers?: HeadersInit): Record<string, string> {
  if (!headers) return {};
  if (headers instanceof Headers) {
    const out: Record<string, string> = {};
    headers.forEach((v, k) => {
      out[k] = v;
    });
    return out;
  }
  if (Array.isArray(headers)) {
    return Object.fromEntries(headers);
  }
  return { ...headers };
}

/**
 * Authenticated fetch wrapper for admin chatbot endpoints.
 * - Force-refreshes the current staff Firebase ID token before send
 * - Attaches `Authorization: Bearer <token>`
 * - Retries exactly ONCE on HTTP 401 with a fresh token
 * - Never exposes raw `missing_bearer` errors to the UI
 */
async function staffAuthedBackendFetch(
  path: string,
  init: RequestInit = {},
  timeoutMs = DEFAULT_CHATBOT_FETCH_TIMEOUT_MS,
  _fallbackErrBn = 'পাঠানো যায়নি, আবার চেষ্টা করুন'
): Promise<Response> {
  const extraHeaders = toPlainHeadersRecord(init.headers);
  delete extraHeaders.Authorization;
  delete extraHeaders.authorization;

  const headers = await buildStaffAuthHeaders(extraHeaders, true);
  if (!headers['Authorization']) {
    console.warn('[chatbot-auth] missing staff bearer token before request:', path);
  }

  let res = await backendFetch(path, { ...init, headers }, timeoutMs, true);
  if (res.status === 401) {
    console.warn('[chatbot-auth] 401 received, retrying once with refreshed bearer:', path);
    const freshHeaders = await buildStaffAuthHeaders(extraHeaders, true);
    if (freshHeaders['Authorization']) {
      try {
        await res.body?.cancel();
      } catch {}
      res = await backendFetch(path, { ...init, headers: freshHeaders }, timeoutMs, true);
    }
  }
  return res;
}

export function notifyAiBrainsUpdated() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(AI_BRAINS_UPDATED_EVENT));
    window.dispatchEvent(new CustomEvent('kenax-integrations-updated'));
  }
}

async function parseJsonResponseSafe<T>(res: Response, errMsg: string): Promise<T> {
  if (!res.ok || !isJsonContentResponse(res)) {
    let serverErr = '';
    if (isJsonContentResponse(res)) {
      try {
        const j = await res.json();
        calibrateFromResponse(res, j);
        serverErr = j?.error || j?.message || '';
      } catch {}
    }
    throw new Error(sanitizeChatbotAuthErrorMessage(serverErr, errMsg));
  }
  const data = await res.json();
  calibrateFromResponse(res, data);
  return data;
}

export interface ActiveEngineInfo {
  env: string;
  activeProvider: string;
  activeFrontendKey?: string;
  activeBrainId: string;
  activeLabel: string;
  activeShortLabel: string;
  activeModel: string;
  models: string[];
  isOff?: boolean;
  updatedAt?: string | null;
}

export interface AiBrainsPublicStatus {
  hasConnectedBrain: boolean;
  connectedCount: number;
  totalCount: number;
  activeEngine?: ActiveEngineInfo;
  activeBrainId: string | null;
  activeBrainName: string | null;
  activeModel: string | null;
  brains: AiBrainConfig[];
}

export async function fetchAiBrainsStatus(): Promise<AiBrainsPublicStatus> {
  const res = await fetch(buildBackendApiUrl('/api/ai-brains/status'), {
    headers: { Accept: 'application/json', ...getEnvApiHeaders() },
  });
  return parseJsonResponseSafe<AiBrainsPublicStatus>(res, 'AI ব্রেইন স্ট্যাটাস লোড ব্যর্থ');
}

export async function fetchAdminAiBrains(): Promise<AiBrainConfig[]> {
  const headers = await buildStaffAuthHeaders();
  const res = await fetch(buildBackendApiUrl('/api/admin/ai-brains'), { headers });
  const data = await parseJsonResponseSafe<{ brains?: AiBrainConfig[] }>(res, 'AI ব্রেইন তালিকা লোড ব্যর্থ');
  return Array.isArray(data.brains) ? data.brains : [];
}

export async function saveAdminAiBrain(payload: {
  id?: string;
  name: string;
  provider: AiBrainProvider;
  connectionMethod: AiBrainConnectionMethod;
  model: string;
  baseUrl?: string;
  apiKey?: string;
}): Promise<AiBrainConfig> {
  const headers = await buildStaffAuthHeaders();
  const res = await fetch(buildBackendApiUrl('/api/admin/ai-brains'), {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  const data = await parseJsonResponseSafe<{ brain: AiBrainConfig }>(res, 'AI ব্রেইন সংরক্ষণ ব্যর্থ');
  notifyAiBrainsUpdated();
  return data.brain;
}

export async function testAdminAiBrain(
  brainId: string,
  _connectOnSuccess = true
): Promise<{ ok: boolean; message: string; latencyMs?: number; brain?: AiBrainConfig; unavailable?: boolean }> {
  const startedAt = Date.now();
  const outcome = await runClientIntegrationTest(brainId);
  notifyAiBrainsUpdated();
  return {
    ok: outcome.ok,
    message: outcome.messageBn,
    latencyMs: Math.max(1, Date.now() - startedAt),
    unavailable: outcome.status === 'not_configured',
  };
}

export async function toggleAdminAiBrain(
  brainId: string,
  isConnected: boolean
): Promise<AiBrainConfig> {
  const headers = await buildStaffAuthHeaders();
  const res = await backendFetch(`/api/admin/ai-brains/${encodeURIComponent(brainId)}/toggle`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ isConnected }),
  });
  const data = await parseJsonResponseSafe<{ brain: AiBrainConfig }>(res, 'সংযোগ পরিবর্তন ব্যর্থ');
  notifyAiBrainsUpdated();
  return data.brain;
}

export async function deleteAdminAiBrain(brainId: string): Promise<boolean> {
  const headers = await buildStaffAuthHeaders();
  const res = await backendFetch(`/api/admin/ai-brains/${encodeURIComponent(brainId)}`, {
    method: 'DELETE',
    headers,
  });
  const data = await parseJsonResponseSafe<{ ok?: boolean }>(res, 'AI ব্রেইন মুছতে ব্যর্থ');
  notifyAiBrainsUpdated();
  return Boolean(data.ok);
}

// =========================================================================
// CHAT BOT ADMIN OVERVIEW, CONVERSATIONS, MEMORY, UNANSWERED, TESTER
// =========================================================================

export interface ChatBotOverviewResponse {
  brains: AiBrainConfig[];
  activeEngine?: ActiveEngineInfo;
  settings?: Record<string, any>;
  cooldowns?: Record<string, number | string>;
  connectedCount: number;
  retention: ChatBotRetentionConfig;
  cleanupJustRan: boolean;
  cleanupJustRemoved: number;
  ruleStats: Record<string, ChatBotRuleStat | number>;
  ruleStatsDetailed?: Record<string, ChatBotRuleStat>;
  analytics: {
    daily: ChatBotDailyAggregate[];
    byBot: Array<{
      botId: string;
      sourceBot?: string;
      botName: string;
      conversations: number;
      orders: number;
      unanswered?: number;
      agentHandoffs?: number;
      handoffs?: number;
      conversionRate?: number;
    }>;
    totals: {
      conversations: number;
      orders: number;
      unanswered: number;
      agentHandoffs: number;
      conversionRate: number;
    };
    deletedConversationIds: string[];
  };
  testSummary: {
    testConversations: number;
    testUnanswered: number;
    testMemories: number;
    memoryCount?: number;
    testOrderIds: string[];
  };
  memoryCount?: number;
  unansweredOpen: number;
}

export async function fetchChatBotOverview(params?: {
  from?: string;
  to?: string;
}): Promise<ChatBotOverviewResponse> {
  const headers = await buildStaffAuthHeaders();
  const qs = new URLSearchParams();
  if (params?.from) qs.set('from', params.from);
  if (params?.to) qs.set('to', params.to);
  const res = await backendFetch(`/api/admin/chatbot/overview${qs.toString() ? `?${qs}` : ''}`, { headers });
  return parseJsonResponseSafe<ChatBotOverviewResponse>(res, 'চ্যাটবট ওভারভিউ লোড ব্যর্থ');
}

export async function sendRealChatBotMessage(payload: {
  message: string;
  provider?: string;
  model?: string;
  conversationId?: string;
  brainId?: string;
  customerName?: string;
  customerPhone?: string;
  botSettings?: Partial<SiteSettings>;
  rules?: ChatBotRule[];
  productsList?: Product[];
  sessionMemory?: ChatBotSessionMemory & Record<string, any>;
  shopMemory?: Record<string, any>;
  isTest?: boolean;
  isTester?: boolean;
  skipInboxLog?: boolean;
}) {
  const res = await backendFetch('/api/chatbot/respond', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...getEnvApiHeaders() },
    body: JSON.stringify(payload),
  }, 15_000);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message || data.error || 'চ্যাট উত্তর আনা যায়নি');
  return data;
}

export async function recordBotOrderLink(payload: {
  orderId: string;
  conversationId?: string;
  botId?: string;
  botName?: string;
  sourceBot?: string;
  sourceBotLabel?: string;
  totalAmount?: number;
  customerPhone?: string;
  customerName?: string;
  customerAddress?: string;
  items?: Array<{ name: string; quantity: number; price: number }>;
  isTest?: boolean;
}) {
  await fetch(buildBackendApiUrl('/api/chatbot/record-order'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...getEnvApiHeaders() },
    body: JSON.stringify(payload),
  }).catch(() => {});
}


// v21 comment-pic: when the staff session has no bearer token the admin
// conversations API 401s (missing_bearer) and fetchChatBotConversations
// falls back to the cached inbox snapshot, which predates comment-pic
// backfill -- comment rows kept the S initial although the Worker store
// has fresh pics (diagnostics picFresh). Merge the TEST-only Worker
// pic map (id/commentId/commenterId/PSID -> CDN URL) into any item that
// has no picture yet. Throttled + localStorage-cached; never overwrites
// an existing picture, never touches unread/timestamps.
const PROFILE_PIC_MAP_CACHE_KEY = 'kenax_profile_pic_map_v5';
const FRESH_MAP_THROTTLE_MS = 10_000;
type CommentPostContext = {
  postId?: string; postTitle?: string; postMessage?: string; postImageUrl?: string;
  postUrl?: string; commentUrl?: string; postLikeCount?: number; postCommentCount?: number;
  postShareCount?: number; commentLikeCount?: number; commentReplyCount?: number;
  commentReactions?: { total: number; counts: Record<string, number>; people: Array<{ id: string; name: string; type: string; pictureUrl?: string }>; updatedAt?: string };
  commentReactionCounts?: Record<string, number>; commentReactionTotal?: number;
  commentLikers?: Array<{ id: string; name: string; type: string; pictureUrl?: string }>;
  commentLikedByPage?: boolean;
};
type ProfilePicMapData = {
  pics: Record<string, string>;
  posts: Record<string, CommentPostContext>;
  threads: ChatBotConversation[];
  hasRecentThreadsField: boolean;
  matchedKey: string | null;
};
let profilePicMapCache: ({ at: number } & ProfilePicMapData) | null = null;
let profilePicMapInFlight: Promise<boolean> | null = null;
let freshMapSeq = 0;
let freshMapAppliedSeq = 0;
export const INBOX_FRESHNESS_UPDATED_EVENT = 'kenax-inbox-freshness-updated';

let inboxFreshnessMeta: InboxFreshnessMeta = {
  adminAuthFailed: false,
  freshPayloadOk: false,
  freshHasThreadsField: false,
  freshMatchedKey: null,
  consecutiveFailures: 0,
  lastSuccessAt: 0,
  lastAttemptAt: 0,
  checkInFlight: false,
  checkStartedAt: 0,
  lastSettledAt: 0,
};

function updateInboxFreshnessMeta(patch: Partial<InboxFreshnessMeta>): void {
  inboxFreshnessMeta = {
    ...inboxFreshnessMeta,
    ...patch,
  };
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent(INBOX_FRESHNESS_UPDATED_EVENT, {
        detail: { ...inboxFreshnessMeta },
      })
    );
  }
}

export function getInboxFreshnessMeta(): InboxFreshnessMeta {
  return { ...inboxFreshnessMeta };
}

function readCachedProfilePicMap(): ProfilePicMapData {
  if (profilePicMapCache) return profilePicMapCache;
  try {
    const raw = typeof window !== 'undefined' ? window.localStorage.getItem(PROFILE_PIC_MAP_CACHE_KEY) : null;
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed.at === 'number' && parsed.pics) {
        profilePicMapCache = {
          at: parsed.at,
          pics: parsed.pics || {},
          posts: parsed.posts || {},
          threads: Array.isArray(parsed.threads) ? parsed.threads : [],
          hasRecentThreadsField: Boolean(parsed.hasRecentThreadsField),
          matchedKey: typeof parsed.matchedKey === 'string' ? parsed.matchedKey : null,
        };
        return profilePicMapCache;
      }
    }
  } catch {}
  return { pics: {}, posts: {}, threads: [], hasRecentThreadsField: false, matchedKey: null };
}

function refreshProfilePicMapInBackground(opts?: { force?: boolean }): Promise<boolean> {
  if (typeof window === 'undefined') return Promise.resolve(false);
  if (profilePicMapInFlight) return profilePicMapInFlight;
  const now = Date.now();
  const cached = profilePicMapCache;
  const cachedEmpty =
    !cached ||
    (!Object.keys(cached.pics || {}).length &&
      !Object.keys(cached.posts || {}).length &&
      !(cached.threads || []).length);
  if (!opts?.force && !cachedEmpty && cached && now - cached.at < FRESH_MAP_THROTTLE_MS) {
    return Promise.resolve(false);
  }
  const seq = ++freshMapSeq;
  updateInboxFreshnessMeta({
    lastAttemptAt: now,
    checkInFlight: true,
    checkStartedAt: now,
  });
  profilePicMapInFlight = (async () => {
    let debug: Record<string, unknown> = { at: new Date().toISOString() };
    let didUpdate = false;
    try {
      const res = await backendFetch('/api/messenger/webhook?profile_pics=1', {
        headers: { Accept: 'application/json', ...getEnvApiHeaders() },
      }, 25_000);
      debug.status = res.status;
      if (res.ok && isJsonContentResponse(res)) {
        const data = await res.json().catch(() => null);
        if (seq < freshMapAppliedSeq) return false;
        freshMapAppliedSeq = seq;
        const pics = data?.pics && typeof data.pics === 'object' ? data.pics : {};
        const posts = data?.posts && typeof data.posts === 'object' ? data.posts : {};
        const extracted = extractFreshRecentThreads(data);
        debug.pics = Object.keys(pics).length;
        debug.posts = Object.keys(posts).length;
        debug.threads = extracted.threads.length;
        debug.hasRecentThreadsField = extracted.hasRecentThreadsField;
        debug.matchedKey = extracted.matchedKey;
        const settledAt = Date.now();
        updateInboxFreshnessMeta({
          freshPayloadOk: true,
          freshHasThreadsField: extracted.hasRecentThreadsField,
          freshMatchedKey: extracted.matchedKey,
          consecutiveFailures: extracted.hasRecentThreadsField || !inboxFreshnessMeta.adminAuthFailed
            ? 0
            : inboxFreshnessMeta.consecutiveFailures,
          lastSuccessAt: settledAt,
          checkInFlight: false,
          checkStartedAt: 0,
          lastSettledAt: settledAt,
        });
        // Never cache an empty map: it would suppress retries.
        const hasAnyData =
          Object.keys(pics).length > 0 ||
          Object.keys(posts).length > 0 ||
          extracted.threads.length > 0;
        if (hasAnyData) {
          const makeFingerprint = (
            pMap: Record<string, string>,
            poMap: Record<string, CommentPostContext>,
            tList: ChatBotConversation[]
          ) =>
            JSON.stringify({
              p: Object.keys(pMap || {}).length,
              pk: Object.keys(pMap || {}).slice(0, 40).join(','),
              po: Object.keys(poMap || {}).length,
              t: (tList || []).map(
                (t) =>
                  `${t.id}:${t.updatedAt}:${t.messages?.length || 0}:${t.unreadCount || 0}:${t.humanTakeover ? 1 : 0}:${t.aiResumeAt || ''}`
              ),
            });
          const prevFingerprint = profilePicMapCache
            ? makeFingerprint(profilePicMapCache.pics, profilePicMapCache.posts, profilePicMapCache.threads)
            : '';
          profilePicMapCache = {
            at: Date.now(),
            pics,
            posts,
            threads: extracted.threads,
            hasRecentThreadsField: extracted.hasRecentThreadsField,
            matchedKey: extracted.matchedKey,
          };
          const nextFingerprint = makeFingerprint(pics, posts, extracted.threads);
          try {
            window.localStorage.setItem(PROFILE_PIC_MAP_CACHE_KEY, JSON.stringify(profilePicMapCache));
          } catch {}
          // Notify panel only when payload changed so background refreshes never loop endlessly
          if (prevFingerprint !== nextFingerprint) {
            didUpdate = true;
            window.dispatchEvent(new CustomEvent('kenax-chatbot-unified-updated', { detail: { source: 'fresh_map' } }));
          }
        }
      } else {
        updateInboxFreshnessMeta({
          freshPayloadOk: false,
          consecutiveFailures: inboxFreshnessMeta.consecutiveFailures + 1,
          checkInFlight: false,
          checkStartedAt: 0,
          lastSettledAt: Date.now(),
        });
      }
    } catch (e) {
      debug.error = String((e as Error)?.message || e).slice(0, 160);
      updateInboxFreshnessMeta({
        freshPayloadOk: false,
        consecutiveFailures: inboxFreshnessMeta.consecutiveFailures + 1,
        checkInFlight: false,
        checkStartedAt: 0,
        lastSettledAt: Date.now(),
      });
    } finally {
      try { window.localStorage.setItem('kenax_pic_map_debug_v1', JSON.stringify(debug)); } catch {}
      profilePicMapInFlight = null;
      if (inboxFreshnessMeta.checkInFlight) {
        updateInboxFreshnessMeta({
          checkInFlight: false,
          checkStartedAt: 0,
          lastSettledAt: Date.now(),
        });
      }
    }
    return didUpdate;
  })();
  return profilePicMapInFlight;
}

function applyCachedPicsPostsAndThreads<T extends { items: ChatBotConversation[]; total?: number }>(
  merged: T,
  allowPersistCache: boolean
): { result: T; mergedFreshThreads: boolean } {
  const isComment = (c: ChatBotConversation) =>
    c.channel === 'comment' || String(c.id || '').startsWith('comment-');
  const { pics, posts, threads } = readCachedProfilePicMap();

  let baseItems = merged.items || [];
  let mergedFreshThreads = false;
  if (threads.length > 0) {
    const freshMerge = mergeFreshThreadsIntoInbox(baseItems, threads);
    baseItems = freshMerge.items;
    mergedFreshThreads = freshMerge.addedThreadCount > 0 || freshMerge.mergedThreadCount > 0;
  }

  const hasPicsOrPosts = Object.keys(pics).length > 0 || Object.keys(posts).length > 0;
  const lookup = <V,>(map: Record<string, V>, c: ChatBotConversation): V | undefined => {
    const anyC = c as ChatBotConversation & Record<string, unknown>;
    const keys = [c.id, anyC.commentId, anyC.commenterId, anyC.messengerPsid,
      ...(Array.isArray(c.mergedIds) ? c.mergedIds : [])];
    for (const k of keys) {
      const hit = map[String(k || '').trim()];
      if (hit) return hit;
    }
    for (const cand of keys) {
      const cid = String(cand || '').trim().replace(/^comment-/, '');
      const suffix = cid.includes('_') ? cid.slice(cid.indexOf('_') + 1) : cid;
      if (!suffix) continue;
      const direct = map[suffix] || map[`comment-${suffix}`];
      if (direct) return direct;
      for (const [k, v] of Object.entries(map)) {
        if (k.endsWith(`_${suffix}`)) return v;
      }
    }
    return undefined;
  };

  const items = hasPicsOrPosts
    ? baseItems.map((c) => {
        let next = c;
        if (!resolveConversationProfilePicture(next)) {
          const pic = lookup(pics, next);
          if (pic) next = { ...next, profilePictureUrl: pic };
        }
        if (isComment(next)) {
          const post = lookup(posts, next);
          if (post) {
            next = {
              ...next,
              ...(!next.postId && post.postId ? { postId: post.postId } : {}),
              ...(!next.postTitle && (post.postTitle || post.postMessage)
                ? { postTitle: post.postTitle || post.postMessage } : {}),
              ...(!next.postImageUrl && post.postImageUrl ? { postImageUrl: post.postImageUrl } : {}),
              ...(!next.postUrl && post.postUrl ? { postUrl: post.postUrl } : {}),
              ...(!next.commentUrl && post.commentUrl ? { commentUrl: post.commentUrl } : {}),
              ...(next.postLikeCount === undefined && post.postLikeCount !== undefined ? { postLikeCount: post.postLikeCount } : {}),
              ...(next.postCommentCount === undefined && post.postCommentCount !== undefined ? { postCommentCount: post.postCommentCount } : {}),
              ...(next.postShareCount === undefined && post.postShareCount !== undefined ? { postShareCount: post.postShareCount } : {}),
              ...(next.commentLikeCount === undefined && post.commentLikeCount !== undefined ? { commentLikeCount: post.commentLikeCount } : {}),
              ...(next.commentReplyCount === undefined && post.commentReplyCount !== undefined ? { commentReplyCount: post.commentReplyCount } : {}),
              ...(post.commentReactions ? { commentReactions: post.commentReactions } : {}),
              ...(post.commentReactionCounts ? { commentReactionCounts: post.commentReactionCounts } : {}),
              ...(post.commentReactionTotal !== undefined ? { commentReactionTotal: post.commentReactionTotal } : {}),
              ...(post.commentLikers ? { commentLikers: post.commentLikers } : {}),
              ...(typeof post.commentLikedByPage === 'boolean'
                ? { commentLikedByPage: post.commentLikedByPage, likedByPage: post.commentLikedByPage, pageLiked: post.commentLikedByPage } : {}),
              ...(post.commentLikeCount !== undefined ? { commentLikeCount: post.commentLikeCount } : {}),
            };
          }
        }
        return next;
      })
    : baseItems;

  if (allowPersistCache && (mergedFreshThreads || hasPicsOrPosts) && items.length > 0) {
    cacheInboxSnapshot(items);
  }

  return {
    result: {
      ...merged,
      items,
      ...(typeof merged.total === 'number' ? { total: Math.max(merged.total, items.length) } : {}),
    },
    mergedFreshThreads,
  };
}

async function applyProfilePicMap<T extends { items: ChatBotConversation[]; total?: number }>(
  merged: T,
  opts?: { allowPersistCache?: boolean; forceRefresh?: boolean; awaitRefresh?: boolean }
): Promise<T> {
  // On manual refresh or 401 fallback, await the fresh feed directly so callers
  // receive the newest threads & settled freshness metadata in a single pass.
  if (opts?.awaitRefresh) {
    await refreshProfilePicMapInBackground({ force: opts.forceRefresh });
    const { result } = applyCachedPicsPostsAndThreads(merged, Boolean(opts?.allowPersistCache));
    return result;
  }
  // Fast non-blocking first paint: apply cached pics/posts/threads synchronously,
  // and kick off the fresh fetch in the background (deduped, 10s throttle).
  const { result } = applyCachedPicsPostsAndThreads(merged, Boolean(opts?.allowPersistCache));
  void refreshProfilePicMapInBackground({ force: opts?.forceRefresh });
  return result;
}

export async function fetchChatBotConversations(params: {
  page?: number;
  limit?: number;
  search?: string;
  outcome?: string;
  filter?: 'all' | 'unread' | 'human' | 'human_needed' | 'ai_active';
  botId?: string;
  includeTest?: boolean;
  onlyTest?: boolean;
  forceFresh?: boolean;
}): Promise<{
  items: ChatBotConversation[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  filterCounts: ChatInboxFilterCounts;
  storageStartedAt: string;
}> {
  const isUnfilteredPageOne =
    (!params.page || params.page === 1) &&
    !params.search &&
    (!params.filter || params.filter === 'all') &&
    (!params.outcome || params.outcome === 'all') &&
    (!params.botId || params.botId === 'all');

  const headers = await buildStaffAuthHeaders();
  const qs = new URLSearchParams();
  if (params.page) qs.set('page', String(params.page));
  if (params.limit) qs.set('limit', String(params.limit));
  if (params.search) qs.set('search', params.search);
  if (params.outcome && params.outcome !== 'all') qs.set('outcome', params.outcome);
  if (params.filter && params.filter !== 'all') qs.set('filter', params.filter);
  if (params.botId && params.botId === 'all') {
    // keep omitted
  } else if (params.botId && params.botId !== 'all') {
    qs.set('botId', params.botId);
  }
  if (params.includeTest) qs.set('includeTest', 'true');
  if (params.onlyTest) qs.set('onlyTest', 'true');

  const attemptStartedAt = Date.now();
  updateInboxFreshnessMeta({
    lastAttemptAt: attemptStartedAt,
    checkInFlight: true,
    checkStartedAt: attemptStartedAt,
    ...(!headers['Authorization'] ? { adminAuthFailed: true } : {}),
  });

  try {
    let res = await backendFetch(`/api/admin/chatbot/conversations?${qs}`, { headers });
    if ((res.status === 401 || res.status === 403) && headers['Authorization']) {
      const freshHeaders = await buildStaffAuthHeaders({}, true);
      if (freshHeaders['Authorization'] && freshHeaders['Authorization'] !== headers['Authorization']) {
        res = await backendFetch(`/api/admin/chatbot/conversations?${qs}`, { headers: freshHeaders });
      }
    }
    if (res.ok && isJsonContentResponse(res)) {
      const serverData = await res.json();
      calibrateFromResponse(res, serverData);
      const settledAt = Date.now();
      updateInboxFreshnessMeta({
        adminAuthFailed: false,
        consecutiveFailures: 0,
        lastSuccessAt: settledAt,
        checkInFlight: false,
        checkStartedAt: 0,
        lastSettledAt: settledAt,
      });
      const serverItems = Array.isArray(serverData.items)
        ? serverData.items.map((item: ChatBotConversation) => normalizeConversationProfilePicture(item))
        : [];
      const merged = await applyProfilePicMap(mergeConversationsWithUnified(serverItems, params), {
        allowPersistCache: isUnfilteredPageOne,
        forceRefresh: params.forceFresh,
        awaitRefresh: Boolean(params.forceFresh),
      });
      if (isUnfilteredPageOne) {
        cacheInboxSnapshot(merged.items);
      }
      return merged;
    }
    if (res.status === 401 || res.status === 403) {
      updateInboxFreshnessMeta({
        adminAuthFailed: true,
        checkInFlight: false,
        checkStartedAt: 0,
        lastSettledAt: Date.now(),
      });
    } else {
      updateInboxFreshnessMeta({
        consecutiveFailures: inboxFreshnessMeta.consecutiveFailures + 1,
        checkInFlight: false,
        checkStartedAt: 0,
        lastSettledAt: Date.now(),
      });
    }
  } catch {
    updateInboxFreshnessMeta({
      consecutiveFailures: inboxFreshnessMeta.consecutiveFailures + 1,
      checkInFlight: false,
      checkStartedAt: 0,
      lastSettledAt: Date.now(),
    });
  }
  const cachedFallback = readCachedInboxSnapshot();
  return await applyProfilePicMap(
    mergeConversationsWithUnified(cachedFallback.length > 0 ? cachedFallback : null, params),
    {
      allowPersistCache: isUnfilteredPageOne,
      forceRefresh: params.forceFresh,
      awaitRefresh: Boolean(params.forceFresh || inboxFreshnessMeta.adminAuthFailed),
    }
  );
}

export async function fetchSingleChatBotConversation(
  conversationId: string
): Promise<{ conversation: ChatBotConversation | null; deleted: boolean }> {
  const res = await staffAuthedBackendFetch(
    `/api/admin/chatbot/conversations/${encodeURIComponent(conversationId)}`,
    { method: 'GET' }
  );
  const parsed = await parseJsonResponseSafe<{ conversation: ChatBotConversation | null; deleted: boolean }>(
    res,
    'চ্যাট লোড ব্যর্থ'
  );
  return {
    ...parsed,
    conversation: parsed.conversation
      ? normalizeConversationProfilePicture(parsed.conversation)
      : null,
  };
}

function resolveAllServerSiblingIds(conversationId: string, mergedIds?: string[]): string[] {
  const localConv = getUnifiedConversationById(conversationId);
  const candidates = [
    conversationId,
    ...(Array.isArray(mergedIds) ? mergedIds : []),
    ...(Array.isArray(localConv?.mergedIds) ? localConv.mergedIds : []),
  ];
  const unique = Array.from(
    new Set(candidates.map((id) => String(id || '').trim()).filter((id) => id && !id.startsWith('sf-conv-')))
  );
  if (unique.length === 0 && conversationId) return [conversationId];
  return unique;
}

async function syncXadikStateToBackend(params: {
  conversationId: string;
  customerPhone?: string;
  customerName?: string;
  humanTakeover: boolean;
  staffName?: string;
  timestamp?: string;
  authHeaders?: Record<string, string>;
}): Promise<void> {
  if (typeof window === 'undefined' || !isPreviewEnvironment()) return;
  try {
    const snap = readXadikHandshakeSnapshot();
    const headers = params.authHeaders || (await buildStaffAuthHeaders());
    const conv = getUnifiedConversationById(params.conversationId);
    const canonPhone =
      canonicalizeBdPhone(params.customerPhone || conv?.customerPhone || '') || undefined;
    const body = JSON.stringify({
      env: 'test',
      conversationId: params.conversationId,
      customerPhone: canonPhone,
      customerName: params.customerName || conv?.customerName,
      humanTakeover: Boolean(params.humanTakeover),
      aiEnabled: !params.humanTakeover,
      staffName: params.staffName || 'Admin',
      widgetId: snap?.widgetId || undefined,
      timestamp: params.timestamp || getCalibratedNowIso(),
    });
    const res = await fetch('/api/admin/chatbot/xadik/sync-state', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        ...getEnvApiHeaders(),
        ...headers,
      },
      body,
    });
    if (res.ok && isJsonContentResponse(res)) {
      const data = await res.json().catch(() => null);
      calibrateFromResponse(res, data);
      if (data?.xadikSynced || data?.firestoreWritten) {
        const confirmedIso = maxIsoTimestamp(data?.serverTime, data?.timestamp, getCalibratedNowIso());
        persistMaxLastConfirmedAt(snap?.widgetId || 'default', confirmedIso);
        window.dispatchEvent(new CustomEvent(XADIK_SYNC_STATUS_EVENT));
      }
    }
  } catch {
    // Graceful when served strictly statically without Express
  }
}

export async function sendStaffHumanReply(
  conversationId: string,
  text: string,
  options?: {
    staffName?: string;
    staffId?: string;
    imageUrl?: string;
    messageId?: string;
    timestamp?: string;
    mergedIds?: string[];
    replyTo?: MessageQuoteSnapshot;
    replyToMessageId?: string;
    isRetry?: boolean;
  }
): Promise<ChatBotConversation> {
  const msgId =
    options?.messageId || `staff-${getCalibratedNowMs()}-${Math.random().toString(36).slice(2, 5)}`;
  const msgTs = options?.timestamp || getCalibratedNowIso();
  const existingBefore = getUnifiedConversationById(conversationId);
  const alreadyHasMsg = Boolean(
    existingBefore?.messages?.some((m) => m && (m.id === msgId || m.externalMessageId === msgId))
  );
  const localUpdated = alreadyHasMsg
    ? updateUnifiedStaffMessageDelivery(conversationId, msgId, {
        deliveryStatus: 'sending',
        deliveryError: null,
        messengerError: null,
      }) || existingBefore
    : addUnifiedStaffReply(conversationId, text, options?.staffName || 'Staff', options?.imageUrl, {
        messageId: msgId,
        timestamp: msgTs,
        staffId: options?.staffId,
        deliveryStatus: 'sending',
        replyTo: options?.replyTo,
        replyToMessageId: options?.replyToMessageId || options?.replyTo?.messageId,
      });

  const targetIds = resolveAllServerSiblingIds(conversationId, options?.mergedIds);
  const primaryTargetId = targetIds[0] || conversationId;
  const siblingIds = targetIds.slice(1);

  try {
    const headers = await buildStaffAuthHeaders();
    const res = await backendFetch(
      `/api/admin/chatbot/conversations/${encodeURIComponent(primaryTargetId)}/staff-reply`,
      {
        method: 'POST',
        headers,
        body: JSON.stringify({
          text,
          imageUrl: options?.imageUrl,
          staffName: options?.staffName,
          staffId: options?.staffId,
          messageId: msgId,
          timestamp: msgTs,
          ...(options?.replyTo ? { replyTo: options.replyTo } : {}),
          ...(options?.replyToMessageId || options?.replyTo?.messageId
            ? { replyToMessageId: options?.replyToMessageId || options?.replyTo?.messageId }
            : {}),
        }),
      },
      STAFF_REPLY_TIMEOUT_MS
    );

    if (!res.ok || !isJsonContentResponse(res)) {
      let serverErr = '';
      if (isJsonContentResponse(res)) {
        const errData = await res.json().catch(() => ({}));
        serverErr = String(errData?.message || errData?.error || '').trim();
      }
      const errMsg = serverErr || `রিপ্লাই পাঠানো যায়নি (HTTP ${res.status})`;
      const failedConv = updateUnifiedStaffMessageDelivery(conversationId, msgId, {
        deliveryStatus: 'failed',
        deliveryError: errMsg,
      });
      throw createHttpStatusError(errMsg, res.status, failedConv);
    }

    const data = await res.json().catch(() => ({}));
    calibrateFromResponse(res, data);

    const serverConv = (data?.conversation as ChatBotConversation | undefined) || null;
    const returnedMsg = serverConv?.messages?.find(
      (m: any) => m && (m.id === msgId || m.externalMessageId === msgId)
    );
    const backendFailed =
      data?.messengerSend?.ok === false || returnedMsg?.deliveryStatus === 'failed';
    const backendPending =
      !backendFailed &&
      (returnedMsg?.deliveryStatus === 'pending' || returnedMsg?.deliveryStatus === 'sending');

    if (backendFailed) {
      const failErr = String(
        data?.messengerSend?.error ||
          returnedMsg?.messengerError ||
          'Messenger-এ মেসেজ পাঠানো যায়নি'
      ).trim();
      const failedConv = updateUnifiedStaffMessageDelivery(conversationId, msgId, {
        deliveryStatus: 'failed',
        deliveryError: failErr,
        messengerDelivered: false,
        messengerError: failErr,
      });
      const reconciledFail = serverConv
        ? reconcileUnifiedConversationFromServer(serverConv) || failedConv || serverConv
        : failedConv;
      throw createHttpStatusError(failErr, 502, reconciledFail);
    }

    // Only keep siblings paused & sync XADIK after server confirmed primary staff reply
    if (siblingIds.length > 0) {
      void Promise.allSettled(
        siblingIds.map((sid) =>
          backendFetch(
            `/api/admin/chatbot/conversations/${encodeURIComponent(sid)}/takeover`,
            { method: 'POST', headers },
            6_000
          )
        )
      );
    }
    void syncXadikStateToBackend({
      conversationId: primaryTargetId,
      customerPhone: localUpdated?.customerPhone || serverConv?.customerPhone,
      customerName: localUpdated?.customerName || serverConv?.customerName,
      humanTakeover: true,
      staffName: options?.staffName || 'Staff',
      timestamp: msgTs,
      authHeaders: headers,
    });

    const snap = readXadikHandshakeSnapshot();
    const confirmedIso = maxIsoTimestamp(
      data?.serverTime,
      data?.xadikSync?.syncedAt,
      getCalibratedNowIso()
    );
    if (snap?.widgetId || data?.xadikSync?.synced) {
      persistMaxLastConfirmedAt(snap?.widgetId || 'default', confirmedIso);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent(XADIK_SYNC_STATUS_EVENT));
      }
    }

    const baseReplyMs = Date.parse(returnedMsg?.timestamp || msgTs) || getCalibratedNowMs();
    const lagFallbackResumeIso = new Date(baseReplyMs + 6 * 60_000).toISOString();
    const confirmedAiResumeAt = serverConv?.aiResumeAt ?? lagFallbackResumeIso;

    if (!backendPending) {
      updateUnifiedStaffMessageDelivery(conversationId, msgId, {
        deliveryStatus:
          returnedMsg?.deliveryStatus && returnedMsg.deliveryStatus !== 'pending'
            ? returnedMsg.deliveryStatus
            : 'sent',
        deliveryError: null,
        messengerDelivered: returnedMsg?.messengerDelivered ?? (data?.messengerSend?.ok ? true : undefined),
        messengerError: null,
        lastStaffReplyAt: returnedMsg?.timestamp || msgTs,
        aiResumeAt: confirmedAiResumeAt,
      });
    }

    const patchedServerConv: ChatBotConversation | null = serverConv
      ? {
          ...serverConv,
          aiResumeAt: confirmedAiResumeAt,
          lastStaffReplyAt: returnedMsg?.timestamp || msgTs,
          messages: (serverConv.messages || []).map((m: any) =>
            m?.id === msgId || m?.externalMessageId === msgId
              ? {
                  ...m,
                  deliveryStatus: backendPending
                    ? 'sending'
                    : m.deliveryStatus && m.deliveryStatus !== 'pending'
                      ? m.deliveryStatus
                      : 'sent',
                  ...(options?.staffName
                    ? {
                        staffName:
                          pickPreferredStaffName(m.staffName, options.staffName) || options.staffName,
                      }
                    : {}),
                  ...(options?.staffId && !m.staffId ? { staffId: options.staffId } : {}),
                }
              : m
          ),
        }
      : null;

    if (patchedServerConv) {
      const reconciled = reconcileUnifiedConversationFromServer(patchedServerConv);
      return reconciled || patchedServerConv;
    }

    const refreshedLocal = getUnifiedConversationById(conversationId);
    if (refreshedLocal) {
      return {
        ...refreshedLocal,
        aiResumeAt: confirmedAiResumeAt,
        lastStaffReplyAt: msgTs,
      };
    }
    throw createHttpStatusError('কথোপকথন পাওয়া যায়নি');
  } catch (err: any) {
    if (err?.conversation || typeof err?.status === 'number') {
      throw err;
    }
    const errMsg = String(err?.message || 'নেটওয়ার্ক ত্রুটি — রিপ্লাই পাঠানো যায়নি');
    const failedConv = updateUnifiedStaffMessageDelivery(conversationId, msgId, {
      deliveryStatus: 'failed',
      deliveryError: errMsg,
    });
    throw createHttpStatusError(errMsg, undefined, failedConv);
  }
}

export interface SendStaffProductCardsPayload {
  conversationId: string;
  channel: StaffProductCardChannel;
  productIds: string[];
  staffName: string;
  staffId?: string;
  messageId: string;
  timestamp: string;
}

export interface SendStaffProductCardsResult {
  conversation: ChatBotConversation;
  messageId: string;
  deliveryStatus: 'sent' | 'delivered' | 'seen' | 'sending';
  payload: SendStaffProductCardsPayload;
}

export interface SendStaffOfferCardPayload {
  conversationId: string;
  channel: string;
  offerId: string;
  couponCode: string;
  staffName: string;
  staffId?: string;
  messageId: string;
  timestamp: string;
  offerCard?: ChatOfferCardSnapshot;
}

export interface SendStaffOfferCardResult {
  ok: true;
  messageId: string;
  deliveryStatus: 'sent' | 'delivered' | 'seen' | 'sending';
  conversation: ChatBotConversation;
  offerCard: ChatOfferCardSnapshot;
}

/**
 * Send 1 active offer/coupon card as a staff reply.
 * Strictly requires backend confirmation before recording the message as sent
 * or triggering human takeover / XADIK state sync. Never fakes success.
 */
export async function sendStaffOfferCard(
  conversationId: string,
  channel: string,
  offer: ChatOfferCardSnapshot,
  options?: {
    staffName?: string;
    staffId?: string;
    messageId?: string;
    timestamp?: string;
    mergedIds?: string[];
  }
): Promise<SendStaffOfferCardResult> {
  if (!isStaffProductCardChannelSupported(channel)) {
    throw createHttpStatusError('এই চ্যানেলে কার্ড পাঠানো যাবে না', 400);
  }

  const offerId = String(offer?.offerId || offer?.id || '').trim();
  const couponCode = String(offer?.couponCode || '').trim().toUpperCase();
  if (!offerId && !couponCode) {
    throw createHttpStatusError('কমপক্ষে ১টি অফার নির্বাচন করুন', 400);
  }

  const msgId =
    options?.messageId ||
    `staff-offer-${getCalibratedNowMs()}-${Math.random().toString(36).slice(2, 6)}`;
  const msgTs = options?.timestamp || getCalibratedNowIso();
  const staffName = String(options?.staffName || 'Staff').trim() || 'Staff';

  const targetIds = resolveAllServerSiblingIds(conversationId, options?.mergedIds);
  const primaryTargetId = targetIds[0] || conversationId;
  const siblingIds = targetIds.slice(1);

  const payload: SendStaffOfferCardPayload = {
    conversationId: primaryTargetId,
    channel,
    offerId: offerId || couponCode,
    couponCode,
    staffName,
    ...(options?.staffId ? { staffId: options.staffId } : {}),
    messageId: msgId,
    timestamp: msgTs,
    offerCard: offer,
  };

  let res: Response;
  try {
    res = await staffAuthedBackendFetch(
      STAFF_OFFER_CARD_ENDPOINT,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
      STAFF_REPLY_TIMEOUT_MS,
      'পাঠানো যায়নি, আবার চেষ্টা করুন'
    );

    if (!res.ok || !isJsonContentResponse(res)) {
      let serverErr = '';
      if (isJsonContentResponse(res)) {
        const errData = await res.json().catch(() => ({}));
        serverErr = String(errData?.message || errData?.error || '').trim();
      }
      const fallbackErr =
        res.status === 404
          ? 'অফার কার্ড পাঠানোর সার্ভার রুট এখনো চালু হয়নি (HTTP 404)'
          : res.status === 401
            ? 'পাঠানো যায়নি, আবার চেষ্টা করুন'
            : `অফার কার্ড পাঠানো যায়নি (HTTP ${res.status})`;
      const errMsg = serverErr
        ? sanitizeChatbotAuthErrorMessage(serverErr, 'পাঠানো যায়নি, আবার চেষ্টা করুন')
        : fallbackErr;
      throw createHttpStatusError(errMsg, res.status);
    }

    const data = await res.json().catch(() => null);
    if (!data || typeof data !== 'object') {
      throw createHttpStatusError('সার্ভার থেকে সঠিক উত্তর পাওয়া যায়নি', res.status);
    }
    calibrateFromResponse(res, data);

    const serverConv = (data?.conversation as ChatBotConversation | undefined) || null;
    const returnedMsg =
      (data?.message as any) ||
      serverConv?.messages?.find(
        (m: any) => m && (m.id === msgId || m.externalMessageId === msgId)
      );

    const backendFailed =
      data?.ok === false ||
      data?.messengerSend?.ok === false ||
      data?.whatsappSend?.ok === false ||
      returnedMsg?.deliveryStatus === 'failed';

    if (backendFailed) {
      const failErr = String(
        data?.whatsappSend?.error ||
          data?.messengerSend?.error ||
          returnedMsg?.whatsappError ||
          returnedMsg?.messengerError ||
          data?.message ||
          data?.error ||
          (channel === 'whatsapp'
            ? 'WhatsApp-এ অফার কার্ড পাঠানো যায়নি'
            : channel === 'messenger'
              ? 'Messenger-এ অফার কার্ড পাঠানো যায়নি'
              : 'পাঠানো যায়নি, আবার চেষ্টা করুন')
      ).trim();
      throw createHttpStatusError(
        sanitizeChatbotAuthErrorMessage(failErr, 'পাঠানো যায়নি, আবার চেষ্টা করুন'),
        res.status >= 400 ? res.status : 502
      );
    }

    const backendPending =
      returnedMsg?.deliveryStatus === 'pending' || returnedMsg?.deliveryStatus === 'sending';
    const confirmedDeliveryStatus: 'sent' | 'delivered' | 'seen' | 'sending' = backendPending
      ? 'sending'
      : returnedMsg?.deliveryStatus === 'seen'
        ? 'seen'
        : returnedMsg?.deliveryStatus === 'delivered'
          ? 'delivered'
          : 'sent';

    const headers = await buildStaffAuthHeaders();
    if (siblingIds.length > 0) {
      void Promise.allSettled(
        siblingIds.map((sid) =>
          backendFetch(
            `/api/admin/chatbot/conversations/${encodeURIComponent(sid)}/takeover`,
            { method: 'POST', headers },
            6_000
          )
        )
      );
    }

    const existingBefore = getUnifiedConversationById(conversationId);
    void syncXadikStateToBackend({
      conversationId: primaryTargetId,
      customerPhone: existingBefore?.customerPhone || serverConv?.customerPhone,
      customerName: existingBefore?.customerName || serverConv?.customerName,
      humanTakeover: true,
      staffName,
      timestamp: msgTs,
      authHeaders: headers,
    });

    const snap = readXadikHandshakeSnapshot();
    const confirmedIso = maxIsoTimestamp(
      data?.serverTime,
      data?.xadikSync?.syncedAt,
      getCalibratedNowIso()
    );
    if (snap?.widgetId || data?.xadikSync?.synced) {
      persistMaxLastConfirmedAt(snap?.widgetId || 'default', confirmedIso);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent(XADIK_SYNC_STATUS_EVENT));
      }
    }

    const confirmedOfferCard: ChatOfferCardSnapshot =
      (returnedMsg?.offerCard as ChatOfferCardSnapshot) ||
      (Array.isArray(returnedMsg?.offerCards) && returnedMsg.offerCards[0]) ||
      (data?.offerCard as ChatOfferCardSnapshot) ||
      offer;

    const baseReplyMs = Date.parse(returnedMsg?.timestamp || msgTs) || getCalibratedNowMs();
    const lagFallbackResumeIso = new Date(baseReplyMs + 6 * 60_000).toISOString();
    const confirmedAiResumeAt = serverConv?.aiResumeAt ?? lagFallbackResumeIso;
    const confirmedReplyTs = returnedMsg?.timestamp || msgTs;

    const alreadyHasMsg = Boolean(
      existingBefore?.messages?.some((m) => m && (m.id === msgId || m.externalMessageId === msgId))
    );
    const localUpdated = alreadyHasMsg
      ? updateUnifiedStaffMessageDelivery(conversationId, msgId, {
          deliveryStatus: confirmedDeliveryStatus,
          deliveryError: null,
          messengerDelivered:
            returnedMsg?.messengerDelivered ?? (data?.messengerSend?.ok ? true : undefined),
          messengerError: null,
          lastStaffReplyAt: confirmedReplyTs,
          aiResumeAt: confirmedAiResumeAt,
        })
      : addUnifiedStaffReply(conversationId, String(returnedMsg?.text || ''), staffName, undefined, {
          messageId: msgId,
          timestamp: confirmedReplyTs,
          staffId: options?.staffId,
          deliveryStatus: confirmedDeliveryStatus,
          offerCard: confirmedOfferCard,
          offerCards: [confirmedOfferCard],
          messageType: 'offer_card',
        });

    if (!alreadyHasMsg && localUpdated) {
      updateUnifiedStaffMessageDelivery(conversationId, msgId, {
        deliveryStatus: confirmedDeliveryStatus,
        deliveryError: null,
        messengerDelivered:
          returnedMsg?.messengerDelivered ?? (data?.messengerSend?.ok ? true : undefined),
        messengerError: null,
        lastStaffReplyAt: confirmedReplyTs,
        aiResumeAt: confirmedAiResumeAt,
      });
    }

    const patchedServerConv: ChatBotConversation | null = serverConv
      ? {
          ...serverConv,
          humanTakeover: true,
          humanRequested: false,
          aiEnabled: false,
          takenOverBy: pickPreferredStaffName(staffName, serverConv.takenOverBy) || staffName,
          aiResumeAt: confirmedAiResumeAt,
          lastStaffReplyAt: confirmedReplyTs,
          messages: (serverConv.messages || []).map((m: any) =>
            m?.id === msgId || m?.externalMessageId === msgId
              ? {
                  ...m,
                  sender: 'staff' as const,
                  senderType: 'staff' as const,
                  deliveryStatus: confirmedDeliveryStatus,
                  syncStatus: confirmedDeliveryStatus === 'sending' ? 'sending' : 'synced',
                  messageType: m.messageType || 'offer_card',
                  offerCard: m.offerCard || confirmedOfferCard,
                  offerCards:
                    Array.isArray(m.offerCards) && m.offerCards.length > 0
                      ? m.offerCards
                      : [confirmedOfferCard],
                }
              : m
          ),
        }
      : null;

    const finalConv =
      patchedServerConv ||
      localUpdated ||
      getUnifiedConversationById(conversationId) || {
        id: conversationId,
        channel,
        humanTakeover: true,
        aiEnabled: false,
        takenOverBy: staffName,
        aiResumeAt: confirmedAiResumeAt,
        lastStaffReplyAt: confirmedReplyTs,
        updatedAt: confirmedReplyTs,
        messages: [
          {
            id: msgId,
            externalMessageId: msgId,
            sender: 'staff',
            senderType: 'staff',
            staffName,
            text: '',
            messageType: 'offer_card',
            offerCard: confirmedOfferCard,
            offerCards: [confirmedOfferCard],
            deliveryStatus: confirmedDeliveryStatus,
            syncStatus: confirmedDeliveryStatus === 'sending' ? 'sending' : 'synced',
            timestamp: confirmedReplyTs,
          },
        ],
      };

    return {
      ok: true,
      messageId: msgId,
      deliveryStatus: confirmedDeliveryStatus,
      conversation: finalConv as ChatBotConversation,
      offerCard: confirmedOfferCard,
    };
  } catch (err: any) {
    if (err?.status || err?.httpStatus) throw err;
    throw createHttpStatusError(err?.message || 'অফার কার্ড পাঠানো যায়নি', 0);
  }
}

export interface SendStaffOrderFormPayload {
  conversationId: string;
  channel: string;
  productId: string;
  productName: string;
  variant?: string;
  color?: string;
  size?: string;
  qty?: number;
  couponCode?: string;
  formUrl: string;
  staffName: string;
  staffId?: string;
  messageId: string;
  timestamp: string;
  orderFormCard?: {
    productId: string;
    productName: string;
    image?: string;
    formUrl: string;
    ctaLabel?: string;
  };
}

export interface SendStaffOrderFormResult {
  ok: true;
  messageId: string;
  deliveryStatus: 'sent' | 'delivered' | 'seen' | 'sending';
  conversation: ChatBotConversation;
  formUrl: string;
  orderFormCard: NonNullable<SendStaffOrderFormPayload['orderFormCard']>;
}

/**
 * Send a Messenger webview order-form button for 1 selected product as a staff reply.
 * Strictly requires backend confirmation before marking Sent or triggering takeover.
 */
export async function sendStaffOrderForm(
  conversationId: string,
  channel: string,
  product: {
    id: string;
    name: string;
    image?: string;
    variant?: string;
    color?: string;
    size?: string;
    qty?: number;
    couponCode?: string;
    formUrl: string;
  },
  options?: {
    staffName?: string;
    staffId?: string;
    messageId?: string;
    timestamp?: string;
    mergedIds?: string[];
  }
): Promise<SendStaffOrderFormResult> {
  if (!isStaffProductCardChannelSupported(channel)) {
    throw createHttpStatusError('এই চ্যানেলে কার্ড পাঠানো যাবে না', 400);
  }

  const productId = String(product?.id || '').trim();
  const productName = String(product?.name || '').trim();
  const formUrl = String(product?.formUrl || '').trim();
  if (!productId || !formUrl) {
    throw createHttpStatusError('অর্ডার ফর্ম পাঠাতে ১টি পণ্য নির্বাচন করুন', 400);
  }

  const msgId =
    options?.messageId ||
    `staff-order-form-${getCalibratedNowMs()}-${Math.random().toString(36).slice(2, 6)}`;
  const msgTs = options?.timestamp || getCalibratedNowIso();
  const staffName = String(options?.staffName || 'Staff').trim() || 'Staff';

  const targetIds = resolveAllServerSiblingIds(conversationId, options?.mergedIds);
  const primaryTargetId = targetIds[0] || conversationId;
  const siblingIds = targetIds.slice(1);

  const orderFormCard: NonNullable<SendStaffOrderFormPayload['orderFormCard']> = {
    productId,
    productName: productName || 'পণ্য',
    ...(product.image ? { image: product.image } : {}),
    formUrl,
    ctaLabel: 'অর্ডার ফর্ম খুলুন',
  };

  const payload: SendStaffOrderFormPayload = {
    conversationId: primaryTargetId,
    channel,
    productId,
    productName: productName || 'পণ্য',
    ...(product.variant ? { variant: product.variant } : {}),
    ...(product.color ? { color: product.color } : {}),
    ...(product.size ? { size: product.size } : {}),
    qty: Math.max(1, Math.round(Number(product.qty || 1))),
    ...(product.couponCode ? { couponCode: product.couponCode.toUpperCase() } : {}),
    formUrl,
    staffName,
    ...(options?.staffId ? { staffId: options.staffId } : {}),
    messageId: msgId,
    timestamp: msgTs,
    orderFormCard,
  };

  try {
    const res = await staffAuthedBackendFetch(
      STAFF_ORDER_FORM_ENDPOINT,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
      STAFF_REPLY_TIMEOUT_MS,
      'পাঠানো যায়নি, আবার চেষ্টা করুন'
    );

    if (!res.ok || !isJsonContentResponse(res)) {
      let serverErr = '';
      if (isJsonContentResponse(res)) {
        const errData = await res.json().catch(() => ({}));
        serverErr = String(errData?.message || errData?.error || '').trim();
      }
      const fallbackErr =
        res.status === 404
          ? 'অর্ডার ফর্ম পাঠানোর সার্ভার রুট এখনো চালু হয়নি (HTTP 404)'
          : res.status === 401
            ? 'পাঠানো যায়নি, আবার চেষ্টা করুন'
            : `অর্ডার ফর্ম পাঠানো যায়নি (HTTP ${res.status})`;
      const errMsg = serverErr
        ? sanitizeChatbotAuthErrorMessage(serverErr, 'পাঠানো যায়নি, আবার চেষ্টা করুন')
        : fallbackErr;
      throw createHttpStatusError(errMsg, res.status);
    }

    const data = await res.json().catch(() => null);
    if (!data || typeof data !== 'object') {
      throw createHttpStatusError('সার্ভার থেকে সঠিক উত্তর পাওয়া যায়নি', res.status);
    }
    calibrateFromResponse(res, data);

    const serverConv = (data?.conversation as ChatBotConversation | undefined) || null;
    const returnedMsg =
      (data?.message as any) ||
      serverConv?.messages?.find(
        (m: any) => m && (m.id === msgId || m.externalMessageId === msgId)
      );

    const backendFailed =
      data?.ok === false ||
      data?.messengerSend?.ok === false ||
      data?.whatsappSend?.ok === false ||
      returnedMsg?.deliveryStatus === 'failed';

    if (backendFailed) {
      const failErr = String(
        data?.whatsappSend?.error ||
          data?.messengerSend?.error ||
          returnedMsg?.whatsappError ||
          returnedMsg?.messengerError ||
          data?.message ||
          data?.error ||
          (channel === 'whatsapp'
            ? 'WhatsApp-এ অর্ডার ফর্ম পাঠানো যায়নি'
            : channel === 'messenger'
              ? 'Messenger-এ অর্ডার ফর্ম পাঠানো যায়নি'
              : 'পাঠানো যায়নি, আবার চেষ্টা করুন')
      ).trim();
      throw createHttpStatusError(
        sanitizeChatbotAuthErrorMessage(failErr, 'পাঠানো যায়নি, আবার চেষ্টা করুন'),
        res.status >= 400 ? res.status : 502
      );
    }

    const backendPending =
      returnedMsg?.deliveryStatus === 'pending' || returnedMsg?.deliveryStatus === 'sending';
    const confirmedDeliveryStatus: 'sent' | 'delivered' | 'seen' | 'sending' = backendPending
      ? 'sending'
      : returnedMsg?.deliveryStatus === 'seen'
        ? 'seen'
        : returnedMsg?.deliveryStatus === 'delivered'
          ? 'delivered'
          : 'sent';

    const headers = await buildStaffAuthHeaders();
    if (siblingIds.length > 0) {
      void Promise.allSettled(
        siblingIds.map((sid) =>
          backendFetch(
            `/api/admin/chatbot/conversations/${encodeURIComponent(sid)}/takeover`,
            { method: 'POST', headers },
            6_000
          )
        )
      );
    }

    const existingBefore = getUnifiedConversationById(conversationId);
    void syncXadikStateToBackend({
      conversationId: primaryTargetId,
      customerPhone: existingBefore?.customerPhone || serverConv?.customerPhone,
      customerName: existingBefore?.customerName || serverConv?.customerName,
      humanTakeover: true,
      staffName,
      timestamp: msgTs,
      authHeaders: headers,
    });

    const snap = readXadikHandshakeSnapshot();
    const confirmedIso = maxIsoTimestamp(
      data?.serverTime,
      data?.xadikSync?.syncedAt,
      getCalibratedNowIso()
    );
    if (snap?.widgetId || data?.xadikSync?.synced) {
      persistMaxLastConfirmedAt(snap?.widgetId || 'default', confirmedIso);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent(XADIK_SYNC_STATUS_EVENT));
      }
    }

    const baseReplyMs = Date.parse(returnedMsg?.timestamp || msgTs) || getCalibratedNowMs();
    const lagFallbackResumeIso = new Date(baseReplyMs + 6 * 60_000).toISOString();
    const confirmedAiResumeAt = serverConv?.aiResumeAt ?? lagFallbackResumeIso;
    const confirmedReplyTs = returnedMsg?.timestamp || msgTs;

    const alreadyHasMsg = Boolean(
      existingBefore?.messages?.some((m) => m && (m.id === msgId || m.externalMessageId === msgId))
    );
    const localUpdated = alreadyHasMsg
      ? updateUnifiedStaffMessageDelivery(conversationId, msgId, {
          deliveryStatus: confirmedDeliveryStatus,
          deliveryError: null,
          messengerDelivered:
            returnedMsg?.messengerDelivered ?? (data?.messengerSend?.ok ? true : undefined),
          messengerError: null,
          lastStaffReplyAt: confirmedReplyTs,
          aiResumeAt: confirmedAiResumeAt,
        })
      : addUnifiedStaffReply(
          conversationId,
          String(returnedMsg?.text || `অর্ডার ফর্ম: ${productName}`),
          staffName,
          undefined,
          {
            messageId: msgId,
            timestamp: confirmedReplyTs,
            staffId: options?.staffId,
            deliveryStatus: confirmedDeliveryStatus,
            orderFormUrl: formUrl,
            orderFormCard,
            messageType: 'order_form',
          }
        );

    const finalConv =
      serverConv ||
      localUpdated ||
      getUnifiedConversationById(conversationId) || {
        id: conversationId,
        channel,
        humanTakeover: true,
        aiEnabled: false,
        takenOverBy: staffName,
        aiResumeAt: confirmedAiResumeAt,
        lastStaffReplyAt: confirmedReplyTs,
        updatedAt: confirmedReplyTs,
        messages: [
          {
            id: msgId,
            externalMessageId: msgId,
            sender: 'staff' as const,
            senderType: 'staff' as const,
            staffName,
            text: `অর্ডার ফর্ম: ${productName}`,
            messageType: 'order_form',
            orderFormUrl: formUrl,
            orderFormCard,
            deliveryStatus: confirmedDeliveryStatus,
            syncStatus: confirmedDeliveryStatus === 'sending' ? 'sending' : 'synced',
            timestamp: confirmedReplyTs,
          },
        ],
      };

    return {
      ok: true,
      messageId: msgId,
      deliveryStatus: confirmedDeliveryStatus,
      conversation: finalConv as ChatBotConversation,
      formUrl,
      orderFormCard,
    };
  } catch (err: any) {
    if (err?.status || err?.httpStatus) throw err;
    throw createHttpStatusError(err?.message || 'অর্ডার ফর্ম পাঠানো যায়নি', 0);
  }
}

/**
 * Send 1..6 catalog product cards as a staff reply.
 * Strictly requires backend confirmation before recording the message as sent
 * or triggering human takeover / XADIK state sync. Never fakes success.
 */
export async function sendStaffProductCards(
  conversationId: string,
  channel: string,
  productIds: string[],
  options?: {
    staffName?: string;
    staffId?: string;
    cards?: ChatProductCardSnapshot[];
    messageId?: string;
    timestamp?: string;
    mergedIds?: string[];
  }
): Promise<SendStaffProductCardsResult> {
  if (!isStaffProductCardChannelSupported(channel)) {
    throw createHttpStatusError('এই চ্যানেলে কার্ড পাঠানো যাবে না', 400);
  }

  const uniqueProductIds = Array.from(
    new Set((productIds || []).map((id) => String(id || '').trim()).filter(Boolean))
  ).slice(0, MAX_STAFF_PRODUCT_CARDS);

  if (uniqueProductIds.length === 0) {
    throw createHttpStatusError('কমপক্ষে ১টি পণ্য নির্বাচন করুন', 400);
  }

  const msgId =
    options?.messageId ||
    `staff-card-${getCalibratedNowMs()}-${Math.random().toString(36).slice(2, 6)}`;
  const msgTs = options?.timestamp || getCalibratedNowIso();
  const staffName = String(options?.staffName || 'Staff').trim() || 'Staff';

  const targetIds = resolveAllServerSiblingIds(conversationId, options?.mergedIds);
  const primaryTargetId = targetIds[0] || conversationId;
  const siblingIds = targetIds.slice(1);

  const payload: SendStaffProductCardsPayload = {
    conversationId: primaryTargetId,
    channel,
    productIds: uniqueProductIds,
    staffName,
    ...(options?.staffId ? { staffId: options.staffId } : {}),
    messageId: msgId,
    timestamp: msgTs,
  };

  let res: Response;
  try {
    res = await staffAuthedBackendFetch(
      STAFF_PRODUCT_CARD_ENDPOINT,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
      STAFF_REPLY_TIMEOUT_MS,
      'পাঠানো যায়নি, আবার চেষ্টা করুন'
    );

    if (!res.ok || !isJsonContentResponse(res)) {
      let serverErr = '';
      if (isJsonContentResponse(res)) {
        const errData = await res.json().catch(() => ({}));
        serverErr = String(errData?.message || errData?.error || '').trim();
      }
      const fallbackErr =
        res.status === 404
          ? 'কার্ড পাঠানোর সার্ভার রুট এখনো চালু হয়নি (HTTP 404)'
          : res.status === 401
            ? 'পাঠানো যায়নি, আবার চেষ্টা করুন'
            : `পণ্য কার্ড পাঠানো যায়নি (HTTP ${res.status})`;
      const errMsg = serverErr
        ? sanitizeChatbotAuthErrorMessage(serverErr, 'পাঠানো যায়নি, আবার চেষ্টা করুন')
        : fallbackErr;
      throw createHttpStatusError(errMsg, res.status);
    }

    const data = await res.json().catch(() => null);
    if (!data || typeof data !== 'object') {
      throw createHttpStatusError('সার্ভার থেকে সঠিক উত্তর পাওয়া যায়নি', res.status);
    }
    calibrateFromResponse(res, data);

    const serverConv = (data?.conversation as ChatBotConversation | undefined) || null;
    const returnedMsg =
      (data?.message as any) ||
      serverConv?.messages?.find(
        (m: any) => m && (m.id === msgId || m.externalMessageId === msgId)
      );

    const backendFailed =
      data?.ok === false ||
      data?.messengerSend?.ok === false ||
      data?.whatsappSend?.ok === false ||
      returnedMsg?.deliveryStatus === 'failed';

    if (backendFailed) {
      const failErr = String(
        data?.whatsappSend?.error ||
          data?.messengerSend?.error ||
          returnedMsg?.whatsappError ||
          returnedMsg?.messengerError ||
          data?.message ||
          data?.error ||
          (channel === 'whatsapp'
            ? 'WhatsApp-এ পণ্য কার্ড পাঠানো যায়নি'
            : channel === 'messenger'
              ? 'Messenger-এ পণ্য কার্ড পাঠানো যায়নি'
              : 'পাঠানো যায়নি, আবার চেষ্টা করুন')
      ).trim();
      throw createHttpStatusError(
        sanitizeChatbotAuthErrorMessage(failErr, 'পাঠানো যায়নি, আবার চেষ্টা করুন'),
        res.status >= 400 ? res.status : 502
      );
    }

    const backendPending =
      returnedMsg?.deliveryStatus === 'pending' || returnedMsg?.deliveryStatus === 'sending';
    const confirmedDeliveryStatus: 'sent' | 'delivered' | 'seen' | 'sending' = backendPending
      ? 'sending'
      : returnedMsg?.deliveryStatus === 'seen'
        ? 'seen'
        : returnedMsg?.deliveryStatus === 'delivered'
          ? 'delivered'
          : 'sent';

    // Only pause siblings & sync XADIK after server confirmed sending the card
    const headers = await buildStaffAuthHeaders();
    if (siblingIds.length > 0) {
      void Promise.allSettled(
        siblingIds.map((sid) =>
          backendFetch(
            `/api/admin/chatbot/conversations/${encodeURIComponent(sid)}/takeover`,
            { method: 'POST', headers },
            6_000
          )
        )
      );
    }

    const existingBefore = getUnifiedConversationById(conversationId);
    void syncXadikStateToBackend({
      conversationId: primaryTargetId,
      customerPhone: existingBefore?.customerPhone || serverConv?.customerPhone,
      customerName: existingBefore?.customerName || serverConv?.customerName,
      humanTakeover: true,
      staffName,
      timestamp: msgTs,
      authHeaders: headers,
    });

    const snap = readXadikHandshakeSnapshot();
    const confirmedIso = maxIsoTimestamp(
      data?.serverTime,
      data?.xadikSync?.syncedAt,
      getCalibratedNowIso()
    );
    if (snap?.widgetId || data?.xadikSync?.synced) {
      persistMaxLastConfirmedAt(snap?.widgetId || 'default', confirmedIso);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent(XADIK_SYNC_STATUS_EVENT));
      }
    }

    const serverCards = Array.isArray(returnedMsg?.productCards) && returnedMsg.productCards.length > 0
      ? (returnedMsg.productCards as ChatProductCardSnapshot[])
      : Array.isArray(returnedMsg?.suggestedProducts) && returnedMsg.suggestedProducts.length > 0
        ? (returnedMsg.suggestedProducts as ChatProductCardSnapshot[])
        : Array.isArray(data?.productCards) && data.productCards.length > 0
          ? (data.productCards as ChatProductCardSnapshot[])
          : options?.cards || [];

    const baseReplyMs = Date.parse(returnedMsg?.timestamp || msgTs) || getCalibratedNowMs();
    const lagFallbackResumeIso = new Date(baseReplyMs + 6 * 60_000).toISOString();
    const confirmedAiResumeAt = serverConv?.aiResumeAt ?? lagFallbackResumeIso;
    const confirmedReplyTs = returnedMsg?.timestamp || msgTs;

    const alreadyHasMsg = Boolean(
      existingBefore?.messages?.some((m) => m && (m.id === msgId || m.externalMessageId === msgId))
    );
    const localUpdated = alreadyHasMsg
      ? updateUnifiedStaffMessageDelivery(conversationId, msgId, {
          deliveryStatus: confirmedDeliveryStatus,
          deliveryError: null,
          messengerDelivered:
            returnedMsg?.messengerDelivered ?? (data?.messengerSend?.ok ? true : undefined),
          messengerError: null,
          lastStaffReplyAt: confirmedReplyTs,
          aiResumeAt: confirmedAiResumeAt,
        })
      : addUnifiedStaffReply(conversationId, String(returnedMsg?.text || ''), staffName, undefined, {
          messageId: msgId,
          timestamp: confirmedReplyTs,
          staffId: options?.staffId,
          deliveryStatus: confirmedDeliveryStatus,
          productCards: serverCards,
          suggestedProducts: serverCards,
          suggestedProductIds: uniqueProductIds,
          messageType: 'product_card',
        });

    if (!alreadyHasMsg && localUpdated) {
      updateUnifiedStaffMessageDelivery(conversationId, msgId, {
        deliveryStatus: confirmedDeliveryStatus,
        deliveryError: null,
        messengerDelivered:
          returnedMsg?.messengerDelivered ?? (data?.messengerSend?.ok ? true : undefined),
        messengerError: null,
        lastStaffReplyAt: confirmedReplyTs,
        aiResumeAt: confirmedAiResumeAt,
      });
    }

    const patchedServerConv: ChatBotConversation | null = serverConv
      ? {
          ...serverConv,
          humanTakeover: true,
          humanRequested: false,
          aiEnabled: false,
          takenOverBy: pickPreferredStaffName(staffName, serverConv.takenOverBy) || staffName,
          aiResumeAt: confirmedAiResumeAt,
          lastStaffReplyAt: confirmedReplyTs,
          messages: (serverConv.messages || []).map((m: any) =>
            m?.id === msgId || m?.externalMessageId === msgId
              ? {
                  ...m,
                  sender: 'staff' as const,
                  senderType: 'staff' as const,
                  deliveryStatus: confirmedDeliveryStatus,
                  syncStatus: confirmedDeliveryStatus === 'sending' ? 'sending' : 'synced',
                  messageType: m.messageType || 'product_card',
                  ...(serverCards.length > 0
                    ? {
                        productCards:
                          Array.isArray(m.productCards) && m.productCards.length > 0
                            ? m.productCards
                            : serverCards,
                        suggestedProducts:
                          Array.isArray(m.suggestedProducts) && m.suggestedProducts.length > 0
                            ? m.suggestedProducts
                            : serverCards,
                      }
                    : {}),
                  staffName: pickPreferredStaffName(m.staffName, staffName) || staffName,
                  ...(options?.staffId && !m.staffId ? { staffId: options.staffId } : {}),
                }
              : m
          ),
        }
      : null;

    if (patchedServerConv) {
      const reconciled = reconcileUnifiedConversationFromServer(patchedServerConv);
      return {
        conversation: reconciled || patchedServerConv,
        messageId: msgId,
        deliveryStatus: confirmedDeliveryStatus,
        payload,
      };
    }

    const refreshedLocal = getUnifiedConversationById(conversationId) || localUpdated;
    if (refreshedLocal) {
      return {
        conversation: {
          ...refreshedLocal,
          humanTakeover: true,
          humanRequested: false,
          aiEnabled: false,
          takenOverBy: pickPreferredStaffName(staffName, refreshedLocal.takenOverBy) || staffName,
          aiResumeAt: confirmedAiResumeAt,
          lastStaffReplyAt: confirmedReplyTs,
        },
        messageId: msgId,
        deliveryStatus: confirmedDeliveryStatus,
        payload,
      };
    }

    throw createHttpStatusError('কথোপকথন পাওয়া যায়নি');
  } catch (err: any) {
    if (typeof err?.status === 'number' || err instanceof HttpStatusError) {
      throw err;
    }
    const errMsg = String(err?.message || 'নেটওয়ার্ক ত্রুটি — পণ্য কার্ড পাঠানো যায়নি');
    throw createHttpStatusError(errMsg);
  }
}

export async function takeoverConversation(
  conversationId: string,
  staffName = 'Staff',
  mergedIds?: string[]
): Promise<ChatBotConversation> {
  const preConv = getUnifiedConversationById(conversationId);
  const targetIds = resolveAllServerSiblingIds(conversationId, mergedIds);
  const primaryTargetId = targetIds[0] || conversationId;
  const res = await staffAuthedBackendFetch(
    `/api/admin/chatbot/conversations/${encodeURIComponent(primaryTargetId)}/takeover`,
    { method: 'POST' },
    HANDLER_ACTION_TIMEOUT_MS,
    'নিজে হ্যান্ডেল করা যায়নি, আবার চেষ্টা করুন'
  );
  if (!res.ok || !isJsonContentResponse(res)) {
    let serverErr = '';
    if (isJsonContentResponse(res)) {
      const j = await res.json().catch(() => ({}));
      serverErr = String(j?.message || j?.error || '').trim();
    }
    throw createHttpStatusError(
      sanitizeChatbotAuthErrorMessage(
        serverErr,
        `কথোপকথন নেওয়া যায়নি (HTTP ${res.status})`
      ),
      res.status
    );
  }
  const data = await res.json().catch(() => ({}));
  calibrateFromResponse(res, data);
  const serverConv = data?.conversation as ChatBotConversation | undefined;
  if (data?.ok === false || !serverConv || serverConv.humanTakeover !== true) {
    throw createHttpStatusError('সার্ভার থেকে টেকওভার নিশ্চিত হয়নি', res.status);
  }

  const headers = await buildStaffAuthHeaders();
  if (targetIds.length > 1) {
    void Promise.allSettled(
      targetIds.slice(1).map((tid) =>
        backendFetch(
          `/api/admin/chatbot/conversations/${encodeURIComponent(tid)}/takeover`,
          { method: 'POST', headers },
          HANDLER_ACTION_TIMEOUT_MS
        )
      )
    );
  }

  setUnifiedHumanTakeover(conversationId, true, staffName, preConv?.customerPhone);
  const reconciled =
    reconcileUnifiedConversationFromServer(serverConv, { forceServerHumanState: true }) ||
    serverConv;

  void syncXadikStateToBackend({
    conversationId: primaryTargetId,
    customerPhone: reconciled.customerPhone || preConv?.customerPhone,
    customerName: reconciled.customerName || preConv?.customerName,
    humanTakeover: true,
    staffName,
    authHeaders: headers,
  });

  const snap = readXadikHandshakeSnapshot();
  if (snap?.widgetId) {
    persistMaxLastConfirmedAt(snap.widgetId, getCalibratedNowIso());
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(XADIK_SYNC_STATUS_EVENT));
    }
  }
  return reconciled;
}

export async function markConversationRead(
  conversationId: string,
  convHint?: Partial<ChatBotConversation> | null,
  staffName?: string
): Promise<ChatBotConversation | null> {
  const localUpdated = markUnifiedConversationRead(conversationId, convHint, staffName);
  try {
    const headers = await buildStaffAuthHeaders();
    const res = await backendFetch(
      `/api/admin/chatbot/conversations/${encodeURIComponent(conversationId)}/mark-read`,
      { method: 'POST', headers }
    );
    if (res.ok && isJsonContentResponse(res)) {
      const data = await res.json().catch(() => ({}));
      calibrateFromResponse(res, data);
      if (data?.conversation) {
        return applyPersistentReadState(
          normalizeConversationProfilePicture(data.conversation, localUpdated || convHint),
          localUpdated || convHint
        );
      }
    }
  } catch {}
  return localUpdated;
}

export async function blockConversationCustomer(
  conversationId: string,
  blocked = true
): Promise<ChatBotConversation | null> {
  const localUpdated = setUnifiedCustomerBlocked(conversationId, blocked);
  try {
    const headers = await buildStaffAuthHeaders();
    const res = await backendFetch(
      `/api/admin/chatbot/conversations/${encodeURIComponent(conversationId)}/block`,
      {
        method: 'POST',
        headers,
        body: JSON.stringify({ blocked }),
      }
    );
    if (res.ok && isJsonContentResponse(res)) {
      const data = await res.json().catch(() => ({}));
      calibrateFromResponse(res, data);
      if (data?.conversation) return data.conversation;
    }
  } catch {}
  return localUpdated;
}

export async function flagConversationHumanRequest(
  conversationId: string,
  customerName?: string,
  customerPhone?: string
): Promise<void> {
  flagUnifiedHumanRequest(conversationId);
  try {
    const res = await fetch(buildBackendApiUrl('/api/chatbot/human-request'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...getEnvApiHeaders() },
      body: JSON.stringify({ conversationId, customerName, customerPhone }),
    });
    calibrateFromResponse(res);
  } catch {}
}

export async function releaseConversationToBot(
  conversationId: string,
  mergedIds?: string[]
): Promise<ChatBotConversation> {
  const preConv = getUnifiedConversationById(conversationId);
  const targetIds = resolveAllServerSiblingIds(conversationId, mergedIds);
  const primaryTargetId = targetIds[0] || conversationId;

  const res = await staffAuthedBackendFetch(
    `/api/admin/chatbot/conversations/${encodeURIComponent(primaryTargetId)}/release`,
    {
      method: 'POST',
    },
    HANDLER_ACTION_TIMEOUT_MS,
    'AI চালু করা যায়নি, আবার চেষ্টা করুন'
  );

  if (!res.ok || !isJsonContentResponse(res)) {
    let serverErr = '';
    if (isJsonContentResponse(res)) {
      const j = await res.json().catch(() => ({}));
      serverErr = String(j?.message || j?.error || '').trim();
    }
    throw createHttpStatusError(
      sanitizeChatbotAuthErrorMessage(
        serverErr,
        `AI চালু করা যায়নি (HTTP ${res.status})`
      ),
      res.status
    );
  }

  const data = await res.json().catch(() => ({}));
  calibrateFromResponse(res, data);
  const serverConv = data?.conversation as ChatBotConversation | undefined;
  if (data?.ok === false || !serverConv || serverConv.humanTakeover === true) {
    throw createHttpStatusError('সার্ভার থেকে AI সক্রিয় অবস্থা নিশ্চিত হয়নি', res.status);
  }

  const headers = await buildStaffAuthHeaders();
  if (targetIds.length > 1) {
    void Promise.allSettled(
      targetIds.slice(1).map((tid) =>
        backendFetch(
          `/api/admin/chatbot/conversations/${encodeURIComponent(tid)}/release`,
          { method: 'POST', headers },
          HANDLER_ACTION_TIMEOUT_MS
        )
      )
    );
  }

  // ONLY persist locally AFTER server 2xx confirms humanTakeover is off
  setUnifiedHumanTakeover(conversationId, false, 'Admin', preConv?.customerPhone);
  const reconciled =
    reconcileUnifiedConversationFromServer(
      { ...serverConv, humanTakeover: false, aiResumeAt: null, lastStaffReplyAt: null },
      { forceServerHumanState: true }
    ) || { ...serverConv, humanTakeover: false, aiResumeAt: null, lastStaffReplyAt: null };

  void syncXadikStateToBackend({
    conversationId: primaryTargetId,
    customerPhone: reconciled.customerPhone || preConv?.customerPhone,
    customerName: reconciled.customerName || preConv?.customerName,
    humanTakeover: false,
    staffName: 'Admin',
    authHeaders: headers,
  });

  const snap = readXadikHandshakeSnapshot();
  if (snap?.widgetId) {
    persistMaxLastConfirmedAt(snap.widgetId, getCalibratedNowIso());
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(XADIK_SYNC_STATUS_EVENT));
    }
  }
  return reconciled;
}

export interface AiProviderKeyStatus {
  provider: string;
  configured: boolean;
  connected?: boolean;
  hasKey?: boolean;
  keyStatus?: string;
  maskedKey: string;
  updatedAt?: string;
  lastTestOk?: boolean | null;
  lastTestedAt?: string | null;
  lastTestMessage?: string | null;
  baseUrl?: string;
  model?: string;
  isActive?: boolean;
  isOff?: boolean;
  cooldownUntil?: number | string | null;
  quotaCooldownUntil?: number | string | null;
  quotaExhausted?: boolean;
}

export const PHOTO_VISION_KEY_SLOT = 'photoVision' as const;

export type ReplyPoolExtraSlotParam =
  | 'replyPool1'
  | 'replyPool2'
  | 'replyPool3'
  | 'replyPool4'
  | 'replyPool5'
  | 'replyPool6'
  | 'replyPool7'
  | 'replyPool8'
  | 'replyPool9'
  | 'replyPool10';

export type CustomEngineProviderParam = `customEngine_${string}`;

export type AiAssistantProviderParam =
  | 'kenax_default'
  | 'gemini'
  | 'openai'
  | 'xai_grok'
  | 'anthropic'
  | 'muse_custom'
  | 'xadik_ai'
  | 'photoVision'
  | ReplyPoolExtraSlotParam
  | CustomEngineProviderParam
  | 'off';

export async function fetchAiAssistantKeyStatus(): Promise<Record<string, AiProviderKeyStatus>> {
  try {
    const headers = await buildStaffAuthHeaders();
    const res = await fetch(buildBackendApiUrl('/api/admin/ai-assistant/key-status'), { headers });
    if (res.ok && isJsonContentResponse(res)) {
      const data = await res.json();
      return data.providers || {};
    }
  } catch {}
  return {};
}

export async function saveAiAssistantProviderKey(payload: {
  provider: AiAssistantProviderParam;
  model: string;
  apiKey?: string;
  customApiEndpoint?: string;
  providerType?: string;
  engineName?: string;
}): Promise<{ ok: boolean; configured: boolean; maskedKey: string; updatedAt?: string; error?: string }> {
  const headers = await buildStaffAuthHeaders();
  const res = await fetch(buildBackendApiUrl('/api/admin/ai-assistant/save-key'), {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  if (!res.ok || !isJsonContentResponse(res)) {
    const data = await res.json().catch(() => ({}));
    return {
      ok: false,
      configured: false,
      maskedKey: '',
      error: data?.message || data?.error || 'API কী সংরক্ষণ ব্যর্থ হয়েছে',
    };
  }
  const data = await res.json();
  notifyAiBrainsUpdated();
  return {
    ok: true,
    configured: Boolean(data.configured),
    maskedKey: String(data.maskedKey || ''),
    updatedAt: data.updatedAt,
  };
}

export async function deleteAiEngineConnection(
  providerKey: string
): Promise<{ ok: boolean; error?: string; message?: string }> {
  const rawKey = String(providerKey || '').trim();
  const lowerKey = rawKey.toLowerCase();
  const replyPoolMatch = /^replypool(10|[1-9])$/.exec(lowerKey);
  const isCustomEngineKey = /^customEngine_[a-zA-Z0-9_-]{3,48}$/.test(rawKey);
  const key = isCustomEngineKey
    ? rawKey
    : lowerKey === 'photovision'
      ? PHOTO_VISION_KEY_SLOT
      : replyPoolMatch
        ? `replyPool${replyPoolMatch[1]}`
        : lowerKey;
  if (!key || key === 'off') {
    return { ok: false, error: 'অবৈধ ইঞ্জিন নির্বাচন' };
  }
  if (key === 'xadik_ai' || key === 'xadik') {
    const res = await disconnectXadikStore();
    if (!res.ok) {
      return {
        ok: false,
        error: res.error || res.message || 'XADIK সংযোগ মুছা যায়নি',
      };
    }
    const prev = readXadikHandshakeSnapshot();
    writeXadikHandshakeSnapshot({
      checked: true,
      enabled: false,
      connected: false,
      botOnline: false,
      widgetId: '',
      xadikConfirmed: false,
      remoteStatus: 'disconnected',
      apiKeyConfigured: Boolean(prev?.apiKeyConfigured),
      apiKeyLast4: prev?.apiKeyLast4 || '',
      healthChecked: false,
      permissionsChecked: false,
      lastSyncedAt: prev?.lastSyncedAt || null,
      lastAttemptedUrl: prev?.lastAttemptedUrl || '',
      lastError: '',
    });
    notifyAiBrainsUpdated();
    return { ok: true, message: 'XADIK সংযোগ মুছে ফেলা হয়েছে' };
  }

  try {
    const headers = await buildStaffAuthHeaders();
    const res = await fetch(
      buildBackendApiUrl(`/api/admin/ai-assistant/key/${encodeURIComponent(key)}`),
      { method: 'DELETE', headers }
    );
    if (!res.ok || !isJsonContentResponse(res)) {
      const data = await res.json().catch(() => ({}));
      const msg =
        res.status === 404
          ? 'এই প্রোভাইডারের কী মুছার রুট এখনো সার্ভারে চালু নেই; নতুন কী দিয়ে পরিবর্তন করতে পারবেন।'
          : data?.message || data?.error || 'সংযোগ মুছতে ব্যর্থ হয়েছে';
      return { ok: false, error: msg };
    }
    const data = await res.json();
    if (!data?.ok) {
      return { ok: false, error: data?.message || data?.error || 'সংযোগ মুছতে ব্যর্থ হয়েছে' };
    }
    notifyAiBrainsUpdated();
    return { ok: true, message: data?.message || 'সংযোগ ও API কী মুছে ফেলা হয়েছে' };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'সংযোগ মুছতে ব্যর্থ হয়েছে' };
  }
}

export async function testAiAssistantConnection(payload: {
  provider: AiAssistantProviderParam;
  model: string;
  apiKey?: string;
  customApiEndpoint?: string;
  providerType?: string;
  engineName?: string;
}): Promise<{
  ok: boolean;
  message: string;
  latencyMs?: number;
  engineLabel?: string;
  lastTestOk?: boolean;
  lastTestedAt?: string;
}> {
  try {
    const headers = await buildStaffAuthHeaders();
    const res = await fetch(buildBackendApiUrl('/api/admin/ai-assistant/test-connection'), {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });
    if (isJsonContentResponse(res)) {
      const data = await res.json();
      notifyAiBrainsUpdated();
      return {
        ok: Boolean(data?.ok),
        message: String(data?.message || data?.error || (data?.ok ? 'Connected' : 'Connection test failed')),
        latencyMs: typeof data?.latencyMs === 'number' ? data.latencyMs : undefined,
        engineLabel: typeof data?.engineLabel === 'string' ? data.engineLabel : undefined,
        lastTestOk: typeof data?.lastTestOk === 'boolean' ? data.lastTestOk : Boolean(data?.ok),
        lastTestedAt: typeof data?.lastTestedAt === 'string' ? data.lastTestedAt : undefined,
      };
    }
    return {
      ok: false,
      message: 'Backend test endpoint is unavailable in this environment.',
    };
  } catch (err: any) {
    return {
      ok: false,
      message: err?.message || 'Connection test failed.',
    };
  }
}

export async function syncProductsToAi(productCount: number): Promise<{
  ok: boolean;
  syncedCount: number;
  syncedAt: string;
  message?: string;
}> {
  const nowIso = new Date().toISOString();
  try {
    const headers = await buildStaffAuthHeaders();
    const res = await fetch(buildBackendApiUrl('/api/admin/ai-assistant/sync-products'), {
      method: 'POST',
      headers,
      body: JSON.stringify({ productCount }),
    });
    if (res.ok && isJsonContentResponse(res)) {
      const data = await res.json();
      return {
        ok: Boolean(data?.ok),
        syncedCount: Number(data?.syncedCount ?? productCount),
        syncedAt: String(data?.syncedAt || nowIso),
        message: data?.message,
      };
    }
  } catch {}
  return {
    ok: true,
    syncedCount: productCount,
    syncedAt: nowIso,
    message: `Synced ${productCount} catalog products locally.`,
  };
}

export async function simulateAiAssistantChat(payload: {
  question: string;
  provider: AiAssistantProviderParam;
  model: string;
  systemPrompt?: string;
  knowledgeBase?: string;
  customApiEndpoint?: string;
  productsList?: Array<{ id?: string; name?: string; price?: number; category?: string; stock?: number }>;
}): Promise<{ ok: boolean; reply: string; engineLabel?: string; latencyMs?: number }> {
  try {
    const headers = await buildStaffAuthHeaders();
    const res = await fetch(buildBackendApiUrl('/api/admin/ai-assistant/simulate'), {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });
    if (isJsonContentResponse(res)) {
      const data = await res.json();
      return {
        ok: Boolean(data?.ok),
        reply: String(data?.reply || data?.message || data?.error || 'No response received.'),
        engineLabel: typeof data?.engineLabel === 'string' ? data.engineLabel : undefined,
        latencyMs: typeof data?.latencyMs === 'number' ? data.latencyMs : undefined,
      };
    }
  } catch {}
  return {
    ok: false,
    reply: 'Simulator backend endpoint is unreachable right now. Save settings and test directly on the storefront chat widget.',
  };
}

export async function logStorefrontChatExchangeToBackend(payload: {
  conversationId?: string;
  threadId?: string;
  customerKey?: string;
  customerText?: string;
  botReplyText?: string;
  botId?: string;
  botName?: string;
  sourceBot?: string;
  sourceBotLabel?: string;
  matchedRuleId?: string;
  matchedRuleName?: string;
  customerName?: string;
  customerPhone?: string;
  outcome?: string;
  orderId?: string;
  isTest?: boolean;
  customerMessageId?: string;
  botMessageId?: string;
  timestamp?: string;
  suggestedProducts?: Array<{
    id: string;
    name: string;
    price: number;
    originalPrice?: number;
    image?: string;
    slug?: string;
    inStock: boolean;
  }>;
  suggestedProductIds?: string[];
  aiEngine?: string;
  aiEngineLabel?: string;
  botButtons?: import('../types').ChatMessageButtonItem[];
  buttonSetId?: string;
}): Promise<string | null> {
  try {
    const canonPhone = canonicalizeBdPhone(payload.customerPhone || '');
    const normalizedPayload = canonPhone
      ? {
          ...payload,
          customerPhone: canonPhone,
          customerKey: `phone:${canonPhone}`,
          threadId:
            payload.threadId ||
            (payload.conversationId && !payload.conversationId.startsWith('sf-conv-')
              ? payload.conversationId
              : `cust-${canonPhone}`),
          conversationId: payload.conversationId || `cust-${canonPhone}`,
        }
      : payload;
    const res = await fetch(buildBackendApiUrl('/api/chatbot/log-exchange'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=utf-8', ...getEnvApiHeaders() },
      body: JSON.stringify(normalizedPayload),
    });
    if (res.ok && isJsonContentResponse(res)) {
      const data = await res.json().catch(() => null);
      calibrateFromResponse(res, data);
      if (data?.xadikSync?.synced === true) {
        const snap = readXadikHandshakeSnapshot();
        const confirmedIso = maxIsoTimestamp(
          data?.xadikSync?.syncedAt,
          data?.serverTime,
          getCalibratedNowIso()
        );
        persistMaxLastConfirmedAt(snap?.widgetId || 'default', confirmedIso);
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent(XADIK_SYNC_STATUS_EVENT));
        }
      }
      return typeof data?.conversationId === 'string' ? data.conversationId : null;
    }
  } catch {}
  return null;
}

export async function deleteSingleConversation(conversationId: string): Promise<boolean> {
  deleteUnifiedBotConversation(conversationId);
  try {
    const headers = await buildStaffAuthHeaders();
    const res = await backendFetch(
      `/api/admin/chatbot/conversations/${encodeURIComponent(conversationId)}`,
      { method: 'DELETE', headers }
    );
    return res.ok;
  } catch {
    return true;
  }
}

export async function deleteCustomerConversations(phone: string): Promise<number> {
  deleteUnifiedBotConversationsByPhone(phone);
  try {
    const headers = await buildStaffAuthHeaders();
    const res = await backendFetch(
      `/api/admin/chatbot/conversations/by-customer/${encodeURIComponent(phone)}`,
      { method: 'DELETE', headers }
    );
    if (!isJsonContentResponse(res)) return 1;
    const data = await res.json().catch(() => ({}));
    return Number(data.removedCount || 0);
  } catch {
    return 1;
  }
}

export async function clearAllChatBotConversations(): Promise<number> {
  clearUnifiedBotConversations();
  try {
    const headers = await buildStaffAuthHeaders();
    const res = await fetch(buildBackendApiUrl('/api/admin/chatbot/conversations'), { method: 'DELETE', headers });
    if (!isJsonContentResponse(res)) return 0;
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'সব চ্যাট মুছতে ব্যর্থ');
    return Number(data.removedCount || 0);
  } catch {
    return 0;
  }
}

export async function updateChatBotRetention(
  patch: Partial<ChatBotRetentionConfig>
): Promise<{ retention: ChatBotRetentionConfig; removedCount: number }> {
  const headers = await buildStaffAuthHeaders();
  const res = await fetch(buildBackendApiUrl('/api/admin/chatbot/retention'), {
    method: 'PUT',
    headers,
    body: JSON.stringify(patch),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'রিটেনশন সেটিংস সংরক্ষণ ব্যর্থ');
  return data;
}

export async function fetchChatBotMemories(
  includeTest = false
): Promise<{
  memories: ChatBotCustomerMemory[];
  retention?: ChatBotRetentionConfig;
  backfilledAt?: string | null;
  lastBackfillCount?: number;
  activeProvider?: string;
  xadikActive?: boolean;
  xadikConnected?: boolean;
  sourceScope?: string;
  sourceLabel?: string;
  isStale?: boolean;
  lastSyncedAt?: string | null;
}> {
  const res = await staffAuthedBackendFetch(
    `/api/admin/chatbot/memory${includeTest ? '?includeTest=true' : ''}`,
    { method: 'GET' },
    DEFAULT_CHATBOT_FETCH_TIMEOUT_MS,
    'কাস্টমার মেমোরি লোড করা যায়নি, আবার চেষ্টা করুন'
  );
  const data = await parseJsonResponseSafe<{
    memories?: ChatBotCustomerMemory[];
    retention?: ChatBotRetentionConfig;
    backfilledAt?: string | null;
    lastBackfillCount?: number;
    activeProvider?: string;
    xadikActive?: boolean;
    xadikConnected?: boolean;
    sourceScope?: string;
    sourceLabel?: string;
    isStale?: boolean;
    lastSyncedAt?: string | null;
  }>(res, 'কাস্টমার মেমোরি লোড করা যায়নি');
  return {
    ...data,
    memories: mergeDuplicateCustomerMemories(Array.isArray(data?.memories) ? data.memories : []),
  };
}

export async function updateCustomerMemoryNoteApi(
  phone: string,
  patch: { notes?: string; name?: string; address?: string; area?: string; district?: string }
): Promise<{
  ok: boolean;
  memory?: ChatBotCustomerMemory;
  xadikSync?: { synced?: boolean; skipped?: boolean; reason?: string };
}> {
  const res = await staffAuthedBackendFetch(
    `/api/admin/chatbot/memory/${encodeURIComponent(phone)}`,
    {
      method: 'PUT',
      body: JSON.stringify(patch),
    },
    DEFAULT_CHATBOT_FETCH_TIMEOUT_MS,
    'কাস্টমার মেমরি নোট সংরক্ষণ করা যায়নি, আবার চেষ্টা করুন'
  );
  return parseJsonResponseSafe(res, 'কাস্টমার মেমরি নোট সংরক্ষণ ব্যর্থ');
}

export async function forgetCustomerMemoryApi(phone: string): Promise<boolean> {
  const res = await staffAuthedBackendFetch(
    `/api/admin/chatbot/memory/${encodeURIComponent(phone)}`,
    {
      method: 'DELETE',
    },
    DEFAULT_CHATBOT_FETCH_TIMEOUT_MS,
    'কাস্টমার মেমোরি মুছে ফেলা যায়নি, আবার চেষ্টা করুন'
  );
  return res.ok && isJsonContentResponse(res);
}

export async function captureCustomerMemoryApi(payload: {
  phone?: string;
  customerPhone?: string;
  customerMobile?: string;
  customerName?: string;
  customerAddress?: string;
  area?: string;
  district?: string;
  orderId?: string;
  items?: Array<{ name?: string; productName?: string; quantity?: number; price?: number; selectedColor?: string; selectedSize?: string; variant?: string }>;
  totalAmount?: number;
  lastOrderDate?: string;
  sourceBot?: string;
  isTest?: boolean;
}): Promise<void> {
  await backendFetch('/api/chatbot/memory/capture', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...getEnvApiHeaders() },
    body: JSON.stringify(payload),
  }, 10_000).catch(() => {});
}

export async function fetchChatBotUnanswered(
  includeTest = false
): Promise<{ unanswered: ChatBotUnansweredItem[]; savedQAs: ChatBotSavedQA[] }> {
  const headers = await buildStaffAuthHeaders();
  const res = await backendFetch(
    `/api/admin/chatbot/unanswered${includeTest ? '?includeTest=true' : ''}`,
    { headers }
  );
  if (!res.ok || !isJsonContentResponse(res)) {
    return { unanswered: [], savedQAs: [] };
  }
  const data = await res.json();
  return {
    unanswered: Array.isArray(data.unanswered) ? data.unanswered : Array.isArray(data.items) ? data.items : [],
    savedQAs: Array.isArray(data.savedQAs) ? data.savedQAs : Array.isArray(data.qa) ? data.qa : [],
  };
}

export async function resolveUnansweredItemApi(
  unansweredId: string,
  reply: string,
  question?: string
): Promise<{ item: ChatBotUnansweredItem; qa: ChatBotSavedQA }> {
  const headers = await buildStaffAuthHeaders();
  const res = await backendFetch(
    `/api/admin/chatbot/unanswered/${encodeURIComponent(unansweredId)}/resolve`,
    {
      method: 'POST',
      headers,
      body: JSON.stringify({ reply, answer: reply, question }),
    }
  );
  return parseJsonResponseSafe<{ item: ChatBotUnansweredItem; qa: ChatBotSavedQA }>(
    res,
    'উত্তর সংরক্ষণ ব্যর্থ'
  );
}

export async function saveChatBotQAPair(payload: {
  id?: string;
  question: string;
  reply: string;
}): Promise<ChatBotSavedQA> {
  const headers = await buildStaffAuthHeaders();
  const res = await fetch(buildBackendApiUrl('/api/admin/chatbot/qa'), {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  const data = await parseJsonResponseSafe<{ qa: ChatBotSavedQA }>(res, 'সংরক্ষণ ব্যর্থ');
  return data.qa;
}

export async function deleteChatBotQAPair(id: string): Promise<boolean> {
  const headers = await buildStaffAuthHeaders();
  const res = await backendFetch(`/api/admin/chatbot/qa/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers,
  });
  return res.ok && isJsonContentResponse(res);
}

export async function purgeAllChatBotTestDataApi(): Promise<{
  removedConversations: number;
  removedUnanswered: number;
  removedMemories: number;
  removedOrderIds: string[];
  serverOrdersDeleted: number;
}> {
  const localRemoved = purgeUnifiedBotTestConversations();
  try {
    const headers = await buildStaffAuthHeaders();
    const res = await fetch(buildBackendApiUrl('/api/admin/chatbot/test-data/purge'), {
      method: 'POST',
      headers,
    });
    if (res.ok && isJsonContentResponse(res)) {
      const data = await res.json();
      return {
        ...data,
        removedConversations: Math.max(Number(data.removedConversations || 0), localRemoved),
      };
    }
  } catch {
    // Offline/static hosting fallback handled below
  }
  return {
    removedConversations: localRemoved,
    removedUnanswered: 0,
    removedMemories: 0,
    removedOrderIds: [],
    serverOrdersDeleted: 0,
  };
}

export async function blockVisitorIpViaIpTab(ip: string, reason: string): Promise<boolean> {
  const headers = await buildStaffAuthHeaders();
  const res = await fetch(buildBackendApiUrl('/api/ip-management/block'), {
    method: 'POST',
    headers,
    body: JSON.stringify({ ip, reason }),
  });
  return res.ok;
}

export async function fetchActiveAiEngineApi(): Promise<{
  ok: boolean;
  activeEngine: ActiveEngineInfo;
  brains: AiBrainConfig[];
}> {
  const headers = await buildStaffAuthHeaders();
  const res = await backendFetch('/api/admin/ai-assistant/active-engine', { headers });
  return parseJsonResponseSafe(res, 'সক্রিয় ইঞ্জিন তথ্য লোড ব্যর্থ');
}

export async function activateAiEngineApi(payload: {
  provider: string;
  model?: string;
  allowUnconfigured?: boolean;
}): Promise<{
  ok: boolean;
  activeEngine: ActiveEngineInfo;
  brains: AiBrainConfig[];
  message: string;
}> {
  const headers = await buildStaffAuthHeaders();
  const res = await backendFetch('/api/admin/ai-assistant/activate-engine', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  const data = await parseJsonResponseSafe<{
    ok: boolean;
    activeEngine: ActiveEngineInfo;
    brains: AiBrainConfig[];
    message: string;
  }>(res, 'ইঞ্জিন সক্রিয় করা যায়নি');
  notifyAiBrainsUpdated();
  return data;
}

export async function saveChatBotSettingsApi(payload: Record<string, any>): Promise<{
  ok: boolean;
  settings: Record<string, any>;
  xadikSync?: { synced?: boolean; skipped?: boolean; reason?: string; error?: string };
}> {
  const headers = await buildStaffAuthHeaders();
  const res = await backendFetch('/api/admin/chatbot/settings', {
    method: 'PUT',
    headers,
    body: JSON.stringify(payload),
  });
  return parseJsonResponseSafe(res, 'বট সেটিংস সংরক্ষণ ব্যর্থ');
}

export async function saveChatBotRulesApi(payload: {
  rules: ChatBotRule[];
  guardrails?: any[];
  orderFlow?: any;
  fallbackMessage?: string;
  commentRules?: any[];
  aiBotTone?: any;
  updatedAt?: string;
}): Promise<{
  ok: boolean;
  saved: boolean;
  updatedAt?: string;
  xadikSync?: { synced?: boolean; skipped?: boolean; reason?: string; error?: string };
}> {
  const headers = await buildStaffAuthHeaders();
  const res = await backendFetch('/api/admin/chatbot/rules', {
    method: 'PUT',
    headers,
    body: JSON.stringify(payload),
  });
  return parseJsonResponseSafe(res, 'রুল টেমপ্লেট সংরক্ষণ ব্যর্থ');
}

export async function fetchChatBotRulesApi(): Promise<{
  ok: boolean;
  rules: ChatBotRule[];
  guardrails: any[];
  orderFlow?: any;
  fallbackMessage?: string;
  ruleStats: Record<string, any>;
}> {
  const headers = await buildStaffAuthHeaders();
  const res = await backendFetch('/api/admin/chatbot/rules', { headers });
  return parseJsonResponseSafe(res, 'রুল টেমপ্লেট লোড ব্যর্থ');
}

export async function fetchChatBotOrdersApi(): Promise<{
  ok: boolean;
  orders: Array<{
    orderId: string;
    customerName: string;
    customerPhone: string;
    customerAddress?: string;
    totalAmount: number;
    status: string;
    sourceBot: string;
    sourceBotLabel: string;
    botId: string;
    botName: string;
    syncStatus?: string;
    isTest?: boolean;
    createdAt: string;
  }>;
}> {
  const headers = await buildStaffAuthHeaders();
  const res = await backendFetch('/api/admin/chatbot/orders', { headers });
  if (!res.ok || !isJsonContentResponse(res)) {
    return { ok: false, orders: [] };
  }
  return res.json();
}

export async function syncChatBotMemoryFromOrdersApi(
  orders: Array<Record<string, any>>,
  options?: { force?: boolean }
): Promise<{
  ok: boolean;
  syncedCount: number;
  newlyCreatedCount?: number;
  lastBackfillCount?: number;
  backfilledAt?: string | null;
  activeProvider?: string;
  xadikActive?: boolean;
  memories: ChatBotCustomerMemory[];
  xadikSync?: { synced?: boolean; skipped?: boolean; reason?: string };
}> {
  const res = await staffAuthedBackendFetch(
    '/api/admin/chatbot/memory/sync',
    {
      method: 'POST',
      body: JSON.stringify({ orders, force: Boolean(options?.force) }),
    },
    DEFAULT_CHATBOT_FETCH_TIMEOUT_MS,
    'কাস্টমার মেমোরি সিঙ্ক করা যায়নি, আবার চেষ্টা করুন'
  );
  return parseJsonResponseSafe(res, 'কাস্টমার মেমোরি সিঙ্ক ব্যর্থ');
}

export interface ChatBotKnowledgeItem {
  id: string;
  title: string;
  content: string;
  category: string;
  tags: string[];
  enabled: boolean;
  source?: string;
  origin?: 'taught' | 'self_learned';
  learnSource?: 'staff_reply' | 'customer_pattern' | 'ai_observed' | string;
  channel?: 'website' | 'messenger' | 'comment' | 'whatsapp' | 'instagram' | 'tiktok' | string;
  conversationId?: string;
  learnedFrom?: string;
  learnedAt?: string;
  verified?: boolean;
  verifiedBy?: string;
  verifiedAt?: string;
  seenCount?: number;
  useCount?: number;
  lastUsedAt?: string;
  syncStatus?: string;
  isTest?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

function sanitizeFiniteCount(val: unknown): number | undefined {
  if (val === undefined || val === null || val === '') return undefined;
  const num = Number(val);
  return Number.isFinite(num) && num >= 0 ? num : undefined;
}

function normalizeKnowledgeItemRecord(raw: any): ChatBotKnowledgeItem {
  const item = (raw && typeof raw === 'object' ? raw : {}) as Record<string, any>;
  const seenCount = sanitizeFiniteCount(item.seenCount);
  const useCount = sanitizeFiniteCount(item.useCount);
  const originVal =
    item.origin === 'self_learned'
      ? 'self_learned'
      : item.origin === 'taught'
        ? 'taught'
        : undefined;
  return {
    id: String(item.id || ''),
    title: String(item.title || ''),
    content: String(item.content || ''),
    category: String(item.category || 'general'),
    tags: Array.isArray(item.tags) ? item.tags.map((t) => String(t)).filter(Boolean) : [],
    enabled: item.enabled !== false,
    ...(typeof item.source === 'string' && item.source.trim() ? { source: item.source.trim() } : {}),
    ...(originVal ? { origin: originVal } : {}),
    ...(typeof item.learnSource === 'string' && item.learnSource.trim()
      ? { learnSource: item.learnSource.trim() }
      : {}),
    ...(typeof item.channel === 'string' && item.channel.trim() ? { channel: item.channel.trim() } : {}),
    ...(typeof item.conversationId === 'string' && item.conversationId.trim()
      ? { conversationId: item.conversationId.trim() }
      : {}),
    ...(typeof item.learnedFrom === 'string' && item.learnedFrom.trim()
      ? { learnedFrom: item.learnedFrom.trim() }
      : {}),
    ...(typeof item.learnedAt === 'string' && item.learnedAt.trim()
      ? { learnedAt: item.learnedAt.trim() }
      : {}),
    ...(typeof item.verified === 'boolean' ? { verified: item.verified } : {}),
    ...(typeof item.verifiedBy === 'string' && item.verifiedBy.trim()
      ? { verifiedBy: item.verifiedBy.trim() }
      : {}),
    ...(typeof item.verifiedAt === 'string' && item.verifiedAt.trim()
      ? { verifiedAt: item.verifiedAt.trim() }
      : {}),
    ...(seenCount !== undefined ? { seenCount } : {}),
    ...(useCount !== undefined ? { useCount } : {}),
    ...(typeof item.lastUsedAt === 'string' && item.lastUsedAt.trim()
      ? { lastUsedAt: item.lastUsedAt.trim() }
      : {}),
    ...(typeof item.syncStatus === 'string' ? { syncStatus: item.syncStatus } : {}),
    ...(typeof item.isTest === 'boolean' ? { isTest: item.isTest } : {}),
    ...(typeof item.createdAt === 'string' ? { createdAt: item.createdAt } : {}),
    ...(typeof item.updatedAt === 'string' ? { updatedAt: item.updatedAt } : {}),
  };
}

export async function fetchChatBotKnowledge(params?: {
  q?: string;
  category?: string;
}): Promise<{
  ok: boolean;
  items: ChatBotKnowledgeItem[];
  count: number;
  totalCount: number;
  activeProvider?: string;
  sourceScope?: string;
  sourceLabel?: string;
  isStale?: boolean;
  lastSyncedAt?: string | null;
  xadikActive?: boolean;
  xadikConnected?: boolean;
}> {
  const qs = new URLSearchParams();
  if (params?.q) qs.set('q', params.q);
  if (params?.category && params.category !== 'all') qs.set('category', params.category);
  const res = await staffAuthedBackendFetch(
    `/api/admin/chatbot/knowledge${qs.toString() ? `?${qs.toString()}` : ''}`,
    { method: 'GET' },
    DEFAULT_CHATBOT_FETCH_TIMEOUT_MS,
    'জ্ঞান ভান্ডার লোড করা যায়নি, আবার চেষ্টা করুন'
  );
  const data = await parseJsonResponseSafe<{
    ok: boolean;
    items: ChatBotKnowledgeItem[];
    count: number;
    totalCount: number;
    activeProvider?: string;
    sourceScope?: string;
    sourceLabel?: string;
    isStale?: boolean;
    lastSyncedAt?: string | null;
    xadikActive?: boolean;
    xadikConnected?: boolean;
  }>(res, 'জ্ঞান ভান্ডার লোড করা যায়নি');
  return {
    ...data,
    items: Array.isArray(data.items) ? data.items.map(normalizeKnowledgeItemRecord) : [],
  };
}

export type ChatBotKnowledgeSavePayload = Omit<Partial<ChatBotKnowledgeItem>, 'tags'> & {
  title: string;
  content: string;
  tags?: string[] | string;
};

export async function saveChatBotKnowledgeItem(
  payload: ChatBotKnowledgeSavePayload
): Promise<{
  ok: boolean;
  item: ChatBotKnowledgeItem;
  count: number;
  xadikSync?: { synced?: boolean; skipped?: boolean; reason?: string; error?: string };
}> {
  const isUpdate = Boolean(payload.id);
  const cleanPayload: Record<string, any> = {};
  Object.entries(payload).forEach(([k, v]) => {
    if (v !== undefined) cleanPayload[k] = v;
  });
  const res = await staffAuthedBackendFetch(
    isUpdate
      ? `/api/admin/chatbot/knowledge/${encodeURIComponent(String(payload.id))}`
      : '/api/admin/chatbot/knowledge',
    {
      method: isUpdate ? 'PUT' : 'POST',
      body: JSON.stringify(cleanPayload),
    },
    DEFAULT_CHATBOT_FETCH_TIMEOUT_MS,
    'জ্ঞান সংরক্ষণ করা যায়নি, আবার চেষ্টা করুন'
  );
  const data = await parseJsonResponseSafe<{
    ok: boolean;
    item: ChatBotKnowledgeItem;
    count: number;
    xadikSync?: { synced?: boolean; skipped?: boolean; reason?: string; error?: string };
  }>(res, 'জ্ঞান সংরক্ষণ করা যায়নি');
  return {
    ...data,
    item: data.item ? normalizeKnowledgeItemRecord(data.item) : data.item,
  };
}

export async function deleteChatBotKnowledgeItem(id: string): Promise<{
  ok: boolean;
  removed: number;
  id: string;
  xadikSync?: { synced?: boolean; skipped?: boolean; reason?: string };
}> {
  const res = await staffAuthedBackendFetch(
    `/api/admin/chatbot/knowledge/${encodeURIComponent(id)}`,
    { method: 'DELETE' },
    DEFAULT_CHATBOT_FETCH_TIMEOUT_MS,
    'জ্ঞান মুছে ফেলা যায়নি, আবার চেষ্টা করুন'
  );
  return parseJsonResponseSafe(res, 'জ্ঞান মুছে ফেলা যায়নি');
}

export interface XadikServerOutboxStatus {
  ok: boolean;
  env?: string;
  activeProvider?: string;
  xadikActive?: boolean;
  connected?: boolean;
  xadikConnected?: boolean;
  botOnline?: boolean;
  remoteStatus?: string;
  widgetId?: string;
  botName?: string | null;
  botLogoUrl?: string | null;
  lastCheckedAt?: string | null;
  lastSyncedAt?: string | null;
  lastSuccessPushAt?: string | null;
  lastAttemptAt?: string | null;
  lastActivityAt?: string | null;
  lastError?: string | null;
  pendingCount: number;
  retryingCount?: number;
  failedCount: number;
  syncedCount: number;
  totalTracked?: number;
  lastEventAt?: string | null;
  lastFailure?: string | null;
  lastFailureAt?: string | null;
  lastConfirmedAt?: string | null;
}

function normalizeServerOutboxPayload(raw: any): XadikServerOutboxStatus {
  const src = raw?.status && typeof raw.status === 'object' ? { ...raw.status, ...raw, pendingCount: raw.status.pendingCount, retryingCount: raw.status.retryingCount, failedCount: raw.status.failedCount, syncedCount: raw.status.syncedCount, lastSuccessPushAt: raw.status.lastSuccessPushAt, lastError: raw.status.lastError || raw.lastError, connected: raw.status.connected, botOnline: raw.status.botOnline, remoteStatus: raw.status.remoteStatus, botName: raw.status.botName || raw.botName } : raw;
  return {
    ok: Boolean(raw?.ok),
    env: raw?.env,
    connected: Boolean(src?.connected ?? src?.xadikConnected),
    xadikConnected: Boolean(src?.connected ?? src?.xadikConnected),
    botOnline: Boolean(src?.botOnline),
    remoteStatus: src?.remoteStatus,
    widgetId: src?.widgetId,
    botName: src?.botName || null,
    botLogoUrl: src?.botLogoUrl || null,
    lastSyncedAt: src?.lastSuccessPushAt || src?.lastSyncedAt || null,
    lastSuccessPushAt: src?.lastSuccessPushAt || src?.lastSyncedAt || null,
    lastConfirmedAt: src?.lastSuccessPushAt || src?.lastConfirmedAt || src?.lastSyncedAt || null,
    lastAttemptAt: src?.lastAttemptAt || null,
    lastError: src?.lastError || src?.lastFailure || null,
    lastFailure: src?.lastFailure || src?.lastError || null,
    pendingCount: Number(src?.pendingCount || 0) + Number(src?.retryingCount || 0),
    retryingCount: Number(src?.retryingCount || 0),
    failedCount: Number(src?.failedCount || 0),
    syncedCount: Number(src?.syncedCount || 0),
  };
}

export async function fetchXadikServerOutboxStatus(): Promise<XadikServerOutboxStatus> {
  const headers = await buildStaffAuthHeaders();
  const res = await backendFetch('/api/admin/chatbot/xadik/outbox/status', { headers });
  const data = await parseJsonResponseSafe<any>(
    res,
    'XADIK সিঙ্ক স্ট্যাটাস লোড করা যায়নি'
  );
  return normalizeServerOutboxPayload(data);
}

export async function replayXadikServerOutbox(): Promise<
  XadikServerOutboxStatus & { attempted?: number; succeeded?: number; synced?: number; failed?: number }
> {
  const headers = await buildStaffAuthHeaders();
  const res = await backendFetch('/api/admin/chatbot/xadik/outbox/replay', {
    method: 'POST',
    headers,
    body: JSON.stringify({}),
  }, 20_000);
  const data = await parseJsonResponseSafe<any>(res, 'XADIK পেন্ডিং সিঙ্ক পুনরায় পাঠানো ব্যর্থ');
  return {
    ...normalizeServerOutboxPayload(data),
    attempted: Number(data?.attempted || 0),
    synced: Number(data?.synced ?? data?.succeeded ?? 0),
    succeeded: Number(data?.synced ?? data?.succeeded ?? 0),
    failed: Number(data?.failed || 0),
  };
}

export async function triggerXadikServerBackfill(): Promise<
  XadikServerOutboxStatus & { queued?: number; attempted?: number; succeeded?: number; synced?: number; failed?: number; skipped?: boolean; reason?: string }
> {
  const headers = await buildStaffAuthHeaders();
  const res = await backendFetch('/api/admin/chatbot/xadik/backfill', {
    method: 'POST',
    headers,
    body: JSON.stringify({}),
  }, 25_000);
  const data = await parseJsonResponseSafe<any>(res, 'XADIK ব্যাকফিল সিঙ্ক ব্যর্থ');
  return {
    ...normalizeServerOutboxPayload(data),
    queued: Number(data?.queued || 0),
    attempted: Number(data?.attempted || 0),
    synced: Number(data?.synced ?? data?.succeeded ?? 0),
    succeeded: Number(data?.synced ?? data?.succeeded ?? 0),
    failed: Number(data?.failed || 0),
    skipped: Boolean(data?.skipped),
    reason: data?.reason,
  };
}

export interface InboundXadikSyncEvent {
  eventId: string;
  eventType: string;
  conversationId: string;
  customerPhone?: string;
  text: string;
  staffName?: string;
  timestamp?: string;
  widgetId?: string;
  storeKey?: string;
  humanTakeover?: boolean;
  aiEnabled?: boolean;
}

const CONSUMED_XADIK_EVENTS_KEY = 'kenax_xadik_consumed_sync_events_v1';

function readConsumedXadikEventIds(): Set<string> {
  if (typeof window === 'undefined') return new Set();
  try {
    const raw = window.localStorage?.getItem(CONSUMED_XADIK_EVENTS_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? new Set(parsed.map(String)) : new Set();
  } catch {
    return new Set();
  }
}

function markConsumedXadikEventIds(ids: string[]): void {
  if (typeof window === 'undefined' || ids.length === 0) return;
  try {
    const set = readConsumedXadikEventIds();
    for (const id of ids) if (id) set.add(id);
    window.localStorage?.setItem(
      CONSUMED_XADIK_EVENTS_KEY,
      JSON.stringify(Array.from(set).slice(-300))
    );
  } catch {}
}

/**
 * TEST-only inbound XADIK poller reading `storeSyncEvents/{storeKey}/events` and flat `storeSyncEvents`
 * via Express endpoint AND direct Firestore fallback.
 * Applies merchant_reply/human_reply once on the shop side ("মানুষ · XADIK") AND propagates
 * bidirectional human_takeover / ai_resumed state transitions into KenaX unified store + Worker.
 */
export async function syncInboundXadikMerchantEvents(params?: {
  widgetId?: string;
  storeKey?: string;
  storeKeys?: string[];
  conversationId?: string;
  phone?: string;
  propagateStateToWorker?: boolean;
}): Promise<{ ok: boolean; appliedCount: number; events: InboundXadikSyncEvent[] }> {
  if (typeof window === 'undefined' || !isPreviewEnvironment()) {
    return { ok: true, appliedCount: 0, events: [] };
  }
  try {
    const qs = new URLSearchParams();
    qs.set('env', 'test');
    if (params?.widgetId) qs.set('widgetId', params.widgetId);
    if (params?.storeKey) qs.set('storeKey', params.storeKey);
    if (params?.conversationId) qs.set('conversationId', params.conversationId);
    const canonPhone = canonicalizeBdPhone(params?.phone || '');
    if (canonPhone) qs.set('phone', canonPhone);

    const byEventId = new Map<string, InboundXadikSyncEvent>();
    let responseServerTime: string | undefined;
    let expressSucceeded = false;

    const res = await fetch(`/api/chatbot/xadik/store-sync-events?${qs.toString()}`, {
      cache: 'no-store',
      headers: { Accept: 'application/json', ...getEnvApiHeaders() },
    }).catch(() => null);

    if (res && res.ok && isJsonContentResponse(res)) {
      const data = await res.json().catch(() => ({}));
      calibrateFromResponse(res, data);
      responseServerTime = data?.serverTime;
      if (data?.ok !== false && Array.isArray(data?.events)) {
        expressSucceeded = true;
        for (const ev of data.events) {
          if (ev?.eventId) byEventId.set(String(ev.eventId), ev);
        }
      }
    }

    // Pull merchant replies from XADIK Worker (storeSyncEvents lives in XADIK Firebase, not KenaX)
    try {
      const sk = (typeof window !== 'undefined' ? window.location.hostname : '') || params?.storeKey || '';
      const rres = await fetch(`https://xadik-ai.mbnobab52.workers.dev/api/store-connection/replies?storeKey=${encodeURIComponent(sk)}`, { cache: 'no-store', headers: { Accept: 'application/json' } }).catch(() => null);
      if (rres && rres.ok) {
        const rdata = await rres.json().catch(() => ({}));
        if (Array.isArray(rdata?.events)) for (const ev of rdata.events) if (ev?.eventId) byEventId.set(String(ev.eventId), ev);
      }
    } catch {}
    // Query direct Firestore fallback when Express failed, returned !ok, or returned 0 events
    if (!expressSucceeded || byEventId.size === 0) {
      const fsEvents = await fetchStoreSyncEventsFromFirestore({
        widgetId: params?.widgetId,
        storeKey: params?.storeKey,
        storeKeys: params?.storeKeys,
        conversationId: params?.conversationId,
        phone: canonPhone || params?.phone,
      });
      for (const ev of fsEvents) {
        if (ev?.eventId && !byEventId.has(ev.eventId)) {
          byEventId.set(ev.eventId, ev);
        }
      }
    }

    const rawEvents = Array.from(byEventId.values()).sort(
      (a, b) => (Date.parse(a.timestamp || '') || 0) - (Date.parse(b.timestamp || '') || 0)
    );

    const consumed = readConsumedXadikEventIds();
    const newlyAppliedIds: string[] = [];
    let appliedCount = 0;

    for (const ev of rawEvents) {
      if (!ev?.eventId || !ev?.eventType) continue;
      if (consumed.has(ev.eventId)) continue;
      const result = applyUnifiedXadikStateSyncEvent(ev);
      if (result.applied && result.conversation) {
        appliedCount += 1;
        newlyAppliedIds.push(ev.eventId);

        if (
          result.kind === 'state' &&
          params?.propagateStateToWorker !== false &&
          typeof result.humanTakeover === 'boolean'
        ) {
          const targetIds = resolveAllServerSiblingIds(
            result.conversation.id,
            result.conversation.mergedIds
          );
          const actionPath = result.humanTakeover ? 'takeover' : 'release';
          void buildStaffAuthHeaders()
            .then((headers) =>
              Promise.allSettled(
                targetIds.map((tid) =>
                  backendFetch(
                    `/api/admin/chatbot/conversations/${encodeURIComponent(tid)}/${actionPath}`,
                    { method: 'POST', headers },
                    5_000
                  )
                )
              )
            )
            .catch(() => {});
        }
      }
    }

    if (newlyAppliedIds.length > 0) {
      markConsumedXadikEventIds(newlyAppliedIds);
      const snap = readXadikHandshakeSnapshot();
      const confirmedIso = maxIsoTimestamp(responseServerTime, getCalibratedNowIso());
      persistMaxLastConfirmedAt(params?.widgetId || snap?.widgetId || 'default', confirmedIso);
      window.dispatchEvent(new CustomEvent(XADIK_SYNC_STATUS_EVENT));
    }
    return { ok: true, appliedCount, events: rawEvents };
  } catch {
    return { ok: false, appliedCount: 0, events: [] };
  }
}

// =========================================================================
// FACEBOOK COMMENTS: PRIVATE REPLY, HIDE/UNHIDE, ORDER LINK & KEYWORD RULES
// =========================================================================

function normalizeCommentKeywordRuleRecord(raw: any): CommentKeywordRule {
  const item = (raw && typeof raw === 'object' ? raw : {}) as Record<string, any>;
  const matchCount = sanitizeFiniteCount(item.matchCount);
  const rawMatch = String(item.matchType || 'contains').trim();
  const matchType: CommentKeywordMatchType =
    rawMatch === 'exact' || rawMatch === 'startsWith' || rawMatch === 'contains'
      ? rawMatch
      : 'contains';
  const rawPriority = Number(item.priority);
  const priority = Number.isFinite(rawPriority) && rawPriority >= 1 ? Math.floor(rawPriority) : 1;
  return {
    id: String(item.id || ''),
    keyword: String(item.keyword || ''),
    matchType,
    replyText: String(item.replyText || ''),
    enabled: item.enabled !== false,
    priority,
    ...(typeof item.hideOnMatch === 'boolean' ? { hideOnMatch: item.hideOnMatch } : {}),
    ...(typeof item.createdBy === 'string' && item.createdBy.trim()
      ? { createdBy: item.createdBy.trim() }
      : {}),
    ...(typeof item.createdAt === 'string' && item.createdAt.trim()
      ? { createdAt: item.createdAt.trim() }
      : {}),
    ...(typeof item.updatedAt === 'string' && item.updatedAt.trim()
      ? { updatedAt: item.updatedAt.trim() }
      : {}),
    ...(typeof item.lastMatchedAt === 'string' && item.lastMatchedAt.trim()
      ? { lastMatchedAt: item.lastMatchedAt.trim() }
      : {}),
    ...(matchCount !== undefined ? { matchCount } : {}),
  };
}

export async function sendCommentPrivateReplyApi(payload: {
  conversationId: string;
  commentId: string;
  message: string;
}): Promise<{
  ok: boolean;
  sentAt?: string;
  privateReplyConversationId?: string;
  conversation?: ChatBotConversation;
  message?: string;
}> {
  const headers = await buildStaffAuthHeaders();
  let res: Response;
  try {
    res = await backendFetch(
      '/api/admin/comments/private-reply',
      {
        method: 'POST',
        headers,
        body: JSON.stringify({
          conversationId: payload.conversationId,
          commentId: payload.commentId,
          message: payload.message,
        }),
      },
      15_000
    );
  } catch (err) {
    throw new Error(toFriendlyCommentErrorBn(err, 'private_reply'));
  }
  if (res.status === 401 || res.status === 403 || res.status === 404 || res.status === 405 || res.status === 501 || !isJsonContentResponse(res)) {
    throw new Error(toFriendlyCommentErrorBn('', 'private_reply', res.status));
  }
  const data = await res.json().catch(() => null);
  if (!res.ok || !data || data.ok === false) {
    throw new Error(
      toFriendlyCommentErrorBn(data?.error || data?.message, 'private_reply', res.status)
    );
  }
  return {
    ok: true,
    ...(data.sentAt ? { sentAt: data.sentAt } : {}),
    ...(data.privateReplyConversationId
      ? { privateReplyConversationId: String(data.privateReplyConversationId) }
      : {}),
    ...(data.conversation
      ? { conversation: normalizeConversationProfilePicture(data.conversation) }
      : {}),
    ...(data.message ? { message: data.message } : {}),
  };
}

export async function hideCommentApi(payload: {
  conversationId: string;
  commentId: string;
}): Promise<{
  ok: boolean;
  isHidden: boolean;
  hiddenAt?: string;
  hiddenBy?: string;
  conversation?: ChatBotConversation;
}> {
  const headers = await buildStaffAuthHeaders();
  let res: Response;
  try {
    res = await backendFetch(
      '/api/admin/comments/hide',
      {
        method: 'POST',
        headers,
        body: JSON.stringify({
          conversationId: payload.conversationId,
          commentId: payload.commentId,
        }),
      },
      15_000
    );
  } catch (err) {
    throw new Error(toFriendlyCommentErrorBn(err, 'hide'));
  }
  if (res.status === 401 || res.status === 403 || res.status === 404 || res.status === 405 || res.status === 501 || !isJsonContentResponse(res)) {
    throw new Error(toFriendlyCommentErrorBn('', 'hide', res.status));
  }
  const data = await res.json().catch(() => null);
  if (!res.ok || !data || data.ok === false) {
    throw new Error(
      toFriendlyCommentErrorBn(data?.error || data?.message, 'hide', res.status)
    );
  }
  return {
    ok: true,
    isHidden: data.isHidden !== false,
    ...(data.hiddenAt ? { hiddenAt: data.hiddenAt } : {}),
    ...(data.hiddenBy ? { hiddenBy: data.hiddenBy } : {}),
    ...(data.conversation
      ? { conversation: normalizeConversationProfilePicture(data.conversation) }
      : {}),
  };
}

export async function unhideCommentApi(payload: {
  conversationId: string;
  commentId: string;
}): Promise<{
  ok: boolean;
  isHidden: boolean;
  conversation?: ChatBotConversation;
}> {
  const headers = await buildStaffAuthHeaders();
  let res: Response;
  try {
    res = await backendFetch(
      '/api/admin/comments/unhide',
      {
        method: 'POST',
        headers,
        body: JSON.stringify({
          conversationId: payload.conversationId,
          commentId: payload.commentId,
        }),
      },
      15_000
    );
  } catch (err) {
    throw new Error(toFriendlyCommentErrorBn(err, 'unhide'));
  }
  if (res.status === 401 || res.status === 403 || res.status === 404 || res.status === 405 || res.status === 501 || !isJsonContentResponse(res)) {
    throw new Error(toFriendlyCommentErrorBn('', 'unhide', res.status));
  }
  const data = await res.json().catch(() => null);
  if (!res.ok || !data || data.ok === false) {
    throw new Error(
      toFriendlyCommentErrorBn(data?.error || data?.message, 'unhide', res.status)
    );
  }
  return {
    ok: true,
    isHidden: data.isHidden === undefined ? false : Boolean(data.isHidden),
    ...(data.conversation
      ? { conversation: normalizeConversationProfilePicture(data.conversation) }
      : {}),
  };
}

/**
 * Toggle Facebook Page Like on a comment/reply using Muse's Worker contract:
 * - like:   POST /api/admin/chatbot/comments/like   { commentId, liked: true }
 * - unlike: POST /api/admin/chatbot/comments/unlike { commentId }
 * Strictly honest: throws a Bangla error on 404/not-connected/non-OK/network failure.
 * Never calls Meta Graph API directly and never fabricates success or counts.
 */
export async function toggleCommentLikeApi(payload: {
  commentId: string;
  liked: boolean;
}): Promise<{
  ok: boolean;
  liked: boolean;
  likeCount?: number;
}> {
  const commentId = String(payload.commentId || '').trim();
  if (!commentId) {
    throw new Error('কমেন্ট আইডি পাওয়া যায়নি');
  }
  const headers = await buildStaffAuthHeaders();
  const route = payload.liked
    ? '/api/admin/chatbot/comments/like'
    : '/api/admin/chatbot/comments/unlike';
  const body = payload.liked
    ? { commentId, liked: true }
    : { commentId };

  const errorKind = payload.liked ? 'like' : 'unlike';
  let res: Response;
  try {
    res = await backendFetch(
      route,
      {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
      },
      12_000
    );
  } catch (err) {
    throw new Error(toFriendlyCommentErrorBn(err, errorKind));
  }

  if (
    res.status === 401 ||
    res.status === 403 ||
    res.status === 404 ||
    res.status === 405 ||
    res.status === 501 ||
    !isJsonContentResponse(res)
  ) {
    throw new Error(toFriendlyCommentErrorBn('', errorKind, res.status));
  }

  const data = await res.json().catch(() => null);
  if (!res.ok || !data || data.ok === false) {
    throw new Error(
      toFriendlyCommentErrorBn(data?.error || data?.message, errorKind, res.status)
    );
  }

  const rawCount =
    data.likeCount !== undefined ? data.likeCount : data.commentLikeCount;
  const numCount = rawCount !== undefined && rawCount !== null && rawCount !== ''
    ? Number(rawCount)
    : NaN;

  const finalLiked = typeof data.liked === 'boolean' ? data.liked : payload.liked;
  return {
    ok: true,
    liked: finalLiked,
    ...(Number.isFinite(numCount) && numCount >= 0
      ? { likeCount: finalLiked ? Math.max(1, Math.floor(numCount)) : Math.floor(numCount) }
      : {}),
  };
}

/**
 * Send a public comment reply using the EXISTING staff-reply route with target commentId.
 * Strictly honest (never writes optimistically to unified cache before server confirms).
 */
export async function sendCommentPublicReplyApi(payload: {
  conversationId: string;
  commentId: string;
  parentCommentId?: string;
  text: string;
  staffName?: string;
  staffId?: string;
  imageUrl?: string;
}): Promise<{
  ok: boolean;
  messageId: string;
  timestamp: string;
  conversation?: ChatBotConversation;
}> {
  const convId = String(payload.conversationId || '').trim();
  const commentId = String(payload.commentId || '').trim();
  if (!convId || !commentId) {
    throw new Error('কোনো কমেন্ট নির্বাচন করা হয়নি');
  }
  const msgId = `staff-${getCalibratedNowMs()}-${Math.random().toString(36).slice(2, 5)}`;
  const msgTs = getCalibratedNowIso();
  const headers = await buildStaffAuthHeaders();

  let res: Response;
  try {
    res = await backendFetch(
      `/api/admin/chatbot/conversations/${encodeURIComponent(convId)}/staff-reply`,
      {
        method: 'POST',
        headers,
        body: JSON.stringify({
          text: payload.text,
          imageUrl: payload.imageUrl,
          staffName: payload.staffName,
          staffId: payload.staffId,
          messageId: msgId,
          timestamp: msgTs,
          commentId,
          ...(payload.parentCommentId ? { parentCommentId: payload.parentCommentId } : {}),
          replyVisibility: 'public',
        }),
      },
      15_000
    );
  } catch (err) {
    throw new Error(toFriendlyCommentErrorBn(err, 'public_reply'));
  }

  if (
    res.status === 401 ||
    res.status === 403 ||
    res.status === 404 ||
    res.status === 405 ||
    res.status === 501 ||
    !isJsonContentResponse(res)
  ) {
    throw new Error(toFriendlyCommentErrorBn('', 'public_reply', res.status));
  }

  const data = await res.json().catch(() => null);
  if (!res.ok || !data || data.ok === false) {
    throw new Error(
      toFriendlyCommentErrorBn(data?.error || data?.message, 'public_reply', res.status)
    );
  }

  calibrateFromResponse(res, data);
  return {
    ok: true,
    messageId: String(data.messageId || msgId),
    timestamp: String(data.timestamp || msgTs),
    ...(data.conversation
      ? { conversation: normalizeConversationProfilePicture(data.conversation) }
      : {}),
  };
}

export async function linkOrderToCommentApi(payload: {
  conversationId: string;
  commentId: string;
  orderId: string;
  orderNumber?: string;
}): Promise<{
  ok: boolean;
  conversation?: ChatBotConversation;
}> {
  const headers = await buildStaffAuthHeaders();
  const res = await backendFetch(
    '/api/admin/comments/link-order',
    {
      method: 'POST',
      headers,
      body: JSON.stringify({
        conversationId: payload.conversationId,
        commentId: payload.commentId,
        orderId: payload.orderId,
        ...(payload.orderNumber ? { orderNumber: payload.orderNumber } : {}),
      }),
    },
    12_000
  );
  const data = await res.json().catch(() => null);
  if (!res.ok || !data || data.ok === false) {
    throw new Error(
      toFriendlyCommentErrorBn(data?.error || data?.message, 'order_link', res.status)
    );
  }
  return {
    ok: true,
    ...(data.conversation
      ? { conversation: normalizeConversationProfilePicture(data.conversation) }
      : {}),
  };
}

export async function fetchCommentKeywordRulesApi(): Promise<{
  ok: boolean;
  rules: CommentKeywordRule[];
}> {
  const headers = await buildStaffAuthHeaders();
  const res = await backendFetch('/api/admin/comments/keyword-rules', { headers });
  const data = await parseJsonResponseSafe<{
    ok?: boolean;
    rules?: any[];
    items?: any[];
    error?: string;
    message?: string;
  }>(res, 'কমেন্ট কীওয়ার্ড রুল লোড করা যায়নি');
  if (data.ok === false) {
    throw new Error(data.error || data.message || 'কমেন্ট কীওয়ার্ড রুল লোড করা যায়নি');
  }
  const rawList = Array.isArray(data.rules)
    ? data.rules
    : Array.isArray(data.items)
      ? data.items
      : [];
  return {
    ok: true,
    rules: rawList.map(normalizeCommentKeywordRuleRecord),
  };
}

export async function createCommentKeywordRuleApi(payload: {
  keyword: string;
  matchType: CommentKeywordMatchType;
  replyText: string;
  enabled: boolean;
  priority: number;
  hideOnMatch?: boolean;
  createdBy?: string;
}): Promise<{ ok: boolean; rule: CommentKeywordRule }> {
  const headers = await buildStaffAuthHeaders();
  const res = await backendFetch('/api/admin/comments/keyword-rules', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  const data = await parseJsonResponseSafe<{
    ok?: boolean;
    rule?: any;
    item?: any;
    error?: string;
    message?: string;
  }>(res, 'কীওয়ার্ড রুল সংরক্ষণ করা যায়নি');
  if (data.ok === false) {
    throw new Error(data.error || data.message || 'কীওয়ার্ড রুল সংরক্ষণ করা যায়নি');
  }
  return {
    ok: true,
    rule: normalizeCommentKeywordRuleRecord(data.rule || data.item || payload),
  };
}

export async function updateCommentKeywordRuleApi(
  id: string,
  payload: Partial<{
    keyword: string;
    matchType: CommentKeywordMatchType;
    replyText: string;
    enabled: boolean;
    priority: number;
    hideOnMatch: boolean;
  }>
): Promise<{ ok: boolean; rule: CommentKeywordRule }> {
  const headers = await buildStaffAuthHeaders();
  const res = await backendFetch(
    `/api/admin/comments/keyword-rules/${encodeURIComponent(id)}`,
    {
      method: 'PUT',
      headers,
      body: JSON.stringify(payload),
    }
  );
  const data = await parseJsonResponseSafe<{
    ok?: boolean;
    rule?: any;
    item?: any;
    error?: string;
    message?: string;
  }>(res, 'কীওয়ার্ড রুল আপডেট করা যায়নি');
  if (data.ok === false) {
    throw new Error(data.error || data.message || 'কীওয়ার্ড রুল আপডেট করা যায়নি');
  }
  return {
    ok: true,
    rule: normalizeCommentKeywordRuleRecord(data.rule || data.item || { id, ...payload }),
  };
}

export async function deleteCommentKeywordRuleApi(id: string): Promise<{ ok: boolean }> {
  const headers = await buildStaffAuthHeaders();
  const res = await backendFetch(
    `/api/admin/comments/keyword-rules/${encodeURIComponent(id)}`,
    {
      method: 'DELETE',
      headers,
    }
  );
  const data = await parseJsonResponseSafe<{ ok?: boolean; error?: string; message?: string }>(
    res,
    'কীওয়ার্ড রুল মুছে ফেলা যায়নি'
  );
  if (data.ok === false) {
    throw new Error(data.error || data.message || 'কীওয়ার্ড রুল মুছে ফেলা যায়নি');
  }
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Prompt 146: Two-way throttled typing indicators (UI + best-effort Worker API)
// ---------------------------------------------------------------------------

const lastTypingSentAtMap = new Map<string, number>();

export async function sendCustomerTypingSignal(params: {
  conversationId?: string | null;
  isTyping: boolean;
  nowMs?: number;
}): Promise<boolean> {
  const convId = String(params.conversationId || '').trim();
  if (!convId) return false;
  const nowMs = params.nowMs ?? getCalibratedNowMs();
  const key = `customer:${convId}`;

  if (params.isTyping) {
    const prevSent = lastTypingSentAtMap.get(key) || 0;
    if (nowMs - prevSent < TYPING_THROTTLE_MS) {
      return false;
    }
    lastTypingSentAtMap.set(key, nowMs);
  } else {
    lastTypingSentAtMap.delete(key);
  }

  setUnifiedTypingState(convId, 'customer', params.isTyping, nowMs);

  try {
    await backendFetch(
      `/api/chatbot/conversation/${encodeURIComponent(convId)}/typing`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          actor: 'customer',
          isTyping: Boolean(params.isTyping),
          customerTyping: Boolean(params.isTyping),
          customerTypingAt: new Date(nowMs).toISOString(),
        }),
      },
      4_500
    );
    return true;
  } catch {
    return false;
  }
}

export async function sendStaffTypingSignal(params: {
  conversationId?: string | null;
  isTyping: boolean;
  staffName?: string;
  nowMs?: number;
}): Promise<boolean> {
  const convId = String(params.conversationId || '').trim();
  if (!convId) return false;
  const nowMs = params.nowMs ?? getCalibratedNowMs();
  const key = `staff:${convId}`;

  if (params.isTyping) {
    const prevSent = lastTypingSentAtMap.get(key) || 0;
    if (nowMs - prevSent < TYPING_THROTTLE_MS) {
      return false;
    }
    lastTypingSentAtMap.set(key, nowMs);
  } else {
    lastTypingSentAtMap.delete(key);
  }

  setUnifiedTypingState(convId, 'staff', params.isTyping, nowMs);

  try {
    const headers = await buildStaffAuthHeaders();
    await backendFetch(
      `/api/admin/chatbot/conversations/${encodeURIComponent(convId)}/typing`,
      {
        method: 'POST',
        headers,
        body: JSON.stringify({
          actor: 'staff',
          isTyping: Boolean(params.isTyping),
          staffTyping: Boolean(params.isTyping),
          staffTypingAt: new Date(nowMs).toISOString(),
          ...(params.staffName ? { staffName: params.staffName } : {}),
        }),
      },
      4_500
    );
    return true;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// Prompt 147: Staff Interactive Buttons Send
// ---------------------------------------------------------------------------

export interface SendStaffButtonsPayload {
  conversationId: string;
  channel: StaffProductCardChannel;
  text: string;
  buttons: ChatMessageButtonItem[];
  buttonSetId?: string;
  buttonSetName?: string;
  staffName: string;
  staffId?: string;
  messageId: string;
  timestamp: string;
}

export interface SendStaffButtonsResult {
  ok: true;
  messageId: string;
  deliveryStatus: 'sent' | 'delivered' | 'seen' | 'sending';
  conversation: ChatBotConversation;
  buttons: ChatMessageButtonItem[];
  payload: SendStaffButtonsPayload;
}

export async function sendStaffButtonsMessage(
  conversationId: string,
  channel: string,
  input: {
    text: string;
    buttons: Array<Partial<ChatMessageButtonItem>>;
    buttonSetId?: string;
    buttonSetName?: string;
    staffName?: string;
    staffId?: string;
    messageId?: string;
    timestamp?: string;
    mergedIds?: string[];
  }
): Promise<SendStaffButtonsResult> {
  if (!isStaffProductCardChannelSupported(channel)) {
    throw createHttpStatusError('এই চ্যানেলে বাটন পাঠানো যাবে না', 400);
  }

  const validated = validateStaffButtonsDraft(input.text, input.buttons);
  if (!validated.ok) {
    throw createHttpStatusError(
      'error' in validated ? validated.error : 'বাটনের তথ্য যাচাই করা যায়নি',
      400
    );
  }

  const msgId =
    input.messageId ||
    `staff-btn-${getCalibratedNowMs()}-${Math.random().toString(36).slice(2, 6)}`;
  const msgTs = input.timestamp || getCalibratedNowIso();
  const staffName = String(input.staffName || 'Staff').trim() || 'Staff';

  const targetIds = resolveAllServerSiblingIds(conversationId, input.mergedIds);
  const primaryTargetId = targetIds[0] || conversationId;
  const siblingIds = targetIds.slice(1);

  const payload: SendStaffButtonsPayload = {
    conversationId: primaryTargetId,
    channel,
    text: validated.text,
    buttons: validated.buttons,
    ...(input.buttonSetId ? { buttonSetId: input.buttonSetId } : {}),
    ...(input.buttonSetName ? { buttonSetName: input.buttonSetName } : {}),
    staffName,
    ...(input.staffId ? { staffId: input.staffId } : {}),
    messageId: msgId,
    timestamp: msgTs,
  };

  let res: Response | null = null;
  let routeUnavailableForWebsite = false;
  try {
    res = await staffAuthedBackendFetch(
      STAFF_BUTTONS_ENDPOINT,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
      STAFF_REPLY_TIMEOUT_MS,
      'পাঠানো যায়নি, আবার চেষ্টা করুন'
    );
  } catch (err: any) {
    if (channel === 'website' && (!err?.status || err?.status === 404)) {
      routeUnavailableForWebsite = true;
    } else {
      throw err;
    }
  }

  if (res && (!res.ok || !isJsonContentResponse(res))) {
    if (channel === 'website' && res.status === 404) {
      routeUnavailableForWebsite = true;
    } else {
      let serverErr = '';
      if (isJsonContentResponse(res)) {
        const errData = await res.json().catch(() => ({}));
        serverErr = String(errData?.message || errData?.error || '').trim();
      }
      const fallbackErr =
        res.status === 404
          ? 'বাটন পাঠানোর সার্ভার রুট এখনো চালু হয়নি (HTTP 404)'
          : res.status === 401
            ? 'পাঠানো যায়নি, আবার চেষ্টা করুন'
            : `বাটন পাঠানো যায়নি (HTTP ${res.status})`;
      throw createHttpStatusError(
        serverErr
          ? sanitizeChatbotAuthErrorMessage(serverErr, 'পাঠানো যায়নি, আবার চেষ্টা করুন')
          : fallbackErr,
        res.status
      );
    }
  }

  // Fallback for same-browser storefront Website chat when Worker route isn't deployed yet
  if (routeUnavailableForWebsite) {
    const existingBefore = getUnifiedConversationById(conversationId);
    const localUpdated = addUnifiedStaffReply(conversationId, validated.text, staffName, undefined, {
      messageId: msgId,
      timestamp: msgTs,
      staffId: input.staffId,
      deliveryStatus: 'sent',
      buttons: validated.buttons,
      buttonSetId: input.buttonSetId,
      buttonSetName: input.buttonSetName,
      messageType: 'button_template',
    });

    const headers = await buildStaffAuthHeaders().catch(() => undefined);
    if (headers) {
      void syncXadikStateToBackend({
        conversationId: primaryTargetId,
        customerPhone: existingBefore?.customerPhone,
        customerName: existingBefore?.customerName,
        humanTakeover: true,
        staffName,
        timestamp: msgTs,
        authHeaders: headers,
      });
    }

    const baseReplyMs = Date.parse(msgTs) || getCalibratedNowMs();
    const lagFallbackResumeIso = new Date(baseReplyMs + 6 * 60_000).toISOString();
    const finalConv =
      localUpdated ||
      existingBefore || {
        id: conversationId,
        channel,
        humanTakeover: true,
        aiEnabled: false,
        takenOverBy: staffName,
        aiResumeAt: lagFallbackResumeIso,
        lastStaffReplyAt: msgTs,
        updatedAt: msgTs,
        messages: [
          {
            id: msgId,
            externalMessageId: msgId,
            sender: 'staff' as const,
            senderType: 'staff' as const,
            staffName,
            text: validated.text,
            messageType: 'button_template',
            buttons: validated.buttons,
            deliveryStatus: 'sent' as const,
            syncStatus: 'synced' as const,
            timestamp: msgTs,
          },
        ],
      };

    return {
      ok: true,
      messageId: msgId,
      deliveryStatus: 'sent',
      conversation: finalConv as ChatBotConversation,
      buttons: validated.buttons,
      payload,
    };
  }

  const data = await res!.json().catch(() => null);
  if (!data || typeof data !== 'object') {
    throw createHttpStatusError('সার্ভার থেকে সঠিক উত্তর পাওয়া যায়নি', res?.status);
  }
  calibrateFromResponse(res!, data);

  const serverConv = (data?.conversation as ChatBotConversation | undefined) || null;
  const returnedMsg =
    (data?.message as any) ||
    serverConv?.messages?.find((m: any) => m && (m.id === msgId || m.externalMessageId === msgId));

  const backendFailed =
    data?.ok === false ||
    data?.messengerSend?.ok === false ||
    data?.whatsappSend?.ok === false ||
    returnedMsg?.deliveryStatus === 'failed';

  if (backendFailed) {
    const failErr = String(
      data?.whatsappSend?.error ||
        data?.messengerSend?.error ||
        returnedMsg?.whatsappError ||
        returnedMsg?.messengerError ||
        data?.message ||
        data?.error ||
        (channel === 'whatsapp'
          ? 'WhatsApp-এ বাটন পাঠানো যায়নি'
          : channel === 'messenger'
            ? 'Messenger-এ বাটন পাঠানো যায়নি'
            : 'পাঠানো যায়নি, আবার চেষ্টা করুন')
    ).trim();
    throw createHttpStatusError(
      sanitizeChatbotAuthErrorMessage(failErr, 'পাঠানো যায়নি, আবার চেষ্টা করুন'),
      res && res.status >= 400 ? res.status : 502
    );
  }

  const backendPending =
    returnedMsg?.deliveryStatus === 'pending' || returnedMsg?.deliveryStatus === 'sending';
  const confirmedDeliveryStatus: 'sent' | 'delivered' | 'seen' | 'sending' = backendPending
    ? 'sending'
    : returnedMsg?.deliveryStatus === 'seen'
      ? 'seen'
      : returnedMsg?.deliveryStatus === 'delivered'
        ? 'delivered'
        : 'sent';

  const headers = await buildStaffAuthHeaders();
  if (siblingIds.length > 0) {
    void Promise.allSettled(
      siblingIds.map((sid) =>
        backendFetch(
          `/api/admin/chatbot/conversations/${encodeURIComponent(sid)}/takeover`,
          { method: 'POST', headers },
          6_000
        )
      )
    );
  }

  const existingBefore = getUnifiedConversationById(conversationId);
  void syncXadikStateToBackend({
    conversationId: primaryTargetId,
    customerPhone: existingBefore?.customerPhone || serverConv?.customerPhone,
    customerName: existingBefore?.customerName || serverConv?.customerName,
    humanTakeover: true,
    staffName,
    timestamp: msgTs,
    authHeaders: headers,
  });

  const confirmedButtons =
    sanitizeMessageButtons(returnedMsg?.buttons || data?.buttons).length > 0
      ? sanitizeMessageButtons(returnedMsg?.buttons || data?.buttons)
      : validated.buttons;

  const confirmedReplyTs = returnedMsg?.timestamp || msgTs;
  const baseReplyMs = Date.parse(confirmedReplyTs) || getCalibratedNowMs();
  const lagFallbackResumeIso = new Date(baseReplyMs + 6 * 60_000).toISOString();
  const confirmedAiResumeAt = serverConv?.aiResumeAt ?? lagFallbackResumeIso;

  const localUpdated = addUnifiedStaffReply(conversationId, validated.text, staffName, undefined, {
    messageId: msgId,
    timestamp: confirmedReplyTs,
    staffId: input.staffId,
    deliveryStatus: confirmedDeliveryStatus,
    buttons: confirmedButtons,
    buttonSetId: input.buttonSetId,
    buttonSetName: input.buttonSetName,
    messageType: 'button_template',
  });

  const patchedServerConv: ChatBotConversation | null = serverConv
    ? {
        ...serverConv,
        humanTakeover: true,
        humanRequested: false,
        aiEnabled: false,
        takenOverBy: pickPreferredStaffName(staffName, serverConv.takenOverBy) || staffName,
        aiResumeAt: confirmedAiResumeAt,
        lastStaffReplyAt: confirmedReplyTs,
        messages: (serverConv.messages || []).map((m: any) =>
          m?.id === msgId || m?.externalMessageId === msgId
            ? {
                ...m,
                sender: 'staff' as const,
                senderType: 'staff' as const,
                deliveryStatus: confirmedDeliveryStatus,
                syncStatus: confirmedDeliveryStatus === 'sending' ? 'sending' : 'synced',
                messageType: m.messageType || 'button_template',
                buttons: sanitizeMessageButtons(m.buttons).length > 0 ? sanitizeMessageButtons(m.buttons) : confirmedButtons,
              }
            : m
        ),
      }
    : null;

  const finalConv =
    patchedServerConv ||
    localUpdated ||
    getUnifiedConversationById(conversationId) || {
      id: conversationId,
      channel,
      humanTakeover: true,
      aiEnabled: false,
      takenOverBy: staffName,
      aiResumeAt: confirmedAiResumeAt,
      lastStaffReplyAt: confirmedReplyTs,
      updatedAt: confirmedReplyTs,
      messages: [
        {
          id: msgId,
          externalMessageId: msgId,
          sender: 'staff' as const,
          senderType: 'staff' as const,
          staffName,
          text: validated.text,
          messageType: 'button_template',
          buttons: confirmedButtons,
          deliveryStatus: confirmedDeliveryStatus,
          syncStatus: confirmedDeliveryStatus === 'sending' ? 'sending' : 'synced',
          timestamp: confirmedReplyTs,
        },
      ],
    };

  return {
    ok: true,
    messageId: msgId,
    deliveryStatus: confirmedDeliveryStatus,
    conversation: finalConv as ChatBotConversation,
    buttons: confirmedButtons,
    payload,
  };
}

