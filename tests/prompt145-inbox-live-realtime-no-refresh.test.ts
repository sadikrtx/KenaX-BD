import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  getLivePollDelayMs,
  mergeThreadMessagesLive,
  resolveInboxLiveIndicator,
  shouldAutoLoadOlderOnScroll,
} from '../src/lib/inboxLiveSyncHelpers';

console.log('Testing Prompt 145 live realtime inbox sync, indicator & dedupe...');

// 1. Honest live indicator states
assert.equal(
  resolveInboxLiveIndicator({
    isOnline: false,
    hasSyncedOnce: true,
    isCatchingUp: false,
    consecutiveErrors: 0,
  }).label,
  'সংযোগ হচ্ছে',
  'Offline must show সংযোগ হচ্ছে (never fake লাইভ)'
);
assert.equal(
  resolveInboxLiveIndicator({
    isOnline: true,
    hasSyncedOnce: true,
    isCatchingUp: false,
    consecutiveErrors: 2,
  }).label,
  'সংযোগ হচ্ছে',
  'Consecutive sync errors must show সংযোগ হচ্ছে'
);
assert.equal(
  resolveInboxLiveIndicator({
    isOnline: true,
    hasSyncedOnce: true,
    isCatchingUp: true,
    consecutiveErrors: 0,
  }).label,
  'সংযোগ হচ্ছে',
  'Catching up after tab wake/reconnect must show সংযোগ হচ্ছে'
);
assert.equal(
  resolveInboxLiveIndicator({
    isOnline: true,
    hasSyncedOnce: false,
    isCatchingUp: false,
    consecutiveErrors: 0,
    waListenerLive: false,
  }).label,
  'সংযোগ হচ্ছে',
  'Before first sync completes, indicator must show সংযোগ হচ্ছে'
);
assert.equal(
  resolveInboxLiveIndicator({
    isOnline: true,
    hasSyncedOnce: true,
    isCatchingUp: false,
    consecutiveErrors: 0,
  }).label,
  'লাইভ',
  'Healthy online synced state must show লাইভ'
);

// 2. Adaptive poll delay & backoff
assert.equal(getLivePollDelayMs({ hidden: true, online: true, consecutiveErrors: 0 }), null);
assert.equal(getLivePollDelayMs({ hidden: false, online: false, consecutiveErrors: 0 }), null);
assert.equal(getLivePollDelayMs({ hidden: false, online: true, consecutiveErrors: 0 }), 3_000);
assert.equal(getLivePollDelayMs({ hidden: false, online: true, consecutiveErrors: 1 }), 6_000);
assert.equal(getLivePollDelayMs({ hidden: false, online: true, consecutiveErrors: 2 }), 12_000);
assert.equal(getLivePollDelayMs({ hidden: false, online: true, consecutiveErrors: 5 }), 20_000);

// 3. Idempotent messageId dedupe + monotonic delivery/seen upgrade
const existing = [
  { id: 'm1', sender: 'customer', text: 'Hi', timestamp: '2027-01-02T10:00:00Z' },
  {
    id: 'm2',
    sender: 'staff',
    text: 'Hello!',
    timestamp: '2027-01-02T10:00:10Z',
    deliveryStatus: 'seen',
    seenAt: '2027-01-02T10:00:12Z',
  },
  {
    id: 'm3',
    sender: 'staff',
    text: 'Retry me',
    timestamp: '2027-01-02T10:00:20Z',
    deliveryStatus: 'failed',
  },
];
const incoming = [
  // Duplicate m1
  { id: 'm1', sender: 'customer', text: 'Hi', timestamp: '2027-01-02T10:00:00Z' },
  // Stale status on m2 must NOT regress seen -> sent
  { id: 'm2', sender: 'staff', text: 'Hello!', timestamp: '2027-01-02T10:00:10Z', deliveryStatus: 'sent' },
  // Retry success on m3 must upgrade failed -> delivered
  { id: 'm3', sender: 'staff', text: 'Retry me', timestamp: '2027-01-02T10:00:20Z', deliveryStatus: 'delivered' },
  // Brand new live message
  { id: 'm4', sender: 'customer', text: 'Price?', timestamp: '2027-01-02T10:00:30Z' },
];
const merged = mergeThreadMessagesLive(existing as any[], incoming as any[]);
assert.equal(merged.length, 4, 'Duplicates must be collapsed by messageId');
assert.equal((merged[1] as any).deliveryStatus, 'seen', 'Seen status must never regress to sent');
assert.equal((merged[2] as any).deliveryStatus, 'delivered', 'Retry failed->delivered must upgrade');
assert.equal(merged[3].id, 'm4', 'New message must append chronologically');

// 4. Scroll-up older history threshold
assert.equal(shouldAutoLoadOlderOnScroll(0, 60, 64), true);
assert.equal(shouldAutoLoadOlderOnScroll(64, 12, 64), true);
assert.equal(shouldAutoLoadOlderOnScroll(120, 60, 64), false);
assert.equal(shouldAutoLoadOlderOnScroll(0, 0, 64), false);

// 5. Static wiring invariants
const panelSrc = fs.readFileSync('src/components/admin/chatbot/ChatBotConversationsPanel.tsx', 'utf8');
for (const token of [
  'inbox-live-indicator',
  'data-live-state={liveIndicator.state}',
  'fetchSingleChatBotConversation',
  'mergeThreadMessagesLive',
  'shouldAutoLoadOlderOnScroll',
  'scrollRestoreRef',
  "addEventListener('online'",
  "addEventListener('offline'",
  "addEventListener('visibilitychange'",
  "removeEventListener('online'",
  "removeEventListener('offline'",
  "removeEventListener('visibilitychange'",
  'chat-new-message-jump-btn',
  'নতুন মেসেজ ↓',
  'composer-ai-locked-bar',
]) {
  assert.ok(panelSrc.includes(token), `Missing required token in ChatBotConversationsPanel: ${token}`);
}

const apiSrc = fs.readFileSync('src/lib/chatBotApiClient.ts', 'utf8');
assert.ok(
  apiSrc.includes('export async function fetchSingleChatBotConversation') &&
    apiSrc.includes('staffAuthedBackendFetch(\n    `/api/admin/chatbot/conversations/${encodeURIComponent(conversationId)}`'),
  'fetchSingleChatBotConversation must use staffAuthedBackendFetch for automatic fresh token retry'
);

console.log('Prompt 145 tests passed!');
