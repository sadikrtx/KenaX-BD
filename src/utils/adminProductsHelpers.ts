import type { Product } from '../types/index.ts';

const DHAKA_TZ = 'Asia/Dhaka';

const BN_DIGIT_MAP: Record<string, string> = {
  '0': '০',
  '1': '১',
  '2': '২',
  '3': '৩',
  '4': '৪',
  '5': '৫',
  '6': '৬',
  '7': '৭',
  '8': '৮',
  '9': '৯',
};

function toBnDigitsLocal(value: string | number): string {
  return String(value).replace(/[0-9]/g, (d) => BN_DIGIT_MAP[d] || d);
}

/** Safely coerce any field (null, undefined, object, number) to a trimmed lowercase string. */
export function safeSearchString(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value.trim().toLowerCase();
  if (typeof value === 'number' || typeof value === 'boolean') return String(value).trim().toLowerCase();
  return '';
}

/**
 * Null-safe product search matcher across title, Bangla name, SKU, brand,
 * category hierarchy, ID, and slug. Never throws when fields are missing.
 */
export function matchesProductSearchQuery(
  product: Partial<Product> | null | undefined,
  rawQuery: string
): boolean {
  const q = safeSearchString(rawQuery);
  if (!q) return true;
  if (!product) return false;

  const fields = [
    product.name,
    product.banglaName,
    product.sku,
    product.brand,
    product.category,
    product.subcategory,
    product.subSubcategory,
    product.childSubcategory,
    product.id,
    product.slug,
  ];

  for (const f of fields) {
    if (safeSearchString(f).includes(q)) return true;
  }
  return false;
}

/**
 * Safe comparator for optional strings to prevent crashes when sorting products
 * with missing `name` or `sku`.
 */
export function safeLocaleCompare(a: unknown, b: unknown): number {
  const sa = typeof a === 'string' ? a : a === null || a === undefined ? '' : String(a);
  const sb = typeof b === 'string' ? b : b === null || b === undefined ? '' : String(b);
  return sa.localeCompare(sb);
}

export interface FormattedDateTimeParts {
  date: string;
  time: string;
  full: string;
  hasValue: boolean;
}

/**
 * Formats an ISO timestamp into separate date and time strings in Asia/Dhaka timezone.
 * Works cleanly for both Admin Products (Created + Updated date & time) and
 * Admin Incomplete Orders (narrow 2-line date / time column).
 */
export function formatDhakaDateTimeParts(
  iso: string | undefined | null,
  isBn: boolean,
  options: { includeYear?: boolean } = {}
): FormattedDateTimeParts {
  const { includeYear = true } = options;
  if (!iso) return { date: '—', time: '', full: '—', hasValue: false };
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return { date: '—', time: '', full: '—', hasValue: false };

  try {
    const locale = isBn ? 'bn-BD' : 'en-GB';
    const dateFmt = new Intl.DateTimeFormat(locale, {
      timeZone: DHAKA_TZ,
      day: '2-digit',
      month: 'short',
      ...(includeYear ? { year: 'numeric' } : {}),
    });
    const timeFmt = new Intl.DateTimeFormat(isBn ? 'bn-BD' : 'en-US', {
      timeZone: DHAKA_TZ,
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    });
    const date = dateFmt.format(dt);
    const time = timeFmt.format(dt);
    return {
      date,
      time,
      full: `${date} · ${time}`,
      hasValue: true,
    };
  } catch {
    const fallbackDate = dt.toISOString().slice(0, 10);
    const fallbackTime = dt.toISOString().slice(11, 16);
    const date = isBn ? toBnDigitsLocal(fallbackDate) : fallbackDate;
    const time = isBn ? toBnDigitsLocal(fallbackTime) : fallbackTime;
    return {
      date,
      time,
      full: `${date} · ${time}`,
      hasValue: true,
    };
  }
}

export interface BadgeFilterOptionWithCount {
  value: string;
  label: string;
  count: number;
}

export function doesProductMatchBadgeFilter(
  p: Partial<Product> | null | undefined,
  badgeValue: string
): boolean {
  if (!p) return false;
  if (badgeValue === 'all') return true;
  if (badgeValue === 'trending') return !!p.isTrending || p.saleBadge === 'Trending';
  if (badgeValue === 'new') return !!p.isNew || p.saleBadge === 'New';
  if (badgeValue === 'bestseller') return !!p.isBestSeller || p.saleBadge === 'Best Seller';
  if (badgeValue === 'hot') return !!p.isHot || p.saleBadge === 'Hot';
  if (badgeValue === 'featured') return !!p.isFeatured || p.saleBadge === 'Featured';
  if (badgeValue === 'discounted') {
    const price = Number(p.price ?? 0);
    const orig = Number(p.originalPrice ?? 0);
    const pct = Number(p.discountPercent ?? 0);
    return (Number.isFinite(orig) && Number.isFinite(price) && orig > price) || (Number.isFinite(pct) && pct > 0);
  }
  return true;
}

/**
 * Returns data-driven badge options WITH accurate product counts.
 * Options with 0 matching products are hidden automatically.
 */
export function buildBadgeFilterOptionsWithCounts(
  products: Array<Partial<Product>>,
  isBn: boolean
): BadgeFilterOptionWithCount[] {
  const defs: Array<{ value: string; label: string }> = [
    { value: 'trending', label: isBn ? 'ট্রেন্ডিং' : 'Trending' },
    { value: 'new', label: isBn ? 'নতুন পণ্য' : 'New Arrival' },
    { value: 'bestseller', label: isBn ? 'বেস্ট সেলার' : 'Best Seller' },
    { value: 'hot', label: isBn ? 'হট ডিল' : 'Hot Deal' },
    { value: 'featured', label: isBn ? 'ফিচার্ড' : 'Featured' },
    { value: 'discounted', label: isBn ? 'ডিসকাউন্টযুক্ত' : 'Has Discount' },
  ];

  const safeProducts = Array.isArray(products) ? products : [];
  return defs
    .map((d) => ({
      ...d,
      count: safeProducts.filter((p) => doesProductMatchBadgeFilter(p, d.value)).length,
    }))
    .filter((d) => d.count > 0);
}

const TEST_PRODUCT_EN_RE = /\b(test|testing|demo|dummy|sample|sandbox|placeholder)\b/i;
const TEST_PRODUCT_SKU_RE = /^(test|demo|dummy|tmp|dbg)[-_]/i;
const TEST_PRODUCT_BN_RE = /(টেস্ট|ডেমো|স্যাম্পল|পরীক্ষামূলক)/;

export interface TestProductFlagResult {
  isTest: boolean;
  reasonBn: string;
  reasonEn: string;
}

/**
 * Detects whether a product row looks like a test/demo/sample product
 * so admins can clearly spot and flag it inside the Products table.
 */
export function detectTestProductFlag(
  product: Partial<Product> | null | undefined
): TestProductFlagResult {
  if (!product) return { isTest: false, reasonBn: '', reasonEn: '' };
  const anyProd = product as Record<string, unknown>;
  if (anyProd.isTest === true || anyProd.isDemo === true) {
    return {
      isTest: true,
      reasonBn: 'টেস্ট ফ্ল্যাগ যুক্ত',
      reasonEn: 'Marked as test product',
    };
  }
  const sku = String(product.sku || '').trim();
  const slug = String(product.slug || '').trim();
  const name = String(product.name || '').trim();
  const banglaName = String(product.banglaName || '').trim();

  if (TEST_PRODUCT_SKU_RE.test(sku) || TEST_PRODUCT_EN_RE.test(sku)) {
    return {
      isTest: true,
      reasonBn: `SKU-তে টেস্ট চিহ্ন (${sku})`,
      reasonEn: `Test marker in SKU (${sku})`,
    };
  }
  if (TEST_PRODUCT_EN_RE.test(name) || TEST_PRODUCT_EN_RE.test(slug)) {
    return {
      isTest: true,
      reasonBn: 'নামে টেস্ট/ডেমো শব্দ',
      reasonEn: 'Test/demo keyword in title',
    };
  }
  if (TEST_PRODUCT_BN_RE.test(banglaName) || TEST_PRODUCT_BN_RE.test(name)) {
    return {
      isTest: true,
      reasonBn: 'বাংলা নামে টেস্ট/ডেমো শব্দ',
      reasonEn: 'Test/demo keyword in Bangla title',
    };
  }
  return { isTest: false, reasonBn: '', reasonEn: '' };
}
