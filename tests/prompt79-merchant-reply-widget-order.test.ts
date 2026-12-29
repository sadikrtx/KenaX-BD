import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// In-memory localStorage + window stub BEFORE importing storage-backed modules
const memStore = new Map<string, string>();
const mockLocalStorage = {
  getItem: (k: string) => (memStore.has(k) ? memStore.get(k)! : null),
  setItem: (k: string, v: string) => {
    memStore.set(k, String(v));
  },
  removeItem: (k: string) => {
    memStore.delete(k);
  },
  clear: () => {
    memStore.clear();
  },
  key: (i: number) => Array.from(memStore.keys())[i] ?? null,
  get length() {
    return memStore.size;
  },
};

(globalThis as any).localStorage = mockLocalStorage;
(globalThis as any).window = {
  localStorage: mockLocalStorage,
  location: {
    hostname: 'gen-lang-client-0077501500.web.app',
    origin: 'https://gen-lang-client-0077501500.web.app',
  },
  dispatchEvent: () => true,
  addEventListener: () => {},
  removeEventListener: () => {},
};

import {
  applyUnifiedXadikStateSyncEvent,
  dedupeConversationMessages,
  loadUnifiedBotConversations,
  mergeConversationsWithUnified,
  recordStorefrontChatExchange,
  sortChatBotMessagesChronologically,
} from '../src/lib/chatBotUnifiedSync.ts';
import { syncInboundXadikMerchantEvents } from '../src/lib/chatBotApiClient.ts';
import { ChatBotServerStore } from '../src/db/chatBotStore.ts';
import type { ChatBotConversation, ChatBotMessage } from '../src/types/index.ts';

async function testMerchantReplyPullAndUpsert() {
  mockLocalStorage.clear();

  // Simulate XADIK writing merchant_reply to storeSyncEvents/{storeKey}/events and Express returning it
  const merchantTs = '2026-12-29T17:39:00.000Z'; // 11:39 PM Dhaka
  const replyEventId = 'xdk_merchant_reply_79_test_1';
  const phone = '01887713212';
  const convId = `cust-${phone}`;
  const replyText = 'স্যার, আপনার অর্ডারটি কনফার্ম করা হয়েছে (merchant test 79)।';

  let fetchCalls = 0;
  const origFetch = globalThis.fetch;
  globalThis.fetch = (async (input: any) => {
    const url = String(input || '');
    if (url.includes('/api/chatbot/xadik/store-sync-events')) {
      fetchCalls += 1;
      return new Response(
        JSON.stringify({
          ok: true,
          serverTime: '2026-12-29T17:39:05.000Z',
          events: [
            {
              eventId: replyEventId,
              eventType: 'merchant_reply',
              conversationId: convId,
              customerPhone: phone,
              text: replyText,
              staffName: 'মার্চেন্ট',
              timestamp: merchantTs,
              widgetId: 'wgt_test_79',
              storeKey: 'wgt_test_79',
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return new Response(JSON.stringify({ ok: false }), {
      status: 404,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as typeof fetch;

  try {
    // 1. Even when thread does NOT yet exist in local unified storage, pull creates/upserts it cleanly
    const firstPull = await syncInboundXadikMerchantEvents({
      widgetId: 'wgt_test_79',
      storeKey: 'wgt_test_79',
      conversationId: convId,
      phone,
      propagateStateToWorker: false,
    });
    assert.equal(firstPull.ok, true);
    assert.equal(firstPull.appliedCount, 1);
    assert.equal(fetchCalls, 1);

    const convsAfterFirst = loadUnifiedBotConversations();
    assert.equal(convsAfterFirst.length, 1);
    const thread = convsAfterFirst[0];
    assert.equal(thread.humanTakeover, true);
    assert.equal(thread.aiEnabled, false);
    assert.equal(thread.messages.length, 1);
    assert.equal(thread.messages[0].sender, 'staff');
    assert.equal(thread.messages[0].sourceBot, 'xadik_human');
    assert.equal(thread.messages[0].sourceBotLabel, 'মানুষ · XADIK');
    assert.equal(thread.messages[0].text, replyText);

    // 2. Second pull with the same eventId must NOT duplicate message
    const secondPull = await syncInboundXadikMerchantEvents({
      widgetId: 'wgt_test_79',
      storeKey: 'wgt_test_79',
      conversationId: convId,
      phone,
      propagateStateToWorker: false,
    });
    assert.equal(secondPull.appliedCount, 0);
    const convsAfterSecond = loadUnifiedBotConversations();
    assert.equal(convsAfterSecond[0].messages.length, 1);
  } finally {
    globalThis.fetch = origFetch;
  }

  // 3. Stale server snapshot without merchant_reply must NOT wipe humanTakeover or the reply
  const staleServerConv: ChatBotConversation = {
    id: convId,
    visitorIp: '1.2.3.4',
    botId: 'brain-xadik_ai',
    botName: 'XADIK AI',
    customerPhone: phone,
    customerName: 'MD SADIKUL ISLAM',
    outcome: 'inquiry',
    humanTakeover: false,
    aiEnabled: true,
    unreadCount: 0,
    isTest: true,
    sessionMemory: {},
    messages: [
      {
        id: 'm-c-100',
        sender: 'customer',
        sourceBot: 'customer',
        sourceBotLabel: 'Customer',
        text: 'ডেলিভারি কবে পাব?',
        timestamp: '2026-12-29T17:38:00.000Z',
      },
    ],
    createdAt: '2026-12-29T17:38:00.000Z',
    updatedAt: '2026-12-29T17:39:01.000Z',
  };
  const merged = mergeConversationsWithUnified([staleServerConv], { includeTest: true });
  assert.equal(merged.items.length, 1);
  assert.equal(merged.items[0].humanTakeover, true);
  assert.equal(merged.items[0].aiEnabled, false);
  assert.equal(merged.items[0].messages.length, 2);
  assert.equal(merged.items[0].messages[0].sender, 'customer');
  assert.equal(merged.items[0].messages[1].sender, 'staff');
  assert.equal(merged.items[0].messages[1].sourceBotLabel, 'মানুষ · XADIK');
}

function testServerStoreAddStaffReplyCreateIfMissing() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kenax-p79-'));
  try {
    const store = new ChatBotServerStore(tmpDir);
    const conv = store.addStaffReply(
      'cust-01887713212',
      'এটা সার্ভার স্টোরে সেভ হবে',
      'XADIK',
      undefined,
      {
        messageId: 'xdk_srv_1',
        externalMessageId: 'xdk_srv_1',
        sourceBot: 'xadik_human',
        sourceBotLabel: 'মানুষ · XADIK',
        eventType: 'merchant_reply',
        timestamp: '2026-12-29T17:39:10.000Z',
        createIfMissing: true,
        customerPhone: '+8801887713212',
      }
    );
    assert.ok(conv, 'Server store addStaffReply creates missing thread when createIfMissing=true');
    assert.equal(conv!.humanTakeover, true);
    assert.equal(conv!.customerPhone, '01887713212');
    assert.equal(conv!.messages.length, 1);
    assert.equal(conv!.messages[0].sourceBotLabel, 'মানুষ · XADIK');

    // Duplicate event must be idempotent
    const convAgain = store.addStaffReply(
      'cust-01887713212',
      'এটা সার্ভার স্টোরে সেভ হবে',
      'XADIK',
      undefined,
      {
        messageId: 'xdk_srv_1',
        externalMessageId: 'xdk_srv_1',
        sourceBot: 'xadik_human',
        sourceBotLabel: 'মানুষ · XADIK',
        eventType: 'merchant_reply',
        timestamp: '2026-12-29T17:39:10.000Z',
        createIfMissing: true,
        customerPhone: '01887713212',
      }
    );
    assert.equal(convAgain!.messages.length, 1);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

function testWidgetStrictChronologicalOrdering() {
  // 1. Reversed input + IDENTICAL timestamps from Cloudflare Worker /poll (payload.timestamp == T)
  const sameTs = '2026-12-29T17:40:00.000Z';
  const reversedEqualTs: Array<{
    id: string;
    sender: 'customer' | 'bot' | 'support';
    text: string;
    rawTimestamp?: string;
    seq?: number;
  }> = [
    {
      id: 'm-b-999',
      sender: 'bot',
      text: 'ঢাকায় ৬০ টাকা এবং ঢাকার বাইরে ১২০ টাকা।',
      rawTimestamp: sameTs,
    },
    {
      id: 'm-c-999',
      sender: 'customer',
      text: 'ডেলিভারি চার্জ কত?',
      rawTimestamp: sameTs,
    },
    {
      id: 'welcome-1767000000000',
      sender: 'bot',
      text: 'স্বাগতম!',
      rawTimestamp: '2026-12-29T17:42:00.000Z',
      seq: 0,
    },
  ];
  const sortedEqual = sortChatBotMessagesChronologically(reversedEqualTs);
  assert.equal(sortedEqual[0].id, 'welcome-1767000000000', 'Welcome always first');
  assert.equal(sortedEqual[1].sender, 'customer', 'Customer MUST strictly precede AI reply at equal ms');
  assert.equal(sortedEqual[2].sender, 'bot', 'AI reply comes after customer message');

  // 2. Small negative clock skew resolved by monotonic seq
  const skewedSeq = sortChatBotMessagesChronologically([
    {
      id: 'ai-u-1',
      sender: 'customer',
      text: 'প্রোডাক্টের দাম কত?',
      rawTimestamp: '2026-12-29T17:41:05.000Z',
      seq: 2,
    },
    {
      id: 'ai-b-1',
      sender: 'bot',
      text: 'এই পণ্যটির দাম ১,২৫০ টাকা।',
      rawTimestamp: '2026-12-29T17:41:02.000Z',
      seq: 3,
    },
  ]);
  assert.equal(skewedSeq[0].sender, 'customer', 'Customer message must stay before its paired AI reply despite 3s clock shift');
  assert.equal(skewedSeq[1].sender, 'bot');

  // 3. Reload x2 stability with exchange + merchant reply + dedupe
  mockLocalStorage.clear();
  const cId = recordStorefrontChatExchange({
    customerPhone: '01887713212',
    customerText: 'হ্যালো, চার্জ কত?',
    botReplyText: 'ঢাকায় ৬০ টাকা।',
    timestamp: '2026-12-29T17:42:00.000Z',
    sourceBot: 'xadik_ai',
    sourceBotLabel: 'XADIK',
    isTest: true,
  });
  const replyApplied = applyUnifiedXadikStateSyncEvent({
    eventId: 'xdk_m_79_2',
    eventType: 'merchant_reply',
    conversationId: cId,
    customerPhone: '01887713212',
    text: 'আমি সরাসরি দেখে দিচ্ছি স্যার।',
    staffName: 'XADIK',
    timestamp: '2026-12-29T17:42:20.000Z',
  });
  assert.equal(replyApplied.applied, true);

  const msgs = loadUnifiedBotConversations()[0].messages;
  const dedupedReload1 = dedupeConversationMessages([...msgs].reverse());
  const dedupedReload2 = dedupeConversationMessages(dedupedReload1);
  assert.deepEqual(
    dedupedReload2.map((m) => m.sender),
    ['customer', 'bot', 'staff'],
    'Chronological order [customer, bot, staff] holds across reverse + reload x2'
  );

  // Equal ms fallback in dedupeConversationMessages must also preserve customer < bot
  const equalMsgs: ChatBotMessage[] = [
    { id: 'b-eq', sender: 'bot', text: 'উত্তর', timestamp: '2026-12-29T17:45:00.000Z' },
    { id: 'c-eq', sender: 'customer', text: 'প্রশ্ন', timestamp: '2026-12-29T17:45:00.000Z' },
  ];
  const dedupedEq = dedupeConversationMessages(equalMsgs);
  assert.deepEqual(dedupedEq.map((m) => m.id), ['c-eq', 'b-eq']);
}

function testSourceContracts() {
  const root = process.cwd();
  const rules = fs.readFileSync(path.join(root, 'firestore.rules'), 'utf8');
  assert.ok(rules.includes('match /storeSyncEvents/{storeKey}/events/{eventId}'));
  assert.ok(rules.includes('match /{path=**}/events/{eventId}'));

  const routes = fs.readFileSync(path.join(root, 'src/server/chatBotRoutes.ts'), 'utf8');
  assert.ok(routes.includes(".collection('events')"));
  assert.ok(routes.includes('listDocuments()'));
  assert.ok(routes.includes("collectionGroup('events')"));
  assert.ok(routes.includes('createIfMissing: true'));

  const fb = fs.readFileSync(path.join(root, 'src/lib/firebase.ts'), 'utf8');
  assert.ok(fb.includes("collection(db, 'storeSyncEvents', key, 'events')"));
  assert.ok(fb.includes("collectionGroup(db, 'events')"));

  const inbox = fs.readFileSync(
    path.join(root, 'src/components/admin/chatbot/ChatBotConversationsPanel.tsx'),
    'utf8'
  );
  assert.ok(inbox.includes('syncInboundXadikMerchantEvents'));
  assert.ok(inbox.includes('effectiveXadikWidgetId'));

  const widget = fs.readFileSync(path.join(root, 'src/components/CustomerFloatingChat.tsx'), 'utf8');
  assert.ok(widget.includes('sortChatBotMessagesChronologically'));
  assert.ok(widget.includes('nextMsgSeq'));
  assert.ok(widget.includes('matchingReplyEvents'));
}

async function main() {
  await testMerchantReplyPullAndUpsert();
  testServerStoreAddStaffReplyCreateIfMissing();
  testWidgetStrictChronologicalOrdering();
  testSourceContracts();
  console.log('Prompt 79 merchant_reply pull + widget ordering checks passed!');
}

main().then(() => process.exit(0));
