/**
 * Acceptance test for Prompt 66:
 * 1. Default XADIK TEST handshake endpoint resolves to https://xadik-ai.mbnobab52.workers.dev
 *    even when env vars are missing/empty, and that host is in DEFAULT_XADIK_ALLOWED_HOSTS.
 * 2. HTML response returns xadik_endpoint_not_json WITH safe calledUrl (origin + pathname, no secrets)
 *    and preserves prior lastSyncedAt / lastConnectedAt.
 * 3. Per-store Knowledge Base (জ্ঞান ভান্ডার) stays local when Built-in/Gemini is active,
 *    and syncs to XADIK /api/store-connection/sync/knowledge ONLY when XADIK is active & connected.
 * 4. Inbound POST /api/integration/xadik/sync-knowledge persists deduped entries in TEST.
 * 5. Storefront POST /api/chatbot/log-exchange with matchedRuleId increments ruleStats.
 */
import assert from 'node:assert/strict';
import {
  DEFAULT_XADIK_ALLOWED_HOSTS,
  DEFAULT_XADIK_API_BASE,
  resolveXadikEndpoints,
  validateXadikRemoteUrl,
} from '../cloudflare-worker/xadik-handshake.js';
import {
  handleAiAndChatRoutes,
  resetAiChatCachesForTest,
} from '../cloudflare-worker/ai-chat-routes.js';
import { handleIntegrationApiRequest } from '../cloudflare-worker/integration-api-routes.js';

function createMemoryKv() {
  const map = new Map<string, string>();
  return {
    async get(key: string) {
      return map.get(key) ?? null;
    },
    async put(key: string, value: string) {
      map.set(key, String(value));
    },
    async delete(key: string) {
      map.delete(key);
    },
  };
}

function makeJsonResponse(payload: any, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });
}

async function safeReadJson(req: Request) {
  try {
    return { ok: true, data: await req.json() };
  } catch {
    return { ok: false, data: null };
  }
}

async function main() {
  resetAiChatCachesForTest();

  // 1. Default endpoint & allowed hosts
  assert.equal(DEFAULT_XADIK_API_BASE, 'https://xadik-ai.mbnobab52.workers.dev');
  assert.equal(DEFAULT_XADIK_ALLOWED_HOSTS.has('xadik-ai.mbnobab52.workers.dev'), true);
  assert.equal(validateXadikRemoteUrl('https://xadik-ai.mbnobab52.workers.dev/api/store-connection/connect', {}).ok, true);

  const emptyEnvEndpoints = resolveXadikEndpoints({ XADIK_API_BASE_URL_TEST: '   ' }, 'test');
  assert.equal(emptyEnvEndpoints.ok, true);
  assert.equal(emptyEnvEndpoints.connectUrl, 'https://xadik-ai.mbnobab52.workers.dev/api/store-connection/connect');
  assert.equal(emptyEnvEndpoints.statusUrl, 'https://xadik-ai.mbnobab52.workers.dev/api/store-connection/status');
  assert.equal(emptyEnvEndpoints.syncKnowledgeUrl, 'https://xadik-ai.mbnobab52.workers.dev/api/store-connection/sync/knowledge');

  const env = {
    INTEGRATIONS_KV: createMemoryKv(),
    INTEGRATIONS_ENCRYPTION_KEY: 'test-encryption-key-material-66',
  };

  let lastGeneratedStoreKey = '';
  let returnHtmlOnConnect = false;
  const xadikSyncCalls: Array<{ url: string; body: any }> = [];

  const mockFetch = async (url: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const u = typeof url === 'string' ? url : url instanceof URL ? url.toString() : url.url;
    let parsedBody: any = null;
    if (init?.body && typeof init.body === 'string') {
      try { parsedBody = JSON.parse(init.body); } catch {}
    }

    if (u === 'https://xadik-ai.mbnobab52.workers.dev/api/store-connection/connect') {
      if (returnHtmlOnConnect) {
        return new Response('<!doctype html><html><body>SPA</body></html>', {
          status: 200,
          headers: { 'content-type': 'text/html; charset=utf-8' },
        });
      }
      if (parsedBody?.storeApiKey) lastGeneratedStoreKey = parsedBody.storeApiKey;
      return makeJsonResponse({
        ok: true,
        connected: true,
        botOnline: true,
        healthChecked: true,
        permissionsChecked: true,
        productsSynced: 12,
        healthScore: '99%',
        error: null,
      });
    }

    if (u.startsWith('https://xadik-ai.mbnobab52.workers.dev/api/store-connection/sync/')) {
      xadikSyncCalls.push({ url: u, body: parsedBody });
      return makeJsonResponse({ ok: true, synced: true });
    }

    return makeJsonResponse({ ok: false }, 404);
  };

  const callAiRoute = async (method: string, path: string, body?: any) => {
    const req = new Request(`https://worker.test${path}`, {
      method,
      headers: { 'content-type': 'application/json', 'x-kenax-env': 'test' },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const res = await handleAiAndChatRoutes({
      request: req,
      env,
      targetEnv: 'test',
      pathname: new URL(req.url).pathname,
      fetchImpl: mockFetch,
      jsonResponse: makeJsonResponse,
      safeReadJson,
      authorizeAdminRequest: async () => ({ ok: true, email: 'owner@kenax.test' }),
      encryptSecret: async (plain: string) => `enc:${Buffer.from(plain).toString('base64')}`,
      decryptSecret: async (enc: string) => Buffer.from(enc.replace(/^enc:/, ''), 'base64').toString('utf8'),
    });
    assert.ok(res, `Expected response for ${method} ${path}`);
    return { status: res.status, data: (await res.json()) as any };
  };

  // 2. Successful connect saves lastSyncedAt, lastAttemptedUrl, productsSynced
  const connectOk = await callAiRoute('POST', '/api/admin/integrations/xadik_ai/connect', {
    widgetId: 'store_p66_test',
  });
  assert.equal(connectOk.status, 200);
  assert.equal(connectOk.data.connected, true);
  assert.equal(connectOk.data.calledUrl, 'https://xadik-ai.mbnobab52.workers.dev/api/store-connection/connect');
  const firstSyncedAt = connectOk.data.lastSyncedAt;
  assert.ok(firstSyncedAt, 'Expected lastSyncedAt after successful connect');

  // 3. Re-connect returning HTML returns xadik_endpoint_not_json + calledUrl AND preserves lastSyncedAt
  returnHtmlOnConnect = true;
  const connectHtml = await callAiRoute('POST', '/api/admin/integrations/xadik_ai/connect', {
    widgetId: 'store_p66_test',
  });
  assert.equal(connectHtml.status, 502);
  assert.equal(connectHtml.data.error, 'xadik_endpoint_not_json');
  assert.equal(connectHtml.data.calledUrl, 'https://xadik-ai.mbnobab52.workers.dev/api/store-connection/connect');
  assert.equal(connectHtml.data.lastSyncedAt, firstSyncedAt, 'lastSyncedAt must NOT be wiped on failed re-handshake');
  assert.equal(connectHtml.data.lastAttemptedUrl, 'https://xadik-ai.mbnobab52.workers.dev/api/store-connection/connect');

  // Re-establish clean connected state
  returnHtmlOnConnect = false;
  const reconnectOk = await callAiRoute('POST', '/api/admin/integrations/xadik_ai/connect', {
    widgetId: 'store_p66_test',
  });
  assert.equal(reconnectOk.data.connected, true);

  // 4. Knowledge stays LOCAL when active engine is KenaX Built-in (not XADIK)
  await callAiRoute('POST', '/api/admin/ai-assistant/activate-engine', { provider: 'kenax' });
  xadikSyncCalls.length = 0;
  const localKn = await callAiRoute('POST', '/api/admin/chatbot/knowledge', {
    title: 'ঢাকার বাইরে ডেলিভারি সময়',
    content: '২-৪ কার্যদিবস লাগে।',
    category: 'delivery',
  });
  assert.equal(localKn.status, 200);
  assert.equal(localKn.data.item.syncStatus, 'local');
  assert.equal(xadikSyncCalls.length, 0, 'Knowledge must NOT sync to XADIK when Built-in engine is active');

  // 5. Switch active engine to XADIK -> Knowledge syncs to XADIK /sync/knowledge
  await callAiRoute('POST', '/api/admin/ai-assistant/activate-engine', { provider: 'xadik_ai' });
  const syncedKn = await callAiRoute('POST', '/api/admin/chatbot/knowledge', {
    title: 'রিটার্ন নীতিমালা',
    content: 'ডেলিভারি ম্যানের সামনে যাচাই করে সহজ রিটার্ন।',
    category: 'return',
  });
  assert.equal(syncedKn.status, 200);
  assert.equal(syncedKn.data.item.syncStatus, 'synced');
  assert.equal(
    xadikSyncCalls.some((c) => c.url === 'https://xadik-ai.mbnobab52.workers.dev/api/store-connection/sync/knowledge'),
    true,
    'Knowledge MUST sync to XADIK when XADIK is active & connected'
  );

  // 6. Inbound XADIK /sync-knowledge persists deduped entries
  const inboundReq = new Request('https://worker.test/test/api/integration/xadik/sync-knowledge', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': lastGeneratedStoreKey,
    },
    body: JSON.stringify({
      items: [
        { id: 'kn-ext-1', title: 'ক্যাশ অন ডেলিভারি', content: 'সারা দেশে COD চালু আছে।', category: 'payment' },
      ],
    }),
  });
  const inboundRes = await handleIntegrationApiRequest(inboundReq, env, new URL(inboundReq.url).pathname, mockFetch);
  assert.ok(inboundRes);
  assert.equal(inboundRes.status, 200);
  const inboundJson = (await inboundRes.json()) as any;
  assert.equal(inboundJson.synced, true);
  assert.equal(inboundJson.syncedCount, 1);

  const listAfter = await callAiRoute('GET', '/api/admin/chatbot/knowledge');
  assert.equal(listAfter.data.items.some((x: any) => x.id === 'kn-ext-1'), true);

  // 7. Storefront log-exchange with matchedRuleId increments ruleStats
  await callAiRoute('POST', '/api/admin/ai-assistant/activate-engine', { provider: 'kenax' });
  const logRes = await callAiRoute('POST', '/api/chatbot/log-exchange', {
    customerText: 'ডেলিভারি চার্জ কত?',
    botReplyText: 'ঢাকার ভিতরে ৬০ টাকা।',
    matchedRuleId: 'rule-delivery-fee',
    matchedRuleName: 'ডেলিভারি চার্জ',
  });
  assert.equal(logRes.status, 200);

  const overview = await callAiRoute('GET', '/api/admin/chatbot/overview');
  assert.equal(overview.data.ruleStats['rule-delivery-fee'], 1, 'matchedRuleId must increment ruleStats');
  assert.equal(typeof overview.data.memoryCount, 'number', 'overview must expose memoryCount');

  // Verify storefront widget exposes diagnostic fields
  const widget = await callAiRoute('GET', '/api/storefront/xadik-widget');
  assert.equal(widget.data.lastAttemptedUrl, 'https://xadik-ai.mbnobab52.workers.dev/api/store-connection/connect');
  assert.ok(widget.data.lastSyncedAt);

  console.log('PASS: xadik-handshake-truth-and-knowledge tests all passed!');
}

main().catch((err) => {
  console.error('FAIL:', err);
  process.exit(1);
});
