import type {
  AccountingIncome,
  AccountingSpend,
  ExpenseCategory,
  ExpenseRecord,
  Order,
  OtherProfitRecord,
  OtherProfitSource,
  UserRole,
} from '../types/index.ts';
import { hasPermission } from '../lib/permissions.ts';
import {
  computeDeliveredOrderIncomes,
  formatBanglaMonthShort,
  getTodayDhakaYmd,
  toDhakaYmd,
  type AccountingPeriodRange,
} from './accountingEngine.ts';
import {
  CATEGORY_BUDGETS_STORAGE_KEY,
  COURIER_PRESETS,
  EXPENSE_CATEGORY_KEYS,
  EXPENSE_CATEGORY_META,
  OTHER_INCOME_SOURCE_META,
  PAYMENT_METHOD_OPTIONS,
  SOURCE_ORIGIN_PRESETS,
} from './costsAnalytics.ts';

// ============================================================================
// SINGLE-LEDGER MERGE MODULE: হিসাবখাতা (Accounting) × খরচ ও ব্যয় হিসাব (Costs)
// ============================================================================

export const ACCOUNTING_MAIN_TAB_ID = 'accounting' as const;
export const LEGACY_COSTS_TAB_ID = 'costs' as const;

export const EXPENSE_PERMISSION_KEYS = [
  'costs.view',
  'costs.manage',
  'expenses.view',
  'expenses.reports',
] as const;

export function isLegacyCostsTab(tab: string | null | undefined): boolean {
  return String(tab || '').trim().toLowerCase() === LEGACY_COSTS_TAB_ID;
}

export function normalizeAccountingMergedTab<T extends string>(tab: T): T | 'accounting' {
  return isLegacyCostsTab(tab) ? ACCOUNTING_MAIN_TAB_ID : tab;
}

// ============================================================================
// 1. UNIFIED 11 SPEND CATEGORIES (Carried over from Cost & Expense)
// ============================================================================

export const MERGED_SPEND_CATEGORIES: readonly string[] = EXPENSE_CATEGORY_KEYS.map(
  (key) => EXPENSE_CATEGORY_META[key].bn
);

export const SPEND_CATEGORY_KEY_TO_LABEL: Record<ExpenseCategory, string> = {
  delivery: EXPENSE_CATEGORY_META.delivery.bn,
  packaging: EXPENSE_CATEGORY_META.packaging.bn,
  shipping: EXPENSE_CATEGORY_META.shipping.bn,
  product_cost: EXPENSE_CATEGORY_META.product_cost.bn,
  marketing: EXPENSE_CATEGORY_META.marketing.bn,
  office_rent: EXPENSE_CATEGORY_META.office_rent.bn,
  salary: EXPENSE_CATEGORY_META.salary.bn,
  utilities: EXPENSE_CATEGORY_META.utilities.bn,
  software: EXPENSE_CATEGORY_META.software.bn,
  loss_damage: EXPENSE_CATEGORY_META.loss_damage.bn,
  other: EXPENSE_CATEGORY_META.other.bn,
};

const LEGACY_ACCOUNTING_SPEND_MAP: Record<string, ExpenseCategory> = {
  'পণ্য ক্রয় / সোর্সিং': 'product_cost',
  'মার্কেটিং ও বিজ্ঞাপন': 'marketing',
  'প্যাকেজিং ও ডেলিভারি': 'delivery',
  'অফিস ভাড়া ও ইউটিলিটি': 'office_rent',
  'বেতন ও ভাতা': 'salary',
  'সফটওয়্যার ও টুলস': 'software',
  'যাতায়াত ও পরিবহন': 'shipping',
  'অন্যান্য খরচ': 'other',
};

const SPEND_LABEL_TO_KEY: Record<string, ExpenseCategory> = Object.fromEntries(
  EXPENSE_CATEGORY_KEYS.map((key) => [EXPENSE_CATEGORY_META[key].bn, key])
) as Record<string, ExpenseCategory>;

export function spendCategoryToBudgetKey(rawCategory?: string | null): ExpenseCategory {
  const cleaned = String(rawCategory || '').trim();
  if (!cleaned) return 'other';
  if (cleaned in SPEND_CATEGORY_KEY_TO_LABEL) {
    return cleaned as ExpenseCategory;
  }
  if (cleaned in SPEND_LABEL_TO_KEY) {
    return SPEND_LABEL_TO_KEY[cleaned];
  }
  if (cleaned in LEGACY_ACCOUNTING_SPEND_MAP) {
    return LEGACY_ACCOUNTING_SPEND_MAP[cleaned];
  }
  // English fallback matching
  const lower = cleaned.toLowerCase();
  for (const key of EXPENSE_CATEGORY_KEYS) {
    if (EXPENSE_CATEGORY_META[key].en.toLowerCase() === lower) {
      return key;
    }
  }
  return 'other';
}

export function normalizeSpendCategory(rawCategory?: string | null): string {
  const cleaned = String(rawCategory || '').trim();
  if (!cleaned) return SPEND_CATEGORY_KEY_TO_LABEL.other;
  if (cleaned in SPEND_CATEGORY_KEY_TO_LABEL) {
    return SPEND_CATEGORY_KEY_TO_LABEL[cleaned as ExpenseCategory];
  }
  if (cleaned in SPEND_LABEL_TO_KEY) {
    return cleaned;
  }
  if (cleaned in LEGACY_ACCOUNTING_SPEND_MAP) {
    return SPEND_CATEGORY_KEY_TO_LABEL[LEGACY_ACCOUNTING_SPEND_MAP[cleaned]];
  }
  const lower = cleaned.toLowerCase();
  for (const key of EXPENSE_CATEGORY_KEYS) {
    if (EXPENSE_CATEGORY_META[key].en.toLowerCase() === lower) {
      return SPEND_CATEGORY_KEY_TO_LABEL[key];
    }
  }
  return cleaned;
}

// ============================================================================
// 2. MERGED, DEDUPLICATED MANUAL INCOME SOURCES
// ============================================================================

export const MERGED_INCOME_SOURCES: readonly string[] = [
  OTHER_INCOME_SOURCE_META.delivery_cashback.bn, // ডেলিভারি ভলিউম ক্যাশব্যাক
  OTHER_INCOME_SOURCE_META.supplier_rebate.bn, // সাপ্লায়ার / ডিস্ট্রিবিউটর রিবেট
  OTHER_INCOME_SOURCE_META.scrap_carton_sale.bn, // স্ক্র্যাপ ও পুরনো কার্টন বিক্রি
  OTHER_INCOME_SOURCE_META.affiliate_commission.bn, // অ্যাফিলিয়েট ও প্রমোশন কমিশন
  OTHER_INCOME_SOURCE_META.bulk_resale.bn, // হোলসেল / বাল্ক রিসেল মার্জিন
  OTHER_INCOME_SOURCE_META.service_charge.bn, // সার্ভিস ও প্রায়োরিটি ফি
  'কনসালটেশন আয়', // Retained unique Accounting source
  OTHER_INCOME_SOURCE_META.bonus_reward.bn, // ব্যাংক ও ওয়ালেট বোনাস
  OTHER_INCOME_SOURCE_META.investment_return.bn, // বিনিয়োগ মুনাফা
  OTHER_INCOME_SOURCE_META.bank_profit.bn, // ব্যাংক অ্যাকাউন্ট মুনাফা
  OTHER_INCOME_SOURCE_META.other_income.bn, // বিবিধ অন্যান্য আয়
];

const LEGACY_INCOME_SOURCE_ALIASES: Record<string, string> = {
  'সার্ভিস আয়': OTHER_INCOME_SOURCE_META.service_charge.bn,
  'হোলসেল / বাল্ক বিক্রয়': OTHER_INCOME_SOURCE_META.bulk_resale.bn,
  'কমিশন আয়': OTHER_INCOME_SOURCE_META.affiliate_commission.bn,
  'অন্যান্য আয়': OTHER_INCOME_SOURCE_META.other_income.bn,
};

export function normalizeIncomeSource(rawSource?: string | null): string {
  const cleaned = String(rawSource || '').trim();
  if (!cleaned) return OTHER_INCOME_SOURCE_META.other_income.bn;
  if (cleaned in OTHER_INCOME_SOURCE_META) {
    return OTHER_INCOME_SOURCE_META[cleaned as OtherProfitSource].bn;
  }
  if (cleaned in LEGACY_INCOME_SOURCE_ALIASES) {
    return LEGACY_INCOME_SOURCE_ALIASES[cleaned];
  }
  return cleaned;
}

// ============================================================================
// 3. PAYMENT METHODS & RECIPIENT / SOURCE PRESETS
// ============================================================================

export const ACCOUNTING_PAYMENT_METHODS = PAYMENT_METHOD_OPTIONS;
export const ACCOUNTING_RECIPIENT_PRESETS = COURIER_PRESETS;
export const ACCOUNTING_SOURCE_ORIGIN_PRESETS = SOURCE_ORIGIN_PRESETS;

export function normalizeAccountingPaymentMethod(raw?: string | null): string {
  const val = String(raw || '').trim().toLowerCase();
  if (!val) return 'Cash';
  if (val.includes('bkash') || val.includes('বিকাশ')) return 'bKash';
  if (val.includes('bank') || val.includes('ব্যাংক') || val.includes('transfer')) {
    return 'Bank Transfer';
  }
  if (val.includes('cash') || val.includes('নগদ')) return 'Cash';
  return 'Other';
}

export function formatAccountingPaymentMethodBn(raw?: string | null): string {
  const norm = normalizeAccountingPaymentMethod(raw);
  const found = ACCOUNTING_PAYMENT_METHODS.find((opt) => opt.value === norm);
  return found ? found.bn : String(raw || 'নগদ');
}

// ============================================================================
// 4. MONTHLY CATEGORY BUDGETS (Preserving kenax_expense_category_budgets_v1)
// ============================================================================

export interface AccountingCategoryBudgetStatus {
  key: ExpenseCategory;
  categoryLabelBn: string;
  budget: number;
  spent: number;
  ratio: number;
  percent: number;
  state: 'ok' | 'warning' | 'over';
  chartColor: string;
}

export function loadAccountingCategoryBudgets(): Partial<Record<ExpenseCategory, number>> {
  try {
    if (typeof window === 'undefined') return {};
    const raw = window.localStorage.getItem(CATEGORY_BUDGETS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    const clean: Partial<Record<ExpenseCategory, number>> = {};
    for (const key of EXPENSE_CATEGORY_KEYS) {
      const val = Number((parsed as Record<string, unknown>)[key]);
      if (Number.isFinite(val) && val > 0) clean[key] = val;
    }
    return clean;
  } catch {
    return {};
  }
}

export function saveAccountingCategoryBudgets(
  budgets: Partial<Record<ExpenseCategory, number>>
): void {
  try {
    if (typeof window === 'undefined') return;
    window.localStorage.setItem(CATEGORY_BUDGETS_STORAGE_KEY, JSON.stringify(budgets));
  } catch {
    // Ignore storage quota errors
  }
}

export function computeAccountingMonthlyBudgets(
  spends: AccountingSpend[],
  budgets: Partial<Record<ExpenseCategory, number>>,
  now: Date = new Date()
): {
  currentMonthYm: string;
  items: AccountingCategoryBudgetStatus[];
  totalBudget: number;
  totalSpentOnBudgeted: number;
} {
  const currentMonthYm = getTodayDhakaYmd(now).slice(0, 7);
  const spentByKey = new Map<ExpenseCategory, number>();

  for (const sp of spends || []) {
    const ym = toDhakaYmd(sp.date).slice(0, 7);
    if (ym !== currentMonthYm) continue;
    const key = spendCategoryToBudgetKey(sp.category);
    spentByKey.set(key, (spentByKey.get(key) || 0) + (Number(sp.amount) || 0));
  }

  const items: AccountingCategoryBudgetStatus[] = [];
  let totalBudget = 0;
  let totalSpentOnBudgeted = 0;

  for (const key of EXPENSE_CATEGORY_KEYS) {
    const budget = Number(budgets[key]) || 0;
    if (budget <= 0) continue;
    const spent = Math.round(spentByKey.get(key) || 0);
    const ratio = spent / budget;
    const state: 'ok' | 'warning' | 'over' =
      ratio > 1 ? 'over' : ratio >= 0.8 ? 'warning' : 'ok';
    totalBudget += budget;
    totalSpentOnBudgeted += spent;
    items.push({
      key,
      categoryLabelBn: EXPENSE_CATEGORY_META[key].bn,
      budget,
      spent,
      ratio,
      percent: Math.round(ratio * 100),
      state,
      chartColor: EXPENSE_CATEGORY_META[key].chartColor,
    });
  }

  items.sort((a, b) => b.ratio - a.ratio);

  return {
    currentMonthYm,
    items,
    totalBudget,
    totalSpentOnBudgeted,
  };
}

// ============================================================================
// 5. MONTHLY STATEMENT WITH RUNNING BALANCE (Print Statement)
// ============================================================================

export interface AccountingMonthlyStatementRow {
  ym: string;
  labelBn: string;
  orderIncome: number;
  manualIncome: number;
  totalIncome: number;
  spend: number;
  net: number;
  runningBalance: number;
}

export interface AccountingMonthlyStatement {
  fromYm: string;
  toYm: string;
  rows: AccountingMonthlyStatementRow[];
  totalOrderIncome: number;
  totalManualIncome: number;
  totalIncome: number;
  totalSpend: number;
  totalNet: number;
  closingBalance: number;
}

export function buildAccountingMonthlyStatement(
  orders: Order[],
  incomes: AccountingIncome[],
  spends: AccountingSpend[],
  range: AccountingPeriodRange
): AccountingMonthlyStatement {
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
    const count = Math.min(24, Math.max(1, monthsDiff));
    for (let i = 0; i < count; i++) {
      const dt = new Date(Date.UTC(startY, startM - 1 + i, 1));
      const ym = `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`;
      monthKeys.push(ym);
    }
  }

  const bucketMap = new Map<
    string,
    { orderIncome: number; manualIncome: number; spend: number }
  >();
  for (const ym of monthKeys) {
    bucketMap.set(ym, { orderIncome: 0, manualIncome: 0, spend: 0 });
  }

  // Delivered orders (sole order-counting rule — Final-Total Rule + Correction Right)
  const allDelivered = computeDeliveredOrderIncomes(orders, incomes, null);
  for (const row of allDelivered.rows) {
    const ym = row.deliveredDate.slice(0, 7);
    const b = bucketMap.get(ym);
    if (b) b.orderIncome += row.effectiveTotal;
  }

  // Manual incomes
  for (const inc of incomes || []) {
    if (inc.entryKind !== 'manual') continue;
    const ym = toDhakaYmd(inc.date).slice(0, 7);
    const b = bucketMap.get(ym);
    if (b) b.manualIncome += Number(inc.amount) || 0;
  }

  // Spends
  for (const sp of spends || []) {
    const ym = toDhakaYmd(sp.date).slice(0, 7);
    const b = bucketMap.get(ym);
    if (b) b.spend += Number(sp.amount) || 0;
  }

  let running = 0;
  let totalOrderIncome = 0;
  let totalManualIncome = 0;
  let totalSpend = 0;

  const rows: AccountingMonthlyStatementRow[] = monthKeys.map((ym) => {
    const b = bucketMap.get(ym) || { orderIncome: 0, manualIncome: 0, spend: 0 };
    const orderIncome = Math.round(b.orderIncome);
    const manualIncome = Math.round(b.manualIncome);
    const totalIncome = orderIncome + manualIncome;
    const spend = Math.round(b.spend);
    const net = totalIncome - spend;
    running += net;

    totalOrderIncome += orderIncome;
    totalManualIncome += manualIncome;
    totalSpend += spend;

    return {
      ym,
      labelBn: formatBanglaMonthShort(ym),
      orderIncome,
      manualIncome,
      totalIncome,
      spend,
      net,
      runningBalance: running,
    };
  });

  const totalIncome = totalOrderIncome + totalManualIncome;
  const totalNet = totalIncome - totalSpend;

  return {
    fromYm: monthKeys[0] || range.from.slice(0, 7),
    toYm: monthKeys[monthKeys.length - 1] || range.to.slice(0, 7),
    rows,
    totalOrderIncome,
    totalManualIncome,
    totalIncome,
    totalSpend,
    totalNet,
    closingBalance: running,
  };
}

// ============================================================================
// 6. PERMISSIONS RESOLVER (Remapping costs.* & expenses.* onto Accounting)
// ============================================================================

export type AccountingSubTabKey =
  | 'overview'
  | 'spends'
  | 'income'
  | 'partners'
  | 'investment'
  | 'profit_rules';

export interface AccountingAccess {
  isSuperAdmin: boolean;
  canViewTab: boolean;
  canViewOverview: boolean;
  canViewPartnersAndRules: boolean;
  canViewSpends: boolean;
  canManageSpends: boolean;
  canViewIncomes: boolean;
  canManageIncomes: boolean;
  canAdjustOrderIncome: boolean;
  canPrintStatement: boolean;
  canExportCsv: boolean;
  allowedSubTabs: AccountingSubTabKey[];
  defaultSubTab: AccountingSubTabKey;
}

export function resolveAccountingAccess(
  role: UserRole,
  customPermissions?: string[]
): AccountingAccess {
  if (role === 'super_admin') {
    return {
      isSuperAdmin: true,
      canViewTab: true,
      canViewOverview: true,
      canViewPartnersAndRules: true,
      canViewSpends: true,
      canManageSpends: true,
      canViewIncomes: true,
      canManageIncomes: true,
      canAdjustOrderIncome: true,
      canPrintStatement: true,
      canExportCsv: true,
      allowedSubTabs: ['overview', 'spends', 'income', 'partners', 'investment', 'profit_rules'],
      defaultSubTab: 'overview',
    };
  }

  if (role === 'customer') {
    return {
      isSuperAdmin: false,
      canViewTab: false,
      canViewOverview: false,
      canViewPartnersAndRules: false,
      canViewSpends: false,
      canManageSpends: false,
      canViewIncomes: false,
      canManageIncomes: false,
      canAdjustOrderIncome: false,
      canPrintStatement: false,
      canExportCsv: false,
      allowedSubTabs: [],
      defaultSubTab: 'spends',
    };
  }

  const hasCostsView = hasPermission(role, customPermissions, 'costs.view');
  const hasCostsManage = hasPermission(role, customPermissions, 'costs.manage');
  const hasExpensesView = hasPermission(role, customPermissions, 'expenses.view');
  const hasExpensesReports = hasPermission(role, customPermissions, 'expenses.reports');

  const canViewTab = hasCostsView || hasCostsManage || hasExpensesView || hasExpensesReports;
  const canManage = hasCostsManage;

  return {
    isSuperAdmin: false,
    canViewTab,
    canViewOverview: false,
    canViewPartnersAndRules: false,
    canViewSpends: canViewTab,
    canManageSpends: canManage,
    canViewIncomes: canViewTab,
    canManageIncomes: canManage,
    canAdjustOrderIncome: false,
    canPrintStatement: canViewTab,
    canExportCsv: canViewTab,
    allowedSubTabs: canViewTab ? ['spends', 'income'] : [],
    defaultSubTab: 'spends',
  };
}

// ============================================================================
// 7. LEGACY DATA MIGRATION MAPPERS (ExpenseRecord -> AccountingSpend, OtherProfitRecord -> AccountingIncome)
// ============================================================================

export function buildMigratedSpendId(expenseId: string): string {
  const safe = String(expenseId || '')
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 120);
  return `mig_exp_${safe}`;
}

export function buildMigratedIncomeId(profitId: string): string {
  const safe = String(profitId || '')
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 120);
  return `mig_prf_${safe}`;
}

export function mapLegacyExpenseToAccountingSpend(expense: ExpenseRecord): AccountingSpend | null {
  if (!expense || !expense.id || (expense as unknown as { isDemo?: boolean }).isDemo) return null;
  const amount = Number(expense.amount);
  if (!Number.isFinite(amount) || amount <= 0) return null;

  const date = toDhakaYmd(expense.date) || toDhakaYmd(expense.createdAt) || getTodayDhakaYmd();
  const createdAt = expense.createdAt || `${date}T00:00:00.000Z`;
  const updatedAt = expense.updatedAt || createdAt;
  const purpose = (expense.title || expense.note || normalizeSpendCategory(expense.category))
    .trim()
    .slice(0, 240);

  return {
    id: buildMigratedSpendId(expense.id),
    spenderType: 'business',
    partnerId: 'business',
    spenderName: 'অন্যান্য / ব্যবসা',
    amount: Math.round(amount * 100) / 100,
    category: normalizeSpendCategory(expense.category),
    purpose: purpose || 'পরিচালন ব্যয়',
    date,
    recipient: expense.courier?.trim() ? expense.courier.trim().slice(0, 140) : undefined,
    paymentMethod: expense.paymentMethod
      ? normalizeAccountingPaymentMethod(expense.paymentMethod)
      : undefined,
    reference: (expense.reference || expense.orderId || '').trim()
      ? (expense.reference || expense.orderId || '').trim().slice(0, 140)
      : undefined,
    isRecurring: expense.isRecurring ? true : undefined,
    recurringPeriod: expense.isRecurring
      ? expense.recurringPeriod === 'weekly'
        ? 'weekly'
        : 'monthly'
      : undefined,
    receiptPhotoUrl: expense.receiptPhotoUrl?.trim() || undefined,
    migratedFromExpenseId: expense.id,
    note: expense.note?.trim() ? expense.note.trim().slice(0, 990) : undefined,
    createdBy: (expense.recordedBy || 'Admin').trim().slice(0, 160),
    createdAt,
    updatedAt,
    updatedBy: (
      (expense as unknown as { updatedBy?: string }).updatedBy ||
      expense.recordedBy ||
      'Admin'
    )
      .trim()
      .slice(0, 160),
  };
}

export function mapLegacyOtherProfitToAccountingIncome(
  profit: OtherProfitRecord
): AccountingIncome | null {
  if (!profit || !profit.id || (profit as unknown as { isDemo?: boolean }).isDemo) return null;
  const amount = Number(profit.amount);
  if (!Number.isFinite(amount) || amount <= 0) return null;

  const date = toDhakaYmd(profit.date) || toDhakaYmd(profit.createdAt) || getTodayDhakaYmd();
  const createdAt = profit.createdAt || `${date}T00:00:00.000Z`;
  const updatedAt = profit.updatedAt || createdAt;

  return {
    id: buildMigratedIncomeId(profit.id),
    entryKind: 'manual',
    sourceName: normalizeIncomeSource(profit.sourceCategory),
    title: profit.title?.trim() ? profit.title.trim().slice(0, 200) : undefined,
    sourceOrigin: profit.sourceOrigin?.trim() ? profit.sourceOrigin.trim().slice(0, 160) : undefined,
    paymentMethod: profit.paymentMethod
      ? normalizeAccountingPaymentMethod(profit.paymentMethod)
      : undefined,
    reference: (profit.reference || profit.sourceHistory || '').trim()
      ? (profit.reference || profit.sourceHistory || '').trim().slice(0, 140)
      : undefined,
    migratedFromProfitId: profit.id,
    amount: Math.round(amount * 100) / 100,
    date,
    note: profit.sideNote?.trim() ? profit.sideNote.trim().slice(0, 990) : undefined,
    createdBy: (profit.receivedBy || 'Admin').trim().slice(0, 160),
    createdAt,
    updatedAt,
    updatedBy: (
      (profit as unknown as { updatedBy?: string }).updatedBy ||
      profit.receivedBy ||
      'Admin'
    )
      .trim()
      .slice(0, 160),
  };
}
