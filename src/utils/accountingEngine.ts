import type {
  AccountingDistribution,
  AccountingIncome,
  AccountingInvestment,
  AccountingPartner,
  AccountingPeriodPreset,
  AccountingProfitRule,
  AccountingSpend,
  Order,
} from '../types/index.ts';
import {
  computeOrderFinancials,
  normalizeCanonicalStage,
} from './orderStatusMachine.ts';
import {
  computeOrderCodLedger,
  isCodOrderForCollection,
} from './codCollectionEngine.ts';

// ============================================================================
// SUPER-ADMIN ACCOUNTING ENGINE (100% Pure Domain Logic)
// Strictly separate from Costs & Expenses. Read-only access to delivered orders.
// ============================================================================

const DHAKA_TZ = 'Asia/Dhaka';
const BN_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];

export const ACCOUNTING_SPEND_CATEGORIES: string[] = [
  'ডেলিভারি ও কুরিয়ার',
  'প্যাকেজিং ও কার্টন',
  'ফ্রেইট ও শিপিং',
  'পণ্য / সাপ্লায়ার ক্রয়',
  'মার্কেটিং ও বিজ্ঞাপন',
  'অফিস ও গোডাউন ভাড়া',
  'স্টাফ বেতন ও ভাতা',
  'ইউটিলিটি ও ইন্টারনেট',
  'সফটওয়্যার ও ক্লাউড টুলস',
  'ক্ষতিগ্রস্ত ও হারানো পার্সেল',
  'অন্যান্য পরিচালন ব্যয়',
];

export const ACCOUNTING_INCOME_SOURCES: string[] = [
  'ডেলিভারি ভলিউম ক্যাশব্যাক',
  'সাপ্লায়ার / ডিস্ট্রিবিউটর রিবেট',
  'স্ক্র্যাপ ও পুরনো কার্টন বিক্রি',
  'অ্যাফিলিয়েট ও প্রমোশন কমিশন',
  'হোলসেল / বাল্ক রিসেল মার্জিন',
  'সার্ভিস ও প্রায়োরিটি ফি',
  'কনসালটেশন আয়',
  'ব্যাংক ও ওয়ালেট বোনাস',
  'বিনিয়োগ মুনাফা',
  'ব্যাংক অ্যাকাউন্ট মুনাফা',
  'বিবিধ অন্যান্য আয়',
];

export const BUILTIN_PROFIT_RULE_IDS = {
  INVESTMENT: 'builtin_investment',
  WORK: 'builtin_work',
  COMBINED: 'builtin_combined',
  FIXED: 'builtin_fixed',
  EQUAL: 'builtin_equal',
} as const;

export function getDefaultBuiltInProfitRules(): AccountingProfitRule[] {
  const nowISO = '2026-01-01T00:00:00.000Z';
  return [
    {
      id: BUILTIN_PROFIT_RULE_IDS.INVESTMENT,
      name: 'ইনভেস্টমেন্ট অনুযায়ী',
      ruleType: 'investment',
      isBuiltIn: true,
      isActive: true,
      createdBy: 'System',
      createdAt: nowISO,
      updatedAt: nowISO,
    },
    {
      id: BUILTIN_PROFIT_RULE_IDS.WORK,
      name: 'কাজ অনুযায়ী',
      ruleType: 'work',
      isBuiltIn: true,
      isActive: false,
      partnerShares: {},
      createdBy: 'System',
      createdAt: nowISO,
      updatedAt: nowISO,
    },
    {
      id: BUILTIN_PROFIT_RULE_IDS.COMBINED,
      name: 'ইনভেস্টমেন্ট + কাজ',
      ruleType: 'combined',
      isBuiltIn: true,
      isActive: false,
      investmentWeight: 70,
      workWeight: 30,
      partnerShares: {},
      createdBy: 'System',
      createdAt: nowISO,
      updatedAt: nowISO,
    },
    {
      id: BUILTIN_PROFIT_RULE_IDS.FIXED,
      name: 'ফিক্সড %',
      ruleType: 'fixed',
      isBuiltIn: true,
      isActive: false,
      partnerShares: {},
      createdBy: 'System',
      createdAt: nowISO,
      updatedAt: nowISO,
    },
    {
      id: BUILTIN_PROFIT_RULE_IDS.EQUAL,
      name: 'সমান ভাগ',
      ruleType: 'equal',
      isBuiltIn: true,
      isActive: false,
      createdBy: 'System',
      createdAt: nowISO,
      updatedAt: nowISO,
    },
  ];
}

/**
 * Merges Firestore-stored profitRules with the 5 built-in rules so all 5 built-ins
 * are always available, preserving any saved custom weights/shares and active flag.
 */
export function mergeProfitRules(storedRules: AccountingProfitRule[]): AccountingProfitRule[] {
  const defaults = getDefaultBuiltInProfitRules();
  const storedMap = new Map<string, AccountingProfitRule>();
  for (const r of storedRules) {
    if (r && r.id) storedMap.set(r.id, r);
  }

  const mergedBuiltIns = defaults.map((def) => {
    const saved = storedMap.get(def.id);
    if (!saved) return def;
    return {
      ...def,
      ...saved,
      isBuiltIn: true,
    };
  });

  const customRules = storedRules
    .filter((r) => r && r.id && !defaults.some((d) => d.id === r.id))
    .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));

  const all = [...mergedBuiltIns, ...customRules];
  const hasActive = all.some((r) => r.isActive);
  if (!hasActive && all.length > 0) {
    all[0] = { ...all[0], isActive: true };
  }
  return all;
}

// ============================================================================
// BANGLA FORMATTERS & DHAKA DATE HELPERS
// ============================================================================

export function toBanglaNum(input: string | number): string {
  return String(input).replace(/\d/g, (d) => BN_DIGITS[Number(d)] ?? d);
}

export function formatNumberBn(value: number, maxDecimals: number = 0): string {
  const safe = Number.isFinite(value) ? value : 0;
  const formatted = safe.toLocaleString('en-IN', {
    minimumFractionDigits: 0,
    maximumFractionDigits: maxDecimals,
  });
  return toBanglaNum(formatted);
}

export function formatTakaBn(amount: number, showSign: boolean = false): string {
  const safe = Number.isFinite(amount) ? Math.round(amount) : 0;
  const sign = safe < 0 ? '−' : showSign && safe > 0 ? '+' : '';
  const abs = Math.abs(safe);
  return `${sign}৳${toBanglaNum(abs.toLocaleString('en-IN'))}`;
}

export function formatPercentBn(pct: number): string {
  const safe = Number.isFinite(pct) ? pct : 0;
  const rounded = Math.round(safe * 100) / 100;
  const text = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
  return `${toBanglaNum(text)}%`;
}

export function getTodayDhakaYmd(now: Date = new Date()): string {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: DHAKA_TZ,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(now);
    const y = parts.find((p) => p.type === 'year')?.value || '2026';
    const m = parts.find((p) => p.type === 'month')?.value || '01';
    const d = parts.find((p) => p.type === 'day')?.value || '01';
    return `${y}-${m}-${d}`;
  } catch {
    return now.toISOString().slice(0, 10);
  }
}

export function toDhakaYmd(isoOrYmd?: string): string {
  if (!isoOrYmd) return '';
  const trimmed = isoOrYmd.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  const dt = new Date(trimmed);
  if (Number.isNaN(dt.getTime())) return '';
  return getTodayDhakaYmd(dt);
}

export function formatBanglaDate(isoOrYmd?: string): string {
  if (!isoOrYmd) return '—';
  const ymd = toDhakaYmd(isoOrYmd);
  if (!ymd) return '—';
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1, 12, 0, 0));
  try {
    return new Intl.DateTimeFormat('bn-BD', {
      timeZone: DHAKA_TZ,
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    }).format(dt);
  } catch {
    return toBanglaNum(ymd);
  }
}

export function formatBanglaDateTime(iso?: string): string {
  if (!iso) return '—';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return formatBanglaDate(iso);
  try {
    const dateStr = new Intl.DateTimeFormat('bn-BD', {
      timeZone: DHAKA_TZ,
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    }).format(dt);
    const timeStr = new Intl.DateTimeFormat('bn-BD', {
      timeZone: DHAKA_TZ,
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(dt);
    return `${dateStr}, ${timeStr}`;
  } catch {
    return toBanglaNum(iso);
  }
}

export function formatBanglaMonthShort(ym: string): string {
  const [y, m] = ym.split('-').map(Number);
  if (!y || !m) return ym;
  const dt = new Date(Date.UTC(y, m - 1, 15, 12, 0, 0));
  try {
    return new Intl.DateTimeFormat('bn-BD', {
      timeZone: DHAKA_TZ,
      month: 'short',
      year: '2-digit',
    }).format(dt);
  } catch {
    return toBanglaNum(ym);
  }
}

// ============================================================================
// PERIOD FILTER ENGINE
// ============================================================================

export interface AccountingPeriodRange {
  preset: AccountingPeriodPreset;
  from: string; // YYYY-MM-DD
  to: string; // YYYY-MM-DD
  labelBn: string;
}

export function resolveAccountingPeriod(
  preset: AccountingPeriodPreset,
  customFrom?: string,
  customTo?: string,
  now: Date = new Date()
): AccountingPeriodRange {
  const today = getTodayDhakaYmd(now);
  const [year, month] = today.split('-').map(Number);

  if (preset === 'this_month') {
    const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const mm = String(month).padStart(2, '0');
    return {
      preset,
      from: `${year}-${mm}-01`,
      to: `${year}-${mm}-${String(lastDay).padStart(2, '0')}`,
      labelBn: 'এই মাস',
    };
  }

  if (preset === 'last_month') {
    const prevDate = new Date(Date.UTC(year, month - 2, 1));
    const py = prevDate.getUTCFullYear();
    const pm = prevDate.getUTCMonth() + 1;
    const lastDay = new Date(Date.UTC(py, pm, 0)).getUTCDate();
    const mm = String(pm).padStart(2, '0');
    return {
      preset,
      from: `${py}-${mm}-01`,
      to: `${py}-${mm}-${String(lastDay).padStart(2, '0')}`,
      labelBn: 'গত মাস',
    };
  }

  if (preset === 'this_year') {
    return {
      preset,
      from: `${year}-01-01`,
      to: `${year}-12-31`,
      labelBn: 'এই বছর',
    };
  }

  const from = customFrom && /^\d{4}-\d{2}-\d{2}$/.test(customFrom) ? customFrom : `${year}-01-01`;
  const to = customTo && /^\d{4}-\d{2}-\d{2}$/.test(customTo) ? customTo : today;
  const [safeFrom, safeTo] = from <= to ? [from, to] : [to, from];
  return {
    preset: 'custom',
    from: safeFrom,
    to: safeTo,
    labelBn: `${formatBanglaDate(safeFrom)} – ${formatBanglaDate(safeTo)}`,
  };
}

export function isDateInPeriod(ymd: string, range: AccountingPeriodRange): boolean {
  if (!ymd) return false;
  return ymd >= range.from && ymd <= range.to;
}

// ============================================================================
// DELIVERED ORDER INCOME ENGINE
// FINAL-TOTAL RULE & CORRECTION RIGHT (Owner's explicit rules, 2026-11-23)
// ============================================================================

export type OrderLedgerCollectionStage =
  | 'cod_pending'
  | 'cod_partial'
  | 'collected'
  | 'prepaid';

export interface AutomaticOrderIncomeRow {
  orderId: string;
  customerName: string;
  deliveredDate: string; // YYYY-MM-DD in Asia/Dhaka (confirmed/collected/delivered effective date)
  /** Exact CURRENT final total of the order (never superseded amounts) */
  originalFinalTotal: number;
  /** Linked Super Admin manual correction adjustments (+/−) attached to this order */
  adjustments: AccountingIncome[];
  adjustmentTotal: number;
  /** Effective net order income = originalFinalTotal + adjustmentTotal */
  effectiveTotal: number;
  /** Order ledger stage: COD আদায় বাকি vs partial vs collected cash vs prepaid */
  ledgerStage: OrderLedgerCollectionStage;
  /** Human-readable Bengali payment/collection status badge */
  ledgerStatusLabelBn: string;
  /** Collected cash / prepaid portion (৳) */
  collectedAmount: number;
  /** Uncollected COD receivable portion ("COD আদায় বাকি", ৳) */
  codPendingAmount: number;
  /** Canonical payment method when collected ('Cash' | 'bKash' | 'Bank Transfer' | 'Other') */
  paymentMethod: 'Cash' | 'bKash' | 'Bank Transfer' | 'Other';
}

export const AUTO_ORDER_LEDGER_ORIGINS = new Set([
  'order_confirmed_auto',
  'order_cod_settled_offset',
  'order_reversal_auto',
  'COD Collection',
]);

/**
 * Maps any raw order/collection payment method string into the strict Accounting
 * paymentMethod enum allowed by Firestore rules: 'Cash' | 'bKash' | 'Bank Transfer' | 'Other'.
 */
export function mapOrderPaymentMethodToAccounting(
  rawMethod?: string | null
): 'Cash' | 'bKash' | 'Bank Transfer' | 'Other' {
  const m = String(rawMethod || '').trim().toLowerCase();
  if (!m) return 'Cash';
  if (
    m.includes('bkash') ||
    m.includes('বিকাশ') ||
    m.includes('nagad') ||
    m.includes('নগদ') ||
    m.includes('rocket') ||
    m.includes('রকেট') ||
    m.includes('upay') ||
    m.includes('mobile') ||
    m.includes('মোবাইল')
  ) {
    return 'bKash';
  }
  if (
    m.includes('bank') ||
    m.includes('ব্যাংক') ||
    m.includes('card') ||
    m.includes('ssl') ||
    m.includes('transfer')
  ) {
    return 'Bank Transfer';
  }
  if (m.includes('cash') || m.includes('নগদ টাকা') || m.includes('ক্যাশ') || m === 'cod') {
    return 'Cash';
  }
  return 'Other';
}

export function isOrderAccountingConfirmedStage(orderStatus?: string | null): boolean {
  const stage = normalizeCanonicalStage(orderStatus);
  return (
    stage === 'Confirmed' ||
    stage === 'Processing' ||
    stage === 'Shipped' ||
    stage === 'Delivered'
  );
}

export function isOrderAccountingReversedStage(orderStatus?: string | null): boolean {
  const stage = normalizeCanonicalStage(orderStatus);
  if (stage === 'Returned' || stage === 'Cancelled') return true;
  const raw = String(orderStatus || '').trim().toLowerCase();
  return (
    raw === 'rejected' ||
    raw === 'refunded' ||
    raw === 'fake' ||
    raw === 'fake order' ||
    raw === 'spam' ||
    raw === 'failed delivery' ||
    raw === 'delivery failed'
  );
}

/**
 * Resolves the date an order was Confirmed (timeline Confirmed -> confirmedAt -> createdAt -> updatedAt).
 */
export function resolveOrderConfirmedYmd(order: Order): string {
  const timeline = Array.isArray(order.timeline) ? order.timeline : [];
  for (let i = 0; i < timeline.length; i++) {
    const ev = timeline[i];
    if (normalizeCanonicalStage(ev?.status) === 'Confirmed' && ev?.timestamp) {
      const ymd = toDhakaYmd(ev.timestamp);
      if (ymd) return ymd;
    }
  }
  if (order.confirmedAt) {
    const ymd = toDhakaYmd(order.confirmedAt);
    if (ymd) return ymd;
  }
  return (
    toDhakaYmd(order.createdAt || (order as any).date) ||
    toDhakaYmd(order.updatedAt) ||
    getTodayDhakaYmd()
  );
}

/**
 * Resolves the date an order became Delivered (timeline Delivered timestamp -> updatedAt -> createdAt).
 */
export function resolveOrderDeliveredYmd(order: Order): string {
  const timeline = Array.isArray(order.timeline) ? order.timeline : [];
  for (let i = timeline.length - 1; i >= 0; i--) {
    const ev = timeline[i];
    if (normalizeCanonicalStage(ev?.status) === 'Delivered' && ev?.timestamp) {
      const ymd = toDhakaYmd(ev.timestamp);
      if (ymd) return ymd;
    }
  }
  return toDhakaYmd(order.updatedAt) || toDhakaYmd(order.createdAt || (order as any).date);
}

/**
 * Resolves the order's CURRENT final total (Final-Total Rule):
 * Mirrors live edits and discounts (`subtotal + delivery - discount`, matching `totalAmount`).
 * Superseded historical amounts are never summed.
 */
export function resolveOrderCurrentFinalTotal(order: Order): number {
  const fin = computeOrderFinancials(order);
  return Math.max(0, Number(fin.totalAmount || 0));
}

function sanitizeLedgerDocKey(orderId: string): string {
  return String(orderId || '')
    .trim()
    .replace(/[^A-Za-z0-9_-]/g, '_')
    .slice(0, 80);
}

export function getOrderConfirmLedgerDocId(orderId: string): string {
  return `ord_sale_${sanitizeLedgerDocKey(orderId)}`;
}

export function getOrderReversalLedgerDocId(orderId: string): string {
  return `ord_rev_${sanitizeLedgerDocKey(orderId)}`;
}

export function getOrderCodSettleOffsetDocId(orderId: string, entryKey: string): string {
  return `ord_settle_${sanitizeLedgerDocKey(orderId)}_${sanitizeLedgerDocKey(entryKey)}`.slice(
    0,
    140
  );
}

export function getOrderCodLegacyCollectDocId(orderId: string): string {
  return `ord_codcol_${sanitizeLedgerDocKey(orderId)}`;
}

/**
 * Pure deterministic ledger posting builder for a single order.
 * Generates idempotent `/incomes` documents compliant with Firestore rules:
 *  - Confirmed/active non-test order -> posts order total under "COD আদায় বাকি" (or prepaid method).
 *  - COD collected -> moves collected amount from "COD আদায় বাকি" (negative offset) into collected cash method.
 *  - Returned/Cancelled -> posts a matching reversal doc so stored net = 0 (never deletes history).
 */
export function buildOrderLedgerSyncDocs(params: {
  order: Order;
  existingIncomes: AccountingIncome[];
  actorName: string;
  actorEmail?: string;
  nowIso?: string;
}): AccountingIncome[] {
  const { order, existingIncomes = [], actorName, actorEmail } = params;
  if (!order || !order.id) return [];
  if (
    (order as any).isTest === true ||
    (order as any).isTestOrder === true ||
    (order as any).dataMode === 'test' ||
    order.isIncompleteOrder
  ) {
    return [];
  }

  const nowIso = params.nowIso || new Date().toISOString();
  const safeActor = (actorName || 'System').slice(0, 120);
  const existingById = new Map<string, AccountingIncome>();
  const orderExistingDocs: AccountingIncome[] = [];
  for (const inc of existingIncomes) {
    if (!inc || !inc.id) continue;
    existingById.set(inc.id, inc);
    if (inc.linkedOrderId === order.id) {
      orderExistingDocs.push(inc);
    }
  }

  const toWrite: AccountingIncome[] = [];
  const confirmDocId = getOrderConfirmLedgerDocId(order.id);
  const reversalDocId = getOrderReversalLedgerDocId(order.id);
  const orderTotal = Math.round(resolveOrderCurrentFinalTotal(order));

  const isConfirmedActive = isOrderAccountingConfirmedStage(order.orderStatus);
  const isReversed = isOrderAccountingReversedStage(order.orderStatus);

  // 1. Returned / Cancelled / Rejected / Fake -> reverse any posted amount cleanly
  if (isReversed) {
    const hasSaleDoc = existingById.has(confirmDocId);
    const hasCodDocs = orderExistingDocs.some(
      (d) =>
        d.sourceOrigin === 'COD Collection' ||
        d.sourceOrigin === 'order_confirmed_auto' ||
        d.sourceName === 'COD আদায়'
    );
    if ((hasSaleDoc || hasCodDocs) && !existingById.has(reversalDocId)) {
      const netAutoPosted = orderExistingDocs
        .filter(
          (d) =>
            AUTO_ORDER_LEDGER_ORIGINS.has(d.sourceOrigin || '') ||
            d.sourceName === 'COD আদায়' ||
            d.sourceName === 'COD আদায় বাতিল'
        )
        .reduce((sum, d) => sum + (Number(d.amount) || 0), 0);

      if (Math.round(netAutoPosted) !== 0) {
        const revDate =
          toDhakaYmd(order.updatedAt) ||
          toDhakaYmd(order.createdAt || (order as any).date) ||
          getTodayDhakaYmd();
        toWrite.push({
          id: reversalDocId,
          entryKind: 'order_adjustment',
          sourceName: 'অর্ডার রিভার্সাল (রিটার্ন/বাতিল)',
          title: `অর্ডার রিভার্সাল — #${order.id}`,
          sourceOrigin: 'order_reversal_auto',
          paymentMethod: 'Other',
          reference: `ORDER_REVERSAL:${order.id}`,
          amount: -Math.round(netAutoPosted),
          date: revDate,
          linkedOrderId: order.id,
          linkedOrderOriginalTotal: orderTotal,
          note: `অর্ডার #${order.id} (${order.orderStatus}) হওয়ায় হিসাবখাতার আয় স্বয়ংক্রিয়ভাবে রিভার্স করা হয়েছে।`,
          createdBy: safeActor,
          ...(actorEmail ? { createdByEmail: actorEmail } : {}),
          createdAt: nowIso,
          updatedAt: nowIso,
        });
      }
    }
    return toWrite;
  }

  // Only Confirmed / Processing / Shipped / Delivered orders post sales
  if (!isConfirmedActive || orderTotal <= 0) {
    return [];
  }

  const isCod = isCodOrderForCollection(order);
  const codLedger = isCod ? computeOrderCodLedger(order) : null;
  const confirmedYmd = resolveOrderConfirmedYmd(order);

  // 2. Post initial confirmed-order sale entry (idempotent by deterministic doc ID)
  if (!existingById.has(confirmDocId)) {
    const initialMethod = isCod
      ? 'Other'
      : mapOrderPaymentMethodToAccounting(order.paymentMethod);
    const initialSource = isCod ? 'COD আদায় বাকি' : 'অর্ডার বিক্রয় (অগ্রিম পরিশোধ)';

    const saleDoc: AccountingIncome = {
      id: confirmDocId,
      entryKind: 'order_adjustment',
      sourceName: initialSource,
      title: isCod
        ? `COD আদায় বাকি — #${order.id}`
        : `অর্ডার বিক্রয় — #${order.id}`,
      sourceOrigin: 'order_confirmed_auto',
      paymentMethod: initialMethod,
      reference: `ORDER_CONFIRM:${order.id}`,
      amount: orderTotal,
      date: confirmedYmd,
      linkedOrderId: order.id,
      linkedOrderOriginalTotal: orderTotal,
      note: isCod
        ? `অর্ডার #${order.id} (${order.deliveryName || order.customerName || 'কাস্টমার'}) কনফার্ম হওয়ায় COD আদায় বাকি হিসেবে হিসাবখাতায় যুক্ত হয়েছে।`
        : `অর্ডার #${order.id} (${order.deliveryName || order.customerName || 'কাস্টমার'}) অগ্রিম পরিশোধিত বিক্রয় হিসেবে হিসাবখাতায় যুক্ত হয়েছে।`,
      createdBy: safeActor,
      ...(actorEmail ? { createdByEmail: actorEmail } : {}),
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    toWrite.push(saleDoc);
    existingById.set(saleDoc.id, saleDoc);
    orderExistingDocs.push(saleDoc);
  }

  // 3. For COD orders with recorded collection(s), move collected amount out of "COD আদায় বাকি"
  //    into collected cash under the recorded method (zero double-counting!)
  if (isCod && codLedger) {
    // 3a. Structured codCollections entries
    if (codLedger.entries.length > 0) {
      for (const entry of codLedger.entries) {
        const entryAmt = Math.round(Number(entry.amount) || 0);
        if (entryAmt <= 0) continue;
        const entryDate =
          entry.collectedDateYmd || toDhakaYmd(entry.collectedAt) || confirmedYmd;
        const offsetId = getOrderCodSettleOffsetDocId(order.id, entry.id);

        if (!existingById.has(offsetId)) {
          const isCollect = entry.type === 'collect';
          const offsetDoc: AccountingIncome = {
            id: offsetId,
            entryKind: 'order_adjustment',
            sourceName: isCollect
              ? 'COD আদায় বাকি → নগদ স্থানান্তর'
              : 'COD আদায় বাতিল → বাকি পুনঃস্থাপন',
            title: isCollect
              ? `COD আদায় বাকি সমন্বয় — #${order.id}`
              : `COD বাকি পুনঃস্থাপন — #${order.id}`,
            sourceOrigin: 'order_cod_settled_offset',
            paymentMethod: 'Other',
            reference: `COD_SETTLE_OFFSET:${entry.id}`,
            amount: isCollect ? -entryAmt : entryAmt,
            date: entryDate,
            linkedOrderId: order.id,
            linkedOrderOriginalTotal: orderTotal,
            note: isCollect
              ? `অর্ডার #${order.id} এর ৳${entryAmt.toLocaleString('en-BD')} COD আদায় হওয়ায় "COD আদায় বাকি" থেকে আদায়কৃত অর্থে স্থানান্তরিত।`
              : `অর্ডার #${order.id} এর ৳${entryAmt.toLocaleString('en-BD')} COD আদায় বাতিল হওয়ায় পুনরায় "COD আদায় বাকি"-তে যুক্ত।`,
            createdBy: safeActor,
            ...(actorEmail ? { createdByEmail: actorEmail } : {}),
            createdAt: nowIso,
            updatedAt: nowIso,
          };
          toWrite.push(offsetDoc);
          existingById.set(offsetDoc.id, offsetDoc);
        }

        // Also ensure collected cash doc exists if missing (e.g. legacy/backfill sync)
        const hasCashDoc = orderExistingDocs.some(
          (d) =>
            d.reference === entry.id ||
            (entry.accountingIncomeId && d.id === entry.accountingIncomeId)
        );
        if (!hasCashDoc) {
          const cashId =
            entry.accountingIncomeId ||
            `ord_codcash_${sanitizeLedgerDocKey(order.id)}_${sanitizeLedgerDocKey(entry.id)}`.slice(
              0,
              140
            );
          if (!existingById.has(cashId)) {
            const isCollect = entry.type === 'collect';
            const method = mapOrderPaymentMethodToAccounting(
              (entry as any).paymentMethod || 'Cash'
            );
            const cashDoc: AccountingIncome = {
              id: cashId,
              entryKind: 'order_adjustment',
              sourceName: isCollect ? 'COD আদায়' : 'COD আদায় বাতিল',
              title: isCollect
                ? `COD আদায় — #${order.id}`
                : `COD আদায় বাতিল — #${order.id}`,
              sourceOrigin: 'COD Collection',
              paymentMethod: method,
              reference: entry.id,
              amount: isCollect ? entryAmt : -entryAmt,
              date: entryDate,
              linkedOrderId: order.id,
              linkedOrderOriginalTotal: orderTotal,
              note: isCollect
                ? `COD টাকা আদায় (অর্ডার #${order.id})`
                : `COD আদায় বাতিল (অর্ডার #${order.id})`,
              createdBy: entry.staffName || safeActor,
              ...(actorEmail ? { createdByEmail: actorEmail } : {}),
              createdAt: nowIso,
              updatedAt: nowIso,
            };
            toWrite.push(cashDoc);
            existingById.set(cashDoc.id, cashDoc);
          }
        }
      }
    } else if (codLedger.isLegacyCollected && codLedger.collectedAmount > 0) {
      // 3b. Legacy already-Paid Delivered COD order without codCollections array
      const legacyDate =
        codLedger.lastCollectedDateYmd || resolveOrderDeliveredYmd(order) || confirmedYmd;
      const legacyOffsetId = getOrderCodSettleOffsetDocId(order.id, 'legacy');
      const legacyCashId = getOrderCodLegacyCollectDocId(order.id);
      const collectedAmt = Math.round(codLedger.collectedAmount);

      if (!existingById.has(legacyOffsetId)) {
        toWrite.push({
          id: legacyOffsetId,
          entryKind: 'order_adjustment',
          sourceName: 'COD আদায় বাকি → নগদ স্থানান্তর',
          title: `COD আদায় বাকি সমন্বয় — #${order.id}`,
          sourceOrigin: 'order_cod_settled_offset',
          paymentMethod: 'Other',
          reference: `COD_SETTLE_OFFSET:legacy_${order.id}`,
          amount: -collectedAmt,
          date: legacyDate,
          linkedOrderId: order.id,
          linkedOrderOriginalTotal: orderTotal,
          note: `পূর্বের আদায়কৃত অর্ডার #${order.id} এর ৳${collectedAmt.toLocaleString('en-BD')} "COD আদায় বাকি" থেকে আদায়কৃত নগদে স্থানান্তরিত।`,
          createdBy: safeActor,
          ...(actorEmail ? { createdByEmail: actorEmail } : {}),
          createdAt: nowIso,
          updatedAt: nowIso,
        });
      }
      if (!existingById.has(legacyCashId)) {
        toWrite.push({
          id: legacyCashId,
          entryKind: 'order_adjustment',
          sourceName: 'COD আদায়',
          title: `COD আদায় — #${order.id}`,
          sourceOrigin: 'COD Collection',
          paymentMethod: 'Cash',
          reference: `legacy_paid_${order.id}`,
          amount: collectedAmt,
          date: legacyDate,
          linkedOrderId: order.id,
          linkedOrderOriginalTotal: orderTotal,
          note: `পূর্বের আদায়কৃত COD অর্ডার #${order.id} (ব্যাকফিল)।`,
          createdBy: safeActor,
          ...(actorEmail ? { createdByEmail: actorEmail } : {}),
          createdAt: nowIso,
          updatedAt: nowIso,
        });
      }
    }
  }

  return toWrite;
}

/**
 * Computes automatic order income rows for a period (or all-time when range is null).
 * - Deduplicates orders by `id` (each non-test order counted EXACTLY ONCE).
 * - Confirmed / Processing / Shipped / Delivered orders count in the ledger:
 *    - Uncollected COD orders appear clearly as "COD আদায় বাকি".
 *    - Collected COD orders appear under their collected cash method (zero double-counting).
 *    - Full prepaid orders appear under their prepaid method.
 *    - Returned / Cancelled / Rejected / Fake orders contribute ৳0 net.
 * - Attaches linked manual Super Admin `order_adjustment` entries without double-counting
 *   auto-generated order sync / COD offset / reversal docs.
 */
export function computeDeliveredOrderIncomes(
  orders: Order[],
  incomes: AccountingIncome[],
  range: AccountingPeriodRange | null
): {
  rows: AutomaticOrderIncomeRow[];
  originalOrderIncomeTotal: number;
  orderAdjustmentsTotal: number;
  effectiveOrderIncomeTotal: number;
  /** Collected cash + prepaid order income */
  collectedOrderIncomeTotal: number;
  /** Confirmed/In-Transit/Delivered COD receivable ("COD আদায় বাকি") */
  codPendingIncomeTotal: number;
  codPendingOrderCount: number;
  /** Delivered COD amount still held by courier (কুরিয়ার পাওনা) */
  courierReceivableTotal: number;
  courierReceivableCount: number;
} {
  // Deduplicate orders by ID (keep latest entry if duplicated) — strictly exclude stamped TEST orders
  const uniqueOrders = new Map<string, Order>();
  for (const o of orders || []) {
    if (!o || !o.id) continue;
    if (
      (o as any).isTest === true ||
      (o as any).isTestOrder === true ||
      (o as any).dataMode === 'test' ||
      o.isIncompleteOrder
    ) {
      continue;
    }
    uniqueOrders.set(o.id, o);
  }

  // Group linked order adjustments by orderId
  const adjByOrder = new Map<string, AccountingIncome[]>();
  for (const inc of incomes || []) {
    if (inc.entryKind === 'order_adjustment' && inc.linkedOrderId) {
      const list = adjByOrder.get(inc.linkedOrderId) || [];
      list.push(inc);
      adjByOrder.set(inc.linkedOrderId, list);
    }
  }

  const rows: AutomaticOrderIncomeRow[] = [];
  let originalOrderIncomeTotal = 0;
  let orderAdjustmentsTotal = 0;
  let collectedOrderIncomeTotal = 0;
  let codPendingIncomeTotal = 0;
  let codPendingOrderCount = 0;
  let courierReceivableTotal = 0;
  let courierReceivableCount = 0;

  for (const order of uniqueOrders.values()) {
    // Returned / Cancelled / Pending / Incomplete orders do NOT contribute active order income
    if (!isOrderAccountingConfirmedStage(order.orderStatus)) continue;

    const orderTotal = resolveOrderCurrentFinalTotal(order);
    if (orderTotal <= 0) continue;

    const stage = normalizeCanonicalStage(order.orderStatus);
    const confirmedDate = resolveOrderConfirmedYmd(order);
    const deliveredDate = stage === 'Delivered' ? resolveOrderDeliveredYmd(order) : confirmedDate;
    const isCod = isCodOrderForCollection(order);

    // Filter out auto-generated ledger sync docs so ONLY manual Super Admin adjustments show as corrections
    const allOrderAdj = (adjByOrder.get(order.id) || []).sort((a, b) =>
      (b.createdAt || '').localeCompare(a.createdAt || '')
    );
    const manualCorrections = allOrderAdj.filter(
      (a) =>
        !AUTO_ORDER_LEDGER_ORIGINS.has(a.sourceOrigin || '') &&
        a.sourceName !== 'COD আদায়' &&
        a.sourceName !== 'COD আদায় বাতিল' &&
        a.sourceName !== 'COD আদায় বাকি' &&
        !String(a.id || '').startsWith('ord_sale_') &&
        !String(a.id || '').startsWith('ord_settle_') &&
        !String(a.id || '').startsWith('ord_rev_') &&
        !String(a.id || '').startsWith('ord_cod')
    );

    if (isCod) {
      const ledger = computeOrderCodLedger(order);

      // Track Delivered-but-uncollected COD for courier receivable summary
      if (stage === 'Delivered' && ledger.remainingAmount > 0) {
        courierReceivableTotal += ledger.remainingAmount;
        courierReceivableCount += 1;
      }

      // Resolve latest collected method from stored COD income doc or entry
      const codIncomeDoc = allOrderAdj.find(
        (a) => a.sourceOrigin === 'COD Collection' || a.sourceName === 'COD আদায়'
      );
      const collectedMethod: 'Cash' | 'bKash' | 'Bank Transfer' | 'Other' =
        codIncomeDoc?.paymentMethod
          ? mapOrderPaymentMethodToAccounting(codIncomeDoc.paymentMethod)
          : 'Cash';

      const collectedAmount = Math.min(
        orderTotal,
        Math.max(0, Math.round(ledger.collectedAmount + ledger.advancePaid))
      );
      const codPendingAmount = Math.max(0, Math.round(orderTotal - collectedAmount));

      // Effective date: collection date if fully collected, otherwise confirmed/delivered date
      const effectiveDate =
        codPendingAmount === 0
          ? ledger.lastCollectedDateYmd || deliveredDate || confirmedDate
          : confirmedDate || deliveredDate;

      if (range && !isDateInPeriod(effectiveDate, range)) continue;

      const periodManualCorrections = manualCorrections.filter(
        (a) => !range || isDateInPeriod(toDhakaYmd(a.date), range)
      );
      const adjustmentTotal = periodManualCorrections.reduce(
        (sum, a) => sum + (Number(a.amount) || 0),
        0
      );
      const effectiveTotal = orderTotal + adjustmentTotal;

      const ledgerStage: OrderLedgerCollectionStage =
        codPendingAmount === 0
          ? 'collected'
          : collectedAmount > 0
          ? 'cod_partial'
          : 'cod_pending';

      const methodBn =
        collectedMethod === 'Cash'
          ? 'নগদ'
          : collectedMethod === 'bKash'
          ? 'বিকাশ'
          : collectedMethod === 'Bank Transfer'
          ? 'ব্যাংক'
          : 'অন্যান্য';
      const ledgerStatusLabelBn =
        ledgerStage === 'collected'
          ? `আদায় সম্পন্ন (${methodBn})`
          : ledgerStage === 'cod_partial'
          ? `আংশিক আদায় (${methodBn}) · COD বাকি`
          : 'COD আদায় বাকি';

      originalOrderIncomeTotal += orderTotal;
      orderAdjustmentsTotal += adjustmentTotal;
      collectedOrderIncomeTotal += collectedAmount;
      if (codPendingAmount > 0) {
        codPendingIncomeTotal += codPendingAmount;
        codPendingOrderCount += 1;
      }

      rows.push({
        orderId: order.id,
        customerName: order.deliveryName || order.customerName || '—',
        deliveredDate: effectiveDate,
        originalFinalTotal: orderTotal,
        adjustments: periodManualCorrections,
        adjustmentTotal,
        effectiveTotal,
        ledgerStage,
        ledgerStatusLabelBn,
        collectedAmount,
        codPendingAmount,
        paymentMethod: ledgerStage === 'cod_pending' ? 'Other' : collectedMethod,
      });
      continue;
    }

    // Non-COD (Full Prepaid) Confirmed/Delivered order
    const effectiveDate = confirmedDate || deliveredDate;
    if (range && !isDateInPeriod(effectiveDate, range)) continue;

    const periodManualCorrections = manualCorrections.filter(
      (a) => !range || isDateInPeriod(toDhakaYmd(a.date), range)
    );
    const adjustmentTotal = periodManualCorrections.reduce(
      (sum, a) => sum + (Number(a.amount) || 0),
      0
    );
    const effectiveTotal = orderTotal + adjustmentTotal;
    const prepaidMethod = mapOrderPaymentMethodToAccounting(order.paymentMethod);

    originalOrderIncomeTotal += orderTotal;
    orderAdjustmentsTotal += adjustmentTotal;
    collectedOrderIncomeTotal += orderTotal;

    const prepaidMethodBn =
      prepaidMethod === 'Cash'
        ? 'নগদ'
        : prepaidMethod === 'bKash'
        ? 'বিকাশ'
        : prepaidMethod === 'Bank Transfer'
        ? 'ব্যাংক'
        : 'অন্যান্য';

    rows.push({
      orderId: order.id,
      customerName: order.deliveryName || order.customerName || '—',
      deliveredDate: effectiveDate,
      originalFinalTotal: orderTotal,
      adjustments: periodManualCorrections,
      adjustmentTotal,
      effectiveTotal,
      ledgerStage: 'prepaid',
      ledgerStatusLabelBn: `অগ্রিম পরিশোধ (${prepaidMethodBn})`,
      collectedAmount: orderTotal,
      codPendingAmount: 0,
      paymentMethod: prepaidMethod,
    });
  }

  rows.sort(
    (a, b) =>
      b.deliveredDate.localeCompare(a.deliveredDate) || b.orderId.localeCompare(a.orderId)
  );

  return {
    rows,
    originalOrderIncomeTotal,
    orderAdjustmentsTotal,
    effectiveOrderIncomeTotal: originalOrderIncomeTotal + orderAdjustmentsTotal,
    collectedOrderIncomeTotal,
    codPendingIncomeTotal,
    codPendingOrderCount,
    courierReceivableTotal,
    courierReceivableCount,
  };
}

// ============================================================================
// PROFIT-SHARE RULE ENGINE (Section 6 — Built-in 5 + Custom Rules + Calculator)
// ============================================================================

export interface PartnerShareComputation {
  partnerId: string;
  partnerName: string;
  status: 'active' | 'inactive';
  netInvested: number;
  investmentPercent: number;
  workPercent: number;
  sharePercent: number;
}

export interface ProfitRuleEvaluation {
  rule: AccountingProfitRule;
  shares: PartnerShareComputation[];
  totalAssignedPercent: number;
  isValidPercentSum: boolean;
  validationWarningBn?: string;
}

export function getPartnerNetInvestmentMap(investments: AccountingInvestment[]): Map<string, number> {
  const map = new Map<string, number>();
  for (const inv of investments || []) {
    if (!inv || !inv.partnerId) continue;
    const prev = map.get(inv.partnerId) || 0;
    map.set(inv.partnerId, prev + (Number(inv.amount) || 0));
  }
  return map;
}

/**
 * Computes every partner's share % under the specified profit-share rule.
 * Active partners participate in profit sharing; inactive partners get 0%.
 */
export function evaluateProfitShareRule(
  partners: AccountingPartner[],
  investments: AccountingInvestment[],
  rule: AccountingProfitRule
): ProfitRuleEvaluation {
  const invMap = getPartnerNetInvestmentMap(investments);
  const activePartners = (partners || []).filter((p) => p.status === 'active');

  // Total positive net capital across active partners
  const totalActiveCapital = activePartners.reduce(
    (sum, p) => sum + Math.max(0, invMap.get(p.id) || 0),
    0
  );

  const rawPartnerShares = rule.partnerShares || {};
  const shares: PartnerShareComputation[] = (partners || []).map((p) => {
    const netInvested = invMap.get(p.id) || 0;
    const isActive = p.status === 'active';
    const investmentPercent =
      isActive && totalActiveCapital > 0
        ? (Math.max(0, netInvested) / totalActiveCapital) * 100
        : 0;
    const manualWorkOrFixed = isActive ? Math.max(0, Number(rawPartnerShares[p.id] || 0)) : 0;

    let sharePercent = 0;
    if (isActive) {
      if (rule.ruleType === 'investment') {
        sharePercent = investmentPercent;
      } else if (rule.ruleType === 'equal') {
        sharePercent = activePartners.length > 0 ? 100 / activePartners.length : 0;
      } else if (rule.ruleType === 'work') {
        sharePercent = manualWorkOrFixed;
      } else if (rule.ruleType === 'fixed') {
        sharePercent = manualWorkOrFixed;
      } else if (rule.ruleType === 'combined') {
        const invW = Math.max(0, Math.min(100, Number(rule.investmentWeight ?? 70)));
        const workW = Math.max(0, Math.min(100, Number(rule.workWeight ?? 100 - invW)));
        const wSum = invW + workW;
        if (wSum > 0) {
          sharePercent = (investmentPercent * invW + manualWorkOrFixed * workW) / wSum;
        }
      }
    }

    return {
      partnerId: p.id,
      partnerName: p.name,
      status: p.status,
      netInvested,
      investmentPercent,
      workPercent: manualWorkOrFixed,
      sharePercent,
    };
  });

  const totalAssignedPercent = shares.reduce((s, x) => s + x.sharePercent, 0);
  const roundedTotal = Math.round(totalAssignedPercent * 100) / 100;

  let isValidPercentSum = true;
  let validationWarningBn: string | undefined;

  if (activePartners.length === 0) {
    isValidPercentSum = false;
    validationWarningBn = 'কোনো সক্রিয় পার্টনার নেই — আগে পার্টনার যোগ করুন।';
  } else if (rule.ruleType === 'investment' && totalActiveCapital <= 0) {
    isValidPercentSum = false;
    validationWarningBn = 'ইনভেস্টমেন্ট অনুযায়ী ভাগ করতে সক্রিয় পার্টনারদের ইনভেস্টমেন্ট যোগ করুন।';
  } else if (rule.ruleType === 'fixed' || rule.ruleType === 'work') {
    if (Math.abs(roundedTotal - 100) > 0.01) {
      isValidPercentSum = false;
      validationWarningBn = `মোট শতকরা হার ১০০% হতে হবে (বর্তমান মোট: ${formatPercentBn(roundedTotal)})`;
    }
  } else if (rule.ruleType === 'combined') {
    const workSum = activePartners.reduce(
      (s, p) => s + Math.max(0, Number(rawPartnerShares[p.id] || 0)),
      0
    );
    const invW = Number(rule.investmentWeight ?? 70);
    const workW = Number(rule.workWeight ?? 30);
    if (Math.abs(invW + workW - 100) > 0.01) {
      isValidPercentSum = false;
      validationWarningBn = `ইনভেস্টমেন্ট ও কাজের ওজন মোট ১০০% হতে হবে (বর্তমান: ${formatPercentBn(invW + workW)})`;
    } else if (workW > 0 && Math.abs(workSum - 100) > 0.01) {
      isValidPercentSum = false;
      validationWarningBn = `কাজের অংশের মোট ১০০% হতে হবে (বর্তমান: ${formatPercentBn(workSum)})`;
    } else if (invW > 0 && totalActiveCapital <= 0) {
      isValidPercentSum = false;
      validationWarningBn = 'ইনভেস্টমেন্ট অংশ হিসাব করতে পার্টনারদের ইনভেস্টমেন্ট যোগ করুন।';
    }
  }

  return {
    rule,
    shares,
    totalAssignedPercent: roundedTotal,
    isValidPercentSum,
    validationWarningBn,
  };
}

export interface CalculatedPartnerAllocation {
  partnerId: string;
  partnerName: string;
  sharePercent: number;
  exactAmount: number;
  roundedAmount: number;
}

/**
 * "লাভ ভাগের হিসাব" calculator:
 * Divides a given profit amount across active partners under the rule,
 * rounding sensibly to whole Taka and returning any rounding remainder transparently.
 * Example: Partner A 80%, Partner B 20%, Profit ৳100 -> A = ৳80, B = ৳20, remainder = ৳0.
 */
export function calculateProfitSplit(
  profitAmount: number,
  shares: PartnerShareComputation[]
): {
  profitPool: number;
  allocations: CalculatedPartnerAllocation[];
  totalAllocated: number;
  roundingRemainder: number;
} {
  const safePool = Number.isFinite(profitAmount) ? profitAmount : 0;
  const activeShares = shares.filter((s) => s.status === 'active');

  const allocations: CalculatedPartnerAllocation[] = activeShares.map((s) => {
    const exactAmount = (safePool * s.sharePercent) / 100;
    // Truncate toward zero so we never over-allocate beyond the profit pool; remainder stays explicit
    const roundedAmount =
      Math.abs(exactAmount - Math.round(exactAmount)) < 1e-6
        ? Math.round(exactAmount)
        : exactAmount >= 0
        ? Math.floor(exactAmount)
        : Math.ceil(exactAmount);

    return {
      partnerId: s.partnerId,
      partnerName: s.partnerName,
      sharePercent: s.sharePercent,
      exactAmount,
      roundedAmount,
    };
  });

  const totalAllocated = allocations.reduce((sum, a) => sum + a.roundedAmount, 0);
  const roundingRemainder = Math.round((safePool - totalAllocated) * 100) / 100;

  return {
    profitPool: safePool,
    allocations,
    totalAllocated,
    roundingRemainder: Math.abs(roundingRemainder) < 1e-6 ? 0 : roundingRemainder,
  };
}

// ============================================================================
// MONTHLY SERIES & OVERVIEW AGGREGATIONS
// ============================================================================

export interface MonthlyAccountingPoint {
  ym: string; // YYYY-MM
  labelBn: string;
  income: number;
  spend: number;
  netProfit: number;
}

export function buildMonthlyAccountingSeries(
  orders: Order[],
  incomes: AccountingIncome[],
  spends: AccountingSpend[],
  range: AccountingPeriodRange
): MonthlyAccountingPoint[] {
  // Determine which months to display:
  // - For this_year or custom spanning >= 2 months: every month from range.from to range.to (capped at 12 months)
  // - For single-month preset (this_month / last_month): 6 months ending at range.to so trend charts are rich and meaningful
  const [endY, endM] = range.to.split('-').map(Number);
  const [startY, startM] = range.from.split('-').map(Number);

  const monthsDiff = (endY - startY) * 12 + (endM - startM) + 1;
  const monthKeys: string[] = [];

  if (range.preset === 'this_month' || range.preset === 'last_month' || monthsDiff <= 1) {
    for (let offset = 5; offset >= 0; offset--) {
      const dt = new Date(Date.UTC(endY, endM - 1 - offset, 1));
      const ym = `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`;
      monthKeys.push(ym);
    }
  } else {
    const count = Math.min(12, Math.max(1, monthsDiff));
    for (let i = 0; i < count; i++) {
      const dt = new Date(Date.UTC(startY, startM - 1 + i, 1));
      const ym = `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`;
      monthKeys.push(ym);
    }
  }

  const bucketMap = new Map<string, { income: number; spend: number }>();
  for (const ym of monthKeys) {
    bucketMap.set(ym, { income: 0, spend: 0 });
  }

  // Delivered order incomes (all-time, then bucketed by deliveredDate month)
  const allDelivered = computeDeliveredOrderIncomes(orders, incomes, null);
  for (const row of allDelivered.rows) {
    const ym = row.deliveredDate.slice(0, 7);
    const bucket = bucketMap.get(ym);
    if (bucket) {
      bucket.income += row.effectiveTotal;
    }
  }

  // Manual incomes
  for (const inc of incomes || []) {
    if (inc.entryKind !== 'manual') continue;
    const ym = toDhakaYmd(inc.date).slice(0, 7);
    const bucket = bucketMap.get(ym);
    if (bucket) {
      bucket.income += Number(inc.amount) || 0;
    }
  }

  // Spends
  for (const sp of spends || []) {
    const ym = toDhakaYmd(sp.date).slice(0, 7);
    const bucket = bucketMap.get(ym);
    if (bucket) {
      bucket.spend += Number(sp.amount) || 0;
    }
  }

  return monthKeys.map((ym) => {
    const b = bucketMap.get(ym) || { income: 0, spend: 0 };
    return {
      ym,
      labelBn: formatBanglaMonthShort(ym),
      income: Math.round(b.income),
      spend: Math.round(b.spend),
      netProfit: Math.round(b.income - b.spend),
    };
  });
}

export interface PartnerSummaryRow {
  partner: AccountingPartner;
  netInvested: number;
  totalDeposits: number;
  totalWithdrawals: number;
  investmentPercent: number;
  totalSpentAllTime: number;
  periodSpent: number;
  activeSharePercent: number;
  periodProfitShare: number;
  totalDistributedReceived: number;
}

export function buildPartnerSummaries(params: {
  partners: AccountingPartner[];
  investments: AccountingInvestment[];
  spends: AccountingSpend[];
  distributions: AccountingDistribution[];
  activeRule: AccountingProfitRule;
  periodNetProfit: number;
  range: AccountingPeriodRange;
}): {
  evaluation: ProfitRuleEvaluation;
  rows: PartnerSummaryRow[];
  totalNetInvestment: number;
} {
  const { partners, investments, spends, distributions, activeRule, periodNetProfit, range } = params;
  const evaluation = evaluateProfitShareRule(partners, investments, activeRule);
  const shareByPartner = new Map(evaluation.shares.map((s) => [s.partnerId, s]));
  const profitSplit = calculateProfitSplit(periodNetProfit, evaluation.shares);
  const periodProfitByPartner = new Map(
    profitSplit.allocations.map((a) => [a.partnerId, a.roundedAmount])
  );

  let totalNetInvestment = 0;
  for (const inv of investments || []) {
    totalNetInvestment += Number(inv.amount) || 0;
  }

  const rows: PartnerSummaryRow[] = (partners || []).map((partner) => {
    let totalDeposits = 0;
    let totalWithdrawals = 0;
    for (const inv of investments || []) {
      if (inv.partnerId !== partner.id) continue;
      const amt = Number(inv.amount) || 0;
      if (amt >= 0) totalDeposits += amt;
      else totalWithdrawals += Math.abs(amt);
    }
    const netInvested = totalDeposits - totalWithdrawals;

    let totalSpentAllTime = 0;
    let periodSpent = 0;
    for (const sp of spends || []) {
      if (sp.spenderType === 'partner' && sp.partnerId === partner.id) {
        const amt = Number(sp.amount) || 0;
        totalSpentAllTime += amt;
        if (isDateInPeriod(toDhakaYmd(sp.date), range)) {
          periodSpent += amt;
        }
      }
    }

    let totalDistributedReceived = 0;
    for (const dist of distributions || []) {
      const alloc = (dist.allocations || []).find((a) => a.partnerId === partner.id);
      if (alloc) totalDistributedReceived += Number(alloc.amount) || 0;
    }

    const shareInfo = shareByPartner.get(partner.id);

    return {
      partner,
      netInvested,
      totalDeposits,
      totalWithdrawals,
      investmentPercent: shareInfo?.investmentPercent ?? 0,
      totalSpentAllTime,
      periodSpent,
      activeSharePercent: shareInfo?.sharePercent ?? 0,
      periodProfitShare:
        partner.status === 'active' ? (periodProfitByPartner.get(partner.id) ?? 0) : 0,
      totalDistributedReceived,
    };
  });

  return {
    evaluation,
    rows,
    totalNetInvestment,
  };
}
