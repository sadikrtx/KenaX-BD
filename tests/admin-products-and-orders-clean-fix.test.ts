import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  buildBadgeFilterOptionsWithCounts,
  detectTestProductFlag,
  doesProductMatchBadgeFilter,
  formatDhakaDateTimeParts,
  matchesProductSearchQuery,
  safeLocaleCompare,
} from '../src/utils/adminProductsHelpers.ts';
import {
  groupMissingGapEntriesIntoRanges,
  type MissingOrderGapEntry,
} from '../src/utils/orderIntegrityAudit.ts';
import {
  buildContinuousOrderTrendSeries,
  computeConfirmedOrdersKpis,
} from '../src/utils/ordersAnalyticsHelpers.ts';
import type { Order, Product } from '../src/types/index.ts';

const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

test('Prompt 33: product search never crashes when name/sku/category fields are missing', () => {
  const brokenProduct = {
    id: 'prod-1',
    name: undefined,
    banglaName: null,
    sku: undefined,
    brand: undefined,
    category: null,
    price: 500,
    originalPrice: 600,
  } as unknown as Partial<Product>;

  assert.equal(matchesProductSearchQuery(brokenProduct, ''), true);
  assert.equal(matchesProductSearchQuery(brokenProduct, 'prod-1'), true);
  assert.equal(matchesProductSearchQuery(brokenProduct, 'watch'), false);
  assert.equal(matchesProductSearchQuery(null, 'abc'), false);
  assert.equal(safeLocaleCompare(undefined, 'Alpha') < 0, true);
  assert.equal(safeLocaleCompare('Beta', null) > 0, true);
});

test('Prompt 33: badge filter options include accurate matching counts and hide zero-count badges', () => {
  const sampleProducts: Array<Partial<Product>> = [
    { id: '1', name: 'A', isTrending: true, price: 800, originalPrice: 1000 },
    { id: '2', name: 'B', saleBadge: 'Trending', price: 500, originalPrice: 500 },
    { id: '3', name: 'C', isBestSeller: true, price: 300, originalPrice: 400 },
    { id: '4', name: 'D', price: 200, originalPrice: 200 },
  ];

  const optsEn = buildBadgeFilterOptionsWithCounts(sampleProducts, false);
  const trending = optsEn.find((o) => o.value === 'trending');
  const bestseller = optsEn.find((o) => o.value === 'bestseller');
  const discounted = optsEn.find((o) => o.value === 'discounted');
  const hot = optsEn.find((o) => o.value === 'hot');

  assert.equal(trending?.count, 2);
  assert.equal(bestseller?.count, 1);
  assert.equal(discounted?.count, 2);
  assert.equal(hot, undefined);
  assert.equal(doesProductMatchBadgeFilter(sampleProducts[0], 'trending'), true);
  assert.equal(doesProductMatchBadgeFilter(sampleProducts[3], 'trending'), false);
});

test('Prompt 33: formatDhakaDateTimeParts returns both date and time, and test product detector flags test/demo/sample rows', () => {
  const en = formatDhakaDateTimeParts('2026-12-27T06:30:00.000Z', false);
  assert.equal(en.hasValue, true);
  assert.match(en.date, /Dec/);
  assert.match(en.time, /12:30/i);
  assert.ok(en.full.includes(en.date) && en.full.includes(en.time));

  const missing = formatDhakaDateTimeParts(undefined, true);
  assert.equal(missing.hasValue, false);
  assert.equal(missing.date, '—');

  assert.equal(detectTestProductFlag({ name: 'Test Watch' }).isTest, true);
  assert.equal(detectTestProductFlag({ sku: 'DEMO-101' }).isTest, true);
  assert.equal(detectTestProductFlag({ banglaName: 'টেস্ট পণ্য ১' }).isTest, true);
  assert.equal(detectTestProductFlag({ name: 'Cotton Panjabi', sku: 'KB-1002' }).isTest, false);
});

test('Prompt 33: AdminProducts source satisfies single stock tab row, collapsed discount chart, labelled filter bar, sticky header, labelled actions, and created/updated date+time', () => {
  const src = read('src/components/admin/AdminProducts.tsx');

  // Collapsed by default discount chart
  assert.match(src, /const \[expanded, setExpanded\] = useState\(false\);/);
  // Single stock tab row (no duplicate stock status dropdown inside toolbar)
  assert.ok(src.includes('data-testid="products-stock-tabs-row"'));
  assert.ok(!src.includes("aria-label={isBn ? 'স্টক অবস্থা ফিল্টার' : 'Stock status filter'}"));
  // Labelled filter inputs in toolbar
  assert.ok(src.includes('htmlFor="admin-products-search"'));
  assert.ok(src.includes('htmlFor="admin-products-category"'));
  assert.ok(src.includes('htmlFor="admin-products-brand"'));
  assert.ok(src.includes('htmlFor="admin-products-supplier"'));
  assert.ok(src.includes('htmlFor="admin-products-badge"'));
  assert.ok(src.includes('htmlFor="admin-products-sort"'));
  // Sticky table header
  assert.match(src, /<thead className="sticky top-0 z-20/);
  // Labelled actions & separate red delete button
  assert.ok(src.includes("{isBn ? 'এডিট' : 'Edit'}"));
  assert.ok(src.includes("{isBn ? 'ডুপ্লিকেট' : 'Duplicate'}"));
  assert.ok(src.includes("{isBn ? 'কপি' : 'Copy'}"));
  assert.ok(src.includes("{isBn ? 'ডিলিট' : 'Delete'}"));
  // Created & Updated date+time
  assert.ok(src.includes("{isBn ? 'তৈরি:' : 'Created:'}"));
  assert.ok(src.includes("{isBn ? 'আপডেট:' : 'Updated:'}"));
  // Null-safe search helper wired
  assert.ok(src.includes('matchesProductSearchQuery(p, searchQuery)'));
  // Row flags for test/placeholder/low
  assert.ok(src.includes('data-testid="admin-product-test-flag"'));
  assert.ok(src.includes('data-testid="admin-product-placeholder-flag"'));
  assert.ok(src.includes('data-testid="admin-product-low-flag"'));
});

test('Prompt 34: ID Gap groups consecutive missing IDs into ranges and supports referenced-only filter', () => {
  const entries: MissingOrderGapEntry[] = [
    { orderId: 'KB-404010', sequenceNumber: 404010, references: [], summaryBn: '', summaryEn: '', hasReferences: false },
    { orderId: 'KB-404011', sequenceNumber: 404011, references: [{ source: 'stock_history', sourceLabelBn: 'a', sourceLabelEn: 'a', detailBn: 'a', detailEn: 'a' }], summaryBn: 'a', summaryEn: 'a', hasReferences: true },
    { orderId: 'KB-404012', sequenceNumber: 404012, references: [], summaryBn: '', summaryEn: '', hasReferences: false },
    { orderId: 'KB-404020', sequenceNumber: 404020, references: [], summaryBn: '', summaryEn: '', hasReferences: false },
    { orderId: 'KB-404025', sequenceNumber: 404025, references: [{ source: 'activity_log', sourceLabelBn: 'b', sourceLabelEn: 'b', detailBn: 'b', detailEn: 'b' }], summaryBn: 'b', summaryEn: 'b', hasReferences: true },
  ];

  const allRanges = groupMissingGapEntriesIntoRanges(entries, { referencedOnly: false });
  assert.equal(allRanges.length, 3);
  assert.equal(allRanges[0].startOrderId, 'KB-404010');
  assert.equal(allRanges[0].endOrderId, 'KB-404012');
  assert.equal(allRanges[0].count, 3);
  assert.equal(allRanges[0].hasReferences, true);
  assert.equal(allRanges[0].referencedCount, 1);
  assert.equal(allRanges[1].count, 1);
  assert.equal(allRanges[2].startOrderId, 'KB-404025');

  const refOnly = groupMissingGapEntriesIntoRanges(entries, { referencedOnly: true });
  assert.equal(refOnly.length, 2);
  assert.equal(refOnly[0].startOrderId, 'KB-404011');
  assert.equal(refOnly[1].startOrderId, 'KB-404025');
});

test('Prompt 34: continuous order trend series zero-fills missing days for 7/30/90d and confirmed KPIs compute only confirmed orders', () => {
  const anchor = new Date('2026-12-27T10:00:00.000Z');
  const orders = [
    { id: '1', createdAt: '2026-12-27T04:00:00.000Z', totalAmount: 1500, orderStatus: 'Confirmed', paymentMethod: 'COD', customerMobile: '01700000001' },
    { id: '2', createdAt: '2026-12-25T04:00:00.000Z', totalAmount: 2500, orderStatus: 'Confirmed', paymentMethod: 'bKash', paymentStatus: 'Paid', customerMobile: '01700000002' },
    { id: '3', createdAt: '2026-12-25T05:00:00.000Z', totalAmount: 900, orderStatus: 'Cancelled', paymentMethod: 'COD', customerMobile: '01700000003' },
  ] as Order[];

  const s7 = buildContinuousOrderTrendSeries(orders, 7, false, anchor);
  assert.equal(s7.points.length, 7);
  assert.equal(s7.totalOrders, 3);
  assert.equal(s7.totalRevenue, 4000); // excludes cancelled 900

  const s30 = buildContinuousOrderTrendSeries(orders, 30, false, anchor);
  assert.equal(s30.points.length, 30);

  const s90 = buildContinuousOrderTrendSeries(orders, 90, false, anchor);
  assert.equal(s90.points.length, 90);

  const kpi = computeConfirmedOrdersKpis(orders);
  assert.equal(kpi.count, 2);
  assert.equal(kpi.totalValue, 4000);
  assert.equal(kpi.avgOrderValue, 2000);
  assert.equal(kpi.codCount, 1);
  assert.equal(kpi.prepaidCount, 1);
  assert.equal(kpi.uniqueCustomers, 2);
});

test('Prompt 34: AdminOrders replaces donuts with KPI bars, adds confirmed KPIs, 7/30/90d selector, gap filter, and Incomplete Orders uses narrow 2-line time column', () => {
  const ordersSrc = read('src/components/admin/AdminOrders.tsx');
  assert.ok(!ordersSrc.includes('SaasDonutChart'));
  assert.ok(ordersSrc.includes('SaasKpiBarsCard'));
  assert.ok(ordersSrc.includes('data-testid="confirmed-orders-kpi-strip"'));
  assert.ok(ordersSrc.includes('data-testid="orders-trend-range-selector"'));
  assert.ok(ordersSrc.includes('data-testid="gap-report-filter-group"'));
  assert.ok(ordersSrc.includes('groupMissingGapEntriesIntoRanges'));

  const incompleteSrc = read('src/components/admin/AdminIncompleteOrders.tsx');
  assert.ok(incompleteSrc.includes('data-testid="incomplete-order-time-cell"'));
  assert.ok(incompleteSrc.includes('w-[104px]'));
  assert.ok(incompleteSrc.includes('formatDhakaDateTimeParts'));
});
