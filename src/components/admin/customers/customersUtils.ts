import type {
  CustomerManualTag,
  CustomerRecord,
  NewsletterSubscriber,
  Order,
} from '../../../types';
import { deduplicateOrdersById } from '../../../utils/salesAnalytics';
import { toBnDigits } from '../../../utils/inventoryEngine';
import {
  getOrderPrimaryPhone,
  normalizeCustomerEmail,
  normalizeCustomerPhone,
  type ResolvedCustomerIdentity,
} from './customerIdentityEngine';

// ---------------------------------------------------------------------------
// Palette Constants (Deep Teal / Marigold / Warm Ivory + Muted Status Tones)
// ---------------------------------------------------------------------------
export const CUSTOMERS_PALETTE = {
  teal: '#0F766E',
  tealMuted: '#14B8A6',
  marigold: '#F2A007',
  ivory: '#FFF9EC',
  slate: '#64748B',
  slateDark: '#1E293B',
  greenMuted: '#15803D',
  amberMuted: '#B45309',
  redMuted: '#B91C1C',
};

// ---------------------------------------------------------------------------
// Filter & Sort Types
// ---------------------------------------------------------------------------
export type CustomerChipFilter = 'all' | 'registered' | 'guest' | 'subscribers';
export type CustomerSortBy =
  | 'recent_desc'
  | 'spent_desc'
  | 'spent_asc'
  | 'registered_desc'
  | 'registered_asc';
export type CustomerDateRange = 'all' | '30d' | '90d' | 'custom';
export type CustomerSpecialFilter =
  | 'all'
  | 'ordered'
  | 'wishlist'
  | 'dormant_60'
  | 'dormant_90'
  | 'blocked';
export type CustomerTagFilter = 'all' | 'vip' | 'regular' | 'caution';
export type CsvExportScope = 'filtered' | 'all' | 'registered' | 'subscribers';

export const CUSTOMER_SORT_OPTIONS: Array<{
  value: CustomerSortBy;
  bn: string;
  en: string;
}> = [
  { value: 'recent_desc', bn: 'সাম্প্রতিক কার্যক্রম', en: 'Recent Activity' },
  { value: 'spent_desc', bn: 'বেশি ক্রয়মূল্য প্রথমে', en: 'Total Spent (High → Low)' },
  { value: 'spent_asc', bn: 'কম ক্রয়মূল্য প্রথমে', en: 'Total Spent (Low → High)' },
  { value: 'registered_desc', bn: 'নতুন নিবন্ধন প্রথমে', en: 'Registered Date (Newest)' },
  { value: 'registered_asc', bn: 'পুরাতন নিবন্ধন প্রথমে', en: 'Registered Date (Oldest)' },
];

export const CUSTOMER_DATE_PRESETS: Array<{
  value: CustomerDateRange;
  bn: string;
  en: string;
}> = [
  { value: 'all', bn: 'সব সময়', en: 'All Time' },
  { value: '30d', bn: 'গত ৩০ দিন', en: 'Last 30 Days' },
  { value: '90d', bn: 'গত ৯০ দিন', en: 'Last 90 Days' },
  { value: 'custom', bn: 'কাস্টম তারিখ', en: 'Custom Range' },
];

export const CUSTOMER_MANUAL_TAGS: Array<{
  value: CustomerManualTag;
  bn: string;
  en: string;
  badgeClass: string;
  chipClass: string;
}> = [
  {
    value: 'vip',
    bn: 'VIP',
    en: 'VIP',
    badgeClass: 'bg-[#FFF5D6] text-[#9A6300] border-[#F2A007]/40',
    chipClass: 'bg-[#F2A007] text-white border-[#F2A007]',
  },
  {
    value: 'regular',
    bn: 'নিয়মিত',
    en: 'Regular',
    badgeClass: 'bg-teal-50 text-[#0F766E] border-teal-200',
    chipClass: 'bg-[#0F766E] text-white border-[#0F766E]',
  },
  {
    value: 'caution',
    bn: 'সতর্ক',
    en: 'Caution',
    badgeClass: 'bg-red-50 text-[#B91C1C] border-red-200',
    chipClass: 'bg-[#B91C1C] text-white border-[#B91C1C]',
  },
];

const DHAKA_TZ = 'Asia/Dhaka';

// Exact test-order rules matching AdminMyDashboard.tsx
const TEST_ORDER_PATTERN =
  /\b(test|testing|demo|verify|verification|audit|qa|sample|dummy|fake|check)\b|টেস্ট|পরীক্ষা|ভেরিফিকেশন|ডেমো/i;

const DUMMY_PHONES = new Set([
  '01700000000',
  '01800000000',
  '01900000000',
  '01600000000',
  '01500000000',
  '01300000000',
  '01400000000',
  '01111111111',
  '01234567890',
  '01000000000',
  '00000000000',
]);

// ---------------------------------------------------------------------------
// Formatting Helpers (Bangla-first digits & dates)
// ---------------------------------------------------------------------------
export function formatCustNum(value: number, isBn: boolean): string {
  const safe = Number.isFinite(value) ? Math.round(value) : 0;
  const formatted = safe.toLocaleString('en-US');
  return isBn ? toBnDigits(formatted) : formatted;
}

export function formatCustTaka(value: number, isBn: boolean): string {
  const safe = Number.isFinite(value) ? Math.round(value) : 0;
  const formatted = Math.abs(safe).toLocaleString('en-US');
  const numText = isBn ? toBnDigits(formatted) : formatted;
  return `${safe < 0 ? '-' : ''}৳${numText}`;
}

export function formatCustDate(iso: string | null | undefined, isBn: boolean): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  try {
    return new Intl.DateTimeFormat(isBn ? 'bn-BD' : 'en-GB', {
      timeZone: DHAKA_TZ,
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    }).format(d);
  } catch {
    const raw = d.toISOString().slice(0, 10);
    return isBn ? toBnDigits(raw) : raw;
  }
}

export function formatCustDateTime(iso: string | null | undefined, isBn: boolean): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  try {
    return new Intl.DateTimeFormat(isBn ? 'bn-BD' : 'en-GB', {
      timeZone: DHAKA_TZ,
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(d);
  } catch {
    const raw = d.toISOString().slice(0, 16).replace('T', ' ');
    return isBn ? toBnDigits(raw) : raw;
  }
}

export function parseIsoMs(iso?: string | null): number {
  if (!iso) return 0;
  const ms = new Date(iso).getTime();
  return Number.isFinite(ms) ? ms : 0;
}

export function getDhakaDayKey(ms: number): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: DHAKA_TZ,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date(ms));
  } catch {
    return new Date(ms).toISOString().slice(0, 10);
  }
}

// ---------------------------------------------------------------------------
// Fix 3: Strict Phone Masking (First 3 + •••••• + Last 2 e.g. 017••••••00)
// ---------------------------------------------------------------------------
export function maskCustomerPhone(raw?: string | null): string {
  const cleaned = String(raw || '').trim();
  if (!cleaned) return '—';
  const normalized = normalizeCustomerPhone(cleaned);
  const digits = normalized || cleaned.replace(/\D/g, '');
  if (!digits) return '—';
  if (digits.length >= 7) {
    return `${digits.slice(0, 3)}••••••${digits.slice(-2)}`;
  }
  if (digits.length >= 4) {
    return `${digits.slice(0, 2)}••••${digits.slice(-1)}`;
  }
  return '••••••';
}

export function getWhatsAppLink(rawPhone?: string | null): string | null {
  const norm = normalizeCustomerPhone(rawPhone);
  if (!norm) return null;
  const waDigits = /^01[3-9]\d{8}$/.test(norm) ? `88${norm}` : norm;
  return `https://wa.me/${waDigits}`;
}

export function getCallLink(rawPhone?: string | null): string | null {
  const norm = normalizeCustomerPhone(rawPhone);
  if (!norm) return null;
  return `tel:${norm}`;
}

// ---------------------------------------------------------------------------
// Fix 4: Test Data Detection (Exact AdminMyDashboard Rules)
// ---------------------------------------------------------------------------
export function isTestOrderRecord(order: Order): boolean {
  if (!order) return false;
  const anyOrder = order as unknown as Record<string, unknown>;
  if (
    anyOrder.isTestOrder === true ||
    anyOrder.isTest === true ||
    anyOrder.isVerificationOrder === true
  ) {
    return true;
  }

  const rawPhone = String(
    order.deliveryMobile || order.customerMobile || order.customerPhone || order.phone || ''
  ).replace(/\D/g, '');
  const normPhone = normalizeCustomerPhone(rawPhone);
  if (
    (rawPhone && DUMMY_PHONES.has(rawPhone)) ||
    (normPhone && DUMMY_PHONES.has(normPhone))
  ) {
    return true;
  }

  const haystack = [
    order.id,
    order.customerName,
    order.deliveryName,
    order.customerEmail,
    order.deliveryAddress,
    order.fullAddress,
    order.notes,
    order.adminNotes,
    anyOrder.orderNote,
    anyOrder.adminNote,
  ]
    .filter(Boolean)
    .join(' ');

  return TEST_ORDER_PATTERN.test(haystack);
}

export function isTestCustomerIdentity(idn: ResolvedCustomerIdentity): boolean {
  if (!idn) return false;
  if (idn.allPhones.some((p) => DUMMY_PHONES.has(p))) return true;

  const hasRecordFlagOrPattern = idn.accountRecords.some((acc) => {
    const anyAcc = acc as unknown as Record<string, unknown>;
    if (anyAcc.isTest === true || anyAcc.isTestCustomer === true || anyAcc.isVerification === true) {
      return true;
    }
    const text = [acc.id, acc.name, acc.email, acc.blockReason].filter(Boolean).join(' ');
    return TEST_ORDER_PATTERN.test(text);
  });
  if (hasRecordFlagOrPattern) return true;

  if (idn.namesUsed.some((n) => TEST_ORDER_PATTERN.test(n))) return true;
  if (idn.email && TEST_ORDER_PATTERN.test(idn.email)) return true;

  if (idn.orders.length > 0 && idn.orders.every(isTestOrderRecord)) {
    return true;
  }

  return false;
}

// ---------------------------------------------------------------------------
// Fix 2: Order-to-Customer Reconciliation
// ---------------------------------------------------------------------------
export function computeUnlinkedOrdersCount(
  customers: CustomerRecord[],
  orders: Order[],
  excludeTest: boolean
): number {
  const realCustomers = (customers || []).filter(
    (c) => Boolean(c && c.id && !c.id.startsWith('staff-cust-'))
  );
  const custIds = new Set(realCustomers.map((c) => c.id));
  const custPhones = new Set(
    realCustomers.map((c) => normalizeCustomerPhone(c.mobile || c.phone)).filter(Boolean)
  );
  const custEmails = new Set(
    realCustomers.map((c) => normalizeCustomerEmail(c.email)).filter(Boolean)
  );

  const uniqueOrders = deduplicateOrdersById(orders || []);
  let unlinked = 0;

  for (const order of uniqueOrders) {
    if (excludeTest && isTestOrderRecord(order)) continue;
    const cid = String(order.customerId || '').trim();
    const oPhone = getOrderPrimaryPhone(order);
    const oEmail = normalizeCustomerEmail(order.customerEmail);

    const hasLinkedId = Boolean(cid && cid !== 'cust-guest' && custIds.has(cid));
    const hasLinkedPhone = Boolean(oPhone && custPhones.has(oPhone));
    const hasLinkedEmail = Boolean(oEmail && custEmails.has(oEmail));

    if (!hasLinkedId && !hasLinkedPhone && !hasLinkedEmail) {
      unlinked += 1;
    }
  }

  return unlinked;
}

// ---------------------------------------------------------------------------
// Customer Record Metric Accessors & Improvements
// ---------------------------------------------------------------------------
export function getIdentityOrdersCount(idn: ResolvedCustomerIdentity): number {
  if (idn.orders.length > 0) return idn.orders.length;
  return Math.max(0, Number(idn.primaryAccount?.totalOrders) || 0);
}

export function getIdentityNetSpend(idn: ResolvedCustomerIdentity): number {
  if (idn.orders.length > 0) {
    return idn.orders.reduce((sum, o) => {
      const s = String(o.orderStatus || (o as any).status || '').toLowerCase();
      if (s.includes('cancel') || s.includes('return') || s.includes('lost') || s.includes('damage')) {
        return sum;
      }
      return sum + Math.max(0, Number(o.totalAmount) || 0);
    }, 0);
  }
  return Math.max(0, Number(idn.primaryAccount?.totalSpent) || 0);
}

export function getIdentityWishlistCount(idn: ResolvedCustomerIdentity): number {
  if (idn.wishlistCount > 0) return idn.wishlistCount;
  const seen = new Set<string>();
  idn.accountRecords.forEach((acc) => {
    (acc.wishlist || []).forEach((w: any) => {
      const wid = typeof w === 'string' ? w : w?.id;
      if (wid) seen.add(wid);
    });
  });
  return seen.size;
}

export function getIdentityRegisteredDateIso(idn: ResolvedCustomerIdentity): string | null {
  return idn.accountCreatedAt || idn.firstOrderDate || idn.lastOrderDate || null;
}

export function getIdentityLastOrderIso(idn: ResolvedCustomerIdentity): string | null {
  if (idn.lastOrderDate) return idn.lastOrderDate;
  if (getIdentityOrdersCount(idn) > 0 && idn.primaryAccount?.lastOrderDate) {
    return idn.primaryAccount.lastOrderDate;
  }
  return null;
}

export function isIdentityCompleteContact(idn: ResolvedCustomerIdentity): boolean {
  const realEmail = normalizeCustomerEmail(idn.email);
  const isPlaceholderEmail = realEmail === 'customer@kenaxbd.com';
  return Boolean(idn.primaryPhone && realEmail && !isPlaceholderEmail && idn.primaryAddress);
}

export function getIdentityManualTag(idn: ResolvedCustomerIdentity): CustomerManualTag | null {
  for (const acc of idn.accountRecords) {
    if (acc.manualTag === 'vip' || acc.manualTag === 'regular' || acc.manualTag === 'caution') {
      return acc.manualTag;
    }
  }
  return null;
}

export function buildDuplicatePhoneSet(customers: CustomerRecord[]): Set<string> {
  const counts = new Map<string, number>();
  for (const c of customers || []) {
    if (!c || !c.id || c.id.startsWith('staff-cust-')) continue;
    const norm = normalizeCustomerPhone(c.mobile || c.phone);
    if (!norm) continue;
    counts.set(norm, (counts.get(norm) || 0) + 1);
  }
  const dupes = new Set<string>();
  counts.forEach((cnt, phone) => {
    if (cnt >= 2) dupes.add(phone);
  });
  return dupes;
}

export function isIdentityDuplicatePhone(
  idn: ResolvedCustomerIdentity,
  duplicatePhoneSet: Set<string>
): boolean {
  if (idn.accountRecords.length >= 2) return true;
  return idn.allPhones.some((p) => duplicatePhoneSet.has(p));
}

export function isIdentityDormant(
  idn: ResolvedCustomerIdentity,
  days: 60 | 90,
  nowMs = Date.now()
): boolean {
  const orderCount = getIdentityOrdersCount(idn);
  if (orderCount <= 0) return false;
  const lastIso = getIdentityLastOrderIso(idn);
  const lastMs = parseIsoMs(lastIso);
  if (lastMs <= 0) return false;
  return nowMs - lastMs >= days * 24 * 60 * 60 * 1000;
}

// ---------------------------------------------------------------------------
// Date Range & Sorting
// ---------------------------------------------------------------------------
export function matchesIdentityDateRange(
  idn: ResolvedCustomerIdentity,
  range: CustomerDateRange,
  customStart: string,
  customEnd: string,
  nowMs = Date.now()
): boolean {
  if (range === 'all') return true;
  const dateIso = getIdentityRegisteredDateIso(idn);
  const ts = parseIsoMs(dateIso);
  if (ts <= 0) return false;

  if (range === '30d') {
    return ts >= nowMs - 30 * 24 * 60 * 60 * 1000;
  }
  if (range === '90d') {
    return ts >= nowMs - 90 * 24 * 60 * 60 * 1000;
  }
  if (range === 'custom') {
    const dayKey = getDhakaDayKey(ts);
    if (customStart && dayKey < customStart) return false;
    if (customEnd && dayKey > customEnd) return false;
    return true;
  }
  return true;
}

export function sortIdentities(
  list: ResolvedCustomerIdentity[],
  sortBy: CustomerSortBy
): ResolvedCustomerIdentity[] {
  const copy = [...list];
  copy.sort((a, b) => {
    if (sortBy === 'spent_desc') {
      return getIdentityNetSpend(b) - getIdentityNetSpend(a) || getIdentityOrdersCount(b) - getIdentityOrdersCount(a);
    }
    if (sortBy === 'spent_asc') {
      return getIdentityNetSpend(a) - getIdentityNetSpend(b) || getIdentityOrdersCount(a) - getIdentityOrdersCount(b);
    }
    if (sortBy === 'registered_desc') {
      return parseIsoMs(getIdentityRegisteredDateIso(b)) - parseIsoMs(getIdentityRegisteredDateIso(a));
    }
    if (sortBy === 'registered_asc') {
      return parseIsoMs(getIdentityRegisteredDateIso(a)) - parseIsoMs(getIdentityRegisteredDateIso(b));
    }
    // Default recent_desc
    const tsA = Math.max(parseIsoMs(getIdentityLastOrderIso(a)), parseIsoMs(getIdentityRegisteredDateIso(a)));
    const tsB = Math.max(parseIsoMs(getIdentityLastOrderIso(b)), parseIsoMs(getIdentityRegisteredDateIso(b)));
    return tsB - tsA || getIdentityOrdersCount(b) - getIdentityOrdersCount(a);
  });
  return copy;
}

// ---------------------------------------------------------------------------
// Chart Builders (C1, C2, C3)
// ---------------------------------------------------------------------------
export interface RegistrationTrendPoint {
  key: string;
  label: string;
  count: number;
}

export function buildRegistrationTrend(
  identities: ResolvedCustomerIdentity[],
  isBn: boolean
): RegistrationTrendPoint[] {
  const dated = identities
    .map((idn) => ({
      ts: parseIsoMs(getIdentityRegisteredDateIso(idn)),
    }))
    .filter((item) => item.ts > 0)
    .sort((a, b) => a.ts - b.ts);

  if (dated.length === 0) return [];

  const spanDays = (dated[dated.length - 1].ts - dated[0].ts) / (24 * 60 * 60 * 1000);
  const useMonthly = spanDays > 90;

  const map = new Map<string, { key: string; label: string; count: number }>();

  for (const { ts } of dated) {
    const dayKey = getDhakaDayKey(ts);
    let bucketKey = '';
    let label = '';

    if (useMonthly) {
      bucketKey = dayKey.slice(0, 7); // YYYY-MM
      const [y, m] = bucketKey.split('-');
      const d = new Date(Number(y), Math.max(0, Number(m) - 1), 1);
      try {
        label = new Intl.DateTimeFormat(isBn ? 'bn-BD' : 'en-GB', {
          month: 'short',
          year: '2-digit',
        }).format(d);
      } catch {
        label = bucketKey;
      }
    } else {
      // Weekly bucket (Monday start in Dhaka)
      const d = new Date(`${dayKey}T12:00:00Z`);
      const dayOfWeek = d.getUTCDay(); // 0=Sun..6=Sat
      const diffToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
      d.setUTCDate(d.getUTCDate() + diffToMonday);
      bucketKey = d.toISOString().slice(0, 10);
      try {
        label = new Intl.DateTimeFormat(isBn ? 'bn-BD' : 'en-GB', {
          timeZone: DHAKA_TZ,
          day: '2-digit',
          month: 'short',
        }).format(d);
      } catch {
        label = bucketKey.slice(5);
      }
    }

    const existing = map.get(bucketKey);
    if (existing) {
      existing.count += 1;
    } else {
      map.set(bucketKey, { key: bucketKey, label, count: 1 });
    }
  }

  return Array.from(map.values())
    .sort((a, b) => a.key.localeCompare(b.key))
    .slice(-10);
}

// ---------------------------------------------------------------------------
// Email Personalization & Duplicate Helpers (S1, S2, S4)
// ---------------------------------------------------------------------------
export function buildDuplicateSubscriberEmailSet(subscribers: NewsletterSubscriber[]): Set<string> {
  const counts = new Map<string, number>();
  for (const sub of subscribers || []) {
    const norm = String(sub.email || '').trim().toLowerCase();
    if (!norm) continue;
    counts.set(norm, (counts.get(norm) || 0) + 1);
  }
  const dupes = new Set<string>();
  counts.forEach((cnt, em) => {
    if (cnt >= 2) dupes.add(em);
  });
  return dupes;
}

export function applyNameToken(templateText: string, recipientName?: string | null): string {
  const cleanName = String(recipientName || '').trim();
  if (cleanName) {
    return templateText.replace(/\{নাম\}|\{name\}/gi, cleanName);
  }
  // Remove token gracefully without leaving awkward double spaces or raw "{নাম}"
  return templateText
    .replace(/\s*(\{নাম\}|\{name\})/gi, '')
    .replace(/ {2,}/g, ' ')
    .replace(/ \,/g, ',')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// ---------------------------------------------------------------------------
// Safe CSV Export (Fix 1 + S6: Zero password, Masked phone, Formula-safe)
// ---------------------------------------------------------------------------
function escapeCsvCell(val: unknown): string {
  const raw = String(val ?? '');
  const trimmedStart = raw.replace(/^[\s]+/, '');
  const formulaSafe = /^[=+\-@\t\r]/.test(trimmedStart) ? `'${raw}` : raw;
  return `"${formulaSafe.replace(/"/g, '""')}"`;
}

export const CUSTOMER_CSV_COLUMNS_BN = [
  'গ্রাহকের নাম',
  'মাস্কড মোবাইল',
  'ইমেইল',
  'ধরন',
  'অবস্থা',
  'ট্যাগ',
  'মোট অর্ডার',
  'মোট ক্রয়মূল্য (৳)',
  'উইশলিস্ট',
  'শেষ অর্ডার',
  'নিবন্ধন / প্রথম দেখা',
  'জেলা / এলাকা',
];

export const SUBSCRIBER_CSV_COLUMNS_BN = [
  'নাম',
  'ইমেইল',
  'সাবস্ক্রাইব তারিখ',
  'উৎস',
  'অবস্থা',
];

export function exportCustomersCsvFile(params: {
  scope: CsvExportScope;
  identities: ResolvedCustomerIdentity[];
  subscribers: NewsletterSubscriber[];
  isBn: boolean;
}): { count: number; filename: string } {
  const { scope, identities, subscribers, isBn } = params;
  const dateStr = getDhakaDayKey(Date.now());
  const filename = `customers-${scope}-${dateStr}.csv`;

  let csvLines: string[] = [];
  let count = 0;

  if (scope === 'subscribers') {
    const headers = isBn
      ? SUBSCRIBER_CSV_COLUMNS_BN
      : ['Name', 'Email', 'Subscribed Date', 'Source', 'Status'];
    const rows = subscribers.map((s) => {
      const subDate = s.subscribedAt ? formatCustDateTime(s.subscribedAt, isBn) : '—';
      const statusText =
        s.status === 'unsubscribed'
          ? isBn
            ? 'আনসাবস্ক্রাইবড'
            : 'Unsubscribed'
          : isBn
          ? 'সক্রিয়'
          : 'Active';
      return [
        escapeCsvCell(s.name || '—'),
        escapeCsvCell(s.email),
        escapeCsvCell(subDate),
        escapeCsvCell(s.source || 'footer'),
        escapeCsvCell(statusText),
      ].join(',');
    });
    count = subscribers.length;
    csvLines = [headers.map(escapeCsvCell).join(','), ...rows];
  } else {
    const headers = isBn
      ? CUSTOMER_CSV_COLUMNS_BN
      : [
          'Customer Name',
          'Masked Mobile',
          'Email',
          'Profile Type',
          'Status',
          'Tag',
          'Total Orders',
          'Total Spent (BDT)',
          'Wishlist',
          'Last Order',
          'Registered / First Seen',
          'District / Area',
        ];

    const rows = identities.map((idn) => {
      const tag = getIdentityManualTag(idn);
      const tagLabel =
        tag === 'vip'
          ? 'VIP'
          : tag === 'regular'
          ? isBn
            ? 'নিয়মিত'
            : 'Regular'
          : tag === 'caution'
          ? isBn
            ? 'সতর্ক'
            : 'Caution'
          : '—';
      const typeLabel = idn.isAccount
        ? isBn
          ? 'রেজিস্টার্ড'
          : 'Registered'
        : isBn
        ? 'গেস্ট'
        : 'Guest';
      const statusLabel = idn.isBlocked
        ? isBn
          ? 'ব্লক করা'
          : 'Blocked'
        : isBn
        ? 'সক্রিয়'
        : 'Active';
      const lastOrderIso = getIdentityLastOrderIso(idn);
      const regIso = getIdentityRegisteredDateIso(idn);

      return [
        escapeCsvCell(idn.displayName),
        escapeCsvCell(maskCustomerPhone(idn.primaryPhone)),
        escapeCsvCell(idn.email || '—'),
        escapeCsvCell(typeLabel),
        escapeCsvCell(statusLabel),
        escapeCsvCell(tagLabel),
        escapeCsvCell(getIdentityOrdersCount(idn)),
        escapeCsvCell(Math.round(getIdentityNetSpend(idn))),
        escapeCsvCell(getIdentityWishlistCount(idn)),
        escapeCsvCell(lastOrderIso ? formatCustDate(lastOrderIso, isBn) : '—'),
        escapeCsvCell(regIso ? formatCustDate(regIso, isBn) : '—'),
        escapeCsvCell(idn.primaryDistrict || '—'),
      ].join(',');
    });
    count = identities.length;
    csvLines = [headers.map(escapeCsvCell).join(','), ...rows];
  }

  const csvBody = '\uFEFF' + csvLines.join('\n');
  const blob = new Blob([csvBody], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);

  return { count, filename };
}
