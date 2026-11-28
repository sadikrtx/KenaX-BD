import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type {
  ExpenseRecord,
  Order,
  OtherProfitRecord,
  Product,
  SiteSettings,
  StaffUser,
  StockLog,
} from '../src/types/index.ts';
import {
  buildReportAnalyticsDataset,
  ReportFilters,
  UNCATEGORIZED_LABEL_BN,
} from '../src/utils/reportAnalyticsEngine.ts';

const ROOT = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

let passed = 0;
function test(name: string, fn: () => void) {
  try {
    fn();
    passed++;
  } catch (err) {
    console.error(`FAIL: ${name}`);
    throw err;
  }
}

const REF_NOW = new Date('2026-11-26T12:00:00.000Z');

const makeProduct = (overrides: Partial<Product> = {}): Product => ({
  id: overrides.id || 'prod-1',
  name: overrides.name || 'কটন পাঞ্জাবি',
  category: overrides.category !== undefined ? overrides.category : 'Fashion & Clothing',
  price: overrides.price ?? 1200,
  costPrice: overrides.costPrice,
  stock: overrides.stock ?? 20,
  physicalStock: overrides.physicalStock ?? 20,
  images: [],
  description: '',
  ...overrides,
});

const makeOrder = (overrides: Partial<Order> = {}): Order => ({
  id: overrides.id || 'ORD-101',
  customerId: overrides.customerId || 'cust-1',
  customerName: overrides.customerName || 'করিম আহমেদ',
  customerEmail: overrides.customerEmail || 'karim@example.com',
  customerMobile: overrides.customerMobile || '01711112222',
  deliveryName: overrides.deliveryName || 'করিম আহমেদ',
  deliveryMobile: overrides.deliveryMobile || '01711112222',
  division: overrides.division || 'Dhaka',
  district: overrides.district || 'Dhaka',
  upazila: overrides.upazila || 'Dhanmondi',
  area: overrides.area || 'Dhanmondi',
  fullAddress: overrides.fullAddress || 'Dhanmondi, Dhaka',
  items: overrides.items || [
    {
      productId: 'prod-1',
      productName: 'কটন পাঞ্জাবি',
      quantity: 1,
      price: 1200,
      total: 1200,
    },
  ],
  subtotal: overrides.subtotal ?? 1200,
  deliveryCharge: overrides.deliveryCharge ?? 60,
  discount: overrides.discount ?? 0,
  totalAmount: overrides.totalAmount ?? 1260,
  paymentMethod: overrides.paymentMethod || 'Cash on Delivery',
  paymentStatus: overrides.paymentStatus || 'Pending Verification',
  orderStatus: overrides.orderStatus || 'Confirmed',
  timeline: [],
  createdAt: overrides.createdAt || '2026-11-24T10:00:00.000Z',
  updatedAt: overrides.updatedAt || '2026-11-24T10:00:00.000Z',
  ...overrides,
});

const DEFAULT_FILTERS: ReportFilters = {
  dateRange: { preset: '30d' },
  compareEnabled: false,
  category: 'all',
  courier: 'all',
  paymentMethod: 'all',
  orderStatus: 'all',
  excludeTestOrders: true,
  deadStockDays: 30,
};

test('F1 + F2 + F3: Cancelled/Returned excluded from Sales/COD/Category/Gateway/Region; Splits are separate & never double-counted; zero "General"', () => {
  const products: Product[] = [
    makeProduct({ id: 'p1', name: 'পাঞ্জাবি', category: 'Fashion & Clothing', price: 1500, costPrice: 900 }),
    makeProduct({ id: 'p2', name: 'ল্যাম্প', category: 'Home & Living', price: 1000, costPrice: 600 }),
    makeProduct({ id: 'p3', name: 'ট্যাগহীন পণ্য', category: '', price: 500, costPrice: 300 }),
  ];

  const orders: Order[] = [
    // Active Delivered Paid bKash (Dhaka)
    makeOrder({
      id: 'ORD-1',
      orderStatus: 'Delivered',
      paymentMethod: 'bKash',
      paymentStatus: 'Paid',
      courierName: 'SteadFast',
      division: 'Dhaka',
      district: 'Dhaka',
      items: [{ productId: 'p1', productName: 'পাঞ্জাবি', quantity: 1, price: 1500, total: 1500 }],
      subtotal: 1500,
      deliveryCharge: 60,
      totalAmount: 1560,
      createdAt: '2026-11-20T10:00:00.000Z',
    }),
    // Active Confirmed Pending COD (Outside Dhaka)
    makeOrder({
      id: 'ORD-2',
      customerMobile: '01822223333',
      orderStatus: 'Confirmed',
      paymentMethod: 'Cash on Delivery',
      paymentStatus: 'Pending Verification',
      courierName: 'Pathao',
      division: 'Chattogram',
      district: 'Chattogram',
      area: 'Agrabad',
      items: [{ productId: 'p2', productName: 'ল্যাম্প', quantity: 2, price: 1000, total: 2000 }],
      subtotal: 2000,
      deliveryCharge: 120,
      totalAmount: 2120,
      createdAt: '2026-11-21T10:00:00.000Z',
    }),
    // Uncategorized product active order (must become ক্যাটাগরি নেই, NEVER General)
    makeOrder({
      id: 'ORD-3',
      customerMobile: '01933334444',
      orderStatus: 'Pending',
      paymentMethod: 'Cash on Delivery',
      paymentStatus: 'Pending Verification',
      division: 'Dhaka',
      district: 'Dhaka',
      items: [{ productId: 'p3', productName: 'ট্যাগহীন পণ্য', quantity: 1, price: 500, total: 500 }],
      subtotal: 500,
      deliveryCharge: 60,
      totalAmount: 560,
      createdAt: '2026-11-22T10:00:00.000Z',
    }),
    // Returned order -> MUST NOT enter sales/category/gateway/COD
    makeOrder({
      id: 'ORD-RET',
      orderStatus: 'Returned',
      paymentMethod: 'Nagad',
      courierName: 'SteadFast',
      items: [{ productId: 'p1', productName: 'পাঞ্জাবি', quantity: 1, price: 1500, total: 1500 }],
      subtotal: 1500,
      deliveryCharge: 60,
      totalAmount: 1560,
      returnReason: 'সাইজ বড় হয়েছে',
      createdAt: '2026-11-23T10:00:00.000Z',
    }),
    // Cancelled order -> MUST NOT enter sales/category/gateway/COD
    makeOrder({
      id: 'ORD-CAN',
      orderStatus: 'Cancelled',
      paymentMethod: 'Rocket',
      items: [{ productId: 'p2', productName: 'ল্যাম্প', quantity: 3, price: 1000, total: 3000 }],
      subtotal: 3000,
      deliveryCharge: 120,
      totalAmount: 3120,
      adminNotes: 'গ্রাহক ফোন ধরেনি',
      createdAt: '2026-11-23T11:00:00.000Z',
    }),
  ];

  const dataset = buildReportAnalyticsDataset({
    orders,
    products,
    filters: DEFAULT_FILTERS,
    referenceNow: REF_NOW,
  });

  // Active Gross = 1560 + 2120 + 560 = 4240
  assert.equal(dataset.summaryStrip.ordersCount, 3);
  assert.equal(dataset.summaryStrip.grossSales, 4240);
  // Net Product Sales = 1500 + 2000 + 500 = 4000
  assert.equal(dataset.summaryStrip.netProductSales, 4000);

  // F2: Collection split & Regional split MUST NOT double-count and MUST equal Gross Sales
  assert.equal(
    dataset.salesReport.collectionSplit.paidAmount + dataset.salesReport.collectionSplit.pendingCodAmount,
    dataset.summaryStrip.grossSales
  );
  assert.equal(
    dataset.salesReport.regionalSplit.insideDhaka.revenue +
      dataset.salesReport.regionalSplit.outsideDhaka.revenue,
    dataset.summaryStrip.grossSales
  );
  assert.equal(dataset.salesReport.collectionSplit.paidAmount, 1560);
  assert.equal(dataset.salesReport.collectionSplit.pendingCodAmount, 2120 + 560);

  // F3: Zero "General", uses ক্যাটাগরি নেই for uncategorized, shares sum cleanly to 100%
  const catNames = dataset.salesReport.categoryBreakdown.map((c) => c.name);
  assert.equal(catNames.includes('General'), false, 'Must never fall back to "General"');
  assert.ok(catNames.includes(UNCATEGORIZED_LABEL_BN));
  const shareSum = dataset.salesReport.categoryBreakdown.reduce((s, c) => s + c.sharePct, 0);
  assert.equal(shareSum, 100, 'Category shares must sum cleanly to 100%');

  // F1 & F7: Nagad/Rocket were only on Returned/Cancelled orders -> must be INACTIVE (0 count) in sales gateways
  const nagad = dataset.salesReport.paymentGateways.find((g) => g.key === 'nagad');
  const rocket = dataset.salesReport.paymentGateways.find((g) => g.key === 'rocket');
  assert.equal(nagad?.isActive, false);
  assert.equal(rocket?.isActive, false);

  // Section 7 keeps Returned and Cancelled strictly separated
  assert.equal(dataset.returnsAndDamageReport.returnedOrders.length, 1);
  assert.equal(dataset.returnsAndDamageReport.cancelledOrders.length, 1);
  assert.equal(dataset.returnsAndDamageReport.totalReturnedAmount, 1560);
  assert.equal(dataset.returnsAndDamageReport.totalCancelledAmount, 3120);
});

test('Section 3 P&L Arithmetic + Section 8 Expenses Parity + Comparison Deltas + Test Flag', () => {
  const products: Product[] = [
    makeProduct({ id: 'p1', name: 'শার্ট', category: 'Fashion', price: 1000, costPrice: 600 }),
  ];
  const currentOrder = makeOrder({
    id: 'ORD-CUR',
    orderStatus: 'Delivered',
    paymentStatus: 'Paid',
    items: [{ productId: 'p1', productName: 'শার্ট', quantity: 2, price: 1000, total: 2000 }],
    subtotal: 2000,
    deliveryCharge: 60,
    discount: 100,
    totalAmount: 1960,
    createdAt: '2026-11-25T10:00:00.000Z',
  });
  const previousPeriodOrder = makeOrder({
    id: 'ORD-PREV',
    orderStatus: 'Delivered',
    paymentStatus: 'Paid',
    items: [{ productId: 'p1', productName: 'শার্ট', quantity: 1, price: 1000, total: 1000 }],
    subtotal: 1000,
    deliveryCharge: 60,
    totalAmount: 1060,
    createdAt: '2026-10-15T10:00:00.000Z',
  });
  const testOrder = makeOrder({
    id: 'ORD-TEST',
    isTestOrder: true,
    customerName: 'Test Buyer',
    orderStatus: 'Confirmed',
    items: [{ productId: 'p1', productName: 'শার্ট', quantity: 1, price: 1000, total: 1000 }],
    totalAmount: 1060,
    createdAt: '2026-11-25T11:00:00.000Z',
  });

  const expenses: ExpenseRecord[] = [
    {
      id: 'exp-1',
      title: 'কুরিয়ার বিল',
      category: 'delivery',
      amount: 120,
      date: '2026-11-25',
      createdAt: '2026-11-25T10:00:00.000Z',
    },
    {
      id: 'exp-2',
      title: 'ফেসবুক অ্যাডস',
      category: 'ads',
      amount: 300,
      date: '2026-11-25',
      createdAt: '2026-11-25T10:00:00.000Z',
    },
  ];

  const otherProfits: OtherProfitRecord[] = [
    {
      id: 'op-1',
      title: 'ক্যাশব্যাক',
      sourceOrigin: 'বিকাশ',
      amount: 80,
      date: '2026-11-25',
      createdAt: '2026-11-25T10:00:00.000Z',
    },
  ];

  const settings = { siteName: 'KenaX Test Store', phone: '01700000000' } as SiteSettings;

  // 1) Exclude Test Orders ON + Compare ON
  const cleanDs = buildReportAnalyticsDataset({
    orders: [currentOrder, previousPeriodOrder, testOrder],
    products,
    expenses,
    otherProfits,
    settings,
    filters: { ...DEFAULT_FILTERS, compareEnabled: true, excludeTestOrders: true },
    referenceNow: REF_NOW,
  });

  assert.equal(cleanDs.hasTestOrdersIncluded, false);
  assert.equal(cleanDs.statementMeta.hasTestOrdersIncluded, false);
  assert.equal(cleanDs.pnlReport.netSalesAmount, 1960);
  assert.equal(cleanDs.pnlReport.cogsAmount, 1200);
  assert.equal(cleanDs.pnlReport.grossProfitAmount, 760);
  // Net profit = 760 + 80 - (120 + 300) = 420
  assert.equal(cleanDs.pnlReport.netProfitAmount, 420);
  assert.equal(cleanDs.summaryStrip.netProfit, cleanDs.pnlReport.netProfitAmount);
  // Section 8 matches P&L expenses 1:1
  assert.equal(
    cleanDs.expensesSummary.totalAmount,
    cleanDs.pnlReport.deliveryExpensesAmount + cleanDs.pnlReport.otherExpensesAmount
  );
  // Comparison deltas calculated against Oct 15 order (1060 -> 1960 => +85%)
  assert.ok(cleanDs.summaryStrip.deltas);
  assert.equal(cleanDs.summaryStrip.deltas?.grossSales.direction, 'up');

  // 2) Include Test Orders -> statementMeta.hasTestOrdersIncluded MUST be true
  const testIncludedDs = buildReportAnalyticsDataset({
    orders: [currentOrder, testOrder],
    products,
    expenses,
    settings,
    filters: { ...DEFAULT_FILTERS, excludeTestOrders: false },
    referenceNow: REF_NOW,
  });
  assert.equal(testIncludedDs.hasTestOrdersIncluded, true);
  assert.equal(testIncludedDs.includedTestOrdersCount, 1);
  assert.equal(testIncludedDs.statementMeta.hasTestOrdersIncluded, true);
});

test('Section 5 Customer Phone Deduplication + Section 6 Dead Stock 30/60/90d + Section 7 Damage Logs + Section 9 Staff Summary', () => {
  const products: Product[] = [
    makeProduct({
      id: 'p-dead',
      name: 'পুরনো জ্যাকেট',
      category: 'Winter',
      price: 2000,
      costPrice: 1200,
      stock: 5,
      physicalStock: 5,
      updatedAt: '2026-08-01T10:00:00.000Z',
      createdAt: '2026-08-01T10:00:00.000Z',
    }),
  ];

  const orders: Order[] = [
    // Same customer with +880 format vs 017 format -> MUST deduplicate into 1 repeat customer!
    makeOrder({
      id: 'ORD-C1',
      customerName: 'সাদিয়া ইসলাম',
      customerMobile: '+8801755556666',
      orderStatus: 'Delivered',
      totalAmount: 1000,
      createdAt: '2026-11-10T10:00:00.000Z',
      handledByStaffId: 'st-1',
      handledByStaffName: 'রাফি',
      handledByStaffRole: 'moderator',
    }),
    makeOrder({
      id: 'ORD-C2',
      customerName: 'সাদিয়া',
      customerMobile: '01755556666',
      orderStatus: 'Confirmed',
      totalAmount: 1500,
      createdAt: '2026-11-24T10:00:00.000Z',
      handledByStaffId: 'st-1',
      handledByStaffName: 'রাফি',
      handledByStaffRole: 'moderator',
    }),
  ];

  const stockLogs: StockLog[] = [
    {
      id: 'log-dmg',
      productId: 'p-dead',
      productName: 'পুরনো জ্যাকেট',
      previousStock: 6,
      newStock: 5,
      quantityChanged: -1,
      movementType: 'damage',
      damagedQty: 1,
      reason: 'বৃষ্টির পানিতে নষ্ট',
      timestamp: '2026-11-20T10:00:00.000Z',
    },
  ];

  const staffList: StaffUser[] = [
    {
      id: 'st-1',
      name: 'রাফি',
      email: 'rafi@kenax.com',
      role: 'moderator',
    },
  ];

  const ds = buildReportAnalyticsDataset({
    orders,
    products,
    stockLogs,
    staffList,
    filters: { ...DEFAULT_FILTERS, deadStockDays: 60 },
    referenceNow: REF_NOW,
  });

  // Customer deduplication
  assert.equal(ds.customerReport.uniqueCustomersInPeriod, 1);
  assert.equal(ds.customerReport.repeatCustomersCount, 1);
  assert.equal(ds.customerReport.repeatRatePct, 100);
  assert.equal(ds.customerReport.topCustomers[0].ordersCount, 2);
  assert.equal(ds.customerReport.topCustomers[0].totalSpend, 2500);

  // Dead stock trapped capital = 5 * 1200 = 6000
  assert.equal(ds.stockReport.deadStockItems.length, 1);
  assert.equal(ds.stockReport.totalDeadStockCapital, 6000);

  // Damage log
  assert.equal(ds.returnsAndDamageReport.damageLogs.length, 1);
  assert.equal(ds.returnsAndDamageReport.totalDamageQty, 1);
  assert.equal(ds.returnsAndDamageReport.totalDamageValue, 1200);

  // Staff summary
  assert.equal(ds.staffSummary.rows.length, 1);
  assert.equal(ds.staffSummary.rows[0].handledOrdersCount, 2);
  assert.equal(ds.staffSummary.rows[0].deliveredOrdersCount, 1);
  assert.equal(ds.staffSummary.rows[0].totalSales, 2500);
});

test('Source Invariants: 100% Bangla UI, zero "বাতিল/ফেরত", zero "VERIFIED" badge on test statements, AdminPortal live props wired', () => {
  const reportsSrc = read('src/components/admin/AdminReports.tsx');
  const chartsSrc = read('src/components/admin/AdminReportCharts.tsx');
  const engineSrc = read('src/utils/reportAnalyticsEngine.ts');
  const pngSrc = read('src/utils/reportStatementPng.ts');
  const portalSrc = read('src/components/AdminPortal.tsx');

  const stripComments = (code: string) =>
    code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

  for (const [name, rawSrc] of [
    ['AdminReports.tsx', reportsSrc],
    ['AdminReportCharts.tsx', chartsSrc],
    ['reportAnalyticsEngine.ts', engineSrc],
    ['reportStatementPng.ts', pngSrc],
  ] as const) {
    const src = stripComments(rawSrc);
    assert.equal(src.includes('বাতিল/ফেরত'), false, `${name} must never merge বাতিল/ফেরত`);
    assert.equal(src.includes("'General'") || src.includes('"General"'), false, `${name} must never use General category`);
    assert.equal(src.includes('VERIFIED'), false, `${name} must never stamp VERIFIED`);
  }

  // All 9 section IDs exist in AdminReports.tsx
  for (const id of [
    'rpt-summary',
    'rpt-sales',
    'rpt-pnl',
    'rpt-courier',
    'rpt-customers',
    'rpt-stock',
    'rpt-returns',
    'rpt-expenses',
    'rpt-staff',
  ]) {
    assert.ok(reportsSrc.includes(`id="${id}"`), `Missing section #${id}`);
  }

  // AdminPortal live listeners & props wired
  assert.ok(portalSrc.includes("currentTab === 'reports'") && portalSrc.includes('otherProfits={otherProfits}'));
  assert.ok(portalSrc.includes('stockLogs={stockLogs}') && portalSrc.includes('customers={customers}'));
});

console.log(`PASS: ${passed} tests passed in tests/reports-hub-rebuild.test.ts`);
