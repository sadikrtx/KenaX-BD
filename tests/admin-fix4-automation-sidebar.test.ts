import assert from 'node:assert/strict';
import {
  buildSidebarNavGroups,
  getPermittedSearchableTabs,
} from '../src/utils/adminTabCatalog.ts';
import {
  isAdminRoutePath,
  parseAdminTabFromLocation,
  resolveAdminTabAlias,
} from '../src/utils/adminRoutingGuard.ts';
import {
  DEFAULT_GMAIL_SETTINGS,
  deriveGmailConnectionState,
  getCorrectedFooterValues,
  isSmtpAuthFailureMessage,
} from '../src/lib/emailService.ts';
import {
  DEFAULT_EMAIL_TEMPLATES,
} from '../src/lib/emailService.ts';
import {
  GMAIL_TRIGGER_DEFINITIONS,
  getTriggersForTemplate,
} from '../src/lib/gmailPermissions.ts';
import {
  buildRealOrderVariableValues,
  renderTelegramTemplateForOrder,
} from '../src/lib/telegramAutomationHelpers.ts';
import { DEFAULT_TELEGRAM_TEMPLATES } from '../src/lib/telegramBotService.ts';
import {
  isTemplateApprovedForMeta,
} from '../src/lib/whatsappAutomationHelpers.ts';
import { DEFAULT_WHATSAPP_TEMPLATES } from '../src/lib/whatsappService.ts';
import { normalizeCanonicalStage } from '../src/utils/orderStatusMachine.ts';
import { evaluateChatBotRules } from '../src/lib/chatBotRuleMatcher.ts';
import { DEFAULT_CHATBOT_RULES } from '../src/data/defaultChatBotRules.ts';

// 1. Sidebar & Search: Super Admin sees Telegram & SMS permanently even when gatedTabs marks them false
{
  const gates = {
    chatBot: true,
    whatsapp: true,
    telegram: false,
    sms: false,
    gmail: true,
  };
  const counts = {
    unseenOrdersCount: 0,
    confirmedOrdersCount: 0,
    incompleteOrdersCount: 0,
    lowStockCount: 0,
    liveCartsCount: 0,
    liveWishlistsCount: 0,
    unreadSmsCount: 0,
  };
  const groups = buildSidebarNavGroups({
    isBn: true,
    gatedTabs: gates,
    counts,
    currentRole: 'super_admin',
  });
  const allIds = groups.flatMap((g) => g.items.map((i) => i.id));
  assert.ok(allIds.includes('telegram-bot'), 'super_admin sidebar must always include telegram-bot');
  assert.ok(allIds.includes('sms-gateway'), 'super_admin sidebar must always include sms-gateway');

  const searchable = getPermittedSearchableTabs('super_admin', [], gates, true);
  assert.ok(searchable.some((t) => t.id === 'telegram-bot'), 'super_admin search must find telegram-bot');
  assert.ok(searchable.some((t) => t.id === 'sms-gateway'), 'super_admin search must find sms-gateway');

  const staffGroups = buildSidebarNavGroups({
    isBn: true,
    gatedTabs: gates,
    counts,
    currentRole: 'admin',
  });
  const staffIds = staffGroups.flatMap((g) => g.items.map((i) => i.id));
  assert.ok(!staffIds.includes('sms-gateway'), 'non-super_admin must still honor gatedTabs.sms === false');

  assert.equal(isAdminRoutePath('/admin/sms'), true);
  assert.equal(isAdminRoutePath('/admin/sms-gateway'), true);
  assert.equal(isAdminRoutePath('/admin/telegram'), true);
  assert.equal(parseAdminTabFromLocation('/admin/sms', ''), 'sms-gateway');
  assert.equal(parseAdminTabFromLocation('/admin', '?tab=sms'), 'sms-gateway');
  assert.equal(resolveAdminTabAlias('telegram'), 'telegram-bot');
}

// 2. Gmail: Auth error surfacing, footer tagline replacement, and trigger mapping
{
  assert.equal(isSmtpAuthFailureMessage('Invalid login: 535-5.7.8 Username and Password not accepted'), true);
  const state = deriveGmailConnectionState(
    {
      ...DEFAULT_GMAIL_SETTINGS,
      isConnected: true,
      hasSmtpPass: true,
      smtpUser: 'kenaxbd@gmail.com',
      lastSuccessAt: '2026-12-01T10:00:00.000Z',
      lastError: 'Invalid login: 535-5.7.8 Username and Password not accepted',
      lastErrorAt: '2026-12-02T10:00:00.000Z',
    },
    []
  );
  assert.equal(state.hasAuthError, true);
  assert.equal(state.labelBn, 'লগইন ব্যর্থ');

  const footer = getCorrectedFooterValues({
    footerTrustText: '✓ 100% Genuine Tech • ✓ Cash on Delivery • ✓ 24-48h Nationwide Delivery',
  });
  assert.ok(!/100%\s*genuine/i.test(footer.footerTrustText), 'footer tagline must drop 100% Genuine Tech');
  assert.ok(footer.footerTrustText.includes('Cash on Delivery'));

  assert.equal(GMAIL_TRIGGER_DEFINITIONS.length, 5);
  const triggers = getTriggersForTemplate('user_abandoned_cart', DEFAULT_EMAIL_TEMPLATES.user_abandoned_cart);
  assert.ok(triggers.length > 0, 'user_abandoned_cart should have a mapped trigger');
}

// 3. Telegram: 6 order variables + single ৳ normalization
{
  const realOrder: any = {
    id: 'KB-9001',
    customerName: 'সজীব মিয়া',
    customerMobile: '01799001122',
    district: 'টাঙ্গাইল',
    fullAddress: 'সদর রোড, টাঙ্গাইল',
    discount: 50,
    paidAmount: 200,
    deliveryCharge: 120,
    totalAmount: 1070,
    paymentMethod: 'COD',
    orderStatus: 'Pending',
    orderDate: '2026-12-02T12:00:00.000Z',
    items: [{ productId: 'p1', name: 'T-Shirt', price: 1000, quantity: 1 }],
  };
  const rendered = renderTelegramTemplateForOrder(DEFAULT_TELEGRAM_TEMPLATES.admin_new_order.message, realOrder);
  assert.equal(rendered.isSyntheticSample, false);
  assert.ok(!rendered.plainText.includes('৳৳'), 'Telegram preview must never double Taka symbol');
  const vars = buildRealOrderVariableValues(realOrder).values;
  assert.equal(vars.customerMobile, '01799001122');
  assert.equal(vars.district, 'টাঙ্গাইল');
  assert.equal(vars.fullAddress, 'সদর রোড, টাঙ্গাইল');
  assert.ok(vars.orderTime && vars.orderTime !== '—');
  assert.ok(vars.discount.includes('৫০') || vars.discount.includes('50'));
  assert.ok(vars.paidAmount.includes('২০০') || vars.paidAmount.includes('200'));
}

// 4. WhatsApp: Case-insensitive APPROVED mapping + Returned/Cancelled exclusion helper
{
  assert.equal(
    isTemplateApprovedForMeta({ ...DEFAULT_WHATSAPP_TEMPLATES.order_placed, metaApprovalStatus: 'APPROVED' as any }),
    true
  );
  assert.equal(
    isTemplateApprovedForMeta(DEFAULT_WHATSAPP_TEMPLATES.order_placed),
    false
  );
  assert.equal(normalizeCanonicalStage('Returned'), 'Returned');
  assert.equal(normalizeCanonicalStage('Cancelled'), 'Cancelled');
}

// 5. ChatBot: 8 rules evaluate cleanly against their primary keywords
{
  assert.equal(DEFAULT_CHATBOT_RULES.length, 8);
  for (const rule of DEFAULT_CHATBOT_RULES) {
    const kw = rule.keywords[0];
    const res = evaluateChatBotRules(kw, DEFAULT_CHATBOT_RULES, { siteName: 'KenaX BD' }, 'bn');
    assert.ok(res && res.matchedRule.id === rule.id, `Expected rule ${rule.id} to match "${kw}"`);
  }
}

console.log('✅ All Admin Fix 4 verification checks passed');
