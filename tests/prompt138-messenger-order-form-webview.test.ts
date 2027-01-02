import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// Polyfill browser globals before importing modules touching localStorage/window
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
  console.log('Testing Prompt 138 Messenger webview order form invariants...');

  const {
    buildOrderFormDuplicateKey,
    buildOrderFormUrl,
    computeOrderFormPricing,
    MESSENGER_ORDER_FORM_PATH,
    parseOrderFormParams,
  } = await import('../src/lib/messengerOrderForm');
  const {
    STAFF_ORDER_FORM_ENDPOINT,
    sendStaffOrderForm,
  } = await import('../src/lib/chatBotApiClient');
  const {
    addUnifiedSystemMessage,
    getUnifiedConversationById,
    saveUnifiedBotConversations,
  } = await import('../src/lib/chatBotUnifiedSync');

  // 1. URL builder & parser contract
  assert.equal(MESSENGER_ORDER_FORM_PATH, '/order-form');
  assert.equal(STAFF_ORDER_FORM_ENDPOINT, '/api/admin/chatbot/staff-order-form');

  const url = buildOrderFormUrl(
    {
      product: 'prod-watch-1',
      variant: 'Black/L',
      qty: 2,
      coupon: 'eid20',
      conv: 'fb-psid-138',
      channel: 'messenger',
      src: 'staff_order_form',
    },
    'https://test.kenaxbd.com'
  );
  assert.ok(url.startsWith('https://test.kenaxbd.com/order-form?'));
  const parsed = parseOrderFormParams(url.split('?')[1]);
  assert.equal(parsed.product, 'prod-watch-1');
  assert.equal(parsed.variant, 'Black/L');
  assert.equal(parsed.color, 'Black');
  assert.equal(parsed.size, 'L');
  assert.equal(parsed.qty, 2);
  assert.equal(parsed.coupon, 'EID20');
  assert.equal(parsed.conv, 'fb-psid-138');
  assert.equal(parsed.channel, 'messenger');

  // Clamps qty to 1..20
  assert.equal(parseOrderFormParams('product=p1&qty=999').qty, 20);
  assert.equal(parseOrderFormParams('product=p1&qty=0').qty, 1);

  // 2. Pricing & coupon validation
  const product: any = { id: 'p1', name: 'Smart Watch', price: 1000 };
  const coupons: any[] = [
    {
      id: 'c1',
      code: 'EID20',
      discountType: 'percentage',
      discountValue: 20,
      minSpend: 500,
      expiryDate: '2027-02-01',
      isActive: true,
    },
    {
      id: 'c2',
      code: 'OLD10',
      discountType: 'fixed',
      discountValue: 100,
      expiryDate: '2026-01-01',
      isActive: true,
    },
  ];
  const nowMs = Date.parse('2027-01-02T10:00:00+06:00');
  const insidePricing = computeOrderFormPricing({
    product,
    qty: 2,
    area: 'inside_dhaka',
    couponCode: 'EID20',
    coupons,
    siteSettings: { insideDhakaDeliveryCharge: 70, outsideDhakaDeliveryCharge: 130 } as any,
    nowMs,
  });
  assert.equal(insidePricing.subtotal, 2000);
  assert.equal(insidePricing.couponDiscount, 400);
  assert.equal(insidePricing.deliveryCharge, 70);
  assert.equal(insidePricing.totalAmount, 1670);
  assert.equal(insidePricing.appliedCouponCode, 'EID20');
  assert.equal(insidePricing.couponError, null);

  const expiredPricing = computeOrderFormPricing({
    product,
    qty: 1,
    area: 'outside_dhaka',
    couponCode: 'OLD10',
    coupons,
    nowMs,
  });
  assert.equal(expiredPricing.couponDiscount, 0);
  assert.equal(expiredPricing.deliveryCharge, 130);
  assert.ok(expiredPricing.couponError?.includes('মেয়াদ'));

  // 3. Duplicate key deterministic
  const k1 = buildOrderFormDuplicateKey({ phone: '01712-345678', productId: 'p1', qty: 1, conv: 'c1' });
  const k2 = buildOrderFormDuplicateKey({ phone: '01712345678', productId: 'p1', qty: 1, conv: 'c1' });
  assert.equal(k1, k2);

  // 4. sendStaffOrderForm contract & honest failure
  const convId = 'fb-psid-138';
  saveUnifiedBotConversations([
    {
      id: convId,
      channel: 'messenger',
      customerName: 'Order Buyer',
      humanTakeover: false,
      aiEnabled: true,
      unreadCount: 0,
      updatedAt: '2027-01-02T00:00:00.000Z',
      messages: [
        { id: 'c-1', sender: 'customer', text: 'order korbo', timestamp: '2027-01-02T00:00:00.000Z' },
      ],
    } as any,
  ]);

  const origFetch = globalThis.fetch;
  let fetchCalls = 0;
  globalThis.fetch = (async () => {
    fetchCalls += 1;
    throw new Error('Should not be called');
  }) as any;

  await assert.rejects(
    () =>
      sendStaffOrderForm(
        convId,
        'instagram',
        { id: 'p1', name: 'Watch', formUrl: url },
        { staffName: 'Sadik' }
      ),
    /এই চ্যানেলে কার্ড পাঠানো যাবে না/
  );
  assert.equal(fetchCalls, 0);

  // 404 honest failure
  globalThis.fetch = (async () =>
    new Response(JSON.stringify({ error: 'Not found' }), {
      status: 404,
      headers: { 'content-type': 'application/json' },
    })) as any;
  await assert.rejects(
    () =>
      sendStaffOrderForm(
        convId,
        'messenger',
        { id: 'p1', name: 'Watch', formUrl: url },
        { staffName: 'Sadik' }
      ),
    /Not found|404/
  );
  assert.equal(getUnifiedConversationById(convId)?.messages?.length, 1);

  // Confirmed 2xx sends exact payload and records order_form message
  let capturedBody: any = null;
  globalThis.fetch = (async (input: any, init: any) => {
    if (String(input).includes(STAFF_ORDER_FORM_ENDPOINT)) {
      capturedBody = JSON.parse(String(init?.body || '{}'));
      return new Response(
        JSON.stringify({
          ok: true,
          messengerSend: { ok: true },
          conversation: {
            id: convId,
            channel: 'messenger',
            humanTakeover: true,
            aiEnabled: false,
            updatedAt: capturedBody.timestamp,
            messages: [
              { id: 'c-1', sender: 'customer', text: 'order korbo', timestamp: '2027-01-02T00:00:00.000Z' },
              {
                id: capturedBody.messageId,
                sender: 'staff',
                senderType: 'staff',
                text: `অর্ডার ফর্ম: ${capturedBody.productName}`,
                messageType: 'order_form',
                orderFormUrl: capturedBody.formUrl,
                orderFormCard: capturedBody.orderFormCard,
                deliveryStatus: 'sent',
                timestamp: capturedBody.timestamp,
              },
            ],
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    }
    return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'content-type': 'application/json' } });
  }) as any;

  const res = await sendStaffOrderForm(
    convId,
    'messenger',
    { id: 'p1', name: 'Smart Watch', qty: 1, formUrl: url },
    { staffName: 'Sadik', staffId: 'uid-sadik' }
  );
  assert.equal(capturedBody.conversationId, convId);
  assert.equal(capturedBody.channel, 'messenger');
  assert.equal(capturedBody.productId, 'p1');
  assert.equal(capturedBody.productName, 'Smart Watch');
  assert.equal(capturedBody.formUrl, url);
  assert.equal(capturedBody.staffName, 'Sadik');
  assert.equal(capturedBody.staffId, 'uid-sadik');
  assert.ok(capturedBody.messageId);
  assert.ok(capturedBody.timestamp);
  assert.equal(res.deliveryStatus, 'sent');

  // 5. System message with order ID added once (deduped)
  addUnifiedSystemMessage(convId, 'নতুন অর্ডার #KB-MV-123', { orderId: 'KB-MV-123' });
  addUnifiedSystemMessage(convId, 'নতুন অর্ডার #KB-MV-123', { orderId: 'KB-MV-123' });
  const msgs = getUnifiedConversationById(convId)?.messages || [];
  assert.equal(msgs.filter((m) => m.id === 'sys-order-KB-MV-123').length, 1);

  globalThis.fetch = origFetch;

  // 6. Static UI invariants
  const pageSrc = read('src/components/MessengerOrderFormPage.tsx');
  assert.ok(pageSrc.includes('COD অর্ডার করুন'), 'COD button label missing');
  assert.ok(pageSrc.includes('পে করুন'), 'Pay button label missing');
  assert.ok(pageSrc.includes("paymentStatus: 'unpaid'"), 'Order must start unpaid until PayVerify settles');
  assert.ok(pageSrc.includes('createPayVerifyCheckoutSession'), 'PayVerify session creation missing');
  assert.ok(pageSrc.includes("orderSource: 'chatbot'"), 'Order must appear in বটের অর্ডার');
  assert.ok(pageSrc.includes('addUnifiedSystemMessage'), 'System message with order ID missing');
  assert.ok(pageSrc.includes('buildOrderFormDuplicateKey'), 'Duplicate submit guard missing');

  const appSrc = read('src/App.tsx');
  assert.ok(appSrc.includes("pathname === '/order-form'"), '/order-form route missing in App.tsx');
  assert.ok(appSrc.includes('<MessengerOrderFormPage'), 'MessengerOrderFormPage not rendered in App.tsx');

  const pickerSrc = read('src/components/admin/chatbot/StaffProductCardPicker.tsx');
  assert.ok(pickerSrc.includes('অর্ডার ফর্ম পাঠান'), 'Picker অর্ডার ফর্ম পাঠান action missing');
  assert.ok(pickerSrc.includes('product-picker-send-order-form-btn'), 'Picker test id missing');

  console.log('PASS prompt138-messenger-order-form-webview');
  process.exit(0);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
