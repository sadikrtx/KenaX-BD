import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  filterAndSortPostComments,
  getCommentDisplayTimestampIso,
  parseTimestampMs,
  resolveCommentReactions,
  resolvePostReactions,
  toFriendlyCommentErrorBn,
} from '../src/lib/commentInboxHelpers.ts';
import type { ChatBotConversation } from '../src/types/index.ts';

function makeComment(overrides: Partial<ChatBotConversation>): ChatBotConversation {
  return {
    id: 'c-default',
    visitorId: 'vis-1',
    visitorIp: '',
    channel: 'comments',
    status: 'active',
    humanTakeover: false,
    humanRequested: false,
    unreadCount: 0,
    messageCount: 1,
    postId: 'welcome-post-1',
    createdAt: '2027-01-01T16:00:00.000Z',
    updatedAt: '2027-01-01T16:00:00.000Z',
    messages: [],
    ...overrides,
  } as ChatBotConversation;
}

// =============================================================================
// A) Comment sort fix — strictly by comment's own created time
// =============================================================================

// Welcome-post scenario: 10:44 PM has a newer/stale updatedAt (e.g. reply/sync time)
// Display & sort must BOTH use the comment's own created timestamp.
const welcomeComments: ChatBotConversation[] = [
  makeComment({
    id: 'c-1044',
    commentId: 'fb_1044',
    createdAt: '2027-01-01T16:44:00.000Z',
    updatedAt: '2027-01-01T17:59:00.000Z', // stale later activity time
    messages: [
      { id: 'm-1044', sender: 'customer', text: '10:44 comment', timestamp: '2027-01-01T16:44:00.000Z' },
      { id: 'r-1044', sender: 'staff', senderType: 'staff', text: 'ধন্যবাদ', timestamp: '2027-01-01T17:59:00.000Z', replyVisibility: 'public' },
    ],
  }),
  makeComment({
    id: 'c-1009',
    commentId: 'fb_1009',
    createdAt: '2027-01-01T16:09:00.000Z',
    updatedAt: '2027-01-01T16:09:00.000Z',
    messages: [
      { id: 'm-1009', sender: 'customer', text: '10:09 comment', timestamp: '2027-01-01T16:09:00.000Z' },
    ],
  }),
  makeComment({
    id: 'c-1106',
    commentId: 'fb_1106',
    createdAt: '2027-01-01T17:06:00.000Z',
    updatedAt: '2027-01-01T17:06:00.000Z',
    messages: [
      { id: 'm-1106', sender: 'customer', text: '11:06 comment', timestamp: '2027-01-01T17:06:00.000Z' },
    ],
  }),
  makeComment({
    id: 'c-1030',
    commentId: 'fb_1030',
    createdAt: '2027-01-01T16:30:00.000Z',
    updatedAt: '2027-01-01T16:30:00.000Z',
    messages: [
      { id: 'm-1030', sender: 'customer', text: '10:30 comment', timestamp: '2027-01-01T16:30:00.000Z' },
      { id: 'r-1030', sender: 'staff', senderType: 'staff', text: 'ইনবক্স দেখুন', timestamp: '2027-01-01T16:35:00.000Z', replyVisibility: 'public' },
    ],
  }),
];

assert.equal(
  getCommentDisplayTimestampIso(welcomeComments[0]),
  '2027-01-01T16:44:00.000Z',
  'display timestamp uses customer comment created time, never reply/updatedAt'
);

const newestSorted = filterAndSortPostComments(welcomeComments, {
  filter: 'all',
  sort: 'newest',
  showHiddenInAll: false,
});
assert.deepEqual(
  newestSorted.map((c) => c.id),
  ['c-1106', 'c-1044', 'c-1030', 'c-1009'],
  'নতুন আগে must strictly sort 11:06 -> 10:44 -> 10:30 -> 10:09'
);

const oldestSorted = filterAndSortPostComments(welcomeComments, {
  filter: 'all',
  sort: 'oldest',
  showHiddenInAll: false,
});
assert.deepEqual(
  oldestSorted.map((c) => c.id),
  ['c-1009', 'c-1030', 'c-1044', 'c-1106'],
  'পুরনো আগে must strictly sort 10:09 -> 10:30 -> 10:44 -> 11:06'
);

const unansweredFirst = filterAndSortPostComments(welcomeComments, {
  filter: 'all',
  sort: 'unanswered_first',
  showHiddenInAll: false,
});
assert.deepEqual(
  unansweredFirst.map((c) => c.id),
  ['c-1106', 'c-1009', 'c-1044', 'c-1030'],
  'উত্তর বাকি আগে puts unanswered first (newest), then answered (newest)'
);

// Missing / unparseable timestamps stay stably at the END in BOTH directions
const withMissing = [
  makeComment({ id: 'c-bad', commentId: 'fb_bad', createdAt: 'not-a-date', updatedAt: '', messages: [] }),
  makeComment({ id: 'c-old', commentId: 'fb_old', createdAt: '2027-01-01T10:00:00Z', updatedAt: '2027-01-01T10:00:00Z' }),
  makeComment({ id: 'c-new', commentId: 'fb_new', createdAt: '2027-01-01T12:00:00Z', updatedAt: '2027-01-01T12:00:00Z' }),
];
assert.deepEqual(
  filterAndSortPostComments(withMissing, { filter: 'all', sort: 'newest' }).map((c) => c.id),
  ['c-new', 'c-old', 'c-bad'],
  'missing timestamp stays at end for newest'
);
assert.deepEqual(
  filterAndSortPostComments(withMissing, { filter: 'all', sort: 'oldest' }).map((c) => c.id),
  ['c-old', 'c-new', 'c-bad'],
  'missing timestamp stays at end for oldest'
);

// Equal timestamps break ties deterministically by commentId || id
const tied = [
  makeComment({ id: 'c-b', commentId: 'fb_b', createdAt: '2027-01-01T12:00:00Z' }),
  makeComment({ id: 'c-a', commentId: 'fb_a', createdAt: '2027-01-01T12:00:00Z' }),
];
assert.deepEqual(
  filterAndSortPostComments(tied, { filter: 'all', sort: 'newest' }).map((c) => c.id),
  ['c-a', 'c-b'],
  'deterministic tiebreak on equal timestamps'
);

// Timestamp parsing: Unix seconds, milliseconds, Facebook +0000 offset, invalid
assert.equal(parseTimestampMs('2027-01-01T16:44:00+0000'), Date.parse('2027-01-01T16:44:00Z'));
assert.equal(parseTimestampMs(1700000000), 1700000000 * 1000);
assert.equal(parseTimestampMs('1700000000'), 1700000000 * 1000);
assert.equal(parseTimestampMs(1700000000000), 1700000000000);
assert.equal(parseTimestampMs('invalid'), null);
assert.equal(parseTimestampMs(0), null);
assert.equal(parseTimestampMs(''), null);

// commentCreatedAt / created_time take precedence over updatedAt
const explicitCreated = makeComment({
  id: 'c-exp',
  commentCreatedAt: '2027-01-01T15:00:00+0000',
  updatedAt: '2027-01-01T20:00:00Z',
});
assert.equal(getCommentDisplayTimestampIso(explicitCreated), '2027-01-01T15:00:00+0000');

// =============================================================================
// B) Friendly Bangla error mapping — zero raw English / auth / HTTP leaks
// =============================================================================

const leakedSamples = [
  'unauthorized',
  'Unauthorized',
  'Forbidden',
  'HTTP 401',
  '403 Forbidden',
  '404 Not Found',
  'not_json',
  'Failed to fetch',
  'SyntaxError: Unexpected token < in JSON',
  'Invalid OAuth access token',
  'Missing permission pages_manage_engagement',
];
for (const sample of leakedSamples) {
  const msg = toFriendlyCommentErrorBn(sample, 'like');
  assert.match(msg, /[\u0980-\u09FF]/, `Expected Bangla message for "${sample}", got "${msg}"`);
  assert.doesNotMatch(
    msg,
    /\b(unauthorized|forbidden|401|403|404|405|501|not_json|oauth|token|permission|syntaxerror|fetch)\b/i,
    `Raw text leaked for "${sample}": "${msg}"`
  );
}
assert.equal(toFriendlyCommentErrorBn('unauthorized', 'like'), 'লাইক এখনো সংযুক্ত হয়নি');
assert.equal(toFriendlyCommentErrorBn('x', 'unlike', 401), 'লাইক এখনো সংযুক্ত হয়নি');
assert.equal(toFriendlyCommentErrorBn('x', 'like', 403), 'লাইক এখনো সংযুক্ত হয়নি');
assert.equal(toFriendlyCommentErrorBn('x', 'like', 404), 'লাইক এখনো সংযুক্ত হয়নি');
assert.equal(toFriendlyCommentErrorBn('x', 'like', 405), 'লাইক এখনো সংযুক্ত হয়নি');
assert.equal(toFriendlyCommentErrorBn('x', 'like', 501), 'লাইক এখনো সংযুক্ত হয়নি');
assert.equal(toFriendlyCommentErrorBn('Failed to fetch', 'public_reply'), 'উত্তর পাঠানো যায়নি, আবার চেষ্টা করুন');
assert.equal(toFriendlyCommentErrorBn('HTTP 500', 'private_reply'), 'প্রাইভেট রিপ্লাই পাঠানো যায়নি, আবার চেষ্টা করুন');
assert.equal(toFriendlyCommentErrorBn('HTTP 404', 'hide'), 'কমেন্ট লুকানোর ফিচার এখনো সংযুক্ত হয়নি');
assert.equal(
  toFriendlyCommentErrorBn('ইন্টারনেট সংযোগ পরীক্ষা করে আবার চেষ্টা করুন', 'like'),
  'ইন্টারনেট সংযোগ পরীক্ষা করে আবার চেষ্টা করুন',
  'clean Bangla error preserved'
);

// =============================================================================
// C) Facebook-style reactions resolver — strictly honest
// =============================================================================

assert.equal(resolveCommentReactions(makeComment({ id: 'empty' })), null, 'absent reactions -> null');
assert.equal(
  resolveCommentReactions(makeComment({ id: 'zero', reactionSummary: { totalCount: 0 } })),
  null,
  'zero count -> null'
);

const countOnly = resolveCommentReactions(
  makeComment({ id: 'count-only', reactionSummary: { totalCount: 4 } })
);
assert.ok(countOnly, 'positive count-only reactionSummary returns summary');
assert.equal(countOnly.totalCount, 4);
assert.equal(countOnly.hasBreakdown, false);
assert.equal(countOnly.types.length, 0, 'does not invent reaction types from bare count');
assert.equal(countOnly.reactors.length, 0);

// Bare commentLikeCount alone does NOT fabricate reaction breakdown
assert.equal(
  resolveCommentReactions(makeComment({ id: 'bare-like-count', commentLikeCount: 4 })),
  null,
  'bare commentLikeCount without reaction payload returns null (no invented reactions)'
);

const richReactions = resolveCommentReactions(
  makeComment({
    id: 'rich',
    reactionSummary: {
      totalCount: 5,
      byType: { LIKE: 2, LOVE: 3, HAHA: 0 },
      reactors: [
        { id: 'u1', name: 'রাফি আহমেদ', type: 'LOVE', avatarUrl: 'https://example.com/u1.jpg' },
        { id: 'u2', name: 'তানভীর', type: 'LIKE', avatarUrl: 'javascript:alert(1)' },
        { id: 'u3', name: '   ', type: 'LOVE' }, // nameless skipped
      ],
    },
  })
);
assert.ok(richReactions);
assert.equal(richReactions.totalCount, 5);
assert.equal(richReactions.hasBreakdown, true);
assert.deepEqual(
  richReactions.types.map((t) => [t.type, t.count]),
  [
    ['LOVE', 3],
    ['LIKE', 2],
  ],
  'reaction types sorted by count desc, zero entries excluded'
);
assert.equal(richReactions.reactors.length, 2, 'nameless reactor skipped');
assert.equal(richReactions.reactors[0].avatarUrl, 'https://example.com/u1.jpg');
assert.equal(richReactions.reactors[1].avatarUrl, undefined, 'unsafe URL stripped');

// Derives byType from reactors list when summary omits byType
const derivedTypes = resolveCommentReactions(
  makeComment({
    id: 'derived',
    reactors: [
      { id: 'r1', name: 'সাদিয়া', type: 'CARE' },
      { id: 'r2', name: 'মাহিন', type: 'CARE' },
      { id: 'r3', name: 'নাহিদ', type: 'WOW' },
    ],
  })
);
assert.ok(derivedTypes);
assert.equal(derivedTypes.totalCount, 3);
assert.deepEqual(
  derivedTypes.types.map((t) => [t.type, t.count]),
  [
    ['CARE', 2],
    ['WOW', 1],
  ]
);

// Post reactions resolver
assert.equal(resolvePostReactions([]), null);
const postReacts = resolvePostReactions([
  makeComment({
    id: 'pc1',
    postReactions: {
      totalCount: 12,
      byType: { LIKE: 7, LOVE: 5 },
    },
  }),
]);
assert.ok(postReacts);
assert.equal(postReacts.totalCount, 12);
assert.deepEqual(postReacts.types.map((t) => t.type), ['LIKE', 'LOVE']);

// =============================================================================
// D & E) Static UI / scope / safety checks
// =============================================================================

const postViewSrc = fs.readFileSync('src/components/admin/chatbot/CommentPostView.tsx', 'utf8');
const panelSrc = fs.readFileSync('src/components/admin/chatbot/ChatBotConversationsPanel.tsx', 'utf8');
const reactionsSrc = fs.readFileSync('src/components/admin/chatbot/CommentReactions.tsx', 'utf8');
const apiClientSrc = fs.readFileSync('src/lib/chatBotApiClient.ts', 'utf8');
const quickRepliesSrc = fs.readFileSync('src/lib/chatQuickReplies.ts', 'utf8');

assert.match(postViewSrc, /getCommentDisplayTimestampIso/, 'CommentPostView uses single timestamp source');
assert.match(postViewSrc, /CommentReactionSummary/, 'CommentPostView integrates reactions summary');
assert.match(postViewSrc, /toFriendlyCommentErrorBn/, 'CommentPostView uses friendly Bangla error mapping');
assert.match(postViewSrc, /max-w-\[880px\]/, 'CommentPostView uses widened left-aligned 880px column');
assert.match(postViewSrc, /w-10 h-10 sm:w-9 sm:h-9 rounded-full/, 'Action buttons refined in Prompt 114 to circular icon-only row (>=40px mobile)');
assert.doesNotMatch(postViewSrc, /এই পোস্টের ছবি পাওয়া যায়নি/, 'Dashed missing-image placeholder removed');
assert.doesNotMatch(postViewSrc, /graph\.facebook\.com/i, 'No direct Graph API call in CommentPostView');
assert.doesNotMatch(reactionsSrc, /graph\.facebook\.com/i, 'No direct Graph API call in CommentReactions');
assert.match(reactionsSrc, /referrerPolicy="no-referrer"/, 'Reactor avatars use no-referrer');
assert.match(reactionsSrc, /রিঅ্যাক্টর তালিকা এখনো সিঙ্ক হয়নি/, 'Honest count-only reactions message present');

assert.doesNotMatch(panelSrc, /comments-toggle-hidden-btn/, 'Redundant left-pane hidden toggle removed');
assert.doesNotMatch(panelSrc, /showHiddenComments/, 'Dead showHiddenComments state removed');
assert.match(panelSrc, /showHiddenInAll=\{false\}/, 'CommentPostView keeps hidden strictly under লুকানো (N) chip');
assert.match(panelSrc, /c\.commentCreatedAt === undefined/, 'Poll merge preserves commentCreatedAt');
assert.match(panelSrc, /c\.reactionSummary === undefined/, 'Poll merge preserves reactionSummary');
assert.match(apiClientSrc, /toFriendlyCommentErrorBn/, 'API client sanitizes comment action errors');
assert.match(quickRepliesSrc, /৮০ টাকা/, 'Delivery quick reply ৮০ টাকা preserved');
assert.match(quickRepliesSrc, /১৩০ টাকা/, 'Delivery quick reply ১৩০ টাকা preserved');

console.log('prompt113-comment-sort-like-reactions-beauty-fix.test.ts PASSED');
