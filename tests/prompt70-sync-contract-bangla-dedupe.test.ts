import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  handleAiAndChatRoutes,
  resetAiChatCachesForTest,
} from '../cloudflare-worker/ai-chat-routes.js';
import {
  enqueueWorkerXadikOutboxEvent,
  getWorkerXadikOutboxStatus,
  pushXadikSyncEvent,
  replayWorkerXadikOutbox,
  resetXadikHandshakeCacheForTest,
  resolveXadikEndpoints,
  storeEncryptedXadikSecret,
  writeXadikHandshakeState,
} from '../cloudflare-worker/xadik-handshake.js';
import {
  appendChatExchange,
  loadConversationsStore,
  resetChatbotStoresForTest,
  writeActiveEngine,
} from '../cloudflare-worker/chatbot-stores.js';
import {
  CHATBOT_CONVS_STORAGE_KEY,
  mergeConversationsWithUnified,
} from '../src/lib/chatBotUnifiedSync';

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
      user: { uid: 'admin-70', email: 'owner@test.local', role: 'super_admin' },
    }),
    encryptSecret,
    decryptSecret,
  };
}

async function run() {
  resetAiChatCachesForTest();
  resetXadikHandshakeCacheForTest();
  resetChatbotStoresForTest();

  const apiKey = 'kx_test_placeholder_p70_4422';
  const apiKeyHash = await hashKey(apiKey);
  const kv = createKvStore();
  const env = {
    INTEGRATIONS_KV: kv,
    INTEGRATIONS_ENCRYPTION_KEY: 'test-only-placeholder-key-32bytes',
    XADIK_API_BASE_URL_TEST: 'https://xadik-ai.mbnobab52.workers.dev',
  };

  const outboundCalls: Array<{
    url: string;
    method: string;
    headers: Record<string, string>;
    body: any;
  }> = [];

  const mockFetchOk: typeof fetch = async (input: any, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input.url;
    const hdrs: Record<string, string> = {};
    if (init?.headers) {
      const h = new Headers(init.headers as HeadersInit);
      h.forEach((v, k) => {
        hdrs[k.toLowerCase()] = v;
      });
    }
    let body: any = null;
    if (init?.body) {
      body = JSON.parse(String(init.body));
    }
    outboundCalls.push({ url, method: init?.method || 'GET', headers: hdrs, body });
    return makeJsonResponse({ ok: true, synced: true, eventId: body?.eventId || 'evt-ok' });
  };

  await storeEncryptedXadikSecret(
    env,
    'test',
    { apiKey, widgetId: 'w_kenax_test_70', apiKeyHash },
    encryptSecret,
    mockFetchOk
  );
  await writeXadikHandshakeState(
    env,
    'test',
    {
      widgetId: 'w_kenax_test_70',
      storeId: 'kenax-test',
      widgetEnabled: true,
      xadikConfirmed: true,
      connected: true,
      botOnline: true,
      remoteStatus: 'connected',
      botName: 'KenaX Smart Bot',
      botLogoUrl: '',
      apiKeyLast4: '4422',
      apiKeyHash,
    },
    mockFetchOk
  );
  await writeActiveEngine(
    env,
    'test',
    { provider: 'xadik_ai', model: 'xadik-bot-v2', enabled: true, updatedBy: 'test-setup' },
    mockFetchOk
  );

  // 1. Unified sync contract: ALL event kinds POST to /api/store-connection/sync/event
  {
    const endpoints = resolveXadikEndpoints(env, 'test');
    assert.equal(endpoints.ok, true);
    const expectedUrl = 'https://xadik-ai.mbnobab52.workers.dev/api/store-connection/sync/event';
    assert.equal(endpoints.syncEventUrl, expectedUrl);
    assert.equal(endpoints.syncMessageUrl, expectedUrl);
    assert.equal(endpoints.syncUnansweredUrl, expectedUrl);
    assert.equal(endpoints.syncSettingsUrl, expectedUrl);
    assert.equal(endpoints.syncTemplatesUrl, expectedUrl);
    assert.equal(endpoints.syncMemoryUrl, expectedUrl);
    assert.equal(endpoints.syncKnowledgeUrl, expectedUrl);
    assert.equal(endpoints.syncOrderUrl, expectedUrl);

    const kinds = ['message', 'conversation', 'unanswered', 'settings', 'templates', 'memory', 'knowledge', 'order'];
    outboundCalls.length = 0;

    for (const kind of kinds) {
      const res = await pushXadikSyncEvent({
        env,
        targetEnv: 'test',
        kind,
        threadId: `conv-p70-${kind}`,
        eventId: `evt-p70-${kind}`,
        payload: {
          customerName: 'রাফি',
          customerPhone: '01711223344',
          customerText: 'অর্ডার করতে কি অগ্রিম টাকা লাগবে? (sync test 3)',
          botReplyText: 'ঢাকার ভেতরে ক্যাশ অন ডেলিভারি সুবিধা আছে।',
        },
        decryptSecret,
        fetchImpl: mockFetchOk,
      });
      assert.equal(res.ok, true, `pushXadikSyncEvent(${kind}) must succeed`);
      assert.equal(res.synced, true, `pushXadikSyncEvent(${kind}) must confirm synced`);
    }

    assert.equal(outboundCalls.length, kinds.length);
    for (let i = 0; i < kinds.length; i++) {
      const call = outboundCalls[i];
      const kind = kinds[i];
      assert.equal(call.method, 'POST');
      assert.equal(call.url, expectedUrl, `${kind} must hit unified /sync/event route`);
      assert.equal(call.headers['content-type'], 'application/json; charset=utf-8');
      assert.equal(call.headers['accept'], 'application/json');
      assert.equal(call.headers['x-api-key'], apiKey);
      assert.equal(call.headers['x-store-api-key'], apiKey);
      assert.equal(call.headers['authorization'], `Bearer ${apiKey}`);
      assert.equal(call.headers['x-kenax-env'], 'test');
      assert.equal(call.body.environment, 'test');
      assert.equal(call.body.kind, kind);
      assert.equal(call.body.eventId, `evt-p70-${kind}`);
      assert.equal(call.body.threadId, `conv-p70-${kind}`);
      assert.equal(call.body.conversationId, `conv-p70-${kind}`);
      assert.equal(call.body.storeId, 'w_kenax_test_70');
      assert.equal(call.body.widgetId, 'w_kenax_test_70');
      assert.equal(call.body.source, 'kenax');
      assert.equal(call.body.sourceBot, 'xadik_ai');
      assert.equal(call.body.botName, 'KenaX Smart Bot');
      assert.equal(call.body.humanTakeover, false);
      assert.ok(call.body.eventType);
      assert.ok(call.body.timestamp);
    }
  }

  // 2. Circuit-breaker on 404 "not found" + already-synced guard
  {
    const syncedEv = await enqueueWorkerXadikOutboxEvent(
      env,
      'test',
      { eventId: 'evt-already-synced', kind: 'message', threadId: 'conv-sync-1', payload: { text: 'ok' }, status: 'synced' },
      mockFetchOk
    );
    assert.equal(syncedEv?.status, 'synced');

    // Attempt to downgrade an already-synced event back to pending -> must remain synced
    const downgraded = await enqueueWorkerXadikOutboxEvent(
      env,
      'test',
      { eventId: 'evt-already-synced', kind: 'message', threadId: 'conv-sync-1', payload: { text: 'ok' }, status: 'pending' },
      mockFetchOk
    );
    assert.equal(downgraded?.status, 'synced', 'synced event must never revert to pending');

    // Queue 4 failing events
    for (let i = 1; i <= 4; i++) {
      await enqueueWorkerXadikOutboxEvent(
        env,
        'test',
        { eventId: `evt-404-${i}`, kind: 'message', threadId: `conv-404-${i}`, payload: { customerText: `msg ${i}` }, status: 'pending' },
        mockFetchOk
      );
    }

    let remoteCalls = 0;
    const mockFetch404: typeof fetch = async () => {
      remoteCalls += 1;
      return makeJsonResponse({ ok: false, error: 'not found' }, 404);
    };

    const replayRes = await replayWorkerXadikOutbox({
      env,
      targetEnv: 'test',
      decryptSecret,
      fetchImpl: mockFetch404,
      force: true,
    });
    assert.equal(replayRes.ok, false);
    assert.equal(replayRes.attempted, 1, 'circuit-breaker must stop after 1 attempt on 404 not found');
    assert.equal(remoteCalls, 1, 'must not hammer remaining queued events on 404');
    assert.ok(String(replayRes.status?.lastError || '').toLowerCase().includes('not found') || String(replayRes.status?.lastError || '').includes('404'));

    const status = await getWorkerXadikOutboxStatus(env, 'test', mockFetch404);
    assert.ok(status && Number(status.pendingCount) >= 3);
  }

  // 3. Full UTF-8 NFC Bangla preservation across respond -> log-exchange -> appendChatExchange -> outbound sync
  {
    const banglaAdvanceQuestion = 'অর্ডার করতে কি অগ্রিম টাকা লাগবে? (sync test 3)';
    const multiLineBangla = 'হ্যালো ভাইয়া ✅🙏\nদাম কত? Size XL, inside Dhaka ডেলিভারি।';

    // 3a. Payment/advance question MUST NOT hijack into orderFlow
    const payRes = await handleAiAndChatRoutes({
      ...makeBaseContext(env, mockFetchOk),
      request: new Request('https://kenax-bd.sadikrtx3060.workers.dev/test/api/chatbot/respond', {
        method: 'POST',
        headers: { 'content-type': 'application/json; charset=utf-8' },
        body: JSON.stringify({
          message: banglaAdvanceQuestion,
          provider: 'xadik_ai',
          conversationId: 'conv-p70-cod',
          shopMemory: { codAvailable: true },
        }),
      }),
      url: new URL('https://kenax-bd.sadikrtx3060.workers.dev/test/api/chatbot/respond'),
      pathname: '/api/chatbot/respond',
      method: 'POST',
    });
    const payJson: any = await payRes!.json();
    assert.equal(payJson.answerSource, 'settings', 'COD/advance question must answer from settings');
    assert.ok(
      !String(payJson.reply || '').includes('পুরো নাম বলুন'),
      'COD/advance question must NEVER hijack into order confirmation name prompt'
    );
    assert.ok(
      String(payJson.reply || '').includes('ক্যাশ অন ডেলিভারি') || String(payJson.reply || '').includes('অগ্রিম'),
      'reply must directly address COD / advance payment'
    );

    // 3b. Unconfigured COD returns honest unknown (no order-flow hijack either)
    const payUnkRes = await handleAiAndChatRoutes({
      ...makeBaseContext(env, mockFetchOk),
      request: new Request('https://kenax-bd.sadikrtx3060.workers.dev/test/api/chatbot/respond', {
        method: 'POST',
        headers: { 'content-type': 'application/json; charset=utf-8' },
        body: JSON.stringify({
          message: banglaAdvanceQuestion,
          provider: 'xadik_ai',
          conversationId: 'conv-p70-cod-unk',
          shopMemory: {},
        }),
      }),
      url: new URL('https://kenax-bd.sadikrtx3060.workers.dev/test/api/chatbot/respond'),
      pathname: '/api/chatbot/respond',
      method: 'POST',
    });
    const payUnkJson: any = await payUnkRes!.json();
    assert.equal(payUnkJson.answerSource, 'unknown');
    assert.ok(!String(payUnkJson.reply || '').includes('পুরো নাম বলুন'));

    // 3c. Explicit order intent STILL triggers order flow cleanly
    const orderIntentRes = await handleAiAndChatRoutes({
      ...makeBaseContext(env, mockFetchOk),
      request: new Request('https://kenax-bd.sadikrtx3060.workers.dev/test/api/chatbot/respond', {
        method: 'POST',
        headers: { 'content-type': 'application/json; charset=utf-8' },
        body: JSON.stringify({
          message: 'আমি অর্ডার করতে চাই',
          provider: 'xadik_ai',
          conversationId: 'conv-p70-order-flow',
        }),
      }),
      url: new URL('https://kenax-bd.sadikrtx3060.workers.dev/test/api/chatbot/respond'),
      pathname: '/api/chatbot/respond',
      method: 'POST',
    });
    const orderIntentJson: any = await orderIntentRes!.json();
    assert.ok(orderIntentJson.reply && orderIntentJson.reply.length > 0, 'explicit order intent should reply normally');

    // 3d. Log-exchange preserves exact NFC Bangla + emoji + multiline + sync payload
    outboundCalls.length = 0;
    const logBody = {
      conversationId: 'conv-p70-bangla',
      eventId: 'evt-p70-bangla-1',
      customerText: banglaAdvanceQuestion.normalize('NFD'),
      botReplyText: multiLineBangla,
      provider: 'xadik_ai',
    };
    const logRes = await handleAiAndChatRoutes({
      ...makeBaseContext(env, mockFetchOk),
      request: new Request('https://kenax-bd.sadikrtx3060.workers.dev/test/api/chatbot/log-exchange', {
        method: 'POST',
        headers: { 'content-type': 'application/json; charset=utf-8' },
        body: JSON.stringify(logBody),
      }),
      url: new URL('https://kenax-bd.sadikrtx3060.workers.dev/test/api/chatbot/log-exchange'),
      pathname: '/api/chatbot/log-exchange',
      method: 'POST',
    });
    assert.equal(logRes?.status, 200);

    const store = await loadConversationsStore(env, 'test', mockFetchOk);
    const conv = store.items.find((c: any) => c.id === 'conv-p70-bangla');
    assert.ok(conv, 'conversation should be stored');
    assert.equal(conv.messages[0].text, banglaAdvanceQuestion.normalize('NFC'), 'Bangla must be stored intact in NFC');
    assert.equal(conv.messages[1].text, multiLineBangla.normalize('NFC'), 'emoji & multiline Bangla must be preserved');

    const syncMsgCall = outboundCalls.find((c) => c.url.includes('/sync/event') && c.body?.kind === 'message');
    assert.ok(syncMsgCall, 'log-exchange under XADIK must push to unified /sync/event');
    assert.equal(syncMsgCall.body.customerText, banglaAdvanceQuestion.normalize('NFC'));
    assert.equal(syncMsgCall.body.botReplyText, multiLineBangla.normalize('NFC'));
  }

  // 4. Idempotency: replaying same exchange (with & without eventId) creates ZERO duplicates
  {
    const convId = 'conv-p70-dedupe';
    const text = 'অর্ডার করতে কি অগ্রিম টাকা লাগবে? (sync test 3)';
    const reply = 'না, অগ্রিম টাকা লাগবে না।';

    // With same eventId
    for (let i = 0; i < 3; i++) {
      const r = await handleAiAndChatRoutes({
        ...makeBaseContext(env, mockFetchOk),
        request: new Request('https://kenax-bd.sadikrtx3060.workers.dev/test/api/chatbot/log-exchange', {
          method: 'POST',
          headers: { 'content-type': 'application/json; charset=utf-8' },
          body: JSON.stringify({ conversationId: convId, eventId: 'evt-dup-1', customerText: text, botReplyText: reply }),
        }),
        url: new URL('https://kenax-bd.sadikrtx3060.workers.dev/test/api/chatbot/log-exchange'),
        pathname: '/api/chatbot/log-exchange',
        method: 'POST',
      });
      assert.equal(r?.status, 200);
    }

    // Without eventId (tests appendChatExchange 120s NFC text window dedupe)
    await appendChatExchange(env, 'test', { conversationId: convId, customerText: text, botReplyText: reply }, undefined, mockFetchOk);
    await appendChatExchange(env, 'test', { conversationId: convId, customerText: text, botReplyText: reply }, undefined, mockFetchOk);

    const store = await loadConversationsStore(env, 'test', mockFetchOk);
    const conv = store.items.find((c: any) => c.id === convId);
    assert.ok(conv);
    assert.equal(conv.messages.length, 2, 'must keep exactly 1 customer + 1 bot message with zero duplicates');
  }

  // 5. Client mergeConversationsWithUnified collapses duplicate messages & sf-conv-* threads
  {
    const memStorage = new Map<string, string>();
    (globalThis as any).localStorage = {
      getItem: (k: string) => (memStorage.has(k) ? memStorage.get(k)! : null),
      setItem: (k: string, v: string) => { memStorage.set(k, String(v)); },
      removeItem: (k: string) => { memStorage.delete(k); },
      clear: () => { memStorage.clear(); },
    };

    const nowIso = new Date().toISOString();
    const localShadowConv = {
      id: 'sf-conv-shadow-1',
      customerName: 'Guest',
      customerPhone: '',
      status: 'open',
      sourceBot: 'xadik_ai',
      botName: 'KenaX Smart Bot',
      lastMessageText: 'sync test 3',
      lastMessageAt: nowIso,
      createdAt: nowIso,
      updatedAt: nowIso,
      messages: [
        { id: 'l1', sender: 'customer', text: 'sync test 3', timestamp: nowIso },
        { id: 'l2', sender: 'bot', text: 'ক্যাশ অন ডেলিভারি আছে।', timestamp: nowIso },
      ],
    };
    memStorage.set(CHATBOT_CONVS_STORAGE_KEY, JSON.stringify([localShadowConv]));

    const serverConv: any = {
      id: 'conv-server-1',
      customerName: 'Guest',
      customerPhone: '',
      status: 'open',
      sourceBot: 'xadik_ai',
      botName: 'KenaX Smart Bot',
      lastMessageText: 'অর্ডার করতে কি অগ্রিম টাকা লাগবে? (sync test 3)',
      lastMessageAt: nowIso,
      createdAt: nowIso,
      updatedAt: nowIso,
      messages: [
        { id: 's1', sender: 'customer', text: 'অর্ডার করতে কি অগ্রিম টাকা লাগবে? (sync test 3)', timestamp: nowIso },
        { id: 's1b', sender: 'customer', text: 'অর্ডার করতে কি অগ্রিম টাকা লাগবে? (sync test 3)', timestamp: nowIso },
        { id: 's2', sender: 'bot', text: 'ক্যাশ অন ডেলিভারি আছে।', timestamp: nowIso },
      ],
    };

    const merged = mergeConversationsWithUnified([serverConv], { filter: 'all', includeTest: true });
    assert.equal(merged.items.length, 1, 'duplicate local sf-conv-* thread must collapse into server conv-* thread');
    assert.equal(merged.items[0].id, 'conv-server-1');
    assert.equal(merged.items[0].messages.length, 2, 'duplicate messages must be collapsed');
    assert.equal(
      merged.items[0].messages[0].text,
      'অর্ডার করতে কি অগ্রিম টাকা লাগবে? (sync test 3)',
      'full Bangla text must win over truncated shadow text'
    );
  }

  // 6. Integration /products breakdown fields exist in Worker route
  {
    const src = fs.readFileSync('cloudflare-worker/integration-api-routes.js', 'utf8');
    for (const field of [
      'count: products.length',
      'totalCount: products.length',
      'activeCount',
      'sellableCount: activeCount',
      'draftCount',
      'archivedCount',
      'inactiveCount',
      'excludedCount',
      'exclusionSummary',
    ]) {
      assert.ok(src.includes(field), `integration-api-routes.js must return ${field}`);
    }
  }

  console.log('ALL PROMPT 70 SYNC CONTRACT, BANGLA UTF-8, DEDUPE & COD TESTS PASSED');
}

run().catch((err) => {
  console.error('PROMPT 70 TEST FAILED:', err);
  process.exit(1);
});
