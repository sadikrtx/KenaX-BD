import assert from 'node:assert/strict';
import fs from 'node:fs';
import { stripDualLabel, translateStaticUiText } from '../src/utils/i18nEngine';
import {
  computeInboxFilterCounts,
  dedupeConversationMessages,
  filterAndSearchConversations,
} from '../src/lib/chatBotUnifiedSync';
import type { ChatBotConversation, ChatBotMessage } from '../src/types';

async function run() {
  // 1. EXACT Bangla + mixed English + emoji round-trip through i18nEngine (BOTH 'bn' and 'en')
  const mustPreserve = [
    'ডেলিভারি চার্জ কত? (sync test 4)',
    'অর্ডার করতে কি অগ্রিম টাকা লাগবে?',
    'অর্ডার করতে কি অগ্রিম টাকা লাগবে? (sync test 3)',
    'হ্যালো ভাইয়া ✅🙏\nডেলিভারি চার্জ কত? (sync test 4)',
    'পণ্যটি কেমন? (good quality)',
    'দাম কত? Size XL (order note 12)',
    'ঠিক আছে! আমি নিবো (demo test)',
  ];

  for (const msg of mustPreserve) {
    assert.equal(
      stripDualLabel(msg, 'en'),
      msg,
      `stripDualLabel(en) must NEVER strip user message: ${msg}`
    );
    assert.equal(
      stripDualLabel(msg, 'bn'),
      msg,
      `stripDualLabel(bn) must NEVER strip user message: ${msg}`
    );
    assert.equal(
      translateStaticUiText(msg, 'en'),
      msg,
      `translateStaticUiText(en) must NEVER modify user message: ${msg}`
    );
    assert.equal(
      translateStaticUiText(msg, 'bn'),
      msg,
      `translateStaticUiText(bn) must NEVER modify user message: ${msg}`
    );
  }

  // Genuine static UI dual labels still switch cleanly
  assert.equal(stripDualLabel('ড্যাশবোর্ড (Dashboard)', 'bn'), 'ড্যাশবোর্ড');
  assert.equal(stripDualLabel('ড্যাশবোর্ড (Dashboard)', 'en'), 'Dashboard');
  assert.equal(stripDualLabel('অর্ডারসমূহ (Orders)', 'bn'), 'অর্ডারসমূহ');
  assert.equal(stripDualLabel('অর্ডারসমূহ (Orders)', 'en'), 'Orders');

  // 2. Dedupe collapses replayed "sync test 3" exchange pair 38 min later + eventId/externalMessageId duplicates
  const msgs: Array<ChatBotMessage & { eventId?: string }> = [
    {
      id: 'm1',
      sender: 'customer',
      text: 'অর্ডার করতে কি অগ্রিম টাকা লাগবে? (sync test 3)',
      timestamp: '2026-12-29T10:57:00.000Z',
      externalMessageId: 'evt-st3-u',
    },
    {
      id: 'm2',
      sender: 'bot',
      text: 'ঢাকার ভেতরে ক্যাশ অন ডেলিভারি সুবিধা আছে।',
      timestamp: '2026-12-29T10:57:02.000Z',
      externalMessageId: 'evt-st3-b',
    },
    // Replayed 38 minutes later at 05:35 PM with NEW message IDs and NO externalMessageId
    {
      id: 'm3-replay',
      sender: 'customer',
      text: 'অর্ডার করতে কি অগ্রিম টাকা লাগবে? (sync test 3)',
      timestamp: '2026-12-29T11:35:00.000Z',
    },
    {
      id: 'm4-replay',
      sender: 'bot',
      text: 'ঢাকার ভেতরে ক্যাশ অন ডেলিভারি সুবিধা আছে।',
      timestamp: '2026-12-29T11:35:02.000Z',
    },
    // Duplicate by eventId
    {
      id: 'm5-evt-dup',
      eventId: 'evt-st3-u',
      sender: 'customer',
      text: 'অর্ডার করতে কি অগ্রিম টাকা লাগবে? (sync test 3)',
      timestamp: '2026-12-29T11:40:00.000Z',
    },
    // Distinct newer message (must be kept!)
    {
      id: 'm6-new',
      sender: 'customer',
      text: 'ডেলিভারি চার্জ কত? (sync test 4)',
      timestamp: '2026-12-29T11:41:00.000Z',
    },
    {
      id: 'm7-new-bot',
      sender: 'bot',
      text: 'ঢাকার ভেতরে ৳৬০, বাইরে ৳১২০।',
      timestamp: '2026-12-29T11:41:02.000Z',
    },
    // Truncated tail copy within 60 min (must be dropped in favor of full Bangla!)
    {
      id: 'm8-trunc',
      sender: 'customer',
      text: 'sync test 4',
      timestamp: '2026-12-29T11:45:00.000Z',
    },
  ];

  const deduped = dedupeConversationMessages(msgs);
  assert.equal(deduped.length, 4, `Expected 4 unique messages (2 exchanges), got ${deduped.length}`);
  assert.equal(deduped[0].text, 'অর্ডার করতে কি অগ্রিম টাকা লাগবে? (sync test 3)');
  assert.equal(deduped[2].text, 'ডেলিভারি চার্জ কত? (sync test 4)');

  // 3. Single-snapshot counts remain rock-solid across filter switches (no 11/3/11 <-> 10/2/10 flicker)
  const sampleConvs: ChatBotConversation[] = [
    {
      id: 'c1',
      customerPhone: '01711111111',
      customerName: 'A',
      visitorIp: '1.1.1.1',
      botId: 'xadik_ai',
      botName: 'Xona Test',
      messages: [],
      outcome: 'inquiry',
      unreadCount: 1,
      humanTakeover: false,
      humanRequested: false,
      createdAt: '2026-12-29T10:00:00.000Z',
      updatedAt: '2026-12-29T10:05:00.000Z',
    },
    {
      id: 'c2',
      customerPhone: '01722222222',
      customerName: 'B',
      visitorIp: '1.1.1.2',
      botId: 'xadik_ai',
      botName: 'Xona Test',
      messages: [],
      outcome: 'agent_handoff',
      unreadCount: 0,
      humanTakeover: false,
      humanRequested: true,
      createdAt: '2026-12-29T10:00:00.000Z',
      updatedAt: '2026-12-29T10:04:00.000Z',
    },
    {
      id: 'c3',
      customerPhone: '01733333333',
      customerName: 'C',
      visitorIp: '1.1.1.3',
      botId: 'xadik_ai',
      botName: 'Xona Test',
      messages: [],
      outcome: 'inquiry',
      unreadCount: 2,
      humanTakeover: true,
      humanRequested: false,
      createdAt: '2026-12-29T10:00:00.000Z',
      updatedAt: '2026-12-29T10:03:00.000Z',
    },
  ];
  const counts = computeInboxFilterCounts(sampleConvs);
  assert.deepEqual(counts, {
    all: 3,
    unread: 2,
    human_needed: 1,
    ai_active: 1,
    human_takeover: 1,
  });
  assert.equal(filterAndSearchConversations(sampleConvs, { filter: 'all' }).length, 3);
  assert.equal(filterAndSearchConversations(sampleConvs, { filter: 'unread' }).length, 2);
  assert.equal(filterAndSearchConversations(sampleConvs, { filter: 'human_needed' }).length, 1);
  assert.equal(filterAndSearchConversations(sampleConvs, { filter: 'ai_active' }).length, 1);
  // Counts object itself never changes when filtering
  assert.deepEqual(computeInboxFilterCounts(sampleConvs), counts);

  // 4. Static invariants on UI files (no scrollIntoView on inbox, data-no-translate present, sequential sync-now guard, no cloudflare-worker changes needed)
  const panelSrc = fs.readFileSync('src/components/admin/chatbot/ChatBotConversationsPanel.tsx', 'utf8');
  assert.ok(!panelSrc.includes('scrollIntoView('), 'Inbox must NOT call scrollIntoView() (pushes sync bar under header)');
  assert.ok(panelSrc.includes('messagesScrollRef'), 'Inbox must scroll only the inner messages container');
  assert.ok(panelSrc.includes('syncInFlightRef'), 'Sync-now must prevent parallel sync invocations');
  assert.ok(panelSrc.includes('MAX_ROUNDS'), 'Sync-now must drain pending batches sequentially');
  assert.ok(panelSrc.includes('data-no-translate="true"'), 'Inbox must protect chat content from DOM translation');
  assert.ok(panelSrc.includes('dedupeConversationMessages'), 'Inbox must reuse shared idempotent dedupe');
  assert.ok(panelSrc.includes('xadikDisplayBotName'), 'Inbox must use merchant-provided bot name consistently');

  const widgetSrc = fs.readFileSync('src/components/CustomerFloatingChat.tsx', 'utf8');
  assert.ok(widgetSrc.includes('data-chat-content="true"'), 'Widget chat body must be shielded from DOM translation');
  assert.ok(widgetSrc.includes('data-message-text="true"'), 'Widget messages must be shielded from DOM translation');

  const i18nSrc = fs.readFileSync('src/utils/i18nEngine.ts', 'utf8');
  assert.ok(i18nSrc.includes('isNaturalMessagePair'), 'i18nEngine must guard natural Bangla+(English) messages');

  console.log('ALL PROMPT 71 BANGLA I18N, SYNC BATCHING, DEDUPE & COUNT STABILITY TESTS PASSED');
}

run().catch((err) => {
  console.error('PROMPT 71 TEST FAILED:', err);
  process.exit(1);
});
