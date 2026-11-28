import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { IntegrationsStore } from '../src/db/integrationsStore.ts';
import {
  getAllWhatsAppWebhookLogs,
  logWhatsAppWebhook,
  saveWhatsAppWebhookRetentionConfig,
  runWebhookLogRetentionCleanup,
  deleteWhatsAppWebhookLogs,
  clearAllWhatsAppWebhookLogs,
} from '../src/db/whatsapp.ts';
import { DEFAULT_WHATSAPP_SETTINGS, DEFAULT_WHATSAPP_TEMPLATES } from '../src/lib/whatsappService.ts';
import {
  ORDER_STATUS_MAPPING_ROWS,
  buildInitialStatusTemplateMap,
  computeWhatsAppLogFigures,
  detectPlaceholderNumberWarning,
  evaluate24hCustomerWindow,
  hasRawTemplateBraces,
  isTemplateApprovedForMeta,
  parseTemplateToSegments,
  renderTemplateForOrderStrict,
  renderTemplateSamplePreview,
  resolveWhatsAppConnectionState,
  serializeSegmentsToTemplate,
} from '../src/lib/whatsappAutomationHelpers.ts';
import type { Order, WhatsAppEventType, WhatsAppMessageRecord } from '../src/types/index.ts';

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed += 1;
  console.log(`PASS [${passed}]: ${name}`);
}

// 1. Integration-Gated Visibility (§0A): Auto-migration + Disconnect (hides) + Reconnect (returns)
test('Integration-gated visibility auto-migrates live WhatsApp and toggles on disconnect/reconnect', () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kenax-wa-gate-'));
  try {
    // Seed existing live WhatsApp message evidence (mirrors workspace data/server_whatsapp_messages.json)
    fs.writeFileSync(
      path.join(tempDir, 'server_whatsapp_messages.json'),
      JSON.stringify([
        {
          id: 'wamid.test_live_1',
          direction: 'outgoing',
          from: '1282711991587859',
          to: '8801800000012',
          text: 'Live order ping',
          messageType: 'text',
          status: 'sent',
          timestamp: '2026-09-16T15:04:29.527Z',
        },
      ]),
      'utf-8'
    );

    const store = new IntegrationsStore(tempDir);
    store.autoMigrateLegacyIntegrationsOnce();

    const dayOne = store.getAllPublicStates();
    assert.equal(dayOne.gatedTabs.whatsapp, true, 'WhatsApp tab must be visible on day one after auto-migration');
    assert.ok(store.getRecord('whatsapp'), 'WhatsApp record must exist in registry after migration');

    // Disconnect -> tab hides, data retained (mirrors POST /api/admin/integrations/:id/disconnect)
    const existingRec = store.getRecord('whatsapp')!;
    store.revokeSecrets('whatsapp');
    store.upsertRecord({
      ...existingRec,
      status: 'disconnected',
      disconnected: true,
      secretMeta: {},
      updatedAt: new Date().toISOString(),
    });
    const afterDisconnect = store.getAllPublicStates();
    assert.equal(afterDisconnect.gatedTabs.whatsapp, false, 'WhatsApp tab must hide immediately on disconnect');
    assert.equal(store.getRecord('whatsapp')?.disconnected, true, 'Disconnected flag persisted without wiping record');

    // Reconnect -> tab returns (mirrors POST /api/admin/integrations/:id/connect)
    const secretMeta = store.setSecrets('whatsapp', { accessToken: 'test_token_value_1234' });
    store.upsertRecord({
      ...existingRec,
      status: 'connected',
      disconnected: false,
      publicConfig: { phoneNumberId: '1282711991587859', businessPhone: '+8801719143897' },
      secretMeta,
      updatedAt: new Date().toISOString(),
    });
    const afterReconnect = store.getAllPublicStates();
    assert.equal(afterReconnect.gatedTabs.whatsapp, true, 'WhatsApp tab must return on reconnect');
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

// 2. All 15 stored templates migrate intact through chip parse/serialize round-trip with ZERO raw {{ }} in UI
test('All 15 stored templates parse to Bangla chips with zero raw braces and round-trip intact', () => {
  const keys = Object.keys(DEFAULT_WHATSAPP_TEMPLATES) as WhatsAppEventType[];
  assert.equal(keys.length, 15, 'Exactly 15 stored templates must exist');

  for (const k of keys) {
    const tpl = DEFAULT_WHATSAPP_TEMPLATES[k];
    const segments = parseTemplateToSegments(tpl.message);
    for (const seg of segments) {
      if (seg.type === 'chip') {
        assert.equal(hasRawTemplateBraces(seg.labelBn), false, `Chip label for ${seg.token} must never contain braces`);
        assert.ok(seg.labelBn.trim().length > 0, `Chip label for ${seg.token} must be non-empty Bangla`);
      } else {
        assert.equal(hasRawTemplateBraces(seg.value), false, `Text segment in ${k} must never contain raw braces`);
      }
    }

    const roundTrip = serializeSegmentsToTemplate(segments);
    assert.equal(roundTrip, tpl.message, `Template ${k} must round-trip with zero content loss`);

    const sample = renderTemplateSamplePreview(tpl.message);
    assert.equal(hasRawTemplateBraces(sample.previewText), false, `Sample preview for ${k} must contain zero raw braces`);
  }

  // Numbered Meta variables {{1}}..{{3}} also convert to friendly Bangla chips
  const numberedSegs = parseTemplateToSegments('প্রিয় {{1}}, আপনার অর্ডার #{{2}} মোট ৳{{3}}।');
  const chipLabels = numberedSegs.filter((s) => s.type === 'chip').map((s) => (s as any).labelBn);
  assert.deepEqual(chipLabels, ['কাস্টমারের নাম', 'অর্ডার নম্বর', 'মোট টাকা']);

  // Delivery-charge reconciliation line present on money templates
  const preview = renderTemplateSamplePreview('মোট টাকা: ৳{{totalAmount}}');
  assert.ok(preview.previewText.includes('ডেলিভারি চার্জ'), 'Sample preview must include delivery charge line');
  assert.ok(preview.reconciliationLineBn.includes('১,৩৮০') && preview.reconciliationLineBn.includes('১২০') && preview.reconciliationLineBn.includes('১,৫০০'));
});

// 3. 9-Status Mapping Table + 5 Legacy Trigger Checkboxes Migration Outcome
test('9-status mapping table migrates legacy triggers honestly and flags non-1-to-1 triggers', () => {
  assert.equal(ORDER_STATUS_MAPPING_ROWS.length, 9, 'Mapping table must have exactly 9 order situations');
  const outcome = buildInitialStatusTemplateMap(DEFAULT_WHATSAPP_SETTINGS);

  assert.equal(outcome.statusTemplateMap.new_order, 'order_placed');
  assert.equal(outcome.statusTemplateMap.confirmed, 'order_confirmed');
  assert.equal(outcome.statusTemplateMap.packed, 'none');
  assert.equal(outcome.statusTemplateMap.shipped, 'order_shipped');
  assert.equal(outcome.statusTemplateMap.delivered, 'order_delivered');
  assert.equal(outcome.statusTemplateMap.delivery_failed, 'none');
  assert.equal(outcome.statusTemplateMap.cancelled, 'order_cancelled');
  assert.equal(outcome.statusTemplateMap.returned, 'none');
  assert.equal(outcome.statusTemplateMap.payment_due, 'none');

  const flaggedKeys = outcome.flaggedLegacyTriggers.map((f) => f.triggerKey);
  assert.ok(flaggedKeys.includes('autoSendToPinnedAdmin'), 'Must flag autoSendToPinnedAdmin');
  assert.ok(flaggedKeys.includes('autoSendOnRegistration'), 'Must flag autoSendOnRegistration');
  assert.ok(flaggedKeys.includes('autoSendOnPaymentUpdate'), 'Must flag autoSendOnPaymentUpdate');

  // Honest Meta approval default is draft (never faked as approved)
  assert.equal(isTemplateApprovedForMeta(DEFAULT_WHATSAPP_TEMPLATES.order_placed), false);
  assert.equal(
    isTemplateApprovedForMeta({ ...DEFAULT_WHATSAPP_TEMPLATES.order_placed, metaApprovalStatus: 'approved' }),
    true
  );
});

// 4. 1-Click Order Sender — Real Customer Info + Strict Unfilled-Chip Guard
test('1-Click Order Sender fills real customer data and blocks send when any variable or phone is missing', () => {
  const sampleOrder = {
    id: 'KNX-9001',
    customerName: 'তানভীর আহমেদ',
    deliveryName: 'তানভীর আহমেদ',
    deliveryMobile: '01711223344',
    customerMobile: '01711223344',
    deliveryAddress: 'বাসা ৭, রোড ৩',
    deliveryUpazila: 'মিরপুর',
    deliveryDistrict: 'ঢাকা',
    deliveryDivision: 'ঢাকা',
    totalAmount: 1500,
    deliveryCharge: 120,
    paidAmount: 0,
    dueAmount: 1500,
    paymentMethod: 'COD',
    orderStatus: 'Pending',
    items: [{ product: { name: 'কটন শার্ট' }, quantity: 1 }],
  } as unknown as Order;

  // Complete order + order_placed template -> canSend true, real customer phone used
  const okRender = renderTemplateForOrderStrict(
    'প্রিয় {{customerName}}, অর্ডার #{{orderId}} মোট ৳{{totalAmount}}। ঠিকানা: {{fullAddress}}',
    sampleOrder,
    { siteName: 'KenaX BD', helpline: '+8801719143897' }
  );
  assert.equal(okRender.canSend, true);
  assert.equal(okRender.customerPhone, '01711223344');
  assert.equal(okRender.missingVariables.length, 0);
  assert.equal(hasRawTemplateBraces(okRender.renderedText), false);

  // Order without tracking/courier + order_shipped template -> MUST block send!
  const blockedRender = renderTemplateForOrderStrict(
    DEFAULT_WHATSAPP_TEMPLATES.order_shipped.message,
    sampleOrder,
    { siteName: 'KenaX BD', helpline: '+8801719143897' }
  );
  assert.equal(blockedRender.canSend, false, 'Must disable send when trackingNumber/courierName is missing');
  const missingTokens = blockedRender.missingVariables.map((m) => m.token);
  assert.ok(missingTokens.includes('trackingNumber'));
  assert.ok(missingTokens.includes('courierName'));

  // Order missing phone -> MUST block send (NEVER substitute store number!)
  const noPhoneOrder = { ...sampleOrder, deliveryMobile: '', customerMobile: '' } as unknown as Order;
  const noPhoneRender = renderTemplateForOrderStrict('হ্যালো {{customerName}}', noPhoneOrder);
  assert.equal(noPhoneRender.hasCustomerPhone, false);
  assert.equal(noPhoneRender.canSend, false);
});

// 5. Inbox 24h Window Rule + Plain Text Figures from Unified Log
test('24-hour customer service window evaluator and plain text figures strictly match message log', () => {
  const nowMs = new Date('2026-11-24T12:00:00.000Z').getTime();

  // Active 24h window (incoming 2 hours ago)
  const activeWin = evaluate24hCustomerWindow(
    [
      {
        id: 'm1',
        direction: 'incoming',
        from: '8801711223344',
        text: 'অর্ডার কতদূর?',
        messageType: 'text',
        status: 'received',
        timestamp: '2026-11-24T10:00:00.000Z',
      },
    ],
    nowMs
  );
  assert.equal(activeWin.isActive, true);

  // Expired 24h window (incoming 30 hours ago)
  const expiredWin = evaluate24hCustomerWindow(
    [
      {
        id: 'm2',
        direction: 'incoming',
        from: '8801711223344',
        text: 'হ্যালো',
        messageType: 'text',
        status: 'read',
        timestamp: '2026-11-23T06:00:00.000Z',
      },
    ],
    nowMs
  );
  assert.equal(expiredWin.isActive, false);
  assert.ok(expiredWin.reasonBn.includes('২৪ ঘণ্টা'));

  // Brand-new chat (no incoming message yet)
  const newChatWin = evaluate24hCustomerWindow([], nowMs);
  assert.equal(newChatWin.isActive, false);

  // Plain text figures — empty log
  const emptyFigs = computeWhatsAppLogFigures([], new Date('2026-11-24T12:00:00.000Z'));
  assert.equal(emptyFigs.hasAnyActivity, false);
  assert.equal(emptyFigs.sentToday, 0);
  assert.equal(emptyFigs.receivedToday, 0);
  assert.equal(emptyFigs.totalConversations, 0);
  assert.equal(emptyFigs.unreadCount, 0);

  // Plain text figures — real mixed log
  const todayIso = new Date().toISOString();
  const yesterdayIso = new Date(Date.now() - 36 * 60 * 60 * 1000).toISOString();
  const sampleMsgs: WhatsAppMessageRecord[] = [
    { id: '1', direction: 'outgoing', from: '1282711991587859', to: '8801711000001', text: 'A', messageType: 'text', status: 'sent', timestamp: todayIso },
    { id: '2', direction: 'incoming', from: '8801711000001', to: '1282711991587859', text: 'B', messageType: 'text', status: 'received', timestamp: todayIso },
    { id: '3', direction: 'incoming', from: '8801711000002', to: '1282711991587859', text: 'C', messageType: 'text', status: 'read', timestamp: yesterdayIso },
  ];
  const figs = computeWhatsAppLogFigures(sampleMsgs);
  assert.equal(figs.hasAnyActivity, true);
  assert.equal(figs.sentToday, 1);
  assert.equal(figs.receivedToday, 1);
  assert.equal(figs.totalConversations, 2);
  assert.equal(figs.unreadCount, 1);
});

// 6. Honest Connection State & Placeholder Number Detection
test('Honest connection state never fakes connected and detects placeholder numbers non-destructively', () => {
  const unconfigured = resolveWhatsAppConnectionState({
    isConfigured: false,
    hasAccessToken: false,
    hasPhoneNumberId: true,
  });
  assert.equal(unconfigured.badgeLabelBn, 'যাচাই হয়নি');
  assert.equal(unconfigured.deliveryModeLabelBn, 'ডিরেক্ট লিংক (wa.me)');

  const untested = resolveWhatsAppConnectionState({
    isConfigured: true,
    hasAccessToken: true,
    hasPhoneNumberId: true,
    lastTestOk: null,
    lastActivityAt: null,
  });
  assert.equal(untested.badgeLabelBn, 'যাচাই হয়নি');
  assert.equal(untested.deliveryModeLabelBn, 'Official Meta Cloud API');

  const verified = resolveWhatsAppConnectionState({
    isConfigured: true,
    hasAccessToken: true,
    hasPhoneNumberId: true,
    lastTestOk: true,
    lastActivityAt: '2026-11-24T00:00:00.000Z',
  });
  assert.equal(verified.badgeLabelBn, 'সংযুক্ত আছে');
  assert.equal(verified.deliveryModeLabelBn, 'Official Meta Cloud API');

  assert.ok(detectPlaceholderNumberWarning('8801800000000'), 'Placeholder businessNumber must trigger warning');
  assert.equal(detectPlaceholderNumberWarning('+8801719143897'), null, 'Real number must not trigger warning');
});

// 7. Webhook Audit Logs Retention (Lazy Auto-Delete ON/OFF) + Manual Selected & Clear-All Delete
test('Webhook log lazy retention deletes expired entries only when ON and supports manual selected/clear-all delete', () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kenax-wa-whk-'));
  try {
    const nowMs = new Date('2026-11-24T12:00:00.000Z').getTime();
    const tenDaysAgo = new Date(nowMs - 10 * 24 * 60 * 60 * 1000).toISOString();
    const fiveDaysAgo = new Date(nowMs - 5 * 24 * 60 * 60 * 1000).toISOString();
    const oneHourAgo = new Date(nowMs - 1 * 60 * 60 * 1000).toISOString();

    logWhatsAppWebhook({ id: 'whk_old', receivedAt: tenDaysAgo, type: 'message_text', summary: 'Old', result: 'success', rawPayload: {} }, tempDir);
    logWhatsAppWebhook({ id: 'whk_mid', receivedAt: fiveDaysAgo, type: 'status_delivered', summary: 'Mid', result: 'success', rawPayload: {} }, tempDir);
    logWhatsAppWebhook({ id: 'whk_new', receivedAt: oneHourAgo, type: 'status_read', summary: 'New', result: 'success', rawPayload: {} }, tempDir);

    // OFF -> nothing auto-deletes
    saveWhatsAppWebhookRetentionConfig({ autoDeleteEnabled: false, retentionDays: 7 }, tempDir);
    const offRun = runWebhookLogRetentionCleanup(nowMs, tempDir);
    assert.equal(offRun.deletedCount, 0);
    assert.equal(getAllWhatsAppWebhookLogs(tempDir).length, 3);

    // ON (7 days) -> lazily expires the 10-day-old entry & records lastCleanupAt
    saveWhatsAppWebhookRetentionConfig({ autoDeleteEnabled: true, retentionDays: 7 }, tempDir);
    const onRun = runWebhookLogRetentionCleanup(nowMs, tempDir);
    assert.equal(onRun.deletedCount, 1);
    assert.equal(onRun.remainingCount, 2);
    assert.equal(onRun.config.lastCleanupAt, new Date(nowMs).toISOString());

    // Manual delete selected
    const delSel = deleteWhatsAppWebhookLogs(['whk_mid'], tempDir);
    assert.equal(delSel.deletedCount, 1);
    assert.equal(delSel.remaining.length, 1);
    assert.equal(delSel.remaining[0].id, 'whk_new');

    // Manual clear all
    const cleared = clearAllWhatsAppWebhookLogs(tempDir);
    assert.equal(cleared.deletedCount, 1);
    assert.equal(cleared.remaining.length, 0);
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

// 8. Static UI Audit: Charts Removed, Settings Sub-Tab Removed, Palette & Responsive Structure Present
test('Static UI audit confirms charts removed, credentials sub-tab removed, Bangla chrome & responsive classes present', () => {
  const mainUi = fs.readFileSync(path.join(process.cwd(), 'src/components/admin/AdminWhatsAppAutomation.tsx'), 'utf-8');
  const inboxUi = fs.readFileSync(path.join(process.cwd(), 'src/components/admin/whatsapp/WhatsAppInboxPanel.tsx'), 'utf-8');
  const tplUi = fs.readFileSync(path.join(process.cwd(), 'src/components/admin/whatsapp/WhatsAppTemplatesPanel.tsx'), 'utf-8');
  const whkUi = fs.readFileSync(path.join(process.cwd(), 'src/components/admin/whatsapp/WhatsAppWebhookLogsPanel.tsx'), 'utf-8');

  // Zero charts
  for (const forbidden of ['SaasDonutChart', 'SaasBarChart', 'SaasLineAreaChart', 'CollapsibleAnalyticsPanel', 'AdminCharts']) {
    assert.equal(mainUi.includes(forbidden), false, `Chart reference ${forbidden} must be completely removed`);
  }

  // Zero Settings & API Credentials sub-tab
  assert.equal(mainUi.includes("activeSubTab === 'settings'"), false, 'Settings sub-tab must be removed');
  assert.equal(mainUi.includes('WHATSAPP_ACCESS_TOKEN'), false, 'No credentials UI inside WhatsApp Automation tab');

  // Required controls & labels present
  assert.ok(mainUi.includes('Integration-এ যান'), 'Must include Integration-এ যান button');
  assert.ok(mainUi.includes('আজ পাঠানো') && mainUi.includes('আজ এসেছে') && mainUi.includes('মোট conversation') && mainUi.includes('পড়া হয়নি'));
  assert.ok(mainUi.indexOf("id: 'inbox'") < mainUi.indexOf("id: 'webhooks'"), 'Webhook logs tab sits beside Inbox');
  assert.ok(mainUi.includes('#0F766E') && mainUi.includes('#F2A007') && mainUi.includes('#FFF9EC'), 'Brand palette applied');
  assert.ok(inboxUi.includes('নতুন চ্যাট') && inboxUi.includes('hidden lg:flex'), 'Inbox includes New Chat and mobile split-pane swap');
  assert.ok(tplUi.includes('নমুনা') && tplUi.includes('Meta অনুমোদিত') && tplUi.includes('খসড়া'), 'Templates panel includes sample label and Meta status');
  assert.ok(whkUi.includes('অটো ডিলিট') && whkUi.includes('সব মুছুন') && whkUi.includes('hidden md:block') && whkUi.includes('md:hidden'), 'Webhook logs include retention, clear-all, and responsive table/cards');
});

console.log(`\nALL ${passed} WHATSAPP AUTOMATION REBUILD TESTS PASSED.`);
