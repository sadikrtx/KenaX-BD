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

import { formatDhakaTime } from '../src/utils/formatters.ts';
import {
  CHATBOT_CONVS_STORAGE_KEY,
  CHATBOT_INBOX_CACHE_STORAGE_KEY,
  cacheInboxSnapshot,
  computeInboxFilterCounts,
  filterAndSearchConversations,
  mergeConversationsWithUnified,
  mergeDuplicateCustomerThreads,
  readCachedInboxSnapshot,
} from '../src/lib/chatBotUnifiedSync.ts';
import {
  enqueueXadikSyncEvent,
  getXadikSyncStatusSnapshot,
  maxIsoTimestamp,
  persistMaxLastConfirmedAt,
  readPersistedLastConfirmedAt,
} from '../src/lib/xadikSyncOutbox.ts';
import type { ChatBotConversation } from '../src/types/index.ts';

function makeRaw15(): ChatBotConversation[] {
  const list: ChatBotConversation[] = [];
  for (let i = 0; i < 14; i++) {
    const phone = i % 2 === 0 ? '01887713212' : '+8801887713212';
    const ts = new Date(Date.UTC(2026, 11, 29, 14, 0 + i, 0)).toISOString();
    list.push({
      id: i === 13 ? 'srv-sadik-latest' : `sf-conv-sadik-${i}`,
      customerName: 'MD SADIKUL ISLAM',
      customerPhone: phone,
      visitorIp: '103.10.20.1',
      botId: i < 8 ? 'xadik_ai' : 'gemini',
      botName: i < 8 ? 'XADIK AI' : 'Gemini',
      sourceBot: i < 8 ? 'xadik_ai' : 'gemini',
      sourceBotLabel: i < 8 ? 'XADIK AI' : 'Gemini',
      // Old thread #2 had a stale human request, newer thread #13 is a normal resolved inquiry
      humanRequested: i === 2 ? true : undefined,
      humanRequestedAt: i === 2 ? ts : undefined,
      humanTakeover: false,
      outcome: i === 2 ? 'agent_handoff' : 'inquiry',
      unreadCount: 0,
      isTest: true,
      createdAt: ts,
      updatedAt: ts,
      messages: [
        {
          id: `m-u-${i}`,
          sender: 'customer',
          text:
            i === 13
              ? 'ডেলিভারি চার্জ কত? (sync test 4)'
              : `মেসেজ ${i + 1}`,
          timestamp: ts,
        },
        {
          id: `m-b-${i}`,
          sender: 'bot',
          text: `উত্তর ${i + 1}`,
          timestamp: new Date(Date.parse(ts) + 2000).toISOString(),
          sourceBot: i < 8 ? 'xadik_ai' : 'gemini',
        },
      ],
    });
  }
  // Anonymous visitor thread within 10s of srv-sadik-latest asking common question "ডেলিভারি চার্জ কত?"
  list.push({
    id: 'sf-conv-visitor-1',
    sessionId: 'visitor-session-abc',
    customerName: 'ভিজিটর',
    visitorIp: '103.10.20.99',
    botId: 'kenax',
    botName: 'KenaX AI',
    sourceBot: 'kenax',
    sourceBotLabel: 'Built-in',
    humanRequested: false,
    humanTakeover: false,
    outcome: 'inquiry',
    unreadCount: 1,
    isTest: true,
    createdAt: '2026-12-29T14:13:10.000Z',
    updatedAt: '2026-12-29T14:13:20.000Z',
    messages: [
      {
        id: 'v-u-1',
        sender: 'customer',
        text: 'ডেলিভারি চার্জ কত?',
        timestamp: '2026-12-29T14:13:10.000Z',
      },
      {
        id: 'v-b-1',
        sender: 'bot',
        text: 'ঢাকার ভেতরে ৬০ টাকা, বাইরে ১২০ টাকা।',
        timestamp: '2026-12-29T14:13:20.000Z',
        sourceBot: 'kenax',
      },
    ],
  });
  return list;
}

function run() {
  // 1. First-load merge (even when old unmerged 15-item cache is sitting in localStorage)
  mockLocalStorage.clear();
  const raw15 = makeRaw15();
  mockLocalStorage.setItem(
    CHATBOT_INBOX_CACHE_STORAGE_KEY,
    JSON.stringify({ updatedAt: '2026-12-29T15:00:00.000Z', items: raw15 })
  );
  const firstRead = readCachedInboxSnapshot();
  assert.equal(firstRead.length, 2, 'First read from unmerged cache must immediately collapse 15 -> 2');

  const persistedCache = JSON.parse(mockLocalStorage.getItem(CHATBOT_INBOX_CACHE_STORAGE_KEY) || '{}');
  assert.equal(persistedCache.items.length, 2, 'Collapsed 2-thread cache must be persisted back');

  // 2. Visitor thread NEVER disappears across 3 reloads even when server returns known-phone thread with similar message
  mockLocalStorage.clear();
  const visitorOnly = raw15.find((c) => c.id === 'sf-conv-visitor-1')!;
  const server14 = raw15.filter((c) => c.id !== 'sf-conv-visitor-1');
  mockLocalStorage.setItem(CHATBOT_CONVS_STORAGE_KEY, JSON.stringify([visitorOnly]));

  for (let reload = 1; reload <= 3; reload++) {
    const res = mergeConversationsWithUnified(server14, {
      page: 1,
      limit: 100,
      filter: 'all',
      includeTest: true,
    });
    cacheInboxSnapshot(res.items);
    assert.equal(res.items.length, 2, `Reload ${reload}: must keep BOTH MD SADIKUL ISLAM and visitor (All: 2)`);
    assert.ok(
      res.items.some((c) => c.id === 'sf-conv-visitor-1'),
      `Reload ${reload}: anonymous visitor thread must NOT disappear`
    );
    assert.equal(res.filterCounts.all, 2, `Reload ${reload}: All count must stay 2`);
    assert.equal(res.filterCounts.unread, 1, `Reload ${reload}: Unread count must stay 1`);
    assert.equal(res.filterCounts.human_needed, 0, `Reload ${reload}: stale old humanRequested must NOT flip Human 0->1`);
    assert.equal(res.filterCounts.ai_active, 2, `Reload ${reload}: AI Active count must stay 2`);

    // Filter clicks derive from exact same single snapshot
    assert.equal(filterAndSearchConversations(res.items, { filter: 'all' }).length, 2);
    assert.equal(filterAndSearchConversations(res.items, { filter: 'unread' }).length, 1);
    assert.equal(filterAndSearchConversations(res.items, { filter: 'human_needed' }).length, 0);
    assert.equal(filterAndSearchConversations(res.items, { filter: 'ai_active' }).length, 2);
  }

  // 3. Human flag deterministic regardless of input array ordering
  const orderA = mergeDuplicateCustomerThreads(raw15);
  const orderB = mergeDuplicateCustomerThreads([...raw15].reverse());
  assert.deepEqual(
    computeInboxFilterCounts(orderA),
    computeInboxFilterCounts(orderB),
    'Filter counts including Human must be identical regardless of thread ordering'
  );
  assert.equal(orderA.find((c) => c.customerPhone === '01887713212')?.humanRequested, false);
  assert.equal(orderA.find((c) => c.customerPhone === '01887713212')?.outcome, 'inquiry');

  // When the NEWEST thread genuinely requests human, Human MUST be 1 consistently
  const withLatestHuman = raw15.map((c) =>
    c.id === 'srv-sadik-latest'
      ? { ...c, humanRequested: true, humanRequestedAt: c.updatedAt, outcome: 'agent_handoff' as const }
      : c
  );
  const humanResA = mergeDuplicateCustomerThreads(withLatestHuman);
  const humanResB = mergeDuplicateCustomerThreads([...withLatestHuman].reverse());
  assert.equal(computeInboxFilterCounts(humanResA).human_needed, 1);
  assert.equal(computeInboxFilterCounts(humanResB).human_needed, 1);

  // 4. Last confirmed timestamp NEVER regresses (09:04 PM stays 09:04 PM even if server sends 05:59 PM)
  mockLocalStorage.clear();
  const newerIso = '2026-12-29T15:04:00.000Z'; // 09:04 PM Asia/Dhaka
  const olderIso = '2026-12-29T11:59:00.000Z'; // 05:59 PM Asia/Dhaka

  assert.equal(persistMaxLastConfirmedAt('w-p75', newerIso, 'test'), newerIso);
  assert.equal(
    persistMaxLastConfirmedAt('w-p75', olderIso, 'test'),
    newerIso,
    'Older server timestamp must NEVER overwrite newer persisted lastConfirmedAt'
  );
  assert.equal(readPersistedLastConfirmedAt('w-p75', 'test'), newerIso);
  assert.equal(maxIsoTimestamp(olderIso, newerIso, null), newerIso);

  // Even after enqueueing a synced event or reloading outbox snapshot
  enqueueXadikSyncEvent(
    { activeProvider: 'xadik_ai', xadikConfirmed: true, widgetId: 'w-p75', env: 'test' },
    { eventId: 'evt-old', kind: 'message', payload: { customerText: 'hi' }, initialStatus: 'pending' }
  );
  const snap = getXadikSyncStatusSnapshot('w-p75', 'test');
  assert.equal(snap.lastSuccessPushAt, newerIso, 'Outbox snapshot must preserve monotonic max lastConfirmedAt');

  // 5. Asia/Dhaka clock formatting is exact (UTC+6)
  assert.equal(formatDhakaTime('2026-12-29T15:04:00.000Z'), '09:04 PM');
  assert.equal(formatDhakaTime('2026-12-29T11:59:00.000Z'), '05:59 PM');
  assert.equal(formatDhakaTime('09:04 PM'), '09:04 PM');

  // 6. Verify no bare toLocaleTimeString remains in widget or inbox
  const inboxSrc = fs.readFileSync('src/components/admin/chatbot/ChatBotConversationsPanel.tsx', 'utf8');
  const widgetSrc = fs.readFileSync('src/components/CustomerFloatingChat.tsx', 'utf8');
  assert.ok(!inboxSrc.includes('toLocaleTimeString'), 'Inbox must use formatDhakaTime');
  assert.ok(!widgetSrc.includes('toLocaleTimeString'), 'Widget must use formatDhakaTime');
  assert.match(inboxSrc, /maxIsoTimestamp\(/, 'Inbox sync bar must compute monotonic max lastConfirmed');
  assert.match(inboxSrc, /formatDhakaTime/, 'Inbox must import formatDhakaTime');
  assert.match(widgetSrc, /formatDhakaTime/, 'Widget must import formatDhakaTime');

  console.log('prompt75-inbox-stability-visitor-human-clock.test.ts PASSED');
}

run();
