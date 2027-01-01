import type {
  ChatBotConversation,
  ChatBotMessage,
  CommentKeywordMatchType,
  CommentKeywordRule,
  Product,
  SiteSettings,
} from '../types/index.ts';
import {
  isGenericCustomerName,
  resolveConversationChannel,
  resolveCustomerDisplayName,
} from './chatBotChannelHelpers.ts';
import { formatRuleTemplate } from './chatBotRuleMatcher.ts';
import { formatDhakaTime, toBanglaDigits } from '../utils/formatters.ts';

export const UNKNOWN_COMMENT_POST_KEY = '__unknown_post__';
export const UNKNOWN_COMMENT_POST_TITLE = 'পোস্ট জানা নেই';
export const COMMENT_POST_COLLAPSE_STORAGE_KEY = 'kenax_comment_post_collapsed_v1';

export type CommentStatusFilterKey =
  | 'all'
  | 'unanswered'
  | 'answered'
  | 'private_replied'
  | 'hidden';

export type CommentSortKey = 'newest' | 'oldest' | 'unanswered_first';

export const COMMENT_STATUS_FILTER_LABELS: Record<CommentStatusFilterKey, string> = {
  all: 'সব',
  unanswered: 'উত্তর বাকি',
  answered: 'উত্তর দেওয়া',
  private_replied: 'প্রাইভেট রিপ্লাই দেওয়া',
  hidden: 'লুকানো',
};

export const COMMENT_SORT_LABELS: Record<CommentSortKey, string> = {
  newest: 'নতুন আগে',
  oldest: 'পুরনো আগে',
  unanswered_first: 'উত্তর বাকি আগে',
};

export const COMMENT_KEYWORD_MATCH_LABELS: Record<CommentKeywordMatchType, string> = {
  contains: 'ভেতরে থাকলেই',
  exact: 'হুবহু মিললে',
  startsWith: 'শুরুতে থাকলে',
};

export function isCommentConversation(conv?: Partial<ChatBotConversation> | null): boolean {
  return resolveConversationChannel(conv) === 'comments';
}

export function sanitizeOptionalCount(val: unknown): number | undefined {
  if (val === undefined || val === null || val === '') return undefined;
  const num = Number(val);
  return Number.isFinite(num) && num >= 0 ? Math.floor(num) : undefined;
}

export function isSafeHttpUrl(url?: string | null): boolean {
  const raw = String(url || '').trim();
  if (!raw) return false;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function getCommentPermalinkUrl(conv?: Partial<ChatBotConversation> | null): string | null {
  if (!conv) return null;
  if (isSafeHttpUrl(conv.commentUrl)) return String(conv.commentUrl).trim();
  if (isSafeHttpUrl(conv.postUrl)) return String(conv.postUrl).trim();
  return null;
}

export function formatRelativeBanglaTime(iso?: string, nowMs: number = Date.now()): string {
  if (!iso) return '';
  const parsed = Date.parse(iso);
  if (!Number.isFinite(parsed)) return '';
  const diffSec = Math.floor((nowMs - parsed) / 1000);
  if (diffSec < 0) return 'এইমাত্র';
  if (diffSec < 60) return 'এইমাত্র';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${toBanglaDigits(diffMin)} মি.`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${toBanglaDigits(diffHr)} ঘণ্টা`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 7) return `${toBanglaDigits(diffDay)} দিন`;
  try {
    return formatDhakaTime(iso);
  } catch {
    return '';
  }
}

export interface CommentPostStats {
  likeCount?: number;
  commentCount?: number;
  shareCount?: number;
  hasAny: boolean;
}

export function getCommentPostStats(conv?: Partial<ChatBotConversation> | null): CommentPostStats {
  const likeCount = sanitizeOptionalCount(conv?.postLikeCount);
  const commentCount = sanitizeOptionalCount(conv?.postCommentCount);
  const shareCount = sanitizeOptionalCount(conv?.postShareCount);
  return {
    ...(likeCount !== undefined ? { likeCount } : {}),
    ...(commentCount !== undefined ? { commentCount } : {}),
    ...(shareCount !== undefined ? { shareCount } : {}),
    hasAny: likeCount !== undefined || commentCount !== undefined || shareCount !== undefined,
  };
}

export interface CommentItemStats {
  likeCount?: number;
  replyCount?: number;
  hasAny: boolean;
}

export function getCommentItemStats(conv?: Partial<ChatBotConversation> | null): CommentItemStats {
  const likeCount = sanitizeOptionalCount(conv?.commentLikeCount);
  const replyCount = sanitizeOptionalCount(conv?.commentReplyCount);
  return {
    ...(likeCount !== undefined ? { likeCount } : {}),
    ...(replyCount !== undefined ? { replyCount } : {}),
    hasAny: likeCount !== undefined || replyCount !== undefined,
  };
}

export interface CommentLikeState {
  liked?: boolean;
  likeCount?: number;
}

export function resolveCommentLikeState(conv?: Partial<ChatBotConversation> | null): CommentLikeState {
  if (!conv) return {};
  const explicitLiked =
    typeof conv.commentLikedByPage === 'boolean'
      ? conv.commentLikedByPage
      : typeof conv.likedByPage === 'boolean'
        ? conv.likedByPage
        : typeof conv.pageLiked === 'boolean'
          ? conv.pageLiked
          : undefined;
  const likeCount = sanitizeOptionalCount(conv.commentLikeCount);
  return {
    ...(explicitLiked !== undefined ? { liked: explicitLiked } : {}),
    ...(likeCount !== undefined ? { likeCount } : {}),
  };
}

export function resolveMessageLikeState(msg?: Partial<ChatBotMessage> | null): CommentLikeState {
  if (!msg) return {};
  const explicitLiked =
    typeof msg.commentLikedByPage === 'boolean'
      ? msg.commentLikedByPage
      : typeof msg.likedByPage === 'boolean'
        ? msg.likedByPage
        : typeof msg.pageLiked === 'boolean'
          ? msg.pageLiked
          : undefined;
  const likeCount = sanitizeOptionalCount(msg.commentLikeCount ?? msg.likeCount);
  return {
    ...(explicitLiked !== undefined ? { liked: explicitLiked } : {}),
    ...(likeCount !== undefined ? { likeCount } : {}),
  };
}

export function isMessageStaffReply(msg: Partial<ChatBotMessage>): boolean {
  const anyMsg = msg as Partial<ChatBotMessage> & { eventType?: string };
  return Boolean(
    msg.senderType === 'staff' ||
      msg.sender === 'staff' ||
      anyMsg.eventType === 'human_reply' ||
      anyMsg.eventType === 'merchant_reply' ||
      msg.sourceBot === 'xadik_human'
  );
}

export interface DerivedCommentReplyState {
  statusKnown: boolean;
  hasPublicReply: boolean;
  hasPrivateReply: boolean;
  isHidden: boolean;
  isUnanswered: boolean;
  isAmbiguousUnknown: boolean;
}

/**
 * Honestly derives comment reply/moderation state from existing synced fields ONLY.
 * Never guesses "উত্তর বাকি" or "উত্তর দেওয়া" when status evidence is absent/ambiguous.
 */
export function deriveCommentReplyState(
  conv?: Partial<ChatBotConversation> | null
): DerivedCommentReplyState {
  if (!conv) {
    return {
      statusKnown: false,
      hasPublicReply: false,
      hasPrivateReply: false,
      isHidden: false,
      isUnanswered: false,
      isAmbiguousUnknown: true,
    };
  }

  const isHidden = Boolean(conv.isHidden);
  const msgs = Array.isArray(conv.messages) ? conv.messages : [];
  const explicitReplyStatus = conv.replyStatus;

  const hasPrivateReply = Boolean(
    conv.privateReplySent ||
      conv.privateReplySentAt ||
      conv.privateReplyConversationId ||
      explicitReplyStatus === 'private_replied' ||
      msgs.some((m) => m && (m.isPrivateReply || m.replyVisibility === 'private'))
  );

  const hasPublicReplyMsg = msgs.some(
    (m) =>
      m &&
      m.sender !== 'customer' &&
      !m.isPrivateReply &&
      m.replyVisibility !== 'private'
  );
  const explicitReplyCount = sanitizeOptionalCount(conv.commentReplyCount);
  const hasPublicReply = Boolean(
    hasPublicReplyMsg ||
      (explicitReplyCount !== undefined && explicitReplyCount > 0) ||
      explicitReplyStatus === 'answered'
  );

  // If the backend explicitly marked status as unknown, stay honestly unknown
  if (explicitReplyStatus === 'unknown' && !hasPublicReply && !hasPrivateReply && !isHidden) {
    return {
      statusKnown: false,
      hasPublicReply: false,
      hasPrivateReply: false,
      isHidden: false,
      isUnanswered: false,
      isAmbiguousUnknown: true,
    };
  }

  const hasCustomerMessage = msgs.some((m) => m && m.sender === 'customer');
  const hasExplicitEvidence = Boolean(
    isHidden ||
      hasPrivateReply ||
      hasPublicReply ||
      hasCustomerMessage ||
      explicitReplyCount !== undefined ||
      explicitReplyStatus === 'unanswered' ||
      typeof conv.privateReplySent === 'boolean'
  );

  const isUnanswered = Boolean(
    hasExplicitEvidence && !isHidden && !hasPublicReply && !hasPrivateReply
  );
  const isAmbiguousUnknown = !hasExplicitEvidence && !isHidden && !hasPublicReply && !hasPrivateReply;

  return {
    statusKnown: hasExplicitEvidence,
    hasPublicReply,
    hasPrivateReply,
    isHidden,
    isUnanswered,
    isAmbiguousUnknown,
  };
}

export interface CommentHiddenPartition {
  visible: ChatBotConversation[];
  hiddenCount: number;
}

export function partitionHiddenComments(
  convs: ChatBotConversation[],
  showHidden: boolean,
  keepOpenId?: string | null
): CommentHiddenPartition {
  let hiddenCount = 0;
  const visible: ChatBotConversation[] = [];
  for (const conv of convs || []) {
    const hidden = Boolean(conv.isHidden);
    if (hidden) hiddenCount += 1;
    if (!hidden || showHidden || (keepOpenId && conv.id === keepOpenId)) {
      visible.push(conv);
    }
  }
  return { visible, hiddenCount };
}

export interface PostCommentFilterCounts {
  all: number;
  unanswered: number;
  answered: number;
  private_replied: number;
  hidden: number;
}

export function computePostCommentFilterCounts(
  comments: ChatBotConversation[],
  showHiddenInAll = false
): PostCommentFilterCounts {
  const counts: PostCommentFilterCounts = {
    all: 0,
    unanswered: 0,
    answered: 0,
    private_replied: 0,
    hidden: 0,
  };

  for (const c of comments || []) {
    const st = deriveCommentReplyState(c);
    if (st.isHidden) {
      counts.hidden += 1;
      if (showHiddenInAll) counts.all += 1;
      // Hidden comments stay OUT of unanswered/answered/private_replied unless explicitly unhidden?
      // Prompt 112 E6: "লুকানো = hidden flag (111 hide; hidden comments appear ONLY in লুকানো filter and, dimmed, in সব only if the existing 111 hidden-toggle behaviour already showed them — otherwise keep them out of সব/উত্তর বাকি so staff are not re-prompted on spam)."
      continue;
    }
    counts.all += 1;
    if (st.hasPublicReply) counts.answered += 1;
    if (st.hasPrivateReply) counts.private_replied += 1;
    if (st.isUnanswered) counts.unanswered += 1;
  }

  return counts;
}

export function getCommentActivityMs(conv: Partial<ChatBotConversation>): number {
  return Date.parse(conv.updatedAt || conv.createdAt || '') || 0;
}

export function filterAndSortPostComments(
  comments: ChatBotConversation[],
  options: {
    filter: CommentStatusFilterKey;
    sort: CommentSortKey;
    search?: string;
    showHiddenInAll?: boolean;
  }
): ChatBotConversation[] {
  const { filter, sort, search = '', showHiddenInAll = false } = options;
  const q = search.normalize('NFC').trim().toLowerCase();

  const filtered = (comments || []).filter((conv) => {
    const st = deriveCommentReplyState(conv);

    if (filter === 'hidden') {
      if (!st.isHidden) return false;
    } else if (filter === 'all') {
      if (st.isHidden && !showHiddenInAll) return false;
    } else if (filter === 'unanswered') {
      if (st.isHidden || !st.isUnanswered) return false;
    } else if (filter === 'answered') {
      if (st.isHidden || !st.hasPublicReply) return false;
    } else if (filter === 'private_replied') {
      if (st.isHidden || !st.hasPrivateReply) return false;
    }

    if (q) {
      const hay = [
        resolveCustomerDisplayName(conv),
        conv.customerName,
        conv.profileName,
        conv.username,
        conv.keywordMatched,
        conv.linkedOrderNumber,
        ...(conv.messages || []).map((m) => m?.text || ''),
      ]
        .filter(Boolean)
        .join(' ')
        .normalize('NFC')
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }

    return true;
  });

  return [...filtered].sort((a, b) => {
    const aMs = getCommentActivityMs(a);
    const bMs = getCommentActivityMs(b);
    if (sort === 'oldest') {
      if (aMs !== bMs) return aMs - bMs;
      return String(a.id || '').localeCompare(String(b.id || ''));
    }
    if (sort === 'unanswered_first') {
      const aUnans = deriveCommentReplyState(a).isUnanswered ? 1 : 0;
      const bUnans = deriveCommentReplyState(b).isUnanswered ? 1 : 0;
      if (bUnans !== aUnans) return bUnans - aUnans;
    }
    if (bMs !== aMs) return bMs - aMs;
    return String(a.id || '').localeCompare(String(b.id || ''));
  });
}

export interface CommentPostGroup {
  groupKey: string;
  postId?: string;
  isUnknownPost: boolean;
  postTitle: string;
  postImageUrl?: string;
  postUrl?: string;
  postAuthorName?: string;
  postStats: CommentPostStats;
  comments: ChatBotConversation[];
  latestActivityMs: number;
  unreadCount: number;
  unansweredCount: number;
  answeredCount: number;
  privateRepliedCount: number;
  hiddenCount: number;
  visibleCommentCount: number;
}

export function groupCommentsByPost(comments: ChatBotConversation[]): CommentPostGroup[] {
  const byKey = new Map<string, ChatBotConversation[]>();
  for (const c of comments || []) {
    if (!c || !isCommentConversation(c)) continue;
    const rawPostId = String(c.postId || '').trim();
    const key = rawPostId || UNKNOWN_COMMENT_POST_KEY;
    const bucket = byKey.get(key);
    if (bucket) bucket.push(c);
    else byKey.set(key, [c]);
  }

  const groups: CommentPostGroup[] = [];
  for (const [groupKey, list] of byKey.entries()) {
    const isUnknownPost = groupKey === UNKNOWN_COMMENT_POST_KEY;
    const sortedComments = [...list].sort((a, b) => {
      const diff = getCommentActivityMs(b) - getCommentActivityMs(a);
      if (diff !== 0) return diff;
      return String(a.id || '').localeCompare(String(b.id || ''));
    });

    let postTitle = isUnknownPost ? UNKNOWN_COMMENT_POST_TITLE : '';
    let postImageUrl: string | undefined;
    let postUrl: string | undefined;
    let postAuthorName: string | undefined;
    let postLikeCount: number | undefined;
    let postCommentCount: number | undefined;
    let postShareCount: number | undefined;
    let unreadCount = 0;
    let unansweredCount = 0;
    let answeredCount = 0;
    let privateRepliedCount = 0;
    let hiddenCount = 0;
    let visibleCommentCount = 0;
    let latestActivityMs = 0;

    for (const c of sortedComments) {
      const ms = getCommentActivityMs(c);
      if (ms > latestActivityMs) latestActivityMs = ms;
      if ((c.unreadCount || 0) > 0 && !c.isHidden) unreadCount += 1;

      const replyState = deriveCommentReplyState(c);
      if (replyState.isHidden) {
        hiddenCount += 1;
      } else {
        visibleCommentCount += 1;
        if (replyState.isUnanswered) unansweredCount += 1;
        if (replyState.hasPublicReply) answeredCount += 1;
        if (replyState.hasPrivateReply) privateRepliedCount += 1;
      }

      if (!isUnknownPost && !postTitle) {
        const candidateTitle = String(c.postTitle || c.videoTitle || '').trim();
        if (candidateTitle) postTitle = candidateTitle;
      }
      if (!postImageUrl && isSafeHttpUrl(c.postImageUrl)) {
        postImageUrl = String(c.postImageUrl).trim();
      }
      if (!postUrl && isSafeHttpUrl(c.postUrl)) {
        postUrl = String(c.postUrl).trim();
      }
      if (!postAuthorName) {
        const authorCand = String(c.postAuthorName || c.pageName || '').trim();
        if (authorCand) postAuthorName = authorCand;
      }
      const st = getCommentPostStats(c);
      if (postLikeCount === undefined && st.likeCount !== undefined) postLikeCount = st.likeCount;
      if (postCommentCount === undefined && st.commentCount !== undefined) postCommentCount = st.commentCount;
      if (postShareCount === undefined && st.shareCount !== undefined) postShareCount = st.shareCount;
    }

    if (!postTitle) {
      postTitle = isUnknownPost
        ? UNKNOWN_COMMENT_POST_TITLE
        : `Facebook পোস্ট #${groupKey.slice(-6).toUpperCase()}`;
    }

    groups.push({
      groupKey,
      ...(isUnknownPost ? {} : { postId: groupKey }),
      isUnknownPost,
      postTitle,
      ...(postImageUrl ? { postImageUrl } : {}),
      ...(postUrl ? { postUrl } : {}),
      ...(postAuthorName ? { postAuthorName } : {}),
      postStats: {
        ...(postLikeCount !== undefined ? { likeCount: postLikeCount } : {}),
        ...(postCommentCount !== undefined ? { commentCount: postCommentCount } : {}),
        ...(postShareCount !== undefined ? { shareCount: postShareCount } : {}),
        hasAny:
          postLikeCount !== undefined ||
          postCommentCount !== undefined ||
          postShareCount !== undefined,
      },
      comments: sortedComments,
      latestActivityMs,
      unreadCount,
      unansweredCount,
      answeredCount,
      privateRepliedCount,
      hiddenCount,
      visibleCommentCount,
    });
  }

  return groups.sort((a, b) => {
    if (a.isUnknownPost !== b.isUnknownPost) return a.isUnknownPost ? 1 : -1;
    if (b.latestActivityMs !== a.latestActivityMs) {
      return b.latestActivityMs - a.latestActivityMs;
    }
    return a.groupKey.localeCompare(b.groupKey);
  });
}

export function readCollapsedCommentPostKeys(): Record<string, boolean> {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return {};
  try {
    const raw = localStorage.getItem(COMMENT_POST_COLLAPSE_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<string, boolean> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (v === true && k) out[k] = true;
    }
    return out;
  } catch {
    return {};
  }
}

export function writeCollapsedCommentPostKeys(map: Record<string, boolean>): void {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return;
  try {
    const compact: Record<string, boolean> = {};
    for (const [k, v] of Object.entries(map || {})) {
      if (v === true && k) compact[k] = true;
    }
    localStorage.setItem(COMMENT_POST_COLLAPSE_STORAGE_KEY, JSON.stringify(compact));
  } catch {}
}

export interface CommentStatusMarkers {
  hasPrivateReply: boolean;
  isHidden: boolean;
  keywordMatched: string;
  orderNumber: string;
  orderId: string;
  orderLinkFailed: boolean;
}

export function getCommentStatusMarkers(conv?: Partial<ChatBotConversation> | null): CommentStatusMarkers {
  if (!conv) {
    return {
      hasPrivateReply: false,
      isHidden: false,
      keywordMatched: '',
      orderNumber: '',
      orderId: '',
      orderLinkFailed: false,
    };
  }
  const hasPrivateReply = Boolean(
    conv.privateReplySent ||
      conv.privateReplySentAt ||
      conv.privateReplyConversationId ||
      (conv.messages || []).some((m) => m.isPrivateReply || m.replyVisibility === 'private')
  );
  const orderId = String(conv.linkedOrderId || conv.orderId || '').trim();
  const orderNumber = String(conv.linkedOrderNumber || orderId || '').trim();
  return {
    hasPrivateReply,
    isHidden: Boolean(conv.isHidden),
    keywordMatched: String(conv.keywordMatched || '').trim(),
    orderNumber,
    orderId,
    orderLinkFailed: Boolean(conv.orderLinkFailed),
  };
}

export interface CommentOrderPrefillPayload {
  conversationId: string;
  commentId: string;
  name?: string;
  phone?: string;
  source: 'comment';
  postTitle?: string;
  commentText?: string;
  commentUrl?: string;
  linkedProductId?: string;
  note: string;
}

export function extractPrimaryCustomerCommentText(conv?: Partial<ChatBotConversation> | null): string {
  if (!conv) return '';
  const customerMsgs = (conv.messages || []).filter((m) => m && m.sender === 'customer');
  if (customerMsgs.length > 0) {
    return String(customerMsgs[0].text || '').trim();
  }
  return String(conv.messages?.[0]?.text || '').trim();
}

export function buildCommentOrderPrefillPayload(
  conv: ChatBotConversation,
  products: Product[] = []
): CommentOrderPrefillPayload {
  const rawName = resolveCustomerDisplayName(conv);
  const hasRealName = Boolean(
    conv.customerName && !isGenericCustomerName(conv.customerName)
  ) || Boolean(conv.profileName && !isGenericCustomerName(conv.profileName));
  const safeName = hasRealName ? rawName : '';

  const commentText = extractPrimaryCustomerCommentText(conv);
  const postTitle = String(conv.postTitle || conv.videoTitle || '').trim();
  const linkUrl = getCommentPermalinkUrl(conv) || '';

  const noteLines = ['[Facebook কমেন্ট]'];
  if (postTitle) noteLines.push(`পোস্ট: ${postTitle}`);
  if (commentText) noteLines.push(`কমেন্ট: ${commentText}`);
  if (linkUrl) noteLines.push(`লিংক: ${linkUrl}`);

  const explicitProductId = String(
    conv.linkedProductId || conv.sessionMemory?.selectedProductId || ''
  ).trim();
  const matchedProd = explicitProductId
    ? products.find((p) => p && p.id === explicitProductId)
    : undefined;

  return {
    conversationId: conv.id,
    commentId: String(conv.commentId || conv.id).trim(),
    ...(safeName ? { name: safeName } : {}),
    ...(conv.customerPhone ? { phone: conv.customerPhone } : {}),
    source: 'comment',
    ...(postTitle ? { postTitle } : {}),
    ...(commentText ? { commentText } : {}),
    ...(linkUrl ? { commentUrl: linkUrl } : {}),
    ...(matchedProd ? { linkedProductId: matchedProd.id } : {}),
    note: noteLines.join('\n'),
  };
}

export interface KeywordRuleTestMatchResult {
  matched: boolean;
  rule?: CommentKeywordRule;
  replyText?: string;
  hideOnMatch?: boolean;
}

export function evaluateCommentKeywordRules(
  sampleComment: string,
  rules: CommentKeywordRule[],
  siteSettings?: Partial<SiteSettings> | null
): KeywordRuleTestMatchResult {
  const normText = String(sampleComment || '').normalize('NFC').trim().toLowerCase();
  if (!normText) return { matched: false };

  const ordered = [...(rules || [])]
    .filter((r) => r && r.enabled !== false && String(r.keyword || '').trim().length > 0)
    .sort((a, b) => (a.priority ?? 99) - (b.priority ?? 99));

  for (const rule of ordered) {
    const kw = String(rule.keyword || '').normalize('NFC').trim().toLowerCase();
    if (!kw) continue;
    let hit = false;
    if (rule.matchType === 'exact') {
      hit = normText === kw;
    } else if (rule.matchType === 'startsWith') {
      hit = normText.startsWith(kw);
    } else {
      hit = normText.includes(kw);
    }
    if (hit) {
      return {
        matched: true,
        rule,
        replyText: siteSettings
          ? formatRuleTemplate(rule.replyText, siteSettings as SiteSettings)
          : rule.replyText,
        hideOnMatch: Boolean(rule.hideOnMatch),
      };
    }
  }

  return { matched: false };
}

export function findDuplicateKeywordRule(
  draft: { id?: string; keyword: string; matchType: CommentKeywordMatchType },
  rules: CommentKeywordRule[]
): CommentKeywordRule | null {
  const kw = String(draft.keyword || '').normalize('NFC').trim().toLowerCase();
  if (!kw) return null;
  return (
    (rules || []).find(
      (r) =>
        r &&
        r.id !== draft.id &&
        r.matchType === draft.matchType &&
        String(r.keyword || '').normalize('NFC').trim().toLowerCase() === kw
    ) || null
  );
}
