import type express from 'express';
import type {
  Order,
  Product,
  ScheduledTelegramBroadcast,
  TelegramBotSettings,
  TelegramEventType,
  TelegramPermissionsConfig,
  TelegramStaffChatLink,
  UserRole,
} from '../types/index.ts';
import { integrationsStore } from '../db/integrationsStore.ts';
import { appendActivityLogToStore } from '../db/activityLogs.ts';
import { getAllOrdersFromStore, updateOrderInStore } from '../db/orders.ts';
import { getProductTotalStock } from '../utils/stockUtils.ts';
import {
  appendServerTelegramLog,
  clearAllTelegramLogs,
  consumeTelegramUndoToken,
  createTelegramBroadcastDraft,
  createTelegramUndoToken,
  deleteTelegramLogsByIds,
  dispatchTelegramMessageFromServer,
  drainQuietTelegramQueue,
  enqueueQuietTelegramAlert,
  enqueueTelegramRetryItem,
  getQuietTelegramQueue,
  getScheduledTelegramBroadcasts,
  getServerTelegramLogs,
  getServerTelegramSettings,
  getTelegramHealthState,
  getTelegramLogRetentionConfig,
  getTelegramPermissionsFromStore,
  getTelegramRetryQueue,
  hasTelegramDispatchedOrderEvent,
  markTelegramDispatchedOrderEvent,
  recordTelegramDispatchOutcome,
  runTelegramLogRetentionCleanup,
  saveTelegramLogRetentionConfig,
  saveTelegramPermissionsToStore,
  saveTelegramRetryQueue,
  updateScheduledTelegramBroadcast,
} from '../db/telegram.ts';
import {
  buildMorningBriefingMessage,
  buildTelegramOrderInlineButtons,
  buildTelegramOrderLookupSummaryHtml,
  checkTelegramPermissionIntersection,
  computeRetryBackoffMs,
  computeTelegramLogFigures,
  escapeTelegramHtmlText,
  evaluateTelegramOrderTransition,
  maskTelegramDestination,
  parseChatIdList,
  resolveTargetChatsForEvent,
  shouldHoldForQuietHours,
  TELEGRAM_DIVIDER_LINE,
  TELEGRAM_PERMANENT_MENU_BUTTONS,
  type TelegramIntegrationDestinations,
} from '../lib/telegramAutomationHelpers.ts';
import {
  computeOrderAgeInfo,
  computeOrderFinancials,
  formatMoney,
  normalizeCanonicalStage,
  STAGE_META,
  toBanglaDigits,
  type CanonicalOrderStage,
} from '../utils/orderStatusMachine.ts';

// Helper: read live Telegram Integration config (never exposes botToken!)
export function getTelegramIntegrationSnapshot(): TelegramIntegrationDestinations & {
  hasToken: boolean;
  lastTestedAt: string | null;
  lastTestOk: boolean | null;
  lastTestMessageBn: string | null;
  botUrl: string;
} {
  const rec = integrationsStore.getRecord('telegram');
  const disconnected = integrationsStore.isDisconnected('telegram');
  const token = integrationsStore.getSecret('telegram', 'botToken');
  const pub = rec?.publicConfig || {};
  const connected = !disconnected && Boolean(token) && rec?.status === 'connected';
  const botUsername = String(pub.botUsername || '').replace(/^@/, '').trim();

  return {
    connected,
    hasToken: Boolean(token),
    botUsername,
    botUrl: botUsername ? `https://t.me/${botUsername}` : '',
    superAdminChatId: String(pub.superAdminChatId || '').trim(),
    adminChatIds: parseChatIdList(pub.adminChatIds),
    moderatorChatIds: parseChatIdList(pub.moderatorChatIds),
    channelId: String(pub.channelId || '').trim(),
    lastTestedAt: rec?.lastTestedAt || null,
    lastTestOk: typeof rec?.lastTestOk === 'boolean' ? rec.lastTestOk : null,
    lastTestMessageBn: rec?.lastTestMessageBn || null,
  };
}

function getEffectiveBotToken(): string {
  if (integrationsStore.isDisconnected('telegram')) return '';
  return String(integrationsStore.getSecret('telegram', 'botToken') || '').trim();
}

function extractActorFromReq(req: express.Request): {
  actorName: string;
  actorRole: UserRole;
  actorEmail?: string;
} {
  const staff = (req as any).authenticatedStaff || (req as any).staff || null;
  if (staff) {
    return {
      actorName: String(staff.name || staff.email || 'Admin'),
      actorRole: (staff.role || 'admin') as UserRole,
      actorEmail: staff.email,
    };
  }
  const bodyActor = req.body?.actorName || req.headers['x-actor-name'];
  const bodyRole = req.body?.actorRole || req.headers['x-actor-role'] || 'super_admin';
  return {
    actorName: String(bodyActor || 'Admin'),
    actorRole: String(bodyRole) as UserRole,
  };
}

// ---------------------------------------------------------------------------
// PURE, TESTABLE TWO-WAY WEBHOOK PROCESSOR (Zero live network required in tests)
// ---------------------------------------------------------------------------

export interface ProcessTelegramWebhookDeps {
  botToken: string;
  settings: Partial<TelegramBotSettings>;
  destinations: TelegramIntegrationDestinations;
  permissions: TelegramPermissionsConfig;
  orders: Order[];
  products: Product[];
  dataDir?: string;
  nowMs?: number;
  updateOrder: (orderId: string, patch: Partial<Order>) => Order | null;
  recordActivity: (entry: {
    action: string;
    module: string;
    targetId: string;
    details: string;
    staffName: string;
    staffRole: UserRole;
  }) => void;
  sendMessage: (params: {
    chatId: string;
    text: string;
    replyMarkup?: any;
  }) => Promise<{ ok: boolean; messageId?: number; error?: string }>;
  answerCallback?: (callbackQueryId: string, text?: string) => Promise<void>;
}

export interface ProcessTelegramWebhookResult {
  handled: boolean;
  ignoredReason?: string;
  actionType?: string;
  replyText?: string;
  orderUpdated?: boolean;
  undoToken?: string;
  broadcastUpdated?: ScheduledTelegramBroadcast | null;
}

export async function processTelegramWebhookUpdate(
  update: any,
  deps: ProcessTelegramWebhookDeps
): Promise<ProcessTelegramWebhookResult> {
  const nowMs = deps.nowMs || Date.now();
  const links: TelegramStaffChatLink[] = Array.isArray(deps.settings.staffChatLinks)
    ? deps.settings.staffChatLinks
    : [];

  const findLinkedStaff = (chatId: string): TelegramStaffChatLink | null => {
    const clean = String(chatId || '').trim();
    if (!clean) return null;
    const explicit = links.find((l) => String(l.chatId).trim() === clean);
    if (explicit) return explicit;
    if (deps.destinations.superAdminChatId && String(deps.destinations.superAdminChatId).trim() === clean) {
      return {
        staffId: 'owner_super_admin',
        staffName: 'মালিক (Super Admin)',
        staffRole: 'super_admin',
        chatId: clean,
        linkedAt: new Date(nowMs).toISOString(),
      };
    }
    return null;
  };

  // A. Handle Inline Button Callback Queries
  if (update?.callback_query) {
    const cb = update.callback_query;
    const chatId = String(cb.message?.chat?.id || cb.from?.id || '').trim();
    const callbackData = String(cb.data || '').trim();
    const staff = findLinkedStaff(chatId);

    // Unlinked stranger -> ignore silently!
    if (!staff) {
      return { handled: false, ignoredReason: 'unlinked_stranger_silent_ignore' };
    }

    // A1. Broadcast Owner Approval Flow (bcast:<id>:approve|return|discard)
    if (callbackData.startsWith('bcast:')) {
      const [, broadcastId, decision] = callbackData.split(':');
      const isOwner =
        staff.staffRole === 'super_admin' ||
        (deps.destinations.superAdminChatId && chatId === deps.destinations.superAdminChatId);

      if (!isOwner) {
        const refusal = 'শুধুমাত্র মালিক (Super Admin) চ্যানেল ব্রডকাস্ট অনুমোদন বা বাতিল করতে পারবেন।';
        await deps.answerCallback?.(cb.id, refusal);
        await deps.sendMessage({ chatId, text: `⛔ ${refusal}` });
        return { handled: true, actionType: 'broadcast_approval_denied', replyText: refusal };
      }

      const list = getScheduledTelegramBroadcasts(deps.dataDir);
      const target = list.find((b) => b.id === broadcastId);
      if (!target) {
        const msg = 'এই ব্রডকাস্ট ড্রাফটটি খুঁজে পাওয়া যায়নি।';
        await deps.answerCallback?.(cb.id, msg);
        return { handled: true, actionType: 'broadcast_not_found', replyText: msg };
      }

      if (decision === 'discard') {
        const updated = updateScheduledTelegramBroadcast(
          broadcastId,
          { status: 'discarded', approvedBy: staff.staffName, approvedAt: new Date(nowMs).toISOString() },
          deps.dataDir
        );
        const replyText = '❌ চ্যানেল ব্রডকাস্ট ড্রাফটটি বাতিল করা হয়েছে।';
        await deps.answerCallback?.(cb.id, 'বাতিল হয়েছে');
        await deps.sendMessage({ chatId, text: replyText });
        return { handled: true, actionType: 'broadcast_discarded', replyText, broadcastUpdated: updated };
      }

      if (decision === 'return') {
        const updated = updateScheduledTelegramBroadcast(
          broadcastId,
          { status: 'returned', ownerNote: 'মালিক সংশোধনের জন্য ফেরত পাঠিয়েছেন' },
          deps.dataDir
        );
        const replyText = '✏️ ব্রডকাস্টটি সংশোধনের জন্য ফেরত পাঠানো হয়েছে (চ্যানেলে পোস্ট হয়নি)।';
        await deps.answerCallback?.(cb.id, 'ফেরত পাঠানো হয়েছে');
        await deps.sendMessage({ chatId, text: replyText });
        return { handled: true, actionType: 'broadcast_returned', replyText, broadcastUpdated: updated };
      }

      if (decision === 'approve') {
        const channelId = target.channelId || deps.destinations.channelId || '';
        const isFutureScheduled =
          target.scheduledAt && new Date(target.scheduledAt).getTime() > nowMs;

        if (!channelId) {
          const replyText = '⚠️ Integration ট্যাবে Public Channel ID বসানো নেই — পোস্ট করা যায়নি।';
          await deps.answerCallback?.(cb.id, 'Channel ID নেই');
          await deps.sendMessage({ chatId, text: replyText });
          return { handled: true, actionType: 'broadcast_missing_channel', replyText };
        }

        if (isFutureScheduled) {
          const updated = updateScheduledTelegramBroadcast(
            broadcastId,
            { status: 'approved', approvedBy: staff.staffName, approvedAt: new Date(nowMs).toISOString() },
            deps.dataDir
          );
          const replyText = `✅ অনুমোদিত হয়েছে! নির্ধারিত সময়ে (${target.scheduledAt}) চ্যানেলে পোস্ট হবে।`;
          await deps.answerCallback?.(cb.id, 'অনুমোদিত');
          await deps.sendMessage({ chatId, text: replyText });
          return { handled: true, actionType: 'broadcast_approved_scheduled', replyText, broadcastUpdated: updated };
        }

        const postRes = await deps.sendMessage({ chatId: channelId, text: target.messageHtml });
        const updated = updateScheduledTelegramBroadcast(
          broadcastId,
          {
            status: postRes.ok ? 'posted' : 'approved',
            approvedBy: staff.staffName,
            approvedAt: new Date(nowMs).toISOString(),
            postedAt: postRes.ok ? new Date(nowMs).toISOString() : undefined,
          },
          deps.dataDir
        );
        const replyText = postRes.ok
          ? '✅ অনুমোদিত ও পাবলিক চ্যানেলে সফলভাবে পোস্ট করা হয়েছে।'
          : `⚠️ অনুমোদিত হয়েছে, তবে চ্যানেলে পোস্ট করতে সমস্যা হয়েছে: ${postRes.error || 'অজানা ত্রুটি'}`;
        await deps.answerCallback?.(cb.id, postRes.ok ? 'পোস্ট হয়েছে' : 'পোস্ট ব্যর্থ');
        await deps.sendMessage({ chatId, text: replyText });
        return { handled: true, actionType: 'broadcast_posted', replyText, broadcastUpdated: updated };
      }
    }

    // A2. Owner Undo Callback (undo:<token>) — Super Admin ONLY!
    if (callbackData.startsWith('undo:')) {
      const token = callbackData.slice(5);
      if (staff.staffRole !== 'super_admin') {
        const refusal = '⛔ শুধুমাত্র Super Admin (মালিক) "ফিরিয়ে নিন" ব্যবহার করতে পারবেন।';
        await deps.answerCallback?.(cb.id, 'অনুমতি নেই');
        await deps.sendMessage({ chatId, text: refusal });
        return { handled: true, actionType: 'undo_denied_non_owner', replyText: refusal };
      }
      const consumed = consumeTelegramUndoToken(token, nowMs, deps.dataDir);
      if (!consumed.ok || !consumed.record) {
        const msg = consumed.reasonBn || 'ফিরিয়ে নেওয়া সম্ভব হয়নি।';
        await deps.answerCallback?.(cb.id, msg);
        await deps.sendMessage({ chatId, text: `⚠️ ${msg}` });
        return { handled: true, actionType: 'undo_expired', replyText: msg };
      }
      const order = deps.orders.find((o) => o.id === consumed.record!.orderId);
      if (!order) {
        const msg = 'অর্ডারটি পাওয়া যায়নি।';
        await deps.answerCallback?.(cb.id, msg);
        return { handled: true, actionType: 'undo_order_missing', replyText: msg };
      }
      const evalRes = evaluateTelegramOrderTransition({
        order,
        targetStage: normalizeCanonicalStage(consumed.record.previousStage),
        staff,
        telegramPermissions: deps.permissions,
        isUndo: true,
      });
      if (!evalRes.allowed || !evalRes.nextStatus) {
        const msg = evalRes.errorBn || 'স্ট্যাটাস ফেরানো যায়নি।';
        await deps.answerCallback?.(cb.id, msg);
        await deps.sendMessage({ chatId, text: `⛔ ${msg}` });
        return { handled: true, actionType: 'undo_rejected', replyText: msg };
      }

      const prevTimeline = Array.isArray((order as any).statusTimeline) ? (order as any).statusTimeline : [];
      deps.updateOrder(order.id, {
        orderStatus: evalRes.nextStatus as any,
        ...(evalRes.timelineEntry
          ? { statusTimeline: [...prevTimeline, evalRes.timelineEntry] as any }
          : {}),
      });
      deps.recordActivity({
        action: 'Telegram Order Undo',
        module: 'Orders',
        targetId: order.id,
        details: evalRes.activityDetailsBn || `Telegram থেকে · ${staff.staffName} ভুল সংশোধন`,
        staffName: `Telegram থেকে · ${staff.staffName}`,
        staffRole: staff.staffRole,
      });
      const replyText = `↩️ অর্ডার #${order.id} সফলভাবে আগের স্ট্যাটাসে (${STAGE_META[evalRes.nextStatus].labelBn}) ফিরিয়ে নেওয়া হয়েছে।`;
      await deps.answerCallback?.(cb.id, 'ফিরিয়ে নেওয়া হয়েছে');
      await deps.sendMessage({ chatId, text: replyText });
      return { handled: true, actionType: 'order_undone', replyText, orderUpdated: true };
    }

    // A3. Inline Order Status Change (ord:<orderId>:<targetStage>)
    if (callbackData.startsWith('ord:')) {
      const [, orderId, rawStage] = callbackData.split(':');
      const order = deps.orders.find((o) => o.id === orderId);
      if (!order) {
        const msg = `অর্ডার #${orderId} খুঁজে পাওয়া যায়নি।`;
        await deps.answerCallback?.(cb.id, msg);
        await deps.sendMessage({ chatId, text: `⚠️ ${msg}` });
        return { handled: true, actionType: 'order_not_found', replyText: msg };
      }

      const targetStage = normalizeCanonicalStage(rawStage) as CanonicalOrderStage;
      const previousStage = normalizeCanonicalStage(order.orderStatus);
      const evalRes = evaluateTelegramOrderTransition({
        order,
        targetStage,
        staff,
        telegramPermissions: deps.permissions,
        cancelReason: targetStage === 'Cancelled' ? `Telegram থেকে ক্যানসেল (${staff.staffName})` : undefined,
      });

      if (!evalRes.allowed || !evalRes.nextStatus) {
        const msg = evalRes.errorBn || 'এই কাজটি করার অনুমতি নেই।';
        await deps.answerCallback?.(cb.id, 'অনুমতি নেই');
        await deps.sendMessage({ chatId, text: `⛔ ${msg}` });
        return { handled: true, actionType: 'order_status_denied', replyText: msg, orderUpdated: false };
      }

      const prevTimeline = Array.isArray((order as any).statusTimeline) ? (order as any).statusTimeline : [];
      const orderPatch: Partial<Order> = {
        orderStatus: evalRes.nextStatus as any,
        ...(evalRes.nextStatus === 'Delivered' ? { paymentStatus: 'Paid' as any } : {}),
        ...(evalRes.timelineEntry
          ? { statusTimeline: [...prevTimeline, evalRes.timelineEntry] as any }
          : {}),
      };
      deps.updateOrder(order.id, orderPatch);

      deps.recordActivity({
        action: 'Telegram Order Status Update',
        module: 'Orders',
        targetId: order.id,
        details: evalRes.activityDetailsBn || `Telegram থেকে · ${staff.staffName}`,
        staffName: `Telegram থেকে · ${staff.staffName}`,
        staffRole: staff.staffRole,
      });

      const undoRec = createTelegramUndoToken(
        {
          orderId: order.id,
          previousStage,
          newStage: evalRes.nextStatus,
          createdByChatId: chatId,
        },
        nowMs,
        deps.dataDir
      );

      const replyText =
        `✅ অর্ডার #${order.id} আপডেট হয়েছে: <b>${STAGE_META[previousStage].labelBn} → ${STAGE_META[evalRes.nextStatus].labelBn}</b>\n` +
        `👤 Telegram থেকে · ${escapeTelegramHtmlText(staff.staffName)}`;

      const replyMarkup =
        staff.staffRole === 'super_admin'
          ? {
              inline_keyboard: [[{ text: '↩️ ফিরিয়ে নিন (৫ মিনিট)', callback_data: `undo:${undoRec.token}` }]],
            }
          : undefined;

      await deps.answerCallback?.(cb.id, 'আপডেট হয়েছে');
      await deps.sendMessage({ chatId, text: replyText, replyMarkup });
      return {
        handled: true,
        actionType: 'order_status_updated',
        replyText,
        orderUpdated: true,
        undoToken: undoRec.token,
      };
    }

    return { handled: false, ignoredReason: 'unknown_callback' };
  }

  // B. Handle Text Messages & Permanent Menu Buttons
  const message = update?.message;
  if (!message || typeof message.text !== 'string') {
    return { handled: false, ignoredReason: 'non_text_update' };
  }

  const chatId = String(message.chat?.id || message.from?.id || '').trim();
  const text = message.text.trim();
  const staff = findLinkedStaff(chatId);

  // Unlinked stranger -> SILENT IGNORE (no reply!)
  if (!staff) {
    return { handled: false, ignoredReason: 'unlinked_stranger_silent_ignore' };
  }

  const permanentKeyboard = {
    keyboard: TELEGRAM_PERMANENT_MENU_BUTTONS.map((row) => row.map((label) => ({ text: label }))),
    resize_keyboard: true,
    is_persistent: true,
  };

  if (text === '/start' || text === '/menu') {
    const replyText =
      `👋 স্বাগতম, <b>${escapeTelegramHtmlText(staff.staffName)}</b>!\n` +
      `অর্ডার খুঁজতে অর্ডার নম্বর পাঠান (যেমন: <code>#KNX-1001</code>) অথবা নিচের মেনু বাটন ব্যবহার করুন।`;
    await deps.sendMessage({ chatId, text: replyText, replyMarkup: permanentKeyboard });
    return { handled: true, actionType: 'menu_start', replyText };
  }

  // Permanent Button 1: আজকের হিসাব
  if (text === 'আজকের হিসাব') {
    const perm = checkTelegramPermissionIntersection({
      staffRole: staff.staffRole,
      telegramPermissions: deps.permissions,
      action: 'viewTodaySales',
    });
    if (!perm.allowed) {
      const replyText = `⛔ ${perm.reasonBn}`;
      await deps.sendMessage({ chatId, text: replyText, replyMarkup: permanentKeyboard });
      return { handled: true, actionType: 'today_sales_denied', replyText };
    }
    const todayStart = new Date(nowMs);
    todayStart.setHours(0, 0, 0, 0);
    const todayOrders = deps.orders.filter((o) => {
      const ts = new Date(o.createdAt || o.orderDate || 0).getTime();
      return Number.isFinite(ts) && ts >= todayStart.getTime() && normalizeCanonicalStage(o.orderStatus) !== 'Cancelled';
    });
    const totalSales = todayOrders.reduce((s, o) => s + computeOrderFinancials(o).totalAmount, 0);
    const deliveredCount = todayOrders.filter((o) => normalizeCanonicalStage(o.orderStatus) === 'Delivered').length;
    const replyText =
      `📊 <b>আজকের হিসাব (আসল ডেটা)</b>\n${TELEGRAM_DIVIDER_LINE}\n` +
      `মোট অর্ডার: <b>${toBanglaDigits(todayOrders.length)}টি</b>\n` +
      `মোট বিক্রি: <b>${formatMoney(totalSales, true)}</b>\n` +
      `ডেলিভার্ড: <b>${toBanglaDigits(deliveredCount)}টি</b>`;
    await deps.sendMessage({ chatId, text: replyText, replyMarkup: permanentKeyboard });
    return { handled: true, actionType: 'today_sales_sent', replyText };
  }

  // Permanent Button 2: Pending তালিকা
  if (text === 'Pending তালিকা') {
    const perm = checkTelegramPermissionIntersection({
      staffRole: staff.staffRole,
      telegramPermissions: deps.permissions,
      action: 'viewOrders',
    });
    if (!perm.allowed) {
      const replyText = `⛔ ${perm.reasonBn}`;
      await deps.sendMessage({ chatId, text: replyText, replyMarkup: permanentKeyboard });
      return { handled: true, actionType: 'pending_list_denied', replyText };
    }
    const pending = deps.orders.filter((o) => normalizeCanonicalStage(o.orderStatus) === 'Pending');
    const lines = pending.slice(0, 10).map((o) => {
      const fin = computeOrderFinancials(o);
      const age = computeOrderAgeInfo(o, nowMs);
      return `• #${o.id} — ${escapeTelegramHtmlText(o.customerName)} (${formatMoney(fin.totalAmount, true)} · ${age.labelBn})`;
    });
    const replyText =
      `⏳ <b>Pending অর্ডার তালিকা (${toBanglaDigits(pending.length)}টি)</b>\n${TELEGRAM_DIVIDER_LINE}\n` +
      (lines.length > 0 ? lines.join('\n') : 'কোনো Pending অর্ডার নেই।');
    await deps.sendMessage({ chatId, text: replyText, replyMarkup: permanentKeyboard });
    return { handled: true, actionType: 'pending_list_sent', replyText };
  }

  // Permanent Button 3: Stock কম
  if (text === 'Stock কম') {
    const perm = checkTelegramPermissionIntersection({
      staffRole: staff.staffRole,
      telegramPermissions: deps.permissions,
      action: 'viewStock',
    });
    if (!perm.allowed) {
      const replyText = `⛔ ${perm.reasonBn}`;
      await deps.sendMessage({ chatId, text: replyText, replyMarkup: permanentKeyboard });
      return { handled: true, actionType: 'low_stock_denied', replyText };
    }
    const lowStock = deps.products.filter((p) => {
      const stock = getProductTotalStock(p);
      return Number.isFinite(stock) && stock <= 5;
    });
    const lines = lowStock.slice(0, 12).map((p) => {
      const stock = getProductTotalStock(p);
      return `• ${escapeTelegramHtmlText(p.name)} — <b>${toBanglaDigits(stock)} পিস</b>`;
    });
    const replyText =
      `📦 <b>কম স্টকের পণ্য (${toBanglaDigits(lowStock.length)}টি)</b>\n${TELEGRAM_DIVIDER_LINE}\n` +
      (lines.length > 0 ? lines.join('\n') : 'সব পণ্যের স্টক স্বাভাবিক আছে।');
    await deps.sendMessage({ chatId, text: replyText, replyMarkup: permanentKeyboard });
    return { handled: true, actionType: 'low_stock_sent', replyText };
  }

  // Order Lookup (#KNX-1001 or KNX-1001 or direct order ID)
  const cleanOrderQuery = text.replace(/^#/, '').trim();
  const matchedOrder = deps.orders.find(
    (o) => String(o.id || '').trim().toLowerCase() === cleanOrderQuery.toLowerCase()
  );

  if (matchedOrder) {
    const perm = checkTelegramPermissionIntersection({
      staffRole: staff.staffRole,
      telegramPermissions: deps.permissions,
      action: 'viewOrders',
    });
    if (!perm.allowed) {
      const replyText = `⛔ ${perm.reasonBn}`;
      await deps.sendMessage({ chatId, text: replyText, replyMarkup: permanentKeyboard });
      return { handled: true, actionType: 'order_lookup_denied', replyText };
    }

    const summaryHtml = buildTelegramOrderLookupSummaryHtml(matchedOrder);
    const buttons = buildTelegramOrderInlineButtons(matchedOrder, staff, deps.permissions);
    const replyMarkup =
      buttons.length > 0
        ? {
            inline_keyboard: buttons.map((b) => [{ text: b.text, callback_data: b.callback_data }]),
          }
        : undefined;

    await deps.sendMessage({ chatId, text: summaryHtml, replyMarkup });
    return { handled: true, actionType: 'order_lookup_sent', replyText: summaryHtml };
  }

  const fallbackText = 'অর্ডার খুঁজে পাওয়া যায়নি। সঠিক অর্ডার নম্বর (যেমন #KNX-1001) পাঠান অথবা মেনু বাটন চাপুন।';
  await deps.sendMessage({ chatId, text: fallbackText, replyMarkup: permanentKeyboard });
  return { handled: true, actionType: 'order_not_found_text', replyText: fallbackText };
}

// ---------------------------------------------------------------------------
// EXPRESS ROUTE REGISTRATION
// ---------------------------------------------------------------------------

export function registerTelegramAutomationRoutes(
  app: express.Express,
  options?: {
    requireStaffMiddleware?: express.RequestHandler;
    getProducts?: () => Product[];
  }
) {
  const guardStaff: express.RequestHandler =
    options?.requireStaffMiddleware || ((_req, _res, next) => next());

  // 1. Live Connection Snapshot (Single source from Integration — never exposes token)
  app.get('/api/telegram/status', (_req, res) => {
    try {
      const snap = getTelegramIntegrationSnapshot();
      const health = getTelegramHealthState();
      const retryQueue = getTelegramRetryQueue();
      const quietQueue = getQuietTelegramQueue();
      return res.json({
        success: true,
        ...snap,
        health,
        retryQueueCount: retryQueue.length,
        quietQueueCount: quietQueue.length,
      });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || 'Status error' });
    }
  });

  // 2. Telegram Permissions (ALL 10 start OFF)
  app.get('/api/telegram/permissions', (_req, res) => {
    try {
      const permissions = getTelegramPermissionsFromStore();
      const snap = getTelegramIntegrationSnapshot();
      return res.json({ success: true, connected: snap.connected, permissions });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || 'Permissions read error' });
    }
  });

  app.put('/api/telegram/permissions', guardStaff, (req, res) => {
    try {
      const actor = extractActorFromReq(req);
      const patch = req.body?.permissions || req.body || {};
      const saved = saveTelegramPermissionsToStore(patch, actor.actorName);
      appendActivityLogToStore({
        staffName: actor.actorName,
        staffRole: actor.actorRole,
        action: 'Telegram Permissions Updated',
        module: 'Permissions',
        targetId: 'telegram_permissions',
        details: 'টেলিগ্রাম পারমিশন টগল আপডেট করা হয়েছে',
      });
      return res.json({ success: true, permissions: saved });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || 'Permissions save error' });
    }
  });

  // 3. Dispatch Logs + Honest Lazy Retention Cleanup + Delete
  app.get('/api/telegram/logs/summary', (_req, res) => {
    try {
      const cleanup = runTelegramLogRetentionCleanup();
      const logs = getServerTelegramLogs(300);
      const figures = computeTelegramLogFigures(logs);
      const retryQueue = getTelegramRetryQueue();
      return res.json({
        success: true,
        logs,
        figures,
        retention: cleanup.config,
        cleanupDeletedCount: cleanup.deletedCount,
        retryQueue,
      });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || 'Logs read error' });
    }
  });

  app.put('/api/telegram/logs/retention', guardStaff, (req, res) => {
    try {
      const { autoDeleteEnabled, retentionDays } = req.body || {};
      const config = saveTelegramLogRetentionConfig({ autoDeleteEnabled, retentionDays });
      const cleanup = config.autoDeleteEnabled ? runTelegramLogRetentionCleanup() : null;
      return res.json({
        success: true,
        retention: cleanup?.config || config,
        deletedCount: cleanup?.deletedCount || 0,
      });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || 'Retention save error' });
    }
  });

  app.post('/api/telegram/logs/cleanup', guardStaff, (_req, res) => {
    try {
      const result = runTelegramLogRetentionCleanup();
      return res.json({ success: true, ...result });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || 'Cleanup error' });
    }
  });

  app.delete('/api/telegram/logs', guardStaff, (req, res) => {
    try {
      const { ids, clearAll } = req.body || {};
      let deletedCount = 0;
      if (clearAll === true) {
        deletedCount = clearAllTelegramLogs();
      } else if (Array.isArray(ids)) {
        deletedCount = deleteTelegramLogsByIds(ids.map(String));
      }
      const logs = getServerTelegramLogs(300);
      return res.json({
        success: true,
        deletedCount,
        logs,
        figures: computeTelegramLogFigures(logs),
      });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || 'Delete error' });
    }
  });

  // 4. Live Test Dispatch (Permission-gated + stamped isTest: true!)
  app.post('/api/telegram/test-dispatch', guardStaff, async (req, res) => {
    try {
      const snap = getTelegramIntegrationSnapshot();
      const token = getEffectiveBotToken();
      if (!snap.connected || !token) {
        return res.status(400).json({
          success: false,
          error: 'Integration ট্যাবে Telegram সংযুক্ত নেই — আগে সংযোগ স্থাপন করুন।',
        });
      }

      const actor = extractActorFromReq(req);
      const tgPermissions = getTelegramPermissionsFromStore();
      const permCheck = checkTelegramPermissionIntersection({
        staffRole: actor.actorRole,
        telegramPermissions: tgPermissions,
        action: 'testSend',
      });
      if (!permCheck.allowed) {
        return res.status(403).json({ success: false, error: permCheck.reasonBn });
      }

      const { chatId, text, eventType = 'admin_new_order', recipientName, photoUrl } = req.body || {};
      const targetChat = String(chatId || snap.superAdminChatId || '').trim();
      if (!targetChat) {
        return res.status(400).json({
          success: false,
          error: 'Integration ট্যাবে কোনো গন্তব্য Chat ID কনফিগার করা নেই।',
        });
      }
      if (!text || !String(text).trim()) {
        return res.status(400).json({ success: false, error: 'মেসেজের টেক্সট ফাঁকা রাখা যাবে না।' });
      }

      const result = await dispatchTelegramMessageFromServer({
        botToken: token,
        chatId: targetChat,
        text: String(text),
        photoUrl: photoUrl ? String(photoUrl) : undefined,
      });

      const logEntry = appendServerTelegramLog({
        eventType: eventType as TelegramEventType,
        recipientChatId: targetChat,
        maskedDestination: maskTelegramDestination(targetChat),
        recipientType: targetChat === snap.channelId ? 'channel' : 'super_admin',
        recipientName: recipientName || 'টেস্ট প্রাপক',
        status: result.ok ? 'sent' : 'failed',
        errorMessage: result.error,
        messagePreview: String(text).replace(/<[^>]+>/g, '').slice(0, 200),
        isTest: true,
      });

      if (result.ok) {
        integrationsStore.recordActivity('telegram', `লাইভ টেস্ট পাঠানো হয়েছে (${maskTelegramDestination(targetChat)})`);
      }

      return res.json({
        success: result.ok,
        log: logEntry,
        error: result.error,
        messageBn: result.ok
          ? 'টেস্ট মেসেজ সফলভাবে পাঠানো হয়েছে এবং "টেস্ট" ট্যাগসহ লগে সংরক্ষিত হয়েছে।'
          : `টেস্ট পাঠানো ব্যর্থ হয়েছে: ${result.error || 'অজানা ত্রুটি'}`,
      });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || 'Test dispatch error' });
    }
  });

  // 5. Production Event Dispatch (Dedupe + Quiet Hours + Routing + Retry Queue + Alert Center Failure Warning)
  app.post('/api/telegram/dispatch-event', guardStaff, async (req, res) => {
    try {
      const snap = getTelegramIntegrationSnapshot();
      const token = getEffectiveBotToken();
      if (!snap.connected || !token) {
        return res.status(400).json({ success: false, error: 'Telegram সংযুক্ত নয়।' });
      }

      const settings = (getServerTelegramSettings() || {}) as TelegramBotSettings;
      const {
        eventType,
        text,
        orderId,
        photoUrl,
        pinMessage,
        explicitChatIds,
      } = req.body || {};

      if (!eventType || !text) {
        return res.status(400).json({ success: false, error: 'eventType ও text আবশ্যিক।' });
      }

      // Dedupe check
      if (orderId && hasTelegramDispatchedOrderEvent(String(orderId), String(eventType))) {
        return res.json({
          success: true,
          skipped: true,
          reasonBn: 'এই অর্ডারের জন্য এই ইভেন্টটি আগেই পাঠানো হয়েছে (Dedupe)।',
        });
      }

      const targets: string[] = Array.isArray(explicitChatIds) && explicitChatIds.length > 0
        ? explicitChatIds.map(String).filter(Boolean)
        : resolveTargetChatsForEvent(eventType as TelegramEventType, settings, snap);

      if (targets.length === 0) {
        return res.status(400).json({
          success: false,
          error: 'এই ইভেন্টের জন্য Integration ট্যাবে কোনো উপযুক্ত গন্তব্য Chat/Channel ID নেই।',
        });
      }

      // Quiet Hours hold (non-urgent only)
      const now = new Date();
      if (shouldHoldForQuietHours(eventType as TelegramEventType, now, settings.quietHours)) {
        for (const chatId of targets) {
          enqueueQuietTelegramAlert({
            eventType: eventType as TelegramEventType,
            recipientChatId: chatId,
            text: String(text),
            orderId: orderId ? String(orderId) : undefined,
          });
          appendServerTelegramLog({
            eventType: eventType as TelegramEventType,
            recipientChatId: chatId,
            recipientType: chatId === snap.channelId ? 'channel' : 'admin',
            orderId: orderId ? String(orderId) : undefined,
            status: 'queued',
            queuedReason: 'নীরব সময় (Quiet Hours) — সকালে বান্ডেল হয়ে যাবে',
            messagePreview: String(text).replace(/<[^>]+>/g, '').slice(0, 180),
          });
        }
        return res.json({
          success: true,
          heldForQuietHours: true,
          queuedCount: targets.length,
        });
      }

      let sent = 0;
      let failed = 0;
      const shouldPin = Boolean(pinMessage || (eventType === 'daily_sales_summary' && settings.pinDailySalesSummary !== false));

      for (const chatId of targets) {
        const resDispatch = await dispatchTelegramMessageFromServer({
          botToken: token,
          chatId,
          text: String(text),
          photoUrl: photoUrl ? String(photoUrl) : undefined,
          pinMessage: shouldPin,
        });

        if (resDispatch.ok) {
          sent++;
          recordTelegramDispatchOutcome({ ok: true, threshold: settings.failureWarningThreshold || 3 });
        } else {
          failed++;
          const retryItem = enqueueTelegramRetryItem({
            eventType: eventType as TelegramEventType,
            recipientChatId: chatId,
            recipientType: chatId === snap.channelId ? 'channel' : 'admin',
            orderId: orderId ? String(orderId) : undefined,
            text: String(text),
            photoUrl: photoUrl ? String(photoUrl) : undefined,
            pinMessage: shouldPin,
            lastError: resDispatch.error,
          });
          recordTelegramDispatchOutcome({
            ok: false,
            errorMessage: resDispatch.error,
            threshold: settings.failureWarningThreshold || 3,
            onWarningThresholdReached: (count, lastErr) => {
              integrationsStore.addAlertWarning({
                integrationId: 'telegram',
                integrationName: 'Telegram',
                kind: 'communication',
                messageBn: `টেলিগ্রাম ডিসপ্যাচ পরপর ${toBanglaDigits(count)} বার ব্যর্থ হয়েছে`,
                details: lastErr,
                actor: 'Telegram Auto-Monitor',
              });
            },
          });
          appendServerTelegramLog({
            eventType: eventType as TelegramEventType,
            recipientChatId: chatId,
            recipientType: chatId === snap.channelId ? 'channel' : 'admin',
            orderId: orderId ? String(orderId) : undefined,
            status: 'failed',
            errorMessage: resDispatch.error,
            retryCount: retryItem.attempts,
            nextRetryAt: retryItem.nextRetryAt,
            messagePreview: String(text).replace(/<[^>]+>/g, '').slice(0, 180),
          });
          continue;
        }

        appendServerTelegramLog({
          eventType: eventType as TelegramEventType,
          recipientChatId: chatId,
          recipientType: chatId === snap.channelId ? 'channel' : 'admin',
          orderId: orderId ? String(orderId) : undefined,
          status: 'sent',
          pinnedMessageId: resDispatch.pinned ? resDispatch.messageId : undefined,
          messagePreview: String(text).replace(/<[^>]+>/g, '').slice(0, 180),
        });
      }

      if (sent > 0 && orderId) {
        markTelegramDispatchedOrderEvent(String(orderId), String(eventType));
      }

      return res.json({ success: sent > 0, sent, failed });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || 'Dispatch error' });
    }
  });

  // 6. Retry Queue Runner (Exponential backoff 2m -> 10m -> 30m)
  app.post('/api/telegram/retry/run', guardStaff, async (_req, res) => {
    try {
      const token = getEffectiveBotToken();
      if (!token) {
        return res.status(400).json({ success: false, error: 'Telegram সংযুক্ত নয়।' });
      }
      const nowMs = Date.now();
      const queue = getTelegramRetryQueue();
      const remaining = [];
      let retried = 0;
      let succeeded = 0;

      for (const item of queue) {
        if (new Date(item.nextRetryAt).getTime() > nowMs) {
          remaining.push(item);
          continue;
        }
        retried++;
        const r = await dispatchTelegramMessageFromServer({
          botToken: token,
          chatId: item.recipientChatId,
          text: item.text,
          photoUrl: item.photoUrl,
          pinMessage: item.pinMessage,
        });
        if (r.ok) {
          succeeded++;
          appendServerTelegramLog({
            eventType: item.eventType,
            recipientChatId: item.recipientChatId,
            recipientType: item.recipientType,
            orderId: item.orderId,
            status: 'sent',
            retryCount: item.attempts,
            messagePreview: item.text.replace(/<[^>]+>/g, '').slice(0, 180),
          });
        } else {
          const nextAttempts = item.attempts + 1;
          if (nextAttempts <= item.maxAttempts) {
            const nextAt = new Date(nowMs + computeRetryBackoffMs(nextAttempts)).toISOString();
            remaining.push({
              ...item,
              attempts: nextAttempts,
              nextRetryAt: nextAt,
              lastError: r.error,
            });
          }
          appendServerTelegramLog({
            eventType: item.eventType,
            recipientChatId: item.recipientChatId,
            recipientType: item.recipientType,
            orderId: item.orderId,
            status: 'failed',
            retryCount: nextAttempts,
            nextRetryAt: nextAttempts <= item.maxAttempts ? new Date(nowMs + computeRetryBackoffMs(nextAttempts)).toISOString() : null,
            errorMessage: r.error,
            messagePreview: item.text.replace(/<[^>]+>/g, '').slice(0, 180),
          });
        }
      }

      saveTelegramRetryQueue(remaining);
      return res.json({ success: true, retried, succeeded, pendingCount: remaining.length });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || 'Retry runner error' });
    }
  });

  // 7. Quiet Hours Bundle Flush
  app.post('/api/telegram/quiet/flush', guardStaff, async (_req, res) => {
    try {
      const token = getEffectiveBotToken();
      if (!token) return res.status(400).json({ success: false, error: 'Telegram সংযুক্ত নয়।' });
      const items = drainQuietTelegramQueue();
      if (items.length === 0) {
        return res.json({ success: true, flushedCount: 0 });
      }
      const byChat = new Map<string, string[]>();
      for (const it of items) {
        const arr = byChat.get(it.recipientChatId) || [];
        arr.push(`• ${it.text.replace(/<[^>]+>/g, '').slice(0, 140)}`);
        byChat.set(it.recipientChatId, arr);
      }
      let sent = 0;
      for (const [chatId, lines] of byChat.entries()) {
        const bundleText = `🌅 <b>রাতের জমে থাকা অ্যালার্ট (${toBanglaDigits(lines.length)}টি)</b>\n${TELEGRAM_DIVIDER_LINE}\n${lines.join('\n')}`;
        const r = await dispatchTelegramMessageFromServer({ botToken: token, chatId, text: bundleText });
        if (r.ok) sent++;
      }
      return res.json({ success: true, flushedCount: items.length, bundlesSent: sent });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || 'Flush error' });
    }
  });

  // 8. Channel Broadcasts (Owner Approval Flow + Scheduling)
  app.get('/api/telegram/broadcasts', (_req, res) => {
    try {
      const broadcasts = getScheduledTelegramBroadcasts();
      return res.json({ success: true, broadcasts });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || 'Broadcast read error' });
    }
  });

  app.post('/api/telegram/broadcasts', guardStaff, async (req, res) => {
    try {
      const snap = getTelegramIntegrationSnapshot();
      const token = getEffectiveBotToken();
      if (!snap.connected || !token) {
        return res.status(400).json({ success: false, error: 'Integration ট্যাবে Telegram সংযুক্ত নেই।' });
      }
      if (!snap.channelId) {
        return res.status(400).json({
          success: false,
          error: 'Integration ট্যাবে Public Channel ID বসানো নেই — চ্যানেলে ব্রডকাস্ট পাঠানো যাবে না।',
        });
      }

      const actor = extractActorFromReq(req);
      const tgPermissions = getTelegramPermissionsFromStore();
      const perm = checkTelegramPermissionIntersection({
        staffRole: actor.actorRole,
        telegramPermissions: tgPermissions,
        action: 'channelBroadcast',
      });
      if (!perm.allowed) {
        return res.status(403).json({ success: false, error: perm.reasonBn });
      }

      const { title, messageHtml, photoUrl, scheduledAt } = req.body || {};
      if (!messageHtml || !String(messageHtml).trim()) {
        return res.status(400).json({ success: false, error: 'ব্রডকাস্টের মেসেজ লিখুন।' });
      }

      // Always enters Owner Approval Flow first!
      const draft = createTelegramBroadcastDraft({
        title: title ? String(title).trim() : undefined,
        messageHtml: String(messageHtml),
        photoUrl: photoUrl ? String(photoUrl).trim() : undefined,
        scheduledAt: scheduledAt ? String(scheduledAt) : null,
        createdBy: actor.actorName,
        channelId: snap.channelId,
      });

      // Notify owner in Telegram with ✅ অনুমোদন / ✏️ ফেরত / ❌ বাতিল inline buttons
      let ownerNotified = false;
      if (snap.superAdminChatId) {
        const previewMsg =
          `📝 <b>চ্যানেল ব্রডকাস্ট অনুমোদনের অনুরোধ</b>\n${TELEGRAM_DIVIDER_LINE}\n` +
          `প্রস্তুতকারক: ${escapeTelegramHtmlText(actor.actorName)}\n` +
          (draft.scheduledAt ? `নির্ধারিত সময়: ${escapeTelegramHtmlText(draft.scheduledAt)}\n` : 'ধরন: অনুমোদনের সাথে সাথে পোস্ট\n') +
          `${TELEGRAM_DIVIDER_LINE}\n${draft.messageHtml}`;

        const ownerRes = await dispatchTelegramMessageFromServer({
          botToken: token,
          chatId: snap.superAdminChatId,
          text: previewMsg,
          replyMarkup: {
            inline_keyboard: [
              [
                { text: '✅ অনুমোদন', callback_data: `bcast:${draft.id}:approve` },
                { text: '✏️ ফেরত', callback_data: `bcast:${draft.id}:return` },
                { text: '❌ বাতিল', callback_data: `bcast:${draft.id}:discard` },
              ],
            ],
          },
        });
        ownerNotified = ownerRes.ok;
        if (ownerRes.messageId) {
          updateScheduledTelegramBroadcast(draft.id, { ownerMessageId: ownerRes.messageId });
        }
      }

      return res.json({
        success: true,
        broadcast: draft,
        ownerNotified,
        messageBn: ownerNotified
          ? 'ড্রাফটটি মালিকের টেলিগ্রামে অনুমোদনের জন্য পাঠানো হয়েছে (✅ অনুমোদন না হওয়া পর্যন্ত চ্যানেলে পোস্ট হবে না)।'
          : 'ড্রাফটটি অনুমোদনের তালিকায় সংরক্ষিত হয়েছে।',
      });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || 'Broadcast draft error' });
    }
  });

  app.post('/api/telegram/broadcasts/:id/action', guardStaff, async (req, res) => {
    try {
      const actor = extractActorFromReq(req);
      if (actor.actorRole !== 'super_admin') {
        return res.status(403).json({
          success: false,
          error: 'শুধুমাত্র মালিক (Super Admin) ব্রডকাস্ট অনুমোদন বা বাতিল করতে পারবেন।',
        });
      }
      const { id } = req.params;
      const { decision, ownerNote } = req.body || {};
      const list = getScheduledTelegramBroadcasts();
      const target = list.find((b) => b.id === id);
      if (!target) {
        return res.status(404).json({ success: false, error: 'ব্রডকাস্ট ড্রাফটটি পাওয়া যায়নি।' });
      }

      if (decision === 'discard') {
        const updated = updateScheduledTelegramBroadcast(id, {
          status: 'discarded',
          ownerNote: ownerNote ? String(ownerNote) : undefined,
          approvedBy: actor.actorName,
          approvedAt: new Date().toISOString(),
        });
        return res.json({ success: true, broadcast: updated });
      }
      if (decision === 'return') {
        const updated = updateScheduledTelegramBroadcast(id, {
          status: 'returned',
          ownerNote: ownerNote ? String(ownerNote) : 'সংশোধনের জন্য ফেরত পাঠানো হয়েছে',
        });
        return res.json({ success: true, broadcast: updated });
      }
      if (decision === 'approve') {
        const snap = getTelegramIntegrationSnapshot();
        const token = getEffectiveBotToken();
        const channelId = target.channelId || snap.channelId || '';
        if (!token || !channelId) {
          return res.status(400).json({ success: false, error: 'Telegram টোকেন বা Channel ID কনফিগার করা নেই।' });
        }

        const isFuture = target.scheduledAt && new Date(target.scheduledAt).getTime() > Date.now();
        if (isFuture) {
          const updated = updateScheduledTelegramBroadcast(id, {
            status: 'approved',
            approvedBy: actor.actorName,
            approvedAt: new Date().toISOString(),
          });
          return res.json({ success: true, broadcast: updated, scheduled: true });
        }

        const postRes = await dispatchTelegramMessageFromServer({
          botToken: token,
          chatId: channelId,
          text: target.messageHtml,
          photoUrl: target.photoUrl,
        });
        appendServerTelegramLog({
          eventType: 'channel_broadcast',
          recipientChatId: channelId,
          recipientType: 'channel',
          recipientName: 'Public Channel',
          status: postRes.ok ? 'sent' : 'failed',
          errorMessage: postRes.error,
          messagePreview: target.messageHtml.replace(/<[^>]+>/g, '').slice(0, 180),
        });
        const updated = updateScheduledTelegramBroadcast(id, {
          status: postRes.ok ? 'posted' : 'approved',
          approvedBy: actor.actorName,
          approvedAt: new Date().toISOString(),
          postedAt: postRes.ok ? new Date().toISOString() : undefined,
        });
        return res.json({ success: postRes.ok, broadcast: updated, error: postRes.error });
      }
      return res.status(400).json({ success: false, error: 'অবৈধ অ্যাকশন।' });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || 'Broadcast action error' });
    }
  });

  // 9. Morning Briefing Manual / Scheduled Trigger
  app.post('/api/telegram/morning-briefing/send', guardStaff, async (req, res) => {
    try {
      const snap = getTelegramIntegrationSnapshot();
      const token = getEffectiveBotToken();
      if (!snap.connected || !token || !snap.superAdminChatId) {
        return res.status(400).json({
          success: false,
          error: 'সকালের ব্রিফিং পাঠাতে Telegram সংযুক্ত থাকতে হবে এবং মালিকের Chat ID থাকতে হবে।',
        });
      }
      const orders = getAllOrdersFromStore();
      const products = options?.getProducts ? options.getProducts() : [];
      const courierDuesTotal = Number(req.body?.courierDuesTotal || 0);
      const briefing = buildMorningBriefingMessage({ orders, products, courierDuesTotal });
      const sent = await dispatchTelegramMessageFromServer({
        botToken: token,
        chatId: snap.superAdminChatId,
        text: briefing.html,
      });
      appendServerTelegramLog({
        eventType: 'morning_briefing',
        recipientChatId: snap.superAdminChatId,
        recipientType: 'super_admin',
        recipientName: 'সকালের ব্রিফিং',
        status: sent.ok ? 'sent' : 'failed',
        errorMessage: sent.error,
        messagePreview: briefing.html.replace(/<[^>]+>/g, '').slice(0, 180),
      });
      return res.json({ success: sent.ok, briefing, error: sent.error });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || 'Briefing error' });
    }
  });

  // 10. Two-Way Staff Commands Webhook (/api/telegram/webhook)
  app.post('/api/telegram/webhook', async (req, res) => {
    try {
      const expectedSecret = integrationsStore.getSecret('telegram', 'webhookSecret');
      if (expectedSecret) {
        const headerSecret = String(req.headers['x-telegram-bot-api-secret-token'] || '');
        if (headerSecret !== expectedSecret) {
          return res.status(401).json({ ok: false, error: 'Invalid webhook secret token' });
        }
      }

      const token = getEffectiveBotToken();
      if (!token) {
        return res.status(200).json({ ok: true, ignored: 'bot_not_connected' });
      }

      const snap = getTelegramIntegrationSnapshot();
      const settings = getServerTelegramSettings() || {};
      const permissions = getTelegramPermissionsFromStore();
      const orders = getAllOrdersFromStore();
      const products = options?.getProducts ? options.getProducts() : [];

      const result = await processTelegramWebhookUpdate(req.body, {
        botToken: token,
        settings,
        destinations: snap,
        permissions,
        orders,
        products,
        updateOrder: (orderId, patch) => updateOrderInStore(orderId, patch),
        recordActivity: (entry) => {
          appendActivityLogToStore({
            staffName: entry.staffName,
            staffRole: entry.staffRole,
            action: entry.action,
            module: entry.module,
            targetId: entry.targetId,
            details: entry.details,
          });
        },
        sendMessage: async ({ chatId, text, replyMarkup }) =>
          dispatchTelegramMessageFromServer({
            botToken: token,
            chatId,
            text,
            replyMarkup,
          }),
        answerCallback: async (callbackQueryId, text) => {
          try {
            await fetch(`https://api.telegram.org/bot${token}/answerCallbackQuery`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ callback_query_id: callbackQueryId, text }),
            });
          } catch {}
        },
      });

      return res.status(200).json({ ok: true, ...result });
    } catch (err: any) {
      return res.status(200).json({ ok: false, error: err?.message || 'Webhook processing error' });
    }
  });
}
