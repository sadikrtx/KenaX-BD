import assert from 'node:assert/strict';
import fs from 'node:fs';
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
  hasServerClockCalibrated,
  resetServerClockOffset,
} from '../src/utils/formatters.ts';
import {
  CHATBOT_CONVS_STORAGE_KEY,
  applyUnifiedXadikStateSyncEvent,
  computeInboxFilterCounts,
  dedupeConversationMessages,
  loadUnifiedBotConversations,
  mergeConversationsWithUnified,
  setUnifiedHumanTakeover,
} from '../src/lib/chatBotUnifiedSync.ts';
import { ensureServerClockCalibrated } from '../src/lib/chatBotApiClient.ts';
import type { ChatBotConversation, ChatBotMessage } from '../src/types/index.ts';

async function runPrompt78ClockAndOrderTests() {
  mockLocalStorage.clear();
  resetServerClockOffset();
  assert.equal(hasServerClockCalibrated(), false, 'Fresh session starts uncalibrated');

  // 1. Multi-source ensureServerClockCalibrated(): even when /api/health returns 404/no Date,
  // same-origin HEAD /?_clk=... calibrates a -52 minute clock skew accurately.
  const trueServerMs = Date.now() + 52 * 60 * 1000;
  const origFetch = globalThis.fetch;
  globalThis.fetch = (async (input: any) => {
    const url = String(input || '');
    if (url.startsWith('/?_clk=')) {
      return new Response('', {
        status: 200,
        headers: {
          Date: new Date(trueServerMs).toUTCString(),
        },
      });
    }
    // Simulate Worker / Firebase Hosting 404 without exposed Date header on /api/health
    return new Response('<html>not found</html>', {
      status: 404,
      headers: { 'Content-Type': 'text/html' },
    });
  }) as typeof fetch;

  try {
    const offset = await ensureServerClockCalibrated(true);
    assert.equal(hasServerClockCalibrated(), true, 'HEAD / fallback must calibrate clock');
    assert.ok(offset >= 51 * 60 * 1000, 'Offset must capture ~52 minute skew');
    const calNowMs = getCalibratedNowMs();
    assert.ok(Math.abs(calNowMs - trueServerMs) < 5_000, 'Calibrated clock must match server now');
    assert.equal(formatDhakaTime(getCalibratedNowIso()), formatDhakaTime(trueServerMs));
  } finally {
    globalThis.fetch = origFetch;
  }

  // 2. Verify Prompt 78 real regression scenario:
  // human test 3 at 10:49 PM (16:49 UTC), followed by sync test 11 + AI reply whose
  // optimistic widget copy was 09:57 PM (15:57 UTC, -52 min) while server record was 10:49:10 / 10:49:11 PM.
  const humanTs = '2026-12-29T16:49:00.000Z'; // 10:49 PM Dhaka
  const skewedCustTs = '2026-12-29T15:57:05.000Z'; // 09:57 PM Dhaka (-52m bug)
  const skewedBotTs = '2026-12-29T15:57:06.000Z'; // 09:57 PM Dhaka (-52m bug)
  const canonicalCustTs = '2026-12-29T16:49:10.000Z'; // 10:49 PM Dhaka (after human test 3)
  const canonicalBotTs = '2026-12-29T16:49:11.000Z'; // 10:49 PM Dhaka

  const msgs: ChatBotMessage[] = [
    {
      id: 'ai-u-skewed-11',
      sender: 'customer',
      text: 'ডেলিভারি চার্জ কত? (sync test 11)',
      timestamp: skewedCustTs,
    },
    {
      id: 'ai-b-skewed-11',
      sender: 'bot',
      text: 'ঢাকায় ৬০ টাকা এবং ঢাকার বাইরে ১২০ টাকা।',
      timestamp: skewedBotTs,
      sourceBot: 'xadik_ai',
      sourceBotLabel: 'XADIK',
    },
    {
      id: 'm-s-human-3',
      sender: 'staff',
      text: 'মানুষ হিসেবে উত্তর দিলাম (human test 3)',
      timestamp: humanTs,
      staffName: 'Admin',
      sourceBot: 'human',
      sourceBotLabel: 'Human',
    },
    {
      id: 'm-c-canonical-11',
      sender: 'customer',
      text: 'ডেলিভারি চার্জ কত? (sync test 11)',
      timestamp: canonicalCustTs,
    },
    {
      id: 'm-b-canonical-11',
      sender: 'bot',
      text: 'ঢাকায় ৬০ টাকা এবং ঢাকার বাইরে ১২০ টাকা।',
      timestamp: canonicalBotTs,
      sourceBot: 'xadik_ai',
      sourceBotLabel: 'XADIK',
    },
  ];

  const deduped = dedupeConversationMessages(msgs);
  assert.equal(deduped.length, 3, 'Each message (human test 3, sync test 11, AI reply) must appear once');
  assert.equal(deduped[0].id, 'm-s-human-3', 'human test 3 must come first chronologically');
  assert.equal(deduped[1].id, 'm-c-canonical-11', 'Canonical sync test 11 replaces optimistic copy');
  assert.equal(deduped[2].id, 'm-b-canonical-11', 'Canonical AI reply replaces optimistic copy');
  assert.equal(deduped[1].timestamp, canonicalCustTs, 'Skewed 09:57 PM timestamp must be replaced by 10:49 PM');
  assert.equal(deduped[2].timestamp, canonicalBotTs, 'Skewed 09:57 PM AI timestamp must be replaced by 10:49 PM');
  assert.equal(formatDhakaTime(deduped[0].timestamp), formatDhakaTime(humanTs));
  assert.equal(formatDhakaTime(deduped[1].timestamp), formatDhakaTime(canonicalCustTs));

  // 3. Also test mergeConversationsWithUnified when prev (local) holds optimistic 09:57 PM
  // extra pair while server item holds canonical 10:49 PM pair.
  const localConv: ChatBotConversation = {
    id: 'cust-01812345678',
    visitorIp: 'browser',
    botId: 'xadik-ai',
    botName: 'XADIK AI',
    sourceBot: 'xadik_ai',
    customerName: 'MD SADIKUL ISLAM',
    customerPhone: '01812345678',
    outcome: 'inquiry',
    humanTakeover: false,
    aiEnabled: true,
    unreadCount: 0,
    sessionMemory: {},
    messages: [
      {
        id: 'm-s-human-3',
        sender: 'staff',
        text: 'মানুষ হিসেবে উত্তর দিলাম (human test 3)',
        timestamp: humanTs,
        sourceBot: 'human',
        sourceBotLabel: 'Human',
      },
      {
        id: 'ai-u-skewed-11',
        sender: 'customer',
        text: 'ডেলিভারি চার্জ কত? (sync test 11)',
        timestamp: skewedCustTs,
      },
      {
        id: 'ai-b-skewed-11',
        sender: 'bot',
        text: 'ঢাকায় ৬০ টাকা এবং ঢাকার বাইরে ১২০ টাকা।',
        timestamp: skewedBotTs,
        sourceBot: 'xadik_ai',
        sourceBotLabel: 'XADIK',
      },
    ],
    createdAt: humanTs,
    updatedAt: humanTs,
    isTest: true,
  };
  mockLocalStorage.setItem(CHATBOT_CONVS_STORAGE_KEY, JSON.stringify([localConv]));

  const serverConv: ChatBotConversation = {
    ...localConv,
    messages: [
      {
        id: 'm-s-human-3',
        sender: 'staff',
        text: 'মানুষ হিসেবে উত্তর দিলাম (human test 3)',
        timestamp: humanTs,
        sourceBot: 'human',
        sourceBotLabel: 'Human',
      },
      {
        id: 'm-c-canonical-11',
        sender: 'customer',
        text: 'ডেলিভারি চার্জ কত? (sync test 11)',
        timestamp: canonicalCustTs,
      },
      {
        id: 'm-b-canonical-11',
        sender: 'bot',
        text: 'ঢাকায় ৬০ টাকা এবং ঢাকার বাইরে ১২০ টাকা।',
        timestamp: canonicalBotTs,
        sourceBot: 'xadik_ai',
        sourceBotLabel: 'XADIK',
      },
    ],
    updatedAt: canonicalBotTs,
  };

  const mergedRes = mergeConversationsWithUnified([serverConv], { includeTest: true });
  assert.equal(mergedRes.items.length, 1);
  const mergedMsgs = mergedRes.items[0].messages;
  assert.equal(mergedMsgs.length, 3);
  assert.deepEqual(
    mergedMsgs.map((m) => m.id),
    ['m-s-human-3', 'm-c-canonical-11', 'm-b-canonical-11'],
    'Merged inbox thread must sort human test 3 -> sync test 11 -> AI reply with canonical 10:49 PM times'
  );
  assert.equal(mergedMsgs[1].timestamp, canonicalCustTs);
  assert.equal(mergedMsgs[2].timestamp, canonicalBotTs);
}

function runBidirectionalHumanAiSyncTests() {
  mockLocalStorage.clear();
  resetServerClockOffset();
  calibrateServerClock(new Date().toISOString());

  const convs: ChatBotConversation[] = [
    {
      id: 'cust-01812345612',
      visitorIp: 'browser',
      botId: 'xadik-ai',
      botName: 'XADIK AI',
      sourceBot: 'xadik_ai',
      customerName: 'MD SADIKUL ISLAM',
      customerPhone: '+8801812345612',
      outcome: 'agent_handoff',
      humanTakeover: true,
      humanRequested: false,
      aiEnabled: false,
      takenOverBy: 'XADIK',
      unreadCount: 0,
      sessionMemory: {},
      messages: [
        {
          id: 'm-c-1',
          sender: 'customer',
          text: 'হ্যালো',
          timestamp: '2026-12-29T16:40:00.000Z',
        },
      ],
      createdAt: '2026-12-29T16:40:00.000Z',
      updatedAt: '2026-12-29T16:41:00.000Z',
      isTest: true,
    },
    {
      id: 'cust-01700000001',
      visitorIp: 'browser',
      botId: 'xadik-ai',
      botName: 'XADIK AI',
      sourceBot: 'xadik_ai',
      customerName: 'Visitor Two',
      customerPhone: '01700000001',
      outcome: 'inquiry',
      humanTakeover: false,
      aiEnabled: true,
      unreadCount: 0,
      sessionMemory: {},
      messages: [],
      createdAt: '2026-12-29T16:30:00.000Z',
      updatedAt: '2026-12-29T16:30:00.000Z',
      isTest: true,
    },
  ];
  mockLocalStorage.setItem(CHATBOT_CONVS_STORAGE_KEY, JSON.stringify(convs));

  // Initial counts: 1 human_takeover, 1 ai_active
  let counts = computeInboxFilterCounts(loadUnifiedBotConversations());
  assert.equal(counts.all, 2);
  assert.equal(counts.human_takeover, 1);
  assert.equal(counts.ai_active, 1);

  // Inbound ai_resumed from XADIK (matched by canonicalized local phone 01812345612) -> resumes AI cleanly
  const resumeRes = applyUnifiedXadikStateSyncEvent({
    eventId: 'xdk-ev-resume-1',
    eventType: 'ai_resumed',
    customerPhone: '01812345612',
    staffName: 'XADIK Merchant',
    timestamp: new Date().toISOString(),
  });
  assert.equal(resumeRes.applied, true);
  assert.equal(resumeRes.kind, 'state');
  assert.equal(resumeRes.humanTakeover, false);
  assert.equal(resumeRes.conversation?.aiEnabled, true);
  assert.equal(resumeRes.conversation?.outcome, 'inquiry');

  counts = computeInboxFilterCounts(loadUnifiedBotConversations());
  assert.equal(counts.human_takeover, 0);
  assert.equal(counts.ai_active, 2);

  // Reload simulation (fresh read from localStorage) preserves counts 0 / 2
  const reloadedCounts = computeInboxFilterCounts(loadUnifiedBotConversations());
  assert.equal(reloadedCounts.human_takeover, 0);
  assert.equal(reloadedCounts.ai_active, 2);

  // Inbound merchant_reply from XADIK appends once on shop side ("মানুষ · XADIK") and enables takeover
  const replyRes = applyUnifiedXadikStateSyncEvent({
    eventId: 'xdk-ev-reply-78',
    eventType: 'merchant_reply',
    customerPhone: '8801812345612',
    text: 'মার্চেন্ট প্যানেল থেকে উত্তর (merchant test 78)',
    staffName: 'Sadik',
    timestamp: new Date().toISOString(),
  });
  assert.equal(replyRes.applied, true);
  assert.equal(replyRes.kind, 'reply');
  assert.equal(replyRes.conversation?.humanTakeover, true);
  assert.equal(replyRes.conversation?.aiEnabled, false);
  const shopMsg = replyRes.conversation?.messages.find((m) => m.id === 'xdk-ev-reply-78');
  assert.ok(shopMsg);
  assert.equal(shopMsg?.sender, 'staff');
  assert.equal(shopMsg?.sourceBotLabel, 'মানুষ · XADIK');

  // Calling setUnifiedHumanTakeover(false) via phone clears agent_handoff & resumes AI
  const manualRelease = setUnifiedHumanTakeover('missing-id', false, 'Admin', '01812345612');
  assert.ok(manualRelease);
  assert.equal(manualRelease?.humanTakeover, false);
  assert.equal(manualRelease?.aiEnabled, true);
}

function runSourceContractAssertions() {
  const routesSrc = fs.readFileSync(path.resolve('src/server/chatBotRoutes.ts'), 'utf8');
  const clientSrc = fs.readFileSync(path.resolve('src/lib/chatBotApiClient.ts'), 'utf8');
  const widgetSrc = fs.readFileSync(path.resolve('src/components/CustomerFloatingChat.tsx'), 'utf8');

  assert.match(routesSrc, /\/api\/admin\/chatbot\/xadik\/sync-state/);
  assert.match(routesSrc, /pushKenaXStateToXadikAndFirestore/);
  assert.match(routesSrc, /direction === 'kenax_to_xadik'/);
  assert.match(routesSrc, /ai_resumed|human_release|bot_resumed/);

  assert.match(clientSrc, /fetchStoreSyncEventsFromFirestore/);
  assert.match(clientSrc, /syncXadikStateToBackend/);
  assert.match(clientSrc, /\/\?_clk=/);
  assert.match(clientSrc, /applyUnifiedXadikStateSyncEvent/);

  assert.match(widgetSrc, /hasServerClockCalibrated/);
  assert.match(widgetSrc, /userNeedsCorrection/);
}

async function main() {
  await runPrompt78ClockAndOrderTests();
  runBidirectionalHumanAiSyncTests();
  runSourceContractAssertions();
  console.log('Prompt 78 tests passed: clock calibration, canonical timestamp ordering, and bidirectional Human/AI state sync verified.');
}

main().then(() => process.exit(0));
