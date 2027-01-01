import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  Image as ImageIcon,
  Loader2,
  MessageSquare,
  Paperclip,
  RotateCcw,
  Send,
  Settings,
  ShoppingBag,
  Smile,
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
  getCommentItemStats,
  getCommentPermalinkUrl,
  getCommentPostStats,
  getCommentStatusMarkers,
  isSafeHttpUrl,
} from '../../../lib/commentInboxHelpers';

const QUICK_EMOJIS = ['😊', '🙏', '👍', '❤️', '✅', '🚚', '📦', '🛍️', '💬', '✨', '📞', '🤝'];

interface CommentCardThreadProps {
  conv: ChatBotConversation;
  orders?: Order[];
  siteSettings?: SiteSettings;
  staffList?: StaffUser[];
  currentStaff?: StaffDirectoryEntryLike | null;
  quickReplies: ChatBotQuickReply[];
  canReply: boolean;
  onOpenQuickReplySettings?: () => void;
  // Public reply composer state (reuses existing staff-reply send path)
  staffReplyText: string;
  onChangeStaffReplyText: (val: string) => void;
  attachedImage: string | null;
  onClearAttachedImage: () => void;
  onPickImage: (e: React.ChangeEvent<HTMLInputElement>) => void;
  sendingPublicReply: boolean;
  onSubmitPublicReply: (e: React.FormEvent) => void;
  // Prompt 111 comment actions
  onSendPrivateReply: (
    conv: ChatBotConversation,
    message: string
  ) => Promise<void>;
  onHideComment: (conv: ChatBotConversation) => Promise<void>;
  onUnhideComment: (conv: ChatBotConversation) => Promise<void>;
  onCreateOrderFromComment: (conv: ChatBotConversation) => void;
  creatingOrder?: boolean;
  onViewOrder?: (orderId: string) => void;
  onRetryOrderLink?: (conv: ChatBotConversation) => Promise<void>;
  onOpenInboxConversation?: (conversationId: string) => void;
}

export const CommentCardThread: React.FC<CommentCardThreadProps> = ({
  conv,
  orders = [],
  siteSettings,
  staffList = [],
  currentStaff,
  quickReplies,
  canReply,
  onOpenQuickReplySettings,
  staffReplyText,
  onChangeStaffReplyText,
  attachedImage,
  onClearAttachedImage,
  onPickImage,
  sendingPublicReply,
  onSubmitPublicReply,
  onSendPrivateReply,
  onHideComment,
  onUnhideComment,
  onCreateOrderFromComment,
  creatingOrder = false,
  onViewOrder,
  onRetryOrderLink,
  onOpenInboxConversation,
}) => {
  const commenterName = resolveCustomerDisplayName(conv);
  const allMessages = useMemo(
    () => dedupeConversationMessages(conv.messages || []),
    [conv.messages]
  );

  // Primary customer comment is the initial customer message; subsequent items are nested replies
  const primaryCustomerMsg = useMemo(
    () => allMessages.find((m) => m.sender === 'customer') || allMessages[0] || null,
    [allMessages]
  );
  const nestedReplies = useMemo(
    () =>
      primaryCustomerMsg
        ? allMessages.filter((m) => m.id !== primaryCustomerMsg.id)
        : [],
    [allMessages, primaryCustomerMsg]
  );

  const postStats = useMemo(() => getCommentPostStats(conv), [conv]);
  const commentStats = useMemo(() => getCommentItemStats(conv), [conv]);
  const permalinkUrl = useMemo(() => getCommentPermalinkUrl(conv), [conv]);
  const markers = useMemo(() => getCommentStatusMarkers(conv), [conv]);
  const postDisplayTitle =
    String(conv.postTitle || conv.videoTitle || '').trim() ||
    (conv.postId
      ? `Facebook পোস্ট #${String(conv.postId).slice(-6).toUpperCase()}`
      : 'Facebook পোস্ট');
  const safePostImageUrl = isSafeHttpUrl(conv.postImageUrl) ? String(conv.postImageUrl).trim() : '';
  const commentAttachmentUrl = useMemo(() => {
    const raw =
      conv.commentAttachmentUrl ||
      primaryCustomerMsg?.imageUrl ||
      primaryCustomerMsg?.mediaUrl ||
      '';
    return raw ? getSafeWhatsAppMediaUrl(raw) : '';
  }, [conv.commentAttachmentUrl, primaryCustomerMsg?.imageUrl, primaryCustomerMsg?.mediaUrl]);

  // Private Reply Composer state (explicit, empty by default, preserved on failure)
  const [privateReplyOpen, setPrivateReplyOpen] = useState(false);
  const [privateReplyText, setPrivateReplyText] = useState('');
  const [sendingPrivateReply, setSendingPrivateReply] = useState(false);
  const [privateReplyError, setPrivateReplyError] = useState<string | null>(null);
  const [privateSlashDismissedVal, setPrivateSlashDismissedVal] = useState<string | null>(null);
  const [privateQrIdx, setPrivateQrIdx] = useState(0);
  const privateTextareaRef = useRef<HTMLTextAreaElement>(null);

  // Hide / Unhide confirmation & honest error state
  const [confirmHideOpen, setConfirmHideOpen] = useState(false);
  const [hideBusy, setHideBusy] = useState(false);
  const [hideError, setHideError] = useState<string | null>(null);
  const [retryingOrderLink, setRetryingOrderLink] = useState(false);

  // Public reply composer controls
  const [showPublicEmojiPicker, setShowPublicEmojiPicker] = useState(false);
  const [publicSlashDismissedVal, setPublicSlashDismissedVal] = useState<string | null>(null);
  const [publicQrIdx, setPublicQrIdx] = useState(0);
  const publicTextareaRef = useRef<HTMLTextAreaElement>(null);
  const publicFileInputRef = useRef<HTMLInputElement>(null);
  const publicEmojiRef = useRef<HTMLDivElement>(null);

  // Reset transient panel state cleanly when switching between comments
  useEffect(() => {
    setPrivateReplyOpen(false);
    setPrivateReplyText('');
    setPrivateReplyError(null);
    setPrivateSlashDismissedVal(null);
    setConfirmHideOpen(false);
    setHideError(null);
    setShowPublicEmojiPicker(false);
  }, [conv.id]);

  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      if (publicEmojiRef.current && !publicEmojiRef.current.contains(e.target as Node)) {
        setShowPublicEmojiPicker(false);
      }
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, []);

  const activeQuickRepliesTotal = useMemo(
    () => (quickReplies || []).filter((r) => r && r.active !== false).length,
    [quickReplies]
  );

  // Slash picker for Private Reply composer
  const privateSlashQuery = extractSlashQuickReplyQuery(privateReplyText);
  const isPrivateSlashOpen =
    privateReplyOpen &&
    privateSlashQuery !== null &&
    privateSlashDismissedVal !== privateReplyText;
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

  // Slash picker for Public Reply composer
  const publicSlashQuery = extractSlashQuickReplyQuery(staffReplyText);
  const isPublicSlashOpen =
    canReply &&
    publicSlashQuery !== null &&
    publicSlashDismissedVal !== staffReplyText;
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

  const insertPrivateQuickReply = (item: ChatBotQuickReply) => {
    const expanded = resolveQuickReplyPlaceholders(item.message, {
      conv,
      orders,
      siteSettings,
    });
    setPrivateReplyText(expanded);
    setPrivateSlashDismissedVal(null);
    window.requestAnimationFrame(() => {
      const el = privateTextareaRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(expanded.length, expanded.length);
    });
  };

  const insertPublicQuickReply = (item: ChatBotQuickReply) => {
    const expanded = resolveQuickReplyPlaceholders(item.message, {
      conv,
      orders,
      siteSettings,
    });
    onChangeStaffReplyText(expanded);
    setPublicSlashDismissedVal(null);
    window.requestAnimationFrame(() => {
      const el = publicTextareaRef.current;
      if (!el) return;
      el.focus();
      el.style.height = 'auto';
      el.style.height = `${Math.min(el.scrollHeight, 112)}px`;
      el.setSelectionRange(expanded.length, expanded.length);
    });
  };

  const handleSubmitPrivateReply = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const msg = privateReplyText.trim();
    if (!msg || msg === '/' || sendingPrivateReply) return;
    setSendingPrivateReply(true);
    setPrivateReplyError(null);
    try {
      await onSendPrivateReply(conv, msg);
      setPrivateReplyText('');
      setPrivateSlashDismissedVal(null);
      setPrivateReplyOpen(false);
    } catch (err: any) {
      setPrivateReplyError(
        err?.message || 'প্রাইভেট রিপ্লাই পাঠানো যায়নি — আবার চেষ্টা করুন'
      );
    } finally {
      setSendingPrivateReply(false);
    }
  };

  const handleConfirmHide = async () => {
    if (hideBusy) return;
    setHideBusy(true);
    setHideError(null);
    try {
      await onHideComment(conv);
      setConfirmHideOpen(false);
    } catch (err: any) {
      setHideError(err?.message || 'কমেন্ট লুকানো যায়নি — আবার চেষ্টা করুন');
    } finally {
      setHideBusy(false);
    }
  };

  const handleUnhideClick = async () => {
    if (hideBusy) return;
    setHideBusy(true);
    setHideError(null);
    try {
      await onUnhideComment(conv);
    } catch (err: any) {
      setHideError(err?.message || 'কমেন্ট পুনরায় দেখানো যায়নি — আবার চেষ্টা করুন');
    } finally {
      setHideBusy(false);
    }
  };

  const trimmedPublic = staffReplyText.trim();
  const canSendPublic =
    canReply &&
    Boolean((trimmedPublic && trimmedPublic !== '/') || attachedImage) &&
    !sendingPublicReply;

  return (
    <div className="flex-1 min-h-0 flex flex-col">
      {/* Scrollable Comment Card Workspace */}
      <div
        data-no-translate="true"
        data-chat-content="true"
        className="flex-1 min-h-0 overflow-y-auto admin-sidebar-scroll px-3.5 sm:px-6 py-4 sm:py-5 bg-[#F8FAFC] dark:bg-slate-950/60 space-y-4"
      >
        {/* Main Facebook Comment Card */}
        <article
          data-testid={`comment-card-${conv.id}`}
          className="rounded-2xl bg-white dark:bg-slate-900 border border-[#E5EAF1] dark:border-slate-800 shadow-[0_1px_2px_rgba(15,23,42,0.03)] overflow-hidden"
        >
          {/* 1) Post Header Strip */}
          <div className="px-4 sm:px-5 py-3.5 bg-[#FAFBFD] dark:bg-slate-950/40 border-b border-[#EEF2F7] dark:border-slate-800 flex items-start gap-3">
            {safePostImageUrl ? (
              <img
                src={safePostImageUrl}
                alt={postDisplayTitle}
                className="w-14 h-14 sm:w-16 sm:h-16 rounded-xl object-cover border border-[#E5EAF1] dark:border-slate-700 shrink-0"
              />
            ) : (
              <div
                aria-hidden="true"
                className="w-14 h-14 sm:w-16 sm:h-16 rounded-xl bg-[#F1F5F9] dark:bg-slate-800 border border-[#E5EAF1] dark:border-slate-700 flex items-center justify-center text-[#94A3B8] shrink-0"
              >
                <ImageIcon className="w-6 h-6" strokeWidth={1.6} />
              </div>
            )}

            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex items-center gap-1.5 text-[11.5px] font-semibold text-[#C2410C] dark:text-orange-400">
                <MessageSquare className="w-3.5 h-3.5 text-[#EA580C] shrink-0" />
                <span>Facebook পোস্ট</span>
              </div>
              <h4 className="text-[14px] font-bold text-[#0F172A] dark:text-white leading-snug line-clamp-2 break-words">
                {postDisplayTitle}
              </h4>

              {/* 2) Post Stats Row — ONLY when supplied, never fake 0 */}
              {postStats.hasAny && (
                <div
                  data-testid="comment-post-stats"
                  className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11.5px] text-[#64748B] dark:text-slate-400 tabular-nums pt-0.5"
                >
                  {postStats.likeCount !== undefined && (
                    <span>লাইক {toBanglaDigits(postStats.likeCount)}</span>
                  )}
                  {postStats.commentCount !== undefined && (
                    <>
                      {postStats.likeCount !== undefined && <span aria-hidden="true">·</span>}
                      <span>কমেন্ট {toBanglaDigits(postStats.commentCount)}</span>
                    </>
                  )}
                  {postStats.shareCount !== undefined && (
                    <>
                      {(postStats.likeCount !== undefined ||
                        postStats.commentCount !== undefined) && (
                        <span aria-hidden="true">·</span>
                      )}
                      <span>শেয়ার {toBanglaDigits(postStats.shareCount)}</span>
                    </>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* 3) Customer Comment Block (NOT chat-bubble style) */}
          <div className="p-4 sm:p-5 space-y-3.5">
            {markers.isHidden && (
              <div
                data-testid="comment-hidden-banner"
                className="px-3 py-2 rounded-xl bg-[#F8FAFC] dark:bg-slate-800/80 border border-[#E2E8F0] dark:border-slate-700 flex flex-wrap items-center justify-between gap-2 text-[12px] text-[#475569] dark:text-slate-300"
              >
                <span className="inline-flex items-center gap-1.5 font-semibold">
                  <EyeOff className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                  <span>লুকানো আছে</span>
                  {conv.hiddenBy && (
                    <span className="font-normal text-[#64748B] dark:text-slate-400">
                      · {conv.hiddenBy}
                    </span>
                  )}
                  {conv.hiddenAt && (
                    <span className="font-normal text-[#64748B] dark:text-slate-400 tabular-nums">
                      · {formatDhakaTime(conv.hiddenAt)}
                    </span>
                  )}
                </span>
              </div>
            )}

            <div className="flex items-start gap-3">
              <CustomerAvatar
                conversation={conv}
                message={primaryCustomerMsg || undefined}
                displayName={commenterName}
                size="md"
                showChannelBadge={false}
                loading="eager"
              />
              <div className="min-w-0 flex-1 space-y-1.5">
                <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
                  <span className="text-[14px] font-bold text-[#0F172A] dark:text-white break-words">
                    {commenterName}
                  </span>
                  <span className="text-[11.5px] text-[#94A3B8] tabular-nums shrink-0">
                    {formatDhakaTime(primaryCustomerMsg?.timestamp || conv.updatedAt || conv.createdAt)}
                  </span>
                </div>

                {/* Full comment text (calm muted styling when hidden) */}
                <p
                  data-testid="comment-primary-text"
                  className={`text-[14px] leading-relaxed whitespace-pre-wrap break-words ${
                    markers.isHidden
                      ? 'text-[#64748B] dark:text-slate-400'
                      : 'text-[#1E293B] dark:text-slate-100'
                  }`}
                >
                  {primaryCustomerMsg?.text || 'কমেন্টের লেখা পাওয়া যায়নি'}
                </p>

                {/* Comment Attachment */}
                {commentAttachmentUrl && (
                  <a
                    href={commentAttachmentUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-block mt-1.5 overflow-hidden rounded-xl border border-[#E5EAF1] dark:border-slate-700"
                  >
                    <img
                      src={commentAttachmentUrl}
                      alt="কমেন্ট সংযুক্তি"
                      className="max-h-56 w-auto object-cover"
                    />
                  </a>
                )}

                {primaryCustomerMsg?.fileUrl && (
                  <a
                    href={getSafeWhatsAppMediaUrl(primaryCustomerMsg.fileUrl)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E5EAF1] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 text-[12px] font-medium text-[#0F766E]"
                  >
                    <FileText className="w-3.5 h-3.5 shrink-0" />
                    <span>{primaryCustomerMsg.filename || 'সংযুক্ত ফাইল দেখুন'}</span>
                  </a>
                )}

                {/* Comment counts (only when supplied, never fake 0) */}
                {commentStats.hasAny && (
                  <div
                    data-testid="comment-item-stats"
                    className="flex flex-wrap items-center gap-2 text-[11.5px] text-[#64748B] dark:text-slate-400 tabular-nums pt-0.5"
                  >
                    {commentStats.likeCount !== undefined && (
                      <span>লাইক {toBanglaDigits(commentStats.likeCount)}</span>
                    )}
                    {commentStats.replyCount !== undefined && (
                      <>
                        {commentStats.likeCount !== undefined && <span aria-hidden="true">·</span>}
                        <span>উত্তর {toBanglaDigits(commentStats.replyCount)}</span>
                      </>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Calm Status Markers when true */}
            {(markers.keywordMatched || markers.hasPrivateReply || markers.orderNumber) && (
              <div className="pt-2 border-t border-[#EEF2F7] dark:border-slate-800 space-y-2">
                {markers.keywordMatched && (
                  <div
                    data-testid="comment-keyword-marker"
                    className="text-[12px] text-[#0F766E] dark:text-teal-300 font-medium flex items-center gap-1.5"
                  >
                    <Zap className="w-3.5 h-3.5 shrink-0" />
                    <span>কীওয়ার্ড রিপ্লাই: {markers.keywordMatched}</span>
                  </div>
                )}

                {markers.hasPrivateReply && (
                  <div
                    data-testid="comment-private-reply-marker"
                    className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#F0FDFA] dark:bg-teal-950/30 border border-[#CCFBF1] dark:border-teal-900/50 text-[12px] text-[#0F766E] dark:text-teal-300"
                  >
                    <span className="inline-flex items-center gap-1.5 font-semibold">
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      <span>প্রাইভেট রিপ্লাই পাঠানো হয়েছে</span>
                      {conv.privateReplySentAt && (
                        <span className="font-normal opacity-85 tabular-nums">
                          · {formatDhakaTime(conv.privateReplySentAt)}
                        </span>
                      )}
                    </span>
                    {conv.privateReplyConversationId && onOpenInboxConversation && (
                      <button
                        type="button"
                        data-testid="comment-open-private-inbox-btn"
                        onClick={() => onOpenInboxConversation(conv.privateReplyConversationId!)}
                        className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-[#99F6E4] dark:border-teal-800 text-[11.5px] font-semibold text-[#0F766E] dark:text-teal-300 hover:bg-[#CCFBF1]/40 cursor-pointer"
                      >
                        ইনবক্সে দেখুন
                      </button>
                    )}
                  </div>
                )}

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
                          {conv.orderLinkError || 'অর্ডার তৈরি হয়েছে, তবে কমেন্টের সাথে সার্ভারে লিঙ্ক করা যায়নি'}
                        </p>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {markers.orderLinkFailed && onRetryOrderLink && (
                        <button
                          type="button"
                          disabled={retryingOrderLink}
                          onClick={async () => {
                            setRetryingOrderLink(true);
                            try {
                              await onRetryOrderLink(conv);
                            } finally {
                              setRetryingOrderLink(false);
                            }
                          }}
                          className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-amber-300 text-[11.5px] font-semibold text-amber-900 dark:text-amber-200 hover:bg-amber-100/60 cursor-pointer disabled:opacity-50 inline-flex items-center gap-1"
                        >
                          {retryingOrderLink ? (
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
                          className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-emerald-300 dark:border-emerald-700 text-[11.5px] font-semibold text-emerald-800 dark:text-emerald-200 hover:bg-emerald-100/60 cursor-pointer"
                        >
                          অর্ডার দেখুন
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* 4) Nested Reply Blocks */}
            {nestedReplies.length > 0 && (
              <div
                data-testid="comment-nested-replies"
                className="ml-3 sm:ml-6 pl-3.5 border-l-2 border-[#E5EAF1] dark:border-slate-800 space-y-2.5 pt-1"
              >
                {nestedReplies.map((reply: ChatBotMessage) => {
                  const isCust = reply.sender === 'customer';
                  const anyMsg = reply as ChatBotMessage & { eventType?: string };
                  const isStaff =
                    reply.senderType === 'staff' ||
                    reply.sender === 'staff' ||
                    anyMsg.eventType === 'human_reply' ||
                    anyMsg.eventType === 'merchant_reply' ||
                    reply.sourceBot === 'xadik_human';
                  const authorLabel = isCust
                    ? commenterName
                    : isStaff
                      ? resolveAdminInboxStaffName(reply, conv, staffList, currentStaff)
                      : resolveAdminInboxAiLabel(reply, conv);
                  const isPrivate = Boolean(
                    reply.isPrivateReply || reply.replyVisibility === 'private'
                  );

                  return (
                    <div
                      key={reply.id}
                      className="rounded-xl bg-[#F8FAFC] dark:bg-slate-950/70 border border-[#E5EAF1] dark:border-slate-800 p-3 space-y-1.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11.5px]">
                        <span className="inline-flex items-center gap-1.5 font-semibold text-[#334155] dark:text-slate-200">
                          {isStaff && <UserCheck className="w-3 h-3 text-sky-600 shrink-0" />}
                          <span>{authorLabel}</span>
                          {!isCust && (
                            <span
                              className={`text-[10.5px] font-semibold ${
                                isPrivate
                                  ? 'text-sky-600 dark:text-sky-400'
                                  : 'text-[#C2410C] dark:text-orange-400'
                              }`}
                            >
                              · {isPrivate ? 'প্রাইভেট মেসেজ' : 'পাবলিক রিপ্লাই'}
                            </span>
                          )}
                        </span>
                        <span className="text-[11px] text-[#94A3B8] tabular-nums">
                          {formatDhakaTime(reply.timestamp)}
                        </span>
                      </div>

                      {reply.imageUrl && (
                        <a
                          href={getSafeWhatsAppMediaUrl(reply.imageUrl)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="block overflow-hidden rounded-lg border border-[#E5EAF1] dark:border-slate-700"
                        >
                          <img
                            src={getSafeWhatsAppMediaUrl(reply.imageUrl)}
                            alt="রিপ্লাই ছবি"
                            className="max-h-44 w-auto object-cover"
                          />
                        </a>
                      )}
                      {reply.text && (
                        <p className="text-[13px] leading-relaxed text-[#1E293B] dark:text-slate-200 whitespace-pre-wrap break-words">
                          {reply.text}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {/* Honest Hide/Unhide Error + Retry */}
            {hideError && (
              <div
                role="alert"
                className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-[12px] text-rose-700 dark:text-rose-300 flex flex-wrap items-center justify-between gap-2"
              >
                <span className="inline-flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{hideError}</span>
                </span>
                <button
                  type="button"
                  onClick={() =>
                    conv.isHidden ? void handleUnhideClick() : void handleConfirmHide()
                  }
                  className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-rose-300 text-[11.5px] font-semibold text-rose-700 cursor-pointer"
                >
                  পুনরায় চেষ্টা করুন
                </button>
              </div>
            )}

            {/* Hide Confirmation Bar */}
            {confirmHideOpen && !conv.isHidden && (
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
                    onClick={() => setConfirmHideOpen(false)}
                    className="h-8 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-[12px] font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
                  >
                    বাতিল
                  </button>
                  <button
                    type="button"
                    data-testid="comment-hide-confirm-yes"
                    disabled={hideBusy}
                    onClick={() => void handleConfirmHide()}
                    className="h-8 px-3 rounded-lg bg-[#B23A55] hover:bg-[#992F47] text-white text-[12px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                  >
                    {hideBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>হ্যাঁ, লুকান</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* 5) Card Bottom Action Row — EXACT ORDER: প্রাইভেট রিপ্লাই · অর্ডার তৈরি করুন · লুকান/আবার দেখান · Facebook-এ দেখুন */}
          <div
            data-testid="comment-card-actions"
            className="px-4 sm:px-5 py-3 bg-[#FAFBFD] dark:bg-slate-950/40 border-t border-[#EEF2F7] dark:border-slate-800 flex flex-wrap items-center gap-2"
          >
            {canReply && (
              <button
                type="button"
                data-testid="comment-action-private-reply"
                onClick={() => {
                  setPrivateReplyOpen((prev) => !prev);
                  setPrivateReplyError(null);
                  window.setTimeout(() => privateTextareaRef.current?.focus(), 60);
                }}
                className={`h-8 px-3 rounded-xl border text-[12px] font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                  privateReplyOpen
                    ? 'bg-[#0F766E] border-[#0F766E] text-white'
                    : 'bg-white dark:bg-slate-900 border-[#E5EAF1] dark:border-slate-700 text-[#0F172A] dark:text-slate-100 hover:bg-[#F8FAFC] dark:hover:bg-slate-800'
                }`}
              >
                <ChannelBadgeIcon
                  channel="messenger"
                  className="w-3.5 h-3.5 shrink-0"
                  monochrome={privateReplyOpen}
                />
                <span>প্রাইভেট রিপ্লাই</span>
              </button>
            )}

            <button
              type="button"
              data-testid="comment-action-create-order"
              disabled={creatingOrder}
              onClick={() => onCreateOrderFromComment(conv)}
              className="h-8 px-3 rounded-xl border border-[#E5EAF1] dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-[#F8FAFC] dark:hover:bg-slate-800 text-[12px] font-semibold text-[#0F172A] dark:text-slate-100 inline-flex items-center gap-1.5 cursor-pointer transition-colors disabled:opacity-60"
            >
              {creatingOrder ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#B23A55]" />
              ) : (
                <ShoppingBag className="w-3.5 h-3.5 text-[#B23A55] shrink-0" />
              )}
              <span>অর্ডার তৈরি করুন</span>
            </button>

            {conv.isHidden ? (
              <button
                type="button"
                data-testid="comment-action-unhide"
                disabled={hideBusy}
                onClick={() => void handleUnhideClick()}
                className="h-8 px-3 rounded-xl border border-[#E5EAF1] dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-[#F8FAFC] dark:hover:bg-slate-800 text-[12px] font-semibold text-[#0F766E] dark:text-teal-300 inline-flex items-center gap-1.5 cursor-pointer transition-colors disabled:opacity-60"
              >
                {hideBusy ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Eye className="w-3.5 h-3.5 shrink-0" />
                )}
                <span>আবার দেখান</span>
              </button>
            ) : (
              <button
                type="button"
                data-testid="comment-action-hide"
                disabled={hideBusy}
                onClick={() => {
                  setHideError(null);
                  setConfirmHideOpen((prev) => !prev);
                }}
                className="h-8 px-3 rounded-xl border border-[#E5EAF1] dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-[#F8FAFC] dark:hover:bg-slate-800 text-[12px] font-semibold text-[#475569] dark:text-slate-300 inline-flex items-center gap-1.5 cursor-pointer transition-colors disabled:opacity-60"
              >
                {hideBusy ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <EyeOff className="w-3.5 h-3.5 shrink-0" />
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
                className="h-8 px-3 rounded-xl border border-[#E5EAF1] dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-[#F8FAFC] dark:hover:bg-slate-800 text-[12px] font-semibold text-[#1E40AF] dark:text-sky-400 inline-flex items-center gap-1.5 transition-colors ml-auto"
              >
                <span>Facebook-এ দেখুন</span>
                <ExternalLink className="w-3.5 h-3.5 shrink-0" />
              </a>
            )}
          </div>
        </article>

        {/* 6) Inline Private Reply Composer (appears under card when opened) */}
        {privateReplyOpen && canReply && (
          <form
            onSubmit={handleSubmitPrivateReply}
            data-testid="comment-private-reply-composer"
            className="rounded-2xl bg-white dark:bg-slate-900 border border-[#0F766E]/35 dark:border-teal-800 shadow-[0_2px_10px_rgba(15,23,42,0.06)] p-4 space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-[13px] font-bold text-[#0F172A] dark:text-white">
                <ChannelBadgeIcon channel="messenger" className="w-4 h-4 shrink-0" />
                <span>প্রাইভেট রিপ্লাই (Messenger ইনবক্সে যাবে)</span>
              </div>
              <button
                type="button"
                aria-label="বন্ধ করুন"
                onClick={() => setPrivateReplyOpen(false)}
                className="w-7 h-7 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Quoted commenter + original comment */}
            <div className="p-2.5 rounded-xl bg-[#F8FAFC] dark:bg-slate-950/60 border border-[#E5EAF1] dark:border-slate-800 flex items-start gap-2.5">
              <CustomerAvatar
                conversation={conv}
                displayName={commenterName}
                size="sm"
                showChannelBadge={false}
              />
              <div className="min-w-0 flex-1">
                <div className="text-[12px] font-bold text-[#0F172A] dark:text-white truncate">
                  {commenterName}
                </div>
                <p className="text-[12px] text-[#64748B] dark:text-slate-400 line-clamp-2 break-words">
                  “{primaryCustomerMsg?.text || 'কমেন্ট'}”
                </p>
              </div>
            </div>

            {privateReplyError && (
              <div
                role="alert"
                data-testid="comment-private-reply-error"
                className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-[12px] text-rose-700 dark:text-rose-300 flex items-center gap-2"
              >
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{privateReplyError}</span>
              </div>
            )}

            <div className="relative">
              {isPrivateSlashOpen && (
                <div
                  data-testid="private-reply-slash-picker"
                  role="listbox"
                  aria-label="প্রাইভেট রিপ্লাই কুইক রিপ্লাই"
                  className="mb-2 rounded-2xl bg-white dark:bg-slate-900 border border-[#E5EAF1] dark:border-slate-700 shadow-lg overflow-hidden"
                >
                  <div className="px-3 py-1.5 border-b border-[#EEF2F7] dark:border-slate-800 flex items-center justify-between bg-[#FAFBFD] dark:bg-slate-950/60 text-[11.5px] font-bold">
                    <span className="inline-flex items-center gap-1 text-[#0F172A] dark:text-white">
                      <Zap className="w-3.5 h-3.5 text-[#0F766E]" />
                      <span>কুইক রিপ্লাই</span>
                    </span>
                    {onOpenQuickReplySettings && (
                      <button
                        type="button"
                        onClick={onOpenQuickReplySettings}
                        className="text-[#0F766E] hover:underline cursor-pointer inline-flex items-center gap-1"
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
                  ) : privateFilteredQrs.length === 0 ? (
                    <div className="p-2.5 text-center text-[12px] text-slate-500">
                      কোনো মিল পাওয়া যায়নি
                    </div>
                  ) : (
                    <div className="max-h-48 overflow-y-auto divide-y divide-[#F1F5F9] dark:divide-slate-800">
                      {privateFilteredQrs.map((qr, idx) => (
                        <button
                          key={qr.id}
                          type="button"
                          role="option"
                          aria-selected={idx === privateQrIdx}
                          onMouseEnter={() => setPrivateQrIdx(idx)}
                          onMouseDown={(e) => {
                            e.preventDefault();
                            insertPrivateQuickReply(qr);
                          }}
                          className={`w-full px-3 py-2 text-left cursor-pointer ${
                            idx === privateQrIdx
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

              <textarea
                ref={privateTextareaRef}
                rows={3}
                data-testid="comment-private-reply-input"
                value={privateReplyText}
                onChange={(e) => {
                  setPrivateReplyText(e.target.value);
                  if (privateSlashDismissedVal !== null) setPrivateSlashDismissedVal(null);
                }}
                onKeyDown={(e) => {
                  if (isPrivateSlashOpen) {
                    if (e.key === 'Escape') {
                      e.preventDefault();
                      setPrivateSlashDismissedVal(privateReplyText);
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
                          (i) => (i - 1 + privateFilteredQrs.length) % privateFilteredQrs.length
                        );
                        return;
                      }
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        const chosen = privateFilteredQrs[privateQrIdx] || privateFilteredQrs[0];
                        if (chosen) insertPrivateQuickReply(chosen);
                        return;
                      }
                    }
                  }
                }}
                placeholder="প্রাইভেট মেসেজ লিখুন বা / লিখে কুইক রিপ্লাই বাছুন..."
                className="w-full p-3 rounded-xl border border-[#E5EAF1] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 text-[13px] text-[#0F172A] dark:text-white placeholder:text-[#94A3B8] focus:outline-none focus:bg-white focus:border-[#0F766E] resize-y"
              />
            </div>

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={sendingPrivateReply}
                onClick={() => setPrivateReplyOpen(false)}
                className="h-9 px-3.5 rounded-xl border border-[#E5EAF1] dark:border-slate-700 text-[12.5px] font-semibold text-[#475569] dark:text-slate-300 cursor-pointer"
              >
                বাতিল
              </button>
              <button
                type="submit"
                data-testid="comment-private-reply-send"
                disabled={
                  sendingPrivateReply ||
                  !privateReplyText.trim() ||
                  privateReplyText.trim() === '/'
                }
                className="h-9 px-4 rounded-xl bg-[#0F766E] hover:bg-[#0D625B] disabled:bg-slate-200 dark:disabled:bg-slate-800 disabled:text-slate-400 text-white text-[12.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:cursor-not-allowed"
              >
                {sendingPrivateReply ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Send className="w-3.5 h-3.5" />
                )}
                <span>পাঠান</span>
              </button>
            </div>
          </form>
        )}
      </div>

      {/* Pending Image Preview Strip for Public Reply */}
      {attachedImage && (
        <div className="px-4 py-2 border-t border-[#EEF2F7] bg-[#FAFBFD] dark:bg-slate-900 flex items-center gap-2.5">
          <div className="relative h-14 min-w-[48px] max-w-[120px] rounded-lg overflow-hidden border border-[#E5EAF1] dark:border-slate-700 bg-slate-100 dark:bg-slate-800 flex items-center justify-center shrink-0">
            <img src={attachedImage} alt="preview" className="h-full w-auto max-w-full object-contain" />
          </div>
          <div className="text-xs text-[#475569] flex items-center gap-1.5 flex-1 min-w-0">
            <ImageIcon className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">ছবি সংযুক্ত করা হয়েছে</span>
          </div>
          <button
            type="button"
            onClick={onClearAttachedImage}
            className="p-1.5 rounded-lg text-[#64748B] hover:bg-slate-200/70 cursor-pointer"
            aria-label="ছবি সরান"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* 7) Public Comment Reply Composer (uses existing send path) */}
      <div className="relative shrink-0">
        {isPublicSlashOpen && (
          <div
            data-testid="slash-quick-reply-picker"
            role="listbox"
            aria-label="কুইক রিপ্লাই তালিকা"
            className="absolute left-3 right-3 bottom-full mb-2 z-30 rounded-2xl bg-white dark:bg-slate-900 border border-[#E5EAF1] dark:border-slate-700 shadow-[0_8px_28px_rgba(15,23,42,0.12)] overflow-hidden"
          >
            <div className="px-3.5 py-2 border-b border-[#EEF2F7] dark:border-slate-800 flex items-center justify-between gap-2 bg-[#FAFBFD] dark:bg-slate-950/60">
              <span className="inline-flex items-center gap-1.5 text-[12px] font-bold text-[#0F172A] dark:text-white">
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
              <div className="p-4 text-center text-[12.5px] text-slate-600 dark:text-slate-300">
                কোনো কুইক রিপ্লাই নেই — সেটিংস থেকে যোগ করুন
              </div>
            ) : publicFilteredQrs.length === 0 ? (
              <div className="p-3.5 text-center text-[12.5px] text-slate-500">
                কোনো মিল পাওয়া যায়নি
              </div>
            ) : (
              <div className="max-h-60 overflow-y-auto admin-sidebar-scroll divide-y divide-[#F1F5F9] dark:divide-slate-800">
                {publicFilteredQrs.map((qr, idx) => (
                  <button
                    key={qr.id}
                    type="button"
                    role="option"
                    aria-selected={idx === publicQrIdx}
                    onMouseEnter={() => setPublicQrIdx(idx)}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      insertPublicQuickReply(qr);
                    }}
                    className={`w-full px-3.5 py-2.5 text-left transition-colors cursor-pointer ${
                      idx === publicQrIdx
                        ? 'bg-[#F0FDFA] dark:bg-teal-950/40'
                        : 'bg-white dark:bg-slate-900 hover:bg-[#F8FAFC]'
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <span className="text-[13px] font-bold text-[#0F172A] dark:text-white truncate">
                        {qr.title}
                      </span>
                      {qr.shortcut && (
                        <span className="px-1.5 py-0.5 rounded bg-[#F1F5F9] dark:bg-slate-800 text-[11px] font-mono font-semibold text-[#0F766E] dark:text-teal-300 shrink-0">
                          {qr.shortcut}
                        </span>
                      )}
                    </div>
                    <p className="text-[12px] text-[#64748B] dark:text-slate-400 truncate">
                      {qr.message}
                    </p>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        <div className="px-4 py-1.5 border-t border-[#EEF2F7] dark:border-slate-800 bg-[#FAFBFD] dark:bg-slate-950/50 flex items-center justify-between text-[11px] font-semibold text-[#C2410C] dark:text-orange-400">
          <span>পাবলিক কমেন্ট রিপ্লাই (Facebook পোস্টে দেখা যাবে)</span>
        </div>

        <form
          onSubmit={onSubmitPublicReply}
          className="px-3 sm:px-4 py-2.5 bg-white dark:bg-slate-900 flex items-end gap-2"
        >
          <input
            ref={publicFileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            onChange={onPickImage}
            className="hidden"
          />

          <button
            type="button"
            disabled={!canReply}
            onClick={() => publicFileInputRef.current?.click()}
            title="ছবি যুক্ত করুন"
            aria-label="ছবি যুক্ত করুন"
            className="w-9 h-9 rounded-xl border border-[#E5EAF1] dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-[#F8FAFC] text-[#64748B] flex items-center justify-center shrink-0 cursor-pointer disabled:opacity-45"
          >
            <Paperclip className="w-4 h-4" />
          </button>

          <div className="relative shrink-0" ref={publicEmojiRef}>
            <button
              type="button"
              disabled={!canReply}
              onClick={() => setShowPublicEmojiPicker((prev) => !prev)}
              title="ইমোজি"
              aria-label="ইমোজি"
              className="w-9 h-9 rounded-xl border border-[#E5EAF1] dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-[#F8FAFC] text-[#64748B] flex items-center justify-center cursor-pointer disabled:opacity-45"
            >
              <Smile className="w-4 h-4" />
            </button>
            {showPublicEmojiPicker && (
              <div className="absolute left-0 bottom-11 z-40 p-2 rounded-xl bg-white dark:bg-slate-900 border border-[#E5EAF1] dark:border-slate-700 shadow-lg grid grid-cols-6 gap-1 w-52">
                {QUICK_EMOJIS.map((emoji) => (
                  <button
                    key={emoji}
                    type="button"
                    onClick={() => {
                      onChangeStaffReplyText(staffReplyText + emoji);
                      setShowPublicEmojiPicker(false);
                    }}
                    className="h-8 rounded-lg hover:bg-[#F4F6FA] dark:hover:bg-slate-800 text-base flex items-center justify-center cursor-pointer"
                  >
                    {emoji}
                  </button>
                ))}
              </div>
            )}
          </div>

          {onOpenQuickReplySettings && (
            <button
              type="button"
              onClick={onOpenQuickReplySettings}
              title="কুইক রিপ্লাই সেটিংস ( / )"
              aria-label="কুইক রিপ্লাই সেটিংস"
              className="w-9 h-9 rounded-xl border border-[#E5EAF1] dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-[#F8FAFC] text-[#64748B] hover:text-[#0F766E] flex items-center justify-center shrink-0 cursor-pointer"
            >
              <Settings className="w-4 h-4" />
            </button>
          )}

          <textarea
            ref={publicTextareaRef}
            rows={1}
            disabled={!canReply}
            data-testid="chat-composer-input"
            value={staffReplyText}
            onChange={(e) => {
              onChangeStaffReplyText(e.target.value);
              if (publicSlashDismissedVal !== null) setPublicSlashDismissedVal(null);
              const el = publicTextareaRef.current;
              if (el) {
                el.style.height = 'auto';
                el.style.height = `${Math.min(el.scrollHeight, 112)}px`;
              }
            }}
            onKeyDown={(e) => {
              if (isPublicSlashOpen) {
                if (e.key === 'Escape') {
                  e.preventDefault();
                  setPublicSlashDismissedVal(staffReplyText);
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
                  if (e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.metaKey) {
                    e.preventDefault();
                    const chosen = publicFilteredQrs[publicQrIdx] || publicFilteredQrs[0];
                    if (chosen) insertPublicQuickReply(chosen);
                    return;
                  }
                }
              }
              if (e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.metaKey) {
                e.preventDefault();
                if (canSendPublic) {
                  onSubmitPublicReply(e);
                }
              }
            }}
            placeholder={
              canReply
                ? 'পাবলিক কমেন্ট রিপ্লাই লিখুন বা / লিখে কুইক রিপ্লাই বাছুন...'
                : 'রিপ্লাই দেওয়ার অনুমতি নেই'
            }
            className="flex-1 min-w-0 min-h-[38px] max-h-28 py-2 px-3 rounded-xl bg-[#F8FAFC] dark:bg-slate-950/70 border border-[#E5EAF1] dark:border-slate-800 text-[13.5px] text-[#0F172A] dark:text-white placeholder:text-[#94A3B8] focus:outline-none focus:bg-white focus:border-[#0F766E]/45 resize-none overflow-y-auto leading-snug disabled:opacity-60"
          />

          <button
            type="submit"
            data-testid="chat-composer-send"
            disabled={!canSendPublic}
            className={`h-9 px-4 rounded-xl text-[13px] font-semibold inline-flex items-center gap-1.5 shrink-0 transition-colors ${
              canSendPublic
                ? 'bg-[#B23A55] hover:bg-[#992F47] text-white cursor-pointer'
                : 'bg-[#E2E8F0] dark:bg-slate-800 text-[#94A3B8] cursor-not-allowed'
            }`}
          >
            {sendingPublicReply ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <span>পাঠান</span>
            )}
            <Send className="w-3.5 h-3.5" />
          </button>
        </form>
      </div>
    </div>
  );
};
