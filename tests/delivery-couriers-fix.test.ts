import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { Order, SiteSettings } from '../src/types';
import {
  getAllRegisteredCouriers,
  makeCustomCourierId,
  maskCredentialSecret,
  extractMigratedCourierCredentialsSummary,
  getOrderAssignmentState,
  getRealParcelTimeline,
  getCourierRateForZone,
  isCourierRateLossForZone,
  hasCourierLossInAnyZone,
  getRecommendedCourierForOrder,
  computeCourierKhataSummary,
  executeCourierBookingForOrder,
  buildOrderWhatsAppTrackingHref,
  getCourierVerificationState,
  isCourierConfiguredInSettings,
} from '../src/utils/deliveryZoneHelper';

function makeOrder(overrides: Partial<Order> = {}): Order {
  return {
    id: 'KB-1001',
    customerId: 'c1',
    customerName: 'Rafiq Islam',
    customerMobile: '01711223344',
    customerEmail: 'rafiq@example.com',
    division: 'Dhaka',
    district: 'Dhaka',
    upazila: 'Dhanmondi',
    fullAddress: 'House 12, Road 5, Dhanmondi, Dhaka',
    items: [],
    subtotal: 1200,
    deliveryCharge: 60,
    discount: 0,
    totalAmount: 1260,
    paymentMethod: 'Cash on Delivery',
    paymentStatus: 'Unpaid',
    orderStatus: 'Confirmed',
    timeline: [],
    createdAt: '2026-11-20T10:00:00.000Z',
    ...overrides,
  };
}

function makeBaseSettings(overrides: Partial<SiteSettings> = {}): SiteSettings {
  return {
    siteName: 'KenaX BD',
    deliveryInsideDhaka: 60,
    deliveryOutsideDhaka: 120,
    deliveryZones: [
      { id: 'inside_dhaka', name: 'Inside Dhaka', charge: 60, deliveryTime: '24-48 Hours', isDefault: true },
      { id: 'sub_dhaka', name: 'Sub-Dhaka / Adjacent Areas', charge: 100, deliveryTime: '48-72 Hours', isDefault: true },
      { id: 'outside_dhaka', name: 'Outside Dhaka', charge: 120, deliveryTime: '2-3 Days', isDefault: true },
    ],
    courierCredentials: {
      steadfastApiKey: 'sf_api_key_99887766',
      steadfastSecretKey: 'sf_secret_key_11223344',
      steadfastWebhookToken: 'wh_token_abc123456',
      pathaoClientId: 'pt_client_556677',
      pathaoClientSecret: 'pt_secret_889900',
      redxAccessToken: 'rx_token_334455',
      carrybeeApiKey: 'cb_key_667788',
      verifications: {
        steadfast: { status: 'success', checkedAt: '2026-11-23T12:00:00.000Z', message: 'Connected' },
      },
      customCouriers: [
        {
          id: 'custom_tiger_express',
          name: 'Tiger Express',
          apiBaseUrl: 'https://api.tigerexpress.example/v1',
          apiKey: 'tg_key_123456',
          secretKey: 'tg_sec_654321',
          trackingUrlPattern: 'https://tigerexpress.example/track/{id}',
          enabled: true,
        },
      ],
      ...((overrides.courierCredentials as any) || {}),
    },
    ...overrides,
  };
}

async function runTests() {
  console.log('1. Testing custom courier registry & loss indicator...');
  const settings = makeBaseSettings({
    courierKhataData: {
      settlements: [],
      claims: [],
      orderLedgerMap: {},
      profiles: {
        steadfast: {
          courierId: 'steadfast',
          starRating: 5,
          alertThreshold: 50000,
          defaultCourierFeeInside: 80, // > 60 customer Inside Dhaka charge -> LOSS!
          defaultCourierFeeSub: 100,
          defaultCourierFeeOutside: 120,
          zoneRates: { inside_dhaka: 80, sub_dhaka: 100, outside_dhaka: 120 },
          codPercentage: 1,
          returnFeePerOrder: 0,
          hubName: '',
          hubAddress: '',
          hubPhone: '',
          privateNote: '',
        },
      },
    },
  });

  const couriers = getAllRegisteredCouriers(settings);
  assert.equal(couriers.some((c) => c.name === 'Tiger Express' && c.isCustom), true);
  assert.equal(makeCustomCourierId('Tiger Express'), 'custom_tiger_express');

  const sfInsideRate = getCourierRateForZone('steadfast', 'inside_dhaka', settings);
  assert.equal(sfInsideRate, 80);
  assert.equal(isCourierRateLossForZone(sfInsideRate, 60), true);
  const lossCheck = hasCourierLossInAnyZone('steadfast', settings.deliveryZones!, settings);
  assert.equal(lossCheck.hasLoss, true);
  assert.equal(lossCheck.lossZones[0].zoneId, 'inside_dhaka');

  // Lowering courier rate clears the loss flag
  assert.equal(isCourierRateLossForZone(55, 60), false);

  console.log('2. Testing unassigned order exclusion & real-only timelines...');
  const unassignedOrder = makeOrder({ id: 'KB-UNASSIGNED', orderStatus: 'Pending' });
  assert.equal(getOrderAssignmentState(unassignedOrder).state, 'unassigned');
  assert.deepEqual(getRealParcelTimeline(unassignedOrder), []);

  const preHandoverOrder = makeOrder({
    id: 'KB-SELECTED',
    courierName: 'SteadFast',
    trackingNumber: '',
    orderStatus: 'Confirmed',
  });
  assert.equal(getOrderAssignmentState(preHandoverOrder).state, 'courier_selected');
  const preTimeline = getRealParcelTimeline(preHandoverOrder);
  assert.equal(preTimeline.length, 1);
  assert.equal(preTimeline[0].key, 'courier_selected');
  // Zero invented courier-journey stages before handover
  assert.equal(preTimeline.some((s) => s.key === 'in_transit' || s.key === 'out_for_delivery'), false);

  const consignedOrder = makeOrder({
    id: 'KB-CONSIGNED',
    courierName: 'SteadFast',
    trackingNumber: 'SF-998877',
    courierStatus: 'in_transit',
    orderStatus: 'In Transit',
    courierBookedAt: '2026-11-22T09:00:00.000Z',
    courierTrackingEvents: [
      { status: 'in_review', labelBn: 'SteadFast-এ বুকিং সম্পন্ন', timestamp: '2026-11-22T09:00:00.000Z', source: 'courier_api' },
      { status: 'in_transit', timestamp: '2026-11-23T11:00:00.000Z', source: 'courier_api' },
    ],
  });
  assert.equal(getOrderAssignmentState(consignedOrder).state, 'consigned');
  const consignedTimeline = getRealParcelTimeline(consignedOrder);
  assert.equal(consignedTimeline.length, 2);
  assert.equal(consignedTimeline[1].isCurrent, true);

  console.log('3. Testing courier recommendation, booking, failure persistence, Retry & bulk booking...');
  const khataSummary = computeCourierKhataSummary([consignedOrder], settings);
  const rec = getRecommendedCourierForOrder(unassignedOrder, khataSummary, settings);
  assert.equal(rec.courierId, 'steadfast'); // verified in Integration

  // Unverified courier is blocked cleanly
  const unverifiedRes = await executeCourierBookingForOrder({
    order: unassignedOrder,
    courierIdOrName: 'pathao',
    settings,
  });
  assert.equal(unverifiedRes.success, false);
  assert.equal(unverifiedRes.blockedUnverified, true);
  assert.deepEqual(unverifiedRes.orderUpdates, {});

  // Verified courier booking failure persists real error without putting order into consigned state
  const failMockFetch = (async () =>
    new Response(JSON.stringify({ success: false, message: 'Recipient phone invalid from SteadFast API' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    })) as typeof fetch;

  const failRes = await executeCourierBookingForOrder({
    order: unassignedOrder,
    courierIdOrName: 'steadfast',
    settings,
    fetchImpl: failMockFetch,
  });
  assert.equal(failRes.success, false);
  assert.equal(failRes.errorReason, 'Recipient phone invalid from SteadFast API');
  assert.equal(failRes.orderUpdates.courierBookingError, 'Recipient phone invalid from SteadFast API');
  assert.equal(failRes.orderUpdates.courierBookingFailedCourier, 'SteadFast');
  assert.equal(failRes.orderUpdates.trackingNumber, undefined);

  // Retry succeeds and saves tracking ID + clears error + generates WhatsApp draft link
  const retryMockFetch = (async () =>
    new Response(
      JSON.stringify({
        success: true,
        trackingCode: 'SF-LIVE-554433',
        consignmentId: '998811',
        courierStatus: 'in_review',
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    )) as typeof fetch;

  const retryOrder: Order = { ...unassignedOrder, ...failRes.orderUpdates };
  const okRes = await executeCourierBookingForOrder({
    order: retryOrder,
    courierIdOrName: 'steadfast',
    settings,
    fetchImpl: retryMockFetch,
  });
  assert.equal(okRes.success, true);
  assert.equal(okRes.trackingNumber, 'SF-LIVE-554433');
  assert.equal(okRes.orderUpdates.courierBookingError, '');
  assert.equal(okRes.orderUpdates.orderStatus, 'In Transit');

  const bookedOrder: Order = { ...retryOrder, ...okRes.orderUpdates };
  const waHref = buildOrderWhatsAppTrackingHref(bookedOrder, settings);
  assert.ok(waHref.startsWith('https://wa.me/8801711223344?text='));
  assert.ok(decodeURIComponent(waHref).includes('SF-LIVE-554433'));

  // Bulk booking of 2 orders produces booked + failed outcome summary
  const bulkOrder1 = makeOrder({ id: 'KB-BULK-1', customerName: 'Karim' });
  const bulkOrder2 = makeOrder({ id: 'KB-BULK-2', customerName: 'Rahim', customerMobile: '01811223344' });
  let bulkCallIndex = 0;
  const bulkMockFetch = (async () => {
    bulkCallIndex += 1;
    if (bulkCallIndex === 1) {
      return new Response(JSON.stringify({ success: true, trackingCode: 'SF-BULK-101', consignmentId: '101', courierStatus: 'in_review' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return new Response(JSON.stringify({ success: false, message: 'Address incomplete for bulk order 2' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as typeof fetch;

  const bulkRes1 = await executeCourierBookingForOrder({ order: bulkOrder1, courierIdOrName: 'steadfast', settings, fetchImpl: bulkMockFetch });
  const bulkRes2 = await executeCourierBookingForOrder({ order: bulkOrder2, courierIdOrName: 'steadfast', settings, fetchImpl: bulkMockFetch });
  assert.equal(bulkRes1.success, true);
  assert.equal(bulkRes1.trackingNumber, 'SF-BULK-101');
  assert.equal(bulkRes2.success, false);
  assert.equal(bulkRes2.errorReason, 'Address incomplete for bulk order 2');

  console.log('4. Testing credential migration & masking helpers...');
  assert.equal(maskCredentialSecret('sk_test_1234567890'), 'sk_t••••7890');
  const migratedSummary = extractMigratedCourierCredentialsSummary(settings);
  assert.equal(migratedSummary.steadfast.apiKeyMasked, 'sf_a••••7766');
  assert.equal(migratedSummary.pathao.clientIdMasked, 'pt_c••••6677');
  assert.equal(migratedSummary.redx.accessTokenMasked, 'rx_t••••4455');
  assert.equal(migratedSummary.carrybee.apiKeyMasked, 'cb_k••••7788');
  assert.equal(isCourierConfiguredInSettings('custom_tiger_express', settings), true);
  assert.equal(getCourierVerificationState('steadfast', settings).status, 'success');

  console.log('4b. Testing live Integration Hub single-source-of-truth status gating...');
  const cleanSettingsNoLegacyVerif = makeBaseSettings({
    courierCredentials: {
      verifications: {},
    } as any,
  });
  const hubConnectedMap = {
    steadfast: {
      id: 'steadfast',
      status: 'connected' as const,
      disconnected: false,
      lastTestedAt: '2026-11-24T10:00:00.000Z',
      lastTestMessageBn: 'SteadFast API সচল আছে।',
    },
    pathao: {
      id: 'pathao',
      status: 'connected' as const,
      disconnected: true,
      lastTestedAt: '2026-11-24T10:00:00.000Z',
    },
  };
  assert.equal(getCourierVerificationState('steadfast', cleanSettingsNoLegacyVerif, hubConnectedMap).status, 'success');
  const disconnectedVer = getCourierVerificationState('pathao', cleanSettingsNoLegacyVerif, hubConnectedMap);
  assert.equal(disconnectedVer.status, 'untested');
  assert.equal(disconnectedVer.message, 'সংযোগ বিচ্ছিন্ন');
  const hubBlockedRes = await executeCourierBookingForOrder({
    order: unassignedOrder,
    courierIdOrName: 'pathao',
    settings: cleanSettingsNoLegacyVerif,
    hubStatusMap: hubConnectedMap,
  });
  assert.equal(hubBlockedRes.success, false);
  assert.equal(hubBlockedRes.blockedUnverified, true);

  console.log('5. Running static UI/code separation, auth, webhook & responsiveness audit across components...');
  const root = process.cwd();
  const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

  const deliveryPage = read('src/components/admin/AdminDelivery.tsx');
  const setupPage = read('src/components/admin/AdminCourierLogisticsSettings.tsx');
  const integrationGroup = read('src/components/admin/integrations/CourierIntegrationsGroup.tsx');
  const integrationTab = read('src/components/admin/AdminIntegrationSettings.tsx');
  const modalPage = read('src/components/admin/orders/CourierSelectorModal.tsx');
  const deliveryCard = read('src/components/admin/orders/detail/OrderDeliveryCard.tsx');
  const bulkBar = read('src/components/admin/orders/OrderBulkActionBar.tsx');
  const serverCode = read('server.ts');

  // Assert 3 sub-tabs removed from Delivery & Couriers
  assert.equal(deliveryPage.includes('সম্পূর্ণ পেজ'), false);
  assert.equal(deliveryPage.includes('১. সেটআপ (জোন ও কুরিয়ার)'), false);
  assert.equal(deliveryPage.includes("assignment.state !== 'unassigned'"), true);
  assert.equal(deliveryPage.includes('getRealParcelTimeline'), true);
  assert.equal(deliveryPage.includes('সব আপডেট করুন'), true);
  assert.equal(deliveryPage.includes('useCourierIntegrationStatus'), true);
  // Assert responsive mobile cards + desktop table on Delivery page & handover scroll wrapper
  assert.equal(deliveryPage.includes('md:hidden'), true);
  assert.equal(deliveryPage.includes('hidden md:block'), true);
  assert.equal(deliveryPage.includes('overflow-x-auto'), true);
  // Assert COD money totals removed from Tracking view
  assert.equal(deliveryPage.includes('codPendingTotalAmount'), false);
  assert.equal(deliveryPage.includes('cod_pending'), false);

  // Assert no credential inputs or quick-select chips in Delivery Setup
  assert.equal(setupPage.includes('Paperfly'), false);
  assert.equal(setupPage.includes('Sundarban'), false);
  assert.equal(/['">]eCourier['"<]/.test(setupPage), false);
  assert.equal(setupPage.includes('steadfastApiKey'), false);
  assert.equal(setupPage.includes('Integration-এ যান'), true);
  assert.equal(setupPage.includes('এই জোনে লোকসান'), true);
  assert.equal(setupPage.includes('useCourierIntegrationStatus'), true);

  // Assert Integration tab wires CourierIntegrationsGroup with credentials, tests, disconnect, custom add, webhook test/logs, OWNER ACTION REQUIRED & responsive grid
  assert.equal(integrationTab.includes('CourierIntegrationsGroup'), true);
  assert.equal(integrationGroup.includes('কুরিয়ার ইন্টিগ্রেশন'), true);
  assert.equal(integrationGroup.includes('সংযোগ পরীক্ষা'), true);
  assert.equal(integrationGroup.includes('বিচ্ছিন্ন'), true);
  assert.equal(integrationGroup.includes('আরেকটি কুরিয়ার যোগ করুন'), true);
  assert.equal(integrationGroup.includes('টেস্ট ইভেন্ট (নমুনা)'), true);
  assert.equal(integrationGroup.includes('OWNER ACTION REQUIRED'), true);
  assert.equal(integrationGroup.includes('lg:grid-cols-2'), true);

  // Assert server courier endpoints are staff-protected & webhook reports OWNER ACTION REQUIRED on mismatch
  assert.equal(serverCode.includes('app.post("/api/courier/create-consignment", requireAuthenticatedStaff'), true);
  assert.equal(serverCode.includes('app.post("/api/courier/status-check", requireAuthenticatedStaff'), true);
  assert.equal(serverCode.includes('app.get("/api/courier/webhook-logs", requireAuthenticatedStaff'), true);
  assert.equal(serverCode.includes('app.post("/api/courier/webhook-test", requireAuthenticatedStaff'), true);
  assert.equal(serverCode.includes('OWNER ACTION REQUIRED'), true);

  // Assert Orders booking, custom couriers, Retry (single + bulk), responsive dialog, and bulk button
  assert.equal(modalPage.includes('প্রস্তাবিত'), true);
  assert.equal(modalPage.includes('WhatsApp-এ ট্র্যাকিং খসড়া পাঠান'), true);
  assert.equal(modalPage.includes('পুনরায় চেষ্টা করুন'), true);
  assert.equal(modalPage.includes('ব্যর্থগুলো পুনরায় চেষ্টা করুন'), true);
  assert.equal(modalPage.includes('useCourierIntegrationStatus'), true);
  assert.equal(modalPage.includes('max-h-[92vh]'), true);
  assert.equal(deliveryCard.includes('কুরিয়ারে বুকিং'), true);
  assert.equal(deliveryCard.includes('পুনরায় চেষ্টা করুন'), true);
  assert.equal(deliveryCard.includes('useCourierIntegrationStatus'), true);
  assert.equal(bulkBar.includes('কুরিয়ারে বুকিং'), true);

  console.log('ALL DELIVERY & COURIERS FIX TESTS PASSED.');
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
