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
    STAFF_OFFER_CARD_ENDPOINT,
    sendStaffOfferCard,
  } = await import('../src/lib/chatBotApiClient');
  const {
    buildStaffOfferItems,
    formatOfferDiscountLabel,
    normalizeMessageOfferCards,
  } = await import('../src/lib/chatBotOfferCards');
  const {
    DEFAULT_NEGOTIATION_CONFIG,
    normalizeNegotiationConfig,
  } = await import('../src/lib/negotiationEngine');
  const {
    addUnifiedStaffReply,
    getUnifiedConversationById,
    saveUnifiedBotConversations,
  } = await import('../src/lib/chatBotUnifiedSync');

  // 1. Contract endpoint constant
  assert.equal(STAFF_OFFER_CARD_ENDPOINT, '/api/admin/chatbot/staff-offer-card');

  // 2. Negotiation toggle defaults OFF and respects explicit true
  assert.equal(DEFAULT_NEGOTIATION_CONFIG.allowOfferCard, false);
  assert.equal(normalizeNegotiationConfig(undefined).allowOfferCard, false);
  assert.equal(normalizeNegotiationConfig({ allowOfferCard: false } as any).allowOfferCard, false);
  assert.equal(normalizeNegotiationConfig({ allowOfferCard: true } as any).allowOfferCard, true);

  // 3. buildStaffOfferItems marks expired / inactive / used-up as disabled, sorts active first
  const fixedNow = Date.parse('2027-01-02T10:00:00+06:00');
  const coupons: any[] = [
    {
      id: 'c-exp',
      code: 'EXPIRED10',
      discountType: 'percentage',
      discountValue: 10,
      expiryDate: '2026-12-31',
      isActive: true,
    },
    {
      id: 'c-inactive',
      code: 'OFF20',
      discountType: 'fixed',
      discountValue: 200,
      expiryDate: '2027-02-01',
      isActive: false,
    },
    {
      id: 'c-used',
      code: 'USED1',
      discountType: 'fixed',
      discountValue: 150,
      usageLimit: 5,
      usedCount: 5,
      isActive: true,
    },
    {
      id: 'c-single-used',
      code: 'ONCE99',
      discountType: 'percentage',
      discountValue: 15,
      singleUse: true,
      usedAt: '2027-01-01T09:00:00.000Z',
      isActive: true,
    },
    {
      id: 'c-active',
      code: 'EID25',
      title: 'ঈদ স্পেশাল',
      discountType: 'percentage',
      discountValue: 25,
      minSpend: 1000,
      expiryDate: '2027-01-15',
      isActive: true,
    },
  ];
  const siteSettings: any = {
    promoBanners: [
      {
        title: 'Eid Banner EID25',
        image: 'https://cdn.example.com/eid25.jpg',
      },
    ],
  };

  const items = buildStaffOfferItems(coupons, siteSettings, fixedNow);
  assert.equal(items.length, 5);
  assert.equal(items[0].id, 'c-active');
  assert.equal(items[0].sendable, true);
  assert.equal(items[0].statusLabelBn, 'চালু');
  assert.equal(items[0].snapshot.couponCode, 'EID25');
  assert.equal(items[0].snapshot.bannerImage, 'https://cdn.example.com/eid25.jpg');
  assert.equal(items[0].snapshot.minSpend, 1000);
  assert.ok(items[0].snapshot.expiryLabel?.startsWith('মেয়াদ:'));
  assert.equal(items[0].snapshot.ctaUrl, '/shop?coupon=EID25');

  const exp = items.find((i) => i.id === 'c-exp')!;
  assert.equal(exp.sendable, false);
  assert.equal(exp.isExpired, true);
  assert.equal(exp.statusLabelBn, 'মেয়াদ শেষ');

  const inactive = items.find((i) => i.id === 'c-inactive')!;
  assert.equal(inactive.sendable, false);
  assert.equal(inactive.isInactive, true);
  assert.equal(inactive.statusLabelBn, 'নিষ্ক্রিয়');

  const used = items.find((i) => i.id === 'c-used')!;
  assert.equal(used.sendable, false);
  assert.equal(used.isUsedUp, true);
  assert.equal(used.statusLabelBn, 'ব্যবহার শেষ');

  const singleUsed = items.find((i) => i.id === 'c-single-used')!;
  assert.equal(singleUsed.sendable, false);
  assert.equal(singleUsed.isUsedUp, true);
  assert.equal(singleUsed.statusLabelBn, 'ব্যবহার শেষ');

  assert.equal(formatOfferDiscountLabel(coupons[4]).discountLabel, '২৫% ছাড়');
  assert.equal(formatOfferDiscountLabel(coupons[1]).discountLabel, '৳২০০ ছাড়');

  // normalizeMessageOfferCards handles both offerCard and offerCards
  const normalizedFromSingle = normalizeMessageOfferCards({
    offerCard: { id: 'o1', couponCode: 'save10', title: 'Save', discountLabel: '১০% ছাড়' },
  });
  assert.equal(normalizedFromSingle.length, 1);
  assert.equal(normalizedFromSingle[0].couponCode, 'SAVE10');
  assert.equal(normalizedFromSingle[0].ctaLabel, 'অর্ডার করুন');

  // 4. Seed Messenger conversation
  const convId = 'fb-psid-136';
  saveUnifiedBotConversations([
    {
      id: convId,
      channel: 'messenger',
      customerName: 'Offer Buyer',
      humanTakeover: false,
      aiEnabled: true,
      unreadCount: 1,
      updatedAt: '2027-01-02T00:00:00.000Z',
      messages: [
        {
          id: 'cust-136',
          sender: 'customer',
          text: 'kono offer ache?',
          timestamp: '2027-01-02T00:00:00.000Z',
        },
      ],
    } as any,
  ]);

  const origFetch = globalThis.fetch;
  let fetchCalls = 0;
  globalThis.fetch = (async () => {
    fetchCalls += 1;
    throw new Error('Should not be called');
  }) as any;

  // 5. Unsupported channel rejects without calling fetch
  await assert.rejects(
    () =>
      sendStaffOfferCard(convId, 'instagram', items[0].snapshot, {
        staffName: 'Sadik',
      }),
    /এই চ্যানেলে কার্ড পাঠানো যাবে না/
  );
  assert.equal(fetchCalls, 0);

  // 6. Empty offer rejects without calling fetch
  await assert.rejects(
    () =>
      sendStaffOfferCard(
        convId,
        'messenger',
        { id: '', offerId: '', couponCode: '', title: '', discountLabel: '' },
        { staffName: 'Sadik' }
      ),
    /অফার/
  );
  assert.equal(fetchCalls, 0);

  // 7. Honest failure on 404 / HTML / ok:false / messengerSend.ok:false / network error
  globalThis.fetch = (async () =>
    new Response(JSON.stringify({ error: 'Not found' }), {
      status: 404,
      headers: { 'content-type': 'application/json' },
    })) as any;
  await assert.rejects(
    () => sendStaffOfferCard(convId, 'messenger', items[0].snapshot, { staffName: 'Sadik' }),
    /Not found|404/
  );

  globalThis.fetch = (async () =>
    new Response('<html>502 Bad Gateway</html>', {
      status: 200,
      headers: { 'content-type': 'text/html' },
    })) as any;
  await assert.rejects(
    () => sendStaffOfferCard(convId, 'messenger', items[0].snapshot, { staffName: 'Sadik' }),
    /HTTP 200/
  );

  globalThis.fetch = (async () =>
    new Response(JSON.stringify({ ok: false, messengerSend: { ok: false, error: 'Meta error' } }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })) as any;
  await assert.rejects(
    () => sendStaffOfferCard(convId, 'messenger', items[0].snapshot, { staffName: 'Sadik' }),
    /Meta error/
  );

  globalThis.fetch = (async () => {
    throw new Error('Network offline');
  }) as any;
  await assert.rejects(
    () => sendStaffOfferCard(convId, 'website', items[0].snapshot, { staffName: 'Sadik' }),
    /Network offline/
  );
  // Still no fake Sent message persisted
  assert.equal(getUnifiedConversationById(convId)?.messages?.length, 1);
  assert.equal(getUnifiedConversationById(convId)?.humanTakeover, false);

  // 8. Confirmed 2xx sends exact payload contract and persists offerCard
  let capturedUrl = '';
  let capturedBody: any = null;
  globalThis.fetch = (async (input: any, init: any) => {
    const url = String(input);
    if (url.includes(STAFF_OFFER_CARD_ENDPOINT)) {
      capturedUrl = url;
      capturedBody = JSON.parse(String(init?.body || '{}'));
      return new Response(
        JSON.stringify({
          ok: true,
          messengerSend: { ok: true },
          conversation: {
            id: convId,
            channel: 'messenger',
            customerName: 'Offer Buyer',
            humanTakeover: true,
            aiEnabled: false,
            takenOverBy: 'Sadik',
            aiResumeAt: '2027-01-02T00:06:00.000Z',
            updatedAt: '2027-01-02T00:01:00.000Z',
            messages: [
              {
                id: 'cust-136',
                sender: 'customer',
                text: 'kono offer ache?',
                timestamp: '2027-01-02T00:00:00.000Z',
              },
              {
                id: capturedBody.messageId,
                sender: 'staff',
                senderType: 'staff',
                staffName: 'Sadik',
                text: '',
                messageType: 'offer_card',
                deliveryStatus: 'sent',
                offerCard: capturedBody.offerCard,
                offerCards: [capturedBody.offerCard],
                timestamp: capturedBody.timestamp,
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

  const result = await sendStaffOfferCard(convId, 'messenger', items[0].snapshot, {
    staffName: 'Sadik',
    staffId: 'uid-sadik',
  });

  assert.ok(capturedUrl.endsWith(STAFF_OFFER_CARD_ENDPOINT));
  assert.equal(capturedBody.conversationId, convId);
  assert.equal(capturedBody.channel, 'messenger');
  assert.equal(capturedBody.offerId, 'c-active');
  assert.equal(capturedBody.couponCode, 'EID25');
  assert.equal(capturedBody.staffName, 'Sadik');
  assert.equal(capturedBody.staffId, 'uid-sadik');
  assert.ok(typeof capturedBody.messageId === 'string' && capturedBody.messageId.length > 0);
  assert.ok(typeof capturedBody.timestamp === 'string' && capturedBody.timestamp.length > 0);
  assert.equal(capturedBody.offerCard.couponCode, 'EID25');

  assert.equal(result.deliveryStatus, 'sent');
  assert.equal(result.conversation.humanTakeover, true);
  assert.equal(result.conversation.aiEnabled, false);
  const savedOfferMsg = result.conversation.messages.find((m) => m.id === result.messageId);
  assert.ok(savedOfferMsg);
  assert.equal(savedOfferMsg!.sender, 'staff');
  assert.equal(savedOfferMsg!.messageType, 'offer_card');
  assert.equal(savedOfferMsg!.offerCard?.couponCode, 'EID25');
  assert.equal(savedOfferMsg!.offerCards?.length, 1);

  // 9. addUnifiedStaffReply persists offerCard & offerCards
  const directConv = addUnifiedStaffReply(convId, '', 'Sadik', undefined, {
    messageId: 'staff-offer-direct-1',
    deliveryStatus: 'sent',
    messageType: 'offer_card',
    offerCard: items[0].snapshot,
    offerCards: [items[0].snapshot],
  });
  const directMsg = directConv?.messages?.find((m) => m.id === 'staff-offer-direct-1');
  assert.ok(directMsg);
  assert.equal(directMsg!.offerCard?.couponCode, 'EID25');
  assert.equal(directMsg!.offerCards?.[0]?.couponCode, 'EID25');
  assert.equal(directMsg!.messageType, 'offer_card');

  globalThis.fetch = origFetch;

  // 10. Static UI invariants
  const pickerSrc = read('src/components/admin/chatbot/StaffProductCardPicker.tsx');
  assert.ok(pickerSrc.includes('picker-tab-products'), 'Products tab missing');
  assert.ok(pickerSrc.includes('picker-tab-offers'), 'Offers tab missing');
  assert.ok(pickerSrc.includes('অফার কার্ড পাঠান'), 'Offer send button label missing');
  assert.ok(pickerSrc.includes('offer-picker-preview'), 'Offer preview missing');
  assert.ok(pickerSrc.includes('offer-picker-send-error'), 'Offer inline error banner missing');
  assert.ok(pickerSrc.includes('buildStaffOfferItems'), 'Real offers builder not used');

  const offerCardSrc = read('src/components/chat/ChatOfferCard.tsx');
  assert.ok(offerCardSrc.includes('অর্ডার করুন'), 'Offer card CTA label missing');
  assert.ok(offerCardSrc.includes('chat-offer-card-code'), 'Offer card coupon code test id missing');
  assert.ok(offerCardSrc.includes('card.expiryLabel'), 'Offer card expiry row missing');

  const panelSrc = read('src/components/admin/chatbot/ChatBotConversationsPanel.tsx');
  assert.ok(panelSrc.includes('handleSendOfferCard'), 'handleSendOfferCard missing');
  assert.ok(panelSrc.includes('<ChatOfferCard'), 'ChatOfferCard not rendered in admin thread');

  const widgetSrc = read('src/components/CustomerFloatingChat.tsx');
  assert.ok(widgetSrc.includes('<ChatOfferCard'), 'ChatOfferCard not rendered in storefront chat');
  assert.ok(widgetSrc.includes('offerCard'), 'offerCard not handled in storefront chat');

  const negSrc = read('src/components/admin/chatbot/ChatBotNegotiationPanel.tsx');
  assert.ok(negSrc.includes('অফার কার্ড পাঠাতে পারবে'), 'Negotiation offer card toggle label missing');
  assert.ok(negSrc.includes('allowOfferCard'), 'Negotiation allowOfferCard field missing');

  console.log('PASS prompt136-offer-coupon-card-send');
  process.exit(0);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
