import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowUpDown,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  Loader2,
  MessageSquare,
  MessageSquareText,
  Paperclip,
  RotateCcw,
  Search,
  Send,
  Settings,
  Share2,
  ShoppingBag,
  Smile,
  ThumbsUp,
  UserCheck,
  X,
  Zap,
} from 'lucide-react';
import type {
  ChatBotConversation,
  ChatBotMessage,
  ChatBotQuickReply,
  Order,
  SiteSettings,
  StaffUser,
} from '../../../types';
import { CustomerAvatar } from '../../chat/CustomerAvatar';
import { resolveCustomerDisplayName } from '../../../lib/chatBotChannelHelpers';
import { dedupeConversationMessages } from '../../../lib/chatBotUnifiedSync';
import {
  resolveAdminInboxAiLabel,
  resolveAdminInboxStaffName,
  type StaffDirectoryEntryLike,
} from '../../../lib/chatBotDisplayLabels';
import {
  extractSlashQuickReplyQuery,
  filterQuickReplies,
  resolveQuickReplyPlaceholders,
} from '../../../lib/chatQuickReplies';
import { formatDhakaTime, toBanglaDigits } from '../../../utils/formatters';
import { getSafeWhatsAppMediaUrl } from '../WhatsAppMediaViewer';
import {
  COMMENT_SORT_LABELS,
  COMMENT_STATUS_FILTER_LABELS,
  computePostCommentFilterCounts,
  deriveCommentReplyState,
  extractPrimaryCustomerCommentText,
  filterAndSortPostComments,
  formatRelativeBanglaTime,
  getCommentDisplayTimestampIso,
  getCommentPermalinkUrl,
  getCommentStatusMarkers,
  isMessageStaffReply,
  isSafeHttpUrl,
  resolveCommentLikeState,
  resolveCommentReactions,
  resolveMessageLikeState,
  resolvePostReactions,
  toFriendlyCommentErrorBn,
  type CommentPostGroup,
  type CommentSortKey,
  type CommentStatusFilterKey,
} from '../../../lib/commentInboxHelpers';
import { CommentReactionSummary, CommentStaffReactControl } from './CommentReactions';
import {
  loadLocalCommentStaffReactions,
  toggleLocalCommentStaffReaction,
  type LocalCommentStaffReaction,
} from '../../../lib/chatMessageInteractions';
import type { MessageReactionEmoji } from '../../../types';

const QUICK_EMOJIS = ['😊', '🙏', '👍', '❤️', '✅', '🚚', '📦', '🛍️', '💬', '✨', '📞', '🤝'];
const INITIAL_VISIBLE_COMMENTS = 30;
const COMMENT_CLAMP_CHARS = 320;
const STATUS_FILTER_ORDER: CommentStatusFilterKey[] = [
  'all',
  'unanswered',
  'answered',
  'private_replied',
  'hidden',
];

const BANG_FONT_CLASS =
  "font-['Hind_Siliguri','Plus_Jakarta_Sans',system-ui,sans-serif] [letter-spacing:0]";

/** Recognizable Messenger bubble + bolt mark (private reply goes to Messenger) */
const MessengerMarkIcon: React.FC<{ className?: string }> = ({ className = 'w-[18px] h-[18px]' }) => (
  <svg
    viewBox="0 0 24 24"
    fill="currentColor"
    aria-hidden="true"
    className={className}
  >
    <path d="M12 2C6.477 2 2 6.145 2 11.243c0 2.91 1.454 5.504 3.726 7.2V22l3.405-1.869c.909.252 1.871.388 2.869.388 5.523 0 10-4.145 10-9.276S17.523 2 12 2zm1.003 12.466l-2.548-2.717-4.97 2.717 5.467-5.805 2.61 2.717 4.908-2.717-5.467 5.805z" />
  </svg>
);

/** Recognizable Facebook "f" mark (opens comment on Facebook) */
const FacebookMarkIcon: React.FC<{ className?: string }> = ({ className = 'w-[17px] h-[17px]' }) => (
  <svg
    viewBox="0 0 24 24"
    fill="currentColor"
    aria-hidden="true"
    className={className}
  >
    <path d="M13.5 21v-7.5H16l.375-3H13.5V8.625c0-.868.241-1.46 1.486-1.46h1.588V4.484A21.4 21.4 0 0014.26 4.37c-2.29 0-3.858 1.398-3.858 3.965V10.5H7.875v3h2.527V21h3.098z" />
  </svg>
);

/** Accessible hover/focus Bangla tooltip wrapping each icon-only action button */
const IconActionTooltip: React.FC<{
  label: string;
  children: React.ReactNode;
}> = ({ label, children }) => (
  <span className="relative inline-flex group/tip">
    {children}
    <span
      role="tooltip"
      className={`${BANG_FONT_CLASS} pointer-events-none select-none absolute left-1/2 -translate-x-1/2 bottom-full mb-2 z-30 whitespace-nowrap rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 px-2.5 py-1 text-[12px] font-medium leading-[1.3] shadow-md opacity-0 translate-y-1 transition-all duration-150 group-hover/tip:opacity-100 group-hover/tip:translate-y-0 group-focus-within/tip:opacity-100 group-focus-within/tip:translate-y-0`}
    >
      {label}
      <span
        aria-hidden="true"
        className="absolute left-1/2 -translate-x-1/2 top-full w-0 h-0 border-x-4 border-x-transparent border-t-4 border-t-slate-900 dark:border-t-slate-100"
      />
    </span>
  </span>
);

export interface CommentReplyTarget {
  conversationId: string;
  commentId: string;
  parentCommentId?: string;
  authorName: string;
  excerpt: string;
  isNestedReply: boolean;
}

export interface CommentPostViewProps {
  postGroup: CommentPostGroup;
  orders?: Order[];
  siteSettings?: SiteSettings;
  staffList?: StaffUser[];
  currentStaff?: StaffDirectoryEntryLike | null;
  quickReplies: ChatBotQuickReply[];
  canReply: boolean;
  showHiddenInAll: boolean;
  statusFilter: CommentStatusFilterKey;
  onChangeStatusFilter: (next: CommentStatusFilterKey) => void;
  sortKey: CommentSortKey;
  onChangeSortKey: (next: CommentSortKey) => void;
  postSearch: string;
  onChangePostSearch: (next: string) => void;
  highlightCommentId?: string | null;
  onClearHighlight?: () => void;
  onBackToPostList: () => void;
  onOpenQuickReplySettings?: () => void;
  onToggleCommentLike: (payload: {
    conversationId: string;
    commentId: string;
    nextLiked: boolean;
    messageId?: string;
  }) => Promise<{ liked: boolean; likeCount?: number }>;
  onSendPublicReply: (payload: {
    conversationId: string;
    commentId: string;
    parentCommentId?: string;
    text: string;
    imageUrl?: string;
  }) => Promise<void>;
  onSendPrivateReply: (conv: ChatBotConversation, message: string) => Promise<void>;
  onHideComment: (conv: ChatBotConversation) => Promise<void>;
  onUnhideComment: (conv: ChatBotConversation) => Promise<void>;
  onCreateOrderFromComment: (conv: ChatBotConversation) => void;
  creatingOrderId?: string | null;
  onViewOrder?: (orderId: string) => void;
  onRetryOrderLink?: (conv: ChatBotConversation) => Promise<void>;
  onOpenInboxConversation?: (conversationId: string) => void;
}

function getRealNestedReplyCommentId(reply: ChatBotMessage): string | null {
  // Worker stores the real Facebook reply-comment id in commentReplyId
  // when an AI/staff public reply is delivered to Facebook. Without
  // reading it, nested replies (id like ai-.../staff-...) had no real
  // id and the লাইক button never appeared under them.
  const anyReply = reply as ChatBotMessage & {
    commentReplyId?: string;
    replyCommentId?: string;
    facebookCommentId?: string;
  };
  const deliveredReplyId = String(
    anyReply.commentReplyId || anyReply.replyCommentId || anyReply.facebookCommentId || ''
  ).trim();
  if (deliveredReplyId) return deliveredReplyId;
  const explicit = String(reply.commentId || '').trim();
  if (explicit) return explicit;
  const rawId = String(reply.id || '').trim();
  if (!rawId || /^(staff|pr|ai|local|tmp)-/i.test(rawId)) return null;
  if (reply.externalMessageId && String(reply.externalMessageId).trim()) {
    return String(reply.externalMessageId).trim();
  }
  return rawId;
}

function getInlineTargetKey(conversationId: string, commentId: string): string {
  return `${conversationId}::${commentId}`;
}

export const CommentPostView: React.FC<CommentPostViewProps> = ({
  postGroup,
  orders = [],
  siteSettings,
  staffList = [],
  currentStaff,
  quickReplies,
  canReply,
  showHiddenInAll,
  statusFilter,
  onChangeStatusFilter,
  sortKey,
  onChangeSortKey,
  postSearch,
  onChangePostSearch,
  highlightCommentId,
  onClearHighlight,
  onBackToPostList,
  onOpenQuickReplySettings,
  onToggleCommentLike,
  onSendPublicReply,
  onSendPrivateReply,
  onHideComment,
  onUnhideComment,
  onCreateOrderFromComment,
  creatingOrderId,
  onViewOrder,
  onRetryOrderLink,
  onOpenInboxConversation,
}) => {
  const [postImgFailed, setPostImgFailed] = useState(false);
  const [postImgLoaded, setPostImgLoaded] = useState(false);
  const [visibleLimit, setVisibleLimit] = useState(INITIAL_VISIBLE_COMMENTS);
  const [expandedTextIds, setExpandedTextIds] = useState<Record<string, boolean>>({});
  // Prompt 114 B: Replies OPEN by default — only track manually collapsed comment IDs!
  const [collapsedReplyIds, setCollapsedReplyIds] = useState<Record<string, boolean>>({});

  // Per-comment transient UI states (private reply, hide confirm, errors, retry)
  const [openPrivateReplyId, setOpenPrivateReplyId] = useState<string | null>(null);
  const [privateDrafts, setPrivateDrafts] = useState<Record<string, string>>({});
  const [privateSendingId, setPrivateSendingId] = useState<string | null>(null);
  const [privateErrors, setPrivateErrors] = useState<Record<string, string>>({});
  const [privateSlashDismissed, setPrivateSlashDismissed] = useState<string | null>(null);
  const [privateQrIdx, setPrivateQrIdx] = useState(0);

  const [confirmHideId, setConfirmHideId] = useState<string | null>(null);
  const [hideBusyId, setHideBusyId] = useState<string | null>(null);
  const [hideErrors, setHideErrors] = useState<Record<string, string>>({});
  const [retryingOrderId, setRetryingOrderId] = useState<string | null>(null);

  // Like state overrides (optimistic ONLY during in-flight, always rolled back on failure)
  const [likeInFlightKeys, setLikeInFlightKeys] = useState<Record<string, boolean>>({});
  const likeInFlightRef = useRef<Record<string, boolean>>({});
  const [likeOverrides, setLikeOverrides] = useState<
    Record<string, { liked: boolean; likeCount?: number }>
  >({});
  const [likeToast, setLikeToast] = useState<{ key: string; text: string } | null>(null);
  const [staffCommentReactions, setStaffCommentReactions] = useState<
    Record<string, LocalCommentStaffReaction>
  >(() => loadLocalCommentStaffReactions());
  const likeToastTimerRef = useRef<number | null>(null);

  const showAutoDismissLikeToast = useCallback((key: string, text: string) => {
    if (likeToastTimerRef.current) {
      window.clearTimeout(likeToastTimerRef.current);
    }
    setLikeToast({ key, text });
    likeToastTimerRef.current = window.setTimeout(() => {
      setLikeToast((cur) => (cur?.key === key && cur.text === text ? null : cur));
      likeToastTimerRef.current = null;
    }, 4500);
  }, []);

  useEffect(() => {
    return () => {
      if (likeToastTimerRef.current) window.clearTimeout(likeToastTimerRef.current);
    };
  }, []);

  // Prompt 114 C: Facebook-style inline public reply box (single open box at a time)
  const [activeInlineReply, setActiveInlineReply] = useState<CommentReplyTarget | null>(null);
  const [inlineDrafts, setInlineDrafts] = useState<Record<string, string>>({});
  const [inlineImages, setInlineImages] = useState<Record<string, string>>({});
  const [inlineErrors, setInlineErrors] = useState<Record<string, string>>({});
  const [sendingInlineKey, setSendingInlineKey] = useState<string | null>(null);
  const [inlineSlashDismissed, setInlineSlashDismissed] = useState<string | null>(null);
  const [inlineQrIdx, setInlineQrIdx] = useState(0);
  const [showInlineEmoji, setShowInlineEmoji] = useState(false);

  const inlineTextareaRef = useRef<HTMLTextAreaElement>(null);
  const privateTextareaRef = useRef<HTMLTextAreaElement>(null);
  const inlineFileInputRef = useRef<HTMLInputElement>(null);
  const inlineEmojiRef = useRef<HTMLDivElement>(null);
  const commentRowRefs = useRef<Record<string, HTMLElement | null>>({});

  // Reset post-specific image state & collapse state when switching posts (polls never change groupKey)
  useEffect(() => {
    setPostImgFailed(false);
    setPostImgLoaded(false);
    setVisibleLimit(INITIAL_VISIBLE_COMMENTS);
    setCollapsedReplyIds({});
    setActiveInlineReply(null);
    setShowInlineEmoji(false);
    setConfirmHideId(null);
    setOpenPrivateReplyId(null);
    setLikeOverrides({});
    setLikeToast(null);
  }, [postGroup.groupKey]);

  useEffect(() => {
    setPostImgFailed(false);
    setPostImgLoaded(false);
  }, [postGroup.postImageUrl]);

  // Scroll & highlight deep-linked comment
  useEffect(() => {
    if (!highlightCommentId) return;
    const timer = window.setTimeout(() => {
      const targetEl = commentRowRefs.current[highlightCommentId];
      if (targetEl && typeof targetEl.scrollIntoView === 'function') {
        targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }, 120);
    const clearTimer = window.setTimeout(() => {
      onClearHighlight?.();
    }, 3500);
    return () => {
      window.clearTimeout(timer);
      window.clearTimeout(clearTimer);
    };
  }, [highlightCommentId, postGroup.groupKey, onClearHighlight]);

  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      if (inlineEmojiRef.current && !inlineEmojiRef.current.contains(e.target as Node)) {
        setShowInlineEmoji(false);
      }
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, []);

  const counts = useMemo(
    () => computePostCommentFilterCounts(postGroup.comments, showHiddenInAll),
    [postGroup.comments, showHiddenInAll]
  );

  const filteredComments = useMemo(
    () =>
      filterAndSortPostComments(postGroup.comments, {
        filter: statusFilter,
        sort: sortKey,
        search: postSearch,
        showHiddenInAll,
      }),
    [postGroup.comments, statusFilter, sortKey, postSearch, showHiddenInAll]
  );

  const visibleComments = useMemo(
    () => filteredComments.slice(0, visibleLimit),
    [filteredComments, visibleLimit]
  );

  const remainingCommentsCount = Math.max(0, filteredComments.length - visibleComments.length);

  const activeQuickRepliesTotal = useMemo(
    () => (quickReplies || []).filter((r) => r && r.active !== false).length,
    [quickReplies]
  );

  const activeInlineKey = activeInlineReply
    ? getInlineTargetKey(activeInlineReply.conversationId, activeInlineReply.commentId)
    : null;
  const activeInlineDraft = activeInlineKey ? inlineDrafts[activeInlineKey] || '' : '';
  const activeInlineImage = activeInlineKey ? inlineImages[activeInlineKey] || null : null;
  const activeInlineError = activeInlineKey ? inlineErrors[activeInlineKey] || null : null;
  const isInlineSending = Boolean(activeInlineKey && sendingInlineKey === activeInlineKey);

  // Inline public reply slash picker
  const inlineSlashQuery = extractSlashQuickReplyQuery(activeInlineDraft);
  const isInlineSlashOpen =
    canReply &&
    Boolean(activeInlineKey) &&
    inlineSlashQuery !== null &&
    inlineSlashDismissed !== `${activeInlineKey}:${activeInlineDraft}`;
  const inlineFilteredQrs = useMemo(
    () =>
      isInlineSlashOpen && inlineSlashQuery !== null
        ? filterQuickReplies(quickReplies, inlineSlashQuery)
        : [],
    [isInlineSlashOpen, quickReplies, inlineSlashQuery]
  );
  useEffect(() => {
    setInlineQrIdx(0);
  }, [inlineSlashQuery, activeInlineKey]);

  // Private reply slash picker
  const activePrivateDraft = openPrivateReplyId ? privateDrafts[openPrivateReplyId] || '' : '';
  const privateSlashQuery = extractSlashQuickReplyQuery(activePrivateDraft);
  const isPrivateSlashOpen =
    Boolean(openPrivateReplyId) &&
    privateSlashQuery !== null &&
    privateSlashDismissed !== activePrivateDraft;
  const privateFilteredQrs = useMemo(
    () =>
      isPrivateSlashOpen && privateSlashQuery !== null
        ? filterQuickReplies(quickReplies, privateSlashQuery)
        : [],
    [isPrivateSlashOpen, quickReplies, privateSlashQuery]
  );
  useEffect(() => {
    setPrivateQrIdx(0);
  }, [privateSlashQuery]);

  const activeInlineConversation = useMemo(
    () =>
      activeInlineReply
        ? postGroup.comments.find((c) => c.id === activeInlineReply.conversationId) || null
        : null,
    [activeInlineReply, postGroup.comments]
  );

  const toggleInlineReplyForTarget = useCallback((target: CommentReplyTarget) => {
    const targetKey = getInlineTargetKey(target.conversationId, target.commentId);
    setShowInlineEmoji(false);
    setInlineSlashDismissed(null);
    setActiveInlineReply((prev) => {
      if (prev && getInlineTargetKey(prev.conversationId, prev.commentId) === targetKey) {
        return null;
      }
      return target;
    });
    window.requestAnimationFrame(() => {
      window.setTimeout(() => {
        const el = inlineTextareaRef.current;
        if (!el) return;
        if (typeof el.scrollIntoView === 'function') {
          el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
        el.focus();
      }, 40);
    });
  }, []);

  const handleToggleLike = useCallback(
    async (opts: {
      likeKey: string;
      conversationId: string;
      commentId: string;
      messageId?: string;
      currentLiked: boolean;
      currentCount?: number;
    }) => {
      if (likeInFlightRef.current[opts.likeKey]) return;
      likeInFlightRef.current[opts.likeKey] = true;
      const nextLiked = !opts.currentLiked;
      const prevOverride = likeOverrides[opts.likeKey];
      const optimisticCount =
        opts.currentCount !== undefined
          ? Math.max(0, opts.currentCount + (nextLiked ? 1 : -1))
          : undefined;

      setLikeInFlightKeys((prev) => ({ ...prev, [opts.likeKey]: true }));
      setLikeToast((cur) => (cur?.key === opts.likeKey ? null : cur));
      setLikeOverrides((prev) => ({
        ...prev,
        [opts.likeKey]: {
          liked: nextLiked,
          ...(optimisticCount !== undefined ? { likeCount: optimisticCount } : {}),
        },
      }));

      try {
        const res = await onToggleCommentLike({
          conversationId: opts.conversationId,
          commentId: opts.commentId,
          nextLiked,
          messageId: opts.messageId,
        });
        setLikeOverrides((prev) => ({
          ...prev,
          [opts.likeKey]: {
            liked: res.liked,
            ...(res.likeCount !== undefined
              ? { likeCount: res.likeCount }
              : optimisticCount !== undefined
                ? { likeCount: optimisticCount }
                : {}),
          },
        }));
      } catch (err: unknown) {
        setLikeOverrides((prev) => {
          const copy = { ...prev };
          if (prevOverride) copy[opts.likeKey] = prevOverride;
          else delete copy[opts.likeKey];
          return copy;
        });
        showAutoDismissLikeToast(
          opts.likeKey,
          toFriendlyCommentErrorBn(err, nextLiked ? 'like' : 'unlike')
        );
      } finally {
        delete likeInFlightRef.current[opts.likeKey];
        setLikeInFlightKeys((prev) => {
          const copy = { ...prev };
          delete copy[opts.likeKey];
          return copy;
        });
      }
    },
    [likeOverrides, onToggleCommentLike, showAutoDismissLikeToast]
  );

  const handleInsertInlineQr = (item: ChatBotQuickReply) => {
    if (!activeInlineKey) return;
    const expanded = resolveQuickReplyPlaceholders(item.message, {
      conv: activeInlineConversation,
      orders,
      siteSettings,
    });
    setInlineDrafts((prev) => ({ ...prev, [activeInlineKey]: expanded }));
    setInlineSlashDismissed(null);
    window.requestAnimationFrame(() => {
      const el = inlineTextareaRef.current;
      if (!el) return;
      el.focus();
      el.style.height = 'auto';
      el.style.height = `${Math.min(el.scrollHeight, 120)}px`;
      el.setSelectionRange(expanded.length, expanded.length);
    });
  };

  const handleInsertPrivateQr = (conv: ChatBotConversation, item: ChatBotQuickReply) => {
    const expanded = resolveQuickReplyPlaceholders(item.message, {
      conv,
      orders,
      siteSettings,
    });
    setPrivateDrafts((prev) => ({ ...prev, [conv.id]: expanded }));
    setPrivateSlashDismissed(null);
    window.requestAnimationFrame(() => {
      const el = privateTextareaRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(expanded.length, expanded.length);
    });
  };

  const handlePickInlineImage = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !activeInlineKey) return;
    if (!file.type.startsWith('image/')) {
      setInlineErrors((prev) => ({
        ...prev,
        [activeInlineKey]: 'শুধুমাত্র ছবি ফাইল (PNG, JPG, WebP) যুক্ত করা যাবে',
      }));
      return;
    }
    if (file.size > 900 * 1024) {
      setInlineErrors((prev) => ({
        ...prev,
        [activeInlineKey]: 'ছবির আকার ৯০০KB এর মধ্যে হতে হবে',
      }));
      return;
    }
    const keySnapshot = activeInlineKey;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setInlineImages((prev) => ({ ...prev, [keySnapshot]: reader.result as string }));
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSubmitInlineReply = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!canReply || !activeInlineReply || !activeInlineKey || isInlineSending) return;
    const target = activeInlineReply;
    const targetKey = activeInlineKey;
    const text = (inlineDrafts[targetKey] || '').trim();
    const imageUrl = inlineImages[targetKey] || undefined;
    if ((!text || text === '/') && !imageUrl) return;

    setSendingInlineKey(targetKey);
    setInlineErrors((prev) => {
      const copy = { ...prev };
      delete copy[targetKey];
      return copy;
    });
    try {
      await onSendPublicReply({
        conversationId: target.conversationId,
        commentId: target.commentId,
        ...(target.parentCommentId ? { parentCommentId: target.parentCommentId } : {}),
        text: text === '/' ? '' : text,
        imageUrl,
      });
      // Ensure parent replies stay open so staff see the newly nested reply immediately
      setCollapsedReplyIds((prev) => {
        if (!prev[target.conversationId]) return prev;
        const copy = { ...prev };
        delete copy[target.conversationId];
        return copy;
      });
      setInlineDrafts((prev) => {
        const copy = { ...prev };
        delete copy[targetKey];
        return copy;
      });
      setInlineImages((prev) => {
        const copy = { ...prev };
        delete copy[targetKey];
        return copy;
      });
      setInlineSlashDismissed(null);
      setShowInlineEmoji(false);
      setActiveInlineReply((cur) =>
        cur && getInlineTargetKey(cur.conversationId, cur.commentId) === targetKey ? null : cur
      );
    } catch (err: unknown) {
      // Preserve draft text + target honestly on failure (never raw English/code text)
      setInlineErrors((prev) => ({
        ...prev,
        [targetKey]: toFriendlyCommentErrorBn(err, 'public_reply'),
      }));
    } finally {
      setSendingInlineKey((cur) => (cur === targetKey ? null : cur));
    }
  };

  const handleSubmitPrivate = async (conv: ChatBotConversation, e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const msg = (privateDrafts[conv.id] || '').trim();
    if (!msg || msg === '/' || privateSendingId) return;
    setPrivateSendingId(conv.id);
    setPrivateErrors((prev) => {
      const copy = { ...prev };
      delete copy[conv.id];
      return copy;
    });
    try {
      await onSendPrivateReply(conv, msg);
      setPrivateDrafts((prev) => {
        const copy = { ...prev };
        delete copy[conv.id];
        return copy;
      });
      setPrivateSlashDismissed(null);
      setOpenPrivateReplyId(null);
    } catch (err: unknown) {
      setPrivateErrors((prev) => ({
        ...prev,
        [conv.id]: toFriendlyCommentErrorBn(err, 'private_reply'),
      }));
    } finally {
      setPrivateSendingId(null);
    }
  };

  const handleConfirmHide = async (conv: ChatBotConversation) => {
    if (hideBusyId) return;
    setHideBusyId(conv.id);
    setHideErrors((prev) => {
      const copy = { ...prev };
      delete copy[conv.id];
      return copy;
    });
    try {
      await onHideComment(conv);
      setConfirmHideId(null);
    } catch (err: unknown) {
      setHideErrors((prev) => ({
        ...prev,
        [conv.id]: toFriendlyCommentErrorBn(err, 'hide'),
      }));
    } finally {
      setHideBusyId(null);
    }
  };

  const handleUnhide = async (conv: ChatBotConversation) => {
    if (hideBusyId) return;
    setHideBusyId(conv.id);
    setHideErrors((prev) => {
      const copy = { ...prev };
      delete copy[conv.id];
      return copy;
    });
    try {
      await onUnhideComment(conv);
    } catch (err: unknown) {
      setHideErrors((prev) => ({
        ...prev,
        [conv.id]: toFriendlyCommentErrorBn(err, 'unhide'),
      }));
    } finally {
      setHideBusyId(null);
    }
  };

  const pageLabel =
    postGroup.postAuthorName ||
    String(siteSettings?.siteName || '').trim() ||
    'Facebook পেজ';
  const showPostImage = Boolean(postGroup.postImageUrl && !postImgFailed);

  const emptyFilterLabel =
    statusFilter === 'unanswered'
      ? 'উত্তর বাকি কোনো কমেন্ট নেই'
      : statusFilter === 'answered'
        ? 'উত্তর দেওয়া কোনো কমেন্ট নেই'
        : statusFilter === 'private_replied'
          ? 'প্রাইভেট রিপ্লাই দেওয়া কোনো কমেন্ট নেই'
          : statusFilter === 'hidden'
            ? 'কোনো লুকানো কমেন্ট নেই'
            : postGroup.comments.length === 0
              ? 'এই পোস্টে এখনো কোনো কমেন্ট আসেনি'
              : 'এই ফিল্টারে কোনো কমেন্ট নেই';

  const postReactions = useMemo(
    () => resolvePostReactions(postGroup.comments),
    [postGroup.comments]
  );
  const pageInitial = (pageLabel.trim()[0] || 'K').toUpperCase();
  const staffInitial = (
    String(currentStaff?.name || 'K').trim()[0] || 'K'
  ).toUpperCase();

  const renderInlineReplyBox = (conv: ChatBotConversation) => {
    if (!canReply || !activeInlineReply || activeInlineReply.conversationId !== conv.id) {
      return null;
    }
    const targetKey = getInlineTargetKey(
      activeInlineReply.conversationId,
      activeInlineReply.commentId
    );
    const trimmed = activeInlineDraft.trim();
    const canSend =
      Boolean((trimmed && trimmed !== '/') || activeInlineImage) && !isInlineSending;

    return (
      <form
        data-testid={`inline-reply-box-${conv.id}`}
        onSubmit={(e) => void handleSubmitInlineReply(e)}
        className="mt-2.5 ml-1 sm:ml-2 pl-3 sm:pl-3.5 border-l-2 border-[#0084FF]/35 dark:border-sky-500/40 space-y-2"
      >
        {/* Subtle target context when replying to a nested reply */}
        {activeInlineReply.isNestedReply && (
          <div className="flex items-center justify-between gap-2 text-[12px] text-[#475569] dark:text-slate-300 leading-[1.4]">
            <span className="truncate">
              উত্তর দিচ্ছেন: <strong className="font-semibold text-[#0F172A] dark:text-white">{activeInlineReply.authorName}</strong>
            </span>
          </div>
        )}

        {/* Honest Bangla error (preserves draft + target) */}
        {activeInlineError && (
          <div
            role="alert"
            data-testid="comment-public-reply-error"
            className="px-3 py-2 rounded-xl bg-rose-50 dark:bg-rose-950/35 border border-rose-200 dark:border-rose-800 text-[12.5px] font-medium text-rose-700 dark:text-rose-300 flex items-center justify-between gap-2 leading-[1.45]"
          >
            <span className="inline-flex items-center gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span>{activeInlineError}</span>
            </span>
            <button
              type="button"
              aria-label="বন্ধ করুন"
              onClick={() =>
                setInlineErrors((prev) => {
                  const copy = { ...prev };
                  delete copy[targetKey];
                  return copy;
                })
              }
              className="p-0.5 cursor-pointer opacity-75 hover:opacity-100"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Attached image preview */}
        {activeInlineImage && (
          <div className="flex items-center gap-2.5 px-3 py-1.5 rounded-xl bg-[#F8FAFC] dark:bg-slate-800 border border-[#E5EAF1] dark:border-slate-700">
            <img
              src={activeInlineImage}
              alt="preview"
              className="w-10 h-10 rounded-lg object-cover border border-[#E5EAF1]"
            />
            <span className="text-[12.5px] text-[#475569] dark:text-slate-300 truncate flex-1">
              ছবি সংযুক্ত করা হয়েছে
            </span>
            <button
              type="button"
              aria-label="ছবি সরান"
              onClick={() =>
                setInlineImages((prev) => {
                  const copy = { ...prev };
                  delete copy[targetKey];
                  return copy;
                })
              }
              className="p-1 text-[#64748B] hover:text-rose-600 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Slash Quick Reply Picker inside inline box */}
        {isInlineSlashOpen && (
          <div
            data-testid="public-reply-slash-picker"
            role="listbox"
            aria-label="পাবলিক রিপ্লাই কুইক রিপ্লাই"
            className="rounded-xl bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-700 shadow-lg overflow-hidden"
          >
            <div className="px-3 py-2 border-b border-[#EEF2F7] dark:border-slate-800 flex items-center justify-between bg-[#FAFBFD] dark:bg-slate-950/60 text-[12.5px] font-semibold">
              <span className="inline-flex items-center gap-1.5 text-[#0F172A] dark:text-slate-100">
                <Zap className="w-3.5 h-3.5 text-[#0F766E]" />
                <span>কুইক রিপ্লাই</span>
              </span>
              {onOpenQuickReplySettings && (
                <button
                  type="button"
                  onClick={onOpenQuickReplySettings}
                  className="inline-flex items-center gap-1 text-[12px] font-medium text-[#0F766E] dark:text-teal-400 hover:underline cursor-pointer"
                >
                  <Settings className="w-3 h-3" />
                  <span>সেটিংস</span>
                </button>
              )}
            </div>
            {activeQuickRepliesTotal === 0 ? (
              <div className="p-3 text-center text-[12.5px] text-slate-500">
                কোনো কুইক রিপ্লাই নেই — সেটিংস থেকে যোগ করুন
              </div>
            ) : inlineFilteredQrs.length === 0 ? (
              <div className="p-2.5 text-center text-[12.5px] text-slate-500">
                কোনো মিল পাওয়া যায়নি
              </div>
            ) : (
              <div className="max-h-44 overflow-y-auto divide-y divide-[#F1F5F9] dark:divide-slate-800">
                {inlineFilteredQrs.map((qr, idx) => (
                  <button
                    key={qr.id}
                    type="button"
                    role="option"
                    aria-selected={idx === inlineQrIdx}
                    onMouseEnter={() => setInlineQrIdx(idx)}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      handleInsertInlineQr(qr);
                    }}
                    className={`w-full px-3 py-2 text-left cursor-pointer ${
                      idx === inlineQrIdx
                        ? 'bg-[#F0FDFA] dark:bg-teal-950/40'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'
                    }`}
                  >
                    <div className="flex items-center gap-2 text-[13px] font-semibold text-[#0F172A] dark:text-white">
                      <span className="truncate">{qr.title}</span>
                      {qr.shortcut && (
                        <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[11px] font-mono text-[#0F766E] dark:text-teal-300">
                          {qr.shortcut}
                        </span>
                      )}
                    </div>
                    <p className="text-[12px] text-slate-500 dark:text-slate-400 truncate">
                      {qr.message}
                    </p>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Facebook-style nested pill row: Staff Avatar + Input Pill + Send */}
        <div className="flex items-end gap-2">
          <span
            aria-hidden="true"
            className="w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-[#F0FDFA] dark:bg-teal-950/60 border border-[#99F6E4] dark:border-teal-800 text-[#0F766E] dark:text-teal-300 text-[12px] font-semibold flex items-center justify-center shrink-0 mb-0.5"
          >
            {staffInitial}
          </span>

          <div className="flex-1 min-w-0 flex items-end gap-1 rounded-[20px] bg-[#F1F5F9] dark:bg-slate-800/90 border border-[#E2E8F0] dark:border-slate-700 px-2.5 py-1.5 focus-within:bg-white dark:focus-within:bg-slate-900 focus-within:border-[#0084FF]/60 transition-colors">
            <input
              ref={inlineFileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              onChange={handlePickInlineImage}
              className="hidden"
            />

            <textarea
              ref={inlineTextareaRef}
              rows={1}
              data-testid="comment-public-reply-input"
              value={activeInlineDraft}
              onChange={(e) => {
                const val = e.target.value;
                setInlineDrafts((prev) => ({ ...prev, [targetKey]: val }));
                if (inlineSlashDismissed !== null) setInlineSlashDismissed(null);
                const el = inlineTextareaRef.current;
                if (el) {
                  el.style.height = 'auto';
                  el.style.height = `${Math.min(el.scrollHeight, 120)}px`;
                }
              }}
              onKeyDown={(e) => {
                if (isInlineSlashOpen) {
                  if (e.key === 'Escape') {
                    e.preventDefault();
                    setInlineSlashDismissed(`${targetKey}:${activeInlineDraft}`);
                    return;
                  }
                  if (inlineFilteredQrs.length > 0) {
                    if (e.key === 'ArrowDown') {
                      e.preventDefault();
                      setInlineQrIdx((i) => (i + 1) % inlineFilteredQrs.length);
                      return;
                    }
                    if (e.key === 'ArrowUp') {
                      e.preventDefault();
                      setInlineQrIdx(
                        (i) => (i - 1 + inlineFilteredQrs.length) % inlineFilteredQrs.length
                      );
                      return;
                    }
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      const chosen =
                        inlineFilteredQrs[inlineQrIdx] || inlineFilteredQrs[0];
                      if (chosen) handleInsertInlineQr(chosen);
                      return;
                    }
                  }
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  setActiveInlineReply(null);
                  setShowInlineEmoji(false);
                  return;
                }
                if (e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.metaKey) {
                  e.preventDefault();
                  if (canSend) void handleSubmitInlineReply();
                }
              }}
              placeholder="উত্তর লিখুন…"
              className="flex-1 min-w-0 min-h-[28px] max-h-[120px] py-1 px-1 bg-transparent text-[14.5px] leading-[1.5] text-[#0F172A] dark:text-white placeholder:text-[#64748B] dark:placeholder:text-slate-400 focus:outline-none resize-none overflow-y-auto"
            />

            <button
              type="button"
              onClick={() => inlineFileInputRef.current?.click()}
              title="ছবি যুক্ত করুন"
              aria-label="ছবি যুক্ত করুন"
              className="w-7 h-7 rounded-full hover:bg-slate-200/80 dark:hover:bg-slate-700 text-[#64748B] dark:text-slate-400 flex items-center justify-center shrink-0 cursor-pointer"
            >
              <Paperclip className="w-3.5 h-3.5" />
            </button>

            <div className="relative shrink-0" ref={inlineEmojiRef}>
              <button
                type="button"
                onClick={() => setShowInlineEmoji((prev) => !prev)}
                title="ইমোজি"
                aria-label="ইমোজি"
                className="w-7 h-7 rounded-full hover:bg-slate-200/80 dark:hover:bg-slate-700 text-[#64748B] dark:text-slate-400 flex items-center justify-center cursor-pointer"
              >
                <Smile className="w-3.5 h-3.5" />
              </button>
              {showInlineEmoji && (
                <div className="absolute right-0 bottom-9 z-40 p-2 rounded-xl bg-white dark:bg-slate-900 border border-[#E5EAF1] dark:border-slate-700 shadow-lg grid grid-cols-6 gap-1 w-52">
                  {QUICK_EMOJIS.map((emoji) => (
                    <button
                      key={emoji}
                      type="button"
                      onClick={() => {
                        setInlineDrafts((prev) => ({
                          ...prev,
                          [targetKey]: (prev[targetKey] || '') + emoji,
                        }));
                        setShowInlineEmoji(false);
                        inlineTextareaRef.current?.focus();
                      }}
                      className="h-8 rounded-lg hover:bg-[#F4F6FA] dark:hover:bg-slate-800 text-base flex items-center justify-center cursor-pointer"
                    >
                      {emoji}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <button
              type="button"
              data-testid="inline-reply-cancel"
              title="বাতিল করুন"
              aria-label="উত্তর বাতিল করুন"
              onClick={() => {
                setActiveInlineReply(null);
                setShowInlineEmoji(false);
              }}
              className="w-7 h-7 rounded-full hover:bg-slate-200/80 dark:hover:bg-slate-700 text-[#64748B] dark:text-slate-400 flex items-center justify-center shrink-0 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>

            <button
              type="submit"
              data-testid="comment-public-reply-send"
              title="উত্তর পাঠান"
              aria-label="উত্তর পাঠান"
              disabled={!canSend}
              className={`w-8 h-8 rounded-full inline-flex items-center justify-center shrink-0 transition-colors ${
                canSend
                  ? 'bg-[#0084FF] hover:bg-[#006FE0] text-white cursor-pointer'
                  : 'bg-[#CBD5E1]/70 dark:bg-slate-700 text-[#94A3B8] dark:text-slate-500 cursor-not-allowed'
              }`}
            >
              {isInlineSending ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Send className="w-3.5 h-3.5" />
              )}
            </button>
          </div>
        </div>
      </form>
    );
  };

  return (
    <div
      data-testid="comment-post-view"
      className={`${BANG_FONT_CLASS} relative flex-1 min-h-0 flex flex-col bg-[#F8FAFC] dark:bg-slate-950/60`}
    >
      {/* Mobile Back Bar */}
      <div className="lg:hidden px-3.5 py-2.5 bg-white dark:bg-slate-900 border-b border-[#EEF2F7] dark:border-slate-800 flex items-center gap-2 shrink-0">
        <button
          type="button"
          data-testid="comment-post-back-btn"
          onClick={onBackToPostList}
          className="h-9 px-3 rounded-full bg-[#F4F6FA] dark:bg-slate-800 hover:bg-slate-200/70 dark:hover:bg-slate-700 text-[13px] font-medium text-[#334155] dark:text-slate-200 inline-flex items-center gap-1.5 cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>পোস্ট তালিকা</span>
        </button>
      </div>

      {/* Scrollable Post Card + Filter/Sort Bar + All Comments List */}
      <div
        data-no-translate="true"
        data-chat-content="true"
        className="flex-1 min-h-0 overflow-y-auto admin-sidebar-scroll"
      >
        <div className="w-full max-w-[880px] px-3.5 sm:px-6 lg:px-7 py-4 sm:py-5 space-y-4">
          {/* 1) Post Card at Top (with real image + shimmer when present; clean text-post when absent) */}
          <article
            data-testid="comment-post-card"
            className="rounded-2xl bg-white dark:bg-slate-900 border border-[#E5EAF1] dark:border-slate-800 shadow-[0_1px_3px_rgba(15,23,42,0.04)] overflow-hidden"
          >
            {/* Header identity row */}
            <div className="px-4 sm:px-5 pt-4 pb-3 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <span
                  aria-hidden="true"
                  className="w-10 h-10 rounded-full bg-amber-100/90 dark:bg-amber-950/60 border border-amber-200/80 dark:border-amber-800/60 text-amber-800 dark:text-amber-300 text-[15px] font-semibold flex items-center justify-center shrink-0"
                >
                  {postGroup.isUnknownPost ? (
                    <MessageSquareText className="w-4 h-4" strokeWidth={1.9} />
                  ) : (
                    pageInitial
                  )}
                </span>
                <div className="min-w-0">
                  <div className="text-[15px] font-semibold text-[#0F172A] dark:text-white truncate leading-[1.35]">
                    {postGroup.isUnknownPost && !postGroup.postAuthorName
                      ? 'পোস্টের তথ্য পাওয়া যায়নি'
                      : pageLabel}
                  </div>
                  <div className="text-[12.5px] text-[#64748B] dark:text-slate-400 flex items-center gap-1.5 leading-[1.35]">
                    <span>Facebook পোস্ট</span>
                    {postGroup.latestActivityMs > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">
                          {formatDhakaTime(new Date(postGroup.latestActivityMs).toISOString())}
                        </span>
                      </>
                    )}
                  </div>
                </div>
              </div>

              {postGroup.postUrl && isSafeHttpUrl(postGroup.postUrl) && (
                <a
                  href={postGroup.postUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  data-testid="comment-post-card-fb-link"
                  className="h-9 sm:h-8 px-3 rounded-full border border-[#E2E8F0] dark:border-slate-700 bg-transparent hover:bg-[#EFF6FF] dark:hover:bg-sky-950/40 text-[12.5px] font-medium text-[#475569] dark:text-slate-300 hover:text-[#1877F2] dark:hover:text-sky-300 hover:border-[#BFDBFE] inline-flex items-center gap-1.5 shrink-0 transition-colors"
                >
                  <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                  <span className="hidden sm:inline">Facebook-এ দেখুন</span>
                  <span className="sm:hidden">Facebook</span>
                </a>
              )}
            </div>

            {/* Post body text */}
            <div className={`px-4 sm:px-5 ${showPostImage ? 'pb-3.5' : 'pb-4'}`}>
              <h3 className="text-[16px] sm:text-[17px] font-semibold text-[#0F172A] dark:text-white leading-[1.5] whitespace-pre-wrap break-words">
                {postGroup.postTitle}
              </h3>
            </div>

            {/* Post image ONLY when a real image exists (shimmer while loading + fade-in; no dashed box on text-only posts) */}
            {showPostImage && (
              <div className="relative bg-[#F1F5F9] dark:bg-slate-950/70 border-y border-[#EEF2F7] dark:border-slate-800 overflow-hidden aspect-[16/10] sm:aspect-auto sm:max-h-[380px] flex items-center justify-center">
                {!postImgLoaded && (
                  <div
                    aria-hidden="true"
                    className="w-full h-56 sm:h-72 bg-slate-200/70 dark:bg-slate-800/70 animate-pulse"
                  />
                )}
                <img
                  src={postGroup.postImageUrl}
                  alt={postGroup.postTitle}
                  referrerPolicy="no-referrer"
                  loading="eager"
                  onLoad={() => setPostImgLoaded(true)}
                  onError={() => setPostImgFailed(true)}
                  className={`w-full h-full max-h-[380px] object-cover block transition-opacity duration-300 ${
                    postImgLoaded ? 'opacity-100' : 'opacity-0 absolute inset-0'
                  }`}
                />
              </div>
            )}

            {/* Post Stats Footer (clean icons + Bangla numerals; real synced 0 shows ০; absent omitted) */}
            <div className="px-4 sm:px-5 py-2.5 bg-[#FAFBFD] dark:bg-slate-950/40 border-t border-[#F1F5F9] dark:border-slate-800/80 flex flex-wrap items-center justify-between gap-2 text-[12.5px] text-[#475569] dark:text-slate-300 tabular-nums leading-[1.4]">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                {postReactions && (
                  <CommentReactionSummary
                    reactions={postReactions}
                    testId="post-reaction-summary"
                    compact
                  />
                )}
                {postGroup.postStats.hasAny ? (
                  <>
                    {!postReactions && postGroup.postStats.likeCount !== undefined && (
                      <span className="inline-flex items-center gap-1.5 font-medium">
                        <ThumbsUp className="w-3.5 h-3.5 text-[#64748B] dark:text-slate-400 shrink-0" strokeWidth={1.9} aria-hidden="true" />
                        <span>লাইক <strong className="font-semibold text-[#0F172A] dark:text-white">{toBanglaDigits(postGroup.postStats.likeCount)}</strong></span>
                      </span>
                    )}
                    {postGroup.postStats.commentCount !== undefined && (
                      <span className="inline-flex items-center gap-1.5 font-medium">
                        <MessageSquare className="w-3.5 h-3.5 text-[#64748B] dark:text-slate-400 shrink-0" strokeWidth={1.9} aria-hidden="true" />
                        <span>কমেন্ট <strong className="font-semibold text-[#0F172A] dark:text-white">{toBanglaDigits(postGroup.postStats.commentCount)}</strong></span>
                      </span>
                    )}
                    {postGroup.postStats.shareCount !== undefined && (
                      <span className="inline-flex items-center gap-1.5 font-medium">
                        <Share2 className="w-3.5 h-3.5 text-[#64748B] dark:text-slate-400 shrink-0" strokeWidth={1.9} aria-hidden="true" />
                        <span>শেয়ার <strong className="font-semibold text-[#0F172A] dark:text-white">{toBanglaDigits(postGroup.postStats.shareCount)}</strong></span>
                      </span>
                    )}
                  </>
                ) : !postReactions ? (
                  <span className="text-[#64748B] dark:text-slate-400">
                    এই পোস্টে {toBanglaDigits(postGroup.comments.length)}টি সংরক্ষিত কমেন্ট
                  </span>
                ) : null}
              </div>

              {postGroup.unansweredCount > 0 && (
                <span className="px-2.5 py-0.5 rounded-full bg-[#FFF7ED] dark:bg-orange-950/55 border border-[#FED7AA] dark:border-orange-900/60 text-[#C2410C] dark:text-orange-300 text-[12px] font-semibold">
                  উত্তর বাকি {toBanglaDigits(postGroup.unansweredCount)}টি
                </span>
              )}
            </div>
          </article>

          {/* 2) Status Filter Chips (wrap cleanly on mobile — NO horizontal scroll hiding লুকানো) + ALWAYS visible Sort selector */}
          <div className="rounded-2xl bg-white dark:bg-slate-900 border border-[#E5EAF1] dark:border-slate-800 shadow-[0_1px_2px_rgba(15,23,42,0.03)] p-3 sm:p-4 space-y-3">
            <div className="flex flex-col gap-2.5">
              <div
                role="tablist"
                aria-label="কমেন্ট স্ট্যাটাস ফিল্টার"
                className="flex flex-wrap items-center gap-2"
              >
                {STATUS_FILTER_ORDER.map((fk) => {
                  const count = counts[fk];
                  const isActive = statusFilter === fk;
                  const isUnansweredAttention = fk === 'unanswered' && count > 0 && !isActive;

                  const activeClass =
                    fk === 'unanswered'
                      ? 'bg-[#EA580C] border-[#EA580C] text-white shadow-xs'
                      : fk === 'answered'
                        ? 'bg-[#0F766E] border-[#0F766E] text-white shadow-xs'
                        : fk === 'private_replied'
                          ? 'bg-[#0070E0] border-[#0070E0] text-white shadow-xs'
                          : fk === 'hidden'
                            ? 'bg-[#334155] dark:bg-slate-200 border-[#334155] dark:border-slate-200 text-white dark:text-slate-900 shadow-xs'
                            : 'bg-[#0F172A] dark:bg-white border-[#0F172A] dark:border-white text-white dark:text-slate-900 shadow-xs';

                  const inactiveClass = isUnansweredAttention
                    ? 'bg-[#FFF7ED] dark:bg-orange-950/45 border-[#FDBA74] dark:border-orange-800/80 text-[#C2410C] dark:text-orange-300 hover:bg-[#FFEDD5] dark:hover:bg-orange-900/50'
                    : count === 0
                      ? 'bg-[#F8FAFC] dark:bg-slate-800/40 border-[#E5EAF1] dark:border-slate-800 text-[#64748B] dark:text-slate-400 hover:bg-[#F1F5F9] dark:hover:bg-slate-800/70'
                      : 'bg-[#F4F6FA] dark:bg-slate-800/75 border-[#E2E8F0] dark:border-slate-700/80 text-[#1E293B] dark:text-slate-200 hover:bg-[#E9EEF5] dark:hover:bg-slate-800';

                  return (
                    <button
                      key={fk}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      data-testid={`post-comment-filter-${fk}`}
                      onClick={() => {
                        onChangeStatusFilter(fk);
                        setVisibleLimit(INITIAL_VISIBLE_COMMENTS);
                      }}
                      className={`h-9 px-3.5 rounded-full border text-[13px] font-medium leading-none inline-flex items-center gap-1.5 cursor-pointer transition-all active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/40 ${
                        isActive ? activeClass : inactiveClass
                      }`}
                    >
                      <span>{COMMENT_STATUS_FILTER_LABELS[fk]}</span>
                      <span
                        className={`min-w-[20px] h-5 px-1.5 rounded-full text-[11.5px] font-semibold inline-flex items-center justify-center tabular-nums leading-none ${
                          isActive
                            ? 'bg-white/22 dark:bg-black/15 text-current'
                            : isUnansweredAttention
                              ? 'bg-[#FED7AA]/75 dark:bg-orange-900/60 text-[#9A3412] dark:text-orange-200'
                              : 'bg-white dark:bg-slate-900/70 text-[#475569] dark:text-slate-300'
                        }`}
                      >
                        {toBanglaDigits(count)}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Search within post + ALWAYS visible Sort selector (matching height/radius/font) */}
              <div className="flex flex-col sm:flex-row sm:items-center gap-2 pt-0.5">
                <div className="relative flex-1 min-w-0">
                  <Search className="w-3.5 h-3.5 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    data-testid="post-comment-search-input"
                    value={postSearch}
                    onChange={(e) => onChangePostSearch(e.target.value)}
                    placeholder="এই পোস্টের কমেন্টে নাম বা লেখা খুঁজুন..."
                    className="w-full h-9 pl-8 pr-8 rounded-full border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 text-[13px] text-[#0F172A] dark:text-white placeholder:text-[#64748B] dark:placeholder:text-slate-400 focus:outline-none focus:bg-white dark:focus:bg-slate-900 focus:border-[#0F766E]/60 transition-colors"
                  />
                  {postSearch && (
                    <button
                      type="button"
                      data-testid="post-comment-search-clear"
                      onClick={() => onChangePostSearch('')}
                      aria-label="সার্চ মুছুন"
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 w-5 h-5 rounded-full hover:bg-slate-200 dark:hover:bg-slate-700 text-[#64748B] flex items-center justify-center cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>

                {/* Visible Sort Selector (always shown on desktop AND mobile) */}
                <div className="relative shrink-0 inline-flex items-center">
                  <ArrowUpDown
                    className="w-3.5 h-3.5 text-[#475569] dark:text-slate-300 absolute left-3 pointer-events-none"
                    aria-hidden="true"
                  />
                  <label htmlFor="comment-sort-select" className="sr-only">
                    ক্রম সাজান
                  </label>
                  <select
                    id="comment-sort-select"
                    data-testid="post-comment-sort-select"
                    value={sortKey}
                    onChange={(e) => onChangeSortKey(e.target.value as CommentSortKey)}
                    className="w-full sm:w-auto h-9 pl-8 pr-8 rounded-full border border-[#E2E8F0] dark:border-slate-700 bg-[#F4F6FA] dark:bg-slate-800/80 hover:bg-[#E9EEF5] dark:hover:bg-slate-800 text-[13px] font-medium text-[#1E293B] dark:text-slate-100 focus:outline-none focus:border-[#0F766E]/60 cursor-pointer appearance-none"
                  >
                    {(Object.keys(COMMENT_SORT_LABELS) as CommentSortKey[]).map((sk) => (
                      <option key={sk} value={sk}>
                        {COMMENT_SORT_LABELS[sk]}
                      </option>
                    ))}
                  </select>
                  <ChevronDown
                    className="w-3.5 h-3.5 text-[#64748B] dark:text-slate-400 absolute right-3 pointer-events-none"
                    aria-hidden="true"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* 3) ALL Comments of This Post */}
          {visibleComments.length === 0 ? (
            <div
              data-testid="post-comments-empty-state"
              className="rounded-2xl bg-white dark:bg-slate-900 border border-[#E5EAF1] dark:border-slate-800 py-14 px-6 text-center space-y-2"
            >
              <MessageSquareText
                className="w-8 h-8 mx-auto text-[#CBD5E1] dark:text-slate-600"
                strokeWidth={1.5}
              />
              <p className="text-[14.5px] font-semibold text-[#334155] dark:text-slate-200">
                {postSearch.trim() ? 'কোনো মিল পাওয়া যায়নি' : emptyFilterLabel}
              </p>
              {postSearch.trim() && (
                <button
                  type="button"
                  onClick={() => onChangePostSearch('')}
                  className="mt-1 h-9 px-3.5 rounded-full border border-[#E2E8F0] dark:border-slate-700 text-[13px] font-medium text-[#475569] dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                >
                  সার্চ মুছুন
                </button>
              )}
            </div>
          ) : (
            <div
              data-testid="post-comments-list"
              className="rounded-2xl bg-white dark:bg-slate-900 border border-[#E5EAF1] dark:border-slate-800 shadow-[0_1px_2px_rgba(15,23,42,0.03)] divide-y divide-[#EEF2F7] dark:divide-slate-800 overflow-visible"
            >
              {visibleComments.map((conv) => {
                const commenterName = resolveCustomerDisplayName(conv);
                const allMsgs = dedupeConversationMessages(conv.messages || []);
                const primaryMsg =
                  allMsgs.find((m) => m.sender === 'customer') || allMsgs[0] || null;
                const nestedReplies = primaryMsg
                  ? allMsgs.filter((m) => m.id !== primaryMsg.id)
                  : [];
                const publicNestedReplies = nestedReplies.filter(
                  (r) => !r.isPrivateReply && r.replyVisibility !== 'private'
                );
                const privateNestedReplies = nestedReplies.filter(
                  (r) => r.isPrivateReply || r.replyVisibility === 'private'
                );

                const replyState = deriveCommentReplyState(conv);
                const markers = getCommentStatusMarkers(conv);
                const permalinkUrl = getCommentPermalinkUrl(conv);
                const isUnread = (conv.unreadCount || 0) > 0 && !replyState.isHidden;
                const isHighlighted =
                  Boolean(highlightCommentId) &&
                  (conv.id === highlightCommentId || conv.commentId === highlightCommentId);

                const commentText =
                  primaryMsg?.text || extractPrimaryCustomerCommentText(conv);
                const isLongComment = commentText.length > COMMENT_CLAMP_CHARS;
                const isTextExpanded = Boolean(expandedTextIds[conv.id]);
                const shownCommentText =
                  isLongComment && !isTextExpanded
                    ? `${commentText.slice(0, COMMENT_CLAMP_CHARS).trimEnd()}…`
                    : commentText;

                const attachmentRaw =
                  conv.commentAttachmentUrl ||
                  primaryMsg?.imageUrl ||
                  primaryMsg?.mediaUrl ||
                  '';
                const attachmentUrl = attachmentRaw
                  ? getSafeWhatsAppMediaUrl(attachmentRaw)
                  : '';

                const commentId = String(conv.commentId || conv.id).trim();
                const likeKey = `comment:${commentId}`;
                const serverLike = resolveCommentLikeState(conv);
                const overrideLike = likeOverrides[likeKey];
                const effectiveLiked =
                  overrideLike !== undefined
                    ? overrideLike.liked
                    : Boolean(serverLike.liked);
                const effectiveLikeCount =
                  overrideLike !== undefined && overrideLike.likeCount !== undefined
                    ? overrideLike.likeCount
                    : serverLike.likeCount;
                const likeBusy = Boolean(likeInFlightKeys[likeKey]);
                const commentReactions = resolveCommentReactions(conv);

                // Prompt 114 B: Replies OPEN by default!
                const isRepliesOpen = !collapsedReplyIds[conv.id];
                const totalNestedCount = nestedReplies.length;
                const isPrivateOpen = openPrivateReplyId === conv.id;
                const privateErr = privateErrors[conv.id];
                const privateBusy = privateSendingId === conv.id;
                const isHideConfirmOpen = confirmHideId === conv.id && !replyState.isHidden;
                const hideBusy = hideBusyId === conv.id;
                const hideErr = hideErrors[conv.id];
                const commentDisplayIso = getCommentDisplayTimestampIso(conv);
                const relativeTime = formatRelativeBanglaTime(commentDisplayIso);
                const fullTime = commentDisplayIso ? formatDhakaTime(commentDisplayIso) : '';
                const isInlineOpenOnThisComment =
                  activeInlineReply?.conversationId === conv.id;

                return (
                  <article
                    key={conv.id}
                    ref={(el) => {
                      commentRowRefs.current[conv.id] = el;
                      if (conv.commentId) commentRowRefs.current[conv.commentId] = el;
                    }}
                    data-testid={`comment-card-${conv.id}`}
                    className={`p-4 sm:p-5 transition-colors first:rounded-t-2xl last:rounded-b-2xl ${
                      isHighlighted
                        ? 'bg-[#FFF7ED] dark:bg-orange-950/30 ring-1 ring-inset ring-[#FDBA74] dark:ring-orange-800'
                        : replyState.isHidden
                          ? 'bg-[#F8FAFC]/80 dark:bg-slate-950/50 opacity-75'
                          : isUnread
                            ? 'bg-[#FFFCF8] dark:bg-slate-900'
                            : 'bg-white dark:bg-slate-900'
                    }`}
                  >
                    <div className="flex items-start gap-3">
                      <CustomerAvatar
                        conversation={conv}
                        message={primaryMsg || undefined}
                        displayName={commenterName}
                        channel="comments"
                        size="md"
                        showChannelBadge
                        unread={isUnread}
                        loading="lazy"
                      />

                      <div className="min-w-0 flex-1 space-y-2">
                        {/* Commenter Name + Status Marker + Minimal 111 Markers */}
                        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                            <span
                              className={`text-[15px] truncate leading-[1.4] ${
                                isUnread
                                  ? 'font-bold text-[#0F172A] dark:text-white'
                                  : 'font-semibold text-[#0F172A] dark:text-slate-100'
                              }`}
                            >
                              {commenterName}
                            </span>

                            {replyState.isHidden ? (
                              <span
                                data-testid={`comment-status-hidden-${conv.id}`}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-200/80 dark:bg-slate-800 text-[11.5px] font-medium text-slate-700 dark:text-slate-300"
                              >
                                <EyeOff className="w-3 h-3" />
                                <span>লুকানো</span>
                              </span>
                            ) : (
                              <>
                                {replyState.isUnanswered && (
                                  <span
                                    data-testid={`comment-status-unanswered-${conv.id}`}
                                    className="px-2 py-0.5 rounded-full bg-[#FFF7ED] dark:bg-orange-950/50 text-[#C2410C] dark:text-orange-300 border border-[#FED7AA] dark:border-orange-900/60 text-[11.5px] font-medium"
                                  >
                                    উত্তর বাকি
                                  </span>
                                )}
                                {replyState.hasPublicReply && (
                                  <span
                                    data-testid={`comment-status-answered-${conv.id}`}
                                    className="px-2 py-0.5 rounded-full bg-[#F0FDF4] dark:bg-emerald-950/40 text-[#15803D] dark:text-emerald-300 border border-[#BBF7D0] dark:border-emerald-900/50 text-[11.5px] font-medium"
                                  >
                                    পাবলিক উত্তর
                                  </span>
                                )}
                                {replyState.hasPrivateReply && (
                                  <span
                                    data-testid={`comment-status-private-${conv.id}`}
                                    className="px-2 py-0.5 rounded-full bg-[#EFF6FF] dark:bg-sky-950/40 text-[#0070E0] dark:text-sky-300 border border-[#BFDBFE] dark:border-sky-900/50 text-[11.5px] font-medium"
                                  >
                                    প্রাইভেট রিপ্লাই দেওয়া
                                  </span>
                                )}
                                {replyState.isAmbiguousUnknown && (
                                  <span
                                    data-testid={`comment-status-unknown-${conv.id}`}
                                    className="px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-[#64748B] dark:text-slate-400 text-[11.5px] font-medium"
                                  >
                                    অবস্থা জানা নেই
                                  </span>
                                )}
                              </>
                            )}

                            {markers.keywordMatched && (
                              <span
                                data-testid="comment-keyword-marker"
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#F0FDFA] dark:bg-teal-950/40 text-[#0F766E] dark:text-teal-300 text-[11.5px] font-medium"
                              >
                                <Zap className="w-2.5 h-2.5 shrink-0" />
                                <span className="truncate max-w-[140px]">
                                  {markers.keywordMatched}
                                </span>
                              </span>
                            )}
                          </div>

                          <span
                            title={fullTime}
                            className="text-[12px] text-[#64748B] dark:text-slate-400 tabular-nums shrink-0"
                          >
                            {fullTime}
                          </span>
                        </div>

                        {/* Comment Body Text (15px Hind Siliguri, readable 1.55 line-height) */}
                        <div className="space-y-1.5">
                          <p
                            data-testid="comment-primary-text"
                            className={`text-[15px] font-normal leading-[1.55] whitespace-pre-wrap break-words ${
                              replyState.isHidden
                                ? 'text-[#64748B] dark:text-slate-400'
                                : 'text-[#1E293B] dark:text-slate-100'
                            }`}
                          >
                            {shownCommentText || 'কমেন্টের লেখা পাওয়া যায়নি'}
                          </p>
                          {isLongComment && (
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedTextIds((prev) => ({
                                  ...prev,
                                  [conv.id]: !isTextExpanded,
                                }))
                              }
                              className="text-[12.5px] font-semibold text-[#0F766E] dark:text-teal-400 hover:underline cursor-pointer"
                            >
                              {isTextExpanded ? 'কম দেখুন' : 'আরও দেখুন'}
                            </button>
                          )}

                          {attachmentUrl && (
                            <a
                              href={attachmentUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-block mt-1 overflow-hidden rounded-xl border border-[#E5EAF1] dark:border-slate-700"
                            >
                              <img
                                src={attachmentUrl}
                                alt="কমেন্ট সংযুক্তি"
                                referrerPolicy="no-referrer"
                                className="max-h-56 w-auto object-cover"
                              />
                            </a>
                          )}

                          {primaryMsg?.fileUrl && (
                            <a
                              href={getSafeWhatsAppMediaUrl(primaryMsg.fileUrl)}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E5EAF1] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 text-[12.5px] font-medium text-[#0F766E]"
                            >
                              <FileText className="w-3.5 h-3.5 shrink-0" />
                              <span>{primaryMsg.filename || 'সংযুক্ত ফাইল দেখুন'}</span>
                            </a>
                          )}
                        </div>

                        {/* Facebook-style লাইক · উত্তর · time row + Reactions summary + Reply collapse toggle */}
                        <div
                          data-testid={`comment-fb-actions-${conv.id}`}
                          className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 pt-0.5 min-h-[32px]"
                        >
                          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                            <button
                              type="button"
                              data-testid={`comment-like-btn-${conv.id}`}
                              aria-pressed={effectiveLiked}
                              aria-label={`${commenterName}-এর কমেন্টে ${
                                effectiveLiked ? 'লাইক সরান' : 'লাইক দিন'
                              }${
                                effectiveLikeCount !== undefined
                                  ? ` (${toBanglaDigits(effectiveLikeCount)})`
                                  : ''
                              }`}
                              disabled={likeBusy}
                              onClick={() =>
                                void handleToggleLike({
                                  likeKey,
                                  conversationId: conv.id,
                                  commentId,
                                  currentLiked: effectiveLiked,
                                  currentCount: effectiveLikeCount,
                                })
                              }
                              className={`min-h-[32px] text-[13px] inline-flex items-center gap-1.5 cursor-pointer rounded-md px-1 -mx-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1877F2]/40 disabled:cursor-wait ${
                                likeBusy ? 'opacity-60' : ''
                              } ${
                                effectiveLiked
                                  ? 'text-[#1877F2] dark:text-sky-400 font-bold'
                                  : 'text-[#64748B] dark:text-slate-400 hover:text-[#1877F2] dark:hover:text-sky-400 font-semibold'
                              }`}
                            >
                              <ThumbsUp
                                className="w-3.5 h-3.5"
                                fill={effectiveLiked ? 'currentColor' : 'none'}
                                strokeWidth={2}
                                aria-hidden="true"
                              />
                              <span>লাইক</span>
                              {effectiveLikeCount !== undefined && !commentReactions && (
                                <span className="tabular-nums opacity-90">
                                  ({toBanglaDigits(effectiveLikeCount)})
                                </span>
                              )}
                            </button>

                            {canReply && (
                              <button
                                type="button"
                                data-testid={`comment-reply-btn-${conv.id}`}
                                aria-expanded={
                                  activeInlineReply?.conversationId === conv.id &&
                                  activeInlineReply?.commentId === commentId
                                }
                                aria-label={`${commenterName}-এর কমেন্টে উত্তর লিখুন`}
                                onClick={() =>
                                  toggleInlineReplyForTarget({
                                    conversationId: conv.id,
                                    commentId,
                                    authorName: commenterName,
                                    excerpt: commentText.slice(0, 90),
                                    isNestedReply: false,
                                  })
                                }
                                className={`min-h-[32px] text-[13px] font-semibold cursor-pointer rounded-md px-1 -mx-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0084FF]/40 ${
                                  activeInlineReply?.conversationId === conv.id &&
                                  activeInlineReply?.commentId === commentId
                                    ? 'text-[#0084FF] dark:text-sky-400'
                                    : 'text-[#64748B] dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white'
                                }`}
                              >
                                উত্তর
                              </button>
                            )}

                            {relativeTime && (
                              <span
                                title={fullTime}
                                className="text-[12.5px] text-[#64748B] dark:text-slate-400 tabular-nums"
                              >
                                {relativeTime}
                              </span>
                            )}

                            {totalNestedCount > 0 && (
                              <button
                                type="button"
                                data-testid={`comment-toggle-replies-${conv.id}`}
                                aria-expanded={isRepliesOpen}
                                onClick={() =>
                                  setCollapsedReplyIds((prev) => ({
                                    ...prev,
                                    [conv.id]: isRepliesOpen,
                                  }))
                                }
                                className="min-h-[32px] text-[12.5px] font-medium text-[#0F766E] dark:text-teal-400 hover:underline inline-flex items-center gap-1 cursor-pointer tabular-nums"
                              >
                                {isRepliesOpen ? (
                                  <>
                                    <ChevronUp className="w-3.5 h-3.5" />
                                    <span>উত্তর লুকান</span>
                                  </>
                                ) : (
                                  <>
                                    <ChevronDown className="w-3.5 h-3.5" />
                                    <span>
                                      {toBanglaDigits(
                                        Math.max(
                                          totalNestedCount,
                                          conv.commentReplyCount ?? 0
                                        )
                                      )}
                                      টি উত্তর দেখুন
                                    </span>
                                  </>
                                )}
                              </button>
                            )}
                          </div>

                          <div className="inline-flex items-center gap-1.5 shrink-0">
                            <CommentReactionSummary
                              reactions={commentReactions}
                              testId={`comment-reaction-summary-${conv.id}`}
                              compact
                            />
                            <CommentStaffReactControl
                              targetId={conv.id}
                              activeEmoji={staffCommentReactions[commentId || conv.id]?.emoji || null}
                              onSelect={(emoji) =>
                                setStaffCommentReactions(
                                  toggleLocalCommentStaffReaction(
                                    commentId || conv.id,
                                    emoji as MessageReactionEmoji,
                                    currentStaff?.name || 'স্টাফ'
                                  )
                                )
                              }
                            />
                          </div>
                        </div>

                        {/* Hidden metadata line */}
                        {replyState.isHidden && (conv.hiddenBy || conv.hiddenAt) && (
                          <div
                            data-testid="comment-hidden-banner"
                            className="text-[12px] text-[#64748B] dark:text-slate-400 flex flex-wrap items-center gap-1.5"
                          >
                            <span>লুকানো আছে</span>
                            {conv.hiddenBy && <span>· {conv.hiddenBy}</span>}
                            {conv.hiddenAt && (
                              <span className="tabular-nums">
                                · {formatDhakaTime(conv.hiddenAt)}
                              </span>
                            )}
                          </div>
                        )}

                        {/* Order Marker + Retry */}
                        {markers.orderNumber && (
                          <div
                            data-testid="comment-order-marker"
                            className={`flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl border text-[12.5px] ${
                              markers.orderLinkFailed
                                ? 'bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200'
                                : 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                            }`}
                          >
                            <div className="space-y-0.5 min-w-0">
                              <div className="inline-flex items-center gap-1.5 font-semibold">
                                <ShoppingBag className="w-3.5 h-3.5 shrink-0" />
                                <span>অর্ডার তৈরি হয়েছে · #{markers.orderNumber}</span>
                              </div>
                              {markers.orderLinkFailed && (
                                <p className="text-[11.5px] text-amber-800 dark:text-amber-300">
                                  {conv.orderLinkError ||
                                    'অর্ডার তৈরি হয়েছে, তবে কমেন্টের সাথে সার্ভারে লিঙ্ক করা যায়নি'}
                                </p>
                              )}
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              {markers.orderLinkFailed && onRetryOrderLink && (
                                <button
                                  type="button"
                                  disabled={retryingOrderId === conv.id}
                                  onClick={async () => {
                                    setRetryingOrderId(conv.id);
                                    try {
                                      await onRetryOrderLink(conv);
                                    } finally {
                                      setRetryingOrderId(null);
                                    }
                                  }}
                                  className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-amber-300 text-[12px] font-medium text-amber-900 dark:text-amber-200 cursor-pointer disabled:opacity-50 inline-flex items-center gap-1"
                                >
                                  {retryingOrderId === conv.id ? (
                                    <Loader2 className="w-3 h-3 animate-spin" />
                                  ) : (
                                    <RotateCcw className="w-3 h-3" />
                                  )}
                                  <span>পুনরায় লিঙ্ক করুন</span>
                                </button>
                              )}
                              {onViewOrder && (
                                <button
                                  type="button"
                                  data-testid="comment-view-order-btn"
                                  onClick={() => onViewOrder(markers.orderId || markers.orderNumber)}
                                  className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-emerald-300 dark:border-emerald-700 text-[12px] font-medium text-emerald-800 dark:text-emerald-200 cursor-pointer"
                                >
                                  অর্ডার দেখুন
                                </button>
                              )}
                            </div>
                          </div>
                        )}

                        {/* Private reply inbox jump link */}
                        {markers.hasPrivateReply && conv.privateReplyConversationId && onOpenInboxConversation && (
                          <div
                            data-testid="comment-private-reply-marker"
                            className="inline-flex flex-wrap items-center gap-2 text-[12px] text-[#0070E0] dark:text-sky-400"
                          >
                            <span className="inline-flex items-center gap-1 font-medium">
                              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                              <span>
                                প্রাইভেট রিপ্লাই পাঠানো হয়েছে
                                {conv.privateReplySentAt
                                  ? ` · ${formatDhakaTime(conv.privateReplySentAt)}`
                                  : ''}
                              </span>
                            </span>
                            <button
                              type="button"
                              data-testid="comment-open-private-inbox-btn"
                              onClick={() =>
                                onOpenInboxConversation(conv.privateReplyConversationId!)
                              }
                              className="font-semibold underline underline-offset-2 hover:text-[#0050A8] dark:hover:text-sky-300 cursor-pointer"
                            >
                              ইনবক্সে দেখুন
                            </button>
                          </div>
                        )}

                        {/* Prompt 114 A: ICON-ONLY Staff Management Action Row (ZERO visible text labels) */}
                        <div
                          data-testid={`comment-card-actions-${conv.id}`}
                          className="border-t border-[#F1F5F9] dark:border-slate-800/80 pt-2.5 mt-1 flex flex-wrap items-center gap-2"
                        >
                          {canReply && (
                            <IconActionTooltip label="প্রাইভেট রিপ্লাই">
                              <button
                                type="button"
                                data-testid="comment-action-private-reply"
                                aria-label="প্রাইভেট রিপ্লাই"
                                title="প্রাইভেট রিপ্লাই"
                                aria-pressed={isPrivateOpen}
                                onClick={() => {
                                  setOpenPrivateReplyId((prev) =>
                                    prev === conv.id ? null : conv.id
                                  );
                                  window.setTimeout(
                                    () => privateTextareaRef.current?.focus(),
                                    60
                                  );
                                }}
                                className={`w-10 h-10 sm:w-9 sm:h-9 rounded-full border inline-flex items-center justify-center cursor-pointer transition-all duration-150 hover:-translate-y-[1px] active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0084FF]/45 ${
                                  isPrivateOpen
                                    ? 'bg-[#0084FF] border-[#0084FF] text-white shadow-sm'
                                    : 'bg-[#EBF4FF] dark:bg-sky-950/60 border-[#BDD8FF] dark:border-sky-800/80 text-[#0084FF] dark:text-sky-300 hover:bg-[#D9EBFF] dark:hover:bg-sky-900/70 hover:border-[#93C5FD]'
                                }`}
                              >
                                <MessengerMarkIcon className="w-[18px] h-[18px]" />
                              </button>
                            </IconActionTooltip>
                          )}

                          <IconActionTooltip label="অর্ডার তৈরি করুন">
                            <button
                              type="button"
                              data-testid="comment-action-create-order"
                              aria-label="অর্ডার তৈরি করুন"
                              title="অর্ডার তৈরি করুন"
                              disabled={creatingOrderId === conv.id}
                              onClick={() => onCreateOrderFromComment(conv)}
                              className="w-10 h-10 sm:w-9 sm:h-9 rounded-full border border-[#CBD5E1] dark:border-slate-700 bg-white dark:bg-slate-800/90 hover:bg-[#FFF5F7] dark:hover:bg-slate-800 hover:border-[#E5B8C4] dark:hover:border-[#B23A55]/55 text-[#B23A55] dark:text-[#F48AA4] inline-flex items-center justify-center cursor-pointer transition-all duration-150 hover:-translate-y-[1px] active:scale-95 shadow-[0_1px_2px_rgba(15,23,42,0.04)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B23A55]/40 disabled:opacity-55 disabled:cursor-wait"
                            >
                              {creatingOrderId === conv.id ? (
                                <Loader2 className="w-[17px] h-[17px] animate-spin" />
                              ) : (
                                <ShoppingBag className="w-[17px] h-[17px]" strokeWidth={1.9} />
                              )}
                            </button>
                          </IconActionTooltip>

                          {replyState.isHidden ? (
                            <IconActionTooltip label="আবার দেখান">
                              <button
                                type="button"
                                data-testid="comment-action-unhide"
                                aria-label="আবার দেখান"
                                title="আবার দেখান"
                                disabled={hideBusy}
                                onClick={() => void handleUnhide(conv)}
                                className="w-10 h-10 sm:w-9 sm:h-9 rounded-full border border-[#99F6E4] dark:border-teal-800 bg-[#F0FDFA] dark:bg-teal-950/45 hover:bg-[#CCFBF1] dark:hover:bg-teal-900/50 text-[#0F766E] dark:text-teal-300 inline-flex items-center justify-center cursor-pointer transition-all duration-150 hover:-translate-y-[1px] active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/40 disabled:opacity-55 disabled:cursor-wait"
                              >
                                {hideBusy ? (
                                  <Loader2 className="w-[17px] h-[17px] animate-spin" />
                                ) : (
                                  <Eye className="w-[17px] h-[17px]" strokeWidth={1.9} />
                                )}
                              </button>
                            </IconActionTooltip>
                          ) : (
                            <IconActionTooltip label="লুকান">
                              <button
                                type="button"
                                data-testid="comment-action-hide"
                                aria-label="লুকান"
                                title="লুকান"
                                disabled={hideBusy}
                                onClick={() =>
                                  setConfirmHideId((prev) =>
                                    prev === conv.id ? null : conv.id
                                  )
                                }
                                className={`w-10 h-10 sm:w-9 sm:h-9 rounded-full border inline-flex items-center justify-center cursor-pointer transition-all duration-150 hover:-translate-y-[1px] active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400/45 disabled:opacity-55 disabled:cursor-wait ${
                                  isHideConfirmOpen
                                    ? 'bg-slate-200 dark:bg-slate-700 border-slate-300 dark:border-slate-600 text-[#1E293B] dark:text-white'
                                    : 'bg-[#F8FAFC] dark:bg-slate-800/55 border-[#E2E8F0] dark:border-slate-700/80 hover:bg-slate-100 dark:hover:bg-slate-800 hover:border-[#CBD5E1] dark:hover:border-slate-600 text-[#64748B] dark:text-slate-400 hover:text-[#334155] dark:hover:text-slate-200'
                                }`}
                              >
                                {hideBusy ? (
                                  <Loader2 className="w-[17px] h-[17px] animate-spin" />
                                ) : (
                                  <EyeOff className="w-[17px] h-[17px]" strokeWidth={1.9} />
                                )}
                              </button>
                            </IconActionTooltip>
                          )}

                          {permalinkUrl && (
                            <IconActionTooltip label="Facebook-এ দেখুন">
                              <a
                                href={permalinkUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                data-testid="comment-action-facebook-link"
                                aria-label="Facebook-এ দেখুন"
                                title="Facebook-এ দেখুন"
                                className="w-10 h-10 sm:w-9 sm:h-9 rounded-full border border-[#E2E8F0] dark:border-slate-700/80 bg-[#F8FAFC] dark:bg-slate-800/55 hover:bg-[#EFF6FF] dark:hover:bg-sky-950/45 hover:border-[#BFDBFE] dark:hover:border-sky-800 text-[#1877F2] dark:text-sky-400 inline-flex items-center justify-center transition-all duration-150 hover:-translate-y-[1px] active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1877F2]/40"
                              >
                                <FacebookMarkIcon className="w-[18px] h-[18px]" />
                              </a>
                            </IconActionTooltip>
                          )}
                        </div>

                        {/* Hide Confirmation Bar */}
                        {isHideConfirmOpen && (
                          <div
                            data-testid="comment-hide-confirm"
                            className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 flex flex-wrap items-center justify-between gap-2.5"
                          >
                            <span className="text-[13px] font-medium text-amber-950 dark:text-amber-200">
                              এই কমেন্টটি Facebook পেজ থেকে লুকাবেন?
                            </span>
                            <div className="flex items-center gap-2 shrink-0">
                              <button
                                type="button"
                                disabled={hideBusy}
                                onClick={() => setConfirmHideId(null)}
                                className="h-8 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-[12.5px] font-medium text-slate-700 dark:text-slate-200 cursor-pointer"
                              >
                                বাতিল
                              </button>
                              <button
                                type="button"
                                data-testid="comment-hide-confirm-yes"
                                disabled={hideBusy}
                                onClick={() => void handleConfirmHide(conv)}
                                className="h-8 px-3 rounded-lg bg-[#B23A55] hover:bg-[#992F47] text-white text-[12.5px] font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                              >
                                {hideBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                                <span>হ্যাঁ, লুকান</span>
                              </button>
                            </div>
                          </div>
                        )}

                        {hideErr && (
                          <div
                            role="alert"
                            className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-[12.5px] text-rose-700 dark:text-rose-300 flex flex-wrap items-center justify-between gap-2"
                          >
                            <span className="inline-flex items-center gap-1.5">
                              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                              <span>{hideErr}</span>
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                replyState.isHidden
                                  ? void handleUnhide(conv)
                                  : void handleConfirmHide(conv)
                              }
                              className="px-2 py-0.5 rounded-md bg-white dark:bg-slate-900 border border-rose-300 text-[12px] font-medium cursor-pointer"
                            >
                              পুনরায় চেষ্টা করুন
                            </button>
                          </div>
                        )}

                        {/* Inline Private Reply Composer (unchanged flow, Messenger icon) */}
                        {isPrivateOpen && canReply && (
                          <form
                            onSubmit={(e) => void handleSubmitPrivate(conv, e)}
                            data-testid="comment-private-reply-composer"
                            className="mt-2 rounded-2xl bg-[#FAFBFD] dark:bg-slate-950/70 border border-[#0084FF]/35 dark:border-sky-800 p-3.5 space-y-2.5"
                          >
                            <div className="flex items-center justify-between gap-2 text-[13px] font-semibold text-[#0F172A] dark:text-white">
                              <span className="inline-flex items-center gap-1.5">
                                <MessengerMarkIcon className="w-4 h-4 text-[#0084FF] shrink-0" />
                                <span>প্রাইভেট রিপ্লাই (Messenger ইনবক্সে যাবে)</span>
                              </span>
                              <button
                                type="button"
                                aria-label="বন্ধ করুন"
                                onClick={() => setOpenPrivateReplyId(null)}
                                className="w-6 h-6 rounded-lg text-slate-400 hover:text-slate-600 flex items-center justify-center cursor-pointer"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>

                            {privateErr && (
                              <div
                                role="alert"
                                data-testid="comment-private-reply-error"
                                className="p-2 rounded-lg bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-[12px] text-rose-700 dark:text-rose-300 flex items-center gap-1.5"
                              >
                                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                                <span>{privateErr}</span>
                              </div>
                            )}

                            <div className="relative">
                              {isPrivateSlashOpen && (
                                <div
                                  data-testid="private-reply-slash-picker"
                                  role="listbox"
                                  className="mb-2 rounded-xl bg-white dark:bg-slate-900 border border-[#E5EAF1] dark:border-slate-700 shadow-lg overflow-hidden"
                                >
                                  <div className="px-3 py-1.5 border-b border-[#EEF2F7] dark:border-slate-800 flex items-center justify-between bg-[#FAFBFD] dark:bg-slate-950/60 text-[12px] font-semibold">
                                    <span className="inline-flex items-center gap-1">
                                      <Zap className="w-3 h-3 text-[#0F766E]" />
                                      <span>কুইক রিপ্লাই</span>
                                    </span>
                                    {onOpenQuickReplySettings && (
                                      <button
                                        type="button"
                                        onClick={onOpenQuickReplySettings}
                                        className="text-[#0F766E] hover:underline cursor-pointer"
                                      >
                                        সেটিংস
                                      </button>
                                    )}
                                  </div>
                                  {activeQuickRepliesTotal === 0 ? (
                                    <div className="p-2.5 text-center text-[12px] text-slate-500">
                                      কোনো কুইক রিপ্লাই নেই
                                    </div>
                                  ) : privateFilteredQrs.length === 0 ? (
                                    <div className="p-2 text-center text-[12px] text-slate-500">
                                      কোনো মিল পাওয়া যায়নি
                                    </div>
                                  ) : (
                                    <div className="max-h-40 overflow-y-auto divide-y divide-[#F1F5F9] dark:divide-slate-800">
                                      {privateFilteredQrs.map((qr, idx) => (
                                        <button
                                          key={qr.id}
                                          type="button"
                                          role="option"
                                          aria-selected={idx === privateQrIdx}
                                          onMouseDown={(e) => {
                                            e.preventDefault();
                                            handleInsertPrivateQr(conv, qr);
                                          }}
                                          className={`w-full px-3 py-1.5 text-left cursor-pointer ${
                                            idx === privateQrIdx
                                              ? 'bg-[#F0FDFA] dark:bg-teal-950/40'
                                              : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'
                                          }`}
                                        >
                                          <div className="text-[12.5px] font-semibold text-[#0F172A] dark:text-white truncate">
                                            {qr.title}
                                            {qr.shortcut && (
                                              <span className="ml-1.5 text-[11px] font-mono text-[#0F766E]">
                                                {qr.shortcut}
                                              </span>
                                            )}
                                          </div>
                                          <p className="text-[11.5px] text-slate-500 truncate">
                                            {qr.message}
                                          </p>
                                        </button>
                                      ))}
                                    </div>
                                  )}
                                </div>
                              )}

                              <textarea
                                ref={privateTextareaRef}
                                rows={2}
                                data-testid="comment-private-reply-input"
                                value={activePrivateDraft}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setPrivateDrafts((prev) => ({
                                    ...prev,
                                    [conv.id]: val,
                                  }));
                                  if (privateSlashDismissed !== null) {
                                    setPrivateSlashDismissed(null);
                                  }
                                }}
                                onKeyDown={(e) => {
                                  if (isPrivateSlashOpen) {
                                    if (e.key === 'Escape') {
                                      e.preventDefault();
                                      setPrivateSlashDismissed(activePrivateDraft);
                                      return;
                                    }
                                    if (privateFilteredQrs.length > 0) {
                                      if (e.key === 'ArrowDown') {
                                        e.preventDefault();
                                        setPrivateQrIdx((i) => (i + 1) % privateFilteredQrs.length);
                                        return;
                                      }
                                      if (e.key === 'ArrowUp') {
                                        e.preventDefault();
                                        setPrivateQrIdx(
                                          (i) =>
                                            (i - 1 + privateFilteredQrs.length) %
                                            privateFilteredQrs.length
                                        );
                                        return;
                                      }
                                      if (e.key === 'Enter' && !e.shiftKey) {
                                        e.preventDefault();
                                        const chosen =
                                          privateFilteredQrs[privateQrIdx] ||
                                          privateFilteredQrs[0];
                                        if (chosen) handleInsertPrivateQr(conv, chosen);
                                        return;
                                      }
                                    }
                                  }
                                }}
                                placeholder="প্রাইভেট মেসেজ লিখুন বা / লিখে কুইক রিপ্লাই বাছুন..."
                                className="w-full p-2.5 rounded-xl border border-[#E5EAF1] dark:border-slate-700 bg-white dark:bg-slate-900 text-[13.5px] leading-[1.5] text-[#0F172A] dark:text-white placeholder:text-[#64748B] dark:placeholder:text-slate-400 focus:outline-none focus:border-[#0084FF] resize-y"
                              />
                            </div>

                            <div className="flex items-center justify-end gap-2">
                              <button
                                type="button"
                                disabled={privateBusy}
                                onClick={() => setOpenPrivateReplyId(null)}
                                className="h-8 px-3 rounded-full border border-[#E2E8F0] dark:border-slate-700 text-[12.5px] font-medium text-[#475569] dark:text-slate-300 cursor-pointer"
                              >
                                বাতিল
                              </button>
                              <button
                                type="submit"
                                data-testid="comment-private-reply-send"
                                disabled={
                                  privateBusy ||
                                  !activePrivateDraft.trim() ||
                                  activePrivateDraft.trim() === '/'
                                }
                                className="h-8 px-3.5 rounded-full bg-[#0084FF] hover:bg-[#006FE0] disabled:bg-slate-200 dark:disabled:bg-slate-800 disabled:text-slate-400 text-white text-[12.5px] font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:cursor-not-allowed"
                              >
                                {privateBusy ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                  <Send className="w-3 h-3" />
                                )}
                                <span>পাঠান</span>
                              </button>
                            </div>
                          </form>
                        )}

                        {/* Prompt 114 B: Nested Replies — OPEN by default, smooth collapsible height */}
                        {totalNestedCount > 0 && (
                          <div
                            aria-hidden={!isRepliesOpen}
                            className={`grid transition-[grid-template-rows,opacity] duration-200 ease-out ${
                              isRepliesOpen
                                ? 'grid-rows-[1fr] opacity-100 mt-2.5'
                                : 'grid-rows-[0fr] opacity-0 mt-0 pointer-events-none'
                            }`}
                          >
                            <div className="overflow-hidden">
                              <div
                                data-testid={`comment-nested-replies-${conv.id}`}
                                className="ml-1 sm:ml-2 pl-3 sm:pl-3.5 border-l-2 border-[#E2E8F0] dark:border-slate-700/80 space-y-2.5 pt-0.5"
                              >
                                {[...publicNestedReplies, ...privateNestedReplies].map(
                                  (reply: ChatBotMessage) => {
                                    const isCust = reply.sender === 'customer';
                                    const isStaff = isMessageStaffReply(reply);
                                    const isPrivate = Boolean(
                                      reply.isPrivateReply ||
                                        reply.replyVisibility === 'private'
                                    );
                                    const authorLabel = isCust
                                      ? commenterName
                                      : isStaff
                                        ? resolveAdminInboxStaffName(
                                            reply,
                                            conv,
                                            staffList,
                                            currentStaff
                                          )
                                        : resolveAdminInboxAiLabel(reply, conv);
                                    const realReplyCommentId = !isPrivate
                                      ? getRealNestedReplyCommentId(reply)
                                      : null;
                                    const replyLikeKey = realReplyCommentId
                                      ? `reply:${realReplyCommentId}`
                                      : '';
                                    const serverReplyLike = resolveMessageLikeState(reply);
                                    const ovReplyLike = replyLikeKey
                                      ? likeOverrides[replyLikeKey]
                                      : undefined;
                                    const replyLiked =
                                      ovReplyLike !== undefined
                                        ? ovReplyLike.liked
                                        : Boolean(serverReplyLike.liked);
                                    const replyLikeCount =
                                      ovReplyLike !== undefined &&
                                      ovReplyLike.likeCount !== undefined
                                        ? ovReplyLike.likeCount
                                        : serverReplyLike.likeCount;
                                    const replyLikeBusy = replyLikeKey
                                      ? Boolean(likeInFlightKeys[replyLikeKey])
                                      : false;
                                    const replyReactions = resolveCommentReactions(reply);

                                    return (
                                      <div key={reply.id} className="space-y-1">
                                        <div className="flex items-start gap-2">
                                          {isCust ? (
                                            <CustomerAvatar
                                              conversation={conv}
                                              message={reply}
                                              displayName={commenterName}
                                              size="sm"
                                              loading="lazy"
                                            />
                                          ) : (
                                            <span
                                              className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 text-[11px] font-semibold ${
                                                isPrivate
                                                  ? 'bg-sky-50 dark:bg-sky-950/60 text-[#0070E0] dark:text-sky-300 border border-sky-200 dark:border-sky-800'
                                                  : isStaff
                                                    ? 'bg-[#F0FDFA] dark:bg-teal-950/60 text-[#0F766E] dark:text-teal-300 border border-[#99F6E4] dark:border-teal-800'
                                                    : 'bg-[#FFF7ED] dark:bg-orange-950/50 text-[#EA580C] dark:text-orange-400 border border-[#FED7AA] dark:border-orange-900'
                                              }`}
                                              aria-hidden="true"
                                            >
                                              {isStaff ? (
                                                <UserCheck className="w-3.5 h-3.5" />
                                              ) : (
                                                <MessageSquareText className="w-3.5 h-3.5" />
                                              )}
                                            </span>
                                          )}

                                          <div className="min-w-0 flex-1 space-y-1">
                                            <div className="rounded-2xl bg-[#F4F6F9] dark:bg-slate-800/75 px-3 py-2 space-y-0.5">
                                              <div className="flex flex-wrap items-center gap-1.5 text-[13px] leading-[1.35]">
                                                <span className="font-semibold text-[#0F172A] dark:text-white">
                                                  {authorLabel}
                                                </span>
                                                {!isCust && (
                                                  <span
                                                    className={`text-[11.5px] font-medium ${
                                                      isPrivate
                                                        ? 'text-[#0070E0] dark:text-sky-400'
                                                        : 'text-[#0F766E] dark:text-teal-400'
                                                    }`}
                                                  >
                                                    · {isPrivate ? 'প্রাইভেট মেসেজ' : 'পাবলিক রিপ্লাই'}
                                                  </span>
                                                )}
                                              </div>
                                              {reply.imageUrl && (
                                                <a
                                                  href={getSafeWhatsAppMediaUrl(reply.imageUrl)}
                                                  target="_blank"
                                                  rel="noopener noreferrer"
                                                  className="block overflow-hidden rounded-lg border border-[#E5EAF1] dark:border-slate-700 my-1"
                                                >
                                                  <img
                                                    src={getSafeWhatsAppMediaUrl(reply.imageUrl)}
                                                    alt="রিপ্লাই ছবি"
                                                    referrerPolicy="no-referrer"
                                                    className="max-h-40 w-auto object-cover"
                                                  />
                                                </a>
                                              )}
                                              {reply.text && (
                                                <p className="text-[14px] font-normal leading-[1.5] text-[#1E293B] dark:text-slate-100 whitespace-pre-wrap break-words">
                                                  {reply.text}
                                                </p>
                                              )}
                                            </div>

                                            {/* Nested reply own লাইক · উত্তর · time + Reactions summary */}
                                            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 pl-1.5 text-[12px]">
                                              <div className="flex flex-wrap items-center gap-x-3.5 gap-y-0.5">
                                                {realReplyCommentId && (
                                                  <button
                                                    type="button"
                                                    aria-pressed={replyLiked}
                                                    aria-label={`${authorLabel}-এর উত্তরে ${
                                                      replyLiked ? 'লাইক সরান' : 'লাইক দিন'
                                                    }`}
                                                    disabled={replyLikeBusy}
                                                    onClick={() =>
                                                      void handleToggleLike({
                                                        likeKey: replyLikeKey,
                                                        conversationId: conv.id,
                                                        commentId: realReplyCommentId,
                                                        messageId: reply.id,
                                                        currentLiked: replyLiked,
                                                        currentCount: replyLikeCount,
                                                      })
                                                    }
                                                    className={`min-h-[28px] inline-flex items-center gap-1 cursor-pointer transition-colors disabled:cursor-wait ${
                                                      replyLikeBusy ? 'opacity-60' : ''
                                                    } ${
                                                      replyLiked
                                                        ? 'text-[#1877F2] dark:text-sky-400 font-bold'
                                                        : 'text-[#64748B] dark:text-slate-400 hover:text-[#1877F2] dark:hover:text-sky-400 font-semibold'
                                                    }`}
                                                  >
                                                    <ThumbsUp
                                                      className="w-3 h-3"
                                                      fill={replyLiked ? 'currentColor' : 'none'}
                                                    />
                                                    <span>লাইক</span>
                                                    {replyLikeCount !== undefined && !replyReactions && (
                                                      <span className="tabular-nums">
                                                        ({toBanglaDigits(replyLikeCount)})
                                                      </span>
                                                    )}
                                                  </button>
                                                )}

                                                {canReply && !isPrivate && (
                                                  <button
                                                    type="button"
                                                    onClick={() =>
                                                      toggleInlineReplyForTarget({
                                                        conversationId: conv.id,
                                                        commentId: realReplyCommentId || commentId,
                                                        parentCommentId: commentId,
                                                        authorName: authorLabel,
                                                        excerpt: (reply.text || '').slice(0, 90),
                                                        isNestedReply: true,
                                                      })
                                                    }
                                                    className={`min-h-[28px] font-semibold cursor-pointer ${
                                                      activeInlineReply?.conversationId === conv.id &&
                                                      activeInlineReply?.commentId ===
                                                        (realReplyCommentId || commentId)
                                                        ? 'text-[#0084FF] dark:text-sky-400'
                                                        : 'text-[#64748B] dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white'
                                                    }`}
                                                  >
                                                    উত্তর
                                                  </button>
                                                )}

                                                <span
                                                  title={formatDhakaTime(reply.timestamp)}
                                                  className="text-[#64748B] dark:text-slate-400 tabular-nums"
                                                >
                                                  {formatRelativeBanglaTime(reply.timestamp)}
                                                </span>
                                              </div>

                                              <div className="inline-flex items-center gap-1.5 shrink-0">
                                                <CommentReactionSummary
                                                  reactions={replyReactions}
                                                  testId={`reply-reaction-summary-${reply.id}`}
                                                  compact
                                                />
                                                <CommentStaffReactControl
                                                  targetId={reply.id}
                                                  activeEmoji={staffCommentReactions[realReplyCommentId || reply.id]?.emoji || null}
                                                  onSelect={(emoji) =>
                                                    setStaffCommentReactions(
                                                      toggleLocalCommentStaffReaction(
                                                        realReplyCommentId || reply.id,
                                                        emoji as MessageReactionEmoji,
                                                        currentStaff?.name || 'স্টাফ'
                                                      )
                                                    )
                                                  }
                                                />
                                              </div>
                                            </div>
                                          </div>
                                        </div>
                                      </div>
                                    );
                                  }
                                )}
                              </div>
                            </div>
                          </div>
                        )}

                        {/* Prompt 114 C: Facebook-style Inline Reply Input right under this comment */}
                        {isInlineOpenOnThisComment && renderInlineReplyBox(conv)}
                      </div>
                    </div>
                  </article>
                );
              })}

              {remainingCommentsCount > 0 && (
                <div className="p-3 text-center bg-[#FAFBFD] dark:bg-slate-950/40 rounded-b-2xl">
                  <button
                    type="button"
                    onClick={() => setVisibleLimit((prev) => prev + INITIAL_VISIBLE_COMMENTS)}
                    className="h-9 px-4 rounded-full border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-[13px] font-medium text-[#334155] dark:text-slate-200 cursor-pointer tabular-nums"
                  >
                    আরও {toBanglaDigits(remainingCommentsCount)}টি কমেন্ট দেখুন
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Auto-dismissing non-layout-shifting Bangla Like error toast */}
      {likeToast && (
        <div
          role="status"
          data-testid="comment-like-toast"
          className="pointer-events-none absolute left-0 right-0 bottom-5 z-30 px-4 sm:px-6 lg:px-7 max-w-[880px] flex justify-center sm:justify-start"
        >
          <div className="pointer-events-auto inline-flex items-center gap-2 px-3.5 py-2 rounded-full bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-[12.5px] font-medium shadow-lg">
            <AlertTriangle className="w-3.5 h-3.5 text-amber-400 dark:text-amber-600 shrink-0" />
            <span>{likeToast.text}</span>
            <button
              type="button"
              aria-label="বন্ধ করুন"
              onClick={() => setLikeToast(null)}
              className="opacity-75 hover:opacity-100 cursor-pointer ml-0.5"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
