import type { Product, WebsiteSettings } from '../types/index.ts';
import { getUnifiedDeliverySettings } from './deliveryZoneHelper.ts';

export const DEFAULT_STORE_ADDRESS = 'Tangail, Bangladesh';
export const DEFAULT_STORE_PHONE = '+880 1887-713212';
export const DEFAULT_STORE_EMAIL = 'kenaxbd@gmail.com';
export const DEFAULT_STORE_WHATSAPP = '01887713212';

export interface StoreContactInfo {
  address: string;
  phone: string;
  phoneRaw: string;
  secondaryPhone: string;
  secondaryPhoneRaw: string;
  primaryPhoneLabel: 'call' | 'whatsapp';
  secondaryPhoneLabel: 'call' | 'whatsapp';
  whatsappNumber: string;
  whatsappHref: string;
  email: string;
  insideDhakaCharge: number;
  outsideDhakaCharge: number;
  freeDeliveryThreshold: number;
}

export function getStoreContactInfo(siteSettings?: Partial<WebsiteSettings> | null): StoreContactInfo {
  const address =
    siteSettings?.address?.trim() ||
    siteSettings?.experienceCenterAddress?.trim() ||
    DEFAULT_STORE_ADDRESS;

  const phone =
    siteSettings?.phone?.trim() ||
    siteSettings?.helplines?.find((h) => h && h.trim())?.trim() ||
    siteSettings?.supportPhone?.trim() ||
    DEFAULT_STORE_PHONE;

  const phoneRaw = phone.replace(/[^\d+]/g, '');

  const secondaryPhone =
    siteSettings?.secondaryPhone?.trim() ||
    (Array.isArray(siteSettings?.helplines) && siteSettings.helplines.length > 1
      ? (siteSettings.helplines[1] || '').trim()
      : '');
  const secondaryPhoneRaw = secondaryPhone.replace(/[^\d+]/g, '');

  const primaryPhoneLabel: 'call' | 'whatsapp' =
    siteSettings?.primaryPhoneLabel === 'whatsapp' ? 'whatsapp' : 'call';
  const secondaryPhoneLabel: 'call' | 'whatsapp' =
    siteSettings?.secondaryPhoneLabel === 'call' ? 'call' : 'whatsapp';

  const whatsappNumber =
    siteSettings?.whatsappNumber?.trim() ||
    siteSettings?.officialWhatsAppAgentNumber?.trim() ||
    DEFAULT_STORE_WHATSAPP;
  const waDigits = whatsappNumber.replace(/\D/g, '');
  const waNormalized = waDigits.startsWith('880')
    ? waDigits
    : waDigits.startsWith('01')
      ? `88${waDigits}`
      : waDigits.startsWith('1') && waDigits.length === 10
        ? `880${waDigits}`
        : '8801887713212';
  const whatsappHref = `https://wa.me/${waNormalized}`;

  const email =
    siteSettings?.email?.trim() ||
    siteSettings?.supportEmail?.trim() ||
    DEFAULT_STORE_EMAIL;

  const unifiedDelivery = getUnifiedDeliverySettings(siteSettings as any);

  return {
    address,
    phone,
    phoneRaw,
    secondaryPhone,
    secondaryPhoneRaw,
    primaryPhoneLabel,
    secondaryPhoneLabel,
    whatsappNumber,
    whatsappHref,
    email,
    insideDhakaCharge: unifiedDelivery.insideDhakaFee,
    outsideDhakaCharge: unifiedDelivery.outsideDhakaFee,
    freeDeliveryThreshold: unifiedDelivery.freeDeliveryThreshold,
  };
}

export function isProductPublished(p: Product): boolean {
  return p.status !== 'draft' && p.status !== 'hidden' && p.publishStatus !== 'draft';
}

export function hasElectronicsProducts(products?: Product[]): boolean {
  if (!products || products.length === 0) return false;
  const elecPattern = /\b(electronics?|gadgets?|smartphones?|mobile|xiaomi|redmi|earbuds?|smartwatch|power\s*bank|charger|headphone)\b/i;
  return products.some((p) => {
    if (!isProductPublished(p)) return false;
    const cat = `${p.category || ''} ${p.subcategory || ''} ${(p.tags || []).join(' ')}`;
    return elecPattern.test(cat);
  });
}

/**
 * Authoritative discount percentage derived strictly from sale price vs regular/original price.
 * Never trusts stale stored discountPercent / discountValue fields.
 */
export function computeProductDiscountPercent(
  salePrice?: number | null,
  regularPrice?: number | null
): number {
  const sale = Number(salePrice ?? 0);
  const regular = Number(regularPrice ?? 0);
  if (!Number.isFinite(sale) || !Number.isFinite(regular) || regular <= 0 || sale <= 0 || regular <= sale) {
    return 0;
  }
  const pct = Math.round((1 - sale / regular) * 100);
  return Math.max(0, Math.min(99, pct));
}

export function getProductComputedDiscountPercent(p?: Product | null): number {
  if (!p) return 0;
  return computeProductDiscountPercent(p.price, p.originalPrice);
}

export function getMaxProductDiscountPercent(products?: Product[]): number {
  if (!products || products.length === 0) return 0;
  let maxPct = 0;
  for (const p of products) {
    if (!isProductPublished(p)) continue;
    const pct = getProductComputedDiscountPercent(p);
    if (pct > maxPct) maxPct = pct;
  }
  return maxPct;
}

export function extractClaimedDiscountPercent(text?: string): number | null {
  if (!text) return null;
  const match = text.match(/(\d{1,2})\s*%/);
  if (!match) return null;
  const num = Number(match[1]);
  return Number.isFinite(num) ? num : null;
}

export function countProductsForCategory(products: Product[] | undefined, categoryName: string): number {
  if (!products || products.length === 0) return 0;
  const target = categoryName.trim().toLowerCase();
  return products.filter((p) => {
    if (!isProductPublished(p)) return false;
    return (p.category || '').trim().toLowerCase() === target;
  }).length;
}

export function countProductsForSubcategory(
  products: Product[] | undefined,
  categoryName: string,
  subcategoryName: string
): number {
  if (!products || products.length === 0) return 0;
  const targetCat = categoryName.trim().toLowerCase();
  const targetSub = subcategoryName.trim().toLowerCase();
  return products.filter((p) => {
    if (!isProductPublished(p)) return false;
    const catMatch = (p.category || '').trim().toLowerCase() === targetCat;
    const subMatch = (p.subcategory || '').trim().toLowerCase() === targetSub;
    return catMatch && subMatch;
  }).length;
}

export function countProductsForTag(products: Product[] | undefined, tagName: string): number {
  if (!products || products.length === 0) return 0;
  const target = tagName.trim().toLowerCase();
  return products.filter((p) => {
    if (!isProductPublished(p)) return false;
    const tags = (p.tags || []).map((t) => t.trim().toLowerCase());
    if (tags.includes(target)) return true;
    if ((p.category || '').trim().toLowerCase().includes(target)) return true;
    if ((p.subcategory || '').trim().toLowerCase().includes(target)) return true;
    if (target === 'flash sale' && (p.isFlashSale || (p.originalPrice && p.originalPrice > p.price))) {
      return true;
    }
    if (target === 'deals' && getProductComputedDiscountPercent(p) > 0) {
      return true;
    }
    if (target === 'best sellers' && (p.isBestSeller || p.featured)) return true;
    if (target === 'new arrivals' && p.isNewArrival) return true;
    if (target === 'trending' && (p.isTrending || p.featured)) return true;
    return false;
  }).length;
}

export function hasMatchingProductsForNavTarget(targetView: string, products?: Product[]): boolean {
  if (!products || products.length === 0) {
    // When catalog hasn't loaded yet, hide gadget links by default
    const gadgetTargets = ['tag:mobile', 'tag:xiaomi', 'tag:redmi', 'tag:smartphones', 'tag:gadgets'];
    return !gadgetTargets.includes(targetView.trim().toLowerCase());
  }
  const normalized = targetView.trim();
  const lower = normalized.toLowerCase();
  if (lower.startsWith('tag:')) {
    const tag = normalized.slice(4).trim();
    return countProductsForTag(products, tag) > 0;
  }
  if (lower.startsWith('category:')) {
    const cat = normalized.slice(9).trim();
    return countProductsForCategory(products, cat) > 0;
  }
  if (lower.startsWith('subcategory:')) {
    const sub = normalized.slice(12).trim().toLowerCase();
    return products.some(
      (p) => isProductPublished(p) && (p.subcategory || '').trim().toLowerCase() === sub
    );
  }
  return true;
}

const COLOR_NAME_HEX_MAP: Record<string, string> = {
  black: '#111827',
  'jet black': '#09090b',
  'matte black': '#1f2937',
  charcoal: '#374151',
  'dark grey': '#4b5563',
  'dark gray': '#4b5563',
  grey: '#6b7280',
  gray: '#6b7280',
  ash: '#9ca3af',
  'light grey': '#d1d5db',
  'light gray': '#d1d5db',
  silver: '#cbd5e1',
  white: '#ffffff',
  'off white': '#f8fafc',
  'off-white': '#f8fafc',
  ivory: '#fffff0',
  cream: '#f5f0dc',
  beige: '#e6d5b8',
  sand: '#d8c3a5',
  khaki: '#c3b091',
  tan: '#d2b48c',
  camel: '#c19a6b',
  brown: '#78350f',
  'dark brown': '#451a03',
  chocolate: '#5c3317',
  coffee: '#6f4e37',
  maroon: '#7f1d1d',
  burgundy: '#6b1229',
  wine: '#722f37',
  crimson: '#dc2626',
  red: '#dc2626',
  'dark red': '#991b1b',
  coral: '#fb7185',
  rose: '#f43f5e',
  pink: '#ec4899',
  'baby pink': '#fbcfe8',
  'light pink': '#f9a8d4',
  'hot pink': '#db2777',
  magenta: '#d946ef',
  peach: '#fdba74',
  orange: '#f97316',
  rust: '#c2410c',
  amber: '#f59e0b',
  mustard: '#ca8a04',
  gold: '#eab308',
  golden: '#eab308',
  yellow: '#facc15',
  lime: '#84cc16',
  olive: '#657343',
  'olive green': '#556b2f',
  'army green': '#4b5320',
  green: '#16a34a',
  'dark green': '#14532d',
  'forest green': '#166534',
  'bottle green': '#064e3b',
  emerald: '#10b981',
  mint: '#6ee7b7',
  'sea green': '#2e8b57',
  teal: '#0d9488',
  cyan: '#06b6d4',
  turquoise: '#14b8a6',
  'sky blue': '#38bdf8',
  sky: '#38bdf8',
  'light blue': '#93c5fd',
  'baby blue': '#bfdbfe',
  blue: '#2563eb',
  'royal blue': '#1d4ed8',
  'cobalt blue': '#1e40af',
  'denim blue': '#3b5998',
  denim: '#3b5998',
  navy: '#1e3a8a',
  'navy blue': '#172554',
  indigo: '#4f46e5',
  purple: '#9333ea',
  violet: '#7c3aed',
  lavender: '#c4b5fd',
  lilac: '#d8b4fe',
  plum: '#6b21a8',
  // Common Bengali color names
  কালো: '#111827',
  সাদা: '#ffffff',
  লাল: '#dc2626',
  নীল: '#2563eb',
  আকাশি: '#38bdf8',
  সবুজ: '#16a34a',
  হলুদ: '#facc15',
  গোলাপি: '#ec4899',
  কমলা: '#f97316',
  বেগুনি: '#9333ea',
  বাদামি: '#78350f',
  ধূসর: '#6b7280',
  মেরুন: '#7f1d1d',
  সোনালি: '#eab308',
};

const WHITE_COLOR_NAMES = new Set(['white', 'pure white', 'snow white', 'off white', 'off-white', 'ivory', 'সাদা']);

export function resolveColorHex(name?: string, hexCode?: string): string {
  const cleanName = (name || '').trim().toLowerCase();
  const cleanHex = (hexCode || '').trim().toLowerCase();

  const isHexWhiteOrEmpty =
    !cleanHex ||
    cleanHex === '#fff' ||
    cleanHex === '#ffffff' ||
    cleanHex === 'white' ||
    cleanHex === 'transparent';

  // If a real non-white hex was provided, trust it
  if (!isHexWhiteOrEmpty && /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(cleanHex)) {
    return cleanHex;
  }

  // Exact match by color name
  if (cleanName && COLOR_NAME_HEX_MAP[cleanName]) {
    return COLOR_NAME_HEX_MAP[cleanName];
  }

  // Substring match (longest key first so "navy blue" wins over "blue", "dark green" over "green")
  if (cleanName) {
    const sortedKeys = Object.keys(COLOR_NAME_HEX_MAP).sort((a, b) => b.length - a.length);
    for (const key of sortedKeys) {
      if (cleanName.includes(key)) {
        return COLOR_NAME_HEX_MAP[key];
      }
    }
  }

  // If explicitly white, return white; otherwise fall back to slate so it's never a misleading blank white box
  if (WHITE_COLOR_NAMES.has(cleanName) || cleanHex === '#ffffff' || cleanHex === '#fff') {
    return '#ffffff';
  }

  return '#64748b';
}

export function resolveTrueColorHex(_name?: string, hexCode?: string): string | null {
  const clean = (hexCode || '').trim();
  if (!clean) return null;
  const lower = clean.toLowerCase();
  if (
    lower === 'transparent' ||
    lower === 'none' ||
    lower === 'inherit' ||
    lower === 'initial' ||
    lower === 'unset'
  ) {
    return null;
  }

  // Strictly accept ONLY genuine stored CSS hex / rgb / hsl color values — never guess or invent
  if (/^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(clean)) {
    return clean;
  }
  if (/^(rgba?|hsla?)\(\s*[\d.,\s/%deg]+\)$/i.test(clean)) {
    return clean;
  }

  return null;
}
