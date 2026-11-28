import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildAdminUrlWithDestination,
  hasDeliveryPermission,
  parseDeliverySectionFromLocation,
  resolveAdminGateState,
  resolveAdminPopStateAuth,
} from '../src/utils/adminRoutingGuard';
import {
  computeAgingBarSegments,
  formatBanglaTaka,
  getCourierBrandTheme,
  getCourierSuccessDisplay,
  isCourierSettlementActionActive,
  toBanglaDigits,
} from '../src/utils/courierKhataCardHelper';
import {
  computeCourierKhataSummary,
  getCourierRateForZone,
} from '../src/utils/deliveryZoneHelper';
import type { Order, SiteSettings, StaffUser } from '../src/types';

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed += 1;
  console.log(`PASS: ${name}`);
}

const activeAdminStaff: StaffUser = {
  id: 'staff-1',
  name: 'Owner',
  email: 'owner@kenaxbd.com',
  role: 'super_admin',
  isActive: true,
  status: 'active',
  createdAt: '2026-01-01T00:00:00.000Z',
};

const suspendedStaff: StaffUser = {
  ...activeAdminStaff,
  id: 'staff-2',
  role: 'moderator',
  isActive: false,
  status: 'suspended',
};

// ============================================================================
// PART A — PARCEL TRACKING LOGIN LOOP & ROUTING GUARD VERIFICATION
// ============================================================================

test('A1: popstate on admin route NEVER drops auth when valid 3-day session exists (10x setup <-> parcel-tracking)', () => {
  for (let i = 0; i < 10; i++) {
    const section = i % 2 === 0 ? 'parcel-tracking' : 'setup';
    const nextUrl = buildAdminUrlWithDestination(
      'https://kenaxbd.com/?view=admin&tab=delivery',
      { tab: 'delivery', section }
    );
    assert.ok(nextUrl.includes('view=admin'));
    assert.ok(nextUrl.includes('tab=delivery'));
    assert.ok(nextUrl.includes(`section=${section}`));

    const authAfterPop = resolveAdminPopStateAuth(activeAdminStaff, activeAdminStaff);
    assert.equal(authAfterPop.authenticated, true);
    assert.equal(authAfterPop.staff?.id, activeAdminStaff.id);
  }
});

test('A2: Intended destination parser handles query & legacy hash and rejects untrusted values', () => {
  assert.equal(
    parseDeliverySectionFromLocation('?view=admin&tab=delivery&section=parcel-tracking', ''),
    'parcel-tracking'
  );
  assert.equal(
    parseDeliverySectionFromLocation('?view=admin&tab=delivery', '#parcel-tracking'),
    'parcel-tracking'
  );
  assert.equal(
    parseDeliverySectionFromLocation('?view=admin&tab=delivery&section=setup', ''),
    'setup'
  );
  assert.equal(
    parseDeliverySectionFromLocation('?view=admin&tab=delivery&section=https://evil.example', ''),
    null
  );
});

test('A3: Admin URL sync preserves section=parcel-tracking across refresh & login return without #admin clobber', () => {
  const preserved = buildAdminUrlWithDestination(
    'https://kenaxbd.com/?view=admin&tab=delivery#parcel-tracking',
    { tab: 'delivery' }
  );
  assert.equal(preserved, '/?view=admin&tab=delivery&section=parcel-tracking');
  assert.equal(preserved.includes('#admin'), false);

  // Switching away from delivery clears section cleanly
  const otherTab = buildAdminUrlWithDestination(
    'https://kenaxbd.com/?view=admin&tab=delivery&section=parcel-tracking',
    { tab: 'orders' }
  );
  assert.equal(otherTab, '/?view=admin&tab=orders');
});

test('A4: Admin gate shows plain loading during hydration, NEVER flashes login; opens portal directly when logged in', () => {
  assert.equal(
    resolveAdminGateState({
      isAdminView: true,
      isAuthHydrating: true,
      isStaff: false,
      isAdminPortalAuthenticated: false,
    }),
    'loading'
  );
  assert.equal(
    resolveAdminGateState({
      isAdminView: true,
      isAuthHydrating: true,
      isStaff: true,
      isAdminPortalAuthenticated: true,
    }),
    'portal'
  );
  assert.equal(
    resolveAdminGateState({
      isAdminView: true,
      isAuthHydrating: false,
      isStaff: false,
      isAdminPortalAuthenticated: false,
    }),
    'login'
  );
});

test('A5: Security preserved — absent or suspended session requires login; missing delivery.view shows in-place denial', () => {
  const noSession = resolveAdminPopStateAuth(null, null);
  assert.equal(noSession.authenticated, false);

  const revoked = resolveAdminPopStateAuth(suspendedStaff, suspendedStaff);
  assert.equal(revoked.authenticated, false);

  assert.equal(hasDeliveryPermission('super_admin', []), true);
  assert.equal(hasDeliveryPermission('manager', ['delivery.view']), true);
  assert.equal(hasDeliveryPermission('moderator', ['orders.view']), false);
});

// ============================================================================
// PART B — COURIER KHATA SMART COURIER CARDS VERIFICATION
// ============================================================================

test('B1: Bangla digits & Taka formatting — zero NEVER renders -৳০', () => {
  assert.equal(toBanglaDigits('0123456789'), '০১২৩৪৫৬৭৮৯');
  assert.equal(formatBanglaTaka(0), '৳০');
  assert.equal(formatBanglaTaka(0, { signedDeduction: true }), '৳০');
  assert.equal(formatBanglaTaka(120, { signedDeduction: true }), '-৳১২০');
  assert.equal(formatBanglaTaka(1250), '৳১,২৫০');
});

test('B2: সাফল্য displays — when courier has 0 completed parcels, and accurate Bangla % when parcels exist', () => {
  const emptyCourier = getCourierSuccessDisplay({
    deliveredCount: 0,
    returnedCount: 0,
    cancelledCount: 0,
    successRatePercent: null,
  });
  assert.equal(emptyCourier.hasCompletedParcels, false);
  assert.equal(emptyCourier.labelText, '—');

  const steadfastWithReturn = getCourierSuccessDisplay({
    deliveredCount: 0,
    returnedCount: 1,
    cancelledCount: 0,
    successRatePercent: 0,
  });
  assert.equal(steadfastWithReturn.hasCompletedParcels, true);
  assert.equal(steadfastWithReturn.labelText, '০%');

  const activeCourier = getCourierSuccessDisplay({
    deliveredCount: 4,
    returnedCount: 1,
    cancelledCount: 0,
    successRatePercent: 80,
  });
  assert.equal(activeCourier.labelText, '৮০%');
});

test('B3: Aging segmented bar proportions and soft-red trigger on real 7+ দিন amount', () => {
  const emptyAging = computeAgingBarSegments(0, 0, 0);
  assert.equal(emptyAging.hasAny, false);
  assert.equal(emptyAging.hasOverdue7Plus, false);

  const realAging = computeAgingBarSegments(500, 300, 200);
  assert.equal(realAging.hasAny, true);
  assert.equal(realAging.pct0to3, 50);
  assert.equal(realAging.pct4to7, 30);
  assert.equal(realAging.pct7Plus, 20);
  assert.equal(realAging.hasOverdue7Plus, true);
});

test('B4: আদায় button active when পাওনা > 0 and muted/disabled when পাওনা = ৳০', () => {
  assert.equal(
    isCourierSettlementActionActive({ grossHeldUnsettled: 0, netReceivableNow: 0 }),
    false
  );
  assert.equal(
    isCourierSettlementActionActive({ grossHeldUnsettled: 1200, netReceivableNow: 1120 }),
    true
  );
});

test('B5: Courier brand themes & future custom courier Deep Teal fallback + shared zone rate sync', () => {
  assert.equal(getCourierBrandTheme('steadfast', 'SteadFast').monogram, 'SF');
  assert.equal(getCourierBrandTheme('pathao', 'Pathao').monogram, 'PA');
  assert.equal(getCourierBrandTheme('redx', 'RedX').monogram, 'RX');
  assert.equal(getCourierBrandTheme('carrybee', 'Carrybee').monogram, 'CB');

  const customBrand = getCourierBrandTheme('custom_sundarban', 'Sundarban Express');
  assert.equal(customBrand.monogram, 'SE');
  assert.equal(customBrand.brandColor, '#0F766E');

  const updatedSettings = {
    courierKhataData: {
      settlements: [],
      claims: [],
      orderLedgerMap: {},
      profiles: {
        steadfast: {
          courierId: 'steadfast',
          starRating: 5,
          alertThreshold: 50000,
          defaultCourierFeeInside: 75,
          defaultCourierFeeSub: 110,
          defaultCourierFeeOutside: 135,
          zoneRates: { inside_dhaka: 75, sub_dhaka: 110, outside_dhaka: 135 },
          codPercentage: 1,
          returnFeePerOrder: 0,
          hubName: 'SteadFast মিরপুর',
          hubAddress: 'ঢাকা',
          hubPhone: '01700000000',
          privateNote: '',
        },
      },
    },
  } as unknown as SiteSettings;

  assert.equal(getCourierRateForZone('steadfast', 'inside_dhaka', updatedSettings), 75);
  assert.equal(getCourierRateForZone('steadfast', 'sub_dhaka', updatedSettings), 110);
  assert.equal(getCourierRateForZone('steadfast', 'outside_dhaka', updatedSettings), 135);

  // Verify Khata summary calculation stays intact for SteadFast with 1 returned order and zero other couriers
  const sampleOrders: Order[] = [
    {
      id: 'ORD-RET-1',
      customerName: 'Test',
      customerMobile: '01711111111',
      items: [],
      totalAmount: 1000,
      deliveryCharge: 60,
      orderStatus: 'Returned',
      courierName: 'SteadFast',
      trackingNumber: 'SF12345',
      createdAt: '2026-11-20T10:00:00.000Z',
    } as unknown as Order,
  ];
  const summary = computeCourierKhataSummary(sampleOrders, updatedSettings);
  const sf = summary.couriers.steadfast;
  const pathao = summary.couriers.pathao;
  assert.equal(sf.returnedCount, 1);
  assert.equal(sf.deliveredCount, 0);
  assert.equal(pathao.returnedCount, 0);
  assert.equal(getCourierSuccessDisplay(pathao).labelText, '—');
});

test('B6: Card source checks — single charge field on face, no -৳0, >=44px footer buttons, 3-col desktop grid', () => {
  const cardSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/admin/CourierKhataCard.tsx'),
    'utf8'
  );
  const khataSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/admin/AdminCourierKhata.tsx'),
    'utf8'
  );
  const deliverySrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/admin/AdminDelivery.tsx'),
    'utf8'
  );

  // Charge appears ONCE on the card face
  assert.equal((cardSrc.match(/মোট চার্জ/g) || []).length, 1);
  assert.equal(cardSrc.includes('unsettledDeductions'), false);
  assert.equal(cardSrc.includes('-৳'), false);
  // 18px radius & >=44px footer buttons
  assert.ok(cardSrc.includes('rounded-[18px]'));
  assert.equal((cardSrc.match(/min-h-\[44px\]/g) || []).length >= 3, true);
  // 3-column desktop, 2-column tablet, 1-column mobile grid
  assert.ok(khataSrc.includes('grid-cols-1 md:grid-cols-2 xl:grid-cols-3'));
  // Delivery no longer uses raw hash anchors that triggered popstate auth reset
  assert.equal(deliverySrc.includes('href="#parcel-tracking"'), false);
  assert.equal(deliverySrc.includes('href="#delivery-setup"'), false);
});

console.log(`\nALL ${passed} TESTS PASSED.`);
