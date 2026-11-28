import { isOrderProtectionTestOrder } from './orderProtectionEngine.ts';

export type SalesPopSourceMode = 'real' | 'curated' | 'both';
export type SalesPopPosition = 'bottom-left' | 'bottom-right';
export type SalesPopTimeUnit = 'seconds' | 'minutes';

export interface SalesPopCuratedEntry {
  id: string;
  buyerName: string;
  area: string;
  productId: string;
  productNameSnapshot?: string;
  productImageSnapshot?: string;
  createdAt: string;
}

export interface SalesPopConfig {
  enabled: boolean;
  sourceMode: SalesPopSourceMode;
  position: SalesPopPosition;
  initialDelaySeconds: number;
  displayDurationSeconds: number;
  gapBetweenValue: number;
  gapBetweenUnit: SalesPopTimeUnit;
  snoozeAfterCloseValue: number;
  snoozeAfterCloseUnit: SalesPopTimeUnit;
  curatedMinMinutes: number;
  curatedMaxMinutes: number;
  entries: SalesPopCuratedEntry[];
  updatedAt: string;
}

export interface SalesPopPublicItem {
  id: string;
  buyerFirstName: string;
  area: string;
  productId: string;
  productName: string;
  productImage: string;
  timeAgoBn: string;
  source: 'real' | 'curated';
  orderTimestampMs?: number;
}

export interface SalesPopPublicConfig {
  enabled: boolean;
  sourceMode: SalesPopSourceMode;
  position: SalesPopPosition;
  initialDelaySeconds: number;
  displayDurationSeconds: number;
  gapBetweenSeconds: number;
  snoozeAfterCloseSeconds: number;
  updatedAt: string;
}

export const DEFAULT_SALES_POP_CONFIG: SalesPopConfig = {
  enabled: false,
  sourceMode: 'real',
  position: 'bottom-left',
  initialDelaySeconds: 5,
  displayDurationSeconds: 6,
  gapBetweenValue: 12,
  gapBetweenUnit: 'seconds',
  snoozeAfterCloseValue: 5,
  snoozeAfterCloseUnit: 'minutes',
  curatedMinMinutes: 5,
  curatedMaxMinutes: 120,
  entries: [],
  updatedAt: new Date(0).toISOString(),
};

const EN_TO_BN_DIGITS: Record<string, string> = {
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

export function toBnDigits(value: number | string): string {
  return String(value).replace(/[0-9]/g, (d) => EN_TO_BN_DIGITS[d] || d);
}

export function durationToSeconds(value: number, unit: SalesPopTimeUnit): number {
  const safeVal = Math.max(0, Number(value) || 0);
  return unit === 'minutes' ? Math.round(safeVal * 60) : Math.round(safeVal);
}

export function sanitizeSalesPopConfig(raw: Partial<SalesPopConfig> | null | undefined): SalesPopConfig {
  const src = raw || {};
  const sourceMode: SalesPopSourceMode =
    src.sourceMode === 'real' || src.sourceMode === 'curated' || src.sourceMode === 'both'
      ? src.sourceMode
      : DEFAULT_SALES_POP_CONFIG.sourceMode;
  const position: SalesPopPosition =
    src.position === 'bottom-right' ? 'bottom-right' : 'bottom-left';
  const gapBetweenUnit: SalesPopTimeUnit =
    src.gapBetweenUnit === 'minutes' ? 'minutes' : 'seconds';
  const snoozeAfterCloseUnit: SalesPopTimeUnit =
    src.snoozeAfterCloseUnit === 'seconds' ? 'seconds' : 'minutes';

  const initialDelaySeconds = Math.max(
    0,
    Math.min(600, Math.round(Number(src.initialDelaySeconds ?? DEFAULT_SALES_POP_CONFIG.initialDelaySeconds)))
  );
  const displayDurationSeconds = Math.max(
    2,
    Math.min(120, Math.round(Number(src.displayDurationSeconds ?? DEFAULT_SALES_POP_CONFIG.displayDurationSeconds)))
  );
  const gapBetweenValue = Math.max(
    1,
    Math.min(3600, Math.round(Number(src.gapBetweenValue ?? DEFAULT_SALES_POP_CONFIG.gapBetweenValue)))
  );
  const snoozeAfterCloseValue = Math.max(
    1,
    Math.min(1440, Math.round(Number(src.snoozeAfterCloseValue ?? DEFAULT_SALES_POP_CONFIG.snoozeAfterCloseValue)))
  );

  const rawMin = Math.max(
    1,
    Math.min(1440, Math.round(Number(src.curatedMinMinutes ?? DEFAULT_SALES_POP_CONFIG.curatedMinMinutes)))
  );
  const rawMax = Math.max(
    rawMin,
    Math.min(4320, Math.round(Number(src.curatedMaxMinutes ?? DEFAULT_SALES_POP_CONFIG.curatedMaxMinutes)))
  );

  const entries: SalesPopCuratedEntry[] = Array.isArray(src.entries)
    ? src.entries
        .filter((e) => e && typeof e === 'object')
        .map((e) => ({
          id: String(e.id || `sp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`),
          buyerName: String(e.buyerName || '').trim().slice(0, 40),
          area: String(e.area || '').trim().slice(0, 40),
          productId: String(e.productId || '').trim(),
          productNameSnapshot: e.productNameSnapshot
            ? String(e.productNameSnapshot).trim().slice(0, 120)
            : undefined,
          productImageSnapshot: e.productImageSnapshot
            ? String(e.productImageSnapshot).trim()
            : undefined,
          createdAt: String(e.createdAt || new Date().toISOString()),
        }))
        .filter((e) => Boolean(e.buyerName) && Boolean(e.area) && Boolean(e.productId))
    : [];

  return {
    enabled: Boolean(src.enabled),
    sourceMode,
    position,
    initialDelaySeconds,
    displayDurationSeconds,
    gapBetweenValue,
    gapBetweenUnit,
    snoozeAfterCloseValue,
    snoozeAfterCloseUnit,
    curatedMinMinutes: rawMin,
    curatedMaxMinutes: rawMax,
    entries,
    updatedAt: String(src.updatedAt || new Date().toISOString()),
  };
}

export function toPublicSalesPopConfig(config: SalesPopConfig): SalesPopPublicConfig {
  return {
    enabled: config.enabled,
    sourceMode: config.sourceMode,
    position: config.position,
    initialDelaySeconds: config.initialDelaySeconds,
    displayDurationSeconds: config.displayDurationSeconds,
    gapBetweenSeconds: Math.max(1, durationToSeconds(config.gapBetweenValue, config.gapBetweenUnit)),
    snoozeAfterCloseSeconds: Math.max(
      1,
      durationToSeconds(config.snoozeAfterCloseValue, config.snoozeAfterCloseUnit)
    ),
    updatedAt: config.updatedAt,
  };
}

const DISTRICT_EN_TO_BN: Record<string, string> = {
  dhaka: 'ঢাকা',
  'dhaka city': 'ঢাকা',
  'inside dhaka': 'ঢাকা',
  'sub-dhaka': 'ঢাকা',
  'outside dhaka': 'বাংলাদেশ',
  chattogram: 'চট্টগ্রাম',
  chittagong: 'চট্টগ্রাম',
  sylhet: 'সিলেট',
  rajshahi: 'রাজশাহী',
  khulna: 'খুলনা',
  barishal: 'বরিশাল',
  barisal: 'বরিশাল',
  rangpur: 'রংপুর',
  mymensingh: 'ময়মনসিংহ',
  cumilla: 'কুমিল্লা',
  comilla: 'কুমিল্লা',
  gazipur: 'গাজীপুর',
  narayanganj: 'নারায়ণগঞ্জ',
  savar: 'সাভার',
  bogura: 'বগুড়া',
  bogra: 'বগুড়া',
  jessore: 'যশোর',
  jashore: 'যশোর',
  noakhali: 'নোয়াখালী',
  feni: 'ফেনী',
  tangail: 'টাঙ্গাইল',
  dinajpur: 'দিনাজপুর',
  pabna: 'পাবনা',
  kushtia: 'কুষ্টিয়া',
  faridpur: 'ফরিদপুর',
  narsingdi: 'নরসিংদী',
  brahmanbaria: 'ব্রাহ্মণবাড়িয়া',
  chandpur: 'চাঁদপুর',
  "cox's bazar": 'কক্সবাজার',
  'coxs bazar': 'কক্সবাজার',
  manikganj: 'মানিকগঞ্জ',
  munshiganj: 'মুন্সীগঞ্জ',
  sirajganj: 'সিরাজগঞ্জ',
  naogaon: 'নওগাঁ',
  natore: 'নাটোর',
  satkhira: 'সাতক্ষীরা',
  jamalpur: 'জামালপুর',
  kishoreganj: 'কিশোরগঞ্জ',
  habiganj: 'হবিগঞ্জ',
  moulvibazar: 'মৌলভীবাজার',
  sunamganj: 'সুনামগঞ্জ',
  bhola: 'ভোলা',
  patuakhali: 'পটুয়াখালী',
  dhanmondi: 'ঢাকা',
  mirpur: 'ঢাকা',
  uttara: 'ঢাকা',
  gulshan: 'ঢাকা',
  banani: 'ঢাকা',
  mohammadpur: 'ঢাকা',
};

/**
 * STRICT PRIVACY: Returns ONLY the buyer's first name token.
 * Strips phone numbers, emails, and any subsequent words (never returns full name).
 */
export function extractFirstNameOnly(rawName: unknown): string {
  const cleaned = String(rawName || '')
    .replace(/[0-9০-৯+._@-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return '';
  const tokens = cleaned.split(' ').filter(Boolean);
  if (tokens.length === 0) return '';
  // Skip honorific prefixes like Md / Md. / Mr / Mrs / Sheikh if a real first name follows
  const prefixes = new Set(['md', 'md.', 'mr', 'mr.', 'mrs', 'mrs.', 'ms', 'ms.', 'dr', 'dr.', 'মোঃ', 'মো:', 'মো.', 'মো']);
  let picked = tokens[0];
  if (prefixes.has(picked.toLowerCase()) && tokens.length >= 2) {
    picked = tokens[1];
  }
  return picked.replace(/[,.;:!?()]+$/g, '').slice(0, 24);
}

/**
 * STRICT PRIVACY: Returns ONLY district / city / division.
 * Never returns house/road/fullAddress or phone numbers.
 */
export function extractSafeAreaOnly(order: any): string {
  const candidates = [order?.district, order?.division, order?.city, order?.deliveryZoneName];
  for (const raw of candidates) {
    const val = String(raw || '').trim();
    if (!val) continue;
    // Reject anything containing digits (could be house/road/phone) or overly long strings
    if (/[0-9০-৯]/.test(val)) continue;
    const lower = val.toLowerCase();
    if (lower === 'general' || lower === 'other' || lower === 'n/a') continue;
    if (DISTRICT_EN_TO_BN[lower]) return DISTRICT_EN_TO_BN[lower];
    // Clean single/two-word area name only (never multi-clause street address)
    const firstPart = val.split(',')[0].trim();
    if (firstPart && firstPart.length <= 24) {
      const mapped = DISTRICT_EN_TO_BN[firstPart.toLowerCase()];
      return mapped || firstPart;
    }
  }
  if (String(order?.deliveryZone || '').toLowerCase().includes('inside')) {
    return 'ঢাকা';
  }
  return 'বাংলাদেশ';
}

export function formatMinutesAgoBn(minutes: number): string {
  const m = Math.max(0, Math.floor(minutes));
  if (m < 1) return 'এইমাত্র';
  if (m < 60) return `${toBnDigits(m)} মিনিট আগে`;
  const hours = Math.floor(m / 60);
  if (hours < 24) return `${toBnDigits(hours)} ঘণ্টা আগে`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${toBnDigits(days)} দিন আগে`;
  return 'সম্প্রতি';
}

export function formatRelativeTimeBn(timestampMs: number, nowMs = Date.now()): string {
  if (!Number.isFinite(timestampMs) || timestampMs <= 0) return 'সম্প্রতি';
  const diffMinutes = Math.max(0, Math.floor((nowMs - timestampMs) / 60000));
  return formatMinutesAgoBn(diffMinutes);
}

export function parseOrderCreatedMs(order: any): number {
  const candidates = [order?.createdAt, order?.date, order?.updatedAt];
  for (const c of candidates) {
    if (!c) continue;
    if (typeof c === 'number' && Number.isFinite(c)) return c;
    if (typeof c === 'object' && typeof c.seconds === 'number') return c.seconds * 1000;
    const parsed = Date.parse(String(c));
    if (!Number.isNaN(parsed)) return parsed;
  }
  return 0;
}

/**
 * PART B Truth Rule:
 * - Only real, non-TEST orders.
 * - Cancelled, fake, spam, returned, failed, or rejected orders NEVER appear.
 */
export function isEligibleRealSalesPopOrder(order: any): boolean {
  if (!order || typeof order !== 'object') return false;
  if (isOrderProtectionTestOrder(order)) return false;
  if (order.isFakeOrder === true || order.markedFake === true || order.fakeOrder === true) {
    return false;
  }

  const status = String(order.orderStatus || order.status || '').trim().toLowerCase();
  const blockedKeywords = [
    'cancel',
    'fake',
    'spam',
    'fraud',
    'return',
    'failed',
    'reject',
    'trash',
    'deleted',
    'বাতিল',
    'ফেক',
    'ভুয়া',
    'রিটার্ন',
  ];
  if (blockedKeywords.some((k) => status.includes(k))) {
    return false;
  }

  const firstItem = Array.isArray(order.items) && order.items.length > 0 ? order.items[0] : null;
  if (!firstItem || (!firstItem.productId && !firstItem.productName)) {
    return false;
  }

  const firstName = extractFirstNameOnly(order.customerName || order.deliveryName);
  if (!firstName) return false;

  return true;
}

function deterministicMinutesForEntry(
  entryId: string,
  minMinutes: number,
  maxMinutes: number,
  seedBucket: number
): number {
  const lo = Math.max(1, Math.min(minMinutes, maxMinutes));
  const hi = Math.max(lo, maxMinutes);
  if (lo === hi) return lo;
  // Simple deterministic hash that varies gently every 10 minutes
  const key = `${entryId}:${seedBucket}`;
  let hash = 2166136261;
  for (let i = 0; i < key.length; i++) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const normalized = (hash >>> 0) / 0xffffffff;
  return Math.round(lo + normalized * (hi - lo));
}

export function buildPublicSalesPopFeed(params: {
  config: SalesPopConfig;
  orders: any[];
  products?: Array<{ id: string; name?: string; image?: string; images?: string[]; status?: string }>;
  nowMs?: number;
  maxItems?: number;
}): SalesPopPublicItem[] {
  const { config, orders, products = [] } = params;
  const nowMs = params.nowMs ?? Date.now();
  const maxItems = params.maxItems ?? 20;

  if (!config.enabled) return [];

  const productMap = new Map<string, { id: string; name: string; image: string }>();
  for (const p of products) {
    if (!p || !p.id) continue;
    const img =
      (Array.isArray(p.images) && p.images[0]) ||
      p.image ||
      '';
    productMap.set(String(p.id), {
      id: String(p.id),
      name: String(p.name || '').trim(),
      image: String(img),
    });
  }

  // 1. Build masked real-order pops (sorted newest first)
  const realItems: SalesPopPublicItem[] = [];
  if (config.sourceMode === 'real' || config.sourceMode === 'both') {
    const eligible = (Array.isArray(orders) ? orders : [])
      .filter((o) => isEligibleRealSalesPopOrder(o))
      .map((o) => ({ order: o, ts: parseOrderCreatedMs(o) }))
      .filter((x) => x.ts > 0)
      .sort((a, b) => b.ts - a.ts);

    for (const { order, ts } of eligible) {
      if (realItems.length >= maxItems) break;
      const firstItem = order.items[0];
      const pid = String(firstItem?.productId || '');
      const catalogProd = pid ? productMap.get(pid) : undefined;
      const productName =
        catalogProd?.name || String(firstItem?.productName || '').trim();
      const productImage =
        catalogProd?.image || String(firstItem?.productImage || firstItem?.image || '').trim();
      if (!productName) continue;

      const buyerFirstName = extractFirstNameOnly(order.customerName || order.deliveryName);
      if (!buyerFirstName) continue;

      const area = extractSafeAreaOnly(order);

      realItems.push({
        id: `real_${String(order.id || ts)}`,
        buyerFirstName,
        area,
        productId: pid,
        productName,
        productImage,
        timeAgoBn: formatRelativeTimeBn(ts, nowMs),
        source: 'real',
        orderTimestampMs: ts,
      });
    }
  }

  // 2. Build curated pops from owner's entries
  const curatedItems: SalesPopPublicItem[] = [];
  if (config.sourceMode === 'curated' || config.sourceMode === 'both') {
    const seedBucket = Math.floor(nowMs / (10 * 60 * 1000));
    for (const entry of config.entries || []) {
      if (!entry || !entry.buyerName || !entry.area || !entry.productId) continue;
      const catalogProd = productMap.get(entry.productId);
      const productName = catalogProd?.name || entry.productNameSnapshot || '';
      const productImage = catalogProd?.image || entry.productImageSnapshot || '';
      if (!productName) continue;

      const mins = deterministicMinutesForEntry(
        entry.id,
        config.curatedMinMinutes,
        config.curatedMaxMinutes,
        seedBucket
      );
      curatedItems.push({
        id: `curated_${entry.id}`,
        buyerFirstName: extractFirstNameOnly(entry.buyerName) || entry.buyerName.trim(),
        area: entry.area.trim(),
        productId: entry.productId,
        productName,
        productImage,
        timeAgoBn: formatMinutesAgoBn(mins),
        source: 'curated',
      });
    }
  }

  if (config.sourceMode === 'real') {
    return realItems.slice(0, maxItems);
  }
  if (config.sourceMode === 'curated') {
    return curatedItems.slice(0, maxItems);
  }

  // 'both': real orders first, owner's entries fill the gaps
  return [...realItems, ...curatedItems].slice(0, maxItems);
}

/**
 * Pure route guard: Sales Pops NEVER appear on checkout, order, cart, tracking, or admin views.
 */
export function isSalesPopSuppressedOnView(params: {
  currentView: string;
  isCheckoutOpen?: boolean;
  isCartOpen?: boolean;
}): boolean {
  if (params.isCheckoutOpen || params.isCartOpen) return true;
  const view = String(params.currentView || '').trim().toLowerCase();
  const suppressedViews = new Set([
    'checkout',
    'order-success',
    'thank-you',
    'cart',
    'track',
    'track-order',
    'orders',
    'my-orders',
    'admin-dashboard',
    'admin',
    'login',
    'register',
    'auth',
  ]);
  return suppressedViews.has(view);
}
