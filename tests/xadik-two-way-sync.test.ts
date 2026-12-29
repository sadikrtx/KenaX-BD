import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { handleAiAndChatRoutes, resetAiChatCachesForTest } from '../cloudflare-worker/ai-chat-routes.js';
import { handleIntegrationApiRequest } from '../cloudflare-worker/integration-api-routes.js';

function createKvStore() {
  const map = new Map<string, string>();
  return {
    map,
    async get(key: string) {
      return map.has(key) ? map.get(key)! : null;
    },
    async put(key: string, value: string) {
      map.set(key, String(value));
    },
    async delete(key: string) {
      map.delete(key);
    },
  };
}

function makeJsonResponse(payload: unknown, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

async function safeReadJson(req: Request) {
  try {
    const text = await req.text();
    return { data: text ? JSON.parse(text) : {} };
  } catch {
    return { data: {} };
  }
}

async function encryptSecret(plain: string) {
  return `enc:${Buffer.from(plain, 'utf8').toString('base64')}`;
}

async function decryptSecret(cipher: string) {
  if (!String(cipher).startsWith('enc:')) return '';
  return Buffer.from(String(cipher).slice(4), 'base64').toString('utf8');
}

async function hashSha256(text: string) {
  return crypto.createHash('sha256').update(text).digest('hex');
}

async function run() {
  resetAiChatCachesForTest();
  const kv = createKvStore();
  const outboundCalls: Array<{ url: string; body: any }> = [];
  const xadikSyncSecret = 'kx_xadik_test_sync_secret_sample_9911';

  const env = {
    INTEGRATIONS_KV: kv,
    INTEGRATIONS_ENCRYPTION_KEY: 'test-key-32-bytes-placeholder-only',
  };

  const mockFetch = async (url: string | URL | Request, init?: RequestInit) => {
    const u = typeof url === 'string' ? url : url instanceof URL ? url.toString() : url.url;
    let parsedBody: any = {};
    if (init?.body && typeof init.body === 'string') {
      try {
        parsedBody = JSON.parse(init.body);
      } catch {}
    }
    if (u.startsWith('https://generativelanguage.googleapis.com/')) {
      return makeJsonResponse({
        candidates: [{ content: { parts: [{ text: 'Gemini AI reply OK' }] } }],
      });
    }
    if (u.startsWith('https://xadik-ai.mbnobab52.workers.dev/')) {
      outboundCalls.push({ url: u, body: parsedBody });
      return makeJsonResponse({
        ok: true,
        connected: true,
        botOnline: true,
        remoteStatus: 'connected',
        confirmed: true,
      });
    }
    return makeJsonResponse({ ok: false }, 404);
  };

  const callAiRoute = async (method: string, path: string, body?: any, bucket = 'test') => {
    const req = new Request(`https://worker.test${path}`, {
      method,
      headers: { 'content-type': 'application/json', 'x-kenax-env': bucket },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const res = await handleAiAndChatRoutes({
      request: req,
      env,
      targetEnv: bucket,
      pathname: new URL(req.url).pathname,
      fetchImpl: mockFetch,
      jsonResponse: makeJsonResponse,
      safeReadJson,
      authorizeAdminRequest: async () => ({ ok: true, email: 'admin@kenax.test' }),
      encryptSecret,
      decryptSecret,
    });
    assert(res, `Expected response for ${method} ${path}`);
    return { status: res.status, data: await res.json() };
  };

  const callIntegrationRoute = async (method: string, path: string, body?: any, bucket = 'test') => {
    const prefix = bucket === 'production' ? '/production/api/integration' : '/test/api/integration';
    const req = new Request(`https://worker.test${prefix}${path}`, {
      method,
      headers: {
        'content-type': 'application/json',
        'x-kenax-env': bucket,
        'x-api-key': xadikSyncSecret,
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const res = await handleIntegrationApiRequest(req, env, mockFetch);
    assert(res, `Expected integration response for ${method} ${prefix}${path}`);
    return { status: res.status, data: await res.json() };
  };

  console.log('1. Checking all 8 engines (7 + OFF) + latest 2 models + single active default...');
  const brainsInitial = await callAiRoute('GET', '/api/admin/ai-brains');
  assert.equal(brainsInitial.status, 200);
  assert.equal(brainsInitial.data.brains.length, 8);
  assert.equal(
    brainsInitial.data.brains.filter((b: any) => b.isActive).length,
    1,
    'Exactly one engine must be active initially'
  );
  const geminiBrain = brainsInitial.data.brains.find((b: any) => b.provider === 'gemini');
  assert.deepEqual(geminiBrain.models, ['gemini-4-hydrogen', 'gemini-4-helium']);

  console.log('2. Saving Gemini key, activating Gemini, verifying strict KenaX-only routing...');
  const gemSecret = 'AIzaSyFakeTestTokenForUnitCheck999999';
  const savedGem = await callAiRoute('POST', '/api/admin/ai-assistant/save-key', {
    provider: 'gemini',
    model: 'gemini-4-hydrogen',
    apiKey: gemSecret,
  });
  assert.equal(savedGem.data.ok, true);
  assert.equal(savedGem.data.configured, true);
  assert(!JSON.stringify(savedGem.data).includes(gemSecret), 'Raw API key must never be returned');

  const actGem = await callAiRoute('POST', '/api/admin/ai-assistant/activate-engine', {
    provider: 'gemini',
    model: 'gemini-4-hydrogen',
  });
  assert.equal(actGem.status, 200);
  assert.equal(actGem.data.activeEngine.activeProvider, 'gemini');
  assert.equal(actGem.data.brains.filter((b: any) => b.isActive).length, 1);

  const storefrontWithGem = await callAiRoute('GET', '/api/storefront/xadik-widget');
  assert.equal(storefrontWithGem.data.enabled, false);
  assert.equal(storefrontWithGem.data.isActiveBrain, false);

  const gemChatTurn = await callAiRoute('POST', '/api/chatbot/respond', {
    message: 'ডেলিভারি চার্জ কত?',
    customerName: 'Kamal',
    customerPhone: '01711111111',
    isTester: true,
    rules: [
      {
        id: 'rule-delivery',
        name: 'Delivery Charge',
        enabled: true,
        keywords: ['ডেলিভারি চার্জ', 'delivery'],
        replyMessageBn: 'ঢাকার ভিতরে ৬০ টাকা, ঢাকার বাইরে ১২০ টাকা।',
      },
    ],
  });
  assert.equal(gemChatTurn.status, 200);
  assert.equal(gemChatTurn.data.matchedRuleId, 'rule-delivery');
  assert.equal(gemChatTurn.data.sourceBot, 'gemini');
  assert.equal(gemChatTurn.data.ruleHitCount, 1);
  assert.equal(outboundCalls.length, 0, 'When Gemini is active, NOTHING must be sent to XADIK');

  const gemOrder = await callAiRoute('POST', '/api/chatbot/record-order', {
    orderId: 'ORD-GEM-101',
    conversationId: gemChatTurn.data.conversationId,
    customerName: 'Kamal',
    customerPhone: '01711111111',
    totalAmount: 1200,
  });
  assert.equal(gemOrder.data.order.sourceBot, 'gemini');
  assert.equal(outboundCalls.length, 0, 'Order under Gemini must NOT go to XADIK');

  console.log('3. Connecting XADIK in TEST, activating XADIK, verifying two-way routing & Gemini deactivated...');
  const nowIso = new Date().toISOString();
  const xadikSyncHash = await hashSha256(xadikSyncSecret);
  await kv.put(
    'test:xadik_ai_widget',
    JSON.stringify({
      env: 'test',
      widgetId: 'xadik_store_test_01',
      storeId: 'xadik_store_test_01',
      widgetEnabled: true,
      enabled: true,
      connected: true,
      xadikConfirmed: true,
      botOnline: true,
      remoteStatus: 'connected',
      storeBaseUrl: 'https://gen-lang-client-0077501500.web.app',
      workerBaseUrl: 'https://kenax-bd.sadikrtx3060.workers.dev/test',
      apiKeyConfigured: true,
      apiKeyLast4: '9911',
      updatedAt: nowIso,
    })
  );
  await kv.put(
    'test:xadik_ai_secret',
    JSON.stringify({
      env: 'test',
      widgetId: 'xadik_store_test_01',
      apiKeyHash: xadikSyncHash,
      last4: '9911',
      encryptedSecret: await encryptSecret(
        JSON.stringify({
          apiKey: xadikSyncSecret,
          widgetId: 'xadik_store_test_01',
          apiKeyHash: xadikSyncHash,
          last4: '9911',
          createdAt: nowIso,
        })
      ),
      revoked: false,
      updatedAt: nowIso,
    })
  );

  const actXadik = await callAiRoute('POST', '/api/admin/ai-assistant/activate-engine', {
    provider: 'xadik_ai',
    model: 'xadik-bot-v2',
  });
  assert.equal(actXadik.status, 200);
  assert.equal(actXadik.data.activeEngine.activeProvider, 'xadik_ai');
  const activeCount = actXadik.data.brains.filter((b: any) => b.isActive).length;
  assert.equal(activeCount, 1);
  assert.equal(actXadik.data.brains.find((b: any) => b.provider === 'gemini').isActive, false);

  const storefrontWithXadik = await callAiRoute('GET', '/api/storefront/xadik-widget');
  assert.equal(storefrontWithXadik.data.enabled, true);
  assert.equal(storefrontWithXadik.data.isActiveBrain, true);

  const xadikChatTurn = await callAiRoute('POST', '/api/chatbot/respond', {
    message: 'এই পণ্যটি কেমন?',
    customerName: 'Nadia',
    customerPhone: '01822222222',
  });
  assert.equal(xadikChatTurn.status, 200);
  assert.equal(xadikChatTurn.data.sourceBot, 'xadik_ai');
  assert.equal(xadikChatTurn.data.sourceBotLabel, 'XADIK');
  assert.ok(
    outboundCalls.some((c) => c.url.includes('/sync/event') && c.body?.kind === 'message'),
    'When XADIK is active, new storefront turn pushes message to XADIK'
  );
  assert.ok(
    outboundCalls.some((c) => c.url.includes('/sync/event') && c.body?.kind === 'memory'),
    'When XADIK is active, customer phone captured in chat also syncs memory to XADIK'
  );

  const xadikOrder = await callAiRoute('POST', '/api/chatbot/record-order', {
    orderId: 'ORD-XDK-202',
    conversationId: xadikChatTurn.data.conversationId,
    customerName: 'Nadia',
    customerPhone: '01822222222',
    totalAmount: 2450,
  });
  assert.equal(xadikOrder.data.order.sourceBot, 'xadik_ai');
  assert.ok(
    outboundCalls.some((c) => c.url.includes('/sync/event') && c.body?.kind === 'order'),
    'Order under XADIK must sync to XADIK'
  );

  console.log('4. Verifying inbound XADIK->KenaX deduplicated sync (messages, settings, templates, memory, orders)...');
  const inbound1 = await callIntegrationRoute('POST', '/xadik/sync-message', {
    conversationId: 'conv-xdk-inbound-1',
    externalMessageId: 'ext-msg-1',
    customerName: 'Sadia',
    customerPhone: '01933333333',
    customerText: 'হ্যালো, স্টকে আছে?',
    botReplyText: 'জি, স্টকে আছে!',
    sourceBot: 'xadik_ai',
  });
  assert.equal(inbound1.status, 200);
  assert.equal(inbound1.data.synced, true);
  assert.equal(inbound1.data.messageCount, 2);

  const inboundDup = await callIntegrationRoute('POST', '/xadik/sync-message', {
    conversationId: 'conv-xdk-inbound-1',
    externalMessageId: 'ext-msg-1',
    customerText: 'হ্যালো, স্টকে আছে?',
    sourceBot: 'xadik_ai',
  });
  assert.equal(inboundDup.status, 200);
  assert.equal(inboundDup.data.synced, true);
  assert.equal(inboundDup.data.messageCount, 2);

  const syncSettingsRes = await callIntegrationRoute('POST', '/xadik/sync-settings', {
    knowledgeBase: 'Updated via XADIK merchant panel',
    updatedAt: new Date(Date.now() + 1000).toISOString(),
  });
  assert.equal(syncSettingsRes.status, 200);
  assert.equal(syncSettingsRes.data.settings.knowledgeBase, 'Updated via XADIK merchant panel');

  const syncOrderInbound = await callIntegrationRoute('POST', '/xadik/sync-order', {
    orderId: 'ORD-XDK-INBOUND-303',
    customerName: 'Sadia',
    customerPhone: '01933333333',
    totalAmount: 980,
  });
  assert.equal(syncOrderInbound.status, 200);
  assert.equal(syncOrderInbound.data.duplicate, false);

  console.log('5. Switching back to Gemini and verifying historical XADIK labels remain intact...');
  await callAiRoute('POST', '/api/admin/ai-assistant/activate-engine', {
    provider: 'gemini',
    model: 'gemini-4-helium',
  });
  const convsRes = await callAiRoute('GET', '/api/admin/chatbot/conversations');
  const gemConv = convsRes.data.items.find((c: any) => c.id === gemChatTurn.data.conversationId);
  const xdkConv = convsRes.data.items.find((c: any) => c.id === xadikChatTurn.data.conversationId);
  const inboundConv = convsRes.data.items.find((c: any) => c.id === 'conv-xdk-inbound-1');
  assert.equal(gemConv.sourceBot, 'gemini');
  assert.equal(xdkConv.sourceBot, 'xadik_ai');
  assert.equal(xdkConv.sourceBotLabel, 'XADIK');
  assert.equal(inboundConv.messages.filter((m: any) => m.externalMessageId === 'ext-msg-1').length, 1);

  console.log('6. Checking ruleStats, customer memory, bot orders, overview & production isolation...');
  const overviewRes = await callAiRoute('GET', '/api/admin/chatbot/overview');
  assert.equal(overviewRes.status, 200);
  assert(overviewRes.data.ruleStats['rule-delivery'] >= 1, 'Rule hit counter must be >= 1');
  const memRes = await callAiRoute('GET', '/api/admin/chatbot/memory');
  assert(memRes.data.memories.some((m: any) => m.phone === '01711111111'));
  // Prompt 69 strict engine isolation: XADIK-sourced memory must not mix into Gemini local view
  assert(!memRes.data.memories.some((m: any) => m.phone === '01933333333'));
  await callAiRoute('POST', '/api/admin/ai-assistant/activate-engine', {
    provider: 'xadik_ai',
    model: 'xadik-bot-v2',
  });
  const xdkMemRes = await callAiRoute('GET', '/api/admin/chatbot/memory');
  assert(xdkMemRes.data.memories.some((m: any) => m.phone === '01933333333'));
  const ordersRes = await callAiRoute('GET', '/api/admin/chatbot/orders');
  assert.equal(ordersRes.data.orders.length, 3);
  const prodGuard = await callIntegrationRoute('POST', '/xadik/sync-message', { text: 'test' }, 'production');
  assert.equal(prodGuard.status, 503);

  console.log('✅ All 7-engine, strict routing, historical source preservation & XADIK two-way sync tests PASSED!');
}

run().catch((err) => {
  console.error('❌ Test failed:', err);
  process.exit(1);
});
