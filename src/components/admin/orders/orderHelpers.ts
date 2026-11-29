import type {
  Order,
  OrderStatus,
  CourierFraudReport,
  SiteSettings,
  UserRole,
  StaffUser,
  BlockedIpEntry,
} from '../../../types/index.ts';
import { getOrderSourceInfo } from '../../../utils/orderSourceTimeUtils';
import {
  findDuplicateOrderMatch,
  validateOrderStatusTransition,
  type OrderDuplicateMatchInfo,
} from '../../../utils/orderStatusMachine.ts';
import { normalizePhoneForCourier } from '../../../lib/courierFraudService.ts';

export type OrderDateRangePreset =
  | 'all'
  | 'today'
  | 'yesterday'
  | 'last_7_days'
  | 'last_30_days'
  | 'custom';

export type OrderTabId =
  | 'all'
  | 'pending'
  | 'follow_up'
  | 'confirmed'
  | 'processing'
  | 'ready_to_ship'
  | 'in_transit'
  | 'delivered'
  | 'hold'
  | 'cancelled'
  | 'spam'
  | 'returned'
  | 'failed_delivery';

export interface OrderStatusTabConfig {
  id: OrderTabId;
  label: string;
  labelBn: string;
  defaultStatus?: OrderStatus;
}

export const ORDER_STATUS_TABS: OrderStatusTabConfig[] = [
  { id: 'all', label: 'All', labelBn: 'সকল' },
  { id: 'pending', label: 'Pending', labelBn: 'পেন্ডিং', defaultStatus: 'Pending' },
  { id: 'follow_up', label: 'Follow Up', labelBn: 'ফলো আপ', defaultStatus: 'Follow Up' },
  { id: 'confirmed', label: 'Confirmed', labelBn: 'কনফার্মড', defaultStatus: 'Confirmed' },
  { id: 'processing', label: 'Processing', labelBn: 'প্রসেসিং', defaultStatus: 'Processing' },
  { id: 'ready_to_ship', label: 'Ready to Ship', labelBn: 'রেডি টু শিপ', defaultStatus: 'Ready to Ship' },
  { id: 'in_transit', label: 'In Transit', labelBn: 'ইন ট্রানজিট', defaultStatus: 'In Transit' },
  { id: 'delivered', label: 'Delivered', labelBn: 'ডেলিভার্ড', defaultStatus: 'Delivered' },
  { id: 'hold', label: 'Hold', labelBn: 'হোল্ড', defaultStatus: 'Hold' },
  { id: 'cancelled', label: 'Cancelled', labelBn: 'বাতিল', defaultStatus: 'Cancelled' },
  { id: 'spam', label: 'Spam', labelBn: 'স্প্যাম', defaultStatus: 'Spam' },
  { id: 'returned', label: 'Returned', labelBn: 'রিটার্নড', defaultStatus: 'Returned' },
  { id: 'failed_delivery', label: 'Failed Delivery', labelBn: 'ডেলিভারি ব্যর্থ', defaultStatus: 'Failed Delivery' },
];

export const SELECTABLE_ORDER_STATUSES: OrderStatus[] = [
  'Pending',
  'Follow Up',
  'Confirmed',
  'Processing',
  'Ready to Ship',
  'Packed',
  'In Transit',
  'Shipped',
  'Out for Delivery',
  'Delivered',
  'Completed',
  'Hold',
  'Cancelled',
  'Spam',
  'Returned',
  'Failed Delivery',
];

export const CRITICAL_STATUS_SET = new Set([
  'cancelled',
  'rejected',
  'spam',
  'fake order',
  'returned',
  'refunded',
  'failed delivery',
]);

export function isCriticalStatus(status: string): boolean {
  return CRITICAL_STATUS_SET.has((status || '').toLowerCase().trim());
}

export function validateStatusTransition(
  order: Order,
  nextStatus: OrderStatus,
  isSuperAdmin: boolean,
  role?: UserRole,
  isBn: boolean = true
): { allowed: boolean; reason?: string; requiresConfirmation: boolean } {
  const current = (order.orderStatus || (order as any).status || 'Pending').toLowerCase().trim();
  const target = (nextStatus || '').toLowerCase().trim();

  if ((current === 'spam' || current === 'fake order' || order.isFakeOrder) && !isSuperAdmin && target !== 'spam' && target !== 'fake order') {
    return {
      allowed: false,
      reason: isBn
        ? 'শুধুমাত্র সুপার অ্যাডমিন স্প্যাম / ভুয়া অর্ডার পুনরুদ্ধার করতে পারবেন।'
        : 'Only Super Admin can restore a Spam / Fake order.',
      requiresConfirmation: false,
    };
  }

  // Allow marking Spam / Fake Order from non-delivered states via list quick action
  if (target === 'spam' || target === 'fake order') {
    if (current === 'delivered' || current === 'completed') {
      return {
        allowed: false,
        reason: isBn
          ? 'ডেলিভার্ড অর্ডার স্প্যাম বা বাতিল করা যাবে না।'
          : 'Delivered orders cannot be changed to Cancelled or Spam.',
        requiresConfirmation: false,
      };
    }
    return { allowed: true, requiresConfirmation: current !== target };
  }

  // R10: Delegate all standard workflow transitions to the single state machine
  const check = validateOrderStatusTransition(order, nextStatus, {
    isSuperAdmin,
    isCorrectionOverride: false,
    canCancelOrder: true,
  });

  if (!check.allowed) {
    return {
      allowed: false,
      reason: (isBn ? check.reasonBn : check.reason) || check.reason,
      requiresConfirmation: false,
    };
  }

  return {
    allowed: true,
    requiresConfirmation: isCriticalStatus(nextStatus) && current !== target,
  };
}

export function getOrderTabBucket(order: Order | any): OrderTabId {
  if (!order) return 'pending';
  const raw = (order.orderStatus || order.status || 'Pending').toString().trim().toLowerCase();
  if (order.isFakeOrder || raw === 'spam' || raw === 'fake order' || raw === 'fake') return 'spam';
  if (raw === 'pending' || raw === 'payment verification' || raw === 'unconfirmed' || raw === 'incomplete') return 'pending';
  if (raw === 'follow up' || raw === 'followup' || raw === 'follow_up') return 'follow_up';
  if (raw === 'confirmed') return 'confirmed';
  if (raw === 'processing') return 'processing';
  if (raw === 'ready to ship' || raw === 'ready_to_ship' || raw === 'packed' || raw === 'picked') return 'ready_to_ship';
  if (raw === 'in transit' || raw === 'in_transit' || raw === 'shipped' || raw === 'out for delivery' || raw === 'out_for_delivery') return 'in_transit';
  if (raw === 'delivered' || raw === 'completed') return 'delivered';
  if (raw === 'hold' || raw === 'on hold' || raw === 'on_hold') return 'hold';
  if (raw === 'cancelled' || raw === 'canceled' || raw === 'rejected') return 'cancelled';
  if (raw === 'returned' || raw === 'refunded') return 'returned';
  if (raw === 'failed delivery' || raw === 'failed_delivery') return 'failed_delivery';
  return 'pending';
}

export function computeOrderStatusCounts(orders: Order[]): Record<OrderTabId, number> {
  const counts: Record<OrderTabId, number> = {
    all: orders.length,
    pending: 0,
    follow_up: 0,
    confirmed: 0,
    processing: 0,
    ready_to_ship: 0,
    in_transit: 0,
    delivered: 0,
    hold: 0,
    cancelled: 0,
    spam: 0,
    returned: 0,
    failed_delivery: 0,
  };

  for (const order of orders) {
    const bucket = getOrderTabBucket(order);
    counts[bucket] = (counts[bucket] || 0) + 1;
  }

  return counts;
}

export function getOrderStatusPillStyle(status: string): string {
  const s = (status || 'Pending').toLowerCase().trim();
  if (s === 'delivered' || s === 'completed') {
    return 'bg-emerald-50 text-emerald-700 border-emerald-200';
  }
  if (s === 'confirmed') {
    return 'bg-teal-50 text-teal-700 border-teal-200';
  }
  if (s === 'processing') {
    return 'bg-indigo-50 text-indigo-700 border-indigo-200';
  }
  if (s === 'ready to ship' || s === 'packed' || s === 'picked') {
    return 'bg-violet-50 text-violet-700 border-violet-200';
  }
  if (s === 'in transit' || s === 'shipped' || s === 'out for delivery' || s === 'out_for_delivery') {
    return 'bg-sky-50 text-sky-700 border-sky-200';
  }
  if (s === 'follow up') {
    return 'bg-blue-50 text-blue-700 border-blue-200';
  }
  if (s === 'hold') {
    return 'bg-amber-50 text-amber-800 border-amber-200';
  }
  if (s === 'pending' || s === 'payment verification' || s === 'incomplete') {
    return 'bg-orange-50 text-orange-700 border-orange-200';
  }
  if (s === 'cancelled' || s === 'rejected' || s === 'failed delivery') {
    return 'bg-rose-50 text-rose-700 border-rose-200';
  }
  if (s === 'spam' || s === 'fake order') {
    return 'bg-purple-50 text-purple-700 border-purple-200';
  }
  if (s === 'returned' || s === 'refunded') {
    return 'bg-slate-100 text-slate-700 border-slate-300';
  }
  return 'bg-slate-50 text-slate-700 border-slate-200';
}

export function resolveFulfillmentStatus(order: Order): { label: string; badgeClass: string } {
  const explicit = (order.fulfillmentStatus || '').trim();
  const os = (order.orderStatus || '').toLowerCase().trim();

  if (explicit) {
    const el = explicit.toLowerCase();
    if (el === 'fulfilled') return { label: 'Fulfilled', badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200' };
    if (el === 'shipped') return { label: 'Shipped', badgeClass: 'bg-sky-50 text-sky-700 border-sky-200' };
    if (el === 'packed') return { label: 'Packed', badgeClass: 'bg-violet-50 text-violet-700 border-violet-200' };
    if (el === 'returned') return { label: 'Returned', badgeClass: 'bg-rose-50 text-rose-700 border-rose-200' };
    if (el === 'failed') return { label: 'Failed', badgeClass: 'bg-rose-50 text-rose-700 border-rose-200' };
    return { label: explicit, badgeClass: 'bg-amber-50 text-amber-700 border-amber-200' };
  }

  if (os === 'delivered' || os === 'completed') {
    return { label: 'Fulfilled', badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200' };
  }
  if (os === 'in transit' || os === 'shipped' || os === 'out for delivery' || os === 'out_for_delivery') {
    return { label: 'In Transit', badgeClass: 'bg-sky-50 text-sky-700 border-sky-200' };
  }
  if (os === 'ready to ship' || os === 'packed' || os === 'picked') {
    return { label: 'Packed', badgeClass: 'bg-violet-50 text-violet-700 border-violet-200' };
  }
  if (os === 'returned' || os === 'refunded') {
    return { label: 'Returned', badgeClass: 'bg-rose-50 text-rose-700 border-rose-200' };
  }
  if (os === 'failed delivery') {
    return { label: 'Failed', badgeClass: 'bg-rose-50 text-rose-700 border-rose-200' };
  }
  if (os === 'processing') {
    return { label: 'Processing', badgeClass: 'bg-indigo-50 text-indigo-700 border-indigo-200' };
  }
  return { label: 'Unfulfilled', badgeClass: 'bg-slate-50 text-slate-600 border-slate-200' };
}

export function extractOrderAdNetwork(order: Order): { key: 'meta' | 'tiktok' | 'google' | 'organic'; label: string } {
  const attr = order.attribution || {};
  const ft = attr.firstTouch || {};
  const lt = attr.lastTouch || {};
  const src = String(order.adNetwork || lt.utm_source || ft.utm_source || '').toLowerCase();

  if (attr.fbclid || lt.fbclid || ft.fbclid || src.includes('facebook') || src.includes('meta') || src.includes('ig') || src.includes('instagram')) {
    return { key: 'meta', label: 'Meta Ads' };
  }
  if (attr.ttclid || lt.ttclid || ft.ttclid || src.includes('tiktok')) {
    return { key: 'tiktok', label: 'TikTok Ads' };
  }
  if (attr.gclid || lt.gclid || ft.gclid || src.includes('google')) {
    return { key: 'google', label: 'Google Ads' };
  }
  return { key: 'organic', label: 'Organic / Direct' };
}

export function normalizePhoneKey(phone?: string): string {
  const digits = String(phone || '').replace(/\D/g, '');
  if (digits.length >= 10) return digits.slice(-10);
  return digits;
}

export interface OrderDuplicateMaps {
  phoneCounts: Record<string, number>;
  ipCounts: Record<string, number>;
  orderDuplicates: Record<string, OrderDuplicateMatchInfo>;
}

export function computeDuplicateMaps(
  orders: Order[],
  settings?: SiteSettings | null
): OrderDuplicateMaps {
  const phoneCounts: Record<string, number> = {};
  const ipCounts: Record<string, number> = {};
  const orderDuplicates: Record<string, OrderDuplicateMatchInfo> = {};

  for (const o of orders) {
    const phoneKey = normalizePhoneKey(o.customerMobile || o.deliveryMobile || o.phone);
    if (phoneKey.length >= 8) {
      phoneCounts[phoneKey] = (phoneCounts[phoneKey] || 0) + 1;
    }
    const ip = String(o.customerIp || '').trim();
    if (ip && ip !== 'N/A' && ip !== 'unknown' && ip !== 'undefined') {
      ipCounts[ip] = (ipCounts[ip] || 0) + 1;
    }
  }

  for (const o of orders) {
    const phoneKey = normalizePhoneKey(o.customerMobile || o.deliveryMobile || o.phone);
    if (phoneKey.length >= 8 && (phoneCounts[phoneKey] || 0) > 1) {
      const match = findDuplicateOrderMatch(o, orders, settings);
      if (match) {
        orderDuplicates[o.id] = match;
      }
    }
  }

  return { phoneCounts, ipCounts, orderDuplicates };
}

export function scopeOrdersForStaff(
  orders: Order[],
  currentRole?: UserRole,
  currentStaff?: StaffUser | null
): Order[] {
  const isModeratorRole = currentRole === 'moderator' || currentStaff?.role === 'moderator';
  return (orders || []).filter((order) => {
    if (!order) return false;
    const isResellerOrder = Boolean(
      (order as any).resellerId ||
        (order as any).resellerStoreName ||
        (order as any).isResellerOrder ||
        (order.notes && order.notes.includes('[Dropship:'))
    );
    if (isResellerOrder) return false;

    if (isModeratorRole && currentStaff) {
      const bucket = getOrderTabBucket(order);
      const isMine =
        (order.handledByStaffId && order.handledByStaffId === currentStaff.id) ||
        (order.createdByStaffId && order.createdByStaffId === currentStaff.id) ||
        (order.handledByStaffName && order.handledByStaffName === currentStaff.name) ||
        (order.createdByStaffName && order.createdByStaffName === currentStaff.name);
      if (bucket !== 'pending' && !isMine) return false;
    }

    return true;
  });
}

export function filterOrdersByDate(
  orders: Order[],
  dateRange: OrderDateRangePreset = 'all',
  dateFrom: string = '',
  dateTo: string = ''
): Order[] {
  if (!dateRange || dateRange === 'all') return orders;

  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const endOfToday = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
    23,
    59,
    59,
    999
  ).getTime();

  let rangeStart = -Infinity;
  let rangeEnd = Infinity;

  if (dateRange === 'today') {
    rangeStart = startOfToday;
    rangeEnd = endOfToday;
  } else if (dateRange === 'yesterday') {
    rangeStart = startOfToday - 86_400_000;
    rangeEnd = startOfToday - 1;
  } else if (dateRange === 'last_7_days') {
    rangeStart = startOfToday - 6 * 86_400_000;
    rangeEnd = endOfToday;
  } else if (dateRange === 'last_30_days') {
    rangeStart = startOfToday - 29 * 86_400_000;
    rangeEnd = endOfToday;
  } else if (dateRange === 'custom') {
    if (dateFrom.trim()) {
      const parsed = new Date(`${dateFrom.trim()}T00:00:00`).getTime();
      if (Number.isFinite(parsed)) rangeStart = parsed;
    }
    if (dateTo.trim()) {
      const parsed = new Date(`${dateTo.trim()}T23:59:59.999`).getTime();
      if (Number.isFinite(parsed)) rangeEnd = parsed;
    }
    if (rangeStart === -Infinity && rangeEnd === Infinity) return orders;
  }

  return orders.filter((order) => {
    const ts = order?.createdAt ? new Date(order.createdAt).getTime() : NaN;
    if (!Number.isFinite(ts)) return false;
    return ts >= rangeStart && ts <= rangeEnd;
  });
}

export function compareOrderIds(a: Order, b: Order): number {
  const aKey = String(a?.siteOrderNumber || a?.id || '');
  const bKey = String(b?.siteOrderNumber || b?.id || '');
  return aKey.localeCompare(bKey, undefined, { numeric: true, sensitivity: 'base' });
}

export interface OrderRowRiskInfo {
  isNotable: boolean;
  isBlockedIp: boolean;
  isHighRiskFraud: boolean;
  isDuplicateIp: boolean;
  duplicateIpCount: number;
  reasonsBn: string[];
  reasonsEn: string[];
}

export function getOrderRiskInfo(
  order: Order,
  duplicateMaps: OrderDuplicateMaps,
  fraudReports: Record<string, CourierFraudReport>,
  fraudReportsByPhone: Record<string, CourierFraudReport> = {},
  blockedIpSet?: Set<string>
): OrderRowRiskInfo {
  const ip = String(order?.customerIp || '').trim();
  const hasRealIp = Boolean(ip && ip !== 'N/A' && ip !== 'unknown' && ip !== 'undefined' && ip !== 'null');
  const isBlockedIp =
    (order?.ipStatus || '').toLowerCase() === 'blocked' ||
    (hasRealIp && Boolean(blockedIpSet?.has(ip)));

  const phone = order?.deliveryMobile || order?.customerMobile || order?.phone || '';
  const normPhone = normalizePhoneForCourier(phone);
  const fraudRep =
    fraudReports[order.id] ||
    (normPhone ? fraudReportsByPhone[normPhone] : undefined) ||
    null;
  const riskLevel = (
    fraudRep?.riskLevel ||
    order?.courierCheckSummary?.riskLevel ||
    order?.courierCheckStatus ||
    'no_data'
  )
    .toString()
    .toLowerCase();
  const isHighRiskFraud = riskLevel === 'high_risk' || riskLevel === 'risky';

  const duplicateIpCount = hasRealIp ? duplicateMaps.ipCounts[ip] || 0 : 0;
  const isDuplicateIp = duplicateIpCount > 1;

  const reasonsBn: string[] = [];
  const reasonsEn: string[] = [];
  if (isBlockedIp) {
    reasonsBn.push(hasRealIp ? `ব্লকড আইপি (${ip})` : 'ব্লকড আইপি');
    reasonsEn.push(hasRealIp ? `Blocked IP (${ip})` : 'Blocked IP');
  }
  if (isHighRiskFraud) {
    const rate = fraudRep?.successRate ?? order?.courierCheckSummary?.successRate;
    reasonsBn.push(
      typeof rate === 'number'
        ? `উচ্চ রিটার্ন ঝুঁকি (সফলতা ${rate}%)`
        : 'উচ্চ কুরিয়ার রিটার্ন ঝুঁকি'
    );
    reasonsEn.push(
      typeof rate === 'number'
        ? `High return risk (${rate}% success)`
        : 'High courier return risk'
    );
  }
  if (isDuplicateIp) {
    reasonsBn.push(`একই আইপি (${ip}) থেকে ${duplicateIpCount}টি অর্ডার`);
    reasonsEn.push(`${duplicateIpCount} orders from same IP (${ip})`);
  }

  return {
    isNotable: isBlockedIp || isHighRiskFraud || isDuplicateIp,
    isBlockedIp,
    isHighRiskFraud,
    isDuplicateIp,
    duplicateIpCount,
    reasonsBn,
    reasonsEn,
  };
}

export interface OrderFiltersState {
  payment: string;
  channel: string;
  address: string;
  onlinePayment: string;
  adNetwork: string;
  siteUpdate: string;
  duplicates: string;
  orderCheck: string;
}

export const INITIAL_ORDER_FILTERS: OrderFiltersState = {
  payment: 'all',
  channel: 'all',
  address: 'all',
  onlinePayment: 'all',
  adNetwork: 'all',
  siteUpdate: 'all',
  duplicates: 'all',
  orderCheck: 'all',
};

export function applyOrderFilters(
  orders: Order[],
  tab: OrderTabId,
  searchQuery: string,
  filters: OrderFiltersState,
  duplicateMaps: OrderDuplicateMaps,
  fraudReports: Record<string, CourierFraudReport>,
  ipFilterOverride: string = 'all',
  fraudReportsByPhone: Record<string, CourierFraudReport> = {},
  blockedIps: BlockedIpEntry[] = []
): Order[] {
  const q = searchQuery.trim().toLowerCase();
  const qDigits = q.replace(/\D/g, '');
  const blockedIpSet = new Set(
    (blockedIps || [])
      .filter((entry) => entry && entry.status !== 'unblocked' && entry.ip)
      .map((entry) => String(entry.ip).trim())
  );

  return orders.filter((order) => {
    if (tab !== 'all' && getOrderTabBucket(order) !== tab) {
      return false;
    }

    if (q) {
      const itemsText = (order.items || [])
        .map((i) => `${i.productName || i.name || ''} ${i.sku || ''} ${i.variant || ''}`)
        .join(' ')
        .toLowerCase();
      const rawPhones = [order.customerMobile, order.deliveryMobile, order.phone];
      const normPhones = rawPhones
        .map((ph) => String(ph || '').replace(/\D/g, ''))
        .filter(Boolean);
      const totalNum = Number(order.totalAmount || 0);
      const haystack = [
        order.id,
        order.siteOrderNumber,
        order.courierOrderId,
        order.courierConsignmentId,
        order.courierTrackingCode,
        order.trackingNumber,
        order.customerName,
        order.deliveryName,
        order.customerMobile,
        order.deliveryMobile,
        order.phone,
        ...normPhones,
        order.customerEmail,
        order.customerIp,
        order.district,
        order.division,
        order.upazila,
        order.area,
        order.fullAddress,
        typeof order.deliveryAddress === 'string' ? order.deliveryAddress : '',
        typeof order.address === 'string' ? order.address : '',
        String(totalNum),
        totalNum.toLocaleString(),
        itemsText,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      const matchesText = haystack.includes(q);
      const matchesPhoneDigits = Boolean(
        qDigits.length >= 4 && normPhones.some((np) => np.includes(qDigits))
      );
      if (!matchesText && !matchesPhoneDigits) return false;
    }

    if (filters.payment !== 'all') {
      const selected = filters.payment.split(',').filter(Boolean);
      const pm = (order.paymentMethod || '').toLowerCase();
      const matched = selected.some((val) => {
        if (val === 'cod') return pm.includes('cash');
        if (val === 'bkash') return pm.includes('bkash');
        if (val === 'nagad') return pm.includes('nagad');
        if (val === 'rocket') return pm.includes('rocket');
        return pm.includes(val);
      });
      if (!matched) return false;
    }

    if (filters.channel !== 'all') {
      const selected = filters.channel.split(',').filter(Boolean);
      const srcInfo = getOrderSourceInfo(order);
      if (!selected.includes(srcInfo.sourceKey)) return false;
    }

    if (filters.address !== 'all') {
      const selected = filters.address.split(',').filter(Boolean);
      const div = (order.division || order.customerDivision || '').toLowerCase();
      const dist = (order.district || order.customerDistrict || '').toLowerCase();
      const fullAddr = String(order.fullAddress || order.deliveryAddress || order.address || '').trim();
      const isDhaka = div.includes('dhaka') || dist.includes('dhaka') || div.includes('ঢাকা') || dist.includes('ঢাকা');
      const matched = selected.some((val) => {
        if (val === 'dhaka') return isDhaka;
        if (val === 'outside_dhaka') return !isDhaka;
        if (val === 'incomplete') return fullAddr.length < 6;
        return false;
      });
      if (!matched) return false;
    }

    if (filters.onlinePayment !== 'all') {
      const selected = filters.onlinePayment.split(',').filter(Boolean);
      const ps = (order.paymentStatus || '').toLowerCase();
      const pm = (order.paymentMethod || '').toLowerCase();
      const isOnline = !pm.includes('cash');
      const matched = selected.some((val) => {
        if (val === 'paid') return ps === 'paid' || ps === 'verified';
        if (val === 'pending_verification') return ps.includes('pending') || ps.includes('submitted');
        if (val === 'unpaid') return ps !== 'paid' && ps !== 'verified';
        if (val === 'online_only') return isOnline;
        return false;
      });
      if (!matched) return false;
    }

    if (filters.adNetwork !== 'all') {
      const selected = filters.adNetwork.split(',').filter(Boolean);
      const net = extractOrderAdNetwork(order);
      if (!selected.includes(net.key)) return false;
    }

    if (filters.siteUpdate !== 'all') {
      const selected = filters.siteUpdate.split(',').filter(Boolean);
      const hasSync = Boolean(order.siteOrderNumber || order.courierOrderId || order.trackingNumber);
      const isEdited =
        Boolean(order.updatedAt && order.createdAt) &&
        new Date(order.updatedAt).getTime() - new Date(order.createdAt).getTime() > 60_000;
      const isInc = Boolean(order.isIncompleteOrder || (order.orderStatus || '').toLowerCase() === 'incomplete');
      const matched = selected.some((val) => {
        if (val === 'synced') return hasSync;
        if (val === 'edited') return isEdited;
        if (val === 'incomplete') return isInc;
        return false;
      });
      if (!matched) return false;
    }

    if (filters.duplicates !== 'all') {
      const selected = filters.duplicates.split(',').filter(Boolean);
      const ip = String(order.customerIp || '').trim();
      const isDupOrder = Boolean(duplicateMaps.orderDuplicates?.[order.id]);
      const isDupIp = Boolean(ip && (duplicateMaps.ipCounts[ip] || 0) > 1);
      const matched = selected.some((val) => {
        if (val === 'duplicate_phone') return isDupOrder;
        if (val === 'duplicate_ip') return isDupIp;
        if (val === 'any_duplicate') return isDupOrder || isDupIp;
        return false;
      });
      if (!matched) return false;
    }

    if (filters.orderCheck !== 'all') {
      const selected = filters.orderCheck.split(',').filter(Boolean);
      const phone = order.deliveryMobile || order.customerMobile || order.phone || '';
      const normPhone = normalizePhoneForCourier(phone);
      const rep =
        fraudReports[order.id] ||
        (normPhone ? fraudReportsByPhone[normPhone] : undefined) ||
        undefined;
      const risk = (rep?.riskLevel || order.courierCheckSummary?.riskLevel || order.courierCheckStatus || 'no_data').toLowerCase();
      const ip = String(order.customerIp || '').trim();
      const isBlockedIp =
        (order.ipStatus || 'active').toLowerCase() === 'blocked' ||
        (Boolean(ip) && blockedIpSet.has(ip));
      const matched = selected.some((val) => {
        if (val === 'safe') return risk === 'safe' || risk === 'verified';
        if (val === 'moderate') return risk === 'moderate';
        if (val === 'high_risk') return risk === 'high_risk' || risk === 'risky';
        if (val === 'no_data') return risk === 'no_data' || (!rep && !order.courierCheckSummary);
        if (val === 'ip_blocked') return isBlockedIp;
        return false;
      });
      if (!matched) return false;
    }

    if (ipFilterOverride !== 'all') {
      const ip = String(order.customerIp || '').trim();
      const isBlockedIp =
        (order.ipStatus || 'Active').toLowerCase() === 'blocked' ||
        (Boolean(ip) && blockedIpSet.has(ip));
      if (ipFilterOverride === 'blocked' && !isBlockedIp) return false;
      if (ipFilterOverride === 'active' && isBlockedIp) return false;
    }

    return true;
  });
}

export type OrderColumnId =
  | 'order_number'
  | 'customer'
  | 'delivery_address'
  | 'courier_check'
  | 'courier'
  | 'tracking_number'
  | 'products'
  | 'payment_method'
  | 'total_amount'
  | 'payment_status'
  | 'order_status'
  | 'assignee'
  | 'fulfillment_status'
  | 'actions';

export interface OrderColumnDef {
  id: OrderColumnId;
  label: string;
  essential?: boolean;
}

export const ESSENTIAL_ORDER_COLUMNS: OrderColumnId[] = [
  'order_number',
  'customer',
  'products',
  'actions',
];

export const ORDER_COLUMNS: OrderColumnDef[] = [
  { id: 'order_number', label: 'Order ID & Date', essential: true },
  { id: 'customer', label: 'Customer', essential: true },
  { id: 'delivery_address', label: 'Delivery Address' },
  { id: 'courier_check', label: 'Courier Check' },
  { id: 'courier', label: 'Courier' },
  { id: 'tracking_number', label: 'Tracking ID' },
  { id: 'products', label: 'Product', essential: true },
  { id: 'payment_method', label: 'Payment Method' },
  { id: 'total_amount', label: 'Total Amount' },
  { id: 'payment_status', label: 'Payment Status' },
  { id: 'order_status', label: 'Order Status' },
  { id: 'assignee', label: 'Assign Staff' },
  { id: 'fulfillment_status', label: 'Fulfillment' },
  { id: 'actions', label: 'Action', essential: true },
];

export const ORDER_COLUMNS_MAP: Record<OrderColumnId, OrderColumnDef> = ORDER_COLUMNS.reduce(
  (acc, col) => {
    acc[col.id] = col;
    return acc;
  },
  {} as Record<OrderColumnId, OrderColumnDef>
);

export const DEFAULT_ORDER_COLUMN_ORDER: OrderColumnId[] = ORDER_COLUMNS.map((c) => c.id);

export const ORDER_COLUMN_LAYOUT_VERSION = 2;

export const DEFAULT_HIDDEN_ORDER_COLUMNS: OrderColumnId[] = [
  'courier_check',
  'courier',
  'tracking_number',
  'assignee',
];

export const DEFAULT_VISIBLE_ORDER_COLUMNS: OrderColumnId[] = DEFAULT_ORDER_COLUMN_ORDER.filter(
  (id) => !DEFAULT_HIDDEN_ORDER_COLUMNS.includes(id)
);

export interface OrderColumnLayout {
  order: OrderColumnId[];
  hidden: OrderColumnId[];
  layoutVersion?: number;
}

export const DEFAULT_ORDER_COLUMN_LAYOUT: OrderColumnLayout = {
  order: [...DEFAULT_ORDER_COLUMN_ORDER],
  hidden: [...DEFAULT_HIDDEN_ORDER_COLUMNS],
  layoutVersion: ORDER_COLUMN_LAYOUT_VERSION,
};

const LEGACY_COLUMN_ALIAS_MAP: Record<string, OrderColumnId> = {
  order: 'order_number',
  order_id: 'order_number',
  'order id': 'order_number',
  customer: 'customer',
  delivery_address: 'delivery_address',
  'delivery address': 'delivery_address',
  courier_check: 'courier_check',
  'courier check': 'courier_check',
  cod_check: 'courier_check',
  'cod check': 'courier_check',
  courier: 'courier',
  tracking_number: 'tracking_number',
  tracking_id: 'tracking_number',
  'tracking id': 'tracking_number',
  product: 'products',
  products: 'products',
  payment_method: 'payment_method',
  'payment method': 'payment_method',
  total_amount: 'total_amount',
  'total amount': 'total_amount',
  payment_status: 'payment_status',
  'payment status': 'payment_status',
  order_status: 'order_status',
  'order status': 'order_status',
  assignee: 'assignee',
  assign_staff: 'assignee',
  'assign staff': 'assignee',
  'oc / assignee': 'assignee',
  oc_assignee: 'assignee',
  fulfillment: 'fulfillment_status',
  fulfillment_status: 'fulfillment_status',
  'fulfillment status': 'fulfillment_status',
  action: 'actions',
  actions: 'actions',
};

function normalizeOrderColumnId(rawId: unknown, validIds: Set<OrderColumnId>): OrderColumnId | null {
  if (typeof rawId !== 'string') return null;
  const trimmed = rawId.trim();
  if (!trimmed) return null;
  if (validIds.has(trimmed as OrderColumnId)) {
    return trimmed as OrderColumnId;
  }
  const normalizedKey = trimmed.toLowerCase();
  if (normalizedKey === 'channel' || normalizedKey === 'order_date' || normalizedKey === 'order date') {
    return null;
  }
  const mapped = LEGACY_COLUMN_ALIAS_MAP[normalizedKey];
  return mapped && validIds.has(mapped) ? mapped : null;
}

export function sanitizeOrderColumnLayout(raw: unknown): OrderColumnLayout {
  const validIds = new Set<OrderColumnId>(DEFAULT_ORDER_COLUMN_ORDER);
  const essentialSet = new Set<OrderColumnId>(ESSENTIAL_ORDER_COLUMNS);

  if (Array.isArray(raw)) {
    const visibleSet = new Set<OrderColumnId>([
      ...raw
        .map((id) => normalizeOrderColumnId(id, validIds))
        .filter((id): id is OrderColumnId => id !== null),
      ...ESSENTIAL_ORDER_COLUMNS,
    ]);
    return {
      order: [...DEFAULT_ORDER_COLUMN_ORDER],
      hidden: DEFAULT_ORDER_COLUMN_ORDER.filter((id) => !visibleSet.has(id) && !essentialSet.has(id)),
      layoutVersion: ORDER_COLUMN_LAYOUT_VERSION,
    };
  }

  if (!raw || typeof raw !== 'object') {
    return {
      order: [...DEFAULT_ORDER_COLUMN_ORDER],
      hidden: [...DEFAULT_HIDDEN_ORDER_COLUMNS],
      layoutVersion: ORDER_COLUMN_LAYOUT_VERSION,
    };
  }

  const obj = raw as { order?: unknown; hidden?: unknown; layoutVersion?: unknown };
  const rawOrder = Array.isArray(obj.order) ? obj.order : [];
  const seen = new Set<OrderColumnId>();
  const order: OrderColumnId[] = [];

  for (const item of rawOrder) {
    const normalized = normalizeOrderColumnId(item, validIds);
    if (normalized && !seen.has(normalized)) {
      seen.add(normalized);
      order.push(normalized);
    }
  }
  // Append any missing columns in their default order
  for (const id of DEFAULT_ORDER_COLUMN_ORDER) {
    if (!seen.has(id)) {
      seen.add(id);
      order.push(id);
    }
  }

  const isCurrentVersion =
    typeof obj.layoutVersion === 'number' && obj.layoutVersion >= ORDER_COLUMN_LAYOUT_VERSION;

  const hiddenSet = new Set<OrderColumnId>();
  if (!isCurrentVersion) {
    // Migrate pre-v2 saved preferences to the slimmer default hidden columns
    for (const defHidden of DEFAULT_HIDDEN_ORDER_COLUMNS) {
      if (!essentialSet.has(defHidden)) hiddenSet.add(defHidden);
    }
  } else {
    const rawHidden = Array.isArray(obj.hidden) ? obj.hidden : [];
    for (const item of rawHidden) {
      const normalized = normalizeOrderColumnId(item, validIds);
      if (normalized && !essentialSet.has(normalized)) {
        hiddenSet.add(normalized);
      }
    }
  }

  return {
    order,
    hidden: Array.from(hiddenSet),
    layoutVersion: ORDER_COLUMN_LAYOUT_VERSION,
  };
}

export function getOrderedVisibleColumns(layout: OrderColumnLayout): OrderColumnId[] {
  const hiddenSet = new Set<OrderColumnId>(layout.hidden);
  const essentialSet = new Set<OrderColumnId>(ESSENTIAL_ORDER_COLUMNS);
  return layout.order.filter((id) => essentialSet.has(id) || !hiddenSet.has(id));
}

export function reorderColumnList(
  order: OrderColumnId[],
  fromIndex: number,
  toIndex: number
): OrderColumnId[] {
  if (
    fromIndex === toIndex ||
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= order.length ||
    toIndex >= order.length
  ) {
    return order;
  }
  const next = [...order];
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return next;
}

export function sanitizeVisibleOrderColumns(cols: unknown): OrderColumnId[] {
  const validIds = new Set(ORDER_COLUMNS.map((c) => c.id));
  const rawList = Array.isArray(cols)
    ? cols
        .map((id) => normalizeOrderColumnId(id, validIds))
        .filter((id): id is OrderColumnId => id !== null)
    : [...DEFAULT_VISIBLE_ORDER_COLUMNS];

  const merged = new Set<OrderColumnId>([...rawList, ...ESSENTIAL_ORDER_COLUMNS]);
  return ORDER_COLUMNS.map((c) => c.id).filter((id) => merged.has(id));
}

export function getStaffInitials(name?: string): string {
  const clean = (name || '').trim();
  if (!clean) return '—';
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] || ''}${parts[1][0] || ''}`.toUpperCase();
}

export function formatRelativeAge(dateStr?: string, isBn: boolean = false): string {
  if (!dateStr) return isBn ? 'অজানা' : 'Unknown';
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return dateStr;
  const diffMs = Math.max(0, Date.now() - d.getTime());
  const secs = Math.floor(diffMs / 1000);
  const mins = Math.floor(secs / 60);
  const hours = Math.floor(mins / 60);
  const days = Math.floor(hours / 24);

  if (secs < 45) return isBn ? 'এইমাত্র' : 'Just now';
  if (mins < 60) return isBn ? `${mins} মিনিট আগে` : `${mins} ${mins === 1 ? 'min' : 'mins'} ago`;
  if (hours < 24) return isBn ? `${hours} ঘণ্টা আগে` : `${hours} ${hours === 1 ? 'hour' : 'hours'} ago`;
  if (days < 30) return isBn ? `${days} দিন আগে` : `${days} ${days === 1 ? 'day' : 'days'} ago`;
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

export function formatExactDateTime(dateStr?: string): string {
  if (!dateStr) return '—';
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return dateStr;
  return d.toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function exportOrdersToCsv(orders: Order[], filenamePrefix = 'kenax-orders'): void {
  const headers = [
    'Order ID',
    'Created At',
    'Customer Name',
    'Customer Phone',
    'Products',
    'Total Amount (BDT)',
    'Payment Method',
    'Payment Status',
    'Assignee',
    'Order Status',
    'Fulfillment Status',
    'Courier',
    'Tracking Number',
    'Delivery Address',
    'Channel',
  ];

  const escapeCell = (val: unknown) => {
    const str = String(val ?? '').replace(/"/g, '""');
    return `"${str}"`;
  };

  const rows = orders.map((o) => {
    const productsSummary = (o.items || [])
      .map((i) => `${i.productName || i.name || 'Item'} (x${i.quantity || 1})`)
      .join('; ');
    const srcInfo = getOrderSourceInfo(o);
    const fulfillment = resolveFulfillmentStatus(o);
    const addressText = o.fullAddress || o.deliveryAddress || `${o.district || ''} ${o.division || ''}`.trim();

    return [
      o.id,
      formatExactDateTime(o.createdAt),
      o.deliveryName || o.customerName || '',
      o.deliveryMobile || o.customerMobile || o.phone || '',
      productsSummary,
      o.totalAmount || 0,
      o.paymentMethod || '',
      o.paymentStatus || '',
      o.handledByStaffName || 'Unassigned',
      o.orderStatus || 'Pending',
      fulfillment.label,
      o.courierName || '',
      o.trackingNumber || '',
      addressText,
      srcInfo.shortLabelEn,
    ]
      .map(escapeCell)
      .join(',');
  });

  const csvContent = [headers.map(escapeCell).join(','), ...rows].join('\n');
  const blob = new Blob(['\uFEFF' + csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${filenamePrefix}-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function isSameCourierFraudReport(
  a?: CourierFraudReport,
  b?: CourierFraudReport
): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.phone === b.phone &&
    a.riskLevel === b.riskLevel &&
    a.totalOrders === b.totalOrders &&
    a.deliveredOrders === b.deliveredOrders &&
    a.cancelledOrders === b.cancelledOrders &&
    a.returnedOrders === b.returnedOrders &&
    a.successRate === b.successRate &&
    a.checkedAt === b.checkedAt &&
    a.courierSource === b.courierSource &&
    a.riskReason === b.riskReason
  );
}

export function mergeFraudReportMapIfChanged(
  prev: Record<string, CourierFraudReport>,
  patch: Record<string, CourierFraudReport>
): Record<string, CourierFraudReport> {
  const entries = Object.entries(patch);
  if (entries.length === 0) return prev;
  let hasChange = false;
  for (const [key, value] of entries) {
    if (!isSameCourierFraudReport(prev[key], value)) {
      hasChange = true;
      break;
    }
  }
  if (!hasChange) return prev;
  return { ...prev, ...patch };
}

export function pruneOrderSelectionIfChanged(
  prev: string[],
  validOrderIds: Set<string>
): string[] {
  if (prev.length === 0) return prev;
  const next = prev.filter((id) => validOrderIds.has(id));
  return next.length === prev.length ? prev : next;
}

