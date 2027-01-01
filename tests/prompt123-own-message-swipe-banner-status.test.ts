import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  mergeMessageReceiptFields,
  normalizeStorefrontQuoteSender,
  resolveOutgoingMessageStatus,
} from '../src/lib/chatMessageInteractions';
import type { MessageQuoteSnapshot } from '../src/types';

function readText(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
}

function run() {
  // 1. Outgoing receipt honesty (Prompt 123 Section E)
  assert.deepEqual(
    resolveOutgoingMessageStatus(
      { id: 'm1', timestamp: '2027-01-01T02:00:00.000Z', deliveryStatus: 'failed' },
      { channel: 'website', perspective: 'admin', conv: { customerLastSeenAt: '2027-01-01T02:05:00.000Z' } }
    ),
    { state: 'failed' },
    'failed message must NEVER show Sent/Delivered/Seen'
  );

  assert.deepEqual(
    resolveOutgoingMessageStatus(
      { id: 'm2', timestamp: '2027-01-01T02:00:00.000Z', deliveryStatus: 'sending' },
      { channel: 'website', perspective: 'storefront' }
    ),
    { state: 'sending' }
  );

  // Website outgoing from admin: Sent -> Delivered -> Seen via real watermarks
  assert.deepEqual(
    resolveOutgoingMessageStatus(
      { id: 'm3', timestamp: '2027-01-01T02:00:00.000Z' },
      { channel: 'website', perspective: 'admin', conv: {} }
    ),
    { state: 'sent' }
  );
  assert.deepEqual(
    resolveOutgoingMessageStatus(
      { id: 'm3', timestamp: '2027-01-01T02:00:00.000Z' },
      {
        channel: 'website',
        perspective: 'admin',
        conv: { customerLastDeliveredAt: '2027-01-01T02:01:00.000Z' },
      }
    ),
    { state: 'delivered', deliveredAt: '2027-01-01T02:01:00.000Z' }
  );
  assert.deepEqual(
    resolveOutgoingMessageStatus(
      { id: 'm3', timestamp: '2027-01-01T02:00:00.000Z' },
      {
        channel: 'website',
        perspective: 'admin',
        conv: {
          customerLastDeliveredAt: '2027-01-01T02:01:00.000Z',
          customerLastSeenAt: '2027-01-01T02:02:00.000Z',
        },
      }
    ),
    { state: 'seen', seenAt: '2027-01-01T02:02:00.000Z' }
  );

  // Messenger/WhatsApp MUST stay Sent when no real Worker receipt exists (even if website watermarks exist)
  assert.deepEqual(
    resolveOutgoingMessageStatus(
      { id: 'ms1', timestamp: '2027-01-01T02:00:00.000Z' },
      {
        channel: 'messenger',
        perspective: 'admin',
        conv: {
          customerLastDeliveredAt: '2027-01-01T02:01:00.000Z',
          customerLastSeenAt: '2027-01-01T02:02:00.000Z',
        },
      }
    ),
    { state: 'sent' },
    'Messenger must never infer Delivered/Seen from website watermarks'
  );
  assert.deepEqual(
    resolveOutgoingMessageStatus(
      { id: 'wa1', timestamp: '2027-01-01T02:00:00.000Z' },
      { channel: 'whatsapp', perspective: 'admin', conv: {} }
    ),
    { state: 'sent' },
    'WhatsApp must stay Sent when no real Worker receipt exists'
  );

  // Messenger/WhatsApp DOES show Delivered/Seen when real stored Worker receipt fields exist
  assert.deepEqual(
    resolveOutgoingMessageStatus(
      { id: 'ms2', timestamp: '2027-01-01T02:00:00.000Z' },
      {
        channel: 'messenger',
        perspective: 'admin',
        conv: { lastReadAt: '2027-01-01T02:04:00.000Z' },
      }
    ),
    { state: 'seen', seenAt: '2027-01-01T02:04:00.000Z' }
  );

  // 2. Monotonic receipt merge (never goes backwards on poll/merge)
  const merged = mergeMessageReceiptFields(
    {
      deliveryStatus: 'seen',
      deliveredAt: '2027-01-01T02:01:00.000Z',
      seenAt: '2027-01-01T02:02:00.000Z',
      readAt: '2027-01-01T02:02:00.000Z',
      readStatus: 'read',
    },
    {
      deliveryStatus: 'delivered',
      deliveredAt: '2027-01-01T02:01:30.000Z',
      readStatus: 'delivered',
    }
  );
  assert.equal(merged.deliveryStatus, 'seen');
  assert.equal(merged.readStatus, 'read');
  assert.equal(merged.seenAt, '2027-01-01T02:02:00.000Z');
  assert.equal(merged.deliveredAt, '2027-01-01T02:01:00.000Z');

  // 3. Storefront quote sender normalization (never leaks internal AI engine names or staff personal names)
  const baseQuote: MessageQuoteSnapshot = {
    messageId: 'q1',
    sender: 'bot',
    senderName: 'XADIK AI',
    kind: 'text',
    snippet: 'হ্যালো, কীভাবে সাহায্য করতে পারি?',
  };
  assert.equal(normalizeStorefrontQuoteSender(baseQuote).senderName, 'সাপোর্ট');
  assert.equal(
    normalizeStorefrontQuoteSender({ ...baseQuote, sender: 'staff', senderName: 'Tanvir' }).senderName,
    'সাপোর্ট টিম'
  );
  assert.equal(
    normalizeStorefrontQuoteSender({ ...baseQuote, sender: 'customer', senderName: 'রিফাত' }).senderName,
    'রিফাত'
  );

  // 4. Component & integration static checks
  const primitivesSrc = readText('src/components/chat/MessageInteractionPrimitives.tsx');
  const adminSrc = readText('src/components/admin/chatbot/ChatBotConversationsPanel.tsx');
  const storefrontSrc = readText('src/components/CustomerFloatingChat.tsx');
  const syncSrc = readText('src/lib/chatBotUnifiedSync.ts');

  // MessageInteractionPrimitives
  assert.match(primitivesSrc, /export const MessageStatusRow/);
  assert.match(primitivesSrc, /data-testid="message-status-row"/);
  assert.match(primitivesSrc, /touch-pan-y/);
  assert.match(primitivesSrc, /data-no-swipe-reply="true"/);
  assert.match(primitivesSrc, /SWIPE_THRESHOLD_PX = 48/);
  assert.match(primitivesSrc, /পাঠানো হচ্ছে…/);
  assert.match(primitivesSrc, /পাঠানো যায়নি/);
  assert.match(primitivesSrc, />Seen</);
  assert.match(primitivesSrc, />Delivered</);
  assert.match(primitivesSrc, />Sent</);
  assert.match(primitivesSrc, /#EA580C/);

  // Admin inbox banner (Prompt 123 Section D) + swipe + receipts
  assert.match(adminSrc, /w-fit max-w-full min-h-\[36px\]/);
  assert.match(adminSrc, /role="status"/);
  assert.match(adminSrc, /aria-live="polite"/);
  assert.match(adminSrc, /<Hand className=/);
  assert.match(adminSrc, /<Sparkles className=/);
  assert.match(adminSrc, /<UserRound className=/);
  assert.match(adminSrc, /overflow-y-auto overflow-x-hidden/);
  assert.match(adminSrc, /data-no-swipe-reply="true"/);
  assert.match(adminSrc, /latestOutgoingMsgId/);
  assert.match(adminSrc, /markUnifiedStaffDelivered/);
  assert.match(adminSrc, /<MessageStatusRow/);
  assert.doesNotMatch(
    adminSrc,
    /<CheckCheck className="w-3\.5 h-3\.5 text-sky-500" \/>/,
    'hardcoded sky CheckCheck must be removed from admin message bubbles'
  );

  // Storefront customer chat swipe + quote sender normalization + receipts
  assert.match(storefrontSrc, /overflow-y-auto overflow-x-hidden/);
  assert.match(storefrontSrc, /data-no-swipe-reply="true"/);
  assert.match(storefrontSrc, /markUnifiedCustomerReceipt/);
  assert.match(storefrontSrc, /normalizeStorefrontQuoteSender/);
  assert.match(storefrontSrc, /mergeMessageReceiptFields/);
  assert.match(storefrontSrc, /latestCustomerOutgoingId/);
  assert.match(storefrontSrc, /<MessageStatusRow/);
  const mapFnSlice = storefrontSrc.slice(
    storefrontSrc.indexOf('const mapThreadMsgToWidget'),
    storefrontSrc.indexOf('const mergeThreadMessages')
  );
  assert.doesNotMatch(
    mapFnSlice,
    /status:\s*'read'/,
    'mapThreadMsgToWidget must not hardcode status: read'
  );

  // Sync helpers strictly scoped to website-only threads
  assert.match(syncSrc, /function isWebsiteOnlyConv/);
  assert.match(syncSrc, /export function markUnifiedStaffDelivered/);
  assert.match(syncSrc, /export function markUnifiedCustomerReceipt/);

  console.log('Prompt 123 own-message swipe-reply, compact banner & honest status tests PASSED');
}

run();
