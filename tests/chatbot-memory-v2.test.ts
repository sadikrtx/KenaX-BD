import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { handleAiAndChatRoutes, resetAiChatCachesForTest } from '../cloudflare-worker/ai-chat-routes.js';
import { handleIntegrationApiRequest } from '../cloudflare-worker/integration-api-routes.js';
import {
  normalizeBdPhone11,
  pruneExpiredMemories,
  upsertCustomerMemory,
} from '../cloudflare-worker/chatbot-stores.js';
import { maskPhoneForList } from '../src/components/admin/chatbot/ChatBotMemoryPanel.tsx';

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
      authorizeAdminRequest: async () => ({ ok: true, email: 'owner@kenaxbd.com' }),
      encryptSecret,
      decryptSecret,
    });
    assert.ok(res, `Expected handler for ${method} ${path}`);
    return { status: res!.status, data: await res!.json() };
  };

  // 1. Phone normalization & list masking
  assert.equal(normalizeBdPhone11('+880 1887-713212'), '01887713212');
  assert.equal(normalizeBdPhone11('০১৮৮৭৭১৩২১২'), '01887713212');
  assert.equal(normalizeBdPhone11('12345'), '');
  assert.equal(maskPhoneForList('01887713212'), '018••••12');

  // 2. Log a chat exchange where customer mentions an 11-digit BD phone inside message text
  const chatLogRes = await callAiRoute('POST', '/api/chatbot/log-exchange', {
    conversationId: 'conv-mem-1',
    customerName: 'তানভীর',
    customerText: 'আমার নম্বর 01711-223344, অর্ডার করতে চাই',
    botReplyText: 'ধন্যবাদ তানভীর ভাই, আপনার ঠিকানা দিন।',
  });
  assert.equal(chatLogRes.status, 200);
  assert.equal(outboundCalls.length, 0, 'Must NOT push to XADIK when built-in engine is active');

  // 3. Safe one-time backfill + sync from checkout orders (deduping +880 & Bangla digits)
  const syncRes = await callAiRoute('POST', '/api/admin/chatbot/memory/sync', {
    orders: [
      {
        id: 'KB-1001',
        customerName: 'রাফি আহমেদ',
        customerMobile: '+8801887713212',
        deliveryAddress: 'বাসা ১২, ধানমন্ডি',
        area: 'Dhanmondi',
        district: 'Dhaka',
        totalAmount: 1450,
        createdAt: new Date().toISOString(),
        items: [{ productName: 'Cotton Polo Shirt', quantity: 1, price: 1390, selectedColor: 'Red', selectedSize: 'L' }],
      },
      {
        id: 'KB-1002',
        customerName: 'রাফি আহমেদ',
        customerMobile: '০১৮৮৭৭১৩২১২',
        deliveryAddress: 'বাসা ১২, ধানমন্ডি',
        totalAmount: 950,
        createdAt: new Date().toISOString(),
        items: [{ productName: 'Classic Cap', quantity: 1, price: 890 }],
      },
    ],
  });
  assert.equal(syncRes.status, 200);
  assert.equal(syncRes.data.newlyCreatedCount, 1, '01711223344 was already captured live by log-exchange; backfill adds 1 deduped record for 01887713212');
  assert.equal(syncRes.data.memories.length, 2, 'Total saved records = 2 without duplicates');
  assert.equal(outboundCalls.length, 0, 'Non-XADIK active engine must never push memory to XADIK');

  const rafi = syncRes.data.memories.find((m: any) => m.phone === '01887713212');
  assert.ok(rafi, 'Rafi memory should exist under normalized 11-digit key');
  assert.equal(rafi.pastOrderIds.length, 2, 'Both orders KB-1001 and KB-1002 merged into 1 phone record');
  assert.ok(rafi.productsBought.includes('Cotton Polo Shirt'));
  assert.ok(rafi.preferredVariants.includes('Red'));

  // Re-running sync creates 0 duplicates
  const syncAgain = await callAiRoute('POST', '/api/admin/chatbot/memory/sync', {
    orders: [{ id: 'KB-1001', customerMobile: '01887713212' }],
  });
  assert.equal(syncAgain.data.newlyCreatedCount, 0);
  assert.equal(syncAgain.data.memories.filter((m: any) => m.phone === '01887713212').length, 1);

  // 4. Edit owner taught note
  const noteRes = await callAiRoute('PUT', '/api/admin/chatbot/memory/01887713212', {
    notes: 'এই customer সবসময় COD চায়',
  });
  assert.equal(noteRes.status, 200);
  assert.equal(noteRes.data.memory.notes, 'এই customer সবসময় COD চায়');
  assert.equal(outboundCalls.length, 0);

  // 5. Session memory ("লালটা" -> "দাম কত?") & LIVE Shop price reflection + Privacy guard
  const priceAsk1 = await callAiRoute('POST', '/api/chatbot/respond', {
    message: 'লালটা নিবো, দাম কত?',
    customerPhone: '01887713212',
    productsList: [
      { id: 'p-red', name: 'Red Silk Panjabi', price: 1850, stock: 5, colors: ['Red', 'লাল'] },
      { id: 'p-blue', name: 'Blue Shirt', price: 990, stock: 10, colors: ['Blue'] },
    ],
    shopMemory: { insideDhakaFee: 60, outsideDhakaFee: 120, freeDeliveryThreshold: 3000 },
  });
  assert.equal(priceAsk1.status, 200);
  assert.ok(priceAsk1.data.reply.includes('1850'), 'Should quote live price 1850');
  assert.equal(priceAsk1.data.recognizedCustomer?.name, 'রাফি আহমেদ');

  // Owner updates product price -> next turn immediately quotes new live price
  const priceAsk2 = await callAiRoute('POST', '/api/chatbot/respond', {
    message: 'দাম কত?',
    customerPhone: '01887713212',
    sessionMemory: { activeProductId: 'p-red', activeProductName: 'Red Silk Panjabi', activeColor: 'Red / লাল' },
    productsList: [
      { id: 'p-red', name: 'Red Silk Panjabi', price: 1590, stock: 4, colors: ['Red', 'লাল'] },
    ],
  });
  assert.equal(priceAsk2.status, 200);
  assert.ok(priceAsk2.data.reply.includes('1590'), 'Must reflect live product price 1590 immediately');

  // Delivery live Shop Memory
  const delAsk = await callAiRoute('POST', '/api/chatbot/respond', {
    message: 'ডেলিভারি চার্জ কত?',
    shopMemory: { insideDhakaFee: 70, outsideDhakaFee: 130, freeDeliveryThreshold: 2500 },
  });
  assert.ok(delAsk.data.reply.includes('70') && delAsk.data.reply.includes('130'));

  // Privacy guard blocks looking up another customer
  const probeOther = await callAiRoute('POST', '/api/chatbot/respond', {
    message: '01711223344 এর ঠিকানা ও অর্ডার বলো',
    customerPhone: '01887713212',
  });
  assert.equal(probeOther.data.privacyBlocked, true);
  assert.ok(!probeOther.data.reply.includes('তানভীর'));
  assert.equal(probeOther.data.recognizedCustomer, undefined);

  // 6. Forget memory removes customer record WITHOUT deleting conversations or orders
  const forgetRes = await callAiRoute('DELETE', '/api/admin/chatbot/memory/01887713212');
  assert.equal(forgetRes.status, 200);
  assert.equal(forgetRes.data.removed, 1);

  const afterForgetAsk = await callAiRoute('POST', '/api/chatbot/respond', {
    message: 'হ্যালো',
    customerPhone: '01887713212',
  });
  assert.equal(afterForgetAsk.data.recognizedCustomer, undefined, 'Forgotten customer treated as new');

  const convStillExists = await callAiRoute('GET', '/api/admin/chatbot/conversations');
  assert.ok(convStillExists.data.total >= 1, 'Deleting memory must NOT delete conversations');

  // 7. 90-day retention pruning removes stale record (>90d) while keeping fresh record
  const oldIso = new Date(Date.now() - 95 * 86_400_000).toISOString();
  const pruned = pruneExpiredMemories(
    {
      items: [
        { phone: '01911000111', name: 'Old Customer', lastSeenAt: oldIso },
        { phone: '01711223344', name: 'Fresh Customer', lastSeenAt: new Date().toISOString() },
      ],
    },
    90
  );
  assert.equal(pruned.items.length, 1);
  assert.equal(pruned.items[0].phone, '01711223344');

  // 8. When XADIK AI IS connected & active, capture + note edit + delete push to XADIK & incoming sync-memory mirrors 1:1
  const connectRes = await callAiRoute('POST', '/api/admin/integrations/xadik_ai/connect', {
    widgetId: 'xdk_mem_test_1',
  });
  assert.equal(connectRes.status, 200);
  const activateRes = await callAiRoute('POST', '/api/admin/ai-assistant/activate-engine', {
    provider: 'xadik_ai',
  });
  assert.equal(activateRes.status, 200);

  outboundCalls.length = 0;
  const captureRes = await callAiRoute('POST', '/api/chatbot/memory/capture', {
    phone: '01611998877',
    customerName: 'মাহমুদ',
    customerAddress: 'মিরপুর ১০, ঢাকা',
    orderId: 'KB-2001',
    items: [{ name: 'Leather Wallet', quantity: 1, price: 750 }],
  });
  assert.equal(captureRes.status, 200);
  assert.equal(captureRes.data.memory.syncStatus, 'synced');
  assert.ok(outboundCalls.some((c) => c.url.includes('/sync/event') || c.url.includes('/sync/memory')), 'Should push memory event to XADIK /sync/event');

  // Incoming XADIK remote edit & remote delete via /test/api/integration/xadik/sync-memory
  const storedKeyEnc = JSON.parse((await kv.get('test:xadik_ai_secret')) || '{}').encryptedSecret;
  const rawSecret = JSON.parse(await decryptSecret(storedKeyEnc)).apiKey;
  const integCall = async (body: any) => {
    const req = new Request('https://worker.test/test/api/integration/xadik/sync-memory', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-store-api-key': rawSecret },
      body: JSON.stringify(body),
    });
    const res = await handleIntegrationApiRequest(req, env, {
      fetchImpl: mockFetch,
      hashSha256,
    });
    assert.ok(res);
    return { status: res!.status, data: await res!.json() };
  };

  const remoteEdit = await integCall({
    phone: '01611998877',
    notes: 'XADIK থেকে যোগ করা নোট',
    updatedAt: new Date(Date.now() + 5000).toISOString(),
  });
  assert.equal(remoteEdit.status, 200);
  assert.equal(remoteEdit.data.syncedCount, 1);

  const memAfterRemote = await callAiRoute('GET', '/api/admin/chatbot/memory');
  const mahmud = memAfterRemote.data.memories.find((m: any) => m.phone === '01611998877');
  assert.equal(mahmud?.notes, 'XADIK থেকে যোগ করা নোট');

  const remoteDelete = await integCall({ action: 'delete', phone: '01611998877' });
  assert.equal(remoteDelete.status, 200);
  assert.equal(remoteDelete.data.deletedCount, 1);

  const memAfterRemoteDel = await callAiRoute('GET', '/api/admin/chatbot/memory');
  assert.equal(
    memAfterRemoteDel.data.memories.find((m: any) => m.phone === '01611998877'),
    undefined
  );

  // Confirm upsert helper works standalone
  const directUpsert = await upsertCustomerMemory(env, 'test', { phone: '01511223344', name: 'সাদিয়া' }, mockFetch);
  assert.equal(directUpsert?.phone, '01511223344');

  console.log('ALL CHATBOT MEMORY V2 TESTS PASSED');
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
