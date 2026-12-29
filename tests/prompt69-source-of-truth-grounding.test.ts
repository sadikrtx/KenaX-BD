import assert from 'node:assert/strict';
import {
  handleAiAndChatRoutes,
  resetAiChatCachesForTest,
} from '../cloudflare-worker/ai-chat-routes.js';
import { handleIntegrationApiRequest } from '../cloudflare-worker/integration-api-routes.js';
import {
  getWorkerXadikOutboxStatus,
  resetXadikHandshakeCacheForTest,
  storeEncryptedXadikSecret,
  writeXadikHandshakeState,
} from '../cloudflare-worker/xadik-handshake.js';
import {
  resetChatbotStoresForTest,
  writeActiveEngine,
  loadUnansweredStore,
  saveChatbotRulesStore,
  loadRuleStatsStore,
} from '../cloudflare-worker/chatbot-stores.js';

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
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });
}

async function safeReadJsonUtf8(req: Request) {
  try {
    const buf = await req.arrayBuffer();
    const text = new TextDecoder('utf-8').decode(buf);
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

async function hashKey(raw: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw));
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function makeBaseContext(env: Record<string, any>, fetchImpl: typeof fetch) {
  return {
    targetEnv: 'test',
    env,
    fetchImpl,
    jsonResponse: (data: unknown, status = 200) => makeJsonResponse(data, status),
    safeReadJson: safeReadJsonUtf8,
    authorizeAdminRequest: async () => ({
      authorized: true,
      ok: true,
      user: { uid: 'admin-69', email: 'owner@test.local', role: 'super_admin' },
    }),
    encryptSecret,
    decryptSecret,
  };
}

async function run() {
  resetAiChatCachesForTest();
  resetXadikHandshakeCacheForTest();
  resetChatbotStoresForTest();

  const apiKey = 'kx_test_placeholder_p69_9911';
  const apiKeyHash = await hashKey(apiKey);
  const kv = createKvStore();
  const env = {
    INTEGRATIONS_KV: kv,
    INTEGRATIONS_ENCRYPTION_KEY: 'test-only-placeholder-key-32bytes',
    XADIK_API_BASE_URL_TEST: 'https://xadik-ai.mbnobab52.workers.dev',
  };

  const outboundCalls: Array<{ url: string; method: string; body: any }> = [];
  const mockFetch: typeof fetch = async (input: any, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input.url;
    let body: any = null;
    if (init?.body) {
      try {
        body = JSON.parse(String(init.body));
      } catch {
        body = String(init.body);
      }
    }
    outboundCalls.push({ url, method: init?.method || 'GET', body });
    return makeJsonResponse({ ok: true, synced: true, botOnline: true, connected: true });
  };

  // Seed XADIK TEST connection + active engine = xadik_ai
  await storeEncryptedXadikSecret(
    env,
    'test',
    { apiKey, widgetId: 'w_kenax_test_69', apiKeyHash },
    encryptSecret,
    mockFetch
  );
  await writeXadikHandshakeState(
    env,
    'test',
    {
      widgetId: 'w_kenax_test_69',
      storeId: 'kenax-test',
      widgetEnabled: true,
      xadikConfirmed: true,
      connected: true,
      botOnline: true,
      remoteStatus: 'connected',
      botName: 'XADIK Default Bot',
      botLogoUrl: '',
      apiKeyLast4: '9911',
      apiKeyHash,
    },
    mockFetch
  );
  await writeActiveEngine(
    env,
    'test',
    {
      provider: 'xadik_ai',
      model: 'xadik-bot-v2',
      enabled: true,
      updatedBy: 'test-setup',
    },
    mockFetch
  );

  // 1. /xadik/sync-settings mirrors botName + valid HTTPS botLogoUrl, rejects non-HTTPS logo
  {
    const syncReq = new Request('https://kenax-bd.sadikrtx3060.workers.dev/test/api/integration/xadik/sync-settings', {
      method: 'POST',
      headers: {
        'content-type': 'application/json; charset=utf-8',
        'x-store-api-key': apiKey,
      },
      body: JSON.stringify({
        botName: 'KenaX Merchant Assistant',
        botLogoUrl: 'https://cdn.example.com/bot-avatar.png',
      }),
    });
    const syncRes = await handleIntegrationApiRequest(syncReq, env, mockFetch);
    assert.ok(syncRes && syncRes.status === 200, 'sync-settings POST should succeed');

    const widgetRes = await handleAiAndChatRoutes({
      ...makeBaseContext(env, mockFetch),
      request: new Request('https://kenax-bd.sadikrtx3060.workers.dev/test/api/storefront/xadik-widget'),
      url: new URL('https://kenax-bd.sadikrtx3060.workers.dev/test/api/storefront/xadik-widget'),
      pathname: '/api/storefront/xadik-widget',
      method: 'GET',
    });
    assert.ok(widgetRes && widgetRes.status === 200);
    const widgetJson: any = await widgetRes.json();
    assert.equal(widgetJson.botName, 'KenaX Merchant Assistant', 'storefront widget should mirror merchant botName');
    assert.equal(
      widgetJson.botLogoUrl,
      'https://cdn.example.com/bot-avatar.png',
      'storefront widget should mirror valid HTTPS botLogoUrl'
    );

    // Reject non-HTTPS / javascript: logo URL
    const badLogoReq = new Request('https://kenax-bd.sadikrtx3060.workers.dev/test/api/integration/xadik/sync-settings', {
      method: 'POST',
      headers: {
        'content-type': 'application/json; charset=utf-8',
        'x-store-api-key': apiKey,
      },
      body: JSON.stringify({
        botName: 'KenaX Safe Bot',
        botLogoUrl: 'javascript:alert(1)',
      }),
    });
    const badLogoRes = await handleIntegrationApiRequest(badLogoReq, env, mockFetch);
    assert.ok(badLogoRes && badLogoRes.status === 200);

    const widgetRes2 = await handleAiAndChatRoutes({
      ...makeBaseContext(env, mockFetch),
      request: new Request('https://kenax-bd.sadikrtx3060.workers.dev/test/api/storefront/xadik-widget'),
      url: new URL('https://kenax-bd.sadikrtx3060.workers.dev/test/api/storefront/xadik-widget'),
      pathname: '/api/storefront/xadik-widget',
      method: 'GET',
    });
    const widgetJson2: any = await widgetRes2!.json();
    assert.equal(widgetJson2.botName, 'KenaX Safe Bot');
    assert.ok(!String(widgetJson2.botLogoUrl || '').startsWith('javascript:'), 'non-HTTPS logo URL must be rejected');
  }

  // 2. Knowledge teach when XADIK active -> tagged xadik_ai -> synced -> immediately usable in reply
  {
    outboundCalls.length = 0;
    const teachRes = await handleAiAndChatRoutes({
      ...makeBaseContext(env, mockFetch),
      request: new Request('https://kenax-bd.sadikrtx3060.workers.dev/test/api/admin/chatbot/knowledge', {
        method: 'POST',
        headers: { 'content-type': 'application/json; charset=utf-8' },
        body: JSON.stringify({
          title: 'রিটার্ন ও এক্সচেঞ্জ পলিসি',
          content: 'পণ্য গ্রহণের ৭ দিনের মধ্যে অক্ষত অবস্থায় এক্সচেঞ্জ করা যাবে।',
          category: 'return',
          tags: 'return, exchange, রিটার্ন, এক্সচেঞ্জ, পলিসি',
          enabled: true,
        }),
      }),
      url: new URL('https://kenax-bd.sadikrtx3060.workers.dev/test/api/admin/chatbot/knowledge'),
      pathname: '/api/admin/chatbot/knowledge',
      method: 'POST',
    });
    assert.ok(teachRes && teachRes.status === 200, 'knowledge teach should succeed');
    const teachJson: any = await teachRes.json();
    assert.equal(teachJson.item?.engineKey, 'xadik_ai', 'taught knowledge under XADIK must be tagged xadik_ai');
    assert.ok(
      outboundCalls.some(
        (c) =>
          (c.url.includes('/sync/event') && c.body?.kind === 'knowledge') ||
          c.url.includes('/sync/knowledge')
      ),
      'knowledge teach under XADIK must push to XADIK sync endpoint'
    );

    const listRes = await handleAiAndChatRoutes({
      ...makeBaseContext(env, mockFetch),
      request: new Request('https://kenax-bd.sadikrtx3060.workers.dev/test/api/admin/chatbot/knowledge'),
      url: new URL('https://kenax-bd.sadikrtx3060.workers.dev/test/api/admin/chatbot/knowledge'),
      pathname: '/api/admin/chatbot/knowledge',
      method: 'GET',
    });
    const listJson: any = await listRes!.json();
    assert.equal(listJson.sourceLabel, 'XADIK AI merchant থেকে', 'knowledge tab sourceLabel must reflect XADIK');
    assert.equal(listJson.items.length, 1);

    const replyRes = await handleAiAndChatRoutes({
      ...makeBaseContext(env, mockFetch),
      request: new Request('https://kenax-bd.sadikrtx3060.workers.dev/test/api/chatbot/respond', {
        method: 'POST',
        headers: { 'content-type': 'application/json; charset=utf-8' },
        body: JSON.stringify({
          message: 'রিটার্ন পলিসি কি?',
          provider: 'xadik_ai',
          conversationId: 'conv-p69-know',
        }),
      }),
      url: new URL('https://kenax-bd.sadikrtx3060.workers.dev/test/api/chatbot/respond'),
      pathname: '/api/chatbot/respond',
      method: 'POST',
    });
    assert.ok(replyRes && replyRes.status === 200);
    const replyJson: any = await replyRes.json();
    assert.equal(replyJson.answerSource, 'knowledge', 'reply must be grounded in taught knowledge');
    assert.ok(replyJson.reply.includes('৭ দিনের মধ্যে'), 'reply must use the exact taught knowledge text');
  }

  // 3. Strict grounding: live catalog, changed delivery settings, no invented defaults, honest unknown + unanswered queue, single rule increment
  {
    // 3a. Catalog live price & stock
    const catRes = await handleAiAndChatRoutes({
      ...makeBaseContext(env, mockFetch),
      request: new Request('https://kenax-bd.sadikrtx3060.workers.dev/test/api/chatbot/respond', {
        method: 'POST',
        headers: { 'content-type': 'application/json; charset=utf-8' },
        body: JSON.stringify({
          message: 'Royal Panjabi এর দাম কত?',
          provider: 'xadik_ai',
          conversationId: 'conv-p69-cat',
          productsList: [{ id: 'p1', name: 'Royal Panjabi', price: 2200, discountPrice: 1850, stock: 12 }],
        }),
      }),
      url: new URL('https://kenax-bd.sadikrtx3060.workers.dev/test/api/chatbot/respond'),
      pathname: '/api/chatbot/respond',
      method: 'POST',
    });
    const catJson: any = await catRes!.json();
    assert.equal(catJson.answerSource, 'catalog', 'product price question must cite catalog');
    assert.ok(catJson.reply.includes('1850') || catJson.reply.includes('১,৮৫০'), 'reply must contain live price');

    // 3b. Changed delivery charge in settings updates immediately
    const delRes = await handleAiAndChatRoutes({
      ...makeBaseContext(env, mockFetch),
      request: new Request('https://kenax-bd.sadikrtx3060.workers.dev/test/api/chatbot/respond', {
        method: 'POST',
        headers: { 'content-type': 'application/json; charset=utf-8' },
        body: JSON.stringify({
          message: 'ডেলিভারি চার্জ কত?',
          provider: 'xadik_ai',
          conversationId: 'conv-p69-del',
          shopMemory: { insideDhakaFee: 75, outsideDhakaFee: 135 },
        }),
      }),
      url: new URL('https://kenax-bd.sadikrtx3060.workers.dev/test/api/chatbot/respond'),
      pathname: '/api/chatbot/respond',
      method: 'POST',
    });
    const delJson: any = await delRes!.json();
    assert.equal(delJson.answerSource, 'settings', 'delivery fee question must cite settings');
    assert.ok(delJson.reply.includes('75') && delJson.reply.includes('135'), 'must reflect exact updated delivery charges');

    // 3c. Missing delivery/COD facts MUST NOT invent 60 / 120 / COD
    const noDefRes = await handleAiAndChatRoutes({
      ...makeBaseContext(env, mockFetch),
      request: new Request('https://kenax-bd.sadikrtx3060.workers.dev/test/api/chatbot/respond', {
        method: 'POST',
        headers: { 'content-type': 'application/json; charset=utf-8' },
        body: JSON.stringify({
          message: 'ডেলিভারি চার্জ কত?',
          provider: 'xadik_ai',
          conversationId: 'conv-p69-nodef',
          shopMemory: {},
        }),
      }),
      url: new URL('https://kenax-bd.sadikrtx3060.workers.dev/test/api/chatbot/respond'),
      pathname: '/api/chatbot/respond',
      method: 'POST',
    });
    const noDefJson: any = await noDefRes!.json();
    assert.equal(noDefJson.answerSource, 'unknown', 'unconfigured delivery fee must return honest unknown');
    assert.ok(!noDefJson.reply.includes('60') && !noDefJson.reply.includes('120'), 'must NEVER invent 60/120 defaults');

    // 3d. Completely untaught question -> honest unknown + human offer + unanswered queue + XADIK push
    outboundCalls.length = 0;
    const unkRes = await handleAiAndChatRoutes({
      ...makeBaseContext(env, mockFetch),
      request: new Request('https://kenax-bd.sadikrtx3060.workers.dev/test/api/chatbot/respond', {
        method: 'POST',
        headers: { 'content-type': 'application/json; charset=utf-8' },
        body: JSON.stringify({
          message: 'আপনাদের মঙ্গল গ্রহে ব্রাঞ্চ আছে কি?',
          provider: 'xadik_ai',
          conversationId: 'conv-p69-unk',
        }),
      }),
      url: new URL('https://kenax-bd.sadikrtx3060.workers.dev/test/api/chatbot/respond'),
      pathname: '/api/chatbot/respond',
      method: 'POST',
    });
    const unkJson: any = await unkRes!.json();
    assert.equal(unkJson.answerSource, 'unknown');
    assert.equal(unkJson.needsHuman, true, 'unknown answer must offer human follow-up');
    const unansweredStore = await loadUnansweredStore(env, 'test', mockFetch);
    const unansweredList = Array.isArray(unansweredStore?.items) ? unansweredStore.items : [];
    assert.ok(
      unansweredList.some((q: any) => String(q.question || q.text || q.message || '').includes('মঙ্গল গ্রহে')),
      'untaught question must be logged in chatbot_unanswered'
    );
    assert.ok(
      outboundCalls.some(
        (c) =>
          (c.url.includes('/sync/event') && c.body?.kind === 'unanswered') ||
          c.url.includes('unanswered')
      ),
      'untaught question under XADIK must push to XADIK unanswered endpoint'
    );

    // 3e. Rule hit increments counter EXACTLY ONCE (not twice!)
    await saveChatbotRulesStore(
      env,
      'test',
      {
        guardrails: [],
        rules: [
          {
            id: 'rule-p69-once',
            name: 'Shop hours rule',
            keywords: ['খোলা থাকে', 'অফিস টাইম'],
            reply: 'আমাদের শোরুম সকাল ১০টা থেকে রাত ৯টা পর্যন্ত খোলা থাকে।',
            enabled: true,
            priority: 100,
          },
        ],
      },
      mockFetch
    );
    const ruleRes = await handleAiAndChatRoutes({
      ...makeBaseContext(env, mockFetch),
      request: new Request('https://kenax-bd.sadikrtx3060.workers.dev/test/api/chatbot/respond', {
        method: 'POST',
        headers: { 'content-type': 'application/json; charset=utf-8' },
        body: JSON.stringify({
          message: 'আপনাদের দোকান কখন খোলা থাকে?',
          provider: 'xadik_ai',
          conversationId: 'conv-p69-rule',
        }),
      }),
      url: new URL('https://kenax-bd.sadikrtx3060.workers.dev/test/api/chatbot/respond'),
      pathname: '/api/chatbot/respond',
      method: 'POST',
    });
    const ruleJson: any = await ruleRes!.json();
    assert.equal(ruleJson.answerSource, 'rule');
    const ruleStats = await loadRuleStatsStore(env, 'test', mockFetch);
    const statRow = ruleStats?.stats?.['rule-p69-once'] || null;
    const hitCount = Number(statRow?.hits ?? statRow?.count ?? 0);
    assert.equal(hitCount, 1, 'rule hitCount must increment EXACTLY once');
  }

  // 4. Engine isolation: switching xadik_ai -> gemini isolates knowledge; switching back preserves both
  {
    await writeActiveEngine(
      env,
      'test',
      { provider: 'gemini', model: 'gemini-2.5-flash', enabled: true, updatedBy: 'test-switch' },
      mockFetch
    );

    const gemListRes = await handleAiAndChatRoutes({
      ...makeBaseContext(env, mockFetch),
      request: new Request('https://kenax-bd.sadikrtx3060.workers.dev/test/api/admin/chatbot/knowledge'),
      url: new URL('https://kenax-bd.sadikrtx3060.workers.dev/test/api/admin/chatbot/knowledge'),
      pathname: '/api/admin/chatbot/knowledge',
      method: 'GET',
    });
    const gemList: any = await gemListRes!.json();
    assert.equal(gemList.items.length, 0, 'XADIK knowledge must NOT leak into Gemini engine view');
    assert.ok(String(gemList.sourceLabel || '').toLowerCase().includes('local'), 'non-XADIK sourceLabel must say KenaX local');

    // Asking about XADIK-taught return policy while on Gemini must NOT use XADIK's taught answer
    const gemAskRes = await handleAiAndChatRoutes({
      ...makeBaseContext(env, mockFetch),
      request: new Request('https://kenax-bd.sadikrtx3060.workers.dev/test/api/chatbot/respond', {
        method: 'POST',
        headers: { 'content-type': 'application/json; charset=utf-8' },
        body: JSON.stringify({
          message: 'রিটার্ন পলিসি কি?',
          provider: 'gemini',
          conversationId: 'conv-p69-gem-iso',
        }),
      }),
      url: new URL('https://kenax-bd.sadikrtx3060.workers.dev/test/api/chatbot/respond'),
      pathname: '/api/chatbot/respond',
      method: 'POST',
    });
    const gemAsk: any = await gemAskRes!.json();
    assert.ok(!String(gemAsk.reply || '').includes('৭ দিনের মধ্যে'), 'Gemini must NOT answer from XADIK knowledge');

    // Teach local Gemini item
    const gemTeachRes = await handleAiAndChatRoutes({
      ...makeBaseContext(env, mockFetch),
      request: new Request('https://kenax-bd.sadikrtx3060.workers.dev/test/api/admin/chatbot/knowledge', {
        method: 'POST',
        headers: { 'content-type': 'application/json; charset=utf-8' },
        body: JSON.stringify({
          title: 'রিটার্ন ও এক্সচেঞ্জ',
          content: 'Gemini local policy: ৩ দিনের মধ্যে এক্সচেঞ্জ।',
          category: 'return',
          tags: 'return, রিটার্ন',
          enabled: true,
        }),
      }),
      url: new URL('https://kenax-bd.sadikrtx3060.workers.dev/test/api/admin/chatbot/knowledge'),
      pathname: '/api/admin/chatbot/knowledge',
      method: 'POST',
    });
    const gemTeach: any = await gemTeachRes!.json();
    assert.equal(gemTeach.item?.engineKey, 'gemini');

    // Switch back to XADIK — XADIK item still intact, Gemini item NOT mixed in!
    await writeActiveEngine(
      env,
      'test',
      { provider: 'xadik_ai', model: 'xadik-bot-v2', enabled: true, updatedBy: 'test-switch-back' },
      mockFetch
    );
    const backListRes = await handleAiAndChatRoutes({
      ...makeBaseContext(env, mockFetch),
      request: new Request('https://kenax-bd.sadikrtx3060.workers.dev/test/api/admin/chatbot/knowledge'),
      url: new URL('https://kenax-bd.sadikrtx3060.workers.dev/test/api/admin/chatbot/knowledge'),
      pathname: '/api/admin/chatbot/knowledge',
      method: 'GET',
    });
    const backList: any = await backListRes!.json();
    assert.equal(backList.items.length, 1, 'only XADIK item should show when switching back to XADIK');
    assert.ok(String(backList.items[0].content || '').includes('৭ দিনের মধ্যে'));
  }

  // 5. Returning-customer memory recall + both-sides forget (even if local cache empty)
  {
    const syncMemReq = new Request('https://kenax-bd.sadikrtx3060.workers.dev/test/api/integration/xadik/sync-memory', {
      method: 'POST',
      headers: {
        'content-type': 'application/json; charset=utf-8',
        'x-store-api-key': apiKey,
      },
      body: JSON.stringify({
        phone: '01799001122',
        name: 'তানভীর আহমেদ',
        address: 'মিরপুর ১০, ঢাকা',
        notes: 'বিকালের ডেলিভারি পছন্দ করেন',
      }),
    });
    const syncMemRes = await handleIntegrationApiRequest(syncMemReq, env, mockFetch);
    assert.ok(syncMemRes && syncMemRes.status === 200);

    const memListRes = await handleAiAndChatRoutes({
      ...makeBaseContext(env, mockFetch),
      request: new Request('https://kenax-bd.sadikrtx3060.workers.dev/test/api/admin/chatbot/memory'),
      url: new URL('https://kenax-bd.sadikrtx3060.workers.dev/test/api/admin/chatbot/memory'),
      pathname: '/api/admin/chatbot/memory',
      method: 'GET',
    });
    const memList: any = await memListRes!.json();
    assert.equal(memList.sourceLabel, 'XADIK AI merchant থেকে');
    assert.ok(memList.memories.some((m: any) => m.phone === '01799001122' && m.name === 'তানভীর আহমেদ'));

    // Both-sides forget for a phone that isn't even in local cache -> must still push delete & record outbox
    outboundCalls.length = 0;
    const forgetRes = await handleAiAndChatRoutes({
      ...makeBaseContext(env, mockFetch),
      request: new Request('https://kenax-bd.sadikrtx3060.workers.dev/test/api/admin/chatbot/memory/01855667788', {
        method: 'DELETE',
      }),
      url: new URL('https://kenax-bd.sadikrtx3060.workers.dev/test/api/admin/chatbot/memory/01855667788'),
      pathname: '/api/admin/chatbot/memory/01855667788',
      method: 'DELETE',
    });
    assert.ok(forgetRes && forgetRes.status === 200);
    assert.ok(
      outboundCalls.some(
        (c) =>
          ((c.url.includes('/sync/event') && c.body?.kind === 'memory') || c.url.includes('memory')) &&
          c.body?.action === 'delete'
      ),
      'DELETE memory must push delete event to XADIK even when local cache has 0 rows'
    );
    const outbox = await getWorkerXadikOutboxStatus(env, 'test', mockFetch);
    assert.ok(outbox, 'Worker outbox status must remain readable after forget');
  }

  console.log('ALL PROMPT 69 SOURCE-OF-TRUTH & GROUNDING TESTS PASSED');
}

run().catch((err) => {
  console.error('PROMPT 69 TEST FAILED:', err);
  process.exit(1);
});
