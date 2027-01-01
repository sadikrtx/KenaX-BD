import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { ChatBotConversation, ChatBotMessage } from '../src/types';
import {
  extractFreshRecentThreads,
  getInboxFreshnessNotice,
  getMessageStableDedupeKey,
  mergeFreshMessagesNewestWins,
  mergeFreshThreadsIntoInbox,
} from '../src/lib/inboxFreshMerge.ts';
import { mergeDuplicateCustomerThreads } from '../src/lib/chatBotUnifiedSync.ts';
import { resolveConversationChannel } from '../src/lib/chatBotChannelHelpers.ts';

function readText(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
}

function makeConv(overrides: Partial<ChatBotConversation> & { id: string }): ChatBotConversation {
  return {
    visitorIp: '103.10.20.1',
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
  // 1. Current Worker payload { ok, version, env, pics, posts } honestly has NO threads array
  const currentWorkerPayload = {
    ok: true,
    version: 'v28',
    env: 'test',
    pics: { 'psid-1': 'https://cdn.example.com/p1.jpg' },
    posts: {},
  };
  const emptyExtracted = extractFreshRecentThreads(currentWorkerPayload);
  assert.equal(emptyExtracted.hasRecentThreadsField, false);
  assert.equal(emptyExtracted.matchedKey, null);
  assert.equal(emptyExtracted.threads.length, 0);

  // 2. Payload extraction accepts all supported keys: recentThreads, threads, recentConversations, conversations, items
  for (const key of ['recentThreads', 'threads', 'recentConversations', 'conversations', 'items'] as const) {
    const res = extractFreshRecentThreads({
      ok: true,
      [key]: [
        {
          id: `messenger-test-${key}`,
          channel: 'messenger',
          messengerPsid: 'psid-100',
          customerName: 'রিফাত আহমেদ',
          profilePictureUrl: 'https://cdn.example.com/rifat.jpg',
          updatedAt: '2027-01-01T02:00:00.000Z',
          messages: [
            {
              mid: `mid-${key}-1`,
              sender: 'customer',
              text: 'আপনাদের জনপ্রিয় পণ্যগুলো দেখান',
              timestamp: '2027-01-01T01:59:50.000Z',
            },
            {
              mid: `mid-${key}-2`,
              sender: 'assistant',
              text: 'এখানে আমাদের জনপ্রিয় পণ্যগুলো:',
              timestamp: '2027-01-01T02:00:00.000Z',
              sourceBot: 'xadik_ai',
              sourceBotLabel: 'XADIK AI',
              productCards: [
                { id: 'prod-1', name: 'Smart Watch Pro', price: 1490, image: 'https://cdn.example.com/w.jpg' },
              ],
            },
          ],
        },
      ],
    });
    assert.equal(res.hasRecentThreadsField, true, `key=${key} must be recognized`);
    assert.equal(res.matchedKey, key);
    assert.equal(res.threads.length, 1);
    assert.equal(res.threads[0].messages.length, 2);
    assert.equal(res.threads[0].messages[1].sender, 'bot');
    assert.equal(res.threads[0].messages[1].productCards?.length, 1);
    assert.equal(res.threads[0].messages[1].externalMessageId, `mid-${key}-2`);
  }

  // 3. Newest-wins merge: fresh Messenger thread absent from cache jumps to top, preserves cached history
  const oldWebsite = makeConv({
    id: 'sf-conv-old',
    channel: 'website',
    customerName: 'ওয়েব ক্রেতা',
    customerPhone: '01711111111',
    updatedAt: '2027-01-01T01:00:00.000Z',
    messages: [
      { id: 'w-1', sender: 'customer', text: 'হ্যালো', timestamp: '2027-01-01T01:00:00.000Z' },
    ],
  });
  const freshMessenger = makeConv({
    id: 'messenger-psid-200',
    channel: 'messenger',
    messengerPsid: 'psid-200',
    customerName: 'সুমাইয়া',
    profilePictureUrl: 'https://cdn.example.com/sumaiya.jpg',
    updatedAt: '2027-01-01T02:10:00.000Z',
    messages: [
      {
        id: 'm-1',
        externalMessageId: 'mid.customer.1',
        sender: 'customer',
        text: 'আপনাদের জনপ্রিয় পণ্যগুলো দেখান',
        timestamp: '2027-01-01T02:09:50.000Z',
      },
      {
        id: 'm-2',
        externalMessageId: 'mid.bot.1',
        sender: 'bot',
        text: 'আমাদের সেরা পণ্যগুলো নিচে দেওয়া হলো',
        timestamp: '2027-01-01T02:10:00.000Z',
        sourceBot: 'xadik_ai',
        sourceBotLabel: 'XADIK AI',
        productCards: [{ id: 'p-9', name: 'Wireless Earbuds', price: 990 }],
      },
    ],
  });
  const merged1 = mergeFreshThreadsIntoInbox([oldWebsite], [freshMessenger]);
  assert.equal(merged1.items.length, 2, 'cached history must be preserved');
  assert.equal(merged1.items[0].id, 'messenger-psid-200', 'newer Messenger thread must sort first');
  assert.equal(merged1.addedThreadCount, 1);
  assert.equal(resolveConversationChannel(merged1.items[0]), 'messenger');
  assert.notEqual(resolveConversationChannel(merged1.items[0]), 'comments');
  assert.equal(merged1.items[0].messages[1].productCards?.[0]?.name, 'Wireless Earbuds');

  // 4. Repeated merges/reloads strictly dedupe by externalMessageId/mid, eventId, id, fallback
  const merged2 = mergeFreshThreadsIntoInbox(merged1.items, [freshMessenger]);
  assert.equal(merged2.items.length, 2);
  assert.equal(merged2.items[0].messages.length, 2, 're-merging same mid must not duplicate');

  const kExt = getMessageStableDedupeKey('c1', {
    id: 'temp-1',
    externalMessageId: 'mid.abc',
    sender: 'customer',
    text: 'hi',
    timestamp: '2027-01-01T02:00:00.000Z',
  });
  const kMid = getMessageStableDedupeKey('c1', {
    id: 'real-9',
    sender: 'customer',
    text: 'hi',
    timestamp: '2027-01-01T02:00:00.000Z',
    mid: 'mid.abc',
  } as ChatBotMessage & { mid: string });
  assert.equal(kExt, kMid, 'mid and externalMessageId must map to identical dedupe key');

  const kEvt = getMessageStableDedupeKey('c1', {
    id: 'temp-2',
    sender: 'bot',
    text: 'reply',
    timestamp: '2027-01-01T02:01:00.000Z',
    eventId: 'evt-77',
  } as ChatBotMessage & { eventId: string });
  assert.ok(kEvt.startsWith('evt:c1:evt-77'));

  const kFb1 = getMessageStableDedupeKey('c1', {
    id: 'temp-3',
    sender: 'customer',
    text: '  Hello   World ',
    timestamp: '2027-01-01T02:02:00.000Z',
  });
  const kFb2 = getMessageStableDedupeKey('c1', {
    id: 'optimistic-9',
    sender: 'customer',
    text: 'hello world',
    timestamp: '2027-01-01T02:02:00.000Z',
  });
  assert.equal(kFb1, kFb2, 'optimistic ids must fall back to normalized content key');

  // 5. Soft dedupe upgrades optimistic message while preserving product cards & AI labels
  const msgUpgrade = mergeFreshMessagesNewestWins(
    [
      {
        id: 'temp-bot-1',
        sender: 'bot',
        text: 'আমাদের সেরা পণ্য',
        timestamp: '2027-01-01T02:10:00.000Z',
      },
    ],
    [
      {
        id: 'srv-bot-1',
        externalMessageId: 'mid.bot.99',
        sender: 'bot',
        text: 'আমাদের সেরা পণ্য',
        timestamp: '2027-01-01T02:10:03.000Z',
        sourceBot: 'xadik_ai',
        sourceBotLabel: 'XADIK AI',
        productCards: [{ id: 'p-1', name: 'Power Bank', price: 1250 }],
      },
    ],
    'messenger-psid-200'
  );
  assert.equal(msgUpgrade.messages.length, 1);
  assert.equal(msgUpgrade.messages[0].id, 'srv-bot-1');
  assert.equal(msgUpgrade.messages[0].sourceBotLabel, 'XADIK AI');
  assert.equal(msgUpgrade.messages[0].productCards?.[0]?.id, 'p-1');

  // 6. Strict channel identity: same phone on Website and Messenger NEVER merge!
  const samePhoneWeb = makeConv({
    id: 'sf-conv-same-phone',
    channel: 'website',
    customerName: 'নাহিদ',
    customerPhone: '01812345678',
    updatedAt: '2027-01-01T01:00:00.000Z',
    messages: [{ id: 'sw-1', sender: 'customer', text: 'ওয়েব মেসেজ', timestamp: '2027-01-01T01:00:00.000Z' }],
  });
  const samePhoneMsgr = makeConv({
    id: 'messenger-psid-same-phone',
    channel: 'messenger',
    messengerPsid: 'psid-same-phone',
    customerName: 'নাহিদ',
    customerPhone: '01812345678',
    updatedAt: '2027-01-01T02:00:00.000Z',
    messages: [{ id: 'sm-1', sender: 'customer', text: 'মেসেঞ্জার মেসেজ', timestamp: '2027-01-01T02:00:00.000Z' }],
  });
  const afterFreshMerge = mergeFreshThreadsIntoInbox([samePhoneWeb], [samePhoneMsgr]);
  assert.equal(afterFreshMerge.items.length, 2, 'Messenger must never merge into Website');
  const afterDupMerge = mergeDuplicateCustomerThreads(afterFreshMerge.items);
  assert.equal(afterDupMerge.length, 2, 'mergeDuplicateCustomerThreads must preserve channel identity');

  // 7. Honest unread rules: AI reply alone does NOT create unread; new customer message DOES
  const readThread = makeConv({
    id: 'messenger-psid-read',
    channel: 'messenger',
    messengerPsid: 'psid-read',
    unreadCount: 0,
    updatedAt: '2027-01-01T02:00:00.000Z',
    messages: [
      { id: 'r-1', externalMessageId: 'mid.r1', sender: 'customer', text: 'দাম কত?', timestamp: '2027-01-01T02:00:00.000Z' },
    ],
  });
  const aiReplyOnly = makeConv({
    id: 'messenger-psid-read',
    channel: 'messenger',
    messengerPsid: 'psid-read',
    unreadCount: 0,
    updatedAt: '2027-01-01T02:00:10.000Z',
    messages: [
      { id: 'r-1', externalMessageId: 'mid.r1', sender: 'customer', text: 'দাম কত?', timestamp: '2027-01-01T02:00:00.000Z' },
      { id: 'r-2', externalMessageId: 'mid.r2', sender: 'bot', text: 'দাম ১২০০ টাকা।', timestamp: '2027-01-01T02:00:10.000Z' },
    ],
  });
  const afterAi = mergeFreshThreadsIntoInbox([readThread], [aiReplyOnly]);
  assert.equal(afterAi.items[0].unreadCount, 0, 'AI reply alone must not create unread');

  const newCustomerMsg = makeConv({
    id: 'messenger-psid-read',
    channel: 'messenger',
    messengerPsid: 'psid-read',
    updatedAt: '2027-01-01T02:01:00.000Z',
    messages: [
      { id: 'r-1', externalMessageId: 'mid.r1', sender: 'customer', text: 'দাম কত?', timestamp: '2027-01-01T02:00:00.000Z' },
      { id: 'r-2', externalMessageId: 'mid.r2', sender: 'bot', text: 'দাম ১২০০ টাকা।', timestamp: '2027-01-01T02:00:10.000Z' },
      { id: 'r-3', externalMessageId: 'mid.r3', sender: 'customer', text: 'ডেলিভারি কত?', timestamp: '2027-01-01T02:01:00.000Z' },
    ],
  });
  const afterCustomer = mergeFreshThreadsIntoInbox(afterAi.items, [newCustomerMsg]);
  assert.equal(afterCustomer.items[0].unreadCount, 1, 'new customer message must increment unread');

  // 8. Quiet honest Bangla degraded notices — zero raw English leaks
  const healthy = getInboxFreshnessNotice({
    adminAuthFailed: false,
    freshPayloadOk: true,
    freshHasThreadsField: true,
    freshMatchedKey: 'recentThreads',
    consecutiveFailures: 0,
    lastSuccessAt: Date.now(),
    lastAttemptAt: Date.now(),
  });
  assert.equal(healthy.show, false);

  const checkingSlow = getInboxFreshnessNotice(
    {
      adminAuthFailed: true,
      freshPayloadOk: false,
      freshHasThreadsField: false,
      freshMatchedKey: null,
      consecutiveFailures: 0,
      lastSuccessAt: 0,
      lastAttemptAt: 1000,
      checkInFlight: true,
      checkStartedAt: 1000,
    },
    3200
  );
  assert.equal(checkingSlow.show, true);
  assert.equal(checkingSlow.tone, 'muted');
  assert.equal(checkingSlow.text, 'সংযোগ যাচাই হচ্ছে…');
  assert.doesNotMatch(checkingSlow.text, /missing_bearer|unauthorized|401|403/i);

  const authFallbackNoThreads = getInboxFreshnessNotice({
    adminAuthFailed: true,
    freshPayloadOk: true,
    freshHasThreadsField: false,
    freshMatchedKey: null,
    consecutiveFailures: 0,
    lastSuccessAt: Date.now(),
    lastAttemptAt: Date.now(),
    checkInFlight: false,
  });
  assert.equal(authFallbackNoThreads.show, true);
  assert.equal(authFallbackNoThreads.tone, 'warning');
  assert.equal(authFallbackNoThreads.text, 'নতুন মেসেজ আনতে দেরি হচ্ছে');
  assert.doesNotMatch(authFallbackNoThreads.text, /missing_bearer|unauthorized|401|403/i);

  const delayed = getInboxFreshnessNotice({
    adminAuthFailed: false,
    freshPayloadOk: false,
    freshHasThreadsField: false,
    freshMatchedKey: null,
    consecutiveFailures: 2,
    lastSuccessAt: 0,
    lastAttemptAt: Date.now(),
  });
  assert.equal(delayed.show, true);
  assert.equal(delayed.tone, 'warning');
  assert.equal(delayed.text, 'নতুন মেসেজ আনতে দেরি হচ্ছে');
  assert.doesNotMatch(delayed.text, /missing_bearer|unauthorized|401|403/i);

  // 9. Static wiring checks
  const apiClientSrc = readText('src/lib/chatBotApiClient.ts');
  assert.match(apiClientSrc, /PROFILE_PIC_MAP_CACHE_KEY\s*=\s*'kenax_profile_pic_map_v5'/);
  assert.match(apiClientSrc, /FRESH_MAP_THROTTLE_MS\s*=\s*10_000/);
  assert.match(apiClientSrc, /extractFreshRecentThreads/);
  assert.match(apiClientSrc, /mergeFreshThreadsIntoInbox/);
  assert.doesNotMatch(apiClientSrc, /graph\.facebook\.com/i);

  const panelSrc = readText('src/components/admin/chatbot/ChatBotConversationsPanel.tsx');
  assert.match(panelSrc, /12_000/);
  assert.match(panelSrc, /visibilitychange/);
  assert.match(panelSrc, /loadInFlightRef/);
  assert.match(panelSrc, /inbox-freshness-notice/);
  assert.match(panelSrc, /mergeFreshMessagesNewestWins/);
  assert.match(panelSrc, /নতুন মেসেজ ↓/);

  // 10. Quick replies untouched (৮০ টাকা / ১৩০ টাকা)
  const quickRepliesSrc = readText('src/lib/chatQuickReplies.ts');
  assert.match(quickRepliesSrc, /৮০ টাকা/);
  assert.match(quickRepliesSrc, /১৩০ টাকা/);

  console.log('Prompt 115 inbox freshness & Messenger merge tests PASSED');
}

run();
