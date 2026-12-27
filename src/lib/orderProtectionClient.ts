import { buildStaffAuthHeaders } from './firebase';
import { getEnvApiHeaders } from '../utils/envHelper';
import type {
  FlaggedCustomerRow,
  OrderProtectionAction,
  OrderProtectionEvaluation,
  OrderProtectionRule,
  OrderProtectionSettings,
  OrderProtectionState,
} from '../utils/orderProtectionEngine';

const DEVICE_ID_STORAGE_KEY = 'kenax_op_device_id_v1';

export function getOrCreateOrderProtectionDeviceId(): string {
  try {
    const existing = localStorage.getItem(DEVICE_ID_STORAGE_KEY);
    if (existing && existing.length >= 12) return existing;
    const randomPart =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID().replace(/-/g, '')
        : `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 14)}`;
    const nextId = `dev_${randomPart}`;
    localStorage.setItem(DEVICE_ID_STORAGE_KEY, nextId);
    return nextId;
  } catch {
    return '';
  }
}

function buildPublicHeaders(): Record<string, string> {
  return getEnvApiHeaders();
}

const ORDER_PROTECTION_PUBLIC_TIMEOUT_MS = 1500;

export async function evaluateOrderProtectionOnServer(params: {
  phone: string;
  customerName?: string;
  fullAddress?: string;
  isTestOrder?: boolean;
}): Promise<OrderProtectionEvaluation | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ORDER_PROTECTION_PUBLIC_TIMEOUT_MS);
  try {
    const deviceId = getOrCreateOrderProtectionDeviceId();
    const res = await fetch('/api/order-protection/evaluate', {
      method: 'POST',
      headers: buildPublicHeaders(),
      body: JSON.stringify({
        phone: params.phone,
        deviceId,
        customerName: params.customerName || '',
        fullAddress: params.fullAddress || '',
        isTestOrder: params.isTestOrder === true,
      }),
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const contentType = res.headers?.get?.('content-type') || '';
    if (contentType && !contentType.toLowerCase().includes('application/json')) {
      return null;
    }
    const data = await res.json().catch(() => null);
    if (data?.success && data?.evaluation) {
      return data.evaluation as OrderProtectionEvaluation;
    }
    return null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function recordInvalidCheckoutAttemptOnServer(params: {
  phone?: string;
  rawPhone?: string;
  reason: 'invalid_phone' | 'invalid_address' | 'both';
}): Promise<void> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ORDER_PROTECTION_PUBLIC_TIMEOUT_MS);
  try {
    const deviceId = getOrCreateOrderProtectionDeviceId();
    await fetch('/api/order-protection/record-invalid-attempt', {
      method: 'POST',
      headers: buildPublicHeaders(),
      body: JSON.stringify({
        phone: params.phone || '',
        rawPhone: params.rawPhone || '',
        deviceId,
        reason: params.reason,
      }),
      signal: controller.signal,
    });
  } catch {
    // non-blocking
  } finally {
    clearTimeout(timer);
  }
}

export interface AdminOrderProtectionPayload {
  state: OrderProtectionState;
  flaggedCustomers: FlaggedCustomerRow[];
  whitelistedCustomers: Array<{
    phone: string;
    whitelistedAt?: string;
    whitelistedBy?: string;
  }>;
  stats: {
    totalRules: number;
    activeRules: number;
    flaggedCount: number;
    whitelistedCount: number;
    manualRestrictedCount: number;
  };
}

async function parseJsonOrThrow(res: Response) {
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data?.success === false) {
    throw new Error(data?.error || `অনুরোধ ব্যর্থ হয়েছে (${res.status})`);
  }
  return data;
}

export async function fetchAdminOrderProtectionState(): Promise<AdminOrderProtectionPayload> {
  const headers = await buildStaffAuthHeaders();
  const res = await fetch('/api/order-protection/admin/state', {
    method: 'GET',
    headers,
  });
  const data = await parseJsonOrThrow(res);
  return {
    state: data.state,
    flaggedCustomers: data.flaggedCustomers || [],
    whitelistedCustomers: data.whitelistedCustomers || [],
    stats: data.stats || {
      totalRules: 0,
      activeRules: 0,
      flaggedCount: 0,
      whitelistedCount: 0,
      manualRestrictedCount: 0,
    },
  };
}

export async function syncOrdersForOrderProtection(orders: any[]): Promise<void> {
  try {
    const headers = await buildStaffAuthHeaders();
    const slimOrders = orders.map((o) => ({
      id: o.id,
      orderId: o.orderId || o.id,
      phone: o.customerMobile || o.deliveryMobile || o.phone || o.mobile || '',
      customerMobile: o.customerMobile || o.phone || '',
      deliveryMobile: o.deliveryMobile || '',
      customerName: o.customerName || o.deliveryName || '',
      deliveryName: o.deliveryName || o.customerName || '',
      fullAddress: o.fullAddress || o.deliveryAddress || o.shippingAddress || '',
      customerIp: o.customerIp || o.ip || '',
      ip: o.ip || o.customerIp || '',
      status: o.orderStatus || o.status || '',
      orderStatus: o.orderStatus || o.status || '',
      courierStatus: o.courierStatus || '',
      isFakeOrder: o.isFakeOrder === true,
      isTestOrder: o.isTestOrder === true,
      isTest: o.isTest === true,
      dataMode: o.dataMode || '',
      environment: o.environment || '',
      cancelReason: o.cancelReason || o.cancellationReason || '',
      returnReason: o.returnReason || '',
      adminNote: o.adminNote || o.internalNote || '',
      cancelledBy: o.cancelledBy || '',
      courierCheckSummary: o.courierCheckSummary || o.fraudCheckSummary || null,
      createdAt: o.createdAt || o.date || '',
      updatedAt: o.updatedAt || o.statusUpdatedAt || o.createdAt || '',
      deliveredAt: o.deliveredAt || '',
      tags: Array.isArray(o.tags) ? o.tags : [],
    }));
    await fetch('/api/order-protection/admin/sync-orders', {
      method: 'POST',
      headers,
      body: JSON.stringify({ orders: slimOrders }),
    });
  } catch {
    // ignore sync error gracefully
  }
}

export async function saveOrderProtectionRuleApi(
  rule: Partial<OrderProtectionRule>
): Promise<AdminOrderProtectionPayload> {
  const headers = await buildStaffAuthHeaders();
  const res = await fetch('/api/order-protection/admin/rules', {
    method: 'POST',
    headers,
    body: JSON.stringify(rule),
  });
  return parseJsonOrThrow(res);
}

export async function deleteOrderProtectionRuleApi(
  ruleId: string
): Promise<AdminOrderProtectionPayload> {
  const headers = await buildStaffAuthHeaders();
  const res = await fetch(`/api/order-protection/admin/rules/${encodeURIComponent(ruleId)}`, {
    method: 'DELETE',
    headers,
  });
  return parseJsonOrThrow(res);
}

export async function updateOrderProtectionSettingsApi(
  settings: Partial<OrderProtectionSettings>
): Promise<AdminOrderProtectionPayload> {
  const headers = await buildStaffAuthHeaders();
  const res = await fetch('/api/order-protection/admin/settings', {
    method: 'PUT',
    headers,
    body: JSON.stringify(settings),
  });
  return parseJsonOrThrow(res);
}

export async function forgiveCustomerPhoneApi(
  phone: string
): Promise<AdminOrderProtectionPayload> {
  const headers = await buildStaffAuthHeaders();
  const res = await fetch('/api/order-protection/admin/forgive', {
    method: 'POST',
    headers,
    body: JSON.stringify({ phone }),
  });
  return parseJsonOrThrow(res);
}

export async function setCustomerWhitelistApi(
  phone: string,
  whitelisted: boolean
): Promise<AdminOrderProtectionPayload> {
  const headers = await buildStaffAuthHeaders();
  const res = await fetch('/api/order-protection/admin/whitelist', {
    method: 'POST',
    headers,
    body: JSON.stringify({ phone, whitelisted }),
  });
  return parseJsonOrThrow(res);
}

export async function setManualCustomerRestrictionApi(
  phone: string,
  action: OrderProtectionAction | null,
  reason?: string
): Promise<AdminOrderProtectionPayload> {
  const headers = await buildStaffAuthHeaders();
  const res = await fetch('/api/order-protection/admin/manual-restrict', {
    method: 'POST',
    headers,
    body: JSON.stringify({ phone, action, reason: reason || '' }),
  });
  return parseJsonOrThrow(res);
}
