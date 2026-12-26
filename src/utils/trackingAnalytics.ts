/**
 * KenaX BD — Privacy-Safe Multi-Platform Tracking Analytics Engine
 *
 * Aggregates storefront events (same events dispatched to Meta / TikTok / Google)
 * locally (env-namespaced localStorage) and via non-blocking backend sync
 * (/api/analytics/events) for real funnel, trend, source, device, product,
 * and live-visitor reporting.
 *
 * STRICT PRIVACY: No customer phone, mobile, email, name, address, or IP is
 * ever stored, transmitted, or exposed.
 */

import {
  buildBackendApiUrl,
  getEnvStorageKey,
  resolveAppEnvForHost,
  type AppEnv,
} from '../lib/appEnv.ts';

export type AnalyticsPlatform = 'meta' | 'tiktok' | 'google';
export type AnalyticsScope = 'website' | 'product' | 'landing_page';
export type AnalyticsPeriod = 'today' | '7d' | '30d';
export type AnalyticsEventName =
  | 'PageView'
  | 'ViewContent'
  | 'AddToCart'
  | 'InitiateCheckout'
  | 'Purchase'
  | 'Search'
  | 'Contact';
export type AnalyticsDeviceType = 'mobile' | 'desktop' | 'tablet';
export type AnalyticsTrafficSource =
  | 'Facebook'
  | 'Instagram'
  | 'TikTok'
  | 'Google / YouTube'
  | 'Direct'
  | 'Other';

export interface AnalyticsLineItem {
  id: string;
  name?: string;
  quantity: number;
  price?: number;
}

export interface AggregatedTrackingEvent {
  eventId: string;
  platform: AnalyticsPlatform;
  eventName: AnalyticsEventName;
  timestamp: string;
  visitorId: string;
  device: AnalyticsDeviceType;
  source: AnalyticsTrafficSource;
  sourceRaw?: string;
  productId?: string;
  productName?: string;
  productIds?: string[];
  productNames?: string[];
  items?: AnalyticsLineItem[];
  landingPageSlug?: string;
  value?: number;
  quantity?: number;
  currency: 'BDT';
  env: AppEnv;
  isTest?: boolean;
}

export interface RecordAnalyticsEventInput {
  eventId?: string;
  platform: AnalyticsPlatform;
  eventName: AnalyticsEventName;
  timestamp?: string;
  visitorId?: string;
  device?: AnalyticsDeviceType;
  source?: AnalyticsTrafficSource;
  sourceRaw?: string;
  productId?: string;
  productName?: string;
  productIds?: string[];
  productNames?: string[];
  items?: AnalyticsLineItem[];
  landingPageSlug?: string | null;
  value?: number;
  quantity?: number;
  isTest?: boolean;
  skipRemoteSync?: boolean;
  // Intentionally ignored PII fields if accidentally passed by a caller
  [extraKey: string]: unknown;
}

export interface FunnelStepMetrics {
  eventName: 'PageView' | 'ViewContent' | 'AddToCart' | 'InitiateCheckout' | 'Purchase';
  labelBn: string;
  labelEn: string;
  count: number;
  previousCount: number;
  deltaPct: number | null;
  conversionFromPrevPct: number | null;
  conversionFromTopPct: number | null;
  dropOffCount: number;
  dropOffPct: number | null;
  valueBdt: number;
}

export interface TrendBucket {
  key: string;
  label: string;
  pageViews: number;
  viewContent: number;
  addToCart: number;
  initiateCheckout: number;
  purchases: number;
  revenue: number;
}

export interface BreakdownRow {
  key: string;
  label: string;
  count: number;
  sharePct: number;
  purchases: number;
  revenue: number;
}

export interface TopProductRow {
  productId: string;
  name: string;
  image?: string;
  count: number;
  quantity: number;
  valueBdt: number;
}

export interface AnalyticsSummaryOptions {
  platform: AnalyticsPlatform;
  scope: AnalyticsScope;
  productId?: string;
  landingPageSlug?: string;
  period: AnalyticsPeriod;
  nowMs?: number;
  /** When true, strictly keeps only events whose traffic source/UTM belongs to `platform`. */
  strictSourceFilter?: boolean;
  /** When true (and strictSourceFilter is false), excludes rival paid platforms (e.g. drops Google/TikTok from Facebook) while keeping Direct/own events so Overview never shows false zeros vs the event log. */
  excludeRivalPlatforms?: boolean;
  productsCatalog?: Array<{
    id: string;
    sku?: string;
    name?: string;
    banglaName?: string;
    image?: string;
    images?: string[];
  }>;
}

export interface AnalyticsSummary {
  platform: AnalyticsPlatform;
  scope: AnalyticsScope;
  period: AnalyticsPeriod;
  periodLabelBn: string;
  previousPeriodLabelBn: string;
  hasData: boolean;
  hasPreviousData: boolean;
  totalEvents: number;
  totalRevenue: number;
  previousRevenue: number;
  revenueDeltaPct: number | null;
  avgOrderValue: number;
  overallConversionRate: number | null;
  previousConversionRate: number | null;
  liveVisitors: number;
  funnel: FunnelStepMetrics[];
  trend: TrendBucket[];
  sources: BreakdownRow[];
  devices: BreakdownRow[];
  topViewed: TopProductRow[];
  topCarted: TopProductRow[];
  topOrdered: TopProductRow[];
  availableProductIds: string[];
  availableLandingPageSlugs: string[];
  lastUpdatedAt: string | null;
}

export const ANALYTICS_STORAGE_BASE_KEY = 'kenax_tracking_analytics_events';
export const ANALYTICS_UPDATED_EVENT = 'kenax:tracking-analytics-updated';
const VISITOR_SESSION_KEY = 'kenax_anon_visitor_id';
const ACTIVE_LP_SESSION_KEY = 'kenax_active_lp_slug_ctx';
const MAX_LOCAL_EVENTS = 1200;
const LIVE_VISITOR_WINDOW_MS = 5 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

export const FUNNEL_EVENT_ORDER: ReadonlyArray<{
  eventName: FunnelStepMetrics['eventName'];
  labelBn: string;
  labelEn: string;
}> = [
  { eventName: 'PageView', labelBn: 'পেজ ভিউ', labelEn: 'PageView' },
  { eventName: 'ViewContent', labelBn: 'প্রোডাক্ট ভিউ', labelEn: 'ViewContent' },
  { eventName: 'AddToCart', labelBn: 'কার্টে যোগ', labelEn: 'AddToCart' },
  { eventName: 'InitiateCheckout', labelBn: 'চেকআউট শুরু', labelEn: 'InitiateCheckout' },
  { eventName: 'Purchase', labelBn: 'অর্ডার সম্পন্ন', labelEn: 'Purchase' },
];

const VALID_PLATFORMS = new Set<AnalyticsPlatform>(['meta', 'tiktok', 'google']);
const VALID_EVENTS = new Set<AnalyticsEventName>([
  'PageView',
  'ViewContent',
  'AddToCart',
  'InitiateCheckout',
  'Purchase',
  'Search',
  'Contact',
]);
const VALID_DEVICES = new Set<AnalyticsDeviceType>(['mobile', 'desktop', 'tablet']);
const VALID_SOURCES = new Set<AnalyticsTrafficSource>([
  'Facebook',
  'Instagram',
  'TikTok',
  'Google / YouTube',
  'Direct',
  'Other',
]);

// Runtime memory fallback when localStorage is unavailable (e.g. Node tests / private mode)
let memoryEventsStore: AggregatedTrackingEvent[] = [];
let activeLandingPageSlugMemory: string | null = null;

function resolveCurrentAnalyticsEnv(): AppEnv {
  if (typeof window === 'undefined') return 'test';
  return resolveAppEnvForHost(window.location.hostname || '');
}

export function getEnvAnalyticsKey(env?: AppEnv): string {
  const resolved = env || resolveCurrentAnalyticsEnv();
  return getEnvStorageKey(ANALYTICS_STORAGE_BASE_KEY, resolved);
}

/**
 * Sets or clears the currently active landing page slug so subsequent
 * PageView / ViewContent / AddToCart / InitiateCheckout / Purchase events
 * are accurately tagged for the Single Landing Page analytics scope.
 */
export function setActiveLandingPageContext(slug: string | null | undefined): void {
  const normalized = normalizeSlug(slug);
  activeLandingPageSlugMemory = normalized || null;
  if (typeof window !== 'undefined') {
    try {
      if (normalized) {
        window.sessionStorage.setItem(ACTIVE_LP_SESSION_KEY, normalized);
      } else {
        window.sessionStorage.removeItem(ACTIVE_LP_SESSION_KEY);
      }
    } catch {}
  }
}

export function getActiveLandingPageContext(): string | null {
  if (activeLandingPageSlugMemory) return activeLandingPageSlugMemory;
  if (typeof window !== 'undefined') {
    try {
      const urlSlug = extractLandingPageSlugFromUrl(window.location.pathname || '');
      if (urlSlug) return urlSlug;
      const fromSession = window.sessionStorage.getItem(ACTIVE_LP_SESSION_KEY);
      if (fromSession) return normalizeSlug(fromSession) || null;
    } catch {}
  }
  return null;
}

export function extractLandingPageSlugFromUrl(pathnameOrUrl?: string): string | null {
  const raw = String(pathnameOrUrl || '').trim();
  if (!raw) return null;
  let pathname = raw;
  try {
    if (raw.includes('://')) {
      pathname = new URL(raw).pathname;
    }
  } catch {}
  const match = pathname.match(/^\/(?:lp|offer|landing)\/([^/?#]+)/i);
  if (match && match[1]) {
    try {
      return normalizeSlug(decodeURIComponent(match[1])) || null;
    } catch {
      return normalizeSlug(match[1]) || null;
    }
  }
  return null;
}

function normalizeSlug(val?: string | null): string {
  return String(val || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\-_]/g, '')
    .slice(0, 120);
}

function normalizeSafeString(val: unknown, maxLen: number = 140): string {
  if (typeof val !== 'string' && typeof val !== 'number') return '';
  return String(val).replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

function normalizeSafeNumber(val: unknown): number {
  const num = Number(val);
  if (!Number.isFinite(num) || num < 0) return 0;
  return Math.round(num * 100) / 100;
}

function safeEventDedupeKey(ev: Pick<AggregatedTrackingEvent, 'platform' | 'eventName' | 'eventId'>): string {
  return `${ev.platform}:${ev.eventName}:${ev.eventId}`;
}

/**
 * Generates or retrieves an ephemeral, non-PII session visitor ID
 * used strictly to count unique live visitors over the last 5 minutes.
 */
export function getOrCreateAnonymousVisitorId(): string {
  if (typeof window === 'undefined') return 'anon_server';
  try {
    const existing = window.sessionStorage.getItem(VISITOR_SESSION_KEY);
    if (existing && /^anon_[a-z0-9_]{6,48}$/i.test(existing)) {
      return existing;
    }
    const created = `anon_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
    window.sessionStorage.setItem(VISITOR_SESSION_KEY, created);
    return created;
  } catch {
    return `anon_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  }
}

/**
 * Classifies visitor device type from user agent string (no fingerprinting).
 */
export function detectAnalyticsDevice(userAgent?: string): AnalyticsDeviceType {
  const ua = String(
    userAgent !== undefined
      ? userAgent
      : typeof navigator !== 'undefined'
      ? navigator.userAgent
      : ''
  ).toLowerCase();
  if (!ua) return 'desktop';
  if (/ipad|tablet|playbook|silk|(android(?!.*mobi))/i.test(ua)) return 'tablet';
  if (/mobile|iphone|ipod|android|blackberry|iemobile|opera mini|windows phone/i.test(ua)) {
    return 'mobile';
  }
  return 'desktop';
}

/**
 * Classifies traffic source strictly from UTM params, ad click IDs, and referrer domain.
 */
export function classifyTrafficSource(hints?: {
  utmSource?: string;
  referrer?: string;
  fbclid?: string;
  ttclid?: string;
  gclid?: string;
  gbraid?: string;
  wbraid?: string;
}): { source: AnalyticsTrafficSource; sourceRaw: string } {
  let utmSource = String(hints?.utmSource || '').trim().toLowerCase();
  let referrer = String(hints?.referrer || '').trim().toLowerCase();
  let fbclid = String(hints?.fbclid || '').trim();
  let ttclid = String(hints?.ttclid || '').trim();
  let gclid = String(hints?.gclid || hints?.gbraid || hints?.wbraid || '').trim();

  if (typeof window !== 'undefined' && !hints) {
    try {
      const params = new URLSearchParams(window.location.search || '');
      utmSource = (params.get('utm_source') || '').trim().toLowerCase();
      fbclid = (params.get('fbclid') || '').trim();
      ttclid = (params.get('ttclid') || '').trim();
      gclid = (
        params.get('gclid') ||
        params.get('gbraid') ||
        params.get('wbraid') ||
        ''
      ).trim();

      if (!utmSource && typeof document !== 'undefined' && document.referrer) {
        referrer = document.referrer.toLowerCase();
      }

      // Fall back to stored last-touch attribution if no params on current URL
      if (!utmSource && !fbclid && !ttclid && !gclid) {
        const storedLastRaw = window.localStorage.getItem('kenax_attribution_last_touch');
        if (storedLastRaw) {
          const parsed = JSON.parse(storedLastRaw);
          if (parsed && typeof parsed === 'object') {
            utmSource = String(parsed.utm_source || '').trim().toLowerCase();
            fbclid = String(parsed.fbclid || '').trim();
            ttclid = String(parsed.ttclid || '').trim();
            gclid = String(parsed.gclid || parsed.gbraid || parsed.wbraid || '').trim();
            if (!referrer && parsed.referrer) {
              referrer = String(parsed.referrer).toLowerCase();
            }
          }
        }
      }
    } catch {}
  }

  // Strip own host referrer and AI Studio / hosting preview referrers
  // so preview iframes (e.g. aistudio.google.com) never pollute Google Ads traffic
  if (referrer) {
    try {
      const parsedHost = referrer.includes('://')
        ? new URL(referrer).hostname.toLowerCase()
        : referrer.replace(/^ref_/, '').split('/')[0].toLowerCase();
      const ownHost = typeof window !== 'undefined' ? (window.location.hostname || '').toLowerCase() : '';
      if (
        (ownHost && parsedHost === ownHost) ||
        isInternalPreviewReferrer(parsedHost)
      ) {
        referrer = '';
      } else {
        referrer = parsedHost;
      }
    } catch {}
  }

  const combined = `${utmSource} ${referrer}`.trim();

  if (
    /instagram|ig\b|l\.instagram/.test(combined) ||
    utmSource === 'ig'
  ) {
    return { source: 'Instagram', sourceRaw: utmSource || referrer || 'instagram' };
  }
  if (
    fbclid ||
    /facebook|fb\b|meta|m\.facebook|lm\.facebook|l\.facebook/.test(combined)
  ) {
    return { source: 'Facebook', sourceRaw: utmSource || (fbclid ? 'fbclid' : referrer || 'facebook') };
  }
  if (ttclid || /tiktok|bytedance|tt\b/.test(combined)) {
    return { source: 'TikTok', sourceRaw: utmSource || (ttclid ? 'ttclid' : referrer || 'tiktok') };
  }
  if (
    gclid ||
    /google|youtube|youtu\.be|gads|adwords|yt\b/.test(combined)
  ) {
    return {
      source: 'Google / YouTube',
      sourceRaw: utmSource || (gclid ? 'gclid' : referrer || 'google'),
    };
  }
  if (!utmSource || utmSource === 'direct' || (!referrer && utmSource === '')) {
    if (!referrer) {
      return { source: 'Direct', sourceRaw: 'direct' };
    }
  }
  if (referrer) {
    return { source: 'Other', sourceRaw: referrer.replace(/^ref_/, '').slice(0, 60) };
  }
  if (utmSource && utmSource !== 'direct') {
    return { source: 'Other', sourceRaw: utmSource.slice(0, 60) };
  }
  return { source: 'Direct', sourceRaw: 'direct' };
}

/**
 * Detects AI Studio / hosting / localhost preview referrers that must NEVER
 * be attributed to Google Ads or any paid ad platform.
 */
export function isInternalPreviewReferrer(raw?: string | null): boolean {
  const clean = String(raw || '').trim().toLowerCase().replace(/^ref_/, '');
  if (!clean) return false;
  return /(^|\.)(aistudio\.google\.com|cloud\.google\.com|console\.cloud\.google\.com|run\.app|web\.app|firebaseapp\.com|localhost)$|^127\.0\.0\.1/.test(
    clean
  );
}

/**
 * Resolves an event's effective traffic source, rewriting legacy stored
 * preview-iframe referrers (e.g. `ref_aistudio.google.com`) back to `Direct`.
 */
export function getEffectiveEventSource(ev: Pick<AggregatedTrackingEvent, 'source' | 'sourceRaw'>): AnalyticsTrafficSource {
  if (isInternalPreviewReferrer(ev.sourceRaw)) {
    return 'Direct';
  }
  return ev.source || 'Direct';
}

/**
 * Strict platform-source attribution check for per-platform Ads Overview tabs:
 * - `meta`: ONLY Facebook / Instagram traffic (utm/source/fbclid)
 * - `tiktok`: ONLY TikTok traffic (utm/source/ttclid)
 * - `google`: ONLY Google / YouTube traffic (utm/source/gclid, excluding preview referrers)
 */
export function isEventFromPlatformSource(
  ev: Pick<AggregatedTrackingEvent, 'source' | 'sourceRaw'>,
  platform: AnalyticsPlatform
): boolean {
  const effSource = getEffectiveEventSource(ev);
  const raw = String(ev.sourceRaw || '').trim().toLowerCase();
  if (isInternalPreviewReferrer(raw)) return false;

  if (platform === 'meta') {
    return (
      effSource === 'Facebook' ||
      effSource === 'Instagram' ||
      /\b(facebook|fb|meta|instagram|ig|fbclid)\b/.test(raw)
    );
  }
  if (platform === 'tiktok') {
    return effSource === 'TikTok' || /\b(tiktok|bytedance|ttclid)\b/.test(raw);
  }
  if (platform === 'google') {
    return (
      effSource === 'Google / YouTube' ||
      /\b(google|youtube|youtu\.be|gads|adwords|gclid|gbraid|wbraid)\b/.test(raw)
    );
  }
  return false;
}

/**
 * Checks whether an event's effective traffic source belongs to a RIVAL paid platform.
 * Rewrites legacy preview-host referrers (`ref_aistudio.google.com`) to Direct first so
 * internal preview traffic is never falsely classified as Google Ads.
 */
export function isRivalPlatformSource(
  ev: Pick<AggregatedTrackingEvent, 'source' | 'sourceRaw'>,
  platform: AnalyticsPlatform
): boolean {
  const effSource = getEffectiveEventSource(ev);
  if (platform === 'meta') {
    return effSource === 'Google / YouTube' || effSource === 'TikTok';
  }
  if (platform === 'tiktok') {
    return effSource === 'Facebook' || effSource === 'Instagram' || effSource === 'Google / YouTube';
  }
  if (platform === 'google') {
    return effSource === 'Facebook' || effSource === 'Instagram' || effSource === 'TikTok';
  }
  return false;
}

/**
 * Strictly constructs a sanitized, PII-free AggregatedTrackingEvent using an explicit allow-list.
 */
export function sanitizeTrackingEvent(
  input: RecordAnalyticsEventInput | Partial<AggregatedTrackingEvent>,
  defaultEnv?: AppEnv
): AggregatedTrackingEvent | null {
  if (!input || typeof input !== 'object') return null;

  const platform = String(input.platform || '').trim().toLowerCase() as AnalyticsPlatform;
  if (!VALID_PLATFORMS.has(platform)) return null;

  const eventName = String(input.eventName || '').trim() as AnalyticsEventName;
  if (!VALID_EVENTS.has(eventName)) return null;

  const rawTs = typeof input.timestamp === 'string' ? Date.parse(input.timestamp) : NaN;
  const timestamp = Number.isFinite(rawTs) ? new Date(rawTs).toISOString() : new Date().toISOString();

  const eventId =
    normalizeSafeString(input.eventId, 120) ||
    `${platform}_${eventName}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;

  const visitorIdRaw = normalizeSafeString(input.visitorId, 64);
  const visitorId =
    visitorIdRaw && /^[a-zA-Z0-9_\-]{3,64}$/.test(visitorIdRaw)
      ? visitorIdRaw
      : 'anon_unknown';

  const deviceCandidate = String(input.device || '').trim().toLowerCase() as AnalyticsDeviceType;
  const device: AnalyticsDeviceType = VALID_DEVICES.has(deviceCandidate) ? deviceCandidate : 'desktop';

  const sourceCandidate = String(input.source || '').trim() as AnalyticsTrafficSource;
  const source: AnalyticsTrafficSource = VALID_SOURCES.has(sourceCandidate)
    ? sourceCandidate
    : 'Direct';

  const sourceRaw = normalizeSafeString(input.sourceRaw, 60) || source.toLowerCase();

  // Strictly sanitize product items (never accept phone/email/address/customer keys)
  const rawItems = Array.isArray(input.items) ? input.items : [];
  const items: AnalyticsLineItem[] = rawItems
    .slice(0, 30)
    .map((item) => {
      const id = normalizeSafeString(item?.id, 100);
      if (!id) return null;
      const cleaned: AnalyticsLineItem = {
        id,
        quantity: Math.max(1, Math.min(999, Math.floor(normalizeSafeNumber(item?.quantity) || 1))),
      };
      const name = normalizeSafeString(item?.name, 140);
      if (name) cleaned.name = name;
      const price = normalizeSafeNumber(item?.price);
      if (price > 0) cleaned.price = price;
      return cleaned;
    })
    .filter((x): x is AnalyticsLineItem => x !== null);

  const productIdsSet = new Set<string>();
  const singleProductId = normalizeSafeString(input.productId, 100);
  if (singleProductId) productIdsSet.add(singleProductId);
  if (Array.isArray(input.productIds)) {
    for (const pid of input.productIds.slice(0, 30)) {
      const cleaned = normalizeSafeString(pid, 100);
      if (cleaned) productIdsSet.add(cleaned);
    }
  }
  for (const it of items) productIdsSet.add(it.id);

  const productNamesList: string[] = [];
  const singleProductName = normalizeSafeString(input.productName, 140);
  if (singleProductName) productNamesList.push(singleProductName);
  if (Array.isArray(input.productNames)) {
    for (const pn of input.productNames.slice(0, 30)) {
      const cleaned = normalizeSafeString(pn, 140);
      if (cleaned && !productNamesList.includes(cleaned)) productNamesList.push(cleaned);
    }
  }
  for (const it of items) {
    if (it.name && !productNamesList.includes(it.name)) productNamesList.push(it.name);
  }

  const landingPageSlug = normalizeSlug(
    typeof input.landingPageSlug === 'string' ? input.landingPageSlug : ''
  );

  const value = normalizeSafeNumber(input.value);
  const quantity = Math.max(0, Math.min(9999, Math.floor(normalizeSafeNumber(input.quantity))));
  const env: AppEnv = input.env === 'production' ? 'production' : defaultEnv || 'test';

  const result: AggregatedTrackingEvent = {
    eventId,
    platform,
    eventName,
    timestamp,
    visitorId,
    device,
    source,
    sourceRaw,
    currency: 'BDT',
    env,
  };

  if (singleProductId || productIdsSet.size === 1) {
    result.productId = singleProductId || Array.from(productIdsSet)[0];
  }
  if (singleProductName || productNamesList.length === 1) {
    result.productName = singleProductName || productNamesList[0];
  }
  if (productIdsSet.size > 0) {
    result.productIds = Array.from(productIdsSet);
  }
  if (productNamesList.length > 0) {
    result.productNames = productNamesList;
  }
  if (items.length > 0) {
    result.items = items;
  }
  if (landingPageSlug) {
    result.landingPageSlug = landingPageSlug;
  }
  if (value > 0) {
    result.value = value;
  }
  if (quantity > 0) {
    result.quantity = quantity;
  }
  if (typeof input.isTest === 'boolean') {
    result.isTest = input.isTest;
  }

  return result;
}

export function getStoredAnalyticsEvents(env?: AppEnv): AggregatedTrackingEvent[] {
  if (typeof window === 'undefined') return [...memoryEventsStore];
  try {
    const key = getEnvAnalyticsKey(env);
    const raw = window.localStorage.getItem(key);
    if (!raw) return [...memoryEventsStore];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [...memoryEventsStore];
    const resolvedEnv = env || resolveCurrentAnalyticsEnv();
    return parsed
      .map((item) => sanitizeTrackingEvent(item, resolvedEnv))
      .filter((x): x is AggregatedTrackingEvent => x !== null);
  } catch {
    return [...memoryEventsStore];
  }
}

function saveLocalAnalyticsEvents(events: AggregatedTrackingEvent[], env?: AppEnv): void {
  const capped = events.slice(0, MAX_LOCAL_EVENTS);
  memoryEventsStore = capped;
  if (typeof window === 'undefined') return;
  const key = getEnvAnalyticsKey(env);
  try {
    window.localStorage.setItem(key, JSON.stringify(capped));
  } catch {
    // Handle QuotaExceededError cleanly by trimming oldest events
    try {
      const trimmed = capped.slice(0, 400);
      memoryEventsStore = trimmed;
      window.localStorage.setItem(key, JSON.stringify(trimmed));
    } catch {
      try {
        const minimal = capped.slice(0, 120);
        memoryEventsStore = minimal;
        window.localStorage.setItem(key, JSON.stringify(minimal));
      } catch {}
    }
  }
}

export function mergeAnalyticsEvents(
  localEvents: AggregatedTrackingEvent[],
  remoteEvents: AggregatedTrackingEvent[]
): AggregatedTrackingEvent[] {
  const byKey = new Map<string, AggregatedTrackingEvent>();
  for (const ev of remoteEvents) {
    byKey.set(safeEventDedupeKey(ev), ev);
  }
  for (const ev of localEvents) {
    const key = safeEventDedupeKey(ev);
    if (!byKey.has(key)) {
      byKey.set(key, ev);
    }
  }
  return Array.from(byKey.values()).sort(
    (a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp)
  );
}

/**
 * Records a privacy-safe aggregated analytics event locally and optionally syncs
 * it non-blockingly to /api/analytics/events so guest sessions aggregate for admin.
 */
export function recordAnalyticsEvent(
  input: RecordAnalyticsEventInput
): AggregatedTrackingEvent | null {
  const env = resolveCurrentAnalyticsEnv();
  const isTest = typeof input.isTest === 'boolean' ? input.isTest : env !== 'production';
  const detectedSource = input.source
    ? { source: input.source, sourceRaw: input.sourceRaw || input.source.toLowerCase() }
    : classifyTrafficSource();
  const landingPageSlug =
    input.landingPageSlug !== undefined
      ? input.landingPageSlug || undefined
      : getActiveLandingPageContext() || undefined;

  const event = sanitizeTrackingEvent(
    {
      ...input,
      visitorId: input.visitorId || getOrCreateAnonymousVisitorId(),
      device: input.device || detectAnalyticsDevice(),
      source: detectedSource.source,
      sourceRaw: detectedSource.sourceRaw,
      landingPageSlug,
      env,
      isTest,
    },
    env
  );

  if (!event) return null;

  // Deduplicate exact platform + eventName + eventId
  const current = getStoredAnalyticsEvents(env);
  const key = safeEventDedupeKey(event);
  if (!current.some((item) => safeEventDedupeKey(item) === key)) {
    const next = [event, ...current];
    saveLocalAnalyticsEvents(next, env);
  }

  // Notify in-tab subscribers (e.g. AdminTrackingAnalytics)
  if (typeof window !== 'undefined') {
    try {
      window.dispatchEvent(new CustomEvent(ANALYTICS_UPDATED_EVENT, { detail: event }));
    } catch {}
  }

  // Fire-and-forget server sync for multi-visitor aggregation
  if (!input.skipRemoteSync && typeof window !== 'undefined' && typeof fetch === 'function') {
    try {
      const analyticsUrl = buildBackendApiUrl('/api/analytics/events');
      const body = JSON.stringify(event);
      if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
        const blob = new Blob([body], { type: 'application/json' });
        const queued = navigator.sendBeacon(analyticsUrl, blob);
        if (!queued) {
          fetch(analyticsUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body,
            keepalive: true,
          }).catch(() => {});
        }
      } else {
        fetch(analyticsUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body,
          keepalive: true,
        }).catch(() => {});
      }
    } catch {}
  }

  return event;
}

/**
 * Fetches server-aggregated PII-free events for the current environment.
 */
export async function fetchServerAnalyticsEvents(): Promise<AggregatedTrackingEvent[]> {
  if (typeof window === 'undefined' || typeof fetch !== 'function') return [];
  try {
    const res = await fetch(buildBackendApiUrl('/api/analytics/events'), {
      method: 'GET',
      cache: 'no-store',
    });
    if (!res.ok) return [];
    const ct = String(res.headers.get('content-type') || '').toLowerCase();
    if (!ct.includes('application/json')) return [];
    const data = await res.json();
    const list = Array.isArray(data?.events) ? data.events : [];
    const env = resolveCurrentAnalyticsEnv();
    return list
      .map((item: unknown) => sanitizeTrackingEvent(item as Partial<AggregatedTrackingEvent>, env))
      .filter((x: AggregatedTrackingEvent | null): x is AggregatedTrackingEvent => x !== null);
  } catch {
    return [];
  }
}

export interface MetaLogBridgeBrowserItem {
  id?: string;
  eventId?: string;
  eventName?: string;
  platform?: string;
  channel?: string;
  timestamp?: string;
  status?: string;
  payload?: Record<string, any>;
}

export interface MetaLogBridgeServerItem {
  id?: string;
  eventId?: string;
  eventName?: string;
  orderId?: string;
  status?: string;
  sentAt?: string;
  timestamp?: string;
  testEventCode?: string;
  payloadSummary?: Record<string, any>;
}

/**
 * Converts real Meta Pixel / CAPI event logs (excluding synthetic manual "Test: ..." events)
 * into PII-free AggregatedTrackingEvent items so the Ads Overview always reflects real logs.
 */
export function buildAnalyticsEventsFromMetaLogs(
  browserLogs: MetaLogBridgeBrowserItem[] = [],
  serverLogs: MetaLogBridgeServerItem[] = [],
  envOverride?: AppEnv
): AggregatedTrackingEvent[] {
  const env = envOverride || resolveCurrentAnalyticsEnv();
  const out: AggregatedTrackingEvent[] = [];

  const toCanonicalEvent = (rawName?: string): AnalyticsEventName | null => {
    const clean = String(rawName || '').trim();
    if (!clean || clean.startsWith('Test:')) return null;
    if (VALID_EVENTS.has(clean as AnalyticsEventName)) {
      return clean as AnalyticsEventName;
    }
    return null;
  };

  for (const b of browserLogs) {
    if (b.platform && b.platform !== 'meta' && b.platform !== 'all') continue;
    if (b.status === 'disabled' || b.status === 'simulated') continue;
    const eventName = toCanonicalEvent(b.eventName);
    if (!eventName) continue;
    const payload = b.payload || {};
    const contentIds = Array.isArray(payload.content_ids)
      ? payload.content_ids.map((id: unknown) => String(id || '').trim()).filter(Boolean)
      : [];
    const contents = Array.isArray(payload.contents)
      ? payload.contents
          .map((c: any) => ({
            id: String(c?.id || '').trim(),
            name: payload.content_name ? String(payload.content_name) : undefined,
            quantity: Math.max(1, Number(c?.quantity) || 1),
            price: Number(c?.item_price) || 0,
          }))
          .filter((c) => Boolean(c.id))
      : [];
    const sourceInfo = payload.utm_source
      ? classifyTrafficSource({ utmSource: String(payload.utm_source) })
      : { source: 'Direct' as AnalyticsTrafficSource, sourceRaw: 'direct' };

    const sanitized = sanitizeTrackingEvent(
      {
        eventId: b.eventId || b.id,
        platform: 'meta',
        eventName,
        timestamp: b.timestamp,
        visitorId: 'anon_pixel_log',
        device: 'desktop',
        source: sourceInfo.source,
        sourceRaw: sourceInfo.sourceRaw,
        productId: contentIds[0],
        productIds: contentIds,
        productName: payload.content_name ? String(payload.content_name) : undefined,
        items: contents,
        value: Number(payload.value) || 0,
        quantity: Number(payload.num_items) || contents.reduce((sum, c) => sum + c.quantity, 0) || undefined,
        env,
        isTest: payload.env === 'test' || Boolean(payload.test_event_code),
      },
      env
    );
    if (sanitized) out.push(sanitized);
  }

  for (const s of serverLogs) {
    if (s.status === 'skipped' || s.status === 'simulated') continue;
    const summary = s.payloadSummary || {};
    const eventName = toCanonicalEvent(s.eventName || summary.eventName);
    if (!eventName) continue;
    if (s.testEventCode && String(s.eventId || '').startsWith('test-')) continue;
    const contentIds = Array.isArray(summary.contentIds)
      ? summary.contentIds.map((id: unknown) => String(id || '').trim()).filter(Boolean)
      : Array.isArray(summary.content_ids)
        ? summary.content_ids.map((id: unknown) => String(id || '').trim()).filter(Boolean)
        : [];
    const sanitized = sanitizeTrackingEvent(
      {
        eventId: s.eventId || s.orderId || s.id,
        platform: 'meta',
        eventName,
        timestamp: s.sentAt || s.timestamp,
        visitorId: 'anon_capi_log',
        device: 'desktop',
        source: 'Direct',
        sourceRaw: 'capi_server',
        productId: contentIds[0],
        productIds: contentIds,
        value: Number(summary.value) || 0,
        quantity: Number(summary.numItems) || undefined,
        env,
        isTest: summary.env === 'test' || Boolean(s.testEventCode),
      },
      env
    );
    if (sanitized) out.push(sanitized);
  }

  return out;
}

/**
 * Subscribes to live analytics updates across the current tab and other tabs.
 */
export function subscribeToTrackingAnalytics(callback: () => void): () => void {
  if (typeof window === 'undefined') return () => {};

  const handleLocal = () => callback();
  const handleStorage = (e: StorageEvent) => {
    if (!e.key || e.key === getEnvAnalyticsKey()) {
      callback();
    }
  };

  window.addEventListener(ANALYTICS_UPDATED_EVENT, handleLocal);
  window.addEventListener('storage', handleStorage);
  return () => {
    window.removeEventListener(ANALYTICS_UPDATED_EVENT, handleLocal);
    window.removeEventListener('storage', handleStorage);
  };
}

/**
 * Helper to clear stored analytics events (primarily for automated tests).
 */
export function resetTrackingAnalyticsForTests(): void {
  memoryEventsStore = [];
  activeLandingPageSlugMemory = null;
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.removeItem(getEnvAnalyticsKey('test'));
      window.localStorage.removeItem(getEnvAnalyticsKey('production'));
      window.sessionStorage.removeItem(ACTIVE_LP_SESSION_KEY);
    } catch {}
  }
}

function eventMatchesProduct(
  ev: AggregatedTrackingEvent,
  productId: string,
  extraMatchedIds?: Set<string>
): boolean {
  if (!productId && (!extraMatchedIds || extraMatchedIds.size === 0)) return false;
  const matchesId = (candidate?: string): boolean => {
    if (!candidate) return false;
    if (productId && candidate === productId) return true;
    return Boolean(extraMatchedIds && extraMatchedIds.has(candidate));
  };
  if (matchesId(ev.productId)) return true;
  if (ev.productIds?.some((id) => matchesId(id))) return true;
  if (ev.items?.some((it) => matchesId(it.id))) return true;
  return false;
}

function getPeriodBounds(period: AnalyticsPeriod, nowMs: number): {
  currentStart: number;
  currentEnd: number;
  prevStart: number;
  prevEnd: number;
  periodLabelBn: string;
  previousPeriodLabelBn: string;
} {
  const nowDate = new Date(nowMs);
  if (period === 'today') {
    const startOfToday = new Date(
      nowDate.getFullYear(),
      nowDate.getMonth(),
      nowDate.getDate(),
      0,
      0,
      0,
      0
    ).getTime();
    return {
      currentStart: startOfToday,
      currentEnd: nowMs,
      prevStart: startOfToday - DAY_MS,
      prevEnd: startOfToday - 1,
      periodLabelBn: 'আজ',
      previousPeriodLabelBn: 'গতকালের তুলনায়',
    };
  }
  const days = period === '7d' ? 7 : 30;
  const startOfToday = new Date(
    nowDate.getFullYear(),
    nowDate.getMonth(),
    nowDate.getDate(),
    0,
    0,
    0,
    0
  ).getTime();
  const currentStart = startOfToday - (days - 1) * DAY_MS;
  return {
    currentStart,
    currentEnd: nowMs,
    prevStart: currentStart - days * DAY_MS,
    prevEnd: currentStart - 1,
    periodLabelBn: period === '7d' ? 'গত ৭ দিন' : 'গত ৩০ দিন',
    previousPeriodLabelBn: period === '7d' ? 'আগের ৭ দিনের তুলনায়' : 'আগের ৩০ দিনের তুলনায়',
  };
}

function computeDeltaPct(current: number, previous: number): number | null {
  if (previous <= 0) return null;
  return Math.round(((current - previous) / previous) * 1000) / 10;
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

function formatDateKey(tsMs: number): string {
  const d = new Date(tsMs);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function formatShortDayLabel(tsMs: number): string {
  const d = new Date(tsMs);
  return `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}`;
}

/**
 * Pure analytics aggregation & funnel engine.
 * Never fabricates data: returns honest zero counts, null deltas when previous
 * data does not exist, and clear hasData / hasPreviousData flags.
 */
export function computeTrackingAnalyticsSummary(
  events: AggregatedTrackingEvent[],
  options: AnalyticsSummaryOptions
): AnalyticsSummary {
  const {
    platform,
    scope,
    productId = '',
    landingPageSlug = '',
    period,
    nowMs = Date.now(),
    strictSourceFilter = false,
    excludeRivalPlatforms = false,
    productsCatalog = [],
  } = options;

  const bounds = getPeriodBounds(period, nowMs);
  const catalogById = new Map<string, NonNullable<AnalyticsSummaryOptions['productsCatalog']>[number]>();
  for (const p of productsCatalog) {
    if (p.id) catalogById.set(p.id, p);
    const skuKey = String(p.sku || '').trim();
    if (skuKey) catalogById.set(skuKey, p);
  }

  const targetProductRecord = productId ? catalogById.get(productId) : undefined;
  const targetProductMatchedIds = new Set<string>();
  if (productId) targetProductMatchedIds.add(productId);
  if (targetProductRecord?.id) targetProductMatchedIds.add(targetProductRecord.id);
  if (targetProductRecord?.sku) targetProductMatchedIds.add(String(targetProductRecord.sku).trim());

  // All events for selected platform (strictly platform-only OR excluding rival paid platforms)
  const platformEvents = events.filter((ev) => {
    if (ev.platform !== platform) return false;
    if (strictSourceFilter && !isEventFromPlatformSource(ev, platform)) return false;
    if (!strictSourceFilter && excludeRivalPlatforms && isRivalPlatformSource(ev, platform)) {
      return false;
    }
    return true;
  });
  const availableProductsSet = new Set<string>();
  const availableLandingPagesSet = new Set<string>();

  for (const ev of platformEvents) {
    if (ev.productId) availableProductsSet.add(ev.productId);
    if (ev.productIds) {
      for (const pid of ev.productIds) availableProductsSet.add(pid);
    }
    if (ev.items) {
      for (const it of ev.items) availableProductsSet.add(it.id);
    }
    if (ev.landingPageSlug) availableLandingPagesSet.add(ev.landingPageSlug);
  }

  // Scope filter
  const normalizedTargetSlug = normalizeSlug(landingPageSlug);
  const scopedEvents = platformEvents.filter((ev) => {
    if (scope === 'website') return true;
    if (scope === 'product') {
      return productId ? eventMatchesProduct(ev, productId, targetProductMatchedIds) : false;
    }
    if (scope === 'landing_page') {
      return normalizedTargetSlug ? ev.landingPageSlug === normalizedTargetSlug : false;
    }
    return true;
  });

  // Partition into current period vs previous period
  const currentEvents: AggregatedTrackingEvent[] = [];
  const previousEvents: AggregatedTrackingEvent[] = [];
  const liveVisitorIds = new Set<string>();
  let latestTsMs = 0;

  for (const ev of scopedEvents) {
    const tsMs = Date.parse(ev.timestamp);
    if (!Number.isFinite(tsMs)) continue;
    if (tsMs > latestTsMs) latestTsMs = tsMs;
    if (tsMs >= nowMs - LIVE_VISITOR_WINDOW_MS && tsMs <= nowMs + 60_000) {
      if (ev.visitorId) liveVisitorIds.add(ev.visitorId);
    }
    if (tsMs >= bounds.currentStart && tsMs <= bounds.currentEnd) {
      currentEvents.push(ev);
    } else if (tsMs >= bounds.prevStart && tsMs <= bounds.prevEnd) {
      previousEvents.push(ev);
    }
  }

  // Funnel counts & values
  const countByStep = (list: AggregatedTrackingEvent[]) => {
    const counts: Record<FunnelStepMetrics['eventName'], number> = {
      PageView: 0,
      ViewContent: 0,
      AddToCart: 0,
      InitiateCheckout: 0,
      Purchase: 0,
    };
    const values: Record<FunnelStepMetrics['eventName'], number> = {
      PageView: 0,
      ViewContent: 0,
      AddToCart: 0,
      InitiateCheckout: 0,
      Purchase: 0,
    };
    for (const ev of list) {
      if (ev.eventName in counts) {
        const name = ev.eventName as FunnelStepMetrics['eventName'];
        counts[name] += 1;
        values[name] += Number(ev.value) || 0;
      }
    }
    return { counts, values };
  };

  const currFunnel = countByStep(currentEvents);
  const prevFunnel = countByStep(previousEvents);

  // Pick honest top funnel baseline (PageView if present, else first non-zero step)
  const topBaseline =
    currFunnel.counts.PageView > 0
      ? currFunnel.counts.PageView
      : FUNNEL_EVENT_ORDER.map((s) => currFunnel.counts[s.eventName]).find((c) => c > 0) || 0;

  const funnel: FunnelStepMetrics[] = FUNNEL_EVENT_ORDER.map((step, idx) => {
    const count = currFunnel.counts[step.eventName];
    const previousCount = prevFunnel.counts[step.eventName];
    const prevStepCount =
      idx > 0 ? currFunnel.counts[FUNNEL_EVENT_ORDER[idx - 1].eventName] : count;

    let conversionFromPrevPct: number | null = null;
    let dropOffCount = 0;
    let dropOffPct: number | null = null;

    if (idx === 0) {
      conversionFromPrevPct = count > 0 ? 100 : null;
    } else if (prevStepCount > 0) {
      conversionFromPrevPct = Math.round((count / prevStepCount) * 1000) / 10;
      dropOffCount = Math.max(0, prevStepCount - count);
      dropOffPct = Math.round((dropOffCount / prevStepCount) * 1000) / 10;
    }

    return {
      eventName: step.eventName,
      labelBn: step.labelBn,
      labelEn: step.labelEn,
      count,
      previousCount,
      deltaPct: computeDeltaPct(count, previousCount),
      conversionFromPrevPct,
      conversionFromTopPct:
        topBaseline > 0 ? Math.round((count / topBaseline) * 1000) / 10 : null,
      dropOffCount,
      dropOffPct,
      valueBdt: Math.round(currFunnel.values[step.eventName] * 100) / 100,
    };
  });

  const totalRevenue = currFunnel.values.Purchase;
  const previousRevenue = prevFunnel.values.Purchase;
  const purchasesCount = currFunnel.counts.Purchase;
  const prevPurchasesCount = prevFunnel.counts.Purchase;

  const avgOrderValue =
    purchasesCount > 0 ? Math.round((totalRevenue / purchasesCount) * 100) / 100 : 0;

  const overallConversionRate =
    topBaseline > 0 ? Math.round((purchasesCount / topBaseline) * 1000) / 10 : null;
  const prevBaseline =
    prevFunnel.counts.PageView > 0
      ? prevFunnel.counts.PageView
      : FUNNEL_EVENT_ORDER.map((s) => prevFunnel.counts[s.eventName]).find((c) => c > 0) || 0;
  const previousConversionRate =
    prevBaseline > 0 ? Math.round((prevPurchasesCount / prevBaseline) * 1000) / 10 : null;

  // Time trend buckets
  const trend: TrendBucket[] = [];
  const bucketMap = new Map<string, TrendBucket>();

  if (period === 'today') {
    for (let h = 0; h < 24; h++) {
      const key = pad2(h);
      const bucket: TrendBucket = {
        key,
        label: `${key}:00`,
        pageViews: 0,
        viewContent: 0,
        addToCart: 0,
        initiateCheckout: 0,
        purchases: 0,
        revenue: 0,
      };
      trend.push(bucket);
      bucketMap.set(key, bucket);
    }
    for (const ev of currentEvents) {
      const h = new Date(ev.timestamp).getHours();
      const bucket = bucketMap.get(pad2(h));
      if (!bucket) continue;
      if (ev.eventName === 'PageView') bucket.pageViews += 1;
      else if (ev.eventName === 'ViewContent') bucket.viewContent += 1;
      else if (ev.eventName === 'AddToCart') bucket.addToCart += 1;
      else if (ev.eventName === 'InitiateCheckout') bucket.initiateCheckout += 1;
      else if (ev.eventName === 'Purchase') {
        bucket.purchases += 1;
        bucket.revenue += Number(ev.value) || 0;
      }
    }
  } else {
    const days = period === '7d' ? 7 : 30;
    for (let i = 0; i < days; i++) {
      const dayTs = bounds.currentStart + i * DAY_MS;
      const key = formatDateKey(dayTs);
      const bucket: TrendBucket = {
        key,
        label: formatShortDayLabel(dayTs),
        pageViews: 0,
        viewContent: 0,
        addToCart: 0,
        initiateCheckout: 0,
        purchases: 0,
        revenue: 0,
      };
      trend.push(bucket);
      bucketMap.set(key, bucket);
    }
    for (const ev of currentEvents) {
      const key = formatDateKey(Date.parse(ev.timestamp));
      const bucket = bucketMap.get(key);
      if (!bucket) continue;
      if (ev.eventName === 'PageView') bucket.pageViews += 1;
      else if (ev.eventName === 'ViewContent') bucket.viewContent += 1;
      else if (ev.eventName === 'AddToCart') bucket.addToCart += 1;
      else if (ev.eventName === 'InitiateCheckout') bucket.initiateCheckout += 1;
      else if (ev.eventName === 'Purchase') {
        bucket.purchases += 1;
        bucket.revenue += Number(ev.value) || 0;
      }
    }
  }

  // Traffic sources breakdown
  const sourceMap = new Map<string, { label: string; count: number; purchases: number; revenue: number }>();
  const deviceMap = new Map<AnalyticsDeviceType, { label: string; count: number; purchases: number; revenue: number }>([
    ['mobile', { label: 'মোবাইল', count: 0, purchases: 0, revenue: 0 }],
    ['desktop', { label: 'ডেস্কটপ', count: 0, purchases: 0, revenue: 0 }],
    ['tablet', { label: 'ট্যাবলেট', count: 0, purchases: 0, revenue: 0 }],
  ]);

  const viewedMap = new Map<string, TopProductRow>();
  const cartedMap = new Map<string, TopProductRow>();
  const orderedMap = new Map<string, TopProductRow>();

  const bumpProduct = (
    target: Map<string, TopProductRow>,
    pid: string,
    fallbackName: string | undefined,
    qty: number,
    val: number
  ) => {
    if (!pid) return;
    if (scope === 'product' && productId && !targetProductMatchedIds.has(pid)) return;
    const catalogItem = catalogById.get(pid);
    const canonicalPid = catalogItem?.id || pid;
    const existing = target.get(canonicalPid);
    const resolvedName =
      catalogItem?.banglaName || catalogItem?.name || fallbackName || pid;
    const resolvedImage =
      catalogItem?.image || catalogItem?.images?.[0] || undefined;

    if (existing) {
      existing.count += 1;
      existing.quantity += Math.max(1, qty);
      existing.valueBdt += val;
      if (!existing.image && resolvedImage) existing.image = resolvedImage;
    } else {
      target.set(canonicalPid, {
        productId: canonicalPid,
        name: resolvedName,
        image: resolvedImage,
        count: 1,
        quantity: Math.max(1, qty),
        valueBdt: val,
      });
    }
  };

  for (const ev of currentEvents) {
    // Source (rewrite legacy preview-host referrers cleanly to Direct)
    const sKey = getEffectiveEventSource(ev);
    const existingSrc = sourceMap.get(sKey) || {
      label: sKey,
      count: 0,
      purchases: 0,
      revenue: 0,
    };
    existingSrc.count += 1;
    if (ev.eventName === 'Purchase') {
      existingSrc.purchases += 1;
      existingSrc.revenue += Number(ev.value) || 0;
    }
    sourceMap.set(sKey, existingSrc);

    // Device
    const dEntry = deviceMap.get(ev.device || 'desktop');
    if (dEntry) {
      dEntry.count += 1;
      if (ev.eventName === 'Purchase') {
        dEntry.purchases += 1;
        dEntry.revenue += Number(ev.value) || 0;
      }
    }

    // Top Products
    if (ev.eventName === 'ViewContent') {
      const pid = ev.productId || ev.productIds?.[0] || '';
      bumpProduct(viewedMap, pid, ev.productName || ev.productNames?.[0], 1, Number(ev.value) || 0);
    } else if (ev.eventName === 'AddToCart') {
      if (ev.items && ev.items.length > 0) {
        for (const it of ev.items) {
          bumpProduct(
            cartedMap,
            it.id,
            it.name || ev.productName,
            it.quantity || 1,
            (Number(it.price) || 0) * (it.quantity || 1)
          );
        }
      } else {
        const pid = ev.productId || ev.productIds?.[0] || '';
        bumpProduct(
          cartedMap,
          pid,
          ev.productName || ev.productNames?.[0],
          ev.quantity || 1,
          Number(ev.value) || 0
        );
      }
    } else if (ev.eventName === 'Purchase') {
      if (ev.items && ev.items.length > 0) {
        for (const it of ev.items) {
          bumpProduct(
            orderedMap,
            it.id,
            it.name,
            it.quantity || 1,
            (Number(it.price) || 0) * (it.quantity || 1)
          );
        }
      } else if (ev.productIds && ev.productIds.length > 0) {
        const shareVal =
          ev.productIds.length > 0 ? (Number(ev.value) || 0) / ev.productIds.length : 0;
        ev.productIds.forEach((pid, i) => {
          bumpProduct(orderedMap, pid, ev.productNames?.[i], 1, shareVal);
        });
      }
    }
  }

  const totalCurrent = currentEvents.length;
  const sources: BreakdownRow[] = Array.from(sourceMap.entries())
    .map(([key, row]) => ({
      key,
      label: row.label,
      count: row.count,
      sharePct: totalCurrent > 0 ? Math.round((row.count / totalCurrent) * 1000) / 10 : 0,
      purchases: row.purchases,
      revenue: Math.round(row.revenue),
    }))
    .sort((a, b) => b.count - a.count);

  const devices: BreakdownRow[] = Array.from(deviceMap.entries())
    .map(([key, row]) => ({
      key,
      label: row.label,
      count: row.count,
      sharePct: totalCurrent > 0 ? Math.round((row.count / totalCurrent) * 1000) / 10 : 0,
      purchases: row.purchases,
      revenue: Math.round(row.revenue),
    }))
    .sort((a, b) => b.count - a.count);

  const sortTop = (m: Map<string, TopProductRow>) =>
    Array.from(m.values())
      .sort((a, b) => b.count - a.count || b.valueBdt - a.valueBdt)
      .slice(0, 8);

  return {
    platform,
    scope,
    period,
    periodLabelBn: bounds.periodLabelBn,
    previousPeriodLabelBn: bounds.previousPeriodLabelBn,
    hasData: totalCurrent > 0,
    hasPreviousData: previousEvents.length > 0,
    totalEvents: totalCurrent,
    totalRevenue: Math.round(totalRevenue),
    previousRevenue: Math.round(previousRevenue),
    revenueDeltaPct: computeDeltaPct(totalRevenue, previousRevenue),
    avgOrderValue: Math.round(avgOrderValue),
    overallConversionRate,
    previousConversionRate,
    liveVisitors: liveVisitorIds.size,
    funnel,
    trend,
    sources,
    devices,
    topViewed: sortTop(viewedMap),
    topCarted: sortTop(cartedMap),
    topOrdered: sortTop(orderedMap),
    availableProductIds: Array.from(availableProductsSet),
    availableLandingPageSlugs: Array.from(availableLandingPagesSet).sort(),
    lastUpdatedAt: latestTsMs > 0 ? new Date(latestTsMs).toISOString() : null,
  };
}
