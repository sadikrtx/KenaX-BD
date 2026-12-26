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

/**
 * Normalizes per-courier breakdown from server payload or raw courier response objects.
 */
export function extractCourierBreakdown(data: any): CourierBreakdownItem[] {
  if (!data || typeof data !== 'object') return [];

  if (Array.isArray(data.courierBreakdown) && data.courierBreakdown.length > 0) {
    return data.courierBreakdown
      .map((item: any) => {
        const total = Number(item.totalOrders ?? item.total_parcel ?? item.total ?? 0);
        const delivered = Number(item.deliveredOrders ?? item.success_parcel ?? item.delivered ?? 0);
        const cancelled = Number(item.cancelledOrders ?? item.cancelled_parcel ?? item.cancelled ?? 0);
        const denom = total || delivered + cancelled;
        const successRate =
          typeof item.successRate === 'number'
            ? Math.round(item.successRate)
            : denom > 0
              ? Math.round((delivered / denom) * 100)
              : 0;
        const cancelledRate =
          typeof item.cancelledRate === 'number'
            ? Math.round(item.cancelledRate)
            : denom > 0
              ? Math.round((cancelled / denom) * 100)
              : 0;
        return {
          courier: String(item.courier || item.name || 'Courier'),
          totalOrders: denom,
          deliveredOrders: delivered,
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
      const delivered = Number(
        entry.success_parcel ?? entry.total_delivered ?? entry.delivered ?? entry.deliveredOrders ?? 0
      );
      const cancelled = Number(
        entry.cancelled_parcel ?? entry.total_cancelled ?? entry.cancelled ?? entry.returned ?? entry.cancelledOrders ?? 0
      );
      const total = Number(
        entry.total_parcel ?? entry.total_parcels ?? entry.total ?? entry.totalOrders ?? delivered + cancelled
      );
      if (total <= 0) continue;
      items.push({
        courier: label,
        totalOrders: total,
        deliveredOrders: delivered,
        cancelledOrders: cancelled,
        successRate: Math.round((delivered / total) * 100),
        cancelledRate: Math.round((cancelled / total) * 100),
      });
    }
  }

  return items;
}

export async function checkCourierFraud(
  phone: string,
  options?: {
    apiKey?: string;
    secretKey?: string;
    courier?: 'steadfast' | 'pathao' | 'auto';
    forceFresh?: boolean;
    throwOnError?: boolean;
  }
): Promise<CourierFraudReport> {
  const normalizedPhone = normalizePhoneForCourier(phone);
  if (!normalizedPhone || normalizedPhone.length < 10) {
    return {
      phone: normalizedPhone || phone,
      totalOrders: 0,
      deliveredOrders: 0,
      cancelledOrders: 0,
      returnedOrders: 0,
      successRate: 0,
      cancelledRate: 0,
      riskLevel: 'unknown',
      riskReason: 'সঠিক ১১-ডিজিটের মোবাইল নম্বর প্রয়োজন',
      checkedAt: new Date().toISOString(),
    };
  }

  // Return session-cached performance immediately unless forceFresh is requested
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
    try {
      const res = await fetch(buildBackendApiUrl('/api/admin/courier/fraud-check'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          phone: normalizedPhone,
          courier: options?.courier || 'auto',
        }),
        signal: AbortSignal.timeout(8000),
      });

      const ct = String(res.headers.get('content-type') || '').toLowerCase();
      if (!ct.includes('application/json')) {
        throw new Error(`API রাউটটি JSON পাঠায়নি (HTTP ${res.status})`);
      }

      const data = await res.json();
      if (!res.ok || !data || typeof data !== 'object' || data.success === false || data.ok === false) {
        throw new Error(data?.message || data?.error || `Steadfast যাচাই ব্যর্থ (HTTP ${res.status})`);
      }
      const totalOrders = Number(data.totalOrders ?? 0);
      const deliveredOrders = Number(data.deliveredOrders ?? 0);
      const cancelledOrders = Number(data.cancelledOrders ?? data.returnedOrders ?? 0);
      const successRate =
        typeof data.successRate === 'number'
          ? Math.max(0, Math.min(100, Math.round(data.successRate)))
          : totalOrders > 0
            ? Math.round((deliveredOrders / totalOrders) * 100)
            : 0;
      const cancelledRate =
        typeof data.cancelledRate === 'number'
          ? Math.max(0, Math.min(100, Math.round(data.cancelledRate)))
          : totalOrders > 0
            ? Math.round((cancelledOrders / totalOrders) * 100)
            : 0;

      const breakdown = extractCourierBreakdown(data);

      const report: CourierFraudReport = {
        phone: normalizedPhone,
        totalOrders,
        deliveredOrders,
        cancelledOrders,
        returnedOrders: Number(data.returnedOrders ?? cancelledOrders),
        successRate,
        cancelledRate,
        riskLevel: data.riskLevel || 'unknown',
        riskReason: data.riskReason || data.message,
        courierSource: data.courierSource || 'Steadfast BD Network',
        courierBreakdown: breakdown.length > 0 ? breakdown : undefined,
        checkedAt: new Date().toISOString(),
        checkFailed: false,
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
      const errMsg = String(err?.message || '').trim();
      // Do NOT fabricate a checkedAt timestamp or cache a failed check as completed.
      const fallbackReport: CourierFraudReport = {
        phone: normalizedPhone,
        totalOrders: 0,
        deliveredOrders: 0,
        cancelledOrders: 0,
        returnedOrders: 0,
        successRate: 0,
        cancelledRate: 0,
        riskLevel: 'unknown',
        riskReason: errMsg || 'কুরিয়ার সার্ভার থেকে এই মুহূর্তে যাচাই করা যায়নি।',
        checkedAt: '',
        checkFailed: true,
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

