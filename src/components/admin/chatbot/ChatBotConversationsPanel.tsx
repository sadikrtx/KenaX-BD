import React, { Suspense, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { lazyWithRetry } from '../../../utils/lazyWithRetry';
import {
  Search,
  MessageSquare,
  Send,
  RefreshCw,
  Phone,
  Copy,
  Check,
  Hand,
  Sparkles,
  UserRound,
  MoreVertical,
  Paperclip,
  Smile,
  Bot,
  UserCheck,
  ShieldBan,
  Trash2,
  ArrowLeft,
  X,
  AlertTriangle,
  Loader2,
  Image as ImageIcon,
  ShoppingBag,
  MessageCircle,
  Volume2,
  VolumeX,
  Clock,
  Pin,
  FileText,
  Download,
  Settings,
  ArrowDown,
  Zap,
  ChevronRight,
  MessageSquareText,
  MousePointerClick,
  ThumbsUp,
  Share2,
  Lock,
} from 'lucide-react';
import type {
  AiBrainConfig,
  ChatBotConversation,
  ChatBotMessage,
  ChatBotQuickReply,
  ChatBotRetentionConfig,
  ChatMessageButtonItem,
  ChatOfferCardSnapshot,
  Coupon,
  Order,
  Product,
  SavedStaffButtonSet,
  SiteSettings,
  StaffUser,
  WhatsAppMessageRecord,
} from '../../../types';
import {
  blockConversationCustomer,
  blockVisitorIpViaIpTab,
  deleteSingleConversation,
  ensureServerClockCalibrated,
  fetchChatBotConversations,
  fetchSingleChatBotConversation,
  fetchXadikServerOutboxStatus,
  getInboxFreshnessMeta,
  hideCommentApi,
  INBOX_FRESHNESS_UPDATED_EVENT,
  isStaffProductCardChannelSupported,
  linkOrderToCommentApi,
  markConversationRead,
  releaseConversationToBot,
  replayXadikServerOutbox,
  sanitizeChatbotAuthErrorMessage,
  sendCommentPrivateReplyApi,
  sendCommentPublicReplyApi,
  sendStaffButtonsMessage,
  sendStaffHumanReply,
  sendStaffOfferCard,
  sendStaffOrderForm,
  sendStaffProductCards,
  sendStaffTypingSignal,
  syncInboundXadikMerchantEvents,
  takeoverConversation,
  toggleCommentLikeApi,
  triggerXadikServerBackfill,
  unhideCommentApi,
  type XadikServerOutboxStatus,
} from '../../../lib/chatBotApiClient';
import {
  addUnifiedStaffReply,
  cacheInboxSnapshot,
  dedupeConversationMessages,
  filterAndSearchConversations,
  markUnifiedConversationRead,
  markUnifiedStaffDelivered,
  mergeConversationsWithUnified,
  mergeDuplicateCustomerThreads,
  patchUnifiedCommentConversationState,
  pickPreferredStaffName,
  readCachedInboxSnapshot,
  reconcileUnifiedConversationFromServer,
  setUnifiedHumanTakeover,
  subscribeChatBotUnifiedSync,
  toggleUnifiedMessageReaction,
  updateUnifiedStaffMessageDelivery,
} from '../../../lib/chatBotUnifiedSync';
import {
  getInboxFreshnessNotice,
  INBOX_CHECKING_NOTICE_DELAY_MS,
  mergeFreshMessagesNewestWins,
  type InboxFreshnessNotice,
} from '../../../lib/inboxFreshMerge';
import {
  applyPersistentReadState,
  getBestReadMarkerForConv,
  getLatestCustomerMessageInfo,
  subscribeSharedChatReadState,
} from '../../../lib/chatReadState';
import {
  extractSlashQuickReplyQuery,
  filterQuickReplies,
  resolveQuickReplyPlaceholders,
  resolveQuickRepliesWithOneTimeSeed,
  subscribeSharedQuickReplies,
} from '../../../lib/chatQuickReplies';
import { canonicalizeBdPhone } from '../../../utils/phoneUtils';
import {
  formatDhakaTime,
  getCalibratedNowIso,
  getCalibratedNowMs,
  toBanglaDigits,
} from '../../../utils/formatters';
import { isPreviewEnvironment } from '../../../utils/envHelper';
import { getEnvStorageKey } from '../../../lib/appEnv';
import { getEngineMeta, getSourceBotBadgeLabel } from '../../../lib/aiEngineRegistry';
import { IntegrationLogo } from '../integrations/IntegrationLogo';
import { ChatProductCardRow } from '../../chat/ChatProductCardRow';
import { ChatOfferCard } from '../../chat/ChatOfferCard';
import { ChatMessageButtons } from '../../chat/ChatMessageButtons';
import { normalizeMessageOfferCards } from '../../../lib/chatBotOfferCards';
import { buildOrderFormUrl } from '../../../lib/messengerOrderForm';
const StaffProductCardPicker = lazyWithRetry(() =>
  import('./StaffProductCardPicker').then((m) => ({ default: m.StaffProductCardPicker }))
);
const StaffButtonSenderModal = lazyWithRetry(() =>
  import('./StaffButtonSenderModal').then((m) => ({ default: m.StaffButtonSenderModal }))
);
const EmojiPickerPopover = lazyWithRetry(() => import('./EmojiPickerPopover'));
import {
  ComposerReplyStrip,
  MessageStatusRow,
  ReplyQuoteBlock,
  SwipeReplyMessageWrapper,
} from '../../chat/MessageInteractionPrimitives';
import {
  buildMessageQuoteSnapshot,
  mergeMessageReactions,
  normalizeMessageReactions,
  resolveMessageQuote,
  resolveOutgoingMessageStatus,
  toggleMessageReactionList,
} from '../../../lib/chatMessageInteractions';
import type {
  MessageQuoteSnapshot,
  MessageReactionEmoji,
  MessageReactionEntry,
} from '../../../types';
import { CustomerAvatar } from '../../chat/CustomerAvatar';
import { ChannelBadgeIcon } from '../../chat/ChannelBadgeIcon';
import { resolveConversationProfilePicture } from '../../../lib/chatProfilePicture';
import {
  enrichProductCardSnapshots,
  normalizeMessageProductCards,
} from '../../../lib/chatBotProductCards';
import {
  XADIK_SYNC_STATUS_EVENT,
  flushXadikSyncOutbox,
  getXadikSyncStatusSnapshot,
  maxIsoTimestamp,
  persistMaxLastConfirmedAt,
  readPersistedLastConfirmedAt,
  type XadikSyncStatusSnapshot,
} from '../../../lib/xadikSyncOutbox';
import {
  readXadikHandshakeSnapshot,
  resolveXadikDisplayBotName,
} from '../../../lib/aiStatusSnapshot';
import {
  registerStaffDirectoryEntries,
  rememberStaffMessageAuthor,
  resolveAdminInboxAiLabel,
  resolveAdminInboxStaffName,
  type StaffDirectoryEntryLike,
} from '../../../lib/chatBotDisplayLabels';
import {
  CHANNEL_META,
  CHANNEL_ORDER,
  MESSAGE_CHANNEL_ORDER,
  computeChannelCounts,
  getCommentContextLabel,
  resolveConversationChannel,
  resolveCustomerDisplayName,
  type InboxChannelKey,
} from '../../../lib/chatBotChannelHelpers';
import {
  formatAdminTakeoverCountdownLabelBn,
  normalizeAutoHandoverConfig,
  resolveAdminTakeoverCountdown,
  resolveAutoAiHandoverState,
} from '../../../lib/chatAutoHandover';
import {
  getStaffChatSoundEnabled,
  installChatAudioUnlock,
  normalizeSoundDedupeText,
  playMessengerNotificationSound,
  pruneSeenIdSet,
  setStaffChatSoundEnabled,
  subscribeStaffChatSoundPref,
} from '../../../lib/chatNotificationSound';
import {
  getProductsFromDB,
  getStaffChatSoundPrefFromDB,
  saveStaffChatSoundPrefToDB,
} from '../../../lib/firebase';
import {
  groupMessagesIntoConversations,
  markConversationAsRead,
  sendWhatsAppReply,
  subscribeToWhatsAppCustomNames,
  subscribeToWhatsAppMessages,
  subscribeToWhatsAppPinnedChats,
  toggleWhatsAppPinnedChatInDB,
} from '../../../lib/whatsappService';
import {
  resolveWhatsAppConnectionState,
  type WhatsAppConfigStatusPayload,
} from '../../../lib/whatsappAutomationHelpers';
import {
  convertWhatsAppConversationsToUnified,
  mergeWhatsAppIntoUnifiedConversations,
  syncEmptyFilteredSelection,
} from '../../../lib/whatsappInboxBridge';
import {
  triggerDirectMediaDownload,
} from '../WhatsAppMediaViewer';
import {
  ChatPhotoAttachmentGrid,
  ChatVoiceMessagePlayer,
  stopAllChatVoicePlayback,
  type ChatLightboxState,
} from './ChatMediaAttachments';
const ChatPhotoLightboxModal = lazyWithRetry(() => import('./ChatPhotoLightboxModal'));
import {
  resolveMessagePhotos,
  resolveMessageVoice,
  stripMediaPlaceholderText,
} from '../../../lib/chatMediaHelpers';
import { hasPermission } from '../../../lib/permissions';
import {
  UNKNOWN_COMMENT_POST_KEY,
  buildCommentOrderPrefillPayload,
  formatRelativeBanglaTime,
  groupCommentsByPost,
  isCommentConversation,
  resolveCommentPostId,
  type CommentOrderPrefillPayload,
  type CommentSortKey,
  type CommentStatusFilterKey,
} from '../../../lib/commentInboxHelpers';
import { CommentPostView } from './CommentPostView';
import {
  computeExtendedInboxFilterCounts,
  getInboxEmptyStateContent,
  INBOX_FILTER_CHIPS,
  loadPersistedInboxFilterKey,
  loadPersistedInboxSortKey,
  resolveConversationLastActivityAt,
  resolveConversationLastActivityMs,
  savePersistedInboxFilterKey,
  savePersistedInboxSortKey,
  type InboxFilterKey,
  type InboxSortKey,
} from '../../../lib/inboxSortFilterHelpers';
import {
  InboxConversationRow,
  InboxSortControl,
} from './InboxSortAndRowPrimitives';
import {
  computeActiveChannelsMap,
  computeMessageTimeGroups,
  resolveCustomerPresence,
} from '../../../lib/inboxPresenceAndTime';
import {
  getLivePollDelayMs,
  mergeThreadMessagesLive,
  resolveInboxLiveIndicator,
  shouldAutoLoadOlderOnScroll,
} from '../../../lib/inboxLiveSyncHelpers';
import {
  getNextTypingExpiryDelayMs,
  isTypingSignalActive,
  resolveThreadHeaderPresenceText,
} from '../../../lib/chatTypingAndPresence';
import {
  loadSavedStaffButtonSets,
  persistSavedStaffButtonSetsLocally,
} from '../../../lib/chatButtonSets';

interface ChatBotConversationsPanelProps {
  brains: AiBrainConfig[];
  activeBrain?: AiBrainConfig | null;
  retention: ChatBotRetentionConfig;
  siteSettings?: SiteSettings;
  products?: Product[];
  coupons?: Coupon[];
  orders?: Order[];
  quickReplies?: ChatBotQuickReply[];
  onOpenQuickReplySettings?: () => void;
  onOpenBotManagement?: () => void;
  unansweredTruthCount?: number | null;
  fullHeightMode?: boolean;
  initialChannel?: string | null;
  initialOpenConversationId?: string | null;
  currentStaffName?: string;
  currentStaffId?: string;
  currentStaffEmail?: string;
  currentStaff?: StaffDirectoryEntryLike | null;
  currentRole?: string;
  staffList?: StaffUser[];
  onRetentionUpdated: (next: ChatBotRetentionConfig) => void;
  onBlockIp?: (ip: string, reason: string) => Promise<void>;
  onNavigateToCustomers?: () => void;
  onRefreshOverview?: () => Promise<void>;
  onSaveButtonSets?: (nextSets: SavedStaffButtonSet[]) => Promise<boolean> | boolean;
  onViewOrder?: (orderId: string) => void;
  onCreateOrderFromChat?: (
    customer:
      | CommentOrderPrefillPayload
      | {
          name?: string;
          phone?: string;
          conversationId: string;
          source?: 'chat';
        }
  ) => void;
}

function formatShortTime(iso?: string): string {
  if (!iso) return '';
  try {
    return formatDhakaTime(iso);
  } catch {
    return iso;
  }
}

function isSafeHref(url: string): boolean {
  if (url.startsWith('/')) return true;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function renderRichMessageText(text: string): React.ReactNode {
  if (!text) return null;
  const parts = text.split(/(https?:\/\/[^\s)]+|\/product\/[^\s)]+|\*\*[^*]+\*\*)/g);
  return parts.map((part, idx) => {
    if (!part) return null;
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-slate-900 dark:text-white">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if ((part.startsWith('http://') || part.startsWith('https://') || part.startsWith('/product/')) && isSafeHref(part)) {
      return (
        <a
          key={idx}
          href={part}
          target="_blank"
          rel="noopener noreferrer"
          className="text-[#B23A55] hover:underline font-medium break-all"
        >
          {part}
        </a>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

function resolveValidChannelKey(raw?: string | null): InboxChannelKey {
  const clean = String(raw || '').trim().toLowerCase() as InboxChannelKey;
  return CHANNEL_ORDER.includes(clean) ? clean : 'all';
}

const CommentPostThumbnail: React.FC<{
  url?: string;
  title: string;
  authorName?: string;
  isUnknownPost?: boolean;
}> = ({ url, title, authorName, isUnknownPost }) => {
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    setFailed(false);
    setLoaded(false);
  }, [url]);
  if (url && !failed) {
    return (
      <div className="relative w-12 h-12 sm:w-14 sm:h-14 rounded-xl overflow-hidden border border-[#E5EAF1] dark:border-slate-700 shrink-0 bg-[#F1F5F9] dark:bg-slate-800">
        {!loaded && (
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-slate-200/70 dark:bg-slate-700/60 animate-pulse"
          />
        )}
        <img
          src={url}
          alt={title}
          loading="lazy"
          referrerPolicy="no-referrer"
          onLoad={() => setLoaded(true)}
          onError={() => setFailed(true)}
          className={`w-full h-full object-cover transition-opacity duration-300 ${
            loaded ? 'opacity-100' : 'opacity-0'
          }`}
        />
      </div>
    );
  }
  const monogram = (String(authorName || title || 'পো').trim()[0] || 'পো').toUpperCase();
  return (
    <div
      aria-hidden="true"
      className={`w-12 h-12 sm:w-14 sm:h-14 rounded-xl border flex items-center justify-center shrink-0 select-none ${
        isUnknownPost
          ? 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400'
          : 'bg-amber-50 dark:bg-amber-950/45 border-amber-200/80 dark:border-amber-800/60 text-amber-800 dark:text-amber-300'
      }`}
    >
      {isUnknownPost ? (
        <MessageSquareText className="w-5 h-5" strokeWidth={1.7} />
      ) : (
        <span className="text-[17px] font-bold leading-none">{monogram}</span>
      )}
    </div>
  );
};

interface InboxThreadHandlerBannerProps {
  conv: ChatBotConversation;
  autoHandoverConfig: ReturnType<typeof normalizeAutoHandoverConfig>;
  aiGloballyEnabled: boolean;
  bannerStaffName: string;
  aiBannerLabel: string;
  pendingMode: 'ai' | 'human' | null;
  onReleaseToBot: () => void;
  onTakeOver: () => void;
  onAutoExpire: (conv: ChatBotConversation) => void;
}

const InboxThreadHandlerBanner: React.FC<InboxThreadHandlerBannerProps> = React.memo(
  ({
    conv,
    autoHandoverConfig,
    aiGloballyEnabled,
    bannerStaffName,
    aiBannerLabel,
    pendingMode,
    onReleaseToBot,
    onTakeOver,
    onAutoExpire,
  }) => {
    const [tickNowMs, setTickNowMs] = useState<number>(() => getCalibratedNowMs());
    const expiredSentKeyRef = useRef<string>('');

    useEffect(() => {
      setTickNowMs(getCalibratedNowMs());
    }, [conv.id, conv.humanTakeover, conv.aiResumeAt, conv.lastStaffReplyAt, conv.takenOverAt]);

    const countdownState = useMemo(
      () =>
        resolveAdminTakeoverCountdown(conv, autoHandoverConfig, tickNowMs, {
          aiGloballyEnabled,
        }),
      [conv, autoHandoverConfig, tickNowMs, aiGloballyEnabled]
    );

    useEffect(() => {
      if (!conv.humanTakeover || !countdownState.hasCountdown || countdownState.expired) {
        return;
      }
      const timer = window.setInterval(() => {
        setTickNowMs(getCalibratedNowMs());
      }, 1000);
      return () => window.clearInterval(timer);
    }, [conv.id, conv.humanTakeover, countdownState.hasCountdown, countdownState.expired]);

    useEffect(() => {
      if (!conv.humanTakeover || !countdownState.expired || !countdownState.deadlineMs) return;
      const fireKey = `${conv.id}::${countdownState.deadlineMs}`;
      if (expiredSentKeyRef.current === fireKey) return;
      expiredSentKeyRef.current = fireKey;
      onAutoExpire(conv);
    }, [conv, countdownState.expired, countdownState.deadlineMs, onAutoExpire]);

    const showHumanState = Boolean(conv.humanTakeover) && !countdownState.expired;
    const isSwitchingToAi = pendingMode === 'ai';
    const isSwitchingToHuman = pendingMode === 'human';

    if (showHumanState) {
      const countdownText = countdownState.hasCountdown
        ? formatAdminTakeoverCountdownLabelBn(countdownState.remainingMs)
        : 'নিজে হ্যান্ডেল করছেন';

      return (
        <div className="min-h-[48px] px-3 sm:px-5 pt-2 pb-1 bg-[#F8FAFC] dark:bg-slate-950/60 flex items-center justify-center shrink-0">
          <div
            data-testid="inbox-handler-banner"
            className="w-fit max-w-full min-h-[36px] pl-1.5 pr-1.5 py-1 rounded-full bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border border-slate-200/90 dark:border-slate-700/80 shadow-[0_4px_14px_rgba(15,23,42,0.08)] dark:shadow-[0_4px_14px_rgba(0,0,0,0.34)] flex items-center gap-2 font-['Hind_Siliguri','Plus_Jakarta_Sans',system-ui,sans-serif] transition-all duration-300 motion-reduce:transition-none"
          >
            <span
              role="status"
              aria-live="polite"
              className="inline-flex items-center gap-1.5 min-w-0 pl-0.5"
            >
              <span
                aria-hidden="true"
                className="w-6 h-6 rounded-full bg-teal-50 dark:bg-teal-950/70 border border-teal-200/80 dark:border-teal-700/50 text-[#0F766E] dark:text-teal-300 flex items-center justify-center shrink-0"
              >
                <UserRound className="w-3.5 h-3.5" strokeWidth={2.2} />
              </span>
              <span className="text-[12px] font-semibold text-[#0F172A] dark:text-slate-100 truncate max-w-[110px] sm:max-w-[155px]">
                {bannerStaffName}
              </span>
              <span
                data-testid="inbox-handover-countdown"
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10.5px] font-semibold tabular-nums shrink-0 whitespace-nowrap ${
                  countdownState.hasCountdown
                    ? 'bg-[#FFF7ED] dark:bg-orange-950/50 border-[#FED7AA] dark:border-orange-500/30 text-[#C2410C] dark:text-orange-300'
                    : 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-[#475569] dark:text-slate-300'
                }`}
              >
                {countdownState.hasCountdown && <Clock className="w-2.5 h-2.5 shrink-0" />}
                <span>{countdownText}</span>
              </span>
            </span>
            <span aria-hidden="true" className="w-px h-4 bg-slate-200 dark:bg-slate-700 shrink-0" />
            <button
              type="button"
              data-testid="inbox-release-ai-btn"
              disabled={pendingMode !== null}
              onClick={onReleaseToBot}
              className="min-h-[36px] sm:min-h-[30px] px-2.5 sm:px-3 rounded-full bg-[#EA580C] hover:bg-[#DC4A0F] disabled:opacity-70 disabled:cursor-not-allowed text-white text-[11.5px] font-semibold inline-flex items-center gap-1 shadow-[0_2px_6px_rgba(234,88,12,0.22)] transition-all duration-200 motion-reduce:transition-none active:scale-[0.98] cursor-pointer shrink-0 whitespace-nowrap focus:outline-none focus-visible:ring-2 focus-visible:ring-[#EA580C]/50"
            >
              {isSwitchingToAi ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" strokeWidth={2.2} />
                  <span>AI চালু হচ্ছে…</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-3.5 h-3.5 shrink-0" strokeWidth={2.2} />
                  <span>AI চালু করুন</span>
                </>
              )}
            </button>
          </div>
        </div>
      );
    }

    return (
      <div className="min-h-[48px] px-3 sm:px-5 pt-2 pb-1 bg-[#F8FAFC] dark:bg-slate-950/60 flex items-center justify-center shrink-0">
        <div
          data-testid="inbox-handler-banner"
          className="w-fit max-w-full min-h-[36px] pl-1.5 pr-1.5 py-1 rounded-full bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border border-slate-200/90 dark:border-slate-700/80 shadow-[0_4px_14px_rgba(15,23,42,0.08)] dark:shadow-[0_4px_14px_rgba(0,0,0,0.34)] flex items-center gap-2 font-['Hind_Siliguri','Plus_Jakarta_Sans',system-ui,sans-serif] transition-all duration-300 motion-reduce:transition-none"
        >
          <span
            role="status"
            aria-live="polite"
            className="inline-flex items-center gap-1.5 min-w-0 pl-0.5"
          >
            <span
              aria-hidden="true"
              className="relative w-6 h-6 rounded-full bg-[#FFF7ED] dark:bg-orange-950/60 border border-[#FED7AA]/90 dark:border-orange-500/35 text-[#EA580C] dark:text-orange-400 flex items-center justify-center shrink-0"
            >
              <Sparkles className="w-3.5 h-3.5" strokeWidth={2.2} />
              <span className="absolute -bottom-0.5 -right-0.5 flex h-2 w-2">
                <span className="animate-pulse motion-reduce:animate-none absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500 ring-1 ring-white dark:ring-slate-900" />
              </span>
            </span>
            <span className="text-[12px] font-semibold text-[#0F172A] dark:text-slate-100 whitespace-nowrap shrink-0">
              AI সক্রিয়
            </span>
            {aiBannerLabel && (
              <span className="hidden sm:inline text-[11px] font-medium text-[#64748B] dark:text-slate-400 truncate max-w-[130px]">
                · {aiBannerLabel}
              </span>
            )}
          </span>
          <span aria-hidden="true" className="w-px h-4 bg-slate-200 dark:bg-slate-700 shrink-0" />
          <button
            type="button"
            data-testid="inbox-takeover-btn"
            disabled={pendingMode !== null}
            onClick={onTakeOver}
            className="min-h-[36px] sm:min-h-[30px] px-2.5 sm:px-3 rounded-full bg-[#FFF7ED] dark:bg-orange-950/40 border border-[#FED7AA] dark:border-orange-500/35 text-[#C2410C] dark:text-orange-200 hover:bg-[#EA580C] hover:text-white hover:border-[#EA580C] dark:hover:bg-[#EA580C] dark:hover:text-white disabled:opacity-70 disabled:cursor-not-allowed text-[11.5px] font-semibold inline-flex items-center gap-1 transition-all duration-200 motion-reduce:transition-none active:scale-[0.98] cursor-pointer shrink-0 whitespace-nowrap focus:outline-none focus-visible:ring-2 focus-visible:ring-[#EA580C]/50"
          >
            {isSwitchingToHuman ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" strokeWidth={2.1} />
                <span>নেওয়া হচ্ছে…</span>
              </>
            ) : (
              <>
                <Hand className="w-3.5 h-3.5 shrink-0" strokeWidth={2.1} />
                <span>নিজে হ্যান্ডেল করুন</span>
              </>
            )}
          </button>
        </div>
      </div>
    );
  }
);

InboxThreadHandlerBanner.displayName = 'InboxThreadHandlerBanner';

export const ChatBotConversationsPanel: React.FC<ChatBotConversationsPanelProps> = ({
  brains,
  activeBrain,
  siteSettings,
  products = [],
  coupons = [],
  orders = [],
  quickReplies: propQuickReplies,
  onOpenQuickReplySettings,
  onOpenBotManagement,
  unansweredTruthCount = null,
  fullHeightMode = false,
  initialChannel = null,
  initialOpenConversationId,
  currentStaffName = 'Admin',
  currentStaffId,
  currentStaffEmail,
  currentStaff,
  currentRole,
  staffList = [],
  onBlockIp,
  onRefreshOverview,
  onSaveButtonSets,
  onViewOrder,
  onCreateOrderFromChat,
}) => {
  const resolvedActiveBrain = useMemo(
    () => activeBrain || brains.find((b) => b.isActive) || brains.find((b) => b.isConnected) || brains[0] || null,
    [activeBrain, brains]
  );
  const activeEngineMeta = useMemo(
    () => getEngineMeta(resolvedActiveBrain?.provider || resolvedActiveBrain?.id || 'kenax'),
    [resolvedActiveBrain]
  );
  const initialHydration = useMemo(() => {
    const cached = readCachedInboxSnapshot();
    const merged = mergeConversationsWithUnified(cached.length > 0 ? cached : null, {
      page: 1,
      limit: 200,
      filter: 'all',
      includeTest: isPreviewEnvironment(),
    });
    const map = new Map<string, ChatBotConversation>();
    for (const c of merged.items || []) map.set(c.id, applyPersistentReadState(c));
    return {
      items: Array.from(map.values()),
      map,
      counts: merged.filterCounts || {
        all: 0,
        unread: 0,
        human_needed: 0,
        ai_active: 0,
        human_takeover: 0,
      },
    };
  }, []);

  const [allConvsById, setAllConvsById] = useState<Map<string, ChatBotConversation>>(
    initialHydration.map
  );
  const [waMessages, setWaMessages] = useState<WhatsAppMessageRecord[]>([]);
  const [waConfigStatus, setWaConfigStatus] = useState<WhatsAppConfigStatusPayload | undefined>(undefined);
  const [waPinnedPhones, setWaPinnedPhones] = useState<string[]>([]);
  const [waCustomNames, setWaCustomNames] = useState<Record<string, string>>({});
  const waOverridesStorageKey = useMemo(
    () => getEnvStorageKey('kenax_wa_thread_overrides'),
    []
  );
  const [waThreadOverrides, setWaThreadOverrides] = useState<
    Record<string, Partial<ChatBotConversation>>
  >(() => {
    if (typeof window === 'undefined') return {};
    try {
      const raw = window.localStorage.getItem(getEnvStorageKey('kenax_wa_thread_overrides'));
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') return parsed;
      }
    } catch {}
    return {};
  });
  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(waOverridesStorageKey, JSON.stringify(waThreadOverrides));
    } catch {}
  }, [waThreadOverrides, waOverridesStorageKey]);

  const [loading, setLoading] = useState(initialHydration.items.length === 0);
  const [syncBusy, setSyncBusy] = useState(false);
  const [syncProgress, setSyncProgress] = useState<{
    synced: number;
    remaining: number;
    round: number;
  } | null>(null);
  const [syncErrorOverride, setSyncErrorOverride] = useState<string | null>(null);
  const inboxPrefScope = currentStaffId || currentStaffEmail || currentStaffName || 'default';
  const [search, setSearch] = useState('');
  const deferredSearch = useDeferredValue(search);
  const [visibleThreadCount, setVisibleThreadCount] = useState(60);
  const [activeFilter, setActiveFilter] = useState<InboxFilterKey>(() =>
    loadPersistedInboxFilterKey(inboxPrefScope)
  );
  const [activeSort, setActiveSort] = useState<InboxSortKey>(() =>
    loadPersistedInboxSortKey(inboxPrefScope)
  );
  const [activeChannel, setActiveChannel] = useState<InboxChannelKey>(() =>
    resolveValidChannelKey(initialChannel)
  );
  const [activeConvId, setActiveConvId] = useState<string | null>(
    initialOpenConversationId || null
  );
  const [mobileShowThread, setMobileShowThread] = useState<boolean>(
    Boolean(initialOpenConversationId)
  );
  const [recentlyUpdatedIds, setRecentlyUpdatedIds] = useState<Set<string>>(() => new Set());
  const prevConvActivityRef = useRef<Map<string, number>>(new Map());
  const didPrimeActivityRef = useRef<boolean>(false);

  const handleSelectSort = useCallback(
    (nextSort: InboxSortKey) => {
      setActiveSort(nextSort);
      savePersistedInboxSortKey(nextSort, inboxPrefScope);
    },
    [inboxPrefScope]
  );

  const handleSelectFilter = useCallback(
    (nextFilter: InboxFilterKey) => {
      setActiveFilter(nextFilter);
      savePersistedInboxFilterKey(nextFilter, inboxPrefScope);
    },
    [inboxPrefScope]
  );

  const handleResetInboxFilters = useCallback(() => {
    setActiveFilter('all');
    savePersistedInboxFilterKey('all', inboxPrefScope);
    setActiveChannel('all');
    setSearch('');
  }, [inboxPrefScope]);
  useEffect(() => {
    setVisibleThreadCount(60);
  }, [activeConvId]);
  const isXadikActiveEngine = activeEngineMeta.key === 'xadik_ai';
  const [xadikSnap, setXadikSnap] = useState(() => readXadikHandshakeSnapshot());
  const [serverOutbox, setServerOutbox] = useState<XadikServerOutboxStatus | null>(null);
  const [syncStatus, setSyncStatus] = useState<XadikSyncStatusSnapshot>(() =>
    getXadikSyncStatusSnapshot(readXadikHandshakeSnapshot()?.widgetId || 'default')
  );

  useEffect(() => {
    if (initialChannel) {
      setActiveChannel(resolveValidChannelKey(initialChannel));
    }
  }, [initialChannel]);

  const [readMarkerTick, setReadMarkerTick] = useState(0);
  useEffect(() => {
    return subscribeSharedChatReadState(() => {
      setReadMarkerTick((t) => t + 1);
    });
  }, []);

  const waConvsRaw = useMemo(
    () => groupMessagesIntoConversations(waMessages, waCustomNames, waPinnedPhones),
    [waMessages, waCustomNames, waPinnedPhones]
  );

  const waConnectionState = useMemo(
    () => resolveWhatsAppConnectionState(waConfigStatus),
    [waConfigStatus]
  );

  const allConversations = useMemo(() => {
    const merged = mergeWhatsAppIntoUnifiedConversations(
      Array.from(allConvsById.values()),
      waConvsRaw,
      staffList
    );
    return merged.map((c) => {
      const ov = waThreadOverrides[c.id];
      const combined = ov ? { ...c, ...ov } : c;
      return applyPersistentReadState(combined);
    });
  }, [allConvsById, waConvsRaw, staffList, waThreadOverrides, readMarkerTick]);

  const [presenceTick, setPresenceTick] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => setPresenceTick((t) => t + 1), 60_000);
    return () => window.clearInterval(id);
  }, []);

  const [typingTick, setTypingTick] = useState(0);
  useEffect(() => {
    const delayMs = getNextTypingExpiryDelayMs(allConversations, Date.now());
    if (delayMs === null) return;
    const id = window.setTimeout(() => setTypingTick((t) => t + 1), delayMs);
    return () => window.clearTimeout(id);
  }, [allConversations, typingTick]);

  const typingNowMs = Date.now();
  const presenceNowMs = Date.now();

  const channelCounts = useMemo(
    () => computeChannelCounts(allConversations),
    [allConversations]
  );
  const activeChannelCounts = useMemo(
    () => computeActiveChannelsMap(allConversations),
    [allConversations, presenceTick]
  );
  // Prompt 133: Keep existing channel icon row style and place কমেন্ট icon at the end of the same row
  const visibleChannelKeys = useMemo(
    () => [...MESSAGE_CHANNEL_ORDER, 'comments' as const],
    []
  );
  const isCommentsView = activeChannel === 'comments';
  // Prompt 108/111/112: All tab strictly excludes Facebook comments
  const channelFilteredConversations = useMemo(
    () =>
      activeChannel === 'all'
        ? allConversations.filter((c) => !isCommentConversation(c))
        : allConversations.filter((c) => resolveConversationChannel(c) === activeChannel),
    [allConversations, activeChannel]
  );
  const filterCounts = useMemo(
    () => computeExtendedInboxFilterCounts(channelFilteredConversations),
    [channelFilteredConversations]
  );
  const items = useMemo(
    () =>
      isCommentsView
        ? []
        : filterAndSearchConversations(allConversations, {
            channel: activeChannel,
            filter: activeFilter,
            sort: activeSort,
            search: deferredSearch,
          }),
    [allConversations, activeChannel, activeFilter, activeSort, deferredSearch, isCommentsView]
  );

  useEffect(() => {
    const prevMap = prevConvActivityRef.current;
    const nextMap = new Map<string, number>();
    const newlyBumped: string[] = [];
    for (const c of allConversations) {
      if (isCommentConversation(c)) continue;
      const actMs = resolveConversationLastActivityMs(c);
      nextMap.set(c.id, actMs);
      if (didPrimeActivityRef.current && actMs > 0) {
        const oldMs = prevMap.get(c.id) || 0;
        if (actMs > oldMs) {
          newlyBumped.push(c.id);
        }
      }
    }
    prevConvActivityRef.current = nextMap;
    didPrimeActivityRef.current = true;
    if (newlyBumped.length === 0) return;

    setRecentlyUpdatedIds((prev) => {
      const next = new Set(prev);
      for (const id of newlyBumped) next.add(id);
      return next;
    });
    const timer = window.setTimeout(() => {
      setRecentlyUpdatedIds((prev) => {
        const next = new Set(prev);
        for (const id of newlyBumped) next.delete(id);
        return next;
      });
    }, 1800);
    return () => window.clearTimeout(timer);
  }, [allConversations]);

  // Prompt 112: Independent post-first comment workspace state (preserved when switching channels)
  const [selectedCommentPostKey, setSelectedCommentPostKey] = useState<string | null>(null);
  const [commentStatusFilter, setCommentStatusFilter] = useState<CommentStatusFilterKey>('all');
  const [commentSortKey, setCommentSortKey] = useState<CommentSortKey>('newest');
  const [commentPostSearch, setCommentPostSearch] = useState('');
  const [mobileShowCommentPost, setMobileShowCommentPost] = useState(false);
  const [highlightCommentId, setHighlightCommentId] = useState<string | null>(null);
  const [creatingCommentOrderId, setCreatingCommentOrderId] = useState<string | null>(null);

  const allCommentConversations = useMemo(
    () => allConversations.filter((c) => isCommentConversation(c)),
    [allConversations]
  );

  const commentPostGroupsAll = useMemo(
    () => groupCommentsByPost(allCommentConversations),
    [allCommentConversations]
  );

  const filteredCommentPostGroups = useMemo(() => {
    const q = deferredSearch.normalize('NFC').trim().toLowerCase();
    if (!q) return commentPostGroupsAll;
    return commentPostGroupsAll.filter((group) => {
      const hay = [
        group.postTitle,
        group.postAuthorName,
        ...group.comments.flatMap((c) => [
          resolveCustomerDisplayName(c),
          c.customerName,
          c.keywordMatched,
          c.linkedOrderNumber,
          ...(c.messages || []).map((m) => m?.text || ''),
        ]),
      ]
        .filter(Boolean)
        .join(' ')
        .normalize('NFC')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [commentPostGroupsAll, deferredSearch]);

  const selectedPostGroup = useMemo(() => {
    if (!selectedCommentPostKey) return null;
    if (
      deferredSearch.trim() &&
      !filteredCommentPostGroups.some((g) => g.groupKey === selectedCommentPostKey)
    ) {
      return null;
    }
    return commentPostGroupsAll.find((g) => g.groupKey === selectedCommentPostKey) || null;
  }, [commentPostGroupsAll, filteredCommentPostGroups, selectedCommentPostKey, deferredSearch]);

  // Auto-select first post on desktop when entering comments view with no active post
  useEffect(() => {
    if (!isCommentsView) return;
    if (typeof window === 'undefined' || window.innerWidth < 1024) return;
    if (filteredCommentPostGroups.length === 0) return;
    const stillExists =
      selectedCommentPostKey &&
      filteredCommentPostGroups.some((g) => g.groupKey === selectedCommentPostKey);
    if (!stillExists) {
      setSelectedCommentPostKey(filteredCommentPostGroups[0].groupKey);
    }
  }, [isCommentsView, filteredCommentPostGroups, selectedCommentPostKey]);

  const handleSelectChannel = useCallback((nextChannel: InboxChannelKey) => {
    setActiveChannel(nextChannel);
    setShowActionMenu(false);
    setShowEmojiPicker(false);
    // Never mark conversations/comments read on channel switch
    if (nextChannel === 'comments') {
      setMobileShowThread(false);
    } else {
      setMobileShowCommentPost(false);
    }
  }, []);

  const visibleItems = items;

  const canReplyToComments = useMemo(() => {
    const role = (currentRole || 'admin') as any;
    const staffPerms = (currentStaff as StaffUser | null | undefined)?.permissions;
    if (role === 'super_admin' || role === 'admin') return true;
    if (!currentRole && !staffPerms) return true;
    return (
      hasPermission(role, staffPerms, 'chatbot.ai') ||
      hasPermission(role, staffPerms, 'chatbot.rules') ||
      hasPermission(role, staffPerms, 'whatsapp.reply')
    );
  }, [currentRole, currentStaff]);

  useEffect(() => {
    if (!initialOpenConversationId) return;
    const matched = allConversations.find(
      (c) =>
        c.id === initialOpenConversationId ||
        (c.mergedIds || []).includes(initialOpenConversationId)
    );
    if (matched) {
      if (isCommentConversation(matched)) {
        const postKey = resolveCommentPostId(matched) || UNKNOWN_COMMENT_POST_KEY;
        setActiveChannel('comments');
        setSelectedCommentPostKey(postKey);
        setHighlightCommentId(matched.id);
        setMobileShowCommentPost(true);
        setMobileShowThread(false);
        return;
      }
      if (activeChannel === 'comments') {
        setActiveChannel(resolveConversationChannel(matched));
      }
      setMobileShowCommentPost(false);
      setActiveConvId(matched.id);
      setMobileShowThread(true);
    }
  }, [initialOpenConversationId, allConversations]);

  const xadikDisplayBotName = isXadikActiveEngine
    ? resolveXadikDisplayBotName(
        serverOutbox?.botName || xadikSnap?.botName,
        activeEngineMeta.shortLabel
      )
    : activeEngineMeta.shortLabel;
  const xadikLogoUrl =
    isXadikActiveEngine && xadikSnap?.botLogoUrl && /^https:\/\//i.test(xadikSnap.botLogoUrl)
      ? xadikSnap.botLogoUrl
      : '';

  const [staffReplyText, setStaffReplyText] = useState('');
  const draftsByConvIdRef = useRef<Record<string, string>>({});
  const prevActiveConvIdRef = useRef<string | null>(null);
  const [pendingReplyQuote, setPendingReplyQuote] = useState<MessageQuoteSnapshot | null>(null);
  useEffect(() => {
    const prevId = prevActiveConvIdRef.current;
    if (prevId && prevId !== activeConvId) {
      draftsByConvIdRef.current[prevId] = staffReplyText;
      void sendStaffTypingSignal({ conversationId: prevId, isTyping: false, staffName: currentStaffName });
    }
    if (activeConvId && prevId !== activeConvId) {
      setStaffReplyText(draftsByConvIdRef.current[activeConvId] || '');
    }
    prevActiveConvIdRef.current = activeConvId;
    setPendingReplyQuote(null);
    setShowProductPicker(false);
    setShowButtonSenderModal(false);
    setButtonSendError(null);
    setSelectedProductCardIds([]);
    setProductCardSendError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeConvId]);
  const [attachedImage, setAttachedImage] = useState<string | null>(null);
  const [sendingReply, setSendingReply] = useState(false);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [showProductPicker, setShowProductPicker] = useState(false);
  const [showButtonSenderModal, setShowButtonSenderModal] = useState(false);
  const [sendingStaffButtons, setSendingStaffButtons] = useState(false);
  const [buttonSendError, setButtonSendError] = useState<string | null>(null);
  const [localSavedButtonSets, setLocalSavedButtonSets] = useState<SavedStaffButtonSet[]>(() =>
    loadSavedStaffButtonSets(siteSettings)
  );
  useEffect(() => {
    setLocalSavedButtonSets(loadSavedStaffButtonSets(siteSettings));
  }, [siteSettings?.staffSavedButtonSets]);
  const [selectedProductCardIds, setSelectedProductCardIds] = useState<string[]>([]);
  const [sendingProductCards, setSendingProductCards] = useState(false);
  const [productCardSendError, setProductCardSendError] = useState<string | null>(null);
  const [fallbackCatalogProducts, setFallbackCatalogProducts] = useState<Product[]>([]);
  const [loadingFallbackCatalog, setLoadingFallbackCatalog] = useState(false);
  const [fallbackCatalogError, setFallbackCatalogError] = useState<string | null>(null);
  const [showActionMenu, setShowActionMenu] = useState(false);
  const [copiedIp, setCopiedIp] = useState(false);
  const [copiedPhone, setCopiedPhone] = useState(false);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [confirmDeleteConv, setConfirmDeleteConv] = useState<ChatBotConversation | null>(null);
  const [lightboxState, setLightboxState] = useState<ChatLightboxState | null>(null);
  const [showNewMessageJumpBtn, setShowNewMessageJumpBtn] = useState(false);
  const [freshnessNotice, setFreshnessNotice] = useState<InboxFreshnessNotice>({
    show: false,
    tone: 'muted',
    text: '',
  });

  // Quick Replies fallback state if panel is rendered standalone
  const [localQuickReplies, setLocalQuickReplies] = useState<ChatBotQuickReply[]>(
    () => resolveQuickRepliesWithOneTimeSeed(siteSettings).replies
  );
  useEffect(() => {
    if (propQuickReplies) return;
    setLocalQuickReplies(resolveQuickRepliesWithOneTimeSeed(siteSettings).replies);
    return subscribeSharedQuickReplies((next) => setLocalQuickReplies(next));
  }, [propQuickReplies, siteSettings]);
  const effectiveQuickReplies = propQuickReplies ?? localQuickReplies;
  const [slashDismissedValue, setSlashDismissedValue] = useState<string | null>(null);
  const [highlightedQrIdx, setHighlightedQrIdx] = useState<number>(0);

  const staffSoundPrefKey = useMemo(
    () => currentStaffId || currentStaffEmail || currentStaffName || 'default',
    [currentStaffId, currentStaffEmail, currentStaffName]
  );
  const [staffSoundEnabled, setStaffSoundEnabled] = useState<boolean>(() =>
    getStaffChatSoundEnabled(currentStaffId || currentStaffEmail || currentStaffName || 'default')
  );
  const staffSoundEnabledRef = useRef<boolean>(staffSoundEnabled);
  staffSoundEnabledRef.current = staffSoundEnabled;

  const autoHandoverConfig = useMemo(
    () => normalizeAutoHandoverConfig(siteSettings?.aiBotAutoHandover),
    [siteSettings?.aiBotAutoHandover]
  );
  const [retryingMsgIds, setRetryingMsgIds] = useState<Set<string>>(() => new Set());
  const [handlerActionPending, setHandlerActionPending] = useState<{
    convId: string;
    targetMode: 'ai' | 'human';
  } | null>(null);
  const handlerActionInFlightRef = useRef<Set<string>>(new Set());
  const [isInboxListScrolled, setIsInboxListScrolled] = useState(false);
  const [tappedTimeMsgId, setTappedTimeMsgId] = useState<string | null>(null);
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine !== false
  );
  const [isCatchingUp, setIsCatchingUp] = useState<boolean>(false);
  const [consecutiveSyncErrors, setConsecutiveSyncErrors] = useState<number>(0);
  const [lastLiveSyncAtMs, setLastLiveSyncAtMs] = useState<number | null>(null);
  const [liveHasSyncedOnce, setLiveHasSyncedOnce] = useState<boolean>(false);
  const [waListenerLive, setWaListenerLive] = useState<boolean>(false);
  const consecutiveSyncErrorsRef = useRef<number>(0);
  const activeConvMsgCountRef = useRef<number>(0);
  const visibleThreadCountRef = useRef<number>(60);
  const scrollRestoreRef = useRef<{ prevScrollHeight: number; prevScrollTop: number } | null>(null);
  visibleThreadCountRef.current = visibleThreadCount;

  const fileInputRef = useRef<HTMLInputElement>(null);
  const messagesScrollRef = useRef<HTMLDivElement>(null);
  const messagesContentRef = useRef<HTMLDivElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const composerTextareaRef = useRef<HTMLTextAreaElement>(null);
  const slashPickerRef = useRef<HTMLDivElement>(null);
  const isNearBottomRef = useRef<boolean>(true);
  const hasUserScrolledUpRef = useRef<boolean>(false);
  const forceScrollUntilMsRef = useRef<number>(0);
  const prevThreadTrackRef = useRef<{ id: string | null; msgCount: number }>({
    id: null,
    msgCount: 0,
  });
  const lastAutoSeenKeyRef = useRef<string>('');
  const menuRef = useRef<HTMLDivElement>(null);
  const emojiRef = useRef<HTMLDivElement>(null);
  const productPickerRef = useRef<HTMLDivElement>(null);
  const requestSeqRef = useRef(0);
  // v27: a slow load must not be discarded forever just because a newer
  // poll started; apply any result newer than the last APPLIED one.
  const lastAppliedSeqRef = useRef(0);
  const loadInFlightRef = useRef(false);
  const pendingFreshReloadRef = useRef(false);
  const syncInFlightRef = useRef(false);
  const didInitialAutoSelectRef = useRef(false);
  const mountTimeMsRef = useRef<number>(Date.now());
  const hasHydratedServerOnceRef = useRef<boolean>(false);
  const autoReleasingIdsRef = useRef<Set<string>>(new Set());
  const seenCustomerMsgKeysRef = useRef<Set<string>>(
    (() => {
      const seed = new Set<string>();
      for (const c of initialHydration.items) {
        for (const m of c.messages || []) {
          if (m.sender !== 'customer') continue;
          if (m.id) seed.add(`id:${c.id}::${m.id}`);
          const normText = normalizeSoundDedupeText(m.text);
          if (normText) seed.add(`txt:${c.id}::${normText}`);
        }
      }
      return seed;
    })()
  );
  const selectedConvMetaRef = useRef<{ id: string; mergedIds: string[]; phone: string } | null>(
    null
  );

  useEffect(() => {
    installChatAudioUnlock();
  }, []);

  useEffect(() => {
    const entries: StaffDirectoryEntryLike[] = [...(staffList || [])];
    if (currentStaff) entries.unshift(currentStaff);
    else if (currentStaffName) {
      entries.unshift({ id: currentStaffId, email: currentStaffEmail, name: currentStaffName });
    }
    registerStaffDirectoryEntries(entries);
  }, [staffList, currentStaff, currentStaffId, currentStaffEmail, currentStaffName]);

  useEffect(() => {
    const localVal = getStaffChatSoundEnabled(staffSoundPrefKey);
    setStaffSoundEnabled(localVal);
    const unsub = subscribeStaffChatSoundPref(staffSoundPrefKey, setStaffSoundEnabled);
    if (!currentStaffId) return unsub;
    let cancelled = false;
    void getStaffChatSoundPrefFromDB(currentStaffId).then((dbVal) => {
      if (cancelled || dbVal === null) return;
      setStaffSoundEnabled(dbVal);
      setStaffChatSoundEnabled(staffSoundPrefKey, dbVal);
    });
    return () => {
      cancelled = true;
      unsub();
    };
  }, [staffSoundPrefKey, currentStaffId]);

  const handleToggleStaffSound = () => {
    const next = !staffSoundEnabled;
    setStaffSoundEnabled(next);
    setStaffChatSoundEnabled(staffSoundPrefKey, next);
    if (currentStaffId) {
      void saveStaffChatSoundPrefToDB(currentStaffId, next);
    }
    if (next) {
      playMessengerNotificationSound('admin');
    }
  };

  const detectAndNotifyNewCustomerMessages = useCallback(
    (conversations: ChatBotConversation[], allowPlaySound: boolean) => {
      let shouldChime = false;
      const seen = seenCustomerMsgKeysRef.current;
      const recencyCutoffMs = mountTimeMsRef.current - 120_000;

      for (const conv of conversations) {
        for (const msg of conv.messages || []) {
          if (!msg || msg.sender !== 'customer') continue;
          const idKey = msg.id ? `id:${conv.id}::${msg.id}` : '';
          const normTxt = normalizeSoundDedupeText(msg.text);
          const txtKey = normTxt ? `txt:${conv.id}::${normTxt}` : '';

          const alreadySeen =
            (idKey && seen.has(idKey)) || (txtKey && seen.has(txtKey));

          if (idKey) seen.add(idKey);
          if (txtKey) seen.add(txtKey);

          if (!alreadySeen && allowPlaySound) {
            const msgMs = Date.parse(msg.timestamp || conv.updatedAt || '') || Date.now();
            if (msgMs >= recencyCutoffMs) {
              shouldChime = true;
            }
          }
        }
      }
      pruneSeenIdSet(seen, 900);
      if (shouldChime && staffSoundEnabledRef.current) {
        playMessengerNotificationSound('admin');
      }
    },
    []
  );

  const showToast = useCallback((type: 'ok' | 'err', text: string) => {
    setNotice({ type, text });
    const ttl = type === 'err' ? 5500 : 3500;
    window.setTimeout(() => setNotice((curr) => (curr?.text === text ? null : curr)), ttl);
  }, []);

  const loadServerOutbox = useCallback(async () => {
    if (!isXadikActiveEngine) return;
    try {
      const st = await fetchXadikServerOutboxStatus();
      const bestServerConfirmed = maxIsoTimestamp(st?.lastConfirmedAt, st?.lastSyncedAt);
      if (bestServerConfirmed) {
        persistMaxLastConfirmedAt(xadikSnap?.widgetId || 'default', bestServerConfirmed);
      }
      setServerOutbox(st);
    } catch {
      // Keep last known server status snapshot on transient network error
    }
  }, [isXadikActiveEngine, xadikSnap?.widgetId]);

  const loadList = useCallback(async (opts?: { silent?: boolean; forceFresh?: boolean }) => {
    if (opts?.silent && loadInFlightRef.current) return;
    loadInFlightRef.current = true;
    const seq = ++requestSeqRef.current;
    if (!opts?.silent) setLoading(true);
    try {
      // Always fetch the full unfiltered snapshot so filter tab counts never flicker
      const res = await fetchChatBotConversations({
        page: 1,
        limit: 200,
        filter: 'all',
        includeTest: isPreviewEnvironment(),
        forceFresh: opts?.forceFresh,
      });
      setFreshnessNotice(getInboxFreshnessNotice(getInboxFreshnessMeta()));
      if (seq <= lastAppliedSeqRef.current) return;
      lastAppliedSeqRef.current = seq;
      consecutiveSyncErrorsRef.current = 0;
      setConsecutiveSyncErrors(0);
      setIsCatchingUp(false);
      setLiveHasSyncedOnce(true);
      setLastLiveSyncAtMs(Date.now());
      const list = mergeDuplicateCustomerThreads(res.items || []);
      const allowSoundThisPass = hasHydratedServerOnceRef.current;
      hasHydratedServerOnceRef.current = true;
      detectAndNotifyNewCustomerMessages(list, allowSoundThisPass);
      const freshIds = new Set(list.map((c) => c.id));
      setAllConvsById((prev) => {
        const fresh = new Map<string, ChatBotConversation>();
        // Keep previously known conversations absent from the latest window so history is never wiped
        for (const [prevId, prevVal] of prev.entries()) {
          if (!freshIds.has(prevId)) {
            fresh.set(prevId, prevVal);
          }
        }
        for (const c of list) {
          const prevEntry =
            prev.get(c.id) ||
            (c.mergedIds || []).map((id) => prev.get(id)).find(Boolean);
          const mergedMessages = mergeThreadMessagesLive(
            dedupeConversationMessages(
              mergeFreshMessagesNewestWins(
                prevEntry?.messages || [],
                c.messages || [],
                c.id
              ).messages
            ),
            c.messages || []
          );
          const canonicalActivityIso = resolveConversationLastActivityAt({
            ...c,
            messages: mergedMessages,
          });
          const bestUpdatedMs = Math.max(
            Date.parse(prevEntry?.updatedAt || '') || 0,
            Date.parse(c.updatedAt || '') || 0
          );
          const bestUpdatedAt =
            canonicalActivityIso ||
            (bestUpdatedMs > 0 ? new Date(bestUpdatedMs).toISOString() : c.updatedAt);
          const latestStaffMsg = [...mergedMessages]
            .reverse()
            .find((m) => m.sender === 'staff' || m.senderType === 'staff');
          const bestTakenOverBy = pickPreferredStaffName(
            c.takenOverBy,
            prevEntry?.takenOverBy,
            latestStaffMsg?.staffName
          );
          const bestPic = resolveConversationProfilePicture(
            { ...c, messages: mergedMessages },
            prevEntry
          );
          const linkedOrderId = c.linkedOrderId || c.orderId || prevEntry?.linkedOrderId || prevEntry?.orderId;
          const linkedOrderNumber =
            c.linkedOrderNumber || prevEntry?.linkedOrderNumber || (linkedOrderId ? linkedOrderId : undefined);
          fresh.set(
            c.id,
            applyPersistentReadState(
              {
                ...c,
                ...(bestPic ? { profilePictureUrl: bestPic } : {}),
                ...(bestTakenOverBy ? { takenOverBy: bestTakenOverBy } : {}),
                ...(prevEntry?.privateReplySent && !c.privateReplySent
                  ? {
                      privateReplySent: prevEntry.privateReplySent,
                      privateReplySentAt: prevEntry.privateReplySentAt,
                      privateReplyBy: prevEntry.privateReplyBy,
                      privateReplyMessage: prevEntry.privateReplyMessage,
                      privateReplyConversationId: prevEntry.privateReplyConversationId,
                    }
                  : {}),
                ...(c.isHidden === undefined && prevEntry?.isHidden !== undefined
                  ? {
                      isHidden: prevEntry.isHidden,
                      hiddenAt: prevEntry.hiddenAt,
                      hiddenBy: prevEntry.hiddenBy,
                    }
                  : {}),
                ...(c.commentLikedByPage === undefined && prevEntry?.commentLikedByPage !== undefined
                  ? { commentLikedByPage: prevEntry.commentLikedByPage }
                  : {}),
                ...(c.likedByPage === undefined && prevEntry?.likedByPage !== undefined
                  ? { likedByPage: prevEntry.likedByPage }
                  : {}),
                ...(c.pageLiked === undefined && prevEntry?.pageLiked !== undefined
                  ? { pageLiked: prevEntry.pageLiked }
                  : {}),
                ...(c.commentLikeCount === undefined && prevEntry?.commentLikeCount !== undefined
                  ? { commentLikeCount: prevEntry.commentLikeCount }
                  : {}),
                ...(c.commentCreatedAt === undefined && prevEntry?.commentCreatedAt !== undefined
                  ? { commentCreatedAt: prevEntry.commentCreatedAt }
                  : {}),
                ...(c.created_time === undefined && prevEntry?.created_time !== undefined
                  ? { created_time: prevEntry.created_time }
                  : {}),
                ...(c.reactions === undefined && prevEntry?.reactions !== undefined
                  ? { reactions: prevEntry.reactions }
                  : {}),
                ...(c.reactionSummary === undefined && prevEntry?.reactionSummary !== undefined
                  ? { reactionSummary: prevEntry.reactionSummary }
                  : {}),
                ...(c.commentReactions === undefined && prevEntry?.commentReactions !== undefined
                  ? { commentReactions: prevEntry.commentReactions }
                  : {}),
                ...(c.reactionCounts === undefined && prevEntry?.reactionCounts !== undefined
                  ? { reactionCounts: prevEntry.reactionCounts }
                  : {}),
                ...(c.reactors === undefined && prevEntry?.reactors !== undefined
                  ? { reactors: prevEntry.reactors }
                  : {}),
                ...(c.postReactions === undefined && prevEntry?.postReactions !== undefined
                  ? { postReactions: prevEntry.postReactions }
                  : {}),
                ...(c.postId === undefined && prevEntry?.postId !== undefined
                  ? { postId: prevEntry.postId }
                  : {}),
                ...(c.postTitle === undefined && prevEntry?.postTitle !== undefined
                  ? { postTitle: prevEntry.postTitle }
                  : {}),
                ...(c.postMessage === undefined && prevEntry?.postMessage !== undefined
                  ? { postMessage: prevEntry.postMessage }
                  : {}),
                ...(c.postImageUrl === undefined && prevEntry?.postImageUrl !== undefined
                  ? { postImageUrl: prevEntry.postImageUrl }
                  : {}),
                ...(c.postUrl === undefined && prevEntry?.postUrl !== undefined
                  ? { postUrl: prevEntry.postUrl }
                  : {}),
                ...(c.postLikeCount === undefined && prevEntry?.postLikeCount !== undefined
                  ? { postLikeCount: prevEntry.postLikeCount }
                  : {}),
                ...(c.postCommentCount === undefined && prevEntry?.postCommentCount !== undefined
                  ? { postCommentCount: prevEntry.postCommentCount }
                  : {}),
                ...(c.postShareCount === undefined && prevEntry?.postShareCount !== undefined
                  ? { postShareCount: prevEntry.postShareCount }
                  : {}),
                ...(c.replyStatus === undefined && prevEntry?.replyStatus !== undefined
                  ? { replyStatus: prevEntry.replyStatus }
                  : {}),
                ...(c.postAuthorName === undefined && prevEntry?.postAuthorName !== undefined
                  ? { postAuthorName: prevEntry.postAuthorName }
                  : {}),
                ...(c.pageName === undefined && prevEntry?.pageName !== undefined
                  ? { pageName: prevEntry.pageName }
                  : {}),
                ...(linkedOrderId ? { linkedOrderId, orderId: linkedOrderId } : {}),
                ...(linkedOrderNumber ? { linkedOrderNumber } : {}),
                ...(prevEntry?.orderLinkFailed && !c.linkedOrderId
                  ? {
                      orderLinkFailed: prevEntry.orderLinkFailed,
                      orderLinkError: prevEntry.orderLinkError,
                    }
                  : {}),
                updatedAt: bestUpdatedAt,
                messages: mergedMessages,
              },
              prevEntry
            )
          );
        }
        return fresh;
      });
      setActiveConvId((prev) => {
        if (initialOpenConversationId && freshIds.has(initialOpenConversationId)) {
          didInitialAutoSelectRef.current = true;
          const targetOpen = list.find((c) => c.id === initialOpenConversationId);
          if (targetOpen && isCommentConversation(targetOpen)) {
            const postKey = resolveCommentPostId(targetOpen) || UNKNOWN_COMMENT_POST_KEY;
            setActiveChannel('comments');
            setSelectedCommentPostKey(postKey);
            setHighlightCommentId(targetOpen.id);
            setMobileShowCommentPost(true);
            return prev;
          }
          return initialOpenConversationId;
        }
        // Keep the user's currently selected thread locked even when IDs merge or polls fire
        if (prev && freshIds.has(prev)) return prev;
        if (prev) {
          const targetPhone = selectedConvMetaRef.current?.phone || '';
          const targetMerged = new Set<string>([
            prev,
            ...(selectedConvMetaRef.current?.mergedIds || []),
          ]);
          for (const c of list) {
            if (c.mergedIds?.some((id) => targetMerged.has(id))) {
              selectedConvMetaRef.current = {
                id: c.id,
                mergedIds: Array.from(new Set([c.id, ...(c.mergedIds || [])])),
                phone: canonicalizeBdPhone(c.customerPhone) || targetPhone,
              };
              return c.id;
            }
          }
          if (targetPhone) {
            for (const c of list) {
              if (isCommentConversation(c)) continue;
              const cPhone = canonicalizeBdPhone(c.customerPhone);
              if (cPhone && cPhone === targetPhone) {
                selectedConvMetaRef.current = {
                  id: c.id,
                  mergedIds: Array.from(new Set([c.id, ...(c.mergedIds || [])])),
                  phone: cPhone,
                };
                return c.id;
              }
            }
          }
          return prev;
        }
        if (
          activeChannel !== 'comments' &&
          !didInitialAutoSelectRef.current &&
          typeof window !== 'undefined' &&
          window.innerWidth >= 1024 &&
          list.length > 0
        ) {
          const first = list.find((c) =>
            activeChannel === 'all'
              ? !isCommentConversation(c)
              : resolveConversationChannel(c) === activeChannel
          );
          if (first) {
            didInitialAutoSelectRef.current = true;
            selectedConvMetaRef.current = {
              id: first.id,
              mergedIds: Array.from(new Set([first.id, ...(first.mergedIds || [])])),
              phone: canonicalizeBdPhone(first.customerPhone) || '',
            };
            return first.id;
          }
        }
        return null;
      });
    } catch {
      // Hold last valid snapshot on transient fetch errors to avoid count flicker
      consecutiveSyncErrorsRef.current = Math.min(consecutiveSyncErrorsRef.current + 1, 10);
      setConsecutiveSyncErrors(consecutiveSyncErrorsRef.current);
      setIsCatchingUp(false);
      setFreshnessNotice(getInboxFreshnessNotice(getInboxFreshnessMeta()));
    } finally {
      loadInFlightRef.current = false;
      if (seq >= lastAppliedSeqRef.current && !opts?.silent) {
        setLoading(false);
      }
      if (pendingFreshReloadRef.current) {
        pendingFreshReloadRef.current = false;
        window.setTimeout(() => {
          void loadList({ silent: true });
        }, 0);
      }
    }
  }, [initialOpenConversationId, activeChannel]);

  useEffect(() => {
    void ensureServerClockCalibrated();
    void loadList();
  }, [loadList]);

  const hasWaHydratedOnceRef = useRef<boolean>(false);
  useEffect(() => {
    const unsubMsgs = subscribeToWhatsAppMessages((msgs, _webhooks, cfg) => {
      setWaMessages(msgs || []);
      if (cfg) setWaConfigStatus(cfg);
      const waRaw = groupMessagesIntoConversations(msgs || [], {}, []);
      const waUnified = convertWhatsAppConversationsToUnified(waRaw, staffList);
      const allowSound = hasWaHydratedOnceRef.current;
      hasWaHydratedOnceRef.current = true;
      setWaListenerLive(true);
      setLastLiveSyncAtMs(Date.now());
      detectAndNotifyNewCustomerMessages(waUnified, allowSound);
    });
    const unsubPin = subscribeToWhatsAppPinnedChats((pinned) => {
      setWaPinnedPhones(pinned || []);
    });
    const unsubNames = subscribeToWhatsAppCustomNames((names) => {
      setWaCustomNames(names || {});
    });
    return () => {
      unsubMsgs();
      unsubPin();
      unsubNames();
    };
  }, [detectAndNotifyNewCustomerMessages, staffList]);

  const effectiveXadikWidgetId =
    serverOutbox?.widgetId || xadikSnap?.widgetId || '';

  useEffect(() => {
    const snap = readXadikHandshakeSnapshot();
    const resolvedWidgetId = effectiveXadikWidgetId || snap?.widgetId || '';
    if (!isXadikActiveEngine && !resolvedWidgetId) return;
    setXadikSnap(snap);
    if (isXadikActiveEngine) void loadServerOutbox();
    let cancelled = false;
    const pullInboundMerchantEvents = async (alsoRefreshList = false) => {
      if (cancelled || (typeof document !== 'undefined' && document.visibilityState === 'hidden')) return;
      try {
        const res = await syncInboundXadikMerchantEvents({
          widgetId: resolvedWidgetId || undefined,
          storeKey: resolvedWidgetId || undefined,
          propagateStateToWorker: true,
        });
        if (!cancelled && (res.appliedCount > 0 || alsoRefreshList)) {
          void loadList({ silent: true });
          if (res.appliedCount > 0) void onRefreshOverview?.();
        }
      } catch {}
    };
    void pullInboundMerchantEvents(false);
    const timer = window.setInterval(() => {
      void pullInboundMerchantEvents(true);
    }, 5000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [isXadikActiveEngine, effectiveXadikWidgetId, loadServerOutbox, loadList, onRefreshOverview]);

  useEffect(() => {
    const onUpdated = () => {
      if (loadInFlightRef.current) {
        pendingFreshReloadRef.current = true;
        return;
      }
      // Allow sound immediately on live unified updates even before initial server poll finished
      hasHydratedServerOnceRef.current = true;
      void loadList({ silent: true });
    };
    const onSyncStatus = (ev: Event) => {
      const detail = (ev as CustomEvent<XadikSyncStatusSnapshot>).detail;
      if (detail) setSyncStatus(detail);
      else setSyncStatus(getXadikSyncStatusSnapshot(xadikSnap?.widgetId || 'default'));
    };
    const unsubscribeUnified = subscribeChatBotUnifiedSync(onUpdated);
    window.addEventListener(XADIK_SYNC_STATUS_EVENT, onSyncStatus);
    return () => {
      unsubscribeUnified();
      window.removeEventListener(XADIK_SYNC_STATUS_EVENT, onSyncStatus);
    };
  }, [loadList, xadikSnap?.widgetId]);

  // Honest, self-clearing connection indicator: only show "সংযোগ যাচাই হচ্ছে…" after >=2s in flight
  useEffect(() => {
    let delayTimer: number | null = null;
    const clearDelayTimer = () => {
      if (delayTimer !== null) {
        window.clearTimeout(delayTimer);
        delayTimer = null;
      }
    };
    const syncFreshnessNotice = () => {
      const meta = getInboxFreshnessMeta();
      setFreshnessNotice(getInboxFreshnessNotice(meta));
      clearDelayTimer();
      if (meta.checkInFlight && meta.checkStartedAt && meta.checkStartedAt > 0) {
        const remaining = INBOX_CHECKING_NOTICE_DELAY_MS - (Date.now() - meta.checkStartedAt);
        if (remaining > 0) {
          delayTimer = window.setTimeout(() => {
            setFreshnessNotice(getInboxFreshnessNotice(getInboxFreshnessMeta()));
          }, remaining + 30);
        }
      }
    };
    syncFreshnessNotice();
    window.addEventListener(INBOX_FRESHNESS_UPDATED_EVENT, syncFreshnessNotice);
    return () => {
      clearDelayTimer();
      window.removeEventListener(INBOX_FRESHNESS_UPDATED_EVENT, syncFreshnessNotice);
    };
  }, []);

  // Live realtime conversation list sync (3s healthy cadence, exponential backoff on errors, paused when hidden/offline)
  // + immediate catch-up on reconnect (online) or tab wake (visibilitychange)
  useEffect(() => {
    let disposed = false;
    let pollTimer: number | null = null;

    const clearPollTimer = () => {
      if (pollTimer !== null) {
        window.clearTimeout(pollTimer);
        pollTimer = null;
      }
    };

    const scheduleNext = () => {
      clearPollTimer();
      if (disposed) return;
      const delay = getLivePollDelayMs({
        hidden: typeof document !== 'undefined' && document.visibilityState === 'hidden',
        online: typeof navigator === 'undefined' ? true : navigator.onLine !== false,
        consecutiveErrors: consecutiveSyncErrorsRef.current,
      });
      if (delay === null) return;
      pollTimer = window.setTimeout(async () => {
        if (disposed) return;
        await loadList({ silent: true });
        scheduleNext();
      }, delay);
    };

    const triggerCatchUp = () => {
      if (disposed) return;
      setIsCatchingUp(true);
      void loadList({ silent: true, forceFresh: true }).finally(() => {
        if (!disposed) {
          setIsCatchingUp(false);
          scheduleNext();
        }
      });
    };

    const onOnline = () => {
      setIsOnline(true);
      triggerCatchUp();
    };
    const onOffline = () => {
      setIsOnline(false);
      setIsCatchingUp(false);
      clearPollTimer();
    };
    const onVisibilityChange = () => {
      if (typeof document === 'undefined') return;
      if (document.visibilityState === 'visible') {
        triggerCatchUp();
      } else {
        clearPollTimer();
      }
    };

    scheduleNext();
    if (typeof window !== 'undefined') {
      window.addEventListener('online', onOnline);
      window.addEventListener('offline', onOffline);
    }
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibilityChange);
    }
    return () => {
      disposed = true;
      clearPollTimer();
      if (typeof window !== 'undefined') {
        window.removeEventListener('online', onOnline);
        window.removeEventListener('offline', onOffline);
      }
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibilityChange);
      }
    };
  }, [loadList]);

  // Live open-thread sync for Messenger / website / comment threads (WhatsApp already streams via Firestore onSnapshot)
  useEffect(() => {
    const threadId = activeConvId;
    if (!threadId || threadId.startsWith('wa-') || threadId.startsWith('sf-conv-')) return;
    let disposed = false;
    let timer: number | null = null;
    let inFlight = false;

    const clearTimer = () => {
      if (timer !== null) {
        window.clearTimeout(timer);
        timer = null;
      }
    };

    const syncOpenThread = async () => {
      if (disposed || inFlight) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      inFlight = true;
      try {
        const res = await fetchSingleChatBotConversation(threadId);
        if (disposed) return;
        const freshConv = res?.conversation;
        if (!freshConv || !freshConv.id) return;
        detectAndNotifyNewCustomerMessages([freshConv], hasHydratedServerOnceRef.current);
        setAllConvsById((prev) => {
          const prevEntry = prev.get(freshConv.id) || prev.get(threadId);
          const mergedMessages = mergeThreadMessagesLive(
            prevEntry?.messages || [],
            freshConv.messages || []
          );
          const canonicalActivityIso = resolveConversationLastActivityAt({
            ...freshConv,
            messages: mergedMessages,
          });
          const next = new Map(prev);
          next.set(
            freshConv.id,
            applyPersistentReadState(
              {
                ...(prevEntry || {}),
                ...freshConv,
                updatedAt: canonicalActivityIso || freshConv.updatedAt || prevEntry?.updatedAt,
                messages: mergedMessages,
              } as ChatBotConversation,
              prevEntry
            )
          );
          return next;
        });
        consecutiveSyncErrorsRef.current = 0;
        setConsecutiveSyncErrors(0);
        setLiveHasSyncedOnce(true);
        setLastLiveSyncAtMs(Date.now());
      } catch {
        // Keep last valid thread snapshot; main list loop tracks error backoff
      } finally {
        inFlight = false;
      }
    };

    const scheduleNext = () => {
      clearTimer();
      if (disposed) return;
      const delay = getLivePollDelayMs({
        hidden: typeof document !== 'undefined' && document.visibilityState === 'hidden',
        online: typeof navigator === 'undefined' ? true : navigator.onLine !== false,
        consecutiveErrors: consecutiveSyncErrorsRef.current,
      });
      if (delay === null) return;
      timer = window.setTimeout(async () => {
        await syncOpenThread();
        scheduleNext();
      }, delay);
    };

    const onWake = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        clearTimer();
        return;
      }
      void syncOpenThread().finally(scheduleNext);
    };

    scheduleNext();
    if (typeof window !== 'undefined') window.addEventListener('online', onWake);
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onWake);
    return () => {
      disposed = true;
      clearTimer();
      if (typeof window !== 'undefined') window.removeEventListener('online', onWake);
      if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onWake);
    };
  }, [activeConvId, detectAndNotifyNewCustomerMessages]);

  const liveIndicator = useMemo(
    () =>
      resolveInboxLiveIndicator({
        isOnline,
        hasSyncedOnce: liveHasSyncedOnce,
        isCatchingUp,
        consecutiveErrors: consecutiveSyncErrors,
        lastSyncedAtMs: lastLiveSyncAtMs,
        waListenerLive,
      }),
    [isOnline, liveHasSyncedOnce, isCatchingUp, consecutiveSyncErrors, lastLiveSyncAtMs, waListenerLive]
  );

  // Persist newest merged inbox state after hydration so stale cache never shadows fresh merges
  useEffect(() => {
    if (!hasHydratedServerOnceRef.current || allConversations.length === 0) return;
    cacheInboxSnapshot(allConversations);
  }, [allConversations]);

  const aiGloballyEnabled =
    siteSettings?.aiBotEnabled !== false && !activeEngineMeta.isOff;

  const handleBannerAutoExpire = useCallback(
    (conv: ChatBotConversation) => {
      if (!aiGloballyEnabled || !conv.humanTakeover || conv.customerBlocked || conv.isBlockedIp) {
        return;
      }
      if (autoReleasingIdsRef.current.has(conv.id) || conv.id.startsWith('wa-')) return;
      autoReleasingIdsRef.current.add(conv.id);
      const customerLabel = resolveCustomerDisplayName(conv);
      void releaseConversationToBot(conv.id, conv.mergedIds)
        .then((serverUpdated) => {
          setAllConvsById((prev) => {
            const next = new Map(prev);
            const cur = prev.get(conv.id) || conv;
            next.set(conv.id, {
              ...cur,
              ...(serverUpdated || {}),
              humanTakeover: false,
              humanRequested: false,
              aiEnabled: true,
              takenOverBy: undefined,
              takenOverAt: undefined,
              aiResumeAt: null,
              lastStaffReplyAt: null,
            });
            return next;
          });
          showToast('ok', `অটো AI হ্যান্ডওভার: ${customerLabel} চ্যাটে AI পুনরায় চালু হয়েছে`);
          void loadList({ silent: true });
        })
        .catch(() => {
          // Leave backend truth untouched; countdown banner already handles visual timeout cleanly
        })
        .finally(() => {
          window.setTimeout(() => {
            autoReleasingIdsRef.current.delete(conv.id);
          }, 8000);
        });
    },
    [aiGloballyEnabled, loadList, showToast]
  );

  // Lightweight 15s background sweep for expired human takeovers (isolated from per-second ticker)
  useEffect(() => {
    if (!aiGloballyEnabled) return;
    const sweepExpiredTakeovers = () => {
      const nowMs = getCalibratedNowMs();
      for (const conv of allConversations) {
        if (!conv.humanTakeover || conv.customerBlocked || conv.isBlockedIp) continue;
        if (conv.id.startsWith('wa-') || autoReleasingIdsRef.current.has(conv.id)) continue;
        const countdown = resolveAdminTakeoverCountdown(conv, autoHandoverConfig, nowMs, {
          aiGloballyEnabled,
        });
        const fallbackHandover = autoHandoverConfig.enabled
          ? resolveAutoAiHandoverState(conv, autoHandoverConfig, nowMs, { aiGloballyEnabled })
          : null;
        if (countdown.expired || fallbackHandover?.expired) {
          handleBannerAutoExpire(conv);
        }
      }
    };
    const timer = window.setInterval(sweepExpiredTakeovers, 15_000);
    return () => window.clearInterval(timer);
  }, [allConversations, autoHandoverConfig, aiGloballyEnabled, handleBannerAutoExpire]);

  const handleRetryXadikSync = async () => {
    if (syncInFlightRef.current || syncBusy) return;
    syncInFlightRef.current = true;
    setSyncBusy(true);
    // Clear any stale error immediately when starting a fresh attempt
    setSyncErrorOverride('');
    setSyncProgress({ synced: 0, remaining: serverOutbox?.pendingCount || 0, round: 0 });

    const sleep = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));
    const withTimeout = <T,>(promise: Promise<T>, ms: number, label: string): Promise<T> =>
      new Promise<T>((resolve, reject) => {
        const timer = window.setTimeout(() => reject(new Error(label)), ms);
        promise.then(
          (v) => {
            window.clearTimeout(timer);
            resolve(v);
          },
          (e) => {
            window.clearTimeout(timer);
            reject(e);
          }
        );
      });

    try {
      const snap = readXadikHandshakeSnapshot();
      setXadikSnap(snap);
      const widgetId = snap?.widgetId || 'default';
      const ctx = {
        activeProvider: 'xadik_ai',
        xadikConfirmed: Boolean(snap?.xadikConfirmed || serverOutbox?.xadikConnected),
        widgetId,
      };

      let totalServerSynced = 0;
      let latestOutbox: XadikServerOutboxStatus | null = null;
      let latestServerErr = '';
      let disconnected = false;
      let sawHardStop = false;

      // Step 1: Queue missing historical threads/memory once (bounded)
      try {
        const serverBf = await withTimeout(triggerXadikServerBackfill(), 12_000, 'সিঙ্ক সময় শেষ (12s)');
        latestOutbox = serverBf;
        setServerOutbox(serverBf);
        const bfSynced = Number(serverBf.succeeded ?? serverBf.synced ?? 0);
        totalServerSynced += bfSynced;
        setSyncProgress({
          synced: totalServerSynced,
          remaining: Number(serverBf.pendingCount || 0),
          round: 1,
        });
        if (serverBf.remoteStatus === 'disconnected') {
          disconnected = true;
        } else if (bfSynced > 0 && Number(serverBf.pendingCount || 0) === 0) {
          latestServerErr = '';
        } else {
          const bfErr = String(serverBf.lastFailure || serverBf.lastError || '').trim();
          const bfLow = bfErr.toLowerCase();
          if (bfLow.includes('not found') || bfLow.includes('404') || bfLow.includes('not_json')) {
            latestServerErr = bfErr;
            sawHardStop = true;
          }
        }
      } catch (err: any) {
        const msg = String(err?.message || 'সার্ভার ব্যাকফিল অনুরোধ ব্যর্থ হয়েছে');
        latestServerErr = msg;
        if (/failed to fetch|network/i.test(msg)) {
          // Still attempt a replay pass below in case backfill alone hit subrequest limits
          latestServerErr = msg;
        }
      }

      // Step 2: Sequentially drain server outbox until pending === 0 or no progress (zero parallel calls)
      if (!disconnected && !sawHardStop) {
        const MAX_ROUNDS = 12;
        for (let round = 1; round <= MAX_ROUNDS; round++) {
          const prevPending = Number(latestOutbox?.pendingCount ?? serverOutbox?.pendingCount ?? 0);
          if (round > 1 && prevPending <= 0) break;
          if (round > 1) await sleep(650);
          try {
            const rep = await withTimeout(replayXadikServerOutbox(), 15_000, 'রিপ্লে সময় শেষ (15s)');
            const prevOutboxPending = prevPending;
            latestOutbox = rep;
            setServerOutbox(rep);
            const roundSynced = Number(rep.succeeded ?? rep.synced ?? 0);
            const nextPending = Number(rep.pendingCount || 0);
            totalServerSynced += roundSynced;
            setSyncProgress({
              synced: totalServerSynced,
              remaining: nextPending,
              round: round + 1,
            });
            if (rep.remoteStatus === 'disconnected') {
              disconnected = true;
              break;
            }
            if (roundSynced > 0) {
              // Fresh success clears any stale previous error
              latestServerErr = '';
              setSyncErrorOverride('');
            }
            const repErr = String(rep.lastFailure || rep.lastError || '').trim();
            const repLow = repErr.toLowerCase();
            const madeProgress = roundSynced > 0 || (prevOutboxPending > 0 && nextPending < prevOutboxPending);
            if (nextPending === 0) {
              if (Number(rep.failedCount || 0) === 0 || roundSynced > 0) {
                latestServerErr = '';
              }
              break;
            }
            if (repLow.includes('not found') || repLow.includes('404') || repLow.includes('not_json')) {
              latestServerErr = repErr;
              break;
            }
            if (!madeProgress) {
              latestServerErr = repErr || latestServerErr || 'পেন্ডিং ইভেন্টে অগ্রগতি হয়নি';
              break;
            }
          } catch (err: any) {
            latestServerErr = String(err?.message || 'সার্ভার সিঙ্ক পুনরায় চেষ্টা ব্যর্থ হয়েছে');
            break;
          }
        }
      }

      // Step 3: Flush client-side outbox sequentially once (bounded)
      let clientSynced = 0;
      let clientPending = 0;
      let clientFailed = 0;
      let clientErr = '';
      if (!disconnected) {
        try {
          const res = await withTimeout(flushXadikSyncOutbox(ctx, { force: true }), 10_000, 'লোকাল আউটবক্স সময় শেষ');
          setSyncStatus(res.snapshot);
          clientSynced = res.synced;
          clientPending = res.snapshot.pendingCount + res.snapshot.retryingCount;
          clientFailed = res.snapshot.failedCount;
          clientErr = res.snapshot.lastError || '';
        } catch (err: any) {
          clientErr = String(err?.message || '');
        }
      }

      // Step 3b: Also pull inbound merchant/human replies from XADIK storeSyncEvents/{storeKey}/events
      let inboundApplied = 0;
      if (!disconnected) {
        try {
          const resolvedWId = serverOutbox?.widgetId || snap?.widgetId || (widgetId !== 'default' ? widgetId : '');
          const inboundRes = await syncInboundXadikMerchantEvents({
            widgetId: resolvedWId || undefined,
            storeKey: resolvedWId || undefined,
            propagateStateToWorker: true,
          });
          inboundApplied = inboundRes?.appliedCount || 0;
        } catch {}
      }

      const totalConfirmed = totalServerSynced + clientSynced + inboundApplied;
      const remainingPending = Number(latestOutbox?.pendingCount || 0) + clientPending;
      const remainingFailed = Number(latestOutbox?.failedCount || 0) + clientFailed;

      if (disconnected) {
        setSyncErrorOverride('XADIK সংযোগ বিচ্ছিন্ন');
        showToast('err', 'XADIK সংযোগ বিচ্ছিন্ন। আগে ইন্টিগ্রেশন থেকে পুনরায় সংযুক্ত করুন।');
      } else if (remainingPending === 0 && (totalConfirmed > 0 || remainingFailed === 0)) {
        setSyncErrorOverride('');
        const confirmedIso = maxIsoTimestamp(
          latestOutbox?.lastConfirmedAt,
          latestOutbox?.lastSyncedAt,
          getCalibratedNowIso()
        );
        persistMaxLastConfirmedAt(widgetId, confirmedIso);
        setSyncStatus(getXadikSyncStatusSnapshot(widgetId));
        showToast(
          'ok',
          totalConfirmed > 0
            ? `XADIK সিঙ্ক নিশ্চিত হয়েছে (${toBanglaDigits(totalConfirmed)}টি ইভেন্ট)`
            : 'কোনো পেন্ডিং XADIK ইভেন্ট নেই'
        );
      } else if (totalConfirmed > 0 && remainingPending > 0) {
        const msg = latestServerErr || clientErr || '';
        setSyncErrorOverride(msg || null);
        const confirmedIso = maxIsoTimestamp(
          latestOutbox?.lastConfirmedAt,
          latestOutbox?.lastSyncedAt,
          getCalibratedNowIso()
        );
        persistMaxLastConfirmedAt(widgetId, confirmedIso);
        setSyncStatus(getXadikSyncStatusSnapshot(widgetId));
        showToast(
          'ok',
          `${toBanglaDigits(totalConfirmed)}টি সিঙ্ক হয়েছে, আরও ${toBanglaDigits(remainingPending)}টি বাকি`
        );
      } else {
        const errText = latestServerErr || clientErr || 'মার্চেন্ট এন্ডপয়েন্ট সাড়া দেয়নি';
        setSyncErrorOverride(errText);
        showToast('err', `XADIK সিঙ্ক নিশ্চিত হয়নি: ${errText}`);
      }
      // Refresh inbox snapshot once sync completes
      void loadList({ silent: true });
      void onRefreshOverview?.();
    } finally {
      setSyncProgress(null);
      setSyncBusy(false);
      syncInFlightRef.current = false;
    }
  };

  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setShowActionMenu(false);
      }
      if (emojiRef.current && !emojiRef.current.contains(e.target as Node)) {
        setShowEmojiPicker(false);
      }
      if (
        productPickerRef.current &&
        !productPickerRef.current.contains(e.target as Node) &&
        !sendingProductCards
      ) {
        setShowProductPicker(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [sendingProductCards]);

  // Ensure right thread pane NEVER shows a stale conversation when filtered/searched list is empty or switched
  useEffect(() => {
    if (isCommentsView) return;
    const isDesktop = typeof window !== 'undefined' && window.innerWidth >= 1024;
    const { nextActiveConvId, shouldClearMobile } = syncEmptyFilteredSelection(
      visibleItems,
      activeConvId,
      isDesktop
    );
    if (nextActiveConvId !== activeConvId) {
      setActiveConvId(nextActiveConvId);
      if (nextActiveConvId) {
        const picked = visibleItems.find((c) => c.id === nextActiveConvId);
        if (picked) {
          selectedConvMetaRef.current = {
            id: picked.id,
            mergedIds: Array.from(new Set([picked.id, ...(picked.mergedIds || [])])),
            phone: canonicalizeBdPhone(picked.customerPhone) || '',
          };
        }
      } else {
        selectedConvMetaRef.current = null;
      }
    }
    if (shouldClearMobile) {
      setMobileShowThread(false);
    }
  }, [isCommentsView, visibleItems, activeConvId]);

  const activeConv = useMemo(() => {
    if (!activeConvId || visibleItems.length === 0) return null;
    const direct = visibleItems.find((c) => c.id === activeConvId);
    if (direct) return direct;
    const meta = selectedConvMetaRef.current;
    const targetIds = new Set<string>([activeConvId, ...(meta?.mergedIds || [])]);
    for (const c of visibleItems) {
      if (c.mergedIds?.some((id) => targetIds.has(id))) return c;
    }
    if (meta?.phone) {
      for (const c of visibleItems) {
        if (isCommentConversation(c)) continue;
        const cPhone = canonicalizeBdPhone(c.customerPhone);
        if (cPhone && cPhone === meta.phone) return c;
      }
    }
    return null;
  }, [visibleItems, activeConvId]);

  useEffect(() => {
    if (activeConv) {
      selectedConvMetaRef.current = {
        id: activeConv.id,
        mergedIds: Array.from(new Set([activeConv.id, ...(activeConv.mergedIds || [])])),
        phone:
          canonicalizeBdPhone(activeConv.customerPhone) ||
          selectedConvMetaRef.current?.phone ||
          '',
      };
    }
  }, [activeConv]);

  const scrollMessagesToBottom = useCallback((behavior: ScrollBehavior = 'auto') => {
    const el = messagesScrollRef.current;
    if (!el) return;
    if (behavior === 'smooth' && typeof el.scrollTo === 'function') {
      el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
    } else {
      el.scrollTop = el.scrollHeight;
    }
    isNearBottomRef.current = true;
    hasUserScrolledUpRef.current = false;
    setShowNewMessageJumpBtn(false);
  }, []);

  const handleMessagesContainerScroll = useCallback(() => {
    const el = messagesScrollRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const nearBottom = distanceFromBottom <= 72;
    isNearBottomRef.current = nearBottom;
    if (nearBottom) {
      hasUserScrolledUpRef.current = false;
      setShowNewMessageJumpBtn(false);
    } else if (Date.now() >= forceScrollUntilMsRef.current) {
      hasUserScrolledUpRef.current = true;
    }
    // Auto-load older paginated history when scrolling to top while preserving viewport offset
    const hiddenCount = Math.max(0, activeConvMsgCountRef.current - visibleThreadCountRef.current);
    if (
      Date.now() >= forceScrollUntilMsRef.current &&
      shouldAutoLoadOlderOnScroll(el.scrollTop, hiddenCount, 64)
    ) {
      scrollRestoreRef.current = {
        prevScrollHeight: el.scrollHeight,
        prevScrollTop: el.scrollTop,
      };
      setVisibleThreadCount((c) => c + 60);
    }
  }, []);

  // Restore exact scroll offset after prepending older messages so the view never jumps
  useEffect(() => {
    const pending = scrollRestoreRef.current;
    const el = messagesScrollRef.current;
    if (!pending || !el) return;
    scrollRestoreRef.current = null;
    const heightDelta = el.scrollHeight - pending.prevScrollHeight;
    if (heightDelta > 0) {
      el.scrollTop = pending.prevScrollTop + heightDelta;
    }
  }, [visibleThreadCount]);

  // Stop any playing voice message when leaving or switching conversation
  useEffect(() => {
    stopAllChatVoicePlayback();
    setLightboxState(null);
    return () => {
      stopAllChatVoicePlayback();
    };
  }, [activeConv?.id]);

  useEffect(() => {
    if (!activeConv) {
      prevThreadTrackRef.current = { id: null, msgCount: 0 };
      setShowNewMessageJumpBtn(false);
      return;
    }
    const isThreadVisible =
      typeof window === 'undefined' || window.innerWidth >= 1024 || mobileShowThread;
    if (!isThreadVisible) return;

    const msgCount = (activeConv.messages || []).length;
    activeConvMsgCountRef.current = msgCount;
    const prev = prevThreadTrackRef.current;
    const threadChanged = prev.id !== activeConv.id;
    const countIncreased = !threadChanged && msgCount > prev.msgCount;
    prevThreadTrackRef.current = { id: activeConv.id, msgCount };

    if (threadChanged || prev.id === null) {
      forceScrollUntilMsRef.current = Date.now() + 950;
      hasUserScrolledUpRef.current = false;
      isNearBottomRef.current = true;
      setShowNewMessageJumpBtn(false);
      scrollMessagesToBottom('auto');
      const raf = window.requestAnimationFrame(() => scrollMessagesToBottom('auto'));
      const t1 = window.setTimeout(() => scrollMessagesToBottom('auto'), 120);
      return () => {
        window.cancelAnimationFrame(raf);
        window.clearTimeout(t1);
      };
    }

    if (countIncreased) {
      if (hasUserScrolledUpRef.current && !isNearBottomRef.current) {
        setShowNewMessageJumpBtn(true);
      } else {
        window.requestAnimationFrame(() => scrollMessagesToBottom('smooth'));
      }
    }
  }, [activeConv?.id, activeConv?.messages?.length, mobileShowThread, scrollMessagesToBottom]);

  // Keep pinned to bottom when late images / product cards / audio players settle inside an opened thread
  useEffect(() => {
    const contentEl = messagesContentRef.current;
    if (!contentEl || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      if (Date.now() < forceScrollUntilMsRef.current || (isNearBottomRef.current && !hasUserScrolledUpRef.current)) {
        scrollMessagesToBottom('auto');
      }
    });
    observer.observe(contentEl);
    return () => observer.disconnect();
  }, [activeConv?.id, mobileShowThread, scrollMessagesToBottom]);

  const markConvSeenNow = useCallback(
    async (conv: ChatBotConversation) => {
      const convChannel = resolveConversationChannel(conv);
      const targetIds = Array.from(
        new Set([conv.id, ...(conv.mergedIds || [])].filter(Boolean))
      );
      markUnifiedConversationRead(conv.id, conv, currentStaffName);

      setWaThreadOverrides((prev) => ({
        ...prev,
        [conv.id]: { ...(prev[conv.id] || {}), unreadCount: 0 },
      }));
      setAllConvsById((prev) => {
        const next = new Map(prev);
        let modified = false;
        for (const id of targetIds) {
          const cur = next.get(id);
          if (cur && (cur.unreadCount || 0) !== 0) {
            next.set(id, applyPersistentReadState({ ...cur, unreadCount: 0 }));
            modified = true;
          }
        }
        return modified ? next : prev;
      });

      const readTasks: Promise<unknown>[] = targetIds
        .filter((id) => !id.startsWith('wa-'))
        .map((id) => markConversationRead(id, conv, currentStaffName));
      if (convChannel === 'whatsapp' && conv.customerPhone) {
        readTasks.push(markConversationAsRead(conv.customerPhone, currentStaffName));
      }
      await Promise.allSettled(readTasks);
    },
    [currentStaffName]
  );

  // Auto-mark visible active message thread as read (never touches comments or unseen on channel toggle)
  useEffect(() => {
    if (isCommentsView || !activeConv || isCommentConversation(activeConv)) return;
    const checkAndMarkVisibleSeen = () => {
      const isThreadVisible =
        typeof window === 'undefined' || window.innerWidth >= 1024 || mobileShowThread;
      const isTabVisible =
        typeof document === 'undefined' || document.visibilityState !== 'hidden';
      if (!isThreadVisible || !isTabVisible) return;

      const latestCust = getLatestCustomerMessageInfo(activeConv);
      const bestMarker = getBestReadMarkerForConv(activeConv);
      const hasUnseenCustomerMsg =
        latestCust.count > 0 &&
        Boolean(
          !bestMarker ||
            (latestCust.messageId &&
              bestMarker.lastSeenMessageId &&
              latestCust.messageId !== bestMarker.lastSeenMessageId &&
              (latestCust.messageTs === 0 || latestCust.messageTs > bestMarker.lastSeenAt + 1500))
        );
      if ((activeConv.unreadCount || 0) > 0 || hasUnseenCustomerMsg) {
        const key = `${activeConv.id}::${latestCust.messageId || activeConv.messages?.length || 0}::${activeConv.unreadCount || 0}`;
        if (lastAutoSeenKeyRef.current === key) return;
        lastAutoSeenKeyRef.current = key;
        void markConvSeenNow(activeConv);
      }
    };

    checkAndMarkVisibleSeen();
    document.addEventListener('visibilitychange', checkAndMarkVisibleSeen);
    return () => document.removeEventListener('visibilitychange', checkAndMarkVisibleSeen);
  }, [isCommentsView, activeConv, mobileShowThread, markConvSeenNow]);

  // Prompt 123: Stamp honest app-side delivery receipt when admin loads/receives a website customer message
  useEffect(() => {
    if (isCommentsView || !activeConv || isCommentConversation(activeConv)) return;
    const ch = resolveConversationChannel(activeConv);
    if (ch !== 'website') return;
    const hasUndeliveredCustomer = (activeConv.messages || []).some(
      (m) =>
        m.sender === 'customer' &&
        !m.deliveredAt &&
        !m.seenAt &&
        !m.readAt &&
        m.readStatus !== 'delivered' &&
        m.readStatus !== 'read'
    );
    if (hasUndeliveredCustomer) {
      markUnifiedStaffDelivered(activeConv.id);
    }
  }, [isCommentsView, activeConv?.id, activeConv?.messages?.length]);

  const handleSelectConversation = async (conv: ChatBotConversation) => {
    selectedConvMetaRef.current = {
      id: conv.id,
      mergedIds: Array.from(new Set([conv.id, ...(conv.mergedIds || [])])),
      phone: canonicalizeBdPhone(conv.customerPhone) || '',
    };
    hasUserScrolledUpRef.current = false;
    isNearBottomRef.current = true;
    forceScrollUntilMsRef.current = Date.now() + 950;
    setShowNewMessageJumpBtn(false);
    setActiveConvId(conv.id);
    setMobileShowThread(true);
    setShowActionMenu(false);
    setShowEmojiPicker(false);
    await markConvSeenNow(conv);
  };

  const handleCopyIp = (ip: string) => {
    if (!ip) return;
    navigator.clipboard?.writeText(ip).catch(() => {});
    setCopiedIp(true);
    showToast('ok', 'কপি হয়েছে');
    window.setTimeout(() => setCopiedIp(false), 1600);
  };

  const handleCopyPhone = (phone: string) => {
    if (!phone) return;
    navigator.clipboard?.writeText(phone).catch(() => {});
    setCopiedPhone(true);
    showToast('ok', 'কপি হয়েছে');
    window.setTimeout(() => setCopiedPhone(false), 1600);
  };

  const handleImagePick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || isComposerLocked) return;
    if (!file.type.startsWith('image/')) {
      showToast('err', 'শুধুমাত্র ছবি ফাইল (PNG, JPG, WebP) যুক্ত করা যাবে');
      return;
    }
    if (file.size > 900 * 1024) {
      showToast('err', 'ছবির আকার ৯০০KB এর মধ্যে হতে হবে');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setAttachedImage(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleToggleWhatsAppPin = async (conv: ChatBotConversation) => {
    if (!conv.customerPhone) return;
    const updatedList = await toggleWhatsAppPinnedChatInDB(conv.customerPhone);
    setWaPinnedPhones(updatedList);
    const nextPinned = !conv.isPinned;
    setWaThreadOverrides((prev) => ({
      ...prev,
      [conv.id]: { ...(prev[conv.id] || {}), isPinned: nextPinned },
    }));
    showToast('ok', nextPinned ? 'WhatsApp চ্যাট পিন করা হয়েছে' : 'পিন সরানো হয়েছে');
  };

  const submitComposerReply = async () => {
    if (!activeConv || sendingReply) return;
    if (isAiActiveLocked) {
      showToast('err', 'AI উত্তর দিচ্ছে — লিখতে আগে নিজে হ্যান্ডেল করুন চাপুন');
      return;
    }
    if (isWhatsAppBlockedByUnverified) {
      showToast('err', 'WhatsApp টোকেন যাচাই করা হয়নি — মেসেজ পাঠানো যাবে না');
      return;
    }
    const text = staffReplyText.trim();
    const imgToSend = attachedImage || undefined;
    if ((!text || text === '/') && !imgToSend) return;
    const sendText = text === '/' ? '' : text;

    const targetConvId = activeConv.id;
    const targetMergedIds = activeConv.mergedIds;
    const isWaConv = resolveConversationChannel(activeConv) === 'whatsapp';

    if (isWaConv) {
      if (!waConnectionState.isMetaCloudActive) {
        showToast('err', 'WhatsApp টোকেন যাচাই করা হয়নি — মেসেজ পাঠানো যাবে না');
        return;
      }
      const recipientPhone = activeConv.customerPhone || activeConv.visitorIp || '';
      if (!recipientPhone) {
        showToast('err', 'গ্রাহকের WhatsApp নম্বর পাওয়া যায়নি');
        return;
      }
      setSendingReply(true);
      try {
        const waRes = await sendWhatsAppReply({
          to: recipientPhone,
          text: sendText,
          mediaUrl: imgToSend,
          mediaType: imgToSend ? 'image' : undefined,
          deliveryMode: 'cloud_api',
          staffMember: currentStaffName,
          staffId: currentStaffId,
          staffRole: currentStaff?.role,
        });
        if (!waRes.success) {
          showToast('err', waRes.error || 'WhatsApp মেসেজ পাঠানো যায়নি');
          return;
        }
        setStaffReplyText('');
        if (targetConvId) delete draftsByConvIdRef.current[targetConvId];
        setSlashDismissedValue(null);
        if (composerTextareaRef.current) composerTextareaRef.current.style.height = 'auto';
        setAttachedImage(null);
        setShowEmojiPicker(false);
        hasUserScrolledUpRef.current = false;
        isNearBottomRef.current = true;
        setShowNewMessageJumpBtn(false);
        window.requestAnimationFrame(() => scrollMessagesToBottom('smooth'));
        const nowIso = getCalibratedNowIso();
        rememberStaffMessageAuthor({
          messageId: waRes.messageId,
          conversationId: targetConvId,
          text: sendText,
          staffId: currentStaffId,
          staffEmail: currentStaffEmail,
          staffName: currentStaffName,
        });
        setWaThreadOverrides((prev) => ({
          ...prev,
          [targetConvId]: {
            ...(prev[targetConvId] || {}),
            humanTakeover: true,
            aiEnabled: false,
            takenOverBy: currentStaffName,
            takenOverAt: nowIso,
          },
        }));
        showToast('ok', 'WhatsApp রিপ্লাই পাঠানো হয়েছে — AI অটো-রিপ্লাই বন্ধ করা হয়েছে');
        if (!targetConvId.startsWith('wa-')) {
          void sendStaffHumanReply(targetConvId, sendText, {
            staffName: currentStaffName,
            staffId: currentStaffId,
            imageUrl: imgToSend,
            messageId: waRes.messageId,
            timestamp: nowIso,
            mergedIds: targetMergedIds,
          }).catch(() => {});
        }
      } finally {
        setSendingReply(false);
      }
      return;
    }

    const msgId = `staff-${getCalibratedNowMs()}-${Math.random().toString(36).slice(2, 5)}`;
    const nowIso = getCalibratedNowIso();
    const replyQuoteToSend = pendingReplyQuote;
    // Honest initial state: deliveryStatus='sending' (never fake 'sent' before backend confirms!)
    const optimistic = addUnifiedStaffReply(targetConvId, sendText, currentStaffName, imgToSend, {
      messageId: msgId,
      timestamp: nowIso,
      staffId: currentStaffId,
      deliveryStatus: 'sending',
      ...(replyQuoteToSend
        ? { replyTo: replyQuoteToSend, replyToMessageId: replyQuoteToSend.messageId }
        : {}),
    });
    if (optimistic) {
      setAllConvsById((prev) => {
        const next = new Map(prev);
        next.set(optimistic.id, applyPersistentReadState({ ...(prev.get(optimistic.id) || optimistic), ...optimistic }));
        return next;
      });
    }
    setStaffReplyText('');
    if (targetConvId) {
      delete draftsByConvIdRef.current[targetConvId];
      void sendStaffTypingSignal({
        conversationId: targetConvId,
        isTyping: false,
        staffName: currentStaffName,
      });
    }
    setPendingReplyQuote(null);
    setSlashDismissedValue(null);
    if (composerTextareaRef.current) composerTextareaRef.current.style.height = 'auto';
    setAttachedImage(null);
    setShowEmojiPicker(false);
    setSendingReply(false);
    hasUserScrolledUpRef.current = false;
    isNearBottomRef.current = true;
    setShowNewMessageJumpBtn(false);
    window.requestAnimationFrame(() => scrollMessagesToBottom('smooth'));

    // Sync to backend without locking the composer; show Sent / toast ONLY after server confirms 2xx
    void sendStaffHumanReply(targetConvId, sendText, {
      staffName: currentStaffName,
      staffId: currentStaffId,
      imageUrl: imgToSend,
      messageId: msgId,
      timestamp: nowIso,
      mergedIds: targetMergedIds,
      ...(replyQuoteToSend
        ? { replyTo: replyQuoteToSend, replyToMessageId: replyQuoteToSend.messageId }
        : {}),
    })
      .then((updated) => {
        const confirmedIso = getCalibratedNowIso();
        const widgetId = xadikSnap?.widgetId || 'default';
        persistMaxLastConfirmedAt(widgetId, confirmedIso);
        setSyncStatus(getXadikSyncStatusSnapshot(widgetId));
        rememberStaffMessageAuthor({
          messageId: msgId,
          conversationId: targetConvId,
          text: sendText,
          staffId: currentStaffId,
          staffEmail: currentStaffEmail,
          staffName: currentStaffName,
        });
        if (updated) {
          const reconciled = reconcileUnifiedConversationFromServer(updated) || updated;
          setAllConvsById((prev) => {
            const cur = prev.get(reconciled.id) || prev.get(targetConvId);
            const mergedMsgs = dedupeConversationMessages([
              ...(cur?.messages || []),
              ...(reconciled.messages || []),
            ]).map((m) => {
              const prevMatch = (cur?.messages || []).find(
                (pm) => pm?.id === m?.id || (m?.externalMessageId && pm?.externalMessageId === m.externalMessageId)
              );
              const mergedReactions = mergeMessageReactions(prevMatch?.messageReactions, m?.messageReactions);
              const keptQuote = m?.replyTo || prevMatch?.replyTo;
              const isConfirmedStaffMsg = m?.id === msgId || m?.externalMessageId === msgId;
              const base = isConfirmedStaffMsg
                ? {
                    ...m,
                    deliveryStatus: 'sent' as const,
                    syncStatus: 'synced' as const,
                    deliveryError: undefined,
                    messengerError: undefined,
                    staffName: pickPreferredStaffName(m.staffName, currentStaffName) || currentStaffName,
                    staffId: m.staffId || currentStaffId,
                  }
                : m;
              return {
                ...base,
                ...(keptQuote ? { replyTo: keptQuote, replyToMessageId: keptQuote.messageId } : {}),
                ...(mergedReactions.length > 0 ? { messageReactions: mergedReactions } : {}),
              };
            });
            const bestTakenOverBy = pickPreferredStaffName(
              currentStaffName,
              reconciled.takenOverBy,
              cur?.takenOverBy
            );
            const bestPic = resolveConversationProfilePicture(
              { ...reconciled, messages: mergedMsgs },
              cur
            );
            const next = new Map(prev);
            next.set(
              reconciled.id,
              applyPersistentReadState({
                ...(cur || reconciled),
                ...reconciled,
                ...(bestPic ? { profilePictureUrl: bestPic } : {}),
                takenOverBy: bestTakenOverBy || currentStaffName,
                humanTakeover: true,
                aiEnabled: false,
                unreadCount: 0,
                messages: mergedMsgs,
              })
            );
            return next;
          });
        }
        showToast('ok', 'রিপ্লাই পাঠানো হয়েছে — এই চ্যাটে AI অটো-রিপ্লাই বন্ধ করা হয়েছে');
        void loadServerOutbox();
        void onRefreshOverview?.();
      })
      .catch((err: any) => {
        const status = Number(err?.status || 0);
        const errMsg = String(
          err?.message || (status > 0 ? `মেসেজ পাঠানো যায়নি (HTTP ${status})` : 'মেসেজ পাঠানো যায়নি')
        );
        const failedConv = err?.conversation
          ? reconcileUnifiedConversationFromServer(err.conversation) || err.conversation
          : updateUnifiedStaffMessageDelivery(targetConvId, msgId, {
              deliveryStatus: 'failed',
              deliveryError: errMsg,
              messengerError: errMsg,
            });
        setAllConvsById((prev) => {
          const cur = prev.get(targetConvId) || prev.get(failedConv?.id || '');
          if (!cur && !failedConv) return prev;
          const next = new Map(prev);
          if (failedConv && !cur) {
            next.set(failedConv.id, applyPersistentReadState(failedConv));
            return next;
          }
          const baseConv = cur!;
          const nextMsgs = (baseConv.messages || []).map((m) =>
            m?.id === msgId || m?.externalMessageId === msgId
              ? {
                  ...m,
                  deliveryStatus: 'failed' as const,
                  syncStatus: 'failed' as const,
                  deliveryError: errMsg,
                  messengerError: errMsg,
                }
              : m
          );
          next.set(
            baseConv.id,
            applyPersistentReadState({
              ...baseConv,
              messages: nextMsgs,
            })
          );
          return next;
        });
        showToast(
          'err',
          status > 0
            ? `মেসেজ পাঠানো যায়নি (HTTP ${status}) — "আবার পাঠান" চাপুন`
            : `${errMsg} — "আবার পাঠান" চাপুন`
        );
      });
  };

  const handleRetryStaffMessage = async (conv: ChatBotConversation, msg: ChatBotMessage) => {
    if (!conv || !msg?.id || retryingMsgIds.has(msg.id)) return;
    const msgId = msg.id;
    const targetConvId = conv.id;
    setRetryingMsgIds((prev) => {
      const next = new Set(prev);
      next.add(msgId);
      return next;
    });
    updateUnifiedStaffMessageDelivery(targetConvId, msgId, {
      deliveryStatus: 'sending',
      deliveryError: '',
      messengerError: '',
    });
    setAllConvsById((prev) => {
      const cur = prev.get(targetConvId);
      if (!cur) return prev;
      const next = new Map(prev);
      next.set(cur.id, {
        ...cur,
        messages: (cur.messages || []).map((m) =>
          m?.id === msgId
            ? {
                ...m,
                deliveryStatus: 'sending' as const,
                syncStatus: 'sending' as const,
                deliveryError: undefined,
                messengerError: undefined,
              }
            : m
        ),
      });
      return next;
    });

    try {
      const retryCards = normalizeMessageProductCards(msg);
      const retryOfferCards = normalizeMessageOfferCards(msg);
      const isOfferCardOnlyMsg =
        retryOfferCards.length > 0 && !(msg.text || '').trim() && !msg.imageUrl;
      const isCardOnlyMsg = retryCards.length > 0 && !(msg.text || '').trim() && !msg.imageUrl;
      const updated = isOfferCardOnlyMsg
        ? (
            await sendStaffOfferCard(
              targetConvId,
              resolveConversationChannel(conv),
              retryOfferCards[0],
              {
                staffName: msg.staffName || currentStaffName,
                staffId: msg.staffId || currentStaffId,
                messageId: msgId,
                timestamp: msg.timestamp,
                mergedIds: conv.mergedIds,
              }
            )
          ).conversation
        : isCardOnlyMsg
          ? (
              await sendStaffProductCards(
                targetConvId,
                resolveConversationChannel(conv),
                retryCards.map((c) => c.id),
                {
                  staffName: msg.staffName || currentStaffName,
                  staffId: msg.staffId || currentStaffId,
                  cards: retryCards,
                  messageId: msgId,
                  timestamp: msg.timestamp,
                  mergedIds: conv.mergedIds,
                }
              )
            ).conversation
          : await sendStaffHumanReply(targetConvId, msg.text || '', {
            staffName: msg.staffName || currentStaffName,
            staffId: msg.staffId || currentStaffId,
            imageUrl: msg.imageUrl,
            messageId: msgId,
            timestamp: msg.timestamp,
            mergedIds: conv.mergedIds,
            ...(msg.replyTo
              ? { replyTo: msg.replyTo, replyToMessageId: msg.replyTo.messageId }
              : {}),
          });
      const confirmedIso = getCalibratedNowIso();
      const widgetId = xadikSnap?.widgetId || 'default';
      persistMaxLastConfirmedAt(widgetId, confirmedIso);
      setSyncStatus(getXadikSyncStatusSnapshot(widgetId));
      rememberStaffMessageAuthor({
        messageId: msgId,
        conversationId: targetConvId,
        text: msg.text || '',
        staffId: msg.staffId || currentStaffId,
        staffEmail: currentStaffEmail,
        staffName: msg.staffName || currentStaffName,
      });
      if (updated) {
        const reconciled = reconcileUnifiedConversationFromServer(updated) || updated;
        setAllConvsById((prev) => {
          const cur = prev.get(reconciled.id) || prev.get(targetConvId);
          const mergedMsgs = dedupeConversationMessages([
            ...(cur?.messages || []),
            ...(reconciled.messages || []),
          ]).map((m) =>
            m?.id === msgId || m?.externalMessageId === msgId
              ? {
                  ...m,
                  deliveryStatus: 'sent' as const,
                  syncStatus: 'synced' as const,
                  deliveryError: undefined,
                  messengerError: undefined,
                }
              : m
          );
          const next = new Map(prev);
          next.set(
            reconciled.id,
            applyPersistentReadState({
              ...(cur || reconciled),
              ...reconciled,
              humanTakeover: true,
              aiEnabled: false,
              unreadCount: 0,
              messages: mergedMsgs,
            })
          );
          return next;
        });
      }
      showToast('ok', 'রিপ্লাই পাঠানো হয়েছে — এই চ্যাটে AI অটো-রিপ্লাই বন্ধ করা হয়েছে');
      void loadServerOutbox();
      void onRefreshOverview?.();
    } catch (err: any) {
      const status = Number(err?.status || 0);
      const errMsg = String(
        err?.message || (status > 0 ? `মেসেজ পাঠানো যায়নি (HTTP ${status})` : 'মেসেজ পাঠানো যায়নি')
      );
      updateUnifiedStaffMessageDelivery(targetConvId, msgId, {
        deliveryStatus: 'failed',
        deliveryError: errMsg,
        messengerError: errMsg,
      });
      setAllConvsById((prev) => {
        const cur = prev.get(targetConvId);
        if (!cur) return prev;
        const next = new Map(prev);
        next.set(cur.id, {
          ...cur,
          messages: (cur.messages || []).map((m) =>
            m?.id === msgId
              ? {
                  ...m,
                  deliveryStatus: 'failed' as const,
                  syncStatus: 'failed' as const,
                  deliveryError: errMsg,
                  messengerError: errMsg,
                }
              : m
          ),
        });
        return next;
      });
      showToast(
        'err',
        status > 0
          ? `আবারও পাঠানো যায়নি (HTTP ${status}) — একটু পর চেষ্টা করুন`
          : `আবারও পাঠানো যায়নি — ${errMsg}`
      );
    } finally {
      setRetryingMsgIds((prev) => {
        if (!prev.has(msgId)) return prev;
        const next = new Set(prev);
        next.delete(msgId);
        return next;
      });
    }
  };

  const handleSendReply = (e: React.FormEvent) => {
    e.preventDefault();
    void submitComposerReply();
  };

  const pickerCatalogProducts = useMemo(() => {
    return products && products.length > 0 ? products : fallbackCatalogProducts;
  }, [products, fallbackCatalogProducts]);

  const loadFallbackCatalogForPicker = useCallback(async () => {
    if (loadingFallbackCatalog) return;
    setLoadingFallbackCatalog(true);
    setFallbackCatalogError(null);
    try {
      const loaded = await getProductsFromDB();
      if (Array.isArray(loaded)) {
        setFallbackCatalogProducts(loaded);
      } else {
        setFallbackCatalogError('পণ্যের তালিকা লোড করা যায়নি');
      }
    } catch {
      setFallbackCatalogError('পণ্যের তালিকা লোড করা যায়নি');
    } finally {
      setLoadingFallbackCatalog(false);
    }
  }, [loadingFallbackCatalog]);

  const handleToggleProductPicker = () => {
    if (sendingProductCards) return;
    if (isAiActiveLocked) {
      showToast('err', 'AI উত্তর দিচ্ছে — কার্ড পাঠাতে আগে নিজে হ্যান্ডেল করুন চাপুন');
      return;
    }
    if (isWhatsAppBlockedByUnverified) return;
    setShowEmojiPicker(false);
    setShowProductPicker((prev) => {
      const next = !prev;
      if (next) {
        setProductCardSendError(null);
        if ((!products || products.length === 0) && fallbackCatalogProducts.length === 0) {
          void loadFallbackCatalogForPicker();
        }
      }
      return next;
    });
  };

  const handleSendProductCards = async (
    selectedProducts: Product[],
    snapshots: ReturnType<typeof enrichProductCardSnapshots>
  ) => {
    if (!activeConv || sendingProductCards || selectedProducts.length === 0) return;
    if (isAiActiveLocked) {
      setProductCardSendError('AI উত্তর দিচ্ছে — আগে নিজে হ্যান্ডেল করুন চাপুন');
      return;
    }
    const convChannel = resolveConversationChannel(activeConv);
    if (!isStaffProductCardChannelSupported(convChannel)) {
      setProductCardSendError('এই চ্যানেলে কার্ড পাঠানো যাবে না');
      return;
    }

    const targetConvId = activeConv.id;
    const productIds = selectedProducts.map((p) => p.id);
    setSendingProductCards(true);
    setProductCardSendError(null);

    try {
      const result = await sendStaffProductCards(targetConvId, convChannel, productIds, {
        staffName: currentStaffName,
        staffId: currentStaffId,
        cards: snapshots,
        mergedIds: activeConv.mergedIds,
      });

      const confirmedIso = getCalibratedNowIso();
      const widgetId = xadikSnap?.widgetId || 'default';
      persistMaxLastConfirmedAt(widgetId, confirmedIso);
      setSyncStatus(getXadikSyncStatusSnapshot(widgetId));

      rememberStaffMessageAuthor({
        messageId: result.messageId,
        conversationId: targetConvId,
        text: '',
        staffId: currentStaffId,
        staffEmail: currentStaffEmail,
        staffName: currentStaffName,
      });

      const reconciled =
        reconcileUnifiedConversationFromServer(result.conversation) || result.conversation;
      const baseReplyMs = Date.parse(reconciled.lastStaffReplyAt || confirmedIso) || getCalibratedNowMs();
      const confirmedResumeAt =
        reconciled.aiResumeAt ?? new Date(baseReplyMs + 6 * 60_000).toISOString();

      setAllConvsById((prev) => {
        const cur = prev.get(reconciled.id) || prev.get(targetConvId) || activeConv;
        const mergedMsgs = dedupeConversationMessages([
          ...(cur?.messages || []),
          ...(reconciled.messages || []),
        ]);
        const next = new Map(prev);
        next.set(
          reconciled.id,
          applyPersistentReadState({
            ...cur,
            ...reconciled,
            humanTakeover: true,
            humanRequested: false,
            aiEnabled: false,
            unreadCount: 0,
            takenOverBy: pickPreferredStaffName(currentStaffName, cur?.takenOverBy, reconciled.takenOverBy),
            lastStaffReplyAt: reconciled.lastStaffReplyAt || confirmedIso,
            aiResumeAt: confirmedResumeAt,
            messages: mergedMsgs,
          })
        );
        return next;
      });

      setShowProductPicker(false);
      setSelectedProductCardIds([]);
      setProductCardSendError(null);
      hasUserScrolledUpRef.current = false;
      isNearBottomRef.current = true;
      forceScrollUntilMsRef.current = Date.now() + 900;
      window.setTimeout(() => scrollMessagesToBottom('smooth'), 40);
      showToast('ok', 'পণ্য কার্ড পাঠানো হয়েছে — এই চ্যাটে AI অটো-রিপ্লাই বন্ধ করা হয়েছে');
      void loadServerOutbox();
      void onRefreshOverview?.();
    } catch (err: any) {
      const errMsg = sanitizeChatbotAuthErrorMessage(
        err?.message,
        'পাঠানো যায়নি, আবার চেষ্টা করুন'
      );
      // Keep picker open and preserve selected product IDs so staff can retry honestly
      setProductCardSendError(errMsg);
      showToast('err', errMsg);
    } finally {
      setSendingProductCards(false);
    }
  };

  const handleSendOfferCard = async (offer: ChatOfferCardSnapshot) => {
    if (!activeConv || sendingProductCards) return;
    if (isAiActiveLocked) {
      setProductCardSendError('AI উত্তর দিচ্ছে — আগে নিজে হ্যান্ডেল করুন চাপুন');
      return;
    }
    const convChannel = resolveConversationChannel(activeConv);
    if (!isStaffProductCardChannelSupported(convChannel)) {
      setProductCardSendError('এই চ্যানেলে কার্ড পাঠানো যাবে না');
      return;
    }

    const targetConvId = activeConv.id;
    setSendingProductCards(true);
    setProductCardSendError(null);

    try {
      const result = await sendStaffOfferCard(targetConvId, convChannel, offer, {
        staffName: currentStaffName,
        staffId: currentStaffId,
        mergedIds: activeConv.mergedIds,
      });

      const confirmedIso = getCalibratedNowIso();
      const widgetId = xadikSnap?.widgetId || 'default';
      persistMaxLastConfirmedAt(widgetId, confirmedIso);
      setSyncStatus(getXadikSyncStatusSnapshot(widgetId));

      rememberStaffMessageAuthor({
        messageId: result.messageId,
        conversationId: targetConvId,
        text: '',
        staffId: currentStaffId,
        staffEmail: currentStaffEmail,
        staffName: currentStaffName,
      });

      const reconciled =
        reconcileUnifiedConversationFromServer(result.conversation) || result.conversation;
      const baseReplyMs =
        Date.parse(reconciled.lastStaffReplyAt || confirmedIso) || getCalibratedNowMs();
      const confirmedResumeAt =
        reconciled.aiResumeAt ?? new Date(baseReplyMs + 6 * 60_000).toISOString();

      setAllConvsById((prev) => {
        const cur = prev.get(reconciled.id) || prev.get(targetConvId) || activeConv;
        const mergedMsgs = dedupeConversationMessages([
          ...(cur?.messages || []),
          ...(reconciled.messages || []),
        ]);
        const next = new Map(prev);
        next.set(
          reconciled.id,
          applyPersistentReadState({
            ...cur,
            ...reconciled,
            humanTakeover: true,
            humanRequested: false,
            aiEnabled: false,
            unreadCount: 0,
            takenOverBy: pickPreferredStaffName(
              currentStaffName,
              cur?.takenOverBy,
              reconciled.takenOverBy
            ),
            lastStaffReplyAt: reconciled.lastStaffReplyAt || confirmedIso,
            aiResumeAt: confirmedResumeAt,
            messages: mergedMsgs,
          })
        );
        return next;
      });

      setShowProductPicker(false);
      setProductCardSendError(null);
      hasUserScrolledUpRef.current = false;
      isNearBottomRef.current = true;
      forceScrollUntilMsRef.current = Date.now() + 900;
      window.setTimeout(() => scrollMessagesToBottom('smooth'), 40);
      showToast('ok', 'অফার কার্ড পাঠানো হয়েছে — এই চ্যাটে AI অটো-রিপ্লাই বন্ধ করা হয়েছে');
      void loadServerOutbox();
      void onRefreshOverview?.();
    } catch (err: any) {
      const errMsg = sanitizeChatbotAuthErrorMessage(
        err?.message,
        'পাঠানো যায়নি, আবার চেষ্টা করুন'
      );
      setProductCardSendError(errMsg);
      showToast('err', errMsg);
    } finally {
      setSendingProductCards(false);
    }
  };

  const handleSendOrderForm = async (product: Product) => {
    if (!activeConv || sendingProductCards || !product?.id) return;
    if (isAiActiveLocked) {
      setProductCardSendError('AI উত্তর দিচ্ছে — আগে নিজে হ্যান্ডেল করুন চাপুন');
      return;
    }
    const convChannel = resolveConversationChannel(activeConv);
    if (!isStaffProductCardChannelSupported(convChannel)) {
      setProductCardSendError('এই চ্যানেলে কার্ড পাঠানো যাবে না');
      return;
    }

    const targetConvId = activeConv.id;
    const channelParam: 'messenger' | 'website' | 'whatsapp' =
      convChannel === 'whatsapp'
        ? 'whatsapp'
        : convChannel === 'website'
          ? 'website'
          : 'messenger';
    const origin =
      typeof window !== 'undefined' ? window.location.origin : '';
    const formUrl = buildOrderFormUrl(
      {
        product: product.id,
        conv: targetConvId,
        channel: channelParam,
        src: 'staff_order_form',
      },
      origin
    );
    const firstImg =
      (product as any).featuredImage ||
      (Array.isArray((product as any).images) && (product as any).images[0]) ||
      undefined;

    setSendingProductCards(true);
    setProductCardSendError(null);
    try {
      const result = await sendStaffOrderForm(
        targetConvId,
        convChannel,
        {
          id: product.id,
          name: product.name || 'পণ্য',
          image: typeof firstImg === 'string' ? firstImg : undefined,
          qty: 1,
          formUrl,
        },
        {
          staffName: currentStaffName,
          staffId: currentStaffId,
          mergedIds: activeConv.mergedIds,
        }
      );

      const confirmedIso = getCalibratedNowIso();
      const widgetId = xadikSnap?.widgetId || 'default';
      persistMaxLastConfirmedAt(widgetId, confirmedIso);
      setSyncStatus(getXadikSyncStatusSnapshot(widgetId));

      const reconciled =
        reconcileUnifiedConversationFromServer(result.conversation) || result.conversation;
      setAllConvsById((prev) => {
        const cur = prev.get(reconciled.id) || prev.get(targetConvId) || activeConv;
        const mergedMsgs = dedupeConversationMessages([
          ...(cur?.messages || []),
          ...(reconciled.messages || []),
        ]);
        const next = new Map(prev);
        next.set(
          reconciled.id,
          applyPersistentReadState({
            ...cur,
            ...reconciled,
            humanTakeover: true,
            humanRequested: false,
            aiEnabled: false,
            unreadCount: 0,
            messages: mergedMsgs,
          })
        );
        return next;
      });

      setShowProductPicker(false);
      setSelectedProductCardIds([]);
      setProductCardSendError(null);
      window.setTimeout(() => scrollMessagesToBottom('smooth'), 40);
      showToast('ok', 'অর্ডার ফর্ম পাঠানো হয়েছে');
      void loadServerOutbox();
      void onRefreshOverview?.();
    } catch (err: any) {
      const errMsg = sanitizeChatbotAuthErrorMessage(
        err?.message,
        'পাঠানো যায়নি, আবার চেষ্টা করুন'
      );
      setProductCardSendError(errMsg);
      showToast('err', errMsg);
    } finally {
      setSendingProductCards(false);
    }
  };

  const handleSaveStaffButtonSets = async (nextSets: SavedStaffButtonSet[]): Promise<boolean> => {
    const normalized = persistSavedStaffButtonSetsLocally(nextSets);
    setLocalSavedButtonSets(normalized);
    if (onSaveButtonSets) {
      const ok = await onSaveButtonSets(normalized);
      return ok !== false;
    }
    return true;
  };

  const handleSendStaffButtons = async (input: {
    text: string;
    buttons: ChatMessageButtonItem[];
    buttonSetId?: string;
    buttonSetName?: string;
  }) => {
    if (!activeConv || sendingStaffButtons) return;
    if (isAiActiveLocked) {
      setButtonSendError('AI উত্তর দিচ্ছে — আগে নিজে হ্যান্ডেল করুন চাপুন');
      return;
    }
    const convChannel = resolveConversationChannel(activeConv);
    if (!isStaffProductCardChannelSupported(convChannel)) {
      setButtonSendError('এই চ্যানেলে বাটন পাঠানো যাবে না');
      return;
    }

    const targetConvId = activeConv.id;
    setSendingStaffButtons(true);
    setButtonSendError(null);
    try {
      const result = await sendStaffButtonsMessage(targetConvId, convChannel, {
        text: input.text,
        buttons: input.buttons,
        buttonSetId: input.buttonSetId,
        buttonSetName: input.buttonSetName,
        staffName: currentStaffName,
        staffId: currentStaffId,
        mergedIds: activeConv.mergedIds,
      });

      const confirmedIso = getCalibratedNowIso();
      const widgetId = xadikSnap?.widgetId || 'default';
      persistMaxLastConfirmedAt(widgetId, confirmedIso);
      setSyncStatus(getXadikSyncStatusSnapshot(widgetId));

      rememberStaffMessageAuthor({
        messageId: result.messageId,
        conversationId: targetConvId,
        text: input.text,
        staffId: currentStaffId,
        staffEmail: currentStaffEmail,
        staffName: currentStaffName,
      });

      const reconciled =
        reconcileUnifiedConversationFromServer(result.conversation) || result.conversation;
      const baseReplyMs =
        Date.parse(reconciled.lastStaffReplyAt || confirmedIso) || getCalibratedNowMs();
      const confirmedResumeAt =
        reconciled.aiResumeAt ?? new Date(baseReplyMs + 6 * 60_000).toISOString();

      setAllConvsById((prev) => {
        const cur = prev.get(reconciled.id) || prev.get(targetConvId) || activeConv;
        const mergedMsgs = dedupeConversationMessages([
          ...(cur?.messages || []),
          ...(reconciled.messages || []),
        ]);
        const next = new Map(prev);
        next.set(
          reconciled.id,
          applyPersistentReadState({
            ...cur,
            ...reconciled,
            humanTakeover: true,
            humanRequested: false,
            aiEnabled: false,
            unreadCount: 0,
            takenOverBy: pickPreferredStaffName(
              currentStaffName,
              cur?.takenOverBy,
              reconciled.takenOverBy
            ),
            lastStaffReplyAt: reconciled.lastStaffReplyAt || confirmedIso,
            aiResumeAt: confirmedResumeAt,
            messages: mergedMsgs,
          })
        );
        return next;
      });

      setShowButtonSenderModal(false);
      setButtonSendError(null);
      hasUserScrolledUpRef.current = false;
      isNearBottomRef.current = true;
      forceScrollUntilMsRef.current = Date.now() + 900;
      window.setTimeout(() => scrollMessagesToBottom('smooth'), 40);
      showToast('ok', 'বাটন মেসেজ পাঠানো হয়েছে — AI অটো-রিপ্লাই বন্ধ করা হয়েছে');
      void loadServerOutbox();
      void onRefreshOverview?.();
    } catch (err: any) {
      const errMsg = sanitizeChatbotAuthErrorMessage(
        err?.message,
        'পাঠানো যায়নি, আবার চেষ্টা করুন'
      );
      setButtonSendError(errMsg);
      showToast('err', errMsg);
    } finally {
      setSendingStaffButtons(false);
    }
  };

  const handleTakeOver = async () => {
    if (!activeConv) return;
    setShowActionMenu(false);
    const targetId = activeConv.id;
    const targetMergedIds = activeConv.mergedIds;
    if (handlerActionInFlightRef.current.has(targetId)) return;

    rememberStaffMessageAuthor({
      conversationId: targetId,
      staffId: currentStaffId,
      staffEmail: currentStaffEmail,
      staffName: currentStaffName,
    });
    if (targetId.startsWith('wa-')) {
      setWaThreadOverrides((prev) => ({
        ...prev,
        [targetId]: {
          ...(prev[targetId] || {}),
          humanTakeover: true,
          aiEnabled: false,
          takenOverBy: currentStaffName,
          takenOverAt: getCalibratedNowIso(),
        },
      }));
      showToast('ok', 'চ্যাটটি আপনার অধীনে নেওয়া হয়েছে — AI অটো-রিপ্লাই বন্ধ');
      return;
    }

    handlerActionInFlightRef.current.add(targetId);
    setHandlerActionPending({ convId: targetId, targetMode: 'human' });
    try {
      const serverUpdated = await takeoverConversation(targetId, currentStaffName, targetMergedIds);
      const widgetId = xadikSnap?.widgetId || 'default';
      persistMaxLastConfirmedAt(widgetId, getCalibratedNowIso());
      setSyncStatus(getXadikSyncStatusSnapshot(widgetId));
      setAllConvsById((prev) => {
        const next = new Map(prev);
        const cur = prev.get(targetId) || (serverUpdated ? prev.get(serverUpdated.id) : undefined);
        const bestTakenOverBy = pickPreferredStaffName(
          currentStaffName,
          cur?.takenOverBy,
          serverUpdated?.takenOverBy
        );
        const bestPic = serverUpdated ? resolveConversationProfilePicture(serverUpdated, cur) : cur?.profilePictureUrl;
        if (cur || serverUpdated) {
          const base = (cur || serverUpdated)!;
          next.set(targetId, {
            ...base,
            ...(serverUpdated || {}),
            ...(bestPic ? { profilePictureUrl: bestPic } : {}),
            takenOverBy: bestTakenOverBy || currentStaffName,
            humanTakeover: true,
            aiEnabled: false,
          });
        }
        return next;
      });
      showToast('ok', 'চ্যাটটি আপনার অধীনে নেওয়া হয়েছে — AI অটো-রিপ্লাই বন্ধ');
      window.setTimeout(() => composerTextareaRef.current?.focus(), 60);
      void loadList({ silent: true });
      void onRefreshOverview?.();
    } catch (err: any) {
      const status = Number(err?.status || 0);
      const safeMsg = sanitizeChatbotAuthErrorMessage(
        err?.message,
        'নিজে হ্যান্ডেল করা যায়নি — আবার চেষ্টা করুন'
      );
      showToast(
        'err',
        status > 0 && status !== 401
          ? `নিজে হ্যান্ডেল করা যায়নি (HTTP ${status}) — আবার চেষ্টা করুন`
          : safeMsg
      );
    } finally {
      handlerActionInFlightRef.current.delete(targetId);
      setHandlerActionPending((curr) => (curr?.convId === targetId ? null : curr));
    }
  };

  const handleReleaseToBot = async () => {
    if (!activeConv) return;
    setShowActionMenu(false);
    const targetId = activeConv.id;
    const targetMergedIds = activeConv.mergedIds;
    if (handlerActionInFlightRef.current.has(targetId)) return;

    if (targetId.startsWith('wa-')) {
      setWaThreadOverrides((prev) => ({
        ...prev,
        [targetId]: {
          ...(prev[targetId] || {}),
          humanTakeover: false,
          humanRequested: false,
          aiEnabled: true,
          takenOverBy: undefined,
          takenOverAt: undefined,
          aiResumeAt: null,
          lastStaffReplyAt: null,
        },
      }));
      showToast('ok', 'AI অটো-রিপ্লাই পুনরায় চালু করা হয়েছে');
      return;
    }

    handlerActionInFlightRef.current.add(targetId);
    setHandlerActionPending({ convId: targetId, targetMode: 'ai' });
    try {
      const serverUpdated = await releaseConversationToBot(targetId, targetMergedIds);
      const widgetId = xadikSnap?.widgetId || 'default';
      persistMaxLastConfirmedAt(widgetId, getCalibratedNowIso());
      setSyncStatus(getXadikSyncStatusSnapshot(widgetId));
      setAllConvsById((prev) => {
        const next = new Map(prev);
        const cur = prev.get(targetId) || (serverUpdated ? prev.get(serverUpdated.id) : undefined);
        const bestPic = serverUpdated ? resolveConversationProfilePicture(serverUpdated, cur) : cur?.profilePictureUrl;
        if (cur || serverUpdated) {
          const base = (cur || serverUpdated)!;
          next.set(targetId, {
            ...base,
            ...(serverUpdated || {}),
            ...(bestPic ? { profilePictureUrl: bestPic } : {}),
            humanTakeover: false,
            humanRequested: false,
            aiEnabled: true,
            takenOverBy: undefined,
            takenOverAt: undefined,
            aiResumeAt: null,
            lastStaffReplyAt: null,
          });
        }
        return next;
      });
      showToast('ok', 'AI অটো-রিপ্লাই পুনরায় চালু করা হয়েছে');
      void loadList({ silent: true });
      void onRefreshOverview?.();
    } catch (err: any) {
      const status = Number(err?.status || 0);
      const safeMsg = sanitizeChatbotAuthErrorMessage(
        err?.message,
        'AI চালু করা যায়নি — আবার চেষ্টা করুন'
      );
      showToast(
        'err',
        status > 0 && status !== 401
          ? `AI চালু করা যায়নি (HTTP ${status}) — আবার চেষ্টা করুন`
          : safeMsg
      );
    } finally {
      handlerActionInFlightRef.current.delete(targetId);
      setHandlerActionPending((curr) => (curr?.convId === targetId ? null : curr));
    }
  };

  const handleToggleBlockCustomer = async () => {
    if (!activeConv) return;
    setShowActionMenu(false);
    const nextBlocked = !(activeConv.customerBlocked || activeConv.isBlockedIp);
    await blockConversationCustomer(activeConv.id, nextBlocked);
    if (nextBlocked && activeConv.visitorIp && activeConv.visitorIp !== 'unknown' && activeConv.visitorIp !== 'browser') {
      await blockVisitorIpViaIpTab(activeConv.visitorIp, 'চ্যাট ইনবক্স থেকে ব্লক করা হয়েছে').catch(() => {});
      if (onBlockIp) {
        await onBlockIp(activeConv.visitorIp, 'চ্যাট ইনবক্স থেকে ব্লক করা হয়েছে').catch(() => {});
      }
    }
    setAllConvsById((prev) => {
      const cur = prev.get(activeConv.id);
      if (!cur) return prev;
      const next = new Map(prev);
      next.set(activeConv.id, { ...cur, customerBlocked: nextBlocked, isBlockedIp: nextBlocked });
      return next;
    });
    showToast('ok', nextBlocked ? 'কাস্টমার ব্লক করা হয়েছে' : 'কাস্টমার আনব্লক করা হয়েছে');
  };

  const handleDeleteActive = async () => {
    if (!confirmDeleteConv) return;
    const targetIds =
      confirmDeleteConv.mergedIds && confirmDeleteConv.mergedIds.length > 0
        ? confirmDeleteConv.mergedIds
        : [confirmDeleteConv.id];
    await Promise.allSettled(targetIds.map((id) => deleteSingleConversation(id)));
    setAllConvsById((prev) => {
      const next = new Map(prev);
      for (const id of targetIds) next.delete(id);
      next.delete(confirmDeleteConv.id);
      return next;
    });
    if (activeConvId === confirmDeleteConv.id || (activeConvId && targetIds.includes(activeConvId))) {
      setActiveConvId(null);
      setMobileShowThread(false);
    }
    setConfirmDeleteConv(null);
    showToast('ok', 'কথোপকথন মুছে ফেলা হয়েছে');
  };

  // Prompt 111 Comment Card Action Handlers
  const handleSendCommentPrivateReply = useCallback(
    async (conv: ChatBotConversation, message: string) => {
      const res = await sendCommentPrivateReplyApi({
        conversationId: conv.id,
        commentId: conv.commentId || conv.id,
        message,
      });
      const sentAt = res.sentAt || getCalibratedNowIso();
      const serverPatch: Partial<ChatBotConversation> = {
        ...(res.conversation || {}),
        privateReplySent: true,
        privateReplySentAt: sentAt,
        privateReplyBy: currentStaffName,
        privateReplyMessage: message,
        ...(res.privateReplyConversationId
          ? { privateReplyConversationId: res.privateReplyConversationId }
          : {}),
      };
      patchUnifiedCommentConversationState(conv.id, serverPatch);
      setAllConvsById((prev) => {
        const next = new Map(prev);
        const cur = prev.get(conv.id) || conv;
        const mergedMessages = dedupeConversationMessages([
          ...(cur.messages || []),
          ...(res.conversation?.messages || []),
          {
            id: `pr-${Date.now()}`,
            sender: 'staff',
            senderType: 'staff',
            staffName: currentStaffName,
            staffId: currentStaffId,
            text: message,
            timestamp: sentAt,
            isPrivateReply: true,
            replyVisibility: 'private',
          },
        ]);
        next.set(
          conv.id,
          applyPersistentReadState({
            ...cur,
            ...serverPatch,
            messages: mergedMessages,
          })
        );
        return next;
      });
      showToast('ok', 'প্রাইভেট রিপ্লাই পাঠানো হয়েছে');
    },
    [currentStaffName, currentStaffId, showToast]
  );

  const handleHideComment = useCallback(
    async (conv: ChatBotConversation) => {
      const res = await hideCommentApi({
        conversationId: conv.id,
        commentId: conv.commentId || conv.id,
      });
      const patch: Partial<ChatBotConversation> = {
        ...(res.conversation || {}),
        isHidden: true,
        hiddenAt: res.hiddenAt || getCalibratedNowIso(),
        hiddenBy: res.hiddenBy || currentStaffName,
      };
      patchUnifiedCommentConversationState(conv.id, patch);
      setAllConvsById((prev) => {
        const next = new Map(prev);
        const cur = prev.get(conv.id) || conv;
        next.set(conv.id, applyPersistentReadState({ ...cur, ...patch }));
        return next;
      });
      showToast('ok', 'কমেন্টটি Facebook পেজ থেকে লুকানো হয়েছে');
    },
    [currentStaffName, showToast]
  );

  const handleUnhideComment = useCallback(
    async (conv: ChatBotConversation) => {
      const res = await unhideCommentApi({
        conversationId: conv.id,
        commentId: conv.commentId || conv.id,
      });
      const patch: Partial<ChatBotConversation> = {
        ...(res.conversation || {}),
        isHidden: false,
        hiddenAt: undefined,
        hiddenBy: undefined,
      };
      patchUnifiedCommentConversationState(conv.id, patch);
      setAllConvsById((prev) => {
        const next = new Map(prev);
        const cur = prev.get(conv.id) || conv;
        next.set(conv.id, applyPersistentReadState({ ...cur, ...patch }));
        return next;
      });
      showToast('ok', 'কমেন্টটি আবার দেখানো হয়েছে');
    },
    [showToast]
  );

  const handleCreateOrderFromComment = useCallback(
    (conv: ChatBotConversation) => {
      if (creatingCommentOrderId === conv.id) return;
      setCreatingCommentOrderId(conv.id);
      const payload = buildCommentOrderPrefillPayload(conv, products);
      onCreateOrderFromChat?.(payload);
      window.setTimeout(() => {
        setCreatingCommentOrderId((cur) => (cur === conv.id ? null : cur));
      }, 1500);
    },
    [creatingCommentOrderId, products, onCreateOrderFromChat]
  );

  const handleRetryCommentOrderLink = useCallback(
    async (conv: ChatBotConversation) => {
      const orderId = String(conv.linkedOrderId || conv.orderId || '').trim();
      if (!orderId) return;
      try {
        await linkOrderToCommentApi({
          conversationId: conv.id,
          commentId: conv.commentId || conv.id,
          orderId,
          orderNumber: conv.linkedOrderNumber || orderId,
        });
        const patch: Partial<ChatBotConversation> = {
          linkedOrderId: orderId,
          linkedOrderNumber: conv.linkedOrderNumber || orderId,
          orderId,
          orderLinkFailed: false,
          orderLinkError: undefined,
        };
        patchUnifiedCommentConversationState(conv.id, patch);
        setAllConvsById((prev) => {
          const next = new Map(prev);
          const cur = prev.get(conv.id) || conv;
          next.set(conv.id, applyPersistentReadState({ ...cur, ...patch }));
          return next;
        });
        showToast('ok', 'অর্ডারটি কমেন্টের সাথে লিঙ্ক হয়েছে');
      } catch (err: any) {
        showToast('err', err?.message || 'অর্ডার লিঙ্ক করা যায়নি — আবার চেষ্টা করুন');
      }
    },
    [showToast]
  );

  const handleToggleCommentLike = useCallback(
    async (payload: {
      conversationId: string;
      commentId: string;
      nextLiked: boolean;
      messageId?: string;
    }): Promise<{ liked: boolean; likeCount?: number }> => {
      const res = await toggleCommentLikeApi({
        commentId: payload.commentId,
        liked: payload.nextLiked,
      });
      setAllConvsById((prev) => {
        const cur = prev.get(payload.conversationId);
        if (!cur) return prev;
        const next = new Map(prev);
        if (payload.messageId) {
          const updatedMessages = (cur.messages || []).map((m) =>
            m && m.id === payload.messageId
              ? {
                  ...m,
                  commentLikedByPage: res.liked,
                  likedByPage: res.liked,
                  pageLiked: res.liked,
                  ...(res.likeCount !== undefined
                    ? { commentLikeCount: res.likeCount, likeCount: res.likeCount }
                    : {}),
                }
              : m
          );
          next.set(
            payload.conversationId,
            applyPersistentReadState({ ...cur, messages: updatedMessages })
          );
        } else {
          const patch: Partial<ChatBotConversation> = {
            commentLikedByPage: res.liked,
            likedByPage: res.liked,
            pageLiked: res.liked,
            ...(res.likeCount !== undefined ? { commentLikeCount: res.likeCount } : {}),
          };
          patchUnifiedCommentConversationState(payload.conversationId, patch);
          next.set(
            payload.conversationId,
            applyPersistentReadState({ ...cur, ...patch })
          );
        }
        return next;
      });
      return {
        liked: res.liked,
        ...(res.likeCount !== undefined ? { likeCount: res.likeCount } : {}),
      };
    },
    []
  );

  const handleSendCommentPublicReply = useCallback(
    async (payload: {
      conversationId: string;
      commentId: string;
      parentCommentId?: string;
      text: string;
      imageUrl?: string;
    }): Promise<void> => {
      const res = await sendCommentPublicReplyApi({
        conversationId: payload.conversationId,
        commentId: payload.commentId,
        parentCommentId: payload.parentCommentId,
        text: payload.text,
        imageUrl: payload.imageUrl,
        staffName: currentStaffName,
        staffId: currentStaffId,
      });
      const replyMsg: ChatBotMessage = {
        id: res.messageId,
        sender: 'staff',
        senderType: 'staff',
        staffName: currentStaffName,
        staffId: currentStaffId,
        text: payload.text,
        ...(payload.imageUrl ? { imageUrl: payload.imageUrl } : {}),
        timestamp: res.timestamp,
        replyVisibility: 'public',
        isCommentReply: true,
        parentCommentId: payload.parentCommentId || payload.commentId,
      };
      setAllConvsById((prev) => {
        const cur = prev.get(payload.conversationId);
        if (!cur && !res.conversation) return prev;
        const base = res.conversation
          ? { ...(cur || res.conversation), ...res.conversation }
          : cur!;
        const mergedMessages = dedupeConversationMessages([
          ...(cur?.messages || []),
          ...(res.conversation?.messages || []),
          replyMsg,
        ]);
        const patch: Partial<ChatBotConversation> = {
          replyStatus: 'answered',
          updatedAt: res.timestamp || base.updatedAt,
        };
        patchUnifiedCommentConversationState(payload.conversationId, patch);
        const next = new Map(prev);
        next.set(
          payload.conversationId,
          applyPersistentReadState({
            ...base,
            ...patch,
            messages: mergedMessages,
          })
        );
        return next;
      });
      showToast('ok', 'পাবলিক উত্তর পাঠানো হয়েছে');
    },
    [currentStaffName, currentStaffId, showToast]
  );

  const handleOpenPrivateInboxConversation = useCallback(
    (targetConvId: string) => {
      if (!targetConvId) return;
      const target = allConversations.find(
        (c) => c.id === targetConvId || (c.mergedIds || []).includes(targetConvId)
      );
      const targetChannel = target ? resolveConversationChannel(target) : 'messenger';
      setActiveChannel(targetChannel === 'comments' ? 'messenger' : targetChannel);
      handleSelectFilter('all');
      setSearch('');
      setMobileShowCommentPost(false);
      setActiveConvId(target?.id || targetConvId);
      setMobileShowThread(true);
      if (!target) {
        void loadList({ silent: true });
      }
    },
    [allConversations, loadList, handleSelectFilter]
  );

  const filterTabs: Array<{ key: InboxFilterKey; label: string; count: number }> = useMemo(
    () =>
      INBOX_FILTER_CHIPS.map((chip) => ({
        key: chip.key,
        label: chip.labelBn,
        count: filterCounts[chip.key] ?? 0,
      })),
    [filterCounts]
  );

  const isCustomerBlocked = Boolean(activeConv?.customerBlocked || activeConv?.isBlockedIp);
  const isActiveWhatsApp = Boolean(
    activeConv && resolveConversationChannel(activeConv) === 'whatsapp'
  );
  const isWhatsAppBlockedByUnverified =
    isActiveWhatsApp && !waConnectionState.isMetaCloudActive;

  // Prompt 143: Keep composer lock state strictly synchronized with InboxThreadHandlerBanner
  const [composerClockTickMs, setComposerClockTickMs] = useState<number>(() => getCalibratedNowMs());
  useEffect(() => {
    setComposerClockTickMs(getCalibratedNowMs());
  }, [
    activeConv?.id,
    activeConv?.humanTakeover,
    activeConv?.aiResumeAt,
    activeConv?.lastStaffReplyAt,
    activeConv?.takenOverAt,
  ]);
  const activeConvCountdown = useMemo(
    () =>
      activeConv
        ? resolveAdminTakeoverCountdown(activeConv, autoHandoverConfig, composerClockTickMs, {
            aiGloballyEnabled,
          })
        : null,
    [activeConv, autoHandoverConfig, composerClockTickMs, aiGloballyEnabled]
  );
  useEffect(() => {
    if (
      !activeConv?.humanTakeover ||
      !activeConvCountdown?.hasCountdown ||
      activeConvCountdown?.expired
    ) {
      return;
    }
    const timer = window.setInterval(() => {
      setComposerClockTickMs(getCalibratedNowMs());
    }, 1000);
    return () => window.clearInterval(timer);
  }, [
    activeConv?.id,
    activeConv?.humanTakeover,
    activeConvCountdown?.hasCountdown,
    activeConvCountdown?.expired,
  ]);
  const isActiveConvHumanMode = Boolean(
    activeConv && activeConv.humanTakeover && !activeConvCountdown?.expired
  );
  const isAiActiveLocked = Boolean(activeConv && !isActiveConvHumanMode);
  const isComposerLocked = isWhatsAppBlockedByUnverified || isAiActiveLocked;

  // Ensure popovers cannot remain open when conversation locks into AI mode
  useEffect(() => {
    if (isAiActiveLocked) {
      setShowEmojiPicker(false);
      setShowProductPicker(false);
    }
  }, [isAiActiveLocked]);

  // Slash (/) quick reply popover derivation
  const slashQuery = extractSlashQuickReplyQuery(staffReplyText);
  const isSlashPickerOpen =
    slashQuery !== null &&
    slashDismissedValue !== staffReplyText &&
    !isComposerLocked;
  const activeQuickRepliesTotal = useMemo(
    () => (effectiveQuickReplies || []).filter((r) => r && r.active !== false).length,
    [effectiveQuickReplies]
  );
  const filteredQuickReplies = useMemo(
    () =>
      isSlashPickerOpen && slashQuery !== null
        ? filterQuickReplies(effectiveQuickReplies, slashQuery)
        : [],
    [isSlashPickerOpen, effectiveQuickReplies, slashQuery]
  );

  useEffect(() => {
    setHighlightedQrIdx(0);
  }, [slashQuery]);

  const insertQuickReply = useCallback(
    (item: ChatBotQuickReply) => {
      if (isComposerLocked) return;
      const expanded = resolveQuickReplyPlaceholders(item.message, {
        conv: activeConv,
        orders,
        siteSettings,
      });
      setStaffReplyText(expanded);
      if (activeConv?.id) draftsByConvIdRef.current[activeConv.id] = expanded;
      setSlashDismissedValue(null);
      setShowEmojiPicker(false);
      window.requestAnimationFrame(() => {
        const el = composerTextareaRef.current;
        if (!el) return;
        el.focus();
        el.style.height = 'auto';
        el.style.height = `${Math.min(el.scrollHeight, 112)}px`;
        const len = expanded.length;
        el.setSelectionRange(len, len);
      });
    },
    [activeConv, orders, siteSettings, isComposerLocked]
  );

  const handleComposerTextChange = (val: string) => {
    if (isComposerLocked) return;
    setStaffReplyText(val);
    if (activeConv?.id) {
      draftsByConvIdRef.current[activeConv.id] = val;
      void sendStaffTypingSignal({
        conversationId: activeConv.id,
        isTyping: Boolean(val.trim()),
        staffName: currentStaffName,
      });
    }
    if (slashDismissedValue !== null) {
      setSlashDismissedValue(null);
    }
    const el = composerTextareaRef.current;
    if (el) {
      el.style.height = 'auto';
      el.style.height = `${Math.min(el.scrollHeight, 112)}px`;
    }
  };

  const handleComposerKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (isComposerLocked) {
      e.preventDefault();
      return;
    }
    if (isSlashPickerOpen) {
      if (e.key === 'Escape') {
        e.preventDefault();
        setSlashDismissedValue(staffReplyText);
        return;
      }
      if (filteredQuickReplies.length > 0) {
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          setHighlightedQrIdx((idx) => (idx + 1) % filteredQuickReplies.length);
          return;
        }
        if (e.key === 'ArrowUp') {
          e.preventDefault();
          setHighlightedQrIdx(
            (idx) => (idx - 1 + filteredQuickReplies.length) % filteredQuickReplies.length
          );
          return;
        }
        if (e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) {
          e.preventDefault();
          const chosen = filteredQuickReplies[highlightedQrIdx] || filteredQuickReplies[0];
          if (chosen) insertQuickReply(chosen);
          return;
        }
      }
    }
    if (e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      if (canSend) {
        void submitComposerReply();
      }
    }
  };

  const trimmedReply = staffReplyText.trim();
  const isOnlyBareSlash = trimmedReply === '/';
  const canSend =
    Boolean((trimmedReply && !isOnlyBareSlash) || attachedImage) &&
    !sendingReply &&
    !isComposerLocked;

  return (
    <div className="space-y-3">
      {notice && (
        <div
          role="status"
          className={`px-3.5 py-2.5 rounded-xl border text-xs font-medium flex items-center justify-between gap-2 ${
            notice.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-700'
          }`}
        >
          <span>{notice.text}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="opacity-70 hover:opacity-100 cursor-pointer"
            aria-label="বন্ধ করুন"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Sync runs silently in background; visible sync bar removed for clean inbox */}

      {/* Two-Pane Full-Height Inbox (no third pane!) */}
      <div
        className={`flex gap-3 sm:gap-4 ${
          fullHeightMode
            ? 'h-[calc(100dvh-146px)] md:h-[calc(100dvh-104px)] lg:h-[calc(100dvh-96px)] min-h-[520px] max-h-none'
            : 'h-[calc(100dvh-225px)] min-h-[480px] max-h-[800px]'
        }`}
      >
        {/* LEFT PANE: Conversation List or Post-First Comment List (~360px on desktop) */}
        <section
          aria-label={isCommentsView ? 'Facebook পোস্ট তালিকা' : 'চ্যাট তালিকা'}
          className={`${
            (isCommentsView ? mobileShowCommentPost : mobileShowThread) ? 'hidden lg:flex' : 'flex'
          } flex-col w-full lg:w-[360px] shrink-0 rounded-2xl bg-white dark:bg-slate-900 border border-[#E5EAF1] dark:border-slate-800 shadow-[0_1px_2px_rgba(15,23,42,0.03)] overflow-hidden`}
        >
          {/* Coherent Sticky Inbox Header / Search / Channels / Sort & Filter Block */}
          <div
            data-testid="inbox-sticky-header"
            data-scrolled={isInboxListScrolled ? 'true' : 'false'}
            className={`shrink-0 bg-white dark:bg-slate-900 z-10 transition-shadow duration-200 motion-reduce:transition-none border-b ${
              isInboxListScrolled
                ? 'border-[#E2E8F0] dark:border-slate-700 shadow-[0_6px_16px_-6px_rgba(15,23,42,0.10)] dark:shadow-[0_6px_16px_-6px_rgba(0,0,0,0.45)]'
                : 'border-[#EEF2F7] dark:border-slate-800'
            }`}
          >
            {/* Row 1: Bold title + count pill beside it, sound + refresh icons right (no second line) */}
            <div className="px-3.5 pt-2.5 pb-1.5 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <h2
                  data-no-translate="true"
                  className="text-[17px] font-bold text-[#0F172A] dark:text-white leading-none truncate"
                >
                  {isCommentsView ? 'Facebook কমেন্ট' : 'ইনবক্স'}
                </h2>
                <span
                  data-testid="inbox-header-count-pill"
                  data-no-translate="true"
                  className="px-2 py-0.5 rounded-full bg-[#F1F5F9] dark:bg-slate-800 text-[11.5px] font-bold text-[#334155] dark:text-slate-200 leading-none tabular-nums shrink-0"
                >
                  {isCommentsView
                    ? toBanglaDigits(commentPostGroupsAll.length)
                    : toBanglaDigits(channelCounts.total.all)}
                </span>
                <span
                  data-testid="inbox-live-indicator"
                  data-live-state={liveIndicator.state}
                  data-no-translate="true"
                  title={liveIndicator.detail}
                  className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10.5px] font-semibold leading-none shrink-0 border ${
                    liveIndicator.state === 'live'
                      ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200/80 dark:border-emerald-800/60'
                      : 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border-amber-200/80 dark:border-amber-800/60'
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                      liveIndicator.state === 'live'
                        ? 'bg-emerald-500'
                        : 'bg-amber-500 animate-pulse'
                    }`}
                  />
                  <span className="whitespace-nowrap">{liveIndicator.label}</span>
                </span>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={handleToggleStaffSound}
                  aria-pressed={staffSoundEnabled}
                  data-testid="admin-chat-sound-toggle"
                  title={
                    staffSoundEnabled
                      ? 'মেসেজ সাউন্ড: চালু (আপনার জন্য)'
                      : 'মেসেজ সাউন্ড: বন্ধ (আপনার জন্য)'
                  }
                  aria-label={
                    staffSoundEnabled
                      ? 'নতুন মেসেজ সাউন্ড বন্ধ করুন'
                      : 'নতুন মেসেজ সাউন্ড চালু করুন'
                  }
                  className={`w-8 h-8 rounded-lg border flex items-center justify-center cursor-pointer transition-colors motion-reduce:transition-none shrink-0 ${
                    staffSoundEnabled
                      ? 'border-[#0F766E]/30 bg-[#F0FDFA] dark:bg-teal-950/30 text-[#0F766E] dark:text-teal-300 hover:bg-[#CCFBF1]/60'
                      : 'border-[#E5EAF1] dark:border-slate-700 bg-white dark:bg-slate-800 text-[#94A3B8] dark:text-slate-400 hover:bg-[#F8FAFC] dark:hover:bg-slate-700'
                  }`}
                >
                  {staffSoundEnabled ? (
                    <Volume2 className="w-4 h-4" strokeWidth={1.85} />
                  ) : (
                    <VolumeX className="w-4 h-4" strokeWidth={1.85} />
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => void loadList({ forceFresh: true })}
                  title={
                    freshnessNotice.show && freshnessNotice.tone === 'warning'
                      ? freshnessNotice.text
                      : 'রিফ্রেশ'
                  }
                  aria-label="রিফ্রেশ করুন"
                  className="relative w-8 h-8 rounded-lg border border-[#E5EAF1] dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-[#F8FAFC] dark:hover:bg-slate-700 text-[#475569] dark:text-slate-300 flex items-center justify-center cursor-pointer transition-colors motion-reduce:transition-none shrink-0"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} strokeWidth={1.9} />
                  {freshnessNotice.show && freshnessNotice.tone === 'warning' && (
                    <span
                      aria-hidden="true"
                      className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-amber-500 ring-2 ring-white dark:ring-slate-900"
                    />
                  )}
                </button>

                {onOpenBotManagement && (
                  <button
                    type="button"
                    onClick={onOpenBotManagement}
                    data-testid="inbox-open-bot-management-btn"
                    title={
                      typeof unansweredTruthCount === 'number' && unansweredTruthCount > 0
                        ? `বট ব্যবস্থাপনা (${toBanglaDigits(unansweredTruthCount)}টি উত্তর হয়নি)`
                        : 'বট ব্যবস্থাপনা'
                    }
                    aria-label={
                      typeof unansweredTruthCount === 'number' && unansweredTruthCount > 0
                        ? `বট ব্যবস্থাপনা — ${toBanglaDigits(unansweredTruthCount)}টি উত্তর হয়নি`
                        : 'বট ব্যবস্থাপনা'
                    }
                    className="relative h-8 px-2.5 rounded-lg border border-[#E5EAF1] dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-[#F8FAFC] dark:hover:bg-slate-700 hover:border-[#0F766E]/40 text-[#334155] dark:text-slate-200 hover:text-[#0F766E] dark:hover:text-teal-300 inline-flex items-center gap-1.5 cursor-pointer transition-colors motion-reduce:transition-none shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/40"
                  >
                    <Settings className="w-3.5 h-3.5 shrink-0" strokeWidth={1.9} />
                    <span className="text-[11.5px] font-semibold whitespace-nowrap leading-none">
                      বট ব্যবস্থাপনা
                    </span>
                    {typeof unansweredTruthCount === 'number' && unansweredTruthCount > 0 && (
                      <span
                        data-testid="inbox-bot-management-badge"
                        data-no-translate="true"
                        className="absolute -top-1.5 -right-1.5 min-w-[17px] h-[17px] px-1 rounded-full bg-[#EA580C] text-white text-[10px] font-bold leading-none tabular-nums inline-flex items-center justify-center ring-2 ring-white dark:ring-slate-900"
                      >
                        {unansweredTruthCount > 99 ? '৯৯+' : toBanglaDigits(unansweredTruthCount)}
                      </span>
                    )}
                  </button>
                )}
              </div>
            </div>

            {/* Row 2: Full-width rounded search field */}
            <div className="px-3.5 pb-2">
              <div className="relative w-full">
                <Search className="w-3.5 h-3.5 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  data-testid="inbox-search-input"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={
                    isCommentsView
                      ? 'পোস্ট বা কমেন্ট খুঁজুন...'
                      : 'কাস্টমার, ফোন বা মেসেজ খুঁজুন...'
                  }
                  className="w-full h-9 pl-8.5 pr-8 rounded-xl border border-[#E5EAF1] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 text-[13px] text-[#0F172A] dark:text-white placeholder:text-[#94A3B8] focus:outline-none focus:bg-white dark:focus:bg-slate-900 focus:border-[#0F766E]/45 focus:ring-2 focus:ring-[#0F766E]/10 transition-colors motion-reduce:transition-none"
                />
                {search && (
                  <button
                    type="button"
                    onClick={() => setSearch('')}
                    aria-label="খোঁজা মুছুন"
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 w-6 h-6 rounded-full inline-flex items-center justify-center text-[#94A3B8] hover:text-[#334155] dark:hover:text-white cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            {/* Row 3: Channel icon buttons + labelled কমেন্ট button (wraps cleanly on 360px) */}
            <div className="px-3.5 pb-2">
              <div
                data-testid="chat-message-channel-row"
                className="flex flex-wrap items-center gap-1.5"
              >
                {visibleChannelKeys.map((chKey) => {
                  const isChActive = activeChannel === chKey;
                  const isCommentBtn = chKey === 'comments';
                  const chUnread = channelCounts.unread[chKey] || 0;
                  const labelText = `${CHANNEL_META[chKey].labelBn}${
                    chUnread > 0 ? ` · ${toBanglaDigits(chUnread)}টি অপঠিত` : ''
                  }`;
                  return (
                    <button
                      key={chKey}
                      type="button"
                      data-testid={`chat-channel-filter-${chKey}`}
                      aria-pressed={isChActive}
                      aria-label={labelText}
                      title={labelText}
                      onClick={() => handleSelectChannel(chKey)}
                      className={`relative h-9 rounded-xl border inline-flex items-center justify-center transition-colors motion-reduce:transition-none cursor-pointer shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/40 ${
                        isCommentBtn ? 'px-2.5 gap-1.5' : 'w-9'
                      } ${
                        isChActive
                          ? 'bg-[#0F766E] text-white border-[#0F766E] shadow-xs'
                          : 'bg-white dark:bg-slate-900 text-[#64748B] dark:text-slate-300 border-[#E5EAF1] dark:border-slate-700 hover:bg-[#F8FAFC] dark:hover:bg-slate-800/70'
                      }`}
                    >
                      <ChannelBadgeIcon
                        channel={chKey}
                        className="w-[17px] h-[17px] shrink-0"
                        monochrome={isChActive}
                      />
                      {isCommentBtn && (
                        <span className="text-[11.5px] font-semibold whitespace-nowrap leading-none">
                          কমেন্ট
                        </span>
                      )}
                      {activeChannelCounts[chKey] > 0 && chKey !== 'comments' && (
                        <span
                          data-testid={`chat-channel-active-${chKey}`}
                          aria-label={`${toBanglaDigits(activeChannelCounts[chKey])} জন সক্রিয়`}
                          title={`${toBanglaDigits(activeChannelCounts[chKey])} জন সক্রিয়`}
                          className="absolute -top-0.5 -left-0.5 w-2.5 h-2.5 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-slate-900"
                        />
                      )}
                      {chUnread > 0 && (
                        <span
                          data-testid={`chat-channel-unread-${chKey}`}
                          className="absolute -top-1 -right-1 min-w-[15px] h-[15px] px-1 rounded-full bg-rose-500 text-white text-[9px] font-bold inline-flex items-center justify-center leading-none tabular-nums ring-2 ring-white dark:ring-slate-900"
                        >
                          {toBanglaDigits(chUnread)}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Row 4: Fully visible wrapped status chips (desktop + 360px) + non-overlapping sort button */}
            {!isCommentsView && (
              <div className="px-3.5 pb-2 flex items-start gap-1.5">
                <div
                  data-testid="inbox-filter-chips-row"
                  role="tablist"
                  aria-label="ইনবক্স স্ট্যাটাস"
                  className="flex-1 min-w-0 flex flex-wrap items-center gap-1 py-0.5"
                >
                  {filterTabs.map((tab) => {
                    const isActive = activeFilter === tab.key;
                    const isMutedZero = tab.count === 0 && !isActive;
                    return (
                      <button
                        key={tab.key}
                        type="button"
                        role="tab"
                        aria-selected={isActive}
                        data-testid={`chat-filter-${tab.key}`}
                        onClick={() => handleSelectFilter(tab.key)}
                        className={`h-7 px-2 rounded-full text-[11px] whitespace-nowrap shrink-0 inline-flex items-center gap-1 transition-colors motion-reduce:transition-none cursor-pointer tabular-nums focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/35 ${
                          isActive
                            ? 'bg-[#0F172A] dark:bg-white text-white dark:text-slate-900 font-semibold shadow-2xs'
                            : isMutedZero
                              ? 'bg-transparent text-[#94A3B8] dark:text-slate-500 hover:bg-[#F1F5F9] dark:hover:bg-slate-800/70 font-medium'
                              : 'bg-[#F8FAFC] dark:bg-slate-800/60 text-[#334155] dark:text-slate-200 hover:bg-[#EEF2F7] dark:hover:bg-slate-800 font-medium'
                        }`}
                      >
                        <span>{tab.label}</span>
                        <span
                          className={`text-[10.5px] leading-none ${
                            isActive
                              ? 'opacity-80'
                              : isMutedZero
                                ? 'text-[#CBD5E1] dark:text-slate-600'
                                : 'text-[#64748B] dark:text-slate-400'
                          }`}
                        >
                          {toBanglaDigits(tab.count)}
                        </span>
                      </button>
                    );
                  })}
                </div>
                <div className="pt-0.5 shrink-0">
                  <InboxSortControl value={activeSort} onChange={handleSelectSort} />
                </div>
              </div>
            )}
          </div>

          {/* Independently Scrollable List: Post-first list for কমেন্ট, Conversation rows for messages */}
          <div
            onScroll={(e) => {
              const nextScrolled = e.currentTarget.scrollTop > 4;
              setIsInboxListScrolled((prev) => (prev === nextScrolled ? prev : nextScrolled));
            }}
            className={`flex-1 min-h-0 overflow-y-auto admin-sidebar-scroll ${
              isCommentsView
                ? 'p-2.5 space-y-2 bg-[#FAFBFD] dark:bg-slate-950/30'
                : 'bg-white dark:bg-slate-900'
            }`}
          >
            {isCommentsView ? (
              loading && commentPostGroupsAll.length === 0 ? (
                <div className="py-16 flex flex-col items-center justify-center gap-2 text-xs text-[#64748B]">
                  <Loader2 className="w-5 h-5 animate-spin text-amber-600" />
                  <span>পোস্ট ও কমেন্ট লোড হচ্ছে...</span>
                </div>
              ) : filteredCommentPostGroups.length === 0 ? (
                <div className="py-16 px-6 text-center space-y-2">
                  <MessageSquareText className="w-8 h-8 mx-auto text-[#CBD5E1]" strokeWidth={1.5} />
                  <p className="text-[13px] font-semibold text-[#334155] dark:text-slate-300">
                    {search.trim() ? 'খোঁজ অনুযায়ী কোনো পোস্ট মেলেনি' : 'এখনো কোনো কমেন্ট আসেনি'}
                  </p>
                  <p className="text-[12px] text-[#64748B] dark:text-slate-500">
                    Facebook পোস্টে নতুন কমেন্ট এলে পোস্ট অনুযায়ী এখানে সাজানো দেখা যাবে।
                  </p>
                </div>
              ) : (
                filteredCommentPostGroups.map((group) => {
                  const isSelected = selectedPostGroup?.groupKey === group.groupKey;
                  const latestTimeLabel = group.latestActivityMs
                    ? formatRelativeBanglaTime(new Date(group.latestActivityMs).toISOString())
                    : '';
                  const displayCount = group.visibleCommentCount;
                  return (
                    <button
                      key={group.groupKey}
                      type="button"
                      data-testid={`comment-post-item-${group.groupKey}`}
                      data-no-translate="true"
                      onClick={() => {
                        setSelectedCommentPostKey(group.groupKey);
                        setHighlightCommentId(null);
                        setMobileShowCommentPost(true);
                      }}
                      className={`w-full text-left p-3 rounded-xl transition-all cursor-pointer flex items-start gap-3 border font-['Hind_Siliguri','Plus_Jakarta_Sans',system-ui,sans-serif] [letter-spacing:0] ${
                        isSelected
                          ? 'bg-amber-50/70 dark:bg-amber-950/30 border-amber-300 dark:border-amber-700/70 border-l-[3px] border-l-amber-500 shadow-[0_2px_10px_rgba(217,119,6,0.08)]'
                          : 'bg-white dark:bg-slate-900 border-[#E5EAF1] dark:border-slate-800 hover:border-amber-300/70 hover:bg-amber-50/20 dark:hover:bg-slate-800/70'
                      }`}
                    >
                      <CommentPostThumbnail
                        url={group.postImageUrl}
                        title={group.postTitle}
                        authorName={group.postAuthorName || siteSettings?.siteName}
                        isUnknownPost={group.isUnknownPost}
                      />

                      <div className="flex-1 min-w-0 space-y-1.5">
                        <div className="flex items-start justify-between gap-2">
                          <h3 className="text-[14px] font-semibold text-[#0F172A] dark:text-white leading-[1.45] line-clamp-2 break-words">
                            {group.postTitle}
                          </h3>
                          {latestTimeLabel && (
                            <span className="text-[11.5px] text-[#64748B] dark:text-slate-400 shrink-0 tabular-nums mt-0.5">
                              {latestTimeLabel}
                            </span>
                          )}
                        </div>

                        {group.postStats.hasAny && (
                          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[12px] text-[#475569] dark:text-slate-300 tabular-nums leading-[1.4]">
                            {group.postStats.likeCount !== undefined && (
                              <span className="inline-flex items-center gap-1">
                                <ThumbsUp className="w-3 h-3 text-[#64748B] dark:text-slate-400 shrink-0" strokeWidth={1.9} aria-hidden="true" />
                                <span>লাইক {toBanglaDigits(group.postStats.likeCount)}</span>
                              </span>
                            )}
                            {group.postStats.commentCount !== undefined && (
                              <span className="inline-flex items-center gap-1">
                                <MessageSquare className="w-3 h-3 text-[#64748B] dark:text-slate-400 shrink-0" strokeWidth={1.9} aria-hidden="true" />
                                <span>কমেন্ট {toBanglaDigits(group.postStats.commentCount)}</span>
                              </span>
                            )}
                            {group.postStats.shareCount !== undefined && (
                              <span className="inline-flex items-center gap-1">
                                <Share2 className="w-3 h-3 text-[#64748B] dark:text-slate-400 shrink-0" strokeWidth={1.9} aria-hidden="true" />
                                <span>শেয়ার {toBanglaDigits(group.postStats.shareCount)}</span>
                              </span>
                            )}
                          </div>
                        )}

                        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-[#F1F5F9] dark:bg-slate-800 text-[11.5px] font-medium text-[#334155] dark:text-slate-300 tabular-nums">
                            এই পোস্টে {toBanglaDigits(displayCount)}টি কমেন্ট
                          </span>
                          {group.unansweredCount > 0 && (
                            <span
                              data-testid={`comment-post-unanswered-${group.groupKey}`}
                              className="inline-flex items-center px-2 py-0.5 rounded-full bg-[#FFF7ED] dark:bg-orange-950/60 border border-[#FED7AA] dark:border-orange-900/60 text-[11.5px] font-semibold text-[#C2410C] dark:text-orange-300 tabular-nums"
                            >
                              উত্তর বাকি {toBanglaDigits(group.unansweredCount)}টি
                            </span>
                          )}
                          {group.hiddenCount > 0 && displayCount === 0 && (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-[11.5px] font-medium text-[#64748B] dark:text-slate-400 tabular-nums">
                              লুকানো {toBanglaDigits(group.hiddenCount)}টি
                            </span>
                          )}
                        </div>
                      </div>

                      <ChevronRight
                        className={`w-4 h-4 shrink-0 mt-1 transition-colors ${
                          isSelected ? 'text-amber-600 dark:text-amber-400' : 'text-[#CBD5E1]'
                        }`}
                      />
                    </button>
                  );
                })
              )
            ) : loading && visibleItems.length === 0 ? (
              <div className="py-16 flex flex-col items-center justify-center gap-2 text-xs text-[#64748B]">
                <Loader2 className="w-5 h-5 animate-spin text-[#B23A55]" />
                <span>কথোপকথন লোড হচ্ছে...</span>
              </div>
            ) : visibleItems.length === 0 ? (
              (() => {
                const emptyState = getInboxEmptyStateContent({
                  filter: activeFilter,
                  search,
                  channelLabelBn: CHANNEL_META[activeChannel].labelBn,
                });
                return (
                  <div
                    data-testid="inbox-empty-state"
                    className="py-14 px-5 text-center space-y-2.5"
                  >
                    <MessageSquare className="w-8 h-8 mx-auto text-[#CBD5E1] dark:text-slate-600" strokeWidth={1.5} />
                    <p className="text-[13px] font-semibold text-[#334155] dark:text-slate-200">
                      {emptyState.title}
                    </p>
                    <p className="text-[12px] text-[#64748B] dark:text-slate-400">
                      {emptyState.subtitle}
                    </p>
                    {emptyState.showReset && (
                      <button
                        type="button"
                        data-testid="inbox-clear-filters-btn"
                        onClick={handleResetInboxFilters}
                        className="mt-1 inline-flex items-center justify-center min-h-[36px] px-3.5 rounded-xl border border-[#E5EAF1] dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-[#F8FAFC] dark:hover:bg-slate-800 text-[12px] font-semibold text-[#0F172A] dark:text-white transition-colors cursor-pointer"
                      >
                        ফিল্টার মুছুন
                      </button>
                    )}
                  </div>
                );
              })()
            ) : (
              visibleItems.map((conv) => (
                <InboxConversationRow
                  key={conv.id}
                  conv={conv}
                  isSelected={activeConv?.id === conv.id}
                  isRecentlyUpdated={recentlyUpdatedIds.has(conv.id)}
                  isCustomerTyping={isTypingSignalActive(conv, 'customer', typingNowMs)}
                  onSelect={handleSelectConversation}
                />
              ))
            )}
          </div>
        </section>

        {/* RIGHT PANE: Post-First Comment Workspace (when কমেন্ট active) OR Message Thread */}
        <section
          aria-label={isCommentsView ? 'পোস্টের কমেন্টসমূহ' : 'মেসেজ থ্রেড'}
          className={`${
            (isCommentsView ? mobileShowCommentPost : mobileShowThread) ? 'flex' : 'hidden lg:flex'
          } flex-col flex-1 min-w-0 rounded-2xl bg-white dark:bg-slate-900 border border-[#E5EAF1] dark:border-slate-800 shadow-[0_1px_2px_rgba(15,23,42,0.03)] overflow-hidden`}
        >
          {isCommentsView ? (
            selectedPostGroup ? (
              <CommentPostView
                key={selectedPostGroup.groupKey}
                postGroup={selectedPostGroup}
                orders={orders}
                siteSettings={siteSettings}
                staffList={staffList}
                currentStaff={currentStaff}
                quickReplies={effectiveQuickReplies}
                canReply={canReplyToComments}
                showHiddenInAll={false}
                statusFilter={commentStatusFilter}
                onChangeStatusFilter={setCommentStatusFilter}
                sortKey={commentSortKey}
                onChangeSortKey={setCommentSortKey}
                postSearch={commentPostSearch}
                onChangePostSearch={setCommentPostSearch}
                highlightCommentId={highlightCommentId}
                onClearHighlight={() => setHighlightCommentId(null)}
                onBackToPostList={() => setMobileShowCommentPost(false)}
                onOpenQuickReplySettings={onOpenQuickReplySettings}
                onToggleCommentLike={handleToggleCommentLike}
                onSendPublicReply={handleSendCommentPublicReply}
                onSendPrivateReply={handleSendCommentPrivateReply}
                onHideComment={handleHideComment}
                onUnhideComment={handleUnhideComment}
                onCreateOrderFromComment={handleCreateOrderFromComment}
                creatingOrderId={creatingCommentOrderId}
                onViewOrder={onViewOrder}
                onRetryOrderLink={handleRetryCommentOrderLink}
                onOpenInboxConversation={handleOpenPrivateInboxConversation}
              />
            ) : (
              <div
                data-testid="comment-empty-post-state"
                className="flex-1 flex flex-col items-center justify-center p-8 text-center"
              >
                <div className="w-12 h-12 rounded-2xl bg-amber-50 dark:bg-amber-950/40 flex items-center justify-center text-amber-500 mb-3">
                  <MessageSquareText className="w-6 h-6" strokeWidth={1.6} />
                </div>
                <p className="text-[14px] font-semibold text-[#334155] dark:text-slate-200">
                  {filteredCommentPostGroups.length === 0
                    ? search.trim()
                      ? 'খোঁজ অনুযায়ী কোনো পোস্ট মেলেনি'
                      : 'এখনো কোনো কমেন্ট আসেনি'
                    : 'একটি পোস্ট নির্বাচন করুন'}
                </p>
                <p className="text-[12.5px] text-[#64748B] dark:text-slate-400 mt-1">
                  {filteredCommentPostGroups.length === 0
                    ? 'Facebook পোস্টে নতুন কমেন্ট এলে এখানে পোস্ট অনুযায়ী সব কমেন্ট একসাথে দেখবেন।'
                    : 'বাম পাশ থেকে যেকোনো পোস্ট বেছে নিয়ে তার সব কমেন্ট একসাথে দেখুন ও উত্তর দিন।'}
                </p>
              </div>
            )
          ) : !activeConv ? (
            <div data-testid="chat-empty-thread-state" className="flex-1 flex flex-col items-center justify-center p-8 text-center">
              <div className="w-12 h-12 rounded-2xl bg-[#F4F6FA] dark:bg-slate-800 flex items-center justify-center text-[#94A3B8] mb-3">
                <MessageSquare className="w-6 h-6" strokeWidth={1.6} />
              </div>
              <p className="text-[14px] font-semibold text-[#334155] dark:text-slate-200">
                {visibleItems.length === 0 ? 'কোনো কথোপকথন নেই' : 'একটি কথোপকথন নির্বাচন করুন'}
              </p>
              <p className="text-[12.5px] text-[#64748B] dark:text-slate-400 mt-1">
                {visibleItems.length === 0
                  ? activeChannel === 'whatsapp'
                    ? 'WhatsApp চ্যানেলে এখনো কোনো কথোপকথন নেই।'
                    : 'এই ফিল্টারে কোনো কথোপকথন পাওয়া যায়নি।'
                  : 'বাম পাশের তালিকা থেকে যেকোনো আইটেম খুলে বিস্তারিত দেখুন।'}
              </p>
            </div>
          ) : (
            <>
              {/* Message Header — Icon-only channel overlapping avatar corner, zero channel text */}
              <div className="px-3.5 sm:px-5 py-3 border-b border-[#EEF2F7] dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center justify-between gap-2.5 shrink-0">
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <button
                    type="button"
                    onClick={() => setMobileShowThread(false)}
                    className="lg:hidden w-8 h-8 rounded-full bg-[#F4F6FA] dark:bg-slate-800 hover:bg-[#E9EEF5] dark:hover:bg-slate-700 flex items-center justify-center text-[#334155] dark:text-slate-200 shrink-0 cursor-pointer transition-colors"
                    aria-label="তালিকায় ফিরুন"
                  >
                    <ArrowLeft className="w-4 h-4" />
                  </button>

                  {(() => {
                    const headerPresence = resolveCustomerPresence(activeConv);
                    return (
                      <CustomerAvatar
                        conversation={activeConv}
                        displayName={resolveCustomerDisplayName(activeConv)}
                        size="md"
                        showChannelBadge={true}
                        badgeTestId="chat-header-channel-badge"
                        active={headerPresence.isActive}
                        activeTooltip={headerPresence.tooltipBn}
                        loading="eager"
                      />
                    );
                  })()}

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 min-w-0">
                      <h3
                        data-no-translate="true"
                        className="font-['Hind_Siliguri','Plus_Jakarta_Sans',system-ui,sans-serif] text-[15px] font-semibold text-[#0F172A] dark:text-white leading-snug truncate"
                      >
                        {resolveCustomerDisplayName(activeConv)}
                      </h3>
                    </div>

                    {(() => {
                      const presenceText = resolveThreadHeaderPresenceText(activeConv, presenceNowMs);
                      if (!presenceText) return null;
                      const isActiveNow = presenceText === 'সক্রিয় এখন';
                      return (
                        <div
                          data-testid="chat-header-presence-line"
                          data-no-translate="true"
                          className="flex items-center gap-1.5 mt-0.5 text-[11.5px] leading-tight"
                        >
                          {isActiveNow && (
                            <span
                              aria-hidden="true"
                              className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0"
                            />
                          )}
                          <span
                            className={
                              isActiveNow
                                ? 'font-semibold text-emerald-700 dark:text-emerald-400'
                                : 'font-normal text-[#64748B] dark:text-slate-400'
                            }
                          >
                            {presenceText}
                          </span>
                        </div>
                      );
                    })()}

                    {(() => {
                      const headerCh = resolveConversationChannel(activeConv);
                      const rawPhone = String(activeConv.customerPhone || '').trim();
                      const showPhone =
                        Boolean(rawPhone) &&
                        rawPhone !== 'ভিজিটর' &&
                        rawPhone.toLowerCase() !== 'unknown';
                      const rawIp = String(activeConv.visitorIp || '').trim();
                      const showIp =
                        headerCh === 'website' &&
                        Boolean(rawIp) &&
                        rawIp.toLowerCase() !== 'unknown' &&
                        rawIp.toLowerCase() !== 'browser';
                      if (!showPhone && !showIp) return null;
                      return (
                        <div
                          data-testid="chat-header-meta-line"
                          data-no-translate="true"
                          className="flex items-center gap-1.5 mt-0.5 min-w-0 max-w-full overflow-hidden"
                        >
                          {showPhone && (
                            <button
                              type="button"
                              onClick={() => handleCopyPhone(rawPhone)}
                              data-testid="chat-header-copy-phone"
                              aria-label="নম্বর কপি করুন"
                              title="ক্লিক করে নম্বর কপি করুন"
                              className="group inline-flex items-center gap-1 shrink-0 whitespace-nowrap font-['Plus_Jakarta_Sans','Hind_Siliguri',system-ui,sans-serif] text-[12px] font-medium text-[#475569] dark:text-slate-300 hover:text-[#EA580C] dark:hover:text-orange-300 tabular-nums transition-colors cursor-pointer rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-[#EA580C]/40"
                            >
                              <span>{rawPhone}</span>
                              {copiedPhone ? (
                                <Check className="w-3 h-3 text-emerald-600 dark:text-emerald-400 shrink-0" />
                              ) : (
                                <Copy className="w-2.5 h-2.5 text-[#94A3B8] group-hover:text-[#EA580C] dark:group-hover:text-orange-300 shrink-0 transition-colors" />
                              )}
                            </button>
                          )}
                          {showPhone && showIp && (
                            <span
                              aria-hidden="true"
                              className="text-[#CBD5E1] dark:text-slate-600 text-[11px] shrink-0 select-none"
                            >
                              ·
                            </span>
                          )}
                          {showIp && (
                            <button
                              type="button"
                              onClick={() => handleCopyIp(rawIp)}
                              data-testid="chat-header-copy-ip"
                              aria-label="IP কপি করুন"
                              title={`IP: ${rawIp}`}
                              className="group inline-flex items-center gap-1 min-w-0 font-['Plus_Jakarta_Sans',monospace] text-[11px] font-normal text-[#94A3B8] dark:text-slate-400 hover:text-[#475569] dark:hover:text-slate-200 tabular-nums transition-colors cursor-pointer rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-[#EA580C]/40"
                            >
                              <span className="truncate">{rawIp}</span>
                              {copiedIp ? (
                                <Check className="w-2.5 h-2.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                              ) : (
                                <Copy className="w-2.5 h-2.5 opacity-0 group-hover:opacity-100 text-[#94A3B8] shrink-0 transition-opacity" />
                              )}
                            </button>
                          )}
                        </div>
                      );
                    })()}

                    {getCommentContextLabel(activeConv) && (
                      <div className="text-[11px] font-medium text-amber-700 dark:text-amber-400 truncate mt-0.5">
                        {getCommentContextLabel(activeConv)}
                      </div>
                    )}
                  </div>
                </div>

                {/* WhatsApp Pin Toggle (when viewing WhatsApp thread) + Single 3-Dot "Chat options" Menu */}
                <div className="flex items-center gap-2 shrink-0">
                  {isActiveWhatsApp && activeConv.customerPhone && (
                    <button
                      type="button"
                      onClick={() => void handleToggleWhatsAppPin(activeConv)}
                      aria-pressed={Boolean(activeConv.isPinned)}
                      aria-label={activeConv.isPinned ? 'পিন সরান' : 'চ্যাট পিন করুন'}
                      title={activeConv.isPinned ? 'পিন সরান' : 'চ্যাট পিন করুন'}
                      className={`w-9 h-9 rounded-full border flex items-center justify-center cursor-pointer transition-colors ${
                        activeConv.isPinned
                          ? 'border-[#0F766E] bg-[#CCFBF1]/60 text-[#0F766E]'
                          : 'border-[#E5EAF1] dark:border-slate-700 bg-white dark:bg-slate-800 text-[#64748B] hover:bg-[#F8FAFC]'
                      }`}
                    >
                      <Pin className="w-4 h-4" />
                    </button>
                  )}

                  <div className="relative shrink-0" ref={menuRef}>
                    <button
                      type="button"
                      data-testid="chat-thread-menu-btn"
                      onClick={() => setShowActionMenu((prev) => !prev)}
                      aria-label="Chat options"
                      title="Chat options"
                      className="w-9 h-9 rounded-full border border-[#E5EAF1] dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-[#F8FAFC] dark:hover:bg-slate-700 text-[#475569] dark:text-slate-200 flex items-center justify-center cursor-pointer transition-colors"
                    >
                      <MoreVertical className="w-4 h-4" />
                    </button>

                  {showActionMenu && (() => {
                    const cleanDigits = String(activeConv.customerPhone || '').replace(/[^0-9]/g, '');
                    const hasPhone = cleanDigits.length >= 7;
                    const waDigits = cleanDigits.startsWith('88') ? cleanDigits : `88${cleanDigits.replace(/^0+/, '0')}`;
                    const aiEnabledForChat = !activeConv.humanTakeover;
                    const activeCh = resolveConversationChannel(activeConv);
                    const hasIp =
                      activeCh === 'website' &&
                      Boolean(activeConv.visitorIp && activeConv.visitorIp !== 'unknown');

                    return (
                      <div
                        role="menu"
                        aria-label="Chat options"
                        className="absolute right-0 top-11 z-40 w-64 rounded-xl bg-white dark:bg-slate-900 border border-[#E5EAF1] dark:border-slate-700 shadow-lg py-1.5 overflow-hidden"
                      >
                        {/* 1. Create Order */}
                        <button
                          type="button"
                          role="menuitem"
                          data-testid="chat-menu-create-order"
                          onClick={() => {
                            setShowActionMenu(false);
                            onCreateOrderFromChat?.({
                              name: activeConv.customerName,
                              phone: activeConv.customerPhone,
                              conversationId: activeConv.id,
                            });
                          }}
                          className="w-full px-3.5 py-2.5 text-left text-[13px] font-medium text-[#0F172A] dark:text-slate-100 hover:bg-[#F8FAFC] dark:hover:bg-slate-800 flex items-center gap-2.5 cursor-pointer"
                        >
                          <ShoppingBag className="w-4 h-4 text-[#475569] shrink-0" />
                          <span>Create Order</span>
                        </button>

                        {/* 2. AI Agent — with per-conversation on/off switch */}
                        <button
                          type="button"
                          role="menuitemcheckbox"
                          aria-checked={aiEnabledForChat}
                          data-testid="chat-menu-ai-toggle"
                          onClick={() => {
                            if (aiEnabledForChat) {
                              void handleTakeOver();
                            } else {
                              void handleReleaseToBot();
                            }
                          }}
                          className="w-full px-3.5 py-2.5 text-left text-[13px] font-medium text-[#0F172A] dark:text-slate-100 hover:bg-[#F8FAFC] dark:hover:bg-slate-800 flex items-center justify-between gap-2.5 cursor-pointer"
                        >
                          <span className="flex items-center gap-2.5">
                            <Bot className={`w-4 h-4 shrink-0 ${aiEnabledForChat ? 'text-[#B23A55]' : 'text-[#64748B]'}`} />
                            <span>AI Agent</span>
                          </span>
                          <span
                            aria-hidden="true"
                            className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors ${
                              aiEnabledForChat
                                ? 'bg-[#B23A55] border-[#B23A55]'
                                : 'bg-slate-200 dark:bg-slate-700 border-slate-300 dark:border-slate-600'
                            }`}
                          >
                            <span
                              className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-xs transition-transform ${
                                aiEnabledForChat ? 'translate-x-4' : 'translate-x-0.5'
                              }`}
                            />
                          </span>
                        </button>

                        {/* 3. Call (<customer number>) */}
                        {hasPhone ? (
                          <a
                            href={`tel:${String(activeConv.customerPhone || '').replace(/[^0-9+]/g, '')}`}
                            role="menuitem"
                            data-testid="chat-menu-call"
                            onClick={() => setShowActionMenu(false)}
                            className="w-full px-3.5 py-2.5 text-left text-[13px] font-medium text-[#0F172A] dark:text-slate-100 hover:bg-[#F8FAFC] dark:hover:bg-slate-800 flex items-center gap-2.5 cursor-pointer"
                          >
                            <Phone className="w-4 h-4 text-[#475569] shrink-0" />
                            <span className="truncate">Call ({activeConv.customerPhone})</span>
                          </a>
                        ) : (
                          <div
                            role="menuitem"
                            aria-disabled="true"
                            data-testid="chat-menu-call"
                            className="w-full px-3.5 py-2.5 text-left text-[13px] font-medium text-[#94A3B8] flex items-center gap-2.5 cursor-not-allowed"
                          >
                            <Phone className="w-4 h-4 shrink-0" />
                            <span className="truncate">Call (No number)</span>
                          </div>
                        )}

                        {/* 4. WhatsApp */}
                        {hasPhone ? (
                          <a
                            href={`https://wa.me/${waDigits}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            role="menuitem"
                            data-testid="chat-menu-whatsapp"
                            onClick={() => setShowActionMenu(false)}
                            className="w-full px-3.5 py-2.5 text-left text-[13px] font-medium text-[#0F172A] dark:text-slate-100 hover:bg-[#F8FAFC] dark:hover:bg-slate-800 flex items-center gap-2.5 cursor-pointer"
                          >
                            <MessageCircle className="w-4 h-4 text-emerald-600 shrink-0" />
                            <span>WhatsApp</span>
                          </a>
                        ) : (
                          <div
                            role="menuitem"
                            aria-disabled="true"
                            data-testid="chat-menu-whatsapp"
                            className="w-full px-3.5 py-2.5 text-left text-[13px] font-medium text-[#94A3B8] flex items-center gap-2.5 cursor-not-allowed"
                          >
                            <MessageCircle className="w-4 h-4 shrink-0" />
                            <span>WhatsApp</span>
                          </div>
                        )}

                        {/* 5. Copy IP */}
                        <button
                          type="button"
                          role="menuitem"
                          data-testid="chat-menu-copy-ip"
                          disabled={!hasIp}
                          onClick={() => {
                            if (activeConv.visitorIp) {
                              void handleCopyIp(activeConv.visitorIp);
                              showToast('ok', `IP copied: ${activeConv.visitorIp}`);
                            }
                            setShowActionMenu(false);
                          }}
                          className="w-full px-3.5 py-2.5 text-left text-[13px] font-medium text-[#0F172A] dark:text-slate-100 hover:bg-[#F8FAFC] dark:hover:bg-slate-800 disabled:text-[#94A3B8] disabled:cursor-not-allowed flex items-center gap-2.5 cursor-pointer"
                        >
                          <Copy className="w-4 h-4 text-[#475569] shrink-0" />
                          <span>Copy IP</span>
                        </button>

                        {/* 6. Divider */}
                        <div className="my-1 border-t border-[#EEF2F7] dark:border-slate-800" />

                        {/* 7. Block Chat */}
                        <button
                          type="button"
                          role="menuitem"
                          data-testid="chat-menu-block"
                          onClick={handleToggleBlockCustomer}
                          className="w-full px-3.5 py-2.5 text-left text-[13px] font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 flex items-center gap-2.5 cursor-pointer"
                        >
                          <ShieldBan className="w-4 h-4 shrink-0" />
                          <span>{isCustomerBlocked ? 'Unblock Chat' : 'Block Chat'}</span>
                        </button>

                        {/* 8. Delete Chat (always confirm first) */}
                        <button
                          type="button"
                          role="menuitem"
                          data-testid="chat-menu-delete"
                          onClick={() => {
                            setShowActionMenu(false);
                            setConfirmDeleteConv(activeConv);
                          }}
                          className="w-full px-3.5 py-2.5 text-left text-[13px] font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 flex items-center gap-2.5 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4 shrink-0" />
                          <span>Delete Chat</span>
                        </button>
                      </div>
                    );
                  })()}
                  </div>
                </div>
              </div>

              {/* Isolated Memoized Handler Banner (isolated 1s countdown ticker, zero parent/list re-renders) */}
              {(() => {
                const latestStaffMsg = [...(activeConv.messages || [])]
                  .reverse()
                  .find((m) => m.sender === 'staff' || m.senderType === 'staff');
                const bannerStaffName = resolveAdminInboxStaffName(
                  latestStaffMsg,
                  activeConv,
                  staffList,
                  currentStaff
                );
                const aiBannerLabel =
                  resolvedActiveBrain?.name ||
                  getSourceBotBadgeLabel(
                    activeConv.sourceBot || activeEngineMeta.key,
                    xadikDisplayBotName
                  );
                const pendingForThisConv =
                  handlerActionPending && handlerActionPending.convId === activeConv.id
                    ? handlerActionPending.targetMode
                    : null;
                return (
                  <InboxThreadHandlerBanner
                    conv={activeConv}
                    autoHandoverConfig={autoHandoverConfig}
                    aiGloballyEnabled={aiGloballyEnabled}
                    bannerStaffName={bannerStaffName}
                    aiBannerLabel={aiBannerLabel}
                    pendingMode={pendingForThisConv}
                    onReleaseToBot={() => void handleReleaseToBot()}
                    onTakeOver={() => void handleTakeOver()}
                    onAutoExpire={handleBannerAutoExpire}
                  />
                );
              })()}

              {/* Messages Canvas + Floating Jump Button */}
              <div className="relative flex-1 min-h-0 flex flex-col">
                <div
                  ref={messagesScrollRef}
                  onScroll={handleMessagesContainerScroll}
                  data-no-translate="true"
                  data-chat-content="true"
                  className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden admin-sidebar-scroll px-3.5 sm:px-6 py-4 bg-[#F8FAFC] dark:bg-slate-950/60"
                >
                  <div ref={messagesContentRef} className="space-y-4">
                    {(() => {
                      const dedupedThreadMsgs = dedupeConversationMessages(activeConv.messages || []);
                      const hiddenMsgCount = Math.max(0, dedupedThreadMsgs.length - visibleThreadCount);
                      const renderedThreadMsgs =
                        hiddenMsgCount > 0 ? dedupedThreadMsgs.slice(-visibleThreadCount) : dedupedThreadMsgs;
                      const latestOutgoingMsgId = [...dedupedThreadMsgs]
                        .reverse()
                        .find((m) => m.sender !== 'customer')?.id;
                      const timeGroups = computeMessageTimeGroups(renderedThreadMsgs);
                      return (
                        <>
                          {hiddenMsgCount > 0 && (
                            <div className="flex justify-center pb-1">
                              <button
                                type="button"
                                onClick={() => setVisibleThreadCount((c) => c + 60)}
                                className="px-3.5 py-1.5 rounded-full text-[11px] font-semibold bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 shadow-2xs transition cursor-pointer"
                              >
                                আগের মেসেজ দেখুন ({hiddenMsgCount})
                              </button>
                            </div>
                          )}
                          {renderedThreadMsgs.map((msg, msgIdx) => {
                      const timeMeta = timeGroups[msgIdx] || {
                        showDividerAbove: msgIdx === 0,
                        dividerLabel: '',
                        exactTimeLabel: '',
                        groupIndex: 0,
                        isFirstInGroup: msgIdx === 0,
                        isLastInGroup: true,
                      };
                      const isTimeTapped = tappedTimeMsgId === msg.id;
                      const isCustomer = msg.sender === 'customer';
                      const anyMsg = msg as ChatBotMessage & { eventType?: string };
                      const isXadikMerchantHuman =
                        anyMsg.eventType === 'human_reply' ||
                        anyMsg.eventType === 'merchant_reply' ||
                        msg.sourceBot === 'xadik_human' ||
                        String(msg.sourceBotLabel || '').includes('মানুষ · XADIK');
                      const isStaff = msg.senderType === 'staff' || msg.sender === 'staff' || isXadikMerchantHuman;
                      const msgLabel = isStaff
                        ? resolveAdminInboxStaffName(msg, activeConv, staffList, currentStaff)
                        : resolveAdminInboxAiLabel(msg, activeConv);
                      const senderName = resolveCustomerDisplayName(activeConv);
                      const activeChForThread = resolveConversationChannel(activeConv);
                      const isMessengerThread = activeChForThread === 'messenger';
                      const staffActorId = `staff:${currentStaffId || currentStaffEmail || currentStaffName}`;
                      const msgQuote = resolveMessageQuote(msg);
                      const msgReactions = normalizeMessageReactions(msg);
                      const activeStaffEmoji =
                        msgReactions.find((r) => r.actorId === staffActorId)?.emoji || null;
                      const msgPhotosTop = resolveMessagePhotos(msg, activeChForThread);
                      const msgVoiceTop = resolveMessageVoice(msg, activeChForThread);

                      const handleStartAdminReply = () => {
                        const snap = buildMessageQuoteSnapshot(msg, {
                          senderName: isCustomer ? senderName : msgLabel,
                          hasVoice: msgVoiceTop.hasVoice,
                          photoUrl: msgPhotosTop[0]?.candidates?.[0] || msgPhotosTop[0]?.originalUrl,
                        });
                        setPendingReplyQuote(snap);
                        if (isAiActiveLocked) {
                          showToast('err', 'AI উত্তর দিচ্ছে — লিখতে আগে নিজে হ্যান্ডেল করুন চাপুন');
                          return;
                        }
                        window.setTimeout(() => composerTextareaRef.current?.focus(), 40);
                      };

                      const handleToggleAdminReaction = (emoji: MessageReactionEmoji) => {
                        const entry: MessageReactionEntry = {
                          emoji,
                          actorId: staffActorId,
                          actorType: 'staff',
                          actorName: currentStaffName || 'স্টাফ',
                          updatedAt: getCalibratedNowIso(),
                          ...(isMessengerThread ? { deliveryStatus: 'pending_worker' as const } : {}),
                        };
                        setAllConvsById((prev) => {
                          const cur = prev.get(activeConv.id);
                          if (!cur) return prev;
                          const nextMsgs = (cur.messages || []).map((m) =>
                            m.id === msg.id
                              ? { ...m, messageReactions: toggleMessageReactionList(normalizeMessageReactions(m), entry) }
                              : m
                          );
                          const next = new Map(prev);
                          next.set(cur.id, { ...cur, messages: nextMsgs });
                          return next;
                        });
                        toggleUnifiedMessageReaction(activeConv.id, msg.id, entry);
                      };

                      const bubbleContent = (
                        <>
                          <div className="flex items-center gap-1 font-['Hind_Siliguri','Plus_Jakarta_Sans',system-ui,sans-serif] text-[11.5px] font-semibold text-[#64748B] dark:text-slate-400 mb-1 px-1">
                            {isStaff ? (
                              <UserCheck className="w-3 h-3 text-sky-600" />
                            ) : null}
                            <span>{isCustomer ? senderName : msgLabel}</span>
                            {activeChForThread === 'comments' &&
                              (msg.replyVisibility === 'private' || msg.isPrivateReply ? (
                                <span className="ml-1 text-[10.5px] font-semibold text-sky-600 dark:text-sky-400">
                                  · প্রাইভেট মেসেজ
                                </span>
                              ) : msg.replyVisibility === 'public' ? (
                                <span className="ml-1 text-[10.5px] font-semibold text-amber-600 dark:text-amber-400">
                                  · পাবলিক রিপ্লাই
                                </span>
                              ) : null)}
                          </div>

                          <SwipeReplyMessageWrapper
                            msgId={msg.id}
                            align={isCustomer ? 'left' : 'right'}
                            surface="admin"
                            onReply={handleStartAdminReply}
                            onReact={handleToggleAdminReaction}
                            reactions={msgReactions}
                            activeActorEmoji={activeStaffEmoji}
                            currentActorId={staffActorId}
                            isMessengerChannel={isMessengerThread}
                          >
                          {(() => {
                            const activeChForMsg = activeChForThread;
                            const msgPhotos = msgPhotosTop;
                            const msgVoice = msgVoiceTop;
                            const displayText = stripMediaPlaceholderText(
                              msg.text,
                              msgVoice.hasVoice,
                              msgPhotos.length > 0,
                              msgVoice.transcriptText
                            );
                            const hasAnyBubbleBody = Boolean(displayText) || Boolean(msg.fileUrl) || Boolean(msgQuote);
                            const tsLabel = formatShortTime(msg.timestamp);
                            const notifyImgLoaded = () => {
                              if (Date.now() < forceScrollUntilMsRef.current || (isNearBottomRef.current && !hasUserScrolledUpRef.current)) {
                                scrollMessagesToBottom('auto');
                              }
                            };
                            return (
                              <div className={`flex flex-col gap-2 ${isCustomer ? 'items-start max-w-full sm:max-w-[72%]' : 'items-end max-w-[84%] sm:max-w-[65%]'}`}>
                                {msgPhotos.length > 0 && (
                                  <ChatPhotoAttachmentGrid
                                    photos={msgPhotos}
                                    isCustomer={isCustomer}
                                    timestampLabel={tsLabel}
                                    onOpenLightbox={(index) =>
                                      setLightboxState({
                                        photos: msgPhotos,
                                        index,
                                        senderName: isCustomer ? senderName : msgLabel,
                                        timestampLabel: tsLabel,
                                        isCustomer,
                                      })
                                    }
                                    onImageLoaded={notifyImgLoaded}
                                  />
                                )}
                                {msgVoice.hasVoice && (
                                  <ChatVoiceMessagePlayer
                                    id={`${activeConv.id}::${msg.id}`}
                                    voice={msgVoice}
                                    isCustomer={isCustomer}
                                    timestampLabel={tsLabel}
                                  />
                                )}
                                {hasAnyBubbleBody && (
                                  <div
                                    className={`${
                                      isCustomer
                                        ? 'rounded-tl-md bg-white dark:bg-slate-900 border-[#E5EAF1] dark:border-slate-800'
                                        : 'rounded-tr-md bg-[#FFFCF9] dark:bg-slate-800/90 border-[#F2E5D8] dark:border-slate-700/90'
                                    } rounded-2xl px-4 py-2.5 border shadow-[0_1px_3px_rgba(15,23,42,0.04)] font-['Hind_Siliguri','Plus_Jakarta_Sans',system-ui,sans-serif] text-[15px] sm:text-[15.5px] font-normal leading-[1.58] text-[#1E293B] dark:text-slate-100 whitespace-pre-wrap break-words`}
                                  >
                                    {msgQuote && (
                                      <ReplyQuoteBlock
                                        quote={msgQuote}
                                        isOwnBubble={!isCustomer}
                                        variant="admin"
                                      />
                                    )}
                                    {msg.fileUrl && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          void triggerDirectMediaDownload(msg.fileUrl!, msg.filename || 'file')
                                        }
                                        className={`${displayText ? 'mb-2 ' : ''}w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-[#E5EAF1] dark:border-slate-700 text-xs font-medium text-slate-800 dark:text-slate-100 hover:bg-slate-100 cursor-pointer`}
                                      >
                                        <span className="inline-flex items-center gap-2 min-w-0">
                                          <FileText className="w-4 h-4 text-[#0F766E] shrink-0" />
                                          <span className="truncate">{msg.filename || 'ফাইল ডাউনলোড'}</span>
                                        </span>
                                        <Download className="w-3.5 h-3.5 text-[#64748B] shrink-0" />
                                      </button>
                                    )}
                                    {displayText ? renderRichMessageText(displayText) : null}
                                  </div>
                                )}
                              </div>
                            );
                          })()}

                          {!isCustomer && (() => {
                            const msgCards = enrichProductCardSnapshots(
                              normalizeMessageProductCards(msg),
                              pickerCatalogProducts
                            );
                            if (msgCards.length === 0) return null;
                            return (
                              <div
                                data-no-swipe-reply="true"
                                className={`w-full flex justify-end ${msgCards.length > 1 ? 'max-w-full sm:max-w-[88%]' : 'max-w-[92%] sm:max-w-[78%]'}`}
                              >
                                <ChatProductCardRow
                                  cards={msgCards}
                                  mode="admin"
                                  orderFormConvId={activeConv?.id}
                                  orderFormChannel={
                                    activeChForThread === 'whatsapp'
                                      ? 'whatsapp'
                                      : activeChForThread === 'website'
                                        ? 'website'
                                        : 'messenger'
                                  }
                                  className="max-w-full"
                                />
                              </div>
                            );
                          })()}
                          {!isCustomer && (() => {
                            const offerCards = normalizeMessageOfferCards(msg);
                            if (offerCards.length === 0) return null;
                            return (
                              <div
                                data-no-swipe-reply="true"
                                className="w-full flex flex-col items-end gap-2 max-w-[92%] sm:max-w-[78%]"
                              >
                                {offerCards.map((oc) => (
                                  <ChatOfferCard
                                    key={oc.id || oc.couponCode}
                                    card={oc}
                                    mode="admin"
                                    conversationId={activeConv?.id}
                                    channel={
                                      activeChForThread === 'whatsapp'
                                        ? 'whatsapp'
                                        : activeChForThread === 'website'
                                          ? 'website'
                                          : 'messenger'
                                    }
                                  />
                                ))}
                              </div>
                            );
                          })()}
                          {!isCustomer && (msg.orderFormCard || msg.orderFormUrl) && (
                            <div
                              data-no-swipe-reply="true"
                              data-testid="chat-order-form-bubble"
                              className="w-full max-w-[260px] rounded-2xl border border-[#0F766E]/25 bg-white dark:bg-slate-900 p-3 shadow-xs space-y-2"
                            >
                              <div className="flex items-center gap-2.5">
                                {msg.orderFormCard?.image ? (
                                  <img
                                    src={msg.orderFormCard.image}
                                    alt={msg.orderFormCard.productName}
                                    className="w-10 h-10 rounded-lg object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                                  />
                                ) : (
                                  <div className="w-10 h-10 rounded-lg bg-[#0F766E]/10 text-[#0F766E] flex items-center justify-center shrink-0">
                                    <ShoppingBag className="w-4 h-4" />
                                  </div>
                                )}
                                <div className="min-w-0">
                                  <p className="text-[11px] font-semibold text-[#0F766E] dark:text-teal-400">
                                    অর্ডার ফর্ম
                                  </p>
                                  <p className="text-[12.5px] font-bold text-slate-900 dark:text-white truncate">
                                    {msg.orderFormCard?.productName || 'পণ্য অর্ডার ফর্ম'}
                                  </p>
                                </div>
                              </div>
                              <a
                                href={msg.orderFormCard?.formUrl || msg.orderFormUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="w-full h-9 rounded-xl bg-[#0F766E] hover:bg-[#0D625B] text-white text-[12.5px] font-semibold flex items-center justify-center transition-colors"
                              >
                                {msg.orderFormCard?.ctaLabel || 'অর্ডার ফর্ম খুলুন'}
                              </a>
                            </div>
                          )}
                          {!isCustomer && Array.isArray(msg.buttons) && msg.buttons.length > 0 && (
                            <ChatMessageButtons buttons={msg.buttons} mode="admin" />
                          )}
                          </SwipeReplyMessageWrapper>

                          {/* Messenger-style: no timestamp under every bubble; show exact time only on hover/tap; Sent/Seen tick only on last outgoing message */}
                          {(() => {
                            const showReceipt =
                              !isCustomer &&
                              (msg.id === latestOutgoingMsgId ||
                                msg.deliveryStatus === 'sending' ||
                                msg.deliveryStatus === 'pending' ||
                                msg.deliveryStatus === 'failed' ||
                                msg.syncStatus === 'sending' ||
                                msg.syncStatus === 'failed');
                            return (
                              <>
                                {timeMeta.exactTimeLabel && (
                                  <div
                                    data-testid={`msg-exact-time-${msg.id}`}
                                    className={`text-[10.5px] text-[#94A3B8] mt-1 px-1 tabular-nums transition-opacity duration-150 ${
                                      isTimeTapped
                                        ? 'opacity-100 block'
                                        : 'hidden group-hover/msg:block opacity-90'
                                    }`}
                                  >
                                    {timeMeta.exactTimeLabel}
                                  </div>
                                )}
                                {showReceipt && (
                                  <div className="flex items-center gap-1.5 text-[10.5px] text-[#94A3B8] mt-1 px-1 tabular-nums">
                                    <MessageStatusRow
                                      receipt={resolveOutgoingMessageStatus(msg, {
                                        channel: activeChForThread,
                                        perspective: 'admin',
                                        conv: activeConv,
                                      })}
                                      isBotMessage={!isStaff}
                                      onRetry={
                                        isStaff
                                          ? () => void handleRetryStaffMessage(activeConv, msg)
                                          : undefined
                                      }
                                      retrying={retryingMsgIds.has(msg.id)}
                                    />
                                  </div>
                                )}
                              </>
                            );
                          })()}
                        </>
                      );

                      const groupDividerEl =
                        timeMeta.showDividerAbove && timeMeta.dividerLabel ? (
                          <div
                            data-testid={`msg-time-divider-${msg.id}`}
                            className="flex justify-center pt-2 pb-1"
                          >
                            <span className="text-[11px] font-medium text-[#64748B] dark:text-slate-400 tabular-nums">
                              {timeMeta.dividerLabel}
                            </span>
                          </div>
                        ) : null;

                      const toggleExactTime = () => {
                        setTappedTimeMsgId((prev) => (prev === msg.id ? null : msg.id));
                      };

                      if (isCustomer) {
                        return (
                          <React.Fragment key={msg.id}>
                            {groupDividerEl}
                            <div
                              onClick={toggleExactTime}
                              title={timeMeta.exactTimeLabel || undefined}
                              className="group/msg flex items-start gap-2.5 max-w-full cursor-pointer"
                            >
                              <CustomerAvatar
                                conversation={activeConv}
                                message={msg}
                                displayName={senderName}
                                size="sm"
                                showChannelBadge={false}
                                loading="eager"
                                className="mt-5"
                              />
                              <div className="flex flex-col items-start min-w-0 flex-1">
                                {bubbleContent}
                              </div>
                            </div>
                          </React.Fragment>
                        );
                      }

                      return (
                        <React.Fragment key={msg.id}>
                          {groupDividerEl}
                          <div
                            onClick={toggleExactTime}
                            title={timeMeta.exactTimeLabel || undefined}
                            className="group/msg flex flex-col items-end cursor-pointer"
                          >
                            {bubbleContent}
                          </div>
                        </React.Fragment>
                      );
                    })}
                        </>
                      );
                    })()}
                    {activeConv && isTypingSignalActive(activeConv, 'customer', typingNowMs) && (
                      <div
                        data-testid="admin-customer-typing-indicator"
                        className="flex items-center gap-2.5 max-w-full pt-1"
                      >
                        <CustomerAvatar
                          conversation={activeConv}
                          displayName={resolveCustomerDisplayName(activeConv)}
                          size="sm"
                          showChannelBadge={false}
                          loading="eager"
                        />
                        <div className="inline-flex items-center gap-2 px-3 py-2 rounded-2xl bg-white dark:bg-slate-900 border border-[#E5EAF1] dark:border-slate-800 shadow-2xs text-[12px] font-medium text-[#0F766E] dark:text-teal-300">
                          <span className="inline-flex items-center gap-1" aria-hidden="true">
                            <span className="w-1.5 h-1.5 rounded-full bg-[#0F766E] dark:bg-teal-400 animate-bounce" />
                            <span className="w-1.5 h-1.5 rounded-full bg-[#0F766E] dark:bg-teal-400 animate-bounce [animation-delay:0.15s]" />
                            <span className="w-1.5 h-1.5 rounded-full bg-[#0F766E] dark:bg-teal-400 animate-bounce [animation-delay:0.3s]" />
                          </span>
                          <span>লিখছেন...</span>
                        </div>
                      </div>
                    )}
                    <div ref={messagesEndRef} />
                  </div>
                </div>

                {showNewMessageJumpBtn && (
                  <button
                    type="button"
                    data-testid="chat-new-message-jump-btn"
                    onClick={() => scrollMessagesToBottom('smooth')}
                    className="absolute bottom-3 left-1/2 -translate-x-1/2 z-20 h-8 px-3.5 rounded-full bg-[#0F766E] hover:bg-[#0D625B] text-white text-[12px] font-semibold shadow-md inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                  >
                    <ArrowDown className="w-3.5 h-3.5" />
                    <span>নতুন মেসেজ ↓</span>
                  </button>
                )}
              </div>

              {/* Honest Unverified WhatsApp Token Notice */}
              {isWhatsAppBlockedByUnverified && (
                <div
                  data-testid="whatsapp-unverified-notice"
                  className="px-4 py-2 border-t border-amber-200 bg-amber-50 dark:bg-amber-950/30 dark:border-amber-800 text-amber-900 dark:text-amber-200 text-xs font-semibold flex items-center gap-2"
                >
                  <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600" />
                  <span>WhatsApp টোকেন যাচাই করা হয়নি — মেসেজ পাঠানো যাবে না</span>
                </div>
              )}

              {/* Pending Image Preview Strip */}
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
                    onClick={() => setAttachedImage(null)}
                    className="p-1.5 rounded-lg text-[#64748B] hover:bg-slate-200/70 cursor-pointer"
                    aria-label="ছবি সরান"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {/* Composer Wrapper with Floating Slash (/) Quick-Reply Popover */}
              <div className="relative shrink-0">
                {isSlashPickerOpen && (
                  <div
                    ref={slashPickerRef}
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
                      <div className="p-4 text-center space-y-2.5">
                        <div className="text-[12.5px] font-medium text-slate-600 dark:text-slate-300">
                          কোনো কুইক রিপ্লাই নেই — সেটিংস থেকে যোগ করুন
                        </div>
                        {onOpenQuickReplySettings && (
                          <button
                            type="button"
                            onClick={onOpenQuickReplySettings}
                            className="h-8 px-3 rounded-lg bg-[#0F766E] hover:bg-[#0D625B] text-white text-[12px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            <Settings className="w-3.5 h-3.5" />
                            <span>সেটিংস খুলুন</span>
                          </button>
                        )}
                      </div>
                    ) : filteredQuickReplies.length === 0 ? (
                      <div className="p-3.5 text-center text-[12.5px] text-slate-500 dark:text-slate-400">
                        কোনো মিল পাওয়া যায়নি
                      </div>
                    ) : (
                      <div className="max-h-60 overflow-y-auto admin-sidebar-scroll divide-y divide-[#F1F5F9] dark:divide-slate-800">
                        {filteredQuickReplies.map((qr, idx) => {
                          const isHighlighted = idx === highlightedQrIdx;
                          return (
                            <button
                              key={qr.id}
                              type="button"
                              role="option"
                              aria-selected={isHighlighted}
                              data-testid={`slash-quick-reply-option-${qr.id}`}
                              onMouseEnter={() => setHighlightedQrIdx(idx)}
                              onMouseDown={(e) => {
                                e.preventDefault();
                                insertQuickReply(qr);
                              }}
                              className={`w-full px-3.5 py-2.5 text-left transition-colors cursor-pointer flex items-start justify-between gap-2.5 ${
                                isHighlighted
                                  ? 'bg-[#F0FDFA] dark:bg-teal-950/40'
                                  : 'bg-white dark:bg-slate-900 hover:bg-[#F8FAFC] dark:hover:bg-slate-800/60'
                              }`}
                            >
                              <div className="min-w-0 flex-1 space-y-0.5">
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
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                {pendingReplyQuote && (
                  <ComposerReplyStrip
                    quote={pendingReplyQuote}
                    onCancel={() => setPendingReplyQuote(null)}
                  />
                )}

                {isAiActiveLocked && !isWhatsAppBlockedByUnverified && (
                  <div
                    data-testid="composer-ai-locked-bar"
                    className="px-3 sm:px-4 py-2 border-t border-[#FED7AA]/80 dark:border-orange-500/30 bg-[#FFF7ED] dark:bg-orange-950/35 flex flex-wrap items-center justify-between gap-2"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="w-6 h-6 rounded-lg bg-white dark:bg-slate-900 border border-[#FED7AA] dark:border-orange-500/40 text-[#EA580C] dark:text-orange-400 flex items-center justify-center shrink-0">
                        <Lock className="w-3.5 h-3.5" />
                      </span>
                      <p className="text-[12px] sm:text-[12.5px] font-medium text-[#9A3412] dark:text-orange-200 leading-snug">
                        <span className="font-semibold">AI উত্তর দিচ্ছে</span>
                        <span className="hidden sm:inline"> — লিখতে আগে নিয়ন্ত্রণ নিন</span>
                      </p>
                    </div>
                    <button
                      type="button"
                      data-testid="composer-takeover-btn"
                      disabled={Boolean(
                        handlerActionPending && handlerActionPending.convId === activeConv?.id
                      )}
                      onClick={() => void handleTakeOver()}
                      className="min-h-[36px] sm:min-h-[34px] px-3.5 rounded-xl bg-[#EA580C] hover:bg-[#DC4A0F] disabled:opacity-70 disabled:cursor-not-allowed text-white text-[12.5px] font-semibold inline-flex items-center gap-1.5 shadow-sm transition-colors active:scale-[0.99] cursor-pointer shrink-0 whitespace-nowrap focus:outline-none focus-visible:ring-2 focus-visible:ring-[#EA580C]/50"
                    >
                      {handlerActionPending?.convId === activeConv?.id &&
                      handlerActionPending?.targetMode === 'human' ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                          <span>নেওয়া হচ্ছে…</span>
                        </>
                      ) : (
                        <>
                          <Hand className="w-3.5 h-3.5 shrink-0" />
                          <span>নিজে হ্যান্ডেল করুন</span>
                        </>
                      )}
                    </button>
                  </div>
                )}

                <form
                  onSubmit={handleSendReply}
                  className="px-2.5 sm:px-4 py-3 border-t border-[#EEF2F7] dark:border-slate-800 bg-white dark:bg-slate-900 flex items-end gap-1.5 sm:gap-2"
                >
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    disabled={isComposerLocked}
                    onChange={handleImagePick}
                    className="hidden"
                  />

                  <button
                    type="button"
                    disabled={isComposerLocked}
                    onClick={() => fileInputRef.current?.click()}
                    title={isAiActiveLocked ? 'আগে নিজে হ্যান্ডেল করুন' : 'ছবি যুক্ত করুন'}
                    aria-label="ছবি যুক্ত করুন"
                    className="w-9 h-9 rounded-xl border border-[#E5EAF1] dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-[#F8FAFC] text-[#64748B] hover:text-[#334155] flex items-center justify-center shrink-0 cursor-pointer transition-colors disabled:opacity-45 disabled:cursor-not-allowed"
                  >
                    <Paperclip className="w-4 h-4" />
                  </button>

                  <div className="relative shrink-0" ref={productPickerRef}>
                    <button
                      type="button"
                      data-testid="chat-composer-product-btn"
                      disabled={isComposerLocked}
                      onClick={handleToggleProductPicker}
                      title={isAiActiveLocked ? 'আগে নিজে হ্যান্ডেল করুন' : 'পণ্য পাঠান'}
                      aria-label="পণ্য পাঠান"
                      aria-expanded={showProductPicker}
                      className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 transition-colors disabled:opacity-45 disabled:cursor-not-allowed ${
                        isComposerLocked
                          ? 'border-[#E5EAF1] dark:border-slate-700 bg-white dark:bg-slate-800 text-[#94A3B8]'
                          : showProductPicker
                            ? 'border-[#0F766E] bg-[#0F766E]/10 text-[#0F766E] dark:bg-[#0F766E]/20 dark:text-teal-300 cursor-pointer'
                            : 'border-[#E5EAF1] dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-[#F8FAFC] dark:hover:bg-slate-700 text-[#64748B] hover:text-[#0F766E] cursor-pointer'
                      }`}
                    >
                      <ShoppingBag className="w-4 h-4" />
                    </button>

                    {showProductPicker && !isAiActiveLocked && (
                      <Suspense fallback={null}>
                        <StaffProductCardPicker
                          open={showProductPicker && !isAiActiveLocked}
                          products={pickerCatalogProducts}
                          coupons={coupons}
                          siteSettings={siteSettings}
                          channel={activeConv ? resolveConversationChannel(activeConv) : undefined}
                          channelSupported={Boolean(
                            activeConv &&
                              isStaffProductCardChannelSupported(
                                resolveConversationChannel(activeConv)
                              )
                          )}
                          loading={loadingFallbackCatalog}
                          catalogError={fallbackCatalogError}
                          sending={sendingProductCards}
                          sendError={productCardSendError}
                          selectedIds={selectedProductCardIds}
                          onSelectedIdsChange={(nextIds) => {
                            setSelectedProductCardIds(nextIds);
                            if (productCardSendError) setProductCardSendError(null);
                          }}
                          onClose={() => {
                            if (!sendingProductCards) {
                              setShowProductPicker(false);
                            }
                          }}
                          onSend={(selectedProds, snapshots) => {
                            void handleSendProductCards(selectedProds, snapshots);
                          }}
                          onSendOffer={(offer) => {
                            void handleSendOfferCard(offer);
                          }}
                          onSendOrderForm={(product) => {
                            void handleSendOrderForm(product);
                          }}
                          onRetryLoadCatalog={() => {
                            void loadFallbackCatalogForPicker();
                          }}
                        />
                      </Suspense>
                    )}
                  </div>

                  <button
                    type="button"
                    data-testid="chat-composer-buttons-btn"
                    disabled={isComposerLocked}
                    onClick={() => {
                      if (isComposerLocked) return;
                      setButtonSendError(null);
                      setShowButtonSenderModal(true);
                    }}
                    title={isAiActiveLocked ? 'আগে নিজে হ্যান্ডেল করুন' : 'বাটন পাঠান'}
                    aria-label="বাটন পাঠান"
                    className={`h-9 px-2.5 rounded-xl border inline-flex items-center justify-center gap-1.5 shrink-0 text-[12px] font-semibold transition-colors disabled:opacity-45 disabled:cursor-not-allowed ${
                      isComposerLocked
                        ? 'border-[#E5EAF1] dark:border-slate-700 bg-white dark:bg-slate-800 text-[#94A3B8]'
                        : showButtonSenderModal
                          ? 'border-[#0F766E] bg-[#0F766E]/10 text-[#0F766E] dark:bg-[#0F766E]/20 dark:text-teal-300 cursor-pointer'
                          : 'border-[#E5EAF1] dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-[#F8FAFC] dark:hover:bg-slate-700 text-[#475569] dark:text-slate-200 hover:text-[#0F766E] cursor-pointer'
                    }`}
                  >
                    <MousePointerClick className="w-3.5 h-3.5 shrink-0" />
                    <span className="hidden sm:inline">বাটন পাঠান</span>
                  </button>

                  <div className="relative shrink-0" ref={emojiRef}>
                    <button
                      type="button"
                      disabled={isComposerLocked}
                      onClick={() => setShowEmojiPicker((prev) => !prev)}
                      title={isAiActiveLocked ? 'আগে নিজে হ্যান্ডেল করুন' : 'ইমোজি'}
                      aria-label="ইমোজি"
                      className="w-9 h-9 rounded-xl border border-[#E5EAF1] dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-[#F8FAFC] text-[#64748B] hover:text-[#334155] flex items-center justify-center cursor-pointer transition-colors disabled:opacity-45 disabled:cursor-not-allowed"
                    >
                      <Smile className="w-4 h-4" />
                    </button>

                    {showEmojiPicker && !isComposerLocked && (
                      <Suspense fallback={null}>
                        <EmojiPickerPopover
                          onSelect={(emoji) => {
                            if (isComposerLocked) return;
                            setStaffReplyText((prev) => {
                              const next = prev + emoji;
                              if (activeConv?.id) draftsByConvIdRef.current[activeConv.id] = next;
                              return next;
                            });
                            setShowEmojiPicker(false);
                          }}
                        />
                      </Suspense>
                    )}
                  </div>

                  {onOpenQuickReplySettings && (
                    <button
                      type="button"
                      data-testid="chat-quick-reply-settings-btn"
                      disabled={isComposerLocked}
                      onClick={onOpenQuickReplySettings}
                      title={isAiActiveLocked ? 'আগে নিজে হ্যান্ডেল করুন' : 'কুইক রিপ্লাই সেটিংস ( / )'}
                      aria-label="কুইক রিপ্লাই সেটিংস"
                      className="w-9 h-9 rounded-xl border border-[#E5EAF1] dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-[#F8FAFC] text-[#64748B] hover:text-[#0F766E] flex items-center justify-center shrink-0 cursor-pointer transition-colors disabled:opacity-45 disabled:cursor-not-allowed"
                    >
                      <Settings className="w-4 h-4" />
                    </button>
                  )}

                  <textarea
                    ref={composerTextareaRef}
                    rows={1}
                    data-testid="chat-composer-input"
                    disabled={isComposerLocked}
                    readOnly={isAiActiveLocked}
                    aria-disabled={isComposerLocked}
                    value={staffReplyText}
                    onChange={(e) => handleComposerTextChange(e.target.value)}
                    onBlur={() => {
                      if (activeConv?.id) {
                        void sendStaffTypingSignal({
                          conversationId: activeConv.id,
                          isTyping: false,
                          staffName: currentStaffName,
                        });
                      }
                    }}
                    onKeyDown={handleComposerKeyDown}
                    placeholder={
                      isWhatsAppBlockedByUnverified
                        ? 'WhatsApp টোকেন যাচাই না হলে পাঠানো যাবে না'
                        : isAiActiveLocked
                          ? 'AI উত্তর দিচ্ছে — লিখতে নিজে হ্যান্ডেল করুন চাপুন'
                          : 'মেসেজ লিখুন বা / লিখে কুইক রিপ্লাই বাছুন...'
                    }
                    className="flex-1 min-w-0 min-h-[38px] max-h-28 py-2 px-3 rounded-xl bg-[#F8FAFC] dark:bg-slate-950/70 border border-[#E5EAF1] dark:border-slate-800 text-[13.5px] text-[#0F172A] dark:text-white placeholder:text-[#94A3B8] focus:outline-none focus:bg-white focus:border-[#0F766E]/45 resize-none overflow-y-auto leading-snug disabled:opacity-75 disabled:bg-[#F1F5F9] dark:disabled:bg-slate-900 disabled:text-[#64748B] dark:disabled:text-slate-400 disabled:cursor-not-allowed"
                  />

                  <button
                    type="submit"
                    data-testid="chat-composer-send"
                    aria-label="পাঠান"
                    title="পাঠান"
                    disabled={!canSend}
                    className={`h-9 px-2.5 sm:px-4 rounded-xl text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 shrink-0 transition-colors ${
                      canSend
                        ? 'bg-[#B23A55] hover:bg-[#992F47] text-white cursor-pointer'
                        : 'bg-[#E2E8F0] dark:bg-slate-800 text-[#94A3B8] cursor-not-allowed'
                    }`}
                  >
                    {sendingReply ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <span className="hidden sm:inline">পাঠান</span>
                    )}
                    <Send className="w-3.5 h-3.5" />
                  </button>
                </form>
              </div>
            </>
          )}
        </section>
      </div>

      {showButtonSenderModal && !isAiActiveLocked && (
        <Suspense fallback={null}>
          <StaffButtonSenderModal
            open={showButtonSenderModal && !isAiActiveLocked}
            channel={activeConv ? resolveConversationChannel(activeConv) : undefined}
            channelSupported={Boolean(
              activeConv && isStaffProductCardChannelSupported(resolveConversationChannel(activeConv))
            )}
            products={pickerCatalogProducts}
            siteSettings={siteSettings}
            savedSets={localSavedButtonSets}
            currentStaffName={currentStaffName}
            sending={sendingStaffButtons}
            sendError={buttonSendError}
            onClose={() => {
              if (!sendingStaffButtons) {
                setShowButtonSenderModal(false);
              }
            }}
            onSend={(payload) => {
              void handleSendStaffButtons(payload);
            }}
            onSaveButtonSets={handleSaveStaffButtonSets}
          />
        </Suspense>
      )}

      {/* Delete Confirmation Dialog */}
      {confirmDeleteConv && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-[#E5EAF1] dark:border-slate-800 shadow-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-[#EEF2F7] dark:border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-600" />
                <h3 className="text-sm font-bold text-[#0F172A] dark:text-white">
                  এই কথোপকথন মুছবেন?
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setConfirmDeleteConv(null)}
                className="p-1 text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4 text-[13px] text-[#475569] dark:text-slate-300">
              <p>
                এই চ্যাটটি স্থায়ীভাবে মুছে যাবে। এর সাথে যুক্ত কোনো অর্ডার বা কাস্টমার তথ্য মুছবে না।
              </p>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmDeleteConv(null)}
                  className="h-9 px-4 rounded-xl border border-[#E5EAF1] dark:border-slate-700 font-semibold cursor-pointer"
                >
                  বাতিল
                </button>
                <button
                  type="button"
                  onClick={handleDeleteActive}
                  className="h-9 px-4 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-semibold cursor-pointer"
                >
                  মুছে ফেলুন
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Photo Attachment Lightbox Modal */}
      {lightboxState && (
        <Suspense fallback={null}>
          <ChatPhotoLightboxModal
            state={lightboxState}
            onClose={() => setLightboxState(null)}
            onChangeIndex={(nextIndex) =>
              setLightboxState((prev) => (prev ? { ...prev, index: nextIndex } : null))
            }
          />
        </Suspense>
      )}
    </div>
  );
};
