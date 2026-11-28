import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  TRACKING_STEPS_V1,
  resolveOrderTrackingProgress,
  extractOrderCourierTracking,
  formatRealBanglaDateTime,
  toBanglaDigits,
} from '../src/lib/trackOrderV1Helpers.ts';

async function runTrackOrderV1Tests() {
  console.log('1. Testing exact 4-step labels & order...');
  assert.deepEqual(
    TRACKING_STEPS_V1.map((s) => s.labelBn),
    [
      'অর্ডার করা হয়েছে',
      'নিশ্চিত করা হয়েছে',
      'কুরিয়ারে পাঠানো হয়েছে',
      'ডেলিভারি সম্পন্ন',
    ]
  );

  console.log('2. Testing normal status-to-4-step progression & real-only timestamps...');
  const pendingOrder: any = {
    id: 'KB-404501',
    orderStatus: 'Pending',
    createdAt: '2026-11-24T09:30:00.000Z',
  };
  const pendingProgress = resolveOrderTrackingProgress(pendingOrder);
  assert.equal(pendingProgress.specialState, null);
  assert.equal(pendingProgress.currentStepIndex, 0);
  assert.equal(pendingProgress.isCompleted, false);
  assert.equal(pendingProgress.stepTimestamps.ordered, '2026-11-24T09:30:00.000Z');
  assert.equal(pendingProgress.stepTimestamps.confirmed, undefined);
  assert.equal(pendingProgress.stepTimestamps.shipped, undefined);
  assert.equal(pendingProgress.stepTimestamps.delivered, undefined);

  const confirmedOrder: any = {
    id: 'KB-404502',
    orderStatus: 'Packed',
    createdAt: '2026-11-24T09:30:00.000Z',
    confirmedAt: '2026-11-24T10:15:00.000Z',
  };
  const confirmedProgress = resolveOrderTrackingProgress(confirmedOrder);
  assert.equal(confirmedProgress.specialState, null);
  assert.equal(confirmedProgress.currentStepIndex, 1);
  assert.equal(confirmedProgress.stepTimestamps.confirmed, '2026-11-24T10:15:00.000Z');
  assert.equal(confirmedProgress.stepTimestamps.shipped, undefined);

  const shippedOrder: any = {
    id: 'KB-404503',
    orderStatus: 'Out for Delivery',
    createdAt: '2026-11-24T09:30:00.000Z',
    timeline: [
      { status: 'Confirmed', timestamp: '2026-11-24T10:00:00.000Z' },
      { status: 'Shipped', timestamp: '2026-11-24T14:00:00.000Z' },
    ],
  };
  const shippedProgress = resolveOrderTrackingProgress(shippedOrder);
  assert.equal(shippedProgress.specialState, null);
  assert.equal(shippedProgress.currentStepIndex, 2);
  assert.equal(shippedProgress.stepTimestamps.confirmed, '2026-11-24T10:00:00.000Z');
  assert.equal(shippedProgress.stepTimestamps.shipped, '2026-11-24T14:00:00.000Z');
  assert.equal(shippedProgress.stepTimestamps.delivered, undefined);

  const deliveredOrder: any = {
    id: 'KB-404504',
    orderStatus: 'Delivered',
    createdAt: '2026-11-24T09:30:00.000Z',
    deliveredAt: '2026-11-25T11:20:00.000Z',
  };
  const deliveredProgress = resolveOrderTrackingProgress(deliveredOrder);
  assert.equal(deliveredProgress.specialState, null);
  assert.equal(deliveredProgress.currentStepIndex, 3);
  assert.equal(deliveredProgress.isCompleted, true);
  assert.equal(deliveredProgress.stepTimestamps.delivered, '2026-11-25T11:20:00.000Z');
  // Never invent confirmed/shipped dates when absent on order
  assert.equal(deliveredProgress.stepTimestamps.confirmed, undefined);
  assert.equal(deliveredProgress.stepTimestamps.shipped, undefined);

  console.log('3. Testing special states replacing the stepper...');
  const cancelled = resolveOrderTrackingProgress({ id: 'KB-1', orderStatus: 'Cancelled' } as any);
  assert.deepEqual(cancelled.specialState, {
    kind: 'cancelled',
    messageBn: 'এই অর্ডারটি বাতিল করা হয়েছে',
  });

  const failedDelivery = resolveOrderTrackingProgress({
    id: 'KB-2',
    orderStatus: 'Delivery Failed',
  } as any);
  assert.deepEqual(failedDelivery.specialState, {
    kind: 'delivery_failed',
    messageBn: 'ডেলিভারি চেষ্টা ব্যর্থ হয়েছে — আমরা আবার চেষ্টা করছি / আপনার সঙ্গে যোগাযোগ করা হবে',
  });

  const returned = resolveOrderTrackingProgress({ id: 'KB-3', orderStatus: 'Returned' } as any);
  assert.deepEqual(returned.specialState, {
    kind: 'returned',
    messageBn: 'এই অর্ডারটি ফেরত এসেছে',
  });

  console.log('4. Testing courier tracking extraction & Bangla formatting...');
  const extracted = extractOrderCourierTracking({
    id: 'KB-404505',
    courierName: 'SteadFast',
    trackingNumber: 'SF-998877',
  } as any);
  assert.deepEqual(extracted, { courierName: 'SteadFast', trackingCode: 'SF-998877' });
  assert.equal(formatRealBanglaDateTime('not-a-date'), '');
  assert.equal(toBanglaDigits('12345'), '১২৩৪৫');

  console.log('5. Verifying TrackOrderView & App.tsx V1 requirements statically...');
  const root = process.cwd();
  const appSrc = fs.readFileSync(path.join(root, 'src/App.tsx'), 'utf-8');
  const trackSrc = fs.readFileSync(path.join(root, 'src/components/TrackOrderView.tsx'), 'utf-8');

  // Footer hidden ONLY on track page
  assert.ok(appSrc.includes("{currentView !== 'track' && ("), 'Footer must be hidden on track view');
  assert.ok(appSrc.includes('siteSettings={siteSettings}'), 'siteSettings passed to TrackOrderView');

  // Responsive horizontal desktop stepper + vertical mobile timeline
  assert.ok(trackSrc.includes('data-testid="stepper-desktop"'));
  assert.ok(trackSrc.includes('data-testid="stepper-mobile"'));
  assert.ok(trackSrc.includes('hidden sm:block'));
  assert.ok(trackSrc.includes('sm:hidden'));

  // Exact V1 copy & palette
  assert.ok(trackSrc.includes('#FFF9EC'));
  assert.ok(trackSrc.includes('#0F766E'));
  assert.ok(trackSrc.includes('#F2A007'));
  assert.ok(trackSrc.includes('ট্র্যাক করুন'));
  assert.ok(trackSrc.includes('শেষ ট্র্যাক করা অর্ডার:'));
  assert.ok(trackSrc.includes('এই তথ্য দিয়ে কোনো অর্ডার পাওয়া যায়নি'));
  assert.ok(!trackSrc.includes('8801700123456'), 'Legacy fake phone fallback must be removed');
  assert.ok(!trackSrc.includes('window.alert'), 'Must never use browser alert()');

  // Lookup logic unchanged
  assert.ok(trackSrc.includes('trackOrderViaServer'));
  assert.ok(trackSrc.includes('fetchSingleOrderFromDB'));
  assert.ok(trackSrc.includes('isOrderMatchingTrackingPhone'));

  console.log('ALL ORDER TRACKING V1 TESTS PASSED.');
}

runTrackOrderV1Tests().catch((err) => {
  console.error(err);
  process.exit(1);
});
