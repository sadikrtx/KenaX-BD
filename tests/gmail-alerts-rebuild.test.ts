import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  chipsToTokens,
  clearEmailDedupeRegistry,
  DEFAULT_EMAIL_TEMPLATES,
  DEFAULT_GMAIL_SETTINGS,
  deriveGmailConnectionState,
  dispatchEmail,
  getCorrectedFooterValues,
  getExpiredLogIds,
  getTemplateDisplayName,
  getTodaySentCount,
  hasLegacyFooterPlaceholders,
  isGmailIntegrationVisible,
  isGmailSidebarTabVisible,
  isTemplateBlankDraft,
  renderEmailTemplate,
  TELEGRAM_PROMO_REMOVED_TEMPLATES,
  tokensToChips,
} from '../src/lib/emailService.ts';
import {
  buildDefaultGmailPermissions,
  canEditGmailTemplates,
  canSendGmailTestEmail,
  evaluateGmailSendPermission,
  GMAIL_TRIGGER_DEFINITIONS,
  validateGmailPermissionBinding,
} from '../src/lib/gmailPermissions.ts';
import type { EmailLog, GmailAlertSettings } from '../src/types/index.ts';

async function run() {
  console.log('Running Gmail Alerts & Templates Rebuild Verification Suite...');

  // 1. DATA SAFETY & MIGRATION DEFAULTS
  assert.equal(DEFAULT_GMAIL_SETTINGS.enabled, true, 'Master switch migrates ON');
  assert.equal(DEFAULT_GMAIL_SETTINGS.notifyOnUserRegister, true);
  assert.equal(DEFAULT_GMAIL_SETTINGS.notifyOnAddToCart, true);
  assert.equal(DEFAULT_GMAIL_SETTINGS.notifyOnWishlist, true);
  assert.equal(DEFAULT_GMAIL_SETTINGS.notifyOnNewOrder, true);
  assert.equal(DEFAULT_GMAIL_SETTINGS.notifyOnStaffAudit, true);
  assert.equal(DEFAULT_GMAIL_SETTINGS.smtpPass, '', 'App Password remains EMPTY until owner sets it');
  assert.ok(
    DEFAULT_GMAIL_SETTINGS.webhookUrl && DEFAULT_GMAIL_SETTINGS.webhookUrl.includes('script.google.com'),
    'Apps Script webhook URL preserved'
  );
  assert.equal(DEFAULT_GMAIL_SETTINGS.logRetentionDays, null, 'Retention defaults to never (OFF)');

  // 2. TEMPLATE COUNTS & EMPTY SLOTS (11 populated + 2 blank slots = 13 total)
  const allTemplates = Object.values(DEFAULT_EMAIL_TEMPLATES);
  assert.equal(allTemplates.length, 13, '11 original + 2 blank draft slots = 13 total');
  const customerTemplates = allTemplates.filter((t) => t.category === 'user');
  const staffTemplates = allTemplates.filter((t) => t.category === 'staff');
  const superAdminTemplates = allTemplates.filter((t) => t.category === 'super_admin');
  assert.equal(customerTemplates.length, 9, '7 original + 2 empty slots = 9 customer templates');
  assert.equal(staffTemplates.length, 3, '3 staff templates');
  assert.equal(superAdminTemplates.length, 1, '1 super_admin template');

  // Verify two blank slots exist completely empty & disabled
  for (const blankId of ['user_order_cancelled', 'user_abandoned_cart'] as const) {
    const slot = DEFAULT_EMAIL_TEMPLATES[blankId];
    assert.ok(slot, `${blankId} exists`);
    assert.equal(slot.isEmptySlot, true);
    assert.equal(slot.enabled, false);
    assert.equal(slot.subject, '');
    assert.equal(slot.bodyMessage, '');
    assert.equal(slot.headline, '');
    assert.equal(isTemplateBlankDraft(slot), true);
  }

  // Verify display-only renames
  assert.ok(!getTemplateDisplayName(DEFAULT_EMAIL_TEMPLATES.user_order_placed).includes('Pending'));
  assert.ok(!getTemplateDisplayName(DEFAULT_EMAIL_TEMPLATES.user_order_picked).includes('Picked /'));

  // 3. §0A DERIVED CONNECTION STATES & VISIBILITY GATE
  // 3a. Empty -> সংযুক্ত নয়
  const emptyState = deriveGmailConnectionState({ senderEmail: '', smtpUser: '', smtpPass: '', webhookUrl: '' }, []);
  assert.equal(emptyState.status, 'not_connected');
  assert.equal(emptyState.labelBn, 'সংযুক্ত নয়');
  assert.equal(emptyState.isAdded, false);
  assert.equal(isGmailSidebarTabVisible({ senderEmail: '', smtpUser: '', smtpPass: '', webhookUrl: '' }), false);

  // 3b. Today's exact migrated state (webhook + senderEmail present, SMTP pass empty) -> আংশিক সেটআপ
  const partialState = deriveGmailConnectionState(DEFAULT_GMAIL_SETTINGS, []);
  assert.equal(partialState.status, 'partial');
  assert.equal(partialState.labelBn, 'আংশিক সেটআপ');
  assert.equal(partialState.isAdded, true);
  assert.equal(isGmailSidebarTabVisible(DEFAULT_GMAIL_SETTINGS), true);

  // 3c. Fully configured (SMTP pass set or Apps Script method) but 0 delivered logs -> যাচাই হয়নি
  const unverifiedSmtp: GmailAlertSettings = {
    ...DEFAULT_GMAIL_SETTINGS,
    connectionMethod: 'smtp',
    isConnected: true,
    smtpPass: 'abcd-efgh-ijkl-mnop',
  };
  const unverifiedState = deriveGmailConnectionState(unverifiedSmtp, []);
  assert.equal(unverifiedState.status, 'unverified');
  assert.equal(unverifiedState.labelBn, 'যাচাই হয়নি');
  assert.equal(unverifiedState.isAdded, true);

  // 3d. Delivered log exists -> সংযুক্ত
  const sampleSuccessLog: EmailLog = {
    id: 'log-1',
    to: 'customer@example.com',
    recipientRole: 'Customer',
    type: 'user_order_placed',
    templateName: 'Order Placed',
    subject: 'Order Received',
    status: 'Delivered',
    timestamp: new Date().toISOString(),
  };
  const connectedState = deriveGmailConnectionState(unverifiedSmtp, [sampleSuccessLog]);
  assert.equal(connectedState.status, 'connected');
  assert.equal(connectedState.labelBn, 'সংযুক্ত');
  assert.equal(connectedState.isAdded, true);

  // 3e. Disconnected preserves data while hiding sidebar & Gmail Permissions section
  const disconnectedSettings: GmailAlertSettings = { ...unverifiedSmtp, isConnected: false };
  const discState = deriveGmailConnectionState(disconnectedSettings, [sampleSuccessLog]);
  assert.equal(discState.status, 'not_connected');
  assert.equal(isGmailSidebarTabVisible(disconnectedSettings), false, 'Sidebar tab hidden on disconnect');
  assert.equal(isGmailIntegrationVisible(disconnectedSettings), false, 'Gmail Permissions hidden on disconnect');
  // Reconnect restores identically
  const reconnectedSettings: GmailAlertSettings = { ...disconnectedSettings, isConnected: true };
  assert.equal(isGmailSidebarTabVisible(reconnectedSettings), true, 'Sidebar tab returns on reconnect');
  assert.equal(isGmailIntegrationVisible(reconnectedSettings), true, 'Gmail Permissions returns on reconnect');

  // 4. §0B GMAIL PERMISSIONS ENFORCEMENT (BUILT-IN TOGGLES + PLUS CUSTOM PERMISSION)
  const testReadySettings: GmailAlertSettings = {
    ...DEFAULT_GMAIL_SETTINGS,
    connectionMethod: 'smtp',
    isConnected: true,
    smtpPass: 'dummy-test-pass',
  };

  // 4a. Built-in toggle OFF blocks dispatchEmail BEFORE transport is ever called
  let transportCalls = 0;
  const mockOkTransport = async () => {
    transportCalls++;
    return { ok: true, status: 'Delivered' as const };
  };

  const permsWithOrderOff = buildDefaultGmailPermissions(testReadySettings);
  const orderPerm = permsWithOrderOff.items.find((i) => i.key === 'notifyOnNewOrder')!;
  orderPerm.enabled = false;

  clearEmailDedupeRegistry();
  const blockedRes = await dispatchEmail({
    type: 'user_order_placed',
    to: 'buyer@example.com',
    orderId: 'ORD-PERM-1',
    data: DEFAULT_EMAIL_TEMPLATES.user_order_placed.sampleData,
    overrideSettings: testReadySettings,
    overrideTemplates: DEFAULT_EMAIL_TEMPLATES,
    overridePermissions: permsWithOrderOff,
    customTransport: mockOkTransport,
    skipPersistLog: true,
  });
  assert.equal(blockedRes.success, false, 'Disabled built-in toggle must block send');
  assert.equal(blockedRes.log.blockedByPermission, 'notifyOnNewOrder');
  assert.equal(transportCalls, 0, 'Transport must NOT be invoked when blocked by permission');

  // 4b. Validation rejects unenforceable bindings (e.g. Abandoned Cart / wrong trigger-template pair)
  const badAbandoned = validateGmailPermissionBinding(
    'কার্ট রিমাইন্ডার গার্ড',
    'notifyOnAddToCart',
    'user_abandoned_cart',
    DEFAULT_EMAIL_TEMPLATES
  );
  assert.equal(badAbandoned.valid, false, 'Unbound Abandoned Cart slot must be rejected');

  const badMismatch = validateGmailPermissionBinding(
    'ভুল ম্যাপিং',
    'notifyOnUserRegister',
    'user_order_placed',
    DEFAULT_EMAIL_TEMPLATES
  );
  assert.equal(badMismatch.valid, false, 'Mismatched trigger/template pair must be rejected');

  // 4c. Valid PLUS custom permission saves & actually blocks dispatchEmail when OFF
  const goodCustomCheck = validateGmailPermissionBinding(
    'কাস্টমার অর্ডার প্লেসড গার্ড',
    'notifyOnNewOrder',
    'user_order_placed',
    DEFAULT_EMAIL_TEMPLATES
  );
  assert.equal(goodCustomCheck.valid, true);

  const permsWithCustom = buildDefaultGmailPermissions(testReadySettings);
  permsWithCustom.items.push({
    id: 'custom_order_guard',
    key: 'custom_notifyOnNewOrder_user_order_placed',
    labelBn: 'কাস্টমার অর্ডার প্লেসড গার্ড',
    iconName: 'Mail',
    order: 99,
    enabled: false,
    isBuiltIn: false,
    triggerKey: 'notifyOnNewOrder',
    templateId: 'user_order_placed',
    enforcedBy: 'dispatchEmail()',
  });
  const customBlocked = await dispatchEmail({
    type: 'user_order_placed',
    to: 'buyer@example.com',
    orderId: 'ORD-CUSTOM-1',
    data: DEFAULT_EMAIL_TEMPLATES.user_order_placed.sampleData,
    overrideSettings: testReadySettings,
    overrideTemplates: DEFAULT_EMAIL_TEMPLATES,
    overridePermissions: permsWithCustom,
    customTransport: mockOkTransport,
    skipPersistLog: true,
  });
  assert.equal(customBlocked.success, false, 'Disabled PLUS custom permission must block send');
  assert.equal(customBlocked.log.blockedByPermission, 'custom_notifyOnNewOrder_user_order_placed');
  assert.equal(transportCalls, 0);

  // 4d. Test-email & Edit-template permission helpers
  const permsEditOff = buildDefaultGmailPermissions(testReadySettings);
  permsEditOff.items.find((i) => i.key === 'editTemplates')!.enabled = false;
  permsEditOff.items.find((i) => i.key === 'sendTestEmail')!.enabled = false;
  assert.equal(canEditGmailTemplates(permsEditOff), false);
  assert.equal(canSendGmailTestEmail(permsEditOff), false);
  const testPermEval = evaluateGmailSendPermission({
    permissions: permsEditOff,
    type: 'user_welcome',
    isTest: true,
  });
  assert.equal(testPermEval.allowed, false);

  // 5. §3 BANGLA CHIPS LOSS-LESS ROUND-TRIP & ZERO {{...}} IN UI
  for (const tpl of allTemplates) {
    for (const fieldVal of [tpl.subject, tpl.headline || '', tpl.bodyMessage || '', tpl.highlightNote || '', tpl.footerNote || '']) {
      const chipped = tokensToChips(fieldVal, tpl.variables);
      assert.equal(chipped.includes('{{'), false, `tokensToChips must leave zero {{ braces for ${tpl.id}`);
      const restored = chipsToTokens(chipped, tpl.variables);
      assert.equal(restored, fieldVal, `Lossless round-trip failed for template ${tpl.id}`);
    }
  }

  // 6. §5 FOOTER CONTACT FIXES (F1) & F5 TELEGRAM BLOCK REMOVAL
  assert.equal(DEFAULT_GMAIL_SETTINGS.footerHotline, '+880 1887-713212');
  assert.equal(DEFAULT_GMAIL_SETTINGS.footerEmail, 'kenaxbd@gmail.com');
  assert.equal(DEFAULT_GMAIL_SETTINGS.footerAddress, 'Tangail, Bangladesh');
  assert.equal(hasLegacyFooterPlaceholders(DEFAULT_GMAIL_SETTINGS), false);

  const correctedFromLegacy = getCorrectedFooterValues({
    footerHotline: '+880 1700-123456 / +880 1911-987654',
    footerEmail: 'support@kenaxbd.com',
    footerAddress: 'House 45, Road 27, Dhanmondi, Dhaka 1209, Bangladesh',
  });
  assert.equal(correctedFromLegacy.footerHotline, '+880 1887-713212');
  assert.equal(correctedFromLegacy.footerEmail, 'kenaxbd@gmail.com');
  assert.equal(correctedFromLegacy.footerAddress, 'Tangail, Bangladesh');

  // Verify F5: zero telegram / t.me across ALL rendered templates
  assert.deepEqual(TELEGRAM_PROMO_REMOVED_TEMPLATES, [
    'user_order_placed',
    'user_order_confirmed',
    'user_order_processing',
    'user_order_picked',
  ]);
  for (const tpl of allTemplates) {
    if (tpl.isEmptySlot) continue;
    const rendered = renderEmailTemplate(tpl, tpl.sampleData, {
      footerStoreName: 'KenaX BD',
      footerHotline: '+880 1887-713212',
      footerEmail: 'kenaxbd@gmail.com',
      footerAddress: 'Tangail, Bangladesh',
      footerTrustText: DEFAULT_GMAIL_SETTINGS.footerTrustText,
    });
    assert.equal(/telegram|t\.me/i.test(rendered.html), false, `${tpl.id} must have zero telegram promo`);
    assert.ok(rendered.html.includes('+880 1887-713212'), `${tpl.id} footer shows +880 1887-713212`);
    assert.ok(rendered.html.includes('kenaxbd@gmail.com'), `${tpl.id} footer shows kenaxbd@gmail.com`);
    assert.ok(rendered.html.includes('Tangail, Bangladesh'), `${tpl.id} footer shows Tangail, Bangladesh`);
  }

  // 7. §4 RETRY ONCE, DEDUPE, DAILY COUNTER & RETENTION
  clearEmailDedupeRegistry();
  const permsAllOn = buildDefaultGmailPermissions(testReadySettings);
  let failAttempts = 0;
  const failingTransport = async () => {
    failAttempts++;
    return { ok: false, status: 'Failed' as const, error: `SMTP 535 Bad Credentials (#${failAttempts})` };
  };
  const retryResult = await dispatchEmail({
    type: 'user_order_confirmed',
    to: 'customer@example.com',
    orderId: 'ORD-RETRY-1',
    data: DEFAULT_EMAIL_TEMPLATES.user_order_confirmed.sampleData,
    overrideSettings: testReadySettings,
    overrideTemplates: DEFAULT_EMAIL_TEMPLATES,
    overridePermissions: permsAllOn,
    customTransport: failingTransport,
    skipPersistLog: true,
  });
  assert.equal(retryResult.success, false);
  assert.equal(failAttempts, 2, 'Failed dispatch must retry ONCE automatically (2 total attempts)');
  assert.equal(retryResult.attempts?.length, 2, 'Both attempts logged');
  assert.equal(retryResult.attempts?.[0].attemptNumber, 1);
  assert.equal(retryResult.attempts?.[1].attemptNumber, 2);
  assert.equal(retryResult.attempts?.[1].retryOfLogId, retryResult.attempts?.[0].id);
  assert.ok(retryResult.attempts?.[1].error?.includes('SMTP 535'));

  // Dedupe: same event for same orderId sends only once
  let dedupeCalls = 0;
  const okDedupeTransport = async () => {
    dedupeCalls++;
    return { ok: true, status: 'Delivered' as const };
  };
  const firstSend = await dispatchEmail({
    type: 'user_order_placed',
    to: testReadySettings.superAdminEmail,
    orderId: 'ORD-DEDUPE-99',
    data: DEFAULT_EMAIL_TEMPLATES.user_order_placed.sampleData,
    overrideSettings: testReadySettings,
    overrideTemplates: DEFAULT_EMAIL_TEMPLATES,
    overridePermissions: permsAllOn,
    customTransport: okDedupeTransport,
    skipPersistLog: true,
  });
  assert.equal(firstSend.success, true);
  assert.equal(dedupeCalls, 1);

  const duplicateSend = await dispatchEmail({
    type: 'user_order_placed',
    to: testReadySettings.superAdminEmail,
    orderId: 'ORD-DEDUPE-99',
    data: DEFAULT_EMAIL_TEMPLATES.user_order_placed.sampleData,
    overrideSettings: testReadySettings,
    overrideTemplates: DEFAULT_EMAIL_TEMPLATES,
    overridePermissions: permsAllOn,
    customTransport: okDedupeTransport,
    skipPersistLog: true,
  });
  assert.equal(duplicateSend.success, false, 'Duplicate dispatch for same order/event must be blocked');
  assert.equal(dedupeCalls, 1, 'Transport not called on duplicate');

  // Daily counter & retention helper checks
  const now = Date.now();
  const sampleLogs: EmailLog[] = [
    { ...sampleSuccessLog, id: 'today-1', status: 'Delivered', timestamp: new Date(now).toISOString() },
    { ...sampleSuccessLog, id: 'today-fail', status: 'Failed', timestamp: new Date(now).toISOString() },
    { ...sampleSuccessLog, id: 'old-9d', status: 'Delivered', timestamp: new Date(now - 9 * 86400000).toISOString() },
    { ...sampleSuccessLog, id: 'old-35d', status: 'Delivered', timestamp: new Date(now - 35 * 86400000).toISOString() },
  ];
  assert.equal(getTodaySentCount(sampleLogs, now), 1, 'Counts only today Delivered/Sent');
  assert.deepEqual(getExpiredLogIds(sampleLogs, null, now), [], 'Retention never(OFF) deletes 0');
  assert.deepEqual(getExpiredLogIds(sampleLogs, 7, now), ['old-9d', 'old-35d'], '7-day retention targets 9d + 35d');
  assert.deepEqual(getExpiredLogIds(sampleLogs, 10, now), ['old-35d'], '10-day retention targets 35d');
  assert.deepEqual(getExpiredLogIds(sampleLogs, 30, now), ['old-35d'], '30-day retention targets 35d');

  // 8. CHECK TRIGGER DEFINITIONS & UI SUBTITLE/BRACES CHECK
  assert.equal(GMAIL_TRIGGER_DEFINITIONS.length, 5, 'Canonical 5 triggers preserved');
  const uiPath = path.resolve('src/components/admin/AdminGmailAlerts.tsx');
  const uiSrc = fs.readFileSync(uiPath, 'utf8');
  assert.equal(uiSrc.includes('Live Engine Active'), false, 'False Live Engine Active badge removed');
  assert.equal(uiSrc.includes('Primary Inbox Deliverability'), false, 'Deliverability promise block removed');
  assert.equal(uiSrc.includes('SMTP & Notifications'), false, 'Old SMTP & Notifications tab removed');

  console.log('ALL GMAIL ALERTS & TEMPLATES REBUILD TESTS PASSED!');
}

run().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
