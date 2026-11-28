import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import type { Order, Product, TelegramBotSettings, TelegramStaffChatLink } from '../src/types/index.ts';
import { CATALOGUE_BY_ID } from '../src/lib/integrationCatalogue.ts';
import { DEFAULT_TELEGRAM_BOT_SETTINGS, DEFAULT_TELEGRAM_TEMPLATES } from '../src/lib/telegramBotService.ts';
import {
  buildMorningBriefingMessage,
  buildNewOrderPhotoDispatchPayload,
  buildTelegramOrderInlineButtons,
  checkTelegramPermissionIntersection,
  computeRetryBackoffMs,
  computeTelegramLogFigures,
  DEFAULT_TELEGRAM_PERMISSIONS,
  getGroupActiveCounts,
  getTriggerDestinationWarningBn,
  hasRawHtmlOrMustache,
  parseTelegramHtmlToLineBlocks,
  renderTelegramTemplateForOrder,
  resolveTargetChatsForEvent,
  serializeLineBlocksToTelegramHtml,
  shouldHoldForQuietHours,
  TELEGRAM_MASTER_VARIABLES,
  TELEGRAM_TRIGGER_GROUPS,
} from '../src/lib/telegramAutomationHelpers.ts';
import {
  appendServerTelegramLog,
  clearAllTelegramLogs,
  createTelegramBroadcastDraft,
  deleteTelegramLogsByIds,
  getServerTelegramLogs,
  getTelegramPermissionsFromStore,
  hasTelegramDispatchedOrderEvent,
  markTelegramDispatchedOrderEvent,
  recordTelegramDispatchOutcome,
  runTelegramLogRetentionCleanup,
  saveServerTelegramSettings,
  saveTelegramLogRetentionConfig,
  saveTelegramPermissionsToStore,
} from '../src/db/telegram.ts';
import { processTelegramWebhookUpdate } from '../src/server/telegramRoutes.ts';

function makeTempDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

const SAMPLE_REAL_ORDER: Order = {
  id: 'KNX-7788',
  customerId: 'cust_1',
  customerName: 'তানভীর আহমেদ',
  customerMobile: '01712345678',
  deliveryMobile: '01712345678',
  customerEmail: 'tanvir@example.com',
  division: 'Dhaka',
  district: 'Dhaka',
  upazila: 'Dhanmondi',
  fullAddress: 'বাড়ি ১২, রোড ৫',
  items: [
    {
      id: 'p1',
      name: 'প্রিমিয়াম পাঞ্জাবি',
      price: 690,
      quantity: 2,
      selectedVariant: 'M',
      image: 'https://cdn.kenaxbd.com/p1.jpg',
    } as any,
  ],
  subtotal: 1380,
  deliveryCharge: 120,
  discount: 100,
  total: 1400,
  paidAmount: 400,
  paymentMethod: 'Cash on Delivery',
  paymentStatus: 'Partial' as any,
  orderStatus: 'Pending' as any,
  orderDate: '2026-11-24',
  createdAt: new Date().toISOString(),
} as Order;

test('1. Integration card has all numbered Bangla steps, required bot fields & hints, and Mini App is deleted', () => {
  const tgCard = CATALOGUE_BY_ID['telegram'];
  assert.ok(tgCard, 'Telegram card must exist in Integration catalogue');
  assert.equal(tgCard.kind, 'communication');
  assert.equal(tgCard.gatedSidebarTab, 'telegram-bot');

  const fieldKeys = tgCard.fields.map((f) => f.key);
  assert.ok(fieldKeys.includes('botToken'));
  assert.ok(fieldKeys.includes('botUsername'));
  assert.ok(fieldKeys.includes('superAdminChatId'));
  assert.ok(fieldKeys.includes('adminChatIds'));
  assert.ok(fieldKeys.includes('moderatorChatIds'));
  assert.ok(fieldKeys.includes('channelId'));

  for (const field of tgCard.fields) {
    assert.ok(field.hintBn && field.hintBn.includes('এটা কোথায় পাবেন'), `Missing hintBn for ${field.key}`);
  }

  // Mini App library deleted & settings keys removed
  assert.equal(fs.existsSync(path.join(process.cwd(), 'src/lib/telegramWebApp.ts')), false);
  const defaultKeys = Object.keys(DEFAULT_TELEGRAM_BOT_SETTINGS);
  assert.equal(defaultKeys.some((k) => k.startsWith('telegramMiniApp')), false);

  // Saving legacy settings strips all 6 telegramMiniApp* keys cleanly
  const dir = makeTempDir('tg-miniapp-strip-');
  const saved = saveServerTelegramSettings(
    {
      enabled: true,
      telegramMiniAppEnabled: true,
      telegramMiniAppButtonTitle: 'Old',
    } as any,
    dir
  );
  assert.equal('telegramMiniAppEnabled' in saved, false);
  assert.equal('telegramMiniAppButtonTitle' in saved, false);
});

test('2. Triggers: 18 migrated + 10 new (28 total) with honest per-group counts and unconfigured destination warnings', () => {
  const allTriggers = TELEGRAM_TRIGGER_GROUPS.flatMap((g) => g.triggers);
  assert.equal(allTriggers.length, 28, 'Must have 18 existing + 10 new = 28 triggers');

  const counts = getGroupActiveCounts(DEFAULT_TELEGRAM_BOT_SETTINGS);
  const byId = Object.fromEntries(counts.map((c) => [c.groupId, c]));
  assert.equal(byId.new_order.active, 3);
  assert.equal(byId.new_order.total, 3);
  assert.equal(byId.customer_status.active, 7);
  assert.equal(byId.customer_status.total, 7);
  assert.equal(byId.staff_activity.active, 5);
  assert.equal(byId.staff_activity.total, 5);
  assert.equal(byId.public_channel.active, 3);
  assert.equal(byId.public_channel.total, 3);
  assert.equal(byId.smart_alerts.active, 0, 'All 10 new alerts MUST start OFF');
  assert.equal(byId.smart_alerts.total, 10);

  // Destination missing warning when Channel ID unset
  const channelTrigger = TELEGRAM_TRIGGER_GROUPS.find((g) => g.id === 'public_channel')!.triggers[0];
  const warn = getTriggerDestinationWarningBn(channelTrigger, {
    connected: true,
    superAdminChatId: '111',
    adminChatIds: [],
    moderatorChatIds: [],
    channelId: '',
  });
  assert.ok(warn && warn.includes('Channel ID'), 'Should warn explicitly in Bangla when Channel ID missing');
});

test('3. No-HTML / No-Mustache visual editor round-trip + exact real-order arithmetic preview', () => {
  // All 22 templates (12 migrated + 10 new) must exist
  assert.equal(Object.keys(DEFAULT_TELEGRAM_TEMPLATES).length, 22);
  assert.ok(TELEGRAM_MASTER_VARIABLES.length >= 40);

  // Parse legacy HTML template into visual line blocks — ZERO raw HTML or {{ }} in UI text!
  const legacyHtml = DEFAULT_TELEGRAM_TEMPLATES.admin_new_order.message;
  const blocks = parseTelegramHtmlToLineBlocks(legacyHtml);
  for (const b of blocks) {
    for (const seg of b.segments) {
      if (seg.kind === 'text') {
        assert.equal(hasRawHtmlOrMustache(seg.text), false, `Raw HTML/mustache leaked: ${seg.text}`);
      }
    }
  }
  // Round-trip serialize preserves variables cleanly
  const serialized = serializeLineBlocksToTelegramHtml(blocks);
  assert.ok(serialized.includes('{{orderId}}'));
  assert.ok(serialized.includes('{{customerName}}'));

  // Real-order preview arithmetic: 1380 + 120 - 100 = 1400; advance 400 -> due 1000
  const tpl = `<b>অর্ডার #{{orderId}}</b>\nসাবটোটাল: {{subtotal}} · ডেলিভারি: {{deliveryCharge}} · ছাড়: {{discountAmount}}\nমোট: {{totalAmount}} · বাকি: {{dueAmount}} · স্ট্যাটাস: {{orderStatus}}`;
  const realPrev = renderTelegramTemplateForOrder(tpl, SAMPLE_REAL_ORDER);
  assert.equal(realPrev.isSyntheticSample, false);
  assert.equal(realPrev.missingVariables.length, 0);
  assert.equal(realPrev.arithmeticSummary.subtotal, 1380);
  assert.equal(realPrev.arithmeticSummary.delivery, 120);
  assert.equal(realPrev.arithmeticSummary.discount, 100);
  assert.equal(realPrev.arithmeticSummary.total, 1400);
  assert.equal(realPrev.arithmeticSummary.advance, 400);
  assert.equal(realPrev.arithmeticSummary.due, 1000);
  assert.equal(realPrev.arithmeticSummary.reconciles, true);
  assert.equal(hasRawHtmlOrMustache(realPrev.plainText), false);

  // Synthetic sample fallback also reconciles cleanly
  const samplePrev = renderTelegramTemplateForOrder(tpl, null);
  assert.equal(samplePrev.isSyntheticSample, true);
  assert.equal(samplePrev.arithmeticSummary.reconciles, true);
});

test('4. Round-2 & Round-3 engines: per-chat routing, quiet hours, dedupe, consecutive failure Alert Center warning, retry backoff, photo & morning briefing', () => {
  // Per-chat routing
  const settings: TelegramBotSettings = {
    ...DEFAULT_TELEGRAM_BOT_SETTINGS,
    chatRouting: {
      '1001': ['finance_summary'],
      '2002': ['new_order', 'stock_ops'],
    },
  };
  const dest = {
    connected: true,
    superAdminChatId: '1001',
    adminChatIds: ['2002'],
    moderatorChatIds: [],
    channelId: '@kenax_ch',
  };
  assert.deepEqual(resolveTargetChatsForEvent('daily_sales_summary', settings, dest), ['1001']);
  assert.deepEqual(resolveTargetChatsForEvent('admin_new_order', settings, dest), ['2002']);

  // Quiet hours holds non-urgent at 01:30 AM, sends urgent immediately!
  const lateNight = new Date('2026-11-24T01:30:00');
  const qh = { enabled: true, startHour: '23:00', endHour: '08:00' };
  assert.equal(shouldHoldForQuietHours('low_stock_alert', lateNight, qh), true);
  assert.equal(shouldHoldForQuietHours('large_order_alert', lateNight, qh), false);
  assert.equal(shouldHoldForQuietHours('high_risk_fraud_order', lateNight, qh), false);
  assert.equal(shouldHoldForQuietHours('delivery_failed_alert', lateNight, qh), false);

  // Dedupe ledger
  const dir = makeTempDir('tg-r2-');
  assert.equal(hasTelegramDispatchedOrderEvent('KNX-7788', 'admin_new_order', dir), false);
  markTelegramDispatchedOrderEvent('KNX-7788', 'admin_new_order', dir);
  assert.equal(hasTelegramDispatchedOrderEvent('KNX-7788', 'admin_new_order', dir), true);

  // Consecutive failure threshold warning -> Alert Center callback
  let warnedCount = 0;
  for (let i = 1; i <= 3; i++) {
    recordTelegramDispatchOutcome({
      ok: false,
      errorMessage: '403 Forbidden',
      threshold: 3,
      dataDir: dir,
      onWarningThresholdReached: (c) => {
        warnedCount = c;
      },
    });
  }
  assert.equal(warnedCount, 3, 'Alert Center warning must fire at 3 consecutive failures');

  // Retry backoff 2m -> 10m -> 30m
  assert.equal(computeRetryBackoffMs(1), 2 * 60 * 1000);
  assert.equal(computeRetryBackoffMs(2), 10 * 60 * 1000);
  assert.equal(computeRetryBackoffMs(3), 30 * 60 * 1000);

  // Product photo dispatch payload on new order
  const withPhoto = buildNewOrderPhotoDispatchPayload(SAMPLE_REAL_ORDER, '<b>Order</b>', true);
  assert.equal(withPhoto.method, 'sendPhoto');
  const noPhotoOrder = { ...SAMPLE_REAL_ORDER, items: [{ id: 'p2', name: 'NoImg', price: 500, quantity: 1 }] as any };
  const withoutPhoto = buildNewOrderPhotoDispatchPayload(noPhotoOrder, '<b>Order</b>', true);
  assert.equal(withoutPhoto.method, 'sendMessage');

  // Morning briefing computes real totals
  const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const briefing = buildMorningBriefingMessage({
    orders: [
      SAMPLE_REAL_ORDER,
      { ...SAMPLE_REAL_ORDER, id: 'KNX-7700', orderStatus: 'Delivered' as any, createdAt: yesterday },
    ],
    products: [{ id: 'p1', name: 'পাঞ্জাবি', stock: 2 } as unknown as Product],
    courierDuesTotal: 8500,
  });
  assert.equal(briefing.yesterdayOrdersCount, 1);
  assert.equal(briefing.yesterdaySalesTotal, 1400);
  assert.equal(briefing.pendingCount, 1);
  assert.equal(briefing.lowStockCount, 1);
  assert.equal(briefing.courierDuesTotal, 8500);
});

test('5. Telegram Permissions (ALL OFF default) + Two-Way Webhook strict enforcement + Owner Undo + Broadcast Approval', async () => {
  const dir = makeTempDir('tg-webhook-');

  // All 10 permissions MUST start OFF
  const initialPerms = getTelegramPermissionsFromStore(dir);
  for (const val of Object.values(DEFAULT_TELEGRAM_PERMISSIONS)) {
    assert.equal(val, false);
  }
  assert.equal(initialPerms.viewOrders, false);
  assert.equal(initialPerms.statusConfirm, false);
  assert.equal(initialPerms.channelBroadcast, false);

  const ordersStore: Order[] = [{ ...SAMPLE_REAL_ORDER }];
  const activities: any[] = [];
  const sentMessages: Array<{ chatId: string; text: string; replyMarkup?: any }> = [];

  const staffLinks: TelegramStaffChatLink[] = [
    { staffId: 'st_mod', staffName: 'মডারেটর রাকিব', staffRole: 'moderator', chatId: '5001', linkedAt: new Date().toISOString() },
    { staffId: 'st_owner', staffName: 'মালিক সাদিক', staffRole: 'super_admin', chatId: '9001', linkedAt: new Date().toISOString() },
  ];

  const baseDeps = (perms = initialPerms) => ({
    botToken: 'fake-token',
    settings: { ...DEFAULT_TELEGRAM_BOT_SETTINGS, staffChatLinks: staffLinks },
    destinations: {
      connected: true,
      superAdminChatId: '9001',
      adminChatIds: [],
      moderatorChatIds: ['5001'],
      channelId: '@kenax_ch',
    },
    permissions: perms,
    orders: ordersStore,
    products: [{ id: 'p1', name: 'পাঞ্জাবি', stock: 3 } as unknown as Product],
    dataDir: dir,
    updateOrder: (orderId: string, patch: Partial<Order>) => {
      const idx = ordersStore.findIndex((o) => o.id === orderId);
      if (idx < 0) return null;
      ordersStore[idx] = { ...ordersStore[idx], ...patch };
      return ordersStore[idx];
    },
    recordActivity: (entry: any) => activities.push(entry),
    sendMessage: async (p: any) => {
      sentMessages.push(p);
      return { ok: true, messageId: sentMessages.length };
    },
  });

  // (a) Stranger chat -> IGNORED SILENTLY (zero message sent!)
  const strangerRes = await processTelegramWebhookUpdate(
    { message: { chat: { id: 999999 }, text: '#KNX-7788' } },
    baseDeps()
  );
  assert.equal(strangerRes.handled, false);
  assert.equal(sentMessages.length, 0);

  // (b) Linked staff with toggle OFF -> REFUSED in Bangla!
  const offRes = await processTelegramWebhookUpdate(
    { message: { chat: { id: 5001 }, text: '#KNX-7788' } },
    baseDeps(initialPerms)
  );
  assert.equal(offRes.actionType, 'order_lookup_denied');
  assert.ok(offRes.replyText?.includes('বন্ধ আছে'));

  // (c) Enable viewOrders + statusConfirm + statusCancel, test Moderator vs Role Intersection!
  const enabledPerms = saveTelegramPermissionsToStore(
    { viewOrders: true, statusConfirm: true, statusCancel: true, statusDeliveredPayment: true },
    'Owner',
    dir
  );

  // Moderator role CANNOT cancel (exceeds role!) even when statusCancel toggle is ON!
  const modCancelCheck = checkTelegramPermissionIntersection({
    staffRole: 'moderator',
    telegramPermissions: enabledPerms,
    action: 'statusCancel',
  });
  assert.equal(modCancelCheck.allowed, false, 'Telegram must NEVER grant more than staff role allows');

  // Lookup order -> only valid forward-only buttons for moderator (Confirm ONLY, NO cancel, NO courier booking!)
  const buttons = buildTelegramOrderInlineButtons(ordersStore[0], staffLinks[0], enabledPerms);
  assert.equal(buttons.length, 1);
  assert.equal(buttons[0].targetStage, 'Confirmed');

  // Moderator tries to tap cancel callback -> REFUSED!
  const modCancelRes = await processTelegramWebhookUpdate(
    { callback_query: { id: 'cb1', message: { chat: { id: 5001 } }, data: 'ord:KNX-7788:Cancelled' } },
    baseDeps(enabledPerms)
  );
  assert.equal(modCancelRes.actionType, 'order_status_denied');
  assert.equal(ordersStore[0].orderStatus, 'Pending');

  // Moderator taps Confirm -> ALLOWED, updates order + writes Timeline & Activity Log marked "Telegram থেকে · ..."
  const modConfirmRes = await processTelegramWebhookUpdate(
    { callback_query: { id: 'cb2', message: { chat: { id: 5001 } }, data: 'ord:KNX-7788:Confirmed' } },
    baseDeps(enabledPerms)
  );
  assert.equal(modConfirmRes.actionType, 'order_status_updated');
  assert.equal(ordersStore[0].orderStatus, 'Confirmed');
  assert.ok(activities.some((a) => String(a.details).includes('Telegram থেকে · মডারেটর রাকিব')));

  // Moderator tries Owner Undo -> REFUSED!
  const modUndoRes = await processTelegramWebhookUpdate(
    { callback_query: { id: 'cb3', message: { chat: { id: 5001 } }, data: `undo:${modConfirmRes.undoToken}` } },
    baseDeps(enabledPerms)
  );
  assert.equal(modUndoRes.actionType, 'undo_denied_non_owner');
  assert.equal(ordersStore[0].orderStatus, 'Confirmed');

  // Super Admin (Owner) taps Undo -> SUCCEEDS, rolls back to Pending with "Telegram ভুল সংশোধন"
  const ownerUndoRes = await processTelegramWebhookUpdate(
    { callback_query: { id: 'cb4', message: { chat: { id: 9001 } }, data: `undo:${modConfirmRes.undoToken}` } },
    baseDeps(enabledPerms)
  );
  assert.equal(ownerUndoRes.actionType, 'order_undone');
  assert.equal(ordersStore[0].orderStatus, 'Pending');
  assert.ok(activities.some((a) => String(a.details).includes('ভুল সংশোধন')));

  // Broadcast Owner Approval Flow: draft does NOT post until owner taps ✅ অনুমোদন
  const draft = createTelegramBroadcastDraft(
    { messageHtml: '<b>ফ্ল্যাশ অফার</b>', createdBy: 'Manager', channelId: '@kenax_ch' },
    dir
  );
  assert.equal(draft.status, 'pending_owner_approval');

  const approveRes = await processTelegramWebhookUpdate(
    { callback_query: { id: 'cb5', message: { chat: { id: 9001 } }, data: `bcast:${draft.id}:approve` } },
    baseDeps(enabledPerms)
  );
  assert.equal(approveRes.actionType, 'broadcast_posted');
  assert.equal(approveRes.broadcastUpdated?.status, 'posted');
  assert.ok(sentMessages.some((m) => m.chatId === '@kenax_ch' && m.text.includes('ফ্ল্যাশ অফার')));
});

test('6. Dispatch logs: test-stamp excluded from production totals + honest retention cleanup & manual delete', () => {
  const dir = makeTempDir('tg-logs-');
  const now = Date.now();
  const tenDaysAgo = new Date(now - 10 * 24 * 60 * 60 * 1000).toISOString();

  const prod1 = appendServerTelegramLog(
    {
      eventType: 'admin_new_order',
      recipientChatId: '123456789',
      recipientType: 'super_admin',
      status: 'sent',
      messagePreview: 'Production order',
      timestamp: tenDaysAgo,
    },
    dir
  );
  appendServerTelegramLog(
    {
      eventType: 'admin_new_order',
      recipientChatId: '123456789',
      recipientType: 'super_admin',
      status: 'failed',
      messagePreview: 'Failed dispatch',
    },
    dir
  );
  const testEntry = appendServerTelegramLog(
    {
      eventType: 'admin_new_order',
      recipientChatId: '123456789',
      recipientType: 'super_admin',
      status: 'sent',
      messagePreview: 'Live test send',
      isTest: true,
    },
    dir
  );

  // Test send MUST be excluded from production totals!
  const logs = getServerTelegramLogs(100, dir);
  const figs = computeTelegramLogFigures(logs);
  assert.equal(figs.totalDispatches, 2);
  assert.equal(figs.successCount, 1);
  assert.equal(figs.failedCount, 1);
  assert.equal(figs.testCount, 1);

  // Destination is masked in stored logs
  assert.equal(prod1.recipientChatId, '••••6789');

  // Auto-delete OFF -> cleanup deletes NOTHING
  saveTelegramLogRetentionConfig({ autoDeleteEnabled: false, retentionDays: 7 }, dir);
  const noRun = runTelegramLogRetentionCleanup(now, dir);
  assert.equal(noRun.ran, false);
  assert.equal(noRun.deletedCount, 0);

  // Auto-delete ON (7 days) -> deletes only the 10-day-old entry
  saveTelegramLogRetentionConfig({ autoDeleteEnabled: true, retentionDays: 7 }, dir);
  const cleaned = runTelegramLogRetentionCleanup(now, dir);
  assert.equal(cleaned.ran, true);
  assert.equal(cleaned.deletedCount, 1);
  assert.equal(cleaned.remainingCount, 2);

  // Manual single delete + clear all
  assert.equal(deleteTelegramLogsByIds([testEntry.id], dir), 1);
  assert.equal(clearAllTelegramLogs(dir), 1);
  assert.equal(getServerTelegramLogs(100, dir).length, 0);
});
