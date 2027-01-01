import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  Image as ImageIcon,
  Loader2,
  MessageCircle,
  MessageSquareText,
  Paperclip,
  RotateCcw,
  Search,
  Send,
  Settings,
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
import { ChannelBadgeIcon } from '../../chat/ChannelBadgeIcon';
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
import { CommentReactionSummary } from './CommentReactions';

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
  // Actions (all strictly honest — throw on failure / not-connected)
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
  const explicit = String(reply.commentId || '').trim();
  if (explicit) return explicit;
  const rawId = String(reply.id || '').trim();
  // Synthetic local optimistic IDs (staff-..., pr-..., ai-...) are not Facebook comment IDs
  if (!rawId || /^(staff|pr|ai|local|tmp)-/i.test(rawId)) return null;
  if (reply.externalMessageId && String(reply.externalMessageId).trim()) {
    return String(reply.externalMessageId).trim();
  }
  return rawId;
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
  const [visibleLimit, setVisibleLimit] = useState(INITIAL_VISIBLE_COMMENTS);
  const [expandedTextIds, setExpandedTextIds] = useState<Record<string, boolean>>({});
  const [expandedReplyIds, setExpandedReplyIds] = useState<Record<string, boolean>>({});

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

  // Post-level public reply composer (E5 + E7)
  const [replyTarget, setReplyTarget] = useState<CommentReplyTarget | null>(null);
  const [publicDraft, setPublicDraft] = useState('');
  const [attachedImage, setAttachedImage] = useState<string | null>(null);
  const [sendingPublic, setSendingPublic] = useState(false);
  const [publicError, setPublicError] = useState<string | null>(null);
  const [publicSlashDismissed, setPublicSlashDismissed] = useState<string | null>(null);
  const [publicQrIdx, setPublicQrIdx] = useState(0);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);

  const composerTextareaRef = useRef<HTMLTextAreaElement>(null);
  const privateTextareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const emojiRef = useRef<HTMLDivElement>(null);
  const commentRowRefs = useRef<Record<string, HTMLElement | null>>({});

  // Reset post-specific image error & visible limit when switching posts
  useEffect(() => {
    setPostImgFailed(false);
    setVisibleLimit(INITIAL_VISIBLE_COMMENTS);
    setPublicError(null);
    setReplyTarget(null);
    setConfirmHideId(null);
    setOpenPrivateReplyId(null);
  }, [postGroup.groupKey]);

  // Clear local like overrides once server data reflects matching keys on post change
  useEffect(() => {
    setLikeOverrides({});
    setLikeToast(null);
  }, [postGroup.groupKey]);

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
      if (emojiRef.current && !emojiRef.current.contains(e.target as Node)) {
        setShowEmojiPicker(false);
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

  // Public reply slash picker
  const publicSlashQuery = extractSlashQuickReplyQuery(publicDraft);
  const isPublicSlashOpen =
    canReply && publicSlashQuery !== null && publicSlashDismissed !== publicDraft;
  const publicFilteredQrs = useMemo(
    () =>
      isPublicSlashOpen && publicSlashQuery !== null
        ? filterQuickReplies(quickReplies, publicSlashQuery)
        : [],
    [isPublicSlashOpen, quickReplies, publicSlashQuery]
  );
  useEffect(() => {
    setPublicQrIdx(0);
  }, [publicSlashQuery]);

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

  const targetConversation = useMemo(
    () =>
      replyTarget
        ? postGroup.comments.find((c) => c.id === replyTarget.conversationId) || null
        : null,
    [replyTarget, postGroup.comments]
  );

  const focusComposerForTarget = useCallback((target: CommentReplyTarget) => {
    setReplyTarget(target);
    setPublicError(null);
    window.requestAnimationFrame(() => {
      const el = composerTextareaRef.current;
      if (!el) return;
      if (typeof el.scrollIntoView === 'function') {
        el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
      el.focus();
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
        // Strictly rollback state & count on failure or unconnected route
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

  const handleInsertPublicQr = (item: ChatBotQuickReply) => {
    const expanded = resolveQuickReplyPlaceholders(item.message, {
      conv: targetConversation,
      orders,
      siteSettings,
    });
    setPublicDraft(expanded);
    setPublicSlashDismissed(null);
    window.requestAnimationFrame(() => {
      const el = composerTextareaRef.current;
      if (!el) return;
      el.focus();
      el.style.height = 'auto';
      el.style.height = `${Math.min(el.scrollHeight, 112)}px`;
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

  const handlePickImage = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setPublicError('শুধুমাত্র ছবি ফাইল (PNG, JPG, WebP) যুক্ত করা যাবে');
      return;
    }
    if (file.size > 900 * 1024) {
      setPublicError('ছবির আকার ৯০০KB এর মধ্যে হতে হবে');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') setAttachedImage(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const handleSubmitPublic = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!canReply || sendingPublic) return;
    const text = publicDraft.trim();
    if ((!text || text === '/') && !attachedImage) return;

    if (!replyTarget) {
      setPublicError('উত্তর পাঠাতে আগে যেকোনো কমেন্টের নিচে "উত্তর" বাটনে চাপুন');
      return;
    }

    setSendingPublic(true);
    setPublicError(null);
    try {
      await onSendPublicReply({
        conversationId: replyTarget.conversationId,
        commentId: replyTarget.commentId,
        ...(replyTarget.parentCommentId
          ? { parentCommentId: replyTarget.parentCommentId }
          : {}),
        text: text === '/' ? '' : text,
        imageUrl: attachedImage || undefined,
      });
      // Auto-expand the parent comment's replies so staff see the newly nested reply
      setExpandedReplyIds((prev) => ({
        ...prev,
        [replyTarget.conversationId]: true,
      }));
      setPublicDraft('');
      setAttachedImage(null);
      setPublicSlashDismissed(null);
      setReplyTarget(null);
      if (composerTextareaRef.current) {
        composerTextareaRef.current.style.height = 'auto';
      }
    } catch (err: unknown) {
      // Preserve composer text AND target honestly on failure (never raw English/code text)
      setPublicError(toFriendlyCommentErrorBn(err, 'public_reply'));
    } finally {
      setSendingPublic(false);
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
  const trimmedPublic = publicDraft.trim();
  const canSendPublic =
    canReply &&
    Boolean((trimmedPublic && trimmedPublic !== '/') || attachedImage) &&
    !sendingPublic;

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

  return (
    <div
      data-testid="comment-post-view"
      className="relative flex-1 min-h-0 flex flex-col bg-[#F8FAFC] dark:bg-slate-950/60"
    >
      {/* Mobile Back Bar (clean, post-focused — NO single-person inbox header) */}
      <div className="lg:hidden px-3.5 py-2.5 bg-white dark:bg-slate-900 border-b border-[#EEF2F7] dark:border-slate-800 flex items-center gap-2 shrink-0">
        <button
          type="button"
          data-testid="comment-post-back-btn"
          onClick={onBackToPostList}
          className="h-9 px-3 rounded-full bg-[#F4F6FA] dark:bg-slate-800 hover:bg-slate-200/70 dark:hover:bg-slate-700 text-[12.5px] font-semibold text-[#334155] dark:text-slate-200 inline-flex items-center gap-1.5 cursor-pointer"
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
          {/* 1) Post Card at Top (E4 — clean Facebook text-post look when no image) */}
          <article
            data-testid="comment-post-card"
            className="rounded-2xl bg-white dark:bg-slate-900 border border-[#E5EAF1] dark:border-slate-800 shadow-[0_1px_3px_rgba(15,23,42,0.04)] overflow-hidden"
          >
            {/* Header identity row */}
            <div className="px-4 sm:px-5 pt-4 pb-3 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <span
                  aria-hidden="true"
                  className="w-10 h-10 rounded-full bg-amber-100/90 dark:bg-amber-950/60 border border-amber-200/80 dark:border-amber-800/60 text-amber-800 dark:text-amber-300 text-[15px] font-bold flex items-center justify-center shrink-0"
                >
                  {postGroup.isUnknownPost ? (
                    <MessageSquareText className="w-4 h-4" strokeWidth={1.9} />
                  ) : (
                    pageInitial
                  )}
                </span>
                <div className="min-w-0">
                  <div className="text-[14px] font-bold text-[#0F172A] dark:text-white truncate">
                    {postGroup.isUnknownPost ? 'পোস্টের তথ্য পাওয়া যায়নি' : pageLabel}
                  </div>
                  <div className="text-[11.5px] text-[#64748B] dark:text-slate-400 flex items-center gap-1.5">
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
                  className="h-9 sm:h-8 px-3 rounded-full border border-[#E2E8F0] dark:border-slate-700 bg-transparent hover:bg-[#F8FAFC] dark:hover:bg-slate-800 text-[12px] font-semibold text-[#475569] dark:text-slate-300 hover:text-[#1D4ED8] dark:hover:text-sky-300 hover:border-[#BFDBFE] inline-flex items-center gap-1.5 shrink-0 transition-colors"
                >
                  <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                  <span className="hidden sm:inline">Facebook-এ দেখুন</span>
                  <span className="sm:hidden">Facebook</span>
                </a>
              )}
            </div>

            {/* Post body text — intentional clean Facebook text-post presentation */}
            <div className={`px-4 sm:px-5 ${showPostImage ? 'pb-3.5' : 'pb-4'}`}>
              <h3
                className={`${
                  showPostImage
                    ? 'text-[15px] sm:text-[16px] font-semibold'
                    : 'text-[16px] sm:text-[17.5px] font-semibold'
                } text-[#0F172A] dark:text-white leading-relaxed whitespace-pre-wrap break-words`}
              >
                {postGroup.postTitle}
              </h3>
            </div>

            {/* Post image ONLY when a real image exists (no ugly dashed empty box for text-only posts) */}
            {showPostImage && (
              <div className="bg-[#F1F5F9] dark:bg-slate-950/70 border-y border-[#EEF2F7] dark:border-slate-800 flex items-center justify-center overflow-hidden max-h-[360px]">
                <img
                  src={postGroup.postImageUrl}
                  alt={postGroup.postTitle}
                  referrerPolicy="no-referrer"
                  loading="eager"
                  onError={() => setPostImgFailed(true)}
                  className="w-full max-h-[360px] object-cover block"
                />
              </div>
            )}

            {/* Post Stats Footer (ONLY supplied counts & reactions — never fake 0) */}
            <div className="px-4 sm:px-5 py-2.5 bg-[#FAFBFD] dark:bg-slate-950/40 border-t border-[#F1F5F9] dark:border-slate-800/80 flex flex-wrap items-center justify-between gap-2 text-[12px] text-[#64748B] dark:text-slate-400 tabular-nums">
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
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
                      <span>লাইক {toBanglaDigits(postGroup.postStats.likeCount)}</span>
                    )}
                    {postGroup.postStats.commentCount !== undefined && (
                      <>
                        {(postReactions || postGroup.postStats.likeCount !== undefined) && (
                          <span aria-hidden="true">·</span>
                        )}
                        <span>কমেন্ট {toBanglaDigits(postGroup.postStats.commentCount)}</span>
                      </>
                    )}
                    {postGroup.postStats.shareCount !== undefined && (
                      <>
                        {(postReactions ||
                          postGroup.postStats.likeCount !== undefined ||
                          postGroup.postStats.commentCount !== undefined) && (
                          <span aria-hidden="true">·</span>
                        )}
                        <span>শেয়ার {toBanglaDigits(postGroup.postStats.shareCount)}</span>
                      </>
                    )}
                  </>
                ) : !postReactions ? (
                  <span>এই পোস্টে {toBanglaDigits(postGroup.comments.length)}টি সংরক্ষিত কমেন্ট</span>
                ) : null}
              </div>

              {postGroup.unansweredCount > 0 && (
                <span className="px-2.5 py-0.5 rounded-full bg-[#FFF7ED] dark:bg-orange-950/50 border border-[#FED7AA] dark:border-orange-900/60 text-[#C2410C] dark:text-orange-300 text-[11px] font-semibold">
                  উত্তর বাকি {toBanglaDigits(postGroup.unansweredCount)}টি
                </span>
              )}
            </div>
          </article>

          {/* 2) Status Filter Chips + Sort Control + Search Within Post (clean breathing room on desktop & 360px mobile) */}
          <div className="rounded-2xl bg-white dark:bg-slate-900 border border-[#E5EAF1] dark:border-slate-800 shadow-[0_1px_2px_rgba(15,23,42,0.03)] p-3 sm:p-4 space-y-3">
            <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-2.5">
              <div className="overflow-x-auto scrollbar-none -mx-1 px-1 flex-1 min-w-0">
                <div
                  role="tablist"
                  aria-label="কমেন্ট স্ট্যাটাস ফিল্টার"
                  className="flex items-center gap-1.5 min-w-max"
                >
                  {STATUS_FILTER_ORDER.map((fk) => {
                    const count = counts[fk];
                    const isActive = statusFilter === fk;
                    const isZero = count === 0;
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
                        className={`h-9 md:h-8 px-3 rounded-full text-[12px] whitespace-nowrap transition-colors cursor-pointer tabular-nums inline-flex items-center gap-1.5 border ${
                          isActive
                            ? fk === 'unanswered'
                              ? 'bg-[#FFF7ED] dark:bg-orange-950/50 border-[#FDBA74] dark:border-orange-800 text-[#C2410C] dark:text-orange-300 font-bold'
                              : fk === 'answered'
                                ? 'bg-[#F0FDF4] dark:bg-emerald-950/40 border-[#86EFAC] dark:border-emerald-800 text-[#15803D] dark:text-emerald-300 font-bold'
                                : fk === 'private_replied'
                                  ? 'bg-[#EFF6FF] dark:bg-sky-950/40 border-[#93C5FD] dark:border-sky-800 text-[#1D4ED8] dark:text-sky-300 font-bold'
                                  : fk === 'hidden'
                                    ? 'bg-slate-200/80 dark:bg-slate-800 border-slate-300 dark:border-slate-600 text-slate-800 dark:text-slate-100 font-bold'
                                    : 'bg-[#0F172A] dark:bg-white border-[#0F172A] dark:border-white text-white dark:text-slate-900 font-bold'
                            : isZero
                              ? 'bg-transparent border-transparent text-[#94A3B8] dark:text-slate-500 hover:bg-[#F8FAFC] dark:hover:bg-slate-800/40 font-medium'
                              : 'bg-[#F8FAFC] dark:bg-slate-800/60 border-[#E5EAF1] dark:border-slate-700 text-[#334155] dark:text-slate-200 hover:bg-[#F1F5F9] dark:hover:bg-slate-800 font-semibold'
                        }`}
                      >
                        <span>{COMMENT_STATUS_FILTER_LABELS[fk]}</span>
                        <span className={isActive ? 'opacity-90' : 'opacity-75'}>
                          ({toBanglaDigits(count)})
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Desktop inline sort */}
              <div className="hidden md:flex items-center gap-2 shrink-0 pl-2 border-l border-[#EEF2F7] dark:border-slate-800">
                <label htmlFor="comment-sort-select" className="sr-only">
                  ক্রম সাজান
                </label>
                <select
                  id="comment-sort-select"
                  data-testid="post-comment-sort-select"
                  value={sortKey}
                  onChange={(e) => onChangeSortKey(e.target.value as CommentSortKey)}
                  className="h-8 px-3 rounded-full border border-[#E5EAF1] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 text-[12px] font-semibold text-[#334155] dark:text-slate-200 focus:outline-none focus:border-[#EA580C]/60 cursor-pointer"
                >
                  {(Object.keys(COMMENT_SORT_LABELS) as CommentSortKey[]).map((sk) => (
                    <option key={sk} value={sk}>
                      {COMMENT_SORT_LABELS[sk]}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Search within post (+ compact mobile sort side-by-side so nothing squeezes at 360px) */}
            <div className="flex items-center gap-2">
              <div className="relative flex-1 min-w-0">
                <Search className="w-3.5 h-3.5 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  data-testid="post-comment-search-input"
                  value={postSearch}
                  onChange={(e) => onChangePostSearch(e.target.value)}
                  placeholder="এই পোস্টের কমেন্টে নাম বা লেখা খুঁজুন..."
                  className="w-full h-9 pl-8 pr-8 rounded-xl border border-[#E5EAF1] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 text-[12.5px] text-[#0F172A] dark:text-white placeholder:text-[#94A3B8] focus:outline-none focus:bg-white focus:border-[#EA580C]/50 transition-colors"
                />
                {postSearch && (
                  <button
                    type="button"
                    data-testid="post-comment-search-clear"
                    onClick={() => onChangePostSearch('')}
                    aria-label="সার্চ মুছুন"
                    className="absolute right-2 top-1/2 -translate-y-1/2 w-5 h-5 rounded-full hover:bg-slate-200 dark:hover:bg-slate-700 text-[#64748B] flex items-center justify-center cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>

              <div className="md:hidden shrink-0">
                <label htmlFor="comment-sort-select-mobile" className="sr-only">
                  ক্রম সাজান
                </label>
                <select
                  id="comment-sort-select-mobile"
                  value={sortKey}
                  onChange={(e) => onChangeSortKey(e.target.value as CommentSortKey)}
                  className="h-9 px-2.5 rounded-xl border border-[#E5EAF1] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 text-[12px] font-semibold text-[#334155] dark:text-slate-200 focus:outline-none focus:border-[#EA580C]/60 cursor-pointer"
                >
                  {(Object.keys(COMMENT_SORT_LABELS) as CommentSortKey[]).map((sk) => (
                    <option key={sk} value={sk}>
                      {COMMENT_SORT_LABELS[sk]}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {/* 3) ALL Comments of This Post (Facebook-style list, NOT chat bubbles) */}
          {visibleComments.length === 0 ? (
            <div
              data-testid="post-comments-empty-state"
              className="rounded-2xl bg-white dark:bg-slate-900 border border-[#E5EAF1] dark:border-slate-800 py-14 px-6 text-center space-y-2"
            >
              <MessageSquareText
                className="w-8 h-8 mx-auto text-[#CBD5E1] dark:text-slate-600"
                strokeWidth={1.5}
              />
              <p className="text-[13.5px] font-semibold text-[#334155] dark:text-slate-200">
                {postSearch.trim() ? 'কোনো মিল পাওয়া যায়নি' : emptyFilterLabel}
              </p>
              {postSearch.trim() && (
                <button
                  type="button"
                  onClick={() => onChangePostSearch('')}
                  className="mt-1 h-8 px-3 rounded-lg border border-[#E5EAF1] dark:border-slate-700 text-[12px] font-semibold text-[#475569] dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                >
                  সার্চ মুছুন
                </button>
              )}
            </div>
          ) : (
            <div
              data-testid="post-comments-list"
              className="rounded-2xl bg-white dark:bg-slate-900 border border-[#E5EAF1] dark:border-slate-800 shadow-[0_1px_2px_rgba(15,23,42,0.03)] divide-y divide-[#EEF2F7] dark:divide-slate-800 overflow-hidden"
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

                const isRepliesExpanded = Boolean(expandedReplyIds[conv.id]);
                const totalNestedCount = nestedReplies.length;
                const isPrivateOpen = openPrivateReplyId === conv.id;
                const privateErr = privateErrors[conv.id];
                const privateBusy = privateSendingId === conv.id;
                const isHideConfirmOpen = confirmHideId === conv.id && !replyState.isHidden;
                const hideBusy = hideBusyId === conv.id;
                const hideErr = hideErrors[conv.id];
                // Single source of truth for BOTH comment sort order & displayed time
                const commentDisplayIso = getCommentDisplayTimestampIso(conv);
                const relativeTime = formatRelativeBanglaTime(commentDisplayIso);
                const fullTime = commentDisplayIso ? formatDhakaTime(commentDisplayIso) : '';

                return (
                  <article
                    key={conv.id}
                    ref={(el) => {
                      commentRowRefs.current[conv.id] = el;
                      if (conv.commentId) commentRowRefs.current[conv.commentId] = el;
                    }}
                    data-testid={`comment-card-${conv.id}`}
                    className={`p-4 sm:p-5 transition-colors ${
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
                              className={`text-[14px] truncate ${
                                isUnread
                                  ? 'font-bold text-[#0F172A] dark:text-white'
                                  : 'font-semibold text-[#0F172A] dark:text-slate-100'
                              }`}
                            >
                              {commenterName}
                            </span>

                            {/* Honest Primary Status Markers (NO guessing when unknown) */}
                            {replyState.isHidden ? (
                              <span
                                data-testid={`comment-status-hidden-${conv.id}`}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-200/80 dark:bg-slate-800 text-[10.5px] font-semibold text-slate-700 dark:text-slate-300"
                              >
                                <EyeOff className="w-3 h-3" />
                                <span>লুকানো</span>
                              </span>
                            ) : (
                              <>
                                {replyState.isUnanswered && (
                                  <span
                                    data-testid={`comment-status-unanswered-${conv.id}`}
                                    className="px-2 py-0.5 rounded-full bg-[#FFF7ED] dark:bg-orange-950/50 text-[#C2410C] dark:text-orange-300 border border-[#FED7AA] dark:border-orange-900/60 text-[10.5px] font-semibold"
                                  >
                                    উত্তর বাকি
                                  </span>
                                )}
                                {replyState.hasPublicReply && (
                                  <span
                                    data-testid={`comment-status-answered-${conv.id}`}
                                    className="px-2 py-0.5 rounded-full bg-[#F0FDF4] dark:bg-emerald-950/40 text-[#15803D] dark:text-emerald-300 border border-[#BBF7D0] dark:border-emerald-900/50 text-[10.5px] font-semibold"
                                  >
                                    পাবলিক উত্তর
                                  </span>
                                )}
                                {replyState.hasPrivateReply && (
                                  <span
                                    data-testid={`comment-status-private-${conv.id}`}
                                    className="px-2 py-0.5 rounded-full bg-[#EFF6FF] dark:bg-sky-950/40 text-[#1D4ED8] dark:text-sky-300 border border-[#BFDBFE] dark:border-sky-900/50 text-[10.5px] font-semibold"
                                  >
                                    প্রাইভেট রিপ্লাই দেওয়া
                                  </span>
                                )}
                                {replyState.isAmbiguousUnknown && (
                                  <span
                                    data-testid={`comment-status-unknown-${conv.id}`}
                                    className="px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-[#64748B] dark:text-slate-400 text-[10.5px] font-medium"
                                  >
                                    অবস্থা জানা নেই
                                  </span>
                                )}
                              </>
                            )}

                            {/* Minimal 111 keyword marker */}
                            {markers.keywordMatched && (
                              <span
                                data-testid="comment-keyword-marker"
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#F0FDFA] dark:bg-teal-950/40 text-[#0F766E] dark:text-teal-300 text-[10.5px] font-medium"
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
                            className="text-[11.5px] text-[#94A3B8] tabular-nums shrink-0"
                          >
                            {fullTime}
                          </span>
                        </div>

                        {/* Comment Body Text (clean readable block, NOT chat bubble) */}
                        <div className="space-y-1.5">
                          <p
                            data-testid="comment-primary-text"
                            className={`text-[14px] leading-relaxed whitespace-pre-wrap break-words ${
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
                              className="text-[12px] font-semibold text-[#0F766E] dark:text-teal-400 hover:underline cursor-pointer"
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
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E5EAF1] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 text-[12px] font-medium text-[#0F766E]"
                            >
                              <FileText className="w-3.5 h-3.5 shrink-0" />
                              <span>{primaryMsg.filename || 'সংযুক্ত ফাইল দেখুন'}</span>
                            </a>
                          )}
                        </div>

                        {/* E7) Facebook-style লাইক · উত্তর · relative time row + Reactions summary (ONLY when synced data present) */}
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
                              className={`min-h-[32px] text-[12.5px] inline-flex items-center gap-1.5 cursor-pointer rounded-md px-1 -mx-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1877F2]/40 disabled:cursor-wait ${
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
                                aria-label={`${commenterName}-এর কমেন্টে উত্তর লিখুন`}
                                onClick={() =>
                                  focusComposerForTarget({
                                    conversationId: conv.id,
                                    commentId,
                                    authorName: commenterName,
                                    excerpt: commentText.slice(0, 90),
                                    isNestedReply: false,
                                  })
                                }
                                className="min-h-[32px] text-[12.5px] font-semibold text-[#64748B] dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white cursor-pointer rounded-md px-1 -mx-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#EA580C]/40"
                              >
                                উত্তর
                              </button>
                            )}

                            {relativeTime && (
                              <span
                                title={fullTime}
                                className="text-[12px] text-[#94A3B8] tabular-nums"
                              >
                                {relativeTime}
                              </span>
                            )}

                            {totalNestedCount > 0 && (
                              <button
                                type="button"
                                data-testid={`comment-toggle-replies-${conv.id}`}
                                aria-expanded={isRepliesExpanded}
                                onClick={() =>
                                  setExpandedReplyIds((prev) => ({
                                    ...prev,
                                    [conv.id]: !isRepliesExpanded,
                                  }))
                                }
                                className="min-h-[32px] text-[12px] font-semibold text-[#0F766E] dark:text-teal-400 hover:underline inline-flex items-center gap-1 cursor-pointer tabular-nums"
                              >
                                {isRepliesExpanded ? (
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

                          {/* Facebook-style reaction summary (renders NOTHING when data absent) */}
                          <CommentReactionSummary
                            reactions={commentReactions}
                            testId={`comment-reaction-summary-${conv.id}`}
                            compact
                          />
                        </div>

                        {/* Hidden metadata line */}
                        {replyState.isHidden && (conv.hiddenBy || conv.hiddenAt) && (
                          <div
                            data-testid="comment-hidden-banner"
                            className="text-[11.5px] text-[#64748B] dark:text-slate-400 flex flex-wrap items-center gap-1.5"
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
                            className={`flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl border text-[12px] ${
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
                                <p className="text-[11px] text-amber-800 dark:text-amber-300">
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
                                  className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-amber-300 text-[11.5px] font-semibold text-amber-900 dark:text-amber-200 cursor-pointer disabled:opacity-50 inline-flex items-center gap-1"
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
                                  className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-emerald-300 dark:border-emerald-700 text-[11.5px] font-semibold text-emerald-800 dark:text-emerald-200 cursor-pointer"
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
                            className="inline-flex flex-wrap items-center gap-2 text-[11.5px] text-[#1D4ED8] dark:text-sky-400"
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
                              className="font-semibold underline underline-offset-2 hover:text-[#1E3A8A] dark:hover:text-sky-300 cursor-pointer"
                            >
                              ইনবক্সে দেখুন
                            </button>
                          </div>
                        )}

                        {/* D) Redesigned Staff Management Action Pills — clear 3-tier hierarchy, 2×2 grid on 360px mobile, even row on desktop */}
                        <div
                          data-testid={`comment-card-actions-${conv.id}`}
                          className="border-t border-[#F1F5F9] dark:border-slate-800/80 pt-2.5 mt-1 grid grid-cols-2 sm:flex sm:flex-wrap sm:items-center gap-2"
                        >
                          {canReply && (
                            <button
                              type="button"
                              data-testid="comment-action-private-reply"
                              onClick={() => {
                                setOpenPrivateReplyId((prev) =>
                                  prev === conv.id ? null : conv.id
                                );
                                window.setTimeout(
                                  () => privateTextareaRef.current?.focus(),
                                  60
                                );
                              }}
                              className={`h-10 sm:h-[34px] px-3.5 rounded-full border text-[12px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-all duration-150 active:scale-[0.98] whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8]/40 ${
                                isPrivateOpen
                                  ? 'bg-[#1D4ED8] border-[#1D4ED8] text-white shadow-sm'
                                  : 'bg-[#EFF6FF] dark:bg-sky-950/55 border-[#BFDBFE] dark:border-sky-800/80 text-[#1D4ED8] dark:text-sky-200 hover:bg-[#DBEAFE] dark:hover:bg-sky-900/60 hover:border-[#93C5FD] shadow-[0_1px_2px_rgba(29,78,216,0.08)]'
                              }`}
                            >
                              <MessageCircle className="w-3.5 h-3.5 shrink-0" strokeWidth={2} />
                              <span>প্রাইভেট রিপ্লাই</span>
                            </button>
                          )}

                          <button
                            type="button"
                            data-testid="comment-action-create-order"
                            disabled={creatingOrderId === conv.id}
                            onClick={() => onCreateOrderFromComment(conv)}
                            className="h-10 sm:h-[34px] px-3.5 rounded-full border border-[#CBD5E1] dark:border-slate-700 bg-white dark:bg-slate-800/90 hover:bg-[#FFF5F7] dark:hover:bg-slate-800 hover:border-[#E5B8C4] dark:hover:border-[#B23A55]/50 text-[12px] font-semibold text-[#0F172A] dark:text-slate-100 inline-flex items-center justify-center gap-1.5 cursor-pointer transition-all duration-150 active:scale-[0.98] shadow-[0_1px_2px_rgba(15,23,42,0.04)] whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B23A55]/35 disabled:opacity-60 disabled:cursor-wait"
                          >
                            {creatingOrderId === conv.id ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin text-[#B23A55] shrink-0" />
                            ) : (
                              <ShoppingBag className="w-3.5 h-3.5 text-[#B23A55] dark:text-[#F48AA4] shrink-0" strokeWidth={1.9} />
                            )}
                            <span>অর্ডার তৈরি করুন</span>
                          </button>

                          {replyState.isHidden ? (
                            <button
                              type="button"
                              data-testid="comment-action-unhide"
                              disabled={hideBusy}
                              onClick={() => void handleUnhide(conv)}
                              className="h-10 sm:h-[34px] px-3.5 rounded-full border border-[#99F6E4] dark:border-teal-800 bg-[#F0FDFA]/70 dark:bg-teal-950/35 hover:bg-[#CCFBF1]/70 dark:hover:bg-teal-900/40 text-[12px] font-semibold text-[#0F766E] dark:text-teal-300 inline-flex items-center justify-center gap-1.5 cursor-pointer transition-all duration-150 active:scale-[0.98] whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/35 disabled:opacity-60 disabled:cursor-wait"
                            >
                              {hideBusy ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                              ) : (
                                <Eye className="w-3.5 h-3.5 shrink-0" strokeWidth={1.9} />
                              )}
                              <span>আবার দেখান</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              data-testid="comment-action-hide"
                              disabled={hideBusy}
                              onClick={() =>
                                setConfirmHideId((prev) =>
                                  prev === conv.id ? null : conv.id
                                )
                              }
                              className="h-10 sm:h-[34px] px-3.5 rounded-full border border-[#E2E8F0] dark:border-slate-700/80 bg-transparent hover:bg-slate-100/90 dark:hover:bg-slate-800/80 hover:border-[#CBD5E1] dark:hover:border-slate-600 text-[12px] font-semibold text-[#64748B] dark:text-slate-400 hover:text-[#334155] dark:hover:text-slate-200 inline-flex items-center justify-center gap-1.5 cursor-pointer transition-all duration-150 active:scale-[0.98] whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400/40 disabled:opacity-60 disabled:cursor-wait"
                            >
                              {hideBusy ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                              ) : (
                                <EyeOff className="w-3.5 h-3.5 shrink-0" strokeWidth={1.9} />
                              )}
                              <span>লুকান</span>
                            </button>
                          )}

                          {permalinkUrl && (
                            <a
                              href={permalinkUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              data-testid="comment-action-facebook-link"
                              className="h-10 sm:h-[34px] px-3.5 rounded-full border border-[#E2E8F0] dark:border-slate-700/80 bg-transparent hover:bg-[#F8FAFC] dark:hover:bg-slate-800/80 hover:border-[#BFDBFE] dark:hover:border-sky-800 text-[12px] font-semibold text-[#475569] dark:text-slate-300 hover:text-[#1D4ED8] dark:hover:text-sky-300 inline-flex items-center justify-center gap-1.5 transition-all duration-150 active:scale-[0.98] whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8]/35"
                            >
                              <ExternalLink className="w-3.5 h-3.5 shrink-0" strokeWidth={1.9} />
                              <span>Facebook-এ দেখুন</span>
                            </a>
                          )}
                        </div>

                        {/* Hide Confirmation Bar */}
                        {isHideConfirmOpen && (
                          <div
                            data-testid="comment-hide-confirm"
                            className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 flex flex-wrap items-center justify-between gap-2.5"
                          >
                            <span className="text-[12.5px] font-semibold text-amber-950 dark:text-amber-200">
                              এই কমেন্টটি Facebook পেজ থেকে লুকাবেন?
                            </span>
                            <div className="flex items-center gap-2 shrink-0">
                              <button
                                type="button"
                                disabled={hideBusy}
                                onClick={() => setConfirmHideId(null)}
                                className="h-8 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-[12px] font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
                              >
                                বাতিল
                              </button>
                              <button
                                type="button"
                                data-testid="comment-hide-confirm-yes"
                                disabled={hideBusy}
                                onClick={() => void handleConfirmHide(conv)}
                                className="h-8 px-3 rounded-lg bg-[#B23A55] hover:bg-[#992F47] text-white text-[12px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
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
                            className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-[12px] text-rose-700 dark:text-rose-300 flex flex-wrap items-center justify-between gap-2"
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
                              className="px-2 py-0.5 rounded-md bg-white dark:bg-slate-900 border border-rose-300 text-[11px] font-semibold cursor-pointer"
                            >
                              পুনরায় চেষ্টা করুন
                            </button>
                          </div>
                        )}

                        {/* Inline Private Reply Composer (111, preserved per comment) */}
                        {isPrivateOpen && canReply && (
                          <form
                            onSubmit={(e) => void handleSubmitPrivate(conv, e)}
                            data-testid="comment-private-reply-composer"
                            className="mt-2 rounded-2xl bg-[#FAFBFD] dark:bg-slate-950/70 border border-[#0F766E]/35 dark:border-teal-800 p-3.5 space-y-2.5"
                          >
                            <div className="flex items-center justify-between gap-2 text-[12.5px] font-bold text-[#0F172A] dark:text-white">
                              <span className="inline-flex items-center gap-1.5">
                                <ChannelBadgeIcon channel="messenger" className="w-4 h-4 shrink-0" />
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
                                className="p-2 rounded-lg bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-[11.5px] text-rose-700 dark:text-rose-300 flex items-center gap-1.5"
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
                                  <div className="px-3 py-1.5 border-b border-[#EEF2F7] dark:border-slate-800 flex items-center justify-between bg-[#FAFBFD] dark:bg-slate-950/60 text-[11px] font-bold">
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
                                    <div className="p-2.5 text-center text-[11.5px] text-slate-500">
                                      কোনো কুইক রিপ্লাই নেই
                                    </div>
                                  ) : privateFilteredQrs.length === 0 ? (
                                    <div className="p-2 text-center text-[11.5px] text-slate-500">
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
                                          <div className="text-[12px] font-semibold text-[#0F172A] dark:text-white truncate">
                                            {qr.title}
                                            {qr.shortcut && (
                                              <span className="ml-1.5 text-[10.5px] font-mono text-[#0F766E]">
                                                {qr.shortcut}
                                              </span>
                                            )}
                                          </div>
                                          <p className="text-[11px] text-slate-500 truncate">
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
                                className="w-full p-2.5 rounded-xl border border-[#E5EAF1] dark:border-slate-700 bg-white dark:bg-slate-900 text-[12.5px] text-[#0F172A] dark:text-white placeholder:text-[#94A3B8] focus:outline-none focus:border-[#0F766E] resize-y"
                              />
                            </div>

                            <div className="flex items-center justify-end gap-2">
                              <button
                                type="button"
                                disabled={privateBusy}
                                onClick={() => setOpenPrivateReplyId(null)}
                                className="h-8 px-3 rounded-full border border-[#E5EAF1] dark:border-slate-700 text-[12px] font-semibold text-[#475569] dark:text-slate-300 cursor-pointer"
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
                                className="h-8 px-3.5 rounded-full bg-[#0F766E] hover:bg-[#0D625B] disabled:bg-slate-200 dark:disabled:bg-slate-800 disabled:text-slate-400 text-white text-[12px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:cursor-not-allowed"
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

                        {/* Inline Indented Nested Replies (Facebook-style thread line) */}
                        {isRepliesExpanded && totalNestedCount > 0 && (
                          <div
                            data-testid={`comment-nested-replies-${conv.id}`}
                            className="mt-2 ml-1 sm:ml-2 pl-3.5 border-l-2 border-[#E5EAF1] dark:border-slate-800 space-y-2.5"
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
                                const realReplyCommentId =
                                  !isPrivate ? getRealNestedReplyCommentId(reply) : null;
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
                                    <div className="flex items-start gap-2.5">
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
                                          className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 text-[11px] font-bold ${
                                            isPrivate
                                              ? 'bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800'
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
                                        <div className="rounded-xl bg-[#F8FAFC] dark:bg-slate-800/60 px-3 py-2 space-y-1">
                                          <div className="flex flex-wrap items-center gap-1.5 text-[12px]">
                                            <span className="font-bold text-[#0F172A] dark:text-white">
                                              {authorLabel}
                                            </span>
                                            {!isCust && (
                                              <span
                                                className={`text-[10.5px] font-semibold ${
                                                  isPrivate
                                                    ? 'text-[#1D4ED8] dark:text-sky-400'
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
                                            <p className="text-[13px] leading-relaxed text-[#1E293B] dark:text-slate-100 whitespace-pre-wrap break-words">
                                              {reply.text}
                                            </p>
                                          )}
                                        </div>

                                        {/* Nested reply own লাইক · উত্তর · time + Reactions summary */}
                                        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 pl-1 text-[11.5px]">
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
                                                  focusComposerForTarget({
                                                    conversationId: conv.id,
                                                    commentId: realReplyCommentId || commentId,
                                                    parentCommentId: commentId,
                                                    authorName: authorLabel,
                                                    excerpt: (reply.text || '').slice(0, 90),
                                                    isNestedReply: true,
                                                  })
                                                }
                                                className="min-h-[28px] font-semibold text-[#64748B] dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white cursor-pointer"
                                              >
                                                উত্তর
                                              </button>
                                            )}

                                            <span
                                              title={formatDhakaTime(reply.timestamp)}
                                              className="text-[#94A3B8] tabular-nums"
                                            >
                                              {formatRelativeBanglaTime(reply.timestamp)}
                                            </span>
                                          </div>

                                          <CommentReactionSummary
                                            reactions={replyReactions}
                                            testId={`reply-reaction-summary-${reply.id}`}
                                            compact
                                          />
                                        </div>
                                      </div>
                                    </div>
                                  </div>
                                );
                              }
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}

              {remainingCommentsCount > 0 && (
                <div className="p-3 text-center bg-[#FAFBFD] dark:bg-slate-950/40">
                  <button
                    type="button"
                    onClick={() => setVisibleLimit((prev) => prev + INITIAL_VISIBLE_COMMENTS)}
                    className="h-9 px-4 rounded-full border border-[#E5EAF1] dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-[12.5px] font-semibold text-[#334155] dark:text-slate-200 cursor-pointer tabular-nums"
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
          className="pointer-events-none absolute left-0 right-0 bottom-20 z-30 px-4 sm:px-6 lg:px-7 max-w-[880px] flex justify-center sm:justify-start"
        >
          <div className="pointer-events-auto inline-flex items-center gap-2 px-3.5 py-2 rounded-full bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-[12px] font-medium shadow-lg">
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

      {/* 4) Post-Level Public Reply Composer Pill (aligned pixel-flush with max-w-[880px] comment column) */}
      {canReply && (
        <div className="relative shrink-0 bg-white dark:bg-slate-900 border-t border-[#EEF2F7] dark:border-slate-800 py-3">
          <div className="w-full max-w-[880px] px-3.5 sm:px-6 lg:px-7 space-y-2">
            {/* Target Quoted Strip */}
            {replyTarget && (
              <div
                data-testid="comment-reply-target-strip"
                className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-xl bg-[#FFF7ED] dark:bg-orange-950/40 border border-[#FED7AA] dark:border-orange-900/60 text-[12px]"
              >
                <div className="min-w-0 flex-1 truncate text-[#9A3412] dark:text-orange-200">
                  <span className="font-bold">উত্তর দিচ্ছেন: {replyTarget.authorName}</span>
                  {replyTarget.excerpt && (
                    <span className="opacity-80"> — “{replyTarget.excerpt}”</span>
                  )}
                </div>
                <button
                  type="button"
                  data-testid="comment-reply-target-cancel"
                  aria-label="উত্তরের টার্গেট বাতিল করুন"
                  onClick={() => {
                    setReplyTarget(null);
                    setPublicError(null);
                  }}
                  className="w-6 h-6 rounded-full hover:bg-orange-200/60 dark:hover:bg-orange-900/60 text-[#9A3412] dark:text-orange-200 flex items-center justify-center shrink-0 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {/* Honest Send Error */}
            {publicError && (
              <div
                role="alert"
                data-testid="comment-public-reply-error"
                className="px-3 py-2 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-[12px] font-medium text-rose-700 dark:text-rose-300 flex items-center justify-between gap-2"
              >
                <span className="inline-flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  <span>{publicError}</span>
                </span>
                <button
                  type="button"
                  aria-label="বন্ধ করুন"
                  onClick={() => setPublicError(null)}
                  className="p-0.5 cursor-pointer opacity-75 hover:opacity-100"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {/* Attached Image Preview */}
            {attachedImage && (
              <div className="flex items-center gap-2.5 px-3 py-1.5 rounded-xl bg-[#F8FAFC] dark:bg-slate-800 border border-[#E5EAF1] dark:border-slate-700">
                <img
                  src={attachedImage}
                  alt="preview"
                  className="w-10 h-10 rounded-lg object-cover border border-[#E5EAF1]"
                />
                <span className="text-[12px] text-[#475569] dark:text-slate-300 truncate flex-1">
                  ছবি সংযুক্ত করা হয়েছে
                </span>
                <button
                  type="button"
                  onClick={() => setAttachedImage(null)}
                  className="p-1 text-[#64748B] hover:text-rose-600 cursor-pointer"
                  aria-label="ছবি সরান"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {/* Floating Slash Quick Reply Picker */}
            {isPublicSlashOpen && (
              <div
                data-testid="public-reply-slash-picker"
                role="listbox"
                aria-label="পাবলিক রিপ্লাই কুইক রিপ্লাই"
                className="rounded-2xl bg-white dark:bg-slate-900 border border-[#E5EAF1] dark:border-slate-700 shadow-lg overflow-hidden"
              >
                <div className="px-3.5 py-2 border-b border-[#EEF2F7] dark:border-slate-800 flex items-center justify-between bg-[#FAFBFD] dark:bg-slate-950/60 text-[12px] font-bold">
                  <span className="inline-flex items-center gap-1.5">
                    <Zap className="w-3.5 h-3.5 text-[#0F766E]" />
                    <span>কুইক রিপ্লাই</span>
                  </span>
                  {onOpenQuickReplySettings && (
                    <button
                      type="button"
                      onClick={onOpenQuickReplySettings}
                      className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-[#0F766E] hover:underline cursor-pointer"
                    >
                      <Settings className="w-3 h-3" />
                      <span>সেটিংস</span>
                    </button>
                  )}
                </div>
                {activeQuickRepliesTotal === 0 ? (
                  <div className="p-3 text-center text-[12px] text-slate-500">
                    কোনো কুইক রিপ্লাই নেই — সেটিংস থেকে যোগ করুন
                  </div>
                ) : publicFilteredQrs.length === 0 ? (
                  <div className="p-2.5 text-center text-[12px] text-slate-500">
                    কোনো মিল পাওয়া যায়নি
                  </div>
                ) : (
                  <div className="max-h-52 overflow-y-auto divide-y divide-[#F1F5F9] dark:divide-slate-800">
                    {publicFilteredQrs.map((qr, idx) => (
                      <button
                        key={qr.id}
                        type="button"
                        role="option"
                        aria-selected={idx === publicQrIdx}
                        onMouseEnter={() => setPublicQrIdx(idx)}
                        onMouseDown={(e) => {
                          e.preventDefault();
                          handleInsertPublicQr(qr);
                        }}
                        className={`w-full px-3.5 py-2 text-left cursor-pointer ${
                          idx === publicQrIdx
                            ? 'bg-[#F0FDFA] dark:bg-teal-950/40'
                            : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'
                        }`}
                      >
                        <div className="flex items-center gap-2 text-[12.5px] font-bold text-[#0F172A] dark:text-white">
                          <span className="truncate">{qr.title}</span>
                          {qr.shortcut && (
                            <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10.5px] font-mono text-[#0F766E] dark:text-teal-300">
                              {qr.shortcut}
                            </span>
                          )}
                        </div>
                        <p className="text-[11.5px] text-slate-500 truncate">{qr.message}</p>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Single Clean Composer Pill */}
            <form
              onSubmit={(e) => void handleSubmitPublic(e)}
              className="flex items-end gap-2 rounded-full bg-[#F8FAFC] dark:bg-slate-950/80 border border-[#E5EAF1] dark:border-slate-700 px-2 py-1.5 focus-within:bg-white dark:focus-within:bg-slate-900 focus-within:border-[#EA580C]/55 transition-colors"
            >
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                onChange={handlePickImage}
                className="hidden"
              />

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                title="ছবি যুক্ত করুন"
                aria-label="ছবি যুক্ত করুন"
                className="w-8 h-8 rounded-full hover:bg-slate-200/70 dark:hover:bg-slate-800 text-[#64748B] flex items-center justify-center shrink-0 cursor-pointer"
              >
                <Paperclip className="w-4 h-4" />
              </button>

              <div className="relative shrink-0" ref={emojiRef}>
                <button
                  type="button"
                  onClick={() => setShowEmojiPicker((prev) => !prev)}
                  title="ইমোজি"
                  aria-label="ইমোজি"
                  className="w-8 h-8 rounded-full hover:bg-slate-200/70 dark:hover:bg-slate-800 text-[#64748B] flex items-center justify-center cursor-pointer"
                >
                  <Smile className="w-4 h-4" />
                </button>
                {showEmojiPicker && (
                  <div className="absolute left-0 bottom-10 z-40 p-2 rounded-xl bg-white dark:bg-slate-900 border border-[#E5EAF1] dark:border-slate-700 shadow-lg grid grid-cols-6 gap-1 w-52">
                    {QUICK_EMOJIS.map((emoji) => (
                      <button
                        key={emoji}
                        type="button"
                        onClick={() => {
                          setPublicDraft((prev) => prev + emoji);
                          setShowEmojiPicker(false);
                        }}
                        className="h-8 rounded-lg hover:bg-[#F4F6FA] dark:hover:bg-slate-800 text-base flex items-center justify-center cursor-pointer"
                      >
                        {emoji}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <textarea
                ref={composerTextareaRef}
                rows={1}
                data-testid="comment-public-reply-input"
                value={publicDraft}
                onChange={(e) => {
                  setPublicDraft(e.target.value);
                  if (publicSlashDismissed !== null) setPublicSlashDismissed(null);
                  const el = composerTextareaRef.current;
                  if (el) {
                    el.style.height = 'auto';
                    el.style.height = `${Math.min(el.scrollHeight, 112)}px`;
                  }
                }}
                onKeyDown={(e) => {
                  if (isPublicSlashOpen) {
                    if (e.key === 'Escape') {
                      e.preventDefault();
                      setPublicSlashDismissed(publicDraft);
                      return;
                    }
                    if (publicFilteredQrs.length > 0) {
                      if (e.key === 'ArrowDown') {
                        e.preventDefault();
                        setPublicQrIdx((i) => (i + 1) % publicFilteredQrs.length);
                        return;
                      }
                      if (e.key === 'ArrowUp') {
                        e.preventDefault();
                        setPublicQrIdx(
                          (i) => (i - 1 + publicFilteredQrs.length) % publicFilteredQrs.length
                        );
                        return;
                      }
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        const chosen = publicFilteredQrs[publicQrIdx] || publicFilteredQrs[0];
                        if (chosen) handleInsertPublicQr(chosen);
                        return;
                      }
                    }
                  }
                  if (e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.metaKey) {
                    e.preventDefault();
                    if (canSendPublic) void handleSubmitPublic();
                  }
                }}
                placeholder={
                  replyTarget
                    ? `${replyTarget.authorName}-কে উত্তর লিখুন বা / লিখুন...`
                    : 'কমেন্টে "উত্তর" চাপুন বা / লিখে কুইক রিপ্লাই বাছুন...'
                }
                className="flex-1 min-w-0 min-h-[32px] max-h-28 py-1.5 px-1.5 bg-transparent text-[13.5px] text-[#0F172A] dark:text-white placeholder:text-[#94A3B8] focus:outline-none resize-none overflow-y-auto leading-snug"
              />

              <button
                type="submit"
                data-testid="comment-public-reply-send"
                aria-label="উত্তর পাঠান"
                disabled={!canSendPublic}
                className={`w-8 h-8 rounded-full inline-flex items-center justify-center shrink-0 transition-colors ${
                  canSendPublic
                    ? 'bg-[#EA580C] hover:bg-[#C2410C] text-white cursor-pointer'
                    : 'bg-[#E2E8F0] dark:bg-slate-800 text-[#94A3B8] cursor-not-allowed'
                }`}
              >
                {sendingPublic ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Send className="w-3.5 h-3.5" />
                )}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
