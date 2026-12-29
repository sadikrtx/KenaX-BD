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
  calibrateServerClock,
  formatDhakaTime,
  getCalibratedNowIso,
  getCalibratedNowMs,
  getServerClockOffsetMs,
  resetServerClockOffset,
} from '../src/utils/formatters.ts';
import {
  CHATBOT_CONVS_STORAGE_KEY,
  addUnifiedStaffReply,
  computeInboxFilterCounts,
  dedupeConversationMessages,
  filterAndSearchConversations,
  loadUnifiedBotConversations,
  reconcileUnifiedConversationFromServer,
  recordUnifiedMerchantReply,
  setUnifiedHumanTakeover,
} from '../src/lib/chatBotUnifiedSync.ts';
import {
  persistMaxLastConfirmedAt,
  readPersistedLastConfirmedAt,
} from '../src/lib/xadikSyncOutbox.ts';
import { ChatBotServerStore } from '../src/db/chatBotStore.ts';
import type { ChatBotConversation, ChatBotMessage } from '../src/types/index.ts';

function runClockAndDedupeTests() {
  mockLocalStorage.clear();
  resetServerClockOffset();

  // 1. Simulate client clock skewed -51 min behind authoritative server time
  const clientNowMs = Date.now();
  const skewedServerNowMs = clientNowMs + 51 * 60 * 1000;
  const appliedOffset = calibrateServerClock(new Date(skewedServerNowMs).toISOString());
  assert.ok(appliedOffset >= 50 * 60 * 1000, 'Should persist >= 50 min offset when skew is 51 min');
  assert.ok(getServerClockOffsetMs() >= 50 * 60 * 1000);

  const calibratedNowMs = getCalibratedNowMs();
  assert.ok(
    Math.abs(calibratedNowMs - skewedServerNowMs) < 3_000,
    'Calibrated now must track server clock instead of skewed client clock'
  );
  const calibratedDhaka = formatDhakaTime();
  const directServerDhaka = formatDhakaTime(skewedServerNowMs);
  assert.equal(calibratedDhaka, directServerDhaka, 'formatDhakaTime() must use calibrated clock');
  assert.equal(
    formatDhakaTime(getCalibratedNowIso()),
    directServerDhaka,
    'getCalibratedNowIso() must format to the same Asia/Dhaka minute as server time'
  );

  resetServerClockOffset();

  // 2. Dedupe -51min optimistic client copies + canonical server copies (`human test 2` & `sync test 10`)
  const skewedMsgs: ChatBotMessage[] = [
    {
      id: 'staff-1700000000000-abc',
      sender: 'staff',
      text: 'মানুষ হিসেবে উত্তর দিলাম (human test 2)',
      timestamp: '2026-12-29T14:46:00.000Z', // 08:46 PM Dhaka (-51m copy)
      staffName: 'Admin',
      sourceBot: 'human',
      sourceBotLabel: 'Human',
    },
    {
      id: 'ai-u-1700000060000',
      sender: 'customer',
      text: 'ডেলিভারি চার্জ কত? (sync test 10)',
      timestamp: '2026-12-29T14:47:00.000Z', // 08:47 PM Dhaka (-51m copy)
    },
    {
      id: 'm-s-canonical-1',
      sender: 'staff',
      text: 'মানুষ হিসেবে উত্তর দিলাম (human test 2)',
      timestamp: '2026-12-29T15:37:00.000Z', // 09:37 PM Dhaka (canonical server copy)
      staffName: 'Admin',
      sourceBot: 'human',
      sourceBotLabel: 'Human',
    },
    {
      id: 'm-c-canonical-2',
      sender: 'customer',
      text: 'ডেলিভারি চার্জ কত? (sync test 10)',
      timestamp: '2026-12-29T15:38:00.000Z', // 09:38 PM Dhaka (canonical server copy)
    },
  ];

  const deduped = dedupeConversationMessages(skewedMsgs);
  assert.equal(deduped.length, 2, 'Skewed + canonical copies must collapse to exactly 2 messages');
  assert.equal(deduped[0].id, 'm-s-canonical-1');
  assert.equal(formatDhakaTime(deduped[0].timestamp), '09:37 PM');
  assert.equal(deduped[1].id, 'm-c-canonical-2');
  assert.equal(formatDhakaTime(deduped[1].timestamp), '09:38 PM');

  // Truncated customer message (`sync test 10`) vs full Bangla UTF-8 message keeps full Bangla text
  const utf8Merged = dedupeConversationMessages([
    {
      id: 'm-c-trunc',
      sender: 'customer',
      text: 'sync test 10',
      timestamp: '2026-12-29T15:38:00.000Z',
    },
    {
      id: 'ai-u-full',
      sender: 'customer',
      text: 'ডেলিভারি চার্জ কত? (sync test 10)',
      timestamp: '2026-12-29T14:47:00.000Z',
    },
  ]);
  assert.equal(utf8Merged.length, 1);
  assert.equal(utf8Merged[0].text, 'ডেলিভারি চার্জ কত? (sync test 10)');
  assert.equal(formatDhakaTime(utf8Merged[0].timestamp), '09:38 PM');
}

function runMonotonicLastConfirmedTest() {
  const widgetId = 'xdk_w_prompt77';
  const tEarly = '2026-12-29T15:21:00.000Z';
  const tNewer = '2026-12-29T15:39:00.000Z';

  persistMaxLastConfirmedAt(widgetId, tNewer, 'test');
  assert.equal(readPersistedLastConfirmedAt(widgetId, 'test'), tNewer);

  // Older timestamp must NEVER regress persisted lastConfirmed
  persistMaxLastConfirmedAt(widgetId, tEarly, 'test');
  assert.equal(
    readPersistedLastConfirmedAt(widgetId, 'test'),
    tNewer,
    'lastConfirmed must advance monotonically and never regress'
  );
}

function runTwoWayHumanAndCountsTest() {
  mockLocalStorage.clear();
  const threads: ChatBotConversation[] = [
    {
      id: 'srv-cust-primary',
      mergedIds: ['srv-cust-primary', 'srv-cust-sibling'],
      customerName: 'MD SADIKUL ISLAM',
      customerPhone: '01887713212',
      visitorIp: '103.10.20.1',
      botId: 'xadik_ai',
      botName: 'Xona Test',
      sourceBot: 'xadik_ai',
      sourceBotLabel: 'XADIK',
      humanTakeover: false,
      humanRequested: false,
      aiEnabled: true,
      outcome: 'inquiry',
      unreadCount: 0,
      isTest: true,
      createdAt: '2026-12-29T15:00:00.000Z',
      updatedAt: '2026-12-29T15:35:00.000Z',
      messages: [
        {
          id: 'm-c-1',
          sender: 'customer',
          text: 'অর্ডার করতে চাই',
          timestamp: '2026-12-29T15:35:00.000Z',
        },
      ],
    },
    {
      id: 'srv-cust-sibling',
      customerName: 'MD SADIKUL ISLAM',
      customerPhone: '+8801887713212',
      visitorIp: '103.10.20.1',
      botId: 'kenax',
      botName: 'KenaX AI',
      sourceBot: 'kenax',
      sourceBotLabel: 'Built-in',
      humanTakeover: false,
      humanRequested: false,
      aiEnabled: true,
      outcome: 'inquiry',
      unreadCount: 0,
      isTest: true,
      createdAt: '2026-12-29T14:50:00.000Z',
      updatedAt: '2026-12-29T14:51:00.000Z',
      messages: [],
    },
    {
      id: 'sf-conv-visitor-p77',
      sessionId: 'sess-p77',
      customerName: 'ভিজিটর',
      visitorIp: '103.10.20.55',
      botId: 'kenax',
      botName: 'KenaX AI',
      sourceBot: 'kenax',
      sourceBotLabel: 'Built-in',
      humanTakeover: false,
      humanRequested: false,
      aiEnabled: true,
      outcome: 'inquiry',
      unreadCount: 1,
      isTest: true,
      createdAt: '2026-12-29T15:30:00.000Z',
      updatedAt: '2026-12-29T15:30:00.000Z',
      messages: [
        {
          id: 'v-1',
          sender: 'customer',
          text: 'দাম কত?',
          timestamp: '2026-12-29T15:30:00.000Z',
        },
      ],
    },
  ];
  mockLocalStorage.setItem(CHATBOT_CONVS_STORAGE_KEY, JSON.stringify(threads));

  // Staff reply pauses AI across ALL siblings sharing canonical phone
  const afterReply = addUnifiedStaffReply(
    'srv-cust-primary',
    'মানুষ হিসেবে উত্তর দিলাম (human test 2)',
    'Admin',
    undefined,
    { messageId: 'staff-p77-1', timestamp: '2026-12-29T15:37:00.000Z' }
  );
  assert.ok(afterReply);
  assert.equal(afterReply.humanTakeover, true);
  assert.equal(afterReply.aiEnabled, false);

  const rawStored = JSON.parse(mockLocalStorage.getItem(CHATBOT_CONVS_STORAGE_KEY) || '[]');
  for (const row of rawStored) {
    if (String(row.customerPhone || '').includes('01887713212')) {
      assert.equal(row.humanTakeover, true, `Sibling ${row.id} must also reflect humanTakeover=true`);
      assert.equal(row.aiEnabled, false);
    }
  }

  // Counts agree across list & filters
  let list = loadUnifiedBotConversations();
  let counts = computeInboxFilterCounts(list);
  assert.equal(counts.all, 2);
  assert.equal(counts.human_takeover, 1);
  assert.equal(counts.human_needed, 0);
  assert.equal(counts.ai_active, 1);
  assert.equal(filterAndSearchConversations(list, { filter: 'human' }).length, 1);
  assert.equal(filterAndSearchConversations(list, { filter: 'ai_active' }).length, 1);

  // Stale server poll snapshot with OLDER updatedAt must NOT flip Human back to AI
  const staleServer = reconcileUnifiedConversationFromServer({
    ...threads[0],
    humanTakeover: false,
    aiEnabled: true,
    updatedAt: '2026-12-29T15:35:00.000Z',
  });
  assert.ok(staleServer);
  assert.equal(staleServer.humanTakeover, true, 'Newer local Human takeover must win over older server timestamp');

  // Releasing to AI propagates to BOTH siblings and updates counts to AI Active = 2, Human = 0
  const released = setUnifiedHumanTakeover('srv-cust-sibling', false);
  assert.ok(released);
  assert.equal(released.humanTakeover, false);
  assert.equal(released.aiEnabled, true);

  list = loadUnifiedBotConversations();
  counts = computeInboxFilterCounts(list);
  assert.equal(counts.human_takeover, 0);
  assert.equal(counts.human_needed, 0);
  assert.equal(counts.ai_active, 2);
  assert.equal(filterAndSearchConversations(list, { filter: 'human' }).length, 0);
  assert.equal(filterAndSearchConversations(list, { filter: 'ai_active' }).length, 2);

  // Inbound XADIK merchant reply sets Human Takeover once with মানুষ · XADIK
  const mrOnce = recordUnifiedMerchantReply({
    conversationId: 'srv-cust-primary',
    customerPhone: '+8801887713212',
    text: 'মার্চেন্ট রিপ্লাই টেস্ট ৭৭',
    eventId: 'xdk-mr-p77',
    eventType: 'merchant_reply',
    staffName: 'XADIK',
    timestamp: '2026-12-29T15:40:00.000Z',
  });
  const mrTwice = recordUnifiedMerchantReply({
    customerPhone: '01887713212',
    text: 'মার্চেন্ট রিপ্লাই টেস্ট ৭৭',
    eventId: 'xdk-mr-p77',
    eventType: 'merchant_reply',
    staffName: 'XADIK',
    timestamp: '2026-12-29T15:40:00.000Z',
  });
  assert.ok(mrOnce && mrTwice);
  assert.equal(mrTwice.humanTakeover, true);
  assert.equal(
    mrTwice.messages.filter((m) => m.text === 'মার্চেন্ট রিপ্লাই টেস্ট ৭৭').length,
    1,
    'Inbound merchant_reply event must appear once'
  );
  const mrMsg = mrTwice.messages.find((m) => m.text === 'মার্চেন্ট রিপ্লাই টেস্ট ৭৭');
  assert.equal(mrMsg?.sourceBot, 'xadik_human');
  assert.equal(mrMsg?.sourceBotLabel, 'মানুষ · XADIK');
}

function runServerStoreSiblingAndIdempotentTests() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kenax-p77-store-'));
  try {
    const store = new ChatBotServerStore(tmpDir);
    const c1 = store.appendConversationTurn({
      conversationId: 'cust-01887713212',
      visitorIp: '103.10.20.1',
      customerName: 'MD SADIKUL ISLAM',
      customerPhone: '01887713212',
      botId: 'xadik_ai',
      botName: 'Xona Test',
      customerMessage: {
        id: 'm-c-1',
        sender: 'customer',
        text: 'sync test 10',
        timestamp: '2026-12-29T15:35:00.000Z',
      },
      botMessage: {
        id: 'm-b-1',
        sender: 'bot',
        text: 'ঢাকায় ৬০ টাকা।',
        timestamp: '2026-12-29T15:35:02.000Z',
        sourceBot: 'xadik_ai',
        sourceBotLabel: 'XADIK',
      },
      isTest: true,
    });
    const c2 = store.appendConversationTurn({
      conversationId: 'srv-alt-sibling',
      visitorIp: '103.10.20.1',
      customerName: 'MD SADIKUL ISLAM',
      customerPhone: '+8801887713212',
      botId: 'kenax',
      botName: 'KenaX AI',
      customerMessage: {
        id: 'm-c-2',
        sender: 'customer',
        text: 'পুরনো মেসেজ',
        timestamp: '2026-12-29T15:00:00.000Z',
      },
      botMessage: {
        id: 'm-b-2',
        sender: 'bot',
        text: 'স্বাগতম।',
        timestamp: '2026-12-29T15:00:02.000Z',
        sourceBot: 'kenax',
        sourceBotLabel: 'Built-in',
      },
      isTest: true,
    });
    assert.ok(c1 && c2);

    // Idempotent staff reply with fixed messageId pauses ALL canonical-phone siblings
    store.addStaffReply('cust-01887713212', 'মানুষ উত্তর (p77)', 'Admin', undefined, {
      messageId: 'staff-fixed-1',
      timestamp: '2026-12-29T15:37:00.000Z',
    });
    store.addStaffReply('cust-01887713212', 'মানুষ উত্তর (p77)', 'Admin', undefined, {
      messageId: 'staff-fixed-1',
      timestamp: '2026-12-29T15:37:00.000Z',
    });

    const gotPrimary = store.getConversation('cust-01887713212').conversation!;
    const gotSibling = store.getConversation('srv-alt-sibling').conversation!;
    assert.equal(gotPrimary.humanTakeover, true);
    assert.equal(gotSibling.humanTakeover, true);
    assert.equal(
      gotPrimary.messages.filter((m) => m.id === 'staff-fixed-1').length,
      1,
      'Idempotent messageId must prevent duplicate staff replies on server store'
    );

    const listedHuman = store.listConversations({ filter: 'human', includeTest: true });
    assert.equal(listedHuman.items.length, 2);
    assert.equal(listedHuman.filterCounts.ai_active, 0);

    // Release propagates across siblings too
    store.releaseHumanTakeover('srv-alt-sibling');
    assert.equal(store.getConversation('cust-01887713212').conversation?.humanTakeover, false);
    assert.equal(store.getConversation('cust-01887713212').conversation?.aiEnabled, true);
    const listedAi = store.listConversations({ filter: 'ai_active', includeTest: true });
    assert.equal(listedAi.items.length, 2);
    assert.equal(listedAi.filterCounts.human_takeover, 0);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

function runStaticVerificationChecks() {
  const serverSrc = fs.readFileSync('server.ts', 'utf8');
  assert.match(serverSrc, /Access-Control-Expose-Headers.*Date/);
  assert.match(serverSrc, /serverTime:\s*new Date\(\)\.toISOString\(\)/);

  const routesSrc = fs.readFileSync('src/server/chatBotRoutes.ts', 'utf8');
  assert.match(routesSrc, /\/api\/chatbot\/xadik\/store-sync-events/);
  assert.match(routesSrc, /merchant_reply.*human_reply/);
  assert.match(routesSrc, /found:\s*true,\s*exists:\s*true/);

  const widgetSrc = fs.readFileSync('src/components/CustomerFloatingChat.tsx', 'utf8');
  assert.match(widgetSrc, /ensureServerClockCalibrated/);
  assert.match(widgetSrc, /subscribeChatBotUnifiedSync/);
  assert.match(widgetSrc, /syncInboundXadikMerchantEvents/);
  assert.match(widgetSrc, /wData\.humanTakeover/);
  assert.match(widgetSrc, /payload\?\.found \|\| payload\?\.exists/);

  const inboxSrc = fs.readFileSync('src/components/admin/chatbot/ChatBotConversationsPanel.tsx', 'utf8');
  assert.match(inboxSrc, /ensureServerClockCalibrated/);
  assert.match(inboxSrc, /subscribeChatBotUnifiedSync/);
  assert.match(inboxSrc, /syncInboundXadikMerchantEvents/);
  assert.match(inboxSrc, /getCalibratedNowIso/);

  const rulesSrc = fs.readFileSync('firestore.rules', 'utf8');
  assert.match(rulesSrc, /match \/storeSyncEvents\/\{eventId\}/);
}

runClockAndDedupeTests();
runMonotonicLastConfirmedTest();
runTwoWayHumanAndCountsTest();
runServerStoreSiblingAndIdempotentTests();
runStaticVerificationChecks();
console.log('prompt77-timestamp-dedupe-human-state-merchant-reply.test.ts PASSED');
