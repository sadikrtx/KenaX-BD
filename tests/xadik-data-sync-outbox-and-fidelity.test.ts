import assert from 'node:assert/strict';

// Minimal in-memory localStorage & window shim for Node test execution
const memoryStorage = new Map<string, string>();
const dispatchedEvents: string[] = [];

(globalThis as any).window = {
  localStorage: {
    getItem: (k: string) => memoryStorage.get(k) ?? null,
    setItem: (k: string, v: string) => {
      memoryStorage.set(k, String(v));
    },
    removeItem: (k: string) => {
      memoryStorage.delete(k);
    },
    clear: () => memoryStorage.clear(),
  },
  dispatchEvent: (ev: any) => {
    dispatchedEvents.push(String(ev?.type || ''));
    return true;
  },
};
(globalThis as any).localStorage = (globalThis as any).window.localStorage;
if (typeof (globalThis as any).CustomEvent === 'undefined') {
  (globalThis as any).CustomEvent = class {
    type: string;
    detail: any;
    constructor(type: string, init?: any) {
      this.type = type;
      this.detail = init?.detail;
    }
  };
}

import {
  clearUnifiedBotConversations,
  mergeConversationsWithUnified,
  normalizeSearchText,
  recordStorefrontChatExchange,
} from '../src/lib/chatBotUnifiedSync.ts';
import {
  backfillXadikHistoryOnce,
  canRouteOutboxToXadik,
  enqueueXadikSyncEvent,
  extractConfirmedXadikSync,
  flushXadikSyncOutbox,
  getXadikSyncStatusSnapshot,
  makeStableEventId,
  reconcileXadikSyncEventResult,
} from '../src/lib/xadikSyncOutbox.ts';
import { countReadyEngines } from '../src/lib/aiEngineRegistry.ts';
import {
  resolveXadikDisplayBotName,
  sanitizeProviderKeyStatus,
} from '../src/lib/aiStatusSnapshot.ts';

async function run() {
  memoryStorage.clear();
  dispatchedEvents.length = 0;

  // 1. Full Bangla + English + emoji + newline text fidelity (FAIL 1 regression guard)
  clearUnifiedBotConversations();
  const fullCustomerMsg = 'আসসালামু আলাইকুম, ডেলিভারি চার্জ কত? 😊\n(sync test) — ঢাকার বাইরে!';
  const fullBotReply = 'ওয়ালাইকুম আসসালাম!\nঢাকার ভিতরে ৳60, বাইরে ৳120। ✅';
  const convId = recordStorefrontChatExchange({
    customerText: fullCustomerMsg,
    botReplyText: fullBotReply,
    sourceBot: 'xadik_ai',
    sourceBotLabel: 'XADIK',
    botId: 'brain-xadik-ai',
    botName: 'Xona Test',
    customerName: 'রাহিম',
    isTest: true,
  });

  // Simulate server returning a TRUNCATED copy ("sync test") for the same thread
  const mergedTruncated = mergeConversationsWithUnified(
    [
      {
        id: convId,
        customerPhone: 'ভিজিটর',
        customerName: 'রাহিম',
        visitorIp: '1.2.3.4',
        botId: 'brain-xadik-ai',
        botName: 'Xona Test',
        sourceBot: 'xadik_ai',
        sourceBotLabel: 'XADIK',
        outcome: 'inquiry',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        messages: [
          {
            id: 'srv-u-1',
            sender: 'customer',
            text: 'sync test',
            timestamp: new Date().toISOString(),
          },
          {
            id: 'srv-b-1',
            sender: 'bot',
            text: fullBotReply,
            timestamp: new Date().toISOString(),
          },
        ],
      } as any,
    ],
    { includeTest: true }
  );

  assert.equal(mergedTruncated.items.length, 1);
  assert.equal(
    mergedTruncated.items[0].messages[0].text,
    fullCustomerMsg,
    'Truncated server copy must NOT overwrite fuller Bangla local message'
  );
  assert.equal(mergedTruncated.items[0].messages[1].text, fullBotReply);

  // Bangla NFC search works reliably
  const banglaSearch = mergeConversationsWithUnified([], {
    includeTest: true,
    search: 'ডেলিভারি চার্জ',
  });
  assert.equal(banglaSearch.items.length, 1, 'Bangla search must match full message body');
  assert.equal(normalizeSearchText('আসসালামু'), 'আসসালামু'.normalize('NFC'));

  // 2. Consistent filter counts math (ai_active + human_takeover === all)
  const humanConvId = recordStorefrontChatExchange({
    customerText: 'মানুষের সাথে কথা বলতে চাই',
    botReplyText: '',
    sourceBot: 'gemini',
    sourceBotLabel: 'Gemini',
    isTest: true,
  });
  const countCheck = mergeConversationsWithUnified(
    [
      {
        id: humanConvId,
        customerPhone: '01700000001',
        customerName: 'করিম',
        botId: 'brain-gemini',
        botName: 'Gemini',
        sourceBot: 'gemini',
        sourceBotLabel: 'Gemini',
        outcome: 'agent_handoff',
        humanTakeover: true,
        unreadCount: 1,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        messages: [{ id: 'h-1', sender: 'customer', text: 'মানুষের সাথে কথা বলতে চাই', timestamp: new Date().toISOString() }],
      } as any,
    ],
    { includeTest: true }
  );
  assert.equal(countCheck.filterCounts.all, 2);
  assert.equal(
    countCheck.filterCounts.ai_active + countCheck.filterCounts.human_takeover,
    countCheck.filterCounts.all,
    'ai_active + human_takeover must equal all'
  );
  assert.equal(countCheck.filterCounts.human_takeover, 1);

  // 3. Strict XADIK routing boundary
  assert.equal(canRouteOutboxToXadik({ env: 'production', activeProvider: 'xadik_ai', xadikConfirmed: true, widgetId: 'w1' }), false);
  assert.equal(canRouteOutboxToXadik({ env: 'test', activeProvider: 'gemini', xadikConfirmed: true, widgetId: 'w1' }), false);
  assert.equal(canRouteOutboxToXadik({ env: 'test', activeProvider: 'kenax', xadikConfirmed: true, widgetId: 'w1' }), false);
  assert.equal(canRouteOutboxToXadik({ env: 'test', activeProvider: 'off', xadikConfirmed: true, widgetId: 'w1' }), false);
  assert.equal(canRouteOutboxToXadik({ env: 'test', activeProvider: 'xadik_ai', xadikConfirmed: false, widgetId: 'w1' }), false);
  assert.equal(canRouteOutboxToXadik({ env: 'test', activeProvider: 'xadik_ai', xadikConfirmed: true, widgetId: 'w-test-67' }), true);

  // 4. Outbox idempotency + honest status (never fake synced) + backoff retry
  const ctx = { env: 'test', activeProvider: 'xadik_ai', xadikConfirmed: true, widgetId: 'w-test-67' };
  const evId = makeStableEventId('message', `${convId}-u1`);
  const q1 = enqueueXadikSyncEvent(ctx, {
    eventId: evId,
    threadId: convId,
    kind: 'message',
    payload: { conversationId: convId, customerText: fullCustomerMsg, botReplyText: fullBotReply },
  });
  const q2 = enqueueXadikSyncEvent(ctx, {
    eventId: evId,
    threadId: convId,
    kind: 'message',
    payload: { conversationId: convId, customerText: fullCustomerMsg, botReplyText: fullBotReply },
  });
  assert.equal(q1.queued, true);
  assert.equal(q2.duplicate, true, 'Duplicate eventId must be ignored');

  // Server returning skipped:true must NOT mark event synced
  assert.equal(extractConfirmedXadikSync({ xadikSync: { skipped: true, reason: 'xadik_not_connected' } }).confirmed, false);
  assert.equal(extractConfirmedXadikSync({ xadikSync: { ok: false, error: 'http_502' } }).confirmed, false);
  assert.equal(extractConfirmedXadikSync({ xadikSync: { ok: true, synced: true } }).confirmed, true);

  const afterSkip = reconcileXadikSyncEventResult(ctx, evId, { ok: true, skipped: true, reason: 'xadik_unreachable' });
  assert.equal(afterSkip?.status, 'retrying');
  assert.equal(getXadikSyncStatusSnapshot('w-test-67', 'test').lastSuccessPushAt, null);

  // Mock flush returning HTML (must stay retrying/failed, never synced)
  const htmlFlush = await flushXadikSyncOutbox(ctx, {
    force: true,
    fetchImpl: (async () =>
      new Response('<html>oops</html>', { status: 200, headers: { 'content-type': 'text/html' } })) as any,
  });
  assert.equal(htmlFlush.synced, 0);
  assert.equal(htmlFlush.failed, 1);
  assert.equal(htmlFlush.snapshot.lastError, 'non_json_response');

  // Mock flush returning confirmed JSON synced:true
  const okFlush = await flushXadikSyncOutbox(ctx, {
    force: true,
    fetchImpl: (async () =>
      new Response(JSON.stringify({ ok: true, xadikSync: { ok: true, synced: true } }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })) as any,
  });
  assert.equal(okFlush.synced, 1);
  assert.equal(okFlush.snapshot.pendingCount + okFlush.snapshot.retryingCount, 0);
  assert.ok(okFlush.snapshot.lastSuccessPushAt, 'Confirmed push must record lastSuccessPushAt');

  // 5. One-time backfill queues ONLY XADIK-sourced conversations (never Gemini/Built-in)
  const bf1 = backfillXadikHistoryOnce(ctx, {
    conversations: [
      {
        id: 'conv-xadik-old',
        sourceBot: 'xadik_ai',
        botId: 'brain-xadik-ai',
        botName: 'Xona Test',
        messages: [{ id: 'm1', sender: 'customer', text: 'পুরোনো XADIK প্রশ্ন', timestamp: new Date().toISOString() }],
      } as any,
      {
        id: 'conv-gemini-old',
        sourceBot: 'gemini',
        botId: 'brain-gemini',
        botName: 'Gemini',
        messages: [{ id: 'm2', sender: 'customer', text: 'Gemini only question', timestamp: new Date().toISOString() }],
      } as any,
    ],
  });
  assert.equal(bf1.queuedMessages, 1, 'Backfill must queue only XADIK-sourced threads');
  const bf2 = backfillXadikHistoryOnce(ctx, {
    conversations: [
      {
        id: 'conv-xadik-old',
        sourceBot: 'xadik_ai',
        botId: 'brain-xadik-ai',
        messages: [{ id: 'm1', sender: 'customer', text: 'পুরোনো XADIK প্রশ্ন', timestamp: new Date().toISOString() }],
      } as any,
    ],
  });
  assert.equal(bf2.queuedMessages, 0, 'Repeated backfill must NOT duplicate already queued threads');

  // 6. Shared ready count, botName resolver, and secret-free snapshot sanitization
  const readyCount = countReadyEngines(
    [
      { id: 'brain-kenax-default', provider: 'kenax', isBuiltIn: true, isConnected: true },
      { id: 'brain-gemini', provider: 'gemini', hasKey: true, isConnected: true },
      { id: 'brain-xadik-ai', provider: 'xadik_ai', isConnected: true },
      { id: 'brain-openai', provider: 'openai', hasKey: false, isConnected: false },
      { id: 'brain-off', provider: 'off', isOff: true, isConnected: true },
    ],
    { gemini: { configured: true } }
  );
  assert.equal(readyCount, 3, 'Ready count must consistently count built-in + saved keys + confirmed XADIK (excluding OFF)');
  assert.equal(resolveXadikDisplayBotName('Xona Test'), 'Xona Test');
  assert.equal(resolveXadikDisplayBotName('   '), 'XADIK AI');
  const sanitized = sanitizeProviderKeyStatus({
    provider: 'gemini',
    configured: true,
    maskedKey: 'AIzaSyFakeLongSecretShouldMask1234',
    model: 'gemini-4-hydrogen',
  });
  assert.equal(sanitized.maskedKey, '••••1234');

  console.log('PASS: Prompt 67 XADIK sync outbox, full Bangla text fidelity, filter math & status truth');
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
