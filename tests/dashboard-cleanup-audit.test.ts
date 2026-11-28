import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { AdminNotification, CustomerRecord, Order, Product } from '../src/types/index.ts';
import {
  buildDashboardTrendSeries,
  buildSyncedAdminNotifications,
  computeDashboardPermissions,
  computeTodayDashboardSummary,
  computeUnifiedAverageOrderValue,
  computeUniqueDashboardCustomersCount,
  formatCompactDashboardTaka,
  formatDashboardNumber,
  formatDashboardOrderStatusLabel,
  formatDashboardTaka,
  formatTimeHHMMSSBangla,
  isRealTestOrder,
  isWithinDashboardDateRange,
} from '../src/utils/dashboardOverviewHelpers.ts';
import { computeStoreSalesSummary } from '../src/utils/salesAnalytics.ts';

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

const makeOrder = (overrides: Partial<Order> = {}): Order => ({
  id: overrides.id || 'ORD-1001',
  customerId: overrides.customerId || 'cust-1',
  customerName: overrides.customerName || 'Rahim Uddin',
  customerEmail: overrides.customerEmail || 'rahim@example.com',
  customerMobile: overrides.customerMobile || '01711112222',
  deliveryName: overrides.deliveryName || 'Rahim Uddin',
  deliveryMobile: overrides.deliveryMobile || '01711112222',
  division: 'Dhaka',
  district: 'Dhaka',
  upazila: 'Dhanmondi',
  area: 'Dhanmondi',
  fullAddress: 'House 12, Road 5, Dhanmondi, Dhaka',
  items: overrides.items || [
    {
      productId: 'prod-1',
      productName: 'Smart Watch',
      quantity: 2,
      price: 1200,
      total: 2400,
    },
  ],
  subtotal: overrides.subtotal ?? 2400,
  deliveryCharge: overrides.deliveryCharge ?? 60,
  discount: overrides.discount ?? 0,
  totalAmount: overrides.totalAmount ?? 2460,
  paymentMethod: overrides.paymentMethod || 'Cash on Delivery',
  paymentStatus: overrides.paymentStatus || 'Pending Verification',
  orderStatus: overrides.orderStatus || 'Pending',
  timeline: [],
  createdAt: overrides.createdAt || new Date().toISOString(),
  updatedAt: overrides.updatedAt || new Date().toISOString(),
  ...overrides,
});

const makeProduct = (overrides: Partial<Product> = {}): Product => ({
  id: overrides.id || 'prod-1',
  name: overrides.name || 'Smart Watch',
  category: overrides.category || 'Electronics',
  price: overrides.price ?? 1200,
  stock: overrides.stock ?? 20,
  images: [],
  description: '',
  ...overrides,
});

test('A1/A3/A5/A6: AdminOverview source invariants match audit removals and single global date filter', () => {
  const overviewSrc = read('src/components/admin/AdminOverview.tsx');
  assert.ok(overviewSrc.includes('data-testid="smart-conditional-alert-strip"'));
  assert.equal(overviewSrc.includes('paymentMethodDonutData'), false, 'Payment Method Split donut must be removed');
  assert.equal(overviewSrc.includes('পেমেন্ট মাধ্যম বিভাজন'), false, 'Payment Method Split title must be removed');
  assert.ok(overviewSrc.includes('পেমেন্ট অনুপাত'), '1-line Payment Mix Ratio bar must be preserved');
  assert.equal(overviewSrc.includes('finTimeframe'), false, 'finTimeframe duplicate filter must be removed');
  assert.equal(overviewSrc.includes('analyticsPeriod'), false, 'analyticsPeriod duplicate filter must be removed');
  assert.ok(overviewSrc.includes('useState<DashboardDateRange>'), 'Single unified DashboardDateRange state must exist');

  // "সব খরচ (" should appear at most once in Bangla template strings
  const allCostsMatches = overviewSrc.match(/সব খরচ \(/g) || [];
  assert.equal(allCostsMatches.length, 1, 'সব খরচ (n) must appear ONLY ONCE in Financial header');
});

test('A4: Dead role-tester props and dead Plugins permissions group are removed', () => {
  const sidebarSrc = read('src/components/admin/AdminSidebar.tsx');
  const headerSrc = read('src/components/admin/AdminHeader.tsx');
  const portalSrc = read('src/components/AdminPortal.tsx');
  const museSrc = read('src/components/admin/AdminMusePermissions.tsx');

  for (const [label, src] of [
    ['AdminSidebar', sidebarSrc],
    ['AdminHeader', headerSrc],
    ['AdminPortal', portalSrc],
  ] as const) {
    assert.equal(src.includes('onRoleChange'), false, `${label} must not contain dead onRoleChange`);
    assert.equal(src.includes('isSuperAdminAccount'), false, `${label} must not contain dead isSuperAdminAccount`);
    assert.equal(src.includes('QUICK ROLE TESTER'), false, `${label} must not contain QUICK ROLE TESTER`);
  }
  assert.equal(museSrc.includes("id: 'plugins'"), false, 'Dead প্লাগইনস group must be removed from AdminMusePermissions');
});

test('B1: Unified Average Order Value formula matches across KPI card and Trend footer', () => {
  assert.equal(computeUnifiedAverageOrderValue(10000, 4), 2500);
  assert.equal(computeUnifiedAverageOrderValue(0, 0), 0);
  assert.equal(computeUnifiedAverageOrderValue(2460, 1), 2460);

  const overviewSrc = read('src/components/admin/AdminOverview.tsx');
  const overviewCollapsed = overviewSrc.replace(/\s+/g, ' ');
  assert.ok(overviewCollapsed.includes('computeUnifiedAverageOrderValue( finSalesSummary.grossSales, finFilteredOrders.length )') || overviewCollapsed.includes('computeUnifiedAverageOrderValue(finSalesSummary.grossSales, finFilteredOrders.length)'));
  const aovLabelCount = (overviewSrc.match(/গড় অর্ডার মূল্য/g) || []).length;
  assert.ok(aovLabelCount >= 2, 'Both KPI card and Analytics footer must use unified গড় অর্ডার মূল্য label');
});

test('B2: Notification bell badge count equals unread items in panel 1:1', () => {
  const dbNotifs: AdminNotification[] = [
    {
      id: 'db-1',
      type: 'system',
      title: 'সিস্টেম নোটিশ',
      message: 'সফলভাবে সংরক্ষিত হয়েছে',
      isRead: false,
      createdAt: new Date().toISOString(),
    },
    {
      id: '',
      type: 'system',
      title: '',
      message: '',
      isRead: false,
      createdAt: new Date().toISOString(),
    },
  ];
  const orders = [
    makeOrder({ id: 'ORD-1', orderStatus: 'Pending' }),
    makeOrder({ id: 'ORD-2', orderStatus: 'Delivered' }),
  ];
  const products = [
    makeProduct({ id: 'p-low', name: 'Low Item', stock: 2 }),
    makeProduct({ id: 'p-ok', name: 'OK Item', stock: 50 }),
  ];

  const synced = buildSyncedAdminNotifications({
    dbNotifications: dbNotifs,
    orders,
    products,
    lowStockThreshold: 5,
    localReadIds: new Set(['db-1']),
  });

  // 1 pending + 1 low stock + 1 db-1 (empty ghost filtered out) = 3 total items; db-1 is read -> 2 unread
  assert.equal(synced.length, 3);
  assert.equal(synced.filter((n) => !n.isRead).length, 2);
});

test('B3: Unique customers count deduplicates registered accounts + ordering phones cleanly', () => {
  const customers: CustomerRecord[] = [
    {
      id: 'c-1',
      name: 'Rahim',
      mobile: '01711112222',
      email: 'rahim@example.com',
      status: 'Active',
      totalOrders: 2,
      totalSpent: 3000,
    },
    {
      id: 'c-2',
      name: 'Karim',
      mobile: '+8801811112222',
      email: 'karim@example.com',
      status: 'Active',
      totalOrders: 1,
      totalSpent: 1500,
    },
  ];
  const orders: Order[] = [
    makeOrder({ id: 'O-1', customerMobile: '01711-112222', customerId: 'c-1' }), // matches c-1
    makeOrder({
      id: 'O-2',
      customerMobile: '01911112222',
      customerEmail: 'guest-unique@example.com',
      customerId: 'cust-guest',
    }), // distinct guest buyer -> +1 unique
  ];

  const res = computeUniqueDashboardCustomersCount({
    customers,
    orders,
    excludeTestOrders: true,
    totalCustomersServerCount: null,
  });

  assert.equal(res.registeredCount, 2);
  assert.equal(res.orderingUniqueCount, 2);
  assert.equal(res.totalUniqueCustomers, 3);
});

test('B4: Order status labels keep Cancelled (বাতিল) & Returned (ফেরত) separate', () => {
  assert.equal(formatDashboardOrderStatusLabel('Cancelled', true), 'বাতিল');
  assert.equal(formatDashboardOrderStatusLabel('Returned', true), 'ফেরত');
  assert.equal(formatDashboardOrderStatusLabel('Pending', true), 'অপেক্ষমাণ');
  assert.equal(formatDashboardOrderStatusLabel('Confirmed', true), 'নিশ্চিত');
  assert.equal(formatDashboardOrderStatusLabel('Delivered', true), 'ডেলিভার্ড');

  const overviewSrc = read('src/components/admin/AdminOverview.tsx');
  assert.equal(overviewSrc.includes('বাতিল / ফেরত'), false, 'Merged বাতিল / ফেরত label must not exist');
  assert.ok(overviewSrc.includes('ফেরত (Returned) ও বাতিল অর্ডার বিক্রয়ের মোট থেকে বাদ যায়'));
});

test('B7: Bangla digits formatting & Header localization', () => {
  assert.equal(formatDashboardNumber(12345, true), '১২,৩৪৫');
  assert.equal(formatDashboardTaka(2500, true), '৳২,৫০০');
  assert.equal(formatDashboardTaka(-500, true), '−৳৫০০');
  assert.equal(formatCompactDashboardTaka(150000, true), '৳১.৫L');
  assert.equal(formatTimeHHMMSSBangla(new Date('2026-11-26T09:05:07'), true), '০৯:০৫:০৭');

  const headerSrc = read('src/components/admin/AdminHeader.tsx');
  assert.ok(headerSrc.includes('পণ্য যোগ করুন'));
  assert.ok(headerSrc.includes('স্টোর দেখুন'));
  assert.ok(headerSrc.includes('বিজ্ঞপ্তি'));
  assert.ok(headerSrc.includes('পাসওয়ার্ড পরিবর্তন'));
  assert.ok(headerSrc.includes('লগ আউট'));
});

test('C & D1/D2/D4/D5/D7: Top toolbar, Today strip, D4 progress bars, D5 tooltip, and D7 loading skeleton', () => {
  const overviewSrc = read('src/components/admin/AdminOverview.tsx');
  const chartsSrc = read('src/components/admin/AdminOverviewCharts.tsx');

  assert.ok(overviewSrc.includes('data-testid="dashboard-top-toolbar"'));
  assert.ok(overviewSrc.includes('+ অর্ডার তৈরি'));
  assert.ok(overviewSrc.includes('হাতে নগদ:'));
  assert.ok(overviewSrc.includes('কম স্টক'));
  assert.ok(overviewSrc.includes('টেস্ট বাদে দেখুন'));
  assert.ok(overviewSrc.includes('data-testid="today-summary-strip"'));
  assert.ok(overviewSrc.includes('আজ ভেরিফাই বাকি'));
  assert.ok(overviewSrc.includes('data-testid="dashboard-loading-skeleton"'));
  assert.ok(overviewSrc.includes('maxTopProductRevenue'), 'D4 proportional progress bar must use maxTopProductRevenue');
  assert.ok(chartsSrc.includes('data-testid="trend-interactive-tooltip"'), 'D5 trend chart must include interactive hover/tap tooltip');
});

test('D1 & Date Range: Today summary stays independent while global custom date range filters strictly', () => {
  const refNow = new Date('2026-11-26T12:00:00');
  const todayOrder = makeOrder({
    id: 'TODAY-1',
    createdAt: '2026-11-26T10:00:00',
    totalAmount: 1500,
    orderStatus: 'Pending',
  });
  const oldOrder = makeOrder({
    id: 'OLD-1',
    createdAt: '2026-11-20T10:00:00',
    totalAmount: 3000,
    orderStatus: 'Delivered',
  });

  const todayStats = computeTodayDashboardSummary([todayOrder, oldOrder], false, refNow);
  assert.equal(todayStats.todayOrdersCount, 1);
  assert.equal(todayStats.todaySalesTotal, 1500);
  assert.equal(todayStats.todayPendingVerifyCount, 1);
  assert.equal(todayStats.todayDeliveredCount, 0);

  assert.equal(
    isWithinDashboardDateRange('2026-11-20T10:00:00', { preset: '7d' }, refNow),
    true
  );
  assert.equal(
    isWithinDashboardDateRange(
      '2026-11-20T10:00:00',
      { preset: 'custom', startDate: '2026-11-22', endDate: '2026-11-26' },
      refNow
    ),
    false
  );

  const trend = buildDashboardTrendSeries([todayOrder, oldOrder], { preset: '7d' }, true, refNow);
  assert.equal(trend.length, 7);
});

test('D3: Strict real-flag test detection never false-positives on real customer names/notes', () => {
  const realCustomerNamedTest = makeOrder({
    id: 'ORD-REAL-1',
    customerName: 'Test Verification Hossain',
    customerMobile: '01700000000',
    notes: 'Verify before shipping',
    totalAmount: 2000,
  });
  const flaggedTestOrder = makeOrder({
    id: 'ORD-TEST-2',
    customerName: 'Karim',
    isTestOrder: true,
    totalAmount: 500,
  });

  assert.equal(isRealTestOrder(realCustomerNamedTest), false);
  assert.equal(isRealTestOrder(flaggedTestOrder), true);

  const withTests = computeStoreSalesSummary([realCustomerNamedTest, flaggedTestOrder], [], {
    includeTestOrders: true,
  });
  const withoutTests = computeStoreSalesSummary([realCustomerNamedTest, flaggedTestOrder], [], {
    includeTestOrders: false,
  });

  assert.equal(withTests.grossSales, 2500);
  assert.equal(withoutTests.grossSales, 2000);
});

test('D6: Role permission evaluation hides financial sections for non-financial roles', () => {
  const superAdminPerms = computeDashboardPermissions('super_admin', ['*']);
  assert.equal(superAdminPerms.canViewFinancials, true);
  assert.equal(superAdminPerms.canCreateOrders, true);

  const moderatorPerms = computeDashboardPermissions('moderator', ['orders.view', 'orders.create']);
  assert.equal(moderatorPerms.canViewFinancials, false);
  assert.equal(moderatorPerms.canViewOrders, true);
  assert.equal(moderatorPerms.canCreateOrders, true);
});

console.log(`ALL ${passed} DASHBOARD CLEANUP & AUDIT TESTS PASSED`);
