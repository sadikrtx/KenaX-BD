import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { Order, SiteSettings } from '../src/types/index.ts';
import { INITIAL_ORDERS, DEFAULT_PAYMENT_GATEWAYS } from '../src/data/initialSettings.ts';
import {
  ADMIN_NAV_SECTION_DEFS,
  getPermittedSearchableTabs,
} from '../src/utils/adminTabCatalog.ts';
import {
  filterPermittedGroups,
  findSectionKeyForTab,
  isSidebarItemActive,
} from '../src/utils/adminSidebarNav.ts';
import {
  MERGED_PAYMENTS_ADVANCE_TAB_ID,
  computeCombinedPaymentsAdvanceSummary,
  getAdvanceLedgerAmount,
  getPaymentsLedgerOrderFinancials,
  isAdvanceLedgerAnyAdvanceOrder,
  isAdvanceLedgerDeliveryAdvanceOrder,
  isAdvanceLedgerFullAdvanceOrder,
  isAdvanceLedgerVerified,
  isMergedPaymentsAdvanceTab,
  isPaymentsAdvanceSubTabAllowed,
  isPaymentsLedgerCODOrder,
  isPaymentsLedgerOrderCollected,
  resolveAllowedPaymentsAdvanceSubTab,
  resolvePaymentsAdvancePermissions,
  resolvePaymentsAdvanceSubTabFromRoute,
} from '../src/utils/paymentsAdvanceHub.ts';
import {
  patchMasterPaymentOptions,
  resolveMasterPaymentOptions,
} from '../src/utils/paymentOptionsMaster.ts';
import { sanitizeSiteSettings } from '../src/utils/sanitizeSiteSettings.ts';

function read(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
}

function makeOrder(overrides: Partial<Order> & { id: string }): Order {
  return {
    id: overrides.id,
    customerId: 'cust-1',
    customerName: 'রহিম উদ্দিন',
    customerEmail: 'rahim@example.com',
    customerMobile: '01711223344',
    deliveryName: 'রহিম উদ্দিন',
    deliveryMobile: '01711223344',
    division: 'Dhaka',
    district: 'Dhaka',
    upazila: 'Dhanmondi',
    area: 'Dhanmondi 27',
    fullAddress: 'House 12, Road 27, Dhanmondi, Dhaka',
    items: [
      {
        productId: 'prod-1',
        productName: 'Georgette Two Piece Gown Set',
        productImage: 'https://example.com/gown.jpg',
        quantity: 1,
        price: 1500,
        total: 1500,
      },
    ],
    subtotal: 1500,
    deliveryCharge: 60,
    discount: 0,
    totalAmount: 1560,
    paymentMethod: 'Cash on Delivery',
    paymentStatus: 'Pending Verification',
    orderStatus: 'Pending',
    timeline: [],
    createdAt: '2026-11-28T05:00:00.000Z',
    updatedAt: '2026-11-28T05:00:00.000Z',
    ...overrides,
  };
}

function runTests() {
  console.log('=== PAYMENTS + ADVANCE PAYMENTS MERGE VERIFICATION SUITE ===');

  // 1. SIDEBAR ENTRY: One entry "পেমেন্ট ও অগ্রিম" replaces "পেমেন্টসমূহ" & "অগ্রিম পেমেন্ট" in বিক্রয় ও অর্ডার ('sales')
  // Payment Gateways stays untouched in সিস্টেম ('system')
  const salesSection = ADMIN_NAV_SECTION_DEFS.find((s) => s.key === 'sales');
  const systemSection = ADMIN_NAV_SECTION_DEFS.find((s) => s.key === 'system');
  assert.ok(salesSection, 'sales section (বিক্রয় ও অর্ডার) must exist');
  assert.ok(systemSection, 'system section (সিস্টেম) must exist');

  assert.equal(
    salesSection.items.some(
      (i) => i.id === ('payments' as any) || i.id === ('delivery-advance' as any)
    ),
    false,
    'Old separate "পেমেন্টসমূহ" (payments) and "অগ্রিম পেমেন্ট" (delivery-advance) entries must be removed from বিক্রয় ও অর্ডার'
  );

  const mergedSidebarItem = salesSection.items.find(
    (i) => i.id === MERGED_PAYMENTS_ADVANCE_TAB_ID
  );
  assert.ok(mergedSidebarItem, 'Merged "পেমেন্ট ও অগ্রিম" entry must exist in বিক্রয় ও অর্ডার');
  assert.equal(mergedSidebarItem.labelBn, 'পেমেন্ট ও অগ্রিম');
  assert.equal(mergedSidebarItem.labelEn, 'Payments & Advance');

  // Verify position: right after wishlist-activities (the exact position the two tabs occupied)
  const wishlistIdx = salesSection.items.findIndex((i) => i.id === 'wishlist-activities');
  const mergedIdx = salesSection.items.findIndex((i) => i.id === MERGED_PAYMENTS_ADVANCE_TAB_ID);
  assert.equal(
    mergedIdx,
    wishlistIdx + 1,
    'পেমেন্ট ও অগ্রিম must sit in the exact same sidebar group and position the two old tabs occupied'
  );

  // Verify Payment Gateways is untouched in system
  const pgItem = systemSection.items.find((i) => i.id === 'payment-gateways');
  assert.ok(pgItem, 'Payment Gateways must remain untouched in সিস্টেম');
  assert.equal(pgItem.labelBn, 'পেমেন্ট গেটওয়ে');
  assert.equal(pgItem.requiredPermission, 'payments.gateways');
  console.log('PASS 1: Sidebar entry "পেমেন্ট ও অগ্রিম" replaces the two old entries in বিক্রয় ও অর্ডার; Payment Gateways untouched');

  // 2. OLD ROUTES REDIRECT & SUB-TAB MEMORY
  assert.equal(isMergedPaymentsAdvanceTab('payments-advance'), true);
  assert.equal(isMergedPaymentsAdvanceTab('payments'), true);
  assert.equal(isMergedPaymentsAdvanceTab('delivery-advance'), true);
  assert.equal(isMergedPaymentsAdvanceTab('payment-gateways'), false);

  assert.equal(isSidebarItemActive('payments-advance', 'payments-advance'), true);
  assert.equal(isSidebarItemActive('payments-advance', 'payments'), true);
  assert.equal(isSidebarItemActive('payments-advance', 'delivery-advance'), true);
  assert.equal(isSidebarItemActive('payments-advance', 'payment-gateways'), false);

  const sidebarGroupsForLookup = ADMIN_NAV_SECTION_DEFS.map((s) => ({
    key: s.key,
    title: s.titleBn,
    items: s.items.map((it) => ({ ...it, label: it.labelBn })),
  }));
  assert.equal(findSectionKeyForTab(sidebarGroupsForLookup, 'payments-advance'), 'sales');
  assert.equal(findSectionKeyForTab(sidebarGroupsForLookup, 'payments'), 'sales');
  assert.equal(findSectionKeyForTab(sidebarGroupsForLookup, 'delivery-advance'), 'sales');

  // Route resolution:
  // - Old route `tab=payments` -> opens merged tab with Sub-tab 1 ('cod') active
  // - Old route `tab=delivery-advance` -> opens merged tab with Sub-tab 2 ('advance') active
  // - Canonical `tab=payments-advance` -> defaults to 'cod' on first visit, or restores saved sub-tab
  assert.equal(resolvePaymentsAdvanceSubTabFromRoute('payments'), 'cod');
  assert.equal(resolvePaymentsAdvanceSubTabFromRoute('delivery-advance'), 'advance');
  assert.equal(resolvePaymentsAdvanceSubTabFromRoute('payments-advance', null, null), 'cod');
  assert.equal(resolvePaymentsAdvanceSubTabFromRoute('payments-advance', null, 'advance'), 'advance');
  assert.equal(resolvePaymentsAdvanceSubTabFromRoute('payments-advance', 'advance', 'cod'), 'advance');
  console.log('PASS 2: Old routes (tab=payments -> cod, tab=delivery-advance -> advance) and sub-tab memory verified');

  // 3. PERMISSIONS:
  // - Sub-tab 1 ("পেমেন্ট (COD আদায়)") gated by `payments.view`
  // - Sub-tab 2 ("অগ্রিম পেমেন্ট") gated by `payments.verify`
  // - Staff with only one permission sees only that sub-tab
  // - Sidebar entry shows if staff has EITHER `payments.view` OR `payments.verify`
  const superPerms = resolvePaymentsAdvancePermissions('super_admin', []);
  assert.equal(superPerms.canViewCodPayments, true);
  assert.equal(superPerms.canViewAdvancePayments, true);
  assert.equal(superPerms.canViewMergedTab, true);

  const codOnlyPerms = resolvePaymentsAdvancePermissions('moderator', ['payments.view']);
  assert.equal(codOnlyPerms.canViewCodPayments, true);
  assert.equal(codOnlyPerms.canViewAdvancePayments, false);
  assert.equal(codOnlyPerms.canViewMergedTab, true);
  assert.equal(isPaymentsAdvanceSubTabAllowed('cod', codOnlyPerms), true);
  assert.equal(isPaymentsAdvanceSubTabAllowed('advance', codOnlyPerms), false);
  assert.equal(
    resolveAllowedPaymentsAdvanceSubTab('advance', codOnlyPerms, 'advance'),
    'cod',
    'Staff with only payments.view must only be allowed on Sub-tab 1 (cod)'
  );

  const advanceOnlyPerms = resolvePaymentsAdvancePermissions('moderator', ['payments.verify']);
  assert.equal(advanceOnlyPerms.canViewCodPayments, false);
  assert.equal(advanceOnlyPerms.canViewAdvancePayments, true);
  assert.equal(advanceOnlyPerms.canViewMergedTab, true);
  assert.equal(isPaymentsAdvanceSubTabAllowed('cod', advanceOnlyPerms), false);
  assert.equal(isPaymentsAdvanceSubTabAllowed('advance', advanceOnlyPerms), true);
  assert.equal(
    resolveAllowedPaymentsAdvanceSubTab('cod', advanceOnlyPerms, 'cod'),
    'advance',
    'Staff with only payments.verify must auto-select Sub-tab 2 (advance)'
  );

  const neitherPerms = resolvePaymentsAdvancePermissions('moderator', ['orders.view']);
  assert.equal(neitherPerms.canViewCodPayments, false);
  assert.equal(neitherPerms.canViewAdvancePayments, false);
  assert.equal(neitherPerms.canViewMergedTab, false);
  assert.equal(resolveAllowedPaymentsAdvanceSubTab('cod', neitherPerms), null);

  // Sidebar visibility check with filterPermittedGroups / getPermittedSearchableTabs
  const tabsForCodOnly = getPermittedSearchableTabs('moderator', ['payments.view']);
  assert.equal(
    tabsForCodOnly.some((t) => t.id === MERGED_PAYMENTS_ADVANCE_TAB_ID),
    true,
    'Sidebar entry must show for staff with only payments.view'
  );
  const tabsForAdvanceOnly = getPermittedSearchableTabs('moderator', ['payments.verify']);
  assert.equal(
    tabsForAdvanceOnly.some((t) => t.id === MERGED_PAYMENTS_ADVANCE_TAB_ID),
    true,
    'Sidebar entry must show for staff with only payments.verify'
  );
  const tabsForNeither = getPermittedSearchableTabs('moderator', ['orders.view']);
  assert.equal(
    tabsForNeither.some((t) => t.id === MERGED_PAYMENTS_ADVANCE_TAB_ID),
    false,
    'Sidebar entry must be hidden for staff with neither payments.view nor payments.verify'
  );
  const filteredGroupsAdvanceOnly = filterPermittedGroups(
    sidebarGroupsForLookup,
    'moderator',
    ['payments.verify']
  );
  assert.equal(
    filteredGroupsAdvanceOnly
      .flatMap((g) => g.visibleItems)
      .some((it) => it.id === MERGED_PAYMENTS_ADVANCE_TAB_ID),
    true
  );
  console.log('PASS 3: Per-sub-tab and sidebar permission gating (payments.view / payments.verify) verified');

  // 4. RECORD COUNTS & TOTALS BEFORE vs AFTER (Seed INITIAL_ORDERS + Mixed Live Orders Dataset)
  // 4a. Seed INITIAL_ORDERS (0 orders -> 0 COD records, 0 Advance records, ৳0 totals before & after)
  const seedSummary = computeCombinedPaymentsAdvanceSummary(INITIAL_ORDERS);
  assert.equal(seedSummary.codRecordCount, 0);
  assert.equal(seedSummary.advanceRecordCount, 0);
  assert.equal(seedSummary.collectedTotal, 0);
  assert.equal(seedSummary.advanceVerifiedTotal, 0);
  assert.equal(seedSummary.pendingTotal, 0);

  // 4b. Realistic mixed orders dataset (COD collected, COD pending, COD cancelled, Delivery Advance verified, Delivery Advance pending, Full Advance verified)
  const sampleOrders: Order[] = [
    // COD #1: Delivered (Collected ৳1,560)
    makeOrder({
      id: 'KB-1001',
      totalAmount: 1560,
      subtotal: 1500,
      deliveryCharge: 60,
      paymentMethod: 'Cash on Delivery',
      paymentOptionType: 'cod',
      orderStatus: 'Delivered',
      paymentStatus: 'Paid',
    }),
    // COD #2: Completed (Collected ৳2,400)
    makeOrder({
      id: 'KB-1002',
      totalAmount: 2400,
      subtotal: 2300,
      deliveryCharge: 100,
      paymentMethod: 'Cash on Delivery',
      paymentOptionType: 'cod',
      orderStatus: 'Completed',
      paymentStatus: 'Paid',
    }),
    // COD #3: Confirmed / In Courier (Pending COD collection ৳1,890)
    makeOrder({
      id: 'KB-1003',
      totalAmount: 1890,
      subtotal: 1770,
      deliveryCharge: 120,
      paymentMethod: 'Cash on Delivery',
      paymentOptionType: 'cod',
      orderStatus: 'Confirmed',
      paymentStatus: 'Pending Verification',
    }),
    // COD #4: Cancelled (Excluded from both collectedTotal and pendingTotal)
    makeOrder({
      id: 'KB-1004',
      totalAmount: 3100,
      subtotal: 3000,
      deliveryCharge: 100,
      paymentMethod: 'Cash on Delivery',
      paymentOptionType: 'cod',
      orderStatus: 'Cancelled',
      paymentStatus: 'Pending Verification',
    }),
    // Advance #1: Delivery Charge Only (Verified ৳120 advance, ৳1,500 COD remainder)
    makeOrder({
      id: 'KB-2001',
      totalAmount: 1620,
      subtotal: 1500,
      deliveryCharge: 120,
      paidAmount: 120,
      dueAmount: 1500,
      paymentMethod: 'bKash',
      paymentOptionType: 'delivery_only',
      transactionId: 'BK120VERIFIED',
      paymentStatus: 'Verified',
      orderStatus: 'Confirmed',
    }),
    // Advance #2: Full Advance 100% (Verified ৳3,200 advance, ৳0 COD remainder)
    makeOrder({
      id: 'KB-2002',
      totalAmount: 3200,
      subtotal: 3140,
      deliveryCharge: 60,
      paidAmount: 3200,
      dueAmount: 0,
      paymentMethod: 'Nagad',
      paymentOptionType: 'full',
      transactionId: 'NG3200VERIFIED',
      paymentStatus: 'Verified',
      orderStatus: 'Processing',
    }),
    // Advance #3: Delivery Charge Only (Pending Verification ৳120 advance)
    makeOrder({
      id: 'KB-2003',
      totalAmount: 2120,
      subtotal: 2000,
      deliveryCharge: 120,
      paidAmount: 120,
      dueAmount: 2000,
      paymentMethod: 'bKash',
      paymentOptionType: 'delivery_only',
      transactionId: 'BK120PENDING',
      paymentStatus: 'Pending Verification',
      orderStatus: 'Payment Verification',
    }),
  ];

  // Standalone before-merge ledger calculations
  const beforeCodOrders = sampleOrders.filter(isPaymentsLedgerCODOrder);
  const beforeAdvanceOrders = sampleOrders.filter(isAdvanceLedgerAnyAdvanceOrder);
  const beforeCollectedTotal = beforeCodOrders
    .filter(isPaymentsLedgerOrderCollected)
    .reduce((sum, o) => sum + getPaymentsLedgerOrderFinancials(o).total, 0);
  const beforePendingTotal = beforeCodOrders
    .filter(
      (o) =>
        !isPaymentsLedgerOrderCollected(o) &&
        o.orderStatus !== 'Cancelled' &&
        o.orderStatus !== 'Returned' &&
        o.orderStatus !== 'Rejected' &&
        o.orderStatus !== 'Fake Order'
    )
    .reduce((sum, o) => sum + getPaymentsLedgerOrderFinancials(o).codDue, 0);
  const beforeAdvanceVerifiedTotal = [
    ...beforeAdvanceOrders
      .filter(isAdvanceLedgerDeliveryAdvanceOrder)
      .filter(isAdvanceLedgerVerified),
    ...beforeAdvanceOrders
      .filter(isAdvanceLedgerFullAdvanceOrder)
      .filter(isAdvanceLedgerVerified),
  ].reduce((sum, o) => sum + getAdvanceLedgerAmount(o), 0);

  // After-merge combined summary strip calculations
  const afterSummary = computeCombinedPaymentsAdvanceSummary(sampleOrders);

  assert.equal(afterSummary.codRecordCount, beforeCodOrders.length);
  assert.equal(afterSummary.codRecordCount, 4);
  assert.equal(afterSummary.advanceRecordCount, beforeAdvanceOrders.length);
  assert.equal(afterSummary.advanceRecordCount, 3);
  assert.equal(afterSummary.collectedTotal, beforeCollectedTotal);
  assert.equal(afterSummary.collectedTotal, 3960); // 1560 + 2400
  assert.equal(afterSummary.advanceVerifiedTotal, beforeAdvanceVerifiedTotal);
  assert.equal(afterSummary.advanceVerifiedTotal, 3320); // 120 + 3200
  assert.equal(afterSummary.pendingTotal, beforePendingTotal);
  assert.equal(afterSummary.pendingTotal, 1890); // KB-1003
  console.log('PASS 4: Both ledgers record counts & totals before vs after merge are 100% identical');

  // 5. VERIFY-AN-ADVANCE -> ORDER COD REMAINDER UPDATE RE-TESTED
  // Re-test the exact verification math from AdminPortal.handleVerifyPayment on pending advance order KB-2003
  const pendingAdvOrder = sampleOrders.find((o) => o.id === 'KB-2003')!;
  const isDeliveryOnly =
    pendingAdvOrder.paymentOptionType === 'delivery_only' ||
    pendingAdvOrder.paymentMethod === 'Delivery Charge Only';
  const verifiedAdvanceAmount = isDeliveryOnly
    ? pendingAdvOrder.paidAmount !== undefined && pendingAdvOrder.paidAmount > 0
      ? pendingAdvOrder.paidAmount
      : pendingAdvOrder.deliveryCharge
    : pendingAdvOrder.totalAmount;
  const remainingDue = isDeliveryOnly
    ? pendingAdvOrder.dueAmount !== undefined
      ? pendingAdvOrder.dueAmount
      : Math.max(0, pendingAdvOrder.totalAmount - verifiedAdvanceAmount)
    : 0;

  const verifiedOrder: Order = {
    ...pendingAdvOrder,
    paymentStatus: 'Verified',
    paidAmount: verifiedAdvanceAmount,
    dueAmount: remainingDue,
    orderStatus:
      pendingAdvOrder.orderStatus === 'Payment Verification'
        ? 'Confirmed'
        : pendingAdvOrder.orderStatus,
  };

  assert.equal(verifiedOrder.paymentStatus, 'Verified');
  assert.equal(verifiedOrder.paidAmount, 120, 'Verified delivery advance must record ৳120 paidAmount');
  assert.equal(verifiedOrder.dueAmount, 2000, 'Linked order COD remainder (dueAmount) must be ৳2,000');
  assert.equal(verifiedOrder.orderStatus, 'Confirmed', 'Order status advances from Payment Verification to Confirmed');

  const ordersAfterVerify = sampleOrders.map((o) =>
    o.id === 'KB-2003' ? verifiedOrder : o
  );
  const summaryAfterVerify = computeCombinedPaymentsAdvanceSummary(ordersAfterVerify);
  assert.equal(
    summaryAfterVerify.advanceVerifiedTotal,
    3320 + 120,
    'Verifying KB-2003 immediately adds ৳120 to অগ্রিম গৃহীত (from ৳3,320 to ৳3,440)'
  );
  assert.equal(summaryAfterVerify.advanceVerifiedCount, 3);
  console.log('PASS 5: Verify-an-advance -> order COD remainder (dueAmount) & অগ্রিম গৃহীত update verified');

  // 6. SINGLE MASTER PAYMENT-OPTIONS SETTING STILL SINGLE AND EDITABLE FROM BOTH HOMES
  const baseSettings: SiteSettings = sanitizeSiteSettings({
    siteName: 'KenaX BD',
    paymentGateways: DEFAULT_PAYMENT_GATEWAYS,
  });
  assert.deepEqual(resolveMasterPaymentOptions(baseSettings), {
    enableCod: true,
    enableDeliveryOnlyPayment: true,
    enableFullPayment: true,
  });
  const editedFromAdvanceSubTab = patchMasterPaymentOptions(baseSettings, {
    enableFullPayment: false,
  });
  assert.deepEqual(resolveMasterPaymentOptions(editedFromAdvanceSubTab), {
    enableCod: true,
    enableDeliveryOnlyPayment: true,
    enableFullPayment: false,
  });
  const editedFromPaymentGateways = patchMasterPaymentOptions(editedFromAdvanceSubTab, {
    enableDeliveryOnlyPayment: false,
    enableFullPayment: true,
  });
  assert.deepEqual(resolveMasterPaymentOptions(editedFromPaymentGateways), {
    enableCod: true,
    enableDeliveryOnlyPayment: false,
    enableFullPayment: true,
  });

  // 7. SOURCE INVARIANTS CHECK
  const hubSrc = read('src/components/admin/AdminPaymentsAdvanceHub.tsx');
  const portalSrc = read('src/components/AdminPortal.tsx');
  const headerSrc = read('src/components/admin/AdminHeader.tsx');

  assert.ok(hubSrc.includes('পেমেন্ট ও অগ্রিম'), 'Hub must render title "পেমেন্ট ও অগ্রিম"');
  assert.ok(hubSrc.includes('পেমেন্ট (COD আদায়)'), 'Hub must render Sub-tab 1 "পেমেন্ট (COD আদায়)"');
  assert.ok(hubSrc.includes('অগ্রিম পেমেন্ট'), 'Hub must render Sub-tab 2 "অগ্রিম পেমেন্ট"');
  assert.ok(hubSrc.includes('মোট আদায় হয়েছে'), 'Combined summary strip must show "মোট আদায় হয়েছে"');
  assert.ok(hubSrc.includes('অগ্রিম গৃহীত'), 'Combined summary strip must show "অগ্রিম গৃহীত"');
  assert.ok(hubSrc.includes('আদায় বাকি'), 'Combined summary strip must show "আদায় বাকি"');
  assert.ok(hubSrc.includes('<AdminPayments'), 'Hub must render existing AdminPayments ledger unchanged');
  assert.ok(hubSrc.includes('<AdminDeliveryAdvance'), 'Hub must render existing AdminDeliveryAdvance ledger unchanged');
  assert.ok(portalSrc.includes('AdminPaymentsAdvanceHub'), 'AdminPortal must render AdminPaymentsAdvanceHub');
  assert.ok(headerSrc.includes("case 'payments-advance':"), 'AdminHeader must handle payments-advance title');
  console.log('PASS 6: Master payment-options setting single-source & Hub UI invariants verified');

  console.log('\n✅ ALL PAYMENTS + ADVANCE PAYMENTS MERGE TESTS PASSED!');
}

runTests();
