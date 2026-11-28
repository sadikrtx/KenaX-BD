import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { sanitizeSiteSettings } from '../src/utils/sanitizeSiteSettings.ts';
import { sanitizeSiteSettingsPayload } from '../src/db/integrationsStore.ts';
import {
  getConfiguredDeliveryZones,
  resolveAreaToDeliveryZone,
  checkOrderDeliveryChargeMismatch,
} from '../src/utils/deliveryZoneHelper.ts';
import {
  ALL_CANONICAL_STAGES,
  STAGE_META,
  normalizeCanonicalStage,
} from '../src/utils/orderStatusMachine.ts';
import {
  ORDER_STATUS_TABS,
  SELECTABLE_ORDER_STATUSES,
  getOrderTabBucket,
} from '../src/components/admin/orders/orderHelpers.ts';
import { INITIAL_WEBSITE_SETTINGS } from '../src/data/initialSettings.ts';

async function run() {
  const rootDir = process.cwd();
  const read = (relPath: string) => fs.readFileSync(path.join(rootDir, relPath), 'utf8');

  const adminSettingsSrc = read('src/components/admin/AdminSettings.tsx');
  const adminPortalSrc = read('src/components/AdminPortal.tsx');
  const adminCourierSetupSrc = read('src/components/admin/AdminCourierLogisticsSettings.tsx');
  const adminInventorySrc = read('src/components/admin/inventory/InventoryWorkspace.tsx');
  const adminMusePermSrc = read('src/components/admin/AdminMusePermissions.tsx');
  const adminSidebarSrc = read('src/components/admin/AdminSidebar.tsx');
  const typesSrc = read('src/types/index.ts');
  const initialSettingsSrc = read('src/data/initialSettings.ts');
  const firebaseSrc = read('src/lib/firebase.ts');
  const serverSrc = read('server.ts');

  // =========================================================================
  // PART 1 — DELIVERY & PAY out of Settings + Data Mapping & Test Cart Proof
  // =========================================================================
  assert.ok(
    !adminSettingsSrc.includes('Delivery & Pay'),
    'AdminSettings.tsx must not contain Delivery & Pay nav button or sub-view'
  );
  assert.ok(
    !adminSettingsSrc.includes("activeTab === 'delivery'"),
    'AdminSettings.tsx must not render activeTab === delivery screen'
  );
  assert.ok(
    !adminSettingsSrc.includes('AdminCourierLogisticsSettings'),
    'AdminSettings.tsx must not render duplicate AdminCourierLogisticsSettings'
  );
  assert.ok(
    !adminSettingsSrc.includes('Accepted Payment Methods'),
    'AdminSettings.tsx must not render duplicate payment gateway cards'
  );
  assert.ok(
    !adminMusePermSrc.includes('DeliveryAndPay'),
    'AdminMusePermissions.tsx must not list DeliveryAndPay sub-tab'
  );

  // Free Delivery Minimum lives in the Delivery & Couriers tab's Setup area
  assert.ok(
    adminCourierSetupSrc.includes('data-testid="delivery-setup-free-delivery-threshold"'),
    'AdminCourierLogisticsSettings.tsx must render Free Delivery Minimum field in Setup area'
  );

  // Low Stock Threshold lives on Inventory page as a small card (same key lowStockThreshold, default 5)
  assert.ok(
    adminInventorySrc.includes('data-testid="inventory-low-stock-threshold-card"'),
    'InventoryWorkspace.tsx must render the Low Stock Threshold small card'
  );
  assert.ok(
    adminPortalSrc.includes('lowStockThreshold={settings.lowStockThreshold ?? 5}'),
    'AdminPortal.tsx must pass settings.lowStockThreshold ?? 5 to AdminInventory'
  );
  assert.equal(
    INITIAL_WEBSITE_SETTINGS.lowStockThreshold ?? 5,
    5,
    'Default lowStockThreshold must remain 5'
  );

  // Stored payment gateway values, numbers, and tokens remain untouched
  assert.equal(INITIAL_WEBSITE_SETTINGS.bkashNumber, '01719143897');
  assert.equal(INITIAL_WEBSITE_SETTINGS.nagadNumber, '01887713212');
  assert.ok(Array.isArray(INITIAL_WEBSITE_SETTINGS.paymentGateways));
  assert.ok(INITIAL_WEBSITE_SETTINGS.paymentGateways!.length >= 2);

  // Test Cart Proof: Inside Dhaka ৳60, Sub-Dhaka ৳100, Outside Dhaka ৳120, Free Delivery Minimum operative
  const authoritativeSettings = sanitizeSiteSettings({
    ...INITIAL_WEBSITE_SETTINGS,
    deliveryZones: [
      { id: 'inside_dhaka', name: 'Inside Dhaka', charge: 60, deliveryTime: '24-48 Hours', isDefault: true },
      { id: 'sub_dhaka', name: 'Sub-Dhaka / Adjacent Areas', charge: 100, deliveryTime: '48-72 Hours', isDefault: true },
      { id: 'outside_dhaka', name: 'Outside Dhaka', charge: 120, deliveryTime: '2-3 Days', isDefault: true },
    ],
    freeDeliveryThreshold: 2000,
  });

  assert.equal(authoritativeSettings.insideDhakaDeliveryFee, 60);
  assert.equal(authoritativeSettings.deliveryInsideDhaka, 60);
  assert.equal(authoritativeSettings.outsideDhakaDeliveryFee, 120);
  assert.equal(authoritativeSettings.deliveryOutsideDhaka, 120);
  assert.equal(authoritativeSettings.freeDeliveryThreshold, 2000);

  const zones = getConfiguredDeliveryZones(authoritativeSettings);
  assert.equal(zones.find((z) => z.id === 'inside_dhaka')?.charge, 60);
  assert.equal(zones.find((z) => z.id === 'sub_dhaka')?.charge, 100);
  assert.equal(zones.find((z) => z.id === 'outside_dhaka')?.charge, 120);

  // Test cart pricing helper matching CheckoutModal.tsx lines 673-710
  const priceTestCart = (
    cartItems: Array<{ price: number; quantity: number }>,
    location: { district?: string; area?: string; selectedDeliveryMethod: 'inside' | 'sub_dhaka' | 'outside' },
    discountAmount = 0
  ) => {
    const subtotal = cartItems.reduce((acc, item) => acc + item.price * item.quantity, 0);
    const resolvedZone = resolveAreaToDeliveryZone(
      {
        district: location.district,
        area: location.area,
        deliveryZone:
          location.selectedDeliveryMethod === 'inside'
            ? 'inside_dhaka'
            : location.selectedDeliveryMethod === 'sub_dhaka'
            ? 'sub_dhaka'
            : 'outside_dhaka',
      },
      authoritativeSettings
    );
    let deliveryCharge = Number(resolvedZone.charge);
    const freeThreshold = authoritativeSettings.freeDeliveryThreshold ?? 5000;
    if (
      freeThreshold > 0 &&
      subtotal >= freeThreshold &&
      location.selectedDeliveryMethod === 'inside'
    ) {
      deliveryCharge = 0;
    }
    const finalTotal = Math.max(0, subtotal - discountAmount + deliveryCharge);
    return { subtotal, deliveryCharge, finalTotal, zoneId: resolvedZone.id };
  };

  // 1) Inside Dhaka cart under threshold (subtotal ৳1,200 -> delivery ৳60 -> total ৳1,260)
  const insideCart = priceTestCart(
    [{ price: 600, quantity: 2 }],
    { district: 'Dhaka', area: 'Dhanmondi', selectedDeliveryMethod: 'inside' }
  );
  assert.equal(insideCart.zoneId, 'inside_dhaka');
  assert.equal(insideCart.subtotal, 1200);
  assert.equal(insideCart.deliveryCharge, 60);
  assert.equal(insideCart.finalTotal, 1260);

  // 2) Sub-Dhaka cart (subtotal ৳1,200 -> delivery ৳100 -> total ৳1,300)
  const subDhakaCart = priceTestCart(
    [{ price: 600, quantity: 2 }],
    { district: 'Dhaka', area: 'Savar', selectedDeliveryMethod: 'sub_dhaka' }
  );
  assert.equal(subDhakaCart.zoneId, 'sub_dhaka');
  assert.equal(subDhakaCart.subtotal, 1200);
  assert.equal(subDhakaCart.deliveryCharge, 100);
  assert.equal(subDhakaCart.finalTotal, 1300);

  // 3) Outside Dhaka cart (subtotal ৳1,200 -> delivery ৳120 -> total ৳1,320)
  const outsideCart = priceTestCart(
    [{ price: 600, quantity: 2 }],
    { district: 'Chattogram', area: 'Agrabad', selectedDeliveryMethod: 'outside' }
  );
  assert.equal(outsideCart.zoneId, 'outside_dhaka');
  assert.equal(outsideCart.subtotal, 1200);
  assert.equal(outsideCart.deliveryCharge, 120);
  assert.equal(outsideCart.finalTotal, 1320);

  // 4) Inside Dhaka cart meeting Free Delivery Minimum (subtotal ৳2,400 >= ৳2,000 -> delivery ৳0 -> total ৳2,400)
  const freeDeliveryCart = priceTestCart(
    [{ price: 1200, quantity: 2 }],
    { district: 'Dhaka', area: 'Uttara', selectedDeliveryMethod: 'inside' }
  );
  assert.equal(freeDeliveryCart.deliveryCharge, 0);
  assert.equal(freeDeliveryCart.finalTotal, 2400);

  // =========================================================================
  // PART 2 — ORDER STEP NAMES out of Settings + Label-Fallback Verification
  // =========================================================================
  for (const forbidden of [
    'Order Step Names',
    'OrderStepNames',
    'order_steps',
    'customOrderStepNames',
    'DEFAULT_ORDER_STEP_NAMES',
    'CustomOrderStepName',
  ]) {
    assert.ok(!adminSettingsSrc.includes(forbidden), `AdminSettings.tsx must not contain ${forbidden}`);
    assert.ok(!typesSrc.includes(forbidden), `src/types/index.ts must not contain ${forbidden}`);
    assert.ok(!adminMusePermSrc.includes(forbidden), `AdminMusePermissions.tsx must not contain ${forbidden}`);
  }

  // Verify every canonical stage and selectable status resolves to a non-empty built-in Bangla label
  for (const stage of ALL_CANONICAL_STAGES) {
    const meta = STAGE_META[stage];
    assert.ok(meta, `STAGE_META must exist for ${stage}`);
    assert.ok(meta.labelBn && meta.labelBn.trim().length > 0, `Built-in Bangla label must exist for ${stage}`);
    assert.ok(meta.labelEn && meta.labelEn.trim().length > 0, `Built-in English label must exist for ${stage}`);
  }

  for (const status of SELECTABLE_ORDER_STATUSES) {
    const canonical = normalizeCanonicalStage(status);
    const meta = STAGE_META[canonical];
    assert.ok(meta && meta.labelBn.trim().length > 0, `Status ${status} must resolve to a non-empty Bangla label`);
    const tabBucket = getOrderTabBucket({ orderStatus: status });
    const tabConfig = ORDER_STATUS_TABS.find((t) => t.id === tabBucket);
    assert.ok(tabConfig && tabConfig.labelBn.trim().length > 0, `Orders list tab for ${status} must have Bangla label`);
  }

  // =========================================================================
  // PART 3 — GOOGLE SHEETS SYNC gone entirely + Stored Keys Purged
  // =========================================================================
  assert.equal(
    fs.existsSync(path.join(rootDir, 'src/components/admin/AdminGoogleSheets.tsx')),
    false,
    'AdminGoogleSheets.tsx must remain deleted'
  );
  assert.equal(
    fs.existsSync(path.join(rootDir, 'src/lib/googleSheetsService.ts')),
    false,
    'googleSheetsService.ts must remain deleted'
  );

  for (const forbidden of [
    'sheetsSyncEnabled',
    'googleSpreadsheetId',
    'googleSpreadsheetUrl',
    'autoSyncGoogleSheets',
    'googleSheetsLastSyncedAt',
    '/api/sheets/sync',
    'Google Sheets',
  ]) {
    assert.ok(!adminSettingsSrc.includes(forbidden), `AdminSettings.tsx must not contain ${forbidden}`);
    assert.ok(!adminSidebarSrc.includes(forbidden), `AdminSidebar.tsx must not contain ${forbidden}`);
    assert.ok(!typesSrc.includes(forbidden), `src/types/index.ts must not contain ${forbidden}`);
    assert.ok(!initialSettingsSrc.includes(forbidden), `src/data/initialSettings.ts must not contain ${forbidden}`);
    assert.ok(!firebaseSrc.includes(forbidden), `src/lib/firebase.ts must not contain ${forbidden}`);
    assert.ok(!serverSrc.includes(forbidden), `server.ts must not contain ${forbidden}`);
  }

  // Verify client and server sanitizers purge all retired keys from stored settings
  const dirtyRaw: Record<string, unknown> = {
    ...INITIAL_WEBSITE_SETTINGS,
    customOrderStepNames: { Pending: { title: 'Custom', descBn: 'কাস্টম' } },
    sheetsSyncEnabled: true,
    googleSpreadsheetId: '1abc_def',
    googleSpreadsheetUrl: 'https://docs.google.com/spreadsheets/d/1abc_def',
    autoSyncGoogleSheets: true,
    googleSheetsLastSyncedAt: '2026-11-23T00:00:00Z',
  };

  const clientCleaned = sanitizeSiteSettings(dirtyRaw) as unknown as Record<string, unknown>;
  const serverCleaned = sanitizeSiteSettingsPayload(dirtyRaw);

  for (const retiredKey of [
    'customOrderStepNames',
    'sheetsSyncEnabled',
    'googleSpreadsheetId',
    'googleSpreadsheetUrl',
    'autoSyncGoogleSheets',
    'googleSheetsLastSyncedAt',
  ]) {
    assert.equal(retiredKey in clientCleaned, false, `sanitizeSiteSettings must strip ${retiredKey}`);
    assert.equal(retiredKey in serverCleaned, false, `sanitizeSiteSettingsPayload must strip ${retiredKey}`);
  }

  console.log('ALL THREE FULL REMOVALS (DELIVERY & PAY + ORDER STEP NAMES + GOOGLE SHEETS SYNC) TESTS PASSED');
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
