import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  TYPING_THROTTLE_MS,
  TYPING_TTL_MS,
  getNextTypingExpiryDelayMs,
  isTypingSignalActive,
  mergeTypingFields,
  resolveThreadHeaderPresenceText,
} from '../src/lib/chatTypingAndPresence';

console.log('Testing Prompt 146 two-way typing indicator & real presence header...');

// 1. Constants match spec (5s TTL, throttled outbound signal)
assert.equal(TYPING_TTL_MS, 5_000, 'Typing indicator TTL must be 5s');
assert.ok(
  TYPING_THROTTLE_MS >= 1_000 && TYPING_THROTTLE_MS <= 3_000,
  'Typing throttle must be between 1s and 3s'
);

const now = Date.parse('2027-01-02T12:00:10.000Z');

// 2. Honest typing signal behavior (no signal = no indicator)
assert.equal(isTypingSignalActive(null, 'customer', now), false);
assert.equal(isTypingSignalActive({}, 'customer', now), false);
assert.equal(isTypingSignalActive({}, 'staff', now), false);

// Explicit true within 5s -> active
assert.equal(
  isTypingSignalActive(
    {
      customerTyping: true,
      customerTypingAt: '2027-01-02T12:00:07.500Z',
    },
    'customer',
    now
  ),
  true,
  'Customer typing within 5s must be active'
);

// Expired after > 5s -> false
assert.equal(
  isTypingSignalActive(
    {
      customerTyping: true,
      customerTypingAt: '2027-01-02T12:00:04.000Z',
    },
    'customer',
    now
  ),
  false,
  'Customer typing older than 5s must expire cleanly'
);

// Explicit stop (false) -> false even if timestamp recent
assert.equal(
  isTypingSignalActive(
    {
      staffTyping: false,
      staffTypingAt: '2027-01-02T12:00:09.000Z',
    },
    'staff',
    now
  ),
  false,
  'Explicit stop signal must immediately clear typing'
);

// Cleared immediately when actor sends a message at or after typingAt
assert.equal(
  isTypingSignalActive(
    {
      customerTyping: true,
      customerTypingAt: '2027-01-02T12:00:07.000Z',
      messages: [
        {
          id: 'm1',
          sender: 'customer',
          text: 'দাম কত?',
          timestamp: '2027-01-02T12:00:08.000Z',
        },
      ],
    },
    'customer',
    now
  ),
  false,
  'Customer typing must clear immediately once customer message is sent'
);

// Staff typing unaffected by customer sending a message
assert.equal(
  isTypingSignalActive(
    {
      staffTyping: true,
      staffTypingAt: '2027-01-02T12:00:08.000Z',
      messages: [
        {
          id: 'm1',
          sender: 'customer',
          text: 'হ্যালো',
          timestamp: '2027-01-02T12:00:09.000Z',
        },
      ],
    },
    'staff',
    now
  ),
  true,
  'Staff typing remains active until staff sends or 5s elapses'
);

// 3. Precision expiry timer delay calculation
const nextDelay = getNextTypingExpiryDelayMs(
  [
    {
      customerTyping: true,
      customerTypingAt: '2027-01-02T12:00:08.000Z', // 3s remaining + 30ms buffer
    },
  ],
  now
);
assert.ok(nextDelay !== null && nextDelay >= 2900 && nextDelay <= 3200);
assert.equal(getNextTypingExpiryDelayMs([{ customerTyping: false }], now), null);

// 4. Merging typing fields favors newer timestamp & explicit false on tie
const merged = mergeTypingFields(
  {
    customerTyping: true,
    customerTypingAt: '2027-01-02T12:00:07.000Z',
    staffTyping: true,
    staffTypingAt: '2027-01-02T12:00:08.000Z',
  },
  {
    customerTyping: false,
    customerTypingAt: '2027-01-02T12:00:09.000Z',
    staffTyping: false,
    staffTypingAt: '2027-01-02T12:00:06.000Z', // older than prev staffTypingAt
  }
);
assert.equal(merged.customerTyping, false);
assert.equal(merged.staffTyping, true);

// 5. Thread header presence text: real lastSeen/active only, never fake
assert.equal(
  resolveThreadHeaderPresenceText({
    channel: 'website',
    lastSeenAt: '2027-01-02T11:58:30.000Z',
  }, now),
  'সক্রিয় এখন',
  'Active customer within 5 min must show সক্রিয় এখন'
);
const inactiveText = resolveThreadHeaderPresenceText(
  {
    channel: 'messenger',
    lastSeen: '2027-01-02T11:45:00.000Z',
  },
  now
);
assert.ok(
  inactiveText.startsWith('শেষ সক্রিয় ') && inactiveText.endsWith(' আগে'),
  `Expected শেষ সক্রিয় ... আগে, got: ${inactiveText}`
);
assert.equal(
  resolveThreadHeaderPresenceText({ channel: 'whatsapp' }, now),
  '',
  'Missing presence signal must return empty string (never fake)'
);

// 6. UI & API wiring checks
const inboxRowSrc = fs.readFileSync('src/components/admin/chatbot/InboxSortAndRowPrimitives.tsx', 'utf8');
assert.ok(inboxRowSrc.includes('isCustomerTyping'), 'Inbox row must accept isCustomerTyping prop');
assert.ok(inboxRowSrc.includes('লিখছেন...'), 'Inbox row must render লিখছেন... when typing');

const panelSrc = fs.readFileSync('src/components/admin/chatbot/ChatBotConversationsPanel.tsx', 'utf8');
assert.ok(panelSrc.includes('chat-header-presence-line'), 'Thread header must render presence line');
assert.ok(panelSrc.includes('admin-customer-typing-indicator'), 'Thread panel must render customer typing dots');
assert.ok(panelSrc.includes('sendStaffTypingSignal'), 'Composer must emit throttled staff typing signal');

const sfSrc = fs.readFileSync('src/components/CustomerFloatingChat.tsx', 'utf8');
assert.ok(sfSrc.includes('storefront-typing-indicator'), 'Storefront chat must render typing indicator');
assert.ok(sfSrc.includes('সাপোর্ট টিম লিখছেন...'), 'Storefront must distinguish staff typing label');
assert.ok(sfSrc.includes('sendCustomerTypingSignal'), 'Storefront input must emit customer typing signal');

const apiSrc = fs.readFileSync('src/lib/chatBotApiClient.ts', 'utf8');
assert.ok(apiSrc.includes('/typing'), 'API client must post typing signals');

console.log('✅ Prompt 146 two-way typing & real presence tests PASSED');
