import type {
  BrandRecord,
  CartActivity,
  CustomerRecord,
  Order,
  Product,
  Review,
  StockLog,
} from '../../../types/index.ts';
import {
  deduplicateOrdersById,
  getCanonicalOrderBucket,
  getOrderSubtotalAmount,
  isNonRevenueOrder,
  resolveOrderSalesChannel,
} from '../../../utils/salesAnalytics.ts';
import {
  getEffectivePhysicalStock,
  getNormalizedOrderItems,
  isUnverifiedStock,
  matchProductForOrderItem,
  resolveProductThreshold,
} from '../../../utils/inventoryEngine.ts';
import {
  getProductsForBrand,
  isBrandSalesEligibleOrder,
  normalizeBrandKey,
} from '../../../utils/brandSystem.ts';
import {
  maskPhoneBangla,
  type PerformanceDateRange,
} from '../products/productPerformanceEngine.ts';

export type BrandPerformanceTab =
  | 'overview'
  | 'products'
  | 'orders'
  | 'customers'
  | 'stock'
  | 'losses'
  | 'reviews'
  | 'traffic';

export interface BrandOrderRow {
  order: Order;
  orderId: string;
  createdAt: string;
  timestampMs: number;
  customerName: string;
  customerPhoneRaw: string;
  maskedPhone: string;
  brandUnits: number;
  brandAmount: number;
  orderTotal: number;
  statusGroup: 'delivered' | 'in_progress' | 'cancelled' | 'returned';
  isSalesEligible: boolean;
  isLostOrder: boolean;
  productNames: string[];
  channel: string;
}

export interface BrandProductRankRow {
  product: Product;
  unitsSold: number;
  revenue: number;
  deliveredRevenue: number;
  ordersCount: number;
  physicalStock: number;
  reservedStock: number;
  availableStock: number;
  lowStockThreshold: number;
  isLowStock: boolean;
  isOutOfStock: boolean;
  isUnverified: boolean;
  stockValue: number;
  hasCostPrice: boolean;
  unitCost: number | null;
  lastSaleAtMs: number | null;
  isDeadStock60d: boolean;
}

export interface BrandCustomerRow {
  key: string;
  customerName: string;
  maskedPhone: string;
  ordersCount: number;
  allTimeOrdersCount: number;
  totalUnits: number;
  totalSpent: number;
  lastOrderAt: string;
  isRepeat: boolean;
  isReturningInRange: boolean;
}

export interface BrandMonthlyPoint {
  monthKey: string; // YYYY-MM
  label: string;
  sales: number;
  orders: number;
  units: number;
}

export interface BrandCategorySplitRow {
  category: string;
  revenue: number;
  units: number;
  percent: number;
}

export interface BrandLossProductRow {
  productId: string;
  productName: string;
  units: number;
  value: number | null;
  count: number;
}

export interface BrandReviewRow {
  review: Review;
  productName: string;
}

export interface BrandPerformanceData {
  // Brand product universe
  brandProducts: Product[];
  productCount: number;

  // Overview headline metrics (in selected date range, delivered + confirmed counting rule)
  totalSales: number;
  deliveredSales: number;
  totalOrders: number;
  totalUnitsSold: number;

  // Profit (honest cost-coverage tracking)
  knownProfit: number | null;
  knownProfitRevenue: number;
  productsWithCostCount: number;
  productsMissingCostCount: number;
  soldItemsMissingCostCount: number;

  // Store share & Other brands comparison (same date range, same delivered+confirmed rule)
  storeTotalSales: number;
  brandSharePercent: number | null;
  otherBrandsSales: number;
  otherBrandsOrders: number;

  // Monthly sales trend (all real eligible brand orders, up to last 12 months)
  monthlyTrend: BrandMonthlyPoint[];
  currentMonthSales: number;
  previousMonthSales: number | null;
  monthOverMonthGrowthPercent: number | null;

  // Category split inside this brand (in selected date range)
  categorySplit: BrandCategorySplitRow[];

  // Best vs Weakest product highlight (from ranked brand products)
  bestProduct: BrandProductRankRow | null;
  weakestProduct: BrandProductRankRow | null;

  // Ranked products
  rankedProducts: BrandProductRankRow[];

  // Orders containing >=1 product of this brand (in selected range)
  orders: BrandOrderRow[];

  // Customers (from brand orders in range + all-time repeat detection)
  customers: BrandCustomerRow[];
  repeatBuyers: BrandCustomerRow[];
  newBuyersCount: number;
  returningBuyersCount: number;

  // Stock & Inventory
  totalPhysicalStock: number;
  totalAvailableStock: number;
  totalStockValue: number;
  lowStockProducts: BrandProductRankRow[];
  outOfStockProducts: BrandProductRankRow[];
  deadStockProducts: BrandProductRankRow[];
  has60DayOrderHistory: boolean;

  // Returns, Damage & Lost (all-time from real order + stockLog records)
  returnedOrdersCount: number;
  returnedUnitsTotal: number;
  returnedByProduct: BrandLossProductRow[];
  damagedUnitsTotal: number;
  damagedValueTotal: number | null;
  damagedByProduct: BrandLossProductRow[];
  lostUnitsTotal: number;
  lostValueTotal: number | null;
  lostByProduct: BrandLossProductRow[];

  // Reviews (real non-demo reviews across brand products)
  reviews: BrandReviewRow[];
  reviewCount: number;
  averageRating: number | null;
  ratingDistribution: Array<{ stars: number; count: number; percent: number }>;

  // Traffic (strictly honest: views not tracked; cart activities + wishlist counted only when real)
  viewsTracked: boolean;
  cartSessionsCount: number;
  cartUnitsCount: number;
  wishlistCount: number;
  trafficByChannel: Array<{ channel: string; orders: number; revenue: number }>;
}

const DHAKA_TZ = 'Asia/Dhaka';
const BN_MONTHS = ['জানু', 'ফেব্রু', 'মার্চ', 'এপ্রিল', 'মে', 'জুন', 'জুলাই', 'আগস্ট', 'সেপ্টে', 'অক্টো', 'নভে', 'ডিসে'];
const EN_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const BN_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];

function toBnLocal(v: string | number): string {
  return String(v).replace(/\d/g, (d) => BN_DIGITS[Number(d)] ?? d);
}

function getDateCutoffMs(range: PerformanceDateRange, nowMs: number): number | null {
  if (range === 'all') return null;
  const days = range === '7d' ? 7 : range === '30d' ? 30 : 90;
  return nowMs - days * 24 * 60 * 60 * 1000;
}

function getDhakaMonthKey(ms: number): string {
  const d = new Date(ms);
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: DHAKA_TZ,
      year: 'numeric',
      month: '2-digit',
    }).formatToParts(d);
    const y = parts.find((p) => p.type === 'year')?.value || String(d.getFullYear());
    const m = parts.find((p) => p.type === 'month')?.value || String(d.getMonth() + 1).padStart(2, '0');
    return `${y}-${m}`;
  } catch {
    return d.toISOString().slice(0, 7);
  }
}

function formatMonthLabel(monthKey: string, isBn: boolean): string {
  const [y, m] = monthKey.split('-');
  const idx = Math.max(0, Math.min(11, Number(m) - 1));
  const shortYear = String(y || '').slice(-2);
  const text = `${isBn ? BN_MONTHS[idx] : EN_MONTHS[idx]} ${shortYear}`;
  return isBn ? toBnLocal(text) : text;
}

function isOrderMarkedLost(order: Order): boolean {
  const fields = [
    order.orderStatus,
    order.fulfillmentStatus,
    order.adminNotes,
    order.notes,
    ...(Array.isArray(order.timeline) ? order.timeline.map((t) => `${t.status} ${t.note || ''}`) : []),
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  return (
    /\blost\b/.test(fields) ||
    fields.includes('parcel lost') ||
    fields.includes('হারানো') ||
    fields.includes('লস্ট')
  );
}

export function computeBrandPerformance(params: {
  brand: BrandRecord;
  allProducts: Product[];
  orders: Order[];
  stockLogs: StockLog[];
  reviews: Review[];
  customers: CustomerRecord[];
  cartActivities: CartActivity[];
  dateRange: PerformanceDateRange;
  isBn: boolean;
  nowMs?: number;
}): BrandPerformanceData {
  const {
    brand,
    allProducts,
    orders,
    stockLogs,
    reviews,
    customers,
    cartActivities,
    dateRange,
    isBn,
    nowMs = Date.now(),
  } = params;

  const activeAllProducts = (allProducts || []).filter((p) => p && !(p as any).isDeleted);
  const brandProducts = getProductsForBrand(brand, activeAllProducts);
  const brandProductIds = new Set(brandProducts.map((p) => p.id));
  const brandProductById = new Map(brandProducts.map((p) => [p.id, p]));

  const cutoffMs = getDateCutoffMs(dateRange, nowMs);
  const sixtyDaysAgoMs = nowMs - 60 * 24 * 60 * 60 * 1000;
  const uniqueOrders = deduplicateOrdersById(orders || []);

  // Track earliest real order date to know whether 60-day dead-stock evaluation is supported
  let earliestOrderMs: number | null = null;
  for (const ord of uniqueOrders) {
    const ts = new Date(ord.createdAt || ord.updatedAt || 0).getTime();
    if (Number.isFinite(ts) && ts > 0) {
      if (earliestOrderMs === null || ts < earliestOrderMs) earliestOrderMs = ts;
    }
  }
  const has60DayOrderHistory = earliestOrderMs !== null && nowMs - earliestOrderMs >= 60 * 24 * 60 * 60 * 1000;

  // Per-product accumulators
  const prodRangeStats = new Map<
    string,
    { units: number; revenue: number; deliveredRevenue: number; orderIds: Set<string> }
  >();
  const prodReservedUnits = new Map<string, number>();
  const prodLastSaleMs = new Map<string, number>();

  // Losses accumulators (all-time)
  const returnedByProd = new Map<string, { units: number; value: number; count: number }>();
  const lostOrderUnitsByProd = new Map<string, { units: number; orderIds: Set<string> }>();
  let returnedOrdersCount = 0;

  // Store-wide & Other-brands accumulators (selected range, delivered + confirmed rule)
  let storeTotalSales = 0;
  let otherBrandsSales = 0;
  const otherBrandsOrderIds = new Set<string>();

  // Brand order rows (all-time & range)
  const allBrandOrderRows: BrandOrderRow[] = [];

  // Profit accumulators (in selected range, sales-eligible orders)
  let knownProfitSum = 0;
  let knownProfitRevenue = 0;
  let hasAnyProfitableCostItem = false;
  let soldItemsMissingCostCount = 0;

  // Category split accumulator (in selected range, sales-eligible orders)
  const categoryMap = new Map<string, { revenue: number; units: number }>();

  // Monthly sales trend accumulator (all-time eligible orders for this brand)
  const monthlyMap = new Map<string, { sales: number; orders: Set<string>; units: number }>();

  // Customer all-time order count & earliest order per phone key
  const customerAllTimeOrders = new Map<string, { totalOrders: number; firstOrderMs: number }>();

  for (const order of uniqueOrders) {
    const createdAt = order.createdAt || order.updatedAt || '';
    const tsMs = createdAt ? new Date(createdAt).getTime() : 0;
    const validTs = Number.isFinite(tsMs) ? tsMs : 0;
    const inRange = !cutoffMs || validTs >= cutoffMs;

    const bucket = getCanonicalOrderBucket(order);
    let statusGroup: BrandOrderRow['statusGroup'] = 'in_progress';
    if (bucket === 'delivered') statusGroup = 'delivered';
    else if (bucket === 'returned' || bucket === 'failed_delivery') statusGroup = 'returned';
    else if (bucket === 'cancelled' || bucket === 'spam') statusGroup = 'cancelled';

    const salesEligible = isBrandSalesEligibleOrder(order);
    const lostOrder = isOrderMarkedLost(order);

    const rawItems =
      Array.isArray(order.items) && order.items.length > 0
        ? order.items
        : getNormalizedOrderItems(order);

    // Store-wide & other-brands tracking in selected range
    if (inRange && salesEligible) {
      let orderMatchedAnyBrand = false;
      let orderOtherBrandRev = 0;
      let orderAllItemsRev = 0;

      for (const rawItem of rawItems as any[]) {
        const qty = Math.max(1, Number(rawItem.quantity) || 1);
        const matchedAny = matchProductForOrderItem(activeAllProducts, rawItem);
        const uPrice = Number(rawItem.price ?? rawItem.unitPrice ?? matchedAny?.price) || 0;
        const lineTotal = Number(rawItem.total) > 0 ? Number(rawItem.total) : uPrice * qty;
        orderAllItemsRev += lineTotal;

        if (matchedAny && !brandProductIds.has(matchedAny.id)) {
          if (normalizeBrandKey(matchedAny.brand).length > 0) {
            orderOtherBrandRev += lineTotal;
            orderMatchedAnyBrand = true;
          }
        }
      }

      storeTotalSales += orderAllItemsRev > 0 ? orderAllItemsRev : getOrderSubtotalAmount(order);
      if (orderMatchedAnyBrand) {
        otherBrandsSales += orderOtherBrandRev;
        otherBrandsOrderIds.add(order.id);
      }
    }

    // Check items belonging to THIS brand
    let brandUnits = 0;
    let brandAmount = 0;
    const touchedNames: string[] = [];

    for (const rawItem of rawItems as any[]) {
      const matched = matchProductForOrderItem(brandProducts, rawItem);
      if (!matched) continue;

      const qty = Math.max(1, Number(rawItem.quantity) || 1);
      const uPrice = Number(rawItem.price ?? rawItem.unitPrice ?? matched.price) || 0;
      const lineTotal = Number(rawItem.total) > 0 ? Number(rawItem.total) : uPrice * qty;

      brandUnits += qty;
      brandAmount += lineTotal;
      const pName = (isBn ? matched.banglaName || matched.name : matched.name || matched.banglaName) || matched.id;
      if (!touchedNames.includes(pName)) touchedNames.push(pName);

      // Reserved stock (all-time non-delivered, non-cancelled/returned orders)
      if (statusGroup !== 'delivered' && !isNonRevenueOrder(order)) {
        prodReservedUnits.set(matched.id, (prodReservedUnits.get(matched.id) || 0) + qty);
      }

      // Last sale timestamp for dead-stock check (all-time eligible sales)
      if (salesEligible && validTs > 0) {
        const prevTs = prodLastSaleMs.get(matched.id) || 0;
        if (validTs > prevTs) prodLastSaleMs.set(matched.id, validTs);
      }

      // Returned items (all-time)
      if (statusGroup === 'returned') {
        const prevRet = returnedByProd.get(matched.id) || { units: 0, value: 0, count: 0 };
        prevRet.units += qty;
        prevRet.value += lineTotal;
        prevRet.count += 1;
        returnedByProd.set(matched.id, prevRet);
      }

      // Lost orders (all-time)
      if (lostOrder) {
        const prevLost = lostOrderUnitsByProd.get(matched.id) || { units: 0, orderIds: new Set<string>() };
        prevLost.units += qty;
        prevLost.orderIds.add(order.id);
        lostOrderUnitsByProd.set(matched.id, prevLost);
      }

      // Monthly trend (all-time eligible orders)
      if (salesEligible && validTs > 0) {
        const mKey = getDhakaMonthKey(validTs);
        const mPrev = monthlyMap.get(mKey) || { sales: 0, orders: new Set<string>(), units: 0 };
        mPrev.sales += lineTotal;
        mPrev.orders.add(order.id);
        mPrev.units += qty;
        monthlyMap.set(mKey, mPrev);
      }

      // Date-range metrics (eligible sales)
      if (inRange && salesEligible) {
        const pStat = prodRangeStats.get(matched.id) || {
          units: 0,
          revenue: 0,
          deliveredRevenue: 0,
          orderIds: new Set<string>(),
        };
        pStat.units += qty;
        pStat.revenue += lineTotal;
        if (statusGroup === 'delivered') pStat.deliveredRevenue += lineTotal;
        pStat.orderIds.add(order.id);
        prodRangeStats.set(matched.id, pStat);

        // Profit where real cost exists
        const itemCost =
          typeof rawItem.costPrice === 'number' && rawItem.costPrice > 0
            ? rawItem.costPrice
            : typeof matched.costPrice === 'number' && matched.costPrice > 0
              ? matched.costPrice
              : null;
        if (itemCost !== null) {
          knownProfitSum += lineTotal - itemCost * qty;
          knownProfitRevenue += lineTotal;
          hasAnyProfitableCostItem = true;
        } else {
          soldItemsMissingCostCount += 1;
        }

        // Category split
        const catName = String(matched.category || (isBn ? 'অন্যান্য' : 'Uncategorized')).trim();
        const cPrev = categoryMap.get(catName) || { revenue: 0, units: 0 };
        cPrev.revenue += lineTotal;
        cPrev.units += qty;
        categoryMap.set(catName, cPrev);
      }
    }

    if (brandUnits <= 0) continue;

    if (statusGroup === 'returned') returnedOrdersCount += 1;

    const rawPhone = String(
      order.customerMobile || order.deliveryMobile || order.customerPhone || order.phone || ''
    ).trim();
    const phoneDigits = rawPhone.replace(/[^\d]/g, '');
    const customerKey = phoneDigits || order.customerId || String(order.customerName || 'guest').toLowerCase();

    if (salesEligible) {
      const cHist = customerAllTimeOrders.get(customerKey) || {
        totalOrders: 0,
        firstOrderMs: validTs || Number.MAX_SAFE_INTEGER,
      };
      cHist.totalOrders += 1;
      if (validTs > 0 && validTs < cHist.firstOrderMs) cHist.firstOrderMs = validTs;
      customerAllTimeOrders.set(customerKey, cHist);
    }

    allBrandOrderRows.push({
      order,
      orderId: order.id,
      createdAt,
      timestampMs: validTs,
      customerName: String(order.customerName || order.deliveryName || 'Customer').trim(),
      customerPhoneRaw: rawPhone,
      maskedPhone: maskPhoneBangla(rawPhone, isBn),
      brandUnits,
      brandAmount,
      orderTotal: Number(order.totalAmount ?? order.total ?? getOrderSubtotalAmount(order)) || 0,
      statusGroup,
      isSalesEligible: salesEligible,
      isLostOrder: lostOrder,
      productNames: touchedNames,
      channel: resolveOrderSalesChannel(order),
    });
  }

  allBrandOrderRows.sort((a, b) => b.timestampMs - a.timestampMs);

  const rangeOrders = cutoffMs
    ? allBrandOrderRows.filter((r) => r.timestampMs >= cutoffMs)
    : allBrandOrderRows;

  const eligibleRangeOrders = rangeOrders.filter((r) => r.isSalesEligible);
  const totalSales = eligibleRangeOrders.reduce((s, r) => s + r.brandAmount, 0);
  const deliveredSales = eligibleRangeOrders
    .filter((r) => r.statusGroup === 'delivered')
    .reduce((s, r) => s + r.brandAmount, 0);
  const totalOrders = eligibleRangeOrders.length;
  const totalUnitsSold = eligibleRangeOrders.reduce((s, r) => s + r.brandUnits, 0);

  const brandSharePercent =
    storeTotalSales > 0 ? Math.round((totalSales / storeTotalSales) * 1000) / 10 : null;

  // Ranked products & Stock metrics
  let productsWithCostCount = 0;
  let productsMissingCostCount = 0;
  let totalPhysicalStock = 0;
  let totalAvailableStock = 0;
  let totalStockValue = 0;

  const rankedProducts: BrandProductRankRow[] = brandProducts.map((p) => {
    const stat = prodRangeStats.get(p.id);
    const physicalStock = getEffectivePhysicalStock(p);
    const reservedStock = prodReservedUnits.get(p.id) || 0;
    const availableStock = Math.max(0, physicalStock - reservedStock);
    const unverified = isUnverifiedStock(p);
    const { threshold: lowStockThreshold } = resolveProductThreshold(p);
    const isOutOfStock = !unverified && availableStock <= 0;
    const isLowStock = !unverified && availableStock > 0 && availableStock <= lowStockThreshold;
    const unitCost = typeof p.costPrice === 'number' && p.costPrice > 0 ? p.costPrice : null;
    if (unitCost !== null) productsWithCostCount += 1;
    else productsMissingCostCount += 1;

    const unitValuationPrice = Number(p.price) || 0;
    const stockValue = Math.max(0, physicalStock) * unitValuationPrice;
    totalPhysicalStock += physicalStock;
    totalAvailableStock += availableStock;
    totalStockValue += stockValue;

    const lastSaleAtMs = prodLastSaleMs.get(p.id) ?? null;
    const isDeadStock60d =
      has60DayOrderHistory &&
      !unverified &&
      availableStock > 0 &&
      (lastSaleAtMs === null || lastSaleAtMs < sixtyDaysAgoMs);

    return {
      product: p,
      unitsSold: stat?.units || 0,
      revenue: stat?.revenue || 0,
      deliveredRevenue: stat?.deliveredRevenue || 0,
      ordersCount: stat?.orderIds.size || 0,
      physicalStock,
      reservedStock,
      availableStock,
      lowStockThreshold,
      isLowStock,
      isOutOfStock,
      isUnverified: unverified,
      stockValue,
      hasCostPrice: unitCost !== null,
      unitCost,
      lastSaleAtMs,
      isDeadStock60d,
    };
  });

  rankedProducts.sort((a, b) => b.revenue - a.revenue || b.unitsSold - a.unitsSold || a.product.name.localeCompare(b.product.name));

  const bestProduct = rankedProducts.length > 0 && rankedProducts[0].revenue > 0 ? rankedProducts[0] : null;
  const weakestProduct =
    rankedProducts.length > 1 ? rankedProducts[rankedProducts.length - 1] : null;

  // Monthly Trend + Month-over-Month Growth
  const sortedMonthKeys = Array.from(monthlyMap.keys()).sort();
  const monthlyTrend: BrandMonthlyPoint[] = sortedMonthKeys.slice(-12).map((mKey) => {
    const entry = monthlyMap.get(mKey)!;
    return {
      monthKey: mKey,
      label: formatMonthLabel(mKey, isBn),
      sales: entry.sales,
      orders: entry.orders.size,
      units: entry.units,
    };
  });

  const currentMonthKey = getDhakaMonthKey(nowMs);
  const nowDate = new Date(nowMs);
  const prevMonthDate = new Date(nowDate.getFullYear(), nowDate.getMonth() - 1, 15);
  const prevMonthKey = getDhakaMonthKey(prevMonthDate.getTime());

  const currentMonthSales = monthlyMap.get(currentMonthKey)?.sales || 0;
  const prevMonthEntry = monthlyMap.get(prevMonthKey);
  const previousMonthSales = prevMonthEntry && prevMonthEntry.sales > 0 ? prevMonthEntry.sales : null;
  const monthOverMonthGrowthPercent =
    previousMonthSales !== null && previousMonthSales > 0
      ? Math.round(((currentMonthSales - previousMonthSales) / previousMonthSales) * 1000) / 10
      : null;

  // Category Split
  const categorySplit: BrandCategorySplitRow[] = Array.from(categoryMap.entries())
    .map(([category, val]) => ({
      category,
      revenue: val.revenue,
      units: val.units,
      percent: totalSales > 0 ? Math.round((val.revenue / totalSales) * 1000) / 10 : 0,
    }))
    .sort((a, b) => b.revenue - a.revenue);

  // Customers (within selected date range, keyed by phone)
  const customerMap = new Map<string, BrandCustomerRow>();
  for (const row of rangeOrders) {
    const phoneDigits = row.customerPhoneRaw.replace(/[^\d]/g, '');
    const key = phoneDigits || row.order.customerId || row.customerName.toLowerCase();
    const hist = customerAllTimeOrders.get(key);
    const allTimeCount = hist?.totalOrders || (row.isSalesEligible ? 1 : 0);
    const isReturningInRange = Boolean(
      cutoffMs && hist && hist.firstOrderMs < cutoffMs
    );

    const existing = customerMap.get(key);
    if (!existing) {
      customerMap.set(key, {
        key,
        customerName: row.customerName,
        maskedPhone: row.maskedPhone,
        ordersCount: row.isSalesEligible ? 1 : 0,
        allTimeOrdersCount: allTimeCount,
        totalUnits: row.isSalesEligible ? row.brandUnits : 0,
        totalSpent: row.isSalesEligible ? row.brandAmount : 0,
        lastOrderAt: row.createdAt,
        isRepeat: allTimeCount >= 2,
        isReturningInRange: isReturningInRange || allTimeCount >= 2,
      });
    } else {
      if (row.isSalesEligible) {
        existing.ordersCount += 1;
        existing.totalUnits += row.brandUnits;
        existing.totalSpent += row.brandAmount;
      }
      if (row.createdAt && (!existing.lastOrderAt || row.createdAt > existing.lastOrderAt)) {
        existing.lastOrderAt = row.createdAt;
      }
    }
  }

  const brandCustomers = Array.from(customerMap.values())
    .filter((c) => c.ordersCount > 0)
    .sort((a, b) => b.totalSpent - a.totalSpent || b.ordersCount - a.ordersCount);
  const repeatBuyers = brandCustomers.filter((c) => c.allTimeOrdersCount >= 2 || c.ordersCount >= 2);
  const returningBuyersCount = brandCustomers.filter((c) => c.isReturningInRange).length;
  const newBuyersCount = Math.max(0, brandCustomers.length - returningBuyersCount);

  // Stock lists
  const lowStockProducts = rankedProducts.filter((r) => r.isLowStock);
  const outOfStockProducts = rankedProducts.filter((r) => r.isOutOfStock);
  const deadStockProducts = rankedProducts.filter((r) => r.isDeadStock60d);

  // Returns, Damage & Lost (matching Product Performance records)
  const returnedByProduct: BrandLossProductRow[] = Array.from(returnedByProd.entries())
    .map(([prodId, v]) => {
      const p = brandProductById.get(prodId);
      return {
        productId: prodId,
        productName: (p && (isBn ? p.banglaName || p.name : p.name)) || prodId,
        units: v.units,
        value: v.value,
        count: v.count,
      };
    })
    .sort((a, b) => b.units - a.units);
  const returnedUnitsTotal = returnedByProduct.reduce((s, r) => s + r.units, 0);

  const brandStockLogs = (stockLogs || []).filter(
    (l) => l && brandProductIds.has(l.productId)
  );

  const damagedByProduct: BrandLossProductRow[] = [];
  let damagedUnitsTotal = 0;
  let damagedValueSum = 0;
  let hasAnyDamagedCost = false;

  const lostByProduct: BrandLossProductRow[] = [];
  let lostUnitsTotal = 0;
  let lostValueSum = 0;
  let hasAnyLostCost = false;

  for (const p of brandProducts) {
    const pLogs = brandStockLogs.filter((l) => l.productId === p.id);
    const pCost = typeof p.costPrice === 'number' && p.costPrice > 0 ? p.costPrice : null;
    const pName = (isBn ? p.banglaName || p.name : p.name) || p.id;

    // Damage
    const dmgLogs = pLogs.filter((l) => l.movementType === 'damage');
    const loggedDmgUnits = dmgLogs.reduce(
      (s, l) => s + (typeof l.damagedQty === 'number' && l.damagedQty > 0 ? l.damagedQty : Math.abs(l.quantityChanged || 0)),
      0
    );
    const dmgUnits = Math.max(loggedDmgUnits, Math.max(0, Number(p.damagedStock) || 0));
    if (dmgUnits > 0) {
      damagedUnitsTotal += dmgUnits;
      const val = pCost !== null ? dmgUnits * pCost : null;
      if (val !== null) {
        damagedValueSum += val;
        hasAnyDamagedCost = true;
      }
      damagedByProduct.push({
        productId: p.id,
        productName: pName,
        units: dmgUnits,
        value: val,
        count: Math.max(dmgLogs.length, 1),
      });
    }

    // Lost
    const lLogs = pLogs.filter((l) => l.movementType === 'lost');
    const loggedLostOrderIds = new Set(lLogs.map((l) => l.orderId).filter(Boolean));
    const loggedLostUnits = lLogs.reduce((s, l) => s + Math.abs(l.quantityChanged || 0), 0);
    const lostOrderRec = lostOrderUnitsByProd.get(p.id);
    let extraLostOrderUnits = 0;
    if (lostOrderRec) {
      const hasUnlogged = Array.from(lostOrderRec.orderIds).some((oid) => !loggedLostOrderIds.has(oid));
      if (hasUnlogged) extraLostOrderUnits = lostOrderRec.units;
    }
    const lstUnits = Math.max(loggedLostUnits + extraLostOrderUnits, Math.max(0, Number(p.lostStock) || 0));
    if (lstUnits > 0) {
      lostUnitsTotal += lstUnits;
      const val = pCost !== null ? lstUnits * pCost : null;
      if (val !== null) {
        lostValueSum += val;
        hasAnyLostCost = true;
      }
      lostByProduct.push({
        productId: p.id,
        productName: pName,
        units: lstUnits,
        value: val,
        count: Math.max(lLogs.length + (lostOrderRec?.orderIds.size || 0), 1),
      });
    }
  }

  damagedByProduct.sort((a, b) => b.units - a.units);
  lostByProduct.sort((a, b) => b.units - a.units);

  // Reviews (all-time real non-demo reviews)
  const brandReviews: BrandReviewRow[] = (reviews || [])
    .filter((r) => r && !r.isDemo && brandProductIds.has(r.productId))
    .sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime())
    .map((r) => {
      const p = brandProductById.get(r.productId);
      return {
        review: r,
        productName: (p && (isBn ? p.banglaName || p.name : p.name)) || r.productId,
      };
    });

  const reviewCount = brandReviews.length;
  const averageRating =
    reviewCount > 0
      ? Math.round(
          (brandReviews.reduce((s, r) => s + (Number(r.review.rating) || 0), 0) / reviewCount) * 10
        ) / 10
      : null;

  const ratingDistribution = [5, 4, 3, 2, 1].map((stars) => {
    const count = brandReviews.filter((r) => Math.round(Number(r.review.rating) || 0) === stars).length;
    return {
      stars,
      count,
      percent: reviewCount > 0 ? Math.round((count / reviewCount) * 100) : 0,
    };
  });

  // Traffic (honest: page views are NOT tracked; cart activities + wishlist counted when real)
  let wishlistCount = 0;
  for (const cust of customers || []) {
    if (!Array.isArray(cust?.wishlist)) continue;
    const matchedWish = cust.wishlist.some((w: any) =>
      typeof w === 'string'
        ? brandProductIds.has(w)
        : Boolean(w && w.id && brandProductIds.has(w.id))
    );
    if (matchedWish) wishlistCount += 1;
  }

  let cartSessionsCount = 0;
  let cartUnitsCount = 0;
  for (const cart of cartActivities || []) {
    if (!cart || !Array.isArray(cart.items)) continue;
    if (cutoffMs) {
      const ts = new Date(cart.updatedAt || cart.createdAt || 0).getTime();
      if (Number.isFinite(ts) && ts > 0 && ts < cutoffMs) continue;
    }
    const matches = cart.items.filter((it) => it && brandProductIds.has(it.productId));
    if (matches.length > 0) {
      cartSessionsCount += 1;
      cartUnitsCount += matches.reduce((s, it) => s + Math.max(1, Number(it.quantity) || 1), 0);
    }
  }

  const channelMap = new Map<string, { orders: number; revenue: number }>();
  for (const row of eligibleRangeOrders) {
    const ch = row.channel || 'Website';
    const prev = channelMap.get(ch) || { orders: 0, revenue: 0 };
    prev.orders += 1;
    prev.revenue += row.brandAmount;
    channelMap.set(ch, prev);
  }
  const trafficByChannel = Array.from(channelMap.entries())
    .map(([channel, val]) => ({ channel, ...val }))
    .sort((a, b) => b.orders - a.orders);

  return {
    brandProducts,
    productCount: brandProducts.length,
    totalSales,
    deliveredSales,
    totalOrders,
    totalUnitsSold,
    knownProfit: hasAnyProfitableCostItem ? knownProfitSum : null,
    knownProfitRevenue,
    productsWithCostCount,
    productsMissingCostCount,
    soldItemsMissingCostCount,
    storeTotalSales,
    brandSharePercent,
    otherBrandsSales,
    otherBrandsOrders: otherBrandsOrderIds.size,
    monthlyTrend,
    currentMonthSales,
    previousMonthSales,
    monthOverMonthGrowthPercent,
    categorySplit,
    bestProduct,
    weakestProduct,
    rankedProducts,
    orders: rangeOrders,
    customers: brandCustomers,
    repeatBuyers,
    newBuyersCount,
    returningBuyersCount,
    totalPhysicalStock,
    totalAvailableStock,
    totalStockValue,
    lowStockProducts,
    outOfStockProducts,
    deadStockProducts,
    has60DayOrderHistory,
    returnedOrdersCount,
    returnedUnitsTotal,
    returnedByProduct,
    damagedUnitsTotal,
    damagedValueTotal: hasAnyDamagedCost ? damagedValueSum : null,
    damagedByProduct,
    lostUnitsTotal,
    lostValueTotal: hasAnyLostCost ? lostValueSum : null,
    lostByProduct,
    reviews: brandReviews,
    reviewCount,
    averageRating,
    ratingDistribution,
    viewsTracked: false,
    cartSessionsCount,
    cartUnitsCount,
    wishlistCount,
    trafficByChannel,
  };
}
