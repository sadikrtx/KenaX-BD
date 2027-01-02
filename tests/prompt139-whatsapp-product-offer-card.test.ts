import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// Mock browser globals for Node test runner
const memStorage = new Map<string, string>();
const storageShim = {
  getItem: (k: string) => (memStorage.has(k) ? memStorage.get(k)! : null),
  setItem: (k: string, v: string) => {
    memStorage.set(k, String(v));
  },
  removeItem: (k: string) => {
    memStorage.delete(k);
  },
  clear: () => memStorage.clear(),
  key: (i: number) => Array.from(memStorage.keys())[i] ?? null,
  get length() {
    return memStorage.size;
  },
};

(globalThis as any).localStorage = storageShim;
(globalThis as any).sessionStorage = storageShim;
(globalThis as any).window = {
  localStorage: storageShim,
  sessionStorage: storageShim,
  location: { origin: 'https://test.kenaxbd.com', href: 'https://test.kenaxbd.com', hostname: 'test.kenaxbd.com', search: '' },
  dispatchEvent: () => true,
  addEventListener: () => {},
  removeEventListener: () => {},
  setTimeout: globalThis.setTimeout.bind(globalThis),
  clearTimeout: globalThis.clearTimeout.bind(globalThis),
};
(globalThis as any).Event = class Event {
  type: string;
  constructor(type: string) {
    this.type = type;
  }
};
(globalThis as any).CustomEvent = class CustomEvent extends (globalThis as any).Event {
  detail: any;
  constructor(type: string, opts?: { detail?: any }) {
    super(type);
    this.detail = opts?.detail;
  }
};

async function run() {
  const {
    isStaffProductCardChannelSupported,
    sendStaffProductCards,
    sendStaffOfferCard,
    sendStaffOrderForm,
    STAFF_PRODUCT_CARD_ENDPOINT,
    STAFF_OFFER_CARD_ENDPOINT,
    STAFF_ORDER_FORM_ENDPOINT,
  } = await import('../src/lib/chatBotApiClient');
  const { saveUnifiedBotConversations, getUnifiedConversationById } = await import(
    '../src/lib/chatBotUnifiedSync'
  );
  const { buildOrderFormUrl, parseOrderFormParams } = await import(
    '../src/lib/messengerOrderForm'
  );
  const { evaluateWhatsAppCatalogStatus } = await import(
    '../src/components/admin/chatbot/WhatsAppCatalogStatusCard'
  );

  // 1. Channel gating: WhatsApp enabled, Instagram/TikTok still unsupported
  assert.equal(isStaffProductCardChannelSupported('whatsapp'), true);
  assert.equal(isStaffProductCardChannelSupported('messenger'), true);
  assert.equal(isStaffProductCardChannelSupported('website'), true);
  assert.equal(isStaffProductCardChannelSupported('instagram'), false);
  assert.equal(isStaffProductCardChannelSupported('tiktok'), false);

  // 2. Order form URL round-trips channel=whatsapp
  const waUrl = buildOrderFormUrl(
    {
      product: 'prod-wa-1',
      qty: 2,
      coupon: 'WA10',
      conv: 'wa-8801711000000',
      channel: 'whatsapp',
      src: 'staff_order_form',
    },
    'https://test.kenaxbd.com'
  );
  assert.ok(waUrl.includes('channel=whatsapp'), 'Expected channel=whatsapp in order form URL');
  const parsed = parseOrderFormParams(waUrl.split('?')[1]);
  assert.equal(parsed.channel, 'whatsapp');
  assert.equal(parsed.product, 'prod-wa-1');
  assert.equal(parsed.qty, 2);
  assert.equal(parsed.coupon, 'WA10');
  assert.equal(parsed.conv, 'wa-8801711000000');

  // 3. Seed a WhatsApp conversation
  const convId = 'wa-8801711000000';
  saveUnifiedBotConversations([
    {
      id: convId,
      channel: 'whatsapp',
      customerName: 'WA Buyer',
      humanTakeover: false,
      aiEnabled: true,
      unreadCount: 1,
      updatedAt: '2027-01-02T02:00:00.000Z',
      messages: [
        {
          id: 'cust-wa-1',
          sender: 'customer',
          text: 'product dekhben?',
          timestamp: '2027-01-02T02:00:00.000Z',
        },
      ],
    } as any,
  ]);

  const origFetch = globalThis.fetch;
  let capturedUrl = '';
  let capturedBody: any = null;

  // 4. Honest failure on whatsappSend.ok === false (never fakes Sent)
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    capturedUrl = String(url);
    capturedBody = init?.body ? JSON.parse(String(init.body)) : null;
    return new Response(
      JSON.stringify({
        ok: true,
        whatsappSend: { ok: false, error: 'WhatsApp number not connected' },
      }),
      { status: 200, headers: { 'content-type': 'application/json' } }
    );
  }) as any;

  await assert.rejects(
    () => sendStaffProductCards(convId, 'whatsapp', ['p-wa-1'], { staffName: 'Sadik' }),
    /WhatsApp number not connected/
  );
  assert.ok(capturedUrl.endsWith(STAFF_PRODUCT_CARD_ENDPOINT));
  assert.equal(capturedBody.channel, 'whatsapp');
  assert.equal(capturedBody.staffName, 'Sadik');
  assert.equal(getUnifiedConversationById(convId)?.messages.length, 1, 'Failed product card must not append fake Sent message');

  await assert.rejects(
    () =>
      sendStaffOfferCard(
        convId,
        'whatsapp',
        {
          id: 'c1',
          offerId: 'c1',
          couponCode: 'WA10',
          title: 'Eid Offer',
          discountLabel: '১০% ছাড়',
          ctaUrl: '/shop?coupon=WA10',
        },
        { staffName: 'Sadik' }
      ),
    /WhatsApp number not connected/
  );
  assert.ok(capturedUrl.endsWith(STAFF_OFFER_CARD_ENDPOINT));
  assert.equal(capturedBody.channel, 'whatsapp');
  assert.equal(capturedBody.couponCode, 'WA10');

  await assert.rejects(
    () =>
      sendStaffOrderForm(
        convId,
        'whatsapp',
        { id: 'p-wa-1', name: 'Watch', formUrl: waUrl },
        { staffName: 'Sadik' }
      ),
    /WhatsApp number not connected/
  );
  assert.ok(capturedUrl.endsWith(STAFF_ORDER_FORM_ENDPOINT));
  assert.equal(capturedBody.channel, 'whatsapp');
  assert.equal(capturedBody.formUrl, waUrl);

  // 5. Fallback WhatsApp error copy when whatsappSend.ok === false without error text
  globalThis.fetch = (async () =>
    new Response(JSON.stringify({ ok: true, whatsappSend: { ok: false } }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })) as any;
  await assert.rejects(
    () => sendStaffProductCards(convId, 'whatsapp', ['p-wa-1'], { staffName: 'Sadik' }),
    /WhatsApp-এ পণ্য কার্ড পাঠানো যায়নি/
  );
  await assert.rejects(
    () =>
      sendStaffOfferCard(
        convId,
        'whatsapp',
        { id: 'c1', offerId: 'c1', couponCode: 'WA10', title: 'Offer', discountLabel: '১০% ছাড়' },
        { staffName: 'Sadik' }
      ),
    /WhatsApp-এ অফার কার্ড পাঠানো যায়নি/
  );
  await assert.rejects(
    () =>
      sendStaffOrderForm(
        convId,
        'whatsapp',
        { id: 'p-wa-1', name: 'Watch', formUrl: waUrl },
        { staffName: 'Sadik' }
      ),
    /WhatsApp-এ অর্ডার ফর্ম পাঠানো যায়নি/
  );

  // 6. Confirmed 2xx success preserves staffName and returns delivered conversation
  globalThis.fetch = (async (_url: string, init?: RequestInit) => {
    const body = init?.body ? JSON.parse(String(init.body)) : {};
    return new Response(
      JSON.stringify({
        ok: true,
        whatsappSend: { ok: true },
        message: {
          id: body.messageId,
          sender: 'staff',
          staffName: body.staffName,
          text: '',
          deliveryStatus: 'sent',
          timestamp: body.timestamp,
        },
        conversation: {
          id: convId,
          channel: 'whatsapp',
          humanTakeover: true,
          aiEnabled: false,
          messages: [
            {
              id: body.messageId,
              sender: 'staff',
              staffName: body.staffName,
              text: '',
              deliveryStatus: 'sent',
              timestamp: body.timestamp,
            },
          ],
        },
      }),
      { status: 200, headers: { 'content-type': 'application/json' } }
    );
  }) as any;

  const resProd = await sendStaffProductCards(convId, 'whatsapp', ['p-wa-1'], {
    staffName: 'Sadik',
  });
  assert.ok(resProd.messageId, 'Expected messageId on confirmed send result');
  assert.equal(resProd.deliveryStatus, 'sent');
  const sentMsg = resProd.conversation.messages.find((m) => m.id === resProd.messageId);
  assert.ok(sentMsg, 'Expected sent message in returned conversation');
  assert.equal(sentMsg.staffName, 'Sadik');

  globalThis.fetch = origFetch;

  // 7. Honest WhatsApp catalog status evaluator
  const emptyStatus = evaluateWhatsAppCatalogStatus([]);
  assert.equal(emptyStatus.connected, false);
  assert.equal(emptyStatus.statusLabelBn, 'সংযুক্ত নয়');

  const partialCatalogOnly = evaluateWhatsAppCatalogStatus([
    {
      id: 'meta_catalogue',
      status: 'connected',
      disconnected: false,
      publicConfig: { catalogId: '123456' },
      secretMeta: {},
    } as any,
  ]);
  assert.equal(partialCatalogOnly.connected, false);
  assert.equal(partialCatalogOnly.statusLabelBn, 'সংযুক্ত নয়');

  const fullConnected = evaluateWhatsAppCatalogStatus([
    {
      id: 'meta_catalogue',
      status: 'connected',
      disconnected: false,
      publicConfig: { catalogId: '123456' },
      secretMeta: {},
    } as any,
    {
      id: 'whatsapp',
      status: 'connected',
      disconnected: false,
      lastTestOk: true,
      publicConfig: { phoneNumberId: '999888' },
      secretMeta: { accessToken: { configured: true, last4: 'abcd' } },
    } as any,
  ]);
  assert.equal(fullConnected.connected, true);
  assert.equal(fullConnected.statusLabelBn, 'সংযুক্ত');
  assert.equal(fullConnected.catalogId, '123456');

  // 8. Static UI contract checks
  const root = process.cwd();
  const pickerSrc = fs.readFileSync(
    path.join(root, 'src/components/admin/chatbot/StaffProductCardPicker.tsx'),
    'utf8'
  );
  assert.ok(pickerSrc.includes('whatsapp-picker-carousel-note'));
  assert.ok(pickerSrc.includes('WhatsApp-এ ক্যারোসেল নেই'));
  assert.ok(pickerSrc.includes('ক্যাটালগ সংযুক্ত থাকলে আসল ক্যাটালগ প্রোডাক্ট মেসেজ যাবে'));
  assert.ok(pickerSrc.includes('WhatsApp কার্ড প্রিভিউ'));

  const catalogCardSrc = fs.readFileSync(
    path.join(root, 'src/components/admin/chatbot/WhatsAppCatalogStatusCard.tsx'),
    'utf8'
  );
  assert.ok(catalogCardSrc.includes('WhatsApp ক্যাটালগ'));
  assert.ok(catalogCardSrc.includes('সংযুক্ত নয়'));
  assert.ok(catalogCardSrc.includes('সংযুক্ত'));
  assert.ok(catalogCardSrc.includes('এক ধাপে যুক্ত করুন'));

  const settingsSrc = fs.readFileSync(
    path.join(root, 'src/components/admin/chatbot/ChatBotSettingsPanel.tsx'),
    'utf8'
  );
  assert.ok(settingsSrc.includes('<WhatsAppCatalogStatusCard'));

  const convPanelSrc = fs.readFileSync(
    path.join(root, 'src/components/admin/chatbot/ChatBotConversationsPanel.tsx'),
    'utf8'
  );
  assert.ok(convPanelSrc.includes('channel={activeConv ? resolveConversationChannel(activeConv) : undefined}'));
  assert.ok(convPanelSrc.includes('{!isCustomer && (() => {'));

  console.log('Prompt 139 tests passed!');
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
