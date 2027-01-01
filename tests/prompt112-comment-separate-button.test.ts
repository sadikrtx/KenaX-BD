import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  CHANNEL_ORDER,
  MESSAGE_CHANNEL_ORDER,
  computeChannelCounts,
  getVisibleChannelChips,
} from '../src/lib/chatBotChannelHelpers.ts';
import {
  UNKNOWN_COMMENT_POST_KEY,
  UNKNOWN_COMMENT_POST_TITLE,
  computePostCommentFilterCounts,
  deriveCommentReplyState,
  filterAndSortPostComments,
  formatRelativeBanglaTime,
  groupCommentsByPost,
  resolveCommentLikeState,
  resolveMessageLikeState,
} from '../src/lib/commentInboxHelpers.ts';
import type { ChatBotConversation } from '../src/types/index.ts';

function makeConv(overrides: Partial<ChatBotConversation>): ChatBotConversation {
  return {
    id: 'conv-1',
    visitorId: 'vis-1',
    visitorIp: '',
    channel: 'comments',
    status: 'active',
    humanTakeover: false,
    humanRequested: false,
    unreadCount: 0,
    messageCount: 1,
    createdAt: '2027-01-01T00:00:00.000Z',
    updatedAt: '2027-01-01T00:00:00.000Z',
    messages: [],
    ...overrides,
  } as ChatBotConversation;
}

// 1) Message channel row has EXACTLY 7 icon-only message channels, excluding comments
assert.deepEqual(MESSAGE_CHANNEL_ORDER, [
  'all',
  'website',
  'messenger',
  'whatsapp',
  'instagram',
  'tiktok',
  'other',
]);
assert.equal(MESSAGE_CHANNEL_ORDER.length, 7);
assert.equal(MESSAGE_CHANNEL_ORDER.includes('comments'), false);
assert.deepEqual(getVisibleChannelChips(), MESSAGE_CHANNEL_ORDER);
assert.equal(CHANNEL_ORDER.includes('comments'), true, 'CHANNEL_ORDER keeps comments for valid channel parsing');

// 2) Channel counts strictly exclude comments from total.all and unread.all
const mixedConvs: ChatBotConversation[] = [
  makeConv({
    id: 'm1',
    channel: 'messenger',
    unreadCount: 2,
    messages: [{ id: 'mm1', sender: 'customer', text: 'হ্যালো', timestamp: '2027-01-01T00:01:00Z' }],
  }),
  makeConv({
    id: 'w1',
    channel: 'website',
    unreadCount: 0,
    messages: [{ id: 'wm1', sender: 'customer', text: 'দাম কত?', timestamp: '2027-01-01T00:02:00Z' }],
  }),
  makeConv({
    id: 'c1',
    channel: 'comments',
    postId: 'post-a',
    unreadCount: 1,
    messages: [{ id: 'cm1', sender: 'customer', text: 'অর্ডার করতে চাই', timestamp: '2027-01-01T00:03:00Z' }],
  }),
  makeConv({
    id: 'c2',
    channel: 'comments',
    postId: 'post-a',
    unreadCount: 1,
    isHidden: true,
    messages: [{ id: 'cm2', sender: 'customer', text: 'স্প্যাম', timestamp: '2027-01-01T00:04:00Z' }],
  }),
];
const counts = computeChannelCounts(mixedConvs);
assert.equal(counts.total.all, 2, 'total.all excludes comments');
assert.equal(counts.unread.all, 1, 'unread.all excludes comments (counts per conversation)');
assert.equal(counts.total.comments, 2, 'total.comments counts comments separately');
assert.equal(counts.unread.comments, 2, 'unread.comments counts unread comments separately');

// 3) deriveCommentReplyState — strictly honest (never guesses unknown)
const unansweredComment = makeConv({
  id: 'u1',
  postId: 'post-1',
  updatedAt: '2027-01-01T00:05:00Z',
  messages: [{ id: 'msg-u1', sender: 'customer', text: 'দাম কত?', timestamp: '2027-01-01T00:05:00Z' }],
});
const publicAnswered = makeConv({
  id: 'a1',
  postId: 'post-1',
  updatedAt: '2027-01-01T00:10:00Z',
  messages: [
    { id: 'msg-a1', sender: 'customer', text: 'সাইজ কী?', timestamp: '2027-01-01T00:08:00Z' },
    { id: 'msg-a2', sender: 'staff', senderType: 'staff', text: 'M, L, XL আছে', timestamp: '2027-01-01T00:10:00Z', replyVisibility: 'public' },
  ],
});
const privateReplied = makeConv({
  id: 'p1',
  postId: 'post-1',
  updatedAt: '2027-01-01T00:12:00Z',
  privateReplySent: true,
  privateReplySentAt: '2027-01-01T00:12:00Z',
  messages: [
    { id: 'msg-p1', sender: 'customer', text: 'ইনবক্সে বলুন', timestamp: '2027-01-01T00:11:00Z' },
    { id: 'msg-p2', sender: 'staff', senderType: 'staff', text: 'ইনবক্সে জানিয়েছি', timestamp: '2027-01-01T00:12:00Z', isPrivateReply: true, replyVisibility: 'private' },
  ],
});
const bothReplies = makeConv({
  id: 'b1',
  postId: 'post-1',
  updatedAt: '2027-01-01T00:15:00Z',
  privateReplySent: true,
  messages: [
    { id: 'msg-b1', sender: 'customer', text: 'বিস্তারিত?', timestamp: '2027-01-01T00:13:00Z' },
    { id: 'msg-b2', sender: 'staff', senderType: 'staff', text: 'কমেন্টে উত্তর দিলাম', timestamp: '2027-01-01T00:14:00Z', replyVisibility: 'public' },
    { id: 'msg-b3', sender: 'staff', senderType: 'staff', text: 'ইনবক্সেও দিলাম', timestamp: '2027-01-01T00:15:00Z', isPrivateReply: true, replyVisibility: 'private' },
  ],
});
const hiddenComment = makeConv({
  id: 'h1',
  postId: 'post-1',
  updatedAt: '2027-01-01T00:20:00Z',
  isHidden: true,
  messages: [{ id: 'msg-h1', sender: 'customer', text: 'ভুয়া পোস্ট', timestamp: '2027-01-01T00:20:00Z' }],
});
const explicitUnknown = makeConv({
  id: 'x1',
  postId: 'post-1',
  updatedAt: '2027-01-01T00:01:00Z',
  replyStatus: 'unknown',
  messages: [{ id: 'msg-x1', sender: 'customer', text: 'হ্যালো', timestamp: '2027-01-01T00:01:00Z' }],
});
const emptyUnknown = makeConv({
  id: 'x2',
  postId: 'post-1',
  updatedAt: '2027-01-01T00:00:30Z',
  messages: [],
});

assert.deepEqual(
  {
    u: deriveCommentReplyState(unansweredComment),
    a: deriveCommentReplyState(publicAnswered),
    p: deriveCommentReplyState(privateReplied),
    b: deriveCommentReplyState(bothReplies),
    h: deriveCommentReplyState(hiddenComment),
    x1: deriveCommentReplyState(explicitUnknown),
    x2: deriveCommentReplyState(emptyUnknown),
  },
  {
    u: { statusKnown: true, hasPublicReply: false, hasPrivateReply: false, isHidden: false, isUnanswered: true, isAmbiguousUnknown: false },
    a: { statusKnown: true, hasPublicReply: true, hasPrivateReply: false, isHidden: false, isUnanswered: false, isAmbiguousUnknown: false },
    p: { statusKnown: true, hasPublicReply: false, hasPrivateReply: true, isHidden: false, isUnanswered: false, isAmbiguousUnknown: false },
    b: { statusKnown: true, hasPublicReply: true, hasPrivateReply: true, isHidden: false, isUnanswered: false, isAmbiguousUnknown: false },
    h: { statusKnown: true, hasPublicReply: false, hasPrivateReply: false, isHidden: true, isUnanswered: false, isAmbiguousUnknown: false },
    x1: { statusKnown: false, hasPublicReply: false, hasPrivateReply: false, isHidden: false, isUnanswered: false, isAmbiguousUnknown: true },
    x2: { statusKnown: false, hasPublicReply: false, hasPrivateReply: false, isHidden: false, isUnanswered: false, isAmbiguousUnknown: true },
  }
);

// 4) Filter counts & unknown exclusion
const postComments = [
  unansweredComment,
  publicAnswered,
  privateReplied,
  bothReplies,
  hiddenComment,
  explicitUnknown,
  emptyUnknown,
];
const fcDefault = computePostCommentFilterCounts(postComments, false);
assert.equal(fcDefault.all, 6, 'hidden excluded from default all');
assert.equal(fcDefault.unanswered, 1, 'unknown never counted in unanswered');
assert.equal(fcDefault.answered, 2, 'publicAnswered + bothReplies');
assert.equal(fcDefault.private_replied, 2, 'privateReplied + bothReplies');
assert.equal(fcDefault.hidden, 1);

const fcWithHidden = computePostCommentFilterCounts(postComments, true);
assert.equal(fcWithHidden.all, 7, 'hidden included in all when toggle enabled');

// 5) Filtering + sorting + post search
assert.deepEqual(
  filterAndSortPostComments(postComments, { filter: 'unanswered', sort: 'newest' }).map((c) => c.id),
  ['u1']
);
assert.deepEqual(
  filterAndSortPostComments(postComments, { filter: 'answered', sort: 'newest' }).map((c) => c.id),
  ['b1', 'a1']
);
assert.deepEqual(
  filterAndSortPostComments(postComments, { filter: 'private_replied', sort: 'oldest' }).map((c) => c.id),
  ['p1', 'b1']
);
assert.deepEqual(
  filterAndSortPostComments(postComments, { filter: 'hidden', sort: 'newest' }).map((c) => c.id),
  ['h1']
);
const unansweredFirst = filterAndSortPostComments(postComments, {
  filter: 'all',
  sort: 'unanswered_first',
  showHiddenInAll: false,
});
assert.equal(unansweredFirst[0].id, 'u1', 'unanswered comment floats first');
assert.deepEqual(
  filterAndSortPostComments(postComments, { filter: 'all', sort: 'newest', search: 'M, L, XL' }).map((c) => c.id),
  ['a1']
);

// 6) groupCommentsByPost: counts + unknown post bucket last + newest activity ordering
const unknownPostComment = makeConv({
  id: 'unk-1',
  postId: undefined,
  updatedAt: '2027-01-01T09:00:00Z',
  messages: [{ id: 'm-unk', sender: 'customer', text: 'অজানা পোস্ট', timestamp: '2027-01-01T09:00:00Z' }],
});
const olderPostComment = makeConv({
  id: 'old-1',
  postId: 'post-old',
  postTitle: 'পুরনো পোস্ট',
  updatedAt: '2027-01-01T00:02:00Z',
  messages: [{ id: 'm-old', sender: 'customer', text: 'চেক', timestamp: '2027-01-01T00:02:00Z' }],
});
const groups = groupCommentsByPost([...postComments, unknownPostComment, olderPostComment]);
assert.equal(groups.length, 3);
assert.equal(groups[0].postId, 'post-1', 'known post with newest activity comes first');
assert.equal(groups[0].unansweredCount, 1);
assert.equal(groups[0].answeredCount, 2);
assert.equal(groups[0].privateRepliedCount, 2);
assert.equal(groups[0].hiddenCount, 1);
assert.equal(groups[0].visibleCommentCount, 6);
assert.equal(groups[1].postId, 'post-old');
assert.equal(groups[2].groupKey, UNKNOWN_COMMENT_POST_KEY, 'unknown post bucket always sorted last');
assert.equal(groups[2].postTitle, UNKNOWN_COMMENT_POST_TITLE);

// 7) Relative Bangla time & Like state helpers
const baseNow = Date.parse('2027-01-01T12:00:00Z');
assert.equal(formatRelativeBanglaTime('2027-01-01T11:59:30Z', baseNow), 'এইমাত্র');
assert.equal(formatRelativeBanglaTime('2027-01-01T11:45:00Z', baseNow), '১৫ মি.');
assert.equal(formatRelativeBanglaTime('2027-01-01T09:00:00Z', baseNow), '৩ ঘণ্টা');
assert.equal(formatRelativeBanglaTime('2026-12-29T12:00:00Z', baseNow), '৩ দিন');

assert.deepEqual(
  resolveCommentLikeState(makeConv({ commentLikedByPage: true, commentLikeCount: 4 })),
  { liked: true, likeCount: 4 }
);
assert.deepEqual(resolveCommentLikeState(makeConv({})), {});
assert.deepEqual(
  resolveMessageLikeState({ likedByPage: false, likeCount: 0 }),
  { liked: false, likeCount: 0 }
);

// 8) Static checks — Prompt 112 wiring, safety, and untouched constraints
const panelSrc = fs.readFileSync('src/components/admin/chatbot/ChatBotConversationsPanel.tsx', 'utf8');
assert.ok(panelSrc.includes('MESSAGE_CHANNEL_ORDER'), 'Panel must use MESSAGE_CHANNEL_ORDER (7 icons)');
assert.ok(panelSrc.includes('data-testid="chat-message-channel-row"'), 'Panel renders message-only channel row');
assert.ok(panelSrc.includes('grid grid-cols-7'), 'Message channel row uses balanced 7-column grid');
assert.ok(panelSrc.includes('data-testid="chat-channel-filter-comments"'), 'Standalone কমেন্ট button present');
assert.ok(panelSrc.includes('CommentPostView'), 'Panel renders post-first CommentPostView');
assert.equal(panelSrc.includes('CommentCardThread'), false, 'Panel no longer renders per-person CommentCardThread');
assert.ok(panelSrc.includes('referrerPolicy="no-referrer"'), 'Post thumbnails use no-referrer');

const postViewSrc = fs.readFileSync('src/components/admin/chatbot/CommentPostView.tsx', 'utf8');
assert.ok(postViewSrc.includes('লাইক'), 'CommentPostView has লাইক action');
assert.ok(postViewSrc.includes('উত্তর'), 'CommentPostView has উত্তর action');
assert.ok(postViewSrc.includes('referrerPolicy="no-referrer"'), 'CommentPostView images use no-referrer');
assert.equal(postViewSrc.includes('graph.facebook.com'), false, 'No direct Meta Graph API calls in CommentPostView');

const apiSrc = fs.readFileSync('src/lib/chatBotApiClient.ts', 'utf8');
assert.ok(apiSrc.includes('/api/admin/chatbot/comments/like'), 'Uses comment like route');
assert.ok(apiSrc.includes('/api/admin/chatbot/comments/unlike'), 'Uses comment unlike route');
assert.equal(apiSrc.includes('graph.facebook.com'), false, 'No direct Meta Graph API calls in chatBotApiClient');

const quickRepliesSrc = fs.readFileSync('src/lib/chatQuickReplies.ts', 'utf8');
assert.ok(quickRepliesSrc.includes('৮০ টাকা'), '/delivery quick reply keeps ৮০ টাকা');
assert.ok(quickRepliesSrc.includes('১৩০ টাকা'), '/delivery quick reply keeps ১৩০ টাকা');

assert.ok(
  fs.existsSync('src/components/admin/chatbot/CommentCardThread.tsx'),
  'CommentCardThread.tsx preserved on disk for backward compatibility'
);

console.log('Prompt 112 tests passed.');
