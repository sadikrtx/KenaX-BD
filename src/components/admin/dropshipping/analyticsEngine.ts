import { Product, Supplier, Order, OrderItem, SourcingLocation } from '../../../types';
import {
  OWN_STOCK_SOURCE_ID,
  UnifiedSourceType,
  SourceKhataEntry,
  SourceKhataSummary,
  ProductSourcePriceEntry,
  ProductSourcingRow,
  UnifiedSourceItem,
  RestockProductRow,
  SourceChartBarItem,
  MonthlySourcingTrendItem,
  SourceShareSliceItem,
  UnifiedSuppliersComputation,
} from './types';
import {
  buildWhatsAppChatUrl,
  getSafeExternalHref,
} from '../../../utils/supplierContactUtils';

const BN_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];
const BN_MONTHS = [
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

export function toBanglaDigits(value: string | number): string {
  return String(value).replace(/\d/g, (d) => BN_DIGITS[Number(d)] ?? d);
}

export function formatBanglaCurrency(amount: number): string {
  const rounded = Math.round(Number(amount) || 0);
  const absFormatted = Math.abs(rounded).toLocaleString('en-IN');
  const bn = toBanglaDigits(absFormatted);
  return rounded < 0 ? `-৳${bn}` : `৳${bn}`;
}

export function formatBanglaCount(count: number, noun: string): string {
  return `${toBanglaDigits(Math.max(0, Math.round(count)))}টি ${noun}`;
}

export function formatBanglaDateShort(isoOrYmd?: string | null): string {
  if (!isoOrYmd) return '';
  const d = new Date(isoOrYmd);
  if (Number.isNaN(d.getTime())) return '';
  const day = toBanglaDigits(d.getDate());
  const month = BN_MONTHS[d.getMonth()] || '';
  const year = toBanglaDigits(d.getFullYear());
  return `${day} ${month} ${year}`;
}

/**
 * Masks a phone number to first 3 + last 2 digits: 017••••••21
 */
export function maskSourcePhone(phone?: string): string {
  if (!phone) return '';
  const digits = phone.replace(/[^0-9]/g, '');
  if (!digits || digits.length < 5) return '';
  let norm = digits;
  if (norm.startsWith('880') && norm.length === 13) {
    norm = '0' + norm.slice(3);
  } else if (norm.length === 10 && norm.startsWith('1')) {
    norm = '0' + norm;
  }
  if (norm.length >= 5) {
    return `${norm.slice(0, 3)}••••••${norm.slice(-2)}`;
  }
  return '';
}

export function normalizeBDPhoneDigits(phone?: string): string {
  if (!phone) return '';
  const digits = phone.replace(/[^0-9]/g, '');
  if (digits.startsWith('880') && digits.length === 13) {
    return '0' + digits.slice(3);
  }
  if (digits.length === 10 && digits.startsWith('1')) {
    return '0' + digits;
  }
  return digits;
}

/**
 * Detects whether a Supplier or SourcingLocation record is one of the un-persisted
 * 2025 static fallback seed templates from initialSuppliers.ts / initialSourcingLocations.ts.
 * Never filters out "Haji Fabrics & Embroidery" or any user-created/edited record.
 */
export function isStaticSeedSupplierTemplate(s: Supplier): boolean {
  return (
    s.id === 'supplier-shopbase' &&
    s.createdAt === '2025-01-10T10:00:00.000Z' &&
    s.updatedAt === '2025-01-10T10:00:00.000Z'
  );
}

export function isStaticSeedSourcingTemplate(loc: SourcingLocation): boolean {
  if (
    (loc.id === 'source-islampur-01' ||
      loc.id === 'source-eastern-02' ||
      loc.id === 'source-stadium-03') &&
    loc.createdAt?.startsWith('2025-01-1') &&
    loc.updatedAt === loc.createdAt
  ) {
    return true;
  }
  return false;
}

/**
 * Extracts a clean market name from a SourcingLocation or address line.
 */
export function resolveMarketName(marketName?: string, address?: string): string {
  if (marketName && marketName.trim() && marketName.trim() !== 'নিজস্ব স্টক') {
    return marketName.trim();
  }
  if (!address) return '';
  const parts = address
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  const marketPart = parts.find((p) =>
    /market|bazar|bazaar|মার্কেট|বাজার|হাব|hub/i.test(p)
  );
  if (marketPart) return marketPart;
  return parts[0] || '';
}

/**
 * Extracts an explicit purchase date from a memo string ONLY if a real date pattern exists.
 * Never invents a date or uses system updatedAt timestamps.
 */
function extractExplicitDateFromMemo(memo?: string): string | null {
  if (!memo) return null;
  const isoMatch = memo.match(/\b(20\d{2}-\d{2}-\d{2})\b/);
  if (isoMatch) return isoMatch[1];
  const dmyMatch = memo.match(/\b(\d{1,2})[/-](\d{1,2})[/-](20\d{2})\b/);
  if (dmyMatch) {
    const day = dmyMatch[1].padStart(2, '0');
    const month = dmyMatch[2].padStart(2, '0');
    const year = dmyMatch[3];
    return `${year}-${month}-${day}`;
  }
  return null;
}

/**
 * Computes Section 4 খাতা summary, T1 newest purchase date, and T3 FIFO due-ageing in days.
 */
export function computeSourceKhataSummary(entries: SourceKhataEntry[] = []): SourceKhataSummary {
  const validEntries = Array.isArray(entries) ? entries : [];
  let totalPurchased = 0;
  let totalPaid = 0;

  const purchases: SourceKhataEntry[] = [];

  for (const entry of validEntries) {
    const amt = Math.max(0, Number(entry.amount) || 0);
    if (entry.type === 'purchase') {
      totalPurchased += amt;
      purchases.push(entry);
    } else if (entry.type === 'payment') {
      totalPaid += amt;
    }
  }

  const currentDue = Math.max(0, totalPurchased - totalPaid);

  // Sort purchases chronologically (oldest first) for FIFO due ageing (T3)
  const chronologicalPurchases = [...purchases].sort((a, b) => {
    const da = a.date || '';
    const db = b.date || '';
    if (da !== db) return da.localeCompare(db);
    return (a.createdAt || '').localeCompare(b.createdAt || '');
  });

  // Newest purchase date for T1 (শেষ কেনা)
  const newestPurchaseDate =
    chronologicalPurchases.length > 0
      ? chronologicalPurchases[chronologicalPurchases.length - 1].date || null
      : null;

  // T3: FIFO ageing from the oldest কেনা entry not yet covered by পরিশোধ entries
  let dueStandingDays: number | null = null;
  if (currentDue > 0 && chronologicalPurchases.length > 0) {
    let remainingPaidToApply = totalPaid;
    let oldestUncoveredDateStr: string | null = null;

    for (const p of chronologicalPurchases) {
      const amt = Math.max(0, Number(p.amount) || 0);
      if (remainingPaidToApply >= amt) {
        remainingPaidToApply -= amt;
      } else {
        oldestUncoveredDateStr = p.date || null;
        break;
      }
    }

    if (oldestUncoveredDateStr) {
      const parsed = new Date(oldestUncoveredDateStr);
      if (!Number.isNaN(parsed.getTime())) {
        const now = new Date();
        const todayUtc = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
        const entryUtc = Date.UTC(parsed.getFullYear(), parsed.getMonth(), parsed.getDate());
        dueStandingDays = Math.max(0, Math.floor((todayUtc - entryUtc) / 86400000));
      }
    }
  }

  // Sort entries newest first for display in the ledger table
  const sortedForDisplay = [...validEntries].sort((a, b) => {
    const da = a.date || '';
    const db = b.date || '';
    if (da !== db) return db.localeCompare(da);
    return (b.createdAt || '').localeCompare(a.createdAt || '');
  });

  return {
    entries: sortedForDisplay,
    totalPurchased,
    totalPaid,
    currentDue,
    dueStandingDays,
    newestPurchaseDate,
  };
}

export const findActiveSupplierForProduct = (
  product: Product | undefined,
  activeSuppliers: Supplier[]
): Supplier | undefined => {
  if (!product || activeSuppliers.length === 0) return undefined;
  if (product.supplierId) {
    const byId = activeSuppliers.find((s) => s.id === product.supplierId);
    if (byId) return byId;
  }
  if (product.supplierName) {
    const norm = product.supplierName.trim().toLowerCase();
    const byName = activeSuppliers.find(
      (s) => s.name.trim().toLowerCase() === norm
    );
    if (byName) return byName;
  }
  return undefined;
};

/**
 * Additional per-product source cost links stored when a product is linked to 2+ sources
 * Format: Record<productId, Array<{ sourceId: string; costPrice: number }>>
 */
export type MultiSourceProductQuotesMap = Record<
  string,
  Array<{ sourceId: string; costPrice: number }>
>;

/**
 * ONE SOURCE OF TRUTH computation for the entire Suppliers (সরবরাহকারী) page.
 * No sample/demo sales branch — computes strictly from real stored sources, products, orders, and khata entries.
 */
export function computeUnifiedSuppliersData(
  products: Product[],
  orders: Order[],
  rawSuppliers: Supplier[],
  rawSourcingLocations: SourcingLocation[] = [],
  khataBySourceId: Record<string, SourceKhataEntry[]> = {},
  multiSourceQuotes: MultiSourceProductQuotesMap = {},
  lowStockDefaultThreshold = 5
): UnifiedSuppliersComputation {
  // 1. Filter active external dropshipping suppliers & registered sourcing locations
  const activeSuppliers = (rawSuppliers || []).filter(
    (s) => s && !isStaticSeedSupplierTemplate(s)
  );
  const activeRegisteredLocations = (rawSourcingLocations || []).filter(
    (loc) => loc && !isStaticSeedSourcingTemplate(loc)
  );

  // Separate any custom in-house location entry from wholesaler entries
  const customOwnStockLoc = activeRegisteredLocations.find(
    (loc) =>
      loc.id === OWN_STOCK_SOURCE_ID ||
      loc.marketName === 'নিজস্ব স্টক' ||
      loc.vendorName.trim().toLowerCase() === 'own stock' ||
      loc.vendorName.trim() === 'নিজস্ব স্টক'
  );

  const registeredWholesalers = activeRegisteredLocations.filter(
    (loc) => loc !== customOwnStockLoc
  );

  // 2. Build Wholesaler (পাইকার) sources map from registered locations + product sourcing fields
  interface WholesalerAccumulator {
    id: string;
    vendorName: string;
    marketName: string;
    address: string;
    phone: string;
    secondaryPhone?: string;
    contactPerson?: string;
    email?: string;
    websiteUrl?: string;
    facebookUrl?: string;
    whatsapp?: string;
    messengerUrl?: string;
    memo?: string;
    products: Product[];
    rawLocation?: SourcingLocation;
    updatedAt?: string;
  }

  const wholesalerMap = new Map<string, WholesalerAccumulator>();

  for (const loc of registeredWholesalers) {
    const market = resolveMarketName(loc.marketName, loc.address);
    wholesalerMap.set(loc.id, {
      id: loc.id,
      vendorName: loc.vendorName,
      marketName: market,
      address: loc.address || market,
      phone: loc.phone || '',
      secondaryPhone: loc.secondaryPhone,
      contactPerson: loc.contactPerson,
      email: loc.email,
      websiteUrl: loc.websiteUrl,
      facebookUrl: loc.facebookUrl,
      whatsapp: loc.whatsapp,
      messengerUrl: loc.messengerUrl,
      memo: loc.memo,
      products: [],
      rawLocation: loc,
      updatedAt: loc.updatedAt || loc.createdAt,
    });
  }

  // Inspect products for wholesaler sourcing metadata (e.g. "Haji Fabrics & Embroidery")
  for (const p of products || []) {
    const hasWholesalerFields = Boolean(
      (p.sourcingVendorName && p.sourcingVendorName.trim()) ||
        (p.sourcingAddress && p.sourcingAddress.trim()) ||
        (p.sourcingLocationId && p.sourcingLocationId.trim())
    );
    if (!hasWholesalerFields) continue;

    const vendorName = (p.sourcingVendorName || '').trim() || 'পাইকারি সোর্স';
    const address = (p.sourcingAddress || '').trim();
    const phone = (p.sourcingPhone || '').trim();
    const memo = (p.sourcingMemo || '').trim();
    const normPhone = normalizeBDPhoneDigits(phone);

    let matchedKey: string | null = null;
    for (const [key, entry] of wholesalerMap.entries()) {
      const entryPhoneNorm = normalizeBDPhoneDigits(entry.phone);
      if (
        (p.sourcingLocationId && entry.id === p.sourcingLocationId) ||
        (vendorName &&
          entry.vendorName.trim().toLowerCase() === vendorName.toLowerCase()) ||
        (normPhone.length >= 10 &&
          entryPhoneNorm.length >= 10 &&
          entryPhoneNorm.slice(-10) === normPhone.slice(-10))
      ) {
        matchedKey = key;
        break;
      }
    }

    if (matchedKey) {
      const existing = wholesalerMap.get(matchedKey)!;
      if (!existing.products.some((ep) => ep.id === p.id)) {
        existing.products.push(p);
      }
      if (!existing.memo && memo) existing.memo = memo;
      if (!existing.phone && phone) existing.phone = phone;
      if (!existing.address && address) existing.address = address;
      if (!existing.marketName) {
        existing.marketName = resolveMarketName(undefined, existing.address);
      }
    } else {
      const customKey = `wholesaler-${vendorName
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || 'item'}`;
      const market = resolveMarketName(undefined, address);
      wholesalerMap.set(customKey, {
        id: customKey,
        vendorName,
        marketName: market,
        address: address || market,
        phone,
        memo: memo || undefined,
        products: [p],
        updatedAt: p.updatedAt || p.createdAt,
      });
    }
  }

  // Also link any product explicitly linked via multiSourceQuotes
  for (const [prodId, quotes] of Object.entries(multiSourceQuotes || {})) {
    const prod = (products || []).find((p) => p.id === prodId);
    if (!prod) continue;
    for (const q of quotes) {
      if (wholesalerMap.has(q.sourceId)) {
        const w = wholesalerMap.get(q.sourceId)!;
        if (!w.products.some((ep) => ep.id === prod.id)) {
          w.products.push(prod);
        }
      }
    }
  }

  // 3. Identify products per Dropshipping supplier
  const supplierProductsMap = new Map<string, Product[]>();
  for (const s of activeSuppliers) {
    supplierProductsMap.set(s.id, []);
  }
  for (const p of products || []) {
    const matchedSupp = findActiveSupplierForProduct(p, activeSuppliers);
    if (matchedSupp && supplierProductsMap.has(matchedSupp.id)) {
      const list = supplierProductsMap.get(matchedSupp.id)!;
      if (!list.some((ep) => ep.id === p.id)) {
        list.push(p);
      }
    }
    const quotes = multiSourceQuotes[p.id] || [];
    for (const q of quotes) {
      if (supplierProductsMap.has(q.sourceId)) {
        const list = supplierProductsMap.get(q.sourceId)!;
        if (!list.some((ep) => ep.id === p.id)) {
          list.push(p);
        }
      }
    }
  }

  // 4. Identify Own Stock (নিজস্ব স্টক) products — ONE single in-house source card
  const ownStockProducts = (products || []).filter((p) => {
    if (p.productType === 'own') return true;
    const quotes = multiSourceQuotes[p.id] || [];
    return quotes.some((q) => q.sourceId === OWN_STOCK_SOURCE_ID);
  });

  // 5. Real Orders Processing (Strictly actual orders, excluding Cancelled/Returned/Rejected)
  const validOrders = (orders || []).filter((o) => {
    if (!o || !Array.isArray(o.items) || o.items.length === 0) return false;
    const st = String(o.orderStatus || o.status || '').toLowerCase();
    return st !== 'cancelled' && st !== 'rejected' && st !== 'returned';
  });

  interface ProductOrderStats {
    unitsSold: number;
    orderIds: Set<string>;
    totalRevenue: number;
    totalCost: number;
    totalProfit: number;
  }

  const productOrderStatsMap = new Map<string, ProductOrderStats>();
  const monthlyBuckets = new Map<
    string,
    { monthKey: string; year: number; monthIdx: number; cost: number; revenue: number; profit: number }
  >();

  // Set of all sourced product IDs
  const sourcedProductIds = new Set<string>();
  for (const w of wholesalerMap.values()) {
    w.products.forEach((p) => sourcedProductIds.add(p.id));
  }
  for (const list of supplierProductsMap.values()) {
    list.forEach((p) => sourcedProductIds.add(p.id));
  }
  ownStockProducts.forEach((p) => sourcedProductIds.add(p.id));

  const globalSourcedOrderIds = new Set<string>();

  for (const order of validOrders) {
    for (const item of order.items as OrderItem[]) {
      const prod = (products || []).find(
        (p) =>
          p.id === item.productId ||
          (p.name && item.name && p.name.trim().toLowerCase() === item.name.trim().toLowerCase()) ||
          (p.name &&
            (item as any).productName &&
            p.name.trim().toLowerCase() === String((item as any).productName).trim().toLowerCase())
      );
      if (!prod || !sourcedProductIds.has(prod.id)) continue;

      const qty = Math.max(1, Number(item.quantity) || 1);
      const unitSelling = Number(item.price) || Number(prod.price) || 0;
      const unitCost = Math.max(0, Number(prod.costPrice) || 0);

      const lineRevenue = unitSelling * qty;
      const lineCost = unitCost * qty;
      const lineProfit = lineRevenue - lineCost;

      globalSourcedOrderIds.add(order.id);

      if (!productOrderStatsMap.has(prod.id)) {
        productOrderStatsMap.set(prod.id, {
          unitsSold: 0,
          orderIds: new Set(),
          totalRevenue: 0,
          totalCost: 0,
          totalProfit: 0,
        });
      }
      const pStat = productOrderStatsMap.get(prod.id)!;
      pStat.unitsSold += qty;
      pStat.orderIds.add(order.id);
      pStat.totalRevenue += lineRevenue;
      pStat.totalCost += lineCost;
      pStat.totalProfit += lineProfit;

      // Monthly bucket for Chart C2
      if (order.createdAt) {
        const d = new Date(order.createdAt);
        if (!Number.isNaN(d.getTime())) {
          const year = d.getFullYear();
          const monthIdx = d.getMonth();
          const monthKey = `${year}-${String(monthIdx + 1).padStart(2, '0')}`;
          if (!monthlyBuckets.has(monthKey)) {
            monthlyBuckets.set(monthKey, {
              monthKey,
              year,
              monthIdx,
              cost: 0,
              revenue: 0,
              profit: 0,
            });
          }
          const mb = monthlyBuckets.get(monthKey)!;
          mb.cost += lineCost;
          mb.revenue += lineRevenue;
          mb.profit += lineProfit;
        }
      }
    }
  }

  // 6. Build Preliminary Source Metadata Lookup (for T2 same-product multi-source comparison)
  interface SourceMeta {
    id: string;
    name: string;
    sourceType: UnifiedSourceType;
    typeLabelBn: 'পাইকার' | 'ড্রপশিপিং' | 'নিজস্ব স্টক';
  }
  const sourceMetaMap = new Map<string, SourceMeta>();

  for (const w of wholesalerMap.values()) {
    sourceMetaMap.set(w.id, {
      id: w.id,
      name: w.vendorName,
      sourceType: 'wholesaler',
      typeLabelBn: 'পাইকার',
    });
  }
  for (const s of activeSuppliers) {
    sourceMetaMap.set(s.id, {
      id: s.id,
      name: s.name,
      sourceType: 'dropshipping',
      typeLabelBn: 'ড্রপশিপিং',
    });
  }
  sourceMetaMap.set(OWN_STOCK_SOURCE_ID, {
    id: OWN_STOCK_SOURCE_ID,
    name: customOwnStockLoc?.vendorName || 'নিজস্ব স্টক',
    sourceType: 'in_house',
    typeLabelBn: 'নিজস্ব স্টক',
  });

  // Helper to build ProductSourcingRow for each sourced product
  const buildProductRow = (
    prod: Product,
    primarySource: SourceMeta
  ): ProductSourcingRow => {
    const unitCost = Math.max(0, Number(prod.costPrice) || 0);
    const unitSelling = Math.max(0, Number(prod.price) || 0);
    const unitProfit = unitSelling - unitCost;
    const unitMarginPercent =
      unitSelling > 0 ? Math.round((unitProfit / unitSelling) * 100) : 0;

    const oStat = productOrderStatsMap.get(prod.id);
    const unitsSold = oStat ? oStat.unitsSold : 0;
    const ordersCount = oStat ? oStat.orderIds.size : 0;
    const totalCost = oStat ? oStat.totalCost : 0;
    const totalRevenue = oStat ? oStat.totalRevenue : 0;
    const totalProfit = oStat ? oStat.totalProfit : 0;
    const profitMarginPercent =
      totalRevenue > 0
        ? Math.round((totalProfit / totalRevenue) * 100)
        : unitMarginPercent;

    // Collect distinct vendor/source cost options for T2 Same-Product Price Comparison
    const candidateQuotes = new Map<string, { meta: SourceMeta; cost: number }>();
    if (unitCost > 0) {
      candidateQuotes.set(primarySource.id, { meta: primarySource, cost: unitCost });
    }

    // Check if product also matches an active dropshipping supplier distinct from primarySource
    const matchedSupp = findActiveSupplierForProduct(prod, activeSuppliers);
    if (matchedSupp && matchedSupp.id !== primarySource.id && sourceMetaMap.has(matchedSupp.id)) {
      const suppMeta = sourceMetaMap.get(matchedSupp.id)!;
      if (unitCost > 0) {
        candidateQuotes.set(suppMeta.id, { meta: suppMeta, cost: unitCost });
      }
    }

    // Check explicit multi-source quotes configured for this product
    const extraQuotes = multiSourceQuotes[prod.id] || [];
    for (const eq of extraQuotes) {
      const meta = sourceMetaMap.get(eq.sourceId);
      const c = Math.max(0, Number(eq.costPrice) || unitCost);
      if (meta && c > 0) {
        candidateQuotes.set(meta.id, { meta, cost: c });
      }
    }

    const quoteEntries = Array.from(candidateQuotes.values());
    let cheapestSourceId: string | null = null;
    if (quoteEntries.length >= 2) {
      const sortedByCost = [...quoteEntries].sort((a, b) => a.cost - b.cost);
      cheapestSourceId = sortedByCost[0].meta.id;
    }

    const sourceOptions: ProductSourcePriceEntry[] = quoteEntries.map(({ meta, cost }) => {
      const prof = unitSelling - cost;
      const marg = unitSelling > 0 ? Math.round((prof / unitSelling) * 100) : 0;
      return {
        sourceId: meta.id,
        sourceName: meta.name,
        sourceType: meta.sourceType,
        typeLabelBn: meta.typeLabelBn,
        costPrice: cost,
        sellingPrice: unitSelling,
        profitPerUnit: prof,
        marginPercent: marg,
        isCheapest: quoteEntries.length >= 2 && meta.id === cheapestSourceId,
      };
    });

    return {
      product: prod,
      primarySourceId: primarySource.id,
      primarySourceName: primarySource.name,
      primarySourceType: primarySource.sourceType,
      primarySourceTypeLabelBn: primarySource.typeLabelBn,
      unitCost,
      unitSelling,
      unitProfit,
      unitMarginPercent,
      unitsSold,
      ordersCount,
      totalCost,
      totalRevenue,
      totalProfit,
      profitMarginPercent,
      sourceOptions,
      cheapestSourceId,
    };
  };

  // Map each sourced product to its primary source (Wholesaler > Dropshipping > Own Stock)
  const allProductRowsMap = new Map<string, ProductSourcingRow>();

  for (const w of wholesalerMap.values()) {
    const meta = sourceMetaMap.get(w.id)!;
    for (const p of w.products) {
      if (!allProductRowsMap.has(p.id)) {
        allProductRowsMap.set(p.id, buildProductRow(p, meta));
      }
    }
  }

  for (const s of activeSuppliers) {
    const meta = sourceMetaMap.get(s.id)!;
    const list = supplierProductsMap.get(s.id) || [];
    for (const p of list) {
      if (!allProductRowsMap.has(p.id)) {
        allProductRowsMap.set(p.id, buildProductRow(p, meta));
      }
    }
  }

  const ownMeta = sourceMetaMap.get(OWN_STOCK_SOURCE_ID)!;
  for (const p of ownStockProducts) {
    if (!allProductRowsMap.has(p.id)) {
      allProductRowsMap.set(p.id, buildProductRow(p, ownMeta));
    }
  }

  // 7. Assemble UnifiedSourceItem cards for (b) সব সোর্স
  const unifiedSources: UnifiedSourceItem[] = [];

  // Helper to compute source financials from its product list
  const buildUnifiedSourceCard = (params: {
    id: string;
    name: string;
    sourceType: UnifiedSourceType;
    typeLabelBn: 'পাইকার' | 'ড্রপশিপিং' | 'নিজস্ব স্টক';
    marketName?: string;
    address: string;
    phone: string;
    secondaryPhone?: string;
    contactPerson?: string;
    email?: string;
    websiteUrl?: string;
    facebookUrl?: string;
    whatsapp?: string;
    messengerUrl?: string;
    memo?: string;
    products: Product[];
    rawSupplier?: Supplier;
    rawSourcingLocation?: SourcingLocation;
    isVirtualOwnStock?: boolean;
    updatedAt?: string;
  }): UnifiedSourceItem => {
    const pRows = params.products.map(
      (p) => allProductRowsMap.get(p.id) || buildProductRow(p, sourceMetaMap.get(params.id) || ownMeta)
    );

    const sourceOrderIds = new Set<string>();
    let unitsSold = 0;
    let totalCost = 0;
    let totalRevenue = 0;
    let totalProfit = 0;
    let catalogTotalUnitCost = 0;
    let catalogTotalUnitSelling = 0;

    const cheapestProductNames: string[] = [];

    for (const row of pRows) {
      const oStat = productOrderStatsMap.get(row.product.id);
      if (oStat) {
        oStat.orderIds.forEach((id) => sourceOrderIds.add(id));
      }
      unitsSold += row.unitsSold;
      totalCost += row.totalCost;
      totalRevenue += row.totalRevenue;
      totalProfit += row.totalProfit;
      catalogTotalUnitCost += row.unitCost;
      catalogTotalUnitSelling += row.unitSelling;

      if (row.cheapestSourceId === params.id) {
        cheapestProductNames.push(row.product.name);
      }
    }

    const catalogUnitMarginPercent =
      catalogTotalUnitSelling > 0
        ? Math.round(
            ((catalogTotalUnitSelling - catalogTotalUnitCost) / catalogTotalUnitSelling) * 100
          )
        : 0;

    const profitMarginPercent =
      totalRevenue > 0
        ? Math.round((totalProfit / totalRevenue) * 100)
        : catalogUnitMarginPercent;

    const khata = computeSourceKhataSummary(khataBySourceId[params.id] || []);

    // T1: Last purchase date from newest খাতা কেনা entry, or explicit date inside stored memo
    const memoDate = extractExplicitDateFromMemo(params.memo);
    const lastPurchaseDate = khata.newestPurchaseDate || memoDate || null;

    const cleanWebsiteUrl = getSafeExternalHref(params.websiteUrl) || undefined;
    const cleanFacebookUrl = getSafeExternalHref(params.facebookUrl) || undefined;
    const cleanWhatsapp = params.whatsapp ? params.whatsapp.trim() : undefined;
    const cleanWhatsappUrl = buildWhatsAppChatUrl(cleanWhatsapp) || undefined;
    const cleanMessengerUrl = getSafeExternalHref(params.messengerUrl) || undefined;

    return {
      id: params.id,
      name: params.name,
      sourceType: params.sourceType,
      typeLabelBn: params.typeLabelBn,
      marketName: params.marketName,
      address: params.address,
      phone: params.phone,
      maskedPhone: maskSourcePhone(params.phone),
      secondaryPhone: params.secondaryPhone,
      contactPerson: params.contactPerson,
      email: params.email ? params.email.trim() : undefined,
      websiteUrl: cleanWebsiteUrl,
      facebookUrl: cleanFacebookUrl,
      whatsapp: cleanWhatsapp,
      whatsappUrl: cleanWhatsappUrl,
      messengerUrl: cleanMessengerUrl,
      memo: params.memo,
      products: params.products,
      productRows: pRows,
      productCount: params.products.length,
      ordersCount: sourceOrderIds.size,
      unitsSold,
      totalCost,
      totalRevenue,
      totalProfit,
      profitMarginPercent,
      catalogTotalUnitCost,
      catalogTotalUnitSelling,
      catalogUnitMarginPercent,
      khata,
      lastPurchaseDate,
      isCheapestForAnyProduct: cheapestProductNames.length > 0,
      cheapestProductNames,
      rawSupplier: params.rawSupplier,
      rawSourcingLocation: params.rawSourcingLocation,
      isVirtualOwnStock: params.isVirtualOwnStock,
      updatedAt: params.updatedAt,
    };
  };

  // (i) Add all Wholesalers (পাইকার)
  for (const w of wholesalerMap.values()) {
    unifiedSources.push(
      buildUnifiedSourceCard({
        id: w.id,
        name: w.vendorName,
        sourceType: 'wholesaler',
        typeLabelBn: 'পাইকার',
        marketName: w.marketName || undefined,
        address: w.address,
        phone: w.phone,
        secondaryPhone: w.secondaryPhone,
        contactPerson: w.contactPerson,
        email: w.email,
        websiteUrl: w.websiteUrl,
        facebookUrl: w.facebookUrl,
        whatsapp: w.whatsapp,
        messengerUrl: w.messengerUrl,
        memo: w.memo,
        products: w.products,
        rawSourcingLocation: w.rawLocation || {
          id: w.id,
          vendorName: w.vendorName,
          marketName: w.marketName || undefined,
          address: w.address,
          phone: w.phone,
          secondaryPhone: w.secondaryPhone,
          contactPerson: w.contactPerson,
          email: w.email,
          websiteUrl: w.websiteUrl,
          facebookUrl: w.facebookUrl,
          whatsapp: w.whatsapp,
          messengerUrl: w.messengerUrl,
          memo: w.memo,
          status: 'active',
        },
        updatedAt: w.updatedAt,
      })
    );
  }

  // (ii) Add In-House Stock (নিজস্ব স্টক) — appears ONCE in (b)
  unifiedSources.push(
    buildUnifiedSourceCard({
      id: OWN_STOCK_SOURCE_ID,
      name: customOwnStockLoc?.vendorName || 'নিজস্ব স্টক',
      sourceType: 'in_house',
      typeLabelBn: 'নিজস্ব স্টক',
      marketName: undefined,
      address: customOwnStockLoc?.address || 'নিজস্ব গুদাম, ঢাকা',
      phone: customOwnStockLoc?.phone || '',
      contactPerson: customOwnStockLoc?.contactPerson,
      email: customOwnStockLoc?.email,
      websiteUrl: customOwnStockLoc?.websiteUrl,
      facebookUrl: customOwnStockLoc?.facebookUrl,
      whatsapp: customOwnStockLoc?.whatsapp,
      messengerUrl: customOwnStockLoc?.messengerUrl,
      memo: customOwnStockLoc?.memo,
      products: ownStockProducts,
      rawSourcingLocation: customOwnStockLoc,
      isVirtualOwnStock: true,
      updatedAt: customOwnStockLoc?.updatedAt,
    })
  );

  // (iii) Add External Dropshipping Suppliers (ড্রপশিপিং)
  for (const s of activeSuppliers) {
    const sProds = supplierProductsMap.get(s.id) || [];
    unifiedSources.push(
      buildUnifiedSourceCard({
        id: s.id,
        name: s.name,
        sourceType: 'dropshipping',
        typeLabelBn: 'ড্রপশিপিং',
        address: s.address || s.websiteUrl || '',
        phone: s.personalPhone || s.whatsapp || s.managerPhone || s.ceoPhone || '',
        secondaryPhone: s.managerPhone,
        contactPerson: s.contactPerson,
        email: s.email,
        websiteUrl: s.websiteUrl,
        facebookUrl: s.facebookUrl,
        whatsapp: s.whatsapp,
        messengerUrl: s.messengerUrl,
        memo: s.notes,
        products: sProds,
        rawSupplier: s,
        updatedAt: s.updatedAt || s.createdAt,
      })
    );
  }

  // 8. Global Deduplicated Aggregates (Section 2)
  const productRows = Array.from(allProductRowsMap.values());
  let globalUnitsSold = 0;
  let globalCost = 0;
  let globalRevenue = 0;
  let globalProfit = 0;
  let catalogTotalCost = 0;
  let catalogTotalSelling = 0;

  for (const row of productRows) {
    globalUnitsSold += row.unitsSold;
    globalCost += row.totalCost;
    globalRevenue += row.totalRevenue;
    globalProfit += row.totalProfit;
    catalogTotalCost += row.unitCost;
    catalogTotalSelling += row.unitSelling;
  }

  const catalogTotalProfit = catalogTotalSelling - catalogTotalCost;
  const catalogMarginPercent =
    catalogTotalSelling > 0 ? Math.round((catalogTotalProfit / catalogTotalSelling) * 100) : 0;
  const overallMarginPercent =
    globalRevenue > 0 ? Math.round((globalProfit / globalRevenue) * 100) : 0;

  // Markets list across wholesalers
  const marketsSet = new Set<string>();
  for (const w of wholesalerMap.values()) {
    const m = (w.marketName || '').trim();
    if (m) marketsSet.add(m);
  }
  const marketsList = Array.from(marketsSet);

  // Section 5: সোর্সিং তথ্য নেই (Products without any active source info — 12 of 13 today)
  const unsourcedProducts = (products || []).filter((p) => !sourcedProductIds.has(p.id));

  // Section 6: আবার কিনতে হবে (Low or Out of Stock products)
  const restockProducts: RestockProductRow[] = [];
  for (const p of products || []) {
    const stockNum = Number(p.stock) || 0;
    const threshold =
      typeof p.lowStockThreshold === 'number' && p.lowStockThreshold >= 0
        ? p.lowStockThreshold
        : lowStockDefaultThreshold;
    const isOut = stockNum <= 0 || p.stockStatus === 'out_of_stock';
    const isLow = stockNum <= threshold;
    if (!isOut && !isLow) continue;

    const pRow = allProductRowsMap.get(p.id);
    restockProducts.push({
      product: p,
      currentStock: Math.max(0, stockNum),
      threshold,
      isOutOfStock: isOut,
      sourceId: pRow ? pRow.primarySourceId : null,
      sourceName: pRow ? pRow.primarySourceName : 'সোর্স ঠিক নেই',
      hasValidSource: Boolean(pRow),
    });
  }

  // Khata totals across all sources
  let totalKhataPurchased = 0;
  let totalKhataPaid = 0;
  let totalKhataDue = 0;
  for (const src of unifiedSources) {
    totalKhataPurchased += src.khata.totalPurchased;
    totalKhataPaid += src.khata.totalPaid;
    totalKhataDue += src.khata.currentDue;
  }

  // 9. Section 8 Charts (C1, C2, C3)
  // C1: Grouped bar per source — খরচ / বিক্রয় / নিট লাভ
  const chartBarsBySource: SourceChartBarItem[] = unifiedSources
    .filter((s) => s.totalCost > 0 || s.totalRevenue > 0 || s.totalProfit !== 0)
    .map((s) => ({
      sourceId: s.id,
      sourceName: s.name,
      cost: s.totalCost,
      revenue: s.totalRevenue,
      profit: s.totalProfit,
    }));

  // C2: Monthly trend — ONLY from real order data
  const monthlyTrend: MonthlySourcingTrendItem[] = Array.from(monthlyBuckets.values())
    .sort((a, b) => a.monthKey.localeCompare(b.monthKey))
    .map((mb) => ({
      monthKey: mb.monthKey,
      monthLabelBn: `${BN_MONTHS[mb.monthIdx] || ''} ${toBanglaDigits(mb.year)}`,
      cost: mb.cost,
      revenue: mb.revenue,
      profit: mb.profit,
    }));

  // C3: Source share donut — built ONLY when >= 2 real sources have real revenue > 0
  const sourcesWithRealRevenue = unifiedSources.filter((s) => s.totalRevenue > 0);
  const donutColors = ['#0F766E', '#F2A007', '#334155', '#0D9488', '#D97706', '#475569'];
  let sourceShareSlices: SourceShareSliceItem[] = [];
  if (sourcesWithRealRevenue.length >= 2) {
    const sumRev = sourcesWithRealRevenue.reduce((acc, s) => acc + s.totalRevenue, 0);
    sourceShareSlices = sourcesWithRealRevenue.map((s, idx) => ({
      sourceId: s.id,
      sourceName: s.name,
      revenue: s.totalRevenue,
      sharePercent: sumRev > 0 ? Math.round((s.totalRevenue / sumRev) * 100) : 0,
      color: donutColors[idx % donutColors.length],
    }));
  }

  // Latest real timestamp across sources and sourced products
  const timestamps: number[] = [];
  for (const s of unifiedSources) {
    if (s.updatedAt) {
      const t = new Date(s.updatedAt).getTime();
      if (!Number.isNaN(t)) timestamps.push(t);
    }
  }
  for (const r of productRows) {
    const ts = r.product.updatedAt || r.product.createdAt;
    if (ts) {
      const t = new Date(ts).getTime();
      if (!Number.isNaN(t)) timestamps.push(t);
    }
  }
  const lastUpdatedAt =
    timestamps.length > 0 ? new Date(Math.max(...timestamps)).toISOString() : null;

  return {
    externalSuppliersCount: activeSuppliers.length,
    wholesalersCount: wholesalerMap.size,
    inHouseSourcesCount: 1,
    sourcedProductsCount: productRows.length,
    unsourcedProductsCount: unsourcedProducts.length,
    marketsCount: marketsList.length,
    marketsList,
    totalOrdersCount: globalSourcedOrderIds.size,
    totalUnitsSold: globalUnitsSold,
    totalCost: globalCost,
    totalRevenue: globalRevenue,
    totalProfit: globalProfit,
    overallMarginPercent,
    catalogTotalCost,
    catalogTotalSelling,
    catalogTotalProfit,
    catalogMarginPercent,
    totalKhataPurchased,
    totalKhataPaid,
    totalKhataDue,
    sources: unifiedSources,
    productRows,
    unsourcedProducts,
    restockProducts,
    chartBarsBySource,
    monthlyTrend,
    sourceShareSlices,
    lastUpdatedAt,
  };
}
