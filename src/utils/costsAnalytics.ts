import {
  ExpenseCategory,
  ExpenseRecord,
  Order,
  OtherProfitRecord,
  OtherProfitSource,
} from '../types';

export type CostsSubView = 'expenses' | 'income' | 'ledger';

export type DatePeriodPreset = 'today' | '7d' | '30d' | 'this_month' | 'all' | 'custom';

export type SortKey = 'date_desc' | 'date_asc' | 'amount_desc' | 'amount_asc' | 'title_asc';

export interface DateRangeFilter {
  preset: DatePeriodPreset;
  customFrom: string;
  customTo: string;
}

export interface PeriodBounds {
  from: string | null;
  to: string | null;
  prevFrom: string | null;
  prevTo: string | null;
}

export interface PeriodDelta {
  percent: number;
  direction: 'up' | 'down' | 'flat';
}

export interface CategoryMeta {
  key: ExpenseCategory;
  bn: string;
  en: string;
  chartColor: string;
  badgeClass: string;
}

export interface IncomeSourceMeta {
  key: OtherProfitSource;
  bn: string;
  en: string;
  chartColor: string;
  badgeClass: string;
}

// Preserved exact ExpenseCategory keys
export const EXPENSE_CATEGORY_KEYS: ExpenseCategory[] = [
  'delivery',
  'packaging',
  'shipping',
  'product_cost',
  'marketing',
  'office_rent',
  'salary',
  'utilities',
  'software',
  'loss_damage',
  'other',
];

export const EXPENSE_CATEGORY_META: Record<ExpenseCategory, CategoryMeta> = {
  delivery: {
    key: 'delivery',
    bn: 'ডেলিভারি ও কুরিয়ার',
    en: 'Delivery & Courier',
    chartColor: '#0F766E',
    badgeClass: 'bg-teal-50 text-teal-800 border-teal-200',
  },
  packaging: {
    key: 'packaging',
    bn: 'প্যাকেজিং ও কার্টন',
    en: 'Packaging & Boxes',
    chartColor: '#D97706',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  shipping: {
    key: 'shipping',
    bn: 'ফ্রেইট ও শিপিং',
    en: 'Freight & Shipping',
    chartColor: '#0284C7',
    badgeClass: 'bg-sky-50 text-sky-800 border-sky-200',
  },
  product_cost: {
    key: 'product_cost',
    bn: 'পণ্য / সাপ্লায়ার ক্রয়',
    en: 'Product / Supplier Purchase',
    chartColor: '#15803D',
    badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  },
  marketing: {
    key: 'marketing',
    bn: 'মার্কেটিং ও বিজ্ঞাপন',
    en: 'Marketing & Advertising',
    chartColor: '#6D28D9',
    badgeClass: 'bg-violet-50 text-violet-800 border-violet-200',
  },
  office_rent: {
    key: 'office_rent',
    bn: 'অফিস ও গোডাউন ভাড়া',
    en: 'Office & Warehouse Rent',
    chartColor: '#4338CA',
    badgeClass: 'bg-indigo-50 text-indigo-800 border-indigo-200',
  },
  salary: {
    key: 'salary',
    bn: 'স্টাফ বেতন ও ভাতা',
    en: 'Staff Salary & Allowance',
    chartColor: '#0E7490',
    badgeClass: 'bg-cyan-50 text-cyan-800 border-cyan-200',
  },
  utilities: {
    key: 'utilities',
    bn: 'ইউটিলিটি ও ইন্টারনেট',
    en: 'Utilities & Internet',
    chartColor: '#B45309',
    badgeClass: 'bg-orange-50 text-orange-800 border-orange-200',
  },
  software: {
    key: 'software',
    bn: 'সফটওয়্যার ও ক্লাউড টুলস',
    en: 'Software & Cloud Tools',
    chartColor: '#2563EB',
    badgeClass: 'bg-blue-50 text-blue-800 border-blue-200',
  },
  loss_damage: {
    key: 'loss_damage',
    bn: 'ক্ষতিগ্রস্ত ও হারানো পার্সেল',
    en: 'Damaged & Lost Parcel',
    chartColor: '#B91C1C',
    badgeClass: 'bg-red-50 text-red-800 border-red-200',
  },
  other: {
    key: 'other',
    bn: 'অন্যান্য পরিচালন ব্যয়',
    en: 'Other Operational Expenses',
    chartColor: '#64748B',
    badgeClass: 'bg-slate-100 text-slate-700 border-slate-200',
  },
};

// Preserved exact OtherProfitSource keys
export const OTHER_INCOME_SOURCE_KEYS: OtherProfitSource[] = [
  'delivery_cashback',
  'supplier_rebate',
  'scrap_carton_sale',
  'affiliate_commission',
  'bulk_resale',
  'service_charge',
  'bonus_reward',
  'investment_return',
  'bank_profit',
  'other_income',
];

export const OTHER_INCOME_SOURCE_META: Record<OtherProfitSource, IncomeSourceMeta> = {
  delivery_cashback: {
    key: 'delivery_cashback',
    bn: 'ডেলিভারি ভলিউম ক্যাশব্যাক',
    en: 'Delivery Volume Cashback',
    chartColor: '#0F766E',
    badgeClass: 'bg-teal-50 text-teal-800 border-teal-200',
  },
  supplier_rebate: {
    key: 'supplier_rebate',
    bn: 'সাপ্লায়ার / ডিস্ট্রিবিউটর রিবেট',
    en: 'Supplier / Distributor Rebate',
    chartColor: '#0E7490',
    badgeClass: 'bg-cyan-50 text-cyan-800 border-cyan-200',
  },
  scrap_carton_sale: {
    key: 'scrap_carton_sale',
    bn: 'স্ক্র্যাপ ও পুরনো কার্টন বিক্রি',
    en: 'Scrap & Packaging Box Resale',
    chartColor: '#D97706',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  affiliate_commission: {
    key: 'affiliate_commission',
    bn: 'অ্যাফিলিয়েট ও প্রমোশন কমিশন',
    en: 'Affiliate & Promotion Revenue',
    chartColor: '#6D28D9',
    badgeClass: 'bg-violet-50 text-violet-800 border-violet-200',
  },
  bulk_resale: {
    key: 'bulk_resale',
    bn: 'হোলসেল / বাল্ক রিসেল মার্জিন',
    en: 'B2B Wholesale / Bulk Resale Margin',
    chartColor: '#2563EB',
    badgeClass: 'bg-blue-50 text-blue-800 border-blue-200',
  },
  service_charge: {
    key: 'service_charge',
    bn: 'সার্ভিস ও প্রায়োরিটি ফি',
    en: 'Service & Priority Fees',
    chartColor: '#4338CA',
    badgeClass: 'bg-indigo-50 text-indigo-800 border-indigo-200',
  },
  bonus_reward: {
    key: 'bonus_reward',
    bn: 'ব্যাংক ও ওয়ালেট বোনাস',
    en: 'Bank & Wallet Bonus / Rewards',
    chartColor: '#0284C7',
    badgeClass: 'bg-sky-50 text-sky-800 border-sky-200',
  },
  investment_return: {
    key: 'investment_return',
    bn: 'বিনিয়োগ মুনাফা',
    en: 'Business Investment Returns',
    chartColor: '#15803D',
    badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  },
  bank_profit: {
    key: 'bank_profit',
    bn: 'ব্যাংক অ্যাকাউন্ট মুনাফা',
    en: 'Bank Account Profit / Interest',
    chartColor: '#4D7C0F',
    badgeClass: 'bg-lime-50 text-lime-800 border-lime-200',
  },
  other_income: {
    key: 'other_income',
    bn: 'বিবিধ অন্যান্য আয়',
    en: 'Other Miscellaneous Income',
    chartColor: '#64748B',
    badgeClass: 'bg-slate-100 text-slate-700 border-slate-200',
  },
};

// Preserved exact courier/recipient presets from existing codebase
export const COURIER_PRESETS: string[] = [
  'Steadfast Courier',
  'Pathao Courier',
  'RedX Delivery',
  'Paperfly',
  'Sundarban Courier',
  'SA Paribahan',
  'Karatoa Courier',
  'In-House Rider',
  'Packaging Supplier',
  'Supplier / Vendor',
  'Other',
];

// Preserved exact source origin presets from existing codebase
export const SOURCE_ORIGIN_PRESETS: string[] = [
  'Steadfast Courier Ltd (Corporate Hub)',
  'Pathao Logistics Merchant Rewards',
  'Official Xiaomi BD National Distributor',
  'Baseus Bangladesh Official Importer',
  'Haylou BD Central Supplier',
  'Chawkbazar Packaging & Paper Traders',
  'Gadget Insider BD (YouTube Partner)',
  'Tech BD Influencer Referral Link',
  'City Bank Business Account Profit',
  'bKash Merchant Incentive Program',
  'Nagad Commercial Payout',
  'Local Retailer Wholesale Buyer',
];

export interface PaymentMethodOption {
  value: string;
  bn: string;
  en: string;
}

export const PAYMENT_METHOD_OPTIONS: PaymentMethodOption[] = [
  { value: 'Cash', bn: 'নগদ', en: 'Cash' },
  { value: 'bKash', bn: 'বিকাশ', en: 'bKash' },
  { value: 'Bank Transfer', bn: 'ব্যাংক', en: 'Bank' },
  { value: 'Other', bn: 'অন্যান্য', en: 'Other' },
];

export const CATEGORY_BUDGETS_STORAGE_KEY = 'kenax_expense_category_budgets_v1';

const BN_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];

export const toBnDigits = (input: string | number): string =>
  String(input).replace(/\d/g, (d) => BN_DIGITS[Number(d)] ?? d);

export const formatCount = (n: number, isBn: boolean): string => {
  const formatted = new Intl.NumberFormat('en-IN').format(Math.round(n));
  return isBn ? toBnDigits(formatted) : formatted;
};

export const formatTaka = (amount: number, isBn: boolean, showPlus = false): string => {
  const safe = Number.isFinite(amount) ? amount : 0;
  const isNeg = safe < 0;
  const abs = Math.abs(safe);
  const rounded = Math.round(abs * 100) / 100;
  const hasDecimals = Math.abs(rounded - Math.round(rounded)) > 0.001;
  const numStr = new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: hasDecimals ? 2 : 0,
    maximumFractionDigits: hasDecimals ? 2 : 0,
  }).format(rounded);
  const localized = isBn ? toBnDigits(numStr) : numStr;
  const sign = isNeg ? '−' : showPlus && rounded > 0 ? '+' : '';
  return `${sign}৳${localized}`;
};

export const formatPercent = (pct: number, isBn: boolean): string => {
  const rounded = Math.round(pct);
  const str = `${rounded}%`;
  return isBn ? toBnDigits(str) : str;
};

const BN_MONTHS_FULL = [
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

const BN_MONTHS_SHORT = [
  'জানু',
  'ফেব্রু',
  'মার্চ',
  'এপ্রি',
  'মে',
  'জুন',
  'জুলাই',
  'আগস্ট',
  'সেপ্টে',
  'অক্টো',
  'নভে',
  'ডিসে',
];

const EN_MONTHS_FULL = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const EN_MONTHS_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

export const getTodayDhakaYMD = (now: Date = new Date()): string => {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Dhaka',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(now);
    const y = parts.find((p) => p.type === 'year')?.value || '2026';
    const m = parts.find((p) => p.type === 'month')?.value || '01';
    const d = parts.find((p) => p.type === 'day')?.value || '01';
    return `${y}-${m}-${d}`;
  } catch {
    const utcMs = now.getTime() + 6 * 60 * 60 * 1000;
    return new Date(utcMs).toISOString().slice(0, 10);
  }
};

export const toDhakaYMDFromIso = (isoStr?: string): string | null => {
  if (!isoStr) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(isoStr.trim())) return isoStr.trim();
  const parsed = new Date(isoStr);
  if (Number.isNaN(parsed.getTime())) return null;
  return getTodayDhakaYMD(parsed);
};

export const formatDateDisplay = (ymd: string, isBn: boolean): string => {
  if (!ymd || !/^\d{4}-\d{2}-\d{2}/.test(ymd)) return ymd || '—';
  const [yStr, mStr, dStr] = ymd.slice(0, 10).split('-');
  const mIdx = Number(mStr) - 1;
  const dNum = Number(dStr);
  if (mIdx < 0 || mIdx > 11 || Number.isNaN(dNum)) return ymd;
  if (isBn) {
    return `${toBnDigits(dNum)} ${BN_MONTHS_SHORT[mIdx]} ${toBnDigits(yStr)}`;
  }
  return `${dNum} ${EN_MONTHS_SHORT[mIdx]} ${yStr}`;
};

export const formatMonthLabel = (ym: string, isBn: boolean, short = false): string => {
  if (!ym || !/^\d{4}-\d{2}$/.test(ym)) return ym || '—';
  const [yStr, mStr] = ym.split('-');
  const mIdx = Number(mStr) - 1;
  if (mIdx < 0 || mIdx > 11) return ym;
  if (isBn) {
    const mName = short ? BN_MONTHS_SHORT[mIdx] : BN_MONTHS_FULL[mIdx];
    const yOut = short ? toBnDigits(yStr.slice(2)) : toBnDigits(yStr);
    return `${mName} ${yOut}`;
  }
  const mName = short ? EN_MONTHS_SHORT[mIdx] : EN_MONTHS_FULL[mIdx];
  const yOut = short ? yStr.slice(2) : yStr;
  return `${mName} ${yOut}`;
};

export const formatTimestampDisplay = (isoStr: string | null | undefined, isBn: boolean): string | null => {
  if (!isoStr) return null;
  const date = new Date(isoStr);
  if (Number.isNaN(date.getTime())) return null;
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Dhaka',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).formatToParts(date);
    const y = parts.find((p) => p.type === 'year')?.value || '';
    const m = Number(parts.find((p) => p.type === 'month')?.value || '1') - 1;
    const d = Number(parts.find((p) => p.type === 'day')?.value || '1');
    const hour = parts.find((p) => p.type === 'hour')?.value || '12';
    const minute = parts.find((p) => p.type === 'minute')?.value || '00';
    const dayPeriod = parts.find((p) => p.type === 'dayPeriod')?.value || '';
    if (isBn) {
      const periodBn = dayPeriod.toUpperCase() === 'AM' ? 'পূর্বাহ্ণ' : 'অপরাহ্ণ';
      return `${toBnDigits(d)} ${BN_MONTHS_SHORT[m]} ${toBnDigits(y)}, ${toBnDigits(hour)}:${toBnDigits(minute)} ${periodBn}`;
    }
    return `${d} ${EN_MONTHS_SHORT[m]} ${y}, ${hour}:${minute} ${dayPeriod}`;
  } catch {
    return null;
  }
};

export const getExpenseCategoryLabel = (category: string, isBn: boolean): string => {
  const meta = EXPENSE_CATEGORY_META[category as ExpenseCategory];
  if (!meta) return category || (isBn ? 'অন্যান্য' : 'Other');
  return isBn ? meta.bn : meta.en;
};

export const getIncomeSourceLabel = (sourceKey: string, isBn: boolean): string => {
  const meta = OTHER_INCOME_SOURCE_META[sourceKey as OtherProfitSource];
  if (!meta) return sourceKey || (isBn ? 'অন্যান্য আয়' : 'Other Income');
  return isBn ? meta.bn : meta.en;
};

export const formatPaymentMethodLabel = (method: string | undefined, isBn: boolean): string => {
  if (!method) return isBn ? 'নগদ' : 'Cash';
  const normalized = method.trim().toLowerCase();
  if (normalized === 'cash' || normalized === 'নগদ') return isBn ? 'নগদ' : 'Cash';
  if (normalized === 'bkash' || normalized === 'বিকাশ') return isBn ? 'বিকাশ' : 'bKash';
  if (normalized === 'nagad' || normalized === 'নগদ (মোবাইল)') return isBn ? 'নগদ ওয়ালেট' : 'Nagad';
  if (normalized === 'rocket') return isBn ? 'রকেট' : 'Rocket';
  if (normalized === 'bank' || normalized === 'bank transfer' || normalized === 'ব্যাংক') {
    return isBn ? 'ব্যাংক' : 'Bank';
  }
  if (normalized === 'other' || normalized === 'অন্যান্য') return isBn ? 'অন্যান্য' : 'Other';
  return method;
};

export const normalizePaymentMethodForSelect = (method: string | undefined): string => {
  if (!method) return 'Cash';
  const normalized = method.trim().toLowerCase();
  if (normalized === 'cash' || normalized === 'নগদ') return 'Cash';
  if (normalized === 'bkash' || normalized === 'বিকাশ') return 'bKash';
  if (normalized === 'bank' || normalized === 'bank transfer' || normalized === 'ব্যাংক') {
    return 'Bank Transfer';
  }
  return 'Other';
};

const addDaysYMD = (ymd: string, deltaDays: number): string => {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
};

const diffDaysInclusive = (from: string, to: string): number => {
  const [fy, fm, fd] = from.split('-').map(Number);
  const [ty, tm, td] = to.split('-').map(Number);
  const ms = Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd);
  return Math.max(1, Math.floor(ms / 86400000) + 1);
};

export const resolvePeriodBounds = (
  filter: DateRangeFilter,
  todayYMD: string = getTodayDhakaYMD()
): PeriodBounds => {
  switch (filter.preset) {
    case 'today': {
      const yesterday = addDaysYMD(todayYMD, -1);
      return { from: todayYMD, to: todayYMD, prevFrom: yesterday, prevTo: yesterday };
    }
    case '7d': {
      const from = addDaysYMD(todayYMD, -6);
      const prevTo = addDaysYMD(from, -1);
      const prevFrom = addDaysYMD(prevTo, -6);
      return { from, to: todayYMD, prevFrom, prevTo };
    }
    case '30d': {
      const from = addDaysYMD(todayYMD, -29);
      const prevTo = addDaysYMD(from, -1);
      const prevFrom = addDaysYMD(prevTo, -29);
      return { from, to: todayYMD, prevFrom, prevTo };
    }
    case 'this_month': {
      const [y, m, d] = todayYMD.split('-').map(Number);
      const from = `${y}-${String(m).padStart(2, '0')}-01`;
      const prevMonthDate = new Date(Date.UTC(y, m - 2, 1));
      const py = prevMonthDate.getUTCFullYear();
      const pm = prevMonthDate.getUTCMonth() + 1;
      const daysInPrevMonth = new Date(Date.UTC(py, pm, 0)).getUTCDate();
      const clampedDay = Math.min(d, daysInPrevMonth);
      const prevFrom = `${py}-${String(pm).padStart(2, '0')}-01`;
      const prevTo = `${py}-${String(pm).padStart(2, '0')}-${String(clampedDay).padStart(2, '0')}`;
      return { from, to: todayYMD, prevFrom, prevTo };
    }
    case 'custom': {
      const f = filter.customFrom?.trim() || null;
      const t = filter.customTo?.trim() || null;
      if (f && t && f <= t) {
        const span = diffDaysInclusive(f, t);
        const prevTo = addDaysYMD(f, -1);
        const prevFrom = addDaysYMD(prevTo, -(span - 1));
        return { from: f, to: t, prevFrom, prevTo };
      }
      return { from: f, to: t, prevFrom: null, prevTo: null };
    }
    case 'all':
    default:
      return { from: null, to: null, prevFrom: null, prevTo: null };
  }
};

export const isYmdInRange = (ymd: string | null | undefined, from: string | null, to: string | null): boolean => {
  if (!from && !to) return true;
  if (!ymd) return false;
  const clean = ymd.slice(0, 10);
  if (from && clean < from) return false;
  if (to && clean > to) return false;
  return true;
};

export const computePeriodDelta = (
  currentTotal: number,
  previousTotal: number,
  hasPrevWindow: boolean
): PeriodDelta | null => {
  if (!hasPrevWindow) return null;
  if (currentTotal <= 0 || previousTotal <= 0) return null;
  const rawPct = ((currentTotal - previousTotal) / previousTotal) * 100;
  const rounded = Math.round(rawPct);
  if (rounded === 0) return { percent: 0, direction: 'flat' };
  return {
    percent: Math.abs(rounded),
    direction: rounded > 0 ? 'up' : 'down',
  };
};

export const getLatestRecordTimestamp = (
  expenses: ExpenseRecord[],
  incomes: OtherProfitRecord[]
): string | null => {
  let latestMs = -1;
  let latestIso: string | null = null;
  const inspect = (iso?: string) => {
    if (!iso) return;
    const ms = Date.parse(iso);
    if (!Number.isNaN(ms) && ms > latestMs) {
      latestMs = ms;
      latestIso = iso;
    }
  };
  for (const e of expenses) {
    inspect(e.updatedAt);
    inspect(e.createdAt);
  }
  for (const p of incomes) {
    inspect(p.updatedAt);
    inspect(p.createdAt);
  }
  return latestIso;
};

const EXCLUDED_ORDER_STATUSES = new Set([
  'cancelled',
  'canceled',
  'returned',
  'return',
  'fake',
  'trash',
  'deleted',
  'rejected',
]);

export interface OrderDerivedDeliveryResult {
  total: number;
  orderCount: number;
}

export const computeOrderDerivedDeliveryCharge = (
  orders: Order[],
  bounds: Pick<PeriodBounds, 'from' | 'to'>
): OrderDerivedDeliveryResult => {
  let total = 0;
  let orderCount = 0;
  for (const order of orders) {
    if (!order) continue;
    if (order.isFakeOrder || order.isIncompleteOrder) continue;
    const status = String(order.orderStatus || '').trim().toLowerCase();
    if (EXCLUDED_ORDER_STATUSES.has(status)) continue;
    const charge = Number(order.deliveryCharge) || 0;
    if (charge <= 0) continue;
    const orderYmd = toDhakaYMDFromIso(order.createdAt);
    if (!isYmdInRange(orderYmd, bounds.from, bounds.to)) continue;
    total += charge;
    orderCount += 1;
  }
  return { total, orderCount };
};

export interface ExpenseKpis {
  totalLogged: number;
  deliveryLogistics: number;
  packaging: number;
  otherOperational: number;
  deliveryShare: number | null;
  packagingShare: number | null;
  otherShare: number | null;
  count: number;
  delta: PeriodDelta | null;
}

export const computeExpenseKpis = (
  periodExpenses: ExpenseRecord[],
  prevPeriodExpenses: ExpenseRecord[],
  hasPrevWindow: boolean
): ExpenseKpis => {
  let totalLogged = 0;
  let deliveryLogistics = 0;
  let packaging = 0;
  let otherOperational = 0;

  for (const e of periodExpenses) {
    const amt = Number(e.amount) || 0;
    totalLogged += amt;
    if (e.category === 'delivery' || e.category === 'shipping') {
      deliveryLogistics += amt;
    } else if (e.category === 'packaging') {
      packaging += amt;
    } else {
      otherOperational += amt;
    }
  }

  const prevTotal = prevPeriodExpenses.reduce((sum, e) => sum + (Number(e.amount) || 0), 0);

  return {
    totalLogged,
    deliveryLogistics,
    packaging,
    otherOperational,
    deliveryShare: totalLogged > 0 ? (deliveryLogistics / totalLogged) * 100 : null,
    packagingShare: totalLogged > 0 ? (packaging / totalLogged) * 100 : null,
    otherShare: totalLogged > 0 ? (otherOperational / totalLogged) * 100 : null,
    count: periodExpenses.length,
    delta: computePeriodDelta(totalLogged, prevTotal, hasPrevWindow),
  };
};

export interface IncomeKpis {
  totalIncome: number;
  thisMonthIncome: number;
  thisMonthCount: number;
  topSource: { key: string; total: number; count: number } | null;
  count: number;
  delta: PeriodDelta | null;
}

export const computeIncomeKpis = (
  periodIncomes: OtherProfitRecord[],
  allIncomes: OtherProfitRecord[],
  prevPeriodIncomes: OtherProfitRecord[],
  hasPrevWindow: boolean,
  currentMonthYM: string = getTodayDhakaYMD().slice(0, 7)
): IncomeKpis => {
  let totalIncome = 0;
  const bySource = new Map<string, { total: number; count: number }>();

  for (const p of periodIncomes) {
    const amt = Number(p.amount) || 0;
    totalIncome += amt;
    const key = String(p.sourceCategory || 'other_income');
    const prev = bySource.get(key) || { total: 0, count: 0 };
    bySource.set(key, { total: prev.total + amt, count: prev.count + 1 });
  }

  let thisMonthIncome = 0;
  let thisMonthCount = 0;
  for (const p of allIncomes) {
    if (p.date && p.date.slice(0, 7) === currentMonthYM) {
      thisMonthIncome += Number(p.amount) || 0;
      thisMonthCount += 1;
    }
  }

  let topSource: { key: string; total: number; count: number } | null = null;
  for (const [key, data] of bySource.entries()) {
    if (!topSource || data.total > topSource.total) {
      topSource = { key, total: data.total, count: data.count };
    }
  }

  const prevTotal = prevPeriodIncomes.reduce((sum, p) => sum + (Number(p.amount) || 0), 0);

  return {
    totalIncome,
    thisMonthIncome,
    thisMonthCount,
    topSource,
    count: periodIncomes.length,
    delta: computePeriodDelta(totalIncome, prevTotal, hasPrevWindow),
  };
};

export interface DonutSlice {
  key: string;
  label: string;
  value: number;
  count: number;
  color: string;
}

export interface RankedBarItem {
  label: string;
  value: number;
  count: number;
}

export const buildExpenseCategoryChart = (
  expenses: ExpenseRecord[],
  isBn: boolean
): DonutSlice[] => {
  const map = new Map<string, { value: number; count: number }>();
  for (const e of expenses) {
    const amt = Number(e.amount) || 0;
    if (amt <= 0) continue;
    const prev = map.get(e.category) || { value: 0, count: 0 };
    map.set(e.category, { value: prev.value + amt, count: prev.count + 1 });
  }
  return Array.from(map.entries())
    .map(([key, data]) => ({
      key,
      label: getExpenseCategoryLabel(key, isBn),
      value: data.value,
      count: data.count,
      color: EXPENSE_CATEGORY_META[key as ExpenseCategory]?.chartColor || '#64748B',
    }))
    .sort((a, b) => b.value - a.value);
};

export const buildTopRecipientsChart = (
  expenses: ExpenseRecord[],
  isBn: boolean,
  limit = 6
): RankedBarItem[] => {
  const map = new Map<string, { value: number; count: number }>();
  for (const e of expenses) {
    const amt = Number(e.amount) || 0;
    if (amt <= 0) continue;
    const name = e.courier?.trim() || (isBn ? 'অনির্ধারিত প্রাপক' : 'Unspecified Recipient');
    const prev = map.get(name) || { value: 0, count: 0 };
    map.set(name, { value: prev.value + amt, count: prev.count + 1 });
  }
  return Array.from(map.entries())
    .map(([label, data]) => ({ label, value: data.value, count: data.count }))
    .sort((a, b) => b.value - a.value)
    .slice(0, limit);
};

export const buildIncomeSourceChart = (
  incomes: OtherProfitRecord[],
  isBn: boolean
): DonutSlice[] => {
  const map = new Map<string, { value: number; count: number }>();
  for (const p of incomes) {
    const amt = Number(p.amount) || 0;
    if (amt <= 0) continue;
    const key = String(p.sourceCategory || 'other_income');
    const prev = map.get(key) || { value: 0, count: 0 };
    map.set(key, { value: prev.value + amt, count: prev.count + 1 });
  }
  return Array.from(map.entries())
    .map(([key, data]) => ({
      key,
      label: getIncomeSourceLabel(key, isBn),
      value: data.value,
      count: data.count,
      color: OTHER_INCOME_SOURCE_META[key as OtherProfitSource]?.chartColor || '#64748B',
    }))
    .sort((a, b) => b.value - a.value);
};

export const buildTopIncomeOriginsChart = (
  incomes: OtherProfitRecord[],
  isBn: boolean,
  limit = 6
): RankedBarItem[] => {
  const map = new Map<string, { value: number; count: number }>();
  for (const p of incomes) {
    const amt = Number(p.amount) || 0;
    if (amt <= 0) continue;
    const name = p.sourceOrigin?.trim() || (isBn ? 'অনির্ধারিত উৎস' : 'Unspecified Origin');
    const prev = map.get(name) || { value: 0, count: 0 };
    map.set(name, { value: prev.value + amt, count: prev.count + 1 });
  }
  return Array.from(map.entries())
    .map(([label, data]) => ({ label, value: data.value, count: data.count }))
    .sort((a, b) => b.value - a.value)
    .slice(0, limit);
};

export const computeExpenseInsight = (
  periodExpenses: ExpenseRecord[],
  isBn: boolean
): string | null => {
  if (periodExpenses.length === 0) return null;
  const total = periodExpenses.reduce((s, e) => s + (Number(e.amount) || 0), 0);
  if (total <= 0) return null;
  const slices = buildExpenseCategoryChart(periodExpenses, isBn);
  if (slices.length === 0) return null;
  const top = slices[0];
  const share = (top.value / total) * 100;
  if (isBn) {
    return `শীর্ষ ব্যয়ের খাত: ${top.label} (${formatTaka(top.value, true)} · ${formatPercent(share, true)}) — মোট ${formatCount(periodExpenses.length, true)}টি এন্ট্রি`;
  }
  return `Top expense category: ${top.label} (${formatTaka(top.value, false)} · ${formatPercent(share, false)}) across ${periodExpenses.length} entries`;
};

export const computeIncomeInsight = (
  periodIncomes: OtherProfitRecord[],
  isBn: boolean
): string | null => {
  if (periodIncomes.length === 0) return null;
  const total = periodIncomes.reduce((s, p) => s + (Number(p.amount) || 0), 0);
  if (total <= 0) return null;
  const slices = buildIncomeSourceChart(periodIncomes, isBn);
  if (slices.length === 0) return null;
  const top = slices[0];
  const share = (top.value / total) * 100;
  if (isBn) {
    return `শীর্ষ অন্যান্য আয়ের উৎস: ${top.label} (${formatTaka(top.value, true)} · ${formatPercent(share, true)}) — মোট ${formatCount(periodIncomes.length, true)}টি এন্ট্রি`;
  }
  return `Top other income source: ${top.label} (${formatTaka(top.value, false)} · ${formatPercent(share, false)}) across ${periodIncomes.length} entries`;
};

export interface MonthlyLedgerRow {
  month: string; // YYYY-MM
  label: string;
  shortLabel: string;
  income: number;
  expense: number;
  net: number;
  runningBalance: number;
  incomeCount: number;
  expenseCount: number;
}

export interface SummaryLedgerData {
  totalIncome: number;
  totalExpense: number;
  netBalance: number;
  monthlyRows: MonthlyLedgerRow[];
}

export const buildSummaryLedger = (
  periodExpenses: ExpenseRecord[],
  periodIncomes: OtherProfitRecord[],
  isBn: boolean
): SummaryLedgerData => {
  const monthMap = new Map<
    string,
    { income: number; expense: number; incomeCount: number; expenseCount: number }
  >();

  let totalIncome = 0;
  let totalExpense = 0;

  for (const p of periodIncomes) {
    const amt = Number(p.amount) || 0;
    totalIncome += amt;
    const ym = p.date && p.date.length >= 7 ? p.date.slice(0, 7) : 'unknown';
    if (ym === 'unknown') continue;
    const row = monthMap.get(ym) || { income: 0, expense: 0, incomeCount: 0, expenseCount: 0 };
    row.income += amt;
    row.incomeCount += 1;
    monthMap.set(ym, row);
  }

  for (const e of periodExpenses) {
    const amt = Number(e.amount) || 0;
    totalExpense += amt;
    const ym = e.date && e.date.length >= 7 ? e.date.slice(0, 7) : 'unknown';
    if (ym === 'unknown') continue;
    const row = monthMap.get(ym) || { income: 0, expense: 0, incomeCount: 0, expenseCount: 0 };
    row.expense += amt;
    row.expenseCount += 1;
    monthMap.set(ym, row);
  }

  const sortedMonths = Array.from(monthMap.keys()).sort((a, b) => a.localeCompare(b));
  let cumulative = 0;
  const monthlyRows: MonthlyLedgerRow[] = sortedMonths.map((month) => {
    const data = monthMap.get(month)!;
    const net = data.income - data.expense;
    cumulative += net;
    return {
      month,
      label: formatMonthLabel(month, isBn, false),
      shortLabel: formatMonthLabel(month, isBn, true),
      income: data.income,
      expense: data.expense,
      net,
      runningBalance: cumulative,
      incomeCount: data.incomeCount,
      expenseCount: data.expenseCount,
    };
  });

  return {
    totalIncome,
    totalExpense,
    netBalance: totalIncome - totalExpense,
    monthlyRows,
  };
};

export interface ExpenseFilterCriteria {
  category: string;
  recipient: string;
  staff: string;
  minAmount: string;
  maxAmount: string;
  search: string;
  sortBy: SortKey;
}

export interface IncomeFilterCriteria {
  sourceCategory: string;
  sourceOrigin: string;
  staff: string;
  minAmount: string;
  maxAmount: string;
  search: string;
  sortBy: SortKey;
}

export const DEFAULT_EXPENSE_FILTERS: ExpenseFilterCriteria = {
  category: 'all',
  recipient: 'all',
  staff: 'all',
  minAmount: '',
  maxAmount: '',
  search: '',
  sortBy: 'date_desc',
};

export const DEFAULT_INCOME_FILTERS: IncomeFilterCriteria = {
  sourceCategory: 'all',
  sourceOrigin: 'all',
  staff: 'all',
  minAmount: '',
  maxAmount: '',
  search: '',
  sortBy: 'date_desc',
};

const compareRecords = (
  a: { date: string; amount: number; title: string; createdAt?: string },
  b: { date: string; amount: number; title: string; createdAt?: string },
  sortBy: SortKey
): number => {
  switch (sortBy) {
    case 'date_asc': {
      const cmp = (a.date || '').localeCompare(b.date || '');
      return cmp !== 0 ? cmp : (a.createdAt || '').localeCompare(b.createdAt || '');
    }
    case 'amount_desc':
      return (Number(b.amount) || 0) - (Number(a.amount) || 0);
    case 'amount_asc':
      return (Number(a.amount) || 0) - (Number(b.amount) || 0);
    case 'title_asc':
      return (a.title || '').localeCompare(b.title || '', 'bn');
    case 'date_desc':
    default: {
      const cmp = (b.date || '').localeCompare(a.date || '');
      return cmp !== 0 ? cmp : (b.createdAt || '').localeCompare(a.createdAt || '');
    }
  }
};

export const filterAndSortExpenses = (
  periodExpenses: ExpenseRecord[],
  criteria: ExpenseFilterCriteria
): {
  rows: ExpenseRecord[];
  subtotal: number;
  hasActiveSecondaryFilter: boolean;
  isNarrowing: boolean;
} => {
  const minAmt = criteria.minAmount.trim() !== '' ? Number(criteria.minAmount) : null;
  const maxAmt = criteria.maxAmount.trim() !== '' ? Number(criteria.maxAmount) : null;
  const q = criteria.search.trim().toLowerCase();

  const hasActiveSecondaryFilter =
    criteria.category !== 'all' ||
    criteria.recipient !== 'all' ||
    criteria.staff !== 'all' ||
    (minAmt !== null && !Number.isNaN(minAmt)) ||
    (maxAmt !== null && !Number.isNaN(maxAmt)) ||
    q.length > 0;

  const filtered = periodExpenses.filter((e) => {
    if (criteria.category !== 'all' && e.category !== criteria.category) return false;
    if (criteria.recipient !== 'all' && (e.courier || '').trim() !== criteria.recipient) return false;
    if (criteria.staff !== 'all' && (e.recordedBy || '').trim() !== criteria.staff) return false;
    const amt = Number(e.amount) || 0;
    if (minAmt !== null && !Number.isNaN(minAmt) && amt < minAmt) return false;
    if (maxAmt !== null && !Number.isNaN(maxAmt) && amt > maxAmt) return false;
    if (q) {
      const haystack = [
        e.title,
        e.courier,
        e.reference,
        e.orderId,
        e.note,
        e.recordedBy,
        e.location,
        getExpenseCategoryLabel(e.category, true),
        getExpenseCategoryLabel(e.category, false),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(q)) return false;
    }
    return true;
  });

  const rows = [...filtered].sort((a, b) => compareRecords(a, b, criteria.sortBy));
  const subtotal = rows.reduce((s, r) => s + (Number(r.amount) || 0), 0);
  const isNarrowing = hasActiveSecondaryFilter && rows.length < periodExpenses.length;

  return { rows, subtotal, hasActiveSecondaryFilter, isNarrowing };
};

export const filterAndSortIncomes = (
  periodIncomes: OtherProfitRecord[],
  criteria: IncomeFilterCriteria
): {
  rows: OtherProfitRecord[];
  subtotal: number;
  hasActiveSecondaryFilter: boolean;
  isNarrowing: boolean;
} => {
  const minAmt = criteria.minAmount.trim() !== '' ? Number(criteria.minAmount) : null;
  const maxAmt = criteria.maxAmount.trim() !== '' ? Number(criteria.maxAmount) : null;
  const q = criteria.search.trim().toLowerCase();

  const hasActiveSecondaryFilter =
    criteria.sourceCategory !== 'all' ||
    criteria.sourceOrigin !== 'all' ||
    criteria.staff !== 'all' ||
    (minAmt !== null && !Number.isNaN(minAmt)) ||
    (maxAmt !== null && !Number.isNaN(maxAmt)) ||
    q.length > 0;

  const filtered = periodIncomes.filter((p) => {
    if (criteria.sourceCategory !== 'all' && p.sourceCategory !== criteria.sourceCategory) return false;
    if (criteria.sourceOrigin !== 'all' && (p.sourceOrigin || '').trim() !== criteria.sourceOrigin) return false;
    if (criteria.staff !== 'all' && (p.receivedBy || '').trim() !== criteria.staff) return false;
    const amt = Number(p.amount) || 0;
    if (minAmt !== null && !Number.isNaN(minAmt) && amt < minAmt) return false;
    if (maxAmt !== null && !Number.isNaN(maxAmt) && amt > maxAmt) return false;
    if (q) {
      const haystack = [
        p.title,
        p.sourceOrigin,
        p.reference,
        p.sourceHistory,
        p.sideNote,
        p.receivedBy,
        getIncomeSourceLabel(p.sourceCategory, true),
        getIncomeSourceLabel(p.sourceCategory, false),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(q)) return false;
    }
    return true;
  });

  const rows = [...filtered].sort((a, b) => compareRecords(a, b, criteria.sortBy));
  const subtotal = rows.reduce((s, r) => s + (Number(r.amount) || 0), 0);
  const isNarrowing = hasActiveSecondaryFilter && rows.length < periodIncomes.length;

  return { rows, subtotal, hasActiveSecondaryFilter, isNarrowing };
};

export interface CategoryBudgetStatus {
  category: ExpenseCategory;
  budget: number;
  spent: number;
  ratio: number; // 0..N
  state: 'ok' | 'warning' | 'over';
}

export const computeCategoryBudgetStatuses = (
  allExpenses: ExpenseRecord[],
  budgets: Partial<Record<ExpenseCategory, number>>,
  monthYM: string = getTodayDhakaYMD().slice(0, 7)
): CategoryBudgetStatus[] => {
  const spentByCategory = new Map<ExpenseCategory, number>();
  for (const e of allExpenses) {
    if (e.date && e.date.slice(0, 7) === monthYM) {
      spentByCategory.set(e.category, (spentByCategory.get(e.category) || 0) + (Number(e.amount) || 0));
    }
  }
  const results: CategoryBudgetStatus[] = [];
  for (const key of EXPENSE_CATEGORY_KEYS) {
    const budget = Number(budgets[key]) || 0;
    if (budget <= 0) continue;
    const spent = spentByCategory.get(key) || 0;
    const ratio = spent / budget;
    const state: 'ok' | 'warning' | 'over' =
      ratio > 1 ? 'over' : ratio >= 0.8 ? 'warning' : 'ok';
    results.push({ category: key, budget, spent, ratio, state });
  }
  return results.sort((a, b) => b.ratio - a.ratio);
};

export const loadCategoryBudgets = (): Partial<Record<ExpenseCategory, number>> => {
  try {
    if (typeof window === 'undefined') return {};
    const raw = window.localStorage.getItem(CATEGORY_BUDGETS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    const clean: Partial<Record<ExpenseCategory, number>> = {};
    for (const key of EXPENSE_CATEGORY_KEYS) {
      const val = Number(parsed[key]);
      if (Number.isFinite(val) && val > 0) clean[key] = val;
    }
    return clean;
  } catch {
    return {};
  }
};

export const saveCategoryBudgets = (budgets: Partial<Record<ExpenseCategory, number>>): void => {
  try {
    if (typeof window === 'undefined') return;
    window.localStorage.setItem(CATEGORY_BUDGETS_STORAGE_KEY, JSON.stringify(budgets));
  } catch {
    // Ignore storage quota errors
  }
};

const escapeCsvCell = (raw: string | number | undefined | null): string => {
  const str = String(raw ?? '');
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${safe.replace(/"/g, '""')}"`;
};

const triggerCsvDownload = (filename: string, csvContent: string): void => {
  const blob = new Blob(['\uFEFF' + csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
};

export const exportExpensesToCsv = (rows: ExpenseRecord[], isBn: boolean): void => {
  const headers = isBn
    ? ['তারিখ', 'শিরোনাম', 'ক্যাটাগরি', 'প্রাপক/কুরিয়ার', 'পেমেন্ট মাধ্যম', 'রেফারেন্স', 'পরিমাণ (৳)', 'নিয়মিত', 'লগ করেছেন', 'নোট']
    : ['Date', 'Title', 'Category', 'Recipient/Courier', 'Payment Method', 'Reference', 'Amount (BDT)', 'Recurring', 'Logged By', 'Note'];

  const lines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((r) =>
      [
        r.date,
        r.title,
        getExpenseCategoryLabel(r.category, isBn),
        r.courier || '',
        formatPaymentMethodLabel(r.paymentMethod, isBn),
        r.reference || r.orderId || '',
        r.amount,
        r.isRecurring ? (r.recurringPeriod === 'weekly' ? (isBn ? 'সাপ্তাহিক' : 'Weekly') : (isBn ? 'মাসিক' : 'Monthly')) : '',
        r.recordedBy || '',
        r.note || '',
      ]
        .map(escapeCsvCell)
        .join(',')
    ),
  ];

  triggerCsvDownload(`kenax-expenses-${getTodayDhakaYMD()}.csv`, lines.join('\n'));
};

export const exportIncomesToCsv = (rows: OtherProfitRecord[], isBn: boolean): void => {
  const headers = isBn
    ? ['তারিখ', 'শিরোনাম', 'উৎস ক্যাটাগরি', 'উৎস', 'পেমেন্ট মাধ্যম', 'রেফারেন্স', 'পরিমাণ (৳)', 'লগ করেছেন', 'নোট']
    : ['Date', 'Title', 'Source Category', 'Source Origin', 'Payment Method', 'Reference', 'Amount (BDT)', 'Logged By', 'Note'];

  const lines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((r) =>
      [
        r.date,
        r.title,
        getIncomeSourceLabel(r.sourceCategory, isBn),
        r.sourceOrigin || '',
        formatPaymentMethodLabel(r.paymentMethod, isBn),
        r.reference || r.sourceHistory || '',
        r.amount,
        r.receivedBy || '',
        r.sideNote || '',
      ]
        .map(escapeCsvCell)
        .join(',')
    ),
  ];

  triggerCsvDownload(`kenax-other-income-${getTodayDhakaYMD()}.csv`, lines.join('\n'));
};
