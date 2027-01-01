import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { ChatBotConversation, ChatBotMessage } from '../src/types';
import {
  addUnifiedStaffReply,
  CHATBOT_CONVS_STORAGE_KEY,
  dedupeConversationMessages,
  mergeConversationsWithUnified,
  updateUnifiedStaffMessageDelivery,
} from '../src/lib/chatBotUnifiedSync.ts';
import {
  HttpStatusError,
  releaseConversationToBot,
  sendStaffHumanReply,
  STAFF_REPLY_TIMEOUT_MS,
  takeoverConversation,
} from '../src/lib/chatBotApiClient.ts';
import {
  formatAdminTakeoverCountdownLabelBn,
  resolveAdminTakeoverCountdown,
} from '../src/lib/chatAutoHandover.ts';
import {
  mergeMessageReceiptFields,
  resolveOutgoingMessageStatus,
} from '../src/lib/chatMessageInteractions.ts';

function readText(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
}

function setupMockWindow() {
  const store = new Map<string, string>();
  const mockWin = {
    location: {
      origin: 'https://gen-lang-client-0077501500.web.app',
      hostname: 'gen-lang-client-0077501500.web.app',
    },
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
      clear: () => store.clear(),
    },
    dispatchEvent: () => true,
    addEventListener: () => {},
    removeEventListener: () => {},
    setTimeout,
    clearTimeout,
  };
  (globalThis as Record<string, unknown>).window = mockWin;
  (globalThis as Record<string, unknown>).localStorage = mockWin.localStorage;
  return store;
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
    createdAt: '2027-01-01T10:00:00.000Z',
    updatedAt: '2027-01-01T10:00:00.000Z',
    unreadCount: 0,
    messages: [],
    ...overrides,
  };
}

async function run() {
  setupMockWindow();

  // =========================================================================
  // 1. UI Rebuild Checks: Sticky header, Full-width Search, Wrapping 6 Filter Chips, Unread styling
  // =========================================================================
  const panelSrc = readText('src/components/admin/chatbot/ChatBotConversationsPanel.tsx');
  const rowPrimitivesSrc = readText('src/components/admin/chatbot/InboxSortAndRowPrimitives.tsx');
  const statusPrimitivesSrc = readText('src/components/chat/MessageInteractionPrimitives.tsx');

  // Sticky header + scrolled shadow attribute
  assert.match(panelSrc, /data-testid="inbox-sticky-header"/);
  assert.match(panelSrc, /data-scrolled=\{isInboxListScrolled \? 'true' : 'false'\}/);

  // Full-width search bar on its own dedicated row (NOT sharing flex row with InboxSortControl)
  assert.match(panelSrc, /data-testid="inbox-search-input"/);
  const searchBlockStart = panelSrc.indexOf('Row 2: Dedicated Full-Width Search Input');
  const channelBlockStart = panelSrc.indexOf('Row 3: 7-Icon Channel Strip');
  assert.ok(searchBlockStart > 0 && channelBlockStart > searchBlockStart);
  const searchSection = panelSrc.slice(searchBlockStart, channelBlockStart);
  assert.doesNotMatch(searchSection, /InboxSortControl/, 'Search row must stay 100% full width without Sort button sharing it');

  // All 6 filter chips rendered in a clean wrapping flex container (never hidden via overflow-x-auto)
  const filterBlockStart = panelSrc.indexOf('Row 4: Grouped Filter & Sort Panel');
  const scrollListStart = panelSrc.indexOf('Independently Scrollable List');
  assert.ok(filterBlockStart > 0 && scrollListStart > filterBlockStart);
  const filterSection = panelSrc.slice(filterBlockStart, scrollListStart);
  assert.match(filterSection, /InboxSortControl/);
  assert.match(filterSection, /flex flex-wrap items-center gap-1\.5/);
  assert.doesNotMatch(filterSection, /overflow-x-auto/, 'Filter chips must wrap cleanly with 100% visibility');
  assert.match(filterSection, /min-h-\[40px\] sm:min-h-\[30px\]/, 'Mobile tap targets >=40px');

  // Unread row clear visual prominence
  assert.match(rowPrimitivesSrc, /border-l-\[3px\] border-l-\[#B23A55\]/);
  assert.match(rowPrimitivesSrc, /bg-\[#FFF5F7\]/);

  // Retry UI & Bot Messenger failure indicator
  assert.match(statusPrimitivesSrc, /data-testid="message-retry-btn"/);
  assert.match(statusPrimitivesSrc, /আবার পাঠান/);
  assert.match(statusPrimitivesSrc, /Messenger-এ পৌঁছায়নি/);

  // =========================================================================
  // 2. Truthful Sent Status + Timeout (25s) + Failed Persistence + Retry Same ID
  // =========================================================================
  assert.ok(STAFF_REPLY_TIMEOUT_MS >= 25_000, 'Staff reply timeout must be >= 25s');

  const seedConv = makeConv({
    id: 'msgr-truthful-1',
    channel: 'messenger',
    messengerPsid: 'psid-truth-1',
    customerName: 'সাদিকুল ইসলাম',
    messages: [
      { id: 'c1', sender: 'customer', text: 'হ্যালো ভাই', timestamp: '2027-01-01T10:00:00.000Z' },
    ],
  });
  localStorage.setItem(
    CHATBOT_CONVS_STORAGE_KEY,
    JSON.stringify([seedConv])
  );

  const pendingStaff = addUnifiedStaffReply('msgr-truthful-1', 'জি বলুন ভাই', 'Tanvir', undefined, {
    messageId: 'staff-msg-100',
    timestamp: '2027-01-01T10:01:00.000Z',
    staffId: 'st-1',
  });
  assert.ok(pendingStaff, 'Optimistic staff message created');
  const addedMsg = pendingStaff.messages.find((m) => m.id === 'staff-msg-100')!;
  assert.equal(addedMsg.deliveryStatus, 'sending', 'MUST start as sending, NEVER fake sent');
  assert.notEqual(addedMsg.readStatus, 'read', 'MUST NEVER stamp fake readStatus=read');
  assert.deepEqual(
    resolveOutgoingMessageStatus(addedMsg, { channel: 'messenger', perspective: 'admin', conv: pendingStaff }),
    { state: 'sending' }
  );

  // Dedupe & merge must update receipt fields when status transitions sending -> failed -> sending -> sent
  const failedReceipt = mergeMessageReceiptFields(
    { deliveryStatus: 'sending' },
    { deliveryStatus: 'failed', deliveryError: 'HTTP 502' }
  );
  assert.equal(failedReceipt.deliveryStatus, 'failed');

  const retriedSendingReceipt = mergeMessageReceiptFields(
    { deliveryStatus: 'failed', deliveryError: 'HTTP 502' },
    { deliveryStatus: 'sending', deliveryError: '' }
  );
  assert.equal(retriedSendingReceipt.deliveryStatus, 'sending');

  const retriedSentReceipt = mergeMessageReceiptFields(
    { deliveryStatus: 'sending' },
    { deliveryStatus: 'sent' }
  );
  assert.equal(retriedSentReceipt.deliveryStatus, 'sent');

  // HTTP 200 with messengerSend.ok === false MUST throw and persist 'failed' locally
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          ok: true,
          messengerSend: { ok: false, error: 'Recipient unavailable' },
          conversation: {
            ...pendingStaff,
            humanTakeover: true,
            messages: [
              ...pendingStaff.messages.filter((m) => m.id !== 'staff-msg-100'),
              {
                id: 'staff-msg-100',
                sender: 'staff',
                senderType: 'staff',
                staffName: 'Tanvir',
                text: 'জি বলুন ভাই',
                timestamp: '2027-01-01T10:01:00.000Z',
                deliveryStatus: 'failed',
                messengerError: 'Recipient unavailable',
              } as ChatBotMessage,
            ],
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )) as typeof fetch;

    await assert.rejects(
      () =>
        sendStaffHumanReply('msgr-truthful-1', 'জি বলুন ভাই', {
          messageId: 'staff-msg-100',
          staffName: 'Tanvir',
          timestamp: '2027-01-01T10:01:00.000Z',
        }),
      (err: unknown) => err instanceof HttpStatusError && /Recipient unavailable/i.test(err.message)
    );

    // Persisted locally as failed so reload remembers failure & Retry button stays available
    const afterFail = mergeConversationsWithUnified(null, { page: 1, limit: 50 }).items.find(
      (c) => c.id === 'msgr-truthful-1'
    );
    const failedStoredMsg = afterFail?.messages.find((m) => m.id === 'staff-msg-100');
    assert.equal(failedStoredMsg?.deliveryStatus, 'failed');

    // Retry with exact same messageId succeeds cleanly
    updateUnifiedStaffMessageDelivery('msgr-truthful-1', 'staff-msg-100', {
      deliveryStatus: 'sending',
      deliveryError: '',
    });
    let sentPayloadBody: Record<string, unknown> | null = null;
    globalThis.fetch = (async (url: RequestInfo | URL, init?: RequestInit) => {
      if (String(url).includes('/staff-reply')) {
        sentPayloadBody = JSON.parse(String(init?.body || '{}'));
      }
      return new Response(
        JSON.stringify({
          ok: true,
          messengerSend: { ok: true },
          conversation: {
            ...pendingStaff,
            humanTakeover: true,
            aiEnabled: false,
            lastStaffReplyAt: '2027-01-01T10:01:05.000Z',
            aiResumeAt: '2027-01-01T10:07:05.000Z',
            messages: [
              ...pendingStaff.messages.filter((m) => m.id !== 'staff-msg-100'),
              {
                id: 'staff-msg-100',
                sender: 'staff',
                senderType: 'staff',
                staffName: 'Tanvir',
                text: 'জি বলুন ভাই',
                timestamp: '2027-01-01T10:01:00.000Z',
                deliveryStatus: 'sent',
              },
            ],
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as typeof fetch;

    const retryOk = await sendStaffHumanReply('msgr-truthful-1', 'জি বলুন ভাই', {
      messageId: 'staff-msg-100',
      staffName: 'Tanvir',
      timestamp: '2027-01-01T10:01:00.000Z',
    });
    assert.equal((sentPayloadBody as { messageId?: string } | null)?.messageId, 'staff-msg-100', 'Retry MUST preserve exact same messageId');
    assert.equal(retryOk?.messages.find((m) => m.id === 'staff-msg-100')?.deliveryStatus, 'sent');

    // Dedupe keeps updated receipt status on duplicate IDs
    const deduped = dedupeConversationMessages([
      { id: 'd1', sender: 'staff', text: 'test', timestamp: '2027-01-01T10:01:00.000Z', deliveryStatus: 'sending' },
      { id: 'd1', sender: 'staff', text: 'test', timestamp: '2027-01-01T10:01:00.000Z', deliveryStatus: 'failed', deliveryError: '500' },
    ]);
    assert.equal(deduped.length, 1);
    assert.equal(deduped[0].deliveryStatus, 'failed');

    // Panel non-WA branch must NOT show ok toast before sendStaffHumanReply resolves
    const submitNonWaStart = panelSrc.indexOf('const msgId = `staff-');
    const submitFnSlice = panelSrc.slice(
      submitNonWaStart,
      panelSrc.indexOf('const handleRetryStaffMessage = async')
    );
    const optimisticIdx = submitFnSlice.indexOf('addUnifiedStaffReply(');
    const apiCallIdx = submitFnSlice.indexOf('sendStaffHumanReply(');
    const okToastIdx = submitFnSlice.indexOf("showToast('ok'");
    assert.ok(optimisticIdx >= 0 && apiCallIdx > optimisticIdx && okToastIdx > apiCallIdx, 'Ok toast MUST only happen inside .then() AFTER sendStaffHumanReply confirms');

    // =========================================================================
    // 3. Takeover Countdown (aiResumeAt + <60s formatting + honest missing fallback + isolated ticker)
    // =========================================================================
    const resumeBaseMs = Date.parse('2027-01-01T10:07:00.000Z');
    assert.equal(
      formatAdminTakeoverCountdownLabelBn(6 * 60 * 1000),
      'AI ফিরবে ৬ মিনিটে'
    );
    assert.equal(
      formatAdminTakeoverCountdownLabelBn(42 * 1000),
      'AI ফিরবে ৪২ সেকেন্ডে'
    );

    const withServerAiResume = resolveAdminTakeoverCountdown(
      makeConv({
        id: 'cnt-1',
        humanTakeover: true,
        aiResumeAt: '2027-01-01T10:07:00.000Z',
      }),
      null,
      resumeBaseMs - 2 * 60 * 1000
    );
    assert.equal(withServerAiResume.hasCountdown, true);
    assert.equal(withServerAiResume.expired, false);
    assert.equal(withServerAiResume.remainingMs, 120_000);
    assert.equal(withServerAiResume.source, 'backend');

    const withSecondsLeft = resolveAdminTakeoverCountdown(
      makeConv({
        id: 'cnt-2',
        humanTakeover: true,
        aiResumeAt: resumeBaseMs,
      }),
      null,
      resumeBaseMs - 42_000
    );
    assert.equal(
      formatAdminTakeoverCountdownLabelBn(withSecondsLeft.remainingMs),
      'AI ফিরবে ৪২ সেকেন্ডে'
    );

    const withExpired = resolveAdminTakeoverCountdown(
      makeConv({
        id: 'cnt-3',
        humanTakeover: true,
        aiResumeAt: resumeBaseMs,
      }),
      null,
      resumeBaseMs + 1000
    );
    assert.equal(withExpired.expired, true);
    assert.equal(withExpired.remainingMs, 0);

    // No aiResumeAt & no lastStaffReplyAt -> honest fallback, NO fake countdown
    const withoutResumeAt = resolveAdminTakeoverCountdown(
      makeConv({
        id: 'cnt-4',
        humanTakeover: true,
        takenOverAt: '2027-01-01T10:00:00.000Z',
      }),
      null,
      Date.parse('2027-01-01T10:01:00.000Z')
    );
    assert.equal(withoutResumeAt.hasCountdown, false);
    assert.equal(withoutResumeAt.source, 'none');

    // Isolated 1s ticker inside InboxThreadHandlerBanner (not on ChatBotConversationsPanel root)
    assert.match(panelSrc, /const InboxThreadHandlerBanner:/);
    assert.doesNotMatch(panelSrc, /handoverNowMs/, 'Root panel must not hold 1s handoverNowMs ticker');
    assert.match(panelSrc, /নিজে হ্যান্ডেল করছেন/);

    // =========================================================================
    // 4. Truthful "AI চালু করুন" & "নিজে হ্যান্ডেল করুন" (No fake success on 401/error!)
    // =========================================================================
    const takeoverSeed = makeConv({
      id: 'msgr-release-test',
      channel: 'messenger',
      humanTakeover: true,
      aiEnabled: false,
      takenOverBy: 'Tanvir',
      aiResumeAt: '2027-01-01T10:07:00.000Z',
    });
    localStorage.setItem(
      CHATBOT_CONVS_STORAGE_KEY,
      JSON.stringify([takeoverSeed])
    );

    // 401 unauthorized MUST reject and NOT flip unified store!
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ ok: false, error: 'unauthorized' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      })) as typeof fetch;

    await assert.rejects(
      () => releaseConversationToBot('msgr-release-test'),
      (err: unknown) => err instanceof HttpStatusError && err.status === 401
    );
    const after401 = mergeConversationsWithUnified(null, { page: 1, limit: 50 }).items.find(
      (c) => c.id === 'msgr-release-test'
    );
    assert.equal(after401?.humanTakeover, true, '401 MUST NOT fake-flip humanTakeover to false');
    assert.equal(after401?.aiResumeAt, '2027-01-01T10:07:00.000Z');

    // Confirmed 200 release flips humanTakeover -> false and clears aiResumeAt
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          ok: true,
          conversation: {
            ...takeoverSeed,
            humanTakeover: false,
            humanRequested: false,
            aiEnabled: true,
            aiResumeAt: null,
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )) as typeof fetch;

    const released = await releaseConversationToBot('msgr-release-test');
    assert.equal(released?.humanTakeover, false);
    const afterConfirmRelease = mergeConversationsWithUnified(null, { page: 1, limit: 50 }).items.find(
      (c) => c.id === 'msgr-release-test'
    );
    assert.equal(afterConfirmRelease?.humanTakeover, false);
    assert.equal(afterConfirmRelease?.aiEnabled, true);
    assert.equal(afterConfirmRelease?.aiResumeAt ?? null, null);

    // 500 on takeover preserves humanTakeover=false
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ ok: false, error: 'server_error' }), {
        status: 500,
        headers: { 'Content-Type': 'application/json' },
      })) as typeof fetch;

    await assert.rejects(
      () => takeoverConversation('msgr-release-test', 'Tanvir'),
      (err: unknown) => err instanceof HttpStatusError && err.status === 500
    );
    const afterTakeoverErr = mergeConversationsWithUnified(null, { page: 1, limit: 50 }).items.find(
      (c) => c.id === 'msgr-release-test'
    );
    assert.equal(afterTakeoverErr?.humanTakeover, false, '500 MUST NOT fake-flip to human takeover');

    // Confirmed 200 takeover flips humanTakeover -> true
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          ok: true,
          conversation: {
            ...takeoverSeed,
            humanTakeover: true,
            aiEnabled: false,
            takenOverBy: 'Tanvir',
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )) as typeof fetch;

    const taken = await takeoverConversation('msgr-release-test', 'Tanvir');
    assert.equal(taken?.humanTakeover, true);

    // Ensure ChatBotConversationsPanel has double-click lock & no pre-confirm local mutation in handleReleaseToBot/handleTakeOver
    const releaseFnSlice = panelSrc.slice(
      panelSrc.indexOf('const handleReleaseToBot = async ()'),
      panelSrc.indexOf('const handleToggleBlockCustomer = async ()')
    );
    assert.match(releaseFnSlice, /handlerActionInFlightRef\.current\.has\(targetId\)/);
    assert.doesNotMatch(releaseFnSlice, /setUnifiedHumanTakeover\(/, 'handleReleaseToBot must NOT optimistically mutate local unified state before backend confirms');

    const takeoverFnSlice = panelSrc.slice(
      panelSrc.indexOf('const handleTakeOver = async ()'),
      panelSrc.indexOf('const handleReleaseToBot = async ()')
    );
    assert.match(takeoverFnSlice, /handlerActionInFlightRef\.current\.has\(targetId\)/);
    assert.doesNotMatch(takeoverFnSlice, /setUnifiedHumanTakeover\(/, 'handleTakeOver must NOT optimistically mutate local unified state before backend confirms');
  } finally {
    globalThis.fetch = originalFetch;
  }

  console.log('Prompt 128 inbox rebuild, truthful Sent/AI-on & countdown tests PASSED');
  process.exit(0);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
