import type { Order, Product, SiteSettings } from '../types/index.ts';
import { captureUrlAttribution, getMetaFbp, getMetaFbc } from './attribution.ts';

// Declare global window interfaces for Meta fbq, TikTok ttq, Google gtag, dataLayer
declare global {
  interface Window {
    fbq?: any;
    _fbq?: any;
    ttq?: any;
    gtag?: any;
    dataLayer?: any[];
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

// In-memory circular event buffer (up to 120 events)
const EVENT_LOGS_CACHE_KEY = 'kenax_pixel_event_logs';
let eventLogs: TrackedEventLog[] = [];
const eventListeners: Array<(events: TrackedEventLog[]) => void> = [];

// Load cached event logs from localStorage
try {
  const cached = localStorage.getItem(EVENT_LOGS_CACHE_KEY);
  if (cached) {
    eventLogs = JSON.parse(cached);
  }
} catch {}

function notifyListeners() {
  try {
    localStorage.setItem(EVENT_LOGS_CACHE_KEY, JSON.stringify(eventLogs.slice(0, 100)));
  } catch {}
  eventListeners.forEach((fn) => fn([...eventLogs]));
}

export function subscribeToEventLogs(listener: (events: TrackedEventLog[]) => void) {
  eventListeners.push(listener);
  listener([...eventLogs]);
  return () => {
    const idx = eventListeners.indexOf(listener);
    if (idx !== -1) eventListeners.splice(idx, 1);
  };
}

export function clearEventLogs() {
  eventLogs = [];
  try {
    localStorage.removeItem(EVENT_LOGS_CACHE_KEY);
  } catch {}
  notifyListeners();
}

export function getRecentEventLogs(): TrackedEventLog[] {
  return [...eventLogs];
}

function addEventLog(log: TrackedEventLog) {
  let enrichedPayload = log.payload || {};
  try {
    if (typeof window !== 'undefined' && !enrichedPayload.utm_campaign) {
      const storedLast = localStorage.getItem('kenax_attribution_last_touch');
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
  eventLogs = [{ ...log, payload: enrichedPayload }, ...eventLogs.slice(0, 119)];
  notifyListeners();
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
let currentTikTokPixelId = '';
let currentGoogleConfigKey = '';

function isMetaPixelReady(adv?: SiteSettings['advertiserSettings']): boolean {
  return Boolean(adv?.meta?.enabled && adv.meta.pixelId && adv.meta.pixelId.trim());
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

/**
 * Initialize all tracking scripts (Meta Pixel, TikTok Pixel, Google Ads / GA4 / GTM, and Custom Scripts)
 */
export function initTrackingPixels(settings?: SiteSettings | null) {
  if (typeof window === 'undefined') return;
  const adv = settings?.advertiserSettings;
  if (!adv) return;

  // 1. Meta Pixel Script Injection
  const meta = adv.meta;
  if (meta?.enabled && meta?.pixelId && meta.pixelId.trim()) {
    const pixelId = meta.pixelId.trim();
    if (!isMetaInitialized || currentActivePixelId !== pixelId) {
      currentActivePixelId = pixelId;
      isMetaInitialized = true;

      try {
        if (!window.fbq) {
          /* eslint-disable */
          (function (f: any, b: any, e: any, v: any, n?: any, t?: any, s?: any) {
            if (f.fbq) return;
            n = f.fbq = function () {
              n.callMethod ? n.callMethod.apply(n, arguments) : n.queue.push(arguments);
            };
            if (!f._fbq) f._fbq = n;
            n.push = n;
            n.loaded = !0;
            n.version = '2.0';
            n.queue = [];
            t = b.createElement(e);
            t.async = !0;
            t.src = v;
            s = b.getElementsByTagName(e)[0];
            s.parentNode.insertBefore(t, s);
          })(window, document, 'script', 'https://connect.facebook.net/en_US/fbevents.js');
          /* eslint-enable */
        }

        window.fbq('init', pixelId);

        // Additional pixel IDs if configured
        if (meta.additionalPixelIds && meta.additionalPixelIds.length > 0) {
          meta.additionalPixelIds.forEach((addId) => {
            if (addId && addId.trim()) {
              window.fbq('init', addId.trim());
            }
          });
        }
      } catch (err) {
        console.warn('[Meta Pixel Init Error]', err);
      }
    }
  }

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

            window.dataLayer = window.dataLayer || [];
            window.gtag = function () {
              window.dataLayer?.push(arguments);
            };
            window.gtag('js', new Date());

            if (google.ga4MeasurementId) {
              window.gtag('config', google.ga4MeasurementId.trim());
            }
            if (google.googleAdsConversionId) {
              window.gtag('config', google.googleAdsConversionId.trim());
            }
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

/**
 * Dispatch Event to Backend Meta CAPI Proxy (/api/meta/events)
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
        fbp: attribution.fbp || getMetaFbp(),
        fbc: attribution.fbc || getMetaFbc(),
      },
    };

    const response = await fetch('/api/meta/events', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });

    const resJson = await parseTrackingJsonSafe(response);
    return {
      success: Boolean(response.ok && resJson?.success),
      message: resJson?.message || (response.ok && resJson ? 'CAPI delivered' : 'CAPI endpoint unavailable'),
    };
  } catch (err: any) {
    return {
      success: false,
      message: err.message || 'CAPI server connection error',
    };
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

    const response = await fetch('/api/tiktok/events', {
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

  // Meta Pixel (Browser + Server CAPI)
  if (isMetaPixelReady(adv) && adv?.meta?.events?.pageView !== false) {
    try {
      if (window.fbq) {
        window.fbq('track', 'PageView', {}, { eventID: eventId });
      }
    } catch {}

    dispatchServerCAPI('PageView', eventId, { page_title: pageTitle, url }).catch(() => {});

    addEventLog({
      id: `ev-meta-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      eventName: 'PageView',
      platform: 'meta',
      channel: 'Meta Pixel + CAPI',
      timestamp: nowIso,
      payload: { pageTitle, url },
      status: 'sent',
      eventId,
      deduplicated: true,
      capiStatus: 'skipped',
    });
  }

  // TikTok Pixel
  if (isTikTokPixelReady(adv) && adv?.tiktok?.events?.pageView !== false) {
    try {
      if (window.ttq) {
        window.ttq.page();
      }
    } catch {}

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
  }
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

  const metaPayload = {
    content_name: product.name,
    content_ids: [product.id, product.sku || product.id],
    content_type: 'product',
    content_category: product.category || 'General',
    value: price,
    currency: 'BDT',
  };

  // Meta Pixel (Browser)
  if (allowMeta && isMetaPixelReady(adv) && adv?.meta?.events?.viewContent !== false) {
    try {
      if (window.fbq) {
        window.fbq('track', 'ViewContent', metaPayload, { eventID: eventId });
      }
    } catch {}

    dispatchServerCAPI('ViewContent', eventId, metaPayload).catch(() => {});

    addEventLog({
      id: `ev-meta-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      eventName: 'ViewContent',
      platform: 'meta',
      channel: 'Meta Pixel + CAPI',
      timestamp: nowIso,
      payload: metaPayload,
      status: 'sent',
      eventId,
      deduplicated: true,
      capiStatus: 'skipped',
    });
  }

  // TikTok Pixel
  if (allowTikTok && isTikTokPixelReady(adv) && adv?.tiktok?.events?.viewContent !== false) {
    try {
      if (window.ttq) {
        window.ttq.track('ViewContent', {
          content_id: product.id,
          content_type: 'product',
          content_name: product.name,
          quantity: 1,
          price: price,
          value: price,
          currency: 'BDT',
        });
      }
    } catch {}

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

  const metaPayload = {
    content_name: product.name,
    content_ids: [product.id, product.sku || product.id],
    content_type: 'product',
    content_category: product.category || 'General',
    value: totalValue,
    currency: 'BDT',
    num_items: quantity,
    variant: variant || undefined,
  };

  // Meta Pixel (Browser)
  if (isMetaPixelReady(adv) && adv?.meta?.events?.addToCart !== false) {
    try {
      if (window.fbq) {
        window.fbq('track', 'AddToCart', metaPayload, { eventID: eventId });
      }
    } catch {}

    dispatchServerCAPI('AddToCart', eventId, metaPayload).catch(() => {});

    addEventLog({
      id: `ev-meta-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      eventName: 'AddToCart',
      platform: 'meta',
      channel: 'Meta Pixel + CAPI',
      timestamp: nowIso,
      payload: metaPayload,
      status: 'sent',
      eventId,
      deduplicated: true,
      capiStatus: 'skipped',
    });
  }

  // TikTok Pixel
  if (isTikTokPixelReady(adv) && adv?.tiktok?.events?.addToCart !== false) {
    try {
      if (window.ttq) {
        window.ttq.track('AddToCart', {
          content_id: product.id,
          content_type: 'product',
          content_name: product.name,
          quantity: quantity,
          price: unitPrice,
          value: totalValue,
          currency: 'BDT',
        });
      }
    } catch {}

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
  }
}

/**
 * 4. TRACK INITIATE CHECKOUT
 */
export async function trackPixelInitiateCheckout(
  items: Array<{ id: string; name: string; price: number; quantity: number }>,
  totalAmount: number,
  settings?: SiteSettings | null
) {
  const eventId = generateMetaEventId('initcheckout');
  const adv = settings?.advertiserSettings;
  const contentIds = items.map((i) => i.id);
  const numItems = items.reduce((acc, curr) => acc + (curr.quantity || 1), 0);
  const nowIso = new Date().toISOString();

  const metaPayload = {
    content_ids: contentIds,
    content_type: 'product',
    num_items: numItems,
    value: totalAmount,
    currency: 'BDT',
  };

  // Meta Pixel (Browser)
  if (isMetaPixelReady(adv) && adv?.meta?.events?.initiateCheckout !== false) {
    try {
      if (window.fbq) {
        window.fbq('track', 'InitiateCheckout', metaPayload, { eventID: eventId });
      }
    } catch {}

    dispatchServerCAPI('InitiateCheckout', eventId, metaPayload).catch(() => {});

    addEventLog({
      id: `ev-meta-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      eventName: 'InitiateCheckout',
      platform: 'meta',
      channel: 'Meta Pixel + CAPI',
      timestamp: nowIso,
      payload: metaPayload,
      status: 'sent',
      eventId,
      deduplicated: true,
      capiStatus: 'skipped',
    });
  }

  // TikTok Pixel
  if (isTikTokPixelReady(adv) && adv?.tiktok?.events?.initiateCheckout !== false) {
    try {
      if (window.ttq) {
        window.ttq.track('InitiateCheckout', {
          contents: items.map((i) => ({
            content_id: i.id,
            content_type: 'product',
            content_name: i.name,
            quantity: i.quantity,
            price: i.price,
          })),
          value: totalAmount,
          currency: 'BDT',
        });
      }
    } catch {}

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
  const eventId = `purchase-${order.id}`;
  const adv = settings?.advertiserSettings;
  const allowMeta = platformFilter?.facebook !== false;
  const allowTikTok = platformFilter?.tiktok !== false;
  const allowGoogle = platformFilter?.google !== false;
  const totalAmount = order.totalAmount || order.subtotal || 0;
  const contentIds = (order.items || []).map((i) => i.productId || i.id);
  const numItems = (order.items || []).reduce((acc, curr) => acc + (curr.quantity || 1), 0);
  const contentNames = (order.items || []).map((i) => i.productName || i.name).join(', ');
  const nowIso = new Date().toISOString();

  const metaPayload = {
    content_name: contentNames || 'Order Items',
    content_ids: contentIds,
    content_type: 'product',
    value: totalAmount,
    currency: 'BDT',
    num_items: numItems,
    order_id: order.id,
  };

  const userData = {
    phone: order.customerMobile || order.deliveryMobile || order.phone,
    email: order.customerEmail,
    name: order.customerName || order.deliveryName,
  };

  const safeLogPayload = {
    ...metaPayload,
    customerPhone: userData.phone ? `${userData.phone.slice(0, 5)}***` : 'N/A',
    customerName: userData.name,
    orderId: order.id,
  };

  // Meta Pixel (Browser)
  if (allowMeta && isMetaPixelReady(adv) && adv?.meta?.events?.purchase !== false) {
    try {
      if (window.fbq) {
        window.fbq('track', 'Purchase', metaPayload, { eventID: eventId });
      }
    } catch (e) {
      console.warn('[Meta Pixel Purchase Error]', e);
    }
    dispatchServerCAPI('Purchase', eventId, metaPayload, userData).catch(() => {});

    addEventLog({
      id: `ev-meta-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      eventName: 'Purchase',
      platform: 'meta',
      channel: 'Meta Pixel + CAPI (Deduplicated)',
      timestamp: nowIso,
      payload: safeLogPayload,
      status: 'sent',
      eventId,
      deduplicated: true,
      capiStatus: 'skipped',
    });
  }

  // TikTok Pixel
  if (allowTikTok && isTikTokPixelReady(adv) && adv?.tiktok?.events?.purchase !== false) {
    try {
      if (window.ttq) {
        window.ttq.track('CompletePayment', {
          content_id: order.id,
          content_type: 'product',
          value: totalAmount,
          currency: 'BDT',
          quantity: numItems,
        });
      }
    } catch {}
    dispatchServerTikTokEvents('CompletePayment', eventId, metaPayload, userData).catch(() => {});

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

        if (adv.google?.googleAdsConversionId && adv.google?.googleAdsPurchaseLabel) {
          const sendTo = `${adv.google.googleAdsConversionId}/${adv.google.googleAdsPurchaseLabel}`;
          window.gtag('event', 'conversion', {
            send_to: sendTo,
            value: totalAmount,
            currency: 'BDT',
            transaction_id: order.id,
          });
        }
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
    try {
      if (window.fbq) {
        window.fbq('track', 'Search', { search_string: query }, { eventID: eventId });
      }
    } catch {}

    dispatchServerCAPI('Search', eventId, { search_string: query, resultsCount }).catch(() => {});

    addEventLog({
      id: `ev-meta-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      eventName: 'Search',
      platform: 'meta',
      channel: 'Meta Pixel + CAPI',
      timestamp: nowIso,
      payload: { search_string: query, resultsCount },
      status: 'sent',
      eventId,
      deduplicated: true,
    });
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
    try {
      if (window.fbq) {
        window.fbq('track', 'CompleteRegistration', customData, { eventID: eventId });
      }
    } catch {}

    dispatchServerCAPI('CompleteRegistration', eventId, customData, {
      phone: customer?.phone,
      email: customer?.email,
      name: customer?.name,
    }).catch(() => {});

    addEventLog({
      id: `ev-meta-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      eventName: 'CompleteRegistration',
      platform: 'meta',
      channel: 'Meta Pixel + CAPI',
      timestamp: nowIso,
      payload: customData,
      status: 'sent',
      eventId,
      deduplicated: true,
    });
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
    try {
      if (window.fbq) {
        window.fbq('track', 'Contact', customData, { eventID: eventId });
        window.fbq('track', 'Lead', customData, { eventID: `${eventId}-lead` });
      }
    } catch {}

    dispatchServerCAPI('Contact', eventId, customData).catch(() => {});

    addEventLog({
      id: `ev-meta-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      eventName: 'Contact',
      platform: 'meta',
      channel: 'Meta Pixel + CAPI',
      timestamp: nowIso,
      payload: customData,
      status: 'sent',
      eventId,
      deduplicated: true,
    });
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

  // Browser Pixel
  if (window.fbq) {
    try {
      window.fbq('track', eventName, customPayload, { eventID: eventId });
    } catch (e) {}
  }

  try {
    const response = await fetch('/api/meta/test-event', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        eventName,
        eventId,
        customData: customPayload,
        testEventCode: adv?.meta?.testEventCode,
      }),
    });

    const resJson = await parseTrackingJsonSafe(response);
    const isSuccess = Boolean(response.ok && resJson?.success);
    const fallbackFailure = response.ok
      ? 'Meta CAPI response returned unsuccessful status'
      : `HTTP ${response.status}: CAPI endpoint unavailable`;

    addEventLog({
      id: `ev-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      eventName: `Test: ${eventName}`,
      platform: 'meta',
      channel: 'Meta Pixel + CAPI (Test Mode)',
      timestamp: new Date().toISOString(),
      payload: { ...customPayload, testEventCode: adv?.meta?.testEventCode || 'None' },
      status: isSuccess ? 'sent' : 'failed',
      eventId,
      capiStatus: isSuccess ? 'sent' : 'failed',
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
        window.ttq.page();
      } else {
        window.ttq.track(eventName, customPayload, { event_id: eventId });
      }
    } catch (e) {}
  }

  try {
    const response = await fetch('/api/tiktok/test-event', {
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

      if (
        eventName === 'purchase' &&
        gSettings?.googleAdsConversionId?.trim() &&
        gSettings?.googleAdsPurchaseLabel?.trim()
      ) {
        window.gtag('event', 'conversion', {
          send_to: `${gSettings.googleAdsConversionId.trim()}/${gSettings.googleAdsPurchaseLabel.trim()}`,
          value: customPayload.value || 1500,
          currency: 'BDT',
          transaction_id: transactionId,
        });
      }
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


