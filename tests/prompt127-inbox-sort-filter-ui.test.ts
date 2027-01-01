import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { ChatBotConversation } from '../src/types';
import {
  computeExtendedInboxFilterCounts,
  formatMessengerInboxTime,
  getInboxConversationPreview,
  getInboxEmptyStateContent,
  INBOX_FILTER_CHIPS,
  INBOX_SORT_OPTIONS,
  isConversationTodayDhaka,
  isConversationUnanswered,
  loadPersistedInboxFilterKey,
  loadPersistedInboxSortKey,
  parseInboxTimestampMs,
  resolveConversationLastActivityMs,
  savePersistedInboxFilterKey,
  savePersistedInboxSortKey,
  sortInboxConversations,
} from '../src/lib/inboxSortFilterHelpers.ts';
import {
  filterAndSearchConversations,
  mergeDuplicateCustomerThreads,
} from '../src/lib/chatBotUnifiedSync.ts';
import { mergeFreshThreadsIntoInbox } from '../src/lib/inboxFreshMerge.ts';
import { mergeWhatsAppIntoUnifiedConversations } from '../src/lib/whatsappInboxBridge.ts';

function readText(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
}

function makeConv(
  overrides: Partial<ChatBotConversation> & { id: string }
): ChatBotConversation {
  return {
    visitorIp: '103.10.20.1',
    botId: 'xadik_ai',
    botName: 'XADIK AI',
    outcome: 'inquiry',
    humanTakeover: false,
    sessionMemory: {},
    createdAt: '2027-01-01T06:00:00.000Z',
    updatedAt: '2027-01-01T06:00:00.000Z',
    unreadCount: 0,
    messages: [],
    ...overrides,
  };
}

function setupMockLocalStorage() {
  const store = new Map<string, string>();
  (globalThis as Record<string, unknown>).window = {
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
    },
  };
  return store;
}

function run() {
  // 1. Multi-format timestamp parsing (ISO, epoch ms/sec, Firestore Timestamp, missing/garbage)
  const targetMs = Date.parse('2027-01-01T13:14:00.000Z'); // 7:14 PM Asia/Dhaka
  assert.equal(parseInboxTimestampMs('2027-01-01T13:14:00.000Z'), targetMs);
  assert.equal(parseInboxTimestampMs(targetMs), targetMs);
  assert.equal(parseInboxTimestampMs(Math.floor(targetMs / 1000)), targetMs);
  assert.equal(parseInboxTimestampMs(String(targetMs)), targetMs);
  assert.equal(parseInboxTimestampMs(String(Math.floor(targetMs / 1000))), targetMs);
  assert.equal(
    parseInboxTimestampMs({ seconds: Math.floor(targetMs / 1000), nanoseconds: 0 }),
    targetMs
  );
  assert.equal(
    parseInboxTimestampMs({ _seconds: Math.floor(targetMs / 1000), _nanoseconds: 500_000_000 }),
    targetMs + 500
  );
  assert.equal(parseInboxTimestampMs({ toDate: () => new Date(targetMs) }), targetMs);
  assert.equal(parseInboxTimestampMs(undefined), 0);
  assert.equal(parseInboxTimestampMs(null), 0);
  assert.equal(parseInboxTimestampMs('not-a-timestamp'), 0);
  assert.equal(parseInboxTimestampMs({}), 0);

  // 2. Canonical ordering regression test:
  //    Website thread "সাদিকুল ইসলাম" last msg at 7:03 PM Dhaka (13:03 UTC),
  //    EVEN WITH bumped metadata updatedAt=7:25 PM and isPinned=true,
  //    MUST sit BELOW Messenger thread whose last msg was at 7:14 PM Dhaka (13:14 UTC)!
  const nowDhakaEveningMs = Date.parse('2027-01-01T13:30:00.000Z'); // 7:30 PM Dhaka
  const web703 = makeConv({
    id: 'sf-conv-sadiqul',
    channel: 'website',
    customerName: 'সাদিকুল ইসলাম',
    customerPhone: '01711111111',
    isPinned: true,
    updatedAt: '2027-01-01T13:25:00.000Z', // stale metadata bump at 7:25 PM!
    createdAt: '2027-01-01T13:00:00.000Z',
    unreadCount: 0,
    messages: [
      {
        id: 'w1',
        sender: 'customer',
        text: 'দাম কত ভাই?',
        timestamp: '2027-01-01T13:03:00.000Z', // 7:03 PM Dhaka
      },
    ],
  });
  const msgr714 = makeConv({
    id: 'messenger-psid-714',
    channel: 'messenger',
    messengerPsid: 'psid-714',
    customerName: 'আরিফা আক্তার',
    updatedAt: { _seconds: Math.floor(targetMs / 1000), _nanoseconds: 0 } as unknown as string,
    unreadCount: 2,
    messages: [
      {
        id: 'm1',
        externalMessageId: 'mid.714',
        sender: 'customer',
        text: 'অর্ডার কনফার্ম করতে চাই',
        timestamp: '2027-01-01T13:14:00.000Z', // 7:14 PM Dhaka
      },
    ],
  });

  // Check displayed time matches canonical sort time
  assert.equal(
    formatMessengerInboxTime(resolveConversationLastActivityMs(msgr714), nowDhakaEveningMs),
    '7:14 PM'
  );
  assert.equal(
    formatMessengerInboxTime(resolveConversationLastActivityMs(web703), nowDhakaEveningMs),
    '7:03 PM'
  );

  // Verify ALL merge & filter paths place 7:14 PM Messenger BEFORE 7:03 PM Website
  const freshMerged = mergeFreshThreadsIntoInbox([web703], [msgr714]);
  assert.equal(freshMerged.items[0].id, 'messenger-psid-714');
  assert.equal(freshMerged.items[1].id, 'sf-conv-sadiqul');

  const dedupMerged = mergeDuplicateCustomerThreads([web703, msgr714]);
  assert.equal(dedupMerged[0].id, 'messenger-psid-714');
  assert.equal(dedupMerged[1].id, 'sf-conv-sadiqul');

  const waMerged = mergeWhatsAppIntoUnifiedConversations([web703, msgr714], []);
  assert.equal(waMerged[0].id, 'messenger-psid-714');
  assert.equal(waMerged[1].id, 'sf-conv-sadiqul');

  const defaultFiltered = filterAndSearchConversations([web703, msgr714], {
    channel: 'all',
    filter: 'all',
    sort: 'newest',
  });
  assert.equal(defaultFiltered[0].id, 'messenger-psid-714');
  assert.equal(defaultFiltered[1].id, 'sf-conv-sadiqul');

  // 3. Missing / unparseable timestamps ALWAYS sink to bottom + deterministic ID tie-breaker
  const brokenConv = makeConv({
    id: 'conv-broken',
    customerName: 'Broken Date',
    createdAt: 'invalid-date',
    updatedAt: '',
    messages: [],
  });
  const tieA = makeConv({
    id: 'conv-a',
    customerName: 'Alpha',
    messages: [{ id: 'ta', sender: 'customer', text: 'hi', timestamp: '2027-01-01T12:00:00.000Z' }],
  });
  const tieB = makeConv({
    id: 'conv-b',
    customerName: 'Beta',
    messages: [{ id: 'tb', sender: 'customer', text: 'hi', timestamp: '2027-01-01T12:00:00.000Z' }],
  });
  const sortedNewestBroken = sortInboxConversations([brokenConv, tieB, tieA], 'newest');
  assert.deepEqual(
    sortedNewestBroken.map((c) => c.id),
    ['conv-a', 'conv-b', 'conv-broken']
  );
  const sortedOldestBroken = sortInboxConversations([brokenConv, tieB, tieA], 'oldest');
  assert.deepEqual(
    sortedOldestBroken.map((c) => c.id),
    ['conv-a', 'conv-b', 'conv-broken']
  );

  // 4. All 5 sort modes verified end-to-end
  const convRepliedRecent = makeConv({
    id: 'c-replied-recent',
    customerName: 'Zayed Khan',
    unreadCount: 0,
    aiEnabled: true,
    humanTakeover: false,
    messages: [
      { id: 'r1', sender: 'customer', text: 'দাম কত?', timestamp: '2027-01-01T13:19:00.000Z' },
      { id: 'r2', sender: 'bot', text: '৯৯০ টাকা', timestamp: '2027-01-01T13:20:00.000Z' },
    ],
  });
  const convUnreadMid = makeConv({
    id: 'c-unread-mid',
    customerName: 'Anika Tabassum',
    unreadCount: 3,
    humanTakeover: true,
    messages: [
      { id: 'u1', sender: 'staff', text: 'হ্যালো', timestamp: '2027-01-01T13:05:00.000Z' },
      { id: 'u2', sender: 'customer', text: 'ডেলিভারি কবে?', timestamp: '2027-01-01T13:10:00.000Z' },
    ],
  });
  const convOldUnanswered = makeConv({
    id: 'c-old-unanswered',
    customerName: 'Karim Mia',
    unreadCount: 0, // read earlier, still unanswered!
    aiEnabled: true,
    messages: [
      { id: 'o1', sender: 'customer', text: 'সাইজ হবে?', timestamp: '2027-01-01T08:00:00.000Z' },
    ],
  });
  const convYesterday = makeConv({
    id: 'c-yesterday',
    customerName: 'Babul Hasan',
    unreadCount: 0,
    messages: [
      { id: 'y1', sender: 'customer', text: 'ধন্যবাদ', timestamp: '2026-12-31T15:00:00.000Z' },
      { id: 'y2', sender: 'staff', text: 'স্বাগতম', timestamp: '2026-12-31T15:05:00.000Z' },
    ],
  });
  const fbCommentExcluded = makeConv({
    id: 'cmt-fb-1',
    channel: 'comments',
    isComment: true,
    commentId: 'fb_cmt_1',
    customerName: 'Comment User',
    unreadCount: 5,
    messages: [
      { id: 'cm1', sender: 'customer', text: 'দাম?', timestamp: '2027-01-01T13:29:00.000Z' },
    ],
  });

  const sampleSet = [
    convRepliedRecent,
    convUnreadMid,
    convOldUnanswered,
    convYesterday,
    fbCommentExcluded,
  ];
  const msgOnly = sampleSet.filter((c) => c.id !== 'cmt-fb-1');

  assert.deepEqual(
    sortInboxConversations(msgOnly, 'newest').map((c) => c.id),
    ['c-replied-recent', 'c-unread-mid', 'c-old-unanswered', 'c-yesterday']
  );
  assert.deepEqual(
    sortInboxConversations(msgOnly, 'oldest').map((c) => c.id),
    ['c-yesterday', 'c-old-unanswered', 'c-unread-mid', 'c-replied-recent']
  );
  assert.deepEqual(
    sortInboxConversations(msgOnly, 'unread_first').map((c) => c.id),
    ['c-unread-mid', 'c-replied-recent', 'c-old-unanswered', 'c-yesterday']
  );
  assert.deepEqual(
    sortInboxConversations(msgOnly, 'unanswered_first').map((c) => c.id),
    ['c-unread-mid', 'c-old-unanswered', 'c-replied-recent', 'c-yesterday']
  );
  assert.deepEqual(
    sortInboxConversations(msgOnly, 'name_az').map((c) => c.id),
    ['c-unread-mid', 'c-yesterday', 'c-old-unanswered', 'c-replied-recent']
  );

  // 5. Filter counts, comment exclusion, unanswered, Dhaka today, AI vs Human, and composition
  const counts = computeExtendedInboxFilterCounts(sampleSet, nowDhakaEveningMs);
  assert.equal(counts.all, 4, 'Comments must be excluded from inbox counts');
  assert.equal(counts.unread, 1);
  assert.equal(counts.unanswered, 2);
  assert.equal(counts.today, 3);
  assert.equal(counts.ai_active, 3);
  assert.equal(counts.human, 1);

  assert.equal(isConversationUnanswered(convOldUnanswered), true);
  assert.equal(isConversationUnanswered(convRepliedRecent), false);
  // Dhaka boundary check: 2027-01-01T18:30Z is 2027-01-02 00:30 in Asia/Dhaka!
  assert.equal(
    isConversationTodayDhaka(
      makeConv({
        id: 'dhaka-boundary',
        messages: [{ id: 'db', sender: 'customer', text: 'hi', timestamp: '2027-01-01T18:30:00.000Z' }],
      }),
      Date.parse('2027-01-01T19:00:00.000Z') // 1:00 AM Jan 2 Dhaka -> same Dhaka day!
    ),
    true
  );

  // Filter + Search + Sort composition
  const composed = filterAndSearchConversations(sampleSet, {
    channel: 'all',
    filter: 'unanswered',
    sort: 'oldest',
    search: 'হবে',
  });
  assert.deepEqual(
    composed.map((c) => c.id),
    ['c-old-unanswered']
  );

  // 6. Messenger-style Asia/Dhaka date labels
  assert.equal(
    formatMessengerInboxTime('2026-12-31T15:05:00.000Z', nowDhakaEveningMs),
    'গতকাল'
  );
  const threeDaysAgoLabel = formatMessengerInboxTime(
    '2026-12-29T10:00:00.000Z',
    nowDhakaEveningMs
  );
  assert.ok(['রবি', 'সোম', 'মঙ্গল', 'বুধ', 'বৃহঃ', 'শুক্র', 'শনি'].includes(threeDaysAgoLabel));
  const olderYearLabel = formatMessengerInboxTime(
    '2026-11-15T10:00:00.000Z',
    nowDhakaEveningMs
  );
  assert.match(olderYearLabel, /১৫ নভে ২০২৬/);

  // 7. Preview line prefixes (staff -> আপনি:, AI -> AI:, photo, voice, file, product card)
  assert.equal(
    getInboxConversationPreview(
      makeConv({
        id: 'p-staff',
        messages: [{ id: '1', sender: 'staff', text: 'পাঠিয়েছি', timestamp: '2027-01-01T12:00:00.000Z' }],
      })
    ).prefix,
    'আপনি: '
  );
  assert.equal(
    getInboxConversationPreview(
      makeConv({
        id: 'p-photo',
        messages: [
          {
            id: '2',
            sender: 'customer',
            text: '',
            imageUrl: 'https://cdn.example.com/a.jpg',
            timestamp: '2027-01-01T12:00:00.000Z',
          },
        ],
      })
    ).mediaKind,
    'photo'
  );
  assert.equal(
    getInboxConversationPreview(
      makeConv({
        id: 'p-voice',
        messages: [
          {
            id: '3',
            sender: 'customer',
            text: '',
            audioUrl: 'https://cdn.example.com/v.mp3',
            timestamp: '2027-01-01T12:00:00.000Z',
          },
        ],
      })
    ).mediaKind,
    'voice'
  );
  assert.equal(
    getInboxConversationPreview(
      makeConv({
        id: 'p-file',
        messages: [
          {
            id: '4',
            sender: 'staff',
            text: '',
            fileUrl: 'https://cdn.example.com/invoice.pdf',
            filename: 'invoice.pdf',
            timestamp: '2027-01-01T12:00:00.000Z',
          } as ChatBotConversation['messages'][number],
        ],
      })
    ).mediaKind,
    'file'
  );
  const productPrev = getInboxConversationPreview(
    makeConv({
      id: 'p-prod',
      messages: [
        {
          id: '5',
          sender: 'bot',
          text: '',
          productCards: [{ id: 'pr1', name: 'Smart Watch Ultra', price: 1850, inStock: true }],
          timestamp: '2027-01-01T12:00:00.000Z',
        },
      ],
    })
  );
  assert.equal(productPrev.mediaKind, 'product');
  assert.ok(productPrev.text.includes('Smart Watch Ultra'));

  // 8. Empty states & localStorage persistence
  assert.equal(getInboxEmptyStateContent({ filter: 'unread' }).showReset, true);
  assert.equal(getInboxEmptyStateContent({ filter: 'unanswered' }).showReset, true);
  setupMockLocalStorage();
  savePersistedInboxSortKey('unanswered_first', 'staff-sadiqul');
  savePersistedInboxFilterKey('today', 'staff-sadiqul');
  assert.equal(loadPersistedInboxSortKey('staff-sadiqul'), 'unanswered_first');
  assert.equal(loadPersistedInboxFilterKey('staff-sadiqul'), 'today');

  // 9. Exact labels & UI architecture assertions
  assert.deepEqual(
    INBOX_SORT_OPTIONS.map((o) => o.labelBn),
    ['নতুন আগে', 'পুরনো আগে', 'অপঠিত আগে', 'উত্তর বাকি আগে', 'নাম অনুযায়ী']
  );
  assert.deepEqual(
    INBOX_FILTER_CHIPS.map((c) => c.labelBn),
    ['সব', 'অপঠিত', 'উত্তর বাকি', 'আজকের', 'AI সক্রিয়', 'নিজে হ্যান্ডেল']
  );

  const rowPrimitivesSrc = readText('src/components/admin/chatbot/InboxSortAndRowPrimitives.tsx');
  const panelSrc = readText('src/components/admin/chatbot/ChatBotConversationsPanel.tsx');
  assert.match(rowPrimitivesSrc, /inbox-sort-trigger/);
  assert.match(rowPrimitivesSrc, /inbox-sort-dropdown/);
  assert.match(rowPrimitivesSrc, /inbox-sort-bottom-sheet/);
  assert.match(rowPrimitivesSrc, /React\.memo/);
  assert.match(rowPrimitivesSrc, /motion-reduce:transition-none/);
  assert.match(rowPrimitivesSrc, /formatMessengerInboxTime/);
  assert.match(panelSrc, /inbox-filter-chips-row/);
  assert.match(panelSrc, /inbox-clear-filters-btn/);
  assert.match(panelSrc, /ফিল্টার মুছুন/);
  assert.match(panelSrc, /admin-chat-sound-toggle/);

  // Verify Prompt 126 code splitting preserved (lazyWithRetry in AdminChatBot.tsx)
  const adminChatBotSrc = readText('src/components/admin/AdminChatBot.tsx');
  assert.match(adminChatBotSrc, /ChatBotConversationsPanel/);
  assert.match(adminChatBotSrc, /lazyWithRetry/);

  console.log('Prompt 127 inbox sorting, filtering & Messenger-style UI tests PASSED');
}

run();
