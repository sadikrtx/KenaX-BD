import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { Order, SiteSettings } from '../src/types';
import {
  SINGLE_COURIER_REGISTRY,
  computeCourierKhataSummary,
  getAllRegisteredCouriers,
  getConnectedCourierIds,
  getConnectedParcelTrackingCourierNames,
  getCourierKhataStoredData,
  getCourierRateForZone,
  isCourierConnectedInHub,
  type CourierHubStatusMap,
} from '../src/utils/deliveryZoneHelper';

function makeOrder(overrides: Partial<Order> = {}): Order {
  return {
    id: 'KB-2001',
    customerId: 'c1',
    customerName: 'Nadia Rahman',
    customerMobile: '01711223344',
    customerEmail: 'nadia@example.com',
    division: 'Dhaka',
    district: 'Dhaka',
    upazila: 'Mirpur',
    fullAddress: 'House 7, Mirpur 10, Dhaka',
    items: [],
    subtotal: 1500,
    deliveryCharge: 60,
    discount: 0,
    totalAmount: 1560,
    paymentMethod: 'Cash on Delivery',
    paymentStatus: 'Unpaid',
    orderStatus: 'Delivered',
    courierName: 'SteadFast',
    trackingNumber: 'SF-10001',
    timeline: [],
    createdAt: '2026-11-26T09:00:00.000Z',
    ...overrides,
  };
}

function makeSettingsWithSavedCourierData(): SiteSettings {
  return {
    siteName: 'KenaX BD',
    deliveryInsideDhaka: 60,
    deliveryOutsideDhaka: 120,
    deliveryZones: [
      { id: 'inside_dhaka', name: 'Inside Dhaka', charge: 60, deliveryTime: '24-48 Hours', isDefault: true },
      { id: 'sub_dhaka', name: 'Sub-Dhaka', charge: 100, deliveryTime: '48-72 Hours', isDefault: true },
      { id: 'outside_dhaka', name: 'Outside Dhaka', charge: 120, deliveryTime: '2-3 Days', isDefault: true },
    ],
    courierCredentials: {
      verifications: {},
    } as any,
    courierKhataData: {
      settlements: [
        {
          id: 'stl-sf-1',
          courierId: 'steadfast',
          courierName: 'SteadFast',
          amount: 500,
          grossAmount: 600,
          courierFeeDeducted: 60,
          codFeeDeducted: 6,
          method: 'ব্যাংক',
          referenceTrxId: 'SF-TRX-1',
          date: '2026-11-26T10:00:00.000Z',
          createdAt: '2026-11-26T10:00:00.000Z',
          orderIds: ['KB-SF-OLD'],
        },
        {
          id: 'stl-pt-1',
          courierId: 'pathao',
          courierName: 'Pathao',
          amount: 900,
          grossAmount: 1000,
          courierFeeDeducted: 55,
          codFeeDeducted: 10,
          method: 'ব্যাংক',
          referenceTrxId: 'PT-TRX-1',
          date: '2026-11-26T11:00:00.000Z',
          createdAt: '2026-11-26T11:00:00.000Z',
          orderIds: ['KB-PT-OLD'],
        },
      ],
      claims: [
        {
          id: 'clm-sf-1',
          courierId: 'steadfast',
          courierName: 'SteadFast',
          orderId: 'KB-SF-CLM',
          trackingId: 'SF-C1',
          customerName: 'A',
          claimType: 'হারানো পার্সেল',
          claimAmount: 400,
          status: 'দাবি করা হয়েছে',
          createdAt: '2026-11-26T12:00:00.000Z',
        },
        {
          id: 'clm-pt-1',
          courierId: 'pathao',
          courierName: 'Pathao',
          orderId: 'KB-PT-CLM',
          trackingId: 'PT-C1',
          customerName: 'B',
          claimType: 'ক্ষতিগ্রস্ত পার্সেল',
          claimAmount: 750,
          status: 'দাবি করা হয়েছে',
          createdAt: '2026-11-26T12:30:00.000Z',
        },
      ],
      orderLedgerMap: {},
      profiles: {
        steadfast: {
          courierId: 'steadfast',
          starRating: 5,
          alertThreshold: 50000,
          defaultCourierFeeInside: 60,
          defaultCourierFeeSub: 100,
          defaultCourierFeeOutside: 120,
          zoneRates: { inside_dhaka: 60, sub_dhaka: 100, outside_dhaka: 120 },
          codPercentage: 1,
          returnFeePerOrder: 0,
          hubName: 'SteadFast Mirpur Hub',
          hubAddress: 'Mirpur 10',
          hubPhone: '01700000001',
          privateNote: 'Primary courier',
        },
        pathao: {
          courierId: 'pathao',
          starRating: 4,
          alertThreshold: 40000,
          defaultCourierFeeInside: 55,
          defaultCourierFeeSub: 95,
          defaultCourierFeeOutside: 115,
          zoneRates: { inside_dhaka: 55, sub_dhaka: 95, outside_dhaka: 115 },
          codPercentage: 1,
          returnFeePerOrder: 20,
          hubName: 'Pathao Gulshan Hub',
          hubAddress: 'Gulshan 1',
          hubPhone: '01700000002',
          privateNote: 'Saved Pathao private note',
        },
      },
    },
  };
}

function runTests() {
  const settings = makeSettingsWithSavedCourierData();
  const orders: Order[] = [
    makeOrder({ id: 'KB-SF-1', courierName: 'SteadFast', trackingNumber: 'SF-1', totalAmount: 1060 }),
    makeOrder({ id: 'KB-PT-1', courierName: 'Pathao', trackingNumber: 'PT-1', totalAmount: 2060 }),
    makeOrder({ id: 'KB-RX-1', courierName: 'RedX', trackingNumber: 'RX-1', totalAmount: 1560 }),
    makeOrder({ id: 'KB-CB-1', courierName: 'Carrybee', trackingNumber: 'CB-1', totalAmount: 1260 }),
  ];

  // State 1: ONLY SteadFast connected (matches production report)
  const onlySteadFastHub: CourierHubStatusMap = {
    steadfast: { status: 'connected', disconnected: false },
    pathao: { status: 'not_connected', disconnected: false },
    redx: { status: 'not_connected', disconnected: false },
    carrybee: { status: 'not_connected', disconnected: false },
  };

  console.log('1. Testing single-source-of-truth connection check (only SteadFast connected)...');
  assert.equal(isCourierConnectedInHub('steadfast', settings, onlySteadFastHub), true);
  assert.equal(isCourierConnectedInHub('pathao', settings, onlySteadFastHub), false);
  assert.equal(isCourierConnectedInHub('redx', settings, onlySteadFastHub), false);
  assert.equal(isCourierConnectedInHub('carrybee', settings, onlySteadFastHub), false);

  const connectedIds1 = getConnectedCourierIds(SINGLE_COURIER_REGISTRY, settings, onlySteadFastHub);
  assert.deepEqual(Array.from(connectedIds1), ['steadfast']);

  console.log('2. Testing Parcel Tracking courier filter lists ONLY connected couriers...');
  const registered = getAllRegisteredCouriers(settings);
  const trackingFilter1 = getConnectedParcelTrackingCourierNames(registered, settings, onlySteadFastHub);
  assert.deepEqual(trackingFilter1, ['SteadFast']);

  console.log('3. Testing Courier Khata hides unconnected couriers from cards, totals, settlements & claims...');
  const khata1 = computeCourierKhataSummary(orders, settings, new Date('2026-11-27T12:00:00.000Z').getTime(), {
    connectedCourierIds: connectedIds1,
  });
  assert.deepEqual(
    khata1.courierList.map((c) => c.courierId),
    ['steadfast']
  );
  assert.equal(khata1.courierList.some((c) => c.courierId === 'pathao'), false);
  assert.equal(khata1.courierList.some((c) => c.courierId === 'redx'), false);
  assert.equal(khata1.courierList.some((c) => c.courierId === 'carrybee'), false);

  // Totals must equal SteadFast ONLY (never Pathao/RedX/Carrybee)
  assert.equal(khata1.totalNetReceivableAllCouriers, khata1.couriers.steadfast.netReceivableNow);
  assert.equal(khata1.totalGrossHeldAllCouriers, khata1.couriers.steadfast.grossHeldUnsettled);
  assert.equal(khata1.totalSettledAllTimeAllCouriers, khata1.couriers.steadfast.totalSettledAllTime);
  assert.equal(khata1.totalDeductionsAllTimeAllCouriers, khata1.couriers.steadfast.totalDeductionsAllTime);
  assert.deepEqual(
    khata1.allEnrichedOrders.map((o) => o.courierId),
    ['steadfast']
  );
  assert.deepEqual(
    khata1.allSettlements.map((s) => s.courierId),
    ['steadfast']
  );
  assert.deepEqual(
    khata1.claims.map((c) => c.courierId),
    ['steadfast']
  );

  // Unconnected Pathao's saved data MUST remain completely untouched in storage
  const storedBeforeReconnect = getCourierKhataStoredData(settings);
  assert.equal(storedBeforeReconnect.profiles.pathao.defaultCourierFeeInside, 55);
  assert.equal(storedBeforeReconnect.profiles.pathao.hubName, 'Pathao Gulshan Hub');
  assert.equal(storedBeforeReconnect.profiles.pathao.privateNote, 'Saved Pathao private note');
  assert.equal(getCourierRateForZone('pathao', 'inside_dhaka', settings), 55);

  console.log('4. Testing connecting Pathao restores full card, Khata & tracking filter with saved data intact...');
  const steadfastAndPathaoHub: CourierHubStatusMap = {
    ...onlySteadFastHub,
    pathao: { status: 'connected', disconnected: false },
  };
  const connectedIds2 = getConnectedCourierIds(SINGLE_COURIER_REGISTRY, settings, steadfastAndPathaoHub);
  assert.deepEqual(Array.from(connectedIds2), ['steadfast', 'pathao']);

  const trackingFilter2 = getConnectedParcelTrackingCourierNames(registered, settings, steadfastAndPathaoHub);
  assert.deepEqual(trackingFilter2, ['SteadFast', 'Pathao']);

  const khata2 = computeCourierKhataSummary(orders, settings, new Date('2026-11-27T12:00:00.000Z').getTime(), {
    connectedCourierIds: connectedIds2,
  });
  assert.deepEqual(
    khata2.courierList.map((c) => c.courierId),
    ['steadfast', 'pathao']
  );
  const restoredPathao = khata2.courierList.find((c) => c.courierId === 'pathao')!;
  assert.equal(restoredPathao.profile.defaultCourierFeeInside, 55);
  assert.equal(restoredPathao.profile.hubName, 'Pathao Gulshan Hub');
  assert.equal(restoredPathao.profile.privateNote, 'Saved Pathao private note');
  assert.equal(
    khata2.totalNetReceivableAllCouriers,
    khata2.couriers.steadfast.netReceivableNow + khata2.couriers.pathao.netReceivableNow
  );
  assert.equal(khata2.allSettlements.length, 2);
  assert.equal(khata2.claims.length, 2);

  console.log('5. Testing disconnecting Pathao gates it again without deleting stored data...');
  const pathaoDisconnectedHub: CourierHubStatusMap = {
    ...steadfastAndPathaoHub,
    pathao: { status: 'connected', disconnected: true },
  };
  const connectedIds3 = getConnectedCourierIds(SINGLE_COURIER_REGISTRY, settings, pathaoDisconnectedHub);
  assert.deepEqual(Array.from(connectedIds3), ['steadfast']);
  assert.deepEqual(
    getConnectedParcelTrackingCourierNames(registered, settings, pathaoDisconnectedHub),
    ['SteadFast']
  );
  const khata3 = computeCourierKhataSummary(orders, settings, new Date('2026-11-27T12:00:00.000Z').getTime(), {
    connectedCourierIds: connectedIds3,
  });
  assert.deepEqual(
    khata3.courierList.map((c) => c.courierId),
    ['steadfast']
  );
  // Stored Pathao data still intact
  assert.equal(getCourierKhataStoredData(settings).profiles.pathao.hubName, 'Pathao Gulshan Hub');
  assert.equal(getCourierRateForZone('pathao', 'inside_dhaka', settings), 55);

  console.log('6. Testing zero-connected edge case...');
  const noneConnectedHub: CourierHubStatusMap = {
    steadfast: { status: 'not_connected', disconnected: false },
    pathao: { status: 'not_connected', disconnected: false },
    redx: { status: 'not_connected', disconnected: false },
    carrybee: { status: 'not_connected', disconnected: false },
  };
  const khataEmpty = computeCourierKhataSummary(orders, settings, Date.now(), {
    connectedCourierIds: getConnectedCourierIds(SINGLE_COURIER_REGISTRY, settings, noneConnectedHub),
  });
  assert.deepEqual(khataEmpty.courierList, []);
  assert.equal(khataEmpty.totalNetReceivableAllCouriers, 0);
  assert.deepEqual(khataEmpty.recommendedCourierByZone, {});

  console.log('7. Static verification of Delivery, Parcel Tracking, and Courier Khata UI gating...');
  const root = process.cwd();
  const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

  const deliverySetupSrc = read('src/components/admin/AdminCourierLogisticsSettings.tsx');
  const deliveryPageSrc = read('src/components/admin/AdminDelivery.tsx');
  const khataPageSrc = read('src/components/admin/AdminCourierKhata.tsx');

  // Delivery setup: connected card vs unconnected slim row ONLY
  assert.equal(deliverySetupSrc.includes('isCourierConnectedInHub'), true);
  assert.equal(deliverySetupSrc.includes('connected-courier-card-'), true);
  assert.equal(deliverySetupSrc.includes('unconnected-courier-row-'), true);
  assert.equal(deliverySetupSrc.includes('unconnected-courier-connect-'), true);
  assert.equal(deliverySetupSrc.includes('সংযোগ বাকি'), true);
  assert.equal(deliverySetupSrc.includes('সংযুক্ত করুন'), true);
  // Verify slim row section does NOT contain rate editor, zone rates, loss chip, or delete button
  const slimRowSectionStart = deliverySetupSrc.indexOf('unconnectedCouriers.length > 0');
  const slimRowSectionEnd = deliverySetupSrc.indexOf('Card 3: Zone Default Courier Suggestion');
  assert.ok(slimRowSectionStart > 0 && slimRowSectionEnd > slimRowSectionStart);
  const slimRowBlock = deliverySetupSrc.slice(slimRowSectionStart, slimRowSectionEnd);
  assert.equal(slimRowBlock.includes('courier-rate-edit-'), false);
  assert.equal(slimRowBlock.includes('courier-rate-readonly-'), false);
  assert.equal(slimRowBlock.includes('এই জোনে লোকসান'), false);
  assert.equal(slimRowBlock.includes('handleDeleteCustomCourier'), false);

  // Parcel Tracking: uses connected-only filter helper & resets filter on disconnect
  assert.equal(deliveryPageSrc.includes('getConnectedParcelTrackingCourierNames'), true);
  assert.equal(deliveryPageSrc.includes("setCourierFilter('All')"), true);

  // Courier Khata: connected to useCourierIntegrationStatus & gates cards, filter pills, modals & dropdowns
  assert.equal(khataPageSrc.includes('useCourierIntegrationStatus'), true);
  assert.equal(khataPageSrc.includes('isCourierConnectedInHub'), true);
  assert.equal(khataPageSrc.includes('{ connectedCourierIds }'), true);
  assert.equal(khataPageSrc.includes('khata-no-connected-couriers'), true);
  // Hardcoded 4-courier filter pills removed
  assert.equal(khataPageSrc.includes("{ id: 'pathao', label: 'Pathao' }"), false);
  assert.equal(khataPageSrc.includes("{ id: 'redx', label: 'RedX' }"), false);
  assert.equal(khataPageSrc.includes("{ id: 'carrybee', label: 'Carrybee' }"), false);

  console.log('ALL COURIER INTEGRATION GATING TESTS PASSED.');
}

runTests();
