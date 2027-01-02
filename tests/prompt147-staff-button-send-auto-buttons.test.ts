import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  MAX_STAFF_MESSAGE_BUTTONS,
  classifyBotReplyCategory,
  createSavedButtonSetRecord,
  isValidButtonOpenUrl,
  normalizeAutoButtonRules,
  normalizeSavedButtonSets,
  resolveAutoButtonsForBotReply,
  sanitizeMessageButtons,
  validateStaffButtonsDraft,
} from '../src/lib/chatButtonSets';

console.log('Testing Prompt 147 staff button send modal, saved sets & auto-button rules...');

// 1. Max 3 buttons + URL/phone safety validation
assert.equal(MAX_STAFF_MESSAGE_BUTTONS, 3, 'Max buttons per message must be 3');
assert.equal(isValidButtonOpenUrl('https://kenaxbd.com/shop'), true);
assert.equal(isValidButtonOpenUrl('/shop'), true);
assert.equal(isValidButtonOpenUrl('javascript:alert(1)'), false, 'javascript: links must be blocked');
assert.equal(isValidButtonOpenUrl('//evil.com'), false, 'protocol-relative external redirect blocked');

const invalidOverLimit = validateStaffButtonsDraft('পছন্দের অপশন বেছে নিন', [
  { label: '১', action: 'reply_text' },
  { label: '২', action: 'reply_text' },
  { label: '৩', action: 'reply_text' },
  { label: '৪', action: 'reply_text' },
]);
assert.equal(invalidOverLimit.ok, false, 'More than 3 buttons must be rejected');

const invalidEmptyText = validateStaffButtonsDraft('   ', [{ label: 'দাম জানুন', action: 'reply_text' }]);
assert.equal(invalidEmptyText.ok, false, 'Blank message text must fail validation');

const invalidUrl = validateStaffButtonsDraft('ভিজিট করুন', [
  { label: 'খুলুন', action: 'open_link', url: 'javascript:alert(1)' },
]);
assert.equal(invalidUrl.ok, false, 'Unsafe URL must fail validation');

const validDraft = validateStaffButtonsDraft('স্যার কোনটি চান?', [
  { label: 'অর্ডার করুন', action: 'order_form', productId: 'p1', productName: 'Smart Watch' },
  { label: 'কল করুন', action: 'call', phone: '01887713212' },
  { label: 'বিস্তারিত', action: 'open_link', url: 'https://kenaxbd.com/product/p1' },
]);
assert.equal(validDraft.ok, true);
if (validDraft.ok) {
  assert.equal(validDraft.buttons.length, 3);
  assert.equal(validDraft.buttons[0].action, 'order_form');
  assert.equal(validDraft.buttons[1].phone, '01887713212');
  assert.equal(validDraft.buttons[2].url, 'https://kenaxbd.com/product/p1');
}

// 2. Sanitize drops unsafe entries & truncates to max 3
const sanitized = sanitizeMessageButtons([
  { label: 'A', action: 'open_link', url: 'javascript:void(0)' },
  { label: 'B', action: 'call', phone: '12' },
  { label: 'C', action: 'reply_text', replyText: 'দাম কত?' },
  { label: 'D', action: 'order_form' },
  { label: 'E', action: 'reply_text' },
  { label: 'F', action: 'reply_text' },
]);
assert.equal(sanitized.length, 3);
assert.deepEqual(
  sanitized.map((b) => b.label),
  ['C', 'D', 'E']
);

// 3. Saved Button Sets CRUD normalization
const createdSet = createSavedButtonSetRecord({
  name: 'ডেলিভারি সাপোর্ট',
  messageText: 'আমাদের সার্ভিস বেছে নিন:',
  buttons: [
    { label: 'অর্ডার ফর্ম', action: 'order_form' },
    { label: 'কল করুন', action: 'call', phone: '01887713212' },
  ],
  updatedBy: 'Admin',
});
assert.ok(createdSet && createdSet.id && createdSet.buttons.length === 2);
const normalizedSets = normalizeSavedButtonSets([createdSet!, { name: '', buttons: [] }]);
assert.equal(normalizedSets.length, 1);
assert.equal(normalizedSets[0].name, 'ডেলিভারি সাপোর্ট');

// 4. Auto-button category classification & resolution
assert.equal(classifyBotReplyCategory('আসসালামু আলাইকুম ভাই', 'ওয়ালাইকুম আসসালাম, কীভাবে সাহায্য করতে পারি?'), 'greeting');
assert.equal(classifyBotReplyCategory('ডেলিভারি চার্জ কত?', 'ঢাকার ভেতরে ৬০ টাকা'), 'delivery');
assert.equal(classifyBotReplyCategory('স্মার্ট ওয়াচের দাম কত?', 'এই পণ্যের দাম ৯৯০ টাকা'), 'order');
assert.equal(classifyBotReplyCategory('', 'স্বাগতম', { isWelcome: true }), 'greeting');

const fakeSettings: any = {
  phone: '01887713212',
  staffSavedButtonSets: [createdSet],
  autoButtonRules: normalizeAutoButtonRules({
    greeting: { enabled: true },
    order: { enabled: true, buttonSetId: createdSet!.id },
    delivery: { enabled: false },
  }),
};

const greetResolved = resolveAutoButtonsForBotReply({
  userText: 'হ্যালো',
  replyText: 'স্বাগতম! কীভাবে সাহায্য করতে পারি?',
  siteSettings: fakeSettings,
});
assert.ok(greetResolved && greetResolved.category === 'greeting' && greetResolved.buttons.length > 0);

const orderResolved = resolveAutoButtonsForBotReply({
  userText: 'আমি অর্ডার করতে চাই',
  replyText: 'অবশ্যই স্যার, অর্ডার করা যাবে।',
  siteSettings: fakeSettings,
});
assert.ok(orderResolved && orderResolved.category === 'order');
assert.equal(orderResolved?.buttonSetId, createdSet!.id, 'Order rule must resolve mapped saved button set');
assert.equal(orderResolved?.buttons[0]?.label, 'অর্ডার ফর্ম');

const deliveryResolved = resolveAutoButtonsForBotReply({
  userText: 'ডেলিভারি চার্জ কত?',
  replyText: 'ঢাকার ভেতরে ৬০ টাকা',
  siteSettings: fakeSettings,
});
assert.equal(deliveryResolved, null, 'Disabled delivery auto-button rule must return null');

// 5. Component & lazy-splitting wiring checks (preserving Prompt 144 lazy modal rule)
const panelSrc = fs.readFileSync('src/components/admin/chatbot/ChatBotConversationsPanel.tsx', 'utf8');
assert.ok(panelSrc.includes('বাটন পাঠান'), 'Composer toolbar must expose বাটন পাঠান button');
assert.ok(panelSrc.includes("lazyWithRetry(() =>") && panelSrc.includes("import('./StaffButtonSenderModal')"), 'StaffButtonSenderModal must be lazy loaded');
assert.ok(panelSrc.includes('StaffButtonSenderModal'), 'Conversations panel must mount StaffButtonSenderModal');

const settingsSrc = fs.readFileSync('src/components/admin/chatbot/ChatBotSettingsPanel.tsx', 'utf8');
assert.ok(settingsSrc.includes('AutoButtonRulesSection'), 'Bot Settings must mount AutoButtonRulesSection');

const modalSrc = fs.readFileSync('src/components/admin/chatbot/StaffButtonSenderModal.tsx', 'utf8');
assert.ok(modalSrc.includes('max-h-[90dvh]'), 'StaffButtonSenderModal must fit viewport cleanly');
assert.ok(modalSrc.includes('ChatMessageButtons'), 'Modal must show Messenger-style live preview');

const btnCompSrc = fs.readFileSync('src/components/chat/ChatMessageButtons.tsx', 'utf8');
assert.ok(btnCompSrc.includes('tel:'), 'Call button must trigger tel: link in storefront');
assert.ok(btnCompSrc.includes('order_form'), 'ChatMessageButtons must handle order_form');
assert.ok(btnCompSrc.includes('open_link'), 'ChatMessageButtons must handle open_link');
assert.ok(btnCompSrc.includes('reply_text'), 'ChatMessageButtons must handle reply_text');

const sfSrc = fs.readFileSync('src/components/CustomerFloatingChat.tsx', 'utf8');
assert.ok(sfSrc.includes('ChatMessageButtons'), 'Storefront chat must render attached message buttons');
assert.ok(sfSrc.includes('resolveAutoButtonsForBotReply'), 'Storefront chat must apply auto-button rules to bot replies');

const apiSrc = fs.readFileSync('src/lib/chatBotApiClient.ts', 'utf8');
assert.ok(apiSrc.includes('/api/admin/chatbot/staff-buttons'), 'API client must target staff-buttons endpoint');
assert.ok(apiSrc.includes('staffAuthedBackendFetch'), 'Staff button send must use authenticated Bearer retry wrapper');

console.log('✅ Prompt 147 staff button send & auto-button rules tests PASSED');
