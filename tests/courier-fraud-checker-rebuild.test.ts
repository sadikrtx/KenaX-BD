import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildMergedCourierRegistry,
  buildTelHref,
  buildWhatsAppAdvanceHref,
  computeFraudEvaluation,
  formatBanglaFullDate,
  getContactActionsForBand,
  getSharedFraudSettings,
  lookupOwnShopCustomerAndOrders,
  maskCustomerPhone,
  saveToCappedRecentChecks,
  selectBestConfiguredCourierId,
  validateAndNormalizeBDPhone,
} from '../src/components/admin/AdminCourierFraudChecker.tsx';
import type { CourierFraudReport, Order, SiteSettings } from '../src/types/index.ts';
import type { CourierHubStatusMap } from '../src/utils/deliveryZoneHelper.ts';

let passed = 0;
function test(name: string, fn: () => void) {
  try {
    fn();
    passed += 1;
    console.log(`  PASS  ${name}`);
  } catch (err) {
    console.error(`  FAIL  ${name}`);
    throw err;
  }
}

console.log('\n=== KenaX BD — Courier Fraud Checker FULL REBUILD + ADDENDUM FC & FC2 Tests ===\n');

// 1. Phone Validation, Normalization & Masking
test('BD phone validation normalizes +880, 880, spaces/dashes, and Bangla digits; rejects invalid', () => {
  const r1 = validateAndNormalizeBDPhone('+880 1712-345697');
  assert.equal(r1.valid, true);
  assert.equal(maskCustomerPhone(r1.normalized), '017••••••97');

  const r2 = validateAndNormalizeBDPhone('৮৮০১৮১২৩৪৫৬২২');
  assert.equal(r2.valid, true);
  assert.equal(maskCustomerPhone(r2.normalized), '018••••••22');

  const r3 = validateAndNormalizeBDPhone('01234567890'); // 012 invalid
  assert.equal(r3.valid, false);
  assert.ok(r3.error && r3.error.length > 0);

  const r4 = validateAndNormalizeBDPhone('abc123');
  assert.equal(r4.valid, false);

  const r5 = validateAndNormalizeBDPhone('');
  assert.equal(r5.valid, false);
});

// 2. Shared Settings (Read-Only Defaults: threshold 70, advanceFee 120)
test('Reads live shared threshold (default 70) and advance delivery fee (default 120) read-only', () => {
  const defaults = getSharedFraudSettings(undefined);
  assert.equal(defaults.threshold, 70);
  assert.equal(defaults.advanceFee, 120);

  const custom = getSharedFraudSettings({
    orderSecuritySettings: {
      courierSuccessRatioThreshold: 65,
      advanceDeliveryFeeAmount: 150,
    },
  } as unknown as SiteSettings);
  assert.equal(custom.threshold, 65);
  assert.equal(custom.advanceFee, 150);
});

// 3. ADDENDUM (FC): Configured vs Unconfigured Couriers + Unconfigured Excluded from Aggregate
test('ADDENDUM FC: SteadFast configured with data; Pathao/RedX/Carrybee unconfigured ("কনফিগার করা নেই") & excluded from aggregate', () => {
  const hubStatusMap: CourierHubStatusMap = {
    steadfast: { status: 'connected', disconnected: false },
    pathao: { status: 'not_connected', disconnected: false },
    redx: { status: 'connected', disconnected: true }, // Disconnected => NOT configured
    carrybee: { status: 'error', disconnected: false }, // Error => NOT working integration
  };

  // Synthetic report includes stale Pathao data (10/10 = 100%) to PROVE unconfigured couriers contribute 0!
  const syntheticReport: CourierFraudReport = {
    phone: '01700000097',
    totalOrders: 15,
    deliveredOrders: 13,
    cancelledOrders: 2,
    returnedOrders: 2,
    successRate: 87,
    cancelledRate: 13,
    riskLevel: 'safe',
    courierSource: 'SteadFast',
    courierBreakdown: [
      {
        courier: 'SteadFast',
        totalOrders: 5,
        deliveredOrders: 3,
        cancelledOrders: 2,
        successRate: 60,
        cancelledRate: 40,
      },
      {
        courier: 'Pathao',
        totalOrders: 10,
        deliveredOrders: 10,
        cancelledOrders: 0,
        successRate: 100,
        cancelledRate: 0,
      },
    ],
    checkedAt: '2026-11-23T15:30:00.000Z',
  };

  const ev = computeFraudEvaluation(syntheticReport, 70, 120, { hubStatusMap });

  assert.equal(ev.noConfiguredCouriers, false);
  assert.equal(ev.configuredCourierCount, 1);

  // Aggregate MUST come ONLY from configured SteadFast (3/5 = 60%), NOT polluted by unconfigured Pathao (10/10)!
  assert.equal(ev.aggregateTotal, 5);
  assert.equal(ev.aggregateDelivered, 3);
  assert.equal(ev.aggregateCancelled, 2);
  assert.equal(ev.overallSuccessRate, 60);
  assert.equal(ev.overallCancelRate, 40);
  assert.equal(ev.bandKey, 'high_risk');
  assert.equal(ev.bandLabel, 'উচ্চ ঝুঁকি');
  assert.equal(ev.adviceText, 'আগে ৳১২০ অগ্রিম ডেলিভারি চার্জ নিন');

  // Verify exact per-courier order and states
  assert.deepEqual(
    ev.courierRows.map((r) => [r.courierName, r.isConfigured, r.state]),
    [
      ['SteadFast', true, 'data'],
      ['Pathao', false, 'not_configured'],
      ['RedX', false, 'not_configured'],
      ['Carrybee', false, 'not_configured'],
    ]
  );

  // Unconfigured rows carry zeroed metrics (never fake %)
  for (const uncfg of ev.courierRows.filter((r) => !r.isConfigured)) {
    assert.equal(uncfg.hasData, false);
    assert.equal(uncfg.totalOrders, 0);
    assert.equal(uncfg.successRate, 0);
  }
});

// 4. ADDENDUM (FC): Configured with NO data ("তথ্য নেই") vs Unconfigured ("কনফিগার করা নেই")
test('ADDENDUM FC: Configured courier with 0 history shows no_data ("তথ্য নেই") while unconfigured shows not_configured', () => {
  const hubStatusMap: CourierHubStatusMap = {
    steadfast: { status: 'connected', disconnected: false },
    pathao: { status: 'connected', disconnected: false },
    redx: { status: 'not_connected', disconnected: false },
    carrybee: { status: 'not_connected', disconnected: false },
  };

  const emptyReport: CourierFraudReport = {
    phone: '01900000011',
    totalOrders: 0,
    deliveredOrders: 0,
    cancelledOrders: 0,
    returnedOrders: 0,
    successRate: 0,
    cancelledRate: 0,
    riskLevel: 'unknown',
    courierBreakdown: [],
    checkedAt: '2026-11-23T15:35:00.000Z',
  };

  const ev = computeFraudEvaluation(emptyReport, 70, 120, { hubStatusMap });
  assert.equal(ev.noConfiguredCouriers, false);
  assert.equal(ev.bandKey, 'no_data');
  assert.equal(ev.bandLabel, 'তথ্য নেই');
  assert.equal(ev.adviceText, 'নতুন নম্বর — প্রয়োজনে ফোনে নিশ্চিত করে নিন');
  assert.deepEqual(
    ev.courierRows.map((r) => [r.courierId, r.state]),
    [
      ['steadfast', 'no_data'],
      ['pathao', 'no_data'],
      ['redx', 'not_configured'],
      ['carrybee', 'not_configured'],
    ]
  );
});

// 5. ADDENDUM (FC): ZERO configured couriers ignores shop-fallback courierSource and reports noConfiguredCouriers
test('ADDENDUM FC: Zero configured couriers sets noConfiguredCouriers=true and never fabricates aggregate %', () => {
  const hubStatusMap: CourierHubStatusMap = {
    steadfast: { status: 'not_connected', disconnected: false },
    pathao: { status: 'not_connected', disconnected: false },
    redx: { status: 'not_connected', disconnected: false },
    carrybee: { status: 'not_connected', disconnected: false },
  };

  const fallbackShopReport: CourierFraudReport = {
    phone: '01700000044',
    totalOrders: 4,
    deliveredOrders: 4,
    cancelledOrders: 0,
    returnedOrders: 0,
    successRate: 100,
    cancelledRate: 0,
    riskLevel: 'safe',
    courierSource: 'KenaX BD Order History',
    checkedAt: '2026-11-23T16:00:00.000Z',
  };

  const ev = computeFraudEvaluation(fallbackShopReport, 70, 120, { hubStatusMap });
  assert.equal(ev.noConfiguredCouriers, true);
  assert.equal(ev.configuredCourierCount, 0);
  assert.equal(ev.aggregateTotal, 0);
  assert.equal(ev.overallSuccessRate, 0);
  assert.ok(ev.courierRows.every((r) => r.state === 'not_configured'));
});

// 6. Risk Bands Math (threshold = 70 => <70 high_risk, 70-79 caution, 80+ safe)
test('Risk bands strictly obey shared threshold (70): 69% high_risk, 75% caution, 80% safe', () => {
  const opts = { configuredCourierIds: ['steadfast'] };
  const makeRep = (delivered: number, total: number): CourierFraudReport => ({
    phone: '01700000055',
    totalOrders: total,
    deliveredOrders: delivered,
    cancelledOrders: total - delivered,
    returnedOrders: total - delivered,
    successRate: Math.round((delivered / total) * 100),
    cancelledRate: Math.round(((total - delivered) / total) * 100),
    riskLevel: 'unknown',
    courierBreakdown: [
      {
        courier: 'SteadFast',
        totalOrders: total,
        deliveredOrders: delivered,
        cancelledOrders: total - delivered,
        successRate: Math.round((delivered / total) * 100),
        cancelledRate: Math.round(((total - delivered) / total) * 100),
      },
    ],
    checkedAt: '2026-11-23T16:00:00.000Z',
  });

  const high = computeFraudEvaluation(makeRep(69, 100), 70, 120, opts);
  assert.equal(high.bandKey, 'high_risk');
  assert.equal(high.bandLabel, 'উচ্চ ঝুঁকি');
  assert.equal(high.adviceText, 'আগে ৳১২০ অগ্রিম ডেলিভারি চার্জ নিন');

  const caution = computeFraudEvaluation(makeRep(75, 100), 70, 120, opts);
  assert.equal(caution.bandKey, 'caution');
  assert.equal(caution.bandLabel, 'সতর্ক');
  assert.equal(caution.adviceText, 'অর্ডার পাঠানোর আগে ফোনে একবার নিশ্চিত করুন');

  const safe = computeFraudEvaluation(makeRep(80, 100), 70, 120, opts);
  assert.equal(safe.bandKey, 'safe');
  assert.equal(safe.bandLabel, 'নিরাপদ');
  assert.equal(safe.adviceText, 'নিশ্চিন্তে ডেলিভারি দিন');
});

// 7. ADDENDUM (FC2): Risk-Band Governed Contact Actions + Non-Auto URLs
test('ADDENDUM FC2: Contact actions match risk band exactly (safe=none, caution=call, high_risk=wa+call, no_data=call)', () => {
  assert.deepEqual(getContactActionsForBand('safe', false), {
    showCall: false,
    showWhatsApp: false,
  });
  assert.deepEqual(getContactActionsForBand('caution', false), {
    showCall: true,
    showWhatsApp: false,
  });
  assert.deepEqual(getContactActionsForBand('high_risk', false), {
    showCall: true,
    showWhatsApp: true,
  });
  assert.deepEqual(getContactActionsForBand('no_data', false), {
    showCall: true,
    showWhatsApp: false,
  });
  assert.deepEqual(getContactActionsForBand('no_data', true), {
    showCall: false,
    showWhatsApp: false,
  });

  const tel = buildTelHref('01700000097');
  assert.ok(tel.startsWith('tel:017'));

  const wa = buildWhatsAppAdvanceHref('01700000097', 'রহিম', 120);
  assert.ok(wa.startsWith('https://wa.me/88017'));
  assert.ok(decodeURIComponent(wa).includes('৳120'));
});

// 8. Merged Custom Courier Registry + "সেরা" Badge Rule (>= 2 Configured Couriers With Data)
test('Merged registry preserves SteadFast, Pathao, RedX, Carrybee + custom couriers; "সেরা" requires >=2 configured couriers with data', () => {
  const merged = buildMergedCourierRegistry(
    {
      courierCredentials: {
        customCouriers: [{ id: 'custom_paperfly', name: 'Paperfly', enabled: true }],
      },
    } as unknown as SiteSettings,
    [{ id: 'custom_ecourier', name: 'eCourier', status: 'connected' } as any]
  );

  assert.deepEqual(
    merged.map((c) => c.name),
    ['SteadFast', 'Pathao', 'RedX', 'Carrybee', 'Paperfly', 'eCourier']
  );

  // Only 1 configured courier with data => NO "সেরা" badge
  const singleEv = computeFraudEvaluation(
    {
      phone: '01700000077',
      totalOrders: 10,
      deliveredOrders: 9,
      cancelledOrders: 1,
      returnedOrders: 1,
      successRate: 90,
      cancelledRate: 10,
      riskLevel: 'safe',
      courierBreakdown: [
        { courier: 'SteadFast', totalOrders: 10, deliveredOrders: 9, cancelledOrders: 1, successRate: 90, cancelledRate: 10 },
      ],
      checkedAt: '2026-11-23T16:00:00.000Z',
    },
    70,
    120,
    { registeredCouriers: merged, configuredCourierIds: ['steadfast'] }
  );
  assert.equal(selectBestConfiguredCourierId(singleEv.courierRows), null);

  // 2 configured couriers with real data => highest successRate gets "সেরা"
  const multiEv = computeFraudEvaluation(
    {
      phone: '01700000077',
      totalOrders: 15,
      deliveredOrders: 13,
      cancelledOrders: 2,
      returnedOrders: 2,
      successRate: 87,
      cancelledRate: 13,
      riskLevel: 'safe',
      courierBreakdown: [
        { courier: 'SteadFast', totalOrders: 10, deliveredOrders: 8, cancelledOrders: 2, successRate: 80, cancelledRate: 20 },
        { courier: 'Pathao', totalOrders: 5, deliveredOrders: 5, cancelledOrders: 0, successRate: 100, cancelledRate: 0 },
      ],
      checkedAt: '2026-11-23T16:00:00.000Z',
    },
    70,
    120,
    { registeredCouriers: merged, configuredCourierIds: ['steadfast', 'pathao'] }
  );
  assert.equal(selectBestConfiguredCourierId(multiEv.courierRows), 'pathao');
});

// 9. Recent Checks Strictly Capped at 5 (Oldest Deleted, Separate from Order Aggregates)
test('Recent Checks strictly caps at 5 entries, deleting oldest beyond 5', () => {
  let list: CourierFraudReport[] = [];
  for (let i = 1; i <= 7; i++) {
    const phone = `0170000000${i}`;
    list = saveToCappedRecentChecks(
      {
        phone,
        totalOrders: i,
        deliveredOrders: i,
        cancelledOrders: 0,
        returnedOrders: 0,
        successRate: 100,
        cancelledRate: 0,
        riskLevel: 'safe',
        checkedAt: `2026-11-2${i}T10:00:00.000Z`,
      },
      list
    );
  }

  assert.equal(list.length, 5);
  assert.equal(maskCustomerPhone(list[0].phone), '017••••••07');
  assert.equal(maskCustomerPhone(list[4].phone), '017••••••03');
  assert.equal(list.some((x) => x.phone.endsWith('01') || x.phone.endsWith('02')), false);
});

// 10. Shop's Own Order History & Full Bangla Date Formatting
test('Shop own order lookup & full Bangla date (দিন + মাস + বছর + সময়) format cleanly', () => {
  const orders = [
    { id: '1', customerName: 'করিম মিয়া', customerPhone: '01700000088', orderStatus: 'Delivered' },
    { id: '2', customerName: 'করিম মিয়া', customerPhone: '01700000088', orderStatus: 'Cancelled' },
    { id: '3', customerName: 'করিম মিয়া', customerPhone: '01700000088', orderStatus: 'Pending' },
  ] as unknown as Order[];

  const own = lookupOwnShopCustomerAndOrders('01700000088', orders, []);
  assert.equal(own.knownCustomerName, 'করিম মিয়া');
  assert.equal(own.totalOwnOrders, 3);
  assert.equal(own.deliveredOwnOrders, 1);
  assert.equal(own.cancelledOrReturnedOwnOrders, 1);
  assert.equal(own.activeOwnOrders, 1);

  const dateStr = formatBanglaFullDate('2026-11-23T10:15:00.000Z', true);
  assert.ok(dateStr.includes('নভেম্বর'));
  assert.ok(dateStr.includes('২০২৬'));
  assert.ok(dateStr.includes(':'));
});

// 11. Static Source Audit (Cleanliness, Removals, Compact Anchored Dropdown, OrderFraudCard sync)
test('Static audit: no API/settings/webhook/charts/Quick Test/4-stat clutter; compact desktop dropdown + OrderFraudCard sync', () => {
  const root = process.cwd();
  const checkerSrc = fs.readFileSync(
    path.join(root, 'src/components/admin/AdminCourierFraudChecker.tsx'),
    'utf8'
  );
  const headerSrc = fs.readFileSync(
    path.join(root, 'src/components/admin/AdminHeader.tsx'),
    'utf8'
  );
  const orderCardSrc = fs.readFileSync(
    path.join(root, 'src/components/admin/orders/detail/OrderFraudCard.tsx'),
    'utf8'
  );

  // Forbidden legacy elements in Fraud Checker
  const forbidden = [
    'Webhook',
    'webhook',
    'Quick Test',
    'Refresh Feed',
    'recharts',
    'ResponsiveContainer',
    'steadfastApiKey',
    'steadfastSecretKey',
    'API Key',
    'Secret Key',
  ];
  for (const token of forbidden) {
    assert.equal(
      checkerSrc.includes(token),
      false,
      `AdminCourierFraudChecker.tsx must not contain forbidden legacy token: ${token}`
    );
  }

  // Required ADDENDUM FC & FC2 tokens in Fraud Checker
  assert.ok(checkerSrc.includes('কনফিগার করা নেই'));
  assert.ok(checkerSrc.includes('Integration-এ যান'));
  assert.ok(checkerSrc.includes('useCourierIntegrationStatus'));
  assert.ok(checkerSrc.includes('getContactActionsForBand'));
  assert.ok(checkerSrc.includes('বিস্তারিত দেখুন'));
  assert.ok(checkerSrc.includes('overflow-x-hidden'));

  // Required compact anchored desktop dropdown + mobile bottom sheet in AdminHeader
  assert.ok(headerSrc.includes('hidden sm:block absolute right-0 mt-2 w-[380px]'));
  assert.ok(headerSrc.includes('sm:hidden fixed inset-0'));
  assert.equal(
    headerSrc.includes('sm:max-w-2xl'),
    false,
    'AdminHeader.tsx must NOT render giant sm:max-w-2xl centred modal'
  );
  assert.ok(headerSrc.includes('onNavigateToIntegration'));

  // Required ADDENDUM FC & FC2 sync in OrderFraudCard
  assert.ok(orderCardSrc.includes('getSharedFraudSettings'));
  assert.ok(orderCardSrc.includes('useCourierIntegrationStatus'));
  assert.ok(orderCardSrc.includes('getContactActionsForBand'));
  assert.ok(orderCardSrc.includes('কনফিগার করা নেই'));
});

console.log(`\nALL ${passed} COURIER FRAUD CHECKER TESTS PASSED!\n`);
