import type {
  ChatBotConversation,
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

export const UNKNOWN_COMMENT_POST_KEY = '__unknown_post__';
export const UNKNOWN_COMMENT_POST_TITLE = 'পোস্ট জানা নেই';
export const COMMENT_POST_COLLAPSE_STORAGE_KEY = 'kenax_comment_post_collapsed_v1';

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

export interface CommentPostGroup {
  groupKey: string;
  postId?: string;
  isUnknownPost: boolean;
  postTitle: string;
  postImageUrl?: string;
  postUrl?: string;
  postStats: CommentPostStats;
  comments: ChatBotConversation[];
  latestActivityMs: number;
  unreadCount: number;
}

function getConversationActivityMs(conv: Partial<ChatBotConversation>): number {
  return Date.parse(conv.updatedAt || conv.createdAt || '') || 0;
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
      const diff = getConversationActivityMs(b) - getConversationActivityMs(a);
      if (diff !== 0) return diff;
      return String(a.id || '').localeCompare(String(b.id || ''));
    });

    let postTitle = isUnknownPost ? UNKNOWN_COMMENT_POST_TITLE : '';
    let postImageUrl: string | undefined;
    let postUrl: string | undefined;
    let postLikeCount: number | undefined;
    let postCommentCount: number | undefined;
    let postShareCount: number | undefined;
    let unreadCount = 0;
    let latestActivityMs = 0;

    for (const c of sortedComments) {
      const ms = getConversationActivityMs(c);
      if (ms > latestActivityMs) latestActivityMs = ms;
      if ((c.unreadCount || 0) > 0) unreadCount += 1;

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
