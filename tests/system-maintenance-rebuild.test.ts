import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  SUGGESTED_MAINTENANCE_TITLE_BN,
  SUGGESTED_MAINTENANCE_MESSAGE_BN,
  MAINTENANCE_READY_SENTENCES,
  ONE_TAP_DURATION_OPTIONS,
  computeOneTapDurationEndIso,
  migrateMaintenanceSettings,
  evaluateMaintenanceRuntime,
  computeMaintenanceCountdown,
  countRealPendingOrders,
  formatPendingOrderWarningBn,
  getMaintenanceStoreProfileContact,
} from '../src/utils/maintenanceEngine';
import { sanitizeSiteSettings } from '../src/utils/sanitizeSiteSettings';
import { INITIAL_WEBSITE_SETTINGS } from '../src/data/initialSettings';
import { VALID_ADMIN_TABS } from '../src/components/admin/AdminSidebar';

console.log('=== KenaX BD — System Maintenance Rebuild + Addendum (AA) Verification ===');

// ---------------------------------------------------------------------------
// 1. §0 STRUCTURE: Migration of old values (before/after) & Removal from Settings
// ---------------------------------------------------------------------------
{
  // Legacy untouched template settings -> migrates enabled state verbatim, replaces fake English template text with polite Bangla suggestion marked isSuggestedText: true
  const legacyUntouched = {
    enabled: false,
    title: 'Website is under maintenance, please try again later.',
    message: 'Website is currently undergoing scheduled system updates and maintenance.',
    bengaliMessage:
      'Our website is currently undergoing scheduled system updates and maintenance. We apologize for any inconvenience caused.',
    estimatedEndTime: 'Within 2 Hours',
    contactPhone: '+880 1700-000000',
    contactWhatsApp: '+880 1700-000000',
    contactEmail: 'support@kenaxbd.com',
  };

  const mig1 = migrateMaintenanceSettings(legacyUntouched);
  assert.equal(mig1.before.enabled, false);
  assert.equal(mig1.after.enabled, false, 'Migrated enabled state must match old value');
  assert.equal(mig1.after.mode, 'full', 'Default migrated mode is full (পূর্ণ বন্ধ)');
  assert.equal(mig1.after.title, SUGGESTED_MAINTENANCE_TITLE_BN);
  assert.equal(mig1.after.message, SUGGESTED_MAINTENANCE_MESSAGE_BN);
  assert.equal(mig1.after.isSuggestedText, true, 'Prefilled Bangla text must be marked as a suggestion');

  // Owner's custom stored maintenance values -> carried over verbatim without overwriting
  const ownerCustomOld = {
    enabled: true,
    title: 'ঈদের নতুন কালেকশন আপলোড চলছে',
    message: 'রাত ১১টার পর আবার অর্ডার করতে পারবেন।',
  };
  const mig2 = migrateMaintenanceSettings(ownerCustomOld);
  assert.equal(mig2.after.enabled, true, 'Enabled state carried over verbatim');
  assert.equal(mig2.after.title, 'ঈদের নতুন কালেকশন আপলোড চলছে', 'Custom owner title carried over verbatim');
  assert.equal(mig2.after.message, 'রাত ১১টার পর আবার অর্ডার করতে পারবেন।', 'Custom owner message carried over verbatim');
  assert.equal(mig2.after.isSuggestedText, false, 'Custom owner text is not marked as suggestion');

  // Verify sanitizeSiteSettings integrates migration
  const sanitized = sanitizeSiteSettings({
    ...INITIAL_WEBSITE_SETTINGS,
    maintenanceMode: ownerCustomOld as any,
  });
  assert.equal(sanitized.maintenanceMode?.enabled, true);
  assert.equal(sanitized.maintenanceMode?.title, 'ঈদের নতুন কালেকশন আপলোড চলছে');

  // Verify "System & Maintenance" is completely removed from AdminSettings.tsx
  const adminSettingsSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/admin/AdminSettings.tsx'),
    'utf8'
  );
  assert.equal(
    adminSettingsSrc.includes('AdminMaintenanceSettings'),
    false,
    'AdminMaintenanceSettings must not be imported or rendered inside AdminSettings.tsx'
  );
  assert.equal(
    adminSettingsSrc.includes('tab-system-maintenance'),
    false,
    'tab-system-maintenance button must be removed from AdminSettings.tsx'
  );
  assert.equal(
    adminSettingsSrc.includes("activeTab === 'system'"),
    false,
    "activeTab === 'system' branch must be removed from AdminSettings.tsx"
  );

  // Verify SYSTEM sidebar section holds the owner's tabs: Integration, Muse AI Permissions, Alert Center, System Maintenance, Activity Logs (plus SEO & Policies preserved)
  const adminSidebarSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/admin/AdminSidebar.tsx'),
    'utf8'
  );
  for (const requiredTab of [
    'integration-settings',
    'muse-permissions',
    'alert-center',
    'system-maintenance',
    'logs',
    'seo-settings',
    'policies',
  ] as const) {
    assert.equal(
      VALID_ADMIN_TABS.has(requiredTab as any),
      true,
      `VALID_ADMIN_TABS must include ${requiredTab}`
    );
  }
  assert.equal(adminSidebarSrc.includes("id: 'system-maintenance'"), true);
  assert.equal(adminSidebarSrc.includes("label: 'সিস্টেম মেইনটেনেন্স'"), true);
  assert.equal(adminSidebarSrc.includes("id: 'alert-center'"), true);
  assert.equal(adminSidebarSrc.includes("id: 'logs'"), true);
  console.log('✓ §0 Structure, migration of old values, removal from Settings, and SYSTEM sidebar tabs verified');
}

// ---------------------------------------------------------------------------
// 2. Full Mode ("পূর্ণ বন্ধ") vs Order-Only Mode ("শুধু অর্ডার বন্ধ") & Admin Never Blocked
// ---------------------------------------------------------------------------
{
  const now = new Date('2026-11-23T18:00:00.000Z');

  // Full mode ON
  const fullEval = evaluateMaintenanceRuntime(
    {
      enabled: true,
      mode: 'full',
      title: 'জরুরি কাজ চলছে — দুঃখিত',
      message: 'একটু পরেই ফিরছি',
    },
    now
  );
  assert.equal(fullEval.isActive, true);
  assert.equal(fullEval.isFullBlock, true, 'Full mode blocks whole storefront');
  assert.equal(fullEval.isOrderOnlyBlock, false);

  // Order-only mode ON
  const orderOnlyEval = evaluateMaintenanceRuntime(
    {
      enabled: true,
      mode: 'order_only',
      title: 'হিসাব মেলানো চলছে',
      message: 'আপনি পণ্য দেখতে পারবেন, তবে অর্ডার সাময়িকভাবে বন্ধ আছে।',
    },
    now
  );
  assert.equal(orderOnlyEval.isActive, true);
  assert.equal(orderOnlyEval.isFullBlock, false, 'Order-only mode allows storefront browsing');
  assert.equal(orderOnlyEval.isOrderOnlyBlock, true, 'Order-only mode blocks checkout with notice');

  // Mode OFF
  const offEval = evaluateMaintenanceRuntime(
    {
      enabled: false,
      mode: 'full',
      title: 'জরুরি কাজ চলছে — দুঃখিত',
      message: 'একটু পরেই ফিরছি',
    },
    now
  );
  assert.equal(offEval.isActive, false);
  assert.equal(offEval.isFullBlock, false);
  assert.equal(offEval.isOrderOnlyBlock, false);

  // Verify App.tsx never blocks admin-dashboard in any maintenance state, and CheckoutModal blocks submission
  const appSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf8');
  const adminReturnIdx = appSrc.indexOf('if (isAdminView)');
  const fullMaintCheckIdx = appSrc.indexOf('if (isFullMaintenanceBlock && !isStaffUser)');
  assert.ok(adminReturnIdx > 0 && fullMaintCheckIdx > adminReturnIdx, 'Admin route is rendered before any maintenance check and is NEVER blocked');

  const checkoutSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/CheckoutModal.tsx'), 'utf8');
  assert.ok(checkoutSrc.includes('data-testid="checkout-maintenance-blocked-notice"'), 'CheckoutModal renders owner notice when blocked');
  assert.ok(checkoutSrc.includes('if (isCheckoutBlockedByMaintenance)'), 'CheckoutModal blocks handlePlaceOrder when maintenance is active');
  console.log('✓ §1 & §2 Full mode (পূর্ণ বন্ধ), Order-only mode (শুধু অর্ডার বন্ধ), and Admin never-blocked verified');
}

// ---------------------------------------------------------------------------
// 3. Scheduled Window Auto-ON, Auto-OFF & AA4 Pre-Announcement Banner
// ---------------------------------------------------------------------------
{
  const scheduleStart = '2026-11-24T16:00:00.000Z';
  const scheduleEnd = '2026-11-24T18:00:00.000Z';

  // Before window starts -> AA4 Pre-Announcement is active, maintenance is OFF
  const beforeWindow = evaluateMaintenanceRuntime(
    {
      enabled: false,
      mode: 'full',
      title: 'কাজ চলবে',
      message: 'দোকানে কাজ চলবে',
      scheduleStart,
      scheduleEnd,
    },
    new Date('2026-11-24T15:00:00.000Z')
  );
  assert.equal(beforeWindow.isActive, false);
  assert.equal(beforeWindow.isPreAnnouncementActive, true, 'AA4: Pre-announcement banner active before scheduled start');
  assert.ok(
    beforeWindow.preAnnouncementTextBn.includes('দোকানে কাজ চলবে'),
    'AA4: Pre-announcement banner includes scheduled times and দোকানে কাজ চলবে'
  );

  // Inside window -> Auto turns ON, and AA4 Pre-Announcement disappears!
  const duringWindow = evaluateMaintenanceRuntime(
    {
      enabled: false,
      mode: 'full',
      title: 'কাজ চলবে',
      message: 'দোকানে কাজ চলবে',
      scheduleStart,
      scheduleEnd,
    },
    new Date('2026-11-24T16:30:00.000Z')
  );
  assert.equal(duringWindow.isActive, true, 'Scheduled window turns ON automatically');
  assert.equal(duringWindow.shouldAutoTurnOn, true);
  assert.equal(duringWindow.isPreAnnouncementActive, false, 'AA4: Pre-announcement banner disappears when window starts');

  // After window ends -> Auto turns OFF!
  const afterWindow = evaluateMaintenanceRuntime(
    {
      enabled: true,
      mode: 'full',
      title: 'কাজ চলবে',
      message: 'দোকানে কাজ চলবে',
      scheduleStart,
      scheduleEnd,
    },
    new Date('2026-11-24T18:05:00.000Z')
  );
  assert.equal(afterWindow.isActive, false, 'Scheduled window turns OFF automatically at end time');
  assert.equal(afterWindow.shouldAutoTurnOff, true);
  console.log('✓ §1 Scheduled window auto-ON, auto-OFF, and AA4 Pre-Announcement banner lifecycle verified');
}

// ---------------------------------------------------------------------------
// 4. AA2 One-Tap Durations, AA3 Ready Sentences, Live Countdown & Store Profile WhatsApp Link
// ---------------------------------------------------------------------------
{
  const baseTime = new Date('2026-11-23T14:00:00.000Z');
  assert.equal(ONE_TAP_DURATION_OPTIONS.length, 4);
  assert.deepEqual(
    ONE_TAP_DURATION_OPTIONS.map((o) => o.labelBn),
    ['৩০ মিনিট', '১ ঘণ্টা', '২ ঘণ্টা', 'আজ রাত পর্যন্ত']
  );

  const end30m = computeOneTapDurationEndIso('30m', baseTime);
  assert.equal(new Date(end30m).getTime() - baseTime.getTime(), 30 * 60 * 1000, 'AA2: ৩০ মিনিট sets scheduleEnd +30m');

  const end1h = computeOneTapDurationEndIso('1h', baseTime);
  assert.equal(new Date(end1h).getTime() - baseTime.getTime(), 60 * 60 * 1000, 'AA2: ১ ঘণ্টা sets scheduleEnd +1h');

  const end2h = computeOneTapDurationEndIso('2h', baseTime);
  assert.equal(new Date(end2h).getTime() - baseTime.getTime(), 120 * 60 * 1000, 'AA2: ২ ঘণ্টা sets scheduleEnd +2h');

  // Verify AA2 one-tap duration uses the single scheduleEnd mechanism and ends maintenance automatically
  const afterOneTapExpiry = evaluateMaintenanceRuntime(
    {
      enabled: true,
      mode: 'full',
      title: 'কাজ চলছে',
      message: 'ফিরছি',
      scheduleEnd: end30m,
    },
    new Date(baseTime.getTime() + 31 * 60 * 1000)
  );
  assert.equal(afterOneTapExpiry.isActive, false);
  assert.equal(afterOneTapExpiry.shouldAutoTurnOff, true, 'AA2: One-tap duration ends maintenance by itself via scheduleEnd');

  // AA3 Ready Sentences
  assert.equal(MAINTENANCE_READY_SENTENCES.length, 3);
  assert.deepEqual(
    MAINTENANCE_READY_SENTENCES.map((p) => p.chipLabelBn),
    ['নতুন কালেকশন আসছে — একটু পরেই ফিরছি', 'হিসাব মেলানো চলছে', 'জরুরি কাজ চলছে — দুঃখিত']
  );

  // Live Countdown
  const countdown = computeMaintenanceCountdown(
    new Date(baseTime.getTime() + 65 * 60 * 1000).toISOString(),
    baseTime
  );
  assert.equal(countdown.isExpired, false);
  assert.equal(countdown.hours, 1);
  assert.equal(countdown.minutes, 5);
  assert.ok(countdown.formattedBn.includes('০১ ঘণ্টা : ০৫ মিনিট'), 'Live countdown renders Bangla hours & minutes');

  // Store Profile Contact & WhatsApp link without ?text= auto-send
  const contact = getMaintenanceStoreProfileContact({
    ...INITIAL_WEBSITE_SETTINGS,
    phone: '+880 1712-345678',
    whatsappNumber: '01712345678',
  });
  assert.equal(contact.telHref, 'tel:+8801712345678');
  assert.equal(contact.waMeHref, 'https://wa.me/8801712345678', 'WhatsApp button opens wa.me/<StoreProfileNumber> without auto-sending text');
  assert.equal(contact.waMeHref.includes('?text='), false, 'WhatsApp link must NEVER auto-send text');
  console.log('✓ AA2 One-Tap Durations, AA3 Ready Sentences, Live Countdown, and Store Profile WhatsApp link verified');
}

// ---------------------------------------------------------------------------
// 5. AA1 ("আরও" Expander), AA5 (Pending-Order Warning), AA6 (Visit Counter), AA7 (Auto-Reopen), AA8 (Noindex)
// ---------------------------------------------------------------------------
{
  // AA5: Real Pending Orders Count
  const sampleOrders: any[] = [
    { id: 'ORD-1', orderStatus: 'Pending' },
    { id: 'ORD-2', orderStatus: 'Delivered' },
    { id: 'ORD-3', orderStatus: 'Pending' },
    { id: 'ORD-4', orderStatus: 'Pending', isIncompleteOrder: true }, // Incomplete leads excluded from real pending count
  ];
  const pendingCount = countRealPendingOrders(sampleOrders);
  assert.equal(pendingCount, 2);
  assert.equal(formatPendingOrderWarningBn(pendingCount), 'এখন ২ টি Pending অর্ডার আছে');

  // Verify AA1, AA6, AA7, AA8 in component source files
  const adminMaintSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/admin/AdminMaintenanceSettings.tsx'),
    'utf8'
  );
  assert.ok(adminMaintSrc.includes('data-testid="maintenance-more-expander"'), 'AA1: "আরও" expander present in one-card admin page');
  assert.ok(adminMaintSrc.includes('মেইনটেনেন্স বন্ধ — দোকান সবার জন্য খোলা'), 'Status card OFF state text verified');
  assert.ok(adminMaintSrc.includes('মেইনটেনেন্স চালু আছে'), 'Status card ON state text verified');
  assert.ok(adminMaintSrc.includes('গতবার') && adminMaintSrc.includes('জন এসে এই পেজ দেখেছেন'), 'AA6: Last session visit counter text present in status card');
  assert.ok(adminMaintSrc.includes('data-testid="maintenance-pending-orders-warning"'), 'AA5: Pending-order warning in confirmation dialog');

  const customerMaintSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/MaintenanceModal.tsx'),
    'utf8'
  );
  assert.ok(
    customerMaintSrc.includes('noindex, nofollow'),
    'AA8: Customer maintenance page injects noindex, nofollow meta robots directive'
  );
  assert.ok(
    customerMaintSrc.includes('currentSessionVisitCount'),
    'AA6: Customer maintenance page increments currentSessionVisitCount'
  );
  assert.ok(
    customerMaintSrc.includes('window.location.reload()'),
    'AA7: Customer maintenance page auto-reopens when maintenance turns off'
  );
  console.log('✓ AA1 ("আরও" expander), AA5 (Pending-order warning), AA6 (Visit counter), AA7 (Auto-reopen), and AA8 (Noindex) verified');
}

console.log('=== ALL SYSTEM MAINTENANCE REBUILD + ADDENDUM (AA) TESTS PASSED ===');
