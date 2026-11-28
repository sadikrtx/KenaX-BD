import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  INITIAL_MASTER_PAYMENT_OPTIONS,
  RETIRED_LP_PAYMENT_SETTINGS_KEYS,
  patchMasterPaymentOptions,
  resolveMasterPaymentOptions,
  resolveSurfacePaymentOptions,
} from '../src/utils/paymentOptionsMaster.ts';
import { sanitizeSiteSettings } from '../src/utils/sanitizeSiteSettings.ts';
import {
  getDefaultLandingPageDraft,
  resolveLandingPagePaymentMethods,
} from '../src/lib/landingPageHelpers.ts';
import { DEFAULT_PAYMENT_GATEWAYS } from '../src/data/initialSettings.ts';
import type { SiteSettings } from '../src/types/index.ts';

function makeSettings(overrides: Partial<SiteSettings> = {}): SiteSettings {
  return sanitizeSiteSettings({
    siteName: 'KenaX BD',
    paymentGateways: DEFAULT_PAYMENT_GATEWAYS,
    ...overrides,
  });
}

function runTests() {
  console.log('=== UNIFIED MASTER PAYMENT OPTIONS TESTS ===');

  // 1. Initial unified state: all 3 options ON, legacy lpEnable* keys ignored
  const defaultResolved = resolveMasterPaymentOptions({} as SiteSettings);
  assert.deepEqual(defaultResolved, INITIAL_MASTER_PAYMENT_OPTIONS);
  assert.equal(defaultResolved.enableCod, true);
  assert.equal(defaultResolved.enableDeliveryOnlyPayment, true);
  assert.equal(defaultResolved.enableFullPayment, true);

  const legacyPolluted = {
    enableCod: true,
    enableDeliveryOnlyPayment: true,
    enableFullPayment: true,
    lpEnableCod: false,
    lpEnableDeliveryAdvance: false,
    lpEnableFullAdvance: false,
  } as any;
  const ignoredLegacy = resolveMasterPaymentOptions(legacyPolluted);
  assert.deepEqual(
    ignoredLegacy,
    {
      enableCod: true,
      enableDeliveryOnlyPayment: true,
      enableFullPayment: true,
    },
    'Legacy lpEnable* overrides must be completely ignored'
  );

  // Explicit false on master fields must be respected
  const explicitOff = resolveMasterPaymentOptions({
    enableCod: false,
    enableDeliveryOnlyPayment: true,
    enableFullPayment: false,
  });
  assert.deepEqual(explicitOff, {
    enableCod: false,
    enableDeliveryOnlyPayment: true,
    enableFullPayment: false,
  });
  console.log('PASS 1: Master resolution defaults (all 3 ON) & legacy override ignore verified');

  // 2. patchMasterPaymentOptions updates single master keys and strips retired lpEnable* keys
  const patched = patchMasterPaymentOptions(legacyPolluted, {
    enableDeliveryOnlyPayment: false,
  });
  assert.equal(patched.enableCod, true);
  assert.equal(patched.enableDeliveryOnlyPayment, false);
  assert.equal(patched.enableFullPayment, true);
  for (const retiredKey of RETIRED_LP_PAYMENT_SETTINGS_KEYS) {
    assert.equal(retiredKey in patched, false, `Retired key ${retiredKey} must be stripped`);
  }
  console.log('PASS 2: patchMasterPaymentOptions updates unified fields and strips retired keys');

  // 3. sanitizeSiteSettings preserves master fields & scrubs retired lpEnable* keys
  const sanitized = sanitizeSiteSettings({
    enableCod: true,
    enableDeliveryOnlyPayment: false,
    enableFullPayment: true,
    lpEnableCod: false,
    lpEnableDeliveryAdvance: false,
    lpEnableFullAdvance: false,
  });
  assert.equal(sanitized.enableCod, true);
  assert.equal(sanitized.enableDeliveryOnlyPayment, false);
  assert.equal(sanitized.enableFullPayment, true);
  for (const retiredKey of RETIRED_LP_PAYMENT_SETTINGS_KEYS) {
    assert.equal(retiredKey in (sanitized as any), false, `sanitizeSiteSettings must strip ${retiredKey}`);
  }
  console.log('PASS 3: sanitizeSiteSettings scrubs retired lpEnable* keys and preserves master toggles');

  // 4. Checkout & Landing Pages obey the exact same master setting
  const allOnSettings = makeSettings({
    enableCod: true,
    enableDeliveryOnlyPayment: true,
    enableFullPayment: true,
  });
  const checkoutAllOn = resolveSurfacePaymentOptions(allOnSettings);
  assert.deepEqual(checkoutAllOn.allowedTypes, ['cod', 'delivery_only', 'full']);

  const lpDraft = getDefaultLandingPageDraft({
    name: 'Master Payment Test LP',
    slug: 'master-payment-test-lp',
    productSource: 'standalone',
    standaloneProduct: {
      name: 'Test Item',
      photos: ['https://example.com/item.jpg'],
      price: 1000,
    },
  });
  assert.equal(
    lpDraft.payment?.mode,
    'store_gateways',
    'New landing pages default to store_gateways (all active master options)'
  );

  const lpAllOn = resolveLandingPagePaymentMethods(lpDraft, allOnSettings, {
    enabled: true,
    methods: [],
  });
  assert.equal(lpAllOn.codEnabled, true);
  assert.equal(lpAllOn.deliveryOnlyEnabled, true);
  assert.equal(lpAllOn.fullEnabled, true);
  assert.ok(lpAllOn.gateways.length > 0, 'Active store gateways exposed on landing page');

  // Turning OFF delivery_only disables it on BOTH checkout & landing pages
  const noDeliverySettings = makeSettings({
    enableCod: true,
    enableDeliveryOnlyPayment: false,
    enableFullPayment: true,
  });
  const checkoutNoDel = resolveSurfacePaymentOptions(noDeliverySettings);
  const lpNoDel = resolveLandingPagePaymentMethods(lpDraft, noDeliverySettings);
  assert.deepEqual(checkoutNoDel.allowedTypes, ['cod', 'full']);
  assert.equal(lpNoDel.codEnabled, true);
  assert.equal(lpNoDel.deliveryOnlyEnabled, false);
  assert.equal(lpNoDel.fullEnabled, true);

  // Turning OFF COD disables COD on BOTH checkout & landing pages (even if page says cod_only!)
  const noCodSettings = makeSettings({
    enableCod: false,
    enableDeliveryOnlyPayment: true,
    enableFullPayment: true,
  });
  const checkoutNoCod = resolveSurfacePaymentOptions(noCodSettings);
  const lpNoCodStore = resolveLandingPagePaymentMethods(lpDraft, noCodSettings);
  const lpCodOnlyPage = {
    ...lpDraft,
    payment: { ...lpDraft.payment!, mode: 'cod_only' as const },
  };
  const lpNoCodNarrowed = resolveLandingPagePaymentMethods(lpCodOnlyPage, noCodSettings);
  assert.deepEqual(checkoutNoCod.allowedTypes, ['delivery_only', 'full']);
  assert.equal(lpNoCodStore.codEnabled, false);
  assert.equal(lpNoCodStore.deliveryOnlyEnabled, true);
  assert.equal(lpNoCodStore.fullEnabled, true);
  assert.equal(
    lpNoCodNarrowed.codEnabled,
    false,
    'Per-page cod_only MUST NOT re-enable COD when master enableCod is false'
  );
  assert.equal(lpNoCodNarrowed.deliveryOnlyEnabled, false);
  assert.equal(lpNoCodNarrowed.fullEnabled, false);

  // Turning OFF all 3 leaves 0 options on both surfaces
  const allOffSettings = makeSettings({
    enableCod: false,
    enableDeliveryOnlyPayment: false,
    enableFullPayment: false,
  });
  const checkoutAllOff = resolveSurfacePaymentOptions(allOffSettings);
  const lpAllOff = resolveLandingPagePaymentMethods(lpDraft, allOffSettings);
  assert.deepEqual(checkoutAllOff.allowedTypes, []);
  assert.equal(lpAllOff.codEnabled, false);
  assert.equal(lpAllOff.deliveryOnlyEnabled, false);
  assert.equal(lpAllOff.fullEnabled, false);

  // Order protection enforcement still works on top of master settings
  const protDelivery = resolveSurfacePaymentOptions(allOnSettings, {
    protectionRestrictedAction: 'advance_delivery',
  });
  assert.equal(protDelivery.codAllowed, false);
  assert.equal(protDelivery.deliveryOnlyAllowed, true);
  const protFull = resolveSurfacePaymentOptions(allOnSettings, {
    protectionRestrictedAction: 'advance_full',
  });
  assert.equal(protFull.codAllowed, false);
  assert.equal(protFull.deliveryOnlyAllowed, false);
  assert.equal(protFull.fullAllowed, true);
  console.log('PASS 4: Surface parity across Checkout & Landing Pages + Order Protection verified');

  // 5. UI & source invariants
  const gatewaysSrc = fs.readFileSync(
    path.resolve('src/components/admin/AdminPaymentGateways.tsx'),
    'utf8'
  );
  const advanceSrc = fs.readFileSync(
    path.resolve('src/components/admin/AdminDeliveryAdvance.tsx'),
    'utf8'
  );
  const checkoutSrc = fs.readFileSync(
    path.resolve('src/components/CheckoutModal.tsx'),
    'utf8'
  );
  const landingSrc = fs.readFileSync(
    path.resolve('src/components/ProductLandingPageView.tsx'),
    'utf8'
  );

  // Exact card title in Payment Gateways
  assert.ok(
    gatewaysSrc.includes('পেমেন্ট অপশন (চেকআউট ও ল্যান্ডিং পেজ)'),
    'AdminPaymentGateways must show exact retitled card header'
  );
  assert.ok(
    !gatewaysSrc.includes('চেকআউটে উপলব্ধ পেমেন্ট অপশন'),
    'Old Checkout-only card header must be removed from AdminPaymentGateways'
  );

  // Exact button & settings title + single scope line in Advance Payments
  assert.ok(
    advanceSrc.includes('পেমেন্ট অপশন সেটিংস'),
    'AdminDeliveryAdvance must use "পেমেন্ট অপশন সেটিংস" button & heading'
  );
  assert.ok(
    advanceSrc.includes('এই সেটিংস চেকআউট ও ল্যান্ডিং পেজ — দুটোতেই প্রযোজ্য।'),
    'AdminDeliveryAdvance must display the exact single scope line'
  );
  assert.ok(
    !advanceSrc.includes('ল্যান্ডিং পেজ পেমেন্ট ও অগ্রিম সেটিংস') &&
      !advanceSrc.includes('ল্যান্ডিং পেজ পেমেন্ট সেটিংস'),
    'Old separate landing-page settings title must be removed from AdminDeliveryAdvance'
  );
  assert.ok(
    !advanceSrc.includes('lpEnable'),
    'AdminDeliveryAdvance must not reference retired lpEnable* keys'
  );
  assert.ok(
    advanceSrc.includes('resolveMasterPaymentOptions') &&
      advanceSrc.includes('patchMasterPaymentOptions'),
    'AdminDeliveryAdvance must bind directly to the master payment options helper'
  );

  // CheckoutModal & ProductLandingPageView use unified surface resolution and show empty notice cleanly
  assert.ok(
    checkoutSrc.includes('resolveSurfacePaymentOptions') &&
      checkoutSrc.includes('বর্তমানে কোনো পেমেন্ট অপশন চালু নেই'),
    'CheckoutModal must use resolveSurfacePaymentOptions and handle 0 active options'
  );
  assert.ok(
    landingSrc.includes('resolveLandingPagePaymentMethods') &&
      landingSrc.includes("selectedPaymentOption === 'delivery_only'") &&
      landingSrc.includes("selectedPaymentOption === 'full'") &&
      landingSrc.includes('বর্তমানে কোনো পেমেন্ট অপশন চালু নেই'),
    'ProductLandingPageView must support all 3 master options cleanly'
  );
  console.log('PASS 5: UI copy, scope line, and source invariants verified');

  console.log('\nALL UNIFIED MASTER PAYMENT OPTIONS TESTS PASSED.');
}

runTests();
