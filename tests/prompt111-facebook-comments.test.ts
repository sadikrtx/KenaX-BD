import assert from 'node:assert/strict';
import fs from 'node:fs';

const memStore = new Map<string, string>();
const mockLocalStorage = {
  getItem: (k: string) => (memStore.has(k) ? memStore.get(k)! : null),
  setItem: (k: string, v: string) => {
    memStore.set(k, String(v));
  },
  removeItem: (k: string) => {
    memStore.delete(k);
  },
  clear: () => {
    memStore.clear();
  },
  key: (i: number) => Array.from(memStore.keys())[i] ?? null,
  get length() {
    return memStore.size;
  },
};

(globalThis as any).localStorage = mockLocalStorage;
(globalThis as any).window = {
  localStorage: mockLocalStorage,
  location: { hostname: 'gen-lang-client-0077501500.web.app', origin: 'https://gen-lang-client-0077501500.web.app' },
  dispatchEvent: () => true,
  addEventListener: () => {},
  removeEventListener: () => {},
};

import type {
  ChatBotConversation,
  CommentKeywordRule,
  Product,
  SiteSettings,
} from '../src/types/index.ts';
import { computeChannelCounts } from '../src/lib/chatBotChannelHelpers.ts';
import {
  filterAndSearchConversations,
  getCustomerMergeKey,
  mergeDuplicateCustomerThreads,
} from '../src/lib/chatBotUnifiedSync.ts';
import {
  buildCommentOrderPrefillPayload,
  evaluateCommentKeywordRules,
  findDuplicateKeywordRule,
  getCommentItemStats,
  getCommentPermalinkUrl,
  getCommentPostStats,
  getCommentStatusMarkers,
  groupCommentsByPost,
  partitionHiddenComments,
  readCollapsedCommentPostKeys,
  UNKNOWN_COMMENT_POST_KEY,
  UNKNOWN_COMMENT_POST_TITLE,
  writeCollapsedCommentPostKeys,
} from '../src/lib/commentInboxHelpers.ts';

function makeConv(overrides: Partial<ChatBotConversation>): ChatBotConversation {
  return {
    id: 'conv-1',
    visitorIp: 'browser',
    channel: 'messenger',
    customerName: 'Test User',
    unreadCount: 0,
    messages: [],
    createdAt: '2027-01-01T08:00:00.000Z',
    updatedAt: '2027-01-01T09:00:00.000Z',
    ...overrides,
  };
}

function run() {
  mockLocalStorage.clear();

  // 1. Strict All vs কমেন্ট separation
  const messengerConv = makeConv({
    id: 'msg-1',
    channel: 'messenger',
    customerName: 'রফিকুল ইসলাম',
    customerPhone: '01711112222',
    unreadCount: 2,
    messages: [
      { id: 'm1', sender: 'customer', text: 'হ্যালো, পাঞ্জাবি আছে?', timestamp: '2027-01-01T10:00:00.000Z' },
    ],
  });
  const commentConv1 = makeConv({
    id: 'cmt-1',
    channel: 'comments',
    commentId: 'fb_cmt_1',
    postId: 'post_100',
    postTitle: 'নতুন প্রিমিয়াম পাঞ্জাবি',
    postImageUrl: 'https://cdn.example.com/p100.jpg',
    postLikeCount: 42,
    postCommentCount: 5,
    customerName: 'রফিকুল ইসলাম',
    customerPhone: '01711112222', // same phone must NOT merge with messenger!
    unreadCount: 3,
    updatedAt: '2027-01-01T11:00:00.000Z',
    messages: [
      { id: 'mc1', sender: 'customer', text: 'দাম কত ভাই?', timestamp: '2027-01-01T11:00:00.000Z' },
    ],
  });
  const commentConv2 = makeConv({
    id: 'cmt-2',
    channel: 'comments',
    commentId: 'fb_cmt_2',
    postId: 'post_100',
    postTitle: 'নতুন প্রিমিয়াম পাঞ্জাবি',
    customerName: 'সুমাইয়া আক্তার',
    customerPhone: '01711112222', // same phone must NOT merge with other comment!
    unreadCount: 1,
    updatedAt: '2027-01-01T12:00:00.000Z',
    messages: [
      { id: 'mc2', sender: 'customer', text: 'সাইজ হবে?', timestamp: '2027-01-01T12:00:00.000Z' },
    ],
  });
  const commentUnknownPost = makeConv({
    id: 'cmt-3',
    channel: 'comments',
    commentId: 'fb_cmt_3',
    customerName: 'জাহিদ',
    unreadCount: 0,
    isHidden: true,
    updatedAt: '2027-01-01T13:00:00.000Z',
    messages: [
      { id: 'mc3', sender: 'customer', text: 'লিংক দিন', timestamp: '2027-01-01T13:00:00.000Z' },
    ],
  });
  const commentSinglePost = makeConv({
    id: 'cmt-4',
    channel: 'comments',
    commentId: 'fb_cmt_4',
    postId: 'post_200',
    postTitle: 'শীতের কম্বো অফার',
    unreadCount: 0,
    updatedAt: '2027-01-01T12:30:00.000Z',
    messages: [
      { id: 'mc4', sender: 'customer', text: 'ঢাকায় ডেলিভারি কত?', timestamp: '2027-01-01T12:30:00.000Z' },
    ],
  });

  // Never merge comments by phone with messenger or each other
  assert.equal(getCustomerMergeKey(commentConv1), 'comment:fb_cmt_1');
  assert.equal(getCustomerMergeKey(commentConv2), 'comment:fb_cmt_2');
  const mergedThreads = mergeDuplicateCustomerThreads([messengerConv, commentConv1, commentConv2]);
  assert.equal(mergedThreads.length, 3, 'Comments must remain separate from Messenger and each other');

  const allConvs = [messengerConv, commentConv1, commentConv2, commentUnknownPost, commentSinglePost];
  const counts = computeChannelCounts(allConvs);
  assert.equal(counts.total.all, 1, 'All total must strictly exclude comments');
  assert.equal(counts.unread.all, 1, 'All unread badge must strictly exclude comment unread counts');
  assert.equal(counts.total.comments, 4, 'Comments total must include all 4 comments');
  assert.equal(counts.unread.comments, 2, 'Comments unread must count comment threads with unreadCount > 0');

  const allFiltered = filterAndSearchConversations(allConvs, {
    channel: 'all',
    filter: 'all',
    search: 'দাম কত',
  });
  assert.equal(allFiltered.length, 0, 'All search must NEVER return Facebook comments');

  const commentsSearch = filterAndSearchConversations(allConvs, {
    channel: 'comments',
    filter: 'all',
    search: 'শীতের কম্বো',
  });
  assert.equal(commentsSearch.length, 1);
  assert.equal(commentsSearch[0].id, 'cmt-4');

  // 2. Post grouping & sorting
  const groups = groupCommentsByPost([commentConv1, commentConv2, commentUnknownPost, commentSinglePost]);
  assert.equal(groups.length, 3);
  // post_200 latest is 12:30, post_100 latest is 12:00, unknown post always last even though 13:00
  assert.equal(groups[0].postId, 'post_200');
  assert.equal(groups[0].comments.length, 1);
  assert.equal(groups[1].postId, 'post_100');
  assert.equal(groups[1].comments.length, 2);
  assert.equal(groups[1].comments[0].id, 'cmt-2', 'Newest comment inside group comes first');
  assert.equal(groups[1].comments[1].id, 'cmt-1');
  assert.equal(groups[1].unreadCount, 2);
  assert.equal(groups[2].groupKey, UNKNOWN_COMMENT_POST_KEY);
  assert.equal(groups[2].postTitle, UNKNOWN_COMMENT_POST_TITLE);

  // Collapsed state persistence
  writeCollapsedCommentPostKeys({ post_100: true });
  assert.deepEqual(readCollapsedCommentPostKeys(), { post_100: true });

  // 3. Hidden comment partition
  const partDefault = partitionHiddenComments([commentConv1, commentUnknownPost], false, null);
  assert.equal(partDefault.hiddenCount, 1);
  assert.equal(partDefault.visible.length, 1);
  assert.equal(partDefault.visible[0].id, 'cmt-1');

  const partKeepOpen = partitionHiddenComments([commentConv1, commentUnknownPost], false, 'cmt-3');
  assert.equal(partKeepOpen.visible.length, 2, 'Currently open hidden comment remains accessible until closed');

  const partShowAll = partitionHiddenComments([commentConv1, commentUnknownPost], true, null);
  assert.equal(partShowAll.hiddenCount, 1);
  assert.equal(partShowAll.visible.length, 2);

  // 4. Stats sanitization (never fake 0 when undefined, keep explicit 0)
  const missingStats = getCommentPostStats(commentSinglePost);
  assert.equal(missingStats.hasAny, false);
  assert.equal(missingStats.likeCount, undefined);

  const zeroCommentStats = getCommentItemStats({ commentLikeCount: 0, commentReplyCount: undefined });
  assert.equal(zeroCommentStats.hasAny, true);
  assert.equal(zeroCommentStats.likeCount, 0);
  assert.equal(zeroCommentStats.replyCount, undefined);

  assert.equal(getCommentPermalinkUrl({ commentUrl: 'javascript:alert(1)', postUrl: 'https://fb.com/p/1' }), 'https://fb.com/p/1');

  // 5. Keyword auto-reply rules evaluation & duplicate detection
  const kwRules: CommentKeywordRule[] = [
    {
      id: 'kr-disabled',
      keyword: 'দাম',
      matchType: 'contains',
      replyText: 'বন্ধ রুল',
      enabled: false,
      priority: 1,
      hideOnMatch: true,
    },
    {
      id: 'kr-2',
      keyword: 'দাম কত',
      matchType: 'contains',
      replyText: 'ইনবক্স দেখুন, ডেলিভারি {{deliveryChargeDhaka}} টাকা।',
      enabled: true,
      priority: 3,
      hideOnMatch: false,
    },
    {
      id: 'kr-1',
      keyword: 'price',
      matchType: 'exact',
      replyText: 'প্রাইস ইনবক্স করা হয়েছে।',
      enabled: true,
      priority: 2,
      hideOnMatch: true,
    },
    {
      id: 'kr-starts',
      keyword: 'হ্যালো',
      matchType: 'startsWith',
      replyText: 'স্বাগতম!',
      enabled: true,
      priority: 4,
    },
  ];

  const evalPrice = evaluateCommentKeywordRules('PRICE', kwRules);
  assert.equal(evalPrice.matched, true);
  assert.equal(evalPrice.rule?.id, 'kr-1');
  assert.equal(evalPrice.hideOnMatch, true);

  const evalContains = evaluateCommentKeywordRules('ভাই এটার দাম কত পড়বে?', kwRules, {
    deliveryZones: [{ id: 'inside_dhaka', name: 'Inside Dhaka', charge: 70, deliveryTime: '24 Hours' }],
  } as Partial<SiteSettings>);
  assert.equal(evalContains.matched, true);
  assert.equal(evalContains.rule?.id, 'kr-2', 'Disabled priority-1 rule must be skipped');
  assert.ok(evalContains.replyText?.includes('৳70'));

  const evalStarts = evaluateCommentKeywordRules('হ্যালো ভাই', kwRules);
  assert.equal(evalStarts.matched, true);
  assert.equal(evalStarts.rule?.id, 'kr-starts');

  const evalMiss = evaluateCommentKeywordRules('ভালো প্রোডাক্ট', kwRules);
  assert.equal(evalMiss.matched, false);

  const dup = findDuplicateKeywordRule({ keyword: 'Price', matchType: 'exact' }, kwRules);
  assert.equal(dup?.id, 'kr-1');

  // 6. Order prefill from comment (no guessed phone/address/product)
  const products: Product[] = [
    {
      id: 'prod-99',
      name: 'কটন পাঞ্জাবি',
      price: 1250,
      description: '',
      images: [],
      category: 'Clothing',
      stock: 10,
      inStock: true,
    } as any,
  ];
  const orderPrefill = buildCommentOrderPrefillPayload(
    makeConv({
      id: 'cmt-ord-1',
      channel: 'comments',
      commentId: 'fb_cmt_99',
      customerName: 'সাইফুল ইসলাম',
      customerPhone: '', // unknown
      postTitle: 'ঈদ পাঞ্জাবি কালেকশন',
      commentUrl: 'https://facebook.com/post/99?comment_id=1',
      linkedProductId: 'prod-99',
      messages: [
        { id: 'm1', sender: 'customer', text: '১টা নিব ভাই', timestamp: '2027-01-01T10:00:00.000Z' },
      ],
    }),
    products
  );
  assert.equal(orderPrefill.name, 'সাইফুল ইসলাম');
  assert.equal(orderPrefill.phone, undefined, 'Never guess phone number');
  assert.equal(orderPrefill.linkedProductId, 'prod-99');
  assert.ok(orderPrefill.note.includes('[Facebook কমেন্ট]'));
  assert.ok(orderPrefill.note.includes('ঈদ পাঞ্জাবি কালেকশন'));
  assert.ok(orderPrefill.note.includes('১টা নিব ভাই'));
  assert.ok(orderPrefill.note.includes('https://facebook.com/post/99?comment_id=1'));

  const genericPrefill = buildCommentOrderPrefillPayload(
    makeConv({
      id: 'cmt-gen',
      channel: 'comments',
      customerName: 'ভিজিটর',
      linkedProductId: 'nonexistent-prod',
    }),
    products
  );
  assert.equal(genericPrefill.name, undefined, 'Generic placeholder names must not be prefilled');
  assert.equal(genericPrefill.linkedProductId, undefined, 'Unknown product IDs must not be attached');

  // Status markers derivation
  const statusMarkers = getCommentStatusMarkers({
    privateReplySent: true,
    isHidden: true,
    keywordMatched: 'দাম কত',
    linkedOrderId: 'ord-1',
    linkedOrderNumber: 'KB-9001',
    orderLinkFailed: true,
  });
  assert.deepEqual(statusMarkers, {
    hasPrivateReply: true,
    isHidden: true,
    keywordMatched: 'দাম কত',
    orderNumber: 'KB-9001',
    orderId: 'ord-1',
    orderLinkFailed: true,
  });

  // 7. Static architectural guardrails
  const cardSrc = fs.readFileSync('src/components/admin/chatbot/CommentCardThread.tsx', 'utf8');
  const idxPrivate = cardSrc.indexOf('comment-action-private-reply');
  const idxOrder = cardSrc.indexOf('comment-action-create-order');
  const idxHide = cardSrc.indexOf('comment-action-unhide');
  const idxFbLink = cardSrc.indexOf('comment-action-facebook-link');
  assert.ok(
    idxPrivate > 0 && idxPrivate < idxOrder && idxOrder < idxHide && idxHide < idxFbLink,
    'Comment card bottom buttons must appear in exact order: প্রাইভেট রিপ্লাই · অর্ডার তৈরি করুন · লুকান/আবার দেখান · Facebook-এ দেখুন'
  );
  assert.ok(cardSrc.includes('CustomerAvatar'), 'CommentCardThread must use shared CustomerAvatar');
  assert.ok(!cardSrc.includes('graph.facebook.com'), 'Frontend must never call Meta Graph API directly');

  const quickRepliesSrc = fs.readFileSync('src/lib/chatQuickReplies.ts', 'utf8');
  assert.ok(
    quickRepliesSrc.includes('৮০ টাকা') && quickRepliesSrc.includes('১৩০ টাকা'),
    '/delivery quick-reply text must remain untouched'
  );

  const ruleMatrixSrc = fs.readFileSync('src/components/admin/chatbot/ChatBotRuleMatrixPanel.tsx', 'utf8');
  assert.ok(ruleMatrixSrc.includes('কমেন্টের রিপ্লাই শেখান'), 'Prompt 109 commentRules section must stay intact');
  assert.ok(ruleMatrixSrc.includes('CommentKeywordRulesSection'), 'Prompt 111 keyword section must be integrated');

  console.log('PASS: prompt111-facebook-comments.test.ts');
}

run();
