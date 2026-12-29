import assert from 'node:assert/strict';
import fs from 'node:fs';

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
  location: { hostname: 'gen-lang-client-0077501500.web.app', origin: 'https://gen-lang-client-0077501500.web.app' },
  dispatchEvent: () => true,
  addEventListener: () => {},
  removeEventListener: () => {},
};

import {
  CHATBOT_CONVS_STORAGE_KEY,
  addUnifiedStaffReply,
  computeInboxFilterCounts,
  filterAndSearchConversations,
  loadUnifiedBotConversations,
  markUnifiedConversationRead,
  mergeDuplicateCustomerThreads,
  recordUnifiedMerchantReply,
  setUnifiedHumanTakeover,
} from '../src/lib/chatBotUnifiedSync.ts';
import type { ChatBotConversation } from '../src/types/index.ts';

function seedTwoThreads() {
  mockLocalStorage.clear();
  const threads: ChatBotConversation[] = [
    {
      id: 'srv-sadik-primary',
      mergedIds: ['srv-sadik-primary', 'sf-conv-sadik-old'],
      customerName: 'MD SADIKUL ISLAM',
      customerPhone: '01887713212',
      visitorIp: '103.10.20.1',
      botId: 'xadik_ai',
      botName: 'XADIK AI',
      sourceBot: 'xadik_ai',
      sourceBotLabel: 'XADIK AI',
      humanTakeover: false,
      humanRequested: false,
      outcome: 'inquiry',
      unreadCount: 1,
      isTest: true,
      createdAt: '2026-12-29T14:00:00.000Z',
      updatedAt: '2026-12-29T15:04:00.000Z',
      messages: [
        {
          id: 'u-1',
          sender: 'customer',
          text: 'ডেলিভারি চার্জ কত? (sync test 9)',
          timestamp: '2026-12-29T15:04:00.000Z',
        },
        {
          id: 'b-1',
          sender: 'bot',
          text: 'ঢাকার ভেতরে ৬০ টাকা, বাইরে ১২০ টাকা।',
          timestamp: '2026-12-29T15:04:02.000Z',
          sourceBot: 'xadik_ai',
          sourceBotLabel: 'XADIK AI',
        },
      ],
    },
    {
      id: 'sf-conv-visitor-1',
      sessionId: 'sess-anon-76',
      customerName: 'ভিজিটর',
      visitorIp: '103.10.20.99',
      botId: 'kenax',
      botName: 'KenaX AI',
      sourceBot: 'kenax',
      sourceBotLabel: 'Built-in',
      humanTakeover: false,
      humanRequested: false,
      outcome: 'inquiry',
      unreadCount: 1,
      isTest: true,
      createdAt: '2026-12-29T14:10:00.000Z',
      updatedAt: '2026-12-29T14:10:05.000Z',
      messages: [
        {
          id: 'vu-1',
          sender: 'customer',
          text: 'পণ্যটি স্টকে আছে?',
          timestamp: '2026-12-29T14:10:00.000Z',
        },
      ],
    },
  ];
  mockLocalStorage.setItem(CHATBOT_CONVS_STORAGE_KEY, JSON.stringify(threads));
}

function run() {
  seedTwoThreads();

  // 1. Staff actions work via ANY mergedId (not just primary.id)
  const readViaMerged = markUnifiedConversationRead('sf-conv-sadik-old');
  assert.ok(readViaMerged);
  assert.equal(readViaMerged.unreadCount, 0);

  const afterStaff = addUnifiedStaffReply(
    'sf-conv-sadik-old',
    'মানুষ হিসেবে উত্তর দিলাম (human test 1)',
    'Sadik',
    undefined,
    { timestamp: '2026-12-29T15:08:00.000Z' }
  );
  assert.ok(afterStaff);
  assert.equal(afterStaff.humanTakeover, true);
  assert.equal(afterStaff.messages.length, 3);
  assert.equal(afterStaff.messages[2].sender, 'staff');
  assert.equal(afterStaff.messages[2].text, 'মানুষ হিসেবে উত্তর দিলাম (human test 1)');

  // 2. Human filter accurately includes active takeover (never 0 while human is active!)
  const listAfterReply = loadUnifiedBotConversations();
  const counts = computeInboxFilterCounts(listAfterReply);
  assert.equal(counts.all, 2);
  assert.equal(counts.human_takeover, 1);
  assert.equal(counts.human_needed, 0);
  assert.equal(counts.ai_active, 1);
  assert.equal(
    counts.human_needed + counts.human_takeover + counts.ai_active,
    counts.all
  );
  assert.equal(
    filterAndSearchConversations(listAfterReply, { filter: 'human' }).length,
    1,
    'filter: "human" must show active human takeover conversation'
  );
  assert.equal(
    filterAndSearchConversations(listAfterReply, { filter: 'ai_active' }).length,
    1
  );

  // Resume AI works via mergedId
  const resumed = setUnifiedHumanTakeover('sf-conv-sadik-old', false);
  assert.ok(resumed);
  assert.equal(resumed.humanTakeover, false);
  assert.equal(
    filterAndSearchConversations(loadUnifiedBotConversations(), { filter: 'human' }).length,
    0
  );
  assert.equal(
    filterAndSearchConversations(loadUnifiedBotConversations(), { filter: 'ai_active' }).length,
    2
  );

  // 3. Merchant reply from XADIK (human_reply/merchant_reply) appends ONCE with label মানুষ · XADIK and pauses AI
  const mr1 = recordUnifiedMerchantReply({
    customerPhone: '+8801887713212',
    text: 'মার্চেন্ট হিসেবে উত্তর দিলাম (merchant test 1)',
    eventId: 'evt-xadik-mr-1',
    eventType: 'merchant_reply',
    staffName: 'XADIK',
    timestamp: '2026-12-29T15:09:00.000Z',
  });
  const mr2Dup = recordUnifiedMerchantReply({
    customerPhone: '01887713212',
    text: 'মার্চেন্ট হিসেবে উত্তর দিলাম (merchant test 1)',
    eventId: 'evt-xadik-mr-1',
    eventType: 'merchant_reply',
    staffName: 'XADIK',
    timestamp: '2026-12-29T15:09:00.000Z',
  });
  assert.ok(mr1 && mr2Dup);
  assert.equal(mr1.humanTakeover, true);
  const merchantMsgs = mr2Dup.messages.filter((m) => m.text.includes('merchant test 1'));
  assert.equal(merchantMsgs.length, 1, 'Duplicate merchant_reply eventId must append only ONCE');
  assert.equal(merchantMsgs[0].sender, 'staff');
  assert.equal(merchantMsgs[0].sourceBot, 'xadik_human');
  assert.equal(merchantMsgs[0].sourceBotLabel, 'মানুষ · XADIK');

  // mergeDuplicateCustomerThreads also normalizes eventType: 'human_reply' | 'merchant_reply'
  const mergedWithEvent = mergeDuplicateCustomerThreads([
    {
      ...mr2Dup,
      messages: [
        ...mr2Dup.messages,
        {
          id: 'evt-hr-raw',
          sender: 'bot',
          text: 'এক্সাডিক লাইভ উত্তর',
          timestamp: '2026-12-29T15:10:00.000Z',
          eventType: 'human_reply',
        } as any,
      ],
    },
  ]);
  const hrMsg = mergedWithEvent[0].messages.find((m) => m.id === 'evt-hr-raw');
  assert.ok(hrMsg);
  assert.equal(hrMsg.sender, 'staff');
  assert.equal(hrMsg.sourceBotLabel, 'মানুষ · XADIK');

  // 4. Static checks across widget, inbox & API client
  const widgetSrc = fs.readFileSync('src/components/CustomerFloatingChat.tsx', 'utf8');
  assert.match(widgetSrc, /window\.localStorage\.setItem\('kenax_chat_session_conv_id_v1'/);
  assert.match(widgetSrc, /getUnifiedConversationByPhone/);
  assert.match(widgetSrc, /mergeThreadMessages/);
  assert.match(widgetSrc, /isHumanTakeoverActive/);
  assert.match(widgetSrc, /মানুষ · XADIK/);
  assert.match(widgetSrc, /মানুষ যুক্ত আছেন/);

  const inboxSrc = fs.readFileSync('src/components/admin/chatbot/ChatBotConversationsPanel.tsx', 'utf8');
  assert.match(inboxSrc, /key:\s*'human'/);
  assert.match(inboxSrc, /filterCounts\.human_needed\s*\+\s*filterCounts\.human_takeover/);
  assert.match(inboxSrc, /persistMaxLastConfirmedAt\(widgetId,\s*confirmedIso\)/);
  assert.match(inboxSrc, /মানুষ · XADIK/);

  const apiSrc = fs.readFileSync('src/lib/chatBotApiClient.ts', 'utf8');
  assert.match(apiSrc, /5_000/);

  console.log('prompt76-widget-history-human-reply.test.ts PASSED');
}

run();
