import type {
  Dealer,
  DealerTransaction,
  DealerPayment,
  DealerDocument,
  DealerReturnAdjustment,
  DealerCategory,
  DealerBusinessType,
  DealerPaymentTerms,
} from '../../../types/dealer';
import {
  calculateDealerBalance,
  DealerAccountBalance,
} from '../../../lib/dealerStorage';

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

export function toBanglaDigits(value: string | number): string {
  return String(value).replace(/[0-9]/g, (d) => EN_TO_BN_DIGITS[d] || d);
}

export function formatBanglaNumber(amount: number): string {
  const num = Number.isFinite(amount) ? Math.round(amount) : 0;
  return toBanglaDigits(num.toLocaleString('en-IN'));
}

export function formatBanglaCurrency(amount: number): string {
  const num = Number.isFinite(amount) ? Math.round(amount) : 0;
  if (num < 0) {
    return `-৳${toBanglaDigits(Math.abs(num).toLocaleString('en-IN'))}`;
  }
  return `৳${toBanglaDigits(num.toLocaleString('en-IN'))}`;
}

export function formatBanglaCount(count: number, suffix = 'টি'): string {
  const safe = Number.isFinite(count) ? Math.max(0, Math.round(count)) : 0;
  if (suffix.startsWith(' ')) {
    return `${toBanglaDigits(safe)}${suffix}`;
  }
  return `${toBanglaDigits(safe)}${suffix}`;
}

const BN_SHORT_MONTHS = [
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

export function formatBanglaDate(dateStr?: string | null): string {
  if (!dateStr) return '—';
  const parsed = new Date(dateStr);
  if (isNaN(parsed.getTime())) return '—';
  const day = toBanglaDigits(parsed.getDate());
  const month = BN_SHORT_MONTHS[parsed.getMonth()] || '';
  const year = toBanglaDigits(parsed.getFullYear());
  return `${day} ${month} ${year}`;
}

export function formatBanglaDateTime(dateStr?: string | null): string {
  if (!dateStr) return '—';
  const parsed = new Date(dateStr);
  if (isNaN(parsed.getTime())) return '—';
  const datePart = formatBanglaDate(dateStr);
  const hours = parsed.getHours();
  const mins = String(parsed.getMinutes()).padStart(2, '0');
  const h12 = hours % 12 || 12;
  const period = hours >= 12 ? 'অপরাহ্ণ' : 'পূর্বাহ্ণ';
  return `${datePart}, ${toBanglaDigits(h12)}:${toBanglaDigits(mins)} ${period}`;
}

/**
 * Section 3: Credit terms render WITH their unit from STEP 0 finding ("ক্রেডিট ১৫ দিন" as value is days);
 * COD dealers show "নগদ (COD)" distinctly.
 */
export function formatCreditTermsBangla(terms?: DealerPaymentTerms | string): string {
  if (!terms) return '—';
  if (terms === 'cod') return 'নগদ (COD)';
  if (terms === 'advance') return 'অগ্রিম পেমেন্ট';
  if (terms === 'custom') return 'কাস্টম মেয়াদ';
  const match = String(terms).match(/^credit_(\d+)$/);
  if (match) {
    return `ক্রেডিট ${toBanglaDigits(match[1])} দিন`;
  }
  return `ক্রেডিট মেয়াদ: ${toBanglaDigits(String(terms))}`;
}

export function formatBusinessTypeBangla(type?: DealerBusinessType | string): string {
  switch (type) {
    case 'wholesale':
      return 'পাইকারি ডিলার';
    case 'importer':
      return 'আমদানিকারক';
    case 'manufacturer':
      return 'উৎপাদনকারী';
    case 'exclusive_distributor':
      return 'এক্সক্লুসিভ ডিস্ট্রিবিউটর';
    case 'retail_distribution':
      return 'রিটেইল ডিস্ট্রিবিউটার';
    case 'corporate':
      return 'কর্পোরেট ডিলার';
    case 'other':
      return 'অন্যান্য';
    default:
      return type ? String(type) : '—';
  }
}

export function formatCategoryBangla(cat?: DealerCategory | string): string {
  if (!cat) return '—';
  return String(cat);
}

const AVATAR_TONES = [
  { bg: 'bg-[#0F766E]/12', text: 'text-[#0F766E]', border: 'border-[#0F766E]/25' },
  { bg: 'bg-[#F2A007]/15', text: 'text-[#B45309]', border: 'border-[#F2A007]/35' },
  { bg: 'bg-emerald-500/12', text: 'text-emerald-800', border: 'border-emerald-500/25' },
  { bg: 'bg-sky-500/12', text: 'text-sky-800', border: 'border-sky-500/25' },
  { bg: 'bg-teal-600/12', text: 'text-teal-900', border: 'border-teal-600/25' },
];

export function getDealerInitials(nameOrShop: string): string {
  const clean = (nameOrShop || 'D').trim();
  if (!clean) return 'D';
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0].charAt(0)}${parts[1].charAt(0)}`.toUpperCase();
  }
  return clean.slice(0, 2).toUpperCase();
}

export function getDealerAvatarTone(idOrName: string) {
  let hash = 0;
  const str = idOrName || 'DLR';
  for (let i = 0; i < str.length; i++) {
    hash = (hash * 31 + str.charCodeAt(i)) % 997;
  }
  return AVATAR_TONES[Math.abs(hash) % AVATAR_TONES.length];
}

export type UnifiedLedgerType = 'ক্রয়' | 'বিক্রি' | 'পেমেন্ট' | 'ফেরত' | 'সমন্বয়';

export interface UnifiedLedgerEntry {
  entryKey: string;
  id: string;
  sourceKind: 'transaction' | 'payment' | 'return';
  dealerId: string;
  dealerShopName: string;
  dealerName: string;
  date: string;
  createdAt: string;
  ledgerType: UnifiedLedgerType;
  rawType: string;
  amount: number;
  paidOnEntry: number;
  remainingOnEntry: number;
  discountAmount: number;
  referenceNumber?: string;
  productSummary: string;
  linkedProductIds: string[];
  paymentMethod?: string;
  paymentDirection?: 'paid_to_dealer' | 'received_from_dealer';
  paymentDueDate?: string;
  notes?: string;
  isEdited: boolean;
  editedAt?: string;
  runningDueAfterEntry: number;
  rawTransaction?: DealerTransaction;
  rawPayment?: DealerPayment;
  rawReturn?: DealerReturnAdjustment;
}

export interface ComputedDealerRow {
  dealer: Dealer;
  balance: DealerAccountBalance;
  totalPurchases: number;
  totalPaid: number;
  netDue: number;
  overdueAmount: number;
  dueStatusLabel: 'পরিশোধিত' | 'বকেয়া আছে';
  dueAgeDays: number | null;
  createdDateLabel: string;
  lastActivityDate: string | null;
  lastActivityDateLabel: string;
  daysSinceLastActivity: number | null;
  isDormant: boolean;
  creditTermsLabel: string;
  businessTypeLabel: string;
  areaLabel: string;
  initials: string;
  avatarTone: { bg: string; text: string; border: string };
}

export interface UnifiedDealersComputation {
  // Per-dealer rows
  allDealerRows: ComputedDealerRow[];
  nonArchivedDealerRows: ComputedDealerRow[];
  archivedDealerRows: ComputedDealerRow[];
  dealersWithDueRows: ComputedDealerRow[];

  // Summary strip & সারাংশ KPIs (ONE source of truth)
  totalPurchases: number;
  totalPaid: number;
  totalDue: number;
  totalOverdue: number;
  activeDealersCount: number;
  totalNonArchivedCount: number;
  archivedDealersCount: number;
  hasAnyPurchases: boolean;
  lastUpdatedTimestamp: string | null;

  // Section 8: "এই মাস" strip
  thisMonthPurchases: number;
  thisMonthPayments: number;
  thisMonthNewDue: number;
  thisMonthTransactionsCount: number;

  // Section 1c & 4: Unified Ledger (Transactions + Payments + Returns)
  unifiedLedger: UnifiedLedgerEntry[];
  ledgerByDealerId: Record<string, UnifiedLedgerEntry[]>;

  // Section 5: Dynamic Directory Filter Options
  presentCategories: DealerCategory[];
  presentAreas: string[];

  // Section 9: Charts C1, C2, C3 & Dues Ageing
  c1PaidVsDue: {
    hasData: boolean;
    paid: number;
    normalDue: number;
    overdueDue: number;
    total: number;
  };
  c2DealerBars: {
    hasData: boolean;
    bars: Array<{
      dealerId: string;
      dealerName: string;
      purchased: number;
      paid: number;
    }>;
  };
  c3MonthlyTrend: {
    hasData: boolean;
    months: Array<{
      monthKey: string;
      monthLabel: string;
      purchased: number;
      paid: number;
    }>;
  };
  duesAgeing: {
    hasDueDatesModel: true;
    hasData: boolean;
    current: number;
    days1To30: number;
    days31To60: number;
    days60Plus: number;
  };
}

function mapTransactionTypeToLedgerType(type: string): UnifiedLedgerType {
  switch (type) {
    case 'purchase':
      return 'ক্রয়';
    case 'sale_to_dealer':
      return 'বিক্রি';
    case 'payment_made':
    case 'payment_received':
      return 'পেমেন্ট';
    case 'return_outward':
    case 'return_inward':
      return 'ফেরত';
    case 'adjustment_credit':
    case 'adjustment_debit':
    default:
      return 'সমন্বয়';
  }
}

/**
 * Computes FIFO due age in days from the oldest unpaid purchase/debit entry for a dealer.
 */
function computeFifoDueAgeDays(
  dealer: Dealer,
  txns: DealerTransaction[],
  payments: DealerPayment[],
  returns: DealerReturnAdjustment[],
  netDue: number
): number | null {
  if (netDue <= 0) return null;

  // Collect payable charges in chronological order (oldest first)
  const charges: Array<{ date: string; amount: number }> = [];

  if ((dealer.openingBalance || 0) > 0 && (dealer.openingBalanceType || 'payable') === 'payable') {
    if (dealer.createdAt) {
      charges.push({ date: dealer.createdAt, amount: Number(dealer.openingBalance) || 0 });
    }
  }

  // Sort transactions oldest first
  const sortedTxns = [...txns].sort(
    (a, b) => new Date(a.transactionDate).getTime() - new Date(b.transactionDate).getTime()
  );

  sortedTxns.forEach((t) => {
    const amt = Number(t.totalAmount) || 0;
    if (amt <= 0) return;
    if (t.transactionType === 'purchase' || t.transactionType === 'adjustment_debit') {
      charges.push({ date: t.transactionDate, amount: amt });
    }
  });

  returns.forEach((r) => {
    if (
      r.approvalStatus === 'approved' &&
      (r.adjustmentType === 'debit_note' || r.adjustmentType === 'additional_charge')
    ) {
      charges.push({ date: r.date, amount: Number(r.amount) || 0 });
    }
  });

  if (charges.length === 0) return null;

  // Total credits/payments settled against payables
  const totalCharges = charges.reduce((s, c) => s + c.amount, 0);
  let remainingSettledPool = Math.max(0, totalCharges - netDue);

  let oldestUncoveredDate: string | null = null;
  for (const charge of charges) {
    if (remainingSettledPool >= charge.amount) {
      remainingSettledPool -= charge.amount;
    } else {
      oldestUncoveredDate = charge.date;
      break;
    }
  }

  if (!oldestUncoveredDate) return null;
  const parsed = new Date(oldestUncoveredDate);
  if (isNaN(parsed.getTime())) return null;

  const diffMs = Date.now() - parsed.getTime();
  const days = Math.max(0, Math.floor(diffMs / (1000 * 60 * 60 * 24)));
  return days;
}

export function computeUnifiedDealersData(
  dealers: Dealer[],
  transactions: DealerTransaction[],
  payments: DealerPayment[],
  returns: DealerReturnAdjustment[],
  documents: DealerDocument[]
): UnifiedDealersComputation {
  const dealerMap = new Map<string, Dealer>();
  dealers.forEach((d) => dealerMap.set(d.id, d));

  const validPayments = payments.filter((p) => p.verificationStatus !== 'reversed');
  const approvedReturns = returns.filter((r) => r.approvalStatus === 'approved');

  // Group by dealer
  const txnsByDealer = new Map<string, DealerTransaction[]>();
  transactions.forEach((t) => {
    const arr = txnsByDealer.get(t.dealerId) || [];
    arr.push(t);
    txnsByDealer.set(t.dealerId, arr);
  });

  const paymentsByDealer = new Map<string, DealerPayment[]>();
  validPayments.forEach((p) => {
    const arr = paymentsByDealer.get(p.dealerId) || [];
    arr.push(p);
    paymentsByDealer.set(p.dealerId, arr);
  });

  const returnsByDealer = new Map<string, DealerReturnAdjustment[]>();
  approvedReturns.forEach((r) => {
    const arr = returnsByDealer.get(r.dealerId) || [];
    arr.push(r);
    returnsByDealer.set(r.dealerId, arr);
  });

  // Build Unified Ledger Entries per dealer (chronological oldest -> newest to compute running due)
  const ledgerByDealerId: Record<string, UnifiedLedgerEntry[]> = {};
  const allLedgerEntries: UnifiedLedgerEntry[] = [];

  dealers.forEach((d) => {
    ledgerByDealerId[d.id] = [];
  });

  // Collect all raw entries per dealer
  const allDealerIds = new Set<string>([
    ...dealers.map((d) => d.id),
    ...transactions.map((t) => t.dealerId),
    ...validPayments.map((p) => p.dealerId),
    ...approvedReturns.map((r) => r.dealerId),
  ]);

  allDealerIds.forEach((dealerId) => {
    const d = dealerMap.get(dealerId);
    const dShopName = d?.shopName || d?.name || dealerId;
    const dName = d?.name || dShopName;
    const dTxns = txnsByDealer.get(dealerId) || [];
    const dPayments = paymentsByDealer.get(dealerId) || [];
    const dReturns = returnsByDealer.get(dealerId) || [];

    // Map linked payments to avoid double-counting inline amountPaid in running balance
    const linkedPaymentsByTxnId = new Map<string, number>();
    dPayments.forEach((p) => {
      if (p.relatedTransactionId && p.paymentDirection === 'paid_to_dealer') {
        linkedPaymentsByTxnId.set(
          p.relatedTransactionId,
          (linkedPaymentsByTxnId.get(p.relatedTransactionId) || 0) + (Number(p.amount) || 0)
        );
      }
    });

    const rawEntries: UnifiedLedgerEntry[] = [];

    dTxns.forEach((t) => {
      const ledgerType = mapTransactionTypeToLedgerType(t.transactionType);
      const itemSummary =
        t.items && t.items.length > 0
          ? t.items
              .map(
                (it) =>
                  `${it.productName}${it.variant ? ` (${it.variant})` : ''} × ${toBanglaDigits(it.quantity)} ${it.unit}`
              )
              .join(', ')
          : '';
      const linkedProductIds = (t.items || [])
        .map((it) => it.productId)
        .filter((pid): pid is string => Boolean(pid));

      rawEntries.push({
        entryKey: `txn:${t.id}`,
        id: t.id,
        sourceKind: 'transaction',
        dealerId,
        dealerShopName: t.dealerShopName || dShopName,
        dealerName: t.dealerName || dName,
        date: t.transactionDate,
        createdAt: t.createdAt || t.transactionDate,
        ledgerType,
        rawType: t.transactionType,
        amount: Number(t.totalAmount) || 0,
        paidOnEntry: Number(t.amountPaid) || 0,
        remainingOnEntry: Number(t.remainingAmount) || 0,
        discountAmount: Number(t.discount) || 0,
        referenceNumber: t.referenceNumber,
        productSummary: itemSummary,
        linkedProductIds,
        paymentDueDate: t.paymentDueDate,
        notes: t.notes,
        isEdited: Boolean(t.isEdited),
        editedAt: t.editedAt,
        runningDueAfterEntry: 0,
        rawTransaction: t,
      });
    });

    dPayments.forEach((p) => {
      rawEntries.push({
        entryKey: `pay:${p.id}`,
        id: p.id,
        sourceKind: 'payment',
        dealerId,
        dealerShopName: p.dealerShopName || dShopName,
        dealerName: p.dealerName || dName,
        date: p.paymentDate,
        createdAt: p.createdAt || p.paymentDate,
        ledgerType: 'পেমেন্ট',
        rawType: p.paymentDirection,
        amount: Number(p.amount) || 0,
        paidOnEntry: Number(p.amount) || 0,
        remainingOnEntry: 0,
        discountAmount: 0,
        referenceNumber: p.transactionReference || p.relatedInvoiceNumber,
        productSummary: p.relatedTransactionId
          ? `লিঙ্ককৃত বিল: ${p.relatedTransactionId}`
          : '',
        linkedProductIds: [],
        paymentMethod: p.paymentMethod,
        paymentDirection: p.paymentDirection,
        notes: p.notes,
        isEdited: Boolean(p.isEdited),
        editedAt: p.editedAt,
        runningDueAfterEntry: 0,
        rawPayment: p,
      });
    });

    dReturns.forEach((r) => {
      const isReturn =
        r.adjustmentType === 'return' ||
        r.adjustmentType === 'damage' ||
        r.adjustmentType === 'short_delivery' ||
        r.adjustmentType === 'wrong_item';

      rawEntries.push({
        entryKey: `ret:${r.id}`,
        id: r.id,
        sourceKind: 'return',
        dealerId,
        dealerShopName: r.dealerShopName || dShopName,
        dealerName: r.dealerName || dName,
        date: r.date,
        createdAt: r.createdAt || r.date,
        ledgerType: isReturn ? 'ফেরত' : 'সমন্বয়',
        rawType: r.adjustmentType,
        amount: Number(r.amount) || 0,
        paidOnEntry: 0,
        remainingOnEntry: 0,
        discountAmount: r.adjustmentType === 'approved_discount' ? Number(r.amount) || 0 : 0,
        referenceNumber: r.transactionId,
        productSummary: r.productName
          ? `${r.productName}${r.quantity ? ` × ${toBanglaDigits(r.quantity)}` : ''}`
          : r.reason || '',
        linkedProductIds: [],
        notes: r.notes || r.reason,
        isEdited: false,
        runningDueAfterEntry: 0,
        rawReturn: r,
      });
    });

    // Sort oldest -> newest to compute chronological running বকেয়া
    rawEntries.sort((a, b) => {
      const tA = new Date(a.date).getTime() || 0;
      const tB = new Date(b.date).getTime() || 0;
      if (tA !== tB) return tA - tB;
      return (new Date(a.createdAt).getTime() || 0) - (new Date(b.createdAt).getTime() || 0);
    });

    let runningPayable =
      (d?.openingBalanceType || 'payable') === 'payable'
        ? Number(d?.openingBalance) || 0
        : -(Number(d?.openingBalance) || 0);

    rawEntries.forEach((entry) => {
      if (entry.sourceKind === 'transaction' && entry.rawTransaction) {
        const t = entry.rawTransaction;
        const amt = Number(t.totalAmount) || 0;
        if (t.transactionType === 'purchase') {
          const linkedPaid = linkedPaymentsByTxnId.get(t.id) || 0;
          const inlinePaid = Math.max(0, (Number(t.amountPaid) || 0) - linkedPaid);
          runningPayable += amt - inlinePaid;
        } else if (t.transactionType === 'adjustment_debit') {
          runningPayable += amt;
        } else if (
          t.transactionType === 'return_outward' ||
          t.transactionType === 'adjustment_credit'
        ) {
          runningPayable -= amt;
        } else if (t.transactionType === 'sale_to_dealer') {
          runningPayable -= amt;
        }
      } else if (entry.sourceKind === 'payment' && entry.rawPayment) {
        const p = entry.rawPayment;
        if (p.paymentDirection === 'paid_to_dealer') {
          runningPayable -= Number(p.amount) || 0;
        } else {
          runningPayable += Number(p.amount) || 0;
        }
      } else if (entry.sourceKind === 'return' && entry.rawReturn) {
        const r = entry.rawReturn;
        if (
          r.adjustmentType === 'debit_note' ||
          r.adjustmentType === 'additional_charge'
        ) {
          runningPayable += Number(r.amount) || 0;
        } else {
          runningPayable -= Number(r.amount) || 0;
        }
      }

      entry.runningDueAfterEntry = Math.max(0, runningPayable);
    });

    // Store newest first for UI display
    const newestFirst = [...rawEntries].reverse();
    ledgerByDealerId[dealerId] = newestFirst;
    allLedgerEntries.push(...newestFirst);
  });

  // Sort global unified ledger newest first
  allLedgerEntries.sort((a, b) => {
    const tA = new Date(a.date).getTime() || 0;
    const tB = new Date(b.date).getTime() || 0;
    if (tB !== tA) return tB - tA;
    return (new Date(b.createdAt).getTime() || 0) - (new Date(a.createdAt).getTime() || 0);
  });

  // Build per-dealer computed rows
  const allDealerRows: ComputedDealerRow[] = dealers.map((dealer) => {
    const balance = calculateDealerBalance(dealer.id);
    const dTxns = txnsByDealer.get(dealer.id) || [];
    const dPayments = paymentsByDealer.get(dealer.id) || [];
    const dReturns = returnsByDealer.get(dealer.id) || [];

    const totalPurchases = balance.totalPurchases;
    const totalPaid = balance.totalPaidToDealer;
    const netDue = balance.netOutstandingPayable;
    const overdueAmount = balance.overduePayableAmount;

    // Section 3: ONE status vocabulary everywhere, computed from the dealer's actual due
    const dueStatusLabel: 'পরিশোধিত' | 'বকেয়া আছে' =
      netDue > 0 ? 'বকেয়া আছে' : 'পরিশোধিত';

    // Section 4: বকেয়া AGE
    const dueAgeDays = computeFifoDueAgeDays(
      dealer,
      dTxns,
      dPayments,
      dReturns,
      netDue
    );

    // Last activity date = latest of purchase/transaction or payment
    const candidateDates: string[] = [];
    dTxns.forEach((t) => {
      if (t.transactionDate) candidateDates.push(t.transactionDate);
    });
    dPayments.forEach((p) => {
      if (p.paymentDate) candidateDates.push(p.paymentDate);
    });
    dReturns.forEach((r) => {
      if (r.date) candidateDates.push(r.date);
    });

    let lastActivityDate: string | null = null;
    let maxTime = 0;
    candidateDates.forEach((ds) => {
      const tm = new Date(ds).getTime();
      if (!isNaN(tm) && tm > maxTime) {
        maxTime = tm;
        lastActivityDate = ds;
      }
    });

    let daysSinceLastActivity: number | null = null;
    let isDormant = false;
    if (lastActivityDate && maxTime > 0) {
      daysSinceLastActivity = Math.max(
        0,
        Math.floor((Date.now() - maxTime) / (1000 * 60 * 60 * 24))
      );
      if (daysSinceLastActivity >= 60) {
        isDormant = true;
      }
    }

    const areaParts = [dealer.area, dealer.district].filter(Boolean);
    const areaLabel =
      areaParts.length > 0
        ? areaParts.join(', ')
        : dealer.businessAddress || '—';

    return {
      dealer,
      balance,
      totalPurchases,
      totalPaid,
      netDue,
      overdueAmount,
      dueStatusLabel,
      dueAgeDays,
      createdDateLabel: formatBanglaDate(dealer.createdAt),
      lastActivityDate,
      lastActivityDateLabel: formatBanglaDate(lastActivityDate),
      daysSinceLastActivity,
      isDormant,
      creditTermsLabel: formatCreditTermsBangla(dealer.paymentTerms),
      businessTypeLabel: formatBusinessTypeBangla(dealer.businessType),
      areaLabel,
      initials: getDealerInitials(dealer.shopName || dealer.name),
      avatarTone: getDealerAvatarTone(dealer.id || dealer.shopName),
    };
  });

  const nonArchivedDealerRows = allDealerRows.filter(
    (r) => r.dealer.status !== 'archived'
  );
  const archivedDealerRows = allDealerRows.filter(
    (r) => r.dealer.status === 'archived'
  );
  const dealersWithDueRows = nonArchivedDealerRows.filter((r) => r.netDue > 0);

  // Global summary totals (from non-archived dealers)
  let totalPurchases = 0;
  let totalPaid = 0;
  let totalDue = 0;
  let totalOverdue = 0;
  let activeDealersCount = 0;

  nonArchivedDealerRows.forEach((row) => {
    totalPurchases += row.totalPurchases;
    totalPaid += row.totalPaid;
    totalDue += row.netDue;
    totalOverdue += row.overdueAmount;
    if (row.dealer.status === 'active') {
      activeDealersCount += 1;
    }
  });

  const hasAnyPurchases = totalPurchases > 0;

  // Latest timestamp across dealers, transactions, payments, documents
  let latestMs = 0;
  let lastUpdatedTimestamp: string | null = null;
  const checkTs = (ts?: string) => {
    if (!ts) return;
    const ms = new Date(ts).getTime();
    if (!isNaN(ms) && ms > latestMs) {
      latestMs = ms;
      lastUpdatedTimestamp = ts;
    }
  };
  dealers.forEach((d) => {
    checkTs(d.updatedAt);
    checkTs(d.createdAt);
  });
  transactions.forEach((t) => {
    checkTs(t.updatedAt);
    checkTs(t.createdAt);
  });
  validPayments.forEach((p) => {
    checkTs(p.createdAt);
  });
  documents.forEach((doc) => {
    checkTs(doc.uploadedAt);
  });

  // Section 8: "এই মাস" strip
  const now = new Date();
  const curMonth = now.getMonth();
  const curYear = now.getFullYear();

  let thisMonthPurchases = 0;
  let thisMonthInlinePaid = 0;
  let thisMonthTransactionsCount = 0;

  // Track linked payments so we don't double-count in this month
  const linkedPaymentsAll = new Map<string, number>();
  validPayments.forEach((p) => {
    if (p.relatedTransactionId && p.paymentDirection === 'paid_to_dealer') {
      linkedPaymentsAll.set(
        p.relatedTransactionId,
        (linkedPaymentsAll.get(p.relatedTransactionId) || 0) + (Number(p.amount) || 0)
      );
    }
  });

  transactions.forEach((t) => {
    const d = new Date(t.transactionDate);
    if (!isNaN(d.getTime()) && d.getMonth() === curMonth && d.getFullYear() === curYear) {
      thisMonthTransactionsCount += 1;
      if (t.transactionType === 'purchase') {
        thisMonthPurchases += Number(t.totalAmount) || 0;
        const linked = linkedPaymentsAll.get(t.id) || 0;
        thisMonthInlinePaid += Math.max(0, (Number(t.amountPaid) || 0) - linked);
      }
    }
  });

  let thisMonthVoucherPayments = 0;
  validPayments.forEach((p) => {
    const d = new Date(p.paymentDate);
    if (!isNaN(d.getTime()) && d.getMonth() === curMonth && d.getFullYear() === curYear) {
      thisMonthTransactionsCount += 1;
      if (p.paymentDirection === 'paid_to_dealer') {
        thisMonthVoucherPayments += Number(p.amount) || 0;
      }
    }
  });

  const thisMonthPayments = thisMonthInlinePaid + thisMonthVoucherPayments;
  const thisMonthNewDue = Math.max(0, thisMonthPurchases - thisMonthPayments);

  // Section 5: Dynamic Category & Area filter lists from present records
  const categorySet = new Set<DealerCategory>();
  const areaSet = new Set<string>();
  dealers.forEach((d) => {
    if (d.category) categorySet.add(d.category);
    const areaVal = d.area?.trim() || d.district?.trim();
    if (areaVal) areaSet.add(areaVal);
    if (d.district?.trim()) areaSet.add(d.district.trim());
  });

  const presentCategories = Array.from(categorySet);
  const presentAreas = Array.from(areaSet);

  // Section 9: Charts C1, C2, C3 & Dues Ageing
  // C1: Paid vs Due Donut
  const normalDue = Math.max(0, totalDue - totalOverdue);
  const c1Total = totalPaid + totalDue;
  const c1PaidVsDue = {
    hasData: c1Total > 0,
    paid: totalPaid,
    normalDue,
    overdueDue: totalOverdue,
    total: c1Total,
  };

  // C2: Per-dealer grouped bars (top 5 by purchase total)
  const c2Bars = [...nonArchivedDealerRows]
    .sort((a, b) => b.totalPurchases - a.totalPurchases)
    .slice(0, 5)
    .map((r) => ({
      dealerId: r.dealer.id,
      dealerName: r.dealer.shopName || r.dealer.name,
      purchased: r.totalPurchases,
      paid: r.totalPaid,
    }));
  const c2HasData = c2Bars.some((b) => b.purchased > 0);

  // C3: Monthly trend (last 6 months)
  const monthsList: Array<{
    monthKey: string;
    monthLabel: string;
    year: number;
    month: number;
    purchased: number;
    paid: number;
  }> = [];

  for (let i = 5; i >= 0; i--) {
    const dt = new Date(curYear, curMonth - i, 1);
    const m = dt.getMonth();
    const y = dt.getFullYear();
    monthsList.push({
      monthKey: `${y}-${String(m + 1).padStart(2, '0')}`,
      monthLabel: `${BN_SHORT_MONTHS[m]} '${toBanglaDigits(String(y).slice(-2))}`,
      year: y,
      month: m,
      purchased: 0,
      paid: 0,
    });
  }

  transactions.forEach((t) => {
    const dt = new Date(t.transactionDate);
    if (isNaN(dt.getTime())) return;
    const slot = monthsList.find(
      (m) => m.year === dt.getFullYear() && m.month === dt.getMonth()
    );
    if (slot && t.transactionType === 'purchase') {
      slot.purchased += Number(t.totalAmount) || 0;
      const linked = linkedPaymentsAll.get(t.id) || 0;
      slot.paid += Math.max(0, (Number(t.amountPaid) || 0) - linked);
    }
  });

  validPayments.forEach((p) => {
    if (p.paymentDirection !== 'paid_to_dealer') return;
    const dt = new Date(p.paymentDate);
    if (isNaN(dt.getTime())) return;
    const slot = monthsList.find(
      (m) => m.year === dt.getFullYear() && m.month === dt.getMonth()
    );
    if (slot) {
      slot.paid += Number(p.amount) || 0;
    }
  });

  const c3HasData = monthsList.some((m) => m.purchased > 0 || m.paid > 0);

  // Dues Ageing (বর্তমান / ১–৩০ / ৩১–৬০ / ৬০+ দিন) from paymentDueDate on transactions
  let ageingCurrent = 0;
  let ageing1To30 = 0;
  let ageing31To60 = 0;
  let ageing60Plus = 0;

  transactions.forEach((t) => {
    if (t.transactionType !== 'purchase') return;
    const rem = Number(t.remainingAmount) || 0;
    if (rem <= 0) return;

    const refDateStr = t.paymentDueDate || t.transactionDate;
    const refDate = new Date(refDateStr);
    if (isNaN(refDate.getTime())) {
      ageingCurrent += rem;
      return;
    }

    const diffDays = Math.floor(
      (now.getTime() - refDate.getTime()) / (1000 * 60 * 60 * 24)
    );
    if (diffDays <= 0) {
      ageingCurrent += rem;
    } else if (diffDays <= 30) {
      ageing1To30 += rem;
    } else if (diffDays <= 60) {
      ageing31To60 += rem;
    } else {
      ageing60Plus += rem;
    }
  });

  const ageingTotal =
    ageingCurrent + ageing1To30 + ageing31To60 + ageing60Plus;

  return {
    allDealerRows,
    nonArchivedDealerRows,
    archivedDealerRows,
    dealersWithDueRows,
    totalPurchases,
    totalPaid,
    totalDue,
    totalOverdue,
    activeDealersCount,
    totalNonArchivedCount: nonArchivedDealerRows.length,
    archivedDealersCount: archivedDealerRows.length,
    hasAnyPurchases,
    lastUpdatedTimestamp,
    thisMonthPurchases,
    thisMonthPayments,
    thisMonthNewDue,
    thisMonthTransactionsCount,
    unifiedLedger: allLedgerEntries,
    ledgerByDealerId,
    presentCategories,
    presentAreas,
    c1PaidVsDue,
    c2DealerBars: {
      hasData: c2HasData,
      bars: c2Bars,
    },
    c3MonthlyTrend: {
      hasData: c3HasData,
      months: monthsList.map(({ monthKey, monthLabel, purchased, paid }) => ({
        monthKey,
        monthLabel,
        purchased,
        paid,
      })),
    },
    duesAgeing: {
      hasDueDatesModel: true,
      hasData: ageingTotal > 0,
      current: ageingCurrent,
      days1To30: ageing1To30,
      days31To60: ageing31To60,
      days60Plus: ageing60Plus,
    },
  };
}
