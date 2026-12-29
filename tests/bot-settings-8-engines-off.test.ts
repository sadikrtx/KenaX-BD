import assert from 'node:assert/strict';
import { handleAiAndChatRoutes, resetAiChatCachesForTest } from '../cloudflare-worker/ai-chat-routes.js';
import { AI_ENGINE_LIST, normalizeEngineKey } from '../src/lib/aiEngineRegistry.ts';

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

async function run() {
  resetAiChatCachesForTest();
  const kv = createKvStore();
  const externalAiCalls: string[] = [];
  const xadikCalls: Array<{ url: string; body: any }> = [];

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
      externalAiCalls.push(u);
      return makeJsonResponse({
        candidates: [{ content: { parts: [{ text: 'Google Gemini connection OK' }] } }],
      });
    }
    if (u.startsWith('https://api.openai.com/')) {
      externalAiCalls.push(u);
      return makeJsonResponse({
        choices: [{ message: { content: 'OpenAI OK' } }],
      });
    }
    if (u.startsWith('https://xadik-ai.mbnobab52.workers.dev/')) {
      xadikCalls.push({ url: u, body: parsedBody });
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
      authorizeAdminRequest: async () => ({ ok: true, email: 'owner@kenax.test' }),
      encryptSecret,
      decryptSecret,
    });
    assert.ok(res, `Expected route response for ${method} ${path}`);
    return { status: res!.status, data: await res!.json() };
  };

  console.log('1. Verifying UI + Worker unified 8-engine order & latest 2 models...');
  const expectedOrder = ['kenax', 'gemini', 'openai', 'grok', 'claude', 'custom', 'xadik_ai', 'off'];
  assert.deepEqual(
    AI_ENGINE_LIST.map((e) => e.key),
    expectedOrder,
    'UI AI_ENGINE_LIST must have all 8 engines in exact order'
  );
  assert.equal(normalizeEngineKey('brain-off'), 'off');
  assert.equal(normalizeEngineKey('none'), 'off');
  assert.equal(normalizeEngineKey('disabled'), 'off');

  const brainsRes = await callAiRoute('GET', '/api/ai-brains/status');
  assert.equal(brainsRes.status, 200);
  assert.deepEqual(
    brainsRes.data.brains.map((b: any) => b.provider),
    expectedOrder,
    'Worker /api/ai-brains/status must return all 8 engines in exact order'
  );
  assert.equal(brainsRes.data.brains.filter((b: any) => b.isActive).length, 1);
  assert.deepEqual(
    brainsRes.data.brains.find((b: any) => b.provider === 'gemini').models,
    ['gemini-4-hydrogen', 'gemini-4-helium']
  );
  assert.deepEqual(
    brainsRes.data.brains.find((b: any) => b.provider === 'openai').models,
    ['gpt-5-mini', 'gpt-5']
  );
  assert.deepEqual(
    brainsRes.data.brains.find((b: any) => b.provider === 'grok').models,
    ['grok-4.7', 'grok-420-reasoning']
  );
  assert.deepEqual(
    brainsRes.data.brains.find((b: any) => b.provider === 'claude').models,
    ['claude-sonnet-5-6', 'claude-opus-5-6']
  );
  assert.deepEqual(
    brainsRes.data.brains.find((b: any) => b.provider === 'custom').models,
    ['muse-pro', 'muse-mini']
  );

  const keyStatusRes = await callAiRoute('GET', '/api/admin/ai-assistant/key-status');
  assert.equal(keyStatusRes.status, 200);
  assert.ok(keyStatusRes.data.providers.off, 'key-status must include off provider entry');

  console.log('2. Verifying strict activation gate refuses unconfigured engines & disconnected XADIK...');
  for (const unconfigured of ['gemini', 'openai', 'grok', 'claude', 'custom']) {
    const blocked = await callAiRoute('POST', '/api/admin/ai-assistant/activate-engine', {
      provider: unconfigured,
      allowUnconfigured: true, // Even if legacy flag passed, Worker must strictly refuse
    });
    assert.equal(blocked.status, 400, `Activating ${unconfigured} without key must return 400`);
    assert.equal(blocked.data.error, 'api_key_missing');
    assert.ok(blocked.data.message.includes('আগে API Key দিন'));
  }

  const xadikBlocked = await callAiRoute('POST', '/api/admin/ai-assistant/activate-engine', {
    provider: 'xadik_ai',
  });
  assert.equal(xadikBlocked.status, 400);
  assert.equal(xadikBlocked.data.error, 'xadik_not_connected');
  assert.ok(xadikBlocked.data.message.includes('আগে XADIK connect করুন'));

  const stillKenax = await callAiRoute('GET', '/api/ai-brains/status');
  assert.equal(stillKenax.data.activeEngine.activeProvider, 'kenax', 'Prior active engine must stay unchanged');

  console.log('3. Saving + testing Gemini key persists masked key & test timestamp, routes locally...');
  const fakeKey = 'AIzaSyFakeTestTokenForUnitCheck777777';
  const saveGem = await callAiRoute('POST', '/api/admin/ai-assistant/save-key', {
    provider: 'gemini',
    model: 'gemini-4-hydrogen',
    apiKey: fakeKey,
  });
  assert.equal(saveGem.status, 200);
  assert.equal(saveGem.data.configured, true);
  assert.ok(!JSON.stringify(saveGem.data).includes(fakeKey), 'Raw key must never leak in API response');

  const testGem = await callAiRoute('POST', '/api/admin/ai-assistant/test-connection', {
    provider: 'gemini',
    model: 'gemini-4-hydrogen',
  });
  assert.equal(testGem.status, 200);
  assert.equal(testGem.data.ok, true);
  assert.equal(testGem.data.lastTestOk, true);
  assert.ok(testGem.data.lastTestedAt);

  const keyStatusAfterTest = await callAiRoute('GET', '/api/admin/ai-assistant/key-status');
  assert.equal(keyStatusAfterTest.data.providers.gemini.lastTestOk, true);
  assert.ok(keyStatusAfterTest.data.providers.gemini.lastTestedAt);
  assert.equal(keyStatusAfterTest.data.providers.gemini.configured, true);

  const actGem = await callAiRoute('POST', '/api/admin/ai-assistant/activate-engine', {
    provider: 'gemini',
    model: 'gemini-4-helium',
  });
  assert.equal(actGem.status, 200);
  assert.equal(actGem.data.activeEngine.activeProvider, 'gemini');
  assert.equal(actGem.data.brains.filter((b: any) => b.isActive).length, 1);

  console.log('4. Creating chat conversation + order under Gemini before OFF toggle...');
  const convRes = await callAiRoute('POST', '/api/chatbot/respond', {
    message: 'পণ্য আছে?',
    customerName: 'Karim',
    customerPhone: '01755555555',
  });
  assert.equal(convRes.status, 200);
  assert.equal(convRes.data.sourceBot, 'gemini');
  assert.equal(xadikCalls.length, 0, 'Gemini mode must never sync to XADIK');

  const orderRes = await callAiRoute('POST', '/api/chatbot/record-order', {
    orderId: 'ORD-BEFORE-OFF-1',
    conversationId: convRes.data.conversationId,
    customerName: 'Karim',
    customerPhone: '01755555555',
    totalAmount: 850,
  });
  assert.equal(orderRes.status, 200);

  console.log('5. Switching to OFF stops storefront chat/widget, blocks respond/log-exchange (403), preserves data...');
  externalAiCalls.length = 0;
  xadikCalls.length = 0;

  const offRes = await callAiRoute('POST', '/api/admin/ai-assistant/activate-engine', {
    provider: 'off',
  });
  assert.equal(offRes.status, 200);
  assert.equal(offRes.data.activeEngine.activeProvider, 'off');
  assert.equal(offRes.data.activeEngine.isOff, true);
  assert.equal(offRes.data.brains.filter((b: any) => b.isActive).length, 1);
  assert.equal(offRes.data.brains.find((b: any) => b.provider === 'off').isActive, true);

  const widgetWhileOff = await callAiRoute('GET', '/api/storefront/xadik-widget');
  assert.equal(widgetWhileOff.status, 200);
  assert.equal(widgetWhileOff.data.botOff, true);
  assert.equal(widgetWhileOff.data.enabled, false);
  assert.equal(widgetWhileOff.data.activeProvider, 'off');

  const storefrontChatOff = await callAiRoute('POST', '/api/chatbot/respond', {
    message: 'হ্যালো, কেউ আছেন?',
    customerName: 'Visitor',
  });
  assert.equal(storefrontChatOff.status, 403);
  assert.equal(storefrontChatOff.data.error, 'chatbot_disabled');
  assert.equal(storefrontChatOff.data.botOff, true);

  const logWhileOff = await callAiRoute('POST', '/api/chatbot/log-exchange', {
    customerText: 'হ্যালো',
    botReplyText: 'নাই',
  });
  assert.equal(logWhileOff.status, 403);
  assert.equal(logWhileOff.data.error, 'chatbot_disabled');
  assert.equal(externalAiCalls.length, 0, 'OFF mode must make zero external AI calls');
  assert.equal(xadikCalls.length, 0, 'OFF mode must push zero messages to XADIK');

  console.log('6. Turning back ON to KenaX Built-in preserves conversations, memory & orders cleanly...');
  const backKenax = await callAiRoute('POST', '/api/admin/ai-assistant/activate-engine', {
    provider: 'kenax',
  });
  assert.equal(backKenax.status, 200);
  assert.equal(backKenax.data.activeEngine.activeProvider, 'kenax');
  assert.equal(backKenax.data.activeEngine.isOff, false);

  const convsAfterOff = await callAiRoute('GET', '/api/admin/chatbot/conversations');
  assert.ok(convsAfterOff.data.items.some((c: any) => c.id === convRes.data.conversationId));
  const ordersAfterOff = await callAiRoute('GET', '/api/admin/chatbot/orders');
  assert.ok(ordersAfterOff.data.orders.some((o: any) => o.orderId === 'ORD-BEFORE-OFF-1'));

  console.log('7. Connecting XADIK and activating XADIK pushes template/settings cleanly...');
  const connXdk = await callAiRoute('POST', '/api/admin/integrations/xadik_ai/connect', {
    widgetId: 'xdk_settings_8_test',
  });
  assert.equal(connXdk.status, 200);
  const actXdk = await callAiRoute('POST', '/api/admin/ai-assistant/activate-engine', {
    provider: 'xadik_ai',
  });
  assert.equal(actXdk.status, 200);

  const widgetWhileXdk = await callAiRoute('GET', '/api/storefront/xadik-widget');
  assert.equal(widgetWhileXdk.data.enabled, true);
  assert.equal(widgetWhileXdk.data.botOff, false);
  assert.equal(widgetWhileXdk.data.isActiveBrain, true);

  xadikCalls.length = 0;
  const saveSettingsRes = await callAiRoute('PUT', '/api/admin/chatbot/settings', {
    botEnabled: true,
    activeBrainId: 'brain-xadik-default',
    aiBotProfiles: {
      'brain-xadik-default': {
        greeting: 'স্বাগতম XADIK!',
        templateTabs: {
          greeting: 'স্বাগতম XADIK!',
          delivery: 'ডেলিভারি ৬০ টাকা।',
          payment: 'COD আছে।',
          orderFlow: 'নাম ঠিকানা দিন।',
        },
        customised: true,
      },
    },
  });
  assert.equal(saveSettingsRes.status, 200);
  assert.ok(
    xadikCalls.some((c) => c.url.includes('/sync/event') || c.url.includes('/sync/settings')),
    'Settings save while XADIK is active must push settings to XADIK'
  );

  console.log('✅ ALL 8-ENGINE + STRICT ACTIVATION + OFF MODE + CONSISTENCY TESTS PASSED!');
}

run().catch((err) => {
  console.error('❌ Test failed:', err);
  process.exit(1);
});
