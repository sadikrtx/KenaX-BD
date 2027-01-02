import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// Polyfill browser globals before importing modules that touch localStorage/window
const store = new Map<string, string>();
(globalThis as any).localStorage = {
  getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
  setItem: (k: string, v: string) => {
    store.set(k, String(v));
  },
  removeItem: (k: string) => {
    store.delete(k);
  },
  clear: () => {
    store.clear();
  },
  key: (i: number) => Array.from(store.keys())[i] ?? null,
  get length() {
    return store.size;
  },
};
(globalThis as any).window = {
  localStorage: (globalThis as any).localStorage,
  location: { origin: 'https://test.kenaxbd.com', hostname: 'test.kenaxbd.com', protocol: 'https:' },
  dispatchEvent: () => true,
  addEventListener: () => {},
  removeEventListener: () => {},
  CustomEvent: class CustomEvent {
    type: string;
    detail?: any;
    constructor(type: string, init?: any) {
      this.type = type;
      this.detail = init?.detail;
    }
  },
};
(globalThis as any).CustomEvent = (globalThis as any).window.CustomEvent;

const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

async function run() {
  const {
    MAX_STAFF_PRODUCT_CARDS,
    STAFF_PRODUCT_CARD_ENDPOINT,
    isStaffProductCardChannelSupported,
    sendStaffProductCards,
  } = await import('../src/lib/chatBotApiClient');
  const {
    addUnifiedStaffReply,
    getUnifiedConversationById,
    loadUnifiedBotConversations,
    saveUnifiedBotConversations,
  } = await import('../src/lib/chatBotUnifiedSync');

  // 1. Contract constants & channel gating
  assert.equal(STAFF_PRODUCT_CARD_ENDPOINT, '/api/admin/chatbot/staff-product-card');
  assert.equal(MAX_STAFF_PRODUCT_CARDS, 6);
  assert.equal(isStaffProductCardChannelSupported('messenger'), true);
  assert.equal(isStaffProductCardChannelSupported('website'), true);
  assert.equal(isStaffProductCardChannelSupported('whatsapp'), true);
  for (const unsupported of ['instagram', 'tiktok', 'comments', 'other', '', null, undefined]) {
    assert.equal(isStaffProductCardChannelSupported(unsupported as any), false);
  }

  // 2. Seed a Messenger conversation
  const baseConvId = 'fb-psid-131';
  saveUnifiedBotConversations([
    {
      id: baseConvId,
      channel: 'messenger',
      customerName: 'Test Buyer',
      humanTakeover: false,
      aiEnabled: true,
      unreadCount: 1,
      updatedAt: '2027-01-02T00:00:00.000Z',
      messages: [
        {
          id: 'cust-1',
          sender: 'customer',
          text: 'shirt dekhate parben?',
          timestamp: '2027-01-02T00:00:00.000Z',
        },
      ],
    } as any,
  ]);

  // 3. Unsupported channel rejects WITHOUT calling fetch
  const origFetch = globalThis.fetch;
  let fetchCalls = 0;
  globalThis.fetch = (async () => {
    fetchCalls += 1;
    throw new Error('Should not be called');
  }) as any;

  await assert.rejects(
    () =>
      sendStaffProductCards(baseConvId, 'instagram', ['p1'], {
        staffName: 'Sadik',
      }),
    /এই চ্যানেলে কার্ড পাঠানো যাবে না/
  );
  assert.equal(fetchCalls, 0);

  // 4. Empty productIds rejects WITHOUT calling fetch
  await assert.rejects(
    () => sendStaffProductCards(baseConvId, 'messenger', [], { staffName: 'Sadik' }),
    /কমপক্ষে ১টি পণ্য নির্বাচন করুন/
  );
  assert.equal(fetchCalls, 0);

  // 5. Honest failure on 404 (Worker route not live yet) — NEVER fakes Sent or adds message
  globalThis.fetch = (async () =>
    new Response(JSON.stringify({ error: 'Not found' }), {
      status: 404,
      headers: { 'content-type': 'application/json' },
    })) as any;

  await assert.rejects(
    () =>
      sendStaffProductCards(baseConvId, 'messenger', ['p1', 'p2'], {
        staffName: 'Sadik',
        cards: [
          { id: 'p1', name: 'Shirt 1', price: 950, inStock: true },
          { id: 'p2', name: 'Shirt 2', price: 1200, inStock: true },
        ],
      }),
    /Not found|404/
  );
  assert.equal(getUnifiedConversationById(baseConvId)?.messages?.length, 1);
  assert.equal(getUnifiedConversationById(baseConvId)?.humanTakeover, false);

  // 6. Honest failure on HTML response / 500 / ok:false / messengerSend.ok:false / network error
  globalThis.fetch = (async () =>
    new Response('<html>502 Bad Gateway</html>', {
      status: 200,
      headers: { 'content-type': 'text/html' },
    })) as any;
  await assert.rejects(
    () => sendStaffProductCards(baseConvId, 'messenger', ['p1'], { staffName: 'Sadik' }),
    /HTTP 200/
  );

  globalThis.fetch = (async () =>
    new Response(JSON.stringify({ ok: false, messengerSend: { ok: false, error: 'Meta rate limit' } }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })) as any;
  await assert.rejects(
    () => sendStaffProductCards(baseConvId, 'messenger', ['p1'], { staffName: 'Sadik' }),
    /Meta rate limit/
  );

  globalThis.fetch = (async () => {
    throw new Error('Network offline');
  }) as any;
  await assert.rejects(
    () => sendStaffProductCards(baseConvId, 'website', ['p1'], { staffName: 'Sadik' }),
    /Network offline/
  );
  // Still no fake Sent message persisted!
  assert.equal(getUnifiedConversationById(baseConvId)?.messages?.length, 1);

  // 7. Confirmed 2xx success sends exact payload contract, caps/dedupes to 6, triggers takeover & saves cards
  let capturedUrl = '';
  let capturedBody: any = null;
  globalThis.fetch = (async (input: any, init: any) => {
    const url = String(input);
    if (url.includes(STAFF_PRODUCT_CARD_ENDPOINT)) {
      capturedUrl = url;
      capturedBody = JSON.parse(String(init?.body || '{}'));
      return new Response(
        JSON.stringify({
          ok: true,
          messengerSend: { ok: true },
          conversation: {
            id: baseConvId,
            channel: 'messenger',
            customerName: 'Test Buyer',
            humanTakeover: true,
            aiEnabled: false,
            takenOverBy: 'Sadik',
            aiResumeAt: '2027-01-02T00:06:00.000Z',
            updatedAt: '2027-01-02T00:01:00.000Z',
            messages: [
              {
                id: 'cust-1',
                sender: 'customer',
                text: 'shirt dekhate parben?',
                timestamp: '2027-01-02T00:00:00.000Z',
              },
              {
                id: capturedBody.messageId,
                sender: 'staff',
                senderType: 'staff',
                staffName: 'Sadik',
                text: '',
                messageType: 'product_card',
                deliveryStatus: 'sent',
                productCards: capturedBody.productIds.map((id: string) => ({
                  id,
                  name: `Product ${id}`,
                  price: 1000,
                  inStock: true,
                })),
                timestamp: '2027-01-02T00:01:00.000Z',
              },
            ],
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    }
    return new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  }) as any;

  const result = await sendStaffProductCards(
    baseConvId,
    'messenger',
    ['p1', 'p2', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7'],
    {
      staffName: 'Sadik',
      staffId: 'uid-sadik',
      cards: [
        { id: 'p1', name: 'Product p1', price: 1000, inStock: true },
      ],
    }
  );

  assert.ok(capturedUrl.endsWith(STAFF_PRODUCT_CARD_ENDPOINT));
  assert.equal(capturedBody.conversationId, baseConvId);
  assert.equal(capturedBody.channel, 'messenger');
  assert.deepEqual(capturedBody.productIds, ['p1', 'p2', 'p3', 'p4', 'p5', 'p6']);
  assert.equal(capturedBody.staffName, 'Sadik');
  assert.equal(capturedBody.staffId, 'uid-sadik');
  assert.ok(typeof capturedBody.messageId === 'string' && capturedBody.messageId.length > 0);
  assert.ok(typeof capturedBody.timestamp === 'string' && capturedBody.timestamp.length > 0);

  assert.equal(result.deliveryStatus, 'sent');
  assert.equal(result.conversation.humanTakeover, true);
  assert.equal(result.conversation.aiEnabled, false);
  assert.equal(result.conversation.takenOverBy, 'Sadik');
  assert.equal(result.conversation.aiResumeAt, '2027-01-02T00:06:00.000Z');
  const savedCardMsg = result.conversation.messages.find((m) => m.id === result.messageId);
  assert.ok(savedCardMsg);
  assert.equal(savedCardMsg!.sender, 'staff');
  assert.equal(savedCardMsg!.productCards?.length, 6);
  assert.equal(savedCardMsg!.suggestedProducts?.length, 6);

  // 8. addUnifiedStaffReply persists productCards & suggestedProducts
  const convAfterDirect = addUnifiedStaffReply(baseConvId, '', 'Sadik', undefined, {
    messageId: 'staff-card-direct-1',
    deliveryStatus: 'sent',
    messageType: 'product_card',
    productCards: [{ id: 'p9', name: 'Cap', price: 450, inStock: true }],
  });
  const directMsg = convAfterDirect?.messages?.find((m) => m.id === 'staff-card-direct-1');
  assert.ok(directMsg);
  assert.equal(directMsg!.productCards?.[0]?.id, 'p9');
  assert.equal(directMsg!.suggestedProducts?.[0]?.id, 'p9');
  assert.equal(directMsg!.messageType, 'product_card');
  assert.ok(loadUnifiedBotConversations().length >= 1);

  globalThis.fetch = origFetch;

  // 9. Static UI & contract invariants
  const pickerSrc = read('src/components/admin/chatbot/StaffProductCardPicker.tsx');
  assert.ok(pickerSrc.includes('পণ্য খুঁজুন...'), 'Picker search placeholder missing');
  assert.ok(pickerSrc.includes('কোনো পণ্য পাওয়া যায়নি'), 'Picker empty state missing');
  assert.ok(pickerSrc.includes('কার্ড পাঠান'), 'Picker send button missing');
  assert.ok(pickerSrc.includes('এই চ্যানেলে কার্ড পাঠানো যাবে না'), 'Unsupported channel message missing');
  assert.ok(pickerSrc.includes('product-picker-selected-tray'), 'Selected tray missing');
  assert.ok(pickerSrc.includes('formatBanglaTaka'), 'Staff-only price missing in picker');
  assert.ok(pickerSrc.includes('product-picker-send-error'), 'Inline error banner missing');
  assert.ok(pickerSrc.includes('আবার চেষ্টা করুন'), 'Retry button missing');
  assert.ok(pickerSrc.includes('fixed inset-x-0 bottom-0'), 'Mobile bottom sheet classes missing');

  const panelSrc = read('src/components/admin/chatbot/ChatBotConversationsPanel.tsx');
  assert.ok(panelSrc.includes('chat-composer-product-btn'), 'Composer product button test id missing');
  assert.ok(panelSrc.includes("'পণ্য পাঠান'") || panelSrc.includes('title="পণ্য পাঠান"'), 'Product button tooltip missing');
  assert.ok(panelSrc.includes('StaffProductCardPicker'), 'StaffProductCardPicker not mounted');
  assert.ok(panelSrc.includes('{!isCustomer && (() => {'), 'Staff product card rendering still blocked by !isStaff');
  assert.ok(!panelSrc.includes('{!isCustomer && !isStaff && (() => {'), 'Old !isStaff card guard still present');

  const widgetSrc = read('src/components/CustomerFloatingChat.tsx');
  assert.ok(widgetSrc.includes("if (!msg || msg.sender === 'customer') continue;"), 'Widget card memo still skips staff messages');
  assert.ok(widgetSrc.includes("{msg.sender !== 'customer' && (() => {"), 'Widget JSX still skips staff product cards');

  const cardRowSrc = read('src/components/chat/ChatProductCardRow.tsx');
  assert.ok(!cardRowSrc.includes('formatBanglaTaka'), 'ChatProductCardRow must not display price on sent cards');
  assert.ok(!cardRowSrc.includes('card.price'), 'ChatProductCardRow must not display card.price on sent cards');
  assert.ok(cardRowSrc.includes('ইন স্টক'), 'Card must show ইন স্টক');
  assert.ok(cardRowSrc.includes('অর্ডার করুন'), 'Card must show অর্ডার করুন');

  console.log('PASS prompt131-staff-send-product-card-picker');
  process.exit(0);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
