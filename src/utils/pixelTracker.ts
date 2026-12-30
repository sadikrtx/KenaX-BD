import type { Order, Product, SiteSettings } from '../types/index.ts';
import { captureUrlAttribution, getMetaFbp, getMetaFbc } from './attribution.ts';
import { buildBackendApiUrl, getEnvStorageKey, resolveAppEnvForHost, type AppEnv } from '../lib/appEnv.ts';
import {
  recordAnalyticsEvent,
  extractLandingPageSlugFromUrl,
  getActiveLandingPageContext,
} from './trackingAnalytics.ts';

// Declare global window interfaces for Meta fbq, TikTok ttq, Google gtag, dataLayer
declare global {
  interface Window {
    fbq?: any;
    _fbq?: any;
    __kenaxMetaPixelInitializedId?: string;
    __kenaxMetaPixelScriptStatus?: 'loading' | 'loaded' | 'blocked';
    __kenaxMetaPixelInitialPageViewUrl?: string;
    __kenaxMetaPixelInitialPageViewEventId?: string;
    __kenaxMetaPixelInitialPageViewTestCode?: string;
    ttq?: any;
    gtag?: any;
    dataLayer?: any[];
  }
}

export const CANONICAL_META_PIXEL_ID = '1860090335274653';
export const CANONICAL_META_DATASET_NAME = 'KenaX BD Website';

const FIRED_PURCHASES_BASE_KEY = 'kenax_meta_purchase_fired_ids';
const DEDUP_WINDOW_MS = 1500;
const CANCELLED_OR_FAKE_STATUSES = new Set([
  'cancelled',
  'canceled',
  'rejected',
  'fake order',
  'fake',
  'spam',
  'failed',
]);

let lastMetaPageViewUrl = '';
let lastMetaPageViewAt = 0;
let lastMetaViewContentKey = '';
let lastMetaViewContentAt = 0;
let lastMetaInitiateCheckoutKey = '';
let lastMetaInitiateCheckoutAt = 0;
let lastMetaSearchKey = '';
let lastMetaSearchAt = 0;
const firedPurchaseIdsMemory = new Set<string>();

/**
 * Resolves a single canonical Meta Pixel ID.
 * - Always enforces the single canonical Pixel ID (1860090335274653) for any non-empty input.
 * - Never returns a second or retired pixel ID.
 */
export function resolveSingleMetaPixelId(rawId?: string | null): string {
  const clean = String(rawId || '').trim();
  if (!clean) return '';
  return CANONICAL_META_PIXEL_ID;
}

export function resolveMetaEnvironment(hostname?: string): { env: AppEnv; isTest: boolean } {
  const host =
    typeof hostname === 'string'
      ? hostname
      : typeof window !== 'undefined' && window.location
        ? window.location.hostname
        : '';
  const env = resolveAppEnvForHost(host);
  return { env, isTest: env === 'test' };
}

const TEST_EVENT_CODE_REGEX = /^[A-Za-z0-9_-]{3,64}$/;

function sanitizeTestEventCode(raw?: string | null): string {
  const clean = String(raw || '').trim();
  return TEST_EVENT_CODE_REGEX.test(clean) ? clean : '';
}

function purgeStaleLocalTestEventCode(env: AppEnv): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.removeItem(getEnvStorageKey(META_TEST_CODE_PREF_BASE_KEY, env));
    window.localStorage.removeItem(META_TEST_CODE_PREF_BASE_KEY);
  } catch {}
}

/**
 * Captures ?test_event_code=... from the URL query string and stores it in sessionStorage
 * for the current browser session (never hardcoded, never persisted across sessions in localStorage).
 */
export function captureMetaTestEventCodeFromUrl(
  search?: string,
  hostname?: string
): string | undefined {
  const { env } = resolveMetaEnvironment(hostname);
  purgeStaleLocalTestEventCode(env);

  const rawSearch =
    typeof search === 'string'
      ? search
      : typeof window !== 'undefined' && window.location
        ? window.location.search || ''
        : '';

  if (!rawSearch) return undefined;
  try {
    const params = new URLSearchParams(rawSearch);
    const code = sanitizeTestEventCode(params.get('test_event_code'));
    if (code) {
      if (typeof window !== 'undefined' && window.sessionStorage) {
        try {
          window.sessionStorage.setItem(getEnvStorageKey(META_TEST_CODE_PREF_BASE_KEY, env), code);
        } catch {}
      }
      return code;
    }
  } catch {}
  return undefined;
}

export function resolveEffectiveMetaTestCode(
  adv?: SiteSettings['advertiserSettings'],
  hostname?: string,
  search?: string
): string | undefined {
  const { env, isTest } = resolveMetaEnvironment(hostname);
  const fromUrl = captureMetaTestEventCodeFromUrl(search, hostname);

  // Admin setting overrides URL/session on TEST only; never applied on production
  if (isTest) {
    const fromAdmin = sanitizeTestEventCode(adv?.meta?.testEventCode);
    if (fromAdmin) return fromAdmin;
  }

  // Fresh URL query code takes effect immediately
  if (fromUrl) return fromUrl;

  // Fallback to URL-captured code stored in sessionStorage for this browser session
  if (typeof window !== 'undefined' && window.sessionStorage) {
    try {
      const fromSession = sanitizeTestEventCode(
        window.sessionStorage.getItem(getEnvStorageKey(META_TEST_CODE_PREF_BASE_KEY, env))
      );
      if (fromSession) return fromSession;
    } catch {}
  }

  return undefined;
}

function getFiredPurchasesStorageKey(): string {
  const { env } = resolveMetaEnvironment();
  return getEnvStorageKey(FIRED_PURCHASES_BASE_KEY, env);
}

export function hasMetaPurchaseFired(orderId: string): boolean {
  const id = String(orderId || '').trim();
  if (!id) return false;
  if (firedPurchaseIdsMemory.has(id)) return true;
  if (typeof window === 'undefined' || !window.localStorage) return false;
  try {
    const raw = window.localStorage.getItem(getFiredPurchasesStorageKey());
    if (!raw) return false;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.includes(id)) {
      firedPurchaseIdsMemory.add(id);
      return true;
    }
  } catch {}
  return false;
}

function markMetaPurchaseFired(orderId: string): void {
  const id = String(orderId || '').trim();
  if (!id) return;
  firedPurchaseIdsMemory.add(id);
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const key = getFiredPurchasesStorageKey();
    const raw = window.localStorage.getItem(key);
    const existing: string[] = raw ? JSON.parse(raw) : [];
    const list = Array.isArray(existing) ? existing : [];
    if (!list.includes(id)) {
      const next = [id, ...list].slice(0, 200);
      window.localStorage.setItem(key, JSON.stringify(next));
    }
  } catch {}
}

function normalizePageViewUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl, typeof window !== 'undefined' ? window.location.origin : 'https://kenaxbd.web.app');
    return `${parsed.pathname}${parsed.search}`.trim() || '/';
  } catch {
    return String(rawUrl || '/').split('#')[0].trim() || '/';
  }
}

export function resetMetaPixelTrackerStateForTests(): void {
  isMetaInitialized = false;
  currentActivePixelId = '';
  lastMetaAdvancedMatchingKey = '';
  lastMetaPageViewUrl = '';
  lastMetaPageViewAt = 0;
  lastMetaViewContentKey = '';
  lastMetaViewContentAt = 0;
  lastMetaInitiateCheckoutKey = '';
  lastMetaInitiateCheckoutAt = 0;
  lastMetaSearchKey = '';
  lastMetaSearchAt = 0;
  firedPurchaseIdsMemory.clear();
  catalogSkuByProductId.clear();
  if (typeof window !== 'undefined') {
    delete window.__kenaxMetaPixelInitializedId;
    delete window.__kenaxMetaPixelScriptStatus;
    delete window.__kenaxMetaPixelInitialPageViewUrl;
    delete window.__kenaxMetaPixelInitialPageViewEventId;
    delete window.__kenaxMetaPixelInitialPageViewTestCode;
  }
}

export interface TrackedEventLog {
  id: string;
  eventName: string;
  platform: 'meta' | 'tiktok' | 'google' | 'custom' | 'all';
  channel: string;
  timestamp: string;
  payload: Record<string, any>;
  status: 'sent' | 'simulated' | 'failed' | 'disabled';
  eventId?: string;
  capiStatus?: 'sent' | 'skipped' | 'failed';
  deduplicated?: boolean;
  errorMessage?: string;
}

// In-memory circular event buffer (up to 120 events) synced across tabs via env-namespaced localStorage
const EVENT_LOGS_CACHE_KEY = 'kenax_pixel_event_logs';
export const PIXEL_EVENT_LOGGED_EVENT = 'kenax:pixel-event-logged';
let eventLogs: TrackedEventLog[] = [];
const eventListeners: Array<(events: TrackedEventLog[]) => void> = [];
let hasAttachedEventLogStorageListener = false;

function getEventLogsStorageKey(): string {
  const { env } = resolveMetaEnvironment();
  return getEnvStorageKey(EVENT_LOGS_CACHE_KEY, env);
}

function readEventLogsFromStorage(): TrackedEventLog[] | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    const namespacedKey = getEventLogsStorageKey();
    const rawNamespaced = window.localStorage.getItem(namespacedKey);
    if (rawNamespaced) {
      const parsed = JSON.parse(rawNamespaced);
      if (Array.isArray(parsed)) return parsed;
    }
    // One-way compatibility read from legacy unprefixed key if namespaced key is empty
    const rawLegacy = window.localStorage.getItem(EVENT_LOGS_CACHE_KEY);
    if (rawLegacy) {
      const parsedLegacy = JSON.parse(rawLegacy);
      if (Array.isArray(parsedLegacy)) return parsedLegacy;
    }
  } catch {}
  return null;
}

function syncEventLogsFromStorage(): void {
  const stored = readEventLogsFromStorage();
  if (stored) {
    eventLogs = stored.slice(0, 120);
  }
}

function ensureEventLogStorageListener(): void {
  if (hasAttachedEventLogStorageListener) return;
  if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;
  hasAttachedEventLogStorageListener = true;
  window.addEventListener('storage', (event: StorageEvent) => {
    const namespacedKey = getEventLogsStorageKey();
    if (event.key !== null && event.key !== namespacedKey && event.key !== EVENT_LOGS_CACHE_KEY) {
      return;
    }
    syncEventLogsFromStorage();
    const snapshot = [...eventLogs];
    eventListeners.forEach((fn) => fn(snapshot));
  });
}

// Initial hydrate
syncEventLogsFromStorage();
ensureEventLogStorageListener();

function notifyListeners(latestLog?: TrackedEventLog) {
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      const namespacedKey = getEventLogsStorageKey();
      window.localStorage.setItem(namespacedKey, JSON.stringify(eventLogs.slice(0, 100)));
    } catch {}
  }
  const snapshot = [...eventLogs];
  eventListeners.forEach((fn) => fn(snapshot));
  if (
    latestLog &&
    typeof window !== 'undefined' &&
    typeof window.dispatchEvent === 'function' &&
    typeof CustomEvent === 'function'
  ) {
    try {
      window.dispatchEvent(new CustomEvent(PIXEL_EVENT_LOGGED_EVENT, { detail: latestLog }));
    } catch {}
  }
}

export function subscribeToEventLogs(listener: (events: TrackedEventLog[]) => void) {
  ensureEventLogStorageListener();
  syncEventLogsFromStorage();
  eventListeners.push(listener);
  listener([...eventLogs]);
  return () => {
    const idx = eventListeners.indexOf(listener);
    if (idx !== -1) eventListeners.splice(idx, 1);
  };
}

export function clearEventLogs() {
  eventLogs = [];
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.removeItem(getEventLogsStorageKey());
      window.localStorage.removeItem(EVENT_LOGS_CACHE_KEY);
    } catch {}
  }
  const snapshot = [...eventLogs];
  eventListeners.forEach((fn) => fn(snapshot));
}

export function getRecentEventLogs(): TrackedEventLog[] {
  syncEventLogsFromStorage();
  return [...eventLogs];
}

function addEventLog(log: TrackedEventLog) {
  syncEventLogsFromStorage();
  let enrichedPayload = log.payload || {};
  try {
    if (typeof window !== 'undefined' && window.localStorage && !enrichedPayload.utm_campaign) {
      const storedLast = window.localStorage.getItem('kenax_attribution_last_touch');
      if (storedLast) {
        const parsed = JSON.parse(storedLast);
        if (parsed && typeof parsed === 'object') {
          const nextPayload = { ...enrichedPayload };
          if (parsed.utm_campaign && parsed.utm_campaign !== 'none') {
            nextPayload.utm_campaign = parsed.utm_campaign;
          }
          if (parsed.utm_source && parsed.utm_source !== 'direct' && !nextPayload.utm_source) {
            nextPayload.utm_source = parsed.utm_source;
          }
          if (parsed.utm_medium && parsed.utm_medium !== 'none' && !nextPayload.utm_medium) {
            nextPayload.utm_medium = parsed.utm_medium;
          }
          enrichedPayload = nextPayload;
        }
      }
    }
  } catch {}
  const entry: TrackedEventLog = {
    ...log,
    timestamp: log.timestamp || new Date().toISOString(),
    payload: enrichedPayload,
  };
  eventLogs = [entry, ...eventLogs.slice(0, 119)];
  notifyListeners(entry);
}

export interface ServerCapiDispatchResult {
  success: boolean;
  skipped?: boolean;
  deduped?: boolean;
  httpStatus?: number;
  message?: string;
}

function updateEventLogCapiStatus(
  logId: string,
  eventId: string,
  capiResult: ServerCapiDispatchResult,
  fallbackLog?: Omit<TrackedEventLog, 'capiStatus'>
): void {
  syncEventLogsFromStorage();
  const nextCapiStatus: TrackedEventLog['capiStatus'] = capiResult.success
    ? 'sent'
    : capiResult.skipped && (!capiResult.httpStatus || capiResult.httpStatus < 400)
      ? 'skipped'
      : 'failed';
  let updatedEntry: TrackedEventLog | undefined;
  eventLogs = eventLogs.map((entry) => {
    const matches =
      (Boolean(logId) && entry.id === logId) ||
      (Boolean(eventId) && entry.eventId === eventId && entry.platform === 'meta');
    if (!matches) return entry;
    const nextChannel = capiResult.success
      ? entry.channel.includes('TEST')
        ? entry.channel.includes('CAPI')
          ? entry.channel
          : 'Meta Pixel + CAPI (TEST)'
        : entry.channel.includes('CAPI')
          ? entry.channel
          : `${entry.channel} + CAPI`
      : entry.channel;
    const nextPayload: Record<string, any> = {
      ...(entry.payload || {}),
      ...(capiResult.message ? { capiMessage: capiResult.message } : {}),
      ...(capiResult.httpStatus ? { capiHttpStatus: capiResult.httpStatus } : {}),
    };
    if (capiResult.success) {
      delete nextPayload.capiError;
    } else if (capiResult.message) {
      nextPayload.capiError = capiResult.message;
    }
    const nextStatus: TrackedEventLog['status'] =
      capiResult.success && entry.payload?.capiOnly ? 'sent' : entry.status;
    const nextErrorMessage = capiResult.success
      ? entry.payload?.capiOnly
        ? undefined
        : entry.errorMessage
      : capiResult.message || entry.errorMessage;
    updatedEntry = {
      ...entry,
      channel: nextChannel,
      status: nextStatus,
      capiStatus: nextCapiStatus,
      payload: nextPayload,
      ...(nextErrorMessage ? { errorMessage: nextErrorMessage } : { errorMessage: undefined }),
    };
    return updatedEntry;
  });

  if (!updatedEntry && fallbackLog) {
    const { isTest } = resolveMetaEnvironment();
    const created: TrackedEventLog = {
      ...fallbackLog,
      channel:
        fallbackLog.channel ||
        (isTest ? 'Meta Server CAPI (TEST)' : 'Meta Server CAPI'),
      timestamp: fallbackLog.timestamp || new Date().toISOString(),
      status: capiResult.success ? 'sent' : 'failed',
      capiStatus: nextCapiStatus,
      deduplicated: true,
      payload: {
        ...(fallbackLog.payload || {}),
        capiOnly: true,
        ...(capiResult.message ? { capiMessage: capiResult.message } : {}),
        ...(!capiResult.success && capiResult.message ? { capiError: capiResult.message } : {}),
        ...(capiResult.httpStatus ? { capiHttpStatus: capiResult.httpStatus } : {}),
      },
      ...(!capiResult.success && capiResult.message
        ? { errorMessage: capiResult.message }
        : {}),
    };
    eventLogs = [created, ...eventLogs.slice(0, 119)];
    updatedEntry = created;
  }

  if (updatedEntry) {
    notifyListeners(updatedEntry);
  }
}

/**
 * Generate Unique, Reusable Meta Event ID for Browser + Server Deduplication
 */
export function generateMetaEventId(prefix: string = 'ev'): string {
  const ts = Date.now();
  const rand = Math.random().toString(36).substring(2, 8);
  return `${prefix}-${ts}-${rand}`;
}

/**
 * SHA-256 Hasher for Client-Side Advanced Matching
 */
export async function sha256Hash(value?: string): Promise<string> {
  if (!value || typeof value !== 'string') return '';
  const clean = value.trim().toLowerCase();
  if (!clean) return '';
  try {
    const encoder = new TextEncoder();
    const data = encoder.encode(clean);
    const hashBuffer = await crypto.subtle.digest('SHA-256', data);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
  } catch {
    return clean;
  }
}

/**
 * Format Phone Number for Meta/TikTok (Country code prefix + digits only, e.g. "88017XXXXXXXX")
 */
export function normalizeBdPhone(phone?: string): string {
  if (!phone) return '';
  const digits = phone.replace(/[^0-9]/g, '');
  if (digits.startsWith('880')) return digits;
  if (digits.startsWith('0')) return `88${digits}`;
  if (digits.length === 10) return `880${digits}`;
  return digits;
}

let isMetaInitialized = false;
let currentActivePixelId = '';
let lastMetaAdvancedMatchingKey = '';

const CATALOG_SKU_CACHE_BASE_KEY = 'kenax_catalog_sku_map';
const catalogSkuByProductId = new Map<string, string>();

function hydrateCatalogSkuMapFromStorage(): void {
  if (catalogSkuByProductId.size > 0) return;
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const { env } = resolveMetaEnvironment();
    const raw = window.localStorage.getItem(getEnvStorageKey(CATALOG_SKU_CACHE_BASE_KEY, env));
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') {
      for (const [pid, sku] of Object.entries(parsed)) {
        const cleanPid = String(pid || '').trim();
        const cleanSku = String(sku || '').trim();
        if (cleanPid && cleanSku) {
          catalogSkuByProductId.set(cleanPid, cleanSku);
        }
      }
    }
  } catch {}
}

/**
 * Registers active catalog product ID -> exact SKU (<g:id>) mappings so cart items,
 * checkout events, orders, and test events always emit exact catalog feed SKUs.
 */
export function registerCatalogProductSkus(
  productsList?: Array<{ id?: string | null; sku?: string | null }> | null
): void {
  if (!Array.isArray(productsList) || productsList.length === 0) return;
  const mapObj: Record<string, string> = {};
  for (const prod of productsList) {
    const pid = String(prod?.id || '').trim();
    const sku = String(prod?.sku || '').trim();
    if (pid && sku) {
      catalogSkuByProductId.set(pid, sku);
      mapObj[pid] = sku;
    }
  }
  if (typeof window !== 'undefined' && window.localStorage && Object.keys(mapObj).length > 0) {
    try {
      const { env } = resolveMetaEnvironment();
      window.localStorage.setItem(
        getEnvStorageKey(CATALOG_SKU_CACHE_BASE_KEY, env),
        JSON.stringify(mapObj)
      );
    } catch {}
  }
}

/**
 * Resolves the canonical catalog item ID sent in Meta Pixel/CAPI `content_ids` and `contents[].id`.
 * Strictly prefers `sku` (directly or from the live catalog SKU map) to match `<g:id>` in /catalog.xml,
 * falling back to `productId` or `id` only when a product has no SKU configured.
 */
export function resolveCatalogContentId(
  item?: { sku?: string | null; productId?: string | null; id?: string | null } | null
): string {
  if (!item || typeof item !== 'object') return '';
  const directSku = String(item.sku || '').trim();
  if (directSku) return directSku;
  hydrateCatalogSkuMapFromStorage();
  const productId = String(item.productId || '').trim();
  const rawId = String(item.id || '').trim();
  if (productId && catalogSkuByProductId.has(productId)) {
    return catalogSkuByProductId.get(productId)!;
  }
  if (rawId && catalogSkuByProductId.has(rawId)) {
    return catalogSkuByProductId.get(rawId)!;
  }
  if (productId) return productId;
  return rawId;
}

export interface MetaAdvancedMatchingInput {
  phone?: string | null;
  email?: string | null;
  name?: string | null;
  city?: string | null;
  country?: string | null;
}

export function normalizeBdPhoneForMetaClient(phone?: string | null): string {
  if (!phone) return '';
  const digits = String(phone).replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('8801') && digits.length === 13) return digits;
  if (digits.startsWith('01') && digits.length === 11) return `88${digits}`;
  if (digits.length === 10 && digits.startsWith('1')) return `880${digits}`;
  return digits;
}

/**
 * Pure normalizer for Meta Pixel Advanced Matching fields prior to SHA-256 hashing.
 * Returns only clean, non-empty keys (`em`, `ph`, `fn`, `ln`, `ct`, `country`).
 */
export function buildMetaAdvancedMatchingPayload(
  input?: MetaAdvancedMatchingInput | null
): Record<string, string> {
  if (!input || typeof input !== 'object') return {};
  const out: Record<string, string> = {};

  const email = String(input.email || '').trim().toLowerCase();
  if (email && email.includes('@')) {
    out.em = email;
  }

  const phone = normalizeBdPhoneForMetaClient(input.phone);
  if (phone && phone.length >= 10) {
    out.ph = phone;
  }

  const fullName = String(input.name || '').trim().toLowerCase().replace(/\s+/g, ' ');
  if (fullName) {
    const parts = fullName.split(' ');
    if (parts[0]) out.fn = parts[0];
    if (parts.length > 1) out.ln = parts.slice(1).join(' ');
  }

  const city = String(input.city || '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');
  if (city) {
    out.ct = city;
  }

  if (Object.keys(out).length > 0) {
    const country = String(input.country || 'bd').trim().toLowerCase().slice(0, 2);
    out.country = country || 'bd';
  }

  return out;
}

async function sha256HexBrowser(value: string): Promise<string> {
  const clean = String(value || '').trim().toLowerCase();
  if (!clean) return '';
  if (typeof globalThis === 'undefined' || !globalThis.crypto?.subtle) return '';
  try {
    const encoded = new TextEncoder().encode(clean);
    const digest = await globalThis.crypto.subtle.digest('SHA-256', encoded);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  } catch {
    return '';
  }
}

async function hashMetaAdvancedMatchingObject(
  normalized: Record<string, string>
): Promise<Record<string, string>> {
  const hashed: Record<string, string> = {};
  const entries = Object.entries(normalized);
  for (const [k, v] of entries) {
    const h = await sha256HexBrowser(v);
    if (h && h.length === 64) {
      hashed[k] = h;
    }
  }
  return hashed;
}

function scheduleMetaAdvancedMatchingUpdate(
  pixelId: string,
  settings?: SiteSettings | null,
  explicitUserData?: MetaAdvancedMatchingInput
): void {
  if (typeof window === 'undefined' || typeof window.fbq !== 'function') return;
  const adv = settings?.advertiserSettings;
  if (adv?.meta?.enableAdvancedMatching === false) return;

  const sessionData = getActiveCustomerMetaUserData();
  const merged: MetaAdvancedMatchingInput = {
    ...sessionData,
    ...(explicitUserData || {}),
  };
  const normalized = buildMetaAdvancedMatchingPayload(merged);
  const keys = Object.keys(normalized);
  if (keys.length === 0) return;

  // Deterministic non-PII signature to prevent duplicate fbq('init') calls for unchanged user data
  const sig = `${pixelId}|${keys
    .sort()
    .map((k) => `${k}:${normalized[k].length}:${normalized[k].slice(-3)}`)
    .join(',')}`;
  if (sig === lastMetaAdvancedMatchingKey) return;
  lastMetaAdvancedMatchingKey = sig;

  hashMetaAdvancedMatchingObject(normalized)
    .then((hashed) => {
      if (Object.keys(hashed).length > 0 && typeof window !== 'undefined' && typeof window.fbq === 'function') {
        window.fbq('init', pixelId, hashed);
      }
    })
    .catch(() => {});
}
let currentTikTokPixelId = '';
let currentGoogleConfigKey = '';

export function isAdminOrStaffBrowsingSession(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const search = String(window.location?.search || '');
    if (search) {
      const params = new URLSearchParams(search);
      const view = String(params.get('view') || '').toLowerCase();
      if (view === 'admin' || view === 'staff') return true;
    }
    const staffKeys = [
      'kenax_active_staff',
      'kenax_staff_token',
      'kenax_current_staff',
      'kenax_admin_session',
    ];
    for (const key of staffKeys) {
      const val =
        window.localStorage?.getItem(key) || window.sessionStorage?.getItem(key);
      if (val && val !== 'null' && val !== 'false' && val !== '""') {
        return true;
      }
    }
  } catch {}
  return false;
}

export function shouldSuppressAdminStaffMetaTraffic(
  adv?: SiteSettings['advertiserSettings']
): boolean {
  // Default ON (true) unless admin explicitly turned the toggle OFF.
  // Applies strictly on both TEST and production so the toggle always controls behavior.
  if (adv?.meta?.excludeAdminStaffTraffic === false) return false;
  return isAdminOrStaffBrowsingSession();
}

function isMetaPixelReady(adv?: SiteSettings['advertiserSettings']): boolean {
  if (shouldSuppressAdminStaffMetaTraffic(adv)) return false;
  if (!adv?.meta) return true; // Guest fast-load before Firestore hydrates still uses canonical 1860090335274653
  if (adv.meta.enabled === false) return false;
  if (adv.meta.pixelId === '') return false; // Honor explicit disconnect/cleared pixel
  return Boolean(resolveSingleMetaPixelId(adv.meta.pixelId || CANONICAL_META_PIXEL_ID));
}

function isTikTokPixelReady(adv?: SiteSettings['advertiserSettings']): boolean {
  return Boolean(adv?.tiktok?.enabled && adv.tiktok.pixelId && adv.tiktok.pixelId.trim());
}

function isGoogleTagReady(adv?: SiteSettings['advertiserSettings']): boolean {
  const g = adv?.google;
  return Boolean(
    g?.enabled &&
      (g.ga4MeasurementId?.trim() ||
        g.googleAdsConversionId?.trim() ||
        g.gtmContainerId?.trim())
  );
}

async function parseTrackingJsonSafe(response: Response): Promise<any | null> {
  const contentType = response.headers.get('content-type') || '';
  if (!contentType.toLowerCase().includes('application/json')) {
    return null;
  }
  try {
    return await response.json();
  } catch {
    return null;
  }
}

const META_ENABLED_PREF_BASE_KEY = 'kenax_meta_pixel_enabled';
const META_TEST_CODE_PREF_BASE_KEY = 'kenax_meta_test_event_code';
const FBEVENTS_SCRIPT_SRC = 'https://connect.facebook.net/en_US/fbevents.js';

function syncMetaBootPrefsToStorage(adv?: SiteSettings['advertiserSettings']): void {
  if (typeof window === 'undefined' || !adv?.meta) return;
  try {
    const { env } = resolveMetaEnvironment();
    // Keep any stale localStorage test_event_code purged so dead codes never stick across sessions
    purgeStaleLocalTestEventCode(env);
    if (window.localStorage) {
      window.localStorage.setItem(
        getEnvStorageKey(META_ENABLED_PREF_BASE_KEY, env),
        adv.meta.enabled === false ? 'false' : 'true'
      );
    }
  } catch {}
}

function hasFbeventsScriptInDom(): boolean {
  if (typeof document === 'undefined') return false;
  try {
    if (typeof document.querySelector === 'function') {
      return Boolean(document.querySelector('script[src*="connect.facebook.net"][src*="fbevents.js"]'));
    }
    if (typeof document.getElementsByTagName === 'function') {
      const scripts = document.getElementsByTagName('script');
      for (let i = 0; i < scripts.length; i += 1) {
        const src = String(scripts[i]?.src || '');
        if (src.includes('connect.facebook.net') && src.includes('fbevents.js')) return true;
      }
    }
  } catch {}
  return false;
}

function ensureFbeventsScriptTag(): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  if (hasFbeventsScriptInDom()) return;
  if (typeof document.createElement !== 'function') return;
  try {
    if (!window.__kenaxMetaPixelScriptStatus) {
      window.__kenaxMetaPixelScriptStatus = 'loading';
    }
    const script = document.createElement('script');
    script.async = true;
    script.src = FBEVENTS_SCRIPT_SRC;
    script.onload = () => {
      window.__kenaxMetaPixelScriptStatus = 'loaded';
      if (!window.fbq || typeof window.fbq.callMethod !== 'function') {
        console.warn(
          '[Meta Pixel] fbevents.js loaded but fbq.callMethod is unavailable (possible extension override).'
        );
      }
    };
    script.onerror = (err) => {
      window.__kenaxMetaPixelScriptStatus = 'blocked';
      console.error(
        '[Meta Pixel] Failed to load connect.facebook.net/en_US/fbevents.js (blocked by ad-blocker, privacy extension, or network).',
        err
      );
    };
    const firstScript =
      typeof document.getElementsByTagName === 'function'
        ? document.getElementsByTagName('script')[0]
        : null;
    if (firstScript && firstScript.parentNode && typeof firstScript.parentNode.insertBefore === 'function') {
      firstScript.parentNode.insertBefore(script, firstScript);
    } else if (document.head && typeof document.head.appendChild === 'function') {
      document.head.appendChild(script);
    }
  } catch (err) {
    console.error('[Meta Pixel] Failed to inject fbevents.js script tag:', err);
  }
}

function injectMetaPixelBootstrap(pixelId: string): boolean {
  if (typeof window === 'undefined') return false;

  // Always guarantee the real fbevents.js <script> tag is present in DOM
  ensureFbeventsScriptTag();

  const alreadyInitedId =
    window.__kenaxMetaPixelInitializedId || (isMetaInitialized ? currentActivePixelId : '');
  if (alreadyInitedId && typeof window.fbq === 'function') {
    return true;
  }

  currentActivePixelId = pixelId;
  isMetaInitialized = true;
  window.__kenaxMetaPixelInitializedId = pixelId;

  try {
    if (typeof window.fbq !== 'function') {
      /* eslint-disable */
      const n: any = function () {
        n.callMethod ? n.callMethod.apply(n, arguments) : n.queue.push(arguments);
      };
      n.push = n;
      n.loaded = true;
      n.version = '2.0';
      n.queue = [];
      window.fbq = n;
      if (!window._fbq) window._fbq = n;
      /* eslint-enable */
    }

    if (typeof window.fbq === 'function') {
      window.fbq('init', pixelId);
      return true;
    }
  } catch (err) {
    console.warn('[Meta Pixel Init Error]', err);
  }
  return false;
}

interface FbqDispatchResult {
  dispatched: boolean;
  fbqLoaded: boolean;
  scriptStatus: 'loading' | 'loaded' | 'blocked';
  errorMessage?: string;
}

function sendFbqMetaEvent(
  eventName: string,
  payload: Record<string, any>,
  eventId: string,
  settings?: SiteSettings | null
): FbqDispatchResult {
  ensureMetaPixelInitialized(settings);
  const adv = settings?.advertiserSettings;
  const testEventCode = resolveEffectiveMetaTestCode(adv);
  const options: Record<string, any> = { eventID: eventId };
  if (testEventCode) {
    options.test_event_code = testEventCode;
  }

  const scriptStatus =
    (typeof window !== 'undefined' && window.__kenaxMetaPixelScriptStatus) || 'loading';

  if (typeof window === 'undefined' || typeof window.fbq !== 'function') {
    const errorMessage = 'window.fbq unavailable — Meta Pixel did not send';
    console.error(`[Meta Pixel] ${eventName} not sent: ${errorMessage}`);
    return {
      dispatched: false,
      fbqLoaded: false,
      scriptStatus,
      errorMessage,
    };
  }

  try {
    window.fbq('track', eventName, payload, options);
    const fbqLoaded = Boolean(typeof window.fbq.callMethod === 'function');
    if (scriptStatus === 'blocked') {
      const errorMessage = 'fbevents.js blocked by browser/ad-blocker or network';
      console.error(`[Meta Pixel] ${eventName} blocked: ${errorMessage}`);
      return {
        dispatched: false,
        fbqLoaded,
        scriptStatus,
        errorMessage,
      };
    }
    return {
      dispatched: true,
      fbqLoaded,
      scriptStatus,
    };
  } catch (err: any) {
    const errorMessage = err?.message || 'fbq("track") threw an error';
    console.error(`[Meta Pixel] ${eventName} fbq("track") error:`, err);
    return {
      dispatched: false,
      fbqLoaded: Boolean(typeof window.fbq?.callMethod === 'function'),
      scriptStatus,
      errorMessage,
    };
  }
}

/**
 * Synchronously guarantees Meta Pixel (single canonical ID 1860090335274653) is stubbed,
 * fbevents.js is loaded, and init has fired before any track call.
 */
export function ensureMetaPixelInitialized(
  settings?: SiteSettings | null,
  explicitUserData?: MetaAdvancedMatchingInput
): boolean {
  if (typeof window === 'undefined') return false;
  const adv = settings?.advertiserSettings;
  if (adv?.meta) {
    syncMetaBootPrefsToStorage(adv);
  }
  const pixelId =
    adv?.meta?.enabled === false || adv?.meta?.pixelId === ''
      ? ''
      : resolveSingleMetaPixelId(adv?.meta?.pixelId || CANONICAL_META_PIXEL_ID);
  if (!pixelId) return false;
  const ok = injectMetaPixelBootstrap(pixelId);
  if (ok) {
    scheduleMetaAdvancedMatchingUpdate(pixelId, settings, explicitUserData);
  }
  return ok;
}

/**
 * Initialize all tracking scripts (Meta Pixel, TikTok Pixel, Google Ads / GA4 / GTM, and Custom Scripts)
 */
export function initTrackingPixels(settings?: SiteSettings | null) {
  if (typeof window === 'undefined') return;
  const adv = settings?.advertiserSettings;
  if (!adv) return;

  // 1. Meta Pixel Script Injection (SINGLE PIXEL RULE — strictly one Pixel ID, never additionalPixelIds)
  ensureMetaPixelInitialized(settings);

  // 2. TikTok Pixel Script Injection
  const tiktok = adv.tiktok;
  if (tiktok?.enabled && tiktok?.pixelId && tiktok.pixelId.trim()) {
    const ttPixelId = tiktok.pixelId.trim();
    if (currentTikTokPixelId !== ttPixelId) {
      currentTikTokPixelId = ttPixelId;
      try {
        if (!window.ttq) {
          /* eslint-disable */
          (function (w: any, d: any, t: any) {
            w.TiktokAnalyticsObject = t;
            var ttq = (w[t] = w[t] || []);
            ttq.methods = [
              'page',
              'track',
              'identify',
              'instances',
              'debug',
              'on',
              'off',
              'once',
              'ready',
              'alias',
              'group',
              'enableCookie',
              'disableCookie',
            ];
            ttq.setAndDefer = function (t: any, e: any) {
              t[e] = function () {
                t.push([e].concat(Array.prototype.slice.call(arguments, 0)));
              };
            };
            for (var i = 0; i < ttq.methods.length; i++) ttq.setAndDefer(ttq, ttq.methods[i]);
            ttq.instance = function (t: any) {
              for (var e = ttq._i[t] || [], n = 0; n < ttq.methods.length; n++) ttq.setAndDefer(e, ttq.methods[n]);
              return e;
            };
            ttq.load = function (e: any, n: any) {
              var i = 'https://analytics.tiktok.com/i18n/pixel/events.js';
              (ttq._i = ttq._i || {})[e] = [];
              ttq._i[e]._u = i;
              ttq._t = ttq._t || {};
              ttq._t[e] = +new Date();
              ttq._o = ttq._o || {};
              ttq._o[e] = n || {};
              var o = d.createElement(e ? 'script' : 'script');
              (o.type = 'text/javascript'), (o.async = !0), (o.src = i + '?sdkid=' + e + '&lib=' + t);
              var a = d.getElementsByTagName('script')[0];
              a.parentNode.insertBefore(o, a);
            };
          })(window, document, 'ttq');
          /* eslint-enable */
        }
        window.ttq.load(ttPixelId);
      } catch (err) {
        console.warn('[TikTok Pixel Init Error]', err);
      }
    }
  }

  // 3. Google Ads / GA4 / GTM Injection
  const google = adv.google;
  const gtmId = google?.gtmContainerId?.trim() || '';
  const ga4Id = google?.ga4MeasurementId?.trim() || '';
  const adsId = google?.googleAdsConversionId?.trim() || '';
  const googleConfigKey = [gtmId, ga4Id, adsId].filter(Boolean).join('|');
  if (google?.enabled && googleConfigKey) {
    if (currentGoogleConfigKey !== googleConfigKey) {
      currentGoogleConfigKey = googleConfigKey;
      try {
        // GTM Container Injection
        if (gtmId) {
          const scriptId = 'kenax-gtm-script';
          if (!document.getElementById(scriptId)) {
            const script = document.createElement('script');
            script.id = scriptId;
            script.async = true;
            script.src = `https://www.googletagmanager.com/gtm.js?id=${gtmId}`;
            document.head.appendChild(script);

            window.dataLayer = window.dataLayer || [];
            window.dataLayer.push({ 'gtm.start': new Date().getTime(), event: 'gtm.js' });
          }
        }

        // GA4 or Google Ads gtag.js injection
        const gtagId = google.ga4MeasurementId?.trim() || google.googleAdsConversionId?.trim();
        if (gtagId) {
          const scriptId = 'kenax-gtag-script';
          if (!document.getElementById(scriptId)) {
            const script = document.createElement('script');
            script.id = scriptId;
            script.async = true;
            script.src = `https://www.googletagmanager.com/gtag/js?id=${gtagId}`;
            document.head.appendChild(script);
          }
          // Always (re)config GA4 + Ads IDs when the saved config key changes,
          // even if gtag.js was already loaded by index.html — otherwise the
          // AW- conversion destination is never registered and Google Ads
          // conversion actions stay "Awaiting" at 0.
          window.dataLayer = window.dataLayer || [];
          if (typeof window.gtag !== 'function') {
            window.gtag = function () {
              window.dataLayer?.push(arguments);
            };
            window.gtag('js', new Date());
          }
          if (google.ga4MeasurementId) {
            window.gtag('config', google.ga4MeasurementId.trim());
          }
          if (google.googleAdsConversionId) {
            window.gtag('config', google.googleAdsConversionId.trim());
          }
        }
      } catch (err) {
        console.warn('[Google Tracking Init Error]', err);
      }
    }
  }

  // 4. Custom Scripts Injection (<head> & <body>)
  const custom = adv.customScripts;
  if (custom?.headerScript && custom.headerScript.trim()) {
    const headerScriptId = 'kenax-custom-header-script';
    let container = document.getElementById(headerScriptId);
    if (!container) {
      container = document.createElement('div');
      container.id = headerScriptId;
      container.style.display = 'none';
      document.head.appendChild(container);
      try {
        const range = document.createRange();
        range.selectNode(document.head);
        const fragment = range.createContextualFragment(custom.headerScript);
        container.appendChild(fragment);
      } catch (e) {
        console.warn('[Custom Header Script Error]', e);
      }
    }
  }
}

function getActiveCustomerMetaUserData(): {
  phone?: string;
  email?: string;
  name?: string;
  city?: string;
} {
  if (typeof window === 'undefined') return {};
  try {
    const keys = [
      getEnvStorageKey('kenax_current_customer'),
      'kenax_current_customer',
    ];
    for (const key of keys) {
      const raw = window.localStorage.getItem(key);
      if (!raw) continue;
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        const phone = String(parsed.mobile || parsed.phone || '').trim();
        const email = String(parsed.email || '').trim();
        const name = String(parsed.name || parsed.fullName || '').trim();
        const city = String(parsed.district || parsed.city || parsed.division || '').trim();
        if (phone || email || name) {
          return {
            ...(phone ? { phone } : {}),
            ...(email ? { email } : {}),
            ...(name ? { name } : {}),
            ...(city ? { city } : {}),
          };
        }
      }
    }
  } catch {}
  return {};
}

async function buildHashedMetaCapiUserData(
  userInput: {
    phone?: string;
    email?: string;
    name?: string;
    city?: string;
    externalId?: string;
  },
  attribution: ReturnType<typeof captureUrlAttribution>
): Promise<Record<string, any>> {
  const normalized = buildMetaAdvancedMatchingPayload(userInput);
  const hashed = await hashMetaAdvancedMatchingObject(normalized);
  const userData: Record<string, any> = {};
  for (const [k, hex] of Object.entries(hashed)) {
    if (hex) userData[k] = [hex];
  }

  const rawExternalId = String(
    userInput.externalId || normalizeBdPhoneForMetaClient(userInput.phone) || ''
  ).trim();
  if (rawExternalId) {
    const extHash = await sha256HexBrowser(rawExternalId);
    if (extHash && extHash.length === 64) {
      userData.external_id = [extHash];
    }
  }

  const fbp = attribution.fbp || getMetaFbp();
  const fbc = attribution.fbc || getMetaFbc();
  if (fbp) userData.fbp = fbp;
  if (fbc) userData.fbc = fbc;
  return userData;
}

/**
 * Dispatch Event to Backend Meta CAPI Worker (/api/admin/integrations/meta_ads/capi-event)
 * Guarantees server-side event delivery with exact same event_id for deduplication
 */
async function dispatchServerCAPI(
  eventName: string,
  eventId: string,
  customData: Record<string, any>,
  userData: {
    phone?: string;
    email?: string;
    name?: string;
    city?: string;
    externalId?: string;
  } = {},
  settings?: SiteSettings | null,
  options?: {
    forcePurchaseSend?: boolean;
    bypassAdminSuppression?: boolean;
  }
): Promise<ServerCapiDispatchResult> {
  if (!options?.bypassAdminSuppression && shouldSuppressAdminStaffMetaTraffic(settings?.advertiserSettings)) {
    return {
      success: false,
      skipped: true,
      message: 'Admin/staff browsing excluded from Meta CAPI',
    };
  }

  // Respect explicit Server CAPI toggle for funnel events (Purchase order create/confirm still dispatches to Worker)
  if (!options?.forcePurchaseSend && settings?.advertiserSettings?.meta?.capiEnabled === false) {
    return {
      success: false,
      skipped: true,
      message: 'Server CAPI toggle is OFF',
    };
  }

  const { isTest, env } = resolveMetaEnvironment();
  const testEventCode = resolveEffectiveMetaTestCode(settings?.advertiserSettings);

  // Protect production dataset quality for browsing events; Purchase always dispatches to Worker
  if (!options?.forcePurchaseSend && isTest && !testEventCode) {
    return {
      success: false,
      skipped: true,
      message: 'TEST environment: server CAPI skipped (no test_event_code configured)',
    };
  }

  try {
    const attribution = captureUrlAttribution();
    const sessionCustomer = getActiveCustomerMetaUserData();
    const pixelId = resolveSingleMetaPixelId(
      settings?.advertiserSettings?.meta?.pixelId || CANONICAL_META_PIXEL_ID
    );
    const normalizedCustomData: Record<string, any> = {
      ...(customData && typeof customData === 'object' ? customData : {}),
      currency: 'BDT',
    };
    if (Array.isArray(normalizedCustomData.contents)) {
      normalizedCustomData.contents = normalizedCustomData.contents
        .map((c: any) => {
          if (!c || typeof c !== 'object') return null;
          const resolvedId = resolveCatalogContentId(c) || String(c.id || '').trim();
          if (!resolvedId) return null;
          return {
            ...c,
            id: resolvedId,
          };
        })
        .filter(Boolean);
    }
    if (Array.isArray(normalizedCustomData.content_ids)) {
      normalizedCustomData.content_ids = normalizedCustomData.content_ids
        .map((id: unknown) => resolveCatalogContentId({ id: String(id || '').trim() }) || String(id || '').trim())
        .filter(Boolean);
    } else if (Array.isArray(normalizedCustomData.contents) && normalizedCustomData.contents.length > 0) {
      normalizedCustomData.content_ids = normalizedCustomData.contents.map((c: any) => c.id);
    }
    if (normalizedCustomData.value !== undefined && normalizedCustomData.value !== '') {
      const numericVal = Number(normalizedCustomData.value);
      if (Number.isFinite(numericVal) && numericVal >= 0) {
        normalizedCustomData.value = Math.round(numericVal * 100) / 100;
      }
    }

    const mergedUser = {
      ...sessionCustomer,
      ...userData,
    };
    const hashedUserData = await buildHashedMetaCapiUserData(mergedUser, attribution);
    const eventSourceUrl =
      typeof window !== 'undefined' ? window.location.href : 'https://kenaxbd.web.app';

    const payload: Record<string, any> = {
      event: {
        event_name: eventName,
        event_id: eventId,
        event_time: Math.floor(Date.now() / 1000),
        event_source_url: eventSourceUrl,
        action_source: 'website',
        user_data: hashedUserData,
        custom_data: normalizedCustomData,
      },
      ...(testEventCode ? { test_event_code: testEventCode } : {}),
      pixelId,
      appEnv: env,
      isTestEnv: isTest,
    };

    const endpointUrl = buildBackendApiUrl('/api/admin/integrations/meta_ads/capi-event', env);
    const response = await fetch(endpointUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });

    const resJson = await parseTrackingJsonSafe(response);
    let fallbackText = '';
    if (!resJson && typeof (response as any).text === 'function') {
      fallbackText = await (response as any)
        .text()
        .then((t: string) => String(t || '').replace(/\s+/g, ' ').trim().slice(0, 140))
        .catch(() => '');
    }

    const ok = Boolean(response.ok && resJson && resJson.ok === true);
    const message =
      resJson?.message ||
      resJson?.error ||
      (ok
        ? 'CAPI delivered'
        : fallbackText
          ? `HTTP ${response.status} — ${fallbackText}`
          : `HTTP ${response.status || 0} — CAPI endpoint unavailable`);

    if (ok) {
      console.info('[Meta CAPI] Delivered:', {
        eventName,
        eventId,
        env,
        httpStatus: response.status,
        deduped: Boolean(resJson?.deduped),
        message,
      });
    } else {
      console.warn('[Meta CAPI] Failed/Skipped:', {
        eventName,
        eventId,
        env,
        httpStatus: response.status,
        skipped: Boolean(resJson?.skipped),
        error: resJson?.error,
        message,
      });
    }

    return {
      success: ok,
      skipped: !ok && Boolean(resJson?.skipped),
      deduped: Boolean(resJson?.deduped),
      httpStatus: response.status,
      message,
    };
  } catch (err: any) {
    const msg = err?.message || 'CAPI server connection error';
    console.error('[Meta CAPI] Request error:', { eventName, eventId, env, error: msg });
    return {
      success: false,
      message: msg,
    };
  }
}

let lastTikTokIdentifySig = '';

/**
 * TikTok Advanced Matching: identify with SHA-256 hashed email / phone /
 * external_id when the customer is known (signed-in session or explicit
 * checkout/order data). Never sends raw PII to ttq.
 */
async function identifyTikTokUser(explicit?: {
  phone?: string;
  email?: string;
  externalId?: string;
}): Promise<void> {
  if (typeof window === 'undefined' || !window.ttq) return;
  try {
    const session = getActiveCustomerMetaUserData();
    const email = String(explicit?.email || session.email || '').trim().toLowerCase();
    const phoneRaw = String(explicit?.phone || session.phone || '').trim();
    const phoneDigits = normalizeBdPhone(phoneRaw);
    const externalId = String(explicit?.externalId || '').trim();
    if (!email && !phoneDigits && !externalId) return;
    const sig = `${email}|${phoneDigits}|${externalId}`;
    if (sig === lastTikTokIdentifySig) return;
    lastTikTokIdentifySig = sig;
    const identifyPayload: Record<string, string> = {};
    if (email && email.includes('@')) identifyPayload.email = await sha256Hash(email);
    if (phoneDigits) identifyPayload.phone_number = await sha256Hash(`+${phoneDigits}`);
    if (externalId) identifyPayload.external_id = await sha256Hash(externalId.toLowerCase());
    if (Object.keys(identifyPayload).length > 0 && window.ttq) {
      window.ttq.identify(identifyPayload);
    }
  } catch {}
}

/**
 * Browser TikTok event with the exact server event name casing (PageView,
 * not ttq.page()'s "Pageview") and the shared event_id, so browser + server
 * deduplicate in Events Manager instead of counting as separate rows.
 */
async function trackTikTokBrowserEvent(
  eventName: string,
  payload: Record<string, any>,
  eventId: string,
  userData?: { phone?: string; email?: string; externalId?: string }
): Promise<void> {
  if (typeof window === 'undefined' || !window.ttq) return;
  await identifyTikTokUser(userData);
  try {
    window.ttq.track(eventName, payload, { event_id: eventId });
  } catch {}
}

const firedGoogleConversionKeys = new Set<string>();

/**
 * Fire a Google Ads conversion (gtag 'conversion' with send_to AW-ID/label).
 * Previously only the Purchase label ever fired; checkout / add-to-cart /
 * view-item labels were saved in admin but never sent, so those conversion
 * actions stayed "Awaiting" with 0 counts. Deduplicated per label+key, and
 * Enhanced Conversions user_data (email/phone, hashed by gtag) is set first
 * when the customer is known and the toggle is on.
 */
function fireGoogleAdsConversion(
  adv: SiteSettings['advertiserSettings'] | undefined,
  label: string | undefined,
  params: { value?: number; currency?: string; transaction_id?: string; dedupeKey?: string },
  userData?: { phone?: string; email?: string }
): boolean {
  const google = adv?.google;
  const adsId = String(google?.googleAdsConversionId || '').trim();
  const cleanLabel = String(label || '').trim();
  if (!adsId || !cleanLabel || google?.enabled === false) return false;
  if (typeof window === 'undefined' || typeof window.gtag !== 'function') return false;
  const dedupeKey = `${adsId}/${cleanLabel}:${params.dedupeKey || params.transaction_id || ''}`;
  if (params.dedupeKey || params.transaction_id) {
    if (firedGoogleConversionKeys.has(dedupeKey)) return false;
    try {
      const storageKey = `kenax_gads_conv_${dedupeKey}`;
      if (window.sessionStorage?.getItem(storageKey)) {
        firedGoogleConversionKeys.add(dedupeKey);
        return false;
      }
      window.sessionStorage?.setItem(storageKey, '1');
    } catch {}
    firedGoogleConversionKeys.add(dedupeKey);
  }
  try {
    if (google?.enableEnhancedConversions !== false) {
      const session = getActiveCustomerMetaUserData();
      const email = String(userData?.email || session.email || '').trim().toLowerCase();
      const phoneDigits = normalizeBdPhone(String(userData?.phone || session.phone || ''));
      const enhanced: Record<string, string> = {};
      if (email && email.includes('@')) enhanced.email = email;
      if (phoneDigits) enhanced.phone_number = `+${phoneDigits}`;
      if (Object.keys(enhanced).length > 0) {
        window.gtag('set', 'user_data', enhanced);
      }
    }
    window.gtag('event', 'conversion', {
      send_to: `${adsId}/${cleanLabel}`,
      value: Number(params.value) || 0,
      currency: params.currency || 'BDT',
      ...(params.transaction_id ? { transaction_id: params.transaction_id } : {}),
    });
    return true;
  } catch {
    return false;
  }
}

/**
 * Dispatch Event to Backend TikTok Events API Proxy (/api/tiktok/events)
 * Guarantees server-side event delivery with exact same event_id for deduplication
 */
async function dispatchServerTikTokEvents(
  eventName: string,
  eventId: string,
  customData: Record<string, any>,
  userData: {
    phone?: string;
    email?: string;
    name?: string;
    externalId?: string;
  } = {}
): Promise<{ success: boolean; message?: string }> {
  try {
    const attribution = captureUrlAttribution();
    const payload = {
      eventName,
      eventId,
      eventSourceUrl: typeof window !== 'undefined' ? window.location.href : 'https://kenaxbd.com',
      customData,
      userData: {
        ...userData,
        ttclid: attribution.ttclid || undefined,
      },
    };

    const response = await fetch(buildBackendApiUrl('/api/tiktok/events'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });

    const resJson = await parseTrackingJsonSafe(response);
    return {
      success: Boolean(response.ok && resJson?.success),
      message: resJson?.message || (response.ok && resJson ? 'TikTok Events API delivered' : 'TikTok endpoint unavailable'),
    };
  } catch (err: any) {
    return {
      success: false,
      message: err.message || 'TikTok server connection error',
    };
  }
}

/**
 * 1. TRACK PAGE VIEW (Deduplicated Browser + Server)
 */
export async function trackPixelPageView(
  pageTitle: string = typeof document !== 'undefined' ? document.title : '',
  url: string = typeof window !== 'undefined' ? window.location.href : '',
  settings?: SiteSettings | null
) {
  const eventId = generateMetaEventId('pageview');
  const adv = settings?.advertiserSettings;
  const nowIso = new Date().toISOString();

  // Capture URL Attribution on each page view
  captureUrlAttribution();

  let pendingMetaCapiPromise: Promise<unknown> | null = null;

  // Meta Pixel (Browser + Server CAPI) — deduplicated per page view URL
  if (isMetaPixelReady(adv) && adv?.meta?.events?.pageView !== false) {
    const normalizedUrl = normalizePageViewUrl(url);
    const nowMs = Date.now();
    const { isTest } = resolveMetaEnvironment();
    const testEventCode = resolveEffectiveMetaTestCode(adv);

    // Coordinate with index.html boot PageView so initial page load sends strictly ONCE to Facebook
    const bootUrl =
      typeof window !== 'undefined' && window.__kenaxMetaPixelInitialPageViewUrl
        ? normalizePageViewUrl(window.__kenaxMetaPixelInitialPageViewUrl)
        : '';
    if (bootUrl && bootUrl === normalizedUrl) {
      const bootEventId = window.__kenaxMetaPixelInitialPageViewEventId || eventId;
      const bootTestCode = window.__kenaxMetaPixelInitialPageViewTestCode || testEventCode || undefined;
      window.__kenaxMetaPixelInitialPageViewUrl = '';
      lastMetaPageViewUrl = normalizedUrl;
      lastMetaPageViewAt = nowMs;
      ensureMetaPixelInitialized(settings);
      const scriptStatus = window.__kenaxMetaPixelScriptStatus || 'loading';
      const isBlocked = scriptStatus === 'blocked';
      const logId = `ev-meta-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;

      addEventLog({
        id: logId,
        eventName: 'PageView',
        platform: 'meta',
        channel: isTest ? 'Meta Pixel (TEST)' : 'Meta Pixel + CAPI',
        timestamp: nowIso,
        payload: {
          pageTitle,
          url: normalizedUrl,
          env: isTest ? 'test' : 'production',
          fbqLoaded: Boolean(typeof window.fbq?.callMethod === 'function'),
          scriptStatus,
          source: 'index_html_boot',
          ...(bootTestCode ? { test_event_code: bootTestCode } : {}),
        },
        status: isBlocked ? 'failed' : 'sent',
        eventId: bootEventId,
        deduplicated: true,
        capiStatus: 'skipped',
        ...(isBlocked ? { errorMessage: 'fbevents.js blocked by browser/ad-blocker or network' } : {}),
      });

      pendingMetaCapiPromise = dispatchServerCAPI('PageView', bootEventId, { page_title: pageTitle, url }, {}, settings)
        .then((res) => updateEventLogCapiStatus(logId, bootEventId, res))
        .catch(() => updateEventLogCapiStatus(logId, bootEventId, { success: false }));

      recordAnalyticsEvent({
        eventId: bootEventId,
        platform: 'meta',
        eventName: 'PageView',
        timestamp: nowIso,
        landingPageSlug: extractLandingPageSlugFromUrl(normalizedUrl) || getActiveLandingPageContext() || undefined,
        isTest,
      });
    } else {
      const isDuplicatePageView =
        normalizedUrl === lastMetaPageViewUrl &&
        (nowMs - lastMetaPageViewAt < DEDUP_WINDOW_MS || Boolean(lastMetaPageViewAt));

      if (!isDuplicatePageView) {
        lastMetaPageViewUrl = normalizedUrl;
        lastMetaPageViewAt = nowMs;

        const fbqRes = sendFbqMetaEvent('PageView', {}, eventId, settings);
        const logId = `ev-meta-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;

        addEventLog({
          id: logId,
          eventName: 'PageView',
          platform: 'meta',
          channel: isTest ? 'Meta Pixel (TEST)' : 'Meta Pixel + CAPI',
          timestamp: nowIso,
          payload: {
            pageTitle,
            url: normalizedUrl,
            env: isTest ? 'test' : 'production',
            fbqLoaded: fbqRes.fbqLoaded,
            scriptStatus: fbqRes.scriptStatus,
            ...(testEventCode ? { test_event_code: testEventCode } : {}),
          },
          status: fbqRes.dispatched ? 'sent' : 'failed',
          eventId,
          deduplicated: true,
          capiStatus: 'skipped',
          ...(fbqRes.errorMessage ? { errorMessage: fbqRes.errorMessage } : {}),
        });

        pendingMetaCapiPromise = dispatchServerCAPI('PageView', eventId, { page_title: pageTitle, url }, {}, settings)
          .then((res) => updateEventLogCapiStatus(logId, eventId, res))
          .catch(() => updateEventLogCapiStatus(logId, eventId, { success: false }));

        recordAnalyticsEvent({
          eventId,
          platform: 'meta',
          eventName: 'PageView',
          timestamp: nowIso,
          landingPageSlug: extractLandingPageSlugFromUrl(normalizedUrl) || getActiveLandingPageContext() || undefined,
          isTest,
        });
      }
    }
  }

  // TikTok Pixel + Events API — track('PageView') with shared event_id so
  // browser/server dedupe (ttq.page() reported as "Pageview", a separate row)
  if (isTikTokPixelReady(adv) && adv?.tiktok?.events?.pageView !== false) {
    await trackTikTokBrowserEvent('PageView', {}, eventId);
    dispatchServerTikTokEvents('PageView', eventId, {}, getActiveCustomerMetaUserData()).catch(() => {});

    addEventLog({
      id: `ev-tt-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      eventName: 'PageView',
      platform: 'tiktok',
      channel: 'TikTok Pixel',
      timestamp: nowIso,
      payload: { pageTitle, url },
      status: 'sent',
      eventId,
      deduplicated: true,
      capiStatus: 'skipped',
    });

    recordAnalyticsEvent({
      eventId,
      platform: 'tiktok',
      eventName: 'PageView',
      timestamp: nowIso,
      landingPageSlug: extractLandingPageSlugFromUrl(url) || getActiveLandingPageContext() || undefined,
    });
  }

  // Google Analytics / GTM
  if (isGoogleTagReady(adv) && adv?.google?.events?.pageView !== false) {
    try {
      if (window.gtag) {
        window.gtag('event', 'page_view', { page_title: pageTitle, page_location: url });
      }
      if (window.dataLayer) {
        window.dataLayer.push({ event: 'page_view', page_title: pageTitle });
      }
    } catch {}

    addEventLog({
      id: `ev-g-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      eventName: 'page_view',
      platform: 'google',
      channel: 'gtag.js / dataLayer',
      timestamp: nowIso,
      payload: { pageTitle, url },
      status: 'sent',
      eventId,
    });

    recordAnalyticsEvent({
      eventId,
      platform: 'google',
      eventName: 'PageView',
      timestamp: nowIso,
      landingPageSlug: extractLandingPageSlugFromUrl(url) || getActiveLandingPageContext() || undefined,
    });
  }

  if (pendingMetaCapiPromise) {
    await pendingMetaCapiPromise;
  }
}

/**
 * Dispatch Server CAPI Purchase on Order Confirm (or confirmed manual order)
 * Never fires Browser fbq from Admin; shares exact event_id = order.id for Worker & Meta deduplication.
 */
export async function trackOrderConfirmPurchaseCapi(
  order: Order,
  settings?: SiteSettings | null,
  productsCatalog?: Product[]
): Promise<ServerCapiDispatchResult> {
  if (!order || !order.id) {
    return { success: false, skipped: true, message: 'Order ID missing' };
  }
  const orderId = String(order.id).trim();
  if (!orderId || order.isIncompleteOrder) {
    return { success: false, skipped: true, message: 'Invalid or incomplete order' };
  }

  const normalizedStatus = String(order.orderStatus || order.status || '').trim().toLowerCase();
  if (order.isFakeOrder === true || CANCELLED_OR_FAKE_STATUSES.has(normalizedStatus)) {
    return { success: false, skipped: true, message: 'Fake or cancelled order excluded' };
  }

  const totalAmount = Number(order.totalAmount ?? order.subtotal ?? 0);
  if (!Number.isFinite(totalAmount) || totalAmount <= 0) {
    return { success: false, skipped: true, message: 'Order amount must be > 0' };
  }

  const adv = settings?.advertiserSettings;
  if (adv?.meta?.enabled === false || adv?.meta?.pixelId === '' || adv?.meta?.events?.purchase === false) {
    return { success: false, skipped: true, message: 'Meta Purchase tracking disabled in settings' };
  }

  if (Array.isArray(productsCatalog) && productsCatalog.length > 0) {
    registerCatalogProductSkus(productsCatalog);
  }

  const contentIds = (order.items || []).map((i) => resolveCatalogContentId(i));
  const contents = (order.items || []).map((i) => ({
    id: resolveCatalogContentId(i),
    quantity: Math.max(1, Number(i.quantity) || 1),
    item_price: Number(i.price) || 0,
  }));
  const numItems = (order.items || []).reduce((acc, curr) => acc + (curr.quantity || 1), 0);
  const contentNames = (order.items || []).map((i) => i.productName || i.name).join(', ');
  const nowIso = new Date().toISOString();

  const metaPayload = {
    content_name: contentNames || 'Order Items',
    content_ids: contentIds,
    contents,
    content_type: 'product',
    value: totalAmount,
    currency: 'BDT',
    num_items: numItems,
    order_id: orderId,
  };

  const userData = {
    phone: order.customerMobile || order.deliveryMobile || order.phone,
    email: order.customerEmail,
    name: order.customerName || order.deliveryName,
    city: order.district || order.division,
  };

  const { isTest } = resolveMetaEnvironment();
  const testEventCode = resolveEffectiveMetaTestCode(adv);
  const fallbackLog: Omit<TrackedEventLog, 'capiStatus'> = {
    id: `ev-meta-capi-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
    eventName: 'Purchase',
    platform: 'meta',
    channel: isTest ? 'Meta Server CAPI (TEST)' : 'Meta Server CAPI',
    timestamp: nowIso,
    payload: {
      ...metaPayload,
      customerPhone: userData.phone ? `${userData.phone.slice(0, 5)}***` : 'N/A',
      customerName: userData.name,
      orderId,
      env: isTest ? 'test' : 'production',
      capiOnly: true,
      ...(testEventCode ? { test_event_code: testEventCode } : {}),
    },
    status: 'sent',
    eventId: orderId,
    deduplicated: true,
  };

  const capiRes = await dispatchServerCAPI('Purchase', orderId, metaPayload, userData, settings, {
    forcePurchaseSend: true,
    bypassAdminSuppression: true,
  });
  updateEventLogCapiStatus('', orderId, capiRes, fallbackLog);
  return capiRes;
}

/**
 * 2. TRACK VIEW CONTENT (Product Detail View)
 */
export async function trackPixelViewContent(
  product: Product,
  settings?: SiteSettings | null,
  platformFilter?: { facebook?: boolean; tiktok?: boolean; google?: boolean }
) {
  if (!product) return;
  const eventId = generateMetaEventId(`vc-${product.id}`);
  const adv = settings?.advertiserSettings;
  const price = product.price || 0;
  const allowMeta = platformFilter?.facebook !== false;
  const allowTikTok = platformFilter?.tiktok !== false;
  const allowGoogle = platformFilter?.google !== false;
  const nowIso = new Date().toISOString();

  const catalogId = resolveCatalogContentId(product);
  const metaPayload = {
    content_name: product.name,
    content_ids: [catalogId],
    contents: [
      {
        id: catalogId,
        quantity: 1,
        item_price: Number(price) || 0,
      },
    ],
    content_type: 'product',
    content_category: product.category || 'General',
    value: Number(price) || 0,
    currency: 'BDT',
  };

  let pendingMetaCapiPromise: Promise<unknown> | null = null;

  // Meta Pixel (Browser) — deduplicated per product within short window
  if (allowMeta && isMetaPixelReady(adv) && adv?.meta?.events?.viewContent !== false) {
    const nowMs = Date.now();
    const vcKey = String(product.id || '').trim();
    const isDupVc = vcKey && vcKey === lastMetaViewContentKey && nowMs - lastMetaViewContentAt < DEDUP_WINDOW_MS;

    if (!isDupVc) {
      lastMetaViewContentKey = vcKey;
      lastMetaViewContentAt = nowMs;

      const { isTest } = resolveMetaEnvironment();
      const testEventCode = resolveEffectiveMetaTestCode(adv);
      const fbqRes = sendFbqMetaEvent('ViewContent', metaPayload, eventId, settings);
      const logId = `ev-meta-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;

      addEventLog({
        id: logId,
        eventName: 'ViewContent',
        platform: 'meta',
        channel: isTest ? 'Meta Pixel (TEST)' : 'Meta Pixel + CAPI',
        timestamp: nowIso,
        payload: {
          ...metaPayload,
          env: isTest ? 'test' : 'production',
          fbqLoaded: fbqRes.fbqLoaded,
          scriptStatus: fbqRes.scriptStatus,
          ...(testEventCode ? { test_event_code: testEventCode } : {}),
        },
        status: fbqRes.dispatched ? 'sent' : 'failed',
        eventId,
        deduplicated: true,
        capiStatus: 'skipped',
        ...(fbqRes.errorMessage ? { errorMessage: fbqRes.errorMessage } : {}),
      });

      pendingMetaCapiPromise = dispatchServerCAPI('ViewContent', eventId, metaPayload, {}, settings)
        .then((res) => updateEventLogCapiStatus(logId, eventId, res))
        .catch(() => updateEventLogCapiStatus(logId, eventId, { success: false }));

      recordAnalyticsEvent({
        eventId,
        platform: 'meta',
        eventName: 'ViewContent',
        timestamp: nowIso,
        productId: catalogId,
        productIds: [catalogId, ...(catalogId !== product.id ? [product.id] : [])].filter(Boolean),
        productName: product.banglaName || product.name,
        value: Number(price) || 0,
        quantity: 1,
        landingPageSlug: getActiveLandingPageContext() || undefined,
        isTest,
      });
    }
  }

  // TikTok Pixel + Events API (catalog content_id + contents, shared event_id)
  if (allowTikTok && isTikTokPixelReady(adv) && adv?.tiktok?.events?.viewContent !== false) {
    const ttPayload = {
      content_id: catalogId,
      content_type: 'product',
      content_name: product.name,
      contents: [
        {
          content_id: catalogId,
          content_type: 'product',
          content_name: product.name,
          quantity: 1,
          price: Number(price) || 0,
        },
      ],
      quantity: 1,
      price: Number(price) || 0,
      value: Number(price) || 0,
      currency: 'BDT',
    };
    await trackTikTokBrowserEvent('ViewContent', ttPayload, eventId);
    dispatchServerTikTokEvents('ViewContent', eventId, ttPayload, getActiveCustomerMetaUserData()).catch(
      () => {}
    );

    addEventLog({
      id: `ev-tt-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      eventName: 'ViewContent',
      platform: 'tiktok',
      channel: 'TikTok Pixel',
      timestamp: nowIso,
      payload: metaPayload,
      status: 'sent',
      eventId,
      deduplicated: true,
      capiStatus: 'skipped',
    });

    recordAnalyticsEvent({
      eventId,
      platform: 'tiktok',
      eventName: 'ViewContent',
      timestamp: nowIso,
      productId: product.id,
      productName: product.banglaName || product.name,
      value: Number(price) || 0,
      quantity: 1,
      landingPageSlug: getActiveLandingPageContext() || undefined,
    });
  }

  // Google Analytics / GA4 Enhanced Ecommerce
  if (
    allowGoogle &&
    isGoogleTagReady(adv) &&
    adv?.google?.enableEnhancedEcommerce !== false &&
    adv?.google?.events?.viewItem !== false
  ) {
    try {
      if (window.gtag) {
        window.gtag('event', 'view_item', {
          currency: 'BDT',
          value: price,
          items: [
            {
              item_id: product.id,
              item_name: product.name,
              item_category: product.category,
              price: price,
              quantity: 1,
            },
          ],
        });
        fireGoogleAdsConversion(adv, adv.google?.googleAdsViewItemLabel, {
          value: Number(price) || 0,
          currency: 'BDT',
          dedupeKey: eventId,
        });
      }
    } catch {}

    addEventLog({
      id: `ev-g-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      eventName: 'view_item',
      platform: 'google',
      channel: 'GA4 / gtag.js',
      timestamp: nowIso,
      payload: metaPayload,
      status: 'sent',
      eventId,
    });

    recordAnalyticsEvent({
      eventId,
      platform: 'google',
      eventName: 'ViewContent',
      timestamp: nowIso,
      productId: product.id,
      productName: product.banglaName || product.name,
      value: Number(price) || 0,
      quantity: 1,
      landingPageSlug: getActiveLandingPageContext() || undefined,
    });
  }

  if (pendingMetaCapiPromise) {
    await pendingMetaCapiPromise;
  }
}

/**
 * 3. TRACK ADD TO CART (Fires only upon successful cart operation)
 */
export async function trackPixelAddToCart(
  product: Product,
  quantity: number = 1,
  variant?: string,
  settings?: SiteSettings | null
) {
  if (!product) return;
  const eventId = generateMetaEventId(`atc-${product.id}`);
  const adv = settings?.advertiserSettings;
  const unitPrice = product.price || 0;
  const totalValue = unitPrice * quantity;
  const nowIso = new Date().toISOString();

  const safeQty = Math.max(1, Number(quantity) || 1);
  const safeUnitPrice = Number(unitPrice) || 0;
  const catalogId = resolveCatalogContentId(product);
  const metaPayload = {
    content_name: product.name,
    content_ids: [catalogId],
    contents: [
      {
        id: catalogId,
        quantity: safeQty,
        item_price: safeUnitPrice,
      },
    ],
    content_type: 'product',
    content_category: product.category || 'General',
    value: Number(totalValue) || 0,
    currency: 'BDT',
    num_items: safeQty,
    ...(variant ? { variant } : {}),
  };

  let pendingMetaCapiPromise: Promise<unknown> | null = null;

  // Meta Pixel (Browser)
  if (isMetaPixelReady(adv) && adv?.meta?.events?.addToCart !== false) {
    const { isTest } = resolveMetaEnvironment();
    const testEventCode = resolveEffectiveMetaTestCode(adv);
    const fbqRes = sendFbqMetaEvent('AddToCart', metaPayload, eventId, settings);
    const logId = `ev-meta-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;

    addEventLog({
      id: logId,
      eventName: 'AddToCart',
      platform: 'meta',
      channel: isTest ? 'Meta Pixel (TEST)' : 'Meta Pixel + CAPI',
      timestamp: nowIso,
      payload: {
        ...metaPayload,
        env: isTest ? 'test' : 'production',
        fbqLoaded: fbqRes.fbqLoaded,
        scriptStatus: fbqRes.scriptStatus,
        ...(testEventCode ? { test_event_code: testEventCode } : {}),
      },
      status: fbqRes.dispatched ? 'sent' : 'failed',
      eventId,
      deduplicated: true,
      capiStatus: 'skipped',
      ...(fbqRes.errorMessage ? { errorMessage: fbqRes.errorMessage } : {}),
    });

    pendingMetaCapiPromise = dispatchServerCAPI('AddToCart', eventId, metaPayload, {}, settings)
      .then((res) => updateEventLogCapiStatus(logId, eventId, res))
      .catch(() => updateEventLogCapiStatus(logId, eventId, { success: false }));

    recordAnalyticsEvent({
      eventId,
      platform: 'meta',
      eventName: 'AddToCart',
      timestamp: nowIso,
      productId: catalogId,
      productIds: [catalogId, ...(catalogId !== product.id ? [product.id] : [])].filter(Boolean),
      productName: product.banglaName || product.name,
      items: [{ id: catalogId, name: product.banglaName || product.name, quantity: safeQty, price: safeUnitPrice }],
      value: Number(totalValue) || 0,
      quantity: safeQty,
      landingPageSlug: getActiveLandingPageContext() || undefined,
      isTest,
    });
  }

  // TikTok Pixel + Events API (catalog content_id + contents, shared event_id)
  if (isTikTokPixelReady(adv) && adv?.tiktok?.events?.addToCart !== false) {
    const ttPayload = {
      content_id: catalogId,
      content_type: 'product',
      content_name: product.name,
      contents: [
        {
          content_id: catalogId,
          content_type: 'product',
          content_name: product.name,
          quantity: safeQty,
          price: safeUnitPrice,
        },
      ],
      quantity: safeQty,
      price: safeUnitPrice,
      value: Number(totalValue) || 0,
      currency: 'BDT',
    };
    await trackTikTokBrowserEvent('AddToCart', ttPayload, eventId);
    dispatchServerTikTokEvents('AddToCart', eventId, ttPayload, getActiveCustomerMetaUserData()).catch(
      () => {}
    );

    addEventLog({
      id: `ev-tt-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      eventName: 'AddToCart',
      platform: 'tiktok',
      channel: 'TikTok Pixel',
      timestamp: nowIso,
      payload: metaPayload,
      status: 'sent',
      eventId,
      deduplicated: true,
      capiStatus: 'skipped',
    });

    recordAnalyticsEvent({
      eventId,
      platform: 'tiktok',
      eventName: 'AddToCart',
      timestamp: nowIso,
      productId: product.id,
      productName: product.banglaName || product.name,
      items: [{ id: product.id, name: product.banglaName || product.name, quantity: safeQty, price: safeUnitPrice }],
      value: Number(totalValue) || 0,
      quantity: safeQty,
      landingPageSlug: getActiveLandingPageContext() || undefined,
    });
  }

  // Google Analytics / GA4
  if (
    isGoogleTagReady(adv) &&
    adv?.google?.enableEnhancedEcommerce !== false &&
    adv?.google?.events?.addToCart !== false
  ) {
    try {
      if (window.gtag) {
        window.gtag('event', 'add_to_cart', {
          currency: 'BDT',
          value: totalValue,
          items: [
            {
              item_id: product.id,
              item_name: product.name,
              item_category: product.category,
              item_variant: variant,
              price: unitPrice,
              quantity: quantity,
            },
          ],
        });
        fireGoogleAdsConversion(adv, adv.google?.googleAdsAddToCartLabel, {
          value: Number(totalValue) || 0,
          currency: 'BDT',
          dedupeKey: eventId,
        });
      }
    } catch {}

    addEventLog({
      id: `ev-g-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      eventName: 'add_to_cart',
      platform: 'google',
      channel: 'GA4 / gtag.js',
      timestamp: nowIso,
      payload: metaPayload,
      status: 'sent',
      eventId,
    });

    recordAnalyticsEvent({
      eventId,
      platform: 'google',
      eventName: 'AddToCart',
      timestamp: nowIso,
      productId: product.id,
      productName: product.banglaName || product.name,
      items: [{ id: product.id, name: product.banglaName || product.name, quantity: safeQty, price: safeUnitPrice }],
      value: Number(totalValue) || 0,
      quantity: safeQty,
      landingPageSlug: getActiveLandingPageContext() || undefined,
    });
  }

  if (pendingMetaCapiPromise) {
    await pendingMetaCapiPromise;
  }
}

/**
 * 4. TRACK INITIATE CHECKOUT
 */
export async function trackPixelInitiateCheckout(
  items: Array<{ id: string; sku?: string; productId?: string; name: string; price: number; quantity: number }>,
  totalAmount: number,
  settings?: SiteSettings | null
) {
  const eventId = generateMetaEventId('initcheckout');
  const adv = settings?.advertiserSettings;
  const contentIds = items.map((i) => resolveCatalogContentId(i));
  const numItems = items.reduce((acc, curr) => acc + (curr.quantity || 1), 0);
  const nowIso = new Date().toISOString();

  const metaPayload = {
    content_ids: contentIds,
    contents: items.map((i) => ({
      id: resolveCatalogContentId(i),
      quantity: Math.max(1, Number(i.quantity) || 1),
      item_price: Number(i.price) || 0,
    })),
    content_type: 'product',
    num_items: numItems,
    value: Number(totalAmount) || 0,
    currency: 'BDT',
  };

  let pendingMetaCapiPromise: Promise<unknown> | null = null;

  // Meta Pixel (Browser) — deduplicated against StrictMode double-effect
  if (isMetaPixelReady(adv) && adv?.meta?.events?.initiateCheckout !== false) {
    const nowMs = Date.now();
    const icKey = `${contentIds.join(',')}:${Number(totalAmount) || 0}`;
    const isDupIc =
      icKey === lastMetaInitiateCheckoutKey && nowMs - lastMetaInitiateCheckoutAt < DEDUP_WINDOW_MS;

    if (!isDupIc) {
      lastMetaInitiateCheckoutKey = icKey;
      lastMetaInitiateCheckoutAt = nowMs;

      const { isTest } = resolveMetaEnvironment();
      const testEventCode = resolveEffectiveMetaTestCode(adv);
      const fbqRes = sendFbqMetaEvent('InitiateCheckout', metaPayload, eventId, settings);
      const logId = `ev-meta-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;

      addEventLog({
        id: logId,
        eventName: 'InitiateCheckout',
        platform: 'meta',
        channel: isTest ? 'Meta Pixel (TEST)' : 'Meta Pixel + CAPI',
        timestamp: nowIso,
        payload: {
          ...metaPayload,
          env: isTest ? 'test' : 'production',
          fbqLoaded: fbqRes.fbqLoaded,
          scriptStatus: fbqRes.scriptStatus,
          ...(testEventCode ? { test_event_code: testEventCode } : {}),
        },
        status: fbqRes.dispatched ? 'sent' : 'failed',
        eventId,
        deduplicated: true,
        capiStatus: 'skipped',
        ...(fbqRes.errorMessage ? { errorMessage: fbqRes.errorMessage } : {}),
      });

      pendingMetaCapiPromise = dispatchServerCAPI('InitiateCheckout', eventId, metaPayload, {}, settings)
        .then((res) => updateEventLogCapiStatus(logId, eventId, res))
        .catch(() => updateEventLogCapiStatus(logId, eventId, { success: false }));

      recordAnalyticsEvent({
        eventId,
        platform: 'meta',
        eventName: 'InitiateCheckout',
        timestamp: nowIso,
        productIds: contentIds,
        productNames: items.map((i) => i.name),
        items: items.map((i) => ({
          id: resolveCatalogContentId(i),
          name: i.name,
          quantity: Math.max(1, Number(i.quantity) || 1),
          price: Number(i.price) || 0,
        })),
        value: Number(totalAmount) || 0,
        quantity: numItems,
        landingPageSlug: getActiveLandingPageContext() || undefined,
        isTest,
      });
    }
  }

  // TikTok Pixel + Events API (catalog content_id + contents, shared event_id)
  if (isTikTokPixelReady(adv) && adv?.tiktok?.events?.initiateCheckout !== false) {
    const ttContents = items.map((i) => ({
      content_id: resolveCatalogContentId(i),
      content_type: 'product',
      content_name: i.name,
      quantity: Math.max(1, Number(i.quantity) || 1),
      price: Number(i.price) || 0,
    }));
    const ttPayload = {
      content_id: ttContents[0]?.content_id || '',
      content_type: 'product',
      contents: ttContents,
      quantity: numItems,
      value: Number(totalAmount) || 0,
      currency: 'BDT',
    };
    await trackTikTokBrowserEvent('InitiateCheckout', ttPayload, eventId);
    dispatchServerTikTokEvents(
      'InitiateCheckout',
      eventId,
      ttPayload,
      getActiveCustomerMetaUserData()
    ).catch(() => {});

    addEventLog({
      id: `ev-tt-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      eventName: 'InitiateCheckout',
      platform: 'tiktok',
      channel: 'TikTok Pixel',
      timestamp: nowIso,
      payload: metaPayload,
      status: 'sent',
      eventId,
      deduplicated: true,
      capiStatus: 'skipped',
    });

    recordAnalyticsEvent({
      eventId,
      platform: 'tiktok',
      eventName: 'InitiateCheckout',
      timestamp: nowIso,
      productIds: contentIds,
      productNames: items.map((i) => i.name),
      items: items.map((i) => ({
        id: i.id,
        name: i.name,
        quantity: Math.max(1, Number(i.quantity) || 1),
        price: Number(i.price) || 0,
      })),
      value: Number(totalAmount) || 0,
      quantity: numItems,
      landingPageSlug: getActiveLandingPageContext() || undefined,
    });
  }

  // Google Analytics / GA4
  if (
    isGoogleTagReady(adv) &&
    adv?.google?.enableEnhancedEcommerce !== false &&
    adv?.google?.events?.beginCheckout !== false
  ) {
    try {
      if (window.gtag) {
        window.gtag('event', 'begin_checkout', {
          currency: 'BDT',
          value: totalAmount,
          items: items.map((i) => ({
            item_id: i.id,
            item_name: i.name,
            price: i.price,
            quantity: i.quantity,
          })),
        });
        fireGoogleAdsConversion(adv, adv.google?.googleAdsBeginCheckoutLabel, {
          value: Number(totalAmount) || 0,
          currency: 'BDT',
          dedupeKey: eventId,
        });
      }
    } catch {}

    addEventLog({
      id: `ev-g-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      eventName: 'begin_checkout',
      platform: 'google',
      channel: 'GA4 / gtag.js',
      timestamp: nowIso,
      payload: metaPayload,
      status: 'sent',
      eventId,
    });

    recordAnalyticsEvent({
      eventId,
      platform: 'google',
      eventName: 'InitiateCheckout',
      timestamp: nowIso,
      productIds: contentIds,
      productNames: items.map((i) => i.name),
      items: items.map((i) => ({
        id: i.id,
        name: i.name,
        quantity: Math.max(1, Number(i.quantity) || 1),
        price: Number(i.price) || 0,
      })),
      value: Number(totalAmount) || 0,
      quantity: numItems,
      landingPageSlug: getActiveLandingPageContext() || undefined,
    });
  }

  if (pendingMetaCapiPromise) {
    await pendingMetaCapiPromise;
  }
}

/**
 * 5. TRACK PURCHASE (Real Client Pixel + Server-Side CAPI with same Deduplication Event ID)
 */
export async function trackPixelPurchase(
  order: Order,
  settings?: SiteSettings | null,
  platformFilter?: { facebook?: boolean; tiktok?: boolean; google?: boolean }
) {
  if (!order || !order.id) return;
  const orderId = String(order.id).trim();
  if (!orderId) return;

  // COD fake-order & invalid status protection
  const normalizedStatus = String(order.orderStatus || order.status || '').trim().toLowerCase();
  if (order.isFakeOrder === true || CANCELLED_OR_FAKE_STATUSES.has(normalizedStatus)) {
    return;
  }

  const totalAmount = Number(order.totalAmount ?? order.subtotal ?? 0);
  if (!Number.isFinite(totalAmount) || totalAmount <= 0) return;

  // Exact event_id = order.id for future server-side Conversions API deduplication
  const eventId = orderId;
  const adv = settings?.advertiserSettings;
  const allowMeta = platformFilter?.facebook !== false;
  const allowTikTok = platformFilter?.tiktok !== false;
  const allowGoogle = platformFilter?.google !== false;
  const contentIds = (order.items || []).map((i) => resolveCatalogContentId(i));
  const contents = (order.items || []).map((i) => ({
    id: resolveCatalogContentId(i),
    quantity: Math.max(1, Number(i.quantity) || 1),
    item_price: Number(i.price) || 0,
  }));
  const numItems = (order.items || []).reduce((acc, curr) => acc + (curr.quantity || 1), 0);
  const contentNames = (order.items || []).map((i) => i.productName || i.name).join(', ');
  const nowIso = new Date().toISOString();

  const metaPayload = {
    content_name: contentNames || 'Order Items',
    content_ids: contentIds,
    contents,
    content_type: 'product',
    value: totalAmount,
    currency: 'BDT',
    num_items: numItems,
    order_id: orderId,
  };

  const userData = {
    phone: order.customerMobile || order.deliveryMobile || order.phone,
    email: order.customerEmail,
    name: order.customerName || order.deliveryName,
    city: order.district || order.division,
  };

  const safeLogPayload = {
    ...metaPayload,
    customerPhone: userData.phone ? `${userData.phone.slice(0, 5)}***` : 'N/A',
    customerName: userData.name,
    orderId,
  };

  let pendingMetaCapiPromise: Promise<unknown> | null = null;

  // Meta Pixel (Browser) — strictly ONCE per order id across refreshes
  if (
    allowMeta &&
    isMetaPixelReady(adv) &&
    adv?.meta?.events?.purchase !== false &&
    !hasMetaPurchaseFired(orderId)
  ) {
    markMetaPurchaseFired(orderId);
    const { isTest } = resolveMetaEnvironment();
    const testEventCode = resolveEffectiveMetaTestCode(adv);
    ensureMetaPixelInitialized(settings, userData);
    const fbqRes = sendFbqMetaEvent('Purchase', metaPayload, eventId, settings);
    const logId = `ev-meta-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;

    addEventLog({
      id: logId,
      eventName: 'Purchase',
      platform: 'meta',
      channel: isTest ? 'Meta Pixel (TEST)' : 'Meta Pixel + CAPI (Deduplicated)',
      timestamp: nowIso,
      payload: {
        ...safeLogPayload,
        env: isTest ? 'test' : 'production',
        fbqLoaded: fbqRes.fbqLoaded,
        scriptStatus: fbqRes.scriptStatus,
        ...(testEventCode ? { test_event_code: testEventCode } : {}),
      },
      status: fbqRes.dispatched ? 'sent' : 'failed',
      eventId,
      deduplicated: true,
      capiStatus: 'skipped',
      ...(fbqRes.errorMessage ? { errorMessage: fbqRes.errorMessage } : {}),
    });

    pendingMetaCapiPromise = dispatchServerCAPI('Purchase', eventId, metaPayload, userData, settings, {
      forcePurchaseSend: true,
    })
      .then((res) => updateEventLogCapiStatus(logId, eventId, res))
      .catch((err) =>
        updateEventLogCapiStatus(logId, eventId, {
          success: false,
          message: err?.message || 'CAPI request failed',
        })
      );

    recordAnalyticsEvent({
      eventId,
      platform: 'meta',
      eventName: 'Purchase',
      timestamp: nowIso,
      productIds: contentIds,
      productNames: (order.items || []).map((i) => i.productName || i.name).filter(Boolean),
      items: (order.items || []).map((i) => ({
        id: resolveCatalogContentId(i),
        name: i.productName || i.name,
        quantity: Math.max(1, Number(i.quantity) || 1),
        price: Number(i.price) || 0,
      })),
      value: totalAmount,
      quantity: numItems,
      landingPageSlug: (order as any).landingPageSlug || getActiveLandingPageContext() || undefined,
      isTest,
    });
  }

  // TikTok Pixel + Events API — product catalog content_id/contents (was
  // order.id, which TikTok diagnostics flagged), shared event_id = order id,
  // hashed email/phone identify when the order carries them
  if (allowTikTok && isTikTokPixelReady(adv) && adv?.tiktok?.events?.purchase !== false) {
    const ttContents = (order.items || []).map((i) => ({
      content_id: resolveCatalogContentId(i),
      content_type: 'product',
      content_name: i.productName || i.name,
      quantity: Math.max(1, Number(i.quantity) || 1),
      price: Number(i.price) || 0,
    }));
    const ttPayload = {
      content_id: ttContents[0]?.content_id || contentIds[0] || '',
      content_type: 'product',
      content_name: contentNames || 'Order Items',
      contents: ttContents,
      order_id: orderId,
      value: totalAmount,
      currency: 'BDT',
      quantity: numItems,
    };
    await trackTikTokBrowserEvent('CompletePayment', ttPayload, eventId, userData);
    dispatchServerTikTokEvents('CompletePayment', eventId, ttPayload, userData).catch(() => {});

    addEventLog({
      id: `ev-tt-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      eventName: 'CompletePayment',
      platform: 'tiktok',
      channel: 'TikTok Pixel + Events API',
      timestamp: nowIso,
      payload: safeLogPayload,
      status: 'sent',
      eventId,
      deduplicated: true,
      capiStatus: 'skipped',
    });

    recordAnalyticsEvent({
      eventId,
      platform: 'tiktok',
      eventName: 'Purchase',
      timestamp: nowIso,
      productIds: contentIds,
      productNames: (order.items || []).map((i) => i.productName || i.name).filter(Boolean),
      items: (order.items || []).map((i) => ({
        id: i.productId || i.id,
        name: i.productName || i.name,
        quantity: Math.max(1, Number(i.quantity) || 1),
        price: Number(i.price) || 0,
      })),
      value: totalAmount,
      quantity: numItems,
      landingPageSlug: (order as any).landingPageSlug || getActiveLandingPageContext() || undefined,
    });
  }

  // Google Ads Conversion & GA4 Enhanced Ecommerce
  if (allowGoogle && isGoogleTagReady(adv) && adv?.google?.events?.purchase !== false) {
    try {
      if (window.gtag) {
        window.gtag('event', 'purchase', {
          transaction_id: order.id,
          value: totalAmount,
          currency: 'BDT',
          tax: 0,
          shipping: order.deliveryCharge || 0,
          items: (order.items || []).map((i) => ({
            item_id: i.productId || i.id,
            item_name: i.productName || i.name,
            price: i.price,
            quantity: i.quantity,
          })),
        });

        fireGoogleAdsConversion(
          adv,
          adv.google?.googleAdsPurchaseLabel,
          { value: totalAmount, currency: 'BDT', transaction_id: orderId },
          userData
        );
      }
    } catch {}

    addEventLog({
      id: `ev-g-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      eventName: 'purchase',
      platform: 'google',
      channel: adv.google?.googleAdsConversionId ? 'GA4 + Google Ads' : 'GA4 / gtag.js',
      timestamp: nowIso,
      payload: safeLogPayload,
      status: 'sent',
      eventId,
    });

    recordAnalyticsEvent({
      eventId,
      platform: 'google',
      eventName: 'Purchase',
      timestamp: nowIso,
      productIds: contentIds,
      productNames: (order.items || []).map((i) => i.productName || i.name).filter(Boolean),
      items: (order.items || []).map((i) => ({
        id: i.productId || i.id,
        name: i.productName || i.name,
        quantity: Math.max(1, Number(i.quantity) || 1),
        price: Number(i.price) || 0,
      })),
      value: totalAmount,
      quantity: numItems,
      landingPageSlug: (order as any).landingPageSlug || getActiveLandingPageContext() || undefined,
    });
  }

  if (pendingMetaCapiPromise) {
    await pendingMetaCapiPromise;
  }
}

/**
 * 6. TRACK SEARCH
 */
export async function trackPixelSearch(query: string, resultsCount: number = 0, settings?: SiteSettings | null) {
  if (!query || !query.trim()) return;
  const eventId = generateMetaEventId('search');
  const adv = settings?.advertiserSettings;
  const nowIso = new Date().toISOString();

  if (isMetaPixelReady(adv) && adv?.meta?.events?.search !== false) {
    const nowMs = Date.now();
    const searchKey = query.trim().toLowerCase();
    const isDupSearch = searchKey === lastMetaSearchKey && nowMs - lastMetaSearchAt < DEDUP_WINDOW_MS;

    if (!isDupSearch) {
      lastMetaSearchKey = searchKey;
      lastMetaSearchAt = nowMs;

      const { isTest } = resolveMetaEnvironment();
      const testEventCode = resolveEffectiveMetaTestCode(adv);
      const fbqRes = sendFbqMetaEvent('Search', { search_string: query.trim() }, eventId, settings);
      const logId = `ev-meta-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;

      addEventLog({
        id: logId,
        eventName: 'Search',
        platform: 'meta',
        channel: isTest ? 'Meta Pixel (TEST)' : 'Meta Pixel + CAPI',
        timestamp: nowIso,
        payload: {
          search_string: query.trim(),
          resultsCount,
          env: isTest ? 'test' : 'production',
          fbqLoaded: fbqRes.fbqLoaded,
          scriptStatus: fbqRes.scriptStatus,
          ...(testEventCode ? { test_event_code: testEventCode } : {}),
        },
        status: fbqRes.dispatched ? 'sent' : 'failed',
        eventId,
        deduplicated: true,
        capiStatus: 'skipped',
        ...(fbqRes.errorMessage ? { errorMessage: fbqRes.errorMessage } : {}),
      });

      await dispatchServerCAPI('Search', eventId, { search_string: query.trim(), resultsCount }, {}, settings)
        .then((res) => updateEventLogCapiStatus(logId, eventId, res))
        .catch(() => updateEventLogCapiStatus(logId, eventId, { success: false }));
    }
  }

  if (isTikTokPixelReady(adv) && adv?.tiktok?.events?.search !== false) {
    try {
      if (window.ttq) {
        window.ttq.track('Search', { query });
      }
    } catch {}

    addEventLog({
      id: `ev-tt-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      eventName: 'Search',
      platform: 'tiktok',
      channel: 'TikTok Pixel',
      timestamp: nowIso,
      payload: { search_string: query, resultsCount },
      status: 'sent',
      eventId,
      deduplicated: true,
    });
  }

  if (isGoogleTagReady(adv) && adv?.google?.events?.search !== false) {
    try {
      if (window.gtag) {
        window.gtag('event', 'search', { search_term: query });
      }
    } catch {}

    addEventLog({
      id: `ev-g-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      eventName: 'search',
      platform: 'google',
      channel: 'GA4 / gtag.js',
      timestamp: nowIso,
      payload: { search_string: query, resultsCount },
      status: 'sent',
      eventId,
    });
  }
}

/**
 * 7. TRACK COMPLETE REGISTRATION
 */
export async function trackPixelCompleteRegistration(
  customer?: { id?: string; name?: string; phone?: string; email?: string },
  settings?: SiteSettings | null
) {
  const eventId = generateMetaEventId('reg');
  const adv = settings?.advertiserSettings;
  const nowIso = new Date().toISOString();

  const customData = {
    status: 'completed',
    customer_id: customer?.id,
  };

  if (isMetaPixelReady(adv)) {
    const { isTest } = resolveMetaEnvironment();
    const testEventCode = resolveEffectiveMetaTestCode(adv);
    const fbqRes = sendFbqMetaEvent('CompleteRegistration', customData, eventId, settings);
    const logId = `ev-meta-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;

    addEventLog({
      id: logId,
      eventName: 'CompleteRegistration',
      platform: 'meta',
      channel: isTest ? 'Meta Pixel (TEST)' : 'Meta Pixel + CAPI',
      timestamp: nowIso,
      payload: {
        ...customData,
        env: isTest ? 'test' : 'production',
        fbqLoaded: fbqRes.fbqLoaded,
        scriptStatus: fbqRes.scriptStatus,
        ...(testEventCode ? { test_event_code: testEventCode } : {}),
      },
      status: fbqRes.dispatched ? 'sent' : 'failed',
      eventId,
      deduplicated: true,
      capiStatus: 'skipped',
      ...(fbqRes.errorMessage ? { errorMessage: fbqRes.errorMessage } : {}),
    });

    await dispatchServerCAPI('CompleteRegistration', eventId, customData, {
      phone: customer?.phone,
      email: customer?.email,
      name: customer?.name,
    }, settings)
      .then((res) => updateEventLogCapiStatus(logId, eventId, res))
      .catch(() => updateEventLogCapiStatus(logId, eventId, { success: false }));
  }

  if (isTikTokPixelReady(adv) && adv?.tiktok?.events?.completeRegistration !== false) {
    try {
      if (window.ttq) {
        window.ttq.track('CompleteRegistration', customData);
      }
    } catch {}

    addEventLog({
      id: `ev-tt-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      eventName: 'CompleteRegistration',
      platform: 'tiktok',
      channel: 'TikTok Pixel',
      timestamp: nowIso,
      payload: customData,
      status: 'sent',
      eventId,
      deduplicated: true,
    });
  }

  if (isGoogleTagReady(adv) && adv?.google?.events?.signUp !== false) {
    try {
      if (window.gtag) {
        window.gtag('event', 'sign_up', { method: 'phone' });
      }
    } catch {}

    addEventLog({
      id: `ev-g-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      eventName: 'sign_up',
      platform: 'google',
      channel: 'GA4 / gtag.js',
      timestamp: nowIso,
      payload: customData,
      status: 'sent',
      eventId,
    });
  }
}

/**
 * 8. TRACK CONTACT / LEAD (WhatsApp, Messenger, Phone calls, Inquiries)
 */
export async function trackPixelContact(
  channel: 'whatsapp' | 'messenger' | 'phone' | 'telegram' | 'lead_form',
  details?: string,
  settings?: SiteSettings | null
) {
  const eventId = generateMetaEventId(`lead-${channel}`);
  const adv = settings?.advertiserSettings;
  const nowIso = new Date().toISOString();

  const customData = { channel, details };

  if (isMetaPixelReady(adv) && adv?.meta?.events?.contact !== false) {
    const { isTest } = resolveMetaEnvironment();
    const testEventCode = resolveEffectiveMetaTestCode(adv);
    const fbqRes = sendFbqMetaEvent('Contact', customData, eventId, settings);
    const logId = `ev-meta-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;

    addEventLog({
      id: logId,
      eventName: 'Contact',
      platform: 'meta',
      channel: isTest ? 'Meta Pixel (TEST)' : 'Meta Pixel + CAPI',
      timestamp: nowIso,
      payload: {
        ...customData,
        env: isTest ? 'test' : 'production',
        fbqLoaded: fbqRes.fbqLoaded,
        scriptStatus: fbqRes.scriptStatus,
        ...(testEventCode ? { test_event_code: testEventCode } : {}),
      },
      status: fbqRes.dispatched ? 'sent' : 'failed',
      eventId,
      deduplicated: true,
      capiStatus: 'skipped',
      ...(fbqRes.errorMessage ? { errorMessage: fbqRes.errorMessage } : {}),
    });

    await dispatchServerCAPI('Contact', eventId, customData, {}, settings)
      .then((res) => updateEventLogCapiStatus(logId, eventId, res))
      .catch(() => updateEventLogCapiStatus(logId, eventId, { success: false }));
  }

  if (isTikTokPixelReady(adv) && adv?.tiktok?.events?.contact !== false) {
    try {
      if (window.ttq) {
        window.ttq.track('Contact', customData);
      }
    } catch {}

    addEventLog({
      id: `ev-tt-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      eventName: 'Contact',
      platform: 'tiktok',
      channel: 'TikTok Pixel',
      timestamp: nowIso,
      payload: customData,
      status: 'sent',
      eventId,
      deduplicated: true,
    });
  }

  if (isGoogleTagReady(adv) && adv?.google?.events?.generateLead !== false) {
    try {
      if (window.gtag) {
        window.gtag('event', 'generate_lead', { channel, details });
      }
    } catch {}

    addEventLog({
      id: `ev-g-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      eventName: 'generate_lead',
      platform: 'google',
      channel: 'GA4 / gtag.js',
      timestamp: nowIso,
      payload: customData,
      status: 'sent',
      eventId,
    });
  }
}

/**
 * 9. MANUAL TEST EVENT SENDER FOR META CAPI & PIXEL
 */
export async function sendManualTestEvent(
  eventName: 'PageView' | 'ViewContent' | 'AddToCart' | 'InitiateCheckout' | 'Purchase',
  customPayload: Record<string, any>,
  settings?: SiteSettings | null
): Promise<{ success: boolean; message: string; statusCode?: number }> {
  const eventId = `test-${eventName.toLowerCase()}-${Date.now()}`;
  const adv = settings?.advertiserSettings;
  const { isTest, env } = resolveMetaEnvironment();
  const pixelId = resolveSingleMetaPixelId(adv?.meta?.pixelId || CANONICAL_META_PIXEL_ID);
  const testEventCode = resolveEffectiveMetaTestCode(adv);
  const normalizedCustomPayload: Record<string, any> = {
    ...(customPayload && typeof customPayload === 'object' ? customPayload : {}),
    currency: 'BDT',
  };
  if (Array.isArray(normalizedCustomPayload.contents)) {
    normalizedCustomPayload.contents = normalizedCustomPayload.contents
      .map((c: any) => {
        if (!c || typeof c !== 'object') return null;
        const resolvedId = resolveCatalogContentId(c) || String(c.id || '').trim();
        if (!resolvedId) return null;
        return { ...c, id: resolvedId };
      })
      .filter(Boolean);
  }
  if (Array.isArray(normalizedCustomPayload.content_ids)) {
    normalizedCustomPayload.content_ids = normalizedCustomPayload.content_ids
      .map((id: unknown) => resolveCatalogContentId({ id: String(id || '').trim() }) || String(id || '').trim())
      .filter(Boolean);
  }
  if (normalizedCustomPayload.value !== undefined && normalizedCustomPayload.value !== '') {
    const numericVal = Number(normalizedCustomPayload.value);
    if (Number.isFinite(numericVal) && numericVal >= 0) {
      normalizedCustomPayload.value = Math.round(numericVal * 100) / 100;
    }
  }

  // Browser Pixel
  ensureMetaPixelInitialized(settings);
  if (typeof window !== 'undefined' && typeof window.fbq === 'function') {
    try {
      const opts: Record<string, any> = { eventID: eventId };
      if (testEventCode) opts.test_event_code = testEventCode;
      window.fbq('track', eventName, normalizedCustomPayload, opts);
    } catch (e) {}
  }

  try {
    const sessionCustomer = getActiveCustomerMetaUserData();
    const attribution = captureUrlAttribution();
    const hashedUserData = await buildHashedMetaCapiUserData(sessionCustomer, attribution);
    const eventSourceUrl =
      typeof window !== 'undefined' ? window.location.href : 'https://kenaxbd.web.app';
    const response = await fetch(buildBackendApiUrl('/api/admin/integrations/meta_ads/capi-event', env), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        event: {
          event_name: eventName,
          event_id: eventId,
          event_time: Math.floor(Date.now() / 1000),
          event_source_url: eventSourceUrl,
          action_source: 'website',
          user_data: hashedUserData,
          custom_data: normalizedCustomPayload,
        },
        ...(testEventCode ? { test_event_code: testEventCode } : {}),
        pixelId,
        appEnv: env,
        isTestEnv: isTest,
      }),
    });

    const resJson = await parseTrackingJsonSafe(response);
    const isSuccess = Boolean(response.ok && resJson && resJson.ok === true);
    const fallbackFailure = response.ok
      ? 'Meta CAPI response returned unsuccessful status'
      : `HTTP ${response.status}: CAPI endpoint unavailable`;

    addEventLog({
      id: `ev-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      eventName: `Test: ${eventName}`,
      platform: 'meta',
      channel: 'Meta Pixel + CAPI (Test Mode)',
      timestamp: new Date().toISOString(),
      payload: { ...normalizedCustomPayload, testEventCode: adv?.meta?.testEventCode || 'None' },
      status: isSuccess ? 'sent' : 'failed',
      eventId,
      capiStatus: isSuccess ? 'sent' : resJson?.skipped ? 'skipped' : 'failed',
      deduplicated: true,
      errorMessage: isSuccess ? undefined : resJson?.message || fallbackFailure,
    });

    return {
      success: isSuccess,
      statusCode: response.status,
      message: resJson?.message || (isSuccess ? 'Delivered to Meta Graph API' : fallbackFailure),
    };
  } catch (err: any) {
    return {
      success: false,
      message: err?.message || 'Server request error',
    };
  }
}

/**
 * 10. MANUAL TEST EVENT SENDER FOR TIKTOK EVENTS API & PIXEL
 */
export async function sendManualTikTokTestEvent(
  eventName: 'PageView' | 'ViewContent' | 'AddToCart' | 'InitiateCheckout' | 'CompletePayment',
  customPayload: Record<string, any>,
  settings?: SiteSettings | null
): Promise<{ success: boolean; message: string }> {
  const eventId = `tt_test_${eventName.toLowerCase()}_${Date.now()}`;
  const adv = settings?.advertiserSettings;

  // Browser TikTok Pixel
  if (window.ttq) {
    try {
      if (eventName === 'PageView') {
        window.ttq.track('PageView', customPayload, { event_id: eventId });
      } else {
        window.ttq.track(eventName, customPayload, { event_id: eventId });
      }
    } catch (e) {}
  }

  try {
    const response = await fetch(buildBackendApiUrl('/api/tiktok/test-event'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        eventName,
        eventId,
        customData: customPayload,
        testEventCode: adv?.tiktok?.testEventCode,
      }),
    });

    const resJson = await parseTrackingJsonSafe(response);
    const isSuccess = Boolean(response.ok && resJson?.success);

    addEventLog({
      id: `ev-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      eventName: `Test: ${eventName}`,
      platform: 'tiktok',
      channel: 'TikTok Pixel + Events API (Test Mode)',
      timestamp: new Date().toISOString(),
      payload: { ...customPayload, testEventCode: adv?.tiktok?.testEventCode || 'None' },
      status: isSuccess ? 'sent' : 'failed',
      eventId,
      capiStatus: isSuccess ? 'sent' : 'failed',
      deduplicated: true,
      errorMessage: isSuccess ? undefined : resJson?.message || 'TikTok Events API সার্ভার এন্ডপয়েন্ট পাওয়া যায়নি',
    });

    return {
      success: isSuccess,
      message: resJson?.message || (isSuccess ? 'Delivered to TikTok Events API' : 'TikTok Events API endpoint unavailable'),
    };
  } catch (err: any) {
    return {
      success: false,
      message: err.message || 'Server request error',
    };
  }
}

/**
 * Explicit TikTok Tracking Functions matching specification requirements
 */
export function trackTikTokPageView(settings?: SiteSettings | null) {
  trackPixelPageView(
    typeof document !== 'undefined' ? document.title : '',
    typeof window !== 'undefined' ? window.location.href : '',
    settings
  );
}

export function trackTikTokViewContent(product: Product, settings?: SiteSettings | null) {
  trackPixelViewContent(product, settings);
}

export function trackTikTokSearch(query: string, count: number = 0, settings?: SiteSettings | null) {
  trackPixelSearch(query, count, settings);
}

export function trackTikTokAddToCart(
  product: Product,
  quantity: number = 1,
  variant?: string,
  settings?: SiteSettings | null
) {
  trackPixelAddToCart(product, quantity, variant, settings);
}

export function trackTikTokInitiateCheckout(
  items: Array<{ id: string; name: string; price: number; quantity: number }>,
  totalAmount: number,
  settings?: SiteSettings | null
) {
  trackPixelInitiateCheckout(items, totalAmount, settings);
}

export function trackTikTokPurchase(order: Order, settings?: SiteSettings | null) {
  trackPixelPurchase(order, settings);
}

export function trackTikTokCompleteRegistration(
  customer?: { id?: string; name?: string; phone?: string; email?: string },
  settings?: SiteSettings | null
) {
  trackPixelCompleteRegistration(customer, settings);
}

/**
 * 11. MANUAL TEST EVENT SENDER FOR GOOGLE ADS & GA4
 */
export async function sendManualGoogleTestEvent(
  eventName: 'page_view' | 'view_item' | 'add_to_cart' | 'begin_checkout' | 'purchase',
  customPayload: Record<string, any>,
  settings?: SiteSettings | null
): Promise<{ success: boolean; message: string }> {
  const transactionId = `G-TEST-${Date.now().toString(36).toUpperCase()}`;
  const gSettings = settings?.advertiserSettings?.google;
  const hasAnyId = Boolean(
    gSettings?.ga4MeasurementId?.trim() ||
    gSettings?.googleAdsConversionId?.trim() ||
    gSettings?.gtmContainerId?.trim()
  );

  if (!hasAnyId || gSettings?.enabled === false) {
    const reason = !hasAnyId
      ? 'কোনো GA4, Ads বা GTM আইডি সেভ করা নেই'
      : 'গুগল ট্র্যাকিং বর্তমানে বন্ধ আছে';
    addEventLog({
      id: `ev-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      eventName: `Test: ${eventName}`,
      platform: 'google',
      channel: 'Browser gtag / dataLayer (Test)',
      timestamp: new Date().toISOString(),
      payload: { ...customPayload, transactionId, isTest: true },
      status: 'failed',
      eventId: transactionId,
      errorMessage: reason,
    });
    return { success: false, message: reason };
  }

  let dispatchedViaGtag = false;
  let dispatchedViaDataLayer = false;

  if (typeof window !== 'undefined' && typeof window.gtag === 'function') {
    try {
      window.gtag('event', eventName, {
        ...customPayload,
        transaction_id: transactionId,
        debug_mode: true,
      });
      dispatchedViaGtag = true;

      const testLabelByEvent: Record<string, string | undefined> = {
        purchase: gSettings?.googleAdsPurchaseLabel,
        begin_checkout: gSettings?.googleAdsBeginCheckoutLabel,
        add_to_cart: gSettings?.googleAdsAddToCartLabel,
        view_item: gSettings?.googleAdsViewItemLabel,
      };
      fireGoogleAdsConversion(settings?.advertiserSettings, testLabelByEvent[eventName], {
        value: Number(customPayload.value) || 1500,
        currency: 'BDT',
        transaction_id: transactionId,
      });
    } catch {}
  }

  if (typeof window !== 'undefined') {
    try {
      window.dataLayer = window.dataLayer || [];
      window.dataLayer.push({
        event: eventName,
        debug_mode: true,
        ecommerce: {
          transaction_id: transactionId,
          ...customPayload,
        },
      });
      dispatchedViaDataLayer = true;
    } catch {}
  }

  const isSuccess = dispatchedViaGtag || dispatchedViaDataLayer;
  const channelLabel = dispatchedViaGtag && dispatchedViaDataLayer
    ? 'gtag.js + dataLayer (Test)'
    : dispatchedViaGtag
      ? 'gtag.js (Test)'
      : dispatchedViaDataLayer
        ? 'dataLayer (Test)'
        : 'Browser Tag (Test)';

  addEventLog({
    id: `ev-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
    eventName: `Test: ${eventName}`,
    platform: 'google',
    channel: channelLabel,
    timestamp: new Date().toISOString(),
    payload: { ...customPayload, transactionId, isTest: true },
    status: isSuccess ? 'sent' : 'failed',
    eventId: transactionId,
    errorMessage: isSuccess ? undefined : 'ব্রাউজার ট্যাগ বা dataLayer প্রস্তুত নয়',
  });

  return {
    success: isSuccess,
    message: isSuccess
      ? `${eventName} টেস্ট ইভেন্ট ব্রাউজার ট্যাগ দিয়ে পাঠানো হয়েছে (${channelLabel})`
      : 'ব্রাউজার ট্যাগ প্রস্তুত নয় — আগে আইডি সেভ করুন',
  };
}

/**
 * Explicit Google Ads & GA4 Tracking Functions matching specification
 */
export function trackGooglePageView(
  pageTitle: string = typeof document !== 'undefined' ? document.title : '',
  url: string = typeof window !== 'undefined' ? window.location.href : '',
  settings?: SiteSettings | null
) {
  trackPixelPageView(pageTitle, url, settings);
}

export function trackGoogleViewItem(product: Product, settings?: SiteSettings | null) {
  trackPixelViewContent(product, settings);
}

export function trackGoogleViewItemList(
  itemsList: Product[],
  listName: string = 'Category Listing',
  settings?: SiteSettings | null
) {
  if (typeof window === 'undefined' || !itemsList || itemsList.length === 0) return;
  const adv = settings?.advertiserSettings;
  if (!isGoogleTagReady(adv) || adv?.google?.events?.viewItemList === false) return;
  try {
    if (window.gtag) {
      window.gtag('event', 'view_item_list', {
        item_list_name: listName,
        items: itemsList.slice(0, 10).map((p, idx) => ({
          item_id: p.id,
          item_name: p.name,
          item_category: p.category,
          price: p.price || 0,
          index: idx + 1,
        })),
      });
    }
    addEventLog({
      id: `ev-g-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      eventName: 'view_item_list',
      platform: 'google',
      channel: 'GA4 / gtag.js',
      timestamp: new Date().toISOString(),
      payload: { item_list_name: listName, count: itemsList.length },
      status: 'sent',
      eventId: generateMetaEventId('g-list'),
    });
  } catch {}
}

export function trackGoogleSelectItem(product: Product, listName: string = 'Category Listing', settings?: SiteSettings | null) {
  if (typeof window === 'undefined' || !product) return;
  const adv = settings?.advertiserSettings;
  if (!isGoogleTagReady(adv) || adv?.google?.events?.selectItem === false) return;
  try {
    if (window.gtag) {
      window.gtag('event', 'select_item', {
        item_list_name: listName,
        items: [
          {
            item_id: product.id,
            item_name: product.name,
            item_category: product.category,
            price: product.price || 0,
          },
        ],
      });
    }
    addEventLog({
      id: `ev-g-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      eventName: 'select_item',
      platform: 'google',
      channel: 'GA4 / gtag.js',
      timestamp: new Date().toISOString(),
      payload: { item_list_name: listName, content_name: product.name },
      status: 'sent',
      eventId: generateMetaEventId('g-sel'),
    });
  } catch {}
}

export function trackGoogleSearch(query: string, count: number = 0, settings?: SiteSettings | null) {
  trackPixelSearch(query, count, settings);
}

export function trackGoogleAddToCart(
  product: Product,
  quantity: number = 1,
  variant?: string,
  settings?: SiteSettings | null
) {
  trackPixelAddToCart(product, quantity, variant, settings);
}

export function trackGoogleRemoveFromCart(
  product: Product,
  quantity: number = 1,
  settings?: SiteSettings | null
) {
  if (typeof window === 'undefined' || !product) return;
  const adv = settings?.advertiserSettings;
  if (!isGoogleTagReady(adv) || adv?.google?.events?.removeFromCart === false) return;
  try {
    const val = (product.price || 0) * quantity;
    if (window.gtag) {
      window.gtag('event', 'remove_from_cart', {
        currency: 'BDT',
        value: val,
        items: [
          {
            item_id: product.id,
            item_name: product.name,
            item_category: product.category,
            price: product.price || 0,
            quantity,
          },
        ],
      });
    }
    addEventLog({
      id: `ev-g-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      eventName: 'remove_from_cart',
      platform: 'google',
      channel: 'GA4 / gtag.js',
      timestamp: new Date().toISOString(),
      payload: { content_name: product.name, value: val, currency: 'BDT' },
      status: 'sent',
      eventId: generateMetaEventId('g-rfc'),
    });
  } catch {}
}

export function trackGoogleBeginCheckout(
  items: Array<{ id: string; name: string; price: number; quantity: number }>,
  totalAmount: number,
  settings?: SiteSettings | null
) {
  trackPixelInitiateCheckout(items, totalAmount, settings);
}

export function trackGoogleAddPaymentInfo(
  paymentMethod: string,
  totalAmount: number,
  settings?: SiteSettings | null
) {
  if (typeof window === 'undefined') return;
  const adv = settings?.advertiserSettings;
  if (!isGoogleTagReady(adv) || adv?.google?.events?.addPaymentInfo === false) return;
  try {
    if (window.gtag) {
      window.gtag('event', 'add_payment_info', {
        currency: 'BDT',
        value: totalAmount,
        payment_type: paymentMethod,
      });
    }
    addEventLog({
      id: `ev-g-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      eventName: 'add_payment_info',
      platform: 'google',
      channel: 'GA4 / gtag.js',
      timestamp: new Date().toISOString(),
      payload: { payment_type: paymentMethod, value: totalAmount, currency: 'BDT' },
      status: 'sent',
      eventId: generateMetaEventId('g-pay'),
    });
  } catch {}
}

export function trackGooglePurchase(order: Order, settings?: SiteSettings | null) {
  trackPixelPurchase(order, settings);
}

export function trackGoogleSignUp(
  customer?: { id?: string; name?: string; phone?: string; email?: string },
  settings?: SiteSettings | null
) {
  trackPixelCompleteRegistration(customer, settings);
}

export function trackGoogleLead(
  channel: 'whatsapp' | 'messenger' | 'phone' | 'telegram' | 'lead_form',
  details?: string,
  settings?: SiteSettings | null
) {
  trackPixelContact(channel, details, settings);
}


