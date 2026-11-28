import type { ActivityLog, CustomerRecord, Order, Product, Review } from '../../../types';
import { deduplicateOrdersById, getCanonicalOrderBucket } from '../../../utils/salesAnalytics';
import { getNormalizedOrderItems, matchProductForOrderItem, toBnDigits } from '../../../utils/inventoryEngine';
import { normalizeCustomerPhone } from '../customers/customerIdentityEngine';

export type ReviewStatus = 'approved' | 'pending' | 'hidden' | 'rejected';

export type ReviewFilterKey =
  | 'all'
  | 'pending'
  | 'approved'
  | 'hidden'
  | 'rejected'
  | 'with_photos'
  | 'low_rating'
  | 'unreplied'
  | 'featured';

export type ReviewSortKey =
  | 'newest'
  | 'oldest'
  | 'oldest_pending'
  | 'highest_rating'
  | 'lowest_rating';

const BN_MONTH_FULL = [
  'জানুয়ারি',
  'ফেব্রুয়ারি',
  'মার্চ',
  'এপ্রিল',
  'মে',
  'জুন',
  'জুলাই',
  'আগস্ট',
  'সেপ্টেম্বর',
  'অক্টোবর',
  'নভেম্বর',
  'ডিসেম্বর',
];

const BN_MONTH_SHORT = [
  'জানু',
  'ফেব্রু',
  'মার্চ',
  'এপ্রিল',
  'মে',
  'জুন',
  'জুলাই',
  'আগস্ট',
  'সেপ্টে',
  'অক্টো',
  'নভে',
  'ডিসে',
];

const EN_MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function formatBnNumber(val: number | string): string {
  return toBnDigits(String(val));
}

export function formatBnDecimal(val: number, digits = 1): string {
  if (!Number.isFinite(val)) return toBnDigits('0.0');
  return toBnDigits(val.toFixed(digits));
}

export function normalizeReviewStatus(rawStatus: unknown): ReviewStatus {
  const s = typeof rawStatus === 'string' ? rawStatus.trim().toLowerCase() : '';
  if (s === 'approved' || s === 'pending' || s === 'hidden' || s === 'rejected') {
    return s;
  }
  return 'pending';
}

export function getReviewStatusMeta(status: ReviewStatus, isBn = true): {
  label: string;
  badgeClass: string;
  dotColor: string;
  chartColor: string;
} {
  switch (status) {
    case 'approved':
      return {
        label: isBn ? 'অনুমোদিত' : 'Approved',
        badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
        dotColor: '#15803D',
        chartColor: '#15803D',
      };
    case 'pending':
      return {
        label: isBn ? 'পেন্ডিং' : 'Pending',
        badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
        dotColor: '#B45309',
        chartColor: '#D97706',
      };
    case 'hidden':
      return {
        label: isBn ? 'হাইড' : 'Hidden',
        badgeClass: 'bg-slate-100 text-slate-700 border-slate-200',
        dotColor: '#64748B',
        chartColor: '#64748B',
      };
    case 'rejected':
      return {
        label: isBn ? 'বাতিল' : 'Rejected',
        badgeClass: 'bg-rose-50 text-rose-700 border-rose-200',
        dotColor: '#DC2626',
        chartColor: '#DC2626',
      };
  }
}

interface DhakaDateParts {
  year: number;
  monthIdx: number;
  day: number;
  hour: number;
  minute: number;
  hasExplicitTime: boolean;
}

function getDhakaDateParts(raw: string | undefined | null): DhakaDateParts | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const hasExplicitTime = /\d{1,2}:\d{2}/.test(trimmed) || trimmed.includes('T');
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return null;

  try {
    const formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Dhaka',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
    const parts = formatter.formatToParts(parsed);
    const lookup = Object.fromEntries(parts.map((p) => [p.type, p.value]));
    const year = Number(lookup.year);
    const monthIdx = Number(lookup.month) - 1;
    const day = Number(lookup.day);
    let hour = Number(lookup.hour);
    if (hour === 24) hour = 0;
    const minute = Number(lookup.minute);
    if (!Number.isFinite(year) || monthIdx < 0 || monthIdx > 11 || !Number.isFinite(day)) {
      return null;
    }
    return {
      year,
      monthIdx,
      day,
      hour: Number.isFinite(hour) ? hour : 0,
      minute: Number.isFinite(minute) ? minute : 0,
      hasExplicitTime,
    };
  } catch {
    return {
      year: parsed.getFullYear(),
      monthIdx: parsed.getMonth(),
      day: parsed.getDate(),
      hour: parsed.getHours(),
      minute: parsed.getMinutes(),
      hasExplicitTime,
    };
  }
}

/**
 * Renders full date + time in Asia/Dhaka with Bangla month names and Bangla digits,
 * e.g. "১৪ ফেব্রুয়ারি ২০২৫ · ১৬:০০" (Fix 2). If stored string lacks a time component,
 * renders only the date cleanly without inventing a clock time.
 */
export function formatReviewDateTime(raw: string | undefined | null, isBn = true): string {
  const parts = getDhakaDateParts(raw);
  if (!parts) {
    return raw ? (isBn ? toBnDigits(raw) : raw) : (isBn ? 'তারিখ নেই' : 'No date');
  }
  const hh = String(parts.hour).padStart(2, '0');
  const mm = String(parts.minute).padStart(2, '0');
  if (isBn) {
    const datePart = `${toBnDigits(parts.day)} ${BN_MONTH_FULL[parts.monthIdx]} ${toBnDigits(parts.year)}`;
    return parts.hasExplicitTime ? `${datePart} · ${toBnDigits(hh)}:${toBnDigits(mm)}` : datePart;
  }
  const datePart = `${parts.day} ${EN_MONTH_SHORT[parts.monthIdx]} ${parts.year}`;
  return parts.hasExplicitTime ? `${datePart} · ${hh}:${mm}` : datePart;
}

export function formatShortDate(raw: string | undefined | null, isBn = true): string {
  const parts = getDhakaDateParts(raw);
  if (!parts) return raw ? (isBn ? toBnDigits(raw) : raw) : '';
  if (isBn) {
    return `${toBnDigits(parts.day)} ${BN_MONTH_SHORT[parts.monthIdx]} ${toBnDigits(parts.year)}`;
  }
  return `${parts.day} ${EN_MONTH_SHORT[parts.monthIdx]} ${parts.year}`;
}

/**
 * R9: Whole days waiting since review submission for pending cards.
 */
export function computePendingAgeDays(createdAt: string | undefined | null, nowMs = Date.now()): number | null {
  if (!createdAt) return null;
  const ts = new Date(createdAt).getTime();
  if (Number.isNaN(ts)) return null;
  const diff = nowMs - ts;
  if (diff <= 0) return 0;
  return Math.floor(diff / 86_400_000);
}

/**
 * Fix 3 & R5 & R14: Strictly resolves whether a review actually carries an order reference
 * and/or reliable customer identity key. Never invents or guesses unlinked verified-buyer badges.
 */
export interface ResolvedReviewRefs {
  hasOrderLink: boolean;
  orderId: string | null;
  matchedOrder: Order | null;
  customerKey: string | null;
  matchedCustomer: CustomerRecord | null;
}

export function resolveReviewReferences(
  review: Review,
  orders: Order[],
  customers: CustomerRecord[]
): ResolvedReviewRefs {
  const rawOrderId = typeof review.orderId === 'string' && review.orderId.trim() ? review.orderId.trim() : null;
  let matchedOrder: Order | null = null;

  if (rawOrderId && orders.length > 0) {
    const needle = rawOrderId.replace(/^#/, '').toLowerCase();
    matchedOrder =
      orders.find(
        (o) =>
          o.id.toLowerCase() === rawOrderId.toLowerCase() ||
          o.id.toLowerCase() === needle ||
          (typeof o.orderNumber === 'string' && o.orderNumber.toLowerCase() === rawOrderId.toLowerCase())
      ) || null;
  }

  let matchedCustomer: CustomerRecord | null = null;
  const rawCustomerId =
    typeof review.customerId === 'string' && review.customerId.trim() ? review.customerId.trim() : null;
  const rawCustomerKey =
    typeof review.customerKey === 'string' && review.customerKey.trim() ? review.customerKey.trim() : null;

  if (rawCustomerId && customers.length > 0) {
    matchedCustomer = customers.find((c) => c.id === rawCustomerId) || null;
  }

  // Derive customer identity key ONLY from explicit customerId/customerKey or linked order's phone/email
  let customerKey: string | null = rawCustomerKey;
  if (!customerKey && matchedCustomer) {
    const phoneNorm = normalizeCustomerPhone(matchedCustomer.phone || '');
    if (phoneNorm) customerKey = `phone:${phoneNorm}`;
    else if (matchedCustomer.email?.trim()) customerKey = `email:${matchedCustomer.email.trim().toLowerCase()}`;
    else customerKey = `account:${matchedCustomer.id}`;
  }
  if (!customerKey && matchedOrder) {
    const phoneNorm = normalizeCustomerPhone(matchedOrder.mobile || '');
    if (phoneNorm) customerKey = `phone:${phoneNorm}`;
    else if (matchedOrder.customerEmail?.trim()) customerKey = `email:${matchedOrder.customerEmail.trim().toLowerCase()}`;
  }
  if (!customerKey && rawCustomerId) {
    customerKey = `account:${rawCustomerId}`;
  }

  return {
    hasOrderLink: Boolean(rawOrderId),
    orderId: matchedOrder?.id || rawOrderId,
    matchedOrder,
    customerKey,
    matchedCustomer,
  };
}

/**
 * R14: Returns a reliable key for grouping "Reviewer's other reviews" ONLY when
 * review carries an explicit customerId/customerKey or linked order phone.
 * Returns null if no reliable reviewer key exists (do not merge by display name alone).
 */
export function getReliableReviewerKey(
  review: Review,
  orders: Order[],
  customers: CustomerRecord[]
): string | null {
  const refs = resolveReviewReferences(review, orders, customers);
  return refs.customerKey;
}

/**
 * R4: Display-only suspicious-content detector.
 * Exact heuristic documented for report:
 *  1) Phone pattern: Bangladesh mobile numbers (013-019 + 8 digits, with optional +880/spaces/dashes)
 *     or generic 10+ digit phone sequences.
 *  2) URL / domain pattern: http(s)://, www., or domain suffixes (.com, .net, .org, .bd, .xyz, .shop, .store, .info, t.me/, wa.me/).
 *  3) Repeated / promotional spam wording: promotional solicitation phrases (e.g. inbox, whatsapp, telegram, call now, promo/discount code,
 *     bangla equivalents "কল করুন", "ইনবক্স করুন", "হোয়াটসঅ্যাপ", "যোগাযোগ করুন", "টেলিগ্রাম"),
 *     same word repeated >= 3 times consecutively, or >= 4 repeated exclamation/question marks.
 */
export interface SuspiciousSignalResult {
  isSuspicious: boolean;
  reasons: string[];
}

const PHONE_REGEX = /(?:\+?880[\s-]?)?0?1[3-9]\d[\s-]?\d{2}[\s-]?\d{6}|\b\d{10,13}\b/;
const URL_REGEX = /(?:https?:\/\/|www\.|t\.me\/|wa\.me\/|[a-z0-9-]{2,}\.(?:com|net|org|bd|xyz|shop|store|info)\b)/i;
const PROMO_PHRASE_REGEX =
  /(?:কল করুন|যোগাযোগ করুন|ইনবক্স করুন|মেসেজ দিন|হোয়াটসঅ্যাপ|টেলিগ্রাম|whatsapp me|inbox me|call now|telegram|promo code|free cash|earn money|visit my site)/i;
const REPEATED_WORD_REGEX = /\b([\p{L}\p{N}]{3,})\b(?:\s+\1){2,}/iu;
const EXCESSIVE_PUNCT_REGEX = /[!?]{4,}/;

export function detectSuspiciousReviewSignals(comment: string | undefined | null): SuspiciousSignalResult {
  const text = (comment || '').trim();
  if (!text) return { isSuspicious: false, reasons: [] };

  const reasons: string[] = [];
  if (PHONE_REGEX.test(text)) reasons.push('ফোন নম্বর');
  if (URL_REGEX.test(text)) reasons.push('লিংক/URL');
  if (PROMO_PHRASE_REGEX.test(text) || REPEATED_WORD_REGEX.test(text) || EXCESSIVE_PUNCT_REGEX.test(text)) {
    reasons.push('প্রচারমূলক/পুনরাবৃত্ত লেখা');
  }

  return {
    isSuspicious: reasons.length > 0,
    reasons,
  };
}

/**
 * R10: Resolves compact moderation history ("অনুমোদন: <নাম> · <তারিখ>") strictly from
 * recorded Review moderation metadata or matching ActivityLog entries. Never fabricates actors.
 */
export interface ResolvedModerationHistory {
  actionLabel: string;
  actorName: string;
  timestamp: string;
}

const MOD_ACTION_TO_BN: Record<string, string> = {
  approved: 'অনুমোদন',
  hidden: 'হাইড',
  rejected: 'বাতিল',
  edited: 'সম্পাদনা',
  'Review Approved': 'অনুমোদন',
  'Review Hidden': 'হাইড',
  'Review Rejected': 'বাতিল',
  'Review Edited': 'সম্পাদনা',
};

export function resolveReviewModerationHistory(
  review: Review,
  activityLogs: ActivityLog[]
): ResolvedModerationHistory | null {
  if (review.moderatedBy && review.moderatedAt) {
    const label = MOD_ACTION_TO_BN[review.moderatedAction || ''] || MOD_ACTION_TO_BN[normalizeReviewStatus(review.status)] || 'আপডেট';
    return {
      actionLabel: label,
      actorName: review.moderatedBy,
      timestamp: review.moderatedAt,
    };
  }

  if (activityLogs && activityLogs.length > 0) {
    const matching = activityLogs.find(
      (log) =>
        log.module === 'reviews' &&
        (log.targetId === review.id || log.details?.includes(review.id)) &&
        Boolean(log.staffName) &&
        Boolean(log.timestamp) &&
        Boolean(MOD_ACTION_TO_BN[log.action])
    );
    if (matching) {
      return {
        actionLabel: MOD_ACTION_TO_BN[matching.action],
        actorName: matching.staffName,
        timestamp: matching.timestamp,
      };
    }
  }

  return null;
}

/**
 * Analytics aggregation for Review Moderation tab (Fix 1, C1, C2, C3, R13).
 */
export interface ProductReviewAnalyticsRow {
  productId: string;
  productName: string;
  productObj: Product | null;
  reviewCount: number;
  avgRating: number | null;
  deliveredOrderCount: number;
}

export interface MonthlyReviewTrendPoint {
  monthKey: string;
  label: string;
  count: number;
  avgRating: number;
}

export interface ReviewAnalyticsSummary {
  totalCount: number;
  avgRating: number | null;
  statusCounts: Record<ReviewStatus, number>;
  starBreakdown: Array<{ star: number; count: number; pct: number }>;
  productRows: ProductReviewAnalyticsRow[];
  monthlyTrend: MonthlyReviewTrendPoint[];
  ordersAvailable: boolean;
}

export function computeReviewAnalytics(
  reviews: Review[],
  products: Product[],
  orders: Order[],
  isBn = true
): ReviewAnalyticsSummary {
  const totalCount = reviews.length;
  const statusCounts: Record<ReviewStatus, number> = {
    approved: 0,
    pending: 0,
    hidden: 0,
    rejected: 0,
  };

  let ratingSum = 0;
  const starCounts: Record<number, number> = { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 };

  for (const r of reviews) {
    const status = normalizeReviewStatus(r.status);
    statusCounts[status] += 1;
    const clampedRating = Math.max(1, Math.min(5, Math.round(Number(r.rating) || 0)));
    ratingSum += Number(r.rating) || clampedRating;
    starCounts[clampedRating] = (starCounts[clampedRating] || 0) + 1;
  }

  const avgRating = totalCount > 0 ? Number((ratingSum / totalCount).toFixed(1)) : null;

  const starBreakdown = [5, 4, 3, 2, 1].map((star) => {
    const count = starCounts[star] || 0;
    const pct = totalCount > 0 ? Math.round((count / totalCount) * 100) : 0;
    return { star, count, pct };
  });

  // Deduplicate delivered orders and count deliveries per product (R13)
  const uniqueOrders = deduplicateOrdersById(orders || []);
  const ordersAvailable = uniqueOrders.length > 0;
  const deliveredByProductId = new Map<string, number>();

  if (ordersAvailable) {
    for (const order of uniqueOrders) {
      if (getCanonicalOrderBucket(order) !== 'delivered') continue;
      const items = getNormalizedOrderItems(order);
      const seenProductInOrder = new Set<string>();
      for (const item of items) {
        const matched = matchProductForOrderItem(products, item);
        if (matched && !seenProductInOrder.has(matched.id)) {
          seenProductInOrder.add(matched.id);
          deliveredByProductId.set(matched.id, (deliveredByProductId.get(matched.id) || 0) + 1);
        }
      }
    }
  }

  // Group reviews by catalog product (matching by ID first, then normalized name)
  const reviewsByProductId = new Map<string, Review[]>();
  const orphanProductMap = new Map<string, { name: string; reviews: Review[] }>();

  for (const r of reviews) {
    const directMatch =
      products.find((p) => p.id === r.productId) ||
      products.find(
        (p) => r.productName && p.name.trim().toLowerCase() === r.productName.trim().toLowerCase()
      );
    if (directMatch) {
      const arr = reviewsByProductId.get(directMatch.id) || [];
      arr.push(r);
      reviewsByProductId.set(directMatch.id, arr);
    } else {
      const key = r.productId || r.productName || 'unknown';
      const existing = orphanProductMap.get(key) || {
        name: r.productName || r.productId || 'অজানা পণ্য',
        reviews: [],
      };
      existing.reviews.push(r);
      orphanProductMap.set(key, existing);
    }
  }

  const productRows: ProductReviewAnalyticsRow[] = products.map((prod) => {
    const prodReviews = reviewsByProductId.get(prod.id) || [];
    const prodSum = prodReviews.reduce((s, r) => s + (Number(r.rating) || 0), 0);
    return {
      productId: prod.id,
      productName: prod.name,
      productObj: prod,
      reviewCount: prodReviews.length,
      avgRating: prodReviews.length > 0 ? Number((prodSum / prodReviews.length).toFixed(1)) : null,
      deliveredOrderCount: deliveredByProductId.get(prod.id) || 0,
    };
  });

  // Include any legacy/deleted-product reviews if they still exist in DB (zero-touch safety)
  orphanProductMap.forEach((val, key) => {
    const prodSum = val.reviews.reduce((s, r) => s + (Number(r.rating) || 0), 0);
    productRows.push({
      productId: key,
      productName: val.name,
      productObj: null,
      reviewCount: val.reviews.length,
      avgRating: val.reviews.length > 0 ? Number((prodSum / val.reviews.length).toFixed(1)) : null,
      deliveredOrderCount: 0,
    });
  });

  // Sort: reviewed products highest-count first, then delivered products, then alphabetical
  productRows.sort((a, b) => {
    if (b.reviewCount !== a.reviewCount) return b.reviewCount - a.reviewCount;
    if (b.deliveredOrderCount !== a.deliveredOrderCount) return b.deliveredOrderCount - a.deliveredOrderCount;
    return a.productName.localeCompare(b.productName);
  });

  // Monthly trend (C3 Part B) — only from reviews with valid full timestamps
  const monthBuckets = new Map<string, { year: number; monthIdx: number; count: number; sum: number }>();
  for (const r of reviews) {
    const parts = getDhakaDateParts(r.createdAt);
    if (!parts) continue;
    const mKey = `${parts.year}-${String(parts.monthIdx + 1).padStart(2, '0')}`;
    const existing = monthBuckets.get(mKey) || {
      year: parts.year,
      monthIdx: parts.monthIdx,
      count: 0,
      sum: 0,
    };
    existing.count += 1;
    existing.sum += Number(r.rating) || 0;
    monthBuckets.set(mKey, existing);
  }

  const monthlyTrend: MonthlyReviewTrendPoint[] = Array.from(monthBuckets.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .slice(-12)
    .map(([monthKey, b]) => ({
      monthKey,
      label: isBn
        ? `${BN_MONTH_SHORT[b.monthIdx]} ${toBnDigits(String(b.year).slice(-2))}`
        : `${EN_MONTH_SHORT[b.monthIdx]} '${String(b.year).slice(-2)}`,
      count: b.count,
      avgRating: Number((b.sum / b.count).toFixed(1)),
    }));

  return {
    totalCount,
    avgRating,
    statusCounts,
    starBreakdown,
    productRows,
    monthlyTrend,
    ordersAvailable,
  };
}

/**
 * R6: Builds UTF-8 BOM CSV in current filter scope with ZERO reviewer personal data
 * (no reviewer name, phone, email columns).
 */
function csvCell(val: unknown): string {
  const s = val == null ? '' : String(val);
  return `"${s.replace(/"/g, '""')}"`;
}

export function buildReviewsCsv(reviews: Review[], isBn = true): string {
  const headers = isBn
    ? ['পণ্য', 'রেটিং', 'তারিখ', 'স্ট্যাটাস', 'বিক্রেতার উত্তর আছে', 'রিভিউ টেক্সট']
    : ['Product', 'Rating', 'Date', 'Status', 'Has Seller Reply', 'Review Text'];

  const rows = reviews.map((r) => {
    const status = normalizeReviewStatus(r.status);
    const statusLabel = getReviewStatusMeta(status, isBn).label;
    const hasReply = Boolean(r.sellerReply && r.sellerReply.trim());
    return [
      csvCell(r.productName || r.productId || ''),
      csvCell(r.rating),
      csvCell(formatReviewDateTime(r.createdAt, isBn)),
      csvCell(statusLabel),
      csvCell(hasReply ? (isBn ? 'হ্যাঁ' : 'Yes') : (isBn ? 'না' : 'No')),
      csvCell(r.comment || ''),
    ].join(',');
  });

  return `\uFEFF${headers.map(csvCell).join(',')}\r\n${rows.join('\r\n')}`;
}
