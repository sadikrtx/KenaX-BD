import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildMessageQuoteSnapshot,
  decideAiAutoReaction,
  mergeMessageReactions,
  normalizeMessageReactions,
  resolveMessageQuote,
  summarizeMessageReactions,
  toggleMessageReactionList,
} from '../src/lib/chatMessageInteractions';

function readText(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
}

function run() {
  // 1. Unit tests: quote snapshot building for text, voice, photo, product card
  const textQuote = buildMessageQuoteSnapshot(
    { id: 'm1', sender: 'customer', text: 'আপনাদের ডেলিভারি চার্জ কত?' },
    { senderName: 'রাহিম' }
  );
  assert.equal(textQuote.kind, 'text');
  assert.equal(textQuote.senderName, 'রাহিম');
  assert.equal(textQuote.messageId, 'm1');

  const voiceQuote = buildMessageQuoteSnapshot(
    { id: 'm2', sender: 'customer', audioUrl: 'https://cdn.example/v.ogg', mediaType: 'audio/ogg' },
    { senderName: 'করিম', hasVoice: true, durationSec: 14 }
  );
  assert.equal(voiceQuote.kind, 'voice');
  assert.match(voiceQuote.snippet, /ভয়েস মেসেজ/);
  assert.match(voiceQuote.snippet, /০:১৪/);

  const photoQuote = buildMessageQuoteSnapshot(
    { id: 'm3', sender: 'customer', imageUrl: 'https://cdn.example/p.jpg' },
    { senderName: 'সুমাইয়া', photoUrl: 'https://cdn.example/p.jpg' }
  );
  assert.equal(photoQuote.kind, 'photo');
  assert.equal(photoQuote.snippet, 'ছবি');
  assert.equal(photoQuote.thumbnailUrl, 'https://cdn.example/p.jpg');

  const cardQuote = buildMessageQuoteSnapshot(
    {
      id: 'm4',
      sender: 'bot',
      text: 'এই প্রোডাক্টটি দেখুন',
      productCards: [{ name: 'Premium Watch', image: 'https://cdn.example/w.jpg' }],
    },
    { senderName: 'সাপোর্ট' }
  );
  assert.equal(cardQuote.kind, 'product_card');
  assert.equal(cardQuote.snippet, 'Premium Watch');

  // Honest absence: never invent quote
  assert.equal(resolveMessageQuote({ id: 'm5', text: 'plain' }), null);

  // 2. Unit tests: reaction toggle, replace, remove, summarize, merge
  let list = toggleMessageReactionList([], {
    emoji: '❤️',
    actorId: 'customer:017',
    actorType: 'customer',
    actorName: 'রাহিম',
    updatedAt: '2027-01-01T10:00:00Z',
  });
  assert.equal(list.length, 1);
  assert.equal(list[0].emoji, '❤️');

  // Same actor different emoji replaces
  list = toggleMessageReactionList(list, {
    emoji: '👍',
    actorId: 'customer:017',
    actorType: 'customer',
    actorName: 'রাহিম',
    updatedAt: '2027-01-01T10:01:00Z',
  });
  assert.equal(list.length, 1);
  assert.equal(list[0].emoji, '👍');

  // Same actor same emoji removes
  list = toggleMessageReactionList(list, {
    emoji: '👍',
    actorId: 'customer:017',
    actorType: 'customer',
    actorName: 'রাহিম',
    updatedAt: '2027-01-01T10:02:00Z',
  });
  assert.equal(list.length, 0);

  const merged = mergeMessageReactions(
    [{ emoji: '❤️', actorId: 'c1', actorType: 'customer', actorName: 'ক', updatedAt: '2027-01-01T10:00:00Z' }],
    [{ emoji: '❤️', actorId: 's1', actorType: 'staff', actorName: 'Admin', updatedAt: '2027-01-01T10:00:10Z' }]
  );
  const summary = summarizeMessageReactions(merged);
  assert.equal(summary.total, 2);
  assert.equal(summary.items[0].emoji, '❤️');
  assert.equal(summary.items[0].count, 2);

  // Worker aiReaction consumed honestly
  const normAi = normalizeMessageReactions({ aiReaction: '🙏', timestamp: '2027-01-01T10:00:00Z' });
  assert.equal(normAi.length, 1);
  assert.equal(normAi[0].actorType, 'ai');
  assert.equal(normAi[0].emoji, '🙏');

  // 3. Unit tests: tasteful AI auto-reaction rule (rare, never 2 in a row, never on questions/complaints)
  assert.equal(decideAiAutoReaction('অসংখ্য ধন্যবাদ ভাই!'), '🙏');
  assert.equal(decideAiAutoReaction('দারুণ সুন্দর প্রোডাক্ট'), '❤️');
  assert.equal(decideAiAutoReaction('হাহা মজার ছিল 😂'), '😂');
  assert.equal(decideAiAutoReaction('ধন্যবাদ ভাই', { prevCustomerHadAiReaction: true }), null);
  assert.equal(decideAiAutoReaction('দাম কত?'), null);
  assert.equal(decideAiAutoReaction('আমার অর্ডারে সমস্যা হয়েছে, ভাঙা এসেছে'), null);
  assert.equal(decideAiAutoReaction('ভালো দিন'), null);
  assert.equal(decideAiAutoReaction('', { hasPhoto: true, isVoiceUnclear: true }), null);

  // 4. Static checks across UI surfaces & honest Messenger/Facebook disclosures
  const primSrc = readText('src/components/chat/MessageInteractionPrimitives.tsx');
  const sfSrc = readText('src/components/CustomerFloatingChat.tsx');
  const adminSrc = readText('src/components/admin/chatbot/ChatBotConversationsPanel.tsx');
  const commentSrc = readText('src/components/admin/chatbot/CommentPostView.tsx');
  const commentReactSrc = readText('src/components/admin/chatbot/CommentReactions.tsx');
  const apiSrc = readText('src/lib/chatBotApiClient.ts');

  // Swipe-reply threshold & vertical-scroll guard & Bangla aria labels
  assert.match(primSrc, /SWIPE_THRESHOLD_PX = 48/);
  assert.match(primSrc, /aria-label="রিপ্লাই দিন"/);
  assert.match(primSrc, /aria-label="রিঅ্যাক্ট দিন"/);
  assert.match(primSrc, /aria-label="রিপ্লাই বাতিল করুন"/);
  assert.match(primSrc, /data-testid="message-reaction-picker"/);
  assert.match(primSrc, /data-testid="message-reaction-popover"/);
  assert.match(primSrc, /মেসেঞ্জার ডেলিভারি সিঙ্ক বাকি/);

  // Wired on both storefront chat and admin inbox
  assert.match(sfSrc, /SwipeReplyMessageWrapper/);
  assert.match(sfSrc, /ComposerReplyStrip/);
  assert.match(sfSrc, /ReplyQuoteBlock/);
  assert.match(sfSrc, /decideAiAutoReaction/);
  assert.match(sfSrc, /toggleUnifiedMessageReaction/);
  assert.match(adminSrc, /SwipeReplyMessageWrapper/);
  assert.match(adminSrc, /ComposerReplyStrip/);
  assert.match(adminSrc, /ReplyQuoteBlock/);
  assert.match(adminSrc, /toggleUnifiedMessageReaction/);
  assert.match(adminSrc, /deliveryStatus: 'pending_worker'/);
  assert.match(apiSrc, /replyToMessageId/);

  // Comment reactions unified with honest Like-only disclosure
  assert.match(commentSrc, /CommentStaffReactControl/);
  assert.match(commentReactSrc, /Facebook পেজে শুধু Like পাঠানো যায়/);

  console.log('Prompt 121 swipe-reply, quote & reactions tests PASSED');
}

run();
