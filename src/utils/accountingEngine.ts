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

export interface AutomaticOrderIncomeRow {
  orderId: string;
  customerName: string;
  deliveredDate: string; // YYYY-MM-DD in Asia/Dhaka
  /** Exact CURRENT final total of the delivered order (never superseded amounts) */
  originalFinalTotal: number;
  /** Linked Super Admin correction adjustments (+/−) attached to this order */
  adjustments: AccountingIncome[];
  adjustmentTotal: number;
  /** Effective net order income = originalFinalTotal + adjustmentTotal */
  effectiveTotal: number;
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
  return toDhakaYmd(order.updatedAt) || toDhakaYmd(order.createdAt);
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

/**
 * Computes automatic delivered-order income rows for a period (or all-time when range is null).
 * - Deduplicates orders by `id` (each delivered order counted EXACTLY ONCE).
 * - Only canonical `Delivered` orders count as income.
 * - Attaches linked `order_adjustment` entries from `incomes` without mutating the order.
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
  /** Delivered COD amount still held by courier (কুরিয়ার পাওনা — NOT cash income yet) */
  courierReceivableTotal: number;
  courierReceivableCount: number;
} {
  // Deduplicate orders by ID (keep latest entry if duplicated) — strictly exclude stamped TEST orders
  const uniqueOrders = new Map<string, Order>();
  for (const o of orders || []) {
    if (!o || !o.id) continue;
    if ((o as any).isTest === true || (o as any).isTestOrder === true || (o as any).dataMode === 'test') {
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
  let courierReceivableTotal = 0;
  let courierReceivableCount = 0;

  for (const order of uniqueOrders.values()) {
    // Only Delivered (or legacy Completed) orders are eligible
    if (normalizeCanonicalStage(order.orderStatus) !== 'Delivered') continue;

    const deliveredDate = resolveOrderDeliveredYmd(order);
    const isCod = isCodOrderForCollection(order);

    if (isCod) {
      const ledger = computeOrderCodLedger(order);

      // Track uncollected Delivered COD strictly as কুরিয়ার পাওনা (NOT cash income)
      if (ledger.remainingAmount > 0) {
        courierReceivableTotal += ledger.remainingAmount;
        courierReceivableCount += 1;
      }

      const allOrderAdj = (adjByOrder.get(order.id) || []).sort((a, b) =>
        (b.createdAt || '').localeCompare(a.createdAt || '')
      );

      // Case 1: Order uses the immutable COD collection/reversal ledger
      if (ledger.entries.length > 0) {
        // Non-COD manual order adjustments (kept as adjustments)
        const codRefIds = new Set(ledger.entries.map((e) => e.id));
        const nonCodAdjustments = allOrderAdj.filter(
          (a) =>
            !a.reference ||
            (!codRefIds.has(a.reference) &&
              a.sourceName !== 'COD আদায়' &&
              a.sourceName !== 'COD আদায় বাতিল')
        );
        const codAccountingEntries = allOrderAdj.filter(
          (a) =>
            (a.reference && codRefIds.has(a.reference)) ||
            a.sourceName === 'COD আদায়' ||
            a.sourceName === 'COD আদায় বাতিল'
        );

        // Compute net COD cash collected within the active accounting period (by collection/reversal date!)
        // Deduplicates between AccountingIncome docs and order.codCollections by reference === entry.id
        const accountedRefs = new Set<string>();
        let periodCodCashTotal = 0;
        let latestCodDateInRange = '';

        for (const inc of codAccountingEntries) {
          const ymd = toDhakaYmd(inc.date);
          if (inc.reference) accountedRefs.add(inc.reference);
          if (range && !isDateInPeriod(ymd, range)) continue;
          periodCodCashTotal += Number(inc.amount) || 0;
          if (!latestCodDateInRange || ymd > latestCodDateInRange) {
            latestCodDateInRange = ymd;
          }
        }

        // Fallback for any codCollections entry whose AccountingIncome doc has not synced yet
        for (const e of ledger.entries) {
          if (accountedRefs.has(e.id)) continue;
          const ymd = e.collectedDateYmd || toDhakaYmd(e.collectedAt);
          if (range && !isDateInPeriod(ymd, range)) continue;
          const signed =
            e.type === 'collect'
              ? Math.max(0, Math.round(Number(e.amount) || 0))
              : -Math.max(0, Math.round(Number(e.amount) || 0));
          periodCodCashTotal += signed;
          if (!latestCodDateInRange || ymd > latestCodDateInRange) {
            latestCodDateInRange = ymd;
          }
        }

        // Also include verified delivery advance on delivery-only COD orders if delivered in range
        const periodAdvancePortion =
          ledger.advancePaid > 0 && (!range || isDateInPeriod(deliveredDate, range))
            ? ledger.advancePaid
            : 0;

        const periodNonCodAdj = nonCodAdjustments.filter(
          (a) => !range || isDateInPeriod(toDhakaYmd(a.date), range)
        );
        const nonCodAdjTotal = periodNonCodAdj.reduce(
          (sum, a) => sum + (Number(a.amount) || 0),
          0
        );

        const baseIncome = periodCodCashTotal + periodAdvancePortion;
        const effectiveTotal = baseIncome + nonCodAdjTotal;

        if (baseIncome !== 0 || nonCodAdjTotal !== 0) {
          originalOrderIncomeTotal += baseIncome;
          orderAdjustmentsTotal += nonCodAdjTotal;
          rows.push({
            orderId: order.id,
            customerName: order.deliveryName || order.customerName || '—',
            deliveredDate: latestCodDateInRange || deliveredDate,
            originalFinalTotal: baseIncome,
            adjustments: periodNonCodAdj,
            adjustmentTotal: nonCodAdjTotal,
            effectiveTotal,
          });
        }
        continue;
      }

      // Case 2: Legacy COD order already Paid before codCollections existed (preserve historical accounting 100%)
      if (ledger.isLegacyCollected) {
        const effectiveDate = ledger.lastCollectedDateYmd || deliveredDate;
        if (range && !isDateInPeriod(effectiveDate, range)) continue;

        const originalFinalTotal = resolveOrderCurrentFinalTotal(order);
        const adjustmentTotal = allOrderAdj.reduce((sum, a) => sum + (Number(a.amount) || 0), 0);
        const effectiveTotal = originalFinalTotal + adjustmentTotal;

        originalOrderIncomeTotal += originalFinalTotal;
        orderAdjustmentsTotal += adjustmentTotal;
        rows.push({
          orderId: order.id,
          customerName: order.deliveryName || order.customerName || '—',
          deliveredDate: effectiveDate,
          originalFinalTotal,
          adjustments: allOrderAdj,
          adjustmentTotal,
          effectiveTotal,
        });
        continue;
      }

      // Case 3: Delivered COD order NOT YET COLLECTED -> stays in কুরিয়ার পাওনা, NOT cash income!
      // If it had a verified delivery advance, only the collected advance counts as income.
      if (ledger.advancePaid > 0 && (!range || isDateInPeriod(deliveredDate, range))) {
        const adjustmentTotal = allOrderAdj.reduce((sum, a) => sum + (Number(a.amount) || 0), 0);
        const effectiveTotal = ledger.advancePaid + adjustmentTotal;
        originalOrderIncomeTotal += ledger.advancePaid;
        orderAdjustmentsTotal += adjustmentTotal;
        rows.push({
          orderId: order.id,
          customerName: order.deliveryName || order.customerName || '—',
          deliveredDate,
          originalFinalTotal: ledger.advancePaid,
          adjustments: allOrderAdj,
          adjustmentTotal,
          effectiveTotal,
        });
      }
      continue;
    }

    // Non-COD (Full Prepaid) Delivered order: unchanged
    if (range && !isDateInPeriod(deliveredDate, range)) continue;

    const originalFinalTotal = resolveOrderCurrentFinalTotal(order);
    const adjustments = (adjByOrder.get(order.id) || []).sort((a, b) =>
      (b.createdAt || '').localeCompare(a.createdAt || '')
    );
    const adjustmentTotal = adjustments.reduce((sum, a) => sum + (Number(a.amount) || 0), 0);
    const effectiveTotal = originalFinalTotal + adjustmentTotal;

    originalOrderIncomeTotal += originalFinalTotal;
    orderAdjustmentsTotal += adjustmentTotal;

    rows.push({
      orderId: order.id,
      customerName: order.deliveryName || order.customerName || '—',
      deliveredDate,
      originalFinalTotal,
      adjustments,
      adjustmentTotal,
      effectiveTotal,
    });
  }

  rows.sort((a, b) => b.deliveredDate.localeCompare(a.deliveredDate) || b.orderId.localeCompare(a.orderId));

  return {
    rows,
    originalOrderIncomeTotal,
    orderAdjustmentsTotal,
    effectiveOrderIncomeTotal: originalOrderIncomeTotal + orderAdjustmentsTotal,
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
