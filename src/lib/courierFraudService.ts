import type { CourierBreakdownItem, CourierFraudReport, Order, SiteSettings } from '../types/index.ts';
import { buildBackendApiUrl } from './appEnv.ts';
import {
  SINGLE_COURIER_REGISTRY,
  isCourierConnectedInHub,
  type CourierHubStatusMap,
} from '../utils/deliveryZoneHelper.ts';

// Session-long in-memory cache + in-flight deduplication per phone number
const fraudCache = new Map<string, { report: CourierFraudReport; cachedAt: number }>();
const inFlightRequests = new Map<string, Promise<CourierFraudReport>>();

const PLACEHOLDER_TOKENS = ['your_api_key', 'your_secret_key', 'placeholder', 'demo', 'test_key'];

function isRealCredential(value?: string): boolean {
  if (!value || typeof value !== 'string') return false;
  const clean = value.trim().toLowerCase();
  if (clean.length < 5) return false;
  return !PLACEHOLDER_TOKENS.some((t) => clean === t || clean.includes('placeholder'));
}

/**
 * Extracts active courier API credentials from SiteSettings (or unified courier connection state).
 */
export function getCourierApiCredentials(
  settings?: SiteSettings,
  hubStatusMap?: CourierHubStatusMap | null,
  orders?: ReadonlyArray<Order> | null
): {
  configuredCouriers: string[];
} {
  const configuredCouriers: string[] = [];
  for (const entry of SINGLE_COURIER_REGISTRY) {
    if (isCourierConnectedInHub(entry.id, settings, hubStatusMap, orders)) {
      configuredCouriers.push(entry.name);
    }
  }
  if (configuredCouriers.length > 0) {
    return { configuredCouriers };
  }

  const creds = settings?.courierCredentials || {};
  const steadfastConfigured = Boolean(
    creds.hasSteadfastKeys ||
      (isRealCredential(creds.steadfastApiKey || settings?.steadfastApiKey) &&
        isRealCredential(creds.steadfastSecretKey || settings?.steadfastSecretKey))
  );
  const pathaoConfigured = Boolean(
    creds.hasPathaoKeys ||
      (isRealCredential(creds.pathaoClientId || settings?.pathaoApiKey) &&
        isRealCredential(creds.pathaoClientSecret || settings?.pathaoSecretKey))
  );
  const redxConfigured = Boolean(creds.hasRedxToken || isRealCredential(creds.redxAccessToken));
  const carrybeeConfigured = Boolean(
    creds.hasCarrybeeKeys ||
      (isRealCredential(creds.carrybeeClientId) && isRealCredential(creds.carrybeeClientSecret))
  );

  if (steadfastConfigured) configuredCouriers.push('SteadFast');
  if (pathaoConfigured) configuredCouriers.push('Pathao');
  if (redxConfigured) configuredCouriers.push('RedX');
  if (carrybeeConfigured) configuredCouriers.push('Carrybee');

  return { configuredCouriers };
}

/**
 * Returns true if at least one courier partner API is connected via the unified connection record.
 */
export function hasConfiguredCourierApi(
  settings?: SiteSettings,
  hubStatusMap?: CourierHubStatusMap | null,
  orders?: ReadonlyArray<Order> | null
): boolean {
  return getCourierApiCredentials(settings, hubStatusMap, orders).configuredCouriers.length > 0;
}

export function normalizePhoneForCourier(rawPhone: string): string {
  const digits = (rawPhone || '').replace(/[^0-9]/g, '');
  if (digits.startsWith('880') && digits.length === 13) {
    return `0${digits.slice(3)}`;
  }
  if (digits.length === 11 && digits.startsWith('01')) {
    return digits;
  }
  if (digits.length === 10 && digits.startsWith('1')) {
    return `0${digits}`;
  }
  return digits;
}

/**
 * Synchronous session cache lookup by phone number (prevents layout shift and duplicate calls).
 */
export function getCachedCourierFraud(phone: string): CourierFraudReport | null {
  const normalizedPhone = normalizePhoneForCourier(phone);
  if (!normalizedPhone || normalizedPhone.length < 10) return null;
  return fraudCache.get(normalizedPhone)?.report || null;
}

function toNonNegativeCount(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : 0;
}

/**
 * Normalizes per-courier breakdown from server payload or raw courier response objects.
 */
export function extractCourierBreakdown(data: any): CourierBreakdownItem[] {
  if (!data || typeof data !== 'object') return [];

  if (Array.isArray(data.courierBreakdown) && data.courierBreakdown.length > 0) {
    return data.courierBreakdown
      .map((item: any) => {
        const delivered = toNonNegativeCount(
          item.deliveredOrders ?? item.success_parcel ?? item.delivered ?? 0
        );
        const returned = toNonNegativeCount(
          item.returnedOrders ?? item.return_parcel ?? item.total_returned ?? item.returned ?? 0
        );
        const cancelled = toNonNegativeCount(
          item.cancelledOrders ?? item.cancelled_parcel ?? item.total_cancelled ?? item.cancelled ?? 0
        );
        const reportedTotal = toNonNegativeCount(
          item.totalOrders ?? item.total_parcel ?? item.total ?? 0
        );
        const denom = reportedTotal > 0 ? reportedTotal : delivered + returned + cancelled;
        const successRate =
          typeof item.successRate === 'number' && Number.isFinite(item.successRate)
            ? Math.max(0, Math.min(100, Math.round(item.successRate)))
            : denom > 0
              ? Math.round((delivered / denom) * 100)
              : 0;
        const cancelledRate =
          typeof item.cancelledRate === 'number' && Number.isFinite(item.cancelledRate)
            ? Math.max(0, Math.min(100, Math.round(item.cancelledRate)))
            : denom > 0
              ? Math.round(((cancelled + returned) / denom) * 100)
              : 0;
        return {
          courier: String(item.courier || item.name || 'Courier'),
          totalOrders: denom,
          deliveredOrders: delivered,
          returnedOrders: returned,
          cancelledOrders: cancelled,
          successRate,
          cancelledRate,
        };
      })
      .filter((b: CourierBreakdownItem) => b.totalOrders > 0);
  }

  const raw =
    data.rawDetails && typeof data.rawDetails === 'object' ? data.rawDetails : data;
  if (!raw || typeof raw !== 'object') return [];

  const nestedMap = raw.courierData || raw.couriers || raw.breakdown || raw;
  const knownCouriers: Array<[string, string]> = [
    ['steadfast', 'Steadfast'],
    ['pathao', 'Pathao'],
    ['redx', 'RedX'],
    ['paperfly', 'Paperfly'],
    ['parceldex', 'Parceldex'],
    ['ecourier', 'eCourier'],
    ['carrybee', 'Carrybee'],
    ['sundarban', 'Sundarban'],
  ];

  const items: CourierBreakdownItem[] = [];
  if (nestedMap && typeof nestedMap === 'object') {
    for (const [key, label] of knownCouriers) {
      const entry = nestedMap[key] || nestedMap[label];
      if (!entry || typeof entry !== 'object') continue;
      const delivered = toNonNegativeCount(
        entry.success_parcel ?? entry.total_delivered ?? entry.delivered ?? entry.deliveredOrders ?? 0
      );
      const returned = toNonNegativeCount(
        entry.return_parcel ?? entry.total_returned ?? entry.returned ?? entry.returnedOrders ?? 0
      );
      const cancelled = toNonNegativeCount(
        entry.cancelled_parcel ?? entry.total_cancelled ?? entry.cancelled ?? entry.cancelledOrders ?? 0
      );
      const total = toNonNegativeCount(
        entry.total_parcel ?? entry.total_parcels ?? entry.total ?? entry.totalOrders ?? delivered + returned + cancelled
      );
      if (total <= 0) continue;
      items.push({
        courier: label,
        totalOrders: total,
        deliveredOrders: delivered,
        returnedOrders: returned,
        cancelledOrders: cancelled,
        successRate: Math.round((delivered / total) * 100),
        cancelledRate: Math.round(((cancelled + returned) / total) * 100),
      });
    }
  }

  return items;
}

export async function checkCourierFraud(
  phone: string,
  options?: {
    courier?: 'steadfast' | 'pathao' | 'auto';
    forceFresh?: boolean;
    throwOnError?: boolean;
  }
): Promise<CourierFraudReport> {
  const normalizedPhone = normalizePhoneForCourier(phone);
  if (!normalizedPhone || !/^01[3-9]\d{8}$/.test(normalizedPhone)) {
    const errMsg = 'Valid 11-digit BD mobile number is required (01XXXXXXXXX).';
    if (options?.throwOnError) {
      throw new Error(errMsg);
    }
    return {
      phone: normalizedPhone || phone,
      totalOrders: 0,
      deliveredOrders: 0,
      cancelledOrders: 0,
      returnedOrders: 0,
      successRate: 0,
      returnedRate: 0,
      cancelledRate: 0,
      riskLevel: 'unknown',
      riskReason: errMsg,
      checkedAt: '',
      checkFailed: true,
    };
  }

  // Return session-cached result immediately unless forceFresh is requested
  if (!options?.forceFresh) {
    const cached = fraudCache.get(normalizedPhone);
    if (cached) {
      return cached.report;
    }
    const existingPromise = inFlightRequests.get(normalizedPhone);
    if (existingPromise) {
      return existingPromise;
    }
  }

  const fetchPromise = (async (): Promise<CourierFraudReport> => {
    let lastHttpStatus: number | undefined;
    try {
      const requestBody: Record<string, string> = { phone: normalizedPhone };
      if (options?.courier && options.courier !== 'auto') {
        requestBody.courier = options.courier;
      }

      const res = await fetch(buildBackendApiUrl('/api/admin/courier/fraud-check'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(requestBody),
        signal: AbortSignal.timeout(15000),
      });
      lastHttpStatus = res.status;

      const ct = String(res.headers.get('content-type') || '').toLowerCase();
      if (!ct.includes('application/json')) {
        throw new Error(`Worker did not return JSON (HTTP ${res.status})`);
      }

      const data = await res.json();
      if (!res.ok || !data || typeof data !== 'object' || data.success === false || data.ok === false) {
        const rawErr = String(data?.message || data?.error || 'Steadfast fraud check failed').trim();
        const errWithStatus = rawErr.includes('HTTP ')
          ? rawErr
          : `${rawErr} (HTTP ${res.status})`;
        const err = new Error(errWithStatus) as Error & { httpStatus?: number };
        err.httpStatus = res.status;
        throw err;
      }

      const raw = data.rawDetails && typeof data.rawDetails === 'object' ? data.rawDetails : {};
      const deliveredOrders = toNonNegativeCount(
        data.deliveredOrders ??
          data.delivered ??
          data.total_delivered ??
          raw.total_delivered ??
          raw.Total_delivered ??
          raw.delivered ??
          0
      );
      const returnedOrders = toNonNegativeCount(
        data.returnedOrders ??
          data.returned ??
          data.total_returned ??
          raw.total_returned ??
          raw.Total_returned ??
          raw.returned ??
          0
      );
      const cancelledOrders = toNonNegativeCount(
        data.cancelledOrders ??
          data.cancelled ??
          data.total_cancelled ??
          raw.total_cancelled ??
          raw.Total_cancelled ??
          raw.cancelled ??
          0
      );
      const reportedTotal = toNonNegativeCount(
        data.totalOrders ??
          data.total ??
          data.total_parcels ??
          data.Total_parcels ??
          raw.Total_parcels ??
          raw.total_parcels ??
          0
      );
      const totalOrders =
        reportedTotal > 0 ? Math.max(reportedTotal, deliveredOrders + returnedOrders + cancelledOrders) : deliveredOrders + returnedOrders + cancelledOrders;

      const rawRate =
        typeof data.successRate === 'number' && Number.isFinite(data.successRate)
          ? data.successRate
          : typeof data.success_rate === 'number' && Number.isFinite(data.success_rate)
            ? data.success_rate
            : typeof data.delivery_rate === 'number' && Number.isFinite(data.delivery_rate)
              ? data.delivery_rate
              : null;
      const successRate =
        rawRate !== null
          ? Math.max(0, Math.min(100, Math.round(rawRate)))
          : totalOrders > 0
            ? Math.round((deliveredOrders / totalOrders) * 100)
            : 0;
      const returnedRate =
        typeof data.returnedRate === 'number' && Number.isFinite(data.returnedRate)
          ? Math.max(0, Math.min(100, Math.round(data.returnedRate)))
          : totalOrders > 0
            ? Math.round((returnedOrders / totalOrders) * 100)
            : 0;
      const cancelledRate =
        typeof data.cancelledRate === 'number' && Number.isFinite(data.cancelledRate)
          ? Math.max(0, Math.min(100, Math.round(data.cancelledRate)))
          : totalOrders > 0
            ? Math.round((cancelledOrders / totalOrders) * 100)
            : 0;

      const breakdown = extractCourierBreakdown(data);
      const courierSource =
        typeof data.courierSource === 'string' && data.courierSource.trim()
          ? data.courierSource.trim()
          : 'Steadfast API';

      const report: CourierFraudReport = {
        phone: normalizedPhone,
        totalOrders,
        deliveredOrders,
        returnedOrders,
        cancelledOrders,
        successRate,
        returnedRate,
        cancelledRate,
        riskLevel:
          data.riskLevel === 'safe' ||
          data.riskLevel === 'moderate' ||
          data.riskLevel === 'high_risk' ||
          data.riskLevel === 'unknown'
            ? data.riskLevel
            : totalOrders === 0
              ? 'unknown'
              : successRate >= 80
                ? 'safe'
                : successRate >= 60
                  ? 'moderate'
                  : 'high_risk',
        riskReason: data.riskReason || data.message,
        courierSource,
        courierBreakdown: breakdown.length > 0 ? breakdown : undefined,
        checkedAt:
          typeof data.checkedAt === 'string' && data.checkedAt.trim()
            ? data.checkedAt
            : new Date().toISOString(),
        checkFailed: false,
        httpStatus: res.status,
        rawDetails: data.rawDetails,
      };

      fraudCache.set(normalizedPhone, {
        report,
        cachedAt: Date.now(),
      });

      return report;
    } catch (err: any) {
      if (options?.throwOnError) {
        throw err;
      }
      const errMsg = String(err?.message || '').trim() || 'Failed to reach Steadfast fraud-check Worker.';
      // Never cache failures or fabricate checkedAt/delivery counts.
      const fallbackReport: CourierFraudReport = {
        phone: normalizedPhone,
        totalOrders: 0,
        deliveredOrders: 0,
        cancelledOrders: 0,
        returnedOrders: 0,
        successRate: 0,
        returnedRate: 0,
        cancelledRate: 0,
        riskLevel: 'unknown',
        riskReason: errMsg,
        checkedAt: '',
        checkFailed: true,
        httpStatus: typeof err?.httpStatus === 'number' ? err.httpStatus : lastHttpStatus,
      };
      return fallbackReport;
    } finally {
      inFlightRequests.delete(normalizedPhone);
    }
  })();

  inFlightRequests.set(normalizedPhone, fetchPromise);
  return fetchPromise;
}

export function formatAdvanceDeliveryMessage(
  customerName: string,
  amount: number = 120,
  orderId?: string,
  paymentInfo?: { bkash?: string; nagad?: string; siteName?: string }
): string {
  const storeName = paymentInfo?.siteName || 'KenaX BD';
  const bkashNumber = paymentInfo?.bkash || '01719143897';
  const nagadNumber = paymentInfo?.nagad || bkashNumber;

  let msg = `সম্মানিত ${customerName || 'গ্রাহক'},\n${storeName}-এ আপনার অর্ডারের জন্য ধন্যবাদ! 🛍️`;
  if (orderId) {
    msg += `\nআপনার অর্ডার আইডি: #${orderId}`;
  }
  msg += `\n\nকুরিয়ার সার্ভিসের পার্সেল নিশ্চিত করতে অনুগ্রহ করে ডেলিভারি চার্জ ৳${amount} টাকা অগ্রিম প্রদান করুন:\n`;
  msg += `📱 বিকাশ (Personal/Send Money): ${bkashNumber}\n`;
  msg += `📱 নগদ (Personal/Send Money): ${nagadNumber}\n\n`;
  msg += `টাকা পাঠানোর পর ট্রানজেকশন আইডি (TrxID) বা স্ক্রিনশট পাঠিয়ে মেসেজ দিন। আপনার পার্সেলটি দ্রুত ডেলিভারির জন্য বুকিং করা হবে। ধন্যবাদ! ✨`;

  return msg;
}

