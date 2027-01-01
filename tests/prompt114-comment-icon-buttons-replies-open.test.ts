import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  UNKNOWN_COMMENT_POST_KEY,
  UNKNOWN_COMMENT_POST_TITLE,
  groupCommentsByPost,
  resolveCommentPostId,
  resolveCommentPostTitle,
} from '../src/lib/commentInboxHelpers.ts';
import type { ChatBotConversation } from '../src/types/index.ts';

function makeComment(overrides: Partial<ChatBotConversation>): ChatBotConversation {
  return {
    id: 'c-1',
    visitorId: 'vis-1',
    visitorIp: '',
    channel: 'comments',
    status: 'active',
    humanTakeover: false,
    humanRequested: false,
    unreadCount: 0,
    messageCount: 1,
    createdAt: '2027-01-01T16:00:00.000Z',
    updatedAt: '2027-01-01T16:00:00.000Z',
    messages: [],
    ...overrides,
  } as ChatBotConversation;
}

// =============================================================================
// E) Regression restorations: post title & postId resolution
// =============================================================================

assert.equal(resolveCommentPostId(makeComment({ postId: '12345_67890' })), '12345_67890');
assert.equal(
  resolveCommentPostId(makeComment({ postId: '', commentId: '11223344_99887766' })),
  '11223344',
  'derives postId from 2-part Facebook commentId when postId is missing'
);
assert.equal(
  resolveCommentPostId(makeComment({ postId: '', commentId: '112233_445566_778899' })),
  '112233_445566',
  'derives pageId_postId from 3-part Facebook commentId when postId is missing'
);
assert.equal(resolveCommentPostId(makeComment({ postId: '', commentId: 'local-abc' })), '');

// postMessage fallback when postTitle is absent
assert.equal(
  resolveCommentPostTitle(makeComment({ postMessage: 'স্বাগতম KenaX BD-তে!' })),
  'স্বাগতম KenaX BD-তে!'
);
assert.equal(
  resolveCommentPostTitle(makeComment({ postTitle: 'নতুন পাঞ্জাবি', postMessage: 'অন্য লেখা' })),
  'নতুন পাঞ্জাবি'
);

// Grouping with postMessage (even without explicit postId) NEVER shows "পোস্ট জানা নেই"
const groupsWithMessageOnly = groupCommentsByPost([
  makeComment({
    id: 'cm-msg',
    commentId: '55566677_111222',
    postMessage: 'ঈদের নতুন কালেকশন চলে এসেছে',
    postLikeCount: 0,
    postCommentCount: 4,
    messages: [{ id: 'm1', sender: 'customer', text: 'দাম কত?', timestamp: '2027-01-01T16:00:00Z' }],
  }),
]);
assert.equal(groupsWithMessageOnly.length, 1);
assert.equal(groupsWithMessageOnly[0].groupKey, '55566677');
assert.equal(groupsWithMessageOnly[0].isUnknownPost, false);
assert.equal(groupsWithMessageOnly[0].postTitle, 'ঈদের নতুন কালেকশন চলে এসেছে');
assert.equal(groupsWithMessageOnly[0].postStats.likeCount, 0, 'real synced 0 preserved');
assert.equal(groupsWithMessageOnly[0].postStats.commentCount, 4);
assert.equal(groupsWithMessageOnly[0].postStats.shareCount, undefined, 'absent share stays undefined');

// Genuinely absent post identity & title still shows honest UNKNOWN_COMMENT_POST_TITLE
const groupsUnknown = groupCommentsByPost([
  makeComment({
    id: 'cm-unk',
    commentId: 'nocontext',
    messages: [{ id: 'm1', sender: 'customer', text: 'হাই', timestamp: '2027-01-01T16:00:00Z' }],
  }),
]);
assert.equal(groupsUnknown[0].groupKey, UNKNOWN_COMMENT_POST_KEY);
assert.equal(groupsUnknown[0].postTitle, UNKNOWN_COMMENT_POST_TITLE);

// Even if postId is absent, a real postTitle/postMessage is shown instead of "পোস্ট জানা নেই"
const groupsNoIdWithTitle = groupCommentsByPost([
  makeComment({
    id: 'cm-title-only',
    commentId: 'nocontext2',
    postMessage: 'ওয়েলকাম পোস্ট',
    messages: [{ id: 'm1', sender: 'customer', text: 'ভালো', timestamp: '2027-01-01T16:00:00Z' }],
  }),
]);
assert.equal(groupsNoIdWithTitle[0].postTitle, 'ওয়েলকাম পোস্ট');

// =============================================================================
// Static checks for A, B, C, E, F, G, H
// =============================================================================

const postViewSrc = fs.readFileSync('src/components/admin/chatbot/CommentPostView.tsx', 'utf8');
const panelSrc = fs.readFileSync('src/components/admin/chatbot/ChatBotConversationsPanel.tsx', 'utf8');
const reactionsSrc = fs.readFileSync('src/components/admin/chatbot/CommentReactions.tsx', 'utf8');
const indexHtmlSrc = fs.readFileSync('index.html', 'utf8');
const quickRepliesSrc = fs.readFileSync('src/lib/chatQuickReplies.ts', 'utf8');

// A) Icon-only action buttons + recognizable marks + accessible tooltips + ≥40px mobile targets
assert.match(postViewSrc, /const MessengerMarkIcon/, 'Messenger mark icon defined for private reply');
assert.match(postViewSrc, /const FacebookMarkIcon/, 'Facebook mark icon defined for Facebook link');
assert.match(postViewSrc, /role="tooltip"/, 'Accessible Bangla hover/focus tooltip present');
assert.match(postViewSrc, /w-10 h-10 sm:w-9 sm:h-9 rounded-full/, 'Uniform icon-only buttons with >=40px mobile tap target');
for (const actionBlock of [
  'data-testid="comment-action-private-reply"',
  'data-testid="comment-action-create-order"',
  'data-testid="comment-action-hide"',
  'data-testid="comment-action-unhide"',
  'data-testid="comment-action-facebook-link"',
]) {
  assert.ok(postViewSrc.includes(actionBlock), `Action button present: ${actionBlock}`);
}
// Ensure the 4 icon-only buttons do NOT contain visible <span> text labels inside the action row
const actionRowStart = postViewSrc.indexOf('data-testid={`comment-card-actions-${conv.id}`}');
const hideConfirmStart = postViewSrc.indexOf('{/* Hide Confirmation Bar */}');
assert.ok(actionRowStart > 0 && hideConfirmStart > actionRowStart);
const actionRowSlice = postViewSrc.slice(actionRowStart, hideConfirmStart);
assert.doesNotMatch(
  actionRowSlice,
  /<span>(প্রাইভেট রিপ্লাই|অর্ডার তৈরি করুন|লুকান|আবার দেখান|Facebook-এ দেখুন)<\/span>/,
  'No visible text labels inside the 4 icon-only action buttons'
);

// B) Replies OPEN by default with per-comment collapsible state
assert.match(postViewSrc, /const \[collapsedReplyIds, setCollapsedReplyIds\]/, 'Uses collapsedReplyIds (open by default)');
assert.doesNotMatch(postViewSrc, /expandedReplyIds/, 'Old default-collapsed expandedReplyIds removed');
assert.match(postViewSrc, /grid-rows-\[1fr\]/, 'Smooth CSS grid-rows height animation present');
assert.match(panelSrc, /key=\{selectedPostGroup\.groupKey\}/, 'CommentPostView resets cleanly when switching posts');

// C) Facebook-style inline reply box replacing bottom composer
assert.match(postViewSrc, /data-testid=\{`inline-reply-box-\$\{conv\.id\}`\}/, 'Inline reply box under parent comment');
assert.match(postViewSrc, /placeholder="উত্তর লিখুন…"/, 'Inline reply placeholder present');
assert.match(postViewSrc, /public-reply-slash-picker/, 'Slash quick replies inside inline box');
assert.match(postViewSrc, /data-testid="inline-reply-cancel"/, 'Inline cancel button present');
assert.doesNotMatch(postViewSrc, /Post-Level Public Reply Composer/, 'Duplicate bottom composer removed');

// E) Visible sort control on desktop AND mobile
assert.match(postViewSrc, /id="comment-sort-select"/, 'Sort select present');
assert.match(postViewSrc, /ArrowUpDown/, 'Sort icon present');
assert.doesNotMatch(
  postViewSrc,
  /hidden md:flex items-center gap-2 shrink-0 pl-2 border-l/,
  'Desktop sort no longer hidden below md breakpoint'
);
assert.match(panelSrc, /c\.postTitle === undefined/, 'Poll merge preserves postTitle');
assert.match(panelSrc, /c\.postImageUrl === undefined/, 'Poll merge preserves postImageUrl');
assert.match(panelSrc, /c\.postLikeCount === undefined/, 'Poll merge preserves postLikeCount');
assert.match(panelSrc, /c\.postCommentCount === undefined/, 'Poll merge preserves postCommentCount');

// F) Post picture shimmer + reserved thumbnail size in post list
assert.match(postViewSrc, /onLoad=\{\(\) => setPostImgLoaded\(true\)\}/, 'Post card image fade-in wired');
assert.match(panelSrc, /w-12 h-12 sm:w-14 sm:h-14/, 'Post list thumbnail reserved 48px mobile / 56px desktop');
assert.match(panelSrc, /animate-pulse/, 'Post list thumbnail shimmer while loading');

// G) Status chips wrap cleanly (no horizontal scroll hiding লুকানো) + Hind Siliguri already loaded
assert.match(indexHtmlSrc, /family=Hind\+Siliguri:wght@400;500;600;700/, 'Hind Siliguri already loaded in index.html');
assert.match(postViewSrc, /flex flex-wrap items-center gap-2/, 'Status chips wrap cleanly without hiding লুকানো');
assert.match(postViewSrc, /Hind_Siliguri/, 'Hind Siliguri explicitly applied in CommentPostView');
assert.match(panelSrc, /Hind_Siliguri/, 'Hind Siliguri applied in comment post list');
assert.match(reactionsSrc, /Hind_Siliguri/, 'Hind Siliguri applied in reactions dialog');
assert.doesNotMatch(postViewSrc, /overflow-x-auto scrollbar-none -mx-1 px-1 flex-1 min-w-0/, 'Horizontal scroll chip wrapper removed');

// Scope safety
assert.doesNotMatch(postViewSrc, /graph\.facebook\.com/i, 'No direct Graph API call in CommentPostView');
assert.doesNotMatch(reactionsSrc, /graph\.facebook\.com/i, 'No direct Graph API call in CommentReactions');
assert.match(quickRepliesSrc, /৮০ টাকা/, 'Delivery quick reply ৮০ টাকা preserved');
assert.match(quickRepliesSrc, /১৩০ টাকা/, 'Delivery quick reply ১৩০ টাকা preserved');

console.log('prompt114-comment-icon-buttons-replies-open.test.ts PASSED');
