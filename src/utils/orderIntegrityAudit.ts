import type {
  ActivityLog,
  CartActivity,
  IncompleteOrderRecord,
  Order,
  StockLog,
} from '../types/index.ts';
import { isUnifiedTestOrder } from './salesAnalytics.ts';

// ============================================================================
// ORDER INTEGRITY, GAP AUDIT & ADMIN-ONLY TEST-HINT UTILITIES
// Read-only analysis helpers: NEVER invent, fabricate, mutate, or delete data.
// ============================================================================

export function normalizeOrderIdKey(raw?: string | null): string {
  return String(raw || '')
    .trim()
    .replace(/^#/, '')
    .toUpperCase();
}

/**
 * Resolve an order from the Orders collection by `id`, `siteOrderNumber`, or `orderNumber`.
 */
export function resolveOrderByAnyId(
  orders: Order[],
  rawOrderId?: string | null
): Order | null {
  const key = normalizeOrderIdKey(rawOrderId);
  if (!key || !Array.isArray(orders) || orders.length === 0) return null;
  for (const o of orders) {
    if (!o) continue;
    if (normalizeOrderIdKey(o.id) === key) return o;
    if (o.siteOrderNumber && normalizeOrderIdKey(o.siteOrderNumber) === key) return o;
    if ((o as any).orderNumber && normalizeOrderIdKey((o as any).orderNumber) === key) return o;
  }
  return null;
}

export function extractKbOrderIdsFromText(text?: string | null): string[] {
  if (!text) return [];
  const matches = String(text).match(/\bKB-\d{4,10}\b/gi);
  if (!matches) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const m of matches) {
    const norm = m.toUpperCase();
    if (!seen.has(norm)) {
      seen.add(norm);
      out.push(norm);
    }
  }
  return out;
}

export function parseKbSequenceNumber(orderId?: string | null): number | null {
  const norm = normalizeOrderIdKey(orderId);
  const m = norm.match(/^KB-(\d+)$/);
  if (!m) return null;
  const num = parseInt(m[1], 10);
  return Number.isFinite(num) ? num : null;
}

export type OrderGapReferenceSource =
  | 'stock_history'
  | 'incomplete_order'
  | 'cart_activity'
  | 'activity_log';

export interface OrderGapReference {
  source: OrderGapReferenceSource;
  sourceLabelBn: string;
  sourceLabelEn: string;
  detailBn: string;
  detailEn: string;
  timestamp?: string;
  recordId?: string;
}

export interface MissingOrderGapEntry {
  orderId: string;
  sequenceNumber: number;
  references: OrderGapReference[];
  summaryBn: string;
  summaryEn: string;
  hasReferences: boolean;
}

export interface OrderIdGapReport {
  minOrderId: string | null;
  maxOrderId: string | null;
  minSequence: number | null;
  maxSequence: number | null;
  existingKbOrderCount: number;
  missingCount: number;
  missingWithReferencesCount: number;
  /** Unified total missing IDs across in-range gaps and referenced out-of-range/non-KB IDs */
  totalMissingCount: number;
  /** Unified total missing IDs that have at least one non-test reference elsewhere */
  totalReferencedCount: number;
  missingEntries: MissingOrderGapEntry[];
  /** Missing non-KB or out-of-range order IDs still referenced elsewhere */
  otherMissingReferencedIds: MissingOrderGapEntry[];
}

export interface OrderIdGapRange {
  id: string;
  startOrderId: string;
  endOrderId: string;
  startSeq: number;
  endSeq: number;
  count: number;
  hasReferences: boolean;
  referencedCount: number;
  entries: MissingOrderGapEntry[];
}

/**
 * Groups consecutive missing KB sequence IDs into compact ranges
 * (e.g., `KB-404010 – KB-404015 (6)`) while preserving single referenced IDs
 * and non-KB IDs as individual rows.
 */
export function groupMissingGapEntriesIntoRanges(
  entries: MissingOrderGapEntry[],
  options: { referencedOnly?: boolean } = {}
): OrderIdGapRange[] {
  const { referencedOnly = false } = options;
  const filtered = (Array.isArray(entries) ? entries : []).filter((e) =>
    referencedOnly ? e.hasReferences : true
  );
  if (filtered.length === 0) return [];

  const sequential = filtered
    .filter((e) => Number.isFinite(e.sequenceNumber) && e.sequenceNumber >= 0)
    .sort((a, b) => a.sequenceNumber - b.sequenceNumber);
  const nonSequential = filtered.filter(
    (e) => !Number.isFinite(e.sequenceNumber) || e.sequenceNumber < 0
  );

  const ranges: OrderIdGapRange[] = [];

  for (const entry of sequential) {
    const prev = ranges[ranges.length - 1];
    // Group strictly consecutive sequence numbers into the same range
    if (prev && entry.sequenceNumber === prev.endSeq + 1) {
      prev.endSeq = entry.sequenceNumber;
      prev.endOrderId = entry.orderId;
      prev.count += 1;
      prev.entries.push(entry);
      if (entry.hasReferences) {
        prev.hasReferences = true;
        prev.referencedCount += 1;
      }
    } else {
      ranges.push({
        id: entry.orderId,
        startOrderId: entry.orderId,
        endOrderId: entry.orderId,
        startSeq: entry.sequenceNumber,
        endSeq: entry.sequenceNumber,
        count: 1,
        hasReferences: entry.hasReferences,
        referencedCount: entry.hasReferences ? 1 : 0,
        entries: [entry],
      });
    }
  }

  for (const entry of nonSequential) {
    ranges.push({
      id: entry.orderId,
      startOrderId: entry.orderId,
      endOrderId: entry.orderId,
      startSeq: -1,
      endSeq: -1,
      count: 1,
      hasReferences: entry.hasReferences,
      referencedCount: entry.hasReferences ? 1 : 0,
      entries: [entry],
    });
  }

  return ranges;
}

function classifyStockLogHint(log: StockLog): { bn: string; en: string } {
  const mt = String(log.movementType || '').toLowerCase();
  const reason = String(log.reason || '').toLowerCase();
  if (
    mt === 'order_delivered' ||
    reason.includes('ডেলিভার্ড') ||
    reason.includes('delivered')
  ) {
    return { bn: 'স্টক হিস্ট্রিতে ডেলিভার্ড', en: 'Delivered in Stock History' };
  }
  if (mt === 'order_reserved' || reason.includes('রিজার্ভ') || reason.includes('reserve')) {
    return { bn: 'স্টক হিস্ট্রিতে রিজার্ভড', en: 'Reserved in Stock History' };
  }
  if (
    mt === 'return_restock' ||
    mt === 'order_returned' ||
    reason.includes('রিটার্ন') ||
    reason.includes('return')
  ) {
    return { bn: 'স্টক হিস্ট্রিতে রিটার্নড', en: 'Returned in Stock History' };
  }
  if (mt === 'damage' || reason.includes('ড্যামেজ') || reason.includes('damage')) {
    return { bn: 'স্টক হিস্ট্রিতে ড্যামেজ', en: 'Damaged in Stock History' };
  }
  return { bn: 'স্টক হিস্ট্রিতে রেফারেন্সড', en: 'Referenced in Stock History' };
}

/**
 * Read-only Order ID Gap Report across Orders, Stock History, Incomplete Orders,
 * Cart Activities, and Activity Logs.
 * Finds every missing `KB-xxxxxx` ID in the observed sequence range and lists
 * where (if anywhere) it is referenced.
 */
export function buildOrderIdGapReport(params: {
  orders: Order[];
  stockLogs?: StockLog[];
  incompleteOrders?: IncompleteOrderRecord[];
  cartActivities?: CartActivity[];
  activityLogs?: ActivityLog[];
}): OrderIdGapReport {
  const {
    orders = [],
    stockLogs = [],
    incompleteOrders = [],
    cartActivities = [],
    activityLogs = [],
  } = params;

  const existingIds = new Set<string>();
  const testOrderIds = new Set<string>();
  const existingKbNumbers: number[] = [];

  for (const o of orders) {
    if (!o) continue;
    const isTest = isUnifiedTestOrder(o);
    const idKey = normalizeOrderIdKey(o.id);
    const siteKey = o.siteOrderNumber ? normalizeOrderIdKey(o.siteOrderNumber) : '';
    const numKey = (o as any).orderNumber ? normalizeOrderIdKey((o as any).orderNumber) : '';
    if (idKey) existingIds.add(idKey);
    if (siteKey) existingIds.add(siteKey);
    if (numKey) existingIds.add(numKey);

    if (isTest) {
      if (idKey) testOrderIds.add(idKey);
      if (siteKey) testOrderIds.add(siteKey);
      if (numKey) testOrderIds.add(numKey);
      continue;
    }

    const seq =
      parseKbSequenceNumber(o.id) ??
      parseKbSequenceNumber(o.siteOrderNumber) ??
      parseKbSequenceNumber((o as any).orderNumber);
    if (seq !== null) existingKbNumbers.push(seq);
  }

  const isTestRecord = (rec: any): boolean => {
    if (!rec || typeof rec !== 'object') return false;
    if (rec.isTest === true || rec.isTestOrder === true) return true;
    if (String(rec.dataMode || '').toLowerCase() === 'test') return true;
    if (String(rec.environment || '').toLowerCase() === 'test') return true;
    const text = [rec.reason, rec.details, rec.notes, rec.action, rec.customerName]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    if (/\btest[\s_-]*order\b/.test(text) || text.includes('টেস্ট অর্ডার')) return true;
    return false;
  };

  // Collect all references to any real (non-test) order ID not in `orders`
  const refsByOrderId = new Map<string, OrderGapReference[]>();
  const addRef = (rawOrderId: string | undefined | null, ref: OrderGapReference) => {
    const norm = normalizeOrderIdKey(rawOrderId);
    if (!norm) return;
    if (existingIds.has(norm) || testOrderIds.has(norm)) return;
    const list = refsByOrderId.get(norm) || [];
    // Deduplicate identical source + recordId
    if (
      ref.recordId &&
      list.some((r) => r.source === ref.source && r.recordId === ref.recordId)
    ) {
      return;
    }
    list.push(ref);
    refsByOrderId.set(norm, list);
  };

  // 1. Stock History references (skip test-marked records)
  for (const log of stockLogs) {
    if (!log || isTestRecord(log)) continue;
    const candidateIds = new Set<string>();
    if (log.orderId) candidateIds.add(normalizeOrderIdKey(log.orderId));
    for (const id of extractKbOrderIdsFromText(log.reason)) candidateIds.add(id);
    if (candidateIds.size === 0) continue;

    const hint = classifyStockLogHint(log);
    const qtyPart =
      typeof log.quantityChanged === 'number' && log.quantityChanged !== 0
        ? ` (${log.quantityChanged > 0 ? '+' : ''}${log.quantityChanged})`
        : '';
    const prodPart = log.productName ? ` · ${log.productName}` : '';

    for (const cid of candidateIds) {
      addRef(cid, {
        source: 'stock_history',
        sourceLabelBn: hint.bn,
        sourceLabelEn: hint.en,
        detailBn: `${hint.bn}${prodPart}${qtyPart}`,
        detailEn: `${hint.en}${prodPart}${qtyPart}`,
        timestamp: log.timestamp,
        recordId: log.id,
      });
    }
  }

  // 2. Incomplete Orders references (skip test-marked leads)
  for (const lead of incompleteOrders) {
    if (!lead || !lead.convertedOrderId || isTestRecord(lead)) continue;
    const norm = normalizeOrderIdKey(lead.convertedOrderId);
    if (!norm) continue;
    const isLater = lead.status === 'converted_later';
    const who = [lead.customerName, lead.customerMobile].filter(Boolean).join(' · ');
    addRef(norm, {
      source: 'incomplete_order',
      sourceLabelBn: isLater
        ? 'অসম্পূর্ণ থেকে কনভার্টেড (পরে অর্ডার)'
        : 'অসম্পূর্ণ থেকে কনভার্টেড',
      sourceLabelEn: isLater
        ? 'Converted from Incomplete (ordered later)'
        : 'Converted from Incomplete Order',
      detailBn: `অসম্পূর্ণ অর্ডার থেকে কনভার্টেড${who ? ` · ${who}` : ''}`,
      detailEn: `Converted from Incomplete Order${who ? ` · ${who}` : ''}`,
      timestamp: lead.convertedAt || lead.updatedAt || lead.createdAt,
      recordId: lead.id,
    });
  }

  // 3. Cart Activities references (skip test-marked records)
  for (const cart of cartActivities) {
    if (!cart || isTestRecord(cart)) continue;
    const rawDirect =
      (cart as Record<string, any>).convertedOrderId ||
      (cart as Record<string, any>).orderId ||
      '';
    const ids = new Set<string>();
    if (rawDirect) ids.add(normalizeOrderIdKey(rawDirect));
    for (const id of extractKbOrderIdsFromText(cart.notes)) ids.add(id);
    if (ids.size === 0) continue;

    const who = [cart.customerName, cart.customerPhone].filter(Boolean).join(' · ');
    for (const cid of ids) {
      addRef(cid, {
        source: 'cart_activity',
        sourceLabelBn: 'কার্ট থেকে কনভার্টেড',
        sourceLabelEn: 'Converted in Cart Activities',
        detailBn: `কার্ট অ্যাক্টিভিটিতে লিংকড${who ? ` · ${who}` : ''}`,
        detailEn: `Linked in Cart Activities${who ? ` · ${who}` : ''}`,
        timestamp: cart.updatedAt || (cart as Record<string, any>).lastUpdated || cart.createdAt,
        recordId: cart.id,
      });
    }
  }

  // 4. Activity Logs references (skip test-marked records)
  for (const log of activityLogs) {
    if (!log || isTestRecord(log)) continue;
    const ids = new Set<string>();
    if (log.orderId) ids.add(normalizeOrderIdKey(log.orderId));
    if (log.targetId && /^KB-\d+$/i.test(log.targetId.trim())) {
      ids.add(normalizeOrderIdKey(log.targetId));
    }
    for (const id of extractKbOrderIdsFromText(log.details)) ids.add(id);
    if (ids.size === 0) continue;

    for (const cid of ids) {
      addRef(cid, {
        source: 'activity_log',
        sourceLabelBn: 'অ্যাক্টিভিটি লগে উল্লেখ আছে',
        sourceLabelEn: 'Referenced in Activity Logs',
        detailBn: `অ্যাক্টিভিটি লগ: ${log.action || 'অ্যাকশন'}`,
        detailEn: `Activity Log: ${log.action || 'Action'}`,
        timestamp: log.timestamp,
        recordId: log.id,
      });
    }
  }

  // Anchor observed KB sequence range STRICTLY to real (non-test) existing orders.
  // Never let stray/unverified log text inflate min/max sequence numbers.
  const allKbNumbers = [...existingKbNumbers];

  if (allKbNumbers.length === 0) {
    return {
      minOrderId: null,
      maxOrderId: null,
      minSequence: null,
      maxSequence: null,
      existingKbOrderCount: 0,
      missingCount: 0,
      missingWithReferencesCount: 0,
      totalMissingCount: 0,
      totalReferencedCount: 0,
      missingEntries: [],
      otherMissingReferencedIds: [],
    };
  }

  const minSeq = Math.min(...allKbNumbers);
  const maxSeq = Math.max(...allKbNumbers);
  const padWidth = Math.max(6, String(maxSeq).length);

  // Guard against pathological range (e.g. accidental 9-digit test ID)
  const MAX_SCAN_SPAN = 5000;
  const scanStart = maxSeq - minSeq > MAX_SCAN_SPAN ? maxSeq - MAX_SCAN_SPAN : minSeq;

  const missingEntries: MissingOrderGapEntry[] = [];
  const coveredIds = new Set<string>();

  for (let seq = scanStart; seq <= maxSeq; seq++) {
    const candidateId = `KB-${String(seq).padStart(padWidth, '0')}`;
    if (existingIds.has(candidateId)) continue;
    coveredIds.add(candidateId);

    const refs = refsByOrderId.get(candidateId) || [];
    const uniqueLabelsBn = Array.from(new Set(refs.map((r) => r.sourceLabelBn)));
    const uniqueLabelsEn = Array.from(new Set(refs.map((r) => r.sourceLabelEn)));

    missingEntries.push({
      orderId: candidateId,
      sequenceNumber: seq,
      references: refs,
      summaryBn:
        uniqueLabelsBn.length > 0
          ? uniqueLabelsBn.join(' · ')
          : 'অন্য কোথাও রেফারেন্স নেই (অর্ডার তালিকায় অনুপস্থিত)',
      summaryEn:
        uniqueLabelsEn.length > 0
          ? uniqueLabelsEn.join(' · ')
          : 'No references elsewhere (missing from Orders)',
      hasReferences: refs.length > 0,
    });
  }

  // Any referenced missing IDs outside scanned KB range (or non-KB IDs)
  const otherMissingReferencedIds: MissingOrderGapEntry[] = [];
  for (const [refId, refs] of refsByOrderId.entries()) {
    if (coveredIds.has(refId)) continue;
    const seq = parseKbSequenceNumber(refId) ?? -1;
    const uniqueLabelsBn = Array.from(new Set(refs.map((r) => r.sourceLabelBn)));
    const uniqueLabelsEn = Array.from(new Set(refs.map((r) => r.sourceLabelEn)));
    otherMissingReferencedIds.push({
      orderId: refId,
      sequenceNumber: seq,
      references: refs,
      summaryBn: uniqueLabelsBn.join(' · '),
      summaryEn: uniqueLabelsEn.join(' · '),
      hasReferences: true,
    });
  }

  const missingWithReferencesCount = missingEntries.filter((e) => e.hasReferences).length;
  const totalMissingCount = missingEntries.length + otherMissingReferencedIds.length;
  const totalReferencedCount = missingWithReferencesCount + otherMissingReferencedIds.length;

  return {
    minOrderId: `KB-${String(minSeq).padStart(padWidth, '0')}`,
    maxOrderId: `KB-${String(maxSeq).padStart(padWidth, '0')}`,
    minSequence: minSeq,
    maxSequence: maxSeq,
    existingKbOrderCount: new Set(existingKbNumbers).size,
    missingCount: missingEntries.length,
    missingWithReferencesCount,
    totalMissingCount,
    totalReferencedCount,
    missingEntries,
    otherMissingReferencedIds,
  };
}

// ============================================================================
// ADMIN-ONLY TEST-LOOKING ORDER HINT DETECTOR ("টেস্ট?")
// Never shown to customers. Never deletes, modifies, or excludes any order.
// ============================================================================

const LINK_LOCAL_IP_RE = /^169\.254\.\d{1,3}\.\d{1,3}$/;

const KEYBOARD_MASH_SUBSTRINGS = [
  'asdf',
  'sdfg',
  'dfgh',
  'fghj',
  'ghjk',
  'hjkl',
  'qwer',
  'wert',
  'erty',
  'rtyu',
  'tyui',
  'zxcv',
  'xcvb',
  'cvbn',
  'qazw',
  'wsxe',
  'edcr',
  'asda',
  'sdfs',
  'dfgd',
  'fgfg',
  'dfdf',
  'wtw',
  'ewss',
  'dsgf',
  'sadsg',
  'qweq',
];

const EXPLICIT_TEST_WORDS = new Set([
  'test',
  'testing',
  'tester',
  'demo',
  'dummy',
  'fake',
  'asdf',
  'asdfg',
  'asdfgh',
  'qwerty',
  'zxcvb',
  'zxcvbn',
  'xxx',
  'xxxx',
  'abcde',
  'abcdef',
]);

// Common valid 3+ consonant English/Banglish words/substrings so real BD names/places are never flagged
const SAFE_BANGLISH_ENGLISH_ALLOWLIST = new Set([
  'chattogram',
  'chittagong',
  'mymensingh',
  'brahmanbaria',
  'narayanganj',
  'narsingdi',
  'munshiganj',
  'manikganj',
  'keraniganj',
  'sirajganj',
  'gopalganj',
  'kishoreganj',
  'habiganj',
  'sunamganj',
  'lalmonirhat',
  'nilphamari',
  'panchagarh',
  'thakurgaon',
  'chapainawabganj',
  'khagrachhari',
  'lakshmipur',
  'shariatpur',
  'bashundhara',
  'mohammadpur',
  'mohammad',
  'mahmudul',
  'abdullah',
  'ashraful',
  'siddique',
  'chowdhury',
  'bhattacharya',
  'chakraborty',
  'mukherjee',
  'sengupta',
  'straight',
  'district',
  'hospital',
  'shopping',
  'building',
  'complex',
  'apartment',
  'express',
  'central',
  'quarter',
  'junction',
  'crossing',
  'school',
  'college',
  'stadium',
  'factory',
  'garments',
  'textile',
  'pharmacy',
  'kitchen',
  'brother',
  'brothers',
  'traders',
  'enterprise',
  'holdings',
  'hardware',
  'software',
  'graphics',
  'printing',
  'lighting',
  'electronics',
  'furniture',
  'fashion',
  'lifestyle',
  'footwear',
  'cosmetics',
  'watch',
  'smartwatch',
  'strength',
  'standard',
  'projects',
  'services',
  'products',
  'delivery',
  'bangladesh',
  'dhaka',
  'sylhet',
  'khulna',
  'rajshahi',
  'barishal',
  'rangpur',
  'comilla',
  'cumilla',
  'gazipur',
  'uttara',
  'mirpur',
  'dhanmondi',
  'gulshan',
  'banani',
  'badda',
  'rampura',
  'khilgaon',
  'motijheel',
  'farmgate',
  'shyamoli',
  'jatrabari',
  'ashulia',
  'sreepur',
  'savar',
  'tongi',
  'tangail',
  'faridpur',
  'madaripur',
  'jessore',
  'jashore',
  'kushtia',
  'bogura',
  'dinajpur',
  'noakhali',
  'chandpur',
  'pabna',
  'natore',
  'naogaon',
  'bhola',
  'patuakhali',
  'moulvibazar',
  'netrokona',
  'sherpur',
  'jamalpur',
  'kurigram',
  'gaibandha',
  'joypurhat',
  'satkhira',
  'bagerhat',
  'narail',
  'magura',
  'jhenaidah',
  'chuadanga',
  'meherpur',
  'pirojpur',
  'jhalokati',
  'barguna',
  'rangamati',
  'bandarban',
  'rajbari',
  'purbachal',
  'sector',
  'block',
  'house',
  'floor',
  'road',
  'street',
  'avenue',
  'market',
  'bazar',
  'bazaar',
  'plaza',
  'tower',
  'villa',
  'mansion',
  'garden',
  'colony',
  'housing',
  'society',
  'enclave',
  'heights',
  'palace',
  'center',
  'centre',
  'point',
  'square',
  'bridge',
  'station',
  'airport',
  'terminal',
  'thana',
  'upazila',
  'union',
  'village',
  'para',
  'palli',
  'nagar',
  'bagan',
  'mor',
  'more',
  'chowrasta',
  'chattar',
  'circle',
  'gate',
  'masjid',
  'mosque',
  'mandir',
  'church',
  'madrasa',
  'university',
  'institute',
  'academy',
  'clinic',
  'medical',
  'office',
  'branch',
  'bank',
  'store',
  'shop',
  'kenax',
]);

// Impossible English/Banglish consonant pairs at word start or awkward clusters
const IMPOSSIBLE_START_PAIRS = new Set([
  'wt', 'tw', 'ws', 'ew', 'ds', 'sd', 'df', 'fd', 'fg', 'gf', 'gh', 'hg',
  'hj', 'jh', 'jk', 'kj', 'kl', 'lk', 'zx', 'xz', 'xc', 'cx', 'cv', 'vc',
  'vb', 'bv', 'bn', 'nb', 'qw', 'wq', 'rt', 'ty', 'yt', 'dg', 'gd', 'sg',
  'gs', 'ss', 'dd', 'ff', 'gg', 'jj', 'kk', 'vv', 'ww', 'xx', 'zz',
]);

/**
 * Checks whether a single Latin alphabetic token looks like random gibberish / keyboard mash.
 */
export function isGibberishLatinToken(rawToken: string): boolean {
  const token = rawToken.toLowerCase().replace(/[^a-z]/g, '');
  if (token.length < 3) return false;
  if (SAFE_BANGLISH_ENGLISH_ALLOWLIST.has(token)) return false;
  if (EXPLICIT_TEST_WORDS.has(token)) return true;

  // Same character repeated 4+ times (e.g. "aaaaa", "sssss")
  if (/(.)\1{3,}/.test(token)) return true;

  // Short 2-char pattern repeated 3+ times (e.g. "asdasd" / "ababab" / "sdsdsd")
  if (/^([a-z]{2,3})\1{1,}$/.test(token) && token.length >= 6) {
    // Allow real words like "banana" or reduplicated Banglish words with normal vowels
    if (!/[aeiou]{1}/.test(token.slice(0, 2)) || KEYBOARD_MASH_SUBSTRINGS.some((k) => token.includes(k))) {
      return true;
    }
  }

  // Known keyboard-mash n-grams (catches "ewssadsg", "wtweet", "asdfgh", "qwerty", etc.)
  for (const mash of KEYBOARD_MASH_SUBSTRINGS) {
    if (token.includes(mash)) return true;
  }

  // 5+ letter token with ZERO vowels (a, e, i, o, u, y)
  if (token.length >= 5 && !/[aeiouy]/.test(token)) {
    return true;
  }

  // 4+ letter token starting with impossible keyboard-mash pair AND containing rare clusters
  if (token.length >= 5) {
    const start2 = token.slice(0, 2);
    if (IMPOSSIBLE_START_PAIRS.has(start2)) {
      // Check if it also has unusual ending or consonant density (avoid false positives on rare names)
      const vowels = (token.match(/[aeiouy]/g) || []).length;
      if (vowels / token.length <= 0.35 || /[^aeiouy]{3,}/.test(token)) {
        return true;
      }
    }
  }

  // 4+ consecutive consonants (excluding common Banglish/English digraphs like sh/ch/th/gh/kh/ph/bh/dh/ng/nd/nt/st/tr/pr/br/kr/gr/dr/str/nch/rsh)
  if (token.length >= 6) {
    const strippedDigraphs = token
      .replace(/(sh|ch|th|gh|kh|ph|bh|dh|ng|nk|nd|nt|st|tr|pr|br|kr|gr|dr|pl|cl|bl|fl|gl|sl|cr|fr|sp|sk|sm|sn|sw|ck)/g, 'C');
    if (/[^aeiouyC]{4,}/.test(strippedDigraphs) || /[^aeiouy]{5,}/.test(token)) {
      return true;
    }
  }

  // Very low vowel ratio on long tokens (len >= 7 with <= 1 vowel)
  if (token.length >= 7) {
    const vowels = (token.match(/[aeiouy]/g) || []).length;
    if (vowels <= 1) return true;
  }

  return false;
}

export function findGibberishTokens(text?: string | null): string[] {
  if (!text) return [];
  const raw = String(text).trim();
  if (!raw) return [];

  // Split on whitespace and punctuation; ignore tokens containing Bengali script or digits
  const tokens = raw.split(/[\s,./\\|;:!?()[\]{}\-_]+/).filter(Boolean);
  const flagged: string[] = [];
  for (const tok of tokens) {
    // Only inspect pure ASCII Latin words (never flag Bengali words or mixed street numbers like "H12B")
    if (!/^[A-Za-z]+$/.test(tok)) continue;
    if (isGibberishLatinToken(tok)) {
      flagged.push(tok);
    }
  }
  return flagged;
}

export interface TestLookingOrderHint {
  flagged: boolean;
  reasonsBn: string[];
  reasonsEn: string[];
  matchedNameTokens: string[];
  matchedAddressTokens: string[];
  isLinkLocalIp: boolean;
}

/**
 * Detects whether an order LOOKS like a test order (gibberish name/address or
 * `169.254.x.x` link-local IP). Admin-only visual hint ("টেস্ট?") — never shown
 * to customers and never auto-deletes or auto-excludes any order.
 */
export function detectTestLookingOrderHint(order?: Order | null): TestLookingOrderHint {
  if (!order) {
    return {
      flagged: false,
      reasonsBn: [],
      reasonsEn: [],
      matchedNameTokens: [],
      matchedAddressTokens: [],
      isLinkLocalIp: false,
    };
  }

  const reasonsBn: string[] = [];
  const reasonsEn: string[] = [];

  const ipCandidates = [
    order.customerIp,
    (order as any).ipAddress,
    (order as any).clientIp,
  ]
    .map((v) => String(v || '').trim())
    .filter(Boolean);

  const linkLocalIp = ipCandidates.find((ip) => LINK_LOCAL_IP_RE.test(ip));
  const isLinkLocalIp = Boolean(linkLocalIp);
  if (isLinkLocalIp && linkLocalIp) {
    reasonsBn.push(`লিংক-লোকাল IP (${linkLocalIp})`);
    reasonsEn.push(`Link-local IP (${linkLocalIp})`);
  }

  const nameText = [order.deliveryName, order.customerName]
    .filter((v, i, arr) => Boolean(v) && arr.indexOf(v) === i)
    .join(' ');
  const matchedNameTokens = findGibberishTokens(nameText);
  if (matchedNameTokens.length > 0) {
    reasonsBn.push(`অস্পষ্ট/র‍্যান্ডম নাম ("${matchedNameTokens.slice(0, 2).join(', ')}")`);
    reasonsEn.push(`Gibberish/test name ("${matchedNameTokens.slice(0, 2).join(', ')}")`);
  }

  const addressText = [
    order.fullAddress,
    typeof order.deliveryAddress === 'string' ? order.deliveryAddress : '',
    order.address,
  ]
    .filter((v, i, arr) => Boolean(v) && arr.indexOf(v) === i)
    .join(' ');
  const matchedAddressTokens = findGibberishTokens(addressText);
  if (matchedAddressTokens.length > 0) {
    reasonsBn.push(
      `অস্পষ্ট/র‍্যান্ডম ঠিকানা ("${matchedAddressTokens.slice(0, 2).join(', ')}")`
    );
    reasonsEn.push(
      `Gibberish/test address ("${matchedAddressTokens.slice(0, 2).join(', ')}")`
    );
  }

  const flagged = isLinkLocalIp || matchedNameTokens.length > 0 || matchedAddressTokens.length > 0;
  return {
    flagged,
    reasonsBn,
    reasonsEn,
    matchedNameTokens,
    matchedAddressTokens,
    isLinkLocalIp,
  };
}

/**
 * Convenience helper: returns true only when an order is NOT already marked as
 * an official test order, yet matches the admin-only "টেস্ট?" hint criteria.
 */
export function shouldShowTestHintBadge(order?: Order | null): boolean {
  if (!order) return false;
  if (isUnifiedTestOrder(order)) return false;
  return detectTestLookingOrderHint(order).flagged;
}
