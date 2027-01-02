import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const store = new Map<string, string>();
(globalThis as any).localStorage = {
  getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
  setItem: (k: string, v: string) => store.set(k, String(v)),
  removeItem: (k: string) => store.delete(k),
  clear: () => store.clear(),
  key: (i: number) => Array.from(store.keys())[i] ?? null,
  get length() {
    return store.size;
  },
};
(globalThis as any).window = {
  localStorage: (globalThis as any).localStorage,
  location: { origin: 'https://test.kenaxbd.com', hostname: 'test.kenaxbd.com', protocol: 'https:' },
  dispatchEvent: () => true,
  addEventListener: () => {},
  removeEventListener: () => {},
};

const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

async function run() {
  const {
    INBOX_FILTER_CHIPS,
    INBOX_FILTER_STORAGE_PREFIX,
    INBOX_SORT_OPTIONS,
    INBOX_SORT_STORAGE_PREFIX,
    computeExtendedInboxFilterCounts,
    getInboxConversationPreview,
    isConversationNeedsReply,
    loadPersistedInboxFilterKey,
    loadPersistedInboxSortKey,
    sortInboxConversations,
  } = await import('../src/lib/inboxSortFilterHelpers');
  const { filterAndSearchConversations } = await import('../src/lib/chatBotUnifiedSync');

  // 1. Sort options: strictly 3 (newest, oldest, name_az)
  assert.deepEqual(
    INBOX_SORT_OPTIONS.map((o) => o.key),
    ['newest', 'oldest', 'name_az']
  );
  assert.deepEqual(
    INBOX_SORT_OPTIONS.map((o) => o.labelBn),
    ['নতুন আগে', 'পুরনো আগে', 'নাম অনুযায়ী']
  );

  // 2. Filter chips: strictly 5 (no অপঠিত, মানুষ হ্যান্ডেল present)
  assert.deepEqual(
    INBOX_FILTER_CHIPS.map((c) => c.key),
    ['all', 'unanswered', 'today', 'ai_active', 'human']
  );
  assert.deepEqual(
    INBOX_FILTER_CHIPS.map((c) => c.labelBn),
    ['সব', 'উত্তর বাকি', 'আজকের', 'AI সক্রিয়', 'মানুষ হ্যান্ডেল']
  );

  // 3. Legacy persisted values fall back cleanly
  store.set(INBOX_SORT_STORAGE_PREFIX, 'unread_first');
  assert.equal(loadPersistedInboxSortKey(), 'newest');
  store.set(INBOX_SORT_STORAGE_PREFIX, 'unanswered_first');
  assert.equal(loadPersistedInboxSortKey(), 'newest');
  store.set(INBOX_FILTER_STORAGE_PREFIX, 'unread');
  assert.equal(loadPersistedInboxFilterKey(), 'all');

  // 4. উত্তর বাকি = unread OR customer last message unanswered; comments excluded from all
  const nowIso = new Date().toISOString();
  const sampleConvs: any[] = [
    {
      id: 'c-unread-replied',
      channel: 'messenger',
      customerName: 'Karim',
      unreadCount: 2,
      humanTakeover: false,
      aiEnabled: true,
      updatedAt: nowIso,
      messages: [
        { id: 'm1', sender: 'customer', text: 'hi', timestamp: '2027-01-01T10:00:00.000Z' },
        { id: 'm2', sender: 'bot', text: 'hello', timestamp: '2027-01-01T10:01:00.000Z' },
      ],
    },
    {
      id: 'c-read-unanswered',
      channel: 'website',
      customerName: 'Rahim',
      unreadCount: 0,
      humanTakeover: true,
      aiEnabled: false,
      updatedAt: nowIso,
      messages: [
        { id: 'm3', sender: 'customer', text: 'price?', timestamp: '2027-01-01T12:00:00.000Z' },
      ],
    },
    {
      id: 'c-read-replied-staff',
      channel: 'messenger',
      customerName: 'Amina',
      unreadCount: 0,
      humanTakeover: true,
      aiEnabled: false,
      updatedAt: nowIso,
      messages: [
        { id: 'm4', sender: 'customer', text: 'order?', timestamp: '2027-01-01T11:00:00.000Z' },
        {
          id: 'm5',
          sender: 'staff',
          senderType: 'staff',
          staffName: 'Sadik',
          text: 'Confirmed',
          timestamp: '2027-01-01T11:05:00.000Z',
        },
      ],
    },
    {
      id: 'c-comment',
      channel: 'comments',
      customerName: 'Commenter',
      unreadCount: 5,
      updatedAt: nowIso,
      messages: [
        { id: 'm6', sender: 'customer', text: 'nice', timestamp: '2027-01-01T13:00:00.000Z' },
      ],
    },
  ];

  assert.equal(isConversationNeedsReply(sampleConvs[0]), true);
  assert.equal(isConversationNeedsReply(sampleConvs[1]), true);
  assert.equal(isConversationNeedsReply(sampleConvs[2]), false);

  const counts = computeExtendedInboxFilterCounts(sampleConvs);
  assert.equal(counts.all, 3);
  assert.equal(counts.unanswered, 2);
  assert.equal(counts.human, 2);
  assert.equal(counts.ai_active, 1);

  const filteredUnans = filterAndSearchConversations(sampleConvs, {
    channel: 'all',
    filter: 'unanswered',
    sort: 'newest',
  });
  assert.deepEqual(
    filteredUnans.map((c) => c.id),
    ['c-read-unanswered', 'c-unread-replied']
  );

  const filteredHuman = filterAndSearchConversations(sampleConvs, {
    channel: 'all',
    filter: 'human',
    sort: 'name_az',
  });
  assert.deepEqual(
    filteredHuman.map((c) => c.id),
    ['c-read-replied-staff', 'c-read-unanswered']
  );

  const sortedOldest = sortInboxConversations(sampleConvs.slice(0, 3), 'oldest');
  assert.deepEqual(
    sortedOldest.map((c) => c.id),
    ['c-unread-replied', 'c-read-replied-staff', 'c-read-unanswered']
  );

  // 5. Preview prefixes: staff name / আপনি: / AI: / customer ''
  assert.equal(getInboxConversationPreview(sampleConvs[0]).prefix, 'AI: ');
  assert.equal(getInboxConversationPreview(sampleConvs[1]).prefix, '');
  assert.equal(getInboxConversationPreview(sampleConvs[2]).prefix, 'Sadik: ');
  assert.equal(
    getInboxConversationPreview({
      ...sampleConvs[2],
      messages: [
        {
          id: 'm7',
          sender: 'staff',
          senderType: 'staff',
          staffName: 'Staff',
          text: 'On the way',
          timestamp: '2027-01-01T11:10:00.000Z',
        },
      ],
    } as any).prefix,
    'আপনি: '
  );

  // 6. UI structural invariants
  const panelSrc = read('src/components/admin/chatbot/ChatBotConversationsPanel.tsx');
  assert.ok(panelSrc.includes("...MESSAGE_CHANNEL_ORDER, 'comments'"), 'কমেন্ট icon must be in the same channel row');
  assert.ok(panelSrc.includes('chat-message-channel-row') && panelSrc.includes('কমেন্ট'), 'Channel row must hold all channels including labelled কমেন্ট');
  assert.ok(panelSrc.includes('data-testid="inbox-header-count-pill"'), 'Header count pill beside title missing');
  assert.ok(!panelSrc.includes('টি কথোপকথন`'), 'Old second-line count text must be removed');
  assert.ok(!panelSrc.includes('<span>ফিল্টার</span>') && !panelSrc.includes('ফিল্টার\n'), 'Old grey Filters box must be removed');
  assert.ok(panelSrc.includes('flex-wrap items-center gap-1 py-0.5'), 'Row 4 status strip must wrap cleanly so all chips stay visible');
  assert.ok(panelSrc.includes('placeholder={\n                    isCommentsView') && panelSrc.includes('কাস্টমার, ফোন বা মেসেজ খুঁজুন...'), 'Search placeholder missing');

  const primSrc = read('src/components/admin/chatbot/InboxSortAndRowPrimitives.tsx');
  assert.ok(primSrc.includes('size="lg"'), 'Conversation rows must use larger avatar');
  assert.ok(primSrc.includes('text-[15px]'), 'Customer name must be 15px');
  assert.ok(!primSrc.includes('chat-conv-handler-dot-'), 'Prompt 141 removes AI/human dots from inbox rows');
  assert.ok(primSrc.includes('border-b border-[#EEF2F7]'), 'Clean hairline divider missing');
  assert.ok(!primSrc.includes('border-l-[3px]'), 'Old thick left border should be gone');

  console.log('PASS prompt133-inbox-compact-rebuild');
  process.exit(0);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
