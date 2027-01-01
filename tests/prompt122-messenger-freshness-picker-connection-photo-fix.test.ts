import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  extractFreshRecentThreads,
  getInboxFreshnessNotice,
  INBOX_CHECKING_NOTICE_DELAY_MS,
  mergeFreshThreadsIntoInbox,
} from '../src/lib/inboxFreshMerge.ts';
import type { ChatBotConversation } from '../src/types';

function readText(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
}

function makeConv(overrides: Partial<ChatBotConversation> & { id: string }): ChatBotConversation {
  return {
    visitorIp: 'unknown',
    botId: 'xadik_ai',
    botName: 'XADIK AI',
    outcome: 'inquiry',
    humanTakeover: false,
    sessionMemory: {},
    createdAt: '2027-01-01T00:00:00.000Z',
    updatedAt: '2027-01-01T00:00:00.000Z',
    unreadCount: 0,
    messages: [],
    ...overrides,
  };
}

function run() {
  // === A) Messenger admin freshness ===
  const staleMessenger = makeConv({
    id: 'messenger-psid-sadikul',
    channel: 'messenger',
    messengerPsid: 'psid-sadikul',
    customerName: 'Sadikul Islam',
    updatedAt: '2027-01-01T01:06:00.000Z',
    messages: [
      {
        id: 'old-1',
        externalMessageId: 'mid.old.1',
        sender: 'customer',
        text: 'পুরোনো মেসেজ',
        timestamp: '2027-01-01T01:06:00.000Z',
      },
    ],
  });

  // Live Worker response with today's 3:40-4:31 PM messages & AI reply merges cleanly
  const freshExtracted = extractFreshRecentThreads({
    ok: true,
    recentThreads: [
      {
        id: 'messenger-psid-sadikul',
        channel: 'messenger',
        messengerPsid: 'psid-sadikul',
        customerName: 'Sadikul Islam',
        updatedAt: '2027-01-01T10:31:00.000Z',
        messages: [
          {
            mid: 'mid.new.cust.1',
            sender: 'customer',
            text: 'আজকের নতুন মেসেজ',
            timestamp: '2027-01-01T10:25:00.000Z',
          },
          {
            mid: 'mid.new.ai.1',
            sender: 'assistant',
            text: 'জ্বী ভাই, আমাদের কালেকশন দেখুন',
            timestamp: '2027-01-01T10:31:00.000Z',
            sourceBot: 'xadik_ai',
            sourceBotLabel: 'XADIK AI',
            productCards: [{ id: 'p-1', name: 'Watch Pro', price: 1490 }],
          },
        ],
      },
    ],
  });
  assert.equal(freshExtracted.hasRecentThreadsField, true);
  const merged = mergeFreshThreadsIntoInbox([staleMessenger], freshExtracted.threads);
  assert.equal(merged.items.length, 1);
  assert.equal(merged.items[0].messages.length, 3, 'cache history preserved + fresh messages appended');
  assert.equal(merged.items[0].messages[2].externalMessageId, 'mid.new.ai.1');
  assert.equal(merged.items[0].messages[2].sourceBotLabel, 'XADIK AI');
  assert.equal(merged.items[0].messages[2].productCards?.length, 1);
  assert.equal(merged.items[0].unreadCount, 1, 'only genuinely new customer message increments unread');

  // Re-merging identical payload strictly dedupes
  const reMerged = mergeFreshThreadsIntoInbox(merged.items, freshExtracted.threads);
  assert.equal(reMerged.items[0].messages.length, 3);

  // Worker current payload gap verified honestly (no fake threads invented)
  const workerOnlyPics = extractFreshRecentThreads({
    ok: true,
    version: 'v31',
    env: 'test',
    pics: { 'psid-sadikul': 'https://cdn.example/pic.jpg' },
    posts: {},
  });
  assert.equal(workerOnlyPics.hasRecentThreadsField, false);
  assert.equal(workerOnlyPics.threads.length, 0);

  const apiClientSrc = readText('src/lib/chatBotApiClient.ts');
  assert.match(apiClientSrc, /INBOX_FRESHNESS_UPDATED_EVENT/);
  assert.match(apiClientSrc, /awaitRefresh/);
  assert.match(apiClientSrc, /readCachedInboxSnapshot/);
  assert.doesNotMatch(apiClientSrc, /graph\.facebook\.com/i);

  const panelSrc = readText('src/components/admin/chatbot/ChatBotConversationsPanel.tsx');
  assert.match(panelSrc, /pendingFreshReloadRef/);
  assert.match(panelSrc, /INBOX_FRESHNESS_UPDATED_EVENT/);
  assert.match(panelSrc, /INBOX_CHECKING_NOTICE_DELAY_MS/);
  assert.match(panelSrc, /data-testid="inbox-freshness-retry"/);
  assert.match(panelSrc, /12_000/);

  // === B) Reaction picker + badge popover portal & viewport clamping ===
  const primSrc = readText('src/components/chat/MessageInteractionPrimitives.tsx');
  assert.match(primSrc, /createPortal/);
  assert.match(primSrc, /computeFloatingPosition/);
  assert.match(primSrc, /VIEWPORT_MARGIN_PX = 8/);
  assert.match(primSrc, /position: 'fixed'/);
  assert.match(primSrc, /z-\[9999\]/);
  assert.match(primSrc, /w-10 h-10 min-w-\[40px\] min-h-\[40px\]/, 'all 6 emoji targets must be >=40px');
  assert.match(primSrc, /window\.addEventListener\('scroll'/);
  assert.match(primSrc, /window\.addEventListener\('resize'/);
  assert.match(primSrc, /select-none/);
  assert.match(primSrc, /-webkit-touch-callout:none/);
  assert.match(primSrc, /data-testid="message-reaction-picker"/);
  assert.match(primSrc, /data-testid="message-reaction-popover"/);

  const commentReactSrc = readText('src/components/admin/chatbot/CommentReactions.tsx');
  assert.match(commentReactSrc, /createPortal/);
  assert.match(commentReactSrc, /position: 'fixed'/);
  assert.match(commentReactSrc, /w-10 h-10 min-w-\[40px\] min-h-\[40px\]/);

  // === C) Connection-checking indicator honest + self-clearing ===
  assert.equal(INBOX_CHECKING_NOTICE_DELAY_MS, 2000);
  // Fast in-flight poll (<2s): NO flicker
  const fastCheck = getInboxFreshnessNotice(
    {
      adminAuthFailed: false,
      freshPayloadOk: false,
      freshHasThreadsField: false,
      freshMatchedKey: null,
      consecutiveFailures: 0,
      lastSuccessAt: 0,
      lastAttemptAt: 10_000,
      checkInFlight: true,
      checkStartedAt: 10_000,
    },
    11_500
  );
  assert.equal(fastCheck.show, false, 'fast poll under 2s must not flicker checking indicator');

  // Slow in-flight poll (>=2s): shows checking indicator
  const slowCheck = getInboxFreshnessNotice(
    {
      adminAuthFailed: false,
      freshPayloadOk: false,
      freshHasThreadsField: false,
      freshMatchedKey: null,
      consecutiveFailures: 0,
      lastSuccessAt: 0,
      lastAttemptAt: 10_000,
      checkInFlight: true,
      checkStartedAt: 10_000,
    },
    12_100
  );
  assert.equal(slowCheck.show, true);
  assert.equal(slowCheck.tone, 'muted');
  assert.equal(slowCheck.text, 'সংযোগ যাচাই হচ্ছে…');

  // Settled healthy state: clears immediately, no persistent banner
  const settledOk = getInboxFreshnessNotice(
    {
      adminAuthFailed: false,
      freshPayloadOk: true,
      freshHasThreadsField: true,
      freshMatchedKey: 'recentThreads',
      consecutiveFailures: 0,
      lastSuccessAt: 12_200,
      lastAttemptAt: 10_000,
      checkInFlight: false,
      checkStartedAt: 0,
      lastSettledAt: 12_200,
    },
    15_000
  );
  assert.equal(settledOk.show, false);

  // Settled auth-fail with no threads payload: honest delayed warning (NEVER stuck checking)
  const settledNoThreads = getInboxFreshnessNotice(
    {
      adminAuthFailed: true,
      freshPayloadOk: true,
      freshHasThreadsField: false,
      freshMatchedKey: null,
      consecutiveFailures: 0,
      lastSuccessAt: 12_200,
      lastAttemptAt: 10_000,
      checkInFlight: false,
      checkStartedAt: 0,
      lastSettledAt: 12_200,
    },
    15_000
  );
  assert.equal(settledNoThreads.show, true);
  assert.equal(settledNoThreads.tone, 'warning');
  assert.equal(settledNoThreads.text, 'নতুন মেসেজ আনতে দেরি হচ্ছে');
  assert.doesNotMatch(settledNoThreads.text, /missing_bearer|unauthorized|offline|401|403/i);

  // Single transient failure: does NOT show warning banner
  const oneFailure = getInboxFreshnessNotice(
    {
      adminAuthFailed: false,
      freshPayloadOk: false,
      freshHasThreadsField: true,
      freshMatchedKey: 'recentThreads',
      consecutiveFailures: 1,
      lastSuccessAt: 10_000,
      lastAttemptAt: 12_000,
      checkInFlight: false,
    },
    13_000
  );
  assert.equal(oneFailure.show, false);

  // >=2 consecutive failures: shows quiet warning
  const twoFailures = getInboxFreshnessNotice(
    {
      adminAuthFailed: false,
      freshPayloadOk: false,
      freshHasThreadsField: true,
      freshMatchedKey: 'recentThreads',
      consecutiveFailures: 2,
      lastSuccessAt: 10_000,
      lastAttemptAt: 12_000,
      checkInFlight: false,
    },
    13_000
  );
  assert.equal(twoFailures.show, true);
  assert.equal(twoFailures.tone, 'warning');
  assert.equal(twoFailures.text, 'নতুন মেসেজ আনতে দেরি হচ্ছে');

  // === D) Photo thumbnail, composer preview & lightbox unclipped ===
  const mediaSrc = readText('src/components/admin/chatbot/ChatMediaAttachments.tsx');
  assert.match(mediaSrc, /createPortal/);
  assert.match(mediaSrc, /object-contain/);
  assert.doesNotMatch(mediaSrc, /aspect-\[4\/3\]/, 'single chat photo must not force 4:3 crop');
  assert.doesNotMatch(mediaSrc, /w-full h-full object-cover/, 'chat photo thumbnail must not crop via object-cover');
  assert.match(mediaSrc, /max-h-\[360px\]/);
  assert.match(mediaSrc, /max-w-\[min\(280px,72vw\)\]/);
  assert.match(mediaSrc, /max-h-\[calc\(100dvh-140px\)\]/);
  assert.match(mediaSrc, /z-\[9999\]/);

  // Composer pending photo previews uncropped
  assert.match(panelSrc, /h-14 min-w-\[48px\] max-w-\[120px\].*object-contain|object-contain/s);
  const commentThreadSrc = readText('src/components/admin/chatbot/CommentCardThread.tsx');
  assert.match(commentThreadSrc, /h-14 min-w-\[48px\] max-w-\[120px\]/);
  assert.match(commentThreadSrc, /object-contain/);

  // Preserve 119/120 product card intact (no price returned, cart icon present)
  const cardSrc = readText('src/components/chat/ChatProductCardRow.tsx');
  assert.match(cardSrc, /ইন স্টক/);
  assert.match(cardSrc, /কার্টে যোগ করুন/);
  assert.doesNotMatch(cardSrc, /৳/);

  console.log('Prompt 122 freshness, picker portal, connection indicator & photo clipping tests PASSED');
}

run();
