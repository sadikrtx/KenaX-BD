import assert from 'node:assert/strict';
import fs from 'node:fs';

// Install minimal in-memory localStorage + window stub BEFORE importing storage-backed modules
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

import { canonicalizeBdPhone } from '../src/utils/phoneUtils.ts';
import {
  CHATBOT_CONVS_STORAGE_KEY,
  computeInboxFilterCounts,
  filterAndSearchConversations,
  getCanonicalThreadId,
  getCustomerMergeKey,
  getUnifiedConversationByPhone,
  loadUnifiedBotConversations,
  mergeDuplicateCustomerMemories,
  mergeDuplicateCustomerThreads,
  recordStorefrontChatExchange,
} from '../src/lib/chatBotUnifiedSync.ts';
import {
  enqueueXadikSyncEvent,
  getXadikSyncStatusSnapshot,
} from '../src/lib/xadikSyncOutbox.ts';
import type { ChatBotConversation, ChatBotCustomerMemory } from '../src/types/index.ts';

function run() {
  // 1. Canonical BD phone normalization across all formats
  const variants = [
    '01887713212',
    '+8801887713212',
    '8801887713212',
    '008801887713212',
    '01887-713212',
    '+880 1887-713 212',
    '০১৮৮৭৭১৩২১২',
    '1887713212',
  ];
  for (const v of variants) {
    assert.equal(
      canonicalizeBdPhone(v),
      '01887713212',
      `canonicalizeBdPhone(${v}) must normalize to 01887713212`
    );
  }
  const invalidValues = ['', '   ', 'ভিজিটর', 'unknown', '12345', '01287713212', 'guest'];
  for (const v of invalidValues) {
    assert.equal(canonicalizeBdPhone(v), '', `canonicalizeBdPhone(${v}) must return empty string`);
  }

  // Merge key & canonical thread id
  assert.equal(getCanonicalThreadId('+8801887713212'), 'cust-01887713212');
  assert.equal(getCanonicalThreadId('০১৮৮৭৭১৩২১২'), 'cust-01887713212');
  assert.equal(getCanonicalThreadId('', 'sf-conv-anon'), 'sf-conv-anon');
  assert.equal(
    getCustomerMergeKey({ id: 'x', customerPhone: '+8801887713212' }),
    'phone:01887713212'
  );
  assert.equal(
    getCustomerMergeKey({ id: 'sf-conv-abc', sessionId: 'sess-99' }),
    'session:sess-99'
  );

  // 2. Exact Owner Scenario: 14 MD SADIKUL ISLAM threads (7 local, 7 +880; XADIK 8, Gemini 5, Human 1) + 1 anonymous visitor
  const ownerThreads: ChatBotConversation[] = [];
  const sourcePlan: Array<{ src: string; label: string; isHuman?: boolean }> = [
    ...Array.from({ length: 8 }, () => ({ src: 'xadik_ai', label: 'XADIK AI' })),
    ...Array.from({ length: 5 }, () => ({ src: 'gemini', label: 'Gemini' })),
    { src: 'human', label: 'Human', isHuman: true },
  ];

  sourcePlan.forEach((plan, idx) => {
    const phone = idx % 2 === 0 ? '01887713212' : '+8801887713212';
    const isServer = idx === 12 || idx === 13; // newest non-sf-conv server thread
    const id = isServer ? `srv-thread-${idx}` : `sf-conv-sadik-${idx}`;
    const tsUser = new Date(Date.UTC(2026, 11, 29, 10, idx * 2, 0)).toISOString();
    const tsBot = new Date(Date.UTC(2026, 11, 29, 10, idx * 2, 30)).toISOString();
    ownerThreads.push({
      id,
      customerName: idx === 0 ? 'স্টোরফ্রন্ট ক্রেতা' : 'MD SADIKUL ISLAM',
      customerPhone: phone,
      visitorIp: '103.10.20.1',
      botId: plan.src,
      botName: plan.label,
      sourceBot: plan.src,
      sourceBotLabel: plan.label,
      createdAt: tsUser,
      updatedAt: tsBot,
      unreadCount: idx < 3 ? 1 : 0,
      humanTakeover: Boolean(plan.isHuman),
      messages: [
        {
          id: `u-${idx}`,
          sender: 'customer',
          text: `প্রশ্ন নম্বর ${idx + 1} (test ${idx + 1})`,
          timestamp: tsUser,
        },
        {
          id: `r-${idx}`,
          sender: plan.isHuman ? 'staff' : 'bot',
          text: `উত্তর নম্বর ${idx + 1}`,
          timestamp: tsBot,
          sourceBot: plan.src,
          sourceBotLabel: plan.label,
        },
      ],
    });
  });

  // Add one exact duplicate message replay inside thread 0 and thread 1 to verify message dedupe
  ownerThreads[1].messages.push({
    ...ownerThreads[0].messages[0],
  });

  // Add 1 anonymous storefront visitor (Built-in)
  ownerThreads.push({
    id: 'sf-conv-visitor-1',
    sessionId: 'anon-sess-1',
    customerName: 'ভিজিটর',
    visitorIp: '103.10.20.99',
    botId: 'kenax',
    botName: 'KenaX AI',
    sourceBot: 'kenax',
    sourceBotLabel: 'Built-in',
    createdAt: '2026-12-29T12:00:00.000Z',
    updatedAt: '2026-12-29T12:00:30.000Z',
    unreadCount: 1,
    humanTakeover: false,
    messages: [
      {
        id: 'anon-u-1',
        sender: 'customer',
        text: 'ডেলিভারি চার্জ কত?',
        timestamp: '2026-12-29T12:00:00.000Z',
      },
      {
        id: 'anon-b-1',
        sender: 'bot',
        text: 'ঢাকার ভেতরে ৬০ টাকা, বাইরে ১২০ টাকা।',
        timestamp: '2026-12-29T12:00:30.000Z',
        sourceBot: 'kenax',
        sourceBotLabel: 'Built-in',
      },
    ],
  });

  const merged = mergeDuplicateCustomerThreads(ownerThreads);
  assert.equal(merged.length, 2, '14 duplicate MD SADIKUL ISLAM threads + 1 visitor must collapse to 2');

  const sadik = merged.find((c) => c.customerPhone === '01887713212');
  const anon = merged.find((c) => c.id === 'sf-conv-visitor-1');
  assert.ok(sadik, 'Merged MD SADIKUL ISLAM thread must exist with canonical 01887713212 phone');
  assert.ok(anon, 'Anonymous visitor thread must stay separate');
  assert.equal(sadik.customerName, 'MD SADIKUL ISLAM', 'Non-placeholder customer name must win');
  assert.equal(sadik.customerKey, 'phone:01887713212');
  assert.equal(sadik.id, 'srv-thread-13', 'Newest non-sf-conv server thread ID must be preserved as primary');
  assert.equal(sadik.mergedIds?.length, 14, 'All 14 original thread IDs must be tracked in mergedIds');
  assert.equal(sadik.messages.length, 28, 'All 28 unique messages (14 pairs) preserved without replay duplicates');
  assert.equal(sadik.unreadCount, 3, 'Unread counts must sum across merged threads');
  assert.equal(sadik.humanTakeover, true, 'Latest thread state (human takeover) must win');

  // Chronological ascending check
  for (let i = 1; i < sadik.messages.length; i++) {
    const prevTs = Date.parse(sadik.messages[i - 1].timestamp || '');
    const curTs = Date.parse(sadik.messages[i].timestamp || '');
    assert.ok(prevTs <= curTs, `Messages must be chronological ascending at index ${i}`);
  }

  // Per-message source labels preserved & mergedSources complete
  const sourcesInMerged = new Set(sadik.mergedSources || []);
  assert.ok(sourcesInMerged.has('XADIK'), 'mergedSources must include XADIK');
  assert.ok(sourcesInMerged.has('Gemini'), 'mergedSources must include Gemini');
  assert.ok(sourcesInMerged.has('Human'), 'mergedSources must include Human');
  assert.equal(
    sadik.messages.filter((m) => m.sender === 'bot' && m.sourceBot === 'xadik_ai').length,
    8
  );
  assert.equal(
    sadik.messages.filter((m) => m.sender === 'bot' && m.sourceBot === 'gemini').length,
    5
  );
  assert.equal(
    sadik.messages.filter((m) => m.sender === 'staff').length,
    1
  );

  // Filter counts match real customer count and sum accurately
  const counts = computeInboxFilterCounts(merged);
  assert.equal(counts.all, 2);
  assert.equal(counts.unread, 2);
  assert.equal(counts.human_takeover, 1);
  assert.equal(counts.human_needed, 0);
  assert.equal(counts.ai_active, 1);
  assert.equal(counts.human_takeover + counts.ai_active, counts.all);

  // 3. Search matches any BD phone format including Bengali digits
  for (const q of ['+8801887713212', '8801887713212', '01887713212', '০১৮৮৭৭১৩২১২', '01887-713212']) {
    const found = filterAndSearchConversations(merged, { filter: 'all', search: q });
    assert.equal(found.length, 1, `Search for "${q}" must find the single merged customer thread`);
    assert.equal(found[0].id, sadik.id);
  }

  // 4. Persisted localStorage merge + reload x2 stability
  mockLocalStorage.clear();
  mockLocalStorage.setItem(CHATBOT_CONVS_STORAGE_KEY, JSON.stringify(ownerThreads));
  const load1 = loadUnifiedBotConversations();
  const rawAfterLoad1 = JSON.parse(mockLocalStorage.getItem(CHATBOT_CONVS_STORAGE_KEY) || '[]');
  const load2 = loadUnifiedBotConversations();
  assert.equal(load1.length, 2, 'First load must collapse persisted duplicates to 2');
  assert.equal(rawAfterLoad1.length, 2, 'Merged list must be persisted back to localStorage');
  assert.equal(load2.length, 2, 'Second reload must remain stable at 2');
  assert.deepEqual(computeInboxFilterCounts(load1), computeInboxFilterCounts(load2));

  // 5. Storefront message from known phone appends to existing thread (never creates duplicate)
  const beforeMsgCount = load2.find((c) => c.customerPhone === '01887713212')!.messages.length;
  const appendedId = recordStorefrontChatExchange({
    conversationId: 'sf-conv-brand-new-format',
    customerText: 'আমার আগের অর্ডারটা কবে পাবো?',
    botReplyText: 'চেক করে জানাচ্ছি ভাইয়া।',
    botId: 'xadik_ai',
    botName: 'XADIK AI',
    sourceBot: 'xadik_ai',
    sourceBotLabel: 'XADIK AI',
    customerName: 'MD SADIKUL ISLAM',
    customerPhone: '+8801887713212',
    isTest: true,
  });
  const afterAppend = loadUnifiedBotConversations();
  assert.equal(afterAppend.length, 2, 'Appending with +880 format must NOT create a new thread');
  const updatedSadik = getUnifiedConversationByPhone('০১৮৮৭৭১৩২১২');
  assert.ok(updatedSadik);
  assert.equal(updatedSadik.id, appendedId);
  assert.equal(updatedSadik.messages.length, beforeMsgCount + 2);

  // 6. Anonymous visitor thread stays separate until phone is provided, then merges into customer thread
  const anonLaterId = recordStorefrontChatExchange({
    conversationId: 'sf-conv-visitor-1',
    customerText: 'আমার নম্বর ০১৮৮৭৭১৩২১২',
    botReplyText: 'ধন্যবাদ, নোট করে রাখলাম।',
    botId: 'kenax',
    botName: 'KenaX AI',
    sourceBot: 'kenax',
    sourceBotLabel: 'Built-in',
    customerName: 'MD SADIKUL ISLAM',
    customerPhone: '০১৮৮৭৭১৩২১২',
    isTest: true,
  });
  const afterAnonMerge = loadUnifiedBotConversations();
  assert.equal(
    afterAnonMerge.length,
    1,
    'Once anonymous visitor supplies a known phone, both threads must merge into 1 customer thread'
  );
  assert.ok(anonLaterId);
  assert.equal(afterAnonMerge[0].customerPhone, '01887713212');

  // 7. Customer memory dedupe by normalized phone
  const dupMemories: ChatBotCustomerMemory[] = [
    {
      phone: '+8801887713212',
      name: 'ক্রেতা',
      address: 'Dhaka',
      pastOrderIds: ['ORD-1', 'ORD-2'],
      productsBought: ['পণ্য ক'],
      totalSpent: 1200,
      notes: 'Note A',
      updatedAt: '2026-12-29T08:00:00.000Z',
    },
    {
      phone: '01887713212',
      name: 'MD SADIKUL ISLAM',
      address: 'Mirpur, Dhaka',
      pastOrderIds: ['ORD-2', 'ORD-3'],
      productsBought: ['পণ্য ক', 'পণ্য খ'],
      totalSpent: 1800,
      notes: 'Note B',
      updatedAt: '2026-12-29T10:00:00.000Z',
    },
  ];
  const mergedMem = mergeDuplicateCustomerMemories(dupMemories);
  assert.equal(mergedMem.length, 1, 'Duplicate memories for +880 and 01 formats must collapse to 1');
  assert.equal(mergedMem[0].phone, '01887713212');
  assert.equal(mergedMem[0].name, 'MD SADIKUL ISLAM');
  assert.deepEqual(mergedMem[0].pastOrderIds, ['ORD-1', 'ORD-2', 'ORD-3']);
  assert.deepEqual(mergedMem[0].productsBought, ['পণ্য ক', 'পণ্য খ']);

  // 8. Outbox sync event carries canonical phone, customerKey, and stable threadId
  mockLocalStorage.clear();
  const enq = enqueueXadikSyncEvent(
    { activeProvider: 'xadik_ai', xadikConfirmed: true, widgetId: 'w-test-74', env: 'test' },
    {
      eventId: 'evt-p74-1',
      kind: 'message',
      payload: {
        customerPhone: '+8801887713212',
        customerText: 'হ্যালো ভাইয়া',
        botReplyText: 'আসসালামু আলাইকুম!',
      },
    }
  );
  assert.equal(enq.queued, true);
  assert.equal(enq.event?.threadId, 'cust-01887713212');
  assert.equal(enq.event?.payload.customerPhone, '01887713212');
  assert.equal(enq.event?.payload.customerKey, 'phone:01887713212');
  const snap = getXadikSyncStatusSnapshot('w-test-74', 'test');
  assert.equal(snap.pendingCount, 1);

  // 9. Static wiring checks across app-side files
  const apiClient = fs.readFileSync('src/lib/chatBotApiClient.ts', 'utf8');
  assert.match(apiClient, /canonicalizeBdPhone/);
  assert.match(apiClient, /mergeDuplicateCustomerMemories/);
  assert.match(apiClient, /customerKey:\s*`phone:\$\{canonPhone\}`/);

  const widget = fs.readFileSync('src/components/CustomerFloatingChat.tsx', 'utf8');
  assert.match(widget, /getUnifiedConversationByPhone/);
  assert.match(widget, /canonicalizeBdPhone/);

  const memPanel = fs.readFileSync('src/components/admin/chatbot/ChatBotMemoryPanel.tsx', 'utf8');
  assert.match(memPanel, /mergeDuplicateCustomerMemories/);
  assert.match(memPanel, /canonicalizeBdPhone/);

  const inboxPanel = fs.readFileSync('src/components/admin/chatbot/ChatBotConversationsPanel.tsx', 'utf8');
  assert.match(inboxPanel, /mergeDuplicateCustomerThreads/);
  assert.match(inboxPanel, /mergedIds/);
  assert.match(inboxPanel, /mergedSources/);

  console.log('prompt74-customer-thread-merge.test.ts PASSED');
}

run();
