import assert from 'node:assert/strict';
import {
  handleAiAndChatRoutes,
  resetAiChatCachesForTest,
} from '../cloudflare-worker/ai-chat-routes.js';
import {
  enqueueWorkerXadikOutboxEvent,
  getWorkerXadikOutboxStatus,
  pushXadikSyncEvent,
  recordWorkerXadikOutboxDirectResult,
  replayWorkerXadikOutbox,
  resetXadikHandshakeCacheForTest,
  storeEncryptedXadikSecret,
  writeXadikHandshakeState,
} from '../cloudflare-worker/xadik-handshake.js';
import {
  appendChatExchange,
  resetChatbotStoresForTest,
  upsertCustomerMemory,
  writeActiveEngine,
} from '../cloudflare-worker/chatbot-stores.js';
import {
  cacheInboxSnapshot,
  mergeConversationsWithUnified,
  readCachedInboxSnapshot,
} from '../src/lib/chatBotUnifiedSync.ts';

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

function makeLocalStorageMock() {
  const store = new Map<string, string>();
  return {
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
  };
}

async function run() {
  resetAiChatCachesForTest();
  resetXadikHandshakeCacheForTest();
  resetChatbotStoresForTest();

  const kv = createKvStore();
  const env = {
    INTEGRATIONS_KV: kv,
    INTEGRATIONS_ENCRYPTION_KEY: 'test-only-placeholder-key-32bytes',
    XADIK_API_BASE_URL_TEST: 'https://xadik-ai.mbnobab52.workers.dev',
  };

  // Seed a confirmed XADIK TEST handshake state + encrypted secret envelope
  await storeEncryptedXadikSecret(
    env,
    'test',
    { apiKey: 'kx_test_placeholder_token_6800', widgetId: 'w_kenax_test_68' },
    encryptSecret,
    async () => makeJsonResponse({ ok: true })
  );
  await writeXadikHandshakeState(
    env,
    'test',
    {
      widgetId: 'w_kenax_test_68',
      storeId: 'kenax-test',
      widgetEnabled: true,
      xadikConfirmed: true,
      connected: true,
      botOnline: true,
      remoteStatus: 'connected',
      botName: 'KenaX Smart Bot',
      apiKeyLast4: '6800',
    },
    async () => makeJsonResponse({ ok: true })
  );

  // 1) Exact UTF-8 Bangla + English + emoji + newline round-trip via pushXadikSyncEvent
  const mixedBanglaText =
    'আসসালামু আলাইকুম! পেমেন্ট কিভাবে করবো? (sync test 2)\nCash on Delivery ✅ inside Dhaka ৳60\nধন্যবাদ 🙏';
  let capturedHeaders: Record<string, string> = {};
  let capturedPayload: any = null;

  const okFetch = async (url: string | URL | Request, init?: RequestInit) => {
    const u = String(url);
    if (u.includes('/api/store-connection/sync/unanswered')) {
      capturedHeaders = Object.fromEntries(new Headers(init?.headers || {}).entries());
      capturedPayload = JSON.parse(String(init?.body || '{}'));
      return makeJsonResponse({ ok: true, synced: true, accepted: true, botName: 'XADIK Merchant Bot' });
    }
    if (u.includes('/api/store-connection/sync/')) {
      capturedHeaders = Object.fromEntries(new Headers(init?.headers || {}).entries());
      capturedPayload = JSON.parse(String(init?.body || '{}'));
      return makeJsonResponse({ ok: true, synced: true, botName: 'XADIK Merchant Bot' });
    }
    return makeJsonResponse({ ok: true });
  };

  const pushRes = await pushXadikSyncEvent({
    env,
    targetEnv: 'test',
    kind: 'unanswered',
    eventId: 'ev_unans_68',
    threadId: 'conv_68_utf8',
    payload: { question: mixedBanglaText, source: 'kenax' },
    decryptSecret,
    fetchImpl: okFetch,
  });

  assert.equal(pushRes.synced, true, 'confirmed unanswered sync must report synced=true');
  assert.match(
    capturedHeaders['content-type'] || '',
    /application\/json;\s*charset=utf-8/i,
    'outbound XADIK header must declare UTF-8 charset'
  );
  assert.equal(
    capturedPayload.question,
    mixedBanglaText,
    'Bangla + English + emoji + newline must survive outbound sync identically'
  );
  assert.equal(capturedPayload.sourceBot, 'xadik_ai');
  assert.equal(capturedPayload.environment, 'test');

  // 2) Reject optimistic success on HTML/500/synced:false responses
  const htmlRes = await pushXadikSyncEvent({
    env,
    targetEnv: 'test',
    kind: 'memory',
    eventId: 'ev_mem_html_68',
    payload: { items: [{ phone: '01711112222', notes: mixedBanglaText }] },
    decryptSecret,
    fetchImpl: async () =>
      new Response('<!doctype html><html>SPA</html>', {
        status: 200,
        headers: { 'content-type': 'text/html' },
      }),
  });
  assert.equal(htmlRes.synced, false, 'HTML response must never count as synced');

  const falseSyncedRes = await pushXadikSyncEvent({
    env,
    targetEnv: 'test',
    kind: 'memory',
    eventId: 'ev_mem_false_68',
    payload: { items: [{ phone: '01711112222', notes: 'test' }] },
    decryptSecret,
    fetchImpl: async () => makeJsonResponse({ ok: true, synced: false, error: 'merchant_rejected' }),
  });
  assert.equal(falseSyncedRes.synced, false, 'synced:false JSON must never count as synced');

  // 3) Server outbox tracks failed memory push, syncedCount increments cleanly, and replay succeeds
  await recordWorkerXadikOutboxDirectResult(
    env,
    'test',
    {
      eventId: 'ev_mem_direct_ok_68',
      kind: 'memory',
      payload: { items: [{ phone: '01812345678' }] },
      result: { ok: true, synced: true },
    },
    okFetch
  );
  await enqueueWorkerXadikOutboxEvent(
    env,
    'test',
    {
      eventId: 'ev_mem_retry_68',
      kind: 'memory',
      payload: { items: [{ phone: '01711112222', notes: mixedBanglaText }] },
      status: 'failed',
      lastError: falseSyncedRes.error || 'merchant_rejected',
    },
    okFetch
  );

  const beforeReplay = await getWorkerXadikOutboxStatus(env, 'test', okFetch);
  assert.equal(beforeReplay.syncedCount >= 1, true, 'direct synced event must increment syncedCount');
  assert.equal(beforeReplay.failedCount >= 1, true, 'failed memory push must persist in server outbox');

  const replayRes = await replayWorkerXadikOutbox({
    env,
    targetEnv: 'test',
    decryptSecret,
    fetchImpl: okFetch,
    force: true,
  });
  assert.equal(replayRes.synced >= 1, true, 'replay must succeed when merchant endpoint confirms');
  assert.equal(replayRes.status?.failedCount, 0, 'failedCount must clear after confirmed replay');

  // 4) Admin outbox/backfill endpoints enforce auth AND backfill only xadik_ai conversations
  // Seed one xadik_ai conversation and one built-in Gemini conversation
  await appendChatExchange(
    env,
    'test',
    {
      conversationId: 'conv_xadik_only_68',
      customerText: mixedBanglaText,
      botReplyText: 'ক্যাশ অন ডেলিভারি চালু আছে।',
      sourceBot: 'xadik_ai',
      botId: 'xadik_ai',
      botName: 'XADIK AI',
      isTest: true,
    },
    new Request('https://kenax-bd.sadikrtx3060.workers.dev/test/api/chatbot/log-exchange'),
    okFetch
  );
  await appendChatExchange(
    env,
    'test',
    {
      conversationId: 'conv_gemini_private_68',
      customerText: 'Gemini only private chat',
      botReplyText: 'Gemini answer',
      sourceBot: 'gemini',
      botId: 'gemini',
      botName: 'Gemini',
      isTest: true,
    },
    new Request('https://kenax-bd.sadikrtx3060.workers.dev/test/api/chatbot/log-exchange'),
    okFetch
  );
  await upsertCustomerMemory(
    env,
    'test',
    { phone: '01799887766', name: 'রহিম', notes: mixedBanglaText, sourceBot: 'xadik_ai', syncStatus: 'pending' },
    okFetch
  );

  // Set active engine to xadik_ai via real store helper
  await writeActiveEngine(
    env,
    'test',
    { provider: 'xadik_ai', model: 'xadik-bot-v2' },
    okFetch
  );

  const unauthReq = new Request(
    'https://kenax-bd.sadikrtx3060.workers.dev/test/api/admin/chatbot/xadik/outbox/status',
    { method: 'GET' }
  );
  const unauthRes = await handleAiAndChatRoutes({
    request: unauthReq,
    url: new URL(unauthReq.url),
    pathname: '/api/admin/chatbot/xadik/outbox/status',
    env,
    authorizeAdminRequest: async () => ({ ok: false, status: 401, error: 'unauthorized' }),
    jsonResponse: (data: any, status = 200) => makeJsonResponse(data, status),
    safeReadJson: safeReadJsonUtf8,
    encryptSecret,
    decryptSecret,
    fetchImpl: okFetch,
  });
  assert.equal(unauthRes?.status, 401, 'outbox status endpoint must reject unauthenticated callers');

  const pushedThreadIds: string[] = [];
  const backfillFetch = async (url: string | URL | Request, init?: RequestInit) => {
    const u = String(url);
    if (u.includes('/api/store-connection/sync/')) {
      const body = JSON.parse(String(init?.body || '{}'));
      if (body.threadId) pushedThreadIds.push(body.threadId);
      return makeJsonResponse({ ok: true, synced: true });
    }
    return makeJsonResponse({ ok: true });
  };

  const backfillReq = new Request(
    'https://kenax-bd.sadikrtx3060.workers.dev/test/api/admin/chatbot/xadik/backfill',
    { method: 'POST', headers: { 'content-type': 'application/json; charset=utf-8' }, body: '{}' }
  );
  const backfillRes = await handleAiAndChatRoutes({
    request: backfillReq,
    url: new URL(backfillReq.url),
    pathname: '/api/admin/chatbot/xadik/backfill',
    env,
    authorizeAdminRequest: async () => ({ ok: true, role: 'owner', name: 'Owner' }),
    jsonResponse: (data: any, status = 200) => makeJsonResponse(data, status),
    safeReadJson: safeReadJsonUtf8,
    encryptSecret,
    decryptSecret,
    fetchImpl: backfillFetch,
  });
  assert.equal(backfillRes?.status, 200, 'authorized TEST backfill must succeed');
  assert.ok(
    pushedThreadIds.includes('conv_xadik_only_68'),
    'backfill must include xadik_ai conversations'
  );
  assert.equal(
    pushedThreadIds.includes('conv_gemini_private_68'),
    false,
    'backfill must NEVER leak non-xadik_ai (Gemini) conversations'
  );

  // 5) Disconnect honesty: HTTP 401/403 or connected:false immediately marks handshake disconnected
  const discRes = await pushXadikSyncEvent({
    env,
    targetEnv: 'test',
    kind: 'conversation',
    eventId: 'ev_disc_68',
    threadId: 'conv_xadik_only_68',
    payload: { message: 'hello' },
    decryptSecret,
    fetchImpl: async () => makeJsonResponse({ ok: false, connected: false, error: 'store_disconnected' }, 401),
  });
  assert.equal(discRes.synced, false);
  assert.equal(discRes.remoteDisconnected, true, '401/connected:false must signal remoteDisconnected');

  const afterDisc = await getWorkerXadikOutboxStatus(env, 'test', okFetch);
  assert.equal(afterDisc.remoteStatus, 'disconnected', 'stored handshake state must flip to disconnected honestly');
  assert.equal(afterDisc.connected, false);

  // 6) Client inbox cache snapshot & UTF-8 Bangla preservation
  const origWindow = (globalThis as any).window;
  const origStorage = (globalThis as any).localStorage;
  const ls = makeLocalStorageMock();
  (globalThis as any).window = { localStorage: ls };
  (globalThis as any).localStorage = ls;
  try {
    cacheInboxSnapshot([
      {
        id: 'conv_cache_68',
        customerName: 'আরিফ',
        sourceBot: 'xadik_ai',
        botId: 'xadik_ai',
        botName: 'XADIK AI',
        unreadCount: 1,
        outcome: 'resolved',
        messages: [
          {
            id: 'm1',
            sender: 'customer',
            text: mixedBanglaText,
            timestamp: new Date().toISOString(),
          },
        ],
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        isTest: true,
      } as any,
    ]);
    const hydrated = readCachedInboxSnapshot();
    assert.equal(hydrated.length, 1);
    assert.equal(hydrated[0].messages[0].text, mixedBanglaText);

    const merged = mergeConversationsWithUnified(hydrated, {
      page: 1,
      limit: 50,
      filter: 'all',
      includeTest: true,
    });
    assert.equal(merged.items.length, 1);
    assert.equal(merged.filterCounts.all, 1);
    assert.equal(merged.items[0].messages[0].text, mixedBanglaText);
  } finally {
    (globalThis as any).window = origWindow;
    (globalThis as any).localStorage = origStorage;
  }

  console.log('PASS: prompt68-worker-sync-utf8-outbox');
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
